import { loadConfig } from '../config.ts';
import { Kobold, PROSE_SAMPLERS } from './kobold.ts';

export const config = loadConfig();
export const kobold = new Kobold(config.koboldUrl);
export const proseSamplers = { ...PROSE_SAMPLERS, ...config.samplers };
