import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGameStorage } from "../../hooks/useGameStorage";
import { readJSON, writeJSON } from "../../services/storage/localStorage";
import { COMPUTER_DELAY_MS, EMPTY_RECORD, addResult, type MatchRecord } from "../versus";
import { LEVELS, PlanAborted, planTurnSliced, profile, type Level } from "./ai";
import { planDeploymentSliced } from "./deployAi";
import { ammoIn, holdingText, itemIn, shopItems, type ShopId } from "./armory";
import { observe } from "./observe";
import { deriveSeed } from "./rng";
import { an, campBuildPlan, campBuyProblem, repositionTank, type DeployOrders } from "./deploy";
import { startSpot, type FortId } from "./fortify";
import {
  NAMES,
  says,
  voiceOf,
  applyEdit,
  build as buildFort,
  buildPlanFor,
  buy as buyFort,
  buyProblem,
  commitDeployment,
  deployer,
  draftDeployment,
  finishBuild,
  chooseWeapon,
  clampAim,
  describeMining,
  describeShot,
  finishEdit,
  finishTurn,
  fire as fireShot,
  grant,
  isSavedMatch,
  newMatch,
  restore,
  saveOf,
  endedOnTime,
  turnsLeft,
  type Match,
  type Opponent,
  type PresetChoice,
  type TerrainEdit,
} from "./logic";
import { fortIn, weaponIn } from "./rules";
import { advance, runShot, type Aim, type ShotSim } from "./shot";
import { placeTank, type PlayerId } from "./tanks";
import { PRESET_INFO, unionRect, type Rect } from "./terrain";

/*
 * Runs a match on screen. The turn lifecycle:
 *
 *   aim -> (Fire) -> shot: the shell flies, explodes, ground goes, tanks
 *   fall; only when all of that has stopped -> pause: what happened is
 *   shown -> the next player's turn, or the match is over.
 *
 * Under rules with a shop (5+), a player can buy fortifications while
 * aiming (that doesn't end the turn), and switch to building: then the
 * turn's action is placing one they hold instead of firing. Building runs
 * through the same shot -> pause steps. Rules 7+ sell premium ammunition in
 * the same shop: a round is bought, not placed, and fired like any weapon.
 *
 * Under rules with deployment (6+) the match opens in the deploy phase:
 * a cover screen asks the other player to look away, the deploying player
 * drafts their orders on a private copy of the field (nothing in the match
 * changes), commits, and the cover goes up again for the next. Once both
 * are in, both are revealed together and the first turn begins.
 *
 * Shots play at the simulation's fixed step (see shot.ts `advance`), so
 * what's on screen is exactly what the rules computed. The match is
 * saved as its seed and log after every turn (see logic.ts).
 *
 * Solo (Phase 6c): the computer plays Player 2. On its turn the phase is
 * "think": it plans in slices (ai.ts planTurnSliced) so the page keeps
 * drawing, then makes its moves through the same functions a person's
 * buttons call, one at a time with a message each, and its shot runs
 * through the same shot -> pause steps. Nothing a person can press acts
 * while it's thinking. Its round 0 needs no cover screen: it deploys
 * straight after Player 1. Its plans are seeded from the match seed and
 * turn number, so a reload mid-turn replans the same turn.
 */

export type Phase = "deploy" | "aim" | "think" | "shot" | "pause" | "over";

/** Names for the levels, as Pool names its own. */
export const LEVEL_NAME = (l: number) => (l <= 2 ? "Recruit" : l <= 4 ? "Gunner" : l <= 6 ? "Veteran" : l <= 8 ? "Ace" : "Warlord");
export const DEFAULT_LEVEL: Level = 5;
const isLevel = (v: unknown): v is Level => LEVELS.includes(v as Level);

/** The computer controls this match's current player. */
function computerToMove(m: Match): boolean {
  return !!m.opponent && m.winner === null && !m.deploy && m.turn === m.opponent.player;
}

/** The phase a match at rest is in. */
function restingPhase(m: Match): Phase {
  return m.winner !== null ? "over" : m.deploy ? "deploy" : computerToMove(m) ? "think" : "aim";
}

const MATCH_KEY = "freeplay:blast-radius:match";

