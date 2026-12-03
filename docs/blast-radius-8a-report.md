# Blast Radius — Phase 8a report

Scope: tooling and readiness work found during Phase 7. No gameplay, balance or physics changes.
Machine for all timings: Ryzen 7 7800X3D (8 cores, 16 threads), Windows 11, Chromium 1243 (Playwright).
No physical phone, tablet or Fold was used in 8a; that is 8b's job.

Severity: **Blocker** = can't ship; **Major** = a player can't do something, or the build is wrong;
**Minor** = worse than it should be; **Cosmetic** = polish.

## Done

### 1. Test-on-edit hook (`.claude/hooks/test-on-edit.mjs`)
Before: every source edit ran the full suite with a 30 s limit, while the suite took 35–60 s, so
most edits reported a false failure.
- An edited test file runs just that file. Any other source file runs `vitest related <file>` in the
  `unit` project (the tests that import it, without the heavy AI simulations).
- Limit 90 s. The slowest focused run measured about 18 s (an edit to `logic.ts` or `shot.ts`,
  13–14 files). A timeout has its own message and is not reported as a test failure.
- Verified: exit 0 on passing runs (2–18 s); exit 2 with the failure output when a test was
  deliberately broken.
- The full suite stays an explicit step: `npm test` (everything), `npm run test:quick` (unit only),
  `npm run test:sim` (AI simulations only).

### 2. Suite reliability (`vite.config.ts`, test files)
- Two Vitest projects, `unit` and `sim`. `sim` holds `ai`, `ai-report`, `aiTactics*`, `aiCurve`,
  `aiEconomy` and `deployAi`. All the heavy simulation coverage is kept; nothing was removed or
  loosened.
- `aiTactics.test.ts` was the long pole: 40 s alone and 55 s under parallel contention. It's now
  split three ways (`aiTactics.test.ts`, `aiTactics.l5.test.ts`, `aiTactics.l10.test.ts`) with its
  helpers in `aiTactics.shared.ts`.
- The two wall-clock speed checks in `terrain.test.ts` and `materials.test.ts` take the best of
  three passes, so one slow pass on a busy machine can't fail them. Their limits are unchanged.
- Results: full suite 57 s → 35–38 s. Five back-to-back runs: 932/932 each time. With 8 and with
  16 threads kept busy: 42 s, all passing. Worker counts 8/12/16 gave 38/33/36 s, so the default
  stays.

### 3. Dev cheats out of the production bundle
The dev-tools panel was already removed from production (`import.meta.env.DEV`). But the hook still
shipped working `grantGems`, `edit` (ground editing) and `loadSeed` functions.
- `useBlastRadius.ts`: in production, `grantGems` and `loadSeed` are no-op functions, and `edit`
  returns at once. Vite replaces `DEV` with `false`, so their bodies are removed from the bundle.
- `Battlefield.tsx`: the "Development tools are on" label is DEV-only as well.
- Verified in the built bundle: none of "is given", "Development tools", "Nothing there to destroy",
  "already solid" or "br-debug" appear. `grantGems` and `loadSeed` compile to the shared no-op.
