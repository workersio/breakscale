import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/*
 * Everything that opens and closes is a CSS transition between two states,
 * so it can be turned around halfway. Keyframes start from their first frame
 * every time, which is the jump this guards against. Read off disk, as
 * phoneSheets.test.ts does: jsdom runs no CSS motion, so the rules as shipped
 * are what can be checked.
 */

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const REVERSIBLE_KEYFRAMES =
  /@keyframes\s+(?:app-slot-|app-sheet-|app-scrim-|(?:sh|st|ex|dz|sc|cp|gl|mn)-(?:card|scrim|sheet|in|out|fade)\b)/;

describe('presence motion', () => {
  const srcDir = fileURLToPath(new URL('..', import.meta.url));
  const sheets = readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.css'))
    .map((f) => ({ f, css: read(`../${f.replaceAll('\\', '/')}`) }));

  it('has no keyframes for anything that opens and closes', () => {
    for (const { f, css } of sheets) {
      expect(css, f).not.toMatch(REVERSIBLE_KEYFRAMES);
    }
  });

  const presence = read('./presence.css');
  const ROOTS = ['sh', 'st', 'ex', 'dz', 'sc', 'cp', 'gl'];

  it('gives every dialog an entrance start and an exit end state', () => {
    expect(presence).toContain('@starting-style');
    for (const r of ROOTS) {
      expect(presence).toContain(`.${r}-scrim`);
      expect(presence).toContain(`.${r}-root.is-closing`);
    }
  });

  it('takes pointer events away from a dialog as soon as it starts to close', () => {
    for (const r of ROOTS) {
      const at = presence.indexOf(`.${r}-root.is-closing`);
      const rule = presence.slice(at, presence.indexOf('}', at));
      expect(rule, r).toMatch(/pointer-events:\s*none/);
    }
  });

  it('exits on a shorter, different curve than it enters', () => {
    const at = presence.indexOf('.is-closing > .sh-scrim');
    const rule = presence.slice(at, presence.indexOf('}', at));
    expect(rule).toMatch(/opacity:\s*0/);
    expect(rule).toMatch(/transition-duration:\s*var\(--dur-base\)/);
    expect(rule).toMatch(/transition-timing-function:\s*var\(--ease\)/);
  });
});

describe('the main menu', () => {
  const mn = read('./MainMenu.css');

  it('closes to an end state and takes no clicks while it does', () => {
    const at = mn.indexOf('.mn.is-closing');
    const rule = mn.slice(at, mn.indexOf('}', at));
    expect(rule).toMatch(/opacity:\s*0/);
    expect(rule).toMatch(/pointer-events:\s*none/);
    expect(mn).not.toMatch(/animation:\s*mn-/);
  });
});

describe('panel slots', () => {
  const app = read('../App.css');
  const phone = read('../App.phone.css');

  it('slide by a transition from the slot own edge', () => {
    expect(app).toMatch(
      /\.app-slot:not\(\[style\*='translateY'\]\)\s*\{\s*transition:\s*transform/,
    );
    expect(app).toMatch(
      /@starting-style\s*\{\s*\.app-slot\.is-entering\s*\{\s*transform:\s*var\(--slot-off\)/,
    );
    expect(app).toMatch(
      /\.app-slot\.is-closing\s*\{[^}]*transform:\s*var\(--slot-off\)/,
    );
  });

  it('stop taking pointer events as soon as they start to close', () => {
    expect(app).toMatch(/\.app-slot\.is-closing\s*\{[^}]*pointer-events:\s*none/);
    expect(app).toMatch(/\.app-scrim\.is-closing\s*\{[^}]*pointer-events:\s*none/);
  });

  it('rise from the bottom on a phone and from the side on a short landscape one', () => {
    expect(app).toMatch(
      /\.app-slot-left,\s*\.app-slot-right\s*\{\s*--slot-off:\s*translateY\(100%\)/,
    );
    expect(phone).toMatch(/\.app-slot-left\s*\{\s*--slot-off:\s*translateX\(-100%\)/);
    expect(phone).toMatch(/\.app-slot-right\s*\{\s*--slot-off:\s*translateX\(100%\)/);
  });

  it('leaves the finger in charge while a sheet is dragged', () => {
    // The transition is declared only for a slot with no inline translateY.
    expect(app).not.toMatch(/\.app-slot\s*\{[^}]*transition/);
  });
});
