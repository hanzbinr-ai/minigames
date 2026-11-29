// Headless sim tests: node games/galaxy/test-sim.js
const S = require('./sim.js'), B = S.BT, D = S.D;
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const ALL = { cruiser: 1, battleship: 1, carrier: 1, laser2: 1, railgun2: 1, warp: 1 };
const T = {}; for (const t of D.TEMPLATES) T[t.id] = B.compile(t, ALL).s;
const cost = list => list.reduce((a, [id, n]) => a + Object.values(T[id].cost).reduce((x, y) => x + y, 0) * n, 0);
const mk = (list, tab = T) => { const s = []; for (const [id, n] of list) for (let i = 0; i < n; i++) s.push({ st: tab[id], hp: tab[id].hp, ar: tab[id].armor }); return s; };
const rng = seed => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// 1. battleship spam vs mixed fleet of equal command points / similar cost
{
  const spam = [['dread', 4]], mix = [['raider', 8], ['escort', 4], ['linecruiser', 4]];
  let wins = 0; const N = 40;
  for (let i = 0; i < N; i++) { const r = rng(i + 1), a = { name: 'spam', ships: mk(spam) }, b = { name: 'mix', ships: mk(mix) };
    const res = i % 2 ? B.fight(r, a, b) : B.fight(r, b, a); if ((i % 2 ? res.winner === 'B' : res.winner === 'A')) wins++; }
  console.log(`  spam cost ${cost(spam)} (32 cmd) vs mixed cost ${cost(mix)} (32 cmd): mixed won ${wins}/${N}`);
  ok(cost(mix) <= cost(spam) && wins >= N * .8, 'mixed fleet beats equal-command battleship spam (>=80%)');
  const sw = [['raider', 32]]; let sWins = 0;
  for (let i = 0; i < N; i++) { const res = B.fight(rng(100 + i), { name: 'swarm', ships: mk(sw) }, { name: 'spam', ships: mk(spam) }); if (res.winner === 'A') sWins++; }
  console.log(`  corvette torpedo swarm vs battleships: swarm won ${sWins}/${N}`);
  ok(sWins >= N * .8, 'torpedo corvette swarm counters battleship spam');
  const anti = [['warden', 8], ['escort', 4], ['linecruiser', 2]]; let aWins = 0;
  for (let i = 0; i < N; i++) { const res = B.fight(rng(200 + i), { name: 'anti', ships: mk(anti) }, { name: 'swarm', ships: mk(sw) }); if (res.winner === 'A') aWins++; }
  console.log(`  flak/PD screen vs corvette swarm: screen won ${aWins}/${N}`);
  ok(aWins >= N * .8, 'flak + point-defense fleet counters the corvette swarm');
}
// 2. weapon counters: laser vs armor, railgun vs shield
{
  const X = {}; const c = d => (X[d.id] = B.compile(d, ALL, true).s);
  c({ id: 'las', hull: 'destroyer', mods: ['laser', 'laser', 'laser'] });
  c({ id: 'rail', hull: 'destroyer', mods: ['railgun', 'railgun', 'railgun'] });
  c({ id: 'armorBrick', hull: 'cruiser', mods: ['armor', 'armor', 'armor', 'armor'] });
  c({ id: 'shieldBrick', hull: 'cruiser', mods: ['shield', 'shield', 'shield', 'shield'] });
  const dmg = (att, def) => { let tot = 0; for (let i = 0; i < 20; i++) { const d = mk([[def, 3]], X); const r = B.fight(rng(300 + i), { name: 'a', ships: mk([[att, 6]], X) }, { name: 'd', ships: d });
    tot += r.rounds.reduce((a, x) => a + x.sides[0].dmg.shield + x.sides[0].dmg.armor + x.sides[0].dmg.hull, 0); } return Math.round(tot / 20); };
  const la = dmg('las', 'armorBrick'), ra = dmg('rail', 'armorBrick'), ls = dmg('las', 'shieldBrick'), rs = dmg('rail', 'shieldBrick');
  console.log(`  avg damage dealt: laser->armor ${la}, railgun->armor ${ra}, laser->shield ${ls}, railgun->shield ${rs}`);
  ok(la > ra * 1.4, 'laser beats railgun against armor');
  ok(rs > ls * 1.6, 'railgun beats laser against shields');
}
// 3. redirect mid-flight keeps position continuous
{
  const st = S.newGame(7), home = S.byId(st, st.emp.player.home);
  const L = S.act(st, 'player', { type: 'launch', base: home.id }); ok(L.ok, 'launch fleet from home planet');
  const f = S.byId(st, L.id);
  S.act(st, 'player', { type: 'stance', fleet: f.id, stance: 'passive' });
  S.act(st, 'player', { type: 'move', fleet: f.id, x: home.x + 40, y: home.y });
  for (let i = 0; i < 12; i++) S.step(st);
  const before = S.pos(st, f);
  S.act(st, 'player', { type: 'move', fleet: f.id, x: home.x, y: home.y - 40 });
  const after = S.pos(st, f);
  S.step(st); const next = S.pos(st, f);
  const jump = Math.hypot(after.x - before.x, after.y - before.y);
  console.log(`  pos before redirect (${before.x.toFixed(2)},${before.y.toFixed(2)}) after (${after.x.toFixed(2)},${after.y.toFixed(2)}) next tick (${next.x.toFixed(2)},${next.y.toFixed(2)})`);
  ok(before.x > home.x + 5 && jump < 1e-9, 'redirect does not teleport the fleet');
  ok(next.y < after.y && Math.abs(next.x - after.x) < Math.abs(next.y - after.y), 'fleet heads to the new destination after redirect');
  // supply debuff: far from any own base the fleet slows down
  const inS = S.fleetSpeed(st, f); f.x0 = f.x1 = 100; f.y0 = f.y1 = 60; f.t0 = st.tick; S.step(st);
  ok(!f.supply && f.spd < inS, `out of supply fleet slows (${inS} -> ${f.spd})`);
  // chase moving target
  const g = S.newFleet(st, 'pirates', 110, 60, [S.mkShip(st.emp.pirates, 'raider')]);
  S.act(st, 'pirates', { type: 'move', fleet: g.id, x: 150, y: 60 });
  S.act(st, 'player', { type: 'chase', fleet: f.id, target: g.id });
  let fought = false; for (let i = 0; i < 400 && !fought; i++) { const n = st.reports.length; S.step(st); fought = st.reports.length > n; }
  ok(fought, 'chase order catches a moving enemy fleet and starts a battle');
}
// 4. warp retreat losses, debuff, cooldown and jammer
{
  const st = S.newGame(9), e = st.emp.player; e.research.warp = true;
  const f = S.newFleet(st, 'player', 100, 40, Array.from({ length: 10 }, () => S.mkShip(e, 'hunter')));
  const r = S.act(st, 'player', { type: 'warp', fleet: f.id });
  const home = S.byId(st, e.home), p = S.pos(st, f);
  console.log(`  warp: ${r.ok}, ships 10 -> ${f.ships.length}, now ${S.dist(p, home).toFixed(1)} from home, speed debuffed ${f.dmgUntil > st.tick}`);
  ok(r.ok && f.ships.length === 8 && S.dist(p, home) < 6 && f.dmgUntil > st.tick, 'warp retreat jumps home, loses 20%, damaged debuff');
  ok(!S.act(st, 'player', { type: 'warp', fleet: f.id }).ok, 'warp has a cooldown');
  const g = S.newFleet(st, 'player', 100, 40, [S.mkShip(e, 'hunter'), S.mkShip(e, 'hunter')]);
  st.starbases.push({ id: 's999', owner: 'ai1', x: 105, y: 40, r: 3, hp: 100, ar: 0, store: { metal: 0, crystal: 0, gas: 0, energy: 0 }, garrison: [], lv: 1, mods: [{ id: 'jammer', lv: 1 }, null, null], uq: null, gateCd: 0 });
  ok(!S.act(st, 'player', { type: 'warp', fleet: g.id }).ok, 'enemy Star Base Jammer Array blocks warp nearby');
  // auto warp inside a losing battle
  const weak = S.newFleet(st, 'player', 60, 150, Array.from({ length: 6 }, () => S.mkShip(e, 'picket')));
  const big = S.newFleet(st, 'ai2', 62, 150, Array.from({ length: 6 }, () => S.mkShip(st.emp.ai2, 'hunter')));
  const rep = S.fleetBattle(st, big, weak);
  console.log(`  auto-warp battle: ${rep.outcome}; rounds ${rep.rounds.length}`);
  ok(/warped out|destroyed/.test(rep.outcome), 'losing fleet with auto-warp escapes (or dies before threshold)');
}
// 5. colony capture
{
  const st = S.newGame(11), e = st.emp.player;
  const col = st.planets.find(p => !p.owner); col.owner = 'ai1'; col.kind = 'colony';
  const f = S.newFleet(st, 'player', col.x + 1, col.y, Array.from({ length: 6 }, () => S.mkShip(e, 'hunter')).concat(Array.from({ length: 4 }, () => S.mkShip(e, 'raider'))));
  S.act(st, 'player', { type: 'attack', fleet: f.id, target: col.id });
  for (let i = 0; i < 200 && col.owner !== 'player'; i++) S.step(st);
  const rep = st.reports[st.reports.length - 1];
  console.log('  ' + (rep ? rep.outcome : 'no battle'));
  ok(col.owner === 'player' && col.kind === 'colony', 'empire fleet captures an undefended enemy colony');
  const home = S.byId(st, st.emp.ai2.home), before = st.emp.ai2.res.metal;
  st.emp.ai2.bld.defense = 0; home.garrison = [];
  const g = S.newFleet(st, 'player', home.x + 1, home.y, Array.from({ length: 6 }, () => S.mkShip(e, 'hunter')));
  S.act(st, 'player', { type: 'attack', fleet: g.id, target: home.id }); for (let i = 0; i < 20 && !(g.cargo.metal > 0); i++) S.step(st);
  ok(home.owner === 'ai2' && st.emp.ai2.res.metal < before && g.cargo.metal > 0, 'home planets are raided, never captured');
}
// 6. star base destruction drops stored supplies
{
  const st = S.newGame(13), e = st.emp.player; e.res.metal = 5000;
  const home = S.byId(st, e.home);
  home.garrison.push(S.mkShip(e, 'builder'));
  const r = S.act(st, 'player', { type: 'starbase', x: home.x + 20, y: home.y - 25 }); ok(r.ok, 'construction ship dispatched');
  for (let i = 0; i < 400 && !st.starbases.length; i++) S.step(st);
  const sb = st.starbases[0]; ok(!!sb, 'star base built in empty space');
  S.act(st, 'player', { type: 'deposit', base: sb.id, amount: 400 });
  const stored = sb.store.metal;
  const atk = S.newFleet(st, 'ai1', sb.x + 1, sb.y, Array.from({ length: 10 }, () => S.mkShip(st.emp.ai1, 'raider')).concat(Array.from({ length: 6 }, () => S.mkShip(st.emp.ai1, 'hunter'))));
  let rep = null;
  for (let k = 0; k < 6 && st.starbases.includes(sb); k++) { // keep reinforcing until the base falls
    atk.ships.push(...Array.from({ length: 8 }, () => S.mkShip(st.emp.ai1, 'hunter'))); atk.x0 = atk.x1 = sb.x + 1; atk.y0 = atk.y1 = sb.y; atk.t0 = st.tick; atk.dmgUntil = 0;
    rep = S.baseBattle(st, atk, sb);
  }
  console.log(`  ${rep.outcome}; attacker cargo metal ${Math.floor(atk.cargo.metal || 0)} of stored ${stored}`);
  ok(!st.starbases.includes(sb) && atk.cargo.metal === Math.floor(stored * .5), 'star base destroyed (not captured), 50% supplies dropped');
}
// 7. determinism + JSON state
{
  const a = S.newGame(5), b = S.newGame(5);
  for (let i = 0; i < 2400; i++) { S.step(a); S.step(b); }
  ok(S.save(a) === S.save(b), 'same seed -> identical state after 10 game minutes');
  ok(JSON.stringify(S.load(S.save(a))) === S.save(a), 'state round-trips through JSON');
  console.log(`  10 min: ${a.reports.length} battles, colonies ${a.planets.filter(p => p.kind === 'colony').length}, fleets ${a.fleets.length}`);
}
// 8. RoK-style building progression: unlocks by HQ level, cap at HQ level, requirement table, AI keeps up
{
  const st = S.newGame(21), e = st.emp.player; for (const r of D.RES) e.res[r] = 1e6;
  const up = b => S.act(st, 'player', { type: 'upgrade', b }), finish = () => { while (e.bq) S.step(st); };
  ok(e.bld.hq === 1 && e.bld.metal === 1 && e.bld.crystal === 1 && e.bld.gas === 0 && e.bld.shipyard === 0 && e.bld.defense === 0, 'new game: only HQ, Metal Mine, Crystal Refinery at Lv 1');
  ok(S.production(st, 'player').gas === 0 && S.production(st, 'player').metal === 4, 'unbuilt Gas Extractor produces nothing');
  let r = up('gas'); ok(!r.ok && /Unlocks at HQ 2/.test(r.err), 'locked building rejected: ' + r.err);
  r = up('metal'); ok(!r.ok && /Max = HQ level/.test(r.err), 'building capped at HQ level: ' + r.err);
  ok(up('hq').ok, 'HQ 2 allowed (Metal Mine Lv 1 met)'); finish();
  const c0 = S.buildCost(e, 'gas'); ok(JSON.stringify(c0) === JSON.stringify(D.BUILD.gas.cost), 'unlocked building builds 0->1 at its Lv 1 cost');
  ok(up('gas').ok, 'Gas Extractor built after HQ 2'); finish(); ok(e.bld.gas === 1, 'gas Lv 1');
  r = up('hq'); ok(!r.ok && /Needs Crystal Refinery Lv 2/.test(r.err), 'HQ 3 blocked by requirement: ' + r.err);
  ok(up('crystal').ok, 'crystal to Lv 2'); finish(); ok(up('hq').ok, 'HQ 3 allowed once Crystal Refinery Lv 2'); finish();
  e.bld = { hq: 10, metal: 9, crystal: 9, gas: 9, energy: 9, shipyard: 9, lab: 7, defense: 9 };
  r = up('shipyard'); ok(!r.ok && /Needs Research Lab Lv 8/.test(r.err), 'Shipyard Lv 10 needs Research Lab Lv 8 (' + r.err + ')');
  // no deadlock: every requirement of HQ L is reachable at HQ L-1
  let dead = 0; for (const L in D.BREQ.hq) for (const k in D.BREQ.hq[L]) if (D.BREQ.hq[L][k] > L - 1 || (D.BUILD[k].unlock || 1) > L - 1) dead++;
  ok(!dead, 'HQ requirement table has no deadlock');
  const old = S.newGame(22); Object.assign(old.emp.player.bld, { gas: 3, shipyard: 2, defense: 2 }); const ld = S.load(S.save(old));
  ok(ld.emp.player.bld.shipyard === 2 && S.production(ld, 'player').gas === 8, 'old-style save keeps its existing buildings');
  const a = S.newGame(23); for (let i = 0; i < 20 * 60 * S.TPS; i++) S.step(a);
  const hqs = ['ai1', 'ai2', 'ai3'].map(k => a.emp[k].bld.hq), lv = ['ai1', 'ai2', 'ai3'].map(k => JSON.stringify(a.emp[k].bld));
  console.log('  AI after 20 min: HQ ' + hqs.join(', ') + '\n  ' + lv.join('\n  '));
  ok(Math.min(...hqs) >= 4, 'AI empires reach HQ 4+ within 20 game minutes');
}
// 9. one-tap "send miners": launch cheap hulls from a base and mine an asteroid, then come home with cargo
{
  const st = S.newGame(31), e = st.emp.player, home = S.byId(st, e.home);
  const ast = st.asteroids.slice().sort((a, b) => S.dist(a, home) - S.dist(b, home))[0];
  const pk = S.minerPicks(st, 'player', home), half = S.minerPicks(st, 'player', home, 'half');
  ok(pk.n > 0 && pk.cmd <= S.cmdCap(st, 'player') && half.n === Math.ceil(pk.n / 2), `miner picks: ${pk.n} ships (half ${half.n}), cmd ${pk.cmd}, hold ${pk.hold}`);
  const cheapest = Object.keys(half.picks).every(d => S.stat(st, 'player', d).cmd <= Math.min(...home.garrison.filter(u => !half.picks[u.d] && !S.stat(st, 'player', u.d).civ).map(u => S.stat(st, 'player', u.d).cmd).concat([99])));
  ok(cheapest, 'half crew takes the cheapest hulls first');
  ok(!S.act(st, 'player', { type: 'launchMine', base: home.id, target: 'p1' }).ok, 'launchMine rejects a non-asteroid target (nothing launched)');
  const g0 = home.garrison.length, r = S.act(st, 'player', { type: 'launchMine', base: home.id, target: ast.id, share: 'half' }), f = r.ok && S.byId(st, r.id);
  ok(r.ok && f && f.order.t === 'mine' && f.order.target === ast.id && f.ships.length === half.n && home.garrison.length === g0 - half.n, 'launchMine launches the crew and orders it to mine');
  const m0 = e.res[ast.res]; let mined = false;
  for (let i = 0; i < 6000 && st.fleets.includes(f); i++) { S.step(st); if (Object.values(f.cargo).some(v => v > 0)) mined = true; }
  ok(mined && !st.fleets.includes(f) && home.garrison.length === g0, `miners filled the hold, came home and rejoined (+${Math.floor(e.res[ast.res] - m0)} ${ast.res} incl. production)`);
}
// 10. civil ships gated by HQ / Shipyard and limited by HQ level
{
  const st = S.newGame(41), e = st.emp.player; for (const r of D.RES) e.res[r] = 1e6;
  let r = S.act(st, 'player', { type: 'build', design: 'colonyship', n: 1 }); ok(!r.ok && /Unlocks at HQ 5/.test(r.err), 'colony ship locked before HQ 5: ' + r.err);
  r = S.act(st, 'player', { type: 'build', design: 'builder', n: 1 }); ok(!r.ok && /Unlocks at HQ 4/.test(r.err), 'construction ship locked before HQ 4: ' + r.err);
  Object.assign(e.bld, { hq: 5, shipyard: 2 });
  r = S.act(st, 'player', { type: 'build', design: 'colonyship', n: 1 }); ok(!r.ok && /Needs Shipyard Lv 3/.test(r.err), 'colony ship needs Shipyard 3: ' + r.err);
  e.bld.shipyard = 3;
  ok(S.act(st, 'player', { type: 'build', design: 'colonyship', n: 1 }).ok, 'colony ship allowed at HQ 5 + Shipyard 3');
  r = S.act(st, 'player', { type: 'build', design: 'colonyship', n: 1 }); ok(!r.ok && /Limit 1\/1 \(HQ 8 for more\)/.test(r.err), 'colony ship limit 1 at HQ 5 (queued counts): ' + r.err);
  ok(S.act(st, 'player', { type: 'build', design: 'builder', n: 1 }).ok && !S.act(st, 'player', { type: 'build', design: 'builder', n: 1 }).ok, 'construction ship limit 1 at HQ 4-6');
  e.bld.hq = 8; ok(S.act(st, 'player', { type: 'build', design: 'colonyship', n: 1 }).ok && S.civilCount(st, 'player', 'colony') === 2, 'HQ 8 allows a 2nd colony ship');
  ok(D.HULLS.colony.cost.metal >= 3 * 300 && D.HULLS.colony.time >= 3 * 6, 'colony ship ~3x cost and longer build');
}
// 11. Star Base levels, slots, modules, effects, refund, jammer, jump gate, old saves
{
  const st = S.newGame(51), e = st.emp.player, home = S.byId(st, e.home); for (const r of D.RES) e.res[r] = 1e6;
  const mk = (x, y) => { const sb = { id: 's' + (900 + st.starbases.length), owner: 'player', x, y, r: 3, hp: 2200, ar: 0, store: { metal: 1000, crystal: 1000, gas: 1000, energy: 1000 }, garrison: [], jammer: false, lv: 1, mods: [null, null, null], uq: null, gateCd: 0 }; st.starbases.push(sb); return sb; };
  const A = mk(home.x + 25, home.y - 25), B2 = mk(home.x + 60, home.y - 10);
  const run = sb => { while (sb.uq) S.step(st); };
  const act = a => S.act(st, 'player', a);
  let r = act({ type: 'sbUpgrade', base: A.id }); ok(!r.ok && /Needs HQ 4/.test(r.err), 'Star Base Lv 2 needs HQ 4: ' + r.err);
  r = act({ type: 'sbModule', base: A.id, slot: 1, mod: 'trader' }); ok(!r.ok && /Slot opens at Star Base Lv 2/.test(r.err), 'slot 2 locked at Lv 1: ' + r.err);
  const pe0 = S.production(st, 'player').energy;
  ok(act({ type: 'sbModule', base: A.id, slot: 0, mod: 'trader' }).ok, 'Trade Hub built in slot 1'); run(A);
  ok(S.production(st, 'player').energy === pe0 + D.MODULES.trader.eff[0], `Trade Hub adds energy (+${D.MODULES.trader.eff[0]}/s)`);
  r = act({ type: 'sbModUp', base: A.id, slot: 0 }); ok(!r.ok && /Needs Star Base Lv 2/.test(r.err), 'module level capped by Star Base level: ' + r.err);
  e.bld.hq = 4; ok(act({ type: 'sbUpgrade', base: A.id }).ok, 'Star Base Lv 2 at HQ 4'); run(A);
  ok(S.sbLv(A) === 2 && A.hp > 2200 && !act({ type: 'sbUpgrade', base: A.id }).ok, 'Lv 2 raises hull; Lv 3 blocked until HQ 7');
  ok(act({ type: 'sbModule', base: A.id, slot: 1, mod: 'supply' }).ok, 'slot 2 opens at Lv 2'); run(A);
  ok(S.supplyRange(st, 'player', 'sb', A) === S.supplyRange(st, 'player', 'sb') + 10, 'Supply Relay adds supply range');
  ok(!act({ type: 'sbModule', base: A.id, slot: 2, mod: 'defense' }).ok, 'slot 3 locked until Lv 4');
  e.bld.hq = 12; for (let i = 0; i < 2; i++) { act({ type: 'sbUpgrade', base: A.id }); run(A); }
  ok(S.sbLv(A) === 4 && act({ type: 'sbModule', base: A.id, slot: 2, mod: 'defense' }).ok, 'Lv 4 opens slot 3'); run(A);
  ok(S.sbAtk(A) === 1 + D.MODULES.defense.eff[0], 'Weapon Battery raises base damage x' + S.sbAtk(A));
  ok(act({ type: 'sbModule', base: B2.id, slot: 0, mod: 'trader' }).ok, 'same module allowed on another base'); run(B2); act({ type: 'sbDemolish', base: B2.id, slot: 0 });
  // retaliation measurable: same attackers vs base with/without battery
  const dmg = withBattery => { S.D.CFG.aiRetreat = 0; const t = S.load(S.save(st)), b = S.byId(t, A.id); if (!withBattery) b.mods[2] = null; b.garrison = []; let lost = 0;
    for (let i = 0; i < 6; i++) { const f = S.newFleet(t, 'ai1', b.x + 1, b.y, Array.from({ length: 12 }, () => S.mkShip(t.emp.ai1, 'raider'))); f.autoWarp = false; f.stance = 'aggressive'; b.hp = 1e5;
      const bt = S.engage(t, f, b); for (let k = 0; k < 8 && t.battles.includes(bt); k++) S.battleRound(t, bt); lost += 12 - f.ships.length; f.bat = null; t.battles = []; } S.D.CFG.aiRetreat = .35; return lost; }; // 8 exchanges each, AI retreat off
  const l0 = dmg(false), l1 = dmg(true); console.log(`  attackers lost: no battery ${l0}, battery ${l1}`); ok(l1 > l0, 'battery kills more attackers');
  // demolish refund 50%
  const m0 = e.res.metal, spent = A.mods[0].spent.metal; r = act({ type: 'sbDemolish', base: A.id, slot: 0 });
  ok(r.ok && !A.mods[0] && e.res.metal - m0 === Math.round(spent * .5), 'demolish refunds 50% (' + (e.res.metal - m0) + ' metal)');
  // jammer: enemy slowed and cannot warp retreat inside range
  ok(act({ type: 'sbModule', base: A.id, slot: 0, mod: 'jammer' }).ok, 'Jammer Array built'); run(A);
  st.emp.ai1.research.warp = true;
  const en = S.newFleet(st, 'ai1', A.x + 10, A.y, [S.mkShip(st.emp.ai1, 'raider')]), far = S.newFleet(st, 'ai1', A.x + 80, A.y + 40, [S.mkShip(st.emp.ai1, 'raider')]);
  ok(Math.abs(S.fleetSpeed(st, en) - S.fleetSpeed(st, far) * (1 - D.MODULES.jammer.eff[0])) < .01, `jammer slows enemies in range (${S.fleetSpeed(st, en)} vs ${S.fleetSpeed(st, far)})`);
  ok(!S.canWarp(st, en) && S.canWarp(st, far), 'no Warp Retreat inside the jammer range');
  // jump gate: both bases need a gate; cooldown per gate
  e.bld.hq = 4; B2.lv = 1;
  ok(act({ type: 'sbModule', base: A.id, slot: 1, mod: 'jumpgate' }).ok === false, 'slot busy with supply -> cannot add gate there');
  act({ type: 'sbDemolish', base: A.id, slot: 1 }); ok(act({ type: 'sbModule', base: A.id, slot: 1, mod: 'jumpgate' }).ok, 'gate A'); run(A);
  st.fleets = st.fleets.filter(g => g.owner === 'player'); // keep pirates off the lone test raider (battles now last, it could be caught mid-test)
  const f = S.newFleet(st, 'player', A.x + 1, A.y, [S.mkShip(e, 'raider')]);
  f.noEngage = 1e9; // new pirate spawns ignore it too
  r = act({ type: 'jump', fleet: f.id, to: B2.id }); ok(!r.ok && /no Jump Gate/.test(r.err), 'target needs its own gate');
  ok(act({ type: 'sbModule', base: B2.id, slot: 0, mod: 'jumpgate' }).ok, 'gate B'); run(B2);
  ok(act({ type: 'jump', fleet: f.id, to: B2.id }).ok && Math.hypot(S.pos(st, f).x - B2.x, S.pos(st, f).y - B2.y) < 5, 'fleet jumped instantly');
  r = act({ type: 'jump', fleet: f.id, to: A.id }); ok(!r.ok && /recharging 120s/.test(r.err), 'gate cooldown 120s at Lv 1: ' + r.err);
  for (let i = 0; i < 120 * S.TPS; i++) S.step(st);
  { const rr = act({ type: 'jump', fleet: f.id, to: A.id }); if (!rr.ok) console.log('  jump err: ' + rr.err + ' bat ' + f.bat + ' alive ' + st.fleets.includes(f)); ok(rr.ok, 'jump again after cooldown'); }
  // old save without levels/modules
  const old = JSON.parse(S.save(st)); for (const b of old.starbases) { delete b.lv; delete b.mods; delete b.uq; delete b.gateCd; }
  old.emp.player.designs.colonyship.s.cost = { metal: 300, crystal: 200, gas: 100 };
  const ld = S.load(JSON.stringify(old)); ok(ld.starbases.every(b => b.lv === 1 && b.mods.length === 3) && ld.emp.player.designs.colonyship.s.cost.metal === D.HULLS.colony.cost.metal, 'old save: Star Bases get Lv 1 + empty slots, civil designs re-costed');
}
// 12. AI still colonizes under the civil-ship rules and never exceeds the limit
{
  const a = S.newGame(61); let over = 0;
  for (let i = 0; i < 30 * 60 * S.TPS; i++) { S.step(a); if (i % 400 === 0) for (const k of ['ai1', 'ai2', 'ai3']) if (S.civilCount(a, k, 'colony') > S.civilLimit(a.emp[k], 'colony')) over++; }
  const cols = ['ai1', 'ai2', 'ai3'].map(k => a.planets.filter(p => p.owner === k && p.kind === 'colony').length);
  console.log('  AI colonies after 30 min: ' + cols.join(', ') + ' · HQ ' + ['ai1', 'ai2', 'ai3'].map(k => a.emp[k].bld.hq).join(', '));
  ok(Math.max(...cols) >= 1 && !over, 'AI founds colonies under the rules, never over the colony-ship limit');
}
// 12. the old Warp Jammer research was removed: saves that had it (researched, in progress, or on a Star Base) still load
{
  const st = S.newGame(41), e = st.emp.player; e.research.warp = true; e.research.jammer = true; st.emp.ai1.rq = { id: 'jammer', end: 999, len: 56 };
  st.starbases.push({ id: 's777', owner: 'player', x: 60, y: 140, r: 3, hp: 2200, ar: 0, store: { metal: 0, crystal: 0, gas: 0, energy: 0 }, garrison: [], jammer: true });
  let ld = null, err = null, clean = false; try { ld = S.load(S.save(st)); clean = !ld.emp.player.research.jammer && ld.emp.ai1.rq === null && !('jammer' in S.byId(ld, 's777')) && S.byId(ld, 's777').lv === 1; for (let i = 0; i < 40; i++) S.step(ld); } catch (x) { err = x.message; }
  ok(!err && clean, 'old save with Warp Jammer research loads; the id is dropped' + (err ? ': ' + err : ''));
  ok(!D.RESEARCH.jammer && !Object.values(D.RESEARCH).some(r => r.req === 'jammer'), 'Warp Jammer research gone, nothing requires it');
  const en = S.newFleet(ld, 'ai1', 62, 140, [S.mkShip(ld.emp.ai1, 'hunter')]); ld.emp.ai1.research.warp = true;
  ok(S.canWarp(ld, en), 'an old jammer flag on a Star Base no longer blocks warps (only the Jammer Array module does)');
}
// 13. RoK-style ongoing battles: gradual losses, retreat, reinforcements, base retaliation per exchange, no stalls, old saves
{
  const C = D.CFG;
  const setup = (seed, ca, cb, opt = {}) => {
    const st = S.newGame(seed); st.fleets = []; const mk = (o, comp) => comp.flatMap(([d, n]) => Array.from({ length: n }, () => S.mkShip(st.emp[o], d)));
    const f = S.newFleet(st, 'player', 100, 100, mk('player', ca), { name: 'Blue' }), g = S.newFleet(st, 'ai1', 100 + C.contact - .5, 100, mk('ai1', cb), { name: 'Red' });
    f.autoWarp = g.autoWarp = false; if (opt.stay) g.stance = 'defensive';
    S.act(st, 'player', { type: 'chase', fleet: f.id, target: g.id }); return { st, f, g, mk };
  };
  const even = [['raider', 6], ['hunter', 4], ['warden', 2]];
  // gradual: an even fight spreads its losses over many exchanges and lasts 15-40 s of game time
  { const durs = [], spread = []; let started = 0;
    for (let s = 1; s <= 8; s++) {
      const { st, f, g } = setup(s, even, even); let lossT = new Set(), prev = f.ships.length + g.ships.length, t0 = null, rep = null;
      for (let i = 0; i < 4 * 200 && !rep; i++) {
        S.step(st); if (f.bat && t0 === null) { t0 = st.tick; started++; }
        const n = (st.fleets.includes(f) ? f.ships.length : 0) + (st.fleets.includes(g) ? g.ships.length : 0); if (n < prev) lossT.add(st.tick); prev = n;
        rep = t0 !== null && !st.battles.length && st.reports[st.reports.length - 1];
      }
      durs.push(rep.dur); spread.push(lossT.size);
    }
    durs.sort((a, b) => a - b);
    console.log(`  even 12v12 battles: durations ${durs.join(',')} s · loss moments ${spread.join(',')}`);
    ok(started === 8, 'contact starts an ongoing battle (fleets locked, f.bat set)');
    ok(durs[4] >= 15 && durs[4] <= 40 && durs[0] >= 8, 'even fight lasts ~15-40 s of game time (median ' + durs[4] + ' s)');
    ok(Math.min(...spread) >= 6, 'ships are lost gradually over many exchanges, not in one go');
  }
  // outcome follows power; outmatched side dies faster
  { let wins = 0, d2 = []; for (let s = 1; s <= 10; s++) { const { st, f, g } = setup(s, [['hunter', 8], ['raider', 8]], [['hunter', 4], ['raider', 4]]); S.D.CFG.aiRetreat = 0; const bt = S.engage(st, f, g); let r = null; while (!r) r = S.battleRound(st, bt); S.D.CFG.aiRetreat = .35; if (r.winner === 'A') wins++; d2.push(r.dur); }
    console.log(`  2:1 fights: stronger side won ${wins}/10, durations ${d2.join(',')} s`); ok(wins === 10 && Math.max(...d2) < 20, 'stronger side wins 2:1 fights, and faster than an even fight'); }
  // retreat mid-battle saves the survivors (parting volley costs a little)
  { const run = retreat => { const { st, f, g } = setup(3, [['raider', 6], ['hunter', 2]], [['hunter', 10], ['raider', 8]]); st.emp.ai1.ai.next = 1e9;
      for (let i = 0; i < 4 * 5; i++) S.step(st); const before = f.ships.length, inBat = !!f.bat;
      if (retreat) { const r = S.act(st, 'player', { type: 'retreat', fleet: f.id }); if (!r.ok) return { err: r.err }; }
      for (let i = 0; i < 4 * 60; i++) { S.step(st); st.fleets = st.fleets.filter(x => x.owner === 'player' || x.owner === 'ai1'); } // no fresh pirate spawns in this duel
      const home = S.byId(st, st.emp.player.home), safe = st.fleets.includes(f) || (f.ships[0] && home.garrison.includes(f.ships[0]));
      return { inBat, before, alive: safe ? f.ships.length : 0, free: !f.bat, report: st.reports[st.reports.length - 1] }; };
    const stay = run(false), go = run(true);
    console.log(`  outmatched: stay -> ${stay.alive} left; retreat at ${go.before} ships -> ${go.alive} made it home (${go.report && go.report.outcome})`);
    ok(go.inBat && go.alive > 0 && go.alive <= go.before && go.free && stay.alive === 0, 'retreating mid-battle saves survivors; staying loses the fleet'); }
  // moving away mid-battle is a retreat too (parting volley), and Passive stance flees on its own
  { const { st, f, g } = setup(4, even, even); for (let i = 0; i < 4 * 4; i++) S.step(st); const was = !!f.bat;
    const r = S.act(st, 'player', { type: 'move', fleet: f.id, x: 60, y: 100 }); ok(was && r.ok && !f.bat && f.order.t === 'move', 'a move order pulls the fleet out of its battle');
    const q = setup(5, even, even); q.f.stance = 'passive'; for (let i = 0; i < 4 * 6; i++) S.step(q.st); ok(!q.f.bat && q.f.order.t === 'return', 'Passive fleets flee a battle'); }
  // reinforcements join the same battle (rally) and count in the report
  { const { st, f, g, mk } = setup(6, even, [['raider', 8], ['hunter', 6], ['warden', 3]]); st.emp.ai1.ai.next = 1e9;
    const h = S.newFleet(st, 'player', 80, 100, mk('player', [['hunter', 6]]), { name: 'Green' }); h.autoWarp = false;
    for (let i = 0; i < 8; i++) S.step(st); const bt = st.battles[0];
    const r = S.act(st, 'player', { type: 'join', fleet: h.id, battle: bt.id });
    for (let i = 0; i < 4 * 12 && !h.bat; i++) S.step(st);
    const joined = h.bat === bt.id && bt.a.fleets.includes(h.id) && bt.a.fleets.includes(f.id);
    let rep = null; for (let i = 0; i < 4 * 120 && !rep; i++) { S.step(st); if (!st.battles.includes(bt)) rep = st.reports.find(x => x.t0 === bt.t0); }
    console.log(`  reinforced battle: ${rep && rep.outcome}; before ${JSON.stringify(rep && rep.a.before)}`);
    ok(r.ok && joined && rep && rep.a.before.Hunter >= 10, 'a second fleet joins the same battle on my side and shows in the report'); }
  // bases retaliate every exchange; the Weapon Battery adds damage per exchange
  { const dealt = battery => { const st = S.newGame(21), e = st.emp.player; st.fleets = [];
      const sb = { id: 's950', owner: 'ai2', x: 100, y: 100, r: 3, hp: 2200, ar: 0, store: { metal: 0, crystal: 0, gas: 0, energy: 0 }, garrison: [], lv: 1, mods: [battery ? { id: 'defense', lv: 1 } : null, null, null], uq: null, gateCd: 0 }; st.starbases.push(sb);
      const f = S.newFleet(st, 'player', 104, 100, Array.from({ length: 14 }, () => S.mkShip(e, 'hunter'))); f.autoWarp = false;
      const bt = S.engage(st, f, sb), per = []; for (let i = 0; i < 6; i++) { S.battleRound(st, bt); per.push(bt.last ? bt.last.dmg[1] : 0); } return per; };
    const a = dealt(false), b = dealt(true), sum = x => x.reduce((p, q) => p + q, 0);
    console.log(`  base damage per exchange: plain ${a.join(',')} · battery ${b.join(',')}`);
    ok(a.filter(x => x > 0).length >= 5, 'the base shoots back on (almost) every exchange'); ok(sum(b) > sum(a) * 1.15, 'Weapon Battery adds damage per exchange'); }
  // AI-vs-AI / pirate battles never stall: a long game keeps battles short and the list small
  { const st = S.newGame(77); let maxLen = 0, maxAge = 0; const t0 = Date.now();
    for (let i = 0; i < 15 * 60 * 4; i++) { S.step(st); maxLen = Math.max(maxLen, st.battles.length); for (const b of st.battles) maxAge = Math.max(maxAge, st.tick - b.t0); }
    const ms = (Date.now() - t0) / (15 * 60 * 4);
    const reps = st.reports.length, durs = st.reports.map(r => r.dur || 0);
    console.log(`  15 min game: ${reps} reports kept, max ${maxLen} battles at once, longest ${(maxAge / 4).toFixed(0)} s, avg ${(durs.reduce((a, b) => a + b, 0) / (durs.length || 1)).toFixed(1)} s · ${ms.toFixed(3)} ms/step`);
    ok(reps > 5 && maxAge <= (C.battleMaxRounds + 2) * 4 && maxLen <= 12, 'battles end (no stalls) and stay few');
    ok(ms < 1, 'sim step stays cheap with battles (< 1 ms/step)');
    // locked fleets never drift
    let drift = 0; for (let i = 0; i < 400; i++) { const before = st.fleets.filter(f => f.bat).map(f => [f, S.pos(st, f)]); S.step(st); for (const [f, p] of before) if (f.bat && st.fleets.includes(f)) { const q = S.pos(st, f); drift = Math.max(drift, Math.hypot(q.x - p.x, q.y - p.y)); } }
    ok(drift < 1e-6, 'fleets locked in battle stay in place');
    // mid-battle save/load round-trips
    const back = S.load(S.save(st)); ok(JSON.stringify(back) === JSON.stringify(st), 'mid-battle state saves and loads as JSON');
  }
  // old saves from before ongoing battles load and keep running
  { const st = S.newGame(31); for (let i = 0; i < 400; i++) S.step(st); const old = JSON.parse(S.save(st)); delete old.battles; if (old.fleets[0]) old.fleets[0].bat = 'b999';
    let ld = null, e = null; try { ld = S.load(JSON.stringify(old)); for (let i = 0; i < 400; i++) S.step(ld); } catch (x) { e = x; }
    ok(!e && Array.isArray(ld.battles) && !ld.fleets.some(f => f.bat === 'b999'), 'pre-battle saves load (battles list added, stray locks cleared)' + (e ? ': ' + e.message : '')); }
}
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