- Verified in the dev server: the panel shows, "Give Player 1 10 gems" works ("Player 1 is given 10
  gems."), and a Large crater edit works ("Ground changed.").
- Not changed, and not a shortcut: replaying a saved match still accepts `edit` and `grant` log
  entries. Old saves and the golden tests need this. Writing those entries means hand-editing
  localStorage, which is open to anyone in their own browser anyway.

### 4. Static "Free play" credit (`GameShell.css`)
The infinite blink is removed, along with its keyframes and the reduced-motion override that only
existed to stop it. There's no new setting. The colour and glow are unchanged.
- Checked on all 16 game pages: the credit reads "Free play", `animation-name: none`, opacity 1,
  colour rgb(140, 255, 0), and no running animation targets it. The shell's one-shot power-on and
  flicker still run, and each game's own animations are unaffected.

### 5. Frame spikes at 6× CPU throttle: profiled, not changed
Method: a Chrome trace (timeline, GC and CPU samples on one clock) over a real shot, from Fire until
1.5 s after it ends. Every main-thread task over 50 ms is split by where its CPU samples land.
This used an **unminified production build** (same code as the shipped bundle, readable names) and
the dev server for comparison. Shots: Scatter, Heavy Mortar and a cliff collapse. Viewports
375×812 and 568×320 at DPR 2, 3 runs each.

| Build | Throttle | Long frames per shot (>50 ms) | Worst frame | Where the long-task time goes |
| --- | --- | --- | --- | --- |
| production | 1× | 0 | 33 ms | — |
| production | 6×, Scatter | 0 | 33 ms | — |
| production | 6×, Heavy Mortar | 1.0 | 67 / 83 ms | terrain 81–83%, shot.ts 11–14%, browser 3–4%, GC ≤2 ms |
| production | 6×, collapse | 0–1.3 | 50 ms | terrain 72–75%, shot.ts 13–16%, GC 1–2 ms |
| dev server | 6× | 3.3–5.0 | 100–133 ms | React dev-mode rendering (`jsxDEV`) 60–75%, terrain ≤15% |

- **Cause:** one frame, the moment a heavy shell lands. Inside it is `carveBlast` (terrain.ts):
  where hard ground is within reach, it traces a ray from the blast to every cell in the radius,
  roughly r³ work. The top functions are `pathCost`, `cellAt` and `carveBlast`, then
  `collapseLoose` and `explode`. Rendering is 0–3 ms; GC is at most 2 ms, a single minor GC; the
  browser's own work is 2–3 ms.
- **The 7d numbers were inflated by dev mode.** The "1–3 frames over 50 ms, up to 100 ms" from 7d
  came from the dev server, where React's dev-only rendering dominates. Production has at most one
  long frame per heavy shot.
- **At normal speed** this machine never goes over 33 ms (two frames' time), on any shot.
- **Effect on real hardware (judgement, not measured on a device):** 6× on this CPU is roughly a
  low-end phone. There, a Heavy Mortar impact would hold one frame for about 70–85 ms, at the
  instant of the explosion, which is when the flash and shake hide it best. Flight and the settle
  afterwards stay at 60 fps. Mid-range phones should be well under that.
- **No physics or worker change made.** The evidence points at one function. If 8b's device test
  shows a visible hitch, the fix is to make `carveBlast` give the same result faster: the golden
  replays and terrain tests pin that result exactly. Moving it to a worker or spreading it over
  several frames isn't warranted.

## Issues

| Severity | Status | Issue |
| --- | --- | --- |
| Major | Fixed, verified | The production bundle had working gem-grant, ground-edit and seed functions on the game hook. |
| Minor | Fixed, verified | The hook's 30 s limit reported false failures after most edits. |
| Minor | Fixed, verified | The suite took 57 s, with one 40–55 s file; it's now 35–38 s and stable under load. |
| Minor | Fixed, verified | The shell's "Free play" blinked forever on every game page (WCAG 2.2.2). |
| Minor | Verified, not changed | One 50–83 ms frame per Heavy Mortar impact at 6× throttle (production). None at 1×. |
| Minor | Suspected | On a low-end phone that frame may show as a brief hitch at impact. Needs 8b's device play-through. |
| Cosmetic | Seen, out of scope | The Home page's "Insert coin" (1.6 s) and the game cards' attract text (900 ms) also blink forever. Reduced motion stops both. These aren't Blast Radius pages, so this is noted only. |
| Cosmetic | Seen, out of scope | `HowToPlay` re-renders with every game render while closed. It's costly only in dev mode (the dev numbers above), with no measurable cost in production. |

## Not done in 8a
- The existing explicit per-test timeouts in the simulation tests still have no comment explaining
  their values.
- `ai.test.ts` is now the longest file (about 34 s in parallel). Splitting it would shorten the
  suite further; it's not needed for reliability.

## Tools
Throwaway scripts, kept out of the repo:
- `br8a-prof.mjs`: trace, CPU-sample attribution and frame intervals per shot;
- the bundle grep;
- the 16-page credit check.
