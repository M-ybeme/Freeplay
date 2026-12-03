# Blast Radius — Phase 8b report: gameplay and device verification

Scope: test and stabilise the finished game. No features, no balance changes, no physics changes.
Everything here ran on the production build (`vite build` + `vite preview`) unless marked
otherwise. Machine: Ryzen 7 7800X3D, Windows 11, Chromium 1243 (Playwright).

**No physical-device test has been run.** The Fold 8 and desktop checks are in
`docs/blast-radius-8b-device-checklist.md`, for you to run; nothing in it counts as passed yet.

Severity: **Blocker** / **Major** / **Minor** / **Cosmetic**, as in 8a. "Verified" means reproduced
or measured; "suspected" means reasoned but not reproduced.

## 1. Complete matches

### In the browser, production build, played through the real UI (10 matches)
The "person" side is the game's own planner run on the saved match. Its moves are made with real
key presses: Shop (B, 1–9, Enter), weapon keys, arrows and Space. Round 0 includes buying and
building. After every turn the save is checked: gem ledger, holding limits, tank positions,
save/restore. At the end the page is reloaded to check that the result and record don't change.

| Match | Map | Viewport | Result |
| --- | --- | --- | --- |
| Solo, level 1 | Rolling | 1280×800 | Victory in 12 turns |
| Solo, level 3 | Valley | 1280×800 | Defeat in 13 turns |
| Solo, level 5 | Mountains | 1280×800 | Victory in 10 turns |
| Solo, level 7 | Badlands | 1280×800 | Victory in 8 turns (4 health left) |
| Solo, level 7 | Flats | 768×1024 | Victory in 6 turns |
| Solo, level 10 | Cliffs | 1280×800 | Defeat in 5 turns |
| Solo, level 10 | Flats | 390×844 | Defeat in 7 turns |
| Two players | Valley | 1280×800 | Player 1 wins in 12 turns |
| Two players | Badlands | 1280×800 | Player 1 wins in 6 turns |
| Two players | Rolling | 390×844 | Player 1 wins in 4 turns |

No stalls, no refused or invalid actions, and no console errors. Every solo record was counted
once and was unchanged after a reload. The Round 0 cover screen between players worked in all
three two-player matches.

### Headless, the game's own functions (60 + 12 + probes)
- **60 computer-vs-computer matches:** 5 pairings (2v2, 5v5, 10v10, 1v10, 10v1) × 6 maps × 2 seeds.
  Invariants were checked after every deployment and every turn: purse + spent = collected + start
  gems; holdings within limits; health 0–100; tanks on the field, supported, not inside the ground,
  not still falling; turns alternating; a result whenever a tank is destroyed or the limit is reached;
  and a save → JSON → restore round trip identical to the live match. **0 problems.** Every match
  ended by a kill (average 6.2 turns, longest 17). The longest run of turns with no damage was 7.
  Planning took at most 92 ms per turn.
  - Seen in these matches: 202 Mortar, 169 Spike and 39 Scatter shots, and 21 Heavy Mortar shots;
    walls, earthworks and bunkers built in Round 0; 50 collapses, 130 falls and 16 shots off the field.
- **12 "variety" matches:** scripted players that cycle through every weapon and every fortification
  *in battle*. That's 30 Breacher, 34 Dirt Bomb and 41 Heavy Mortar shots, plus 38 earthworks,
  28 walls and 6 bunkers built mid-match. They saved and resumed every few turns. **0 invariant
  problems.** The only refusals were the game correctly refusing the script's own over-buying (a
  second bunker while holding one; buying with too few gems).
- **Turn limit and draws:** two harmless players on each map reach turn 60. Equal health gives a draw
  (4 maps). Unequal health, after a harmless shot clipped a peak (mountains, badlands), goes to the
  healthier tank. A match with one big hit and no kill was won on time by the healthier tank.

## 2. Save and reload

Production build; each case checked against the saved match itself.

