# Blackhole Throne: design (v0.1.0 prototype)

Galaxy strategy in the style of Rise of Kingdoms with a Stellaris-lite ship designer. The title lives in one constant: `TITLE` in `data.js`.

## Architecture
- `data.js`: all numbers (hulls, modules, buildings, research, factions, config).
- `battle.js`: the design compiler (design → stat block, run once on save) and `round()`, one exchange of fire. sim.js runs ongoing battles with it; `fight()` (6 instant rounds) is kept for balance tests.
- `sim.js`: the authoritative game state. It is pure (no DOM), deterministic from its seed (mulberry32 RNG kept in `state.rng`), and ticks at a fixed `dt` of 0.25 s. State is plain JSON. Every command goes through `act(state, owner, action)`.
- `ai.js`: the AI empire brain. It uses the same `act()` as the player.
- `sprites.js`, `render.js`, `ui.js`, `main.js`: the browser side (canvas, HUD, input, loop, localStorage save).
- Later: run `sim.js` on a Node WebSocket server and send it player `act()` messages. The client only renders.

## Map
- 200×200 units: 4 fixed home worlds (one for the player, three for AI empires) and about 40 planets. Rocky planets give Metal, ice planets Crystal, gas giants Gas, and molten planets Energy. There are also 18 asteroid fields to mine and a black hole in the centre (scenery for now).
- Neutrals: up to 4 pirate fleets roam and respawn. They hunt weaker fleets and sometimes raid undefended colonies. Two monsters (Void Leviathan and Star Kraken) roam slowly and drop big loot.

## Bases
| | Home world | Colony | Star Base |
|---|---|---|---|
| Where | fixed, never moves | free planet | empty space (not near planets) |
| Made by | start | Colony Ship | Construction Ship |
| Resources | buildings (2 + 2×level per second; Lv 0 = none) | +5/s of its planet type | none |
| Defeat | raided (15% of resources stolen), never captured | captured by empires (pirates only raid) | destroyed, never captured; drops 50% of stored supplies |
| Defense | 1 platform per Orbital Defense level | 1 platform | core (artillery/railgun/laser) + 2 platforms |
- Buildings: HQ, Metal Mine, Crystal Refinery, Gas Extractor, Fusion Plant, Shipyard, Research Lab, Orbital Defense. Upgrades run on short timers. Only one upgrade runs at a time.
- RoK-style progression (`data.js` `START_BLD`, `BUILD[b].unlock`, `BREQ`, `BMAX` 15; enforced in `sim.act` via `bldCheck`, which the UI also uses):
  - A new game starts with HQ, Metal Mine and Crystal Refinery at Lv 1. The rest unlock by HQ level: Gas Extractor at 2, Fusion Plant at 3, Shipyard at 4, Research Lab at 5, Orbital Defense at 6. An unlocked building is built from Lv 0 to 1 at its Lv 1 cost. At Lv 0 it gives nothing (no output, no speed bonus, no defense platforms).
  - No building may go above the HQ level.
  - HQ requirements (to reach level L): 2 metal 1 · 3 crystal 2 · 4 metal 3, gas 2 · 5 metal 4, energy 3 · 6 shipyard 4, crystal 5 · 7 metal 6, lab 5 · 8 crystal 7, defense 5 · 9 shipyard 8, gas 7 · 10 lab 9, energy 8 · 11 metal 10, defense 9 · 12 crystal 11, shipyard 10 · 13 lab 12, gas 11 · 14 energy 13, defense 12 · 15 shipyard 14, metal 14. Every requirement is at most L−1, so there is no deadlock (tested).
  - Other buildings: Shipyard 10 needs Lab 8, Lab 10 needs Fusion Plant 9, Orbital Defense 8 needs Shipyard 7.
  - Ships can still be built at Shipyard Lv 0 (base speed). Only the speed bonus needs the building.
