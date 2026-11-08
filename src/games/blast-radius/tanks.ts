import { isSolid, surfaceY, type Terrain } from "./terrain";

/*
 * Tanks sit on the ground, tilt to match it and fall when the ground
 * under them is gone. They never slide or drive. A tank's (x, y) is the
 * middle of its base; it rests when the row at y is solid somewhere under
 * its base.
 *
 * One size, used both to draw a tank and to hit it: the hit box is the
 * TANK_W x TANK_H rectangle the hull and turret fill, turned with the
 * tank's tilt. The renderer draws tanks at true scale on every screen
 * (never enlarged), so what you see is exactly what can be hit.
 */

export const TANK_W = 28;
export const TANK_H = 12;
/** The hull fills the lower part of the box; the turret dome rises to its top. */
export const HULL_H = 6.5;
export const DOME_R = TANK_H - HULL_H;
export const BARREL_LEN = 13;
const HALF = TANK_W / 2;
/** Ground anywhere under the middle 18 cells holds a tank up; a corner over a hole doesn't drop it. */
const SUPPORT_HALF = 9;
/** Falling acceleration, cells/s². */
export const FALL_GRAVITY = 420;
/** Falls up to this many cells are free; each cell beyond costs FALL_DAMAGE_PER_CELL health. */
export const SAFE_FALL = 8;
export const FALL_DAMAGE_PER_CELL = 0.6;
export const MAX_FALL_DAMAGE = 50;
export const MAX_TILT = 0.5;
/** Fixed simulation step. Rendering plays these steps; frame rate never changes an outcome. */
export const DT = 1 / 120;

export type PlayerId = 0 | 1;

export interface Tank {
  id: PlayerId;
  x: number;
  y: number;
  /** Radians; positive leans the right side down. */
  tilt: number;
  health: number;
  vy: number;
  falling: boolean;
  /** Where the current fall started. */
  fallFrom: number;
}

export interface Landing {
  id: PlayerId;
  distance: number;
  damage: number;
}

function rowSupports(t: Terrain, x: number, row: number): boolean {
  for (let dx = -SUPPORT_HALF; dx < SUPPORT_HALF; dx++) if (isSolid(t, x + dx + 0.5, row)) return true;
  return false;
}

/** The tank's tilt from the ground under its two ends. */
export function groundTilt(t: Terrain, x: number, y: number): number {
  const sample = (cx: number) => Math.min(surfaceY(t, cx, y - TANK_H), y + 12);
  const left = sample(x - HALF + 2);
  const right = sample(x + HALF - 2);
  const tilt = Math.atan2(right - left, TANK_W - 4);
  return Math.max(-MAX_TILT, Math.min(MAX_TILT, tilt));
}

/** A tank dropped onto the ground at column x, from the sky. */
export function placeTank(t: Terrain, id: PlayerId, x: number, health = 100): Tank {
  let y = t.h;
  for (let dx = -SUPPORT_HALF; dx < SUPPORT_HALF; dx++) y = Math.min(y, surfaceY(t, x + dx));
  return { id, x, y, tilt: groundTilt(t, x, y), health, vy: 0, falling: false, fallFrom: y };
}

export function isSupported(t: Terrain, tank: Tank): boolean {
  return rowSupports(t, tank.x, Math.round(tank.y));
}

/** After the ground changes: tanks left hanging (wrecks too) start to fall; resting ones re-tilt. Returns true if any fall. */
export function checkSupport(t: Terrain, tanks: Tank[]): boolean {
  let any = false;
  for (const tank of tanks) {
    if (tank.falling) {
      any = true;
      continue;
    }
    if (isSupported(t, tank)) {
      tank.tilt = groundTilt(t, tank.x, tank.y);
    } else {
      tank.falling = true;
      tank.vy = 0;
      tank.fallFrom = tank.y;
      any = true;
    }
  }
  return any;
}

