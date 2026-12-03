# Changelog

Notable changes to this project, grouped by commit, **newest first**.
There is no release/version scheme yet (no git tags, and `package.json`'s
`0.1.0` is a placeholder) — entries are keyed by short commit hash instead.

When adding an entry for a new game or feature, copy the pattern below:

```
## `<short-hash>` — <commit subject>

- What changed, in user-facing / architectural terms — not a file list.
- Any abstraction deliberately deferred and why, if it materially
  explains the project's current shape.
```

---

## `defcdb3` — Blast Radius: Home card art and attract animation

- The Blast Radius cabinet on Home was blank: the game was never added to the shared `GameIcons` registry, so its card had no art and nothing moved when attract mode woke it. Found by the owner on the live site during release-candidate testing; approved as a presentation-only exception to the RC freeze.
- New icon: a tank, its dashed shell arc over a hill, a crater and a buried gem, in the existing palette tokens. Attract loop (3 s, like the others): the barrel kicks, the shell flies the arc from the muzzle, bursts in the crater and settles back at the top of the arc. Transforms and opacity only; reduced motion never runs it.
- No gameplay, AI, balance or in-game presentation change. Tests 932 passed / 10 skipped; lint and build clean.

## `4a7637d` — Blast Radius: v1.0 release candidate (Phase 8c)

- The 8b mid-flight reload defect now has a permanent browser regression:
  `npm run test:browser`. It builds the app and serves `dist` with Vite's
  own preview server, then drives the installed Chrome or Edge through
  `playwright-core` (a dev dependency; no browser download, no React test
  framework). It checks a person's shot, a computer's shot, and a
  match-ending shot each way, counting rounds, turns and win/loss records
  exactly once. It was proven against the pre-fix code, where it fails 5
  checks.
- The Round 0 reload behaviour was verified and reclassified from Cosmetic
  to Minor. Before Ready, a reload loses the draft: in solo it also starts
  a new battlefield; in two-player, Player 2's draft is lost and Player 1's
  orders are kept. Not fixed for v1.0.
- The Home card no longer says "(In development: battlefield sandbox.)".
- `docs/blast-radius-v1.0-release.md` holds the release summary, final
  verification, known issues, how to run the release candidate on the
  Fold and the PC (Wi-Fi, or USB port forwarding for install and offline),
  the proposed tag `blast-radius-v1.0.0` and the Go/No-Go conditions. No tag
  and no release yet.

## `34fd88f` — Blast Radius: gameplay and device verification (Phase 8b)

- **Fixed a reload exploit.** A shot or build was saved only when it
  finished, so reloading (or leaving) while it flew took back the shot, the
  premium round and the turn. A solo player could watch a shot and re-aim.
  Now the match is saved the moment the shot or build starts, and a reload
  replays it to the end, with a result identical to an uninterrupted shot.
  A small `unrecorded` marker (seed + log length) makes sure a solo result
  whose final shot was mid-flight is still counted exactly once. Old saves
  have no marker, so they can't be counted twice. The log format and replay
  are unchanged.
- Verified, not changed:
  - 10 complete browser matches on the production build, played through
    the real UI: levels 1/3/5/7/10, 3 two-player matches, all six maps,
    phone, tablet and desktop sizes;
  - 72 headless matches with invariants checked every turn (gem ledger,
    holding limits, tank positions, save/restore round trip): 0 problems;
  - turn-limit draws and health wins;
  - shop and build refusals, and premium rounds used exactly once;
  - a bunker sealed with Dirt Bombs can still be breached.
- Production performance: 1× never goes over 17 ms per frame. At 6× there
  is one 67 ms frame at a Heavy Mortar's impact (accepted in 8a); input is
  delayed by up to 72 ms there, never lost, and turn handover is unaffected.
- Not done here: physical devices and real screen-reader speech (NVDA isn't
  installed). Both are in `docs/blast-radius-8b-device-checklist.md`, for
  the owner. Full results: `docs/blast-radius-8b-report.md`.

## `d1c4c48` — Blast Radius: release tooling and readiness (Phase 8a)

- The test-on-edit hook now runs only the tests that matter for the edited
  file: the file itself if it's a test, else `vitest related` in the new
  `unit` project. The limit is 90 s, against a measured worst focused run of
  about 18 s; a timeout is reported as a timeout, not a failure. The old
  hook ran the whole suite under a 30 s limit and failed falsely after most
  edits. `npm test` remains the full check; `test:quick` and `test:sim` run
  each half.
- Suite 57 s → 35–38 s, with nothing removed. The AI simulations moved to a
  `sim` project; `aiTactics` (40 s alone, 55 s under contention) is split in
  three; the two wall-clock speed tests take the best of three passes. Five
  runs in a row and runs with all 16 threads busy all passed (932).
- Dev cheats are gone from production: `grantGems`, ground `edit` and
  `loadSeed` compile to no-ops (verified by grepping the bundle), and still
  work in the dev server. Saved matches containing edit/grant entries still
  replay, because old saves and the golden tests need it.
- The shell's "Free play" credit is static on every game (it blinked
  forever, a WCAG 2.2.2 problem). There's no new setting. The Home page's
  own blinking text was left alone, as out of scope.
- The 6× throttle frame spikes from 7d were profiled, not fixed. Production
  has at most one long frame per heavy shot (50–83 ms), 72–83% of it
  `carveBlast`'s ray-traced crater, with GC ≤2 ms. The 7d figures came from
  dev-mode React. Whether to speed up `carveBlast` (with identical results)
  waits on the 8b device test. Full numbers: `docs/blast-radius-8a-report.md`.

## `862ca89` — Blast Radius: accessibility and usability pass (Phase 7f)

- From 621 to 820 px wide (Fold open, portrait tablet), the one-row controls
  didn't fit. The angle group overflowed its column, so the power − covered
  "turn barrel right" (usable area 9×0 px at 690 wide), and the slider fell
  to 0 px and 42 px. Columns are now never narrower than their buttons; in
  that range the weapon button uses its narrow form and the slider goes, as
  on phones (− / + and dragging set power). Battlefield size is identical on
  all 13 viewports.
- Screen readers: gem counts and wind are now spoken (they were in
  `aria-label`s on plain elements, which are ignored). The angle and power
  readouts no longer announce every drag frame (27 per second); the aim is
  said once, 0.7 s after it settles, on your own turn only. Health reads
  "100 health". The weapon button, shop item and P1/P2 view buttons are
  named by their visible words first, so voice control works.
- At match end, focus moves to Rematch instead of falling to the page.
- Contrast: an unavailable weapon's reason (3.6:1) and a destroyed player's
  name (2.7:1) are now at full contrast; unavailable rows are marked with a
  dashed border instead of being dimmed.
- Help lists the Shop's keys.
- Verified: a keyboard-only match from settings to Rematch on three layouts;
  axe-core WCAG 2.2 AA clean in 7 states on 4 viewports; no animation with
  reduced motion; full suite, 7c and 7e checks pass. Remaining issues, with
  severities, are in `docs/blast-radius-7f-accessibility.md`. The main ones:
  no real screen-reader or physical-device run yet (Phase 8b), and the
  shell's endless "Free play" blink.

## `79e145d` — Blast Radius: restrained shot feedback per weapon (Phase 7d)

- Each weapon reads differently without the status line: Mortar orange
  lob and one ring; Heavy Mortar heavier red shell, two rings and thrown
  soil; Spike a short cyan dart with its tunnel glowing; Breacher a violet
  dart and a cutting star; Scatter an amber shell whose split is marked,
  then yellow fragments; Dirt Bomb a clod landing in a soil puff (never a
  blast, since it does no damage).
- Damage numbers name their cause in words ("Direct hit", "Fall"), a ring
  marks the tank hurt, and a destroyed tank flares in its colour with
  "DESTROYED". Gem pickups read "+N P1" underlined in the collector's
  colour; the HUD gem count brightens once on a gain; the result title
  glows in once.
- A shot that hurt nobody says how it ended, once, where it ended:
  "Blocked" (burst within 75% of its reach of a tank, cover took it all),
  "No damage", or "Off the field". The note drops below the burst when a
  tank's name tag is in the way. Decided only from the shot's own events
  in pure `effects.ts`, tested against real shots (including a sweep), so
  it can't claim damage that didn't happen or affect replays.
- Reduced motion: the same marks shown still, then faded; no rings,
  debris or CSS animation. Nothing flashes more than once.
- Measured at 6× CPU throttle (375×812, 568×320; Scatter, Heavy Mortar,
  collapse): median 16.7 ms, p95 16.8 ms, identical to before 7d. The 1–3
  frames per shot over 50 ms happen equally without the effects.
- Not done: a structure outline flash (outside the 7d ruling).

## `80cd0b7` — Blast Radius plan: track the 42px tablet power slider in 7f

- 7e approved. The 768×1024 portrait power slider (42px wide; its − and +
  are 44px) is now an explicit 7f item, so it isn't lost before v1.0.

## `3ea349b` — Blast Radius: bigger battlefield on landscape phones and open Folds (Phase 7e)

- Built before 7d by ruling: field size on constrained screens first.
- **Why the field was small:** it keeps the world's 2:1 shape, so in
  short landscape it was held back by *width*: the shell's side padding
  (~44px a side) plus a 15rem control column. The column was also taller
  than the screen at 568x320 and 882x344, leaving Ready/Fire partly under
  the footer until the page scrolled (now fixed).
- **Phones on their side (≤440px tall):** column 14.5rem (the weapon/Shop
  cell 4.75rem, so "45° ▶" still fits between 44px arrows); the play area
  reaches 14px into the panel's side padding; height counted down to the
  footer; HUD tiles on two lines; the phase strip left out (as it already
  was at 371–440px). At 371–440px the status line moves under the controls
  so the field takes the full height.
- **Open Fold landscape (aspect < 1.3, 441–760px tall):** controls below
  the field instead of beside it; the field gets the height to the footer.
- **End panel** tighter in landscape ≤800px tall, so Rematch is above the
  footer (830x690, and 1024x768 where it was already cut off).
- Battlefield, battle view, before → after (share of the screen):

  | Viewport | Before | After |
  | --- | --- | --- |
  | 568×320 | 230×115 · 14.6% | 266×133 · 19.5% |
  | 640×360 | 302×151 · 19.8% | 338×169 · 24.8% |
  | 812×375 | 392×196 · 25.2% | 510×255 · 42.7% |
  | 882×344 | 342×171 · 19.3% | 379×190 · 23.7% |
  | 830×690 | 540×270 · 25.5% | 648×324 · 36.7% |

  Portrait phones, Fold cover, 690×830, tablets and desktop unchanged.
  The 7e plan's 30% at 568×320 wasn't forced: past this, the column's
  44px controls or the 2:1 shape would have to give.
- Unchanged: physics, aiming sensitivity (the same drag gives 45°/55 →
  43°/84 on all 13 layouts), terrain, weapons, aspect ratio, camera.
  Taps land on the field within 2–6px of where they're made (dev-tool
  crater check) on every layout.
- Known, left for 7f: the power slider is 42px wide on a 768×1024 tablet
  (its − and + buttons are 44px). Minor, accepted for v1.0: an unfired
  weapon choice resets on reload.

## `f7644c4` — Blast Radius: weapon picker and clearer shop (Phase 7c)

- **Weapon picker:** the weapon button opens a sheet of all six weapons.
  Basic ones are marked ∞ / unlimited; premium ones show rounds held,
  holding limit and price, and an empty one stays readable but can't be
  chosen ("None held: buy one in the Shop for N gems."). The button itself
  shows an ∞ or ×N badge.
- **Shop:** the row of item icons became one item button opening the same
  sheet, grouped Structures then Premium rounds — the same order as the
  1–N keys. Each row gives price, purpose (the rules data's blurb),
  holding limit, what you hold, and the match's own reason it can't be
  bought (`campBuyProblem`); each group says what buying/building does to
  the turn, with Round 0 wording.
- Selecting is inspection only: nothing is fired or bought from a sheet,
  no hover tooltips, no per-purchase confirmation. Native modal
  `<dialog>`: focus starts on the selected row, Esc/backdrop closes, focus
  returns to the opener. Row text comes from pure `pickRows.ts` (8 tests).
- No layout gains a row. Field height is identical in Fire and Shop mode
  on all 12 tested sizes (e.g. 375×812 310→310 px, 344×882 341→341,
  568×320 115→115, 1440×900 488→488); at ≤320 px containers the shop's
  three rows are 44 px with Fire mode's 4.8 px gap. The now-dead
  "wide shop" (4+ items) layout was removed.
- Tips (7b follow-up) let field gestures pass through; only ✕ takes taps,
  and the "?" stays reachable in compact landscape.
- Known, unchanged: a weapon chosen but not yet fired isn't in the save
  (saves replay the action log), so a reload shows the default weapon.
  This predates 7c; the save format was left alone.

## `bc5dd8c` — Blast Radius: How to play and first-match tips (Phase 7b)

- How to play: a native `<dialog>` opened with `showModal()`, so focus
  moves in, the page behind is inert, Esc or the backdrop closes it and
  focus returns to the opener. Nine collapsible sections (Winning, Round 0,
  Aiming and firing, Basic weapons, Premium weapons, Gems and mining, Shop
  and fortifications, One player or two, Controls), with Winning open.
  Weapon and shop entries, prices, holding limits, starting gems and the
  turn limit come from the match's own rules (HowToPlay.test.tsx renders
  it and checks them against the data); sections a match's rules don't
  have are left out.
- Opened from a 44 px ? button laid over the field's top-right corner
  (every layout, no height taken) or How to play in the settings. Game
  keys are ignored while it's open; the computer's turn carries on behind it.
- Four first-match tips (Round 0, aiming, gems on your second turn, the
  shop), one at a time, laid over the field's sky. Only while a person is
  deploying or aiming: never during a shot, the computer's turn or the
  2-player cover screen. Each is done once dismissed (✕) or once its
  moment passes (you fired, left the shop, pressed Ready); stored per
  device as `freeplay:blast-radius:tips`. "Show tips again" in the dialog
  clears them. Nothing auto-opens on a first visit.
- Compact landscape (568×320): the field is 230×115, so a tip spans its
  width (covering the ? until dismissed; How to play in the settings still
  works). Everywhere else it leaves the ? clear.
- Measured: 51 browser checks across nine viewports (dialog fits on
  screen and scrolls inside itself, Fire unmoved from 7a, no overflow, no
  console errors; reduced motion drops the dialog animation).
- Known: the test-on-edit hook stops the suite at 30 s, but the full suite
  takes ~55 s, so it reports a failure on every source edit. Not changed
  here.

## `63cf20d` — Blast Radius: game-state clarity and solo wording (Phase 7a)

- Solo matches speak of "You" and "the computer": HUD ("Computer (Level 5
  · Veteran)", "CPU" when narrow), field labels, look buttons, status
  line ("Your turn.", "You fire the Mortar.", "Your tank destroyed!"),
  the round-0 reveal and the end text. One `Voice` in logic.ts (`voiceOf`,
  `says`) carries the wording; two-player text is unchanged, checked
  string by string.
- Solo end screen: Victory / Defeat / Draw with the computer's level,
  your shots and both tanks' health. Two players keep "Player 2 wins".
- Phase strip above the controls: Round 0 · Your turn · Computer is
  thinking · Shot in flight, with turns left; player colour as an edge,
  never colour alone. Hidden at match end (the result panel says it) and
  on ~375 px-tall landscape phones, where it pushed Fire under the footer
  (the HUD marker, Fire label and status still carry the state); the
  320 px-tall compact layout drops only the turns-left part.
- Not your turn: controls dim and Fire reads "Computer's turn" /
  "Firing…", wrapping inside Fire's width rather than widening the row.
- Narrow HUD: the turn marker is a ▶ icon ("turn" kept for screen
  readers), so "CPU · turn" no longer truncates at 320 px.
- Cost measured: the strip takes 23 px of field height in portrait
  (375×812: 383 → 360 px). Fire stays on screen at all nine viewports, no
  overflow, no console errors.

## `b167391` — Blast Radius: v1.0 plan for Phases 7 and 8

- `docs/blast-radius-v1-plan.md`: the approved scope for the last two
  phases before v1.0. Phase 7 is presentation, clarity and UX, in six
  increments: solo wording and game state, How to play and tips,
  weapon/shop clarity, feedback, mobile layout, accessibility. Phase 8 is
  release verification: a repeatable test suite, a human-style
  play-through checklist, an exploit sweep and a readiness report.