/**
 * Development helpers (editing the ground, granting gems, loading a seed)
 * exist only in dev builds. Vite replaces this with `false` in production,
 * so their bodies are dropped from the bundle and the returned functions do
 * nothing (Phase 8a).
 */
const DEV = import.meta.env.DEV;
const noop = () => {};
/** How long the result of a shot stays on screen before the next turn. */
export const TURN_PAUSE_MS = 1200;
export const REDUCED_TURN_PAUSE_MS = 600;

function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 32);
}

/**
 * A shot or build is saved the moment it starts (Phase 8b), so reloading or
 * leaving before it lands can't take it back: the saved match replays it to
 * its end. A solo shot that ends the match then has to reach the record even
 * if the page is gone before it lands: this notes the match (its seed and
 * log length, as saved at launch) until its result is recorded.
 */
const UNRECORDED_KEY = "freeplay:blast-radius:unrecorded";
interface Unrecorded {
  seed: number;
  n: number;
}
const noteUnrecorded = (m: Match) => writeJSON(UNRECORDED_KEY, m.opponent ? ({ seed: m.seed, n: m.log.length } satisfies Unrecorded) : null);
const clearUnrecorded = () => writeJSON(UNRECORDED_KEY, null);
/** A solo match that was loaded already over, whose last shot or build was launched but never recorded. */
function loadedUnrecorded(m: Match): boolean {
  const u = readJSON<Unrecorded | null>(UNRECORDED_KEY, null);
  return !!u && !!m.opponent && m.winner !== null && u.seed === m.seed && u.n === m.log.length;
}

function loadSaved(): Match | null {
  const saved = readJSON<unknown>(MATCH_KEY, null);
  if (!isSavedMatch(saved)) return null;
  try {
    return restore(saved);
  } catch {
    return null;
  }
}

/** Wind in words for the status line: "calm", "3 right". */
export function windWords(wind: number): string {
  return wind === 0 ? "calm" : `${Math.abs(wind)} ${wind > 0 ? "right" : "left"}`;
}

function turnText(m: Match): string {
  const left = turnsLeft(m);
  const late = left !== null && left <= 6 ? (left === 1 ? " Last turn of the match!" : ` ${left} turns left.`) : "";
  const last = m.lastShots[m.turn];
  const v = voiceOf(m);
  const whose = v.you === m.turn ? "Your turn." : `${v.subject[m.turn]} to fire.`;
  if (!last) return `${whose}${late}`;
  const a = last.aim.angle;
  const angle = a === 90 ? "90°" : a < 90 ? `${a}° right` : `${180 - a}° left`;
  const weapon = last.weapon ? `${weaponIn(m.rules, last.weapon)?.name ?? last.weapon}, ` : "";
  // The wind it flew in, and what it is now, when that changed: the feedback stays honest as the wind moves.
  const wind = last.wind === undefined ? "" : last.wind === m.wind ? `, wind ${windWords(last.wind)} (same now)` : `, wind ${windWords(last.wind)} (now ${windWords(m.wind)})`;
  return `${whose}${late} ${v.you === m.turn ? "Your last" : "Last"} shot: ${weapon}${angle}, power ${last.aim.power}${wind}${last.off ? ", off the field" : ""}.`;
}

/** "a wall", "an earthwork". */
function article(name: string): string {
  return `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name.toLowerCase()}`;
}

/** A fresh draft: the deploying player's tank where it spawned, nothing bought. */
function freshDraft(m: Match): DeployOrders {
  const p = deployer(m) ?? 0;
  return { x: m.tanks[p].x, actions: [] };
}

function orderOf(m: Match, p: PlayerId): DeployOrders | null {
  const e = m.log.find((x) => x.kind === "deploy" && x.player === p);
  return e && e.kind === "deploy" ? { x: e.x, actions: e.actions } : null;
}

