# Blast Radius — v1.0 plan: Phase 7 (presentation) and Phase 8 (release verification)

Status: **approved** 2026-12-02, with the review notes below. Phase 6 (the computer opponent) is approved.
Nothing below adds gameplay. The aim is a playable v1.0, evaluated through real use, not theoretical completeness.

## Review notes (2026-12-02, approved with these)

- **Usability before effects.** Work in order: 7a game state and solo wording, then 7b onboarding, then
  7c weapons and shop. No substantial new visual effects until those are in.
- **Onboarding is helpful, not intrusive.** Contextual tips are dismissible, remember their dismissal,
  and stay reachable from a Help control. No long or mandatory tutorial.
- **Inspect before committing.** A weapon or purchase can be inspected before it's chosen. Its purpose,
  price, ammunition and characteristics are visible without hover. Keyboard use stays intact, and the
  interface stays compact on mobile.
- **Battlefield size targets are design goals, not absolutes.** Readable controls, visible status,
  sensible aspect ratios and comfort come first. Never horizontal overflow, never scrolling to reach a
  turn's essential controls.
- **Effects serve reading the game:** which weapon fired, what it did, how much damage, whether gems
  were collected. Restrained, performant, reduced-motion safe. Sound is optional and must not delay
  release.
- **Tests:** suitable timeouts and execution strategies for heavy simulation suites (limited workers, a
  separate project), as long as release verification still runs everything. No ignoring timeouts and no
  raising the global timeout without finding the cause. Removing unreachable dev code is lower priority
  than gameplay defects.
- **Each Phase 7 increment stops for review** with before-and-after screenshots on desktop, mobile
  portrait, Fold-style and short landscape.

## Ground rules (both phases)

- No new weapons, fortifications, economic mechanics, AI capabilities or major physics changes.
- Balance changes only for obvious exploits, dominant strategies, impossible situations or broken mechanics,
  each backed by a reproducible case. No tuning on small simulation differences.
- Existing Freeplay visual language: theme tokens, `patterns.css` primitives, Orbitron for display text.
  No redesign of the app shell.
- Determinism, save/replay compatibility, goldens and phone performance stay as they are: no frame over 50 ms
  at 6× CPU throttle.
- Deferred past v1.0: Practice Mode and training opponents, asymmetric starting gems and challenge modes,
  more weapons and fortifications, smarter Dirt Bomb AI, AI optimisation beyond genuine bugs, broad
  economy/damage rebalancing.
- Workflow: Phase 7 is built in the increments below, each committed and pushed with its changelog entry
  once checked. Phase 7 is reviewed as a whole before Phase 8 starts. Phase 8 ends with a
  release-readiness report. No v1.0 tag until approved.

## Where it stands today (baseline, captured 2026-12-02)

Screenshots: 9 viewports × 6 states (deploy, deploy shop, battle, battle shop, computer thinking, match
over). Viewports: 320×700, 375×812, Fold cover 344×882, Fold open 690×830 and 830×690, short landscape
568×320 and 812×375, tablet 768×1024, desktop 1440×900. All show no horizontal overflow and no console
errors.

### Presentation gaps, most important first

