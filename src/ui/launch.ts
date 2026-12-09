import { bold, clearLine, columns, dim, green, grey, hideCursor, isInteractive, red, rows, showCursor, up, white } from './term.js';
import { renderLogo } from './logo.js';

/** One thing to do, with how it reads while it runs and once it is done. */
export interface Step {
  doing: string;
  done: string;
  run: () => Promise<void> | void;
}

export interface Scene {
  title: string;
  /** A small line under the title (the version). */
  subtitle?: string;
  steps: Step[];
  /** What to say once everything is running. */
  outro: string[];
}

export interface Output {
  write(text: string): void;
  /** Animate and redraw in place. False prints plain lines, as for a log or a pipe. */
  interactive: boolean;
}

const FRAME_MS = 33;
/** The mark plays at least this long, so a quick step still gets its moment. */
const MIN_MS = 2600;
const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const LOGO_SIZE = 48;

const stdout: Output = {
  write: (text) => void process.stdout.write(text),
  get interactive() {
    return isInteractive() && columns() >= 40 && rows() >= 22;
  },
};

type Status = 'waiting' | 'running' | 'done' | 'failed';

function stepLine(step: Step, status: Status, frame: number, failure?: string): string {
  switch (status) {
    case 'done':
      return `  ${green('✓')} ${step.done}`;
    case 'failed':
      return `  ${red('✗')} ${failure ?? step.doing}`;
    case 'running':
      return `  ${white(SPINNER[frame % SPINNER.length] ?? '⠋')} ${step.doing}`;
    default:
      return `  ${grey('·')} ${grey(step.doing)}`;
  }
}

/** The lines of the scene at one moment. */
function compose(scene: Scene, t: number, statuses: Status[], failure?: string, finished = false): string[] {
  const pad = (line: string) => `   ${line}`;
  const lines = renderLogo(t, LOGO_SIZE).map(pad);
  lines.push('');
  lines.push(`   ${bold('sigterm')} ${scene.title}${scene.subtitle ? `  ${dim(scene.subtitle)}` : ''}`);
  lines.push('');
  const frame = Math.floor(t / 80);
  scene.steps.forEach((step, i) => lines.push(stepLine(step, statuses[i] ?? 'waiting', frame, failure)));
  if (finished) {
    lines.push('');
    for (const line of scene.outro) lines.push(`  ${line}`);
  }
  lines.push('');
  return lines;
}

/** Plain output: one line per step, then the outro. For logs, pipes and small terminals. */
async function runPlain(scene: Scene, out: Output): Promise<void> {
  for (const step of scene.steps) {
    await step.run();
    out.write(`${step.done}\n`);
  }
  for (const line of scene.outro) out.write(`${line}\n`);
}

/**
 * Do the steps while the mark turns above them, then say what is running.
 *
 * On a terminal it redraws in place at ~30 frames a second; anywhere else it is plain lines. A
 * step that throws stops the animation, shows what failed, and rethrows for the caller.
 */
export async function launch(scene: Scene, out: Output = stdout): Promise<void> {
  if (!out.interactive) return runPlain(scene, out);

  const statuses: Status[] = scene.steps.map(() => 'waiting');
  const started = Date.now();
  let drawn = 0;
  let failure: string | undefined;
  let finished = false;

  const draw = () => {
    const lines = compose(scene, Date.now() - started, statuses, failure, finished);
    out.write(up(drawn) + lines.map((line) => `${clearLine}${line}\n`).join(''));
    drawn = lines.length;
  };
  const restore = () => out.write(showCursor);
  process.once('exit', restore);
  out.write(hideCursor);
  draw();
  const timer = setInterval(draw, FRAME_MS);

  try {
    for (const [i, step] of scene.steps.entries()) {
      statuses[i] = 'running';
      try {
        await step.run();
      } catch (error) {
        statuses[i] = 'failed';
        failure = (error as Error).message;
        // The scene has shown what failed; the caller need not print it again.
        (error as { shown?: boolean }).shown = true;
        throw error;
      }
      statuses[i] = 'done';
    }
    // Let the mark finish its beat before the final frame.
    const left = MIN_MS - (Date.now() - started);
    if (left > 0) await new Promise((resolve) => setTimeout(resolve, left));
    finished = true;
  } finally {
    clearInterval(timer);
    draw();
    restore();
    process.off('exit', restore);
  }
}