- It records the baseline: 9 viewports, no overflow or errors.
- Main gaps:
  - no in-game explanation;
  - hover-only weapon and shop descriptions;
  - "Player 2" wording in solo play;
  - a 230×115 battlefield at 568×320.
- First test-timeout profile: 35 tests over 2.5 s under parallel load
  against Vitest's default 5 s timeout. No assertion failures found.
- No gameplay additions. Deferred features are listed. No v1.0 tag
  until the readiness report is approved.

## `db65e56` — Blast Radius: difficulty curve (Phase 6f)

- `profile(level)` hand noise (angle and power) now eases off as
  `weak ** 1.2`, not 6a's `weak ** 1.5`. The steeper curve left levels 9
  and 10 almost the same player: L10 v L9 won 49% on two different
  72-match seed sets. With 1.2 it wins 58%.
- `ai-report.test.ts` "Phase 6f report" plays 72 matches per row (6 maps
  × 6 seeds × both seats):
  - Each level against the one below: 54, 64, 60, 44, 57, 53, 65, 58,
    58% (L2…L10).
  - Each level against two below: 57–76%.
  - L10 v L1: 99%. L5 v L1: 81%.
  - No self-kills beyond 1 in 2,800 turns, no fallback shots at any
    level, and self-damage ≤ 0.1 a turn.
  - L10 isn't unbeatable: the Turtle wins 44 of 72 against it.
- Not met: the plan's "each level beats the one below ≥ 55%".
  - Adjacent levels differ little, and these short matches (5–9 turns,
    seat-dominated) swing about 8% on any small change. L5 v L4 moved
    from 44% to 53% when only the number of places L5 compares at
    deployment changed.
  - The curve shows two levels apart, where every pair wins 57% or more.
    Tuning each adjacent pair to 55% would be fitting noise.
- New `aiCurve.test.ts` checks the ends on every map from both seats:
  - L10 beats L1 at least 11 times out of 12.
  - L1 always fires a planned shot the match accepts, and never
    destroys itself.
- Test upkeep from the new hand curve and 6e's deployments:
  - The reliability test now needs Spike below Mortar in 4 of 6 seeds,
    not 5.
  - The sealed-in test now only requires that the first shot gets
    nothing through.
  - The six-match computer-against-computer test gets a 60 s timeout.
- Under heavy machine load, parallel runs of the full suite still time
  out a few 5 s tests across games. Each passes on its own.

## `e350d89` — Blast Radius: computer round 0 deployment (Phase 6e)

- New `deployAi.ts`. The computer chooses where to set up and what, if
  anything, to spend its 8 starting gems on. It works from its
  Observation only, on a copy of the untouched field, and its orders go
  through the match's own `applyOrders` check, as a person's draft does.
- It can't see the enemy's setup, so it guesses three spots across the
  enemy's territory. A place scores its own best shot at those spots
  minus the enemy's best shot back (exact aim, no wind: it measures the
  ground, not luck).
- On the best place it tries kits:
  - Keep the gems, one structure, one premium round, or a structure and
    a round.
  - A structure is worth the reply it keeps off over `BUILD_TURNS`, as in
    battle.
  - A round is worth its best shot beyond a basic shell's.
  - Every gem spent costs what a kept gem is worth (`gemWorth`), so it
    keeps the gems unless something measurably pays.
- New profile fields: `deploySpots` 0,0,3,3,4,4,5,5,6,6 by level, and
  `deployKits` from L4. Levels 1–2 still set up where they stand.
  `profile6a` and the baselines are unchanged.
- The page plans it in slices (`runSliced`, now shared with
  `planTurnSliced`), so it can be abandoned like a turn.
- The search is 60% of the battle probe budget, with kits only on the
  best place. The full budget took over 5 s at L10 under 6× CPU
  throttling and hit the time guard. The trimmed search's worst is
  3.6 s, never cut short, with no frame over 50 ms.
- Against the simple deployment at the same battle level (6 maps × 3
  seeds × both seats):
  - L5: 18–18, health margin +136.
  - L10: 25–11, health margin +555.
  - The full budget scored 20–16 at L5. That was given up for phone
    speed.
- Kits at L10: keep 14, Heavy Mortar 8, earthwork 4, earthwork+Heavy
  Mortar 3, wall+Heavy Mortar 4, wall 2, bunker 1. `deployAi.test.ts`
  checks:
  - Every map and seat gives valid orders.
  - Levels 1–2 are unchanged.
  - No kit is chosen in more than 60% of L5+L10 setups, and it keeps
    its gems in some.
  - Plans are deterministic, and sliced plans match blocking ones.
- One 6d test now expects a premium round to open a sealed enemy, not a
  battle purchase: from 6e that round is often bought in round 0.

## `9e2b40c` — Blast Radius: computer player economy (Phase 6d)

- Each turn the computer can now attack, fire a premium round it holds,
  buy a round and fire it, fire at a visible gem deposit (mining), or
  build a fortification, and it saves its gems if nothing is worth more.
  Every option goes on one damage scale. A gem is worth 1.5 damage points,
  scaled by the turns left and halved at 16+ held. A bought round's price
  is charged the same way, and a structure counts as the enemy's best
  reply prevented, over 1.5 turns, minus its price. Using a mechanic
  earns no bonus.
- Still `profile(level)`, with no separate economic AI. Mining targets
  run 0,0,1,1,2,2,3,3,4,4 by level, buying starts at L3, and build
  options run 0,0,0,0,1,1,2,2,3,3. The computer plans from its
  Observation only, through the same buy/build/fire validators as a
  person. Planning is deterministic, sliced and cancellable, as before.
- Mining shots are gated by the weapon's crater, not a 6-pixel miss,
  because deposits are buried: with the old gate the computer never
  mined. The haul is measured by playing the shot out.
- A round is bought only for cover a basic shell can't get through, or
  for a kill no basic shot makes. At L5, buying to break the thin crust
  over a hollow cost 37 net over two turns against the Brawler. With the
  rule, the four tactical positions sum to 190 net, against 157 for 6a.
- Measured, not forced: in the "low health, bunkered enemy" position the
  computer weighs building and declines. The enemy's exact-aim reply
  still kills through the bunker's port at 30 health, and at full
  health a bunker takes only 1–7 off it. `aiEconomy.ts` holds nine
  controlled positions, and `aiEconomy.test.ts` asserts what each level
  does in them.
- Whole matches (6 maps × 2 seeds × both seats, `ai-report.test.ts`,
  "Phase 6d report"):
  - Against the same level with no economy: 12-12 at every level. Seat
    decides these short matches (L10 ends in about 4 turns).
  - Against the Turtle: rounds bought on 6–18% of turns (L4–L10).
  - Bunkers built on 1–3% of turns at L6+.
  - Mining almost never happens: deposits are rarely visible in matches
    that short.
  - L10 plans in 96 ms on average on desktop (124 ms at most).
- Phone, 6× CPU throttling, sliced planning:
  - Worst turn: 707 ms wall (L10, "cover" position).
  - No frame over 50 ms (worst 34.7 ms).
  - The sliced plan matched the blocking plan in every run.

## `09b5ca0` — Blast Radius: solo mode against the computer (Phase 6c)

- New-match settings gain "1 player / 2 players" and, in 1-player mode, a
  1–10 computer skill slider named in five bands like Pool's (Recruit,
  Gunner, Veteran, Ace, Warlord). The computer plays Player 2; the HUD
  marks it "P2 · CPU". The slider is the level for the next match; the
  current match keeps the level it started with (shown as "This match: …
  level 5. Level 9 from the next match.").
- The computer's turn is a new phase, "think": everything a person can
  press checks for "aim", so nothing acts while it plans. It plans with
  `planTurnSliced` (seeded from the match seed and turn number, so a
  reload replans the same turn), waits at least `COMPUTER_DELAY_MS`, then
  buys (a message each), turns its barrel and fires through the same shot
  and pause steps as a person. Round 0 needs no cover screen: Player 1
  deploys, then the computer deploys straight away with the simple 6a
  deployment, then both are revealed.
- Leaving, starting a new match or switching players mid-plan abandons it:
  `planTurnSliced` takes an `aborted` check between slices and rejects
  with `PlanAborted`, and every later step checks the same flag. Checked
  in a real browser: nothing from the old plan reaches the new match.
- Saves: an optional `opponent: { player: 1, level }`, written only for
  solo matches, so 2-player saves and the golden fixtures keep their exact
  shape; replay never reads it. A shot is saved only once it has landed,
  so a reload during the computer's shot replays that turn rather than
  doubling it. Per-level records (`versus.ts`) are written when the save
  gets its result, not when the end screen appears, so a reload in the
  pause after the winning shot neither loses nor repeats the result.
- Measured on a 375 px phone at 6× CPU throttle, level 10: about 1.1 s of
  thinking, longest frame 35 ms, none over 50 ms. Checked at 320, 375,
  768, 1440 and landscape 568×320, 640×360 and 812×375.

## `610f86b` — Blast Radius: computer player tactics (Phase 6b)

- Hybrid planner: every turn starts with 6a's direct attack (same search,
  same simulated-shot budget). It thinks tactically only when something
  public calls for it: cover ≥ 15 on the protection measure (open maps
  never exceeded 12, a bunker is about 40), a best direct shot that would
  do < 20 as aimed, a thin crust over a hollow worth ≥ 10 fall damage, or
  a held round that cuts hard ground with cover to cut. In open positions
  6b makes exactly 6a's decisions at 6a's cost.
