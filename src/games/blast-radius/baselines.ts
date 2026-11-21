import { fallbackAim, ordersProblem, planTurn, profile6a, simpleDeployment, type TurnPlan } from "./ai";
import type { Bot } from "./aiMatch";
import type { DeployOrders } from "./deploy";
import { enemySide } from "./fortify";
import type { Observation } from "./observe";
import { deriveSeed, makeRng } from "./rng";
import type { Aim } from "./shot";

/*
 * Fixed opponents for measuring the computer player (Phase 6), kept simple
 * on purpose and never tuned: each plays one style the same way every
 * match, so the AI's results against them can be compared across phases.
 * They get the same Observation as the AI and make only legal moves.
 */

const plainShot = (obs: Observation, aim: Aim): TurnPlan => ({
  buys: [],
  action: { kind: "shot", weapon: obs.rules.arsenal[0].id, aim },
  intended: aim,
  fallback: false,
  expected: null,
  wind: obs.wind,
  tries: 0,
  shots: 0,
  candidates: [],
});

/** Attack only: the first basic weapon (the Mortar), perfectly aimed with the wind read exactly, no shop, set up where it stands. */
export const BRAWLER: Bot = (() => {
  const prof = { ...profile6a(10), weapons: "first" as const, windError: 0, angleNoise: 0, powerNoise: 0, pickNoise: 0 };
  return { name: "Brawler", deploy: (obs) => simpleDeployment(obs), turn: (obs, seed) => planTurn(obs, prof, seed) };
})();

/**
 * Digs in: in round 0 it spends its gems on a bunker round its tank (or a
 * wall in front if a bunker is out of reach), set up at the nearest place in
 * its territory where that can be built, then fights like the Brawler.
 */
export const TURTLE: Bot = {
  name: "Turtle",
  deploy(obs): DeployOrders {
    const base = simpleDeployment(obs);
    const shop = obs.rules.shop;
    const gems = obs.purse[obs.me];
    const dir = enemySide(obs.tanks, obs.me);
    const kits: ((x: number) => DeployOrders)[] = [];
    const bunker = shop?.find((f) => f.id === "bunker");
    const wall = shop?.find((f) => f.id === "wall");
    if (bunker && gems >= bunker.price) kits.push((x) => ({ x, actions: [{ kind: "buy", item: "bunker" }, { kind: "build", item: "bunker", x }] }));
    if (wall && gems >= wall.price) kits.push((x) => ({ x, actions: [{ kind: "buy", item: "wall" }, { kind: "build", item: "wall", x: x + dir * 34 }] }));
    for (const kit of kits) {
      // The nearest spot, searching outwards, where the whole kit can be built.
      for (let d = 0; d <= 160; d += 4) {
        for (const x of d === 0 ? [base.x] : [base.x - d, base.x + d]) {
          const orders = kit(x);
          if (ordersProblem(obs, orders) === null) return orders;
        }
      }
    }
    return base;
  },
  turn: (obs, seed) => BRAWLER.turn(obs, seed),
};

/** Shoots roughly towards the enemy at random, with a basic weapon. The floor any planner must beat. */
export const RANDOM: Bot = {
  name: "Random",
  deploy: (obs) => simpleDeployment(obs),
  turn(obs, seed) {
    const rng = makeRng(deriveSeed(seed, 31));
    const side = enemySide(obs.tanks, obs.me);
    const elevation = 10 + rng() * 70;
    const plan = plainShot(obs, { angle: Math.round(side === 1 ? elevation : 180 - elevation), power: Math.round(30 + rng() * 70) });
    plan.action.weapon = obs.rules.arsenal[Math.floor(rng() * obs.rules.arsenal.length)].id;
    return plan;
  },
};

/** A target that never fights back: every turn it lobs a shell off its own edge of the field. */
export const IDLE: Bot = {
  name: "Idle",
  deploy: (obs) => simpleDeployment(obs),
  turn(obs) {
    const away = fallbackAim(obs).angle === 45 ? 160 : 20;
    return plainShot(obs, { angle: away, power: 100 });
  },
};
