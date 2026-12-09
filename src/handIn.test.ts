import { describe, expect, it } from 'vitest';
import {
  handInHref,
  handInIds,
  readHandIn,
  restoreHandIn,
  withoutHandIn,
} from './handIn';
import type { HandInLink } from './handIn';
import { freshStart } from './challengeWorkspace';
import { buildShareUrl, decodeTopology } from './share';
import { designTopology } from './share/replayLink';
import { packTopology, unpackTopology } from './share/wire';
import type { Challenge } from './sim/challenge';
import { challengeById, CHALLENGES } from './sim/challenges';
import { INCIDENT_BRIEFS } from './sim/incidents';
import { designKey, judge, judgedTopology } from './sim/judge';
import type { Verdict } from './sim/judge';
import { defaultConfig } from './sim/presets';
import type { NodeKind, Topology } from './sim/types';

/**
 * A hand-in link carries a design and which brief it attempts. Opened, the
 * brief is checked again from the design alone, so whatever it says has to
 * be what the check said on the machine that handed it in.
 */

const BRIEFS: readonly Challenge[] = [...CHALLENGES, ...INCIDENT_BRIEFS];

function brief(id: string): Challenge {
  const c = challengeById(id);
  if (!c) throw new Error(`no brief ${id}`);
  return c;
}

/** The design as the far side of a link sees it, before anything is put back. */
function overTheWire(design: Topology): Topology {
  const back = unpackTopology(packTopology(designTopology(design)));
  if (!back) throw new Error('did not unpack');
  return back;
}

/** Through a hand-in link and back, as opening one does. */
function handedIn(challenge: Challenge, design: Topology): Topology {
  const link = readHandIn(
    new URL(handInHref('https://breakscale.test/', challenge, design)).search,
  );
  if (!link) throw new Error('no hand-in on the link');
  const opened = restoreHandIn(link, overTheWire(design));
  if (!opened.ok) throw new Error(`could not open: ${opened.reason}`);
  return opened.topology;
}

function said(v: Verdict): string {
  return v.status === 'unjudgeable' ? `unjudgeable: ${v.why.reason}` : v.status;
}

const hold = brief('hold-the-line');
const s3 = brief('incident-s3-2017');

const add = (t: Topology, id: string, kind: NodeKind, x: number, y: number) => {
  t.nodes.push({ id, kind, label: id, x, y, config: { ...defaultConfig(kind) } });
};
const wire = (t: Topology, from: string, to: string) => {
  t.edges.push({ id: `${from}->${to}`, from, to, weight: 1 });
};
const unwire = (t: Topology, from: string, to: string) => {
  t.edges = t.edges.filter((e) => !(e.from === from && e.to === to));
};

describe('a hand-in link', () => {
  it.each(BRIEFS.map((c) => [c.id, c] as const))(
    'puts back %s as it starts, the same design to the check',
    (_, c) => {
      const design = freshStart(c);
      const local = judgedTopology(c, design);
      const opened = judgedTopology(c, handedIn(c, design));
      expect(opened.unjudgeable).toEqual(local.unjudgeable);
      expect(designKey(c, opened.topology)).toBe(designKey(c, local.topology));
    },
  );

  /*
   * The four designs the plain link got wrong. Without the brief's ids a
   * real fix read as over budget, a shortcut was refused only by the budget,
   * and the S3 fix could not be judged because its fault named a node the
   * link had renamed.
   */
  it.each([
    [
      'hold-the-line with the database given room',
      hold,
      (t: Topology) => {
        t.nodes.find((n) => n.id === 'db')!.config.capacity = 10;
      },
      'passed',
    ],
    [
      'hold-the-line with the client calling the database',
      hold,
      (t: Topology) => {
        t.nodes.find((n) => n.id === 'db')!.config.capacity = 10;
        wire(t, t.nodes.find((n) => n.kind === 'client')!.id, 'db');
      },
      'unjudgeable: connection-added',
    ],
    [
      'hold-the-line with the database cut off',
      hold,
      (t: Topology) => {
        unwire(t, t.edges.find((e) => e.to === 'db')!.from, 'db');
      },
      'unjudgeable: component-missing',
    ],
    [
      'the S3 incident with a second region behind a router',
      s3,
      (t: Topology) => {
        add(t, 'router', 'region', 450, 450);
        add(t, 's3b', 'objectstore', 600, 450);
        unwire(t, 'console', 's3');
        wire(t, 'console', 'router');
        wire(t, 'router', 's3');
        wire(t, 'router', 's3b');
      },
      'passed',
    ],
  ])('says the same about %s', (_, c, edit, expected) => {
    const design = freshStart(c);
    edit(design);
    expect(said(judge(c, design))).toBe(expected);
    expect(said(judge(c, handedIn(c, design)))).toBe(expected);
  });

  it('keeps a component the reader added, under an id of its own', () => {
    const design = freshStart(hold);
    add(design, 'db', 'cache', 0, 0);
    // A repeat of a brief id is the reader's own node, so the new one has
    // to move aside for the brief's database to come back as `db`.
    design.nodes[design.nodes.length - 1]!.id = 'cache-9';
    const opened = handedIn(hold, design);
    expect(opened.nodes.map((n) => n.kind)).toEqual(design.nodes.map((n) => n.kind));
    expect(new Set(opened.nodes.map((n) => n.id)).size).toBe(opened.nodes.length);
    expect(opened.nodes.find((n) => n.kind === 'db')?.id).toBe('db');
  });

  it('drops the schedule and seed the link carried, and plays the brief’s', () => {
    const c = s3;
    const design = { ...freshStart(c), seed: 7 };
    const opened = handedIn(c, design);
    expect(opened.seed).toBeUndefined();
    expect(opened.faults).toEqual(c.faults);
  });

  it('opens from a real design link', async () => {
    const design = freshStart(hold);
    design.nodes.find((n) => n.id === 'db')!.config.capacity = 10;
    const href = handInHref(
      await buildShareUrl(designTopology(design), 'https://breakscale.test/'),
      hold,
      design,
    );
    const url = new URL(href);
    const decoded = await decodeTopology(url.hash);
    if (decoded.status !== 'ok') throw new Error(decoded.status);
    const opened = restoreHandIn(readHandIn(url.search)!, decoded.topology);
    if (!opened.ok) throw new Error(opened.reason);
    expect(designKey(hold, judgedTopology(hold, opened.topology).topology)).toBe(
      designKey(hold, judgedTopology(hold, design).topology),
    );
  });
});

