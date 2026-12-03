import type { ShotEvent, ShotSim } from "./shot";
import { distanceToTank, type PlayerId, type Tank } from "./tanks";
import type { Weapon } from "./weapons";

/*
 * What the battlefield shows about a shot (Phase 7d), decided from the
 * shot's own events and nothing else: purely cosmetic, so it can never
 * change an outcome or a replay. Pure, so it's tested against real shots.
 *
 * Each weapon gets its own look in flight and on impact, so a player can
 * tell what was fired and what it did without the status line:
 *  - Mortar: the warm orange lob and round blast it always had;
 *  - Heavy Mortar: a heavier, redder shell, a bigger blast with a second
 *    shock ring and thrown soil;
 *  - Spike: a short, fast cyan streak, a narrow bright core, and its
 *    tunnel glowing for a moment along the path it bored;
 *  - Breacher: a violet dart and a cutting star where it bursts;
 *  - Scatter: an amber shell whose split is marked, then five small
 *    yellow fragments and pops;
 *  - Dirt Bomb: a brown clod with a dusty trail, landing in a puff of soil
 *    (it does no damage and has no blast, so it never shows one).
 */

export interface WeaponLook {
  /** Trail colour, and the head's glow. */
  trail: string;
  /** Trail width (screen px) and length (positions kept). */
  width: number;
  length: number;
  /** The projectile: a round shell, a dart along its path, or a clod of soil. */
  head: "round" | "dart" | "clod";
  /** Head radius (screen px, before scaling with the field). */
  size: number;
  head2: string;
  /** Blast colours: core, middle, edge (rgb triples; alpha comes from the fade). */
  blast: readonly [Rgb, Rgb, Rgb];
  /** Thin expanding rings after the flash (0-2). */
  rings: number;
  /** A cutting star of lines through the flash (the Breacher). */
  star: boolean;
  /** Soil thrown out of the crater: specks, 0 for none. */
  debris: number;
  /** The blast flash's size against the crater (narrow for the Spike). */
  flash: number;
}

export type Rgb = readonly [number, number, number];

const WARM: readonly [Rgb, Rgb, Rgb] = [
  [255, 246, 224],
  [255, 138, 0],
  [255, 43, 214],
];

const MORTAR_LOOK: WeaponLook = { trail: "#ff8a00", width: 2, length: 26, head: "round", size: 2.5, head2: "#fff6e0", blast: WARM, rings: 1, star: false, debris: 0, flash: 1 };

export const LOOKS: Readonly<Record<string, WeaponLook>> = {
  standard: MORTAR_LOOK,
  mortar: MORTAR_LOOK,
  "heavy-mortar": {
    trail: "#ff5a1f",
    width: 3,
    length: 30,
    head: "round",
    size: 3.4,
    head2: "#ffe2c4",
    blast: [
      [255, 236, 200],
      [255, 90, 31],
      [160, 20, 60],
    ],
    rings: 2,
    star: false,
    debris: 10,
    flash: 1.1,
  },
  spike: {
    trail: "#bff6ff",
    width: 1.5,
    length: 12,
    head: "dart",
    size: 3,
    head2: "#ffffff",
    blast: [
      [240, 255, 255],
      [0, 217, 255],
      [40, 60, 160],
    ],
    rings: 0,
    star: false,
    debris: 0,
    flash: 0.75,
  },
  breacher: {
    trail: "#c58bff",
    width: 2,
    length: 16,
    head: "dart",
    size: 3,
    head2: "#f3e6ff",
    blast: [
      [250, 240, 255],
      [176, 108, 255],
      [80, 30, 140],
    ],
    rings: 0,
    star: true,
    debris: 0,
    flash: 0.9,
  },
  scatter: { trail: "#ffc23d", width: 2, length: 22, head: "round", size: 2.6, head2: "#fff3cf", blast: WARM, rings: 0, star: false, debris: 0, flash: 1 },
  "scatter-fragment": {
    trail: "#ffe066",
    width: 1.2,
    length: 10,
    head: "round",
    size: 1.8,
    head2: "#fff8d6",
    blast: [
      [255, 250, 220],
      [255, 210, 60],
      [255, 120, 0],
    ],
    rings: 0,
    star: false,
    debris: 0,
    flash: 1,
  },
  "dirt-bomb": {
    trail: "#c8a070",
    width: 2.5,
    length: 18,
    head: "clod",
    size: 3.2,
    head2: "#e2c496",
    blast: [
      [226, 196, 150],
      [150, 110, 70],
      [90, 64, 40],
    ],
    rings: 0,
    star: false,
    debris: 0,
    flash: 1,
  },
};

