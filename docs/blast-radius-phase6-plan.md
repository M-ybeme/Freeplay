# Blast Radius — Phase 6 plan: the computer opponent

Status: **proposal, awaiting review.** Nothing below is implemented.
Written after 5f-3 (`c14bf41`, rules 9 current).

---

## 1. What exists today

**There is no Blast Radius AI yet.** Several modules already mention "the
computer player (later)" and were built with it in mind:

| Module | What the AI reuses |
| --- | --- |
| `shot.ts` | `startShot` / `runShot` give the whole shot (flight, bore, split, blast, cover, crumble, falls) as one deterministic pure-data sim. `flightStep` is exported and is the same step every projectile uses. `damageTaken`, `blastDamage`, `coverFor`. |
| `logic.ts` | `fire`, `buy`, `build`, `commitDeployment` plus their validators `weaponProblem`, `buyProblem`, `buildPlanFor`, `draftDeployment`. `finishTurn` / `finishBuild` pass the turn. `restore` replays a log. The log *is* the save. |
| `deploy.ts` | `territory`, `emplacementProblem`, `nearestEmplacement`, `applyOrders` and `copyCamp` (a private copy of a player's camp for drafting). `draftDeployment` already keeps the other player's orders out. |
| `fortify.ts` | `planBuild`, `defaultSpot`, `startSpot`, `enemySide`, `BUNKER` geometry (port rows). |
| `tanks.ts` | `runFalls` and fall damage (undermining is a real tactic: up to 50 damage). |
| `terrain.ts` | `cloneTerrain` (0.13 ms), `surfaceY`, `cellAt`, `coverBetween`, `firstHit`. |
| `gems.ts` | `Gem.revealed`, `settleGems`, `exposed`, `DEPOSITS`. |
| `rng.ts` | `makeRng`, `deriveSeed`. |
| `pool/ai.ts` | **The 1-10 difficulty pattern:** `profile(level)`, where every number moves smoothly from 1 (Rookie) to 10 (Shark) via `weak = (10 - level) / 9`, plus candidate shots checked in the deterministic physics. |
| `versus.ts` | `Controller` ("person" or "computer"), `COMPUTER_DELAY_MS`, `MatchRecord`, `addResult`. Chess and Reversi use these. |

Match lifecycle (`useBlastRadius.ts`): phases `deploy → aim → shot → pause → aim … → over`.
- A turn is any number of buys (free), then one shot or one build, which passes the turn.
- Round 0 is two private commits behind a curtain, then the reveal.
- Every action is a log entry, and saving writes the log.

The AI therefore needs **no new rules, no new log entries and no new
physics.** It produces the same `buy` / `build` / `shot` / `deploy` entries a
person does, through the same functions.

### Measured simulation cost (desktop, Node, rules 9, 121 aims per weapon)

| Weapon | Full shot sim (clone + run) | Flight only (to first impact) |
| --- | --- | --- |
| Mortar | 0.9-1.2 ms | 0.05-0.07 ms |
| Spike | 0.55-0.87 ms | 0.07-0.11 ms |
| Scatter | 1.2-1.5 ms | 0.05-0.09 ms |
| Heavy Mortar | 3.2-3.4 ms | 0.04-0.05 ms |
| Breacher | 0.4-0.6 ms | 0.07-0.09 ms |
| Dirt Bomb | 0.3 ms | 0.09 ms |

Flight-only is 10-60× cheaper than a full sim. Assume a mid-range phone is
4-6× slower than this desktop. That gives the architecture its shape:

1. Search aims with cheap flight-only traces.
2. Run full sims only on a short list of candidates.

Count the budget in **sims, not milliseconds**. Then the same level makes
the same decision on any device.

---

## 2. Architecture

New files only, all in `src/games/blast-radius/`. No changes to physics,
rules or weapons.

```
observe.ts     Observation: the public view of a match for one player
ballistics.ts  aim solver: target point + weapon + wind → (angle, power)
evaluate.ts    full-sim an action on a copy, score the outcome
intents.ts     candidate generators: attack, undermine, breach, plug, mine, build, buy
strategy.ts    situation assessment: the race, the economy, the turn limit
deployAi.ts    round 0: position, fortify-or-save, pre-buys
ai.ts          profile(level), planTurn(), planDeployment(); the only public entry
ai.test.ts, ai-scenarios.test.ts, ai-fairness.test.ts, ai-match.test.ts
```

### 2.1 The information boundary (`observe.ts`)

`observe(match, player)` returns an `Observation`. **It is the only thing
the planner receives**; the planner never imports `Match`.

| Included (public) | Excluded (hidden) |
| --- | --- |
| terrain (materials are drawn on screen) | `seed` (regenerating the map would reveal every gem) |
| both tanks, health | unrevealed gems (`revealed === false`) |
| current wind | future wind (`nextWind` and `windWalk` are never imported) |
| revealed gems | the other player's round 0 orders before the reveal |
| both purses, stock, ammo (shown in the HUD; ammo is public after round 0) | the raw `log` (in round 0 it holds Player 1's orders) |
| turn number, turns left | |
| both players' `lastShots` | |
| rules | |

Two cases need care:
- **Simulating a candidate.** The sim runs on a copy built from the
  Observation, so `settleGems` only "collects" revealed gems. The value of
  digging is estimated from a fixed public prior (see §2.5), never from
  the real hidden gems.
- **Deposit mirroring is not used.** Deposits are mirrored across the
  middle, but the game never tells players this, so the AI doesn't infer
  from it either.

The fairness test enforces the boundary (§5).

### 2.2 Aim solver (`ballistics.ts`)

`solve(obs, weapon, target, wind) → { aim, impact, miss } | null`
1. Run a coarse grid of flight-only traces over angle × power, using
   that weapon's speed and wind scale.
2. Refine around the best two or three by integer steps.
3. Report the closest impact. That impact may be blocked by ground in
   front, which is useful in itself: it tells undermining and digging
   intents what is in the way.

The Scatter fan and Spike bore are left to the full sim; the solver aims
the carrier shell. Solutions are cached per turn by weapon and target cell.

### 2.3 Evaluation (`evaluate.ts`)

`simulate(obs, action) → Outcome` clones the terrain and tanks and runs the
real `runShot`, or `planBuild` + `applyBuild` + settle for a build.

`Outcome` records:
- damage dealt and taken
- kills
- revealed gems collected
- soil and rock removed near each tank
- the change in each tank's cover towards the other
- whether the enemy's bunker port or wall is breached or plugged

`score(outcome, situation, profile)` combines these with weights chosen by
the strategy layer (§2.5). Weights are not fixed. That is what makes the
same shot right on one map and wrong on another.

### 2.4 Candidate intents (`intents.ts`)

Each intent proposes a few concrete actions (weapon + target point, or a
build spot), which are then aimed and evaluated:

| Intent | When it is proposed | Typical weapons |
| --- | --- | --- |
| **Strike** | always | Mortar, Scatter (open ground), Heavy Mortar |
| **Bore** | enemy under cover or behind a slab | Spike, Breacher |
| **Undermine** | ground under the enemy tank could be removed for fall damage | Heavy Mortar, Mortar at the base |
| **Breach** | enemy wall or bunker standing | Breacher first, then a big blast or Spikes (5f-2 numbers) |
| **Plug** | enemy bunker port faces us | Dirt Bomb into the port (5f-3: 7 of 79 damage gets out) |
| **Mine** | revealed gems in reach, or likely ground (prior) | Mortar or Heavy Mortar at deposits; Breacher for rock-set veins |
| **Fortify** | holding a fortification, or able to buy one | build at `defaultSpot` / `startSpot` variants |
| **Re-cover** | own cover was cut | Dirt Bomb in front of self (weaker than a wall) |
| **Fallback** | always present, never removed | Mortar at the enemy's centre with the solver's best aim |

Buying is not an intent. The buy step runs before the action: a premium
round is bought only if the chosen action fires it, and a fortification
only if the chosen action builds it, or the economy plan (§2.5) says to
save up for it.

**Never stalls.** If every preferred action is refused or unavailable, the
fallback always produces a legal Mortar shot (`fire` never refuses).

### 2.5 Strategy layer (`strategy.ts`): when is mining a mistake?

Each turn it estimates, from public information only:

- **Kill clocks.** Turns for me to destroy the enemy, and for the enemy to
  destroy me, from the best expected damage per turn each side can do
  with what it holds now. My figure comes from my candidates' evaluated
  damage. The enemy's comes from a cheap reply probe: the enemy's
  weapons, held ammo and current wind, a handful of solver aims at my
  tank.
- **Turn-limit pressure.** Rules 5+ end at 60 turns, and the healthier
  tank wins. A tank that is ahead late can rightly dig in rather than
  trade.
- **Economic value of a gem.** What the gems would buy that changes a
  kill clock: a Breacher against a bunker, a wall against an open lane.
  It is zero if nothing purchasable changes either clock.
- **Expected yield of a mining shot.** Revealed gems are exact. For
  hidden gems, use a fixed per-preset prior: gems per cell of dug soil
  by depth and distance from spawn, measured offline over many seeds
  and stored as a small constant table. This is "experience", the same
  thing a practised player knows; it says nothing about *this* map's
  gems.

From these it sets the scoring weights:
- **Losing the race:** mining weight near zero, survival up (cover,
  re-cover, plug).
- **Winning the race:** finish, don't dig.
- **Race is slow** (both clocks long, e.g. mountains, bunkers): mining
  and buying are worth a turn when the yield × gem value beats a turn of
  expected damage.
- **Late and ahead:** defend. **Late and behind:** maximise damage,
  ignore the economy.

So "mining is a mistake here" and "a bunker is a waste here" fall out of
the arithmetic rather than being scripted.

### 2.6 Round 0 (`deployAi.ts`)

Planned on `draftDeployment` (the private copy):
- Candidate emplacements across the territory: `nearestEmplacement` from
  a few seeds, preferring high ground, cover from the enemy's territory,
  slope.
- Candidate kits:
  - keep the gems
  - earthwork or wall
  - bunker
  - one premium round
  - mixes within the 8-gem allowance
- Each (position, kit) is scored by probing a few sample enemy shots.
  The enemy's position is unknown, so probes come from three points
  spread across the enemy's territory.
- The value of keeping gems comes from the strategy layer. A bunker on a
  flat, exposed spot with Spikes in the enemy's arsenal is weighed
  against what 8 gems would buy later.

### 2.7 Difficulty (`ai.ts profile(level)`)

The 1-10 scale works the same way as Pool's: `weak = (10 - level) / 9`,
and every knob moves smoothly. **Most of the difference is in decisions,
not aim.**

| Knob | Level 1 | Level 10 | Notes |
| --- | --- | --- | --- |
| Intents considered | Strike, Mine, Fallback | all | Bore and Plug appear around 3-4; Breach around 5; Undermine and Re-cover around 6 |
| Candidates fully simulated | ~6 | ~40 | the main cost knob |
| Enemy-reply probe | none | top 3 candidates | levels 7+ |
| Strategy layer | fixed weights | full race / economy / turn-limit model | blended from level 4 up |
| Decision noise | softmax over scores, high temperature | low but **not zero** | picks a sensible but not best option, never a nonsensical one: candidates scoring below the fallback are dropped first |
| Wind judgement | misreads wind by up to ±40% | exact | corrects from its own `lastShot` like a person bracketing |
| Aim noise | ±3° / ±6 power | ±0.5° / ±1 power (floor) | the floor keeps level 10 from being a perfect sniper |
| Economy horizon | buys what it fires this turn | saves for a planned purchase | |
| Deployment | nearest valid spot, random affordable kit | full (position, kit) search | |

Practice Mode later needs a **policy override** on the same profile:
- `stance: "still" | "defend" | "fight"`. "Still" never acts (the
  practice harness passes its turn); "defend" allows only Fortify,
  Re-cover and Plug.
- `allowedIntents`
- `allowedWeapons`
- `aimNoise`

These are plain fields with defaults from `profile(level)`, so Practice
Mode is configuration, not a second AI.

### 2.8 Determinism, saves and replays

- `planTurn(obs, profile, aiSeed)`:
  - The hook passes `aiSeed = deriveSeed(match.seed, 9000 + turnNumber)`,
    a number the planner cannot invert to the map seed.
  - Same inputs always give the same actions, on every device, because
    the budget is a sim count.
- The AI's choices are applied through `buy` / `build` / `fire` /
  `commitDeployment` and logged exactly like a person's. **Saves and
  golden replays never depend on AI code.** A future AI change cannot
  break an old save.
- The save gains one optional field: `opponent?: { player: 1, level }`.
  - It sits beside `setup`, and replay ignores it.
  - It is only written for solo matches, so every existing save and
    golden fixture keeps its exact shape.
  - It tells a reloaded match that Player 2 is the computer.

### 2.9 Phones

The planner is a generator that yields every N sims. The hook runs it in
slices (`setTimeout(0)` chunks of about 8 ms) during the computer's "thinking" pause.

- The UI never freezes, and the result is identical however it is
  sliced.
- No Web Worker and no dependency. A Worker only becomes the plan if
  6c's measurement under 6× CPU throttle fails the budget below.
- Target: level 10 under 600 ms of total planning on a 6× throttled
  desktop. Level 5 under 250 ms.

---

## 3. Subphases

Each subphase ends with a stop for review. Nothing is committed without
your approval, and nothing is pushed.

### 6a. Foundations: observation, solver, legal fallback, headless matches
- `observe.ts`, `ballistics.ts`, a minimal `ai.ts` (Strike + Fallback only, one fixed level).
- `ai-match.test.ts`: a headless runner plays complete AI-vs-AI matches
  through the real `logic.ts` functions and checks the saved log replays
  to the same end state.

**Accept:**
- Fairness test passes (§5).
- 200 seeded AI-vs-AI matches across all six presets, rules 9, all
  finish: no refused action, no stall, no thrown error.
- Every log restores to an identical final state.
- In calm air against an open, stationary target the solver lands within
  3 cells on ≥ 95% of cases.
- Planning sim counts and wall times reported.

**Review:** the information boundary and the solver.

### 6b. Tactics: weapons, cover, counters
- `evaluate.ts`, all shot intents (Strike, Bore, Undermine, Breach, Plug,
  Re-cover), use of held ammo. Still no buying or building.
- `ai-scenarios.test.ts`: hand-built positions with a known right
  answer, e.g.:
  - enemy bunkered and I hold a Breacher → breach
  - port open towards me and I hold a Dirt Bomb → plug
  - enemy on a ledge → undermine
  - enemy in the open at 8 HP → finish with a basic weapon

**Accept:**
- Scenario pass rate at the provisional level 10 ≥ 90%.
- No scenario picks an action that scores below the fallback.
- Versus a "Mortar-only" baseline bot, measured damage per turn is
  higher on fortified maps and not lower on open ones.

**Review:** scenario results, with a few annotated example turns.

### 6c. Playable: solo mode in the UI
- New-match picker gets "1 player / 2 players" and a level stepper 1-10
  (names like Pool's).
- The computer plays Player 2:
  - Round 0 uses the simple deployment for now (nearest emplacement, no
    kit).
  - Its actions go through the same animation and pause pipeline, with
    messages such as "Player 2 buys a Breacher".
  - No curtain is needed for the computer's private deployment.
- Per-level records via `versus.ts`.
- Save field `opponent`, with a reload test.
- Reduced motion respected.

**Accept:**
- UI checks at 320 / 375 / 768 / 1440 px, keyboard and touch.
- No console errors.
- Reload mid-match resumes against the computer.
- Planning time at 6× throttle within budget.
- Existing 2-player flow unchanged: the full suite and golden replays
  pass.

**Review:** you play it. This is the first point where feel can be
judged.

### 6d. Economy: mining, buying, building
- `strategy.ts`, the Mine and Fortify intents, the buy step, the
  turn-limit logic.
- The offline gem prior table: a script measures it, and the constants
  are checked in with the measured numbers in a comment.

**Accept** (scenarios plus statistics):
- Behind in the race → mines in < 10% of turns.
- Slow race, gems in reach → mines more than when the race is fast.
- No ammo bought and never fired by the match end in ≥ 90% of matches.
- No fortification bought and never built.
- Late and ahead → defensive actions rise.

**Review:** the economy report (§4) across presets.

### 6e. Round 0 deployment
- `deployAi.ts`.

**Accept:**
- Positions are valid every time (they pass `draftDeployment`).
- Versus the 6c simple deployment, the full deployment AI wins more at
  equal battle level.
- Kits vary by preset: no single kit is chosen in more than 60% of
  matches across all presets combined.
- Keeps gems in some matches.

**Review:** a deployment gallery, i.e. screenshots of chosen setups per
preset.

### 6f. Difficulty curve and quality report
- Tune `profile(level)`.
- Archetype bots for testing (§4).
- The full quality report.

**Accept:**
- Adjacent levels: the higher wins ≥ 55% (AI vs AI, seeded set).
- Level 10 beats level 1 ≥ 95%.
- Level 1 isn't absurd: no self-kills beyond a set rate, and it always
  fires at something.
- Level 10 isn't unbeatable: at least one archetype or a human
  playtest wins regularly.
- Strategy mix varies by map (§4).

**Review:** the report and a playtest at levels 2, 5 and 9.

---

## 4. Measuring AI quality beyond win rate

All of these come from the headless match runner over a fixed seeded set:
six presets × 20 seeds × levels, mirrored seats.

**Decision quality**
- **Decision regret.** For sampled turns, re-plan with a large "analyst"
  budget (level 10 with 10× the sims and full reply probes). Report the
  score gap between the AI's chosen action and the analyst's best, per
  level. Regret should fall steadily with level.
- **Scenario pass rate per level.** The §6b and §6d puzzles; it should
  rise with level.

**Resource efficiency**
- Gems earned per mining turn, and the share of turns spent mining by
  race state.
- Premium rounds: bought vs fired, and damage or effect per round
  against the 5f measured baselines.
- Fortifications: damage prevented. Replay the enemy's actual shots on
  a copy without the structure and compare; this works because the
  physics is deterministic.
- Gems unspent at match end (a hoarding flag).

**Tactical counterplay**
- Versus a bunkered enemy: turns until the port is breached or plugged,
  and the share of shots using a counter (Spike, Breacher, Dirt Bomb)
  versus plain Mortar.
- Undermining attempts and the fall damage they produce.
- Self-damage per match.

**Strategic diversity** (your "no universally optimal strategy" goal)
- The distribution of match plans (rush / mine-then-buy / turtle /
  breach) per preset. If one plan is chosen > 70% everywhere, that is a
  finding to report, not something to tune away automatically.
- Archetype bots, each fixed and simple:
  - **Brawler:** basic weapons only, no shop.
  - **Miner:** economy first.
  - **Turtle:** bunker plus Mortar.
  - **Sniper:** perfect aim, no economy.

  The table of AI level vs archetype, per preset, shows which strategy
  is strong where. A Brawler that wins on some maps is the
  straight-artillery player you want to keep viable.

**Fairness and robustness**
- Information-leak invariance; legal actions only; no stalls; replay
  identity.

**Feel** (from playtests, not automation)
- Does a level feel like a style of opponent? Is a loss explainable?

---

## 5. Risks and how each is handled

| Risk | Handling |
| --- | --- |
| **Hidden-information leak** (seed, hidden gems, P1's round 0 orders in the log, future wind) | Planner receives only `Observation`. Fairness test: two matches with identical public state but different seed, hidden gems and P1 orders → identical AI actions. Lint-style test that `ai*.ts` / `strategy.ts` / `intents.ts` never import `newMatch`, `generateBattlefield`, `addGems`, `nextWind` or `windWalk`. |
| **Planning too slow on phones** | Budgets in sims; sliced generator; the measured cost table above; a 6× throttle check in 6c and again in 6f. |
| **Stalls or illegal actions** | Every action passes the same validator a person's does; on refusal, drop to the next candidate; the Fallback Mortar shot is always legal (`fire` never refuses). Test: 200+ full matches with zero refusals. |
| **Non-determinism** | No `Math.random`, no `Date`, no wall-clock budget. `aiSeed` passed in. A test plans the same turn twice and requires identical output. |
| **Saves and goldens** | AI writes ordinary log entries; replay never runs AI code. `opponent` is optional and absent from 2-player saves. All existing golden fixtures must pass untouched. |
| **Superhuman aim** | Aim-noise floor, wind misreading at low levels corrected from its own last shot, and difficulty weighted towards decisions. |
| **Dumb low levels** | Low levels choose among fewer *sensible* candidates with more noise; anything scoring below the always-sensible fallback is dropped. |
| **One dominant strategy** | Measured via the diversity report and archetypes. Reported to you, not auto-tuned; weapons and terrain are not rebalanced in Phase 6. |
| **Evaluation exploits the sim** (e.g. scores that ignore how fragile a mound is) | Scenario fixtures plus reply probes at high levels; findings go in the report. |
| **Scope creep** | No new rules id, weapons, log kinds or physics in Phase 6. Practice Mode is only the policy-override fields. |

---

## 6. Decisions I recommend (please confirm or change)

1. **The computer is always Player 2** in solo, as in Chess and Reversi;
   the person moves first. A seat choice could come later.
2. **Deposit mirroring is off-limits** to the AI, since the game doesn't
   tell players. Hidden-gem value comes only from a fixed per-preset
   prior.
3. **Wind:** the AI knows the current wind exactly (it's on screen) and
   assumes it stays near that value. It never computes future winds.
4. **Save format:** an optional `opponent` field, written only for solo
   matches.
5. **No Web Worker** unless the 6c throttle measurement fails.
6. **Order:** 6a → 6b → 6c (playable) → 6d → 6e → 6f, so you can
   playtest from 6c onwards rather than only at the end.
