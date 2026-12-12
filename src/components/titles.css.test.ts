import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/*
 * Two title roles: 16px for floating cards, 22px for modals. Each heading
 * reads the role tokens, so one role has one size, weight and line height.
 * Read off disk: jsdom resolves no custom properties, so the rules as shipped
 * are what can be checked.
 */

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const rule = (css: string, selector: string): string => {
  const i = css.indexOf(`\n${selector} {`);
  expect(i, selector).toBeGreaterThanOrEqual(0);
  return css.slice(i, css.indexOf('\n}', i));
};

const MODAL: Array<[string, string]> = [
  ['components/Share.css', '.sh-title'],
  ['components/Shortcuts.css', '.sc-title'],
  ['components/Settings.css', '.st-title'],
  ['components/Glossary.css', '.gl-title'],
  ['components/Designs.css', '.dz-title'],
  ['components/Examples.css', '.ex-title'],
  ['components/Challenge.css', '.chal-name'],
];

describe('title roles', () => {
  it('defines both roles once, on the tokens', () => {
    const css = read('index.css');
    expect(css).toContain('--title-card-size: var(--fs-num)');
    expect(css).toContain('--title-modal-size: var(--fs-lg)');
  });

  it('gives every modal title the modal role', () => {
    for (const [f, sel] of MODAL) {
      const r = rule(read(f), sel);
      expect(r, sel).toContain('font-size: var(--title-modal-size)');
      expect(r, sel).toContain('font-weight: var(--title-modal-weight)');
      expect(r, sel).toContain('line-height: var(--title-modal-lh)');
    }
  });

  it('gives every floating card title the card role', () => {
    const r = rule(read('index.css'), '.card-float-title');
    expect(r).toContain('font-size: var(--title-card-size)');
    expect(r).toContain('font-weight: var(--title-card-weight)');
    expect(r).toContain('line-height: var(--title-card-lh)');
  });

  it('sets no raw size or weight on a title', () => {
    for (const [f, sel] of [
      ...MODAL,
      ['index.css', '.card-float-title'] as [string, string],
    ]) {
      expect(rule(read(f), sel), sel).not.toMatch(
        /(font-size|font-weight):\s*(\d|var\(--(fs|fw)-)/,
      );
    }
  });

  it('keeps stray weights off the numeric scale', () => {
    for (const f of [
      'learn/LearningPath.css',
      'components/Inspector.css',
      'components/Canvas.css',
      'components/Share.css',
    ]) {
      // A bold note is the user's own bold, measured by NOTE_BOLD_WEIGHT in
      // annotationLayout.ts, so it stays a literal 700 that matches it.
      const css = read(f).replace(
        /\.(cv-format-bold|cv-note\.is-bold \.cv-note-text) \{\n  font-weight: 700;/g,
        '',
      );
      expect(css, f).not.toMatch(/font-weight:\s*(500|600|700)\b/);
    }
  });

  it('sets the lesson headline in the sans face', () => {
    expect(read('learn/interview/QuestionScreen.tsx')).not.toContain(
      'learn-headline num',
    );
  });

  it('gives Share the shared button styles', () => {
    const tsx = read('components/Share.tsx');
    expect(tsx).not.toContain('sh-btn');
    expect(tsx).toContain('btn btn-primary');
    expect(read('components/Share.css')).not.toContain('.sh-btn');
  });
});
