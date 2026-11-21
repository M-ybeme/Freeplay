import type { Mound } from "./mound";

/*
 * What a weapon is: numbers the shot simulation reads. Every projectile
 * flies under the same gravity; weapons differ in how fast they can be
 * launched, how hard the wind pushes them (light things more), and what
 * they do when they arrive. No weapon is exempt from gravity or wind.
 *
 * A weapon's numbers belong to the rules that use it (rules.ts): once a
 * set of rules is released its weapons are frozen, and tuning means new
 * weapon objects in a new set of rules, so saved matches replay as played.
 */

export interface Weapon {
  id: string;
  name: string;
  /** One line for the player: what it's for. */
  blurb: string;
  /** Launch speed at full power, cells/s. */
  maxSpeed: number;
  /** How hard the wind pushes it (1 = normal; lighter things more). */
  windScale: number;
  /** Radius of ground a blast removes, in path cost (see terrain.ts carveBlast). */
  crater: number;
  /** Damage falls off to zero at this distance from the blast. */
  blastRadius: number;
  /** Damage at the centre of the blast. */
  damage: number;
  /** Damage to a tank it strikes directly (instead of the blast falloff). */
  directDamage: number;
  /**
   * 0-1: how much of hard ground's resistance it ignores, both boring and
   * in its blast (rock and reinforced ground; soil has none to ignore).
   */
  pierce?: number;
  /**
   * Bores into the ground it hits before bursting: this much path cost of
   * tunnel (a cell of soil costs 1, harder ground more, less with pierce).
   * If it comes out into the open it flies on, slowed by what it went
   * through.
   */
  bore?: number;
  /**
   * Splits at the top of its arc into `count` fragments. Each keeps the
   * shell's velocity plus a push of `spread` cells/s times its place in the
   * fan (-2, -1, 0, 1, 2 for five), at right angles to the shell's path:
   * at the top of an arc that's up and down, so one fragment flies long,
   * one short, and the middle one follows the shell's own path. The fan
   * opens the same way every time and lands wider the longer it falls.
   * If it hits something before the top of its arc, it bursts there as
   * one fragment.
   */
  split?: { count: number; spread: number; fragment: Weapon };
  /**
   * Leaves a mound of soil where it lands instead of a crater, and does no
   * damage at all (see mound.ts). Its crater, blast and damage are zero.
   */
  mound?: Mound;
}

/** Phases 3-5a: the only weapon. */
export const STANDARD_SHELL: Weapon = Object.freeze({
  id: "standard",
  name: "Standard Shell",
  blurb: "A plain shell.",
  maxSpeed: 650,
  windScale: 1,
  crater: 30,
  blastRadius: 44,
  damage: 45,
  directDamage: 60,
});

/* ---------- The basic weapons (rules 3) ---------- */

/** Slow and heavy-bursting; long, high flights give the wind time to work. The digger. */
export const MORTAR: Weapon = Object.freeze({
  id: "mortar",
  name: "Mortar",
  blurb: "Slow, high lob. Big blast; digs soil out and undermines.",
  maxSpeed: 610,
  windScale: 1.15,
  crater: 36,
  blastRadius: 42,
  damage: 26,
  directDamage: 30,
});

/** Fast and dense: flat, quick flights, little drift. Bores in before it bursts. */
export const SPIKE: Weapon = Object.freeze({
  id: "spike",
  name: "Spike",
  blurb: "Fast and flat. Hits hard, bores through rock and armour.",
  maxSpeed: 900,
  windScale: 0.6,
  crater: 13,
  blastRadius: 24,
  damage: 24,
  directDamage: 40,
  pierce: 0.7,
  bore: 12,
});

/** One fragment of a Scatter shell: light, so the wind pushes it more. */
export const SCATTER_FRAGMENT: Weapon = Object.freeze({
  id: "scatter-fragment",
  name: "Scatter fragment",
  blurb: "",
  maxSpeed: 0,
  windScale: 1.4,
  crater: 12,
  blastRadius: 22,
  damage: 12,
  directDamage: 11,
});

/** Splits at the top of its arc into a fan of five light fragments. */
export const SCATTER: Weapon = Object.freeze({
  id: "scatter",
  name: "Scatter",
  blurb: "Splits at the top of its arc into five. Covers an area; shallow digs.",
  maxSpeed: 670,
  windScale: 1,
  // Before it splits it's a single fragment's worth.
  crater: SCATTER_FRAGMENT.crater,
  blastRadius: SCATTER_FRAGMENT.blastRadius,
  damage: SCATTER_FRAGMENT.damage,
  directDamage: SCATTER_FRAGMENT.directDamage,
  split: Object.freeze({ count: 5, spread: 30, fragment: SCATTER_FRAGMENT }),
});

export const BASIC_WEAPONS: readonly Weapon[] = Object.freeze([MORTAR, SPIKE, SCATTER]);

/* ---------- Premium weapons (rules 7; limited rounds, see armory.ts) ---------- */

/**
 * The excavator: a slow, heavy shell that blows out a huge crater of soil.
 * For emptying gem pockets and undermining what stands on soil; rock still
 * resists it like any blast. Its blast is wide but no harder at the centre
 * than a Mortar's, and it's slower (shorter range) and drifts more.
 * Provisional numbers.
 */
export const HEAVY_MORTAR: Weapon = Object.freeze({
  id: "heavy-mortar",
  name: "Heavy Mortar",
  blurb: "Short range; blows out a huge soil crater.",
  maxSpeed: 520,
  windScale: 1.4,
  crater: 60,
  blastRadius: 50,
  damage: 20,
  directDamage: 30,
});

/**
 * The breaching charge: a fast, steady shell whose small blast ignores
 * hardness entirely, cutting rock and reinforced ground as cleanly as soil.
 * For opening hardened defences and reaching deposits set in rock. It
 * doesn't bore (the Spike does: free, but its burst is small and still
 * slowed by hard ground), and it barely hurts a tank: it makes the opening,
 * other weapons use it. Provisional numbers.
 */
export const BREACHER: Weapon = Object.freeze({
  id: "breacher",
  name: "Breacher",
  blurb: "Cuts rock and armour like soil. A weak blast.",
  maxSpeed: 760,
  windScale: 0.8,
  crater: 26,
  blastRadius: 20,
  damage: 12,
  directDamage: 12,
  pierce: 1,
});

/**
 * The Dirt Bomb: shapes the ground instead of breaking it. Where it lands
 * it leaves a mound of soil (26 either side, 16 high in the middle, the
 * earthwork's height) and does no damage, even on a direct hit. For cover
 * where you can't build, closing a firing lane or a bunker's port, raising
 * a ridge, or burying revealed gems again. It's only soil: any blast
 * digs it out. It never buries a tank (mound.ts). Provisional numbers.
 */
export const DIRT_BOMB: Weapon = Object.freeze({
  id: "dirt-bomb",
  name: "Dirt Bomb",
  blurb: "Leaves a mound of soil where it lands. No damage.",
  maxSpeed: 650,
  windScale: 1,
  crater: 0,
  blastRadius: 0,
  damage: 0,
  directDamage: 0,
  mound: Object.freeze({ radius: 26, height: 16 }),
});
