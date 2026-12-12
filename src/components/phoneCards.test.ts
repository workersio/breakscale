import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PHONE_QUERY } from '../phoneQuery';
import { FIT_MIN_NARROW, DETAIL_ZOOM } from './fit';
import { GLANCE_CAP_PX, GLANCE_NAME_PX, GLANCE_VALUE_PX, glanceScale } from './glance';

/*
 * The phone's cards and touch targets, read off disk as phoneSheets.test.ts
 * does, so the rules are checked as shipped.
 */

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const PHONE_MEDIA = `@media ${PHONE_QUERY} {`;

/** The balanced `{ ... }` block that opens at or after `from`. */
function block(css: string, from: number): string {
  let depth = 0;
  for (let i = css.indexOf('{', from); i < css.length; i++) {
    if (css[i] === '{') depth++;
    if (css[i] === '}' && --depth === 0)
      return css.slice(css.indexOf('{', from), i + 1);
  }
  throw new Error('unbalanced');
}

/** Every phone media block of `css`, joined. */
function phone(css: string): string {
  let out = '';
  for (
    let at = css.indexOf(PHONE_MEDIA);
    at >= 0;
    at = css.indexOf(PHONE_MEDIA, at + 1)
  )
    out += block(css, at);
  return out;
}

describe('node text on a phone', () => {
  it('stays at 11 screen px or more at every zoom the fit can land on', () => {
    for (let k = FIT_MIN_NARROW; k < DETAIL_ZOOM; k += 0.01) {
      const s = glanceScale(k);
      expect(GLANCE_NAME_PX * s * k).toBeGreaterThanOrEqual(11 - 1e-9);
      expect(GLANCE_VALUE_PX * s * k).toBeGreaterThanOrEqual(11 - 1e-9);
      expect(GLANCE_CAP_PX * s * k).toBeGreaterThanOrEqual(11 - 1e-9);
    }
  });

  it('stops growing at the fit floor, where a pan takes over from a shrink', () => {
    expect(glanceScale(FIT_MIN_NARROW)).toBe(glanceScale(FIT_MIN_NARROW / 2));
  });
});

describe('touch targets on a phone', () => {
  it('floors every .btn and the slider at 44px by width, not only by pointer', () => {
    const css = read('../index.css');
    expect(phone(css)).toMatch(/\.btn\s*\{[^}]*min-height:\s*44px/);
    expect(phone(css)).toMatch(/\.slider\s*\{[^}]*height:\s*44px/);
  });

  it('keeps the learn card buttons from taking the floor back', () => {
    const css = read('../learn/interview/LearnCard.css');
    expect(phone(css)).toMatch(/\.learn-card \.btn\s*\{[^}]*min-height:\s*44px/);
  });

  it('gives the load control two lines: the figures, then the slider and transport', () => {
    const traffic = phone(read('./Inspector.css'));
    expect(traffic).toMatch(/\.traffic\s*\{[^}]*display:\s*grid/);
    expect(traffic).toMatch(/\.traffic-actions\s*\{[^}]*grid-area:\s*2 \/ 2/);
  });
});

describe('a phone card folded to its line', () => {
  it('is 44px tall and names the card and where the student is', () => {
    const task = phone(read('../learn/TaskCard.css'));
    expect(task).toMatch(/\.task-chip\s*\{[^}]*min-height:\s*44px/);
    expect(task).toMatch(/\.task-chip::after\s*\{[^}]*text-overflow:\s*ellipsis/);
    const learn = phone(read('../learn/interview/LearnCard.css'));
    expect(learn).toMatch(/\.learn-peek-btn\s*\{[^}]*min-height:\s*44px/);
  });

  it('gives the diagram the room it frees, and stands the sheets above it', () => {
    const task = phone(read('../learn/TaskCard.css'));
    expect(task).toMatch(
      /\.has-peek:not\(\.has-task\)[^{]*\.stage-safe\s*\{[^}]*--peek-h/,
    );
    const shell = phone(read('../App.phone.css'));
    expect(shell).toMatch(/\.has-peek\s*\{[^}]*--peek-h:\s*56px/);
    expect(shell).toMatch(/\.app-slot-bottom\s*\{[^}]*var\(--peek-h/);
  });

  it('frames the diagram above the card by its measured height, not a guess', () => {
    const task = phone(read('../learn/TaskCard.css'));
    expect(task).toMatch(
      /\.stage-safe\s*\{[^}]*var\(--task-card-h, var\(--task-phone-h\)\)/,
    );
  });
});

describe('the first-visit card on a phone', () => {
  it('is a bottom sheet: flush to both edges, rounded at the top only', () => {
    const task = phone(read('../learn/TaskCard.css'));
    expect(task).toMatch(/\.task\.start-welcome[^{]*\{[^}]*left:\s*0;[^}]*right:\s*0/);
    expect(task).toMatch(
      /\.start-here\s*\{[^}]*border-radius:\s*var\(--r-lg\) var\(--r-lg\) 0 0/,
    );
  });
});

describe('the lesson footer', () => {
  it('floats: a hairline and an upward shadow, from a token', () => {
    const learn = phone(read('../learn/interview/LearnCard.css'));
    expect(learn).toMatch(/\.learn-nav\s*\{[^}]*box-shadow:\s*var\(--shadow-up\)/);
    const tokens = read('../index.css');
    expect(tokens.match(/--shadow-up:/g)?.length).toBe(3);
  });
});

describe('the components list on a phone', () => {
  it('takes the 44px floor by width, as the shared buttons do', () => {
    expect(read('./Palette.css')).toMatch(
      /@media \(max-width: 720px\), \(pointer: coarse\) and \(max-height: 500px\) \{\s*\.pal-row \{\s*min-height: 44px/,
    );
  });
});