- Colony cap = 1 + floor((HQ−1)/2), +1 each from Colonial Admin I and II.
- Star Base: up to 2. It works as a supply depot (send resources in, train ships there with depot supplies), repairs its garrison and launches fleets. Its Jammer Array module (below) blocks enemy warps within 25 units. The old Warp Jammer research was removed.
- Civil ships (`D.CIVIL`, enforced in the `build` act):
  - Colony Ship: unlocks at HQ 5, needs Shipyard 3. Limit (alive + queued) 1 / 2 / 3 at HQ 5 / 8 / 12. Costs M900 C600 G300, 20 s.
  - Construction Ship: unlocks at HQ 4, needs Shipyard 2. Limit 1 / 2 / 3 at HQ 4 / 7 / 11. Costs M600 C250 G250 E150, 12 s.
  - Civil ships are built one at a time (no +5).
- Star Base levels (`D.SB`): Lv 1–5, max = ceil(HQ / 3), so Lv 2/3/4/5 need HQ 4/7/10/13.
  - Upgrade costs from the treasury: Lv 2 M600 C400 G200 (30 s), Lv 3 M1080 C720 G360 (45 s), Lv 4 M1944 C1296 G648 (60 s), Lv 5 M3499 C2333 G1166 (75 s).
  - Each level gives +25% core hull/armor. Defense platforms are 2/2/3/3/4.
  - Module slots open at Lv 1, 2 and 4. Each module is Lv 1–3, can't exceed the base level, and only one of each fits per base. Module cost ×1.7 per level; build times are 15/25/35 s. One build at a time per base.
  - Demolishing a module (two taps) refunds 50% of everything spent on it.
