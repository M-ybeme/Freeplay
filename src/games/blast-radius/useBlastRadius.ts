import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGameStorage } from "../../hooks/useGameStorage";
import { readJSON, writeJSON } from "../../services/storage/localStorage";
import { startSpot, type FortId } from "./fortify";
import {
  NAMES,
  applyEdit,
  build as buildFort,
  buildPlanFor,
  buy as buyFort,
  buyProblem,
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
  type PresetChoice,
  type TerrainEdit,
} from "./logic";
import { fortIn, weaponIn } from "./rules";
import { advance, runShot, type Aim, type ShotSim } from "./shot";
import type { PlayerId } from "./tanks";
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
 * through the same shot -> pause steps.
 *
 * Shots play at the simulation's fixed step (see shot.ts `advance`), so
 * what's on screen is exactly what the rules computed. The match is
 * saved as its seed and log after every turn (see logic.ts).
 */

export type Phase = "aim" | "shot" | "pause" | "over";

const MATCH_KEY = "freeplay:blast-radius:match";
/** How long the result of a shot stays on screen before the next turn. */
export const TURN_PAUSE_MS = 1200;
export const REDUCED_TURN_PAUSE_MS = 600;

function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 32);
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
  if (!last) return `${NAMES[m.turn]} to fire.${late}`;
  const a = last.aim.angle;
  const angle = a === 90 ? "90°" : a < 90 ? `${a}° right` : `${180 - a}° left`;
  const weapon = last.weapon ? `${weaponIn(m.rules, last.weapon)?.name ?? last.weapon}, ` : "";
  // The wind it flew in, and what it is now, when that changed: the feedback stays honest as the wind moves.
  const wind = last.wind === undefined ? "" : last.wind === m.wind ? `, wind ${windWords(last.wind)} (same now)` : `, wind ${windWords(last.wind)} (now ${windWords(m.wind)})`;
  return `${NAMES[m.turn]} to fire.${late} Last shot: ${weapon}${angle}, power ${last.aim.power}${wind}${last.off ? ", off the field" : ""}.`;
}

/** "a wall", "an earthwork". */
function article(name: string): string {
  return `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name.toLowerCase()}`;
}

function endText(m: Match): string {
  if (endedOnTime(m)) return m.winner === "draw" ? "Out of turns, level on health: it's a draw." : `Out of turns: ${NAMES[m.winner as PlayerId]} wins on health.`;
  return m.winner === "draw" ? "Both tanks destroyed: it's a draw." : `${NAMES[m.winner as PlayerId]} wins!`;
}