- Tactics: besides the tank it aims at cover faces round it and the ground
  beside it (tactics.ts), and looks a turn ahead (its next shot; at L7+
  whether the enemy's reply could kill it). Cutting cover earns nothing by
  itself, and anything but the best direct shot must beat it by
  TACTIC_MARGIN (8). Both were added after measuring: rewarding cover cut
  and weighing the estimated reply made it choose worse shots on luckier
  estimates (a reply guessed at 34 after one shot and 0 after another was
  about 40 after both).
- Scoring by expected outcome: damage capped at the enemy's health, a kill
  chance from shaken aims (with cover counted only when the enemy is
  covered: counting it in the open cost L5 a quarter of its damage), and
  each premium round's price. L5 spends Heavy Mortars when they buy kills
  (29 → 35 kills of 48 on a 30-health enemy, 17 rounds); L10 keeps them.
- The hand's shake and the loose pick use their own seeded streams, so two
  planners choosing the same aim fire the identical shot: comparisons are
  paired. Brawler and Turtle have no shake and are unchanged.
- Measured (24 paired positions, net over two turns with a perfect-aim
  enemy replying): better on the bunker at L5 (−6.0 v −11.7), the rock
  shell at L10 (23.5 v 20.5) and the Breacher shell (38.2 v 36.2);
  slightly worse on four (rock shell L5, bunker L10, thin crust L10,
  keeping premium L10, each by 1–2 per position; none with a steady
  hand). Whole matches: v Turtle L10 4–32 (6a 3–33), v Brawler unchanged,
  head to head 20–16. Losses to the baselines are the aim race: steady
  hands go 20–16 against both.
- Performance (browser, phone size, 6× CPU): longest planning slice 22.7
  ms (was 39.5; floor is one blast-collapse physics step), no frame over
  50 ms, tactical positions 1.6–1.9× 6a's time (0.6–0.7 s at L10). No Web
  Worker. Finer yields only; plans are unchanged by slicing.
- aiScenarios.ts: controlled positions judged by firing for real, two quiet
  turns, and an exchange with the enemy replying. aiTactics.test.ts: 12
  paired tests v 6a at L5 and L10. The report (ai-report.test.ts) has the
  full comparison.
- Deferred: Dirt Bomb plug/re-cover tactics. No physics, damage, economy,
  rules, save format or golden replay changed.

## `139fb18` — Blast Radius: computer player foundations (Phase 6a)

- The computer player's base: it finds and makes sensible attacks. No
  solo mode yet (6c). Only new files: no rules id, physics, save format
  or golden replay changed.
- Information boundary: the planner only ever receives an Observation
  (observe.ts), what a person at the screen sees. The seed, the log,
  buried gems, future winds and the other side's round 0 orders are left
  out, so cloning or simulating can't recover them. Tested: two matches
  alike in everything visible but with another seed (so other winds to
  come) and moved, revalued and extra buried gems give identical
  observations and plans at levels 1, 5 and 10; a whole match plays the
  same moves whatever is buried; a source check bans the planner from
  importing the match, the map generator, the gem placer or the wind.
- Aiming: ballistics.ts flies test shells with the game's own flightStep
  (flight only, 10-60x cheaper than a whole shot) over a fixed budget of
  tries. In calm air it lands within 3 cells of an open target in >=95%
  of positions. ai.ts plays the best aims out in full on a copy of the
  visible field and scores the damage it can count on: a shaky hand
  discounts a small blast (Spike) more than a big one (Mortar). Without
  that, levels 3-5 hit less often than level 1.
- Levels 1-10 as in Pool (profile(level)): in 6a they differ in search
  budget, weapons considered, wind reading (misread up to 45% at level 1,
  learnt over its own shots) and aim steadiness (level 10 keeps a small
  floor). Against a target that never fires back: level 1 hits 39%
  (9.7 damage a shot), level 4 65%, level 7 84%, level 10 90% (26.9).
- Never stalls: a plan is a person's moves carried out through the
  match's own functions; a refused weapon falls back to the first basic
  weapon, which can always be fired. 402 computer matches (all six maps,
  both seats, rules 1, 3, 5 and 9): none unfinished, no refused moves, no
  fallback shots, every save replayed to the same end. Level 10 beat
  level 1 35-1, but lost 9-27 to a bunkered Turtle (tactics are 6b).
- Deterministic and phone-friendly: work is counted in tries and whole
  shots, never time. planTurnSliced runs the same plan in ~6 ms slices,
  yielding with a message (0 ms timeouts were held back to 4 ms each and
  nearly doubled the wall time). Chromium at phone size, 6x CPU throttle:
  level 10 plans take 280-402 ms and no frame exceeded 16.9 ms (the same
  plan unsliced froze one 333 ms frame), so no Worker is needed.
- baselines.ts keeps fixed opponents for comparing later phases:
  Brawler (perfect Mortar, attack only), Turtle (bunker or wall in round
  0), Random and Idle. ai-report.test.ts reproduces the measurements on
  demand (VITE_AI_REPORT=1).

## `c14bf41` — Blast Radius: the Dirt Bomb

- Phase 5f-3. Rules 9 (now current) add the Dirt Bomb, a terrain tool
  rather than an explosive: 2 gems, held two at a time, speed 650, wind
  x1, no damage and no crater. Where it lands it raises a soil mound
  (radius 26, height 16, columns starting at the impact row). Soil only
  fills air: it never enters a tank's box (2 px pad) or turret disc, never
  overwrites rock or wall, and shards it covers stay collectible, so it
  can't make invalid terrain, duplicate gems or trap a tank. Rules 1-8 and
  their golden replays are unchanged; rules 9 gets its own.
- Measured as cover: one mound in front is a weaker earthwork than a wall
  (Mortar damage 26.2 -> 24.4 on flats, 22.2 -> 18.3 rolling; a wall cuts
  threatening damage 35-50%). Two mounds approach a wall but block some
  of the owner's own shots; a mid-field mound does nothing. Burying
  shards denies nothing (16 of 40 gems collected either way).
- Measured as offence and its limit: plugging an enemy bunker's port
  chokes their Mortar (7 of 79 damage gets out, 17 self-damage). Plugging
  your own port twice (12 gems) shrugs off four Mortars but four Spikes
  kill it as fast as an open bunker (60/20/0), and Breacher or Heavy
  Mortar then Mortars also work, so it is not cheap invulnerability.
- Layout: the shop row scrolls sideways where six items don't fit and the
  chosen item scrolls into view; the round 0 cover card is compact on
  short screens, fixing a 5e bug where the deploy button sat behind the
  footer.

## `7c545f9` — Blast Radius: the Breacher

- Phase 5f-2. Rules 8 (now current) add the Breacher to the armory: 4
  gems, held two at a time (provisional). Crater 26, blast radius 20,
  damage 12, direct 12, speed 760, wind x0.8, and pierce 1: it cuts rock
  and reinforced ground exactly as it cuts soil, without boring. Its job
  is opening hardened defences and rock-set deposits for other weapons;
  the free Spike stays the precise penetrator, the Heavy Mortar the
  excavator.
- Measured (calm air, every aim that reaches the target): a rock vein
  92% collected in 2 shots, 100% in 3 (Heavy Mortar 50%, Mortar 21%,
  Spike 0% after 2); the geode 86% on the first shot. It nets 1.43 gems
  per shot against the Mortar's 1.57, so it doesn't pay for itself on
  ordinary ground. One shot at a bunker leaves 39% standing (Spike 59%,
  Heavy Mortar 67%, Mortar 87%). A Breacher then two Mortars does 60 to
  the tank inside, three Mortars 11; three Spikes do 77, the same as a
  Breacher then Spikes (76), so it opens a lane for a big blast rather
  than replacing the Spike.
- Walls, measured as protection rather than material removed: an intact
  wall cuts the damage of threatening shots by about 35-50% and halves the
  shots doing 20 or more. A hit near its base often deletes it, because
  the 6-cell slab is cut through and the rest crumbles: about half of the
  Mortar and Spike hits that touch it remove 80% or more, the Heavy Mortar
  and Breacher about 85%. Left as is for the balance pass.
- Saves: a Breacher bought or fired under rules 7, a round fired that was
  never bought, or a third one held is rejected. Rules 1-7 and their
  golden fixtures are unchanged; rules 8 has its own.
- Layout: five shop items pack into one row, each still 44px wide. The
  status line moves under the field on short landscape screens and gets
  its room from tighter spacing on 320x568, so it is never behind the
  footer; the field doesn't shrink. The held-round badge sits inside the
  item's corner rather than over its curve, landscape layouts fill the
  screen so the new-match picker no longer shows as a sliver, the HUD
  shows rounds as icon and count, and "Breacher" fits the weapon button.
- Performance: Breacher shots run at a 16.7 ms median frame at 1x, 4x and
  6x CPU throttling on 375x812, 320x568 and 568x320, with a worst frame of
  50 ms and no long tasks, no heavier than a Mortar.

## `4fe7a4e` — Blast Radius: premium ammunition and the Heavy Mortar

- Phase 5f-1. Rules 7 (now current) add premium ammunition (`armory.ts`):
  limited rounds of weapons the basic three can't match, sold in the same
  shop as fortifications, in round 0 (privately, like everything else
  drafted there) or between shots (costs gems, never the turn). A player
  holds at most 2 of each; once revealed, everyone's rounds show beside
  their gems. The basic weapons stay unlimited, and a premium weapon's
  direct damage is capped at the Mortar's (tested): it earns its price
  through the ground, not by hitting harder.
- The first is the Heavy Mortar (3 gems, provisional): speed 520 (about
  900 cells' range on the flat, Mortar 1240), wind x1.4, a 60 crater, blast
  radius 50, damage 20, direct 30. Firing a round uses it up; with the last
  gone the weapon goes back to the Mortar, so a chosen weapon can always be
  fired.
- Measured against the free Mortar, aiming perfectly in calm air: per shot
  it digs out about twice the gems (3.6 vs 1.7 averaged over every aim;
  11.9 vs 9.4 at the best aim) but after its 3 gems it nets slightly less
  on ordinary ground. It pays where a Mortar struggles: a rock vein (all
  of it in 3 shots vs half), the contested geode (87% in one shot vs 50%),
  a pocket in one shot (87% vs 72%), rocky ground (3.1x the cells removed,
  2.5x the rock), and fortifications: a bunker is down to 1% after 3 shots
  at it (Mortar 49%) with 80 damage to the tank inside (Mortar 32), and
  its wide blast reaches a tank behind a wall (26 damage over 3 shots vs
  1). Shorter range means it reaches fewer targets on the far side. Price
  and damage are left for the balance pass.
- Saves: a rules 7 history that couldn't have happened (a purchase not
  allowed, a round fired that was never bought or was the other player's,
  a build with nothing bought, anything after the match ended) is rejected
  with an `InvalidSaveError` and the game starts afresh, rather than
  restoring part-way. Rules 1-6 replay exactly as before (an impossible
  entry is skipped or ends the replay); their golden fixtures are
  unchanged and rules 7 has its own.
- Layout: on 320px phones and short landscape screens (568x320, 640x360)
  the controls take a third row, so no value or label sits under its 44px
  arrows any more (up to 17px did, in both Fire and Shop modes; this
  predated the phase) and Fire/Buy get a full-width row; the field doesn't
  shrink. Four shop items get their own row in landscape up to 760px tall.
  The weapon name wraps rather than being cut ("HEAVY M..."), and the round
  count is a corner badge.
- Performance: a Heavy Mortar shot simulates in 3.4 ms (Mortar 0.7 ms),
  28 ms at 6x CPU throttling, but in the game, measured frame by frame at
  phone sizes, no frame is over 17 ms at 1x or 4x CPU, and the worst at 6x
  is about 50 ms for both weapons alike. No optimisation was needed.

## `51ce124` — Blast Radius: round 0, hidden deployment with starting gems

- Phase 5e. Rules 6 (now current) opens every match with round 0. Each
  player starts with 8 gems (provisional; a match can set its own, saved
  with it for a future Custom Duel) and, in private, sets up anywhere in
  their own territory (the outer 40% of their side; the two never
  overlap), buys and builds. Player 1 deploys behind a cover screen, then
  Player 2 on the untouched field; both are revealed together ("Revealed.
  P1: a bunker. P2: a wall.") and the battle starts. Nothing of Player 1's
  draft is in the match while Player 2 decides (tested, and checked in the
  browser including a reload mid-deployment); the only trace is the save in
  localStorage, readable with devtools on a shared device.
- A deployment is one log entry per player: where the tank goes, then buys
  and builds in order (`deploy.ts`, on a small "camp" so the same code
  checks a draft on a private copy, applies the final orders, and can serve
  a computer opponent later). Drafts that build nothing share the ground
  instead of copying it. Saves replay exactly, mid-deployment too; rules
  1-5 golden fixtures are unchanged and rules 6 has its own.
- Emplacements must be inside the territory, on something solid and no
  steeper than 0.35 rad. The tank can be moved after building: walls and
  earthworks stay where they were put and every order is re-checked at each
  step; if they no longer hold, the tank goes on to the next column where
  they do (so it can be set up past its own wall, never into it). A bunker
  is built round the tank, so it holds it in place until undone (a bunker
  order must be at the tank's column, so a save can't move it). Undo
  removes the last buy or build. Keys: arrows, B, 1-3, Space, Enter (Ready),
  Z (undo).
- Investigated before committing (simulations against the attacking bot,
  12 maps, both sides, three aim-noise seeds shared by every pairing):
  against an opponent who bought nothing, an earthwork won 40-32, a wall
  43-29 and a bunker 60-12 (none v none: 21-15, the first-shot edge). The
  earlier "earthwork wins as often as a bunker" (19-5 v 19-4) came from aim
  noise that differed between pairings and from two wins where the ground
  refused the earthwork. Measured directly with an exhaustive aim search on
  the same positions, the best expected damage against each structure is
  95% (earthwork), 87% (wall) and 60% (bunker) of an open tank's, and the
  window of aims dealing 20+ shrinks to 78%, 61% and 22% (no Scatter aim
  does 20 to a bunkered tank). The bot finds 83-89% of the best shot
  whatever is built, so the ranking is the game's, not the bot's. No
  structure gets in the way of its owner's reply. No rebalancing: these are
  a baseline until premium weapons and an economic AI exist.
- No match can stall: a shot is never refused and rules 5+ end at turn 60
  (tested with a player who only ever fires uselessly). Against the cliffs
  seed 7 bunker the bot's search can still come back empty; the simulation
  harness now widens it and then lobs a Mortar at the enemy, and those
  matches conclude.
- For Phase 6 (the computer opponent): its shot search prefilters by where
  a flight first comes down (within 90 cells of the target) and fully
  simulates only the 20 nearest, so it misses Spike bores, fragment paths
  and shots through a bunker's port, and on some ground finds nothing at
  all; it needs a no-shot fallback and a wider search near fortifications.
  It also deploys at its spawn without searching for a spot where a bunker
  fits (refused at the spawn on badlands about half the time).
- Measured: drafting a bunker costs 2.2 ms median (9 ms worst) at 6x CPU
  throttle; moving the tank or a build spot paints in the next frame; the
  reveal takes 141 ms at 6x. Checked at 375x812, 320x568, 812x375, 568x320,
  1024x768 and 1440x900: no overflow or overlap, 44px targets, no console
  errors. The reveal text was cut to fit two lines at 320 px, and the
  fortification spot readout shrinks on short landscape (it overlapped its
  arrows at 568x320, in the battle shop too).

## `f137e6c` — Blast Radius: the shop, fortifications and ground that crumbles unsupported

- Phase 5d. Rules 5 (now current) adds a shop: Earthwork (soil bank, 2
  gems), Wall (reinforced slab, 4) and Bunker (reinforced arch over the
  tank with a 28-58 degree firing port towards the enemy and a reinforced
  floor, 8). Hold limits 2/2/1. Buying never uses the turn; building is
  the turn's action, like firing, so no building and firing together.
  Prices are provisional, set from measured mining: 4.65 gems a mining
  turn on average (median 6), so one mining turn affords a wall 79% of
  the time and two turns a bunker 54% (at the first-tried 14, 6%).
- Fortifications are ordinary ground once built: blasts cut them by
  material resistance, they shield by material cover, nothing is
  invulnerable. Placement is one column within 90 of the builder's tank,
  on ground no more uneven than each structure allows, never burying a
  tank; refusals say why and still preview where it would go. Walls and
  earthworks start at the nearest legal spot between the tanks
  (earthwork on badlands: 40 to 78 of 80 spawns buildable).
- Ground cut off from the field's floor crumbles (4-connected; pieces
  over 12000 cells count as wedged). Gems in crumbled ground are lost to
  both players, never collected by the shooter. Rules 5 fields are
  settled when generated (the cliffs generator left a floating slab on 4
  of 40 seeds); rules 1-4 generation is untouched.
- Protection with +/-3 aim, first shot expected damage: open 9.7-19.5,
  bunker 4.1-6.6 (8-16+ shots to destroy against 5-11). Earthwork stops
  Spikes (2.5) but a Mortar digs it out; a wall stops Spike and Scatter
  but can be undermined. A bunker falls to three exact Spikes through its
  port, or to three Mortars dug under its floor (both in tests).
- Every match now ends: after 60 turns the healthier tank wins, equal is
  a draw; the status line counts the last 6 turns down. The economy bots
  once stalled on cliffs 7, but that bunker was beatable (two Spikes and
  a Mortar through the port); the bots' shot search discards bores and
  fragment paths, an AI limitation for Phase 6.
- With accurate aim (matches of 5-10 turns) a mining or building turn
  rarely pays; with +/-3 aim it sometimes does (miner 3 of 12, wall
  builder 4 of 12 against a pure attacker). That's intended: terrain,
  accuracy and resources decide whether to dig in. Every simulated match
  reconciled purse + spent = collected + granted.

## `a3f4557` — Blast Radius: gem deposits, discovery and extraction

- Phase 5c. Rules 4 (now current) places finite gem deposits from the
  seed, on their own random stream: per side two shard fields (5 x 1, two
  showing from the start), a buried pocket (5 x 2) and a vein (4 x 3) in
  a near-vertical rock spine reaching the surface, plus a contested
  geode in the middle (4 x 3, top gem showing). 76 value on every map;
  the right side mirrors the left, so value and what shows at the start
  are equal on every preset. Gems only ever turn soil into rock; the
  ground's shape and the spawns are unchanged.
- Discovery is separate from extraction: a gem shows once open air comes
  within 5 cells, to both players, and stays shown. Whoever's blast
  removes its cell collects it, once (Scatter fragments can't pay
  twice); rebuilding ground never brings a gem back; dev-tool edits
  destroy gems for nobody. Hidden gems are never drawn, on the field or
  the minimap (pixel-checked), and no UI text mentions them.
- Mining comes from the weapons' geometry, no bonuses. Yields (best
  first shot / with +/-2 aim error / after 3 shots): Mortar leads pockets
  (8.4/5.7/10.4) and the geode (8.0/4.4/12.7) and is the most forgiving;
  Spike empties veins fastest (11.8 of 12 in 3 shots); Scatter leads
  shard fields (3.9/2.5/6.3). Best single shot about 12. Attacking
  collects 0.1-0.5 gems a turn by accident; a mining shot at visible
  gems is worth 3.0-7.5 expected. Flagged for the economy: Mortar is the
  default miner on ~70% of turns, rock spines hint at veins, and precise
  matches still last 5-8 turns.
- Accounting: purses per player; generated = collected + lost +
  remaining after every shot (tested over random matches); saves replay
  to the same gems and purses; golden fixtures for rules 1-3 unchanged,
  two new rules 4 fixtures. Placement keeps pockets and veins apart and
  anchors on whole cells (tests pin the two maps that once broke this).
- HUD gem counts per player, a mining line in the shot result, and a
  "+total" pop per cluster of collected gems. Rules 1-3 show no gem UI.
  Cost at CPU /6: +3-5 ms per new match, +15 ms per 12-shot restore,
  0.2 ms per shot; frame times unchanged.

## `43a7bcd` — Blast Radius: Mortar, Spike and Scatter, an evolving wind and rock outcrops

- Phase 5b. Rules 3 gives each player three unlimited weapons, told
  apart by speed, flight time, wind response and impact, never by
  exemptions from gravity. Mortar: slow, high, drifts most, big soil
  crater (2,070 cells, 36 deep). Spike: fast and flat, 0.6x drift, bores
  in before bursting (measured on the ground as it was; the tunnel is cut
  afterwards), so it digs deepest in rock (16) and armour (11), passes
  thin walls and is the one answer to a reinforced bunker; a near miss
  deals nothing. Scatter: splits at the top of its arc into five
  fragments fanned across its path (a fixed rule, no targeting); a hit
  before the apex bursts as one fragment; every fragment and fall
  resolves before the turn ends.
- 3-4 hits destroy an open tank with any weapon; no basic shot can deal
  more than 60. Harness tournaments over six maps: precise players
  (+/-1) pick Mortar 18, Spike 10, Scatter 10 and finish in 5-8 turns
  (flagged for the economy work); at +/-5 it's 50/27/32 over 13-22 turns.
- Wind walks 0-2 points a turn from a light start, leaning back to calm,
  from the seed. At 600 cells and wind 10 a 45-degree shot drifts 115
  (Mortar), 61 (Spike), 111 (Scatter's middle fragment).
- Rock resistance values are unchanged; mirrored outcrop pairs near the
  surface (own random stream, clear of spawns, shape unchanged) put rock
  within 10 cells of the surface in 9-29% of columns, from 0-1% on the
  gentler presets.
- Cost at 6x CPU: a whole Scatter shot 7.3 ms of simulation, worst step
  3.4 ms, 60 fps in the real game throughout; 12-shot restore 165 ms.
  Weapon button (W, 1-3) fits every layout down to 320px; on narrow
  cells the icon stacks above the name.

## `76ca33b` — Blast Radius: terrain materials, blast resistance, cover and versioned rules

- Phase 5a of the tactical redesign. Each terrain cell is now a material:
  air, soil (the old dirt id, unchanged), rock and reinforced ground.
- Craters are cut by path cost: a cell goes if the blast can reach it
  within its crater radius, counting distance plus each hard cell's extra
  resistance along the way. Soil adds nothing, so a blast in soil is
  exactly the old round crater (tested cell for cell); one standard shell
  removes 1,432 soil cells but 120 of rock and 32 of reinforced, and a
  boulder spares the soil behind it.
- Blast damage counts the material between blast and tank as extra
  distance (cover: soil 1, rock 3, reinforced 6 per cell). It is measured
  on the ground as it stood before the blast, then the crater is cut; all
  cells to remove are found before any is removed, so visiting order can't
  matter; a later blast sees the ground the earlier one left. Shell into a
  6-cell wall with a tank behind: none 27, soil 21, rock 11, reinforced 0.
- New maps get rock (veins, boulders, a rocky floor; rockier mountains
  and cliffs, near-soil flats) from its own random stream after the shape
  and spawns are fixed, with the same soil margin round both spawns.
  Materials differ in brightness and coarse texture, not hue alone.
- Rules are versioned (`rules.ts`): classic (id 1) and rules 2. Version 1
  saves keep playing, and saving, on the classic rules; new matches save
  as version 2 with their rules id. `golden.test.ts` replays fixtures of
  each (classic ones recorded before any code changed) and fails if
  history moves; tuning means a new rules id, never editing an old one.
- Measured at 6x CPU throttling: worst-case blast in mixed hard ground
  2.6 ms (radius 30), a match start with rock 82 ms, a 30-shot save
  restored in 171 ms. Dev builds gain rock and steel brushes.

## `3260c97` — Blast Radius: responsive layouts, drag aiming and last-shot feedback

- Phase 4 of Blast Radius. The play area (players, field, controls,
  status) is sized to the screen so nothing scrolls mid-game: upright
  phones get a field that fills the spare height (375×812: 220px tall →
  354px); landscape screens up to 760px tall put the controls in a
  column beside the field (812×375: 200×100 → 481×241); under 370px tall
  the status moves under the field so it's never behind the footer.
  The 760px switch sits where both layouts give about the same field,
  so the field never jumps smaller as a window grows (checked by a
  size sweep over 11 widths × 300–920px heights).
- Aiming: dragging anywhere on the field moves the aim guide's end —
  along the barrel for power, across it to turn, at ≥2px per degree
  however short the guide (`aiming.ts`). Relative, so taps and camera
  moves never change the shot; a second finger is ignored. Buttons
  (one step per tap, ~12/s held) and keys still give exact control.
- Feedback without a trajectory preview: on each turn, a faint copy of
  the player's previous guide, a marker where it came down (chevrons if
  it left the field, also on the minimap) and "Last shot: 45° right,
  power 55" in the status. Rebuilt by replaying the log, so the save
  format is unchanged and Phase 3 saves load.