- Modules (`D.MODULES`; Lv 1 / 2 / 3):
  - Research Station: research −5/8/12% time (all bases stack, max 30%).
  - Storage Vault: 30/50/70% of the depot is protected when the base falls.
  - Orbital Yard: ships train 10/20/30% faster there, and it can train bigger hulls (without it, hull size ≤ 2; Lv 1 adds Cruiser, Lv 2+ adds Battleship/Carrier).
  - Weapon Battery: +25/50/80% base-side damage.
  - Trade Hub: +3/6/10 energy/s.
  - Supply Relay: +10/20/30 supply range.
  - Jammer Array: enemies within 25 move 30/40/50% slower and can't Warp Retreat.
  - Jump Gate: a fleet within 5 units of one of your gates can jump instantly to another gate base. Both gates then recharge for 120/90/60 s (by each gate's level).
- Supply range: 30 units around your planets and 35 around Star Bases (+10 with Logistics). Fleets outside it get −20% speed and −20% attack.

## Fleets
- They launch only from your own bases (home, colony or Star Base). Command cap = 16 + 4×(HQ−1), +8 with Logistics. At most 4 fleets.
- Movement keeps only `from, to, startTick, speed`. Position = from + direction × speed × elapsed. A redirect re-anchors at the current position, so a fleet can be redirected, stopped, returned or set to chase at any time. Speed changes (supply, damage) re-anchor too.
- Orders: move, stop, return (merge into the nearest base and unload cargo), chase or attack (follows a moving target), mine (fills the hold, then returns), colonize, build a Star Base.
- Stance: **Aggressive** auto-chases hostile fleets inside sensor range while holding position (an empire's move order is always followed; NPC wanderers still pounce). **Defensive** only fights when attacked. **Passive** runs home when a hostile is coming for it, and pulls out of a battle on the first exchange.
- Fleet speed = slowest ship.
- **Warp Retreat** (research): manual, or automatic when strength drops to 30% or less mid-battle. The fleet jumps to the nearest own base, loses 20% of its ships (at least 1), takes a −25% speed/attack "damaged" debuff for 60 s and has a 60 s cooldown. Enemy Star Base jammers block it.

## Ship designer
- Hulls (command points / slots / power): Corvette 1/3/6 (fast, 30% evasion), Frigate 2/3/8 (escort), Destroyer 2/4/12, Cruiser 4/6/16 (command aura, research), Battleship 8/8/26 (slow, 4% evasion, research), Carrier 8/6/22 (fighter bays, research).
- Weapons: Laser (×1.5 vs armor, ×0.5 vs shield), Railgun (×1.5 vs shield, ×0.75 vs armor), Autocannon (short range, ×2 vs corvettes), Torpedo (medium range, ignores shields, +25% per target size step, fires every other round, can be shot down by point defense), Artillery (long range, Cruiser+, big gun), Fighter Bay (carrier only, 3 shots, ignores range, can be shot down by point defense at 60% efficiency). Laser II and Railgun II come from research.
- Defense: Shield (regens 25% per round; the module value scales with hull size), Armor, Point Defense, Taunt Beacon (draws fire, adds armor).
- Utility: Engine (+15% speed, +4% evasion), Sensor (+15 detection range, +5% accuracy), Reactor (+6 power).
- Total module power cannot exceed the reactor budget. Designs compile into a stat block once on save. Templates ship for every hull.

## Battle (ongoing, RoK-style)
- Contact (chase/attack within 2.5 + target radius) starts a battle object in `st.battles`. The attacker is set 6 units back so the two sides face each other. Every fleet in it is locked in place (`f.bat`), and its order is kept for afterwards.
- Every 1 s (4 ticks) one exchange of fire runs (below) at 0.6× weapon damage with focus fire (shoot the most damaged ship of the picked class). Each side's damage is also scaled by (10 / its strength)^0.3, a softened square-root law: big stacks still win, but not instantly, and the last few ships still bite, so there is no endless tail. Shields carry over between exchanges and regen 0.6×25% per exchange.
- Measured (`/workspace/tmp/galaxy/tune.js`, 12 seeds): even 10–12-ship fights last 17–34 s (median ~25 s) with losses at 10–13 different moments; 2:1 fights ~10 s (4 s when the AI side pulls out); 4:1 ~6 s; 44 v 44 ~45–65 s; 20 ships vs a home with 3 platforms ~26–31 s. Safety cap 120 exchanges.
- Joining: a fleet of either side's owner that reaches the battle (attack/chase any enemy in it, or the **Reinforce** button = `join`) joins that side. Any number of fleets can join (rally). A third empire waits until the battle ends.
- Leaving: **Retreat** (`retreat`), or any move/return/mine/attack-elsewhere order, pulls the fleet out after one free enemy volley (the parting hit), and stance hunters leave it alone for 15 s. Warp Retreat (manual or auto at ≤30% of the fleet's strength) leaves with no parting hit but costs 20% of the ships.
- AI (empires and pirates, not monsters) pulls a fleet out when it has lost >40% and its side is below 0.35× the enemy's strength.
- Bases fight the same way: Star Base core (hull stored on the base), defense platforms (kept on the battle object; home = Defense level, colony 1, Star Base 2–4) and garrison warships. The Weapon Battery multiplies their damage every exchange. Garrisons don't repair while their base is under attack.
- End: a side with nothing left loses (or timeout: the side that lost the larger share retreats). Base results as before: Star Base destroyed (50% of stored supplies drop), colony captured, home raided. The report keeps before/after for each side (including ships that joined or left), strength lost, duration, and the exchanges summed in 5-second rows with notes (joined / retreated / warped out / destroyed).
- Render: fleets face the enemy, up to 6 flickering beams per battle, floating damage numbers and 💥kills per exchange (capped at 24 on screen), strength bars "start → now" for both sides, and a ⚔ badge with the elapsed seconds. Tapping the badge opens the battle card: live bars, Retreat (and Warp) for my fleets, Reinforce for my free fleets within 90 units, with ETA.

### One exchange of fire
1. Range bands: long-range weapons fire from the 1st exchange, medium from the 2nd, short from the 3rd. Fighters fire every exchange.
2. Hit chance = weapon accuracy + bonuses − target evasion − tracking penalty. The tracking penalty is 8% per size step the shooter is larger than its target, ×1.5 for big guns. Hit chance is clamped to 5–95%.
3. Damage goes through shield, then armor, then hull, using each weapon's multiplier per layer. Torpedoes skip shields.
4. Target choice is weighted, and Taunt raises the weight. While enemy escorts (frigates) are alive, torpedoes, fighters and short-range guns can only hit ships of size 2 or smaller.
5. Formation bonus: 3 or more hull classes give +0.10 accuracy and ×1.1 evasion. A cruiser gives small hulls +5% accuracy and +3% evasion.
6. The instant `fight()` (tests only) stops after 6 rounds; the side that lost the larger share retreats.
- Measured balance (`test-sim.js`, 40 runs each): mixed 32-cmd fleet vs 4 battleships → mixed wins 40/40. Torpedo-corvette swarm beats battleships, flak/PD screen beats the swarm, and battleships beat the flak screen.

## City view (RoK-style, home planet)
- The home sheet is the painted surface plus a compact status line (builders, shipyard queue) and the caps line. There is no buildings list.
- Tap a building: round action buttons fan out below it (Info, Upgrade, plus Train at the Shipyard, Research at the Lab, Platforms at Orbital Defense, and Speed up while it is upgrading, which is a disabled placeholder that says "coming later"). Tap the building again or empty ground to clear them. A locked plot opens its unlock popup directly.
- Upgrade popup (centered modal): big building art for its stage, name + level, description, current → next stats (production, command/colony/building cap, build or research speed, platforms), requirements with ✔/✘ (tap a ✘ to jump to that building's popup), cost with icons (red when short), time, and a big Upgrade button. While upgrading it shows progress. Info popup: a level table (previous level to +3).
- Train popup (Shipyard, and Star Base "Train ships here", paid from the depot): queue with progress and cancel on top, design cards in a horizontal row (ship art, hull + tier, hp/defense/weapons/cmd, 🔒 when locked), and for the picked design a quantity slider with −/+ and Max (capped by resources, 20 and civil-ship limits), the total cost and time, and Train. Civil ships show "limit n/m" with the HQ/Shipyard tooltip. Research opens the research sheet.
- Art: Broz's `btn-*` round buttons (baked at 128 px) and the `popup-frame` 9-slice (512 px, 48 px borders, used as CSS border-image). Emoji/CSS fallbacks when missing. Everything still goes through `S.act`.

## Map controls
- Tap my fleet = select (white ring, card, and a hint bar: "Tap space: move · enemy: attack · fleet: deselect"). Tap it again or ✕ = deselect.
- With a fleet selected: tap empty space or a free planet = move (pulsing destination marker, dashed path, short "Moving" toast). Tap an enemy fleet = attack at once. Tap an enemy planet or Star Base = its card with a big ⚔ Attack button. Tap my own base = return there. Tap an asteroid = mine. Tap a battle badge = reinforce it (or open its card if the fleet is already in it).
- Right-click (desktop) or long-press for 450 ms (touch) = order the selected/last-picked fleet without opening cards (enemy bases are attacked at once).
- Hit targets: ~26 px finger radius (16 px for a mouse). Fleets win over planets. With a fleet selected, planets only catch taps on their disc + 8 px, so the space around them stays tappable for moves. Order toasts last 1.6 s; landscape phones show at most 2 toasts.

## Research
Cruiser → Battleship → Carrier hulls, Laser II, Railgun II, Colonial Admin I/II, Fleet Logistics, Warp Retreat.

## AI
Every 6 s each AI upgrades HQ when it can (and saves for it when only the cost blocks it, building warships only if its home guard is thin), otherwise its lowest-level allowed building; researches down a fixed list, builds mixed ships, colonizes the nearest free planet and launches fleets to hunt weaker pirates. After about 4 minutes it also attacks weak colonies (and later Star Bases); otherwise it mines asteroids.
