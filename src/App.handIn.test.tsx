// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import App from './App';
import { CHALLENGES_KEY, freshStart } from './challengeWorkspace';
import { handInHref, readHandIn, restoreHandIn } from './handIn';
import { decodeTopology, encodeTopology } from './share';
import { designTopology } from './share/replayLink';
import { challengeById } from './sim/challenges';
import { makeNode } from './sim/presets';
import type { Topology } from './sim/types';

/**
 * Handing in a brief. The link opens the brief with the design on its
 * canvas and checks it there, and nothing the reader has of their own, their
 * design, their attempt at the brief or their record of passing it, is
 * written over unless they change the design they were handed.
 */

class FakePointerEvent extends MouseEvent {
  pointerId: number;
  pointerType: string;
  isPrimary: boolean;
  constructor(
    type: string,
    init: MouseEventInit & { pointerId?: number; pointerType?: string } = {},
  ) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
    this.pointerType = init.pointerType ?? 'mouse';
    this.isPrimary = true;
  }
}

const SESSION_KEY = 'breakscale.session.v1';

function ownDesign(): Topology {
  const client = { ...makeNode('client', 0, 0), id: 'mine-client', label: 'My client' };
  const svc = { ...makeNode('service', 240, 0), id: 'mine-svc', label: 'My service' };
  return {
    nodes: [client, svc],
    edges: [{ id: 'mine-client->mine-svc', from: client.id, to: svc.id, weight: 1 }],
  };
}

let container: HTMLDivElement;
let root: Root;

function mount(): void {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<App />));
}

function unmount(): void {
  act(() => root.unmount());
  container.remove();
}