- Shared shell: on landscape screens the marquee, deck and padding ease
  from slim at 380px tall to the usual sizes at 660px (formerly ~250px
  of a 375px-tall phone went to chrome; now ~130px). A one-height switch
  was tried first and made every game's space shrink as a window grew
  past it. Portrait, desktop and anything 660px+ tall are unchanged.

## `40d4b28` — Add Blast Radius (playable two-player artillery, standard shell)

- Turn-based artillery for two players on one device, built in phases;
  this is Phase 3 (a complete match with the standard shell). Still
  marked "in development" on its home card and has no icon yet.
- Battlefield: a 1200×600 grid of dirt cells generated from a seed
  (mulberry32) in six presets — rolling, flats, mountains, valley,
  cliffs (terraces with undercuts), badlands. Spawns sit on levelled
  pads in mirrored zones; a map whose spawns differ by more than 30% of
  the height is regenerated from a derived seed. Craters and tunnels
  keep their shape — no automatic slumping.
- Physics is fixed-step (1/120 s) and deterministic: `advance` turns any
  frame time into whole steps, so outcomes don't depend on frame rate
  (tested at 30/60/144 fps and jittered frames, and in a browser at a
  6× slowed CPU). The same `runShot` drives play, tests, saved-match
  replay and, later, the computer opponent. A turn only passes once the
  shell, crater, falls and damage have all finished.
- Tanks tilt and fall but never slide. Their hit box is the drawn shape
  exactly (true scale, no enlarged phone sprites). Standard shell: 60 on
  a direct hit, up to 45 from the blast with linear falloff. Falls are
  free up to 8 cells, then 0.6 per cell (capped at 50) — originally 24
  cells, but measurement showed a single shell never drops a tank more
  than 18, so falls could never hurt.
- Map reach was measured rather than assumed: across 150 maps both
  players can always land a direct hit and deal 20+, calm or windy,
  while only 0.1–3.6% of aims do — no easy shots, no unwinnable maps.
- Matches are saved as seed + shot log and replayed on load.
- Development terrain tools (craters, tunnels, dirt, seed loader) exist
  only in dev builds, are off by default, and disable Fire while on.
- Deferred: landscape phone layout and touch power (Phase 4), more
  weapons (5), computer opponent (6), visual polish (7), balance (8 —
  two direct hits currently end a match).

## `2fdc8f5` — Add 8-Ball

- Standard 8-ball against the computer or a second player on one device.
  Rules: break from behind the head string (weak break or scratch is a
  foul, 8 on the break re-racks), open table until the first legal pot,
  called pocket for the 8, ball in hand anywhere after any foul
  (scratch, no hit, wrong ball first, no rail), and alternating breaks.
- Physics is a small deterministic model in `physics.ts` (100×50" table,
  sliding vs. rolling friction, follow/draw from the cue's top/back
  spin, english that only acts at cushions, rail jaws, exact-time
  ball-ball contact). Being deterministic lets the hook settle each
  shot instantly (and save it) before animating it, and lets the
  computer test-run shots. The static table is cached in an offscreen
  layer; redrawing its glows every frame couldn't hold 60fps.
- The computer has a 1–10 skill slider (Rookie → Shark). Aim and power
  noise shrink with level, it looks further ahead from level 2, plays
  safeties from 6 and position and spin from 7. Over 100 racks each,
  each level beats the one below 58–78% of the time, and level 10 beats
  level 1 in 96%.
- Controls: drag on the table to aim (◀ ▶ fine-tune), set a power slider,
  then press Shoot. Pull-to-shoot was tried first and dropped after
  playtesting because it felt awkward with both mouse and touch. Spin
  is a cue-ball dial that resets after each shot, and the Shoot button
  names the spin you've set. On portrait screens the table turns upright
  with a full-height power bar beside it.

## `bdf89b9` — Add Chroma Clash

- New game: an original colour-matching shedding game, you against three
  computer players. Its name, card art and symbols are its own.
  - 108 cards in four neon colours. Each colour has a shape (circle,
    triangle, diamond, square) on every card and in the picker, so colour
    is never the only cue.
  - Match colour, number or symbol, or play a wild. Wild Draw Four is
    only legal while holding nothing of the current colour. That's
    enforced, so there's no challenge rule.
  - The rule choices (asked before building): no stacking draw cards;
    when you can't play, draw one and you may play it; going down to one
    card without calling "last card" costs 2; points race to 500, or a
    Short 200.
- Rules are pure functions in `logic.ts` with 31 tests. The round carries
  its own random state, so reshuffling the discard pile mid-round stays
  pure and a saved game resumes exactly. A save is only resumed if it
  still holds exactly one full deck.
- `ai.ts` is one rule-based player used in all three computer seats. It
  sees only its own hand, the pile and everyone's card counts.
  - It stays in its strongest colour and sheds points.
  - It saves Skip and Draw Two for when the next player is down to two
    cards, and saves Wild Draw Four for that too.
  - It draws rather than spend its only wild while holding five or more
    cards, and names its most-held colour.
  - Over 1,000 bot-only games every move was legal, every seat won about
    25%, and a game to 500 took about 9 rounds of about 50 turns. A
    first-legal-card player put in one seat won only 15%.
  - 7 tests, including 60 full simulated games.
- Last card: you can call with two cards on your turn or with one card
  after playing. Miss it and the 1.6s window closes with "Caught! +2".
  Computer players forget 15% of the time, and a "Catch West!" button
  appears for that same window.
- Computer moves take 650ms (measured at about 665ms), or 250ms with
  reduced motion. The game saves on every change, keeps a W/L record,
  and asks before throwing away a game in progress.
- Table layout follows Spades: opponents as small card stacks with
  counts, and in the centre the draw pile, discard, current-colour chip
  and direction arrow. Your hand is a fan that wraps onto another row
  past 12 cards. The round summary lies over the table.
- Found by playing it at 320–1440px:
  - The colour picker first lay over the table, which on a 320×640 phone
    is scrolled out of view once you've tapped your hand. It now sits
    right under the hand.
  - The skip mark (a slashed circle) read as the arcade font's slashed
    zero. It's now a skip-forward mark.
- The table and fan stay local to this game rather than shared with
  Spades. The two differ (card stacks vs bids, piles vs a trick), so it's
  worth sharing only if a third table game needs the same thing.
- Home cabinet icon: a +4 card over a pink triangle card, which flips to
  its wild face in attract mode. A dot was tried first and said nothing
  about the game.

---

## `cc91f29` — Add Spades

- New game: partnership Spades. You (South) and a computer partner
  (North) play against two computer opponents.
  - Bids are 1–13 or Nil (±100). There's no Blind Nil yet.
  - Spades can't be led until broken.
  - Making a contract scores 10 a trick plus 1 a bag; missing it costs 10
    a trick.
  - A failed nil's tricks count as bags, not toward the partner's
    contract. Every 10 bags costs 100.
  - The match is first to 500 (or a Short 250), and a team at −200 loses.
    If both pass the target, the higher score wins; a tie plays another
    hand.
- Rules are pure functions in `logic.ts` with 25 tests: dealing, legal
  plays, trick winners, every scoring case, match end, and checking a
  saved match. `useSpades` holds the state, the AI timers (650ms a move,
  1.1s to sweep a trick; 250ms and 500ms with reduced motion), saving the
  match on every change so a refresh resumes mid-hand, and the W/L record.
- One rule-based AI (`ai.ts`) plays all three computer seats. It only
  sees its own hand, the bids and the cards played.
  - It bids by counting likely tricks: high and long spades, side aces,
    guarded kings, and ruffs in short suits. It bids nil on weak, low
    hands, never on top of a nil partner.
  - It plays to win cheaply, doesn't overtake a partner who is safely
    winning, ducks once its contract is made, covers a nil partner, and
    lets a nil opponent keep a trick.
  - The bid rounding was tuned over 2,000 bot-only hands, counting each
    bag at the 10 points it eventually costs. Rounding down made 97% of
    contracts but bid only 9.9 a table and took 1.6 bags a team. The
    chosen +0.25 bids 11.5, makes 89%, takes 0.9 bags and nets the most.
  - 11 AI tests, including 40 full bot-only matches that must all end
    with only legal plays.
- Table layout: four seats around a UV-lit felt with the trick in the
  middle, your hand as an overlapping fan that always fits the width, and
  your seat across the bottom row.
  - You tap a card to lift it and tap again to play it. Illegal cards dim
    on your turn.
  - Bidding shows a suggested bid from the AI's own estimate.
  - The hand summary (and the final result) lies over the table, so it's
    visible without scrolling on a phone.
  - On wide landscape screens, scores and controls move to a side column.
- Layout fixes found by playing it at 320–1440px:
  - On phones the hand now sits above the bid buttons; it had been pushed
    off-screen, so you couldn't see your cards while bidding.
  - The side seats show Bid and Won on two lines, and your seat spans the
    bottom row, so the table fits at 320px (it had overflowed by 18px).
  - The trick area was widened on desktop, where the four cards had
    overlapped.
- Reuses the shared PlayingCard, deck helpers, setting picker, control row
  and ConfirmPrompt. There's no Undo: taking back a card after seeing the
  others' plays would cheat the AI. Home cabinet icon (reusing the shared
  spade glyph) with an attract loop of a card slapping down on the trick.

---

## `dccfa0c` — Show a player-count badge on hot-seat game cabinets

- `GameDefinition` gains an optional `maxPlayers` (default 1). Chess and
  Reversi set 2, and their home cabinets show a "1–2P" sticker in the
  corner of the screen, in the cabinet's accent colour.
- A home-page filter (all / solo / two-player) was considered and not
  built. Every game can be played solo, so "solo only" would hide nothing,
  and "two-player" would narrow 12 games to 2. Worth revisiting once there
  are four or more hot-seat games.
- The tag was first tried in the deck strip after the category. On
  desktop that wrapped the strip onto two lines, so those cabinets stood
  taller than the rest of their row. In the screen corner every card stays
  the same height (222px on a 375px phone, 250px on desktop).

---

## `2033ad9` — Add attract mode to the home floor

- Phase 5. After 8s without input on the home page, one cabinet at a time
  "wakes" for 3.2s. It shows the same lift, glow and blinking Press start
  as hover (the card's `data-attract` shares those CSS rules rather than
  copying them). Its icon also plays a short loop of its game: the snake
  slithers, 2048 tiles merge, a Reversi disc flips, the Flow pipes draw
  themselves, and so on.
- Sequencing is a pure, tested module (`pages/Home/attract.ts`). Each
  round visits the cabinets in a fresh shuffled order, never the same one
  twice in a row, and the spotlight rests after two rounds (~77s) until
  the next interaction followed by idle. Cabinets less than 60% on screen
  are skipped, so on a phone it only lights what you can see.
- `useAttract` owns the timers and listeners. Any pointer, key, wheel,
  scroll or touch stops it at once. Reduced motion and a hidden tab keep
  it off. Measured in a real browser: first wake at 8.2s, then gaps of
  3201–3202ms, 24 wakes per run, and the same gaps after leaving and
  coming back (no doubled timers).
- The icon loops only use transforms, opacity and stroke offsets, and run
  only inside a card marked `data-attract`, so the icons look unchanged
  at rest. Solitaire's and Mahjong's parts are wrapped in `<g>` groups
  because a CSS transform would replace their SVG `transform` attributes.
  The Chess knight rears up rather than hopping an L, which on a 32-unit
  icon either hit the king or landed between squares.
- Deliberately not done: a real self-playing demo of each game. That
  would mean a bot per game and fake input fed into live game
  components, which is a major architectural change for a decorative
  feature.

---

## `8ce7acb` — Standardize game controls, confirm prompts, and small text

- Phase 4 consistency pass. Settings everywhere (difficulty, mode, level,
  Mahjong layout, Minesweeper Reveal/Flag) use one shared `.fp-seg`
  picker in `patterns.css`. It replaces the earlier mix of 36px custom
  pills and 40px primary/secondary `.fp-btn`s that made a setting look
  like an action. Targets are 44px, and phones get tighter padding so
  "Beginner / Intermediate / Expert" stays on one line.
- One `ConfirmPrompt` component replaces eight hand-rolled confirm bars
  with eight different wordings ("Yes, restart" / "Cancel" / "Deal" /
  ...). It always reads "Start a new game/puzzle? This one will be
  lost." (naming the difficulty when switching; Mahjong names the
  layout). The confirm button names the action and the other button is
  always Keep playing. Focus starts on Keep playing and Escape cancels,
  so pressing Enter twice can't throw a game away.
- Minesweeper and Color Sort had no way to start over mid-game except
  switching difficulty. They now have New game / New puzzle buttons,
  which only ask when there's progress to lose. Minesweeper's sits
  beside Reveal/Flag to avoid adding a row.
- Action buttons share `.fp-controls`: an even, wrapping row capped at
  32rem. Mahjong's four buttons go two by two on phones instead of
  squeezing, and Color Sort stops stacking. Flow and 2048 cap the row at
  their board width. `.fp-toggle` replaces three copies of the same
  checkbox-style toggle (Chess, Reversi, Mahjong).
- Readability, measured with an in-browser audit at 375px and 1440px:
  - Snake/Brick Breaker field tags: 9.6px at 3.5:1 contrast, now 11.2px
    at about 6:1.
  - Color Sort tube numbers: 4.04:1, now about 6:1.
  - Blackjack stat labels: 9.3px, now the standard 10.4px HUD label.
  - Chess coordinates: 7.2px on phones, now at least 9px.
  - Home card names and categories: 10.1px and 8.8px on phones, now
    11.2px.
  - Decorative marks were left alone: the card-back monogram, Solitaire's
    empty-slot letter, and Mahjong's tile corner indices.
- Layout cost: board sizes are unchanged at every tested size.
  - Chess and Reversi on phones gain about 20px, because Show moves
    wraps under the buttons.
  - Minesweeper at 1440×900 scrolls 28px (was 4px).
  - Mahjong on phones gains 64px for the two-by-two buttons, and still
    fits.

---

## `a1c21e3` — Generate Flow puzzles with clean routes and a single solution

- Reported as "easy puzzles with no winnable solution". A brute-force
  solver found every generated puzzle technically solvable (3,000 of
  3,000), but 98% of Easy puzzles (1,475 of 1,500) and 299 of 300 Medium
  ones could only be finished with a route that touches itself: a U-turn
  running alongside itself, often a colour filling a two-wide block, or
  two side-by-side dots that had to be joined the long way round (402 of
  840 adjacent pairs). Players rule those routes out, so the puzzles read
  as impossible.
- Cause: the generator drew one snake through every cell and cut it into
  pieces, and such pieces almost always hug themselves.
