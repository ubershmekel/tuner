"""Trains the neural needle (src/engine/needles/neural.ts). Needs numpy and torch. See lab/README.md.

python lab/train_neural.py <weights.json> [seconds] [recordings to leave out, with commas] [--memory]

--memory gives it cells that remember everything since the note began, not only the last 8 readings.
"""
import json, re, sys, time, glob
import numpy as np, torch

HISTORY, OVERTONES = 8, 5
MEMORY = 16 if '--memory' in sys.argv else 0
sys.argv = [a for a in sys.argv if a != '--memory']
OUT, SECONDS, LEFT_OUT = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 40, sys.argv[3] if len(sys.argv) > 3 else ''
torch.manual_seed(1); rng = np.random.default_rng(1); torch.set_num_threads(2)


# The same guard as src/engine/needles/doubts.ts, with its numbers from config.ts.
GLIDE = {k: float(v) for k, v in re.findall(r'^  (\w+): ([\d.]+),', re.search(r'export const glide = \{(.*?)^\};', open('src/engine/config.ts', encoding='utf8').read(), re.S | re.M)[1], re.M)}


class Doubts:
    def __init__(self): self.trusted, self.leapt, self.recent = -1e9, -1e9, []
    def reset(self): self.recent, self.leapt = [], -1e9
    def believes(self, t, cents, scatter, count, level):
        scattered = count > 1 and scatter > GLIDE['scatterCents']
        if scattered and t - self.trusted < GLIDE['doubtSeconds']: return False
        if not scattered: self.trusted = t
        self.recent = [r for r in self.recent if t - r[0] < GLIDE['slopeSeconds']]
        if self.recent and abs(cents - self.recent[-1][1]) > GLIDE['leapCents'] and t - self.leapt > 2 * GLIDE['doubtSeconds']: self.leapt = t
        self.recent.append((t, cents, level))
        return max(r[2] for r in self.recent) - level <= GLIDE['fallDb'] and t - self.leapt >= GLIDE['doubtSeconds']


class Recorder:
    """Turns hearings into the same inputs as neural.ts. Each step: inputs, the last 8 pitches, the true pitch, and whether it starts afresh."""
    def __init__(self): self.rows, self.recent, self.fresh, self.doubts = [], [], True, Doubts()
    def begin(self): self.interrupt(); self.fresh = True
    def interrupt(self): self.recent = []; self.doubts.reset()
    def hear(self, t, flat, level, since, soft, truth, weight):
        c = np.array([o['cents'] for o in flat]); now = float(np.median(c))
        scatter = float(np.median(abs(c - now)))
        if not self.doubts.believes(t, now, scatter, len(c), level): return
        self.recent.insert(0, (t, now, scatter, level)); del self.recent[HISTORY:]
        if self.fresh and len(self.recent) < 3: return
        r = self.recent; at = lambda i: r[min(i, len(r) - 1)]
        x = [np.clip((at(i)[1] - now) / 5, -5, 5) for i in range(1, HISTORY)] + [np.clip(at(i)[2] / 3, -5, 5) for i in range(3)]
        x += [np.clip((t - at(4)[0]) * 10, -5, 5), np.clip((level - at(3)[3]) / 3, -5, 5), np.clip((level - at(7)[3]) / 3, -5, 5)]
        x += [np.exp(-since / .15), np.exp(-since / .5), float(soft), len(r) / HISTORY]
        loud = max(o['db'] for o in flat); by = {o['n']: o for o in flat}; y = []
        for n in range(1, OVERTONES + 1):
            o = by.get(n); y += [np.clip((o['cents'] - now) / 5, -5, 5), 1 + np.clip((o['db'] - loud) / 35, -1, 1)] if o else [0, 0]
        ok = truth is not None and np.isfinite(truth)
        self.rows.append((x, y, [at(i)[1] for i in range(HISTORY)], truth if ok else 0., weight if ok else 0., float(self.fresh), float(np.median([q[1] for q in r]))))
        self.fresh = False


