import { describe, expect, it } from "vitest";
import { LOOKS, burstWeapon, damageLabel, jitter, lookOf, shooterOf, shotEnding } from "./effects";
import { commitDeployment, finishTurn, fire, newMatch, restore, saveOf, type PresetChoice, type SavedMatch } from "./logic";
import { observe } from "./observe";
import { simpleDeployment } from "./ai";
import { CURRENT_RULES } from "./rules";
import { runShot, type ShotEvent } from "./shot";
import { distanceToTank } from "./tanks";

/*
 * Real shots from real matches (the same ones the 7d screenshots use):
 * Player 1 holds a Heavy Mortar, a Breacher and a Dirt Bomb, both tanks
 * placed by the game's own deployment.
 */
const saves = new Map<string, SavedMatch>();
function match(seed: number, choice: PresetChoice): SavedMatch {
  const key = `${seed}:${choice}`;
  if (!saves.has(key)) {
    const m = newMatch(seed, choice, CURRENT_RULES, { startGems: 30 });
    commitDeployment(m, {
      x: simpleDeployment(observe(m, 0)).x,
      actions: [
        { kind: "buy", item: "heavy-mortar" },
        { kind: "buy", item: "breacher" },
        { kind: "buy", item: "dirt-bomb" },
      ],
    });
    commitDeployment(m, { x: simpleDeployment(observe(m, 1)).x, actions: [] });
    saves.set(key, saveOf(m));
  }
  return saves.get(key)!;
}

function shoot(weapon: string, angle: number, power: number, seed = 3, choice: PresetChoice = "flats") {
  const m = restore(match(seed, choice));
  const sim = fire(m, { angle, power }, weapon);
  // Read at launch, as the battlefield does: a finished shot has no shells left.
  const shooter = shooterOf(sim);
  runShot(sim);
  const mined = finishTurn(m, sim)?.value ?? 0;
  return { sim, mined, shooter, ending: shotEnding(sim, mined) };
}

const kinds = (ev: readonly ShotEvent[]) => ev.map((e) => e.kind);

describe("shot endings (Phase 7d)", () => {
  it("a Mortar that bursts and hurts no one says No damage, where it burst", () => {
    const { sim, ending } = shoot("mortar", 72, 92);
    expect(kinds(sim.events)).not.toContain("damage");
    const burst = sim.events.find((e) => e.kind === "explode")!;
    expect(ending).toEqual({ kind: "no-damage", label: "No damage", x: burst.x, y: burst.y });
  });

  it("a shot that flies off the field says so, on the side it left", () => {
    const { sim, ending } = shoot("mortar", 30, 96);
    expect(kinds(sim.events)).toContain("leave");
    expect(ending?.kind).toBe("off");
    expect(ending?.label).toBe("Off the field");
    expect(ending?.side).toBe(1);
  });

  it("a Mortar that bursts beside the enemy, with ground between, says Blocked", () => {
    // Seed 3 "rolling": the burst is ~28 px from Player 2's tank, inside the Mortar's 42 px reach, and does nothing.
    const { sim, ending } = shoot("mortar", 30, 86, 3, "rolling");
    expect(kinds(sim.events)).toEqual(["launch", "explode"]);
    const burst = sim.events.find((e) => e.kind === "explode")!;
    expect(distanceToTank(sim.tanks[1], burst.x, burst.y)).toBeLessThan(sim.weapon.blastRadius * 0.75);
    expect(ending).toEqual({ kind: "blocked", label: "Blocked", x: burst.x, y: burst.y });
  });

  it("a shot that did damage gets no ending note (its numbers say it)", () => {
    expect(shoot("mortar", 70, 92).ending).toBeNull();
    expect(shoot("heavy-mortar", 64, 96).ending).toBeNull();
  });

  it("a shot that collected gems gets no ending note", () => {
    const r = shoot("mortar", 62, 96);
    expect(r.mined).toBeGreaterThan(0);
    expect(kinds(r.sim.events)).not.toContain("damage");
    expect(r.ending).toBeNull();
  });

  it("a Dirt Bomb landing on the tank raises a mound and claims nothing", () => {
    const { sim, ending } = shoot("dirt-bomb", 74, 96);
    expect(sim.events.some((e) => e.kind === "explode" && e.direct !== null)).toBe(true);
    expect(kinds(sim.events)).toContain("mound");
    expect(kinds(sim.events)).not.toContain("damage");
    expect(ending).toBeNull();
  });

  it("never claims anything over a sweep of real shots: no note with damage, Blocked only close to a tank", () => {
    let blocked = 0;
    for (const weapon of ["mortar", "heavy-mortar", "spike", "breacher", "scatter"])
      for (let angle = 30; angle <= 78; angle += 6)
        for (const power of [65, 80, 86]) {
          const { sim, ending } = shoot(weapon, angle, power, 3, "rolling");
          if (!ending) continue;
          expect(kinds(sim.events)).not.toContain("damage");
          expect(kinds(sim.events)).not.toContain("mound");
          if (ending.kind === "blocked") {
            blocked++;
            const close = sim.events.some(
              (e) => e.kind === "explode" && sim.tanks.some((t) => distanceToTank(t, e.x, e.y) < burstWeapon(sim, e).blastRadius),
            );
            expect(close).toBe(true);
          }
        }
    // The sweep has to reach the case it guards.
    expect(blocked).toBeGreaterThan(0);
  }, 30_000);
});

describe("damage labels", () => {
  it("say the cause in words for a direct hit and a fall, and nothing extra for blast", () => {
    const { sim } = shoot("mortar", 70, 92);
    const dmg = sim.events.filter((e): e is Extract<ShotEvent, { kind: "damage" }> => e.kind === "damage");
    expect(dmg.map((e) => damageLabel(e).note)).toEqual(["Direct hit", "Fall"]);
    expect(damageLabel(dmg[0]).main).toBe(`−${dmg[0].amount}`);
    const blast = shoot("heavy-mortar", 64, 96).sim.events.find((e) => e.kind === "damage" && e.cause === "blast");
    expect(blast && damageLabel(blast as Extract<ShotEvent, { kind: "damage" }>).note).toBeNull();
  });
});

describe("looks", () => {
  it("give every weapon its own trail, and Scatter fragments the fragment's look", () => {
    const ids = ["mortar", "heavy-mortar", "spike", "breacher", "scatter", "dirt-bomb"];
    expect(new Set(ids.map((id) => LOOKS[id].trail)).size).toBe(ids.length);
    expect(lookOf("no-such-weapon")).toBe(LOOKS.mortar);
    const { sim } = shoot("scatter", 74, 96);
    const frag = sim.events.find((e): e is Extract<ShotEvent, { kind: "explode" }> => e.kind === "explode" && e.frag !== undefined)!;
    expect(burstWeapon(sim, frag).id).toBe("scatter-fragment");
  });

  it("know who fired, and jitter is the same every time", () => {
    expect(shoot("mortar", 72, 92).shooter).toBe(0);
    expect(jitter(1.5, 2, 3)).toBe(jitter(1.5, 2, 3));
    expect(jitter(1.5, 2, 3)).toBeGreaterThanOrEqual(0);
    expect(jitter(1.5, 2, 3)).toBeLessThan(1);
  });
});
