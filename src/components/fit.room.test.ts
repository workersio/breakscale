import { describe, expect, it } from 'vitest';
import {
  BAND_BREAKPOINT,
  FIT_MIN_NARROW,
  clearOfChrome,
  easeOut,
  fitClips,
  fitRoom,
  fitViewport,
  lerpView,
  mayRefit,
  reserveBottomBand,
} from './fit';
import type { FitRect, FitView, ScreenBox } from './fit';

const view: FitRect = { left: 236, top: 80, width: 500, height: 600 };
const box = (left: number, top: number, w: number, h: number): ScreenBox => ({
  left,
  top,
  right: left + w,
  bottom: top + h,
});
const size = { w: 800, h: 300 };

describe('reserveBottomBand', () => {
  it('takes the foot up to the highest control in the lower half', () => {
    const key = box(250, 640, 60, 32);
    const zoom = box(560, 620, 160, 42);
    const room = reserveBottomBand(view, [key, zoom]);
    expect(room.top).toBe(view.top);
    expect(room.height).toBe(620 - 8 - view.top);
  });

  it('leaves controls along the top to clearOfChrome', () => {
    const hint = box(300, 90, 200, 32);
    expect(reserveBottomBand(view, [hint])).toBe(view);
  });

  it('ignores a control that is not over the view', () => {
    expect(reserveBottomBand(view, [box(0, 640, 60, 32)])).toBe(view);
  });

  it('returns the view when the band would leave under half of it', () => {
    expect(reserveBottomBand(view, [box(300, 300, 100, 32)])).toBe(view);
  });
});

describe('fitRoom', () => {
  const foot = [box(250, 640, 60, 32), box(560, 620, 160, 42)];

  it('reserves the foot band below the breakpoint', () => {
    const room = fitRoom(view, foot, size, BAND_BREAKPOINT - 1);
    expect(room.top + room.height).toBeLessThanOrEqual(620 - 8);
  });

  it('leaves each control to clearOfChrome at the breakpoint and above', () => {
    expect(fitRoom(view, foot, size, BAND_BREAKPOINT)).toEqual(
      clearOfChrome(view, foot, size),
    );
  });

  it('no control ends up inside the room', () => {
    const room = fitRoom(view, foot, size, 760);
    for (const c of foot) {
      const clear =
        c.bottom <= room.top ||
        c.top >= room.top + room.height ||
        c.right <= room.left ||
        c.left >= room.left + room.width;
      expect(clear).toBe(true);
    }
  });
});

describe('glide maths', () => {
  const a: FitView = { k: 1, x: 0, y: 0 };
  const b: FitView = { k: 0.5, x: 100, y: -40 };

  it('starts and ends on the two views', () => {
    expect(lerpView(a, b, easeOut(0))).toEqual(a);
    expect(lerpView(a, b, easeOut(1))).toEqual(b);
  });

  it('eases out: past halfway at half the time', () => {
    expect(easeOut(0.5)).toBeGreaterThan(0.5);
  });

  it('clamps outside 0..1', () => {
    expect(easeOut(-1)).toBe(0);
    expect(easeOut(2)).toBe(1);
  });
});

describe('mayRefit', () => {
  const fit: FitView = { k: 0.7, x: 10, y: 20 };
  const last = { view: fit, whole: true };

  it('refits while the camera is where the last fit left it', () => {
    expect(mayRefit(last, fit, null)).toBe(true);
  });

  it('stops once the reader has panned or zoomed', () => {
    expect(mayRefit(last, { ...fit, x: 11 }, null)).toBe(false);
    expect(mayRefit(last, { ...fit, k: 0.8 }, null)).toBe(false);
  });

  it('follows the glide frame, and stops when the reader leaves it', () => {
    const frame: FitView = { k: 0.8, x: 5, y: 5 };
    expect(mayRefit(last, frame, frame)).toBe(true);
    expect(mayRefit(last, { ...frame }, frame)).toBe(false);
  });

  it('never refits before a fit, or after a fit to a selection', () => {
    expect(mayRefit(null, fit, null)).toBe(false);
    expect(mayRefit({ view: fit, whole: false }, fit, null)).toBe(false);
  });
});

describe('fitViewport deep', () => {
  const wide = { minX: 0, minY: 0, maxX: 1542, maxY: 700 };
  const surface: FitRect = { left: 0, top: 0, width: 1100, height: 800 };
  const room: FitRect = { left: 0, top: 168, width: 736, height: 460 };

  it('goes below the usual floor only when asked', () => {
    expect(fitViewport(wide, surface, room)!.k).toBe(0.5);
    const deep = fitViewport(wide, surface, room, { deep: true })!;
    expect(deep.k).toBeLessThan(0.5);
    expect(deep.k).toBeGreaterThanOrEqual(FIT_MIN_NARROW);
  });

  it('then fits the room the usual floor would have spilled out of', () => {
    const deep = fitViewport(wide, surface, room, { deep: true })!;
    expect(fitClips(wide, room, deep.k)).toBe(false);
  });
});
