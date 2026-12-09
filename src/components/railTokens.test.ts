import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/*
 * The right-hand panels share one side padding and one top offset, and the
 * gesture hint centres in the canvas the toggles leave free. Read off disk, as
 * phoneSheets.test.ts does, so the rules are checked as shipped.
 */

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

function ruleBody(css: string, selector: string): string {
  const i = css.indexOf(`\n${selector} {`);
  if (i < 0) throw new Error(`no rule for ${selector}`);
  return css.slice(i, css.indexOf('}', i));
}

describe('right-rail panels', () => {
  const app = read('../App.css');
  const inspector = read('./Inspector.css');
  const challenge = read('./Challenge.css');

  it('defines one padding and one top offset', () => {
    expect(app).toMatch(/--rail-pad:\s*var\(--sp-4\)/);
    expect(app).toMatch(/--rail-top:\s*var\(--bar-clear\)/);
  });

  it('the inspector, the brief and its slot read them', () => {
    expect(ruleBody(app, '.app-slot-right')).toContain('top: var(--rail-top)');
    expect(ruleBody(challenge, '.chal')).toContain('top: var(--rail-top)');
    expect(ruleBody(challenge, '.chal')).toContain('padding: var(--rail-pad)');
    expect(ruleBody(inspector, '.ins-scroll')).toContain('var(--rail-pad)');
    expect(ruleBody(inspector, '.ins-head')).toContain('var(--rail-pad)');
  });

  it('no panel keeps its own side padding', () => {
    expect(ruleBody(inspector, '.ins-scroll')).not.toContain('--sp-5) var(--sp-5)');
    expect(ruleBody(inspector, '.ins-head')).not.toContain('--sp-5) var(--sp-5)');
  });

  it('ghost buttons that start a line pull back to the text edge', () => {
    expect(challenge).toMatch(
      /\.chal-more,\s*\.chal-details-toggle[^{]*\{\s*margin-left:\s*calc\(\(var\(--sp-2\) \+ var\(--bw\)\) \* -1\)/,
    );
  });
});

describe('the top row', () => {
  const app = read('../App.css');
  const canvas = read('./Canvas.css');

  it('centres the hint between the toggles, not in the window', () => {
    expect(app).toContain('left: var(--hint-l)');
    expect(app).toContain('right: var(--hint-r)');
    expect(app).toContain('--hint-r: calc(var(--ins-w)');
  });

  it('the hint is one 32px row with the toggles radius', () => {
    for (const sel of ['.cv-hint', '.cv-hint-idle']) {
      const body = ruleBody(canvas, sel);
      expect(body).toContain('min-height: 32px');
      expect(body).toContain('border-radius: var(--r-btn)');
    }
    expect(ruleBody(canvas, '.cv-hint-idle')).toContain('height: 32px');
  });
});

describe('the charts strip', () => {
  it('is capped to a share of the window and its header is pinned', () => {
    expect(read('../App.css')).toMatch(
      /--strip-shown:\s*min\(var\(--strip-h\), 45dvh\)/,
    );
    const pin = ruleBody(read('./PinBar.css'), '.mx-pin');
    expect(pin).toContain('position: sticky');
    expect(pin).toContain('top: 0');
  });
});
