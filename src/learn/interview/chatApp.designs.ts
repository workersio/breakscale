import { defaultConfig } from '../../sim/presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode, Topology } from '../../sim/types';
import { layoutTopology } from './layout';

/* ------------------------------------------------------------------ *
 * The chat app, one design per step, each built from the one before.
 *
 * Ids are fixed so a part keeps its identity as the design grows.
 *
 * The arithmetic, so the lesson is not an accident:
 *   gateway: 400 connection slots, each held 4 s, so it fills at 100 new
 *            connections a second (400 / 4).
 *   store:   8 slots / 15 ms, about 530 writes a second of its own work.
 *   a group has five members, so one message becomes five deliveries.
 * ------------------------------------------------------------------ */

function node(
  id: string,
  kind: NodeKind,
  label: string,
  overrides: Partial<NodeConfig> = {},
): SimNode {
  return {
    id,
    kind,
    label,
    x: 0,
    y: 0,
    config: { ...defaultConfig(kind), ...overrides },
  };
}

function edge(from: string, to: string): SimEdge {
  return { id: `${from}->${to}`, from, to, weight: 1 };
}

const GATEWAY: Partial<NodeConfig> = {
  capacity: 400,
  serviceMs: 5,
  serviceCv: 0.3,
  connectionMs: 4000,
};
const CHAT: Partial<NodeConfig> = {
  capacity: 256,
  serviceMs: 10,
  serviceCv: 0.4,
  queueLimit: 512,
};
/** Answers as soon as a message is in memory and writes it to disk later. */
export const ANSWER_FIRST_MS = 1500;
const STORE: Partial<NodeConfig> = {
  capacity: 32,
  serviceMs: 15,
  serviceCv: 0.5,
  queueLimit: 256,
  readFraction: 0,
};
const RECEIVER: Partial<NodeConfig> = {
  capacity: 4,
  serviceMs: 20,
  serviceCv: 0.4,
  queueLimit: 32,
};
const INBOX: Partial<NodeConfig> = { queueLimit: 4000 };
const WORKER: Partial<NodeConfig> = {
  capacity: 8,
  serviceMs: 50,
  serviceCv: 0.4,
  queueLimit: 64,
};
const HISTORY: Partial<NodeConfig> = {
  serviceMs: 40,
  serviceCv: 0.5,
  queueLimit: 32,
  shardCount: 4,
  shardCapacity: 2,
  hotKeyFraction: 0.7,
  readFraction: 0,
};

/** How long a sender waits for a delivery before giving up: chat is not instant-or-fail. */
const PATIENCE_MS = 15000;
/** Normal evening: people connect at a steady pace. */
export const CALM_RPS = 20;
/** Everyone connects at once: more than the gateway can hold. */
export const BUSY_RPS = 120;
/** Messages a second through the rest of the lesson. */
export const MESSAGE_RPS = 30;
/** Members in the group, and so deliveries for each message. */
export const MEMBERS = 5;

export function startDesign(): Topology {
  return layoutTopology({
    nodes: [
      node('people', 'client', 'Chat users', { rps: CALM_RPS, timeoutMs: PATIENCE_MS }),
      node('gw', 'websocket', 'WebSocket gateway', GATEWAY),
      node('chat', 'service', 'Chat service', CHAT),
    ],
    edges: [edge('people', 'gw'), edge('gw', 'chat')],
  });
}

function withNodes(
  t: Topology,
  nodes: SimNode[],
  edges: SimEdge[],
  drop: string[] = [],
): Topology {
  const gone = new Set(drop);
  return layoutTopology({
    ...t,
    nodes: [...t.nodes, ...nodes],
    edges: [...t.edges.filter((e) => !gone.has(e.id)), ...edges],
  });
}

export function configOf(
  t: Topology,
  id: string,
  patch: Partial<NodeConfig>,
): Topology {
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === id ? { ...n, config: { ...n.config, ...patch } } : n,
    ),
  };
}

/** Step 2 opens on a calm load that the gateway can hold. */
export function calmDown(t: Topology): Topology {
  return configOf(t, 'people', { rps: MESSAGE_RPS });
}

/** A store behind the chat service that answers before it has saved to disk. */
export function withFastStore(t: Topology): Topology {
  return withNodes(
    t,
    [node('store', 'db', 'Message store', { ...STORE, flushEveryMs: ANSWER_FIRST_MS })],
    [edge('chat', 'store')],
  );
}

/** The store saves each message to disk before it answers. */
export function saveFirst(t: Topology): Topology {
  return configOf(t, 'store', { flushEveryMs: 0 });
}

const RECEIVER_IDS = Array.from({ length: MEMBERS }, (_, i) => `member${i + 1}`);

/** A topic after the chat service, with one delivery path per group member. */
export function withGroup(t: Topology): Topology {
  return withNodes(
    t,
    [
      node('topic', 'pubsub', 'Group topic'),
      ...RECEIVER_IDS.map((id, i) =>
        node(id, 'service', `Member ${i + 1} delivery`, RECEIVER),
      ),
    ],
    [edge('chat', 'topic'), ...RECEIVER_IDS.map((id) => edge('topic', id))],
  );
}

/**
 * A busy group chat, sending in short waves over connections that are already
 * open. A wave is four times the base for a tenth of the cycle.
 */
export function withBurst(t: Topology): Topology {
  return withNodes(
    t,
    [
      node('busy', 'client', 'Busy group chat', {
        rps: 20,
        timeoutMs: PATIENCE_MS,
        traffic: 'herd',
        trafficPeriodS: 4,
        herdSize: 250,
        herdSpreadMs: 1000,
      }),
    ],
    [edge('busy', 'chat')],
  );
}

/** An inbox queue and a worker between the chat service and the topic. */
export function withInbox(t: Topology): Topology {
  return withNodes(
    t,
    [
      node('inbox', 'queue', 'Inbox queue', INBOX),
      node('worker', 'worker', 'Delivery worker', WORKER),
    ],
    [edge('chat', 'inbox'), edge('inbox', 'worker'), edge('worker', 'topic')],
    ['chat->topic'],
  );
}

/** The busy chat now sends at a steady pace, so the store sees one even load. */
export function steadyBusy(t: Topology): Topology {
  return configOf(t, 'busy', { traffic: 'steady', rps: 100 });
}

/** History is split into four stores by chat, and one chat takes most of the writes. */
export function withHistory(t: Topology): Topology {
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === 'store'
        ? {
            ...n,
            kind: 'shard' as const,
            label: 'Message history',
            config: { ...defaultConfig('shard'), ...HISTORY },
          }
        : n,
    ),
  };
}

export { RECEIVER_IDS };