1. **No explanation of the game anywhere.** The only guidance is the status line ("Round 0: place your
   tank, buy and build. 8 gems."). Nothing explains:
   - the goal, wind, the territory line, mining (shooting near gems collects them), what buying versus
     building does, that buying doesn't end the turn, or the turn limit;
   - the keyboard controls, which exist (arrows, Space, W/1–9, B, Z) but are listed only in
     screen-reader labels.
2. **Weapons and shop items are opaque on touch.**
   - Weapon descriptions live only in `title` tooltips (hover) and screen-reader labels. A phone player
     sees "MORTAR" and nothing else.
   - The weapon button cycles blindly; there's no list showing which weapons are unlimited and which
     are premium with rounds left.
   - The shop row is icons and prices only. Names appear only for the selected item, and premium rounds
     look like fortifications.
   - On 375 px the row scrolls and the Dirt Bomb is cut off, with nothing to say more items exist.
3. **Solo mode talks in seats, not people.**
   - "PLAYER 2 WINS", "Player 2 is thinking…", "Revealed. P1: nothing built. P2: …".
   - The HUD truncates "P2 · CPU · TUR…" on phones.
   - There's no "You win / The computer wins" and no level shown at the end.
4. **Game state is carried by one grey status line.**
   - Deployment, your turn, the computer thinking, a shot in flight and its result all look the same
     except for that line.
   - Disabled controls during the computer's turn look much like enabled ones.
5. **Layout wastes the screen in landscape.**
   - At 568×320 the battlefield is 230×115 px, 15% of the screen.
   - At 830×690 (Fold open, landscape) it's 540×270 px, with half the screen empty below it.
   - Portrait phones are fine (375×812: 306×383).
6. **Feedback is functional but thin.** Blast flashes, damage numbers, gem pops and a shell trail exist.
   Missing:
   - a sense of which weapon hit;
   - debris or dust on terrain destruction;
   - a clear "+N gems" moment tied to the purse;
   - a beat when a structure goes up;
   - any end-of-match moment beyond a panel.
7. **Accessibility is mostly sound** (real buttons, focus rings, `role="status"`, reduced motion,
   keyboard play).
   - The status line is the only live region, so turn changes and results compete with hints.
   - There's no in-page list of keyboard controls.

### Release-readiness findings so far

- **Production build:** the development panel is stripped (`import.meta.env.DEV`), but the hook's dev
  functions (`grantGems`, `loadSeed`, terrain edit) still ship as unreachable code. Low severity.
- **Test suite** (921 tests, 16 workers, Vitest defaults: 5 s timeout, no `test` block in
  `vite.config.ts`). Full parallel runs time out 1–10 tests that pass alone. Profiled from one full run:
  - 35 tests take over 2.5 s under parallel load against a 5 s default. Examples:
    - `mound.test.ts` real-maps test: 5.1 s;
    - `deploy.test.ts` reveal: 5.2 s, against 2 s alone.
  - Six AI simulation tests take 12–24 s each and run alongside them, so the whole machine is
    saturated.
  - One wall-clock assertion (Reversi "hard answers quickly enough") is load-sensitive by design.
  - **Working diagnosis:** resource contention plus default timeouts set too tight for genuinely heavy
    tests. No regressions found so far: every timed-out test passes alone, and none failed an
    assertion. Phase 8 confirms or rejects this properly.

## Phase 7 — presentation, clarity and user experience

Built in increments; each is small enough to review from screenshots.

**Order (ruled after 7c):** 7a → 7b → 7c → **7e → 7d** → 7f. Battlefield size on constrained screens
comes before visual polish.

### 7a. Game-state clarity and solo language (copy and state only)
- **Solo naming:** "You" and "Computer (Level 5 · Veteran)" in the HUD, status, reveal and end screen.
  Two-player matches keep "Player 1/2".
- **End screen:**
  - solo: "Victory" / "Defeat" / "Draw", with the level, shots fired and remaining health;
  - two players: "Player 1 wins".
- **A compact phase strip above the controls:** Round 0 · Your turn · Computer is thinking ·
  Shot in flight · Match over (or the 2-player equivalents). Colour plus text, never colour alone.
- **Clearly inactive controls** while it isn't your turn: dimmed, with the reason ("Computer's turn")
  in place of the Fire label.
- **HUD fits on 320 px** with no truncation, e.g. "CPU" badge and turn marker as icons with text
  alternatives.

### 7b. How to play (concise, contextual)
- **A "How to play" button** in the settings area opens a short panel. It's an accessible dialog: focus
  moves in, Esc closes it, focus returns. Sections:
  - Goal
  - Round 0
  - Aiming and wind
  - Weapons
  - Gems and mining
  - Shop and fortifications
  - Turns and the turn limit
  - Controls (touch, mouse, keyboard)
- **Weapon and shop text comes from the game's own data** (`blurb`, price, hold limit, damage traits),
  so it can't drift from the rules.
- **First-match tips:** one line each, shown once per device, dismissible, stored with
  `useGameStorage`. Shown at:
  - first deployment ("Drag or use ◀ ▶ to place your tank inside the dashed line; Shop to spend gems;
    Ready when done");
  - your first battle turn (aim and power; the dotted line shows the barrel, not the path);
  - the first gems revealed (shooting near gems collects them);
  - the first shop opened (buying doesn't end your turn, building does).
  A "Show tips again" option sits in the How to play panel.

### 7c. Weapon and shop clarity
- **Weapon picker:** the weapon button opens a list, not a blind cycle. W and 1–9 keep cycling. Each row
  shows:
  - icon and name;
  - one-line role (from `blurb`);
  - "Unlimited" or "×N left".
  Premium rows appear only while rounds are held, as now.
- **Weapon summary under the controls:** the selected weapon's one-line role is always visible (not just
  on hover).
- **Shop row:**
  - each item shows its name (short form on narrow screens), price and held count;
  - rounds and fortifications are visually grouped;
  - a scroll affordance (edge fade) when the row overflows.
- **The selected item's description and limits** ("hold up to 2", "buying keeps your turn; building ends
  it") are always visible in the panel.

### 7d. Visual feedback (only where it helps reading the game)
- **Blasts:** tinted by weapon family, plus a brief debris/dust burst from destroyed ground, scaled to
  the crater.
- **Damage numbers:** larger and outlined for contrast; "Direct hit" called out.
- **Gem collection:** a "+N" rising from the deposit, and the purse in the HUD pulses to match.
- **Structures:** a short outline flash as one settles.
- **Match end:**
  - a brief victory or defeat treatment on the battlefield (the destroyed tank flares out);
  - the end panel in the winner's colour.
- **Reduced motion:** static versions only (no flashes, bursts or pulses), with information kept in text.
- **Performance budget:** no frame over 50 ms at 6× throttle with effects on.
- **As built (ruled: polish only, no mechanics/layout/AI changes):**
  - `effects.ts` (pure, tested against real shots): a look per weapon — Mortar orange lob and one ring;
    Heavy Mortar heavier red shell, two rings, thrown soil; Spike short cyan dart, narrow core, its
    tunnel glowing; Breacher violet dart and a cutting star; Scatter amber shell, its split marked,
    yellow fragments; Dirt Bomb a clod with a dusty trail landing in a soil puff (never a blast).
  - Damage numbers say "Direct hit" / "Fall" in words; a ring marks the tank hurt; a destroyed tank
    flares in its colour with "DESTROYED".
  - A shot that hurt nobody says how it ended, once, where it ended: "Blocked" (a blast inside 75% of
    its reach of a tank, with cover taking all of it), "No damage", or "Off the field". Nothing for a
    shot that did damage, raised a mound or collected gems; never claims damage that didn't happen.
  - Gems: "+N P1" underlined in the collector's colour; the HUD count brightens once on any gain.
    Match end: the result title glows in once.
  - Reduced motion: the same marks, still (nothing grows, rises, falls or rings), then fade; CSS
    animations off.
  - Not done: a structure outline flash (not in the 7d ruling; confirmed out of v1 when 7d was approved).
  - Budget: at 6× throttle (375×812, 568×320; Scatter, Heavy Mortar, collapse) median 16.7 ms and
    p95 16.8 ms, the same as before 7d; 1–3 frames per shot over 50 ms (max 67–100 ms) occur equally
    without the effects, so they are not from 7d. The 50 ms ceiling is not met by the game as a whole.

### 7e. Mobile layout
- **Landscape:**
  - the battlefield takes the height the controls don't need;
  - controls compact into a side column;
  - settings move below the fold.
- **Targets:**
  - battlefield at least 30% of the viewport at 568×320 (from 15%) and at least 40% at 830×690
    (from 25%);
  - portrait phones keep at least their current size.
  - These are aims, not hard rules: don't force a percentage that makes aiming, weapon choice,
    shopping or firing worse. Focus: 568×320, 640×360, 812×375 and fold-open 830×690 (use the spare
    space below the field for the field itself, not more UI).
- **Unchanged:** physics, trajectories, aiming sensitivity, terrain, weapons; the field's aspect
  ratio and camera unless a reason is shown. No new persistent UI; portrait phones not made worse.
- **Checks:** field pixel size and share of the viewport at every standard viewport, before and after;
  touch/mouse mapping to the field after resizing; deployment, aiming, firing, shop, weapon picker,
  computer turns, match end; full tests, typecheck, lint, build.
- **Essential controls** (Fire/Ready, aim, power, weapon, shop) stay on screen without scrolling on
  every tested viewport, at least 44×44 px.
- **Fold-specific:** check the cover screen (344 wide) and open screen in both orientations.

### 7f. Accessibility and consistency pass
- **Tracked from 7e:** the power slider is 42px wide on a 768×1024 portrait tablet (its − and + are
  44px). Make it at least 44px wide, or confirm the steppers are the target and record why.
- **Two live regions:** a polite one for hints and results, and an assertive one only for turn changes
  and the match result. No per-frame announcements.
- **Keyboard:** every action reachable; the How to play panel lists the keys; the weapon picker is a
  proper listbox/menu.
- **Contrast:** at least 4.5:1 for all new and changed text, measured; at least 3:1 for UI component
  boundaries.
- **Consistency:** shared `fp-*` primitives and theme tokens only; new colours only as *-text tokens
  where contrast requires.
- **Ruled when 7d was approved:** 7f is the last Phase 7 increment. Touch targets at least 44×44 CSS px
  where practical, counting the real hit area (an invisible expansion is fine if nothing overlaps); never
  at the cost of battlefield space. A complete match playable by keyboard alone; shortcuts inert while a
  dialog is open or the computer is playing; focus restored when dialogs close. Screen readers can tell
  turn, health, gems, wind, weapon and ammo, angle and power, why an action is unavailable, what a shot
  did, gems collected, and the result, without per-frame chatter. Contrast measured; colour never the
  only signal; reduced motion rechecked everywhere. No HUD, picker or shop redesign unless an
  accessibility problem requires it. The weapon choice resetting on reload stays a known minor v1 issue.
  Deliverable: a findings report (found, fixed, remaining with severity) and before/after screenshots.
- **As built:** see `docs/blast-radius-7f-accessibility.md`. The tablet power slider was resolved by
  making − and + the target: from 621 to 820 px the slider goes, as on phones, which also removed an
  overlap that covered "turn barrel right" at 690 and 768 wide.

### Phase 7 acceptance
1. **Every rule explained in-page.** A first-time player can find what each of these does without
   leaving the page:
   - deployment, aiming, power, wind, firing;
   - all six weapons, all three fortifications;
   - gems, mining, buying versus building, the turn limit.
   This is checked against a written checklist, and the help text is tested to cover every weapon and
   fortification in the rules.
2. **Solo matches never say "Player 2"** in the HUD, status, reveal or end screen, and say
   Victory/Defeat/Draw. Two-player text is unchanged.
3. **The phase strip names the right state** in each of: deployment, your turn, computer thinking, shot
   in flight, match over (browser-checked).
4. **Layout:**
   - no horizontal overflow on the 9 viewports;
   - essential controls visible and at least 44 px;
   - battlefield size targets in 7e met.
5. **Accessibility:**
   - keyboard-only play from deployment to match end;
   - help dialog focus handling;
   - reduced motion verified;
   - contrast measured.
6. **Checks:**
   - full suite, goldens, typecheck, lint and build green;
   - no console errors;
   - 6× throttle frame check passes with effects on.
7. **Before-and-after screenshots** for every changed screen on the 9 viewports, presented for review.

## Phase 8 — v1.0 release verification (starts only after Phase 7 is approved)

**Ruled when 7f was approved:** 8a first and stop for review (test-on-edit hook, suite reliability,
production bundle without dev helpers, the shell's Free Play blink made static, the 6× throttle frame
spikes profiled); then 8b (gameplay and device flows, plus a manual checklist for a Galaxy Z Fold 8 and a
desktop PC; physical-device results only when actually performed); then 8c (release-readiness report).
Classify Blocker/Major/Minor/Cosmetic and separate verified defects from suspected ones. No new features;
balance changes only for a clear exploit or broken mechanic. No v1.0 tag or announcement without approval.

### 8a. Repeatable test suite
- **Measure** each test over 2.5 s, alone and in parallel, to confirm or reject contention as the cause.
  Look for any test whose cost grew with a recent change.
- **Fix causes, not symptoms:**
  - run the heavy AI and simulation suites in their own Vitest project with limited concurrency;
  - cut redundant work in the slowest tests where the property survives (e.g. the 24 s deployment
    validity test);
  - give remaining heavy tests explicit timeouts sized from measured cost;
  - make wall-clock assertions robust to load (measure work, or run them isolated).
- **Development feedback:** the test-on-edit hook (`.claude/hooks/test-on-edit.mjs`) runs the full suite
  with a 30 s limit, but the suite takes about 55 s, so every source edit reports a false failure. Make
  the edit-time check reliable (e.g. run only the tests related to the changed file, or a fast project,
  within a limit it can meet), while release verification still runs everything.
- **Accept:**
  - 5 consecutive full runs at default settings with 0 failures;
  - 1 full run while a CPU-heavy process runs alongside, with 0 failures;
  - every explicit timeout carries a comment with its measured basis.

### 8b. Human-style play-through checklist (browser, real input)
- **Solo:** at least one complete match at levels 1, 3, 5, 7 and 10 across all six maps. Note AI
  behaviour that looks irrational.
- **Two players:** at least two complete matches, including the round-0 handoff curtain.
- **Round 0:** placing, every shop item, undo, the bunker locking the tank, Ready, reveal.
- **Weapons and structures:** all six weapons fired; all three fortifications built in round 0 and in
  battle.
- **Economy:** mining by shot, gem discovery, every purchase path and refusal (no gems, hold limit).
- **Shot resolution:** terrain collapse, falls, damage, direct hits, self-damage, draws, the turn limit.
- **Save/reload:** during deployment (each player), aiming, the computer thinking, a shot in flight, and
  after match end. Records count once.
- **Records and levels:** the difficulty slider versus the current match level, and the per-level
  records.
- **Input:** touch (drag aim, hold buttons), mouse, keyboard-only; responsive layouts on the 9
  viewports; screen-reader spot checks.
- **Production build** (`vite build` + preview): no dev UI, dev functions removed from the bundle, no
  scratch files, service worker and offline load, no console errors.

- **Done in 8b** (`docs/blast-radius-8b-report.md`), all but the physical devices: 10 browser
  matches on the production build, 72 headless matches checked every turn, reload at every phase,
  exploit probes, performance and accessibility recordings. One defect fixed (a reload took back a
  shot in flight). Devices and real screen-reader speech: `docs/blast-radius-8b-device-checklist.md`,
  run by the owner.

### 8b2. Shot-resolution frame spikes (carried from 7d)
- At 6× CPU throttle, each shot has 1–3 frames over 50 ms (max 67–100 ms at 375×812 and 568×320 with
  Scatter, Heavy Mortar and a collapse), identical with or without the 7d effects. Profile where they
  come from (terrain settle, collapse, texture upload) before changing anything; don't change physics
  for presentation. Phase 7 acceptance item 6's throttle check depends on this.
- **Profiled in 8a** (`docs/blast-radius-8a-report.md`): the numbers above came from the dev server.
  In production there's at most one long frame per heavy shot (50–83 ms at 6×, none over 33 ms at
  1×), and 72–83% of it is `carveBlast`'s terrain work. GC is ≤2 ms. Not changed; the 8b device
  play-through decides whether a result-identical speed-up of `carveBlast` is needed.

### 8c. Exploits and broken situations (fix only what's demonstrably broken)
Probe each case and record the result:
- endless stalling or no-damage loops before the turn limit;
- a tank that can't be hurt (sealed in a bunker plus Dirt Bomb), and whether that is beatable with
  Breacher or Spike;
- a tank with no legal shot;
- shots or tanks leaving the map;
- buying past the hold limit or with negative gems;
- deployment orders the UI can't produce;
- a save edited by hand (`isSavedMatch` rejects it);
- a draw by simultaneous destruction;
- one round-0 kit or opening that wins regardless of the opponent.

Each finding is fixed only with a reproducible case and a test.

### 8d. Release-readiness report
A short document: what was verified and how, every open issue with a severity and a recommendation.

| Severity | Meaning |
| --- | --- |
| Blocker | Must fix before v1.0 |
| Major | Fix before v1.0 unless accepted |
| Minor | Fine for v1.0, note it |
| Cosmetic | Fine for v1.0 |

Known items to carry in:
- adjacent AI levels not consistently ≥ 55% (accepted at Phase 6 review);
- L10 buying a Heavy Mortar in most deployments under the full search (since trimmed);
- dev functions in the bundle until 8b removes them.
- Minor (accepted for v1.0): a weapon chosen but not fired resets to the default on reload, because
  saves replay the action log. Don't change the save format for it.

### Phase 8 acceptance
- 8a's repeatability criteria are met.
- Every 8b checklist item is ticked with evidence (screenshot, log or test), or recorded as an issue.
- No open Blocker. Majors are fixed or explicitly accepted.
- The release-readiness report is reviewed. Tagging v1.0 waits for approval.
