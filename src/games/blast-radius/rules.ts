/*
 * Versioned rules. A saved match is its seed plus what the players did,
 * replayed; so anything that changes what a replay produces (how the
 * ground is generated, how blasts cut it, weapon numbers, the wind) must
 * not change for matches already saved. Each set of rules is frozen once
 * released and gets an id that saves record. Tuning means a new entry
 * here, never an edit to an old one; golden.test.ts replays fixtures of
 * every id and fails if history moves.
 */

export type RulesId = 1 | 2;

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
}

/** Phases 3-4: one material, round craters, no cover. Version 1 saves. */
export const CLASSIC_RULES: Rules = Object.freeze({ id: 1, blast: null, rock: false });

/** Phase 5a: soil, rock and reinforced ground; blast resistance and cover. */
export const RULES_2: Rules = Object.freeze({
  id: 2,
  blast: Object.freeze({
    //                   air soil rock reinforced
    resist: Object.freeze([0, 0, 2.5, 6]),
    shield: Object.freeze([0, 1, 3, 6]),
  }),
  rock: true,
});

/** What new matches are played with. */
export const CURRENT_RULES = RULES_2;

const ALL: Record<RulesId, Rules> = { 1: CLASSIC_RULES, 2: RULES_2 };

export function isRulesId(v: unknown): v is RulesId {
  return v === 1 || v === 2;
}

export function rulesFor(id: RulesId): Rules {
  return ALL[id];
}
