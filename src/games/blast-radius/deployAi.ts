import { BUILD_TURNS, gemWorth, probeBest, runSliced, simpleDeployment, withWorld, type PlanControl, type Profile, type SliceOptions, type SlicedStats } from "./ai";
import { shopItems, type AmmoId } from "./armory";
import { applyOrders, nearestEmplacement, territory, type Camp, type DeployAction, type DeployOrders } from "./deploy";
import { defaultSpot, type FortId } from "./fortify";
import { worldOf, type Observation, type World } from "./observe";
import { placeTank, type PlayerId } from "./tanks";

/*
 * The computer's round 0 (Phase 6e): where to set up in its territory and
 * what to spend its starting gems on, if anything. Planned from its
 * Observation alone, on a copy of the untouched field, and checked by the
 * match's own deploy.ts applyOrders, as a person's draft is.
 *
 * The enemy hasn't set up yet (or has, in private), so its position is
 * three guesses spread across its territory. For each place it could set
 * up, the computer measures its own best shot at those three (exact aim,
 * no wind: a measure of the ground, not of luck) and the enemy's best shot
 * back. A place is worth what it gives minus what it takes. On the best
 * places it then tries kits:
 * - a structure is worth the enemy's reply it keeps off (over BUILD_TURNS
 *   turns, as in battle) plus any change to its own shots;
 * - a premium round is worth what its best shot does beyond a basic
 *   shell's from the same place;
 * - every gem spent costs what a gem kept is worth in battle (gemWorth).
 * So keeping the gems wins whenever nothing measurably pays for itself.
 */

/** Guesses at where the enemy sets up, as fractions across its territory. */
const ENEMY_GUESSES = [1 / 6, 1 / 2, 5 / 6];

export interface DeployPlan {
  orders: DeployOrders;
  /** What the chosen setup scored, and what the kit added on top of the bare place (for reports). */
  score: number;
  kit: string;
  /** Every option looked at, for reports and tests. */
  options: { x: number; kit: string; score: number }[];
}

interface Kit {
  name: string;
  forts: FortId[];
  rounds: AmmoId[];
  price: number;
}

/** The kits worth a look within these rules and gems: nothing, one structure, one round, or a structure and a round. */
function kits(obs: Observation): Kit[] {
  const items = shopItems(obs.rules);
  const purse = obs.purse[obs.me];
  const forts = items.filter((i) => i.kind === "fort");
  const rounds = items.filter((i) => i.kind === "ammo" && !i.weapon.mound && i.weapon.damage > 0);
  const out: Kit[] = [{ name: "keep", forts: [], rounds: [], price: 0 }];
  for (const f of forts) out.push({ name: f.id, forts: [f.id as FortId], rounds: [], price: f.price });
  for (const r of rounds) out.push({ name: r.id, forts: [], rounds: [r.id as AmmoId], price: r.price });
  for (const f of forts) for (const r of rounds) out.push({ name: `${f.id}+${r.id}`, forts: [f.id as FortId], rounds: [r.id as AmmoId], price: f.price + r.price });
  return out.filter((k) => k.price <= purse);
}

function ordersFor(obs: Observation, x: number, kit: Kit): DeployOrders {
  const actions: DeployAction[] = [];
  const tanks = obs.tanks.map((t) => (t.id === obs.me ? placeTank(obs.terrain, obs.me, x, t.health) : t));
  for (const f of kit.forts) actions.push({ kind: "buy", item: f }, { kind: "build", item: f, x: defaultSpot(tanks, obs.me, f) });
  for (const r of kit.rounds) actions.push({ kind: "buy", item: r });
  return { x, actions };
}

/** The field after these orders, or null if the match would refuse them. */
function campAfter(obs: Observation, orders: DeployOrders): World | null {
  const w = worldOf(obs);
  const camp: Camp = {
    terrain: w.terrain,
    tanks: w.tanks,
    purse: [obs.purse[0], obs.purse[1]],
    spent: [0, 0],
    stock: [{ ...obs.stock[0] }, { ...obs.stock[1] }],
    ammo: [{ ...obs.ammo[0] }, { ...obs.ammo[1] }],
  };
  if (applyOrders(camp, obs.rules.deployment!, shopItems(obs.rules), obs.me, orders)) return null;
  return { terrain: camp.terrain, tanks: camp.tanks, gems: w.gems };
}

/** The world with the enemy guessed at column x. */
function withEnemyAt(world: World, enemy: PlayerId, x: number): World {
  return { ...world, tanks: world.tanks.map((t) => (t.id === enemy ? placeTank(world.terrain, enemy, x, t.health) : t)) };
}

/** Places in its own territory to compare: where it stands, and `n` spread evenly. */
function spots(obs: Observation, n: number): number[] {
  const rules = obs.rules.deployment!;
  const [a, b] = territory(rules, obs.terrain.w, obs.me);
  const want = [Math.round(obs.tanks.find((t) => t.id === obs.me)!.x)];
  for (let i = 0; i < n; i++) want.push(Math.round(a + ((i + 0.5) / n) * (b - a)));
  const out: number[] = [];
  for (const x of want) {
    const at = nearestEmplacement(obs.terrain, rules, obs.me, x);
    if (at !== null && !out.some((o) => Math.abs(o - at) < 12)) out.push(at);
  }
  return out;
}

