#!/usr/bin/env node
// Browser regression for Blast Radius: reloading while a shot is in flight (Phase 8b's Major defect).
//
// A shot is saved the moment it's fired, so a reload mid-flight must land it, never take it back.
// This checks that a person's shot, the computer's shot and a match-ending shot (a win and a loss)
// each count exactly once: ammunition, turns and the solo win/loss record, across repeated reloads.
//
// Runs against the production build: `npm run test:browser` builds, serves `dist` on a free port with
// Vite's own preview server, and drives the installed Chrome (or Edge) through playwright-core.
// No browser download, no React test framework. Exit code 1 on any failure.
import { chromium } from "playwright-core";
import { preview } from "vite";

const KEY = "freeplay:blast-radius:match";
const RECORDS = "freeplay:blast-radius:records";

// Saved matches (rules 9), from real play. Each is one step from the situation under test.
const SAVES = {
  // Two players, flats; Player 1 holds 1 Heavy Mortar, 1 Breacher, 1 Dirt Bomb; Player 1 to fire.
  heavy: { version: 2, rules: 9, seed: 3, choice: "flats", setup: { startGems: 30 }, log: [
    { kind: "deploy", player: 0, x: 250, actions: [{ kind: "buy", item: "heavy-mortar" }, { kind: "buy", item: "breacher" }, { kind: "buy", item: "dirt-bomb" }] },
    { kind: "deploy", player: 1, x: 864, actions: [] },
  ] },
  // Solo against level 2, rolling; you to fire. Angle 40, power 84 with the Mortar destroys the computer.
  victory: { version: 2, rules: 9, seed: 3, choice: "rolling", opponent: { player: 1, level: 2 }, log: [
    { kind: "deploy", player: 0, x: 294, actions: [] }, { kind: "deploy", player: 1, x: 1070, actions: [] },
    { kind: "shot", angle: 33, power: 57, weapon: "spike" }, { kind: "shot", angle: 104, power: 73, weapon: "spike" },
    { kind: "shot", angle: 40, power: 83, weapon: "mortar" }, { kind: "shot", angle: 108, power: 100, weapon: "mortar" },
    { kind: "shot", angle: 40, power: 82, weapon: "mortar" }, { kind: "shot", angle: 131, power: 72, weapon: "mortar" },
  ] },
  // Solo against level 2, rolling; the computer is to fire, and its shot destroys you.
  defeat: { version: 2, rules: 9, seed: 1, choice: "rolling", opponent: { player: 1, level: 2 }, log: [
    { kind: "deploy", player: 0, x: 184, actions: [] }, { kind: "deploy", player: 1, x: 1028, actions: [] },
    { kind: "shot", angle: 69, power: 66, weapon: "spike" }, { kind: "shot", angle: 141, power: 78, weapon: "mortar" },
    { kind: "shot", angle: 52, power: 61, weapon: "spike" }, { kind: "shot", angle: 148, power: 72, weapon: "scatter" },
    { kind: "shot", angle: 53, power: 85, weapon: "mortar" }, { kind: "shot", angle: 168, power: 99, weapon: "mortar" },
    { kind: "shot", angle: 36, power: 67, weapon: "spike" }, { kind: "shot", angle: 171, power: 100, weapon: "mortar" },
    { kind: "shot", angle: 36, power: 66, weapon: "spike" },
  ] },
};

let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "PASS" : "FAIL"} ${msg}`); if (!ok) failures++; };

async function launch() {
  for (const channel of ["chrome", "msedge"]) {
    try { return await chromium.launch({ channel }); } catch { /* try the next */ }
  }
  throw new Error("No installed Chrome or Edge found for playwright-core.");
}

const server = await preview({ preview: { port: 0, strictPort: false, open: false }, logLevel: "warn" });
const base = server.resolvedUrls?.local?.[0]?.replace(/\/$/, "");
if (!base) throw new Error("The preview server didn't report a URL. Run `npm run build` first.");
const browser = await launch();
const errors = [];

async function open(save) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
  await ctx.addInitScript(([s, key]) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.clear();
    localStorage.setItem("freeplay:blast-radius:tips", JSON.stringify(["deploy", "aim", "gems", "shop"]));
    localStorage.setItem("freeplay:blast-radius:players", JSON.stringify(s.opponent ? "solo" : "duo"));
    localStorage.setItem("freeplay:blast-radius:level", JSON.stringify(s.opponent?.level ?? 2));
    localStorage.setItem(key, JSON.stringify(s));
  }, [save, KEY]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${base}/game/blast-radius`);
  await page.waitForSelector(".br__status");
  await page.waitForTimeout(600);
  await page.evaluate(() => document.activeElement?.blur());
  return { ctx, page };
}
const saved = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null"), KEY);
const records = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "{}"), RECORDS);
const shots = (s) => s.log.filter((e) => e.kind === "shot").length;
const hud = async (page) => (await page.locator(".br__hud").ariaSnapshot()).replace(/\s+/g, " ");
const status = (page) => page.$eval(".br__status", (e) => e.textContent);
async function reload(page) {
  await page.reload();
  await page.waitForSelector(".br__status");
  await page.waitForTimeout(800);
  await page.evaluate(() => document.activeElement?.blur());
}
const logGrows = (page, n, timeout = 30000) =>
  page.waitForFunction(([k, len]) => (JSON.parse(localStorage.getItem(k) ?? "null")?.log.length ?? 0) > len, [KEY, n], { timeout }).then(() => true, () => false);