describe('reading one', () => {
  it('needs all three parameters', () => {
    expect(readHandIn('?challenge=hold-the-line&v=2')).toBeNull();
    expect(readHandIn('?challenge=hold-the-line&ids=0.1.2')).toBeNull();
    expect(readHandIn('?v=2&ids=0.1.2')).toBeNull();
    expect(readHandIn('?challenge=hold-the-line&v=2&ids=0.x.2')).toEqual({
      challengeId: 'hold-the-line',
      version: 2,
      ids: [0, null, 2],
    });
  });

  it('names each starting component by where it is, or x where it is gone', () => {
    const design = freshStart(hold);
    const ids = handInIds(hold, design).split('.');
    expect(ids).toEqual(design.nodes.map((_, i) => String(i)));
    const db = design.nodes.findIndex((n) => n.id === 'db');
    design.nodes.splice(db, 1);
    expect(handInIds(hold, design).split('.')[db]).toBe('x');
  });

  it('takes its parameters off and leaves the rest', () => {
    expect(
      withoutHandIn(
        'https://breakscale.test/?s=abc&challenge=hold-the-line&v=2&ids=0.1#k=z',
      ),
    ).toBe('https://breakscale.test/?s=abc&challenge=hold-the-line#k=z');
  });
});

describe('opening one that does not fit', () => {
  const design = overTheWire(freshStart(hold));
  const good = readHandIn(
    new URL(handInHref('https://breakscale.test/', hold, freshStart(hold))).search,
  )!;
  const open = (patch: Partial<HandInLink>) =>
    restoreHandIn({ ...good, ...patch }, design);
  const db = design.nodes.findIndex((n) => n.kind === 'db');
  const client = design.nodes.findIndex((n) => n.kind === 'client');

  it('opens the link as made', () => {
    expect(open({}).ok).toBe(true);
  });

  it('knows no such brief', () => {
    expect(open({ challengeId: 'not-a-brief' })).toEqual({
      ok: false,
      reason: 'unknown',
    });
  });

  it('says a brief changed since rather than judge the new one', () => {
    expect(open({ version: hold.version + 1 })).toMatchObject({
      ok: false,
      reason: 'changed',
    });
  });

  it.each([
    ['a map one entry short', { ids: good.ids.slice(1) }],
    [
      'a component pointed at a node of another kind',
      {
        ids: good.ids.map((at) => (at === db ? client : at)),
      },
    ],
    [
      'an index past the last node',
      { ids: good.ids.map((at) => (at === db ? 99 : at)) },
    ],
    [
      'an index that is not a number',
      { ids: good.ids.map((at) => (at === db ? Number.NaN : at)) },
    ],
    ['a version that is not a number', { version: Number.NaN }],
  ])('refuses %s', (_, patch) => {
    expect(open(patch)).toMatchObject({ ok: false, reason: 'unreadable' });
  });

  it('refuses two components of one kind pointed at the same node', () => {
    // Lose a region starts with two services, so only the repeat gives it away.
    const region = brief('lose-a-region');
    const start = freshStart(region);
    const link = readHandIn(
      new URL(handInHref('https://breakscale.test/', region, start)).search,
    )!;
    const us = start.nodes.findIndex((n) => n.id === 'us-api');
    const eu = start.nodes.findIndex((n) => n.id === 'eu-api');
    const twice = link.ids.map((at) => (at === eu ? us : at));
    expect(restoreHandIn(link, overTheWire(start)).ok).toBe(true);
    expect(restoreHandIn({ ...link, ids: twice }, overTheWire(start))).toMatchObject({
      ok: false,
      reason: 'unreadable',
    });
  });
});
