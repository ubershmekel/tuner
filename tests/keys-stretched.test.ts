import { checkKeys, pianoStretch, withoutFundamental } from './keys';

const off = (midi: number) => ((midi * 7) % 31) - 15;

checkKeys('stretched overtones', (midi) => ({ midi, off: off(midi), rate: 48000, stretch: pianoStretch(midi) }));
checkKeys('stretched overtones, no fundamental', (midi) => ({ midi, off: off(midi), rate: 48000, stretch: pianoStretch(midi), amps: withoutFundamental }));