- New generator (`attemptRoutes`): every cell starts as its own route,
  and routes are joined end to end at random, favouring short ones, but
  only when the joined route stays clean (`routeTouchesItself`). Board
  sizes and pair counts are unchanged. A quality gate caps any route at
  60% of the board and allows at most one pair of side-by-side dots,
  always joined directly.
- `countSolutions`, a bounded backtracking solver, keeps only puzzles
  with exactly one solution, so each can be reasoned out like a real
  Flow board. Measured over 500/500/150 puzzles: all clean, all
  single-solution; generation averages 0.6ms (Easy), 2.9ms (Medium) and
  41ms (Hard), with a worst case of 186ms on Hard.
- If no single-solution layout turns up within 6,000 attempts (never
  seen), the first clean layout is used, then a fixed board per
  difficulty (`FALLBACK_ROUTES`, checked by tests).
- `validatePuzzle` now rejects self-touching routes, so a saved
  old-style puzzle is replaced with a fresh one on load, including one in
  progress.
- Checked through the real UI by dragging along each route: Easy, Medium
  and Hard won on desktop and Easy on a 375px phone, with no console
  errors.
- Tests: 18 added (clean routes and single solutions per difficulty,
  adjacent dots, fallbacks, the solver, old saves rejected). Two
  validation tests used a self-touching U as their "valid" board and now
  use two straight rows. The full suite takes about 14s, mostly from the
  Hard single-solution sweep.

## `29c93c6` — Let game endings play out, add View board, and fix touch hover

- Six games (Chess, Reversi, 2048, Mahjong, Snake, Brick Breaker) put an
  85-88% opaque result overlay over the board the instant the game
  ended, hiding the moment that ended it: in Chess the overlay covered
  the mating move mid-slide. Overlays now carry the shared `.fp-settle`
  class, which holds `.fp-enter` back 650ms. Measured in Chess: opacity
  0 at 500ms after mate, 0.97 at 800ms, 1 at 1.1s.
- Reduced motion now also zeroes animation and transition delays
  (`theme.css`), so with it on the overlay appears at once.
- Chess, Reversi and 2048 get a View board button that hides the overlay
  for that final position. The result moves into the status line (2048:
  a "Matrix locked" bar) with a Show result button. It is keyed on the
  final board/position object, so undo or a new game brings the overlay
  back with no reset logic; checked by mating, undoing and mating again.
- Every `:hover` rule (16 across shared and game CSS) now sits inside
  `@media (hover: hover)`. Touch browsers report no hover, so a tapped
  button or cell no longer keeps its glow; desktop hover is unchanged.
  Rules shared with `:focus-visible` were split so keyboard focus still
  gets the same treatment.
- Press feedback on board cells that had none: Chess and Reversi move
  targets, free Mahjong tiles, hidden Minesweeper cells. Press rules sit
  after the hover blocks, since equal specificity let hover win at
  first.
- Chess: a captured piece shrinks and fades on its square while the
  attacker slides in (en passant fades the pawn beside the target), and
  giving check pulses the king's square once.
- Shared `.fp-win-sweep`, a twice-flaring filter with no fill mode (a
  lasting filter would make the board a containing block for fixed
  children). It runs on won boards in 2048 (at 2048), Minesweeper,
  Snake, Chess and Reversi; in single-player Chess and Reversi it only
  runs when the person wins. Brick Breaker has no final win, so a flash
  layer keyed on the wall number flares each time a wall is cleared.
- Minesweeper's flood reveal already rippled out from the click (Web
  Animations API, staggered by distance, capped at 650ms); the review
  missed it, and it is unchanged.
- Layout check: panel, board and scroll metrics for all 12 games at four
  sizes are identical to before.

## `e75eb52` — Give playing cards court figures, a lit back and printed face detail

- Court cards were near-identical (a letter plus one to three chevrons).
  Each now has an original two-ended figure, mirrored top and bottom like
  a real court card, drawn in the same flat chamfered line language as the
  suits and chess pieces (`CardArt.tsx`): the Jack wears a visored helmet,
  the Queen a tiara with an orb and a veil, and the King a tall crown with
  a cross, a beard and a raised blade. The suit sits on a plate where the
  halves meet; rank chevrons stay on the chest. The figures replace the
  old letter, rule and tiny name label. Red courts draw in the existing
  pink, black ones in ink. Figures show from 56px up; under 48px cards
  keep the compact layout.
- The back blended into the table: Solitaire's face-down stacks were hard
  to count on a phone, and Blackjack's hidden dealer card looked like an
  empty slot. It now has a stronger cyan/purple lattice, a lit chamfered
  frame with a purple inner frame and corner ticks, a diamond emblem
  around FP, and a lit top edge (inset highlight) so stacked backs can be
  counted edge by edge. It still stays darker than any face, and the
  `--back-lit` variant (Solitaire's stock) stays brighter.
- Faces get a faint card-stock gradient, a thin printed inner frame
  (hidden on compact cards) and a chamfered ring around the ace pip.
- The compact (36px) "10" ran into its suit; it is now 22cqw with
  slightly tighter tracking and keeps a clear gap.
- Suit paths moved from `SuitIcon.tsx` to `suitPaths.ts` so the court
  art can inline them; exporting them from the component file tripped the
  Fast Refresh lint rule.
- Contrast (colours unchanged, backgrounds slightly darker): red on the
  darkest corner of the face is 4.81:1 and ink 13.2:1; red court lines on
  their tinted panel are 3.97:1 (graphics need 3:1) and ink 10.2:1. At
  56px the figure strokes are about 0.9px, close to the legibility limit.

## `86d9e6f` — Size game screens per game and let boards scale with the screen

- Each game's registry entry now declares a `size` tier, which caps how
  wide the cabinet screen may grow: compact 560px (Higher or Lower,
  Blackjack, Color Sort, the default), standard 680px (Snake, 2048,
  Flow, Minesweeper, Brick Breaker) or wide 1040px (Chess, Reversi,
  Mahjong, Solitaire). Before, every panel was capped at 560px, and
  Solitaire had a one-off 700px `:has()` override.
- Boards size themselves in CSS, with no JavaScript measuring:
  - The screen area (`.game-shell__content`) is a size container named
    `screen`, and the panel is an inline-size container.
  - The panel exposes `--play-h` (visible height left inside it) and
    `--play-w` (its inner width). Each game subtracts only its own
    controls, replacing the per-game guesses such as `100svh - 490px`.
  - Container queries apply style and size containment but not layout
    containment, so Solitaire's fixed-position drag ghost still tracks
    the pointer. Checked by dragging at 1440 and 375px widths.
- Chess and Reversi switch to a side-by-side layout on a landscape
  screen at least 700px wide:
  - The board fills the height on the left, with setup, players and
    status above the middle of a 270-290px column and the buttons below.
  - The board is top-aligned and the grid rows are content-sized, so in
    short windows the board stays fully visible and only the buttons
    scroll.
  - Chess gets a scrolling move list that stays on the newest move and
    shrinks on short windows.
  - Measured boards: 410/420px to 650px at 1440x900, 657/677px at
    1920x1080, and 518px at 1024x768 and 1366x768. Tested in 12 desktop
    window shapes from 800x600 to 1920x1080.
  - Tablet portrait and phones stay stacked, with boards of 524/534px
    on a 768x1024 tablet.
- Mahjong and Solitaire grow, and their panel narrows to fit the board
  instead of leaving empty side margins (Solitaire 664/820px, Mahjong
  720/812px at 1440/1920).
  - Mahjong on wide screens packs its controls into one row above the
    board and one below. Its boards measure 437 to 533px at 1440x900 and
    496 to 725px at 1920x1080, with no tiles clipped or overlapping in
    any layout.
  - Solitaire cards scale from both the panel width and the screen
    height, never below the old 76px on desktop: 98px at 1920x1080 and
    86px on tablet.
- Standard games grow to 520px on tall screens. On laptop-height
  screens they keep a comfortable board that stays fully visible, and
  only the controls below it scroll: at 1366x768, Snake is 420px with
  its D-pad below the fold and Flow is 380px. A first pass shrank both
  to 300px to avoid scrolling; that was reverted after review.
  Minesweeper beginner cells grow 44 to 56px and intermediate 30 to
  33-36px.
- Phones: the panel's top and bottom padding is smaller below 480px, so
  every game gains about 24px of height. At 375x812, scrolling drops in
  Chess (50 to 33px), Reversi (35 to 11px) and Flow (9 to 0).
- Known rough edges:
  - A phone held sideways (844x390) leaves about 140px of play height,
    so Chess and Reversi still scroll there.
  - Flow at 1280x720 keeps its 380px floor with the board's bottom 47px
    below the fold.
  - Minesweeper intermediate and expert still scroll on short screens,
    as before.

## `383325e` — Add Chess: 1-player vs three computer levels, or 2-player on one device

- Game 12, built on the same setup as Reversi: 1 Player (you are cyan
  and move first; the computer is pink) at Easy/Normal/Hard, or
  2 Players sharing the device. Same mid-game confirm prompt, Undo (back
  to your previous turn in solo, one move in duo), "Show moves" toggle
  and per-level W/L/D record.
- Chess is the second game to need the side-controller table, so
  `controllerFor`, `COMPUTER_DELAY_MS` and the W/L/D record moved out of
  Reversi into `src/games/versus.ts`, per the "share once a second game
  needs it" guardrail. Reversi behaves the same. The setup buttons and
  confirm prompt stay copied per game, because the guardrails rule out a
  shared game menu.
- Full rules in a pure `logic.ts`: castling (not out of, through or into
  check), en passant, promotion to any piece via a picker, check,
  checkmate, stalemate, the fifty-move rule, threefold repetition and
  insufficient material. Move names use standard chess notation (SAN),
  including disambiguation. Perft matches the published counts for five
  standard positions (start, Kiwipete, and positions 3, 4 and 5).
- Computer (`ai.ts`):
  - Easy: random, but takes captures it sees.
  - Normal: two-ply full-window search with capture quiescence and
    40-centipawn noise.
  - Hard: iterative-deepening alpha-beta up to 5 plies inside a 700ms
    budget, with MVV-LVA ordering and piece-square tables.

  Measured over 30 Hard moves on the dev machine: 315ms median and 702ms
  max, which blocks the main thread while it thinks. In test matches,
  Normal beat Easy 3/3 and Hard beat Normal 2/2.
- Original SVG pieces: cyan pieces are lit outlines and pink pieces are
  solid, so the sides differ by shape. Moved pieces (and the castling
  rook) slide in from their old square. The last move's squares are
  tinted orange and a checked king glows red. Player cards show captured
  pieces, read from the move list so promotions don't count as losses,
  plus the material lead. The last three move pairs show under the board.
- Tests (27): perft, mate, stalemate, en passant timing, castling rules,
  promotion, SAN disambiguation, pins, every draw rule, undo, and AI
  legality plus tactics (free queen, mate in one, not taking a defended
  pawn). Hard's tests use a fake clock so results don't depend on the
  test machine's speed.
- Known rough edges:
  - On a 320x700 phone the Undo/New row sits below the fold.
  - The board isn't flipped for player 2 in duo.
  - Undoing a finished solo game and finishing it again counts the
    result twice, as in Reversi.

## `eabfe84` — Add Reversi: 1-player vs three computer levels, or 2-player on one device

- Game 11 and the first game with a 2-player mode. The rules in
  `logic.ts` are player-neutral: a move is a move. `controllerFor(mode,
  side)` in the hook is the only place 1-player and 2-player differ
  (solo: you are cyan, the computer is pink; duo: two people sharing the
  device). This is the pattern Chess is meant to reuse. It is
  deliberately local to Reversi until that second game exists, per the
  "share only after a second game needs it" guardrail.
- Named Reversi with its own look (not the trademarked black/white on
  green). Cyan discs are lit rings and pink discs are solid cores, so
  the sides differ by shape. Captured discs flip in a ripple outward
  from the placed disc (70ms per ring of distance). Legal-move markers
  can be turned off. Passes are automatic and announced. Undo in solo
  returns to your previous turn, skipping the computer's reply; in
  duo it steps back one move.
- Computer levels:
  - Easy: greedy for discs, but random about a third of the time.
  - Normal: one ply on a corner/edge square-value table.
  - Hard: negamax alpha-beta at depth 5 on square values plus mobility,
    solving exactly once 10 or fewer squares are empty.

  Hard measured 32ms median and 162ms max per move on the dev machine.
  Depth was raised from 4 after the first measurement showed 90ms max.
  There is a 550ms pause before each computer move so it reads as a
  turn. Solo results go into a per-level W/L/D record.
- Tests (23):
  - Flips in every direction, with no wrapping at the board edge.
  - Passing and game end.
  - Undo, with no nested history.
  - Every level picks only legal moves.
  - Normal takes a free corner.
  - Hard's endgame choice matches a brute-force search.
  - Each level beats the one below it in most games.

  They take about 13s, mostly the full Hard games.
- Known rough edges: on a 320x700 phone the Undo/New row sits about
  80px below the fold, and undoing a finished solo game then finishing
  it again counts the result twice.

## `614bf3d` — Add Mahjong: neon tile-matching solitaire with winnable deals

- Game 10. Tap two free tiles that match to clear them. A tile is free
  when nothing on a higher layer overlaps it (even by half a tile) and
  its left or right side is open. Positions are in half-tile units so
  upper tiles can sit across seams.
- Deals are winnable by construction. The layout is first "played" in
  reverse, repeatedly removing two random free positions, and each
  removed pair of positions then gets a matching pair of faces, so that
  order is a guaranteed solution. A test replays the build order as legal
  moves to a cleared board for 40 seeds of every layout. An exact
  backtracking solver was tried and was too slow on 80-tile boards.
  Shuffle redeals the remaining faces the same winnable way, and returns
  nothing when the remaining positions can't be cleared in any
  arrangement (e.g. two tiles stacked), which the UI turns into a "new
  deal" prompt.
- Neon tile set with the real set's structure: Orbs, Bars and Glyphs
  1-9, four Compass tiles, three Cores, and two four-face bonus sets
  (Arcade, Sky) where any two faces from the same set match. Every suit
  differs by shape as well as colour, and numbered tiles carry a corner
  index. Dark faces were chosen first; light faces are the fallback if
  they don't read well in play.
- Three original layouts sized for phones (at most 8 tiles wide):
  Pyramid 82, Fortress 80, Diamond 80. Tiles size from the stage with
  container units, solving `cols * tw + layers * 0.14 * tw = 100cqw` so
  each layer's up-left shift (14% of a tile) still fits; lower layers
  are shaded slightly so stacks read as height. Tiles are 30x38px at
  320px wide. On a 320x700 screen the Diamond controls sit about 110px
  below the fold; desktop fits all three layouts without scrolling.
- Hint (a random available pair), Undo (pairs and shuffles), an
  abandon-board confirm, an optional "Dim blocked tiles" assist, and a
  live region that speaks tile names and events. The clock starts on the
  first tap and counts only while the tab is visible. Best time per
  layout is persisted; whether this clear beat the record is decided
  once, at the moment of clearing, and kept in the reducer. A board in
  progress is not saved across reloads.

## `08b2bfc` — Add Brick Breaker: neon wall-breaking arcade game

- Game 9, and the second real-time game after Snake. Drag anywhere on
  the field to steer (a mouse just hovers; keyboard players hold arrows
  or A/D), and release the drag, press Space or press Launch to serve.
  Space or P pauses, and the game pauses itself when the tab is hidden.
- Rules in `logic.ts` run in field units (100 x 130) with time passed in.
  The paddle bounce angle comes from where the ball hits, capped at 60
  degrees from vertical so it can never skim sideways forever. Speed
  rises slightly with each paddle hit and with each level, up to a cap.
  Movement is split into sub-steps of half the ball's radius, and frames
  are clamped to 50ms, so the ball can't tunnel through a brick. The
  trade-off: below 20fps the game slows rather than skipping ahead.
- Five original wall layouts cycle with a faster ball. Armoured bricks
  take two hits and are marked by shape (a solid inner plate, then crack
  stripes), not by colour alone. Scoring: 10 per brick, 30 per armoured
  brick, 50 per cleared wall. 3 balls; the best score is persisted.
- The hook adds view-only state around the rules: a 7-point light
  trail, brick bursts that last 320ms, and a live-region message that
  changes only on events (lost ball, cleared wall, game over), never per
  frame. The rAF loop runs only while serving or playing.
- The field caps its width by the height left after the cabinet chrome,
  `(100svh - 380px) * 100/130`, so the whole field fits on screen: 256px
  wide at 320x700, and 400x520 at 1440x900 with no scroll. The
  balls-left pips sit inside the field so the HUD stays one row on
  phones.
- 30 logic tests, including no tunnelling at max speed and a
  ball-tracking paddle clearing wall 1 without losing a ball. Not yet
  playtested at a real frame rate: the browser pane was hidden during
  verification, which throttles rendering to about 4fps.

## `02e4041` — Arcade-floor home: neon sign, cabinet game cards, grid floor

- Game cards are now small cabinets. Each has a marquee in its
  category's colour (arcade pink, cards purple, puzzle cyan), the icon on
  a CRT screen with scanlines, and a deck with the category and PRESS
  START. Hovering or focusing one lifts it, makes it glow and blinks
  PRESS START, and pressing it flashes the screen. The colour comes from
  one `--accent` per card, applied with color-mix.
- Descriptions are no longer body copy. They stay in each card's
  accessible name (a visually hidden span) and in its title tooltip.
- The FREEPLAY logo is a neon sign: a cyan tube in a pink tube frame
  that flickers on. The tagline that repeated the logo is replaced by a
  blinking "Insert coin · No coin needed" line.
- A perspective grid floor sits behind the row of cabinets. It is a
  fixed, clipped element, so it never adds scroll width.
- Two cabinets per row on phones: 8 games in about 1.5 screens at 320px
  (the old one-per-row cards needed about 3), with every name on one
  line. Three per row from 560px and four from 760px. Auto-fill gave an
  uneven five-and-three at 1440px.
- Flicker and blink are off under reduced motion.

## `b199f5e` — Cabinet shell: neon marquee, CRT screen and control deck

- The game shell is now an arcade cabinet, top to bottom. A backlit
  marquee shows the game's name in pink neon and flickers on when the game
  opens. The game panel is a CRT: rounded glass in a dark bezel, faint
  scanlines (8% black, 1px in 3), darker edges and a cyan glow, with a
  power-on effect where a bright line opens out. A control deck holds an
  EXIT arcade button and a CREDITS: FREE PLAY readout.
- Everything is chrome around the panel, so no game changed. The
  scanline and vignette layers sit at z-index 4: above the games' own
  layered pieces (z 1-3), below Solitaire's drag ghost and overlays
  (z 20+). Both take no pointer input.
- Built mobile first. The marquee is 56px tall and the deck 62px. The
  bezel is 6px on phones and 10px from 480px up, and the panel's
  horizontal padding shrinks by the same amount, so games keep their
  inner width. This matters for Solitaire, which sizes its cards from it.
  The deck pads for safe areas, and on wide screens it keeps its controls
  lined up under the cabinet (720px).
- Measured all 8 games at 320, 390 and 1440px with no horizontal page
  overflow. Minesweeper's beginner board (322px minimum) still scrolls
  inside its wrapper at 320, the same as before this change.
- Known costs: about 57px less vertical room than the old header, and
  EXIT now comes after the game in tab order because it sits at the
  bottom. The flicker, power-on and blink are off under reduced motion.

## `564e779` — Fix Flow pipes joining non-consecutive cells and routes extending past their end

- Pipe connectors are now derived from route order (each cell links only
  to the cells before and after it in its own path). They had been
  derived from "the neighbour has the same owner", so a route that
  doubled back beside itself drew a grid of false joins, and two
  same-colour endpoints sitting side by side were bridged directly.
- `extendRoute` refuses forward extension once the pair is connected, so
  a drag that keeps going after reaching the partner endpoint stops
  there. Backtracking a finished route still works.
- Verified in the browser with a U-shaped route between adjacent
  endpoints, dragged on past the end: no bridge, and the extra cells
  stayed empty.

## `0b12bbc` — Design pass: quieter card backs, court-card panels, Solitaire layout and HUD

- Shared PlayingCard backs now recede (mark at 40% cyan, no glow); a
  layout lights one explicitly with `.playing-card--back-lit` (Solitaire's
  stock). With 20+ backs on a Solitaire table, the glowing mark on every
  one was the loudest thing on screen.
- Court cards get a chamfered, suit-tinted panel (color-mix on
  currentColor) with one/two/three rank chevrons for J/Q/K, a rule and the
  name, inset to clear the corner-index strip.
- Compact mode via container query below 48px card width: big side-by-side
  rank + suit index and one large centre suit, replacing ~6px pips. Kicks
  in for phone Solitaire (29-36px) and long Blackjack hands (42px).
- Solitaire card width is now `clamp(28px, (90vw - 84px) / 7, 76px)` and
  the board, HUD and controls take their width from the seven columns.
  The old fixed steps overflowed in two places: 70px cards in ~62px 1fr
  tracks at 1100px+, and a 306px board in a 256px panel at 320px
  (measured after: board right edge 287px vs panel inner 288px). The
  panel widens to 700px for Solitaire only, via `:has(.solitaire)`.
- The Solitaire top row shares the tableau's grid: stock over pile 1,
  waste over pile 2, foundations over piles 4-7.
- Empty slots are visible sockets (cyan dashed outline, faint fill, inset
  shadow) with an A hint on foundations and a K hint on empty piles. The
  stock shows offset depth edges plus a count badge, and the waste shows
  an edge once cards are underneath. The edges sit on the stock button,
  not the card, because the card's clip-path would clip a box-shadow.
- The Solitaire HUD is Foundation / Stock / Hidden, all derived from the
  run itself, so they stay right across reload and undo without new
  persisted state.
- Blackjack's lifetime record moves from one cramped label line to four
  HUD tiles (W/L/P/BJ - "Blackjacks" overflowed at 320px).

## `d6601e5` — Add state-change motion across every game, Home, and the shell

- Shared motion patterns in patterns.css: `.fp-enter` (panels rise in),
  `.fp-pop` (a HUD value that changed, re-triggered by keying the element
  on its value), `.fp-shake` (a miss or loss). Entrances use fill-mode
  `backwards`, never `both` - a finished animation still holding
  `transform` would turn the game panel into a containing block for
  Solitaire's position: fixed drag ghost, and would pin Home cards'
  hover lift off for good.
- 2048: tiles now slide to where they land (110ms) instead of the board
  redrawing. A pure `traceMove` (property-tested against moveBoard over
  random boards in all four directions) maps every tile's from/to; the
  component infers the direction by comparing boards because key handling
  lives inside use2048. Merging tiles travel as short-lived ghosts carrying
  their old value; the merged tile and the spawned tile appear only once
  the slide lands. The old per-tile mount pop was removed - it fired on
  every tile that moved into a previously-empty cell.
- Blackjack: cards slide in from the shoe in alternating deal order
  (140ms apart), the hole card flips on reveal, and the hand's width and
  overlap transition as it tightens. Cards are now keyed by identity, not
  index - before, a new round reused the previous round's elements, so the
  deal animation only ever played once.
- Higher or Lower: the value rolls up or down by the direction it moved; a
  wrong call lands then shakes.
- Minesweeper: newly revealed cells ripple outward from the clicked cell
  (Chebyshev distance, capped at 650ms so a big flood-fill still settles
  fast); flags drop in; the triggered mine flashes and the board shakes.
- Color Sort: the selected tube lifts; a pour tips the source toward the
  target and drops the arriving segments in; a completed tube hops; a new
  arrangement refills tube by tube; solving waves across the rack.
- Snake: segments glide for exactly one tick (`--tick` from
  tickDurationForScore), only while playing so a restart doesn't sweep
  across the board. Safe because walls end the run - there is no
  wrap-around. Food pops in where it spawns; a crash flashes the head.
- Flow: pipes grow out from the cell centre as a route is drawn; solving
  sweeps a diagonal glow.
- Every Web Animations API path checks prefers-reduced-motion itself,
  since the global CSS rule only reaches CSS animations.
- Not exercised in the browser: the 2048 milestone overlay, Color Sort,
  Flow and Snake win states.

## `e1659c9` — Fix card pip/index collision and tableau fan; add Solitaire card motion

- Shared PlayingCard: the corner index now lives in a narrow edge strip
  (rank 18cqw, "10" 13cqw, suit 12cqw at 4%/5% from the corner) and
  number-card pips sit in their own central band (`inset: 14% 34%`,
  14cqw pips). Measured across every rank at 36-96px widths: zero
  pip/index overlaps, minimum clearance 6.6% of card width. Previously
  the corner pips of every 4-10 landed on the index. Blackjack and
  Higher or Lower inherit the fix.
- Solitaire tableau fan was additive (positive margin pushed each card
  *below* the previous, 102px apart for an 81px card); each card is now
  pulled up by a card height minus the fan step, so the board fits on
  screen without scrolling at 375px and desktop.
- `useCardMotion` (FLIP via the Web Animations API): cards glide between
  piles keyed by rank-suit, flip when revealed or drawn, deal from the
  stock in true Klondike order (~1s), and settle from the drag ghost on
  drop (springing back on an illegal drop). Positions are board-relative
  layout offsets, not transformed rects, so a mid-flight measurement or
  the confirm panel shifting the board doesn't read as every card
  moving. WAAPI isn't reached by the global reduced-motion CSS rule, so
  the hook checks the media query itself and skips everything.
- Waste and foundations render their top two cards stacked so nothing
  blanks while the top card is in flight; the PlayingCard mount fade is
  disabled on this board because remounts would replay it.
- Undoing a draw doesn't animate the card back into the stock - left
  as-is.

## `c52a58b` — Add Solitaire as Game 8: Klondike Draw 1 with tap, drag, and keyboard play

- Reuses the shared Card/deck/PlayingCard system from Blackjack (types,
  createDeck/shuffle, the card face and back components) rather than
  duplicating card definitions - rules and zone state (stock, waste,
  four suit-indexed foundations, seven tableau piles) stay entirely
  game-local, per the established "shared card representation without
  a shared game engine" boundary.
- Every move is a pure function that returns the exact same run
  reference when illegal, matching the reference-equality no-op
  convention already used in Flow/2048. Moving a sequence away that
  exposes a face-down tableau card auto-flips it; single-slot Undo
  restores the entire prior run wholesale, which reverses that auto-
  flip for free rather than needing dedicated flip-back logic.
- Input is one Pointer Events state machine per card/zone, not separate
  mouse/touch/drag code paths: movement under a 6px threshold resolves
  as a tap (select-or-move, or a double-tap within 350ms triggering the
  standard auto-foundation shortcut), movement past it becomes a drag
  with a floating ghost and live legal-drop highlighting. The same
  primitives back full keyboard play (13 real tab stops for the zones,
  arrow keys move an in-pile cursor, Enter/Space select-or-activate) -
  verified by completing every move class keyboard-only.
- Persisted state is validated locally: exactly 52 unique card
  identities across every zone, each foundation ascending same-suit
  from Ace, and every tableau pile's face-down cards forming a bottom-
  anchored prefix with a valid alternating-descending face-up suffix -
  malformed data discards to a fresh deal rather than crashing.
- A fix during implementation removed CSS Grid's default row-stretch on
  the tableau, which had been making every pile's click/focus target as
  tall as the longest pile instead of just its own cards.

## `55a4259` — Add Flow as Game 7: signal-routing puzzle with guaranteed-solvable generation

- Puzzles are generated solved-first: a randomized full-board Hamiltonian
  path (Warnsdorff-guided backtracking, with a guaranteed boustrophedon
  fallback so generation always terminates) is cut into per-pair
  contiguous segments, so every puzzle handed to the player already has
  a known valid solution by construction rather than scattering
  endpoints and hoping a solver can close the gap. A lightweight quality
  gate rejects a dominant single path, too many trivially-adjacent
  pairs, or a mostly-straight-line layout before a segmentation is
  accepted.
- Completion requires full-board coverage, not just matching every pair
  - three unused cells with all pairs connected is not a solved puzzle.
  The player-path model is deliberately unaware of the hidden solution:
  it only ever sees the puzzle's endpoints and the player's own drawn
  routes.
- Dragging into a cell already owned by another pair claims it and
  truncates that pair's route from that cell onward (chosen over a
  reject-on-touch model after implementing and playtesting both); same-
  drag backtracking and starting a new drag on an existing path cell
  both truncate to that point, so correcting a route never requires
  clearing it first.
