import { shopItems, type ShopItem } from "./armory";
import { campBuyProblem, heldIn, type Camp } from "./deploy";
import type { Rules } from "./rules";
import type { PlayerId } from "./tanks";

/*
 * What the weapon picker and the shop list say (Phase 7c), from the rules
 * data and what a player holds: names, purposes (blurbs), prices, holding
 * limits, rounds held, and why something can't be used or bought, in the
 * match's own words (campBuyProblem). Pure, so it's tested without a page.
 */

export interface RowData {
  id: string;
  kind: "weapon" | "fort" | "ammo";
  name: string;
  badge: string;
  blurb: string;
  meta: string;
  note: string | null;
  selected: boolean;
  unavailable: boolean;
}

export interface GroupData {
  label: string;
  rule: string;
  rows: RowData[];
}

/** What a player holds and can spend: the match, or a Round 0 draft (same fields). */
export type Holdings = Pick<Camp, "stock" | "ammo" | "purse">;

const rounds = (n: number) => `${n} ${n === 1 ? "round" : "rounds"}`;

/** Every weapon of the rules: the basic ones (unlimited), then each premium one (available only while rounds are held). */
export function weaponGroups(rules: Rules, have: Holdings, player: PlayerId, selected: string): GroupData[] {
  const basic: GroupData = {
    label: "Basic weapons",
    rule: "Always available, unlimited. Firing uses your turn.",
    rows: rules.arsenal.map((w) => ({ id: w.id, kind: "weapon", name: w.name, badge: "∞", blurb: w.blurb, meta: "Unlimited", note: null, selected: w.id === selected, unavailable: false })),
  };
  const armory = rules.armory ?? [];
  if (armory.length === 0) return [basic];
  const premium: GroupData = {
    label: "Premium weapons",
    rule: "Bought in the Shop. Firing uses your turn and one round.",
    rows: armory.map((a) => {
      const n = have.ammo[player][a.id] ?? 0;
      return {
        id: a.id,
        kind: "weapon",
        name: a.weapon.name,
        badge: n > 0 ? `×${n}` : "×0",
        blurb: a.weapon.blurb,
        meta: `${rounds(n)} held · hold up to ${a.hold} · ${a.price} gems each`,
        note: n > 0 ? null : `None held: buy one in the Shop for ${a.price} gems.`,
        selected: a.id === selected && n > 0,
        unavailable: n === 0,
      };
    }),
  };
  return [basic, premium];
}

/** The shop's items in the rules' order (the order of the 1–N keys), structures and premium rounds apart, with what each costs, the limits, and what buying or building does to the turn. */
export function shopGroups(rules: Rules, have: Holdings, player: PlayerId, selected: string, roundZero: boolean): GroupData[] {
  const items = shopItems(rules);
  const row = (f: ShopItem): RowData => {
    const n = heldIn(have, player, f);
    const problem = campBuyProblem(have, items, player, f.id);
    return {
      id: f.id,
      kind: f.kind,
      name: f.name,
      badge: `${f.price}`,
      blurb: f.blurb,
      meta: f.kind === "fort" ? `Hold up to ${f.hold} unbuilt · you have ${n}` : `Hold up to ${f.hold} · you have ${n}`,
      // A structure already held can be built even when another can't be bought.
      note: f.kind === "fort" && n > 0 ? (problem ? `Ready to build. ${problem}` : "Ready to build.") : problem,
      selected: f.id === selected,
      unavailable: false,
    };
  };
  const forts = items.filter((i) => i.kind === "fort");
  const ammo = items.filter((i) => i.kind === "ammo");
  const out: GroupData[] = [];
  if (forts.length) {
    out.push({
      label: "Structures",
      rule: roundZero ? "Buying and building in Round 0 don't use a turn." : "Buying keeps your turn. Building one uses your turn.",
      rows: forts.map(row),
    });
  }
  if (ammo.length) {
    out.push({
      label: "Premium rounds",
      rule: roundZero ? "Buying in Round 0 doesn't use a turn. Each shot fired uses one round." : "Buying keeps your turn: you can fire it straight away. Each shot uses one round.",
      rows: ammo.map(row),
    });
  }
  return out;
}
