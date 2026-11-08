/*
 * What part of the battlefield is on screen. Rendering only: the rules,
 * physics and computer player never know about it.
 *
 * Two shapes:
 *  - fit: the whole field, for desktops and sideways phones.
 *  - follow: for upright phones, the field's full height at a readable
 *    size, panned sideways to a point of interest. Only the horizontal
 *    position ever moves, so the view stays easy to read.
 */

export interface Viewport {
  /** CSS pixels. */
  w: number;
  h: number;
}

export interface Camera {
  /** World position shown at the viewport's top-left corner. */
  x: number;
  y: number;
  /** CSS pixels per cell. */
  scale: number;
}

/** Never magnify past this; it's already crisp, and more just hides the field. */
const MAX_SCALE = 1;
/**
 * Use the follow view when the whole field would be drawn this much
 * smaller than a full-height view: on a 375px phone, fitting the field
 * shrinks tanks to about 7px, while following keeps them twice that.
 */
const FOLLOW_GAIN = 1.4;

export function fitCamera(vp: Viewport, worldW: number, worldH: number): Camera {
  const scale = Math.min(vp.w / worldW, vp.h / worldH, MAX_SCALE);
  // Centred sideways and resting on the bottom edge; any spare height is sky.
  return { x: (worldW - vp.w / scale) / 2, y: worldH - vp.h / scale, scale };
}

export function prefersFollow(vp: Viewport, worldW: number, worldH: number): boolean {
  const fit = Math.min(vp.w / worldW, vp.h / worldH);
  const tall = Math.min(vp.h / worldH, MAX_SCALE);
  return tall >= fit * FOLLOW_GAIN;
}

/** Full height, panned so `focusX` is centred where the field's edges allow. */
export function followCamera(vp: Viewport, worldW: number, worldH: number, focusX: number): Camera {
  const scale = Math.min(vp.h / worldH, MAX_SCALE);
  const span = vp.w / scale;
  if (span >= worldW) return fitCamera(vp, worldW, worldH);
  const x = Math.min(worldW - span, Math.max(0, focusX - span / 2));
  return { x, y: worldH - vp.h / scale, scale };
}

/** The world columns on screen. */
export function visibleSpan(cam: Camera, vp: Viewport): [number, number] {
  return [cam.x, cam.x + vp.w / cam.scale];
}

export function toWorld(cam: Camera, px: number, py: number): { x: number; y: number } {
  return { x: cam.x + px / cam.scale, y: cam.y + py / cam.scale };
}

export function toScreen(cam: Camera, wx: number, wy: number): { x: number; y: number } {
  return { x: (wx - cam.x) * cam.scale, y: (wy - cam.y) * cam.scale };
}

/** Eases one camera towards another; `k` is the share of the gap closed (0-1). */
export function approach(from: Camera, to: Camera, k: number): Camera {
  const done = Math.abs(to.x - from.x) * to.scale < 0.25 && Math.abs(to.scale - from.scale) < 0.001;
  if (done) return to;
  return {
    x: from.x + (to.x - from.x) * k,
    y: from.y + (to.y - from.y) * k,
    scale: from.scale + (to.scale - from.scale) * k,
  };
}
