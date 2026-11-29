# Blackhole Throne: progress

## Status (2026-11-26, v0.1.0)
Playable browser prototype, single player against 3 AI empires, pirates and 2 monsters. It is listed in the portal (`games.json` id `galaxy`) and cached by `sw.js` (cache `mg-v50-galaxy-021`).

## Planet city view (2026-11-26, unpushed)
- `surface.js` (`NTSurf`): RoK-style planet surface at the top of the Home sheet, plus a Colony sheet ("Open planet" on an owned colony's card). One small canvas, redrawn only when its signature changes (levels, queue, selection, countdown second, art arriving, size); it rides `U.refresh` so it pauses with the rAF loop when the tab is hidden.
- Buildings drawn in slots by stage (1: Lv1-4, 2: Lv5-9, 3: Lv10+), with a level badge and a scaffold + countdown/progress on the upgrading one. Tap a building to open its card; the Upgrade button is the same `{type:'upgrade'}` act() as the list. The list stays below as a fallback.
- Colonies have no buildings in the sim, so the colony view shows the ground for its type, the colony dome, and resource/garrison info.
- Art (Broz, spec locked): `art-src/surface/` holds surface-home/terran/arctic/molten/gas (1080×1440), bld-<id>-1..3 (512²), bld-scaffold and surface-layout.json (`{"hq":{"x":.5,"y":.55,"scale":1}}`, bottom-centre fractions; per-surface nesting or pixel values also accepted). Surfaces by planet: home→surface-home, rocky→terran, ice→arctic, energy→molten, gas→gas, else surface-home, else procedural. Lookup is `art/surface/` (baked WebP) then `art-src/surface/`. Building files are only probed once the layout json or surface-home exists, which keeps the 404 noise down.
- Bake: `python3 games/galaxy/tools/bake-surface.py` (surfaces 810 px wide, buildings 320 px, layout copied) writes `art/surface/*.webp`. Commit only `art/surface/`.
- HUD: compact chips (1.5k, +4) on one row with nowrap. Checked at 412 px and wider.
- Test: `/workspace/tmp/galaxy/surface-shots.js` (412×915@2.75, 915×412, 1280×800): HUD one row, tap building, upgrade, scaffold, stages, colony; screenshots in `/workspace/minigames/shots/galaxy-surface-*.png`.

## RoK-style building popups + Train popup (2026-11-29, unpushed)
- Home sheet: the buildings list and shipyard list are gone. Surface + status line (builders / shipyard queue, both tappable) + caps.
- Tap a building = radial round buttons (Info, Upgrade, Train / Research / Platforms, Speed up placeholder). Locked plot = unlock popup.
- Centered popups: upgrade (art, now → next stats, ✔/✘ requirements that jump, cost, time, big Upgrade), info (level table), Train (queue + progress, design cards row, slider with −/+ / Max, cost + time, Train; civil limits; same popup for Star Bases, replaces the old sbtrain sheet).
- Broz's btn-* and popup-frame baked to art/ui (bake-ui.py: buttons at 128 px, frame kept at 512).
- Puppeteer `/workspace/tmp/galaxy/popup.js` (radial, upgrade, red requirement jump, locked plot, train with Max/slider/queue, civil limit, Star Base train). tips/surface-shots/starbase/shots updated to the popups. SW mg-v52-galaxy-023.

## RoK-style battles + fleet controls (2026-11-29, unpushed)
- Battles are ongoing objects (`st.battles`): one exchange of fire every 1 s, 0.6× damage, focus fire, damage ∝ strength^0.7. Even fights last ~17–34 s, 2:1 ~10 s, 4:1 ~6 s. Fleets lock in place, can join (Reinforce / attack anything in it), leave (Retreat or any move = parting volley; Warp = no volley, 20% loss) and auto-warp at 30%. Passive flees, the AI pulls out when clearly losing. Bases fight per exchange (core + platforms + garrison, Weapon Battery per exchange). Reports: before/after including joiners and leavers, duration, 5-second rows with notes.
- Render: fleets face each other, beams + flashes, floating damage / kill numbers (capped), strength bars "9 → 6", ⚔ badge. Battle card with live bars, Retreat/Warp, Reinforce list (my free fleets within 90, ETA).
- Controls: tap fleet = select / tap again = deselect; with a fleet selected tap space = move (marker + path + toast), enemy fleet = attack now, enemy base = card with big Attack, own base = return there, asteroid = mine, battle badge = reinforce. Right-click / long-press = order. 26 px finger targets, fleets beat planets, planets shrink to disc + 8 px while a fleet is selected. Hint bar while a fleet is selected. Empire move orders are no longer hijacked by Aggressive auto-chase.
- `return` takes an optional target base. New actions: `join`, `retreat`. Old saves get `battles: []` and stray `f.bat` locks are cleared.
- Tests: test-sim section 13 (gradual losses, 15–40 s even fights, power decides, retreat saves survivors, move = retreat, Passive flees, reinforcements join and are reported, base retaliation per exchange + battery, 15-min game has no stalls, locked fleets don't drift, mid-battle save/load, pre-battle saves). Puppeteer `/workspace/tmp/galaxy/battle.js`: select, tap space moves, right-click / long-press moves, tap enemy attacks, mid-battle card + screenshots, report at the end. Sim cost ~0.015 ms/step over a 15-min game. SW mg-v51-galaxy-022.

## Warp Jammer research removed (2026-11-29, unpushed)
- The Jammer Array Star Base module replaces it.
- Removed from `D.RESEARCH`, the AI research order, `canWarp`, new Star Bases, and UI text.
- No other research required it, so no prerequisites changed.
- Old saves: `migrate()` drops `research.jammer`, any in-progress jammer research (not refunded) and the `jammer` flag on Star Bases. Covered by test-sim section 12.
- Research sheet header no longer says "Lab level 0 speeds research": it now says build a Research Lab (unlocks at HQ 5), Lv 1 upgrade hint, or the actual % faster.

## Civil-ship gates + Star Base levels/modules (2026-11-29, unpushed)
- Numbers are in DESIGN.md (Bases). Logic is in sim.js: `civilCheck`/`civilCount`/`civilLimit`, `sbCheck`/`sbLvCost`/`modCost`/`modEff`, `jamSlow`, `gateAt`, and acts `sbUpgrade`/`sbModule`/`sbModUp`/`sbDemolish`/`jump`. Old saves are migrated (bases get Lv 1 and empty slots; civil template designs are re-costed).
- UI: the Star Base card has a level row, 3 slots, an 8-module picker, module upgrade, and demolish with a 2-tap confirm. The fleet card shows "🚀 Jump to Star Base N" with the cooldown when parked at a gate. The shipyard list shows civil locks, limits and an Orbital Yard requirement. Tooltips: civ, sblv, mod, demolish, jump.
- Map: Star Base art by level (`art/starbase-1..5.webp`), module pips (`art/ui/mod-*.webp`), an "Lv N" badge and a dashed jammer ring.
- Art bake: `tools/bake-art.py` (top-level art-src/*.png → art/*.webp; starbase 256 px) and `tools/bake-ui.py` (mod-* and res-* icons at 64 px).
- Tests: test-sim sections for civil gates, Star Base and modules (jammer, jump, demolish, migration, AI under the limits); puppeteer `/workspace/tmp/galaxy/starbase.js`; shots `galaxy-starbase-{card,picker,mods,demolish,map,jammer}-*.png` and `galaxy-civil-locked-*.png`.

## One-tap miners (2026-11-26, unpushed)
- The asteroid card has a "Send miners" panel: up to 3 bases with warships (home first, then nearest), each with `⛏ Send from <base> (N ships, hold X)` plus `½ (n)`. One tap sends sim action `launchMine` {base, target, share}: it validates the field, picks the cheapest hulls first within the command cap (`S.minerPicks`), launches a Passive fleet and orders it to mine. Toast "Fleet launched → mining"; errors come back from act().
- Fleets already in space still get "⛏ Mine (fleet)" buttons. With no ships anywhere the card shows "🛠 Build ships first" (opens Home). The send buttons have a tip explaining the hold and the trip home.
- Tests: test-sim section 9; `/workspace/tmp/galaxy/mine-send.js` (real tap on the asteroid, long-press tip doesn't launch, send, fleet mining inside the field with cargo); shots `galaxy-mine-send-*.png`.
- Colony and construction ship art (Broz, 192 px) baked to `art/ship-colony.webp` and `art/ship-constructor.webp`.

## Tooltips + resource icons (2026-11-26, unpushed)
- One tooltip component in ui.js: a `TIPS` table keyed by `data-tip="key[:arg]"`. Desktop shows it on hover (350 ms). On touch, tapping an info target (dotted underline, not a button) shows it, and long-pressing a button (400 ms) shows it and swallows that one click, so normal taps still act at once. It hides on the next tap or after 2.5 s.
- Covered: HUD resource chips (amount, +/s and its sources, uses), speed, nav tabs, stance chips, Warp/Auto-warp, fleet stats (speed/command/power/supply), building names (what each level gives plus unmet requirements), and cost icons.
- Resource icons: Broz's `art-src/ui/res-*.png` baked by `tools/bake-ui.py` to `art/ui/res-*.webp` (64 px, from the @2x masters). Fallback is inline coloured SVGs. Costs now read "Metal 200 · Crystal 150".
- The HUD and speed button only touch the DOM when the text changes. Re-writing them every 0.25 s fired pointer boundary events and killed desktop hover.
- Test: `/workspace/tmp/galaxy/tips.js` (3 sizes; long-press doesn't act, short tap acts, auto-hide, painted icons used); shots `galaxy-tips-*.png`.

## Building progression (2026-11-26, unpushed)
- RoK-style unlocks, HQ cap and one requirement table (`BREQ` in data.js, summarised in DESIGN.md). Enforced in `act()` with errors such as "Unlocks at HQ 4", "Max = HQ level (upgrade HQ)" and "Needs Metal Mine Lv 4".
- The UI list and the city-view card share one `bldItem()` that shows Locked / Not built / Lv, unmet requirements in red, and a disabled button. The city view draws empty plots with Broz's `bld-locked` blueprint (procedural ghost fallback), a "🔒 HQ N" or "＋ Build" pill, and no level badge.
- Old saves load unchanged. The AI saves for HQ and reaches HQ 5–6 in 20 minutes (test).

## Decisions
- The sim is pure and deterministic (`sim.js`, `battle.js`, `ai.js`, `data.js`; fixed dt 0.25 s; JSON state) so it can move to a Node WebSocket server unchanged.
- Battles resolve instantly in 6 rounds with a stored per-round report (server-light). There is no real-time combat animation yet.
- Lasers beat armor and railguns beat shields (agreed in the room, same as Stellaris).
- Art: `sprites.js` is the only sprite lookup. Every id has a list of file-name aliases (checked in `art/`, then `art-src/`; `.png`, `.webp`, `.jpg`), and the first file that loads wins. Missing art falls back to procedural drawings. Planet types map to art as: rocky→terran, ice→arctic, energy→molten, gas→gas, home→planet-home. Neutral ship hulls get a faction-colour wash; pirate sprites are not tinted. The black-hole disk rotates slowly and is only drawn when on screen.
- Title lockup `art-src/logo-blackhole-throne.png` and favicon `art-src/logo-icon.png` are used when present, with a text title and portal icon as fallback.
- Timers are short for testing: buildings 4 + 3×level seconds, research 10–18 s, ships 3–16 s. Speed control 1×/2×/4×/8×.

## Tests
- `node games/galaxy/test-sim.js`: headless sim checks (balance counters, laser/railgun counters, redirect continuity, supply debuff, chase, warp losses/cooldown/jammer, colony capture, raid-only home, Star Base destruction drop, determinism, JSON round-trip).
- Browser harness (outside the repo): `/workspace/tmp/galaxy/shots.js` (puppeteer) at 461×1024@2, 915×412@2 and 1280×800. It checks touch pan/pinch, mouse drag/wheel, tap select, upgrade, designer save, mid-flight redirect by tap, battle report, save/continue, and the portal listing.

## To-do
- Online: Node WebSocket server running `sim.js`, accounts, a server-side clock (offline progress).
- Federations or alliances, rallies, shared Star Base defense.
- Carrier/fighter tuning. Corvette swarms are strong; watch the meta.
- Real cargo convoys to Star Bases (deposit is instant right now).
- Replay of a finished battle report, sound, tutorial. AI reinforcing its own battles.
- Use more of Broz's art (stars, extra planet looks, pirate base, crystal swarm, throne-station placement).

## Known issues / gaps
- City view: no pan or zoom inside the surface (the fit shows all 8 slots). Placeholder buildings are simple isometric boxes until Broz's art is baked. Colonies have no buildings in the sim yet.
- No offline progress: the sim only runs while the tab is open.
- The AI rarely attacks the player early (it waits about 4 minutes and only targets weak colonies), and it never uses custom designs or Star Bases.
- Repairs only happen for ships garrisoned at home or a Star Base (free). Colonies don't repair.
- Fleets that win sit idle where the battle happened (unless they were on a move order before). Aggressive idle fleets can chain-engage roaming pirates.
- A third empire arriving at a battle waits on top of it until it ends (no three-way battles). Multi-select of fleets is not done.
- Saves hold the last 40 battle reports (about 90–150 KB in localStorage).
- Missing optional art makes the alias loader request files that 404 (harmless, shows in the network log).