- Fast pointer movement is resolved to a sequence of legal single-step
  extensions before it reaches the reducer, so a sparse pointermove
  stream can't skip cells or jump past an illegal one - the same
  primitives back a full keyboard model (roving tabindex, Enter/Space to
  edit a pair, arrows to extend/backtrack), verified by completing an
  entire generated puzzle keyboard-only.
- Every pair gets a distinct geometric endpoint marker in addition to
  its color, following the precedent Color Sort established for color-
  independent identity.
- The active puzzle (full definition + player routes) persists across
  reload and is validated locally against malformed shapes, out-of-
  bounds coordinates, cross-pair occupancy overlaps, and discontinuous
  routes before being trusted.

## `519f492` — Add 2048 as Game 6 with single-step undo and Fusion Matrix visuals

- Standard 2048 rules (4x4 board, compress→merge→compress, no chain
  merges per move, exact spawn/scoring/game-over semantics) as pure,
  fully-tested logic (`logic.ts`) with injectable randomness, matching
  Snake/Color Sort/Blackjack's `rng: () => number = Math.random`
  convention rather than a bespoke PRNG.
- Single-slot Undo (not a stack): restores the exact previous
  board/score/milestone state. Deliberately does not preserve RNG state
  across the undo point, so redoing the same move can spawn a different
  tile — chosen over building a seeded/serialized PRNG solely to make
  Undo cheat-proof, per the same simplicity-first reasoning already
  applied elsewhere in this project.
- New Game confirmation gating is centralized at the hook's `move()`/
  `undo()` entry points (a single choke point for every input path)
  rather than checked separately in each handler — an explicit
  architectural fix for the exact bug class just found and fixed twice
  in Color Sort and Minesweeper, where a pending confirmation didn't
  actually block every interaction path.
- Unlike Freeplay's other arcade-style games, 2048 persists the active
  run (board/score/milestone), not just the best score. Persisted state
  is validated locally in `logic.ts` (board shape, cell values, score,
  flag types) before being trusted; malformed data falls back to a
  fresh game instead of crashing.
- Visual identity ("Fusion Matrix") uses escalating energy-tier colors
  through the existing theme palette rather than a per-value rainbow,
  reuses Snake's board-sizing formula (`min(420px, 80vh, 80vw)`) to stay
  clear of the overflow-centering bug class found in Minesweeper, and
  uses `touch-action: none` for swipe scroll-prevention per the lesson
  from the earlier Minesweeper touch-flag investigation.

## `4376c9f` — Fix Minesweeper difficulty confirmation not gating board interaction

The same bug Color Sort's review found in its `pendingDifficulty` flow
already existed in Minesweeper: cell interaction was only ever gated
by `gameOver`, never by a pending difficulty confirmation, so a player
could keep revealing/flagging cells - including solving or losing the
board - while the confirmation sat unresolved.

- Root cause differs slightly from Color Sort's: `gameOver` protection
  here is partly enforced at the pure logic layer (`revealCell`/
  `toggleFlag` already refuse to mutate once `board.status` leaves
  "playing"), which is why `onClick` had no `gameOver` check at all
  and still worked. `pendingDifficulty` is a UI-only concept the logic
  layer has no notion of, and `board.status` stays "playing" the whole
  time a confirmation is open - so all five interaction paths (pointer
  tap, long-press, mouse click, right-click flag, keyboard
  Enter/Space/F) needed an explicit check, not just one.
- Fixed with one derived `boardLocked = gameOver || pendingDifficulty
  !== null`, used everywhere `gameOver` was already checked plus the
  two places (`onPointerUp`, `onClick`) that had no explicit gate
  before. Also passed it into `MineCell` (renaming its `gameOver` prop
  to `locked`) so unrevealed cells get the same inert/pointer-events
  treatment as real game-over, as defense in depth alongside the
  handler-level checks.
- Arrow-key focus movement is intentionally untouched and still works
  while a confirmation is pending - only state-mutating actions are
  gated.
- Verified live: the exact reported reproduction (reveal a cell,
  select another difficulty, then try click/right-click/a real 550ms
  touch long-press/Enter+F) now registers zero board changes while
  pending; the timer keeps advancing normally throughout; canceling
  restores full interaction exactly as it was; confirming starts the
  requested difficulty normally.

