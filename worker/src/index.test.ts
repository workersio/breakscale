import { describe, expect, it } from 'vitest';
import worker from './index';

const MAX = 256 * 1024;

function env() {
  return {
    ALLOWED_ORIGINS: 'https://breakscale.tech',
    LINKS: { get: async () => null, put: async () => {} },
    WRITE_LIMIT: { limit: async () => ({ success: true }) },
  } as unknown as Parameters<typeof worker.fetch>[1];
}

function post(body: ReadableStream<Uint8Array>, headers: Record<string, string> = {}) {
  return new Request('https://links.breakscale.tech/v1', {
    method: 'POST',
    headers: {
      Origin: 'https://breakscale.tech',
      'cf-connecting-ip': '198.51.100.1',
      ...headers,
    },
    body,
    // Node's fetch needs this to accept a stream body.
    duplex: 'half',
  } as RequestInit);
}

describe('POST /v1 body cap (BS-H6)', () => {
  it('stops pulling an oversized stream soon after the cap', async () => {
    const chunkSize = 65_536;
    let pulled = 0;
    let chunks = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (chunks >= 10) return c.close();
        chunks++;
        pulled += chunkSize;
        c.enqueue(new Uint8Array(chunkSize));
      },
    });
    const res = await worker.fetch(post(body), env());
    expect(res.status).toBe(413);
    expect(pulled).toBeLessThanOrEqual(MAX + 2 * chunkSize);
  });

  it('refuses a declared oversize Content-Length without reading', async () => {
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (pulled >= 20) return c.close();
        pulled++;
        c.enqueue(new Uint8Array(1024));
      },
    });
    const res = await worker.fetch(
      post(body, { 'content-length': String(MAX + 1) }),
      env(),
    );
    expect(res.status).toBe(413);
    expect(pulled).toBeLessThanOrEqual(1);
  });

  it('still stores a body at the cap and rejects one below the floor', async () => {
    const ok = new Request('https://links.breakscale.tech/v1', {
      method: 'POST',
      headers: { Origin: 'https://breakscale.tech' },
      body: new Uint8Array(MAX),
    });
    expect((await worker.fetch(ok, env())).status).toBe(200);
    const small = new Request('https://links.breakscale.tech/v1', {
      method: 'POST',
      headers: { Origin: 'https://breakscale.tech' },
      body: new Uint8Array(10),
    });
    expect((await worker.fetch(small, env())).status).toBe(400);
  });
});
