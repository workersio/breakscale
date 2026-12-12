// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import App from './App';
import * as share from './share';
import { seal } from './share/crypto';
import { makeNode } from './sim/presets';

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

it.each(['example', 'edit', 'none'] as const)(
  'delayed stored link after %s',
  async (action) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('crypto', webcrypto);
    vi.stubEnv('VITE_SHARE_API', 'https://store.test');
    localStorage.clear();
    const topology = {
      nodes: [{ ...makeNode('service', 0, 0), label: 'Stored link marker' }],
      edges: [],
    };
    const { blob, key } = await seal(await share.encodeBytes(topology));
    window.history.replaceState(
      null,
      '',
      `/?s=review-bs08#k=${Buffer.from(key).toString('base64url')}`,
    );
    const response = deferred();
    const fetchMock = vi.fn(async () => {
      await response.promise;
      return new Response(blob);
    });
    vi.stubGlobal('fetch', fetchMock);
    const decoded = deferred();
    const decodeBytes = share.decodeBytes;
    const decode = vi.spyOn(share, 'decodeBytes').mockImplementation(async (bytes) => {
      const result = await decodeBytes(bytes);
      decoded.resolve();
      return result;
    });
    const canvasContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(null);
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const ids = () =>
      [...host.querySelectorAll('[data-hit="node"]')].map((node) =>
        node.getAttribute('data-id'),
      );
    function press(el: HTMLElement | null): void {
      if (!el) throw new Error('Missing control');
      act(() => {
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            button: 0,
            buttons: 1,
            pointerId: 1,
            isPrimary: true,
            pointerType: 'mouse',
          }),
        );
        el.dispatchEvent(
          new PointerEvent('pointerup', {
            bubbles: true,
            button: 0,
            pointerId: 1,
            isPrimary: true,
            pointerType: 'mouse',
          }),
        );
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
      });
    }
    function named(name: string): HTMLElement | null {
      return (
        [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find(
          (el) =>
            el.getAttribute('aria-label') === name ||
            el.textContent?.trim() === name ||
            el.querySelector('.ex-item-name')?.textContent === name,
        ) ?? null
      );
    }
    try {
      await act(async () => root.render(<App />));
      expect(fetchMock).toHaveBeenCalledWith(
        'https://store.test/v1/review-bs08',
        expect.anything(),
      );
      if (action === 'example') {
        press(named('Menu'));
        press(named('Examples'));
        press(named('Load balanced'));
        expect(window.location.search).toBe('?example=load-balanced');
      }
      if (action === 'edit') {
        const originalIds = ids();
        press(host.querySelector<HTMLElement>('[data-hit="node"]'));
        press(host.querySelector<HTMLElement>('.ins-delete'));
        expect(ids()).toEqual(originalIds.slice(1));
      }
      const before = ids();
      expect(before).not.toContain('service-1');
      await act(async () => {
        response.resolve();
        await decoded.promise;
      });
      const toast = host.querySelector('.app-toast')?.textContent;
      console.log(JSON.stringify({ action, before, after: ids(), toast }));
      expect(ids()).toEqual(action === 'none' ? ['service-1'] : before);
    } finally {
      act(() => root.unmount());
      host.remove();
      window.history.replaceState(null, '', '/');
      decode.mockRestore();
      canvasContext.mockRestore();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  },
);