function press(el: Element): void {
  const at = { bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: 5 };
  act(() => {
    el.dispatchEvent(new FakePointerEvent('pointerdown', { ...at, buttons: 1 }));
    el.dispatchEvent(new MouseEvent('mousedown', { ...at, buttons: 1 }));
  });
  act(() => {
    el.dispatchEvent(new FakePointerEvent('pointerup', { ...at, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('mouseup', { ...at, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('click', { ...at, buttons: 0 }));
  });
}

function byName(name: string): HTMLElement | null {
  return (
    [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find(
      (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
    ) ?? null
  );
}

function must(name: string): HTMLElement {
  const el = byName(name);
  if (!el) throw new Error(`no control named ${name}`);
  return el;
}

const wait = (ms: number) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

async function until(done: () => boolean, ms = 10_000): Promise<void> {
  for (let waited = 0; waited < ms && !done(); waited += 25) await wait(25);
}

const panel = () => document.querySelector('section.chal');
const chip = () => document.querySelector('.chal-chip')?.textContent ?? null;
const toast = () => document.querySelector('.app-toast')?.textContent ?? null;
const canvasIds = () =>
  [...document.querySelectorAll('[data-hit="node"]')].map((n) =>
    n.getAttribute('data-id'),
  );
const storedSession = () =>
  JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as {
    topology: Topology;
  } | null;
const storedChallenges = () =>
  JSON.parse(localStorage.getItem(CHALLENGES_KEY) ?? 'null') as {
    attempts: Record<string, { topology: Topology }>;
    progress: Record<string, unknown>;
  } | null;

const hold = challengeById('hold-the-line')!;

/** Hold the line with the room it needs: a design that passes. */
function fixed(): Topology {
  const t = freshStart(hold);
  t.nodes.find((n) => n.id === 'db')!.config.capacity = 10;
  return t;
}

/** The address a hand-in of `design` has, as a link with no store builds it. */
async function handInUrl(design: Topology, version = hold.version): Promise<string> {
  const href = new URL(handInHref(`${window.location.origin}/`, hold, design));
  href.searchParams.set('v', String(version));
  return `${href.pathname}${href.search}#${await encodeTopology(designTopology(design))}`;
}

async function openHandIn(design: Topology, version?: number): Promise<void> {
  window.history.replaceState(null, '', await handInUrl(design, version));
  mount();
  await until(() => toast()?.startsWith('Opened') ?? false);
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  vi.stubGlobal('PointerEvent', FakePointerEvent);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('offline'))),
  );
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({ topology: ownDesign(), rps: 50, presetId: null }),
  );
});

afterEach(() => {
  if (container?.isConnected) unmount();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('opening a hand-in link', () => {
  it('opens the brief with the design on it, and checks it here', async () => {
    const design = fixed();
    await openHandIn(design);
    expect(toast()).toBe(
      `Opened a design handed in for ${hold.name}. The check runs here, on this machine.`,
    );
    expect(panel()?.textContent).toContain(hold.name);
    expect(panel()?.textContent).toContain('Handed in from a link.');
    // The brief's own ids are back, which is what the check finds them by.
    expect(canvasIds()).toEqual(design.nodes.map((n) => n.id));
    await until(() => chip() === 'Passed');
    expect(chip()).toBe('Passed');
    // Someone else's pass is not handed on.
    expect(byName('Hand in')).toBeNull();
    // The link stays, so a reload opens it again.
    expect(window.location.hash).not.toBe('');
  });

  it('writes nothing over the reader’s design, attempt or record', async () => {
    const theirs = freshStart(hold);
    localStorage.setItem(
      CHALLENGES_KEY,
      JSON.stringify({
        active: null,
        attempts: {
          [hold.id]: { version: hold.version, topology: theirs, hintsShown: 0 },
        },
        progress: {},
      }),
    );
    await openHandIn(fixed());
    await until(() => chip() === 'Passed');
    await wait(600);
    expect(storedChallenges()?.attempts[hold.id]?.topology).toEqual(theirs);
    expect(storedChallenges()?.progress[hold.id]).toBeUndefined();

    // Watching one of the check's runs changes nothing about the design.
    press(must('Details'));
    press(
      [...document.querySelectorAll('button')].find((b) =>
        b.textContent?.startsWith('Watch run'),
      )!,
    );
    await wait(600);
    expect(panel()?.textContent).toContain('Handed in from a link.');
    expect(storedChallenges()?.attempts[hold.id]?.topology).toEqual(theirs);

    press(must('Back to my design'));
    await wait(600);
    expect(canvasIds()).toEqual(['mine-client', 'mine-svc']);
    expect(storedSession()?.topology).toEqual(ownDesign());
    expect(storedChallenges()?.attempts[hold.id]?.topology).toEqual(theirs);
    // Left, the link goes, so a reload does not open it over the design.
    expect(window.location.hash).toBe('');
    expect(window.location.search).toBe('');
  });

  it('becomes the reader’s attempt once they change it, and the link goes', async () => {
    await openHandIn(fixed());
    press(document.querySelector('[data-hit="node"][data-kind="db"]')!);
    press(document.querySelector('.ins-delete')!);
    await wait(600);
    expect(panel()?.textContent).not.toContain('Handed in from a link.');
    expect(window.location.hash).toBe('');
    expect(window.location.search).toBe(`?challenge=${hold.id}`);
    expect(storedChallenges()?.attempts[hold.id]?.topology.nodes).toHaveLength(
      fixed().nodes.length - 1,
    );
  });

  it('opens a hand-in for an older version of the brief as a plain design', async () => {
    await openHandIn(fixed(), hold.version - 1);
    expect(panel()).toBeNull();
    expect(toast()).toContain(`an earlier version of ${hold.name}`);
    expect(canvasIds()).toHaveLength(fixed().nodes.length);
    await wait(600);
    expect(storedSession()?.topology).toEqual(ownDesign());
  });
});

describe('handing in', () => {
  it('offers the link once the brief passes, and it opens the same design', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    // The reader's own attempt, passing, as if they had made it here.
    localStorage.setItem(
      CHALLENGES_KEY,
      JSON.stringify({
        active: hold.id,
        attempts: {
          [hold.id]: { version: hold.version, topology: fixed(), hintsShown: 0 },
        },
        progress: {},
      }),
    );
    window.history.replaceState(null, '', `/?challenge=${hold.id}`);
    mount();
    expect(byName('Hand in')).toBeNull();
    await until(() => chip() === 'Passed');
    // Passing a brief the reader made is recorded, as ever.
    expect(storedChallenges()?.progress[hold.id]).toBeDefined();

    press(must('Hand in'));
    expect(document.querySelector('.sh-title')?.textContent).toBe('Hand in');
    // The dialog's own button, not the brief's link beside the pass.
    press(document.querySelector('.sh-copy')!);
    await until(() => writeText.mock.calls.length > 0);
    const link = new URL((writeText.mock.calls[0] as unknown as [string])[0]);
    expect(link.searchParams.get('challenge')).toBe(hold.id);
    expect(link.searchParams.get('v')).toBe(String(hold.version));

    const decoded = await decodeTopology(link.hash);
    if (decoded.status !== 'ok') throw new Error(decoded.status);
    const opened = restoreHandIn(readHandIn(link.search)!, decoded.topology);
    expect(opened.ok && opened.topology.nodes.map((n) => n.id)).toEqual(
      fixed().nodes.map((n) => n.id),
    );
  });
});
