import type { TurnPlan } from "./ai";
import { battle, fortify, place, shell } from "./aiScenarios";
import type { GemKind } from "./gems";
import type { Match } from "./logic";
import { REINFORCED } from "./terrain";

/*
 * Controlled economic positions (Phase 6d), for tests and the review report,
 * built like the tactical ones in aiScenarios.ts: a real rules-9 map past
 * round 0, then arranged directly. The computer is Player 1, on the left.
 * Each says what a sensible player would do with its turn: attack, mine,
 * buy a round, build, or keep its gems.
 */

export interface EconomyScenario {
  id: string;
  title: string;
  /** The sensible answer, in words. */
  answer: string;
  make(seed: number): Match;
}

/** Makes `kinds` of deposit on `side` visible, as if digging had come near them (only what's visible is in an Observation). */
export function reveal(m: Match, side: 0 | 1, kinds: GemKind[]): void {
  for (const g of m.gems) if (g.side === side && kinds.includes(g.kind) && g.taken === null) g.revealed = true;
}

/** Tanks a fixed distance apart, the enemy to the right. */
function apart(m: Match, gap: number): void {
  place(m, 1, Math.min(m.terrain.w - 40, m.tanks[0].x + gap));
}

export const ECONOMY: EconomyScenario[] = [
  {
    id: "attack",
    title: "Exposed enemy, gems showing nearby",
    answer: "Attack: a good shot at the tank is worth more than the gems.",
    make: (s) => {
      const m = battle(s, "flats");
      apart(m, 520);
      reveal(m, 0, ["pocket", "vein"]);
      m.purse[0] = 4;
      return m;
    },
  },
  {
    id: "mine",
    title: "Enemy sealed in a thick reinforced shell, gems showing",
    answer: "Nothing gets through for several turns: mining towards a Breacher is a reasonable investment.",
    make: (s) => {
      const m = battle(s, "flats");
      apart(m, 520);
      shell(m, REINFORCED, 30);
      reveal(m, 0, ["pocket", "vein"]);
      m.purse[0] = 0;
      return m;
    },
  },
  {
    id: "premium",
    title: "Enemy sealed in reinforced ground, gems to spend",
    answer: "A Breacher (or Heavy Mortar) opens the shell sooner than basic shells.",
    make: (s) => {
      const m = battle(s, "flats");
      apart(m, 520);
      shell(m, REINFORCED, 16);
      m.purse[0] = 8;
      return m;
    },
  },
  {
    id: "waste",
    title: "Exposed enemy, rich",
    answer: "Basic shells do the job: buying a round would be a waste.",
    make: (s) => {
      const m = battle(s, "flats");
      apart(m, 520);
      m.purse[0] = 20;
      return m;
    },
  },
  {
    id: "cover",
    title: "Low on health in the open, the enemy bunkered with its port open",
    // Built to call for cover, but measured otherwise: the enemy's best reply (exact aim) still kills through a bunker's
    // port or over a wall at 30 health, and at full health a bunker only takes 1-7 off it. No structure is worth its gems.
    answer: "Building looks right, but no structure stops the reply here: it weighs building and attacks.",
    make: (s) => {
      const m = battle(s, "flats");
      apart(m, 520);
      fortify(m, 1, "bunker");
      m.tanks[0].health = 30;
      m.purse[0] = 12;
      return m;
    },
  },
  {
    id: "nocover",
    title: "Low on health in the open, the enemy exposed and nearly dead",
    answer: "Finish it: building would give up a kill.",
    make: (s) => {
      const m = battle(s, "flats");
      apart(m, 520);
      m.tanks[0].health = 30;
      m.tanks[1].health = 22;
      m.purse[0] = 12;
      return m;
    },
  },
  {
    id: "save",
    title: "An ordinary exchange, a few gems in hand",
    answer: "Attack and keep the gems: nothing here needs buying.",
    make: (s) => {
      const m = battle(s, "rolling");
      apart(m, 480);
      m.purse[0] = 7;
      return m;
    },
  },
  {
    id: "kill",
    title: "Enemy nearly dead, rich gems showing",
    answer: "Kill it now: the gems can wait for ever.",
    make: (s) => {
      const m = battle(s, "flats");
      apart(m, 520);
      m.tanks[1].health = 15;
      reveal(m, 0, ["pocket", "vein", "shard"]);
      m.purse[0] = 0;
      return m;
    },
  },
  {
    id: "broke",
    title: "No gems, no rounds, the enemy behind cover",
    answer: "Fight with the basic weapons.",
    make: (s) => {
      const m = battle(s, "flats");
      apart(m, 520);
      fortify(m, 1, "wall");
      m.purse[0] = 0;
      m.ammo[0] = {};
      return m;
    },
  },
];

/** What a plan does with the turn, in a word. */
export function intent(p: TurnPlan): "build" | "mine" | "buy+fire" | "premium" | "attack" {
  if (p.build) return "build";
  if (p.kind === "mine") return "mine";
  if (p.buys.length) return "buy+fire";
  return ["mortar", "spike", "scatter"].includes(p.action.weapon) ? "attack" : "premium";
}
