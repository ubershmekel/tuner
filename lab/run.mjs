// Runs the lab's tools. See lab/README.md.
import { execFileSync, spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';

const [tool, ...args] = process.argv.slice(2);
const source = { traces: 'traces', compare: 'compare', fit: 'fit-gliding' }[tool];
if (!source) throw new Error('Say which: traces, compare or fit');
const built = `node_modules/.cache/lab-${tool}.mjs`;
execFileSync(process.execPath, ['node_modules/rolldown/bin/cli.mjs', `lab/${source}.ts`, '--platform', 'node', '--format', 'esm', '--file', built, '--log-level', 'silent'], { stdio: 'ignore' });
const run = (...more) => new Promise((done, fail) => spawn(process.execPath, [built, ...more], { stdio: 'inherit' }).on('exit', (code) => (code ? fail(new Error(`${tool} failed`)) : done())));
if (tool === 'traces') await Promise.all(readdirSync('raw-local').filter((f) => f.endsWith('.wav')).map((f) => run('record', f)));
else await run(...args);
