import type { Ammo } from "./armory";
import type { DeployRules } from "./deploy";
import { FORTIFICATIONS, type FortId, type Fortification } from "./fortify";
import { BASIC_WEAPONS, BREACHER, DIRT_BOMB, HEAVY_MORTAR, STANDARD_SHELL, type Weapon } from "./weapons";

/*
 * Versioned rules. A saved match is its seed plus what the players did,
 * replayed; so anything that changes what a replay produces (how the
 * ground is generated, how blasts cut it, weapon numbers, the wind) must
 * not change for matches already saved. Each set of rules is frozen once
 * released and gets an id that saves record. Tuning means a new entry
 * here, never an edit to an old one; golden.test.ts replays fixtures of
 * every id and fails if history moves.
 */

export type RulesId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

/** Per-material numbers, indexed by material id (AIR, SOIL, ROCK, REINFORCED; see terrain.ts). */
export interface BlastRules {
  /**
   * Extra cost for a blast to cut through one cell of each material, on
   * top of the one cell of distance (air and soil cost just that). A blast
   * cuts every cell it can reach within its crater radius of total cost,
   * so hard ground shrinks craters and spares what lies behind it.
   */
  resist: readonly number[];
  /**
   * How much one cell of each material between a blast and a tank adds to
   * the distance blast damage falls off over: cover. Air adds nothing.
   */
  shield: readonly number[];
}

export interface Rules {
  id: RulesId;
  /** Material-aware blasts, or null for classic round craters and no cover. */
  blast: BlastRules | null;
  /** Generate rock in the battlefield (veins, boulders and a rocky floor). */
  rock: boolean;
  /** Also rock outcrops just under the surface, in mirrored pairs (see terrain.ts addOutcrops). */
  outcrops: boolean;
  /**
   * How the wind changes between turns: "random" draws a fresh wind every
   * turn; "walk" moves it a little from the last (see logic.ts).
   */
  wind: "random" | "walk";
  /** The weapons a player can choose from; the first is the default. */
  arsenal: readonly Weapon[];
  /** Gem deposits in the ground, found and collected by blasting (see gems.ts). */
  gems: boolean;
  /** Fortifications players can buy with gems and build (see fortify.ts), or null for no shop. */
  shop: readonly Fortification[] | null;
  /** Ground cut off from the field's floor crumbles away after a blast (see terrain.ts collapseLoose). */
  collapse: boolean;
  /**
   * Turns after which the match ends however it stands: the tank with more
   * health wins, equal health is a draw. A guarantee that every match
   * finishes, even one where neither player can reach the other; null for
   * no limit.
   */
  turnLimit: number | null;
  /** Round 0, deployment before the first shot (see deploy.ts), or null to start at the spawns with nothing. */
  deployment: DeployRules | null;
  /** Premium ammunition for sale alongside the shop (see armory.ts), or null for none. */
  armory: readonly Ammo[] | null;
}

/** Phases 3-4: one material, round craters, no cover. Version 1 saves. */
export const CLASSIC_RULES: Rules = Object.freeze({ id: 1, blast: null, rock: false, outcrops: false, wind: "random", arsenal: Object.freeze([STANDARD_SHELL]), gems: false, shop: null, collapse: false, turnLimit: null, deployment: null, armory: null });

/** Phase 5a: soil, rock and reinforced ground; blast resistance and cover. */
export const RULES_2: Rules = Object.freeze({
  id: 2,
  blast: Object.freeze({
    //                   air soil rock reinforced
    resist: Object.freeze([0, 0, 2.5, 6]),
    shield: Object.freeze([0, 1, 3, 6]),
  }),
  rock: true,
  outcrops: false,
  wind: "random",
  arsenal: Object.freeze([STANDARD_SHELL]),
  gems: false,
  shop: null,
  collapse: false,
  turnLimit: null,
  deployment: null,
  armory: null,
});

/** Phase 5b: rules 2's ground plus outcrops near the surface, three basic weapons (Mortar, Spike, Scatter) and a gradually changing wind. */
export const RULES_3: Rules = Object.freeze({
  id: 3,
  blast: RULES_2.blast,
  rock: true,
  outcrops: true,
  wind: "walk",
  arsenal: BASIC_WEAPONS,
  gems: false,
  shop: null,
  collapse: false,
  turnLimit: null,
  deployment: null,
  armory: null,
});

/** Phase 5c: rules 3 plus gem deposits, found and collected by blasting. */
export const RULES_4: Rules = Object.freeze({ ...RULES_3, id: 4, gems: true });

/** Phase 5d: rules 4 plus a shop of fortifications bought with gems, unsupported ground crumbling, and a 60-turn limit. */
export const RULES_5: Rules = Object.freeze({ ...RULES_4, id: 5, shop: FORTIFICATIONS, collapse: true, turnLimit: 60 });

/**
 * Phase 5e: rules 5 plus round 0, deployment: each player starts with 8
 * gems (provisional) and, in private, sets up anywhere in their outer 40%
 * of the field and buys and builds before the first shot.
 */
export const RULES_6: Rules = Object.freeze({ ...RULES_5, id: 6, deployment: Object.freeze({ startGems: 8, zone: Object.freeze([0.04, 0.4] as const) }) });

/**
 * Phase 5f: rules 6 plus premium ammunition, bought in round 0 or between
 * shots and held two at a time: the Heavy Mortar. Provisional price.
 */
export const RULES_7: Rules = Object.freeze({ ...RULES_6, id: 7, armory: Object.freeze([Object.freeze({ id: "heavy-mortar", weapon: HEAVY_MORTAR, price: 3, hold: 2 })] as Ammo[]) });

/**
 * Phase 5f-2: rules 7 plus the Breacher, a second premium round (held two
 * at a time). Provisional price.
 */
export const RULES_8: Rules = Object.freeze({
  ...RULES_7,
  id: 8,
  armory: Object.freeze([...RULES_7.armory!, Object.freeze({ id: "breacher", weapon: BREACHER, price: 4, hold: 2 })] as Ammo[]),
});

/**
 * Phase 5f-3: rules 8 plus the Dirt Bomb, a third premium round (held two
 * at a time) that raises ground instead of cutting it. Provisional price.
 */
export const RULES_9: Rules = Object.freeze({
  ...RULES_8,
  id: 9,
  armory: Object.freeze([...RULES_8.armory!, Object.freeze({ id: "dirt-bomb", weapon: DIRT_BOMB, price: 2, hold: 2 })] as Ammo[]),
});

/** What new matches are played with. */
export const CURRENT_RULES = RULES_9;

const ALL: Record<RulesId, Rules> = { 1: CLASSIC_RULES, 2: RULES_2, 3: RULES_3, 4: RULES_4, 5: RULES_5, 6: RULES_6, 7: RULES_7, 8: RULES_8, 9: RULES_9 };

export function isRulesId(v: unknown): v is RulesId {
  return v === 1 || v === 2 || v === 3 || v === 4 || v === 5 || v === 6 || v === 7 || v === 8 || v === 9;
}

/** The weapon with this id in a set of rules (a basic weapon, or premium ammunition's), or undefined. */
export function weaponIn(rules: Rules, id: string): Weapon | undefined {
  return rules.arsenal.find((w) => w.id === id) ?? rules.armory?.find((a) => a.id === id)?.weapon;
}

/** The fortification with this id in a set of rules' shop, or undefined. */
export function fortIn(rules: Rules, id: string): Fortification | undefined {
  return rules.shop?.find((f) => f.id === (id as FortId));
}

export function rulesFor(id: RulesId): Rules {
  return ALL[id];
}