async function aimTo(page, angle, power) {
  for (let i = 0; i < 120; i++) {
    const a = await page.evaluate(() => {
      const o = [...document.querySelectorAll(".br-controls output")].map((x) => x.textContent ?? "");
      const v = parseInt(o[0]);
      return { angle: /◀/.test(o[0]) ? 180 - v : v, power: parseInt(o[1]) };
    });
    const da = angle - a.angle, dp = power - a.power;
    if (!da && !dp) return;
    const big = Math.abs(da) >= 5 || (da === 0 && Math.abs(dp) >= 5);
    await page.keyboard.press((big ? "Shift+" : "") + (da ? (da > 0 ? "ArrowLeft" : "ArrowRight") : dp > 0 ? "ArrowUp" : "ArrowDown"));
  }
}

try {
  // 1. A person's shot (premium round), reloaded mid-flight.
  {
    const { ctx, page } = await open(SAVES.heavy);
    const s0 = await saved(page);
    const before = await hud(page);
    await page.keyboard.press("4"); // Heavy Mortar
    await aimTo(page, 64, 96);
    await page.keyboard.press(" ");
    await page.waitForTimeout(700); // in flight (the shot takes about 3.5 s)
    await reload(page);
    const s1 = await saved(page);
    const after = await hud(page);
    check(shots(s1) === shots(s0) + 1, `person's shot reloaded mid-flight is kept, once (shots ${shots(s0)} → ${shots(s1)})`);
    check(/1 Heavy Mortar round/.test(before) && !/Heavy Mortar round/.test(after), "its Heavy Mortar round is used, once");
    check(/Player 2 to fire/.test(await status(page)), `the turn has passed to Player 2 ("${(await status(page)).slice(0, 50)}")`);
    await reload(page);
    const s2 = await saved(page);
    check(JSON.stringify(s2) === JSON.stringify(s1) && (await hud(page)) === after, "a second reload changes nothing");
    await ctx.close();
  }

  // 2. The computer's shot, reloaded mid-flight.
  {
    const { ctx, page } = await open(SAVES.victory);
    const n0 = shots(await saved(page));
    await aimTo(page, 170, 20); // a harmless shot, so the match goes on
    await page.keyboard.press(" ");
    await logGrows(page, SAVES.victory.log.length); // yours, saved at launch
    const fired = await logGrows(page, SAVES.victory.log.length + 1, 60000); // the computer's, saved at launch
    await page.waitForTimeout(250);
    const mid = await status(page);
    await reload(page);
    const yourTurn = await page.waitForSelector(".br-controls .br-fire:not(:disabled)", { timeout: 30000 }).then(() => true, () => false);
    await page.waitForTimeout(2500); // the computer must not fire again
    const s = await saved(page);
    check(fired && shots(s) === n0 + 2, `computer's shot reloaded mid-flight ("${mid.slice(0, 40)}") is kept, once (shots ${n0} → ${shots(s)})`);
    check(yourTurn && /Your turn/.test(await status(page)), "the turn comes back to you, and the computer doesn't fire again");
    await ctx.close();
  }

  // 3. Your winning shot, reloaded mid-flight: the win counts once.
  {
    const { ctx, page } = await open(SAVES.victory);
    await aimTo(page, 40, 84);
    await page.keyboard.press(" ");
    await page.waitForTimeout(500);
    await reload(page);
    const r1 = await records(page);
    await reload(page);
    const r2 = await records(page);
    const title = await page.$eval(".br-over__title--end", (e) => e.textContent).catch(() => "(no result)");
    check(title === "Victory", `winning shot reloaded mid-flight: the match ends in "${title}"`);
    check(r1["2"]?.wins === 1 && r1["2"]?.losses === 0 && JSON.stringify(r2) === JSON.stringify(r1), `the win is recorded once (${JSON.stringify(r1)}, then ${JSON.stringify(r2)})`);
    await ctx.close();
  }

  // 4. The computer's winning shot, reloaded mid-flight: the loss counts once.
  {
    const { ctx, page } = await open(SAVES.defeat);
    const fired = await logGrows(page, SAVES.defeat.log.length, 60000);
    await page.waitForTimeout(250);
    await reload(page);
    const r1 = await records(page);
    await reload(page);
    const r2 = await records(page);
    const title = await page.$eval(".br-over__title--end", (e) => e.textContent).catch(() => "(no result)");
    check(fired && title === "Defeat", `computer's winning shot reloaded mid-flight: the match ends in "${title}"`);
    check(r1["2"]?.losses === 1 && r1["2"]?.wins === 0 && JSON.stringify(r2) === JSON.stringify(r1), `the loss is recorded once (${JSON.stringify(r1)}, then ${JSON.stringify(r2)})`);
    await ctx.close();
  }

  check(errors.length === 0, `no page or console errors${errors.length ? `: ${errors.slice(0, 3).join(" | ")}` : ""}`);
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll browser regression checks passed.");
process.exit(failures ? 1 : 0);