export function useBlastRadius() {
  const [choice, setChoice] = useGameStorage<PresetChoice>("blast-radius", "preset", "random");
  const [match, setMatch] = useState<Match>(() => loadSaved() ?? newMatch(newSeed(), choice));
  const [phase, setPhase] = useState<Phase>(() => (match.winner !== null ? "over" : "aim"));
  const [aim, setAimState] = useState<Aim>(() => match.aims[match.turn]);
  const [message, setMessage] = useState(() => (match.winner !== null ? endText(match) : `${PRESET_INFO[match.preset].name}. ${turnText(match)}`));
  const [version, setVersion] = useState(0);
  const [focus, setFocus] = useState({ target: match.turn as PlayerId, key: 0 });
  const [pendingNew, setPendingNew] = useState<PresetChoice | null>(null);
  const [reducedMotion] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const sim = useRef<{ sim: ShotSim; kind: "shot" | "edit" | "build"; shooter: PlayerId; item?: FortId } | null>(null);
  /** Aiming a shot, or placing a fortification (rules 5+). */
  const [mode, setMode] = useState<"fire" | "build">("fire");
  const [item, setItem] = useState<FortId>("bunker");
  /** Where the fortification being placed would go (the column of its middle). */
  const [spot, setSpot] = useState(0);
  const dirty = useRef<Rect | "all" | null>("all");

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
    (seed: number, preset: PresetChoice) => {
      const m = newMatch(seed, preset);
      sim.current = null;
      dirty.current = "all";
      setMatch(m);
      setMode("fire");
      setPhase("aim");
      setAimState(m.aims[0]);
      setMessage(`${PRESET_INFO[m.preset].name}. ${turnText(m)}`);
      setFocus((f) => ({ target: 0, key: f.key + 1 }));
      setPendingNew(null);
      writeJSON(MATCH_KEY, saveOf(m));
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
        setPhase(match.winner !== null ? "over" : "aim");
        if (match.winner !== null) setMessage(endText(match));
        bump();
        return;
      }
      if (live.kind === "build") {
        finishBuild(match);
        writeJSON(MATCH_KEY, saveOf(match));
        setMessage(`${NAMES[live.shooter]} builds ${article(fortIn(match.rules, live.item!)!.name)}.`);
        setPhase("pause");
        bump();
        return;
      }
      const mining = finishTurn(match, live.sim);
      writeJSON(MATCH_KEY, saveOf(match));
      // A shot that hit nobody but collected gems didn't miss.
      const shot = describeShot(live.sim, live.shooter);
      const mined = describeMining(mining, live.shooter);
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
          setPhase("aim");
          setMode("fire");
          setAimState(match.aims[match.turn]);
          setFocus((f) => ({ target: match.turn, key: f.key + 1 }));
          setMessage(turnText(match));
        }
        sim.current = null;
        bump();
      },
      reducedMotion ? REDUCED_TURN_PAUSE_MS : TURN_PAUSE_MS,
    );
    return () => window.clearTimeout(id);
  }, [phase, match, reducedMotion]);

  const fire = useCallback(() => {
    if (phase !== "aim") return;
    const shooter = match.turn;
    sim.current = { sim: fireShot(match, aim), kind: "shot", shooter };
    setMessage(match.rules.arsenal.length > 1 ? `${NAMES[shooter]} fires the ${sim.current.sim.weapon.name}.` : `${NAMES[shooter]} fires.`);
    setPhase("shot");
    bump();
  }, [phase, match, aim]);

  const edit = useCallback(
    (e: TerrainEdit) => {
      if (phase !== "aim") return;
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
    () => (mode === "build" && phase === "aim" && match.rules.shop ? buildPlanFor(match, item, spot) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, phase, match, item, spot, version],
  );

  const chooseItem = useCallback(
    (id: FortId) => {
      setItem(id);
      setSpot(startSpot(match.terrain, match.tanks, match.turn, id));
    },
    [match],
  );

  const buy = useCallback(
    (id: FortId) => {
      if (phase !== "aim") return;
      const problem = buyProblem(match, id);
      const f = fortIn(match.rules, id);
      if (!f) return;
      if (problem) {
        setMessage(problem);
        return;
      }
      buyFort(match, id);
      writeJSON(MATCH_KEY, saveOf(match));
      setMessage(`${NAMES[match.turn]} buys ${article(f.name)} for ${f.price} ${f.price === 1 ? "gem" : "gems"}; ${match.purse[match.turn]} left.`);
      bump();
    },
    [phase, match],
  );

  const build = useCallback(() => {
    if (phase !== "aim" || mode !== "build") return;
    const p = buildPlanFor(match, item, spot);
    if (!p.ok) {
      setMessage(p.reason);
      return;
    }
    const shooter = match.turn;
    const s = buildFort(match, item, spot);
    if (!s) return;
    sim.current = { sim: s, kind: "build", shooter, item };
    setPhase("shot");
    bump();
  }, [phase, mode, match, item, spot]);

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
    /** Start a new match; asks first if one is under way. */
    requestNewMatch: (preset: PresetChoice = choice) => {
      if (preset !== choice) setChoice(preset);
      if (inProgress && phase !== "over") setPendingNew(preset);
      else start(newSeed(), preset);
    },
    confirmNewMatch: () => pendingNew !== null && start(newSeed(), pendingNew),
    cancelNewMatch: () => setPendingNew(null),
    /** Development: replay a particular battlefield. */
    loadSeed: (seed: number) => start(seed >>> 0, choice),
    /** Development: give the current player gems, to try the shop. */
    grantGems: (amount: number) => {
      if (phase !== "aim" || !match.rules.shop) return;
      grant(match, match.turn, amount);
      writeJSON(MATCH_KEY, saveOf(match));
      setMessage(`${NAMES[match.turn]} is given ${amount} gems.`);
      bump();
    },
    /** Firing, or building (rules 5+). Building starts with the fortification placed in front of the tank. */
    mode,
    setMode: (m: "fire" | "build") => {
      if (phase !== "aim" || !match.rules.shop) return;
      if (m === "build") setSpot(startSpot(match.terrain, match.tanks, match.turn, item));
      setMode(m);
    },
    item,
    chooseItem,
    spot,
    /** Moves the placement by dx columns (rules 5+). */
    nudgeSpot: (dx: number) => phase === "aim" && setSpot((x) => Math.max(0, Math.min(match.terrain.w - 1, x + dx))),
    plan,
    buy,
    buyProblem: (id: FortId) => buyProblem(match, id),
    build,
  };
}
