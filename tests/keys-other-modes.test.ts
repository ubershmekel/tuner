import { followSettings, measureSettings } from '../src/engine';
import { checkKeys, pianoStretch, withoutFundamental } from './keys';

const off = (midi: number) => ((midi * 7) % 31) - 15;

checkKeys('Follow, stretched overtones', (midi) => ({ midi, off: off(midi), stretch: pianoStretch(midi) }), followSettings);
checkKeys('Measure, stretched overtones, no fundamental', (midi) => ({ midi, off: off(midi), stretch: pianoStretch(midi), amps: withoutFundamental }), measureSettings);