function list(parts: string[]): string {
  return parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** "a bunker" or "2 earthworks". */
function some(m: Match, id: FortId, n: number): string {
  const name = fortIn(m.rules, id)!.name;
  return n > 1 ? `${n} ${name.toLowerCase()}s` : an(name);
}

/** What both players did in round 0, said when it's revealed (kept to two short lines: it shares the status line on a phone). From here what each holds, ammunition included, is public. */
function revealText(m: Match): string {
  const items = shopItems(m.rules);
  const parts = ([0, 1] as const).map((p) => {
    const built = new Map<FortId, number>();
    for (const a of orderOf(m, p)?.actions ?? []) if (a.kind === "build") built.set(a.item, (built.get(a.item) ?? 0) + 1);
    const held = holdingText(items, m.stock[p], m.ammo[p]);
    const did = built.size ? list([...built].map(([id, n]) => some(m, id, n))) : "";
    const says = [did, held && `holds ${held}`].filter(Boolean).join("; ");
    const v = voiceOf(m);
    return `${v.you === null ? v.short[p] : v.label[p]}: ${says || "nothing built"}.`;
  });
  return `Revealed. ${parts.join(" ")}`;
}

/** "a heavy mortar round" / "a wall": what was bought. */
function boughtName(m: Match, id: ShopId): string {
  const f = itemIn(shopItems(m.rules), id)!;
  return f.kind === "ammo" ? `${an(f.name)} round` : an(f.name);
}

function endText(m: Match): string {
  const v = voiceOf(m);
  if (m.winner === "draw") return endedOnTime(m) ? "Out of turns, level on health: it's a draw." : "Both tanks destroyed: it's a draw.";
  const w = m.winner as PlayerId;
  const won = says(v, w, "wins", "win");
  return endedOnTime(m) ? `Out of turns: ${v.you === w ? "you win" : `${v.subject[w].replace(/^The /, "the ")} wins`} on health.` : `${won}!`;
}

/** The computer deploys now (solo, round 0, Player 1's orders are in). */
function computerDeploying(m: Match): boolean {
  return !!m.opponent && m.winner === null && m.deploy !== null && deployer(m) === m.opponent.player;
}

function thinkingText(m: Match): string {
  return `${voiceOf(m).subject[m.turn]} is thinking…`;
}

/** What the status line says when a match is opened (started or reloaded). */
function openingText(m: Match): string {
  const name = PRESET_INFO[m.preset].name;
  if (m.winner !== null) return endText(m);
  if (m.deploy) {
    if (!m.opponent) return `${name}. Round 0: deployment.`;
    if (computerDeploying(m)) return `${name}. The computer is deploying…`;
    const p = deployer(m) ?? 0;
    return `${name}. Round 0: place your tank, buy and build. ${m.purse[p]} gems.`;
  }
  return `${name}. ${computerToMove(m) ? thinkingText(m) : turnText(m)}`;
}

/** Settings for the next match. */
export interface NextMatch {
  preset: PresetChoice;
  solo: boolean;
}

export function useBlastRadius() {
  const [choice, setChoice] = useGameStorage<PresetChoice>("blast-radius", "preset", "random");
  const [players, setPlayers] = useGameStorage<"solo" | "duo">("blast-radius", "players", "duo");
  const [levelPref, setLevel] = useGameStorage<Level>("blast-radius", "level", DEFAULT_LEVEL);
  const level: Level = isLevel(levelPref) ? levelPref : DEFAULT_LEVEL;
  /** Solo results, per level (see versus.ts). */
  const [records, setRecords] = useGameStorage<Partial<Record<Level, MatchRecord>>>("blast-radius", "records", {});
  const [match, setMatch] = useState<Match>(() => {
    const saved = loadSaved();
    if (saved) return saved;
    const m = newMatch(newSeed(), choice);
    if (players === "solo") m.opponent = { player: 1, level };
    return m;
  });
  const [phase, setPhase] = useState<Phase>(() => restingPhase(match));
  const [aim, setAimState] = useState<Aim>(() => match.aims[match.turn]);
  const [message, setMessage] = useState(() => openingText(match));
  const [version, setVersion] = useState(0);
  const [focus, setFocus] = useState({ target: match.turn as PlayerId, key: 0 });
  const [pendingNew, setPendingNew] = useState<NextMatch | null>(null);
  /** A solo match that has just ended here (or whose ending shot was in flight when the page went), so its result is recorded once. */
  const [resumedUnrecorded] = useState(() => (loadedUnrecorded(match) ? match : null));
  const finished = useRef<Match | null>(resumedUnrecorded);
  const [reducedMotion] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const sim = useRef<{ sim: ShotSim; kind: "shot" | "edit" | "build"; shooter: PlayerId; item?: FortId } | null>(null);
  /** Aiming a shot, or placing a fortification (rules 5+). */
  const [mode, setMode] = useState<"fire" | "build">("fire");
  const [item, setItem] = useState<ShopId>("bunker");
  /** What the shop sells under this match's rules, and whether the chosen item is a fortification (placed) rather than ammunition (just bought). */
  const items = useMemo(() => shopItems(match.rules), [match.rules]);
  const fortItem: FortId | null = itemIn(items, item)?.kind === "fort" ? (item as FortId) : null;
  /** Where the fortification being placed would go (the column of its middle). */
  const [spot, setSpot] = useState(0);
  const dirty = useRef<Rect | "all" | null>("all");
  /** Round 0 (rules 6+): the cover screen between players, the deploying player's draft orders, and whether they're placing the tank or building. */
  const [curtain, setCurtain] = useState(() => match.deploy !== null && !match.opponent);
  const [draft, setDraft] = useState<DeployOrders>(() => freshDraft(match));
  const [deployMode, setDeployMode] = useState<"tank" | "build">("tank");

  const bump = () => setVersion((v) => v + 1);

  const takeDirty = useCallback(() => {
    const live = sim.current?.sim;
    let d = dirty.current;
    if (live?.dirty) {
      d = d === "all" ? "all" : unionRect(d, live.dirty);
      live.dirty = null;
    }
    dirty.current = null;
    return d;
  }, []);

  const getSim = useCallback(() => sim.current?.sim ?? null, []);

  const start = useCallback(
    (seed: number, preset: PresetChoice, opponent: Opponent | null) => {
      const m = newMatch(seed, preset);
      if (opponent) m.opponent = opponent;
      sim.current = null;
      finished.current = null;
      dirty.current = "all";
      setMatch(m);
      setMode("fire");
      setPhase(restingPhase(m));
      setCurtain(m.deploy !== null && !opponent);
      setDraft(freshDraft(m));
      setDeployMode("tank");
      setAimState(m.aims[0]);
      setMessage(openingText(m));
      setFocus((f) => ({ target: 0, key: f.key + 1 }));
      setPendingNew(null);
      writeJSON(MATCH_KEY, saveOf(m));
      clearUnrecorded();
      bump();
    },
    [],
  );

  // Play the current shot at the fixed step, in real time.
  useEffect(() => {
    if (phase !== "shot") return;
    const live = sim.current;
    if (!live) return;
    let raf = 0;
    let last = performance.now();
    let carry = 0;
    const frame = (now: number) => {
      carry = advance(live.sim, carry, Math.min(0.1, (now - last) / 1000));
      last = now;
      // With reduced motion, falls finish at once once the shell has landed.
      if (reducedMotion && live.sim.phase === "settle") runShot(live.sim);
      if (live.sim.phase !== "done") {
        raf = requestAnimationFrame(frame);
        return;
      }
      if (live.kind === "edit") {
        finishEdit(match);
        writeJSON(MATCH_KEY, saveOf(match));
        setMessage(describeShot(live.sim, null) || "Ground changed.");
        setPhase(restingPhase(match));
        if (match.winner !== null) setMessage(endText(match));
        else if (computerToMove(match)) setMessage(thinkingText(match));
        bump();
        return;
      }
      if (live.kind === "build") {
        finishBuild(match);
        writeJSON(MATCH_KEY, saveOf(match));
        // A build can be the turn the time runs out on.
        if (match.winner !== null && match.opponent) finished.current = match;
        else clearUnrecorded();
        setMessage(`${says(voiceOf(match), live.shooter, "builds", "build")} ${article(fortIn(match.rules, live.item!)!.name)}.`);
        setPhase("pause");
        bump();
        return;
      }
      const mining = finishTurn(match, live.sim);
      writeJSON(MATCH_KEY, saveOf(match));
      // Recorded as the save gets its result, so a reload during the pause can neither lose nor repeat it.
      if (match.winner !== null && match.opponent) finished.current = match;
      else clearUnrecorded();
      // A shot that hit nobody but collected gems didn't miss.
      const shot = describeShot(live.sim, live.shooter, voiceOf(match));
      const mined = describeMining(mining, live.shooter, voiceOf(match));
      setMessage([shot === "Missed." && mined ? "" : shot || (mined ? "" : "Missed."), mined].filter(Boolean).join(" "));
      setPhase("pause");
      bump();
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [phase, match, reducedMotion]);

  // After a shot: hold the result on screen, then hand over (or end the match).
  useEffect(() => {
    if (phase !== "pause") return;
    const id = window.setTimeout(
      () => {
        if (match.winner !== null) {
          setPhase("over");
          setMessage((m) => `${m} ${endText(match)}`);
        } else {
          setPhase(restingPhase(match));
          setMode("fire");
          setAimState(match.aims[match.turn]);
          setFocus((f) => ({ target: match.turn, key: f.key + 1 }));
          setMessage(computerToMove(match) ? thinkingText(match) : turnText(match));
        }
        sim.current = null;
        bump();
      },
      reducedMotion ? REDUCED_TURN_PAUSE_MS : TURN_PAUSE_MS,
    );
    return () => window.clearTimeout(id);
  }, [phase, match, reducedMotion]);

  // A solo match that just ended goes into the record for its level.
  useEffect(() => {
    const m = finished.current;
    if ((phase !== "pause" && phase !== "over") || !m || m !== match || !m.opponent) return;
    finished.current = null;
    const lv = isLevel(m.opponent.level) ? m.opponent.level : DEFAULT_LEVEL;
    const outcome = m.winner === "draw" ? "draw" : m.winner === m.opponent.player ? "loss" : "win";
    setRecords({ ...records, [lv]: addResult(records[lv] ?? EMPTY_RECORD, outcome) });
    clearUnrecorded();
  }, [phase, match, records, setRecords]);

  /** The current player fires (their chosen weapon) with this aim: the shot starts playing. */
  const launch = useCallback(
    (a: Aim) => {
      const shooter = match.turn;
      sim.current = { sim: fireShot(match, a), kind: "shot", shooter };
      // Saved with the shot in it: a reload from here replays it to its end (see UNRECORDED_KEY).
      noteUnrecorded(match);
      writeJSON(MATCH_KEY, saveOf(match));
      const w = sim.current.sim.weapon;
      const left = ammoIn(match.rules, w.id) ? ` (${match.ammo[shooter][w.id as keyof (typeof match.ammo)[0]] ?? 0} left)` : "";
      const who = says(voiceOf(match), shooter, "fires", "fire");
      setMessage(match.rules.arsenal.length > 1 ? `${who} the ${w.name}${left}.` : `${who}.`);
      setPhase("shot");
      bump();
    },
    [match],
  );

  const fire = useCallback(() => {
    if (phase !== "aim") return;
    launch(aim);
  }, [phase, aim, launch]);

  // The computer's turn: plan without freezing the page, then buy, choose a weapon, turn the barrel and fire, a step at a time.
  useEffect(() => {
    if (phase !== "think" || !match.opponent) return;
    let gone = false;
    const p = match.turn;
    const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
    const step = reducedMotion ? REDUCED_TURN_PAUSE_MS : TURN_PAUSE_MS;
    (async () => {
      const t0 = performance.now();
      const { plan } = await planTurnSliced(observe(match, p), profile(isLevel(match.opponent!.level) ? match.opponent!.level : DEFAULT_LEVEL), deriveSeed(match.seed, 9000 + match.turnNumber), { aborted: () => gone });
      // However fast the plan, its turn reads as a turn.
      await wait(Math.max(0, COMPUTER_DELAY_MS - (performance.now() - t0)));
      if (gone) return;
      for (const id of plan.buys) {
        if (buyProblem(match, id)) continue;
        buyFort(match, id);
        writeJSON(MATCH_KEY, saveOf(match));
        setMessage(`${says(voiceOf(match), p, "buys", "buy")} ${boughtName(match, id)} for ${itemIn(shopItems(match.rules), id)?.price ?? 0} gems.`);
        bump();
        await wait(step);
        if (gone) return;
      }
      // Building instead of firing: placed through the same steps as a person's build.
      if (plan.build) {
        const s = buildFort(match, plan.build.item, plan.build.x);
        if (s) {
          noteUnrecorded(match);
          writeJSON(MATCH_KEY, saveOf(match));
          sim.current = { sim: s, kind: "build", shooter: p, item: plan.build.item };
          setPhase("shot");
          bump();
          return;
        }
      }
      chooseWeapon(match, plan.action.weapon);
      setAimState(clampAim(plan.action.aim));
      bump();
      await wait(reducedMotion ? 0 : COMPUTER_DELAY_MS);
      if (gone) return;
      launch(plan.action.aim);
    })().catch((e) => {
      if (!(e instanceof PlanAborted)) throw e;
    });
    return () => {
      gone = true;
    };
  }, [phase, match, reducedMotion, launch]);

  // The computer's round 0 (Phase 6e: deployAi.ts), planned in slices like its turns, then both are revealed.
  const compDeploying = phase === "deploy" && computerDeploying(match);
  useEffect(() => {
    if (!compDeploying || !match.opponent) return;
    let gone = false;
    const p = match.opponent.player;
    const level = isLevel(match.opponent.level) ? match.opponent.level : DEFAULT_LEVEL;
    (async () => {
      const t0 = performance.now();
      const { plan } = await planDeploymentSliced(observe(match, p), profile(level), { aborted: () => gone });
      await new Promise<void>((resolve) => window.setTimeout(resolve, Math.max(0, COMPUTER_DELAY_MS - (performance.now() - t0))));
      if (gone) return;
      // The match checks the orders as it checks a person's; if it ever refused them, set up where it stands.
      if (commitDeployment(match, plan.orders)) commitDeployment(match, { x: Math.round(match.tanks[p].x), actions: [] });
      writeJSON(MATCH_KEY, saveOf(match));
      if (!match.deploy) reveal();
      bump();
    })().catch((e) => {
      if (!(e instanceof PlanAborted)) throw e;
    });
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compDeploying, match]);

  /** Round 0 is over: both deployments are shown and the first turn begins. */
  function reveal() {
    dirty.current = "all";
    setPhase(restingPhase(match));
    setMode("fire");
    setAimState(match.aims[0]);
    setFocus((f) => ({ target: 0, key: f.key + 1 }));
    setMessage(revealText(match));
  }

  const edit = useCallback(
    (e: TerrainEdit) => {
      if (!DEV || phase !== "aim") return;
      const s = applyEdit(match, e);
      if (!s) {
        setMessage(e.kind === "dirt" ? "Nothing to add there: it's already solid." : "Nothing there to destroy.");
        return;
      }
      sim.current = { sim: s, kind: "edit", shooter: match.turn };
      setPhase("shot");
      bump();
    },
    [phase, match],
  );

  // Placing a fortification: where it would go and whether it can (read while aiming; `version` tracks changes to the match).
  const plan = useMemo(
    () => (mode === "build" && phase === "aim" && match.rules.shop && fortItem ? buildPlanFor(match, fortItem, spot) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, phase, match, fortItem, spot, version],
  );

  const chooseItem = useCallback(
    (id: ShopId) => {
      setItem(id);
      if (itemIn(items, id)?.kind === "fort") setSpot(startSpot(match.terrain, match.tanks, match.turn, id as FortId));
    },
    [match, items],
  );

  const buy = useCallback(
    (id: ShopId) => {
      if (phase !== "aim") return;
      const problem = buyProblem(match, id);
      const f = itemIn(items, id);
      if (!f) return;
      if (problem) {
        setMessage(problem);
        return;
      }
      buyFort(match, id);
      writeJSON(MATCH_KEY, saveOf(match));
      const use = f.kind === "ammo" ? " Pick it with the weapon." : "";
      setMessage(`${says(voiceOf(match), match.turn, "buys", "buy")} ${boughtName(match, id)} for ${f.price}; ${match.purse[match.turn]} ${match.purse[match.turn] === 1 ? "gem" : "gems"} left.${use}`);
      bump();
    },
    [phase, match, items],
  );

  const build = useCallback(() => {
    if (phase !== "aim" || mode !== "build" || !fortItem) return;
    const p = buildPlanFor(match, fortItem, spot);
    if (!p.ok) {
      setMessage(p.reason);
      return;
    }
    const shooter = match.turn;
    const s = buildFort(match, fortItem, spot);
    if (!s) return;
    noteUnrecorded(match);
    writeJSON(MATCH_KEY, saveOf(match));
    sim.current = { sim: s, kind: "build", shooter, item: fortItem };
    setPhase("shot");
    bump();
  }, [phase, mode, match, fortItem, spot]);

  /* ---------- Round 0 ---------- */

  // The person drafting round 0 orders (never the computer).
  const deploying = phase === "deploy" && !computerDeploying(match) ? deployer(match) : null;
  // The draft carried out on a private copy; while the emplacement itself is refused, the tank is still shown where the player put it.
  const drafted = useMemo(() => {
    if (deploying === null) return null;
    const d = draftDeployment(match, deploying, draft);
    if (d.problem?.at === -1) d.camp.tanks[deploying] = { ...placeTank(match.terrain, deploying, draft.x), health: match.tanks[deploying].health };
    return d;
  }, [deploying, match, draft]);
  // A bunker always goes round the tank; anything else where the player has put it.
  const deployX = item === "bunker" && drafted ? drafted.camp.tanks[deploying!].x : Math.round(spot);
  const deployPlan = useMemo(
    () => (drafted && deployMode === "build" && match.rules.deployment && fortItem ? campBuildPlan(drafted.camp, match.rules.deployment, items, deploying!, fortItem, deployX) : null),
    [drafted, deployMode, match, deploying, fortItem, deployX, items],
  );
  const bunkered = draft.actions.some((a) => a.kind === "build" && a.item === "bunker");
  const deployBuyProblem = (id: ShopId) => (drafted ? campBuyProblem(drafted.camp, items, deploying!, id) : "Not deploying.");

  const deploy = {
    player: deploying,
    curtain,
    camp: drafted?.camp ?? null,
    /** Why the draft can't be committed as it stands, or null. */
    problem: drafted?.problem?.reason ?? null,
    draft,
    mode: deployMode,
    /** The tank moves freely until a bunker is built round it (other structures are re-checked as it moves). */
    canMove: !bunkered,
    plan: deployPlan,
    begin: () => {
      if (deploying === null) return;
      setCurtain(false);
      setDeployMode("tank");
      setMessage(`${match.opponent ? "Set up" : `${NAMES[deploying]}: set up`} anywhere in your territory, then buy and build. ${match.purse[deploying]} gems to spend.`);
      setFocus((f) => ({ target: deploying, key: f.key + 1 }));
      bump();
    },
    setMode: (m: "tank" | "build") => {
      if (!drafted || deploying === null) return;
      if (m === "build" && fortItem) setSpot(startSpot(drafted.camp.terrain, drafted.camp.tanks, deploying, fortItem));
      setDeployMode(m);
    },
    moveTank: (dx: number) => {
      if (deploying === null || !match.rules.deployment) return;
      const to = repositionTank(match, match.rules.deployment, items, deploying, draft, dx);
      if (to.reason) setMessage(to.reason);
      if (to.x !== draft.x) setDraft((d) => ({ ...d, x: to.x }));
    },
    chooseItem: (id: ShopId) => {
      setItem(id);
      if (drafted && deploying !== null && itemIn(items, id)?.kind === "fort") setSpot(startSpot(drafted.camp.terrain, drafted.camp.tanks, deploying, id as FortId));
    },
    buyProblem: deployBuyProblem,
    buy: (id: ShopId) => {
      const why = deployBuyProblem(id);
      if (why) {
        setMessage(why);
        return;
      }
      const f = itemIn(items, id)!;
      setDraft((d) => ({ ...d, actions: [...d.actions, { kind: "buy", item: id }] }));
      setMessage(`Bought ${boughtName(match, id)} for ${f.price}.`);
    },
    build: () => {
      if (!deployPlan || !fortItem) return;
      if (!deployPlan.ok) {
        setMessage(deployPlan.reason);
        return;
      }
      setDraft((d) => ({ ...d, actions: [...d.actions, { kind: "build", item: fortItem, x: deployX }] }));
      setMessage(`Built ${an(fortIn(match.rules, fortItem)!.name)}.`);
    },
    undo: () => {
      const last = draft.actions[draft.actions.length - 1];
      if (!last) return;
      setDraft((d) => ({ ...d, actions: d.actions.slice(0, -1) }));
      setMessage(`Undone: ${last.kind === "buy" ? `bought ${boughtName(match, last.item)}` : `built ${an(fortIn(match.rules, last.item)!.name)}`}.`);
    },
    ready: () => {
      if (deploying === null) return;
      const why = commitDeployment(match, draft);
      if (why) {
        setMessage(why);
        return;
      }
      writeJSON(MATCH_KEY, saveOf(match));
      if (match.deploy && computerDeploying(match)) {
        // The computer deploys next, unseen: no cover needed.
        setMessage("You're ready. The computer is deploying…");
      } else if (match.deploy) {
        // The next player, behind the cover.
        setCurtain(true);
        setDraft(freshDraft(match));
        setMessage(`${NAMES[deploying]} is ready.`);
      } else reveal();
      setDeployMode("tank");
      bump();
    },
  };

  const inProgress = match.winner === null && match.log.length > 0;

  return {
    match,
    phase,
    aim,
    message,
    version,
    focus,
    reducedMotion,
    choice,
    pendingNew,
    takeDirty,
    getSim,
    setAim: (a: Aim) => phase === "aim" && setAimState(clampAim(a)),
    /** Relative change, safe to repeat from a held button (always applies to the latest aim). */
    nudge: (angle: number, power: number) => phase === "aim" && setAimState((a) => clampAim({ angle: a.angle + angle, power: a.power + power })),
    fire,
    edit,
    /** The current player's weapon, and choosing another (between shots only). */
    weapon: match.weapons[match.turn],
    setWeapon: (id: string) => {
      if (phase !== "aim") return;
      chooseWeapon(match, id);
      bump();
    },
    /** Start a new match (changing the battlefield or the players, if given); asks first if one is under way. */
    requestNewMatch: (change: Partial<NextMatch> = {}) => {
      const next: NextMatch = { preset: change.preset ?? choice, solo: change.solo ?? players === "solo" };
      if (next.preset !== choice) setChoice(next.preset);
      if (next.solo !== (players === "solo")) setPlayers(next.solo ? "solo" : "duo");
      if (inProgress && phase !== "over") setPendingNew(next);
      else start(newSeed(), next.preset, next.solo ? { player: 1, level } : null);
    },
    confirmNewMatch: () => pendingNew !== null && start(newSeed(), pendingNew.preset, pendingNew.solo ? { player: 1, level } : null),
    cancelNewMatch: () => setPendingNew(null),
    /** Development: replay a particular battlefield. */
    loadSeed: DEV ? (seed: number) => start(seed >>> 0, choice, players === "solo" ? { player: 1, level } : null) : noop,
    /** 1 player or 2 for the next match, and the computer's level (1-10) for the next solo match. */
    players,
    level,
    setLevel: (l: Level) => isLevel(l) && setLevel(l),
    /** The record against the computer at the chosen level. */
    record: records[level] ?? EMPTY_RECORD,
    /** The computer opponent of this match, if it's solo. */
    opponent: match.opponent ?? null,
    /** The computer is taking its turn or deploying: nothing a person presses acts. */
    computerBusy: phase === "think" || compDeploying,
    /** Development: give the current player gems, to try the shop. */
    grantGems: DEV
      ? (amount: number) => {
          if (phase !== "aim" || !match.rules.shop) return;
          grant(match, match.turn, amount);
          writeJSON(MATCH_KEY, saveOf(match));
          setMessage(`${NAMES[match.turn]} is given ${amount} gems.`);
          bump();
        }
      : noop,
    /** Firing, or building (rules 5+). Building starts with the fortification placed in front of the tank. */
    mode,
    setMode: (m: "fire" | "build") => {
      if (phase !== "aim" || !match.rules.shop) return;
      if (m === "build" && fortItem) setSpot(startSpot(match.terrain, match.tanks, match.turn, fortItem));
      setMode(m);
    },
    item,
    /** What the shop sells (fortifications, then ammunition under rules 7+). */
    items,
    chooseItem,
    spot,
    /** Moves the placement by dx columns (rules 5+). */
    nudgeSpot: (dx: number) => (phase === "aim" || phase === "deploy") && setSpot((x) => Math.max(0, Math.min(match.terrain.w - 1, x + dx))),
    plan,
    buy,
    buyProblem: (id: ShopId) => buyProblem(match, id),
    build,
    /** Round 0 (rules 6+). */
    deploy,
  };
}
