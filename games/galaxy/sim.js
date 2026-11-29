// Blackhole Throne: authoritative simulation. Pure: no DOM, deterministic from seed, fixed dt ticks,
// state is plain JSON. Runs in the browser now and can run unchanged on a Node server later.
(function (root, f) {
  const req = typeof require === 'function';
  const m = f(req ? require('./data.js') : root.NTData, req ? require('./battle.js') : root.NTBattle, req ? require('./ai.js') : root.NTAI);
  if (typeof module === 'object' && module.exports) module.exports = m; else root.NTSim = m;
})(typeof self !== 'undefined' ? self : this, function (D, BT, AI) {
const C = D.CFG, DT = C.DT, TPS = Math.round(1 / DT);
const sec = s => Math.round(s * TPS);

function rand(st) { // mulberry32, state kept in st.rng
  let t = (st.rng = (st.rng + 0x6D2B79F5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const R = st => () => rand(st);
const nid = (st, p) => p + (st.nextId++);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const afford = (res, c) => Object.keys(c).every(r => (res[r] || 0) >= c[r]);
const pay = (res, c) => { for (const r in c) res[r] -= c[r]; };
const scale = (c, k) => { const o = {}; for (const r in c) o[r] = Math.round(c[r] * k); return o; };
const log = (st, who, msg, ref) => { st.log.push({ t: st.tick, who, msg, ref }); if (st.log.length > 60) st.log.shift(); };

// ---------- setup ----------
function newGame(seed) {
  seed = (seed >>> 0) || 1;
  const st = { v: 1, seed, rng: seed, tick: 0, nextId: 1, planets: [], asteroids: [], starbases: [], fleets: [], battles: [], emp: {}, reports: [], log: [],
    hazards: [{ id: 'h1', type: 'blackhole', x: 100, y: 100, r: 7 }] }; // black hole: scenery for now
  const homes = { player: [35, 165], ai1: [165, 165], ai2: [165, 35], ai3: [35, 35] };
  for (const fa of D.FACTIONS) {
    const e = st.emp[fa.id] = { id: fa.id, name: fa.name, color: fa.color, kind: fa.kind, res: { metal: 1500, crystal: 1200, gas: 800, energy: 800 },
      bld: Object.assign({}, D.START_BLD), research: {}, bq: null, rq: null, sq: [], designs: {}, home: null, ai: { next: 0, mood: 0 } };
    for (const t of D.TEMPLATES) e.designs[t.id] = { id: t.id, name: t.name, hull: t.hull, mods: t.mods.slice(), tpl: true, s: BT.compile(t, null, true).s };
    for (const t of D.NPC) e.designs[t.id] = { id: t.id, name: t.name, hull: t.hull, mods: t.mods.slice(), npc: true, s: BT.compile(t, null, true).s };
    if (homes[fa.id]) {
      const [x, y] = homes[fa.id];
      const p = { id: nid(st, 'p'), x, y, type: 'rocky', r: 4.5, owner: fa.id, kind: 'home', garrison: [] };
      st.planets.push(p); e.home = p.id;
      for (const [d, n] of [['raider', 4], ['escort', 2], ['hunter', 2], ['warden', 1]]) for (let i = 0; i < n; i++) p.garrison.push(mkShip(e, d));
    }
  }
  const types = Object.keys(D.PLANET), ok = (x, y, m) => Math.hypot(x - 100, y - 100) > 18 && st.planets.every(p => Math.hypot(p.x - x, p.y - y) > m) && st.asteroids.every(a => Math.hypot(a.x - x, a.y - y) > 8);
  let tries = 0;
  while (st.planets.length < 40 && tries++ < 5000) {
    const x = 10 + rand(st) * 180, y = 10 + rand(st) * 180;
    if (!ok(x, y, 14)) continue;
    st.planets.push({ id: nid(st, 'p'), x: +x.toFixed(1), y: +y.toFixed(1), type: types[(rand(st) * 4) | 0], r: +(2.2 + rand(st) * 1.6).toFixed(2), owner: null, kind: null, garrison: [] });
  }
  tries = 0;
  while (st.asteroids.length < 18 && tries++ < 5000) {
    const x = 8 + rand(st) * 184, y = 8 + rand(st) * 184;
    if (!ok(x, y, 9)) continue;
    st.asteroids.push({ id: nid(st, 'a'), x: +x.toFixed(1), y: +y.toFixed(1), res: D.RES[(rand(st) * 4) | 0], amount: 3000 });
  }
  for (let i = 0; i < 4; i++) spawnPirates(st);
  spawnMonster(st, 'void_leviathan', 100, 125);
  spawnMonster(st, 'star_kraken', 100 + (rand(st) - .5) * 60, 60 + rand(st) * 80);
  log(st, 'player', 'Welcome, Commander. Your home world is fixed in place: grow by colonizing.');
  return st;
}
function mkShip(e, d) { const s = e.designs[d].s; return { d, hp: s.hp, ar: s.armor }; }
function newFleet(st, owner, x, y, ships, extra) {
  const f = Object.assign({ id: nid(st, 'f'), owner, ships, x0: x, y0: y, x1: x, y1: y, t0: st.tick, spd: 0, order: { t: 'idle' },
    stance: 'aggressive', autoWarp: true, warpCd: 0, dmgUntil: 0, cargo: {}, noEngage: 0, supply: true }, extra || {});
  f.spd = fleetSpeed(st, f);
  st.fleets.push(f); return f;
}
function spawnPirates(st) {
  const comps = [[['raider', 3], ['picket', 2]], [['hunter', 2], ['raider', 2]], [['escort', 1], ['raider', 4]], [['hunter', 3], ['escort', 1]]];
  const comp = comps[(rand(st) * comps.length) | 0], e = st.emp.pirates, ships = [];
  for (const [d, n] of comp) for (let i = 0; i < n; i++) ships.push(mkShip(e, d));
  newFleet(st, 'pirates', 60 + rand(st) * 80, 60 + rand(st) * 80, ships, { name: 'Pirate Raiders' });
}
function spawnMonster(st, d, x, y) { newFleet(st, 'monsters', x, y, [mkShip(st.emp.monsters, d)], { name: st.emp.monsters.designs[d].name, stance: 'defensive' }); }

// ---------- queries ----------
const stat = (st, owner, d) => st.emp[owner].designs[d].s;
const isEmpire = owner => owner && /^(player|ai\d)$/.test(owner);
const hostile = (a, b) => a !== b;
function bases(st, owner) { return st.planets.filter(p => p.owner === owner).concat(st.starbases.filter(s => s.owner === owner)); }
function byId(st, id) {
  if (!id) return null;
  const k = id[0], arr = k === 'p' ? st.planets : k === 'f' ? st.fleets : k === 's' ? st.starbases : k === 'a' ? st.asteroids : k === 'b' ? st.battles : null;
  return arr ? arr.find(o => o.id === id) || null : null;
}
function pos(st, f, t) {
  t = t === undefined ? st.tick : t;
  const dx = f.x1 - f.x0, dy = f.y1 - f.y0, d = Math.hypot(dx, dy);
  if (d < 1e-6) return { x: f.x0, y: f.y0, done: true };
  const s = Math.min(d, f.spd * Math.max(0, t - f.t0) * DT);
  return { x: f.x0 + dx * s / d, y: f.y0 + dy * s / d, done: s >= d - 1e-6 };
}
function objPos(st, o) { return o.id[0] === 'f' ? pos(st, o) : o; }
function supplyRange(st, owner, kind, b) { return (kind === 'sb' ? C.supplyBase : C.supplyPlanet) + (st.emp[owner] && st.emp[owner].research.logistics ? 10 : 0) + (b && b.id[0] === 's' ? modEff(b, 'supply') : 0); }
function inSupply(st, owner, x, y) {
  if (!isEmpire(owner)) return true;
  for (const p of st.planets) if (p.owner === owner && Math.hypot(p.x - x, p.y - y) <= supplyRange(st, owner)) return true;
  for (const s of st.starbases) if (s.owner === owner && Math.hypot(s.x - x, s.y - y) <= supplyRange(st, owner, 'sb', s)) return true;
  return false;
}
function fleetSpeed(st, f) {
  if (!f.ships.length) return 0;
  let v = Math.min(...f.ships.map(u => stat(st, f.owner, u.d).spd));
  if (!f.supply) v *= C.supplyDebuff;
  if (f.dmgUntil > st.tick) v *= C.damagedDebuff;
  const jam = jamSlow(st, f); if (jam) v *= 1 - jam;
  return +v.toFixed(3);
}
// Jammer Array: strongest enemy jammer whose range covers the fleet (0 = none)
function jamSlow(st, f) {
  let k = 0; if (!st.starbases.length) return 0; const p = pos(st, f);
  for (const s of st.starbases) if (s.owner !== f.owner && s.mods) { const v = modEff(s, 'jammer'); if (v > k && Math.hypot(s.x - p.x, s.y - p.y) <= D.SB.jamRange) k = v; }
  return k;
}
function fleetAtk(st, f) { return (f.supply ? 1 : C.supplyDebuff) * (f.dmgUntil > st.tick ? C.damagedDebuff : 1); }
function fleetSensor(st, f) { return Math.max(0, ...f.ships.map(u => stat(st, f.owner, u.d).sensor)); }
function cmdOf(st, owner, ships) { return ships.reduce((a, u) => a + stat(st, owner, u.d).cmd, 0); }
function power(st, owner, ships) { return ships.reduce((a, u) => { const s = stat(st, owner, u.d); return a + s.cmd * (u.hp + u.ar) / (s.hp + s.armor || 1); }, 0); }
function cmdCap(st, owner) { const e = st.emp[owner]; return 16 + 4 * (e.bld.hq - 1) + (e.research.logistics ? 8 : 0); }
function colonyCap(st, owner) { const e = st.emp[owner]; return 1 + Math.floor((e.bld.hq - 1) / 2) + (e.research.colony1 ? 1 : 0) + (e.research.colony2 ? 1 : 0); }
function colonies(st, owner) { return st.planets.filter(p => p.owner === owner && p.kind === 'colony').length; }
function pendingCivil(st, owner, t) { return st.fleets.filter(f => f.owner === owner && f.order.t === t).length; }
function production(st, owner) {
  const e = st.emp[owner], out = { metal: 0, crystal: 0, gas: 0, energy: 0 };
  if (!e.home) return out;
  for (const r of D.RES) out[r] = bldOut(e.bld[r]);
  for (const p of st.planets) if (p.owner === owner && p.kind === 'colony') out[D.PLANET[p.type].res] += 5;
  for (const s of st.starbases) if (s.owner === owner) out.energy += modEff(s, 'trader');
  return out;
}
function bldOut(lv) { return lv > 0 ? 2 + 2 * lv : 0; } // resource building output per second (Lv 0 = not built = nothing)
const bonusLv = lv => Math.max(0, lv - 1); // shipyard/lab speed bonus steps (Lv 0 and 1 = none)
function buildCost(e, b) { return scale(D.BUILD[b].cost, Math.pow(1.6, bonusLv(e.bld[b]))); } // 0->1 costs the Lv 1 price
// Can building b go to its next level? -> { ok, locked, why: [human-readable unmet requirements] }. Used by act() and the UI.
function bldCheck(e, b) {
  const B = D.BUILD[b], lv = e.bld[b] || 0, hq = e.bld.hq, why = [];
  if (!B) return { ok: false, locked: true, why: ['Unknown building'] };
  if (B.unlock && hq < B.unlock) return { ok: false, locked: true, why: ['Unlocks at HQ ' + B.unlock] };
  if (lv >= D.BMAX) return { ok: false, locked: false, max: true, why: ['Max level'] };
  if (b !== 'hq' && lv >= hq) why.push('Max = HQ level (upgrade HQ)');
  const req = D.BREQ[b] && D.BREQ[b][lv + 1];
  if (req) for (const k in req) if ((e.bld[k] || 0) < req[k]) why.push('Needs ' + D.BUILD[k].name + ' Lv ' + req[k]);
  return { ok: !why.length, locked: false, why };
}
function buildTime(e, b) { return 4 + 3 * e.bld[b]; }
function canWarp(st, f) {
  const e = st.emp[f.owner];
  if (!e || !e.research.warp || f.warpCd > st.tick) return false;
  const p = pos(st, f);
  return !st.starbases.some(s => s.owner !== f.owner && modLv(s, 'jammer') && Math.hypot(s.x - p.x, s.y - p.y) <= D.SB.jamRange);
}
// default mining crew at a base: cheapest hulls first (corvettes, frigates...), within the fleet command cap; share 'half' = half the ships
function minerPicks(st, owner, base, share) {
  const cap = cmdCap(st, owner), list = base.garrison.map(u => ({ d: u.d, s: stat(st, owner, u.d) })).filter(x => !x.s.civ).sort((a, b) => a.s.cmd - b.s.cmd);
  const max = share === 'half' ? Math.ceil(list.length / 2) : list.length, picks = {}; let n = 0, cmd = 0;
  for (const x of list) { if (n >= max) break; if (cmd + x.s.cmd > cap) continue; cmd += x.s.cmd; n++; picks[x.d] = (picks[x.d] || 0) + 1; }
  return { picks, n, cmd, hold: cmd * 60 };
}
// ---------- civil ships: HQ unlock, Shipyard level, alive + queued limit by HQ (D.CIVIL) ----------
function civilCount(st, owner, hull) {
  const e = st.emp[owner], is = d => e.designs[d] && e.designs[d].hull === hull; let n = 0;
  for (const b of bases(st, owner)) for (const u of b.garrison) if (is(u.d)) n++;
  for (const f of st.fleets) if (f.owner === owner) for (const u of f.ships) if (is(u.d)) n++;
  for (const q of e.sq) if (is(q.d)) n += q.n;
  return n;
}
function civilLimit(e, hull) { const c = D.CIVIL[hull]; if (!c) return Infinity; for (const [hq, n] of c.limit) if (e.bld.hq >= hq) return n; return 0; }
function civilCheck(st, owner, hull, n) {
  const c = D.CIVIL[hull]; if (!c) return { ok: true, why: [] };
  const e = st.emp[owner], why = [];
  if (e.bld.hq < c.unlock) return { ok: false, locked: true, why: ['Unlocks at HQ ' + c.unlock] };
  if ((e.bld.shipyard || 0) < c.shipyard) why.push('Needs Shipyard Lv ' + c.shipyard);
  const have = civilCount(st, owner, hull), lim = civilLimit(e, hull);
  if (have + (n || 1) > lim) { const next = c.limit.slice().reverse().find(([hq]) => hq > e.bld.hq); why.push(`Limit ${have}/${lim}` + (next ? ` (HQ ${next[0]} for more)` : '')); }
  return { ok: !why.length, why, have, lim };
}
// ---------- Star Base levels + modules (D.SB, D.MODULES) ----------
const sbLv = b => b.lv || 1;
function sbMaxLv(e) { return Math.max(1, Math.min(D.SB.maxLv, Math.ceil(e.bld.hq / D.SB.hqPerLv))); }
function modLv(b, id) { const m = b.mods && b.mods.find(m => m && m.id === id); return m ? m.lv : 0; }
function modEff(b, id) { const l = modLv(b, id); return l ? D.MODULES[id].eff[l - 1] : 0; }
function sbLvCost(lv) { return scale(D.SB.lvCost, Math.pow(D.SB.lvGrowth, lv - 2)); } // cost to reach level lv
function modCost(id, lv) { return scale(D.MODULES[id].cost, Math.pow(D.SB.modGrowth, lv - 1)); }
function sbYardSize(b) { const l = modLv(b, 'shipyard'); return l ? D.MODULES.shipyard.size[l - 1] : D.SB.sbYardMaxSize; }
function sbCore(st, b) { const c = stat(st, b.owner, 'sbcore'), k = 1 + D.SB.hpPerLv * (sbLv(b) - 1); return { hp: Math.round(c.hp * k), armor: Math.round(c.armor * k) }; }
// what = 'lv' | 'mod' (new module in slot) | 'modup' (upgrade the module in slot) -> { ok, why[] } (cost checked by act)
function sbCheck(st, owner, b, what, slot, mod) {
  const e = st.emp[owner], lv = sbLv(b), why = [], mods = b.mods || [];
  if (b.uq) why.push('Base busy');
  if (what === 'lv') { if (lv >= D.SB.maxLv) return { ok: false, max: true, why: ['Max level'] }; if (lv >= sbMaxLv(e)) why.push('Needs HQ ' + (lv * D.SB.hqPerLv + 1)); }
  else {
    if (!(slot >= 0 && slot < D.SB.slots.length)) return { ok: false, why: ['Bad slot'] };
    if (lv < D.SB.slots[slot]) return { ok: false, locked: true, why: ['Slot opens at Star Base Lv ' + D.SB.slots[slot]] };
    const m = mods[slot];
    if (what === 'mod') { if (!D.MODULES[mod]) return { ok: false, why: ['Unknown module'] }; if (m) why.push('Slot in use'); if (modLv(b, mod) || mods.some(x => x && x.id === mod)) why.push('Already on this base'); }
    else { if (!m) return { ok: false, why: ['Empty slot'] }; if (m.lv >= D.SB.modMax) return { ok: false, max: true, why: ['Max level'] }; if (m.lv >= lv) why.push('Needs Star Base Lv ' + (m.lv + 1)); }
  }
  return { ok: !why.length, why };
}
const gateAt = (st, f) => { const p = pos(st, f); return st.starbases.find(s => s.owner === f.owner && modLv(s, 'jumpgate') && Math.hypot(s.x - p.x, s.y - p.y) <= D.SB.gateRange); };
function nearestBase(st, owner, x, y) {
  let best = null, bd = 1e9;
  for (const b of bases(st, owner)) { const d = Math.hypot(b.x - x, b.y - y); if (d < bd) { bd = d; best = b; } }
  return best;
}

// ---------- movement (server-light: from,to,startTick,speed) ----------
function reanchor(st, f, x, y) { const p = pos(st, f); f.x0 = p.x; f.y0 = p.y; f.x1 = x; f.y1 = y; f.t0 = st.tick; f.spd = fleetSpeed(st, f); }
function setOrder(st, f, order, x, y) { f.order = order; const p = pos(st, f); reanchor(st, f, x === undefined ? p.x : x, y === undefined ? p.y : y); }

// ---------- actions (player and AI use the same entry point) ----------
function act(st, owner, a) {
  const e = st.emp[owner]; if (!e) return err('No empire');
  const F = a.fleet ? byId(st, a.fleet) : null;
  if (a.fleet && (!F || F.owner !== owner)) return err('Not your fleet');
  if (F && F.bat && ['move', 'return', 'mine', 'attack', 'chase', 'jump', 'join'].includes(a.type)) {
    const bt = battleOf(st, F), T = a.target && byId(st, a.target), k = bt && sideKey(bt, F);
    if (bt && ((T && k && sideKey(bt, T) === foe(k)) || (a.type === 'join' && a.battle === bt.id))) return ok({ already: true }); // already fighting it
    if (a.type === 'jump') return err('In battle: retreat first');
    leaveBattle(st, F, true); if (!st.fleets.includes(F)) return ok({ destroyed: true }); // pulling out mid-battle takes a parting volley
  }
  switch (a.type) {
    case 'retreat': { if (!F) return err('No fleet'); if (!F.bat) return err('Not in a battle');
      leaveBattle(st, F, true); if (st.fleets.includes(F)) goHome(st, F); return ok(); }
    case 'join': { // reinforce: send a fleet into a battle on my side
      if (!F) return err('No fleet'); if (civil(st, F)) return err('Civilian ships cannot fight');
      const bt = st.battles.find(b => b.id === a.battle); if (!bt) return err('That battle is over');
      const k = bt.a.owner === owner ? 'a' : bt.b.owner === owner ? 'b' : null; if (!k) return err('Not your battle');
      const T = byId(st, bt[foe(k)].fleets[0]) || (k === 'a' && bt.base && byId(st, bt.base)); if (!T) return err('No enemy left');
      const p = objPos(st, T); setOrder(st, F, { t: T.id[0] === 'f' ? 'chase' : 'attack', target: T.id }, p.x, p.y); return ok();
    }
    case 'upgrade': {
      const b = a.b; if (!D.BUILD[b]) return err('Unknown building');
      if (e.bq) return err('Builders busy');
      const chk = bldCheck(e, b); if (!chk.ok) return err(chk.why.join(' · '));
      const c = buildCost(e, b); if (!afford(e.res, c)) return err('Not enough resources');
      pay(e.res, c); e.bq = { b, end: st.tick + sec(buildTime(e, b)), len: sec(buildTime(e, b)) }; return ok();
    }
    case 'research': {
      const r = D.RESEARCH[a.id]; if (!r) return err('Unknown research');
      if (e.rq) return err('Lab busy'); if (e.research[a.id]) return err('Done already');
      if (r.req && !e.research[r.req]) return err('Requires ' + D.RESEARCH[r.req].name);
      if (!afford(e.res, r.cost)) return err('Not enough resources');
      pay(e.res, r.cost); const rb = Math.min(.3, st.starbases.reduce((k, s) => k + (s.owner === owner ? modEff(s, 'research') : 0), 0));
      const t = sec(r.time * Math.pow(.92, bonusLv(e.bld.lab)) * (1 - rb)); e.rq = { id: a.id, end: st.tick + t, len: t }; return ok();
    }
    case 'saveDesign': {
      const c = BT.compile(a.design, e.research); if (!c.ok) return err(c.err);
      const id = a.design.id && e.designs[a.design.id] && !e.designs[a.design.id].tpl ? a.design.id : nid(st, 'd');
      e.designs[id] = { id, name: (a.design.name || 'Design').slice(0, 24), hull: a.design.hull, mods: a.design.mods.slice(), s: c.s };
      return ok({ id });
    }
    case 'build': {
      const d = e.designs[a.design]; if (!d || d.npc) return err('Unknown design');
      const h = D.HULLS[d.hull]; if (h.req && !e.research[h.req]) return err(h.name + ' needs research');
      if (d.mods.some(m => D.MODS[m].req && !e.research[D.MODS[m].req])) return err('Design uses locked modules');
      const base = byId(st, a.base || e.home); if (!base || base.owner !== owner || (base.kind !== 'home' && base.id[0] !== 's')) return err('Ships are built at home or a Star Base');
      if (base.id[0] === 's' && h.size > sbYardSize(base)) return err(h.name + ' needs an Orbital Yard module (Lv ' + (h.size >= 4 ? 2 : 1) + ') at this Star Base');
      const cc = civilCheck(st, owner, d.hull, Math.max(1, Math.min(20, a.n | 0 || 1))); if (!cc.ok) return err(cc.why.join(' · '));
      const n = Math.max(1, Math.min(20, a.n | 0 || 1)), c = scale(d.s.cost, n), wallet = base.id[0] === 's' ? base.store : e.res;
      if (!afford(wallet, c)) return err(base.id[0] === 's' ? 'Star Base supplies too low' : 'Not enough resources');
      pay(wallet, c); e.sq.push({ d: d.id, n, base: base.id, end: 0 }); return ok();
    }
    case 'launch': { // a.base, a.picks {designId:count} (or all)
      const base = byId(st, a.base); if (!base || base.owner !== owner) return err('Not your base');
      if (st.fleets.filter(f => f.owner === owner && !civil(st, f)).length >= C.maxFleets) return err('Fleet limit reached (' + C.maxFleets + ')');
      const ships = [], cap = cmdCap(st, owner); let cmd = 0;
      const want = Object.assign({}, a.picks || {});
      for (const u of base.garrison.slice()) {
        const s = stat(st, owner, u.d); if (s.civ) continue;
        if (a.picks && !(want[u.d] > 0)) continue;
        if (cmd + s.cmd > cap) continue;
        cmd += s.cmd; ships.push(u); base.garrison.splice(base.garrison.indexOf(u), 1); if (a.picks) want[u.d]--;
      }
      if (!ships.length) return err('No warships available');
      const f = newFleet(st, owner, base.x, base.y, ships, { name: a.name || 'Fleet ' + (st.fleets.filter(x => x.owner === owner).length + 1), stance: a.stance || 'aggressive' });
      return ok({ id: f.id });
    }
    case 'launchMine': { // one tap from the asteroid card: launch a cheap-hull mining fleet from a.base and send it to a.target
      const A = byId(st, a.target); if (!A || A.id[0] !== 'a') return err('Not an asteroid field'); if (!(A.amount > 0)) return err('Asteroid field is empty');
      const base = byId(st, a.base); if (!base || base.owner !== owner) return err('Not your base');
      const pk = minerPicks(st, owner, base, a.share); if (!pk.n) return err('No warships at this base');
      const r = act(st, owner, { type: 'launch', base: base.id, picks: pk.picks, name: a.name, stance: 'passive' }); if (!r.ok) return r;
      const f = byId(st, r.id); setOrder(st, f, { t: 'mine', target: A.id }, A.x, A.y); return ok({ id: f.id });
    }
    case 'sbUpgrade': case 'sbModule': case 'sbModUp': case 'sbDemolish': {
      const b = byId(st, a.base); if (!b || b.id[0] !== 's' || b.owner !== owner) return err('Not your Star Base');
      b.mods = b.mods || [null, null, null]; const slot = a.slot | 0;
      if (a.type === 'sbDemolish') {
        const m = b.mods[slot]; if (!m) return err('Empty slot'); if (b.uq && b.uq.slot === slot) return err('Under construction');
        const back = scale(m.spent || {}, D.SB.refund); for (const r in back) e.res[r] += back[r]; b.mods[slot] = null; return ok({ refund: back });
      }
      const what = a.type === 'sbUpgrade' ? 'lv' : a.type === 'sbModule' ? 'mod' : 'modup', ck = sbCheck(st, owner, b, what, slot, a.mod);
      if (!ck.ok) return err(ck.why.join(' · '));
      const m = b.mods[slot], c = what === 'lv' ? sbLvCost(sbLv(b) + 1) : what === 'mod' ? modCost(a.mod, 1) : modCost(m.id, m.lv + 1);
      if (!afford(e.res, c)) return err('Not enough resources'); pay(e.res, c);
      const t = sec(what === 'lv' ? D.SB.lvTime[sbLv(b) + 1] : D.SB.modTime[what === 'mod' ? 1 : m.lv + 1]);
      if (what === 'mod') b.mods[slot] = { id: a.mod, lv: 0, spent: c };
      else if (what === 'modup') { for (const r in c) m.spent[r] = (m.spent[r] || 0) + c[r]; }
      b.uq = { k: what, slot: what === 'lv' ? -1 : slot, end: st.tick + t, len: t }; return ok();
    }
    case 'jump': {
      if (!F) return err('No fleet'); const from = gateAt(st, F); if (!from) return err('Not at a Jump Gate');
      const to = byId(st, a.to); if (!to || to.id[0] !== 's' || to.owner !== owner || to === from || !modLv(to, 'jumpgate')) return err('Target has no Jump Gate');
      for (const g of [from, to]) if ((g.gateCd || 0) > st.tick) return err('Jump Gate recharging ' + Math.ceil((g.gateCd - st.tick) / TPS) + 's');
      F.x0 = F.x1 = to.x + 3; F.y0 = F.y1 = to.y + 3; F.t0 = st.tick; F.order = { t: 'idle' }; F.spd = fleetSpeed(st, F);
      from.gateCd = st.tick + sec(modEff(from, 'jumpgate')); to.gateCd = st.tick + sec(modEff(to, 'jumpgate'));
      if (owner === 'player') log(st, owner, (F.name || 'Fleet') + ' jumped through the gate', F.id); return ok();
    }
    case 'move': if (!F) return err('No fleet'); setOrder(st, F, { t: 'move' }, clampX(a.x), clampX(a.y)); return ok();
    case 'stop': if (!F) return err('No fleet'); setOrder(st, F, { t: 'idle' }); return ok();
    case 'return': { if (!F) return err('No fleet'); const p = pos(st, F), to = a.target && byId(st, a.target), b = to && to.owner === owner && (to.id[0] === 'p' || to.id[0] === 's') ? to : nearestBase(st, owner, p.x, p.y); if (!b) return err('No base');
      setOrder(st, F, { t: 'return', target: b.id }, b.x, b.y); return ok(); }
    case 'attack': case 'chase': {
      if (!F) return err('No fleet'); const T = byId(st, a.target); if (!T || T.owner === owner || !T.owner) return err('Invalid target');
      if (civil(st, F)) return err('Civilian ships cannot attack');
      const p = objPos(st, T); setOrder(st, F, { t: T.id[0] === 'f' ? 'chase' : 'attack', target: T.id }, p.x, p.y); return ok();
    }
    case 'mine': { if (!F) return err('No fleet'); const A = byId(st, a.target); if (!A || A.id[0] !== 'a') return err('Not an asteroid field');
      setOrder(st, F, { t: 'mine', target: A.id }, A.x, A.y); return ok(); }
    case 'stance': if (!F || !['aggressive', 'defensive', 'passive'].includes(a.stance)) return err('Bad stance'); F.stance = a.stance; return ok();
    case 'autoWarp': if (!F) return err('No fleet'); F.autoWarp = !!a.on; return ok();
    case 'warp': if (!F) return err('No fleet'); if (!e.research.warp) return err('Research Warp Retreat first');
      if (!canWarp(st, F)) return err(F.warpCd > st.tick ? 'Warp drive cooling down' : 'Warp is jammed nearby'); warp(st, F, 'manual'); return ok();
    case 'colonize': {
      const P = byId(st, a.planet); if (!P || P.id[0] !== 'p' || P.owner) return err('Planet is not free');
      if (colonies(st, owner) + pendingCivil(st, owner, 'colonize') >= colonyCap(st, owner)) return err('Colony cap reached (upgrade HQ or research)');
      const got = takeCivil(st, owner, 'colony'); if (!got) return err('Build a Colony Ship at the Shipyard first');
      const f = newFleet(st, owner, got.base.x, got.base.y, [got.ship], { name: 'Colony Ship', stance: 'passive' });
      setOrder(st, f, { t: 'colonize', target: P.id }, P.x, P.y); return ok({ id: f.id });
    }
    case 'starbase': {
      const x = clampX(a.x), y = clampX(a.y);
      if (st.starbases.filter(s => s.owner === owner).length + pendingCivil(st, owner, 'starbase') >= C.starbaseCap) return err('Star Base limit reached (' + C.starbaseCap + ')');
      if (st.planets.some(p => Math.hypot(p.x - x, p.y - y) < 8) || st.starbases.some(s => Math.hypot(s.x - x, s.y - y) < 12)) return err('Too close to a planet or Star Base (build in empty space)');
      const got = takeCivil(st, owner, 'starbase'); if (!got) return err('Build a Construction Ship at the Shipyard first');
      const f = newFleet(st, owner, got.base.x, got.base.y, [got.ship], { name: 'Construction Ship', stance: 'passive' });
      setOrder(st, f, { t: 'starbase', x, y }, x, y); return ok({ id: f.id });
    }
    case 'deposit': { // move resources from treasury into a star base depot
      const S = byId(st, a.base); if (!S || S.id[0] !== 's' || S.owner !== owner) return err('Not your Star Base');
      const amt = a.amount || 200, c = {}; for (const r of D.RES) c[r] = Math.min(amt, Math.floor(e.res[r]));
      pay(e.res, c); for (const r in c) S.store[r] += c[r]; return ok();
    }
    case 'cancelQueue': { const q = e.sq[a.i]; if (!q) return err('Nothing queued'); e.sq.splice(a.i, 1);
      const refund = scale(e.designs[q.d].s.cost, q.n * .8), b = byId(st, q.base); const w = b && b.id[0] === 's' ? b.store : e.res; for (const r in refund) w[r] += refund[r]; return ok(); }
  }
  return err('Unknown action');
}
const ok = x => Object.assign({ ok: true }, x || {});
const err = m => ({ ok: false, err: m });
const clampX = v => Math.max(2, Math.min(C.W - 2, +v || 0));
function civil(st, f) { return f.ships.length > 0 && f.ships.every(u => stat(st, f.owner, u.d).civ); }
function takeCivil(st, owner, kind) {
  for (const b of bases(st, owner)) for (const u of b.garrison) if (stat(st, owner, u.d).civ === kind) { b.garrison.splice(b.garrison.indexOf(u), 1); return { base: b, ship: u }; }
  return null;
}

// ---------- tick ----------
function step(st) {
  st.tick++;
  const t = st.tick;
  for (const id in st.emp) {
    const e = st.emp[id];
    if (e.home) { const pr = production(st, id); for (const r of D.RES) e.res[r] += pr[r] * DT; }
    if (e.bq && t >= e.bq.end) { e.bld[e.bq.b]++; if (id === 'player') log(st, id, D.BUILD[e.bq.b].name + (e.bld[e.bq.b] === 1 ? ' built' : ' reached level ' + e.bld[e.bq.b])); e.bq = null; }
    if (e.rq && t >= e.rq.end) { e.research[e.rq.id] = true; if (id === 'player') log(st, id, 'Research complete: ' + D.RESEARCH[e.rq.id].name); e.rq = null; }
    const q = e.sq[0];
    if (q) {
      const base = byId(st, q.base);
      if (!base || base.owner !== id) e.sq.shift();
      else if (!q.end) q.end = t + sec(e.designs[q.d].s.time * Math.pow(.92, bonusLv(e.bld.shipyard)) * (base.id[0] === 's' ? 1 - modEff(base, 'shipyard') : 1));
      else if (t >= q.end) { base.garrison.push(mkShip(e, q.d)); q.n--; q.end = 0; if (q.n <= 0) { e.sq.shift(); if (id === 'player') log(st, id, e.designs[q.d].name + ' ready at ' + baseName(st, base)); } }
    }
  }
  for (const b of st.starbases) if (b.uq && t >= b.uq.end) {
    const q = b.uq; b.uq = null;
    if (q.k === 'lv') { const c = stat(st, b.owner, 'sbcore'); b.lv = sbLv(b) + 1; b.hp += c.hp * D.SB.hpPerLv; b.ar += c.armor * D.SB.hpPerLv; if (b.owner === 'player') log(st, 'player', 'Star Base reached level ' + b.lv, b.id); }
    else { const m = b.mods && b.mods[q.slot]; if (m) { m.lv++; if (b.owner === 'player') log(st, 'player', D.MODULES[m.id].name + (m.lv === 1 ? ' online' : ' reached level ' + m.lv), b.id); } }
  }
  if (t % TPS === 0) repairGarrisons(st);
  for (const f of st.fleets.slice()) if (st.fleets.includes(f)) fleetTick(st, f);
  for (const bt of st.battles.slice()) if (t >= bt.next && st.battles.includes(bt)) battleRound(st, bt);
  if (t % sec(1) === 0) npcTick(st);
  for (const id of ['ai1', 'ai2', 'ai3']) { const e = st.emp[id]; if (e.home && t >= e.ai.next) { e.ai.next = t + sec(6); AI.think(st, e, API); } }
}
function baseName(st, b) { return b.id[0] === 's' ? 'Star Base' : b.kind === 'home' ? 'home planet' : 'colony'; }
function repairGarrisons(st) {
  for (const b of st.planets.concat(st.starbases)) if (b.owner && b.kind !== 'colony' && !baseBattleAt(st, b)) for (const u of b.garrison) {
    const s = stat(st, b.owner, u.d); u.hp = Math.min(s.hp, u.hp + s.hp * C.repairRate); u.ar = Math.min(s.armor, u.ar + s.armor * C.repairRate);
  }
}
function fleetTick(st, f) {
  const t = st.tick, p = pos(st, f);
  if (!f.ships.length) return removeFleet(st, f);
  // supply & debuff changes alter speed: re-anchor so position stays continuous
  const sup = inSupply(st, f.owner, p.x, p.y);
  if (sup !== f.supply) f.supply = sup;
  const v = fleetSpeed(st, f); if (Math.abs(v - f.spd) > 1e-6) reanchor(st, f, f.x1, f.y1);
  const o = f.order;
  if (f.bat) { if (battleOf(st, f)) return; f.bat = null; resume(st, f); return; } // locked in a battle: battleRound() drives it
  if (o.t === 'chase' || o.t === 'attack') {
    const T = byId(st, o.target);
    if (!T || T.owner === f.owner || !T.owner) { setOrder(st, f, { t: 'idle' }); return; }
    const tp = objPos(st, T);
    if (o.t === 'chase' && t % 2 === 0) reanchor(st, f, tp.x, tp.y);
    if (Math.hypot(tp.x - p.x, tp.y - p.y) <= C.contact + (T.r || 0)) {
      if (!civil(st, f)) engage(st, f, T);
    }
    return;
  }
  if (o.t === 'mine') {
    const A = byId(st, o.target); if (!A || A.amount <= 0) return goHome(st, f);
    if (!p.done) return;
    const cap = cmdOf(st, f.owner, f.ships) * 60, have = Object.values(f.cargo).reduce((a, b) => a + b, 0);
    const take = Math.min(A.amount, cap - have, f.ships.length * 4 * DT);
    if (take <= 0) return goHome(st, f);
    A.amount -= take; f.cargo[A.res] = (f.cargo[A.res] || 0) + take; return;
  }
  if (p.done && (o.t === 'return' || o.t === 'colonize' || o.t === 'starbase')) return arrive(st, f);
  if (p.done && o.t === 'move') { // a move that ends on an asteroid field starts mining instead of idling there
    const A = !civil(st, f) && st.asteroids.find(a => a.amount > 0 && Math.hypot(a.x - p.x, a.y - p.y) < 3);
    f.order = A ? { t: 'mine', target: A.id } : { t: 'idle' }; if (A) return;
  }
  // stances
  if (t % 2 || f.noEngage > t || civil(st, f)) return;
  const sens = fleetSensor(st, f);
  // empires' move orders are honored (no diverting mid-march); NPC wanderers still pounce
  if (f.stance === 'aggressive' && (o.t === 'idle' || (!isEmpire(f.owner) && (o.t === 'move' || o.t === 'return')))) {
    let best = null, bd = sens;
    for (const g of st.fleets) {
      if (g === f || !hostile(g.owner, f.owner) || g.noEngage > t) continue;
      if (f.owner === 'pirates' && power(st, g.owner, g.ships) > .8 * power(st, f.owner, f.ships) && !civil(st, g)) continue; // pirates hunt weak prey
      if (f.owner === 'monsters' && g.owner === 'monsters') continue;
      const d = dist(p, pos(st, g)); if (d < bd) { bd = d; best = g; }
    }
    if (best) { const bp = pos(st, best); setOrder(st, f, { t: 'chase', target: best.id, prev: o.t === 'move' ? { x: f.x1, y: f.y1 } : null }, bp.x, bp.y); }
  } else if (f.stance === 'passive' && o.t !== 'return') {
    const threat = st.fleets.find(g => hostile(g.owner, f.owner) && g.order.target === f.id && dist(p, pos(st, g)) < sens);
    if (threat) goHome(st, f);
  }
}
function goHome(st, f) {
  const p = pos(st, f), b = nearestBase(st, f.owner, p.x, p.y);
  if (!b) { f.order = { t: 'idle' }; return; }
  setOrder(st, f, { t: 'return', target: b.id }, b.x, b.y);
}
function arrive(st, f) {
  const o = f.order, e = st.emp[f.owner];
  if (o.t === 'return') {
    const b = byId(st, o.target);
    if (!b || b.owner !== f.owner) return goHome(st, f);
    b.garrison.push(...f.ships);
    const wallet = b.id[0] === 's' ? b.store : e.res;
    for (const r in f.cargo) wallet[r] = (wallet[r] || 0) + f.cargo[r];
    removeFleet(st, f); return;
  }
  if (o.t === 'colonize') {
    const P = byId(st, o.target);
    if (!P || P.owner || colonies(st, f.owner) >= colonyCap(st, f.owner)) { if (f.owner === 'player') log(st, 'player', 'Colonization failed: planet taken or cap reached'); return goHome(st, f); }
    P.owner = f.owner; P.kind = 'colony'; P.garrison = [];
    if (f.owner === 'player') log(st, 'player', 'New colony founded on a ' + D.PLANET[P.type].name, P.id);
    removeFleet(st, f); return;
  }
  if (o.t === 'starbase') {
    const sb = { id: nid(st, 's'), owner: f.owner, x: o.x, y: o.y, r: 3, hp: 0, ar: 0, store: { metal: 0, crystal: 0, gas: 0, energy: 0 }, garrison: [], lv: 1, mods: [null, null, null], uq: null, gateCd: 0 };
    const core = stat(st, f.owner, 'sbcore'); sb.hp = core.hp; sb.ar = core.armor;
    st.starbases.push(sb);
    if (f.owner === 'player') log(st, 'player', 'Star Base online', sb.id);
    removeFleet(st, f);
  }
}
function removeFleet(st, f) { const i = st.fleets.indexOf(f); if (i >= 0) st.fleets.splice(i, 1); }

// ---------- combat: ongoing RoK-style battles ----------
// Contact locks the fleets (and maybe one base) into a battle in st.battles. Every C.battleTick seconds one exchange of fire runs
// at C.battleDmg damage with focus fire, so ships die one at a time over ~15-40 s. Fleets of either side's owner can join
// (reinforce), leave (retreat: the enemy gets a parting volley) or warp out. A third empire waits until the battle is over.
function counts(st, owner, ships) { const c = {}; for (const u of ships) { const n = stat(st, owner, u.d).name; c[n] = (c[n] || 0) + 1; } return c; }
const addCounts = (to, c) => { for (const k in c) to[k] = (to[k] || 0) + c[k]; };
function label(st, owner, thing) { return st.emp[owner].name + (thing ? ' · ' + thing : ''); }
const battleOf = (st, o) => (o && o.bat && st.battles.find(b => b.id === o.bat)) || null;
const baseBattleAt = (st, b) => st.battles.find(x => x.base === b.id) || null;
const sideKey = (bt, o) => o.id[0] === 'f' ? (bt.a.fleets.includes(o.id) ? 'a' : bt.b.fleets.includes(o.id) ? 'b' : null) : bt.base === o.id ? 'b' : null;
const foe = k => k === 'a' ? 'b' : 'a';
function bnote(bt, msg) { const ph = bt.rounds[bt.rounds.length - 1]; if (ph) ph.note = (ph.note ? ph.note + ' · ' : '') + msg; else bt.pre = (bt.pre ? bt.pre + ' · ' : '') + msg; }
function fleetsOf(st, bt, k) { return bt[k].fleets.map(id => byId(st, id)).filter(f => f && f.bat === bt.id && f.ships.length); }
// base defenders: Star Base core (hull lives on the base), defense platforms (kept on the battle), warships in the garrison
function baseDefs(st, bt, b) {
  const list = [];
  if (b.id[0] === 's' && b.hp > 0) list.push({ st: stat(st, b.owner, 'sbcore'), hp: b.hp, ar: b.ar, sh: b.sh, ref: b, atk: sbAtk(b) });
  for (const t of bt.turrets) if (t.hp > 0) list.push({ st: stat(st, b.owner, 'turret'), hp: t.hp, ar: t.ar, sh: t.sh, ref: t, atk: sbAtk(b) });
  for (const u of b.garrison) if (!stat(st, b.owner, u.d).civ) list.push({ st: stat(st, b.owner, u.d), hp: u.hp, ar: u.ar, sh: u.sh, ref: u, atk: sbAtk(b) });
  return list;
}
const wrapFleet = (st, f) => f.ships.map(u => ({ st: stat(st, f.owner, u.d), hp: u.hp, ar: u.ar, sh: u.sh, ref: u, atk: fleetAtk(st, f) }));
function sideShips(st, bt, k) {
  let list = []; for (const f of fleetsOf(st, bt, k)) list = list.concat(wrapFleet(st, f));
  const b = k === 'b' && bt.base && byId(st, bt.base); if (b && b.owner === bt.b.owner) list = list.concat(baseDefs(st, bt, b));
  return { name: bt[k].name, owner: bt[k].owner, ships: list };
}
const writeBack = side => { for (const u of side.ships) { u.ref.hp = Math.max(0, u.hp); u.ref.ar = Math.max(0, u.ar); u.ref.sh = u.sh; } };
const sidePower = side => BT.strength(side.ships);
function joinSide(st, bt, k, f) {
  const p = pos(st, f); f.dest = { x: f.x1, y: f.y1 }; f.x0 = f.x1 = p.x; f.y0 = f.y1 = p.y; f.t0 = st.tick; // locked in place while fighting
  f.bat = bt.id; f.p0 = power(st, f.owner, f.ships); if (!bt[k].fleets.includes(f.id)) bt[k].fleets.push(f.id);
  addCounts(bt[k].before, counts(st, f.owner, f.ships)); bt[k].s0 += f.p0;
  if (bt.r) bnote(bt, (f.name || 'Fleet') + ' joined');
}
function engage(st, f, T) {
  if (f.bat) return null;
  let bt = T.id[0] === 'f' ? battleOf(st, T) : baseBattleAt(st, T);
  if (bt) { const k = sideKey(bt, T); if (k && bt[foe(k)].owner === f.owner) joinSide(st, bt, foe(k), f); return bt; } // else a third empire waits its turn
  if (T.id[0] === 'f' && T.bat) return null;
  const p = pos(st, f), tp = objPos(st, T), d = Math.hypot(p.x - tp.x, p.y - tp.y) || 1, gap = C.battleGap + (T.r || 0);
  if (d < gap) { const nx = tp.x + (p.x - tp.x) / d * gap, ny = tp.y + (p.y - tp.y) / d * gap; f.x0 = f.x1 = clampX(nx); f.y0 = f.y1 = clampX(ny); f.t0 = st.tick; }
  const fp = pos(st, f);
  bt = { id: nid(st, 'b'), x: +((fp.x + tp.x) / 2).toFixed(2), y: +((fp.y + tp.y) / 2).toFixed(2), t0: st.tick, next: st.tick + sec(C.battleTick), r: 0, base: null, turrets: [],
    a: { owner: f.owner, name: label(st, f.owner, f.name), fleets: [], before: {}, out: {}, s0: 0, pOut: 0 },
    b: { owner: T.owner, name: '', fleets: [], before: {}, out: {}, s0: 0, pOut: 0 }, rounds: [], last: null };
  st.battles.push(bt);
  joinSide(st, bt, 'a', f);
  if (T.id[0] === 'f') { bt.b.name = label(st, T.owner, T.name); joinSide(st, bt, 'b', T); }
  else {
    const e = st.emp[T.owner], tur = stat(st, T.owner, 'turret'), n = T.kind === 'home' ? e.bld.defense : T.kind === 'colony' ? 1 : D.SB.turrets(sbLv(T));
    bt.base = T.id; bt.b.name = label(st, T.owner, baseName(st, T)); bt.x = T.x; bt.y = T.y;
    for (let i = 0; i < n; i++) bt.turrets.push({ d: 'turret', hp: tur.hp, ar: tur.armor });
    const defs = baseDefs(st, bt, T); addCounts(bt.b.before, counts(st, T.owner, defs.map(u => u.ref.d ? u.ref : { d: 'sbcore' }))); bt.b.s0 += BT.strength(defs);
  }
  if (f.owner === 'player' || T.owner === 'player') log(st, 'player', '⚔ Battle: ' + bt.a.name + ' vs ' + bt.b.name, bt.id);
  return bt;
}
// leave a battle alive; parting = the enemy side gets one free volley at this fleet first
function leaveBattle(st, f, parting) {
  const bt = battleOf(st, f); f.bat = null; if (!bt) return;
  const k = sideKey(bt, f); if (!k) return;
  if (parting && f.ships.length) {
    const me = { name: f.name, owner: f.owner, ships: wrapFleet(st, f) }, en = sideShips(st, bt, foe(k));
    BT.prep(me); BT.prep(en); BT.round(R(st), me, en, Math.max(3, bt.r), { k: C.battleDmg * C.partingHit, focus: true, only: 1 });
    writeBack(me); f.ships = f.ships.filter(u => u.hp > 0);
  }
  bt[k].fleets.splice(bt[k].fleets.indexOf(f.id), 1);
  addCounts(bt[k].out, counts(st, f.owner, f.ships)); bt[k].pOut += power(st, f.owner, f.ships);
  if (!parting) bt[k].warped = true;
  bnote(bt, (f.name || 'Fleet') + (parting ? ' retreated' : ' warped out'));
  f.noEngage = st.tick + sec(C.retreatSafe); // stance hunters leave a retreating fleet alone for a while
  if (!f.ships.length) removeFleet(st, f);
}
function battleRound(st, bt) {
  bt.next = st.tick + sec(C.battleTick);
  for (const k of ['a', 'b']) bt[k].fleets = bt[k].fleets.filter(id => { const f = byId(st, id); return f && f.bat === bt.id; });
  const base = bt.base && byId(st, bt.base);
  if (bt.base && (!base || base.owner !== bt.b.owner)) bt.base = null;
  const A = sideShips(st, bt, 'a'), B = sideShips(st, bt, 'b');
  if (!A.ships.length || !B.ships.length || bt.r >= C.battleMaxRounds) return endBattle(st, bt);
  bt.r++;
  BT.prep(A); BT.prep(B);
  const L = BT.round(R(st), A, B, bt.r, { k: C.battleDmg, focus: true, mul: [sqMul(A), sqMul(B)] });
  writeBack(A); writeBack(B);
  // phases of 5 exchanges keep the report short
  const pi = Math.floor((bt.r - 1) / 5);
  let ph = bt.rounds[pi];
  if (!ph) { ph = bt.rounds[pi] = { r: pi * 5 * C.battleTick + '–' + (pi + 1) * 5 * C.battleTick + 's', sides: [0, 1].map(() => ({ shots: 0, hits: 0, intercepted: 0, dmg: { shield: 0, armor: 0, hull: 0 }, kills: [] })) }; if (bt.pre) { ph.note = bt.pre; bt.pre = null; } }
  L.sides.forEach((s, i) => { const P = ph.sides[i]; P.shots += s.shots; P.hits += s.hits; P.intercepted += s.intercepted; for (const q in s.dmg) P.dmg[q] += s.dmg[q]; P.kills.push(...s.kills); });
  ph.left = L.left; ph.formation = [A.formation, B.formation];
  bt.last = { t: st.tick, dmg: L.sides.map(s => s.dmg.shield + s.dmg.armor + s.dmg.hull), kills: L.sides.map(s => s.kills.length), hits: L.sides.map(s => s.hits) };
  // casualties
  for (const k of ['a', 'b']) for (const f of bt[k].fleets.map(id => byId(st, id))) {
    f.ships = f.ships.filter(u => u.hp > 0);
    if (!f.ships.length) { const w = fleetsOf(st, bt, foe(k))[0]; if (w) loot(st, w, f); bnote(bt, (f.name || 'Fleet') + ' destroyed'); removeFleet(st, f); }
  }
  if (base) { base.garrison = base.garrison.filter(u => u.hp > 0 || stat(st, base.owner, u.d).civ); bt.turrets = bt.turrets.filter(t => t.hp > 0); }
  // decisions: auto-warp, passive flees, AI retreats when clearly losing
  const pw = { a: sidePower(sideShips(st, bt, 'a')), b: sidePower(sideShips(st, bt, 'b')) };
  for (const k of ['a', 'b']) for (const f of fleetsOf(st, bt, k)) {
    const left = f.p0 ? power(st, f.owner, f.ships) / f.p0 : 1;
    if (f.autoWarp && canWarp(st, f) && left <= C.warpThreshold) { warp(st, f, 'auto'); continue; }
    if (f.stance === 'passive' || civil(st, f)) { leaveBattle(st, f, true); if (st.fleets.includes(f)) goHome(st, f); continue; }
    if (f.owner !== 'player' && f.owner !== 'monsters' && left < .6 && pw[k] < pw[foe(k)] * C.aiRetreat) { leaveBattle(st, f, true); if (st.fleets.includes(f)) { if (isEmpire(f.owner)) goHome(st, f); else fleeFrom(st, f, bt); } }
  }
  const A2 = sideShips(st, bt, 'a'), B2 = sideShips(st, bt, 'b');
  if (!A2.ships.length || !B2.ships.length) return endBattle(st, bt);
  return null;
}
// RoK-like square-root law: a side's damage grows with sqrt(strength), not linearly, so big stacks win but not instantly
// and the last few ships still bite (no endless tail)
const sqMul = side => Math.pow(C.battleRef / Math.max(1, BT.strength(side.ships)), C.battleExp);
function fleeFrom(st, f, bt) { const p = pos(st, f), d = Math.hypot(p.x - bt.x, p.y - bt.y) || 1; setOrder(st, f, { t: 'move' }, clampX(p.x + (p.x - bt.x) / d * 30), clampX(p.y + (p.y - bt.y) / d * 30)); }
function endBattle(st, bt) {
  st.battles.splice(st.battles.indexOf(bt), 1);
  const FA = fleetsOf(st, bt, 'a'), FB = fleetsOf(st, bt, 'b'), A = sideShips(st, bt, 'a'), B = sideShips(st, bt, 'b');
  for (const f of FA.concat(FB)) { f.bat = null; f.p0 = 0; }
  const b = bt.base && byId(st, bt.base);
  if (b && b.id[0] === 's') b.sh = undefined;
  const lost = k => { const S0 = bt[k].s0; return S0 ? Math.max(0, 1 - (sidePower(k === 'a' ? A : B) + bt[k].pOut) / S0) : 1; };
  const lostA = +lost('a').toFixed(3), lostB = +lost('b').toFixed(3);
  const aAlive = A.ships.length > 0, bAlive = B.ships.length > 0;
  const winner = aAlive && !bAlive ? 'A' : !aAlive ? 'B' : lostA > lostB ? 'B' : lostA < lostB ? 'A' : 'B';
  const an = st.emp[bt.a.owner].name, bn = st.emp[bt.b.owner].name, W = winner === 'A' ? FA : FB, Lz = winner === 'A' ? FB : FA;
  let outcome;
  if (bt.base) {
    const bo = st.emp[bt.b.owner].name;
    if (winner === 'A' && b && FA.length) {
      const f = FA[0];
      if (b.id[0] === 's') {
        for (const r of D.RES) f.cargo[r] = (f.cargo[r] || 0) + Math.floor(b.store[r] * C.sbDrop * (1 - modEff(b, 'storage')));
        st.starbases.splice(st.starbases.indexOf(b), 1); outcome = an + ' destroyed a ' + bo + ' Star Base';
      } else if (b.kind === 'colony' && isEmpire(f.owner)) { b.owner = f.owner; b.garrison = []; outcome = an + ' captured a ' + bo + ' colony'; }
      else {
        const cap = FA.reduce((a, g) => a + cmdOf(st, g.owner, g.ships), 0) * 60, e = st.emp[bt.b.owner];
        for (const r of D.RES) { const k = Math.min(Math.floor(e.res[r] * C.raidFrac), cap / 4); e.res[r] -= k; f.cargo[r] = (f.cargo[r] || 0) + k; }
        outcome = an + ' raided the ' + bo + ' ' + baseName(st, b);
      }
      for (const g of FA) { g.noEngage = st.tick + sec(3); if (isEmpire(g.owner)) goHome(st, g); else setOrder(st, g, { t: 'idle' }); }
    } else {
      outcome = bo + ' ' + (b ? baseName(st, b) : 'base') + ' held against ' + an;
      for (const g of FA) { g.noEngage = st.tick + sec(10); if (isEmpire(g.owner)) goHome(st, g); else setOrder(st, g, { t: 'idle' }); }
      for (const g of FB) resume(st, g);
    }
  } else {
    outcome = (winner === 'A' ? an : bn) + ' won';
    if (!Lz.length) outcome += ', ' + (winner === 'A' ? bn : an) + (bt[winner === 'A' ? 'b' : 'a'].pOut ? (bt[winner === 'A' ? 'b' : 'a'].warped ? ' warped out' : ' retreated') : ' fleet destroyed');
    else { outcome += ', ' + (winner === 'A' ? bn : an) + ' retreated'; for (const g of Lz) { g.noEngage = st.tick + sec(10); if (isEmpire(g.owner)) goHome(st, g); else fleeFrom(st, g, bt); } }
    for (const g of W) { g.noEngage = st.tick + sec(2); resume(st, g); }
  }
  const after = (k, S) => { const c = {}; addCounts(c, bt[k].out); addCounts(c, counts(st, S.owner, S.ships.map(u => u.ref.d ? u.ref : { d: 'sbcore' }))); return c; };
  const r = { id: nid(st, 'r'), tick: st.tick, t0: bt.t0, dur: bt.r * C.battleTick, x: +bt.x.toFixed(1), y: +bt.y.toFixed(1),
    a: { owner: bt.a.owner, name: bt.a.name, before: bt.a.before, after: after('a', A), lost: lostA },
    b: { owner: bt.b.owner, name: bt.b.name, before: bt.b.before, after: after('b', B), lost: lostB },
    winner, rounds: bt.rounds, outcome, formation: bt.rounds.length ? bt.rounds[bt.rounds.length - 1].formation : [false, false] };
  st.reports.push(r); if (st.reports.length > 40) st.reports.shift();
  if (bt.a.owner === 'player' || bt.b.owner === 'player') log(st, 'player', 'Battle: ' + outcome, r.id);
  bt.report = r.id;
  return r;
}
// after a won battle: chasers go back to their earlier move (or hold); everyone else carries on with the order they had
function resume(st, g) {
  const o = g.order, d = g.dest; g.dest = null;
  if (o.t === 'chase' || o.t === 'attack') { const pv = o.prev; setOrder(st, g, pv ? { t: 'move' } : { t: 'idle' }, pv ? pv.x : undefined, pv ? pv.y : undefined); }
  else if (d && o.t !== 'idle') setOrder(st, g, o, d.x, d.y); else setOrder(st, g, { t: 'idle' });
}
// instant resolve (tests / tools): engage and run exchanges until the battle ends
function resolveNow(st, bt) { let r = null; for (let i = 0; i <= C.battleMaxRounds + 1 && !r; i++) r = battleRound(st, bt); return r; }
function fleetBattle(st, f, g) { const bt = engage(st, f, g); return bt ? resolveNow(st, bt) : null; }
function baseBattle(st, f, b) { const bt = engage(st, f, b); return bt ? resolveNow(st, bt) : null; }
function loot(st, win, lose) {
  if (lose.owner === 'pirates' || lose.owner === 'monsters') {
    const k = lose.owner === 'monsters' ? 600 : 120;
    for (const r of D.RES) win.cargo[r] = (win.cargo[r] || 0) + k;
  }
  for (const r in lose.cargo) win.cargo[r] = (win.cargo[r] || 0) + lose.cargo[r];
}
const sbAtk = b => b.id[0] === 's' ? 1 + modEff(b, 'defense') : 1; // Weapon Battery boosts the base side's damage
// Warp Retreat: lose ~20% of ships, jump to nearest own base, damaged debuff, cooldown
function warp(st, f, why) {
  const p = pos(st, f), b = nearestBase(st, f.owner, p.x, p.y);
  const n = f.ships.length, lose = n > 1 ? Math.max(1, Math.round(n * C.warpLoss)) : 0;
  for (let i = 0; i < lose; i++) f.ships.splice((rand(st) * f.ships.length) | 0, 1);
  if (f.bat) leaveBattle(st, f, false);
  f.warpCd = st.tick + sec(C.warpCooldown); f.dmgUntil = st.tick + sec(C.warpDamaged); f.noEngage = st.tick + sec(5);
  const to = b || p;
  f.x0 = f.x1 = to.x + 3; f.y0 = f.y1 = to.y + 3; f.t0 = st.tick; f.order = { t: 'idle' }; f.spd = fleetSpeed(st, f);
  if (f.owner === 'player') log(st, 'player', f.name + ' warped to safety (' + why + '), lost ' + lose + ' ships', f.id);
  return lose;
}

// ---------- pirates & monsters ----------
function npcTick(st) {
  const t = st.tick;
  for (const f of st.fleets) {
    if (isEmpire(f.owner) || f.bat || f.order.t !== 'idle' || f.noEngage > t + sec(5)) continue;
    if (rand(st) < (f.owner === 'monsters' ? .03 : .15)) {
      const p = pos(st, f);
      setOrder(st, f, { t: 'move' }, clampX(p.x + (rand(st) - .5) * 60), clampX(p.y + (rand(st) - .5) * 60));
    }
  }
  // occasionally pirates raid a weakly defended colony
  if (t % sec(45) === 0) {
    const pir = st.fleets.filter(f => f.owner === 'pirates' && f.order.t !== 'attack');
    const cols = st.planets.filter(p => p.kind === 'colony' && !p.garrison.length);
    if (pir.length && cols.length) { const f = pir[(rand(st) * pir.length) | 0], c = cols[(rand(st) * cols.length) | 0];
      if (dist(pos(st, f), c) < 70) setOrder(st, f, { t: 'attack', target: c.id }, c.x, c.y); }
  }
  if (t % sec(40) === 0 && st.fleets.filter(f => f.owner === 'pirates').length < 4) spawnPirates(st);
}

const API = { act, pos, byId, bases, colonies, colonyCap, cmdCap, cmdOf, power, nearestBase, stat, buildCost, afford, rand, civil, dist, pendingCivil, production, bldCheck, bldOut, minerPicks, civilCheck, civilCount, civilLimit, sbLv, sbMaxLv, sbCheck, sbLvCost, modCost, modLv, modEff, sbYardSize, sbCore, sbAtk, jamSlow, gateAt };
function save(st) { return JSON.stringify(st); }
function load(s) { const st = JSON.parse(s); if (!st || st.v !== 1) throw new Error('bad save'); return migrate(st); }
// older saves: star bases get level/modules; civil template designs pick up current hull costs/times (ships already built are kept)
function migrate(st) {
  if (!st.battles) st.battles = []; // pre-battle saves: fights were instant, nothing is locked
  for (const f of st.fleets) if (f.bat && !st.battles.some(b => b.id === f.bat)) f.bat = null;
  // the old Warp Jammer research is gone: only the Jammer Array module jams now
  for (const b of st.starbases) { delete b.jammer; if (!b.lv) b.lv = 1; if (!b.mods) b.mods = [null, null, null]; if (b.uq === undefined) b.uq = null; if (!b.gateCd) b.gateCd = 0; }
  for (const id in st.emp) { const e = st.emp[id]; if (e.research) delete e.research.jammer; if (e.rq && !D.RESEARCH[e.rq.id]) e.rq = null; }
  for (const id in st.emp) for (const d of Object.values(st.emp[id].designs)) {
    const t = d.tpl && D.HULLS[d.hull] && D.HULLS[d.hull].civ && D.TEMPLATES.find(x => x.id === d.id); if (t) d.s = BT.compile(t, null, true).s;
  }
  return st;
}
return Object.assign({ D, BT, DT, TPS, sec, newGame, step, save, load, fleetSpeed, fleetSensor, inSupply, supplyRange, canWarp, warp, fleetBattle, baseBattle, engage, leaveBattle, battleRound, battleOf, sideKey, newFleet, mkShip, buildTime, isEmpire, objPos, counts }, API);
});
