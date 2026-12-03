import { defaultConfig } from '../../sim/presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode, Topology } from '../../sim/types';
import { layoutTopology } from './layout';

/* ------------------------------------------------------------------ *
 * The notification system, one design per step, each built from the one
 * before. Ids are fixed so a part keeps its identity as the design grows.
 *
 * The arithmetic, so the lesson is not an accident:
 *   senders       200 a second, split push 50%, text 20%, email 30%
 *   notify        32 slots / 4ms of its own work
 *   a provider    16 slots / 40ms is 400 a second when healthy
 *   a slow one    16 slots / 400ms is 40 a second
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

function edge(from: string, to: string, weight = 1): SimEdge {
  return { id: `${from}->${to}`, from, to, weight };
}

export const SENDERS_RPS = 200;
const SENDERS: Partial<NodeConfig> = { rps: SENDERS_RPS, timeoutMs: 2000 };
const NOTIFY: Partial<NodeConfig> = {
  capacity: 32,
  serviceMs: 4,
  serviceCv: 0.4,
  queueLimit: 64,
};
const PROVIDER: Partial<NodeConfig> = {
  capacity: 16,
  serviceMs: 40,
  serviceCv: 0.4,
  queueLimit: 32,
  errorRate: 0.01,
};
/** The slowed provider of step two: its ceiling is just under what senders ask for. */
export const SLOW_PROVIDER_MS = 100;
const QUEUE: Partial<NodeConfig> = { serviceMs: 1, serviceCv: 0.2, queueLimit: 4000 };
const WORKER: Partial<NodeConfig> = { capacity: 16, serviceMs: 1, serviceCv: 0.3 };
const ROUTER: Partial<NodeConfig> = { capacity: 64, serviceMs: 1, serviceCv: 0.2 };
/** Push is half of what is sent, text a fifth, email the rest. Unequal on purpose. */
const SHARE = { push: 5, sms: 2, email: 3 } as const;
const CHANNEL_PROVIDER: Partial<NodeConfig> = {
  capacity: 32,
  serviceMs: 40,
  serviceCv: 0.4,
  queueLimit: 64,
};
/** Email is the slow one in step three: 600ms a call. */
export const SLOW_EMAIL_MS = 600;
const SHARED_WORKER: Partial<NodeConfig> = {
  capacity: 16,
  serviceMs: 1,
  serviceCv: 0.3,
};
const CHANNEL_WORKER: Partial<NodeConfig> = {
  capacity: 8,
  serviceMs: 1,
  serviceCv: 0.3,
};
/** The email provider that fails some calls, from step four on. */
export const FLAKY_ERROR_RATE = 0.18;
const RETRYQ: Partial<NodeConfig> = {
  capacity: 16,
  serviceMs: 3,
  serviceCv: 0.3,
  queueLimit: 2000,
  timeoutMs: 1000,
  retries: 2,
};
/** Step five: the sender gives up on an answer sooner than the provider's slowest. */
export const IMPATIENT_MS = 70;
const REPEAT_PROVIDER: Partial<NodeConfig> = {
  capacity: 32,
  serviceMs: 50,
  serviceCv: 0.6,
  queueLimit: 64,
  errorRate: 0,
  chargeable: 1,
};
const PHONE: Partial<NodeConfig> = {
  capacity: 64,
  serviceMs: 1,
  serviceCv: 0.2,
  queueLimit: 128,
};
/** Step six: a campaign. Short bursts far above the normal rate. */
export const CAMPAIGN: Partial<NodeConfig> = {
  traffic: 'spike',
  trafficPeriodS: 6,
};
export const CAMPAIGN_RPS = 600;
const SHEDDER: Partial<NodeConfig> = {
  rateLimitRps: 1000,
  burst: 300,
  lowPriorityShare: 0.5,
  priorityReserve: 0.4,
};

function configOf(t: Topology, id: string, patch: Partial<NodeConfig>): Topology {
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === id ? { ...n, config: { ...n.config, ...patch } } : n,
    ),
  };
}

function build(nodes: SimNode[], edges: SimEdge[]): Topology {
  return layoutTopology({ nodes, edges });
}

/** Step one: senders and the notification service, with nobody to send to yet. */
export function startDesign(): Topology {
  return build(
    [
      node('client', 'client', 'Sending apps', SENDERS),
      node('notify', 'service', 'Notify service', NOTIFY),
    ],
    [edge('client', 'notify')],
  );
}

/** Step one's button: the service calls the provider and waits for its answer. */
export function withProvider(t: Topology): Topology {
  return layoutTopology({
    ...t,
    nodes: [...t.nodes, node('provider', 'service', 'Provider', PROVIDER)],
    edges: [...t.edges, edge('notify', 'provider')],
  });
}

/** Step two opens with the provider slow enough that it cannot keep up. */
export function withSlowProvider(t: Topology): Topology {
  return configOf(t, 'provider', { serviceMs: SLOW_PROVIDER_MS });
}