def recorded(path):
    trace = json.load(open(path)); needles = {}; truths = trace.get('truths')
    middle = {}
    if trace['kind'] == 'holding':  # nobody turned a peg, so each note has one true pitch
        for s in trace['steps']:
            for e in s['events']:
                if e['kind'] == 'hear' and .4 < e['sinceAttack'] < 1.5: middle.setdefault(e['needle'], []).append(np.median([o['cents'] for o in e['flat']]))
        middle = {k: float(np.median(v)) for k, v in middle.items()}
    rows = []
    for s in trace['steps']:
        for e in s['events']:
            r = needles.setdefault(e['needle'], Recorder())
            if e['kind'] != 'hear': getattr(r, e['kind'])(); continue
            truth, t = middle.get(e['needle']), s['time']
            if truths:
                truth = None
                for q in truths:
                    if q['from'] + .1 <= t < q['to'] - .03:
                        p = q['pitches'][min(len(q['pitches']) - 1, round((t - q['from']) * 60))]
                        if p is not None and abs(p - s['note']) < .9: truth = 100 * (p - s['note'])
            r.hear(t, e['flat'], e['level'], e['sinceAttack'], e['soft'], truth, 1.)
            if r.rows and (not rows or rows[-1] is not r.rows[-1]): rows.append(r.rows[-1])
    return rows


def made_up(seconds=6):
    """A string plucked again and again while its peg is turned now and then, as the overtone meter would hear it."""
    R, n = Recorder(), int(seconds * 60); R.begin()
    still, way = rng.random() < .35, rng.choice([-1, 1])
    noise, each = rng.uniform(.05, .6), rng.uniform(.1, .8)
    fades = rng.uniform(0, 1.5) # how much rougher the readings get each second
    t = np.arange(n) / 60; truth = np.full(n, rng.uniform(-45, 45)); plucks = [(0., False)]
    while plucks[-1][0] < seconds:
        # Now and then a finger lands on the string before the next pluck: an attack that is not a pluck.
        if not plucks[-1][1] and plucks[-1][0] > 0 and rng.random() < .15: plucks.append((plucks[-1][0] + rng.uniform(.5, 1.5), True))
        else: plucks.append((plucks[-1][0] + (rng.uniform(.3, .6) if plucks[-1][1] else rng.uniform(.6, 2.5)), False))
    if not still:
        for _ in range(rng.integers(1, 2 * int(seconds))):
            size = min(25, rng.lognormal(1.2, .9)) * (way if rng.random() < .85 else -way)
            truth += size * np.clip((t - rng.uniform(0, seconds)) / rng.uniform(.08, 1), 0, 1)
    k = np.hanning(9)[1:-1]; lagged = np.convolve(np.pad(truth, (6, 0), 'edge'), k / k.sum())[6:6 + n]
    db = np.sort(rng.uniform(-32, 0, OVERTONES))[::-1].copy(); rng.shuffle(db); drift, now = 0., -1
    for i in range(n):
        at = max(j for j, q in enumerate(plucks) if q[0] <= t[i]); (p, soft), left = plucks[at], plucks[at + 1][0] - t[i]; since = t[i] - p
        if at != now: now = at; R.interrupt(); bend = 0 if soft else rng.uniform(0, 5); touch, off = rng.integers(0, 10) / 60, rng.uniform(-30, 30)
        if since < (.4 if soft else .15) or left < .04: continue
        rough = 1 + fades * since; drift = .8 * drift + .6 * noise * rough * rng.normal(); c = lagged[i] + drift + bend * np.exp(-since / .15)
        level = (-40 if soft else -14) - 14 * since; s = each * rough; touched = left < touch + .04
        if soft: s += rng.uniform(0, 3); c += off * .3 * np.exp(-since)
        if touched: q = 1 - (left - .04) / (touch + 1e-9); c += off * q; level -= 12 * q * (off > 0); s += 4 * q * rng.random()
        flat = [dict(n=j + 1, cents=c + s * rng.normal(), db=db[j]) for j in range(OVERTONES) if db[j] - 8 * since * j > -35]
        if flat: R.hear(t[i], flat, level, since, soft, lagged[i] if touched else truth[i], 1.)
    return R.rows