Separately discovered, **not fixed here**: at exactly 320px, the
Beginner board renders wider than its wrap container, and centering
the overflow silently swallows clicks on cell 0 - the same overflow-
centering bug class fixed for Expert months ago, this time on a
non-scrolling tier. Confirmed pre-existing and unrelated to this
change; left for a dedicated follow-up.

---

## `5b8a204` — Fix Color Sort review findings: pending-difficulty gating, undo cap, dead state, unused export

Four findings from an external multi-agent review of the Color Sort +
Undo work, addressed as a focused follow-up.

- **Fixed a real bug**: `TubeButton.disabled` only checked `won`, so a
  pending difficulty-change confirmation didn't stop the player from
  continuing to pour in the existing puzzle underneath it - including
  solving it while the confirmation sat unresolved. Tubes (and, by the
  same "no board manipulation while a decision is unresolved"
  principle, Undo and Restart puzzle) are now also disabled while a
  difficulty change is pending. Keyboard interaction is gated the same
  way for free, since these are native disabled `<button>`s.
- Bounded undo history at 200 entries, dropping the oldest on
  overflow - a deterministic memory bound, not a response to an
  observed problem.
- Removed the dead `status` field from `HistoryEntry`: a history entry
  can only ever be created while `state.status === "playing"` (the
  reducer returns early otherwise), so the stored value could never
  vary. Undo now restores `"playing"` directly.
- Removed the unused `tubeCount` export from `logic.ts` - its only
  caller was its own test; production generation never used it.

Left unchanged, per review triage: synchronous puzzle generation
(measured 156-371ms for Hard - a theoretical worst case, not a
demonstrated problem) and localStorage shape validation (pre-existing
pattern shared with Blackjack and Minesweeper, not a Color-Sort-only
fix).

---

## `3b14bd2` — Add Undo to Color Sort

A local history stack of immutable board snapshots, taken right before
each successful pour — a plain stack, not a tree, so making a new move
after undoing just pushes a fresh entry with no special branching
logic needed to discard whatever was abandoned.

- Only a completed, state-changing pour creates a history entry;
  selecting/deselecting a tube and tapping an illegal destination
  never touch it.
- Undo reverses the move count too, and is never itself counted as a
  move. It also works from a solved puzzle - it restores the
  immediately previous unsolved state and the win banner disappears.
- Best-move persistence lives entirely in the hook's own effect, which
  the undo action can't reach, so a recorded best cannot be erased by
  undoing afterward (verified live: won at 63 moves, undid once, best
  still 63 in storage).
- Restart, New Puzzle, and difficulty switching all clear history and
  reset moves, matching their existing behavior.
- No pour animation was touched or added - state changes stay instant,
  preserving the game's deliberate no-animation feel.
- UI is a plain "Undo" button next to "Restart puzzle", same `fp-btn`
  language as the rest of the app; at 320/390px the two buttons wrap
  to a stacked layout rather than compressing side by side.
- 11 new tests, exporting the hook's reducer as a pure function to
  test directly rather than adding a React hook-testing dependency.

---

## `9a17128` — Implement Color Sort as Freeplay's fifth complete game

Pour tubes to gather each color into one place, styled as a chromatic
containment / sample-processing terminal - the first of the four
organic-growth games, and the first to need guaranteed-solvable
procedural generation.

- Generation randomly distributes color units into tubes, then
  verifies solvability with a solver, rather than reverse-scrambling
  from a solved state. That's a deliberate, structural choice, not a
  shortcut: a Color Sort pour is only ever legal onto an empty tube or
  a matching top color, so every tube stays single-color for as long
  as it's only been touched by legal pours - reversing a sequence of
  legal pours can permute which tube holds how much of a color, but
  can never produce the jumbled, multi-color tubes a real puzzle
  needs. Legal-pour reversal is structurally incapable of generating
  this game's puzzles.
- The solver itself went through a real redesign: an initial BFS
  implementation exhausted a 200,000-state cap and multiple GB of
  memory trying to verify 7-8 color boards, because BFS holds the
  entire search frontier in memory and this puzzle's branching factor
  makes that frontier explode before reaching a solution. Replaced
  with an iterative DFS using a move-ordering heuristic and a
  visited-state set - memory proportional to one path, not the whole
  frontier - solving every difficulty tier in well under half a
  second across a wide seed sweep.
- Hard is tuned to 7 colors + 3 helpers, not 8 - measured directly
  that 8-color boards routinely took 5+ seconds or timed out
  regardless of helper-tube count, while 7 colors solved reliably in
  under 400ms. A real difficulty knob, chosen from measurement rather
  than a round number.
- Each color has both a name and a distinct geometric mark (circle,
  ring, triangle, diamond, pentagon, plus, hexagon) on its segments,
  so play never depends on hue alone.
- Tap-source/tap-destination interaction using real `<button>`
  elements, so keyboard play (Tab + Enter) needed no extra code.
  Legal destinations highlight live while a tube is selected, which
  doubles as the "illegal move" indication - proactive guidance
  instead of a reactive error.
- Persists selected difficulty and best move count per difficulty; the
  active puzzle does not persist, matching the other arcade-style
  games rather than Blackjack/Minesweeper's longer-session model.

---

## `6e84af3` — Document the organic-growth roadmap: next four games

Planning/documentation only — no implementation. Freeplay has entered
Phase 7 ("Grow Organically"), and this records the concrete plan for
it rather than leaving that phase undocumented.

- `Freeplay_Project_Planning.md`'s milestones section now marks
  Phases 1-6 (foundation through PWA) complete.
