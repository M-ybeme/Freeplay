import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGameStorage } from "../../hooks/useGameStorage";
import { readJSON, writeJSON } from "../../services/storage/localStorage";
import { ammoIn, holdingText, itemIn, shopItems, type ShopId } from "./armory";
import { an, campBuildPlan, campBuyProblem, repositionTank, type DeployOrders } from "./deploy";
import { startSpot, type FortId } from "./fortify";
import {
  NAMES,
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
 */

export type Phase = "deploy" | "aim" | "shot" | "pause" | "over";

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
    return `P${p + 1}: ${says || "nothing built"}.`;
  });
  return `Revealed. ${parts.join(" ")}`;
}

/** "a heavy mortar round" / "a wall": what was bought. */
function boughtName(m: Match, id: ShopId): string {
  const f = itemIn(shopItems(m.rules), id)!;
  return f.kind === "ammo" ? `${an(f.name)} round` : an(f.name);
}

function endText(m: Match): string {
  if (endedOnTime(m)) return m.winner === "draw" ? "Out of turns, level on health: it's a draw." : `Out of turns: ${NAMES[m.winner as PlayerId]} wins on health.`;
  return m.winner === "draw" ? "Both tanks destroyed: it's a draw." : `${NAMES[m.winner as PlayerId]} wins!`;
}

export function useBlastRadius() {
  const [choice, setChoice] = useGameStorage<PresetChoice>("blast-radius", "preset", "random");
  const [match, setMatch] = useState<Match>(() => loadSaved() ?? newMatch(newSeed(), choice));
  const [phase, setPhase] = useState<Phase>(() => (match.winner !== null ? "over" : match.deploy ? "deploy" : "aim"));
  const [aim, setAimState] = useState<Aim>(() => match.aims[match.turn]);
  const [message, setMessage] = useState(() => (match.winner !== null ? endText(match) : match.deploy ? `${PRESET_INFO[match.preset].name}. Round 0: deployment.` : `${PRESET_INFO[match.preset].name}. ${turnText(match)}`));
  const [version, setVersion] = useState(0);
  const [focus, setFocus] = useState({ target: match.turn as PlayerId, key: 0 });
  const [pendingNew, setPendingNew] = useState<PresetChoice | null>(null);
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
  const [curtain, setCurtain] = useState(() => match.deploy !== null);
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
    (seed: number, preset: PresetChoice) => {
      const m = newMatch(seed, preset);
      sim.current = null;
      dirty.current = "all";
      setMatch(m);
      setMode("fire");
      setPhase(m.deploy ? "deploy" : "aim");
      setCurtain(m.deploy !== null);
      setDraft(freshDraft(m));
      setDeployMode("tank");
      setAimState(m.aims[0]);
      setMessage(m.deploy ? `${PRESET_INFO[m.preset].name}. Round 0: deployment.` : `${PRESET_INFO[m.preset].name}. ${turnText(m)}`);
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
    const w = sim.current.sim.weapon;
    const left = ammoIn(match.rules, w.id) ? ` (${match.ammo[shooter][w.id as keyof (typeof match.ammo)[0]] ?? 0} left)` : "";
    setMessage(match.rules.arsenal.length > 1 ? `${NAMES[shooter]} fires the ${w.name}${left}.` : `${NAMES[shooter]} fires.`);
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
      setMessage(`${NAMES[match.turn]} buys ${boughtName(match, id)} for ${f.price}; ${match.purse[match.turn]} ${match.purse[match.turn] === 1 ? "gem" : "gems"} left.${use}`);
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
    sim.current = { sim: s, kind: "build", shooter, item: fortItem };
    setPhase("shot");
    bump();
  }, [phase, mode, match, fortItem, spot]);

  /* ---------- Round 0 ---------- */

  const deploying = phase === "deploy" ? deployer(match) : null;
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
      setMessage(`${NAMES[deploying]}: set up anywhere in your territory, then buy and build. ${match.purse[deploying]} gems to spend.`);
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
      if (match.deploy) {
        // The next player, behind the cover.
        setCurtain(true);
        setDraft(freshDraft(match));
        setMessage(`${NAMES[deploying]} is ready.`);
      } else {
        dirty.current = "all";
        setPhase("aim");
        setMode("fire");
        setAimState(match.aims[0]);
        setFocus((f) => ({ target: 0, key: f.key + 1 }));
        setMessage(revealText(match));
      }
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