def pack(rows, length=150):
    out = []
    for a in range(0, max(1, len(rows) - length // 2), length // 2):
        part = rows[a:a + length]
        if len(part) < length: part = part + [(part[-1][0], part[-1][1], part[-1][2], 0., 0., 0., 0.)] * (length - len(part))
        out.append(part)
    return out


real = []
for path in glob.glob('node_modules/.cache/traces/*.json'):
    if any(name in path for name in LEFT_OUT.split(',') if name): continue
    real += pack(recorded(path))
made = [p for _ in range(250) for p in pack(made_up())]
def tensors(parts):
    col = lambda i: torch.tensor(np.array([[row[i] for row in p] for p in parts]), dtype=torch.float32)
    return [col(i) for i in range(7)]
REAL, MADE = tensors(real), tensors(made)
print(f'{len(real)} real and {len(made)} made-up sequences', flush=True)

INPUTS = 7 + 3 + 3 + 4 + 2 + 2 * OVERTONES
sizes = [INPUTS + MEMORY, 16 if MEMORY else 24, 16, 2 + HISTORY]
layers = [torch.nn.Linear(a, b) for a, b in zip(sizes, sizes[1:])]
with torch.no_grad(): layers[-1].weight *= .1
net = torch.nn.Sequential(layers[0], torch.nn.Tanh(), layers[1], torch.nn.Tanh(), layers[2])
gate, fill = (torch.nn.Linear(INPUTS + MEMORY, MEMORY) for _ in range(2)) if MEMORY else (None, None)
parameters = [p for m in (net, gate, fill) if m for p in m.parameters()]
optimiser = torch.optim.Adam(parameters, 4e-3)


def run(x, y, past, truth, weight, fresh, middle):
    v = past[:, 0, 0]; shown = []; memory = torch.zeros(len(x), MEMORY)
    for i in range(x.shape[1]):
        begin = fresh[:, i] > 0; v = torch.where(begin, middle[:, i], v)
        gap = v - past[:, i, 0]
        given = torch.cat([x[:, i], torch.clip(gap / 10, -5, 5)[:, None], torch.tanh(gap)[:, None], y[:, i]], 1)
        if MEMORY:
            both = torch.cat([given, memory * (1 - fresh[:, i])[:, None]], 1); z = torch.sigmoid(gate(both))
            memory = (1 - z) * both[:, INPUTS:] + z * torch.tanh(fill(both)); given = torch.cat([given, memory], 1)
        o = net(given)
        goal = (torch.softmax(o[:, 2:], 1) * past[:, i]).sum(1) + 4 * torch.tanh(o[:, 1])
        v = v + torch.sigmoid(o[:, 0]) * (goal - v); shown.append(v)
    v = torch.stack(shown, 1); off = v - truth
    error = torch.where(weight > 0, torch.nn.functional.smooth_l1_loss(off, torch.zeros_like(off), reduction='none', beta=.5), torch.zeros_like(off)).clip(max=20)
    # Moving more than the string did is what makes a needle look nervous.
    both = (weight[:, 1:] > 0) & (weight[:, :-1] > 0) & (fresh[:, 1:] == 0)
    extra = torch.relu((v[:, 1:] - v[:, :-1]).abs() - (truth[:, 1:] - truth[:, :-1]).abs()) * both
    return error.sum() / weight.sum() + 2 * extra.sum() / both.sum()


start, step, seen = time.time(), 0, []
while time.time() - start < SECONDS:
    done = (time.time() - start) / SECONDS
    for g in optimiser.param_groups: g['lr'] = 4e-3 * (1 - done) ** 1.5 + 1e-5
    picks = [torch.randint(len(data[0]), (size,)) for data, size in ((REAL, 32), (MADE, 48))]
    loss = run(*[torch.cat([r[picks[0]], m[picks[1]]]) for r, m in zip(REAL, MADE)])
    optimiser.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(parameters, 1.); optimiser.step()
    step += 1; seen.append(loss.item())
    if step % 100 == 0: print(step, round(float(np.mean(seen[-100:])), 3), flush=True)
rounded = lambda t: [round(float(v), 4) for v in t]
layer = lambda l: {'weights': [rounded(r) for r in l.weight], 'biases': rounded(l.bias)}
json.dump({'layers': [layer(l) for l in layers], **({'gate': layer(gate), 'fill': layer(fill)} if MEMORY else {})}, open(OUT, 'w'), separators=(',', ':'))
print(step, 'steps,', sum(p.numel() for p in parameters), 'weights, loss', round(float(np.mean(seen[-100:])), 3))