| Reload or leave during… | Result |
| --- | --- |
| Round 0, drafting (before Ready) | The draft isn't saved. The reload returns to the start of Round 0 with nothing bought. Because the match isn't saved yet, the reload also draws a **new battlefield** (see the issues). |
| The computer deploying | Player 1's orders kept once; the computer deploys once; the battle starts. |
| The computer planning | It plans again and plays **exactly one** turn (log +2 across the person's and its turn). |
| Leaving for Home during the computer's turn | Nothing happens while you're away; it plays once when you return. |
| **A shot in flight** | **Was a defect, now fixed (see below).** Now: the shot has landed, the round is used, the turn has passed, and the result is identical to an uninterrupted shot. |
| Right after a shot (the pause) | The turn has passed once. |
| A battle purchase | Kept once: gems −4, one wall, one log entry. |
| A build settling | Built once, or still held; never both, never lost. |
| The winning shot in flight (yours) | Victory shows; the win is recorded **once**, and stays once over two more reloads. |
| The computer's winning shot in flight | Defeat shows; the loss is recorded **once**. |
| After the match | Result and record unchanged by reloads (all 10 browser matches). |
| Rematch; 1P ↔ 2P while the computer thinks; rapid 1P/2P/1P | Each a clean new match; no stray computer shot into it; no console errors. |
| Offline (service worker) | The game and Home load offline; the same match resumes. |

**Replay and compatibility.**
- The log format is unchanged; the fix only changes *when* the match is written.
- `golden.test.ts` (fixtures for rules 1–9) passes. Every headless match round-tripped through
  save/restore after every step.
- A forged save with a shot logged after the result is rejected: "the match was already over".

## 3. Exploits and edge cases

Probed through the game's own functions, and in the browser where it's a UI matter.

| Probe | Result |
| --- | --- |
| **Reload to take back a shot** | **Exploit, fixed.** See "Fixed" below. |
| Buy past a hold limit (Round 0 and battle) | Refused: "You can hold 2 at a time: fire one first." Purse unchanged. |
| Buy without enough gems | Refused for every item dearer than the purse. Purse never goes negative. |
| Build without holding one; build twice | Refused ("Buy a wall first"); stock goes down exactly once per build. |
| Buy or build during Round 0's battle phase, or after the result | Refused ("Deployment isn't over yet", "The match is over"). |
| Premium rounds | Each shot uses exactly one. An empty premium weapon can't be chosen, and a forced one fires the basic weapon. |
| Sealed in a bunker plus two Dirt Bombs on itself | Not invulnerable. A level 10 player broke through on the first shot on all 3 maps tried (83–100 damage). |
| Invalid tank positions | Never, in 72 matches checked every turn: unsupported, inside the ground, off the field or still falling. |
| Endless matches / AI loops | None. The turn limit always ends a match; no repeated plan stalled a turn. |
| Wrong player acting | Logic functions always act for the player whose turn it is. In the browser, Fire is never enabled on the computer's turn (checked every turn of 7 solo matches), and keys do nothing while it plays (7f check, re-run). |
| Controls that block progress | None found: every match reached a result through the normal controls. |

## 4. Fixed

| # | Severity | Issue | Fix |
| --- | --- | --- | --- |
| 1 | Major | **Reloading during a shot took it back.** The match was saved only when a shot or build *finished*. Reloading or leaving before then restored the turn, the premium round and the aim. So in solo you could watch a shot, reload before it landed, and re-aim. Verified: 0.7 s into a Heavy Mortar, the reload restored the round and the turn. | `useBlastRadius.ts`: the match is saved the moment a shot or build starts (its log entry is already in), so a reload replays it to the end. A solo result is recorded once even if the page goes mid-flight: a small marker (`freeplay:blast-radius:unrecorded`: seed + log length) holds until the result is counted, and a finished match loaded with that marker is recorded on load. Old saves have no marker, so they're never counted twice. Verified in the browser: both sides' winning shots, and repeated reloads. There's no unit test, because the project has no React test tooling and adding it would be new scope. The reload script is the check. |

## 5. Performance (production build)

Two runs per case at 375×812 (DPR 2) and 1440×900. Frame intervals cover Fire until 1.2 s after the
shot ends. Key presses were made every 40 ms through the shot, measuring how long each waited.
"Fire → next turn" is how long until the next turn's controls are live.

| | 1× | 6× CPU throttle |
| --- | --- | --- |
| Worst frame, all 8 shots (Mortar, Spike, Scatter, Heavy Mortar, Breacher, Dirt Bomb, collapse, fall) | 17 ms | 17–34 ms, except Heavy Mortar |
| Heavy Mortar impact | 17 ms | **one** 67 ms frame per shot |
| Key-press wait, worst | 3 ms | 7–28 ms; 46–72 ms during the Heavy Mortar frame |
| Fire → next turn | shot + 1.24 s | shot + 1.25–1.35 s |

- The spike is **isolated**: one frame, at a Heavy Mortar's impact, and only under throttle. Nothing
  else, including collapses and falls, goes over 34 ms.
- **It doesn't interfere with play.** A key pressed during that frame is handled 46–72 ms late
  instead of being lost. Controls are inactive during a shot anyway. Turn handover is within 0.1 s
  of the 1× timing.
- 8a's profile still applies: the frame is `carveBlast`'s terrain work. **Accepted as a known issue**,
  per the 8a ruling, unless your device test (checklist F1–F2) shows a serious hitch.
- No physics or worker change was made.

## 6. Browser and accessibility

- **Keyboard-only match** (7f script, re-run at 1440×900 and 812×375): all checks pass.
- **Battlefield size:** identical to 7f on all 13 viewports.
- **Round 0 details:** all 6 items bought and undone (refunded), the bunker locks the tank ("Your
  bunker holds your tank in place: undo it to move."), and Undo frees it.
- **Level slider mid-match:** this match stays at its level ("Level 7 from the next match").
- **Production bundle:** no dev strings or stray files (18 files); service worker active; offline
  load works.
- **What a screen reader is given** (live regions and accessibility tree recorded through a solo match):
  - turns: "Your turn. Your last shot: Heavy Mortar, 51° right, power 55, wind 2 right (now 4 right).",
    "The computer is thinking…", "The computer fires the Mortar.";
  - health, gems and wind in the HUD: "You · turn 100 health 5 gems, 1 Heavy Mortar round …
    Computer (Level 1 · Recruit) 100 health 8 gems Wind 3 of 10, blowing right";
  - aim, once after it settles: "Angle 51 degrees, right; power 55";
  - purchases: "Bought a heavy mortar round for 3.", "You buy a wall for 4; 1 gem left.";
  - results: "You collect 4 gems.", "You: direct hit, 30, 8 from the fall.";
  - the end: "Computer: direct hit, 18. Computer destroyed! You win!". The result panel is read as
    Victory / Level / Your shots / Health, and focus lands on "Rematch on a new battlefield".
- **Not done: real screen-reader speech.** NVDA isn't installed here, and Narrator offers no
  transcript I can read. Installing NVDA would install software and take over audio and keyboard on
  your machine, so I didn't. It's section H of your checklist.

## 7. Issues

| Severity | Status | Issue |
| --- | --- | --- |
| Major | **Fixed, verified** | Reloading during a shot or build took it back (re-aim exploit). |
| Minor | Verified, accepted (8a) | One 67 ms frame at a Heavy Mortar's impact at 6× throttle. None at 1×. Input is delayed, not lost. |
| Minor | Suspected | That frame may be a visible hitch on the Fold. Needs checklist F1–F2. |
| Minor | Not verified | Real screen-reader speech (NVDA/Narrator). Checklist H. |
| Minor | Not verified | Physical touch, the Fold's screens, rotation and folding mid-match, app switching. Checklist A–F. |
| Minor (reclassified in 8c) | Verified, not changed | Reloading in Round 0 *before Ready* loses the draft. 8c verified: in solo, or for Player 1, the tank position, purchases and built fortifications are lost and a **new battlefield** starts; in two-player, Player 2's draft is lost while Player 1's orders are kept. Nothing committed is lost. See `docs/blast-radius-v1.0-release.md`, Known issues. |
| Cosmetic | Measurement note | The touch-target script reports Help section headings scrolled out of Help's own scroll area as "0×0 hit". Its probe point lands outside the scroll box. No change since 7f. |
| — (shared Freeplay) | Known, not Blast Radius | Home's "Insert coin" and the game cards' attract text blink forever (WCAG 2.2.2). Reduced motion stops them. Recorded separately; checklist I1. |

## 8. Recommendation

The game is **ready for release-candidate preparation (8c), pending your device results.**
- Every scripted and browser match finished correctly.
- Save/reload is now sound at every point tested, and no resources or records were duplicated.
- The one exploit found is fixed.
- The only performance issue is the accepted, isolated impact frame.

What could still change this: a serious hitch or touch problem on the Fold (checklist F, A–B), or
silence and double-speaking with a real screen reader (checklist H).

## Tools
Throwaway, kept out of the repo:
- `br8b/lib.ts`: invariant checks, save round trip, match fingerprint;
- `br8b/matches.sim.ts`: computer-vs-computer matrix;
- `br8b/probes.sim.ts`: turn limit, shop, exploit and variety probes;
- `br8b/play.sim.ts`: browser matches through the real UI, planner-driven;
- `br8b/reload.sim.ts`: reload and leave at each phase;
- `br8b-perf.mjs`: frames, input delay and turn timing;
- `br8b-a11y.mjs`: live regions and accessibility tree through a match;
- `br8b-extra.mjs`: Round 0 details, level slider, offline, bundle.
