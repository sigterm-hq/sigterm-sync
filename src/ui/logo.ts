import { grey, white } from './term.js';

/**
 * The Sigterm mark in braille dots: three hexagons, turning inside one another.
 *
 * The shapes and the motion are the app's own (`animated-logo`): the outer ring glides, the middle
 * one beats like a heart (lub-dub, then rests), the inner one spins faster the other way round.
 * A braille cell holds 2 x 4 dots, and a terminal cell is about twice as tall as it is wide, so
 * the dots land on a square grid.
 */

interface Ring {
  /** Distance from the centre to a corner, and the line's thickness, in the mark's own 512 units. */
  radius: number;
  stroke: number;
  /** Where the first corner points, in degrees (-90 is straight up). */
  start: number;
}

const RINGS: Ring[] = [
  { radius: 170, stroke: 26, start: -90 },
  { radius: 112, stroke: 20, start: -60 },
  { radius: 58, stroke: 18, start: -90 },
];

/** The mark spans 366 units across (the outer corners plus half its line). */
const SPAN = 366;

const BEAT_DEGREES = 15;
const CYCLE_MS = 1000;
const REST_MS = 710;
const GAP_MS = 180;
const CLICK_MS = 110;

const easeOut = (p: number) => 1 - (1 - Math.min(1, Math.max(0, p))) ** 2;

/** The middle ring's angle at `t` ms: two quick beats a second, 15 degrees each. */
export function heartbeatDegrees(t: number): number {
  const cycle = Math.floor(t / CYCLE_MS);
  const into = t - cycle * CYCLE_MS;
  const lub = easeOut((into - REST_MS) / CLICK_MS);
  const dub = easeOut((into - REST_MS - GAP_MS) / CLICK_MS);
  return BEAT_DEGREES * (2 * cycle + lub + dub);
}

/** The three rings' angles at `t` ms. */
export function anglesAt(t: number): [number, number, number] {
  return [(360 * t) / 16_000, -heartbeatDegrees(t), (360 * t) / 4_000];
}

type Point = [number, number];

function corners(ring: Ring, degrees: number): Point[] {
  return Array.from({ length: 6 }, (_, k) => {
    const angle = ((ring.start + degrees + k * 60) * Math.PI) / 180;
    return [ring.radius * Math.cos(angle), ring.radius * Math.sin(angle)];
  });
}

function distanceToSegment([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax;
  const dy = by - ay;
  const along = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + along * dx), py - (ay + along * dy));
}

function onRing(point: Point, shape: Point[], stroke: number): boolean {
  return shape.some((from, k) => {
    const to = shape[(k + 1) % 6] ?? from;
    return distanceToSegment(point, from, to) <= stroke / 2;
  });
}

/** Which of a cell's 8 dots is which bit of the braille character. */
const BIT = [
  [0x01, 0x02, 0x04, 0x40],
  [0x08, 0x10, 0x20, 0x80],
];

/**
 * One frame, `size` dots across and as many tall (an even number, a multiple of 4), as lines of
 * text. `t` is the time in ms into the animation.
 */
export function renderLogo(t: number, size = 48): string[] {
  const angles = anglesAt(t);
  const shapes = RINGS.map((ring, i) => corners(ring, angles[i] ?? 0));
  const unit = SPAN / size;
  const cols = size / 2;
  const cells = size / 4;
  const lines: string[] = [];
  for (let row = 0; row < cells; row += 1) {
    let line = '';
    for (let col = 0; col < cols; col += 1) {
      let bits = 0;
      // The ring that owns most dots in the cell gives it its colour: the middle one is dimmer.
      const owned = [0, 0, 0];
      for (let dx = 0; dx < 2; dx += 1) {
        for (let dy = 0; dy < 4; dy += 1) {
          const point: Point = [
            (col * 2 + dx + 0.5 - size / 2) * unit,
            (row * 4 + dy + 0.5 - size / 2) * unit,
          ];
          const hit = [2, 1, 0].find((ring) => onRing(point, shapes[ring] ?? [], RINGS[ring]?.stroke ?? 0));
          if (hit !== undefined) {
            bits |= BIT[dx]?.[dy] ?? 0;
            owned[hit] = (owned[hit] ?? 0) + 1;
          }
        }
      }
      if (bits === 0) {
        line += ' ';
        continue;
      }
      const ch = String.fromCharCode(0x2800 + bits);
      const [outer = 0, middle = 0, inner = 0] = owned;
      line += middle > outer && middle >= inner ? grey(ch) : white(ch);
    }
    lines.push(line.replace(/ +$/, ''));
  }
  return lines;
}
