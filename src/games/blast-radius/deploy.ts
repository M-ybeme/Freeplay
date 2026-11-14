import { itemIn, type AmmoId, type AmmoStock, type ShopId, type ShopItem } from "./armory";
import { applyBuild, planBuild, type BuildPlan, type FortId } from "./fortify";
import { TANK_W, placeTank, type PlayerId, type Tank } from "./tanks";
import { cloneTerrain, surfaceY, type Terrain } from "./terrain";

/*
 * Round 0: deployment (rules 6+). Before the first shot each player, in
 * private, chooses where in their own territory to set up their tank,
 * spends their starting gems in the shop and builds. Player 1 deploys
 * first on the untouched field, then Player 2, also on the untouched
 * field: neither sees the other's choices until both have committed, when
 * both are applied together. Territories don't overlap, so the order of
 * applying them can't matter.
 *
 * A player's deployment is one set of orders: where the tank goes, then
 * purchases and builds in order. Everything here works on a small "camp"
 * (ground, tanks, purse, stock) so the same code checks a draft on a copy
 * of the field, applies the final orders to the match, and can later serve
 * a computer opponent.
 */

export interface DeployRules {
  /** Gems each player starts with, to spend now or keep for the battle (a match can set its own; see logic.ts MatchSetup). */
  startGems: number;
  /** Player 1's territory as fractions of the field's width; Player 2's is its mirror image. */
  zone: readonly [number, number];
}

/** Buying takes anything for sale (rules 7 add ammunition); only fortifications are built. */
export type DeployAction = { kind: "buy"; item: ShopId } | { kind: "build"; item: FortId; x: number };

export interface DeployOrders {
  /** The column the tank sets up at. */
  x: number;
  actions: DeployAction[];
}

/** What a player's deployment works on: their ground, the tanks, their gems and what they hold. */
export interface Camp {
  terrain: Terrain;
  tanks: Tank[];
  purse: [number, number];
  spent: [number, number];
  stock: [Record<FortId, number>, Record<FortId, number>];
  /** Premium rounds held (rules 7+; always empty before). */
  ammo: [AmmoStock, AmmoStock];
}

/** Steepest ground a tank can be set up on (radians, across its length). */
export const MAX_SETUP_SLOPE = 0.35;
const HALF = TANK_W / 2;

/** The columns `player` may set up and build in (inclusive). */
export function territory(rules: DeployRules, w: number, player: PlayerId): [number, number] {
  const a = Math.round(rules.zone[0] * w);
  const b = Math.round(rules.zone[1] * w);
  return player === 0 ? [a, b] : [w - 1 - b, w - 1 - a];
}

/** Why `player` can't set up their tank at column x, or null if they can. */
export function emplacementProblem(t: Terrain, rules: DeployRules, player: PlayerId, x: number): string | null {
  const [a, b] = territory(rules, t.w, player);
  if (!Number.isInteger(x) || x < a || x > b) return "Set up inside your own territory.";
  const tank = placeTank(t, player, x);
  if (tank.y >= t.h) return "Nothing solid to set up on there.";
  const left = Math.min(surfaceY(t, x - HALF + 2, tank.y - 12), tank.y + 12);
  const right = Math.min(surfaceY(t, x + HALF - 2, tank.y - 12), tank.y + 12);
  if (Math.abs(Math.atan2(right - left, TANK_W - 4)) > MAX_SETUP_SLOPE) return "Too steep to set up there.";
  return null;
}

/** The nearest column to `from` where `player` can set up, searching their territory outwards; null if nowhere. */
export function nearestEmplacement(t: Terrain, rules: DeployRules, player: PlayerId, from: number): number | null {
  const [a, b] = territory(rules, t.w, player);
  for (let d = 0; d <= b - a; d++) {
    for (const x of d === 0 ? [from] : [from - d, from + d]) if (x >= a && x <= b && emplacementProblem(t, rules, player, x) === null) return x;
  }
  return null;
}

/** "a wall", "an earthwork". */
export const an = (name: string) => `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name.toLowerCase()}`;

/** How many of `item` a player holds in a camp (or match): fortifications unbuilt, rounds unfired. */
export function heldIn(camp: Pick<Camp, "stock" | "ammo">, player: PlayerId, item: ShopItem): number {
  return item.kind === "fort" ? camp.stock[player][item.id] : (camp.ammo[player][item.id] ?? 0);
}

/** Why `player` can't buy `item` now (in a camp, or the match: they share these fields), or null. Rules: what they hold, and their gems. */
export function campBuyProblem(camp: Pick<Camp, "stock" | "ammo" | "purse">, items: readonly ShopItem[], player: PlayerId, id: string): string | null {
  const f = itemIn(items, id);
  if (!f) return "That isn't for sale.";
  const use = f.kind === "fort" ? "build" : "fire";
  if (heldIn(camp, player, f) >= f.hold) return f.hold === 1 ? `You already hold ${an(f.name)}: ${use} it first.` : `You can hold ${f.hold} at a time: ${use} one first.`;
  if (camp.purse[player] < f.price) return `Not enough gems: ${an(f.name)} costs ${f.price} and you have ${camp.purse[player]}.`;
  return null;
}

/** `player` buys `id` in the camp (or match), which must be allowed (see campBuyProblem). */
export function campBuy(camp: Pick<Camp, "stock" | "ammo" | "purse" | "spent">, items: readonly ShopItem[], player: PlayerId, id: string): void {
  const f = itemIn(items, id)!;
  camp.purse[player] -= f.price;
  camp.spent[player] += f.price;
  if (f.kind === "fort") camp.stock[player][f.id] += 1;
  else camp.ammo[player][f.id as AmmoId] = (camp.ammo[player][f.id as AmmoId] ?? 0) + 1;
}

