# Blast Radius v1.0 — release candidate

Status: **release candidate, not released.** No tag has been created and nothing has been published.
The owner's device testing (`docs/blast-radius-8b-device-checklist.md`) decides Go or No-Go.

---

## Release summary

**Blast Radius** is a turn-based artillery game in Freeplay. Two tanks face each other across a
battlefield that every shot reshapes. Aim, judge the wind, and destroy the other tank, or outlast
it.

- **One player or two.** Play the computer, or a friend on the same device, taking turns.
- **Ten computer levels.** From Recruit (1–2) through Gunner, Veteran and Ace to Warlord (9–10). The
  level chosen applies from the next match, and your record is kept per level.
- **A battlefield you destroy.** Blasts carve craters; ground left with nothing under it crumbles;
  tanks fall and take damage. Soil cuts easily, while rock and reinforced ground resist.
- **Wind.** Pushes every shot sideways, light ones more, and shifts a little between turns.
- **Six battlefields:** Rolling, Flats, Mountains, Valley, Cliffs and Badlands, or a random one.
- **Six weapons.**
  - Basic, always available: **Mortar** (a slow, high lob with a big blast), **Spike** (fast and flat, bores
    through rock and armour) and **Scatter** (splits into five at the top of its arc).
  - Premium, bought one round at a time: **Heavy Mortar** (a huge crater at short range),
    **Breacher** (cuts rock and armour like soil) and **Dirt Bomb** (raises a mound of soil instead
    of cutting).
- **Gems and mining.** Gems lie in the ground; a shot collects whatever its blast digs out. Both
  sides have the same deposits, mirrored. Mining is optional.
- **Shop and fortifications.** Spend gems on premium rounds or on fortifications: an **Earthwork**,
  a **Wall** or a **Bunker** round your tank. Buying never ends your turn; building does (except in
  Round 0).
- **Round 0: deployment.** Before the first shot, each side has 8 gems. Each places its tank and
  buys and builds in secret, with Undo. Neither sees the other's choices until both are ready.
- **A match lasts at most 60 turns** (30 each). Then the healthier tank wins; equal health is a draw.
- **Saved as you play.** Leave or reload and the match resumes where it was, including a shot that
  was in flight. **Rematch** starts a new battlefield. Solo results are recorded per level.
- **Controls.**
  - Touch or mouse: drag on the field to aim, or use the ◀ ▶ and − + buttons (hold to repeat).
  - Keyboard: arrows aim (Shift for steps of 5); Space or Enter fires; 1–6 or W picks a weapon;
    B opens the Shop; Z undoes in Round 0.
  - **How to play** is built in.
  - Screen-reader announcements cover turns, health, gems, wind, aim, purchases and results.
- **Screens.** Phones in portrait and landscape (from 320 px wide), foldables closed and open,
  tablets and desktops. It installs as part of the Freeplay app and works offline after the first
  visit.

---

## Final verification (Phase 8c, on the release build)

| Check | Result |
| --- | --- |
| Full test suite | **932 passed**, 10 skipped. The skips are the opt-in AI report generators (`VITE_AI_REPORT`), not tests. |
| Golden replays: saved matches under rules 1–9 | **19/19 pass**. Old saves still load and replay identically. |
| Type-check / lint / production build | Clean. Lint shows one old warning (`index.tsx` exports a definition beside the component, as every game does). |
| **Browser regression** (`npm run test:browser`): mid-flight reloads | **11/11 pass.** It covers a person's shot, a computer's shot, and a match-ending shot each way: rounds, turns and win/loss records each counted once. **Proven to catch the defect:** with the pre-fix code it fails 5 checks. |
| Full reload suite (8b driver, 21 checks) | **21/21 pass** on the release candidate. |
| Complete matches on the release candidate | Solo level 4 on Cliffs (Victory); two players on Mountains at 390×844 (Player 1 wins). Each covered deployment with buying and building, battle, the result, and the record counted once across a reload. Plus 8b's 10 browser and 72 headless matches. |
| Round 0 shop, Undo, bunker lock, level slider mid-match | Pass. |
| Development cheats in the production bundle | **None.** Gem grants, ground edits and seed loading are no-ops; none of their messages are in the bundle; no stray files (18 files). |
| PWA | Service worker active. Offline reload loads the game and resumes the same match; Home loads offline. |
| Home card text | Updated from "(In development: battlefield sandbox.)" to the final description. |

---

## Known issues

### Blast Radius

