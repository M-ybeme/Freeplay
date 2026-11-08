import type { Aim } from "./shot";

/*
 * Aiming by dragging on the field. The aim guide is a dashed line out of
 * the barrel whose length grows with power; dragging anywhere on the
 * field moves its far end by the finger's movement, as if you'd grabbed
 * it, without having to touch it (fingers hide what they touch):
 *
 *  - along the barrel: more or less power;
 *  - across it: the barrel turns, at a rate that never gets twitchy,
 *    even when the guide is short.
 *
 * Movement is relative to where the drag started, so a tap changes
 * nothing, and moving the camera can never change the shot. Rendering
 * only: the rules see the final whole-number aim.
 */

/** Length of the guide in screen pixels at zero power, and per point of power. */
export const GUIDE_BASE = 16;
export const GUIDE_PER_POWER = 1.3;
/**
 * Turning uses at least this radius, so a short guide doesn't turn
 * faster than a long one: about 2px of movement per degree.
 */
export const MIN_TURN_RADIUS = 110;

export function guideLength(power: number): number {
  return GUIDE_BASE + power * GUIDE_PER_POWER;
}

/** Aim with fractional parts kept while a drag is under way (rounding happens when it's applied). */
export interface DragAim {
  angle: number;
  power: number;
}

/**
 * Moves the guide's end by (dx, dy) screen pixels (y down). Call it for
 * each small movement; the result stays within 0-180 degrees and 1-100
 * power, so reversing direction responds at once.
 */
export function dragAim(aim: DragAim, dx: number, dy: number): DragAim {
  const a = (aim.angle * Math.PI) / 180;
  // Unit vectors in screen space: along the barrel, and across it (towards a smaller angle).
  const ux = Math.cos(a);
  const uy = -Math.sin(a);
  const along = dx * ux + dy * uy;
  const across = dx * -uy + dy * ux; // positive turns clockwise on screen, i.e. a smaller angle
  const radius = Math.max(MIN_TURN_RADIUS, guideLength(aim.power));
  const angle = aim.angle - (across / radius) * (180 / Math.PI);
  const power = aim.power + along / GUIDE_PER_POWER;
  return { angle: Math.min(180, Math.max(0, angle)), power: Math.min(100, Math.max(1, power)) };
}

/** The whole-number aim a drag currently stands at. */
export function roundAim(aim: DragAim): Aim {
  return { angle: Math.round(aim.angle), power: Math.round(aim.power) };
}
