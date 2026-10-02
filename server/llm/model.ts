import { loadConfig } from '../config.ts';
import { Kobold } from './kobold.ts';

export const config = loadConfig();
export const kobold = new Kobold(config.koboldUrl);
