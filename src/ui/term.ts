/** Colour and cursor helpers. Everything is plain text when the output is not a terminal. */

export const isInteractive = (): boolean =>
  process.stdout.isTTY === true && process.env.TERM !== 'dumb' && !process.env.CI;

const colourOn = (): boolean => process.stdout.isTTY === true && !process.env.NO_COLOR;

const sgr = (open: string, close: string) => (text: string) =>
  colourOn() ? `\x1b[${open}m${text}\x1b[${close}m` : text;

export const bold = sgr('1', '22');
export const dim = sgr('2', '22');
export const green = sgr('32', '39');
export const red = sgr('31', '39');
export const yellow = sgr('33', '39');
/** A soft grey that reads on dark and light terminals alike. */
export const grey = sgr('38;5;245', '39');
export const white = sgr('38;5;255', '39');

export const hideCursor = '\x1b[?25l';
export const showCursor = '\x1b[?25h';
export const clearLine = '\x1b[2K';
export const up = (lines: number): string => (lines > 0 ? `\x1b[${lines}A` : '');

/** The terminal's width, with a safe default. */
export const columns = (): number => process.stdout.columns ?? 80;
export const rows = (): number => process.stdout.rows ?? 24;
