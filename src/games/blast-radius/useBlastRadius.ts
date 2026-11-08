import { useCallback, useEffect, useRef, useState } from "react";
import { useGameStorage } from "../../hooks/useGameStorage";
import { readJSON, writeJSON } from "../../services/storage/localStorage";
import {
  NAMES,
  applyEdit,
  chooseWeapon,
  clampAim,
  describeMining,
  describeShot,
  finishEdit,
  finishTurn,
  fire as fireShot,
  isSavedMatch,
  newMatch,
  restore,
  saveOf,
  type Match,
  type PresetChoice,
  type TerrainEdit,
} from "./logic";
import { weaponIn } from "./rules";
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
  const last = m.lastShots[m.turn];
  if (!last) return `${NAMES[m.turn]} to fire.`;
  const a = last.aim.angle;
  const angle = a === 90 ? "90°" : a < 90 ? `${a}° right` : `${180 - a}° left`;
  const weapon = last.weapon ? `${weaponIn(m.rules, last.weapon)?.name ?? last.weapon}, ` : "";
  // The wind it flew in, and what it is now, when that changed: the feedback stays honest as the wind moves.
  const wind = last.wind === undefined ? "" : last.wind === m.wind ? `, wind ${windWords(last.wind)} (same now)` : `, wind ${windWords(last.wind)} (now ${windWords(m.wind)})`;
  return `${NAMES[m.turn]} to fire. Last shot: ${weapon}${angle}, power ${last.aim.power}${wind}${last.off ? ", off the field" : ""}.`;
}

function endText(m: Match): string {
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
  const sim = useRef<{ sim: ShotSim; kind: "shot" | "edit"; shooter: PlayerId } | null>(null);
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
  };
}