| Severity | Issue | Notes |
| --- | --- | --- |
| Minor | **Round 0 choices are lost on reload until Ready is pressed.** Verified on the release build: in solo (or for Player 1), a reload before Ready loses the tank position, purchases and built fortifications, and starts a **new battlefield** (new seed, new wind), because nothing is saved until Ready. In two-player, once Player 1 is ready, a reload while Player 2 drafts keeps Player 1's orders and the battlefield, but loses Player 2's whole draft. Player 2 gets the cover screen again. | Nothing committed is ever lost, and no resource is duplicated. Round 0 takes under a minute to redo. Not fixed for v1.0. |
| Minor | **The weapon choice resets on reload.** It goes back to the Mortar (re-verified: Spike → Mortar). | Accepted in 7f. Premium rounds held are kept. |
| Minor | **One long frame when a Heavy Mortar lands**, under 6× CPU throttling only: one 67 ms frame. A key pressed during it waits up to 72 ms but isn't lost, and turns aren't delayed. None at normal speed (17 ms worst). | Accepted in 8a. Revisit only if the Fold shows a visible hitch (checklist F1–F2). |
| Minor | **Not yet tested on physical devices.** Touch, the Fold's two screens, rotating and folding mid-match, app switching and performance have only been tested in Chromium emulation. | Checklist A–F, by the owner. **Not passed until reported.** |
| Minor | **Not yet tested with a real screen reader.** What the page announces was recorded and reads correctly, but no actual NVDA or Narrator speech was checked (NVDA isn't installed here). | Checklist H, by the owner. **Not passed until reported.** |
| Cosmetic | The touch-target script reports How to play's section headings as having no hit area when they're scrolled out of view inside the panel. | A measurement artefact of the script, unchanged since 7f. |

### Shared Freeplay (not Blast Radius)

| Severity | Issue |
| --- | --- |
| Minor | The Home page's "Insert coin" and the game cards' attract text **blink forever** (WCAG 2.2.2 asks for a way to stop it). Reduced motion stops them. The in-game "Free play" credit was made static in 8a. |

There are no Blockers and no open Major defects. The one Major defect found in testing (a reload
during a shot took it back) was fixed in 8b and is now guarded by `npm run test:browser`.

### Deliberately not in v1.0
Not advertised, not present: a practice mode, more advanced Dirt Bomb tactics for the computer,
and further weapons.

---

## Running the release candidate on your phone and PC

The release candidate is the current `master`. Build it once on the PC:

```powershell
npm run build
```

**PC:** serve it and open it in Chrome or Edge.

```powershell
npm run preview
```

Then open <http://localhost:4173/game/blast-radius>. Offline mode and installing the app work here,
because `localhost` counts as secure.

**Galaxy Z Fold 8: quick touch testing over Wi-Fi.** The phone must be on the same network as the
PC.

```powershell
npm run preview -- --host
```

Open the **Network** address it prints (for example `http://192.168.x.x:4173`) in Chrome on the
Fold. If Windows asks about the firewall, allow private networks.
- Over plain `http://` to the PC's address, the browser won't run the service worker. **Installing
  the app and offline mode can't be tested this way**; everything else can.

**Fold 8: the full release candidate, including install and offline.** Use USB port forwarding, so
the phone sees the server as `localhost`:
1. On the Fold, turn on Developer options → USB debugging, and connect it to the PC by USB.
2. On the PC, run `npm run preview`, then open `chrome://inspect/#devices` in Chrome.
3. Click **Port forwarding…** and add port `4173` → `localhost:4173`. Tick *Enable port forwarding*.
4. On the Fold, open `http://localhost:4173/game/blast-radius` in Chrome. Install it from the menu
   to test the app (checklist E5).

Before your checklist run, check that the Home card says "Play the computer or a friend." If it
doesn't, you're looking at an older build or cached app: reload once while online.

**Netlify:** the project deploys from `netlify.toml`. I can't see whether the Netlify site
auto-deploys each push to `master`. If it does, the 8a–8c commits are already on the public site.
Check the Netlify dashboard. If you want v1.0 to go public only on approval, switch auto-publishing
off (or lock the published deploy) before the next push.

---

## Version and release procedure (after your approval only)

- **Version:** Blast Radius **1.0.0**. Freeplay's own `package.json` version (`0.1.0`) is a
  placeholder for the whole arcade and isn't changed.
- **Tag:** `blast-radius-v1.0.0`. This is an annotated tag on the release commit, the first tag in
  the repository.

When you approve:
1. Record your device-test results in `docs/blast-radius-8b-device-checklist.md` (or a short note),
   and fix any Blocker first.
2. Make sure `master` is clean and pushed. Run, all passing:
   ```powershell
   npm test
   ```
   ```powershell
   npm run test:browser
   ```
3. Add a changelog entry for the release, and commit it.
4. Tag that commit and push the tag:
   ```powershell
   git tag -a blast-radius-v1.0.0 -m "Blast Radius v1.0.0"
   ```
   ```powershell
   git push origin blast-radius-v1.0.0
   ```
5. Publish: if Netlify auto-publishing is off, publish the deploy of the tagged commit. Then open the
   live site, check the Home card and play one turn.
6. After release, play and collect feedback; fixes go in as `blast-radius-v1.0.x`.

---

## Go / No-Go

**Recommendation: Go, conditional on your device testing.**
- Every automated check passes, and the one Major defect found is fixed and permanently guarded.
- The remaining issues are Minor, documented and understood. None loses committed progress or
  duplicates anything.

**No-Go (fix first) if your testing finds any of these:**
- a control you can't use or reach on the Fold, in either screen or orientation;
- a match you can't finish;
- lost or duplicated progress after a reload, a fold, or switching apps;
- a hitch at a large explosion that freezes the game noticeably (about half a second or more) or
  loses touches;
- a screen reader that stays silent on turns or results, or talks over itself badly.

Anything smaller goes into the post-release feedback list for 1.0.x.
