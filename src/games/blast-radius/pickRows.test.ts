import { describe, expect, it } from "vitest";
import { shopItems } from "./armory";
import { newMatch } from "./logic";
import { shopGroups, weaponGroups, type Holdings } from "./pickRows";
import { CURRENT_RULES, RULES_5 } from "./rules";

/*
 * Phase 7c: what the weapon picker and shop list say comes from the rules
 * data and what a player holds, and their reasons match the match's own.
 */

const fresh = (): Holdings => {
  const m = newMatch(101, "rolling");
  return { stock: [{ ...m.stock[0] }, { ...m.stock[1] }], ammo: [{ ...m.ammo[0] }, { ...m.ammo[1] }], purse: [8, 8] };
};

describe("weapon picker rows", () => {
  it("lists all six weapons: the three basic ones unlimited, the three premium ones by rounds held", () => {
    const have = fresh();
    have.ammo[0] = { "heavy-mortar": 2, breacher: 1 };
    const [basic, premium] = weaponGroups(CURRENT_RULES, have, 0, "spike");
    expect(basic.rows.map((r) => r.name)).toEqual(["Mortar", "Spike", "Scatter"]);
    expect(premium.rows.map((r) => r.name)).toEqual(["Heavy Mortar", "Breacher", "Dirt Bomb"]);
    for (const r of basic.rows) expect([r.badge, r.meta, r.unavailable]).toEqual(["∞", "Unlimited", false]);
    expect(basic.rows.find((r) => r.selected)?.id).toBe("spike");
    const [hm, br, db] = premium.rows;
    expect([hm.badge, hm.unavailable, hm.meta]).toEqual(["×2", false, "2 rounds held · hold up to 2 · 3 gems each"]);
    expect([br.badge, br.unavailable, br.meta]).toEqual(["×1", false, "1 round held · hold up to 2 · 4 gems each"]);
    expect([db.badge, db.unavailable, db.note]).toEqual(["×0", true, "None held: buy one in the Shop for 2 gems."]);
    // Each row's purpose is the weapon's own blurb.
    for (const r of [...basic.rows, ...premium.rows]) {
      const w = CURRENT_RULES.arsenal.find((a) => a.id === r.id) ?? CURRENT_RULES.armory!.find((a) => a.id === r.id)!.weapon;
      expect(r.blurb).toBe(w.blurb);
    }
  });

  it("a premium weapon with no rounds is never shown as selected", () => {
    expect(weaponGroups(CURRENT_RULES, fresh(), 0, "dirt-bomb")[1].rows.find((r) => r.id === "dirt-bomb")!.selected).toBe(false);
  });

  it("rules without premium rounds have only the basic group", () => {
    expect(weaponGroups(RULES_5, fresh(), 0, "mortar").map((g) => g.label)).toEqual(["Basic weapons"]);
  });
});

describe("shop rows", () => {
  it("separates structures from premium rounds, in the order of the number keys, with each item's price, purpose and limit", () => {
    const groups = shopGroups(CURRENT_RULES, fresh(), 0, "wall", false);
    expect(groups.map((g) => g.label)).toEqual(["Structures", "Premium rounds"]);
    // The list reads in the same order as the 1–N keys.
    expect(groups.flatMap((g) => g.rows.map((r) => r.id))).toEqual(shopItems(CURRENT_RULES).map((i) => i.id));
    const rows = groups.flatMap((g) => g.rows);
    for (const item of shopItems(CURRENT_RULES)) {
      const r = rows.find((x) => x.id === item.id)!;
      expect([r.name, r.badge, r.blurb, r.kind]).toEqual([item.name, `${item.price}`, item.blurb, item.kind]);
      expect(r.meta).toBe(item.kind === "fort" ? `Hold up to ${item.hold} unbuilt · you have 0` : `Hold up to ${item.hold} · you have 0`);
    }
    expect(rows.find((r) => r.selected)?.id).toBe("wall");
  });

  it("says what buying and building do to the turn, in Round 0 and in battle", () => {
    const battle = shopGroups(CURRENT_RULES, fresh(), 0, "wall", false);
    expect(battle[1].rule).toMatch(/Buying keeps your turn/);
    expect(battle[0].rule).toBe("Buying keeps your turn. Building one uses your turn.");
    const r0 = shopGroups(CURRENT_RULES, fresh(), 0, "wall", true);
    expect(r0[0].rule).toBe("Buying and building in Round 0 don't use a turn.");
    expect(r0[1].rule).toMatch(/Round 0 doesn't use a turn/);
  });

  it("not enough gems: the match's own reason", () => {
    const have = fresh();
    have.purse[0] = 3;
    const rows = shopGroups(CURRENT_RULES, have, 0, "wall", false).flatMap((g) => g.rows);
    expect(rows.find((r) => r.id === "bunker")!.note).toBe("Not enough gems: a bunker costs 8 and you have 3.");
    expect(rows.find((r) => r.id === "heavy-mortar")!.note).toBeNull();
  });

  it("a full holding: rounds say fire one first; a held structure is ready to build", () => {
    const have = fresh();
    have.ammo[0] = { "heavy-mortar": 2 };
    have.stock[0] = { ...have.stock[0], bunker: 1, wall: 1 };
    const rows = shopGroups(CURRENT_RULES, have, 0, "wall", false).flatMap((g) => g.rows);
    expect(rows.find((r) => r.id === "heavy-mortar")!.note).toBe("You can hold 2 at a time: fire one first.");
    expect(rows.find((r) => r.id === "heavy-mortar")!.meta).toBe("Hold up to 2 · you have 2");
    expect(rows.find((r) => r.id === "bunker")!.note).toBe("Ready to build. You already hold a bunker: build it first.");
    expect(rows.find((r) => r.id === "wall")!.note).toBe("Ready to build.");
  });

  it("reads the other seat's holdings for Player 2", () => {
    const have = fresh();
    have.purse[1] = 1;
    const rows = shopGroups(CURRENT_RULES, have, 1, "wall", false).flatMap((g) => g.rows);
    expect(rows.find((r) => r.id === "earthwork")!.note).toBe("Not enough gems: an earthwork costs 2 and you have 1.");
  });
});