export function lookOf(id: string | undefined): WeaponLook {
  return (id !== undefined && LOOKS[id]) || MORTAR_LOOK;
}

/** The weapon a burst came from: a Scatter fragment's own, or the shot's. */
export function burstWeapon(sim: Pick<ShotSim, "weapon">, e: Extract<ShotEvent, { kind: "explode" }>): Weapon {
  return e.frag !== undefined && sim.weapon.split ? sim.weapon.split.fragment : sim.weapon;
}

/** A damage number, with its cause in words (never by colour alone). */
export function damageLabel(e: Extract<ShotEvent, { kind: "damage" }>): { main: string; note: string | null } {
  const main = `−${e.amount}`;
  return { main, note: e.cause === "direct" ? "Direct hit" : e.cause === "fall" ? "Fall" : null };
}

/**
 * How a finished shot that hurt nobody ended, said once where it happened:
 *  - "Blocked": a blast that would have hurt a tank in the open went off
 *    close to it, but cover (ground or a structure) took all of it;
 *  - "No damage": it burst, and hurt no one;
 *  - "Off the field": it flew off the edge.
 * Nothing for a shot that did damage, collected gems or raised a Dirt Bomb
 * mound (each shows what it did), or one that fizzled. Always true to the
 * events: nothing here can claim damage that didn't happen.
 */
export type Ending = { kind: "blocked" | "no-damage" | "off"; label: string; x: number; y: number; side?: -1 | 1 };

/** Closer than this share of a blast's reach, an uncovered tank always takes damage (blastDamage is linear). */
const BLOCKED_REACH = 0.75;

export function shotEnding(sim: Pick<ShotSim, "events" | "weapon" | "terrain"> & { tanks: readonly Tank[] }, gemsCollected: number): Ending | null {
  const ev = sim.events;
  if (ev.some((e) => e.kind === "damage" || e.kind === "mound")) return null;
  if (gemsCollected > 0) return null;
  const bursts = ev.filter((e): e is Extract<ShotEvent, { kind: "explode" }> => e.kind === "explode");
  for (const b of bursts) {
    const w = burstWeapon(sim, b);
    if (w.blastRadius <= 0 || w.damage <= 0) continue;
    for (const t of sim.tanks) {
      if (t.health <= 0) continue;
      if (distanceToTank(t, b.x, b.y) < w.blastRadius * BLOCKED_REACH) return { kind: "blocked", label: "Blocked", x: b.x, y: b.y };
    }
  }
  if (bursts.length) {
    // A Scatter fan: the middle fragment, which followed the shell's own path.
    const mid = sim.weapon.split ? bursts.find((b) => b.frag === (sim.weapon.split!.count - 1) / 2) : undefined;
    const b = mid ?? bursts[bursts.length - 1];
    return { kind: "no-damage", label: "No damage", x: b.x, y: b.y };
  }
  const leave = ev.find((e): e is Extract<ShotEvent, { kind: "leave" }> => e.kind === "leave");
  if (leave) return { kind: "off", label: "Off the field", x: leave.x, y: leave.y, side: leave.x < sim.terrain.w / 2 ? -1 : 1 };
  return null;
}

/** Who a shot's gems go to: the owner of its projectiles (the shooter). */
export function shooterOf(sim: Pick<ShotSim, "shells">): PlayerId | null {
  return sim.shells.length ? sim.shells[0].owner : null;
}

/** A small deterministic spread (0..1) from numbers, for debris and dust: the same event always looks the same. */
export function jitter(a: number, b: number, i: number): number {
  const s = Math.sin(a * 12.9898 + b * 78.233 + i * 37.719) * 43758.5453;
  return s - Math.floor(s);
}