/** Advances falling tanks one step. Landings are reported with their fall damage. */
export function stepTanks(t: Terrain, tanks: Tank[], dt = DT): Landing[] {
  const landings: Landing[] = [];
  for (const tank of tanks) {
    if (!tank.falling) continue;
    tank.vy += FALL_GRAVITY * dt;
    const next = tank.y + tank.vy * dt;
    // Check every row the base passes through, so fast falls can't skip a ledge.
    let landed: number | null = null;
    for (let row = Math.ceil(tank.y); row <= Math.floor(next); row++) {
      if (rowSupports(t, tank.x, row)) {
        landed = row;
        break;
      }
    }
    if (landed === null) {
      tank.y = next;
      continue;
    }
    tank.y = landed;
    tank.vy = 0;
    tank.falling = false;
    tank.tilt = groundTilt(t, tank.x, tank.y);
    const distance = landed - tank.fallFrom;
    const damage = Math.min(tank.health, MAX_FALL_DAMAGE, Math.max(0, Math.round((distance - SAFE_FALL) * FALL_DAMAGE_PER_CELL)));
    tank.health -= damage;
    landings.push({ id: tank.id, distance, damage });
  }
  return landings;
}

/** Runs falls to the end at once (for tests, and later the computer's planning). */
export function settleTanks(t: Terrain, tanks: Tank[]): Landing[] {
  const landings: Landing[] = [];
  checkSupport(t, tanks);
  // Bedrock stops every fall, so this always ends; the cap is a guard.
  for (let i = 0; i < 20000 && tanks.some((k) => k.falling); i++) landings.push(...stepTanks(t, tanks));
  return landings;
}

/* ---------- Hit box and barrel ---------- */

/** A world point in the tank's own frame: x along the hull, y negative upwards from the base. */
function toLocal(tank: Tank, x: number, y: number): { lx: number; ly: number } {
  const dx = x - tank.x;
  const dy = y - tank.y;
  const c = Math.cos(tank.tilt);
  const s = Math.sin(tank.tilt);
  return { lx: dx * c + dy * s, ly: -dx * s + dy * c };
}

/** True if the point is inside the tank's box, grown by `pad` cells. */
export function tankContains(tank: Tank, x: number, y: number, pad = 0): boolean {
  const { lx, ly } = toLocal(tank, x, y);
  return lx >= -HALF - pad && lx <= HALF + pad && ly >= -TANK_H - pad && ly <= pad;
}

/** Distance from a point to the nearest part of the tank's box (0 inside). */
export function distanceToTank(tank: Tank, x: number, y: number): number {
  const { lx, ly } = toLocal(tank, x, y);
  const dx = Math.max(0, Math.abs(lx) - HALF);
  const dy = ly < -TANK_H ? -TANK_H - ly : ly > 0 ? ly : 0;
  return Math.hypot(dx, dy);
}

/** The point of the tank's box nearest to (x, y) (the point itself if inside). */
export function nearestPointOnTank(tank: Tank, x: number, y: number): { x: number; y: number } {
  const { lx, ly } = toLocal(tank, x, y);
  const cx = Math.max(-HALF, Math.min(HALF, lx));
  const cy = Math.max(-TANK_H, Math.min(0, ly));
  const c = Math.cos(tank.tilt);
  const s = Math.sin(tank.tilt);
  return { x: tank.x + cx * c - cy * s, y: tank.y + cx * s + cy * c };
}

/** Where the barrel turns: the middle of the turret dome's base. */
export function turretPivot(tank: Tank): { x: number; y: number } {
  return { x: tank.x + HULL_H * Math.sin(tank.tilt), y: tank.y - HULL_H * Math.cos(tank.tilt) };
}

/**
 * Aim angle in degrees: 0 points right, 90 straight up, 180 left. It's
 * measured against the horizon, not the hull, so a tilted tank aims the
 * same way a level one does.
 */
export function muzzle(tank: Tank, angle: number): { x: number; y: number } {
  const p = turretPivot(tank);
  const a = (angle * Math.PI) / 180;
  return { x: p.x + Math.cos(a) * BARREL_LEN, y: p.y - Math.sin(a) * BARREL_LEN };
}

/** The aim angle (0-180) from a tank's turret towards a world point; below the turret it lies flat towards that side. */
export function angleTowards(tank: Tank, x: number, y: number): number {
  const p = turretPivot(tank);
  const deg = (Math.atan2(p.y - y, x - p.x) * 180) / Math.PI;
  if (deg >= 0) return Math.round(deg);
  return x >= p.x ? 0 : 180;
}
