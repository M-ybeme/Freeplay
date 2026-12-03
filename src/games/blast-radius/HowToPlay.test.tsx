import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { shopItems } from "./armory";
import { HowToPlay } from "./HowToPlay";
import { CURRENT_RULES, RULES_3, type Rules } from "./rules";

/*
 * Phase 7b: How to play is written from the rules themselves, so its
 * weapons, prices, holding limits, starting gems and turn limit can't drift
 * from the game's, and sections for things a match doesn't have don't show.
 */

const text = (rules: Rules) =>
  renderToStaticMarkup(<HowToPlay open={false} rules={rules} onClose={() => {}} onResetTips={() => {}} tipsReset={false} />)
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");

describe("How to play", () => {
  it("names every weapon and shop item with its own blurb, price and holding limit", () => {
    const t = text(CURRENT_RULES);
    for (const w of CURRENT_RULES.arsenal) expect(t).toContain(`${w.name} ${w.blurb}`);
    for (const i of shopItems(CURRENT_RULES)) {
      expect(t).toContain(i.name);
      expect(t).toContain(i.blurb);
      expect(t).toContain(i.kind === "ammo" ? `${i.price} gems a round; hold up to ${i.hold}.` : `${i.price} gems; hold up to ${i.hold} unbuilt.`);
    }
  });

  it("states the turn limit and starting gems from the rules", () => {
    const t = text(CURRENT_RULES);
    expect(t).toContain(`at most ${CURRENT_RULES.turnLimit} turns (${CURRENT_RULES.turnLimit! / 2} each)`);
    expect(t).toContain(`starts with ${CURRENT_RULES.deployment!.startGems} gems`);
  });

  it("has the eight topics plus controls, and only what a match's rules include", () => {
    const all = text(CURRENT_RULES);
    for (const s of ["Winning", "Round 0: deployment", "Aiming and firing", "Basic weapons", "Premium weapons", "Gems and mining", "Shop and fortifications", "One player or two", "Controls"]) expect(all).toContain(s);
    const old = text(RULES_3);
    for (const s of ["Round 0: deployment", "Premium weapons", "Gems and mining", "Shop and fortifications", "turns ("]) expect(old).not.toContain(s);
    expect(old).toContain("Basic weapons");
  });
});
