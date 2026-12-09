// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import Canvas from './Canvas';
import { PRESETS } from '../sim/presets';

/**
 * The "Here" tag and a correctness label ("Old read: k6") sit in the same
 * spot above a part. When a part carries the label, the label names it, so
 * the tag gives way instead of covering it. The ring stays either way.
 */

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
});

function draw(marks?: ReadonlyMap<string, string>): void {
  const preset = PRESETS.find((p) => p.id === 'read-replicas');
  if (!preset) throw new Error('no read-replicas preset');
  const store = preset.topology.nodes.find((n) => n.kind === 'replica');
  if (!store) throw new Error('no replica set');
  act(() =>
    root.render(
      <Canvas
        topology={preset.topology}
        snapshot={null}
        selectedIds={new Set()}
        onSelectionChange={() => {}}
        onMoveNode={() => {}}
        onConnect={() => {}}
        onDeleteSelection={() => {}}
        onDropNode={() => {}}
        spotlightId={store.id}
        spotlightKey={1}
        violationMarks={marks ? new Map([[store.id, marks.get('label')!]]) : undefined}
      />,
    ),
  );
}

const tag = () => container.querySelector('.cv-spotlight-label')?.textContent ?? null;
const ring = () => container.querySelector('.cv-spotlight-ring');

describe('the spotlight on a part with a correctness label', () => {
  it('shows the Here tag on a part with no label', () => {
    draw();
    expect(ring()).not.toBeNull();
    expect(tag()).toBe('Here');
  });

  it('keeps the ring but drops the tag when the part is labelled', () => {
    draw(new Map([['label', 'Old read: k6']]));
    expect(ring()).not.toBeNull();
    expect(tag()).toBeNull();
    expect(container.textContent).toContain('Old read: k6');
  });
});