/** Step two's button: a line and a worker between the service and the provider. */
export function withQueue(t: Topology): Topology {
  return layoutTopology({
    ...t,
    nodes: [
      ...t.nodes,
      node('queue', 'queue', 'Queue', QUEUE),
      node('worker', 'worker', 'Worker', WORKER),
    ],
    edges: [
      ...t.edges.filter((e) => e.id !== 'notify->provider'),
      edge('notify', 'queue'),
      edge('queue', 'worker'),
      edge('worker', 'provider'),
    ],
  });
}

/**
 * Step three opens with all three channels behind ONE line and one pool of
 * workers, and the email provider slow. The router stands for the worker
 * finding out which channel a message is for.
 */
export function sharedChannels(t: Topology): Topology {
  const client = t.nodes.find((n) => n.id === 'client')!;
  const notify = t.nodes.find((n) => n.id === 'notify')!;
  return build(
    [
      client,
      notify,
      node('queue', 'queue', 'One shared queue', QUEUE),
      node('worker', 'worker', 'Shared workers', SHARED_WORKER),
      node('router', 'lb', 'Channel router', ROUTER),
      node('prov-push', 'service', 'Push provider', CHANNEL_PROVIDER),
      node('prov-sms', 'service', 'Text provider', CHANNEL_PROVIDER),
      node('provider', 'service', 'Email provider', {
        ...CHANNEL_PROVIDER,
        serviceMs: SLOW_EMAIL_MS,
      }),
    ],
    [
      edge('client', 'notify'),
      edge('notify', 'queue'),
      edge('queue', 'worker'),
      edge('worker', 'router'),
      edge('router', 'prov-push', SHARE.push),
      edge('router', 'prov-sms', SHARE.sms),
      edge('router', 'provider', SHARE.email),
    ],
  );
}

/** Step three's button: a line and a worker of their own for each channel. */
export function splitChannels(t: Topology): Topology {
  const keep = (id: string) => t.nodes.find((n) => n.id === id)!;
  return build(
    [
      keep('client'),
      keep('notify'),
      node('router', 'lb', 'Channel router', ROUTER),
      node('q-push', 'queue', 'Push queue', QUEUE),
      node('w-push', 'worker', 'Push workers', CHANNEL_WORKER),
      keep('prov-push'),
      node('q-sms', 'queue', 'Text queue', QUEUE),
      node('w-sms', 'worker', 'Text workers', CHANNEL_WORKER),
      keep('prov-sms'),
      node('q-email', 'queue', 'Email queue', QUEUE),
      node('w-email', 'worker', 'Email workers', CHANNEL_WORKER),
      keep('provider'),
    ],
    [
      edge('client', 'notify'),
      edge('notify', 'router'),
      edge('router', 'q-push', SHARE.push),
      edge('router', 'q-sms', SHARE.sms),
      edge('router', 'q-email', SHARE.email),
      edge('q-push', 'w-push'),
      edge('w-push', 'prov-push'),
      edge('q-sms', 'w-sms'),
      edge('w-sms', 'prov-sms'),
      edge('q-email', 'w-email'),
      edge('w-email', 'provider'),
    ],
  );
}

/** Step four opens with a healthy-speed email provider that fails some of its calls. */
export function flakyEmail(t: Topology): Topology {
  return configOf(t, 'provider', {
    serviceMs: CHANNEL_PROVIDER.serviceMs,
    errorRate: FLAKY_ERROR_RATE,
  });
}

/** Step four's button: the email line becomes a retry queue. */
export function withRetryQueue(t: Topology): Topology {
  const gone = new Set(['q-email', 'w-email']);
  return layoutTopology({
    ...t,
    nodes: [
      ...t.nodes.filter((n) => !gone.has(n.id)),
      node('retryq', 'retryqueue', 'Email retry queue', RETRYQ),
    ],
    edges: [
      ...t.edges.filter((e) => !gone.has(e.from) && !gone.has(e.to)),
      edge('router', 'retryq', SHARE.email),
      edge('retryq', 'provider'),
    ],
  });
}

/**
 * Step five opens with a provider whose answers sometimes come back later
 * than the retry queue will wait, and a phone behind it that counts every
 * send it is asked to make.
 */
export function slowAnswers(t: Topology): Topology {
  const next = configOf(configOf(t, 'provider', REPEAT_PROVIDER), 'retryq', {
    timeoutMs: IMPATIENT_MS,
  });
  return layoutTopology({
    ...next,
    nodes: [...next.nodes, node('phone', 'service', 'Recipient phone', PHONE)],
    edges: [...next.edges, edge('provider', 'phone')],
  });
}

/** Step five's button: the provider remembers every message ID it has finished. */
export function withKeys(t: Topology): Topology {
  return configOf(t, 'provider', { idempotencyKeys: 1 });
}

/** A campaign: the senders' load comes in bursts. */
export function withCampaign(t: Topology): Topology {
  return configOf(configOf(t, 'client', { rps: CAMPAIGN_RPS }), 'client', CAMPAIGN);
}

/** Step six's button: a load shedder in front of the notify service. */
export function withShedder(t: Topology): Topology {
  return layoutTopology({
    ...t,
    nodes: [...t.nodes, node('shedder', 'loadshedder', 'Load shedder', SHEDDER)],
    edges: [
      ...t.edges.filter((e) => e.id !== 'client->notify'),
      edge('client', 'shedder'),
      edge('shedder', 'notify'),
    ],
  });
}