/** Its best shot at each guess and the guessed enemy's best back, averaged. */
function* exchangeAt(obs: Observation, world: World, guesses: number[], budget: number, ctl: PlanControl): Generator<void, { give: number; take: number }> {
  const enemy: PlayerId = obs.me === 0 ? 1 : 0;
  let give = 0;
  let take = 0;
  for (const gx of guesses) {
    if (ctl.stop) break;
    const w = withEnemyAt(world, enemy, gx);
    give += (yield* probeBest(withWorld(obs, w), 0, budget, null)).value;
    take += (yield* probeBest(withWorld(obs, w, enemy), 0, budget, null)).value;
  }
  return { give: give / guesses.length, take: take / guesses.length };
}

/** What one shot of a premium round does from here beyond the basic shells, averaged over the guesses. */
function* roundGain(obs: Observation, world: World, guesses: number[], round: AmmoId, budget: number, basic: number): Generator<void, number> {
  const enemy: PlayerId = obs.me === 0 ? 1 : 0;
  let best = 0;
  for (const gx of guesses) {
    const w = withEnemyAt(world, enemy, gx);
    // probeBest searches the first weapons of the arsenal: an arsenal of this round alone.
    const one = { ...obs.rules, arsenal: [obs.rules.armory!.find((a) => a.id === round)!.weapon] };
    best += (yield* probeBest({ ...withWorld(obs, w), rules: one }, 0, budget, null)).value;
  }
  return Math.max(0, best / guesses.length - basic);
}

export function* planDeploymentSteps(obs: Observation, prof: Profile, ctl: PlanControl = { stop: false }): Generator<void, DeployPlan> {
  const simple = simpleDeployment(obs);
  const fallback: DeployPlan = { orders: simple, score: 0, kit: "keep", options: [] };
  if (!obs.rules.deployment || prof.deploySpots <= 0 || prof.probeTries <= 0) return fallback;
  const enemy: PlayerId = obs.me === 0 ? 1 : 0;
  const [ea, eb] = territory(obs.rules.deployment, obs.terrain.w, enemy);
  const guesses = ENEMY_GUESSES.map((f) => nearestEmplacement(obs.terrain, obs.rules.deployment!, enemy, Math.round(ea + f * (eb - ea)))).filter((x): x is number => x !== null);
  if (guesses.length === 0) return fallback;
  // Smaller searches than a battle turn's: it compares places and kits, it doesn't aim (measured: the full budget took
  // over 5 s at L10 on a phone-speed CPU, against ~2 s for this).
  const budget = Math.round(prof.probeTries * 0.6);
  const worth = gemWorth(obs);
  const options: DeployPlan["options"] = [];

  // 1. The bare places.
  const bare: { x: number; score: number; give: number; take: number; world: World }[] = [];
  for (const x of spots(obs, prof.deploySpots)) {
    if (ctl.stop) break;
    const world = campAfter(obs, { x, actions: [] });
    if (!world) continue;
    const e = yield* exchangeAt(obs, world, guesses, budget, ctl);
    const score = e.give - e.take;
    bare.push({ x, score, give: e.give, take: e.take, world });
    options.push({ x, kit: "keep", score });
  }
  if (bare.length === 0) return fallback;
  bare.sort((a, b) => b.score - a.score || a.x - b.x);
  let best: DeployPlan = { orders: { x: bare[0].x, actions: [] }, score: bare[0].score, kit: "keep", options };

  // 2. Kits on the best place.
  if (prof.deployKits) {
    for (const place of bare.slice(0, 1)) {
      const roundValue = new Map<string, number>();
      const fortValue = new Map<string, number | null>();
      for (const kit of kits(obs)) {
        if (ctl.stop || kit.name === "keep") continue;
        let gain = 0;
        for (const f of kit.forts) {
          if (!fortValue.has(f)) {
            const world = campAfter(obs, ordersFor(obs, place.x, { name: f, forts: [f], rounds: [], price: 0 }));
            if (!world) fortValue.set(f, null);
            else {
              const e = yield* exchangeAt(obs, world, guesses, budget, ctl);
              fortValue.set(f, e.give - place.give + BUILD_TURNS * (place.take - e.take));
            }
          }
          const v = fortValue.get(f);
          if (v === null || v === undefined) gain = -Infinity;
          else gain += v;
        }
        for (const r of kit.rounds) {
          if (!roundValue.has(r)) roundValue.set(r, yield* roundGain(obs, place.world, guesses, r, budget, place.give));
          gain += roundValue.get(r)!;
        }
        if (!Number.isFinite(gain)) continue;
        const orders = ordersFor(obs, place.x, kit);
        if (!campAfter(obs, orders)) continue;
        const score = place.score + gain - worth * kit.price;
        options.push({ x: place.x, kit: kit.name, score });
        if (score > best.score) best = { orders, score, kit: kit.name, options };
      }
    }
  }
  return best;
}

export function planDeployment(obs: Observation, prof: Profile): DeployPlan {
  const g = planDeploymentSteps(obs, prof);
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}

/** The same deployment spread over frames (see ai.ts planTurnSliced). */
export async function planDeploymentSliced(obs: Observation, prof: Profile, opts: SliceOptions = {}): Promise<{ plan: DeployPlan; stats: SlicedStats }> {
  const ctl: PlanControl = { stop: false };
  const { value, stats } = await runSliced(planDeploymentSteps(obs, prof, ctl), ctl, opts);
  return { plan: value, stats };
}
