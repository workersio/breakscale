import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/*
 * A :hover rule that changes appearance must sit behind
 * (hover: hover) and (pointer: fine), or a tap on a touch screen leaves the
 * hover look stuck on the thing it touched. Read off disk, because jsdom does
 * not evaluate media queries. Rules inside prefers-reduced-motion only cancel
 * motion and are exempt.
 */

const GATE = '(hover: hover) and (pointer: fine)';
// fileURLToPath, not URL.pathname: on Windows the pathname is "/D:/..." and
// the scan would read "D:\D:\...".
const root = fileURLToPath(new URL('.', import.meta.url));

const cssFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? cssFiles(p) : p.endsWith('.css') ? [p] : [];
  });

/** Selectors carrying :hover with no enclosing gate, as "file: selector". */
export function ungatedHover(css: string, file: string): string[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: string[] = [];
  const stack: string[] = [];
  let head = '';
  for (const ch of src) {
    if (ch === '{') {
      stack.push(head.trim());
      head = '';
    } else if (ch === '}') {
      const sel = stack.pop() ?? '';
      const at = stack.filter((h) => h.startsWith('@'));
      if (!sel.startsWith('@') && /:hover/.test(sel)) {
        const gated = at.some(
          (h) => h.includes(GATE) || h.includes('prefers-reduced-motion'),
        );
        if (!gated) out.push(`${file}: ${sel.replace(/\s+/g, ' ')}`);
      }
      head = '';
    } else if (ch === ';') {
      head = '';
    } else head += ch;
  }
  return out;
}

describe('hover gating', () => {
  it('has no ungated :hover rule in any stylesheet', () => {
    const bad = cssFiles(root).flatMap((f) =>
      ungatedHover(readFileSync(f, 'utf8'), f.slice(root.length)),
    );
    expect(bad).toEqual([]);
  });

  it('catches an ungated rule and passes a gated one', () => {
    expect(ungatedHover('.a:hover { color: red; }', 'x.css')).toHaveLength(1);
    expect(
      ungatedHover(`@media ${GATE} { .a:hover { color: red; } }`, 'x.css'),
    ).toEqual([]);
    expect(
      ungatedHover('@media (max-width: 1px) { .a:hover { top: 0; } }', 'x.css'),
    ).toHaveLength(1);
  });
});
