import { checkKeys, withoutFundamental } from './keys';

/** Out of tune by a different amount for each key, so nothing passes by snapping to the key. */
const off = (midi: number) => ((midi * 7) % 31) - 15;

checkKeys('exact overtones', (midi) => ({ midi, off: off(midi) }));
checkKeys('exact overtones, no fundamental', (midi) => ({ midi, off: off(midi), amps: withoutFundamental }));
