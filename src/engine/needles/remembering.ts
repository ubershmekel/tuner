import { NeuralNeedle } from './neural';
import weights from './remembering.json';

/** The neural needle with a memory. To train it again, see lab/README.md. */
export const rememberingNeedle = (): NeuralNeedle => new NeuralNeedle(weights);