/** Where `item` would go at column x in `player`'s camp, and whether it can: inside their territory, held, and allowed by the ground. */
export function campBuildPlan(camp: Camp, rules: DeployRules, items: readonly ShopItem[], player: PlayerId, item: FortId, x: number): BuildPlan {
  const plan = planBuild(camp.terrain, camp.tanks, player, item, x);
  const f = itemIn(items, item);
  if (!f || f.kind !== "fort") return { ...plan, ok: false, reason: "That isn't for sale." };
  if (plan.cells.length) {
    const [a, b] = territory(rules, camp.terrain.w, player);
    const out = plan.cells.some((i) => {
      const cx = i % camp.terrain.w;
      return cx < a || cx > b;
    });
    if (out) return { ...plan, ok: false, reason: "Build inside your own territory." };
  }
  if (camp.stock[player][item] < 1) return { ...plan, ok: false, reason: `Buy ${an(f.name)} first.` };
  // A bunker goes round the tank wherever it stands; the order records that column, so a saved order can't drift.
  if (item === "bunker" && x !== camp.tanks.find((t) => t.id === player)!.x) return { ...plan, ok: false, reason: "A bunker is built round your tank." };
  return plan;
}

/** How far a tank may be moved in one go while orders are re-checked (bounds the cost of a step). */
const REPOSITION_REACH = 120;

/**
 * Moving the tank by `dx` while drafting `orders` on `base` (the untouched camp). With nothing built the tank goes
 * anywhere (a refused emplacement is shown, and Ready says why). With structures placed, every order is re-checked
 * at the new column, and if they don't all still hold there the tank goes on in the same direction to the first
 * column where they do (so it can be set up past its own wall). A bunker holds the tank where it is: it's built
 * round it. Returns the new column, or the old one and why not.
 */
export function repositionTank(base: Camp, rules: DeployRules, shop: readonly ShopItem[], player: PlayerId, orders: DeployOrders, dx: number): { x: number; reason: string | null } {
  if (orders.actions.some((a) => a.kind === "build" && a.item === "bunker")) return { x: orders.x, reason: "Your bunker holds your tank in place: undo it to move." };
  const clampX = (x: number) => Math.max(0, Math.min(base.terrain.w - 1, x));
  const target = clampX(orders.x + dx);
  if (!orders.actions.some((a) => a.kind === "build")) return { x: target, reason: null };
  const [a, b] = territory(rules, base.terrain.w, player);
  const step = Math.sign(dx) || 1;
  let first: string | null = null;
  for (let x = target, n = 0; x >= a && x <= b && n <= REPOSITION_REACH; x += step, n++) {
    if (emplacementProblem(base.terrain, rules, player, x)) continue;
    const why = applyOrders(copyCamp(base), rules, shop, player, { ...orders, x });
    if (!why) return { x, reason: null };
    first ??= why.reason;
  }
  const why = first ?? emplacementProblem(base.terrain, rules, player, target);
  return { x: orders.x, reason: why ? `Can't move your tank there: ${why}` : "Your tank can't go any further that way." };
}

/**
 * Carries out `player`'s orders on `camp` (changing it), stopping at the
 * first that can't be done. Returns null if they all could, otherwise why
 * not and which (-1 for the emplacement).
 */
export function applyOrders(camp: Camp, rules: DeployRules, shop: readonly ShopItem[], player: PlayerId, orders: DeployOrders): { at: number; reason: string } | null {
  const problem = emplacementProblem(camp.terrain, rules, player, orders.x);
  if (problem) return { at: -1, reason: problem };
  const k = camp.tanks.findIndex((t) => t.id === player);
  camp.tanks[k] = { ...placeTank(camp.terrain, player, orders.x), health: camp.tanks[k].health };
  for (let i = 0; i < orders.actions.length; i++) {
    const a = orders.actions[i];
    if (a.kind === "buy") {
      const why = campBuyProblem(camp, shop, player, a.item);
      if (why) return { at: i, reason: why };
      campBuy(camp, shop, player, a.item);
    } else {
      const plan = campBuildPlan(camp, rules, shop, player, a.item, a.x);
      if (!plan.ok) return { at: i, reason: plan.reason };
      applyBuild(camp.terrain, plan);
      camp.stock[player][a.item] -= 1;
    }
  }
  return null;
}

/**
 * A private copy of a camp, for drafting orders without touching the match.
 * `shareGround`: keep the same ground, for orders that build nothing (moving
 * the tank and buying never change it), saving a copy of the whole field.
 */
export function copyCamp(camp: Camp, shareGround = false): Camp {
  return {
    terrain: shareGround ? camp.terrain : cloneTerrain(camp.terrain),
    tanks: camp.tanks.map((t) => ({ ...t })),
    purse: [...camp.purse] as [number, number],
    spent: [...camp.spent] as [number, number],
    stock: [{ ...camp.stock[0] }, { ...camp.stock[1] }],
    ammo: [{ ...camp.ammo[0] }, { ...camp.ammo[1] }],
  };
}

export function isDeployOrders(v: unknown): v is DeployOrders {
  const o = v as DeployOrders;
  return (
    !!o &&
    Number.isInteger(o.x) &&
    Array.isArray(o.actions) &&
    o.actions.every((a) => a && typeof a.item === "string" && (a.kind === "buy" || (a.kind === "build" && Number.isFinite(a.x))))
  );
}