- New Section 29 documents the next four games — **Color Sort, 2048,
  Flow, Solitaire**, in that order — with the reasoning behind the
  order and the design/technical constraints already known for each:
  guaranteed-solvable procedural generation for Color Sort and Flow
  (construct from a known-solvable state, don't random-then-verify),
  2048's rules and its explicit exemption from any solvability
  guarantee, and Solitaire's two deliberate choices — traditional
  (not-always-winnable) Klondike deals for v1, and reusing the
  existing `PlayingCard` system rather than building a second card
  system.
- Documents explicit architecture guardrails against premature
  abstraction across the four (no shared `PuzzleEngine`/`GridGame`/
  `SolverFramework`/etc.) — two games needing solvable generation, or
  two using a grid, is not evidence they share structure.

---

## `1fd03fc` — Fix Minesweeper flags not sticking on real touchscreens

Reported from real-phone testing: tapping a cell in Flag mode (or
releasing a long-press) briefly flagged it and then immediately
unflagged it again — flags never visibly stuck.

- **Root cause**: a touch tap fires the full Pointer Events sequence
  Minesweeper uses (down/move/up) *and* a trailing synthetic `click`
  a moment later (standard touch/mouse compatibility behavior), which
  also ran through `onClick`'s `interact()` call. In Flag mode that's
  `toggleFlag` firing twice per tap. Never caught before because prior
  testing used either mouse `.click()` or manually dispatched pointer
  events — neither triggers a browser's real synthetic click; only
  actual hardware touch (or CDP-injected touch) does.
- `preventDefault()` in the pointer handlers did not reliably suppress
  the trailing click (confirmed via diagnostic — Chromium still fired
  it for a CDP-synthesized touch). Fixed instead with an explicit
  guard: a ref set on every touch `pointerdown`, cleared by `onClick`,
  so `onClick` ignores exactly the one synthetic click that follows a
  touch interaction the pointer-event path already handled — correct
  regardless of engine-specific click-suppression behavior.
- Added `-webkit-touch-callout: none` so iOS's press-and-hold callout
  can't hijack a long-press before the timer fires.
- Verified with real touch simulation (CDP touch events): tap-to-flag
  sticks, a second tap unflags cleanly, long-press flags without also
  revealing, a quick reveal-mode tap still reveals, a move-past-
  threshold drag still cancels cleanly, and the Expert board's
  horizontal touch-scroll is unaffected.

---

## `6e47fc6` — Expand README and add MIT license

README now explains what Freeplay is, lists the four games, and
documents the available npm scripts and shared-code structure instead
of just the structure section. Adds an MIT `LICENSE` and a `license`
field in `package.json`.

---

## `8522d89` — Add PWA support: installable, offline-capable via vite-plugin-pwa

Freeplay is now installable and works offline after one online visit,
using the standard Vite PWA route (`vite-plugin-pwa`'s `generateSW`
mode) rather than a hand-authored service worker — one of the rare
cases where a new dependency is justified, since precaching, manifest
integration, and update behavior are real repeated PWA concerns, not
Freeplay-specific logic.

- Precaches the JS/CSS bundle, self-hosted Orbitron font files, and
  all icons at build time. No runtime caching rules, no API/data
  layer — the app has no backend to account for.
- `registerType: 'autoUpdate'` (skipWaiting + clientsClaim): a
  redeploy reaches an already-open tab automatically on its next load
  — no update prompt, no manual cache clearing. Verified by simulating
  a redeploy against a live preview server and confirming an open tab
  picked up the new build within about a second.
- New manifest (name/short_name/description, `display: standalone`,
  theme/background color matching the app's void background, no
  forced orientation) and a new icon set (192/512/maskable PNGs +
  apple-touch-icon), derived from one new SVG mark — a geometric
  laser-blue "F" on the void background. The prior `favicon.svg` was
  an unrelated purple abstract shape that didn't reference Freeplay or
  its established palette, so it was replaced rather than adapted.
- `index.html` gains theme-color/description meta tags and an
  apple-touch-icon link; no other markup changes.
- No safe-area (`env(safe-area-inset-*)`) handling was added — the
  viewport meta doesn't set `viewport-fit=cover`, so iOS already
  reserves notch/home-indicator space by default and there was nothing
  to fix.

Verified: offline reload and direct-URL refresh work for Home and all
four games (client-side routing intact); Orbitron loads offline with
no fallback; gameplay and localStorage persistence work fully offline;
zero console/network errors across a full mixed online+offline session
at 320/390/768/1440px. Netlify's existing SPA-fallback redirect is
untouched and unaffected, since `sw.js`/manifest/icons are real files
Netlify serves before the wildcard rule applies.

No install-prompt UI, no update modal, no IndexedDB, no push
notifications, no forced portrait orientation.

---

## `983bf6a` — Fix corner-index readability on the shared playing card

The rank/suit corner index on `PlayingCard` was already a centered flex
column, so horizontal alignment was never the actual problem. The real
bug was the rank-to-suit gap: 1cqw, which rounds to well under a pixel
at realistic hand sizes, so the suit glyph read as touching the rank on
every card. Most visible on "10" specifically, since two digit glyphs
sitting right above the icon read as more crowded than one character
even with the identical gap.

- Widened the gap to a proportionally meaningful 4cqw.
- Gave the two-character "10" rank a dedicated, modestly reduced
  size/tracking (`.playing-card__rank--ten`) so its footprint and
  visual weight land close to a single-character rank instead of
  dominating the corner.
- Verified across all 52 rank/suit combinations, both indexes, five
  card widths (42-96px), and a heavily overlapping Blackjack hand where
  only a card's corner sliver is visible. No accessible-name or
  hidden-card semantics changed.

---

## `96fcb91` — Cross-game consistency pass and Netlify deploy config

A polish pass across all four completed games (Higher or Lower, Snake,
Blackjack, Minesweeper) plus Home/GameShell, done by actually playing
through every game at 320/390/768/1440px rather than reading CSS and
guessing what "should" be shared. Deliberately conservative: most of
what the audit checked (HUD tiles, buttons, panel widths, action
terminology, decorative motifs, icon family, layout-shift, persistence,
lifecycle, accessibility, reduced motion) held up and was left alone.

- **Fixed:** a real 320px-only bug in Higher or Lower — the "Higher"
  button's CSS grid track blew out past its content's intrinsic width
  (grid items default to `min-width: auto`) and the overflow was
  silently clipped by the panel's `overflow: hidden`, cutting off the
  button's right border invisibly. A page-level horizontal-overflow
  check didn't catch it, since the clipping panel absorbs it before it
  reaches the document. Fixed with `min-width: 0` on the grid item plus
  slightly tighter padding/letter-spacing so the label fits.
- **Shared:** `.fp-result-title` (+ `--success`/`--danger`/`--info`)
  and `.fp-result-detail` in `patterns.css`. All four games had
  independently written the same font/size/weight/letter-spacing/color
  treatment for their round-end heading and detail line — genuine
  convergent duplication across all four, not a coincidence of a few
  shared properties. Each game keeps its own result markup, layout,
  and accent logic; only the text treatment moved.
- **Left alone:** the shared shell/panel-width strategy (no game is
  fighting it with overrides, so no `size="compact"/"wide"` API was
  added); action-label wording (Play Again / Deal Again / New Game are
  contextual, not inconsistent); the icon family, decorative motifs,
  and HUD styling (already healthy); Blackjack's compact lifetime-stats
  row (a different concept from a live score, correctly not forced
  into a generic HUD tile).
- Adds `netlify.toml` (build command, `dist` publish dir, SPA fallback
  redirect to `index.html`) — deployment config only, no SDKs, plugins,
  functions, or new dependencies.

---

## `cebbaf9` — Implement Minesweeper as Freeplay's fourth complete game

Minesweeper as Freeplay's fourth complete game, styled as a hazard
scanner / bomb-disposal terminal rather than a classic Windows-95
board. Pure/testable logic, no shared abstractions extracted — nothing
about this game generalized cleanly to the other three.

- **Board logic** (`logic.ts`) — pure `createEmptyBoard`/`placeMines`/
  `revealCell`/`toggleFlag`, an iterative (non-recursive, index-cursor
  queue) flood fill, and first-click safety: the clicked cell plus its
  full neighborhood is excluded from mine placement where the board
  has room, degrading gracefully (clicked cell only, then no exclusion)
  on boards too small or dense for a full exclusion zone. Mines are
  placed lazily on the first reveal, merging in any flags set
  beforehand rather than discarding them.
- **Three difficulty presets** — Beginner (9×9/10) and Intermediate
  (16×16/40) match the classic values. Expert is reshaped to **24×20
  (480 cells) at 99 mines** rather than the classic 30×16 — identical
  cell count and mine density, just a less extreme aspect ratio so it
  stays usable on a phone instead of forcing a very short, very wide
  board.
- **Input** — mouse click/right-click for reveal/flag; touch uses
  Pointer Events with a ~420ms long-press-to-flag, cancelled if the
  pointer moves past a small tolerance (so a scroll or drag never also
  fires a reveal), fully separate from the mouse handlers so neither
  path can double-fire. A Reveal/Flag mode toggle covers touch devices
  where long-press is impractical. The board also supports full
  keyboard play: arrow-key roving-focus grid navigation, Enter/Space to
  reveal, F to flag.
- **Timer** — starts on first reveal, stops incrementing (without a
  separate "paused" state) while `document.hidden`, via a plain
  `setInterval` that just skips ticking rather than tearing down and
  rebuilding around a visibility listener.
- **Persistence** — best time per difficulty only (`useGameStorage`),
  not full board/session state — a fresh page load always starts a new
  game.
- **Visual identity** — dot-matrix/grid-line board background, 2-corner
  `fp-corner-marks` framing (reused from Snake/Home rather than
  redefined), a small pennant-shaped flag and a compact core+ring mine
  glyph (no cartoon bomb), and a distinct dark "hazard void" treatment
  for the specific mine that ended the game vs. the merely-revealed
  others. Reuses `fp-panel`, `fp-btn`, `fp-hud-tile`, and theme tokens
  throughout — no new shared primitives were needed.
- Responsive board sizing is CSS-only (`minmax()` grid tracks per
  difficulty), with a horizontal-scroll fallback for Expert on narrow
  viewports — fixed a real bug where `justify-content: center` on the
  scroll wrapper made the left half of an overflowing board
  unreachable, since `scrollLeft` can't go negative.

No changes to Higher or Lower, Snake, or Blackjack, and no new shared
abstraction beyond what `GameIcons` and `PlayingCard` already cover.

---

## `5675792` — Implement Blackjack and a shared Freeplay playing-card system

Blackjack as Freeplay's third complete game, and the first to establish
shared infrastructure other card games can reuse without modification.

- **Shared playing-card system** (`src/components/PlayingCard/`) — the
  one abstraction explicitly justified here, since it's a visual/data
  representation, not speculative game logic: `types.ts` (Suit/Rank/Card
  + accessible-name helpers), `deck.ts` (pure, seedable `createDeck()` +
  Fisher-Yates `shuffle()`), four hand-authored `SuitIcon` glyphs
  (currentColor, matching the existing game-icon line language — no
  emoji, no library), and `PlayingCard.tsx`/`.css`. A card renders from
  `{rank, suit}` data, or face-down using the shared Freeplay back
  (cyan/UV-purple crosshatch, angular inset frame, glowing "FP" mark)
  when **no card data is passed at all** — the hidden dealer card's
  rank/suit never reaches the DOM before reveal. Pip layouts for 2–10, a
  large centered mark for Ace, stylized letter+icon+label composition
  for J/Q/K (no illustrated court art). Every internal element sizes via
  container-query (`cqw`) units against `--pc-width`, so one component
  scales from a packed mobile hand to a full desktop card with no
  separate variants.
- New theme tokens `--card-face`/`-2`, `--card-ink`, `--card-red` —
  cards are a pale surface, which inverts the rest of the app's
  dark-on-light contrast direction. The existing neon `--hot-pink`
  measured 2.55:1 against the pale card face; `--card-red` (#b3005c)
  measures 5.46:1.
- **Blackjack** (`src/games/blackjack/`) keeps rules local: pure hand
  scoring (ace-as-11-then-demote-as-needed, soft/hard, natural blackjack
  is specifically a 2-card 21), dealer stands on all 17s including soft,
  and a reducer over explicit round states (player-turn / dealer-reveal
  / dealer-turn / round-over). Dealer reveal and each draw are paced
  with a short `setTimeout` (collapsed to ~0ms under
  `prefers-reduced-motion`). Lifetime stats (wins/losses/pushes/
  blackjacks) persist via the existing `useGameStorage`, counted exactly
  once per round via a ref guarding by round-transition rather than by
  outcome value (so two identical outcomes in a row both count — an
  earlier, wrong version of this guard would have skipped the second).
- Table surface is a dark holographic dealer/player layout (not felt),
  with a responsive overlapping hand layout that scales card size and
  overlap by hand length, built from the existing `fp-btn`/`fp-badge`/
  `fp-bg-accent` language for controls and results.
- 84 tests total (12 shared card-system + 39 Blackjack logic, on top of
  the existing 33). Verified in-browser: every outcome type displays
  correctly (sampled over 60+ real rounds plus a targeted run for dealer
  blackjack specifically), hidden-card DOM inspection confirmed zero
  rank/suit leakage before reveal, hand overlap verified at 2/3/5/7/9
  cards with no horizontal overflow, stats persistence confirmed across
  reload, reduced-motion confirmed (~40ms resolution vs 500ms+ normal).
- Deliberately deferred: betting/chips/currency, insurance, surrender,
  splitting, double-down, multiple simultaneous hands, and difficulty
  modes — v1 is single-hand Blackjack against a dealer, nothing more.

## `56be361` — Visual personality pass: custom icons, arcade framing, radar board

Pushed Freeplay's Y2K/laser-tag identity further via geometry and
technical detailing rather than more glow, after manual review judged
the app read as a polished launcher more than a distinct arcade
interface. Background intensity is unchanged.

- Replaced all four emoji game icons with hand-authored SVGs
  (`src/components/GameIcons/`): opposing cyan/UV-purple chevrons for
  Higher or Lower, a dashed angular polyline with a filled head+eye for
  Snake (echoing its own in-game rendering), two overlapping corner-cut
  card silhouettes with a diamond pip for Blackjack, and a hot-pink
  diamond ring with orange ticks for Minesweeper (a radar contact, not a
  cartoon bomb). All four share a 32×32 viewBox, consistent line weight,
  and a stroke-linework-plus-one-filled-accent construction.
  `GameDefinition.icon` (the emoji string) is removed entirely —
  `GameCard` looks the icon up by game id instead.
- Home: the grid gained a `// Select game` / `NN games online` header bar
  over a divider, and the grid itself sits in a light frame with corner
  marks — reads as a console selection area, not a bare card list.
- `GameCard`: a small top-right corner tick, a background shift plus icon
  brightness bump on hover, and a larger icon as the primary anchor.
- Higher or Lower: a second panel corner bracket (bottom-right) and a
  small `HL-01` identifier folded into the existing round-counter line —
  no new rows, no change to the number's dominance.
- Snake: stronger grid-line and new dot-matrix board texture, a small
  "Grid 18×18" corner readout, and D-pad buttons that gained the angular
  corner-cut language, a laser-blue static tint, and a more tactile
  pressed state.
- Shared (`patterns.css`): `.fp-corner-marks` (two-corner L-bracket
  framing — Home's grid and Snake's board both use it) and a second
  corner on `.fp-panel--brackets` (top-left + bottom-right, benefiting
  every game's outer shell uniformly, not just Higher or Lower). Moved
  the panel's top-sheen from `::before` onto the element's own
  `background` so both pseudo-elements stay free for the two
  brackets — a real conflict hit while implementing this (a surface only
  has two pseudo-element slots), not a hypothetical one.
- Deliberately not added: a four-corner bracket treatment (only two
  pseudo-elements exist per surface — two opposite corners is the
  honest ceiling without extra DOM nodes), any decorative motif beyond
  corner marks and small labels, per-cell board coordinates, or any
  change to Snake's rules/speed or Higher or Lower's logic.

## `f25a829` — Add project skills and hooks for the established Freeplay workflow

Codifies patterns this project had already been following by hand,
rather than introducing new process. Prompted directly by the gap the
previous entry describes — a Snake speed tweak sat uncommitted and
un-changelogged across a turn boundary until it was noticed and asked
about.

- **Hooks** (`.claude/settings.json`): a `PostToolUse` hook runs the
  test suite after any `src/**/*.ts(x)` edit and blocks with the
  failure output if it doesn't pass. A `Stop` hook prints a non-blocking
  reminder when a turn ends with a dirty working tree.
- Both hook scripts deliberately ignore the JSON payload's `cwd` field
  and rely on their own inherited working directory — a bash-style
  POSIX path (from `$(pwd)` under git-bash) isn't a valid `cwd` for
  native Windows Node, and silently produces an error with empty
  stdout/stderr rather than a useful failure. Also fixed a
  `process.exit()`-truncates-pending-stdio-writes issue on the failure
  path (use `process.exitCode` and let the script end naturally).
- **Skills** (`.claude/skills/`): `new-freeplay-game` (the logic/hook/
  component pattern and architecture guardrails from Higher or Lower
  and Snake), `verify-freeplay-game` (the test/build/dev-server/
  Playwright/live-playtest checklist actually used after each pass),
  and `changelog-and-commit` (the format, the two-commit convention,
  and an explicit pre-completion check for this exact kind of gap).
- Loosened `.gitignore`'s blanket `.claude/` exclusion to just
  `.claude/settings.local.json` and `.claude/scheduled_tasks.lock`, so
  project-level settings/skills/hooks are shared via git rather than
  hidden from it.

## `ad297e5` — Slow Snake's starting speed based on live playtesting feedback

`BASE_TICK_MS` 140 → 190. Playing it live (via the Chrome extension,
with the user driving directly) showed the starting speed already felt
brisk before the score-based ramp-up even began. Progression (4ms
faster per food, 75ms floor) is unchanged — the run-up to max speed is
simply longer now. A reminder of why a hands-on pass matters even after
thorough automated verification: nothing in the test suite or the
Playwright timing checks could have surfaced "this feels too fast."

## `17a448f` — Implement Snake as Freeplay's second complete game

Classic Snake on an 18×18 board (chosen over the brief's suggested ~20
after actually testing cell/touch legibility at 320–390px widths).
Rendered as absolutely-positioned DOM segments over a CSS grid-line
background — no Canvas needed at this scale — inside its own
radar/tactical-display board identity, visually distinct from Higher
or Lower while still built from the shared `fp-*` primitives for chrome
(HUD tiles, buttons, badges, accent backgrounds).

- `logic.ts`: a pure state machine (`ready`/`playing`/`paused`/
  `gameOver`/`won`). A bounded (length-2) direction queue lets a player
  buffer "up then left" as two separate rapid inputs instead of losing
  the first to a stale reversal check against an already-superseded
  direction. `generateFood` enumerates free cells rather than
  rejection-sampling, so it stays correct — and terminates — even on a
  nearly-full board. 28 unit tests cover movement, every reversal/
  buffering rule, growth, food placement (including a full board),
  wall and self collision (including the legal case of moving into the
  tail cell being vacated that same tick), and scoring.
- `useSnake.ts`: a `useReducer`-driven game loop. A single effect keyed
  on `[status, score]` owns the movement `setInterval` and always
  cleans it up, so Strict Mode's mount-cleanup-mount can't double the
  tick rate and leaving/returning to the route can't leak a second
  loop — both verified in-browser by measuring actual elapsed
  time-to-collision rather than trusting the code by inspection alone.
  Keyboard (arrows + WASD + Space/P) and document-visibility auto-pause
  (deliberately does not auto-resume) live in the hook; touch swipe
  lives in the component, since it needs the board's DOM node directly.
- All three input paths — keyboard, swipe, and an on-screen D-pad —
  converge on the same `changeDirection()` call rather than each
  driving game state independently.
- Persists only the best score, through the existing
  `useGameStorage(gameId, key, initial)` hook — no new persistence
  mechanism.

Fixed a real shared bug this game exposed: `GameShell`'s panel had a
`min-height` floor but no `flex-shrink: 0`, so on a short viewport it
could be compressed below what a game's content actually needed —
and because the panel clips overflow, the excess (Snake's D-pad)
simply vanished instead of the content area scrolling to reach it.
Confirmed this fix does not reintroduce Higher or Lower's
previously-fixed game-over layout shift (still measured at 0px).

Deliberately not built: power-ups, enemies, multiple game modes,
difficulty settings, a project-wide input manager, or a generic game
loop/engine — input translation (keyboard/swipe/D-pad → direction)
stays local to Snake, same as the direction-buffering logic, until a
second game needs the identical pattern.

## `37beb9c` — Establish a reusable Freeplay visual language from the UI reference board

Extracted recurring ideas from a visual reference board (`images/ui_elements.png`
— a style guide, not an asset sheet) into a small shared CSS primitive layer
(`src/styles/patterns.css`), then proved it on Home/`GameCard` and Higher or
Lower before Snake inherits it. Higher or Lower's rules/scoring/persistence
are unchanged — only its CSS classes changed to adopt the shared primitives.

- `.fp-panel(--brackets)`: the arcade-console containment (inset surface,
  clipped corners, thin border, top sheen, one restrained corner bracket).
  `GameShell`'s panel now composes this instead of owning its own copy.
- `.fp-btn` + `--primary/--secondary/--success/--danger`: a shared button
  language (hover glow, disabled, shared high-contrast `:focus-visible`
  ring) — replaces Higher or Lower's bespoke button CSS entirely.
- `.fp-badge` + variants: outlined glowing status pills, replacing the old
  solid-fill "New Best" badge.
- `.fp-hud-tile`/`.fp-hud-label`/`.fp-hud-value`: inset digit-readout
  styling for score/stat displays.
- `.fp-label`, `.fp-divider`, `.fp-bg-accent--success/--danger`: a shared
  technical-label style, a restrained divider line, and sparing
  accent-background tints for special moments — used on Higher or Lower's
  game-over panel (danger tint on a plain loss, success tint on a new best).
- Self-hosted **Orbitron** (OFL-1.1, via `@fontsource`, bundled by Vite —
  no runtime font CDN, offline/PWA-safe) applied to headings, the FREEPLAY
  wordmark, and HUD numerals only; body/prompt/description text stays
  system sans-serif.
- Body background gained a faint fixed star/dot field and two low-opacity
  corner glows behind content — restrained atmosphere, not a scene.
- Deliberately not copied from the reference: the literal synthwave grid-
  horizon background variant (contradicts the project's own anti-1980s-
  retro direction), the full gradient/orbital logo treatment (a bespoke
  logo-design task, not a font swap), and most of the decorative-motif
  catalog (starbursts, barcode lines, hash marks, directional arrows) —
  kept to corner brackets + a divider + the background texture to stay
  restrained rather than visually dense.

## `41c57f5` — Refine shared GameShell/GameCard for touch target, contrast, and layout stability

A shell/usability review of the running app (Home + Higher or Lower, mobile
and desktop) surfaced four concrete issues living in shared code — meaning
every future game would have inherited them unfixed. This pass addressed
all four without touching Higher or Lower's rules, scoring, or persistence.

- `GameShell`'s back button measured ~41×36px; now 44×44px.
- Category label text used `--uv-purple` at 4.03:1 contrast (below WCAG
  AA's 4.5:1 for small text). Added `--uv-purple-text`, a lighter tint of
  the same hue, for text use — `--uv-purple` is kept for borders/glows.
  Measured result: 5.26:1.
- `GameShell`'s content area centered vertically, so Higher or Lower's
  number jumped ~28px when the game-over panel (taller than the playing
  controls) replaced it. Content now renders inside a fixed-floor,
  top-anchored panel — a game's leading content sits at a constant offset
  regardless of what renders below it. Measured shift after the fix: 0px,
  across playing/correct/game-over/new-best.
- Hover and keyboard focus were visually identical (same faint box-shadow
  on both). Split into a restrained hover glow plus a distinct
  high-contrast `:focus-visible` outline (new `--focus-ring` token),
  extended to `GameCard` for consistency. Mouse clicks confirmed not to
  trigger the outline (`:focus-visible`, not `:focus`).
- The same panel introduces a restrained arcade-panel containment (inset
  surface, clipped corners, thin border, subtle top sheen) that games
  render inside via `GameShell` rather than floating on bare background —
  the shared surface Snake's board can sit inside too.
- Deliberately deferred: display typography for the FREEPLAY wordmark
  (still plain system sans-serif). Judged to be a branding decision
  needing its own pass — font choice, weight, and offline/self-hosting
  implications — not a small drop-in for a shell-stability pass. Desktop
  home-page whitespace was also left alone, as instructed — expected to
  shrink naturally as the game library grows rather than being padded out
  with filler content now.

## `5cb22c6` — Implement Higher or Lower as the first complete game

The first fully playable game in Freeplay, replacing its placeholder.

- Pure game logic in `logic.ts`: fixed 1–100 range, tie-rerolling so
  every round has an unambiguous result, and guess evaluation — covered
  by unit tests in `logic.test.ts`.
- `useHigherOrLower.ts`: a hook local to this game owning round/score/
  game-over state and persisting the best score through the existing
  `useGameStorage(gameId, key, initial)` hook.
- `HigherOrLower.tsx` / `.css`: the playable screen — dominant current
  number, Higher/Lower controls, score/best display, game-over panel —
  styled with the established laser-tag/blacklight palette.
- Corrected the game's registry entry (icon, category) now that it's a
  number-guessing game rather than a card game.
- Introduced **vitest** as the project's first test runner, added only
  to test this game's pure logic.
- Everything besides the vitest dependency lives inside
  `src/games/higher-or-lower/`. No shared `ScorePanel`, `MobileControls`,
  or generic game-state framework was added — those stay deferred until
  a second and third game show what's actually common between them.

## `02e7395` — Replace generic Vite README with project-specific one

Swapped the default `create-vite` README for one describing Freeplay
itself: how to run it, and the purpose of each top-level `src/` folder.

## `fb4665b` — Scaffold Freeplay Phase 1 foundation

Initial commit. Stood up the Phase 1 foundation from the project
planning document.

- Vite + React + TypeScript app, with `react-router-dom` for routing
  (`/` home grid, `/game/:gameId` game screen).
- A `GameDefinition` type and a game registry (`src/games/index.ts`)
  so adding a game means adding one folder and one registry line.
- Shared `GameShell` component (back navigation + title) that every
  game renders inside, and a `GameCard` component for the home grid.
- `localStorage`-backed persistence: `services/storage` plus the
  `useGameStorage(gameId, key, initial)` hook, namespaced per game.
- Four placeholder game entries — Higher or Lower, Snake, Blackjack,
  Minesweeper — each a stub proving the registry/routing/shell pattern.
- Global theme (`styles/theme.css`) applying the dark/blacklight color
  palette from the planning doc's visual direction.
- Of the planning doc's proposed structure, only `GameCard`/`GameShell`
  (of the sketched components) and `Home`/`Game` (of the sketched pages)
  were actually built. `GameMenu`, `ScorePanel`, `MobileControls`,
  `Modal`, `Category`, `Favorites`, and `Settings` were left unbuilt —
  the doc itself calls the full structure flexible until real games
  reveal which abstractions are needed.
