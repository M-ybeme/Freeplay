import type { AmmoStock } from "./armory";
import type { Gem } from "./gems";
import type { LastShot, Match, Stock } from "./logic";
import type { Rules } from "./rules";
import type { Aim } from "./shot";
import type { PlayerId, Tank } from "./tanks";
import { cloneTerrain, type Preset, type Terrain } from "./terrain";

/*
 * What one player can see of a match, and nothing else: the only input
 * the computer player ever gets (Phase 6). A person at the screen sees the
 * whole field (every material is drawn), both tanks, the wind now, the gems
 * that have been uncovered, both purses and what each side holds, and what
 * the last shots did. They don't see the map's seed (which would rebuild
 * every buried gem), the gems still buried, the winds to come (worked out
 * from the seed), or the other player's round 0 orders before the reveal.
 * Those are left out here, so no planning, cloning or simulating done with
 * an Observation can recover them.
 *
 * Everything is a copy: the planner can't change the match through it.
 */

export interface Observation {
  /** Whose view this is. */
  me: PlayerId;
  rules: Rules;
  /** The map's kind (shown when the match starts). */
  preset: Preset;
  /** "deploy" during round 0, "battle" after the reveal, "over" once decided. */
  stage: "deploy" | "battle" | "over";
  terrain: Terrain;
  tanks: Tank[];
  /** Whose turn it is to fire (during round 0: who deploys). */
  turn: PlayerId;
  turnNumber: number;
  /** Turns before the turn limit ends the match, or null with no limit. */
  turnsLeft: number | null;
  /** The wind now; the winds to come are not known. */
  wind: number;
  /** Uncovered gems still in the ground. Buried ones aren't here, not even as a count. */
  gems: Gem[];
  purse: [number, number];
  stock: [Stock, Stock];
  ammo: [AmmoStock, AmmoStock];
  /** Each player's current aim and weapon (their barrel is on screen). */
  aims: [Aim, Aim];
  weapons: [string, string];
  lastShots: [LastShot | null, LastShot | null];
}

const copyAim = (a: Aim): Aim => ({ angle: a.angle, power: a.power });

function copyLast(s: LastShot | null): LastShot | null {
  if (!s) return null;
  const out: LastShot = { ...s, aim: copyAim(s.aim), at: s.at ? { ...s.at } : null };
  if (s.bursts) out.bursts = s.bursts.map((b) => ({ ...b }));
  if (s.split) out.split = { ...s.split };
  return out;
}

/** `player`'s view of the match as it stands. */
export function observe(match: Match, player: PlayerId): Observation {
  return {
    me: player,
    rules: match.rules,
    preset: match.preset,
    stage: match.winner !== null ? "over" : match.deploy ? "deploy" : "battle",
    // In round 0 the match's own ground is still untouched: orders are carried out only at the reveal.
    terrain: cloneTerrain(match.terrain),
    tanks: match.tanks.map((t) => ({ ...t })),
    turn: match.turn,
    turnNumber: match.turnNumber,
    turnsLeft: match.rules.turnLimit === null ? null : Math.max(0, match.rules.turnLimit - match.turnNumber),
    wind: match.wind,
    gems: match.gems.filter((g) => g.revealed && g.taken === null).map((g) => ({ ...g })),
    purse: [match.purse[0], match.purse[1]],
    stock: [{ ...match.stock[0] }, { ...match.stock[1] }],
    ammo: [{ ...match.ammo[0] }, { ...match.ammo[1] }],
    aims: [copyAim(match.aims[0]), copyAim(match.aims[1])],
    weapons: [match.weapons[0], match.weapons[1]],
    lastShots: [copyLast(match.lastShots[0]), copyLast(match.lastShots[1])],
  };
}

/** A scratch copy of the visible field to try a shot on: its own ground, tanks and uncovered gems. */
export interface World {
  terrain: Terrain;
  tanks: Tank[];
  gems: Gem[];
}

export function worldOf(obs: Observation): World {
  return { terrain: cloneTerrain(obs.terrain), tanks: obs.tanks.map((t) => ({ ...t })), gems: obs.gems.map((g) => ({ ...g })) };
}
