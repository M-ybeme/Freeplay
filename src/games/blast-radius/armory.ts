import type { FortId, Fortification } from "./fortify";
import type { Rules } from "./rules";
import type { Weapon } from "./weapons";

/*
 * Premium ammunition (rules 7+): limited rounds of weapons that do
 * something the three basic weapons can't, bought with gems like
 * fortifications, in round 0 or between shots (buying never uses the
 * turn; firing does). The basic weapons stay unlimited. A premium weapon's
 * direct damage is never above the Mortar's: it earns its price by what it
 * does to the ground, not by hitting harder (weapons.test.ts checks this).
 *
 * A player holds at most `hold` rounds of each. Firing one uses it up; with
 * the last one gone, their weapon goes back to the first basic weapon, so
 * the weapon a player has chosen can always be fired.
 */

export type AmmoId = "heavy-mortar" | "breacher" | "dirt-bomb";

export interface Ammo {
  id: AmmoId;
  /** The weapon a round of this fires (its id is the ammo's id). */
  weapon: Weapon;
  /** Price in gems, per round. */
  price: number;
  /** How many rounds a player can hold at once. */
  hold: number;
}

/** Rounds of each premium weapon a player holds. */
export type AmmoStock = Partial<Record<AmmoId, number>>;

/** Anything the shop sells: a fortification (built later) or a round of ammunition (fired later). */
export type ShopId = FortId | AmmoId;

export type ShopItem =
  | { kind: "fort"; id: FortId; name: string; blurb: string; price: number; hold: number; fort: Fortification }
  | { kind: "ammo"; id: AmmoId; name: string; blurb: string; price: number; hold: number; weapon: Weapon };

/** Everything for sale under these rules: fortifications first, then ammunition. */
export function shopItems(rules: Pick<Rules, "shop" | "armory">): ShopItem[] {
  const forts: ShopItem[] = (rules.shop ?? []).map((f) => ({ kind: "fort", id: f.id, name: f.name, blurb: f.blurb, price: f.price, hold: f.hold, fort: f }));
  const ammo: ShopItem[] = (rules.armory ?? []).map((a) => ({ kind: "ammo", id: a.id, name: a.weapon.name, blurb: a.weapon.blurb, price: a.price, hold: a.hold, weapon: a.weapon }));
  return [...forts, ...ammo];
}

export function itemIn(items: readonly ShopItem[], id: string): ShopItem | undefined {
  return items.find((i) => i.id === id);
}

/** The premium ammunition behind a weapon id, or undefined for a basic (unlimited) weapon. */
export function ammoIn(rules: Pick<Rules, "armory">, id: string): Ammo | undefined {
  return rules.armory?.find((a) => a.id === id);
}

/** "a wall", "an earthwork", "2 heavy mortars". */
export function countOf(name: string, n: number): string {
  if (n > 1) return `${n} ${name.toLowerCase()}s`;
  return `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name.toLowerCase()}`;
}

/** What a player holds, in words: "a wall and 2 heavy mortars". Empty if nothing. */
export function holdingText(items: readonly ShopItem[], stock: Record<string, number>, ammo: AmmoStock): string {
  const parts = items.flatMap((i) => {
    const n = i.kind === "fort" ? (stock[i.id] ?? 0) : (ammo[i.id] ?? 0);
    return n > 0 ? [countOf(i.name, n)] : [];
  });
  return parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}
