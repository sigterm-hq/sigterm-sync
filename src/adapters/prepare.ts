import { redact } from './redact.js';
import { shrinkLine } from './shrink.js';

/** What one line becomes before it is sent: very long text cut, likely secrets taken out. */
export const prepareLine = (line: string): string => redact(shrinkLine(line));
