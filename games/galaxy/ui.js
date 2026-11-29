// Blackhole Throne: HUD, selection card, modal sheets, designer and map input. Talks to the sim only via act().
(function () {
const S = self.NTSim, D = S.D, R = self.NTRender, SPR = self.SPR, $ = id => document.getElementById(id);
const ME = 'player', ICON = { metal: '⬢', crystal: '◆', gas: '●', energy: '⚡' }, RCOL = { metal: '#cfd8dc', crystal: '#80deea', gas: '#ffb74d', energy: '#fff176' };
const seen = new WeakSet();
const ui = { toasts: false, sel: null, fleet: null, mark: null, sheet: null, view: null, des: null, picks: {}, lastLog: 0, touchT: 0, G: null };
const st = () => ui.G.st;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmt = n => n >= 1e4 ? (n / 1e3).toFixed(1) + 'k' : Math.floor(n) + '';
const fmtC = n => n >= 1e6 ? (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + 'k' : Math.floor(n) + ''; // HUD chips
const clock = t => { const s = Math.floor(t / S.TPS); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const secs = ticks => Math.max(0, Math.ceil(ticks / S.TPS)) + 's';
// resource icons: Broz's painted icons (art/ui/res-*.webp) when loaded, else small distinct inline SVGs
const RNAME = { metal: 'Metal', crystal: 'Crystal', gas: 'Gas', energy: 'Energy' };
const svg = b => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${b}</svg>`);
const RSVG = {
  metal: svg('<path d="M2 13l2-4h8l2 4z" fill="#cfd8dc" stroke="#263238"/><path d="M4.5 8.5l1.5-3.5h4l1.5 3.5z" fill="#eceff1" stroke="#263238"/>'),
  crystal: svg('<path d="M8 1l5 6-5 8-5-8z" fill="#80deea" stroke="#004d56"/><path d="M8 1v14M3 7h10" stroke="#e0f7fa" stroke-width=".7"/>'),
  gas: svg('<rect x="4" y="3.5" width="8" height="11" rx="3" fill="#ffb74d" stroke="#4e2a00"/><rect x="6" y="1.5" width="4" height="2.5" fill="#8d6e63" stroke="#4e2a00"/>'),
  energy: svg('<path d="M9.5 1L3 9h4l-1 6 7-9H9z" fill="#fff176" stroke="#6d4c00" stroke-linejoin="round"/>'),
};
for (const r of D.RES) { SPR.define('res-' + r, ['ui/res-' + r]); SPR.ready('res-' + r); }
const ri = r => { const im = SPR.img('res-' + r); return `<img class="ri" src="${im ? im.src : RSVG[r]}" alt="${RNAME[r]}" data-tip="res:${r}">`; };
const costHtml = (c, res) => Object.keys(c).filter(r => c[r]).map(r => `<span class="cst${res && res[r] < c[r] ? ' no' : ''}">${ri(r)}${RNAME[r]} ${fmt(c[r])}</span>`).join('<i class="sep">·</i>');
const owner = id => st().emp[id];
const counts = (o, ships) => { const c = S.counts(st(), o, ships); return Object.keys(c).map(k => c[k] + ' ' + k).join(' · ') || 'none'; };
function act(a, quiet) { const r = S.act(st(), ME, a); if (!r.ok && !quiet) toast('⚠ ' + r.err); refresh(true); return r; }

// ---------- HUD ----------
function hud() {
  const e = owner(ME), pr = S.production(st(), ME);
  const rh = D.RES.map(r => `<span class="r" style="color:${RCOL[r]}" data-tip="res:${r}">${ri(r)}${fmtC(e.res[r])}<small>+${fmtC(pr[r])}</small></span>`).join('');
  if (rh !== ui.resHtml) { ui.resHtml = rh; $('res').innerHTML = rh; } // only touch the DOM when a chip changes (keeps taps/hover stable)
  const sp = ui.G.speed + '×'; if ($('spd').textContent !== sp) $('spd').textContent = sp;
  for (const l of st().log) if (!seen.has(l)) { seen.add(l); if (l.who === ME && ui.toasts) toast(l.msg, l.ref); }
}
function toast(msg, ref, ms) {
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg;
  d.onclick = () => { if (ref && ref[0] === 'r') { openSheet('reports'); showReport(ref); } else if (ref) select(ref, true); d.remove(); };
  $('toasts').prepend(d); const cap = innerHeight < 500 ? 2 : 3; while ($('toasts').children.length > cap) $('toasts').lastChild.remove();
  setTimeout(() => d.remove(), ms || 4500);
}

// ---------- selection card ----------
function select(id, center) {
  ui.sel = id; const o = id && S.byId(st(), id);
  if (o && o.id[0] === 'f' && o.owner === ME) ui.fleet = o.id;
  if (o && center) { const p = S.objPos(st(), o); R.cam.x = p.x; R.cam.y = p.y; }
  card();
}
function fleetLine(f) { if (f.bat) return '⚔ In battle'; const o = f.order, T = o.target && S.byId(st(), o.target), on = T && T.owner && owner(T.owner); return { idle: 'Holding position', move: 'Moving', return: 'Returning to base', chase: 'Chasing ' + (on ? on.name : 'target'), attack: 'Attacking ' + (on ? on.name : 'target'), mine: 'Mining asteroids', colonize: 'Flying to colonize', starbase: 'Flying to build a Star Base' }[o.t] || o.t; }
// asteroid card: fleets already in space get "Mine" buttons; every base with warships gets a one-tap "send miners" (launch + mine)
function sendMiners(G, o) {
  const inSpace = G.fleets.filter(f => f.owner === ME && !S.civil(G, f));
  const myF = ui.fleet && S.byId(G, ui.fleet), sel = myF && !S.civil(G, myF) ? [myF] : inSpace.slice(0, 3);
  const bs = S.bases(G, ME).map(b => ({ b, pk: S.minerPicks(G, ME, b) })).filter(x => x.pk.n)
    .sort((a, b) => (b.b.kind === 'home') - (a.b.kind === 'home') || S.dist(a.b, o) - S.dist(b.b, o)).slice(0, 3);
  let h = sel.length ? `<div class="row">${sel.map(f => `<button class="b" data-a='${JSON.stringify({ type: 'mine', target: o.id, fleet: f.id })}'>⛏ Mine (${esc(f.name)})</button>`).join('')}</div>` : '';
  if (bs.length) h += `<div class="send"><div class="muted">Send miners</div>${bs.map(({ b, pk }) => {
    const name = b.id[0] === 's' ? 'Star Base' : b.kind === 'home' ? 'Home' : 'Colony', half = S.minerPicks(G, ME, b, 'half');
    return `<div class="row"><button class="b" data-tip="sendmine" data-a='${JSON.stringify({ type: 'launchMine', base: b.id, target: o.id })}'>⛏ Send from ${name} (${pk.n} ships, hold ${fmt(pk.hold)})</button>${half.n < pk.n ? `<button class="b alt sm" data-tip="sendmine" data-a='${JSON.stringify({ type: 'launchMine', base: b.id, target: o.id, share: 'half' })}'>½ (${half.n})</button>` : ''}</div>`;
  }).join('')}</div>`;
  if (!sel.length && !bs.length) h += '<div class="row"><button class="b alt" data-sheet="home">🛠 Build ships first</button></div>';
  return h;
}
function jumpRow(G, f) {
  const from = S.gateAt(G, f); if (!from) return '';
  const to = G.starbases.filter(s => s !== from && s.owner === ME && S.modLv(s, 'jumpgate'));
  if (!to.length) return '<div class="muted">🚪 At a Jump Gate · build a second gate at another Star Base to jump</div>';
  return `<div class="row">${to.map(s => { const cd = Math.max(from.gateCd || 0, s.gateCd || 0) - G.tick; return `<button class="b" data-tip="jump" ${cd > 0 ? 'disabled' : ''} data-a='${JSON.stringify({ type: 'jump', fleet: f.id, to: s.id })}'>🚪 Jump to Star Base ${G.starbases.filter(x => x.owner === ME).indexOf(s) + 1}${cd > 0 ? ' · ' + secs(cd) : ''}</button>`; }).join('')}</div>`;
}
// Star Base level + 3 module slots (own bases). Empty slot -> picker (ui.sbPick = slot). Everything goes through act().
const modIcon = id => { const im = SPR.img('mod-' + id); return im ? `<img class="ri mi" src="${im.src}" alt="">` : `<span class="mi">${D.MODULES[id].icon}</span>`; };
for (const id in D.MODULES) { SPR.define('mod-' + id, ['ui/mod-' + id]); SPR.ready('mod-' + id); } // preload so the picker shows painted icons at once
function sbPanel(G, b) {
  const e = owner(ME), lv = S.sbLv(b), q = b.uq, left = q ? secs(q.end - G.tick) : '';
  const up = S.sbCheck(G, ME, b, 'lv');
  let h = `<div class="sbp"><div class="t"><span class="info" data-tip="sblv">⭐ Star Base Lv ${lv}/${D.SB.maxLv}</span><span class="sp"></span>${q && q.k === 'lv' ? '⏳ ' + left
    : up.max ? '<span class="muted">Max</span>' : `<button class="b sm" ${up.ok ? '' : 'disabled'} data-a='${JSON.stringify({ type: 'sbUpgrade', base: b.id })}'>Upgrade · ${D.SB.lvTime[lv + 1]}s</button>`}</div>`;
  if (!up.ok && !up.max && !(q && q.k === 'lv')) h += `<div class="req">${up.why.map(esc).join(' · ')}</div>`;
  if (!up.max && !(q && q.k === 'lv')) h += `<div class="cost">${costHtml(S.sbLvCost(lv + 1), e.res)}</div>`;
  if (ui.sbPick != null && ui.sbPickBase === b.id && !(b.mods || [])[ui.sbPick]) {
    const slot = ui.sbPick;
    h += `<div class="t" style="margin-top:6px">Slot ${slot + 1}: pick a module<span class="sp"></span><button class="b sm alt" data-sbpick="">Cancel</button></div>`;
    for (const id in D.MODULES) {
      const M = D.MODULES[id], ck = S.sbCheck(G, ME, b, 'mod', slot, id), c = S.modCost(id, 1);
      h += `<div class="slot pick"><div class="t">${modIcon(id)}<span class="info" data-tip="mod:${id}">${M.name}</span><span class="sp"></span><button class="b sm" ${ck.ok ? '' : 'disabled'} data-a='${JSON.stringify({ type: 'sbModule', base: b.id, slot, mod: id })}'>Build · ${D.SB.modTime[1]}s</button></div>
        <div class="muted">${M.txt(M.eff[0], 1)}</div>${ck.ok ? '' : `<div class="req">${ck.why.map(esc).join(' · ')}</div>`}<div class="cost">${costHtml(c, e.res)}</div></div>`;
    }
    return h + '</div>';
  }
  D.SB.slots.forEach((need, i) => {
    const m = (b.mods || [])[i], busy = q && q.slot === i;
    if (lv < need) { h += `<div class="slot off"><div class="t">🔒 Slot ${i + 1}<span class="sp"></span><span class="muted">opens at Star Base Lv ${need}</span></div></div>`; return; }
    if (!m) { h += `<div class="slot"><div class="t">➕ Slot ${i + 1} · empty<span class="sp"></span><button class="b sm" ${q ? 'disabled' : ''} data-sbpick="${i}" data-sbbase="${b.id}">Add module</button></div></div>`; return; }
    const M = D.MODULES[m.id], ck = S.sbCheck(G, ME, b, 'modup', i);
    h += `<div class="slot"><div class="t">${modIcon(m.id)}<span class="info" data-tip="mod:${m.id}">${M.name}</span> <span class="muted">${m.lv ? 'Lv ' + m.lv : 'building'}</span><span class="sp"></span>${busy ? '⏳ ' + left
      : ck.max ? '<span class="muted">Max</span>' : `<button class="b sm" ${ck.ok ? '' : 'disabled'} data-a='${JSON.stringify({ type: 'sbModUp', base: b.id, slot: i })}'>⬆ Lv ${m.lv + 1}</button>`}${busy ? '' : ui.demo === b.id + ':' + i ? `<button class="b sm red" data-tip="demolish" data-a='${JSON.stringify({ type: 'sbDemolish', base: b.id, slot: i })}'>Confirm 🗑 +${Math.round(D.SB.refund * 100)}%</button>` : `<button class="b sm red" data-tip="demolish" data-demo="${b.id}:${i}">🗑</button>`}</div>
      ${m.lv ? `<div class="muted">${M.txt(M.eff[m.lv - 1], m.lv)}${m.id === 'jumpgate' && b.gateCd > G.tick ? ' · recharging ' + secs(b.gateCd - G.tick) : ''}</div>` : ''}${!busy && !ck.ok && !ck.max ? `<div class="req">${ck.why.map(esc).join(' · ')}</div>` : ''}${!busy && !ck.max ? `<div class="cost">${costHtml(S.modCost(m.id, m.lv + 1), e.res)}</div>` : ''}</div>`;
  });
  return h + '</div>';
}
// live battle panel: both sides' strength bars, Retreat for my fleets in it, Reinforce with my nearby fleets
function battlePanel(G, bt) {
  const mine = bt.a.owner === ME ? 'a' : bt.b.owner === ME ? 'b' : null, sum = o => Object.values(o).reduce((a, b) => a + b, 0);
  const cnt = k => { let n = 0; for (const id of bt[k].fleets) { const f = S.byId(G, id); if (f && f.bat === bt.id) n += f.ships.length; }
    const b = k === 'b' && bt.base && S.byId(G, bt.base); if (b) n += (b.id[0] === 's' && b.hp > 0 ? 1 : 0) + bt.turrets.length + b.garrison.filter(u => !S.stat(G, b.owner, u.d).civ).length; return n; };
  let h = ['a', 'b'].map(k => { const e = owner(bt[k].owner), n0 = sum(bt[k].before) || 1, n = cnt(k);
    return `<div class="bside"><div class="t"><span style="color:${e.color}">●</span> ${esc(bt[k].name)}${k === mine ? ' <span class="muted">(you)</span>' : ''}<span class="sp"></span><b>${n0} → ${n}</b></div><div class="bar2"><i style="width:${Math.round(100 * n / n0)}%;background:${e.color}"></i></div></div>`; }).join('');
  if (!mine) return h + '<div class="muted">Not your fight: your fleets wait until it ends.</div>';
  const inIt = bt[mine].fleets.map(id => S.byId(G, id)).filter(f => f && f.owner === ME && f.bat === bt.id), warpOk = owner(ME).research.warp;
  if (inIt.length) h += `<div class="row">${inIt.map(f => `<button class="b red" data-tip="retreat" data-a='${JSON.stringify({ type: 'retreat', fleet: f.id })}'>↩ Retreat (${esc(f.name)})</button>${warpOk ? `<button class="b alt sm" data-tip="warp" ${S.canWarp(G, f) ? '' : 'disabled'} data-a='${JSON.stringify({ type: 'warp', fleet: f.id })}'>⚡ Warp</button>` : ''}`).join('')}</div>`;
  const near = G.fleets.filter(f => f.owner === ME && !f.bat && !S.civil(G, f)).map(f => ({ f, d: S.dist(S.pos(G, f), bt) })).filter(x => x.d < 90).sort((a, b) => a.d - b.d).slice(0, 3);
  h += near.length ? `<div class="muted" style="margin-top:6px">Reinforce</div><div class="row">${near.map(({ f, d }) => `<button class="b" data-tip="reinforce" data-a='${JSON.stringify({ type: 'join', fleet: f.id, battle: bt.id })}'>➕ ${esc(f.name)} · ${f.ships.length} ships · ~${Math.ceil(d / Math.max(.1, S.fleetSpeed(G, f)))}s</button>`).join('')}</div>`
    : '<div class="muted" style="margin-top:6px">No free fleet nearby to reinforce · <span class="info" data-sheet="fleets">launch one</span></div>';
  return h;
}
function card() {
  const c = $('card'), G = st(), o = ui.sel && S.byId(G, ui.sel);
  if (!ui.sel) { c.classList.add('hidden'); return; }
  const myF = ui.fleet && S.byId(G, ui.fleet), fName = myF ? esc(myF.name) : '';
  // action buttons for the selected fleet; with none selected, offer every combat fleet I have (or a way to launch one)
  const btnF = (label, a, f) => `<button class="b${/⚔/.test(label) ? ' atk' : ''}" data-a='${JSON.stringify(Object.assign({ fleet: f.id }, a))}'>${label} (${esc(f.name)})</button>`;
  const withF = (label, a) => {
    if (myF && myF.id !== ui.sel && !S.civil(G, myF)) return btnF(label, a, myF);
    const mine = G.fleets.filter(f => f.owner === ME && f.id !== ui.sel && !S.civil(G, f));
    return mine.length ? mine.slice(0, 4).map(f => btnF(label, a, f)).join('') : '<button class="b alt" data-sheet="fleets">🚀 Launch a fleet first</button>';
  };
  let h = '';
  if (ui.sel === 'space') {
    const m = ui.mark;
    h = `<h3>🌌 Deep space <span class="muted">${m.x.toFixed(0)}, ${m.y.toFixed(0)}</span><button class="ib x" data-x>✕</button></h3>
      <div class="muted">${S.inSupply(G, ME, m.x, m.y) ? '<span class="good">Inside your supply range</span>' : '<span class="warn">Outside supply: fleets get −20% speed/attack</span>'}</div>
      <div class="row">${myF && !S.civil(G, myF) ? `<button class="b" data-a='${JSON.stringify({ type: 'move', fleet: myF.id, x: m.x, y: m.y })}'>Move ${fName} here</button>` : ''}
      <button class="b alt" data-a='${JSON.stringify({ type: 'starbase', x: m.x, y: m.y })}'>🛰 Build Star Base here</button></div>`;
  } else if (!o) { ui.sel = null; c.classList.add('hidden'); return; }
  else if (o.id[0] === 'b') {
    h = `<h3>⚔ Battle <span class="muted">${Math.floor(o.r * D.CFG.battleTick)}s · exchange every ${D.CFG.battleTick}s</span><button class="ib x" data-x>✕</button></h3>` + battlePanel(G, o);
  }
  else if (o.id[0] === 'f') {
    const e = owner(o.owner), p = S.pos(G, o);
    h = `<h3><span style="color:${e.color}">●</span>${esc(o.name || 'Fleet')} <span class="muted">${esc(e.name)}</span><button class="ib x" data-x>✕</button></h3>
      <div>${counts(o.owner, o.ships)}</div><div class="muted">${fleetLine(o)} · <span class="info" data-tip="stat:speed">speed ${S.fleetSpeed(G, o).toFixed(1)}</span> · <span class="info" data-tip="stat:cmd">command ${S.cmdOf(G, o.owner, o.ships)}${o.owner === ME ? '/' + S.cmdCap(G, ME) : ''}</span> · <span class="info" data-tip="stat:power">power ${S.power(G, o.owner, o.ships).toFixed(1)}</span>${o.owner === ME ? ` · <span class="info ${o.supply ? 'good' : 'warn'}" data-tip="stat:supply">${o.supply ? 'in supply' : 'no supply'}</span>` : ''}</div>`;
    const fb = o.bat && S.battleOf(G, o); if (fb) h += `<div class="bbox">${battlePanel(G, fb)}</div>`;
    if (o.owner === ME) {
      const deb = [!o.supply && 'out of supply (−20%)', o.dmgUntil > G.tick && 'warp-damaged (−25%) ' + secs(o.dmgUntil - G.tick)].filter(Boolean).join(', ');
      const cargo = Object.keys(o.cargo).filter(r => o.cargo[r] >= 1).map(r => ri(r) + fmt(o.cargo[r])).join(' ');
      h += (deb ? `<div class="warn">${deb}</div>` : '') + (cargo || o.order.t === 'mine' ? `<div class="muted">⛏ Hold ${fmt(Object.values(o.cargo).reduce((a, b) => a + b, 0))}/${fmt(S.cmdOf(G, ME, o.ships) * 60)}${cargo ? ' · ' + cargo : ''}</div>` : '');
      if (!S.civil(G, o)) h += `<div class="row">${['aggressive', 'defensive', 'passive'].map(s => `<button class="chip ${o.stance === s ? 'on' : ''}" data-tip="stance:${s}" data-a='${JSON.stringify({ type: 'stance', fleet: o.id, stance: s })}'>${s[0].toUpperCase() + s.slice(1)}</button>`).join('')}</div>`;
      const warpOk = owner(ME).research.warp, cd = o.warpCd > G.tick ? ' ' + secs(o.warpCd - G.tick) : '';
      h += `<div class="row"><button class="b alt" data-a='${JSON.stringify({ type: 'stop', fleet: o.id })}'>■ Stop</button><button class="b alt" data-a='${JSON.stringify({ type: 'return', fleet: o.id })}'>⌂ Return</button>
        ${warpOk ? `<button class="b red" data-tip="warp" data-a='${JSON.stringify({ type: 'warp', fleet: o.id })}'>⚡ Warp${cd}</button><button class="b sm ${o.autoWarp ? 'on' : 'alt'}" data-tip="autowarp" data-a='${JSON.stringify({ type: 'autoWarp', fleet: o.id, on: !o.autoWarp })}'>Auto-warp at 30%: ${o.autoWarp ? 'ON' : 'OFF'}</button>` : '<span class="muted info" data-tip="warp">Warp Retreat: research it</span>'}</div>
        ${jumpRow(G, o)}<div class="muted" style="margin-top:6px">Tap space to move · tap an enemy to attack · your base to return · an asteroid to mine</div>`;
    } else h += `<div class="row">${withF('⚔ Attack', { type: 'chase', target: o.id })}</div>`;
  } else if (o.id[0] === 'p') {
    const e = o.owner && owner(o.owner), pt = D.PLANET[o.type];
    h = `<h3>${o.kind === 'home' ? '👑' : o.kind === 'colony' ? '🏙' : '🪐'} ${o.kind === 'home' ? 'Home world' : o.kind === 'colony' ? 'Colony · ' + pt.name : pt.name}${e ? ` <span style="color:${e.color}">${esc(e.name)}</span>` : ''}<button class="ib x" data-x>✕</button></h3>
      <div class="muted">${o.kind === 'home' ? 'Home world · fixed in place, cannot be captured (only raided)' : o.kind === 'colony' ? 'Colony · produces ' + ri(pt.res) + ' ' + RNAME[pt.res] + ' +5/s · can be captured' : 'Unclaimed · would produce ' + ri(pt.res) + ' ' + RNAME[pt.res]}</div>`;
    if (o.owner === ME) {
      h += `<div class="muted">Garrison: ${counts(ME, o.garrison)}</div><div class="row">${o.kind === 'home' ? '<button class="b" data-sheet="home">Open planet</button>' : `<button class="b" data-col="${o.id}">Open planet</button>`}<button class="b alt" data-sheet="fleets">🚀 Launch fleet</button></div>`;
    } else if (!o.owner) {
      const n = S.colonies(G, ME), cap = S.colonyCap(G, ME), ships = S.bases(G, ME).reduce((a, b) => a + b.garrison.filter(u => S.stat(G, ME, u.d).civ === 'colony').length, 0);
      h += `<div class="muted">Colonies ${n}/${cap} · colony ships ready: ${ships}</div><div class="row"><button class="b" data-a='${JSON.stringify({ type: 'colonize', planet: o.id })}'>🏙 Colonize</button>${myF ? `<button class="b alt" data-a='${JSON.stringify({ type: 'move', fleet: myF.id, x: o.x, y: o.y + o.r + 2 })}'>Move ${fName} here</button>` : ''}</div>`;
    } else h += `<div class="row">${withF(o.kind === 'home' ? '⚔ Raid' : '⚔ Attack', { type: 'attack', target: o.id })}</div>`;
  } else if (o.id[0] === 's') {
    const e = owner(o.owner), core = S.stat(G, o.owner, 'sbcore');
    h = `<h3>🛰 Star Base <span style="color:${e.color}">${esc(e.name)}</span><button class="ib x" data-x>✕</button></h3>
      <div class="muted">Lv ${S.sbLv(o)} · Hull ${Math.round(o.hp)}/${S.sbCore(G, o).hp} · armor ${Math.round(o.ar)}/${S.sbCore(G, o).armor} · destroyed (not captured) if defeated</div>`;
    if (o.owner === ME) h += sbPanel(G, o);
    if (o.owner === ME) h += `<div class="muted">Supplies: ${D.RES.map(r => ri(r) + fmt(o.store[r])).join(' ')} · garrison: ${counts(ME, o.garrison)}</div>
      <div class="row"><button class="b alt" data-a='${JSON.stringify({ type: 'deposit', base: o.id, amount: 200 })}'>Send 200 each to depot</button><button class="b alt" data-a='{"view":"sbtrain","base":"${o.id}"}'>Train ships here</button><button class="b alt" data-sheet="fleets">🚀 Launch</button></div>`;
    else h += `<div class="row">${withF('⚔ Attack', { type: 'attack', target: o.id })}</div>`;
  } else if (o.id[0] === 'a') {
    h = `<h3>☄ Asteroid field <span class="muted">${ri(o.res)} ${RNAME[o.res]}</span><button class="ib x" data-x>✕</button></h3><div class="muted">${fmt(o.amount)} left · send a fleet to mine; it returns when the hold is full</div>
      ${sendMiners(G, o)}`;
  }
  if (h !== ui.cardHtml) { ui.cardHtml = h; c.innerHTML = h; } c.classList.remove('hidden');
}

// ---------- sheets ----------
function openSheet(name, view) { document.body.classList.add('sheet-open'); ui.lastHtml = null; ui.sheet = name; ui.view = view || null; if (name === 'design' && !ui.des) ui.des = { hull: 'corvette', mods: [], name: 'New Design' }; $('sheet').classList.remove('hidden'); renderSheet(); bar(); }
function closeSheet() { document.body.classList.remove('sheet-open'); ui.sheet = null; $('sheet').classList.add('hidden'); bar(); }
function bar() { for (const b of document.querySelectorAll('#bar button')) b.classList.toggle('on', b.dataset.sheet === ui.sheet); }
function renderSheet() {
  if (!ui.sheet) return;
  const body = $('sh-body'), top = body.scrollTop, f = SHEETS[ui.sheet];
  const [title, html] = f(); $('sh-title').textContent = title;
  if (html !== ui.lastHtml) { ui.lastHtml = html; body.innerHTML = html; body.scrollTop = top; }
  SF.mount($('surf-slot')); surf();
  $('sh-back').classList.toggle('hidden', !ui.view);
}
const prog = (end, len) => `<div class="bar2"><i style="width:${Math.round(100 * (1 - (end - st().tick) / len))}%"></i></div>`;
const SHEETS = {
  home() {
    const G = st(), e = owner(ME), home = S.byId(G, e.home);
    let h = `<div id="surf-slot" class="surf-slot"></div>${bldCard(e)}<div class="muted">HQ ${e.bld.hq} · colonies ${S.colonies(G, ME)}/${S.colonyCap(G, ME)} · fleet command cap ${S.cmdCap(G, ME)} · Star Bases ${G.starbases.filter(s => s.owner === ME).length}/${D.CFG.starbaseCap}</div><h4>Buildings</h4>`;
    for (const b in D.BUILD) {
      h += bldItem(e, b, false);
    }
    h += shipyard(home);
    return ['🪐 Home planet', h];
  },
  colony() {
    const G = st(), p = ui.col && S.byId(G, ui.col);
    if (!p || p.owner !== ME) { setTimeout(closeSheet); return ['🏙 Colony', '<div class="muted">This colony is no longer yours.</div>']; }
    const pt = D.PLANET[p.type];
    return ['🏙 Colony · ' + pt.name, `<div id="surf-slot" class="surf-slot"></div><div class="it"><div class="t">${ri(pt.res)} Produces ${RNAME[pt.res]} +5/s</div>
      <div class="muted">Colonies have no buildings yet: they produce their planet's resource and can be captured. Keep a garrison here.</div>
      <div class="muted" style="margin-top:4px">Garrison: ${counts(ME, p.garrison)}</div><div class="row"><button class="b alt" data-a='{"focus":"${p.id}"}'>Show on map</button><button class="b alt" data-sheet="fleets">🚀 Launch fleet</button></div></div>`];
  },
  fleets() {
    const G = st(); let h = '<h4>Fleets in space</h4>';
    const mine = G.fleets.filter(f => f.owner === ME);
    if (!mine.length) h += '<div class="muted">No fleets out. Launch one from a base below.</div>';
    for (const f of mine) h += `<div class="it"><div class="t">${esc(f.name)}<span class="sp"></span><button class="b sm" data-a='{"focus":"${f.id}"}'>Select</button></div><div class="muted">${counts(ME, f.ships)} · ${fleetLine(f)}</div></div>`;
    for (const b of S.bases(G, ME)) {
      const war = b.garrison.filter(u => !S.stat(G, ME, u.d).civ), civ = b.garrison.length - war.length;
      if (!b.garrison.length) continue;
      const by = {}; for (const u of war) by[u.d] = (by[u.d] || 0) + 1;
      const picks = ui.picks[b.id] = ui.picks[b.id] || {};
      let cmd = 0; for (const d in by) { if (picks[d] === undefined || picks[d] > by[d]) picks[d] = by[d]; cmd += picks[d] * S.stat(G, ME, d).cmd; }
      h += `<h4>${b.id[0] === 's' ? 'Star Base' : b.kind === 'home' ? 'Home planet' : 'Colony'} garrison</h4><div class="it">`;
      for (const d in by) h += `<div class="t" style="margin:4px 0">${esc(owner(ME).designs[d].name)} <span class="muted">${S.stat(G, ME, d).cmd} cmd</span><span class="sp"></span><span class="step"><button data-pick='["${b.id}","${d}",-1]'>−</button><b>${picks[d]}</b>/${by[d]}<button data-pick='["${b.id}","${d}",1]'>+</button></span></div>`;
      if (civ) h += `<div class="muted">${civ} civilian ship(s): tap a free planet → Colonize, or empty space → Build Star Base</div>`;
      if (war.length) h += `<div class="row"><span class="muted" style="align-self:center">Command ${cmd}/${S.cmdCap(G, ME)}</span><button class="b" data-a='${JSON.stringify({ type: 'launch', base: b.id, picks })}'>🚀 Launch</button></div>`;
      h += '</div>';
    }
    return ['🚀 Fleets', h];
  },
  design() { return ['🛠 Ship designer', designer()]; },
  research() {
    const G = st(), e = owner(ME); let h = `<div class="muted">One project at a time. ${e.bld.lab > 1 ? `Research Lab Lv ${e.bld.lab}: ${Math.round(100 * (1 - Math.pow(.92, e.bld.lab - 1)))}% faster.` : e.bld.lab ? 'Research Lab Lv 1: upgrade it to research faster.' : `Build a Research Lab (unlocks at HQ ${D.BUILD.lab.unlock}) to research faster.`}</div>`;
    for (const k in D.RESEARCH) {
      const r = D.RESEARCH[k], done = e.research[k], busy = e.rq && e.rq.id === k, locked = r.req && !e.research[r.req];
      h += `<div class="it"><div class="t">${done ? '✅' : locked ? '🔒' : '🔬'} ${r.name}<span class="sp"></span>${done ? '' : busy ? secs(e.rq.end - G.tick) : `<button class="b sm" ${e.rq || locked ? 'disabled' : ''} data-a='${JSON.stringify({ type: 'research', id: k })}'>Research · ${r.time}s</button>`}</div>
        ${busy ? prog(e.rq.end, e.rq.len) : done ? '' : `<div class="cost">${locked ? 'Requires ' + D.RESEARCH[r.req].name + ' · ' : ''}${costHtml(r.cost, e.res)}</div>`}</div>`;
    }
    return ['🔬 Research', h];
  },
  reports() {
    if (ui.view && ui.view.rep) return reportView(ui.view.rep);
    const G = st(), list = G.reports.filter(r => r.a.owner === ME || r.b.owner === ME).reverse();
    let h = list.length ? '' : '<div class="muted">No battles yet. Fight pirates to earn loot!</div>';
    for (const r of list) { const won = owner(r.winner === 'A' ? r.a.owner : r.b.owner).id === ME;
      h += `<div class="it" data-rep="${r.id}" style="cursor:pointer"><div class="t"><span class="${won ? 'good' : 'bad'}">${won ? 'Victory' : 'Defeat'}</span><span class="sp"></span><span class="muted">${clock(r.tick)}</span></div><div class="muted">${esc(r.outcome)}</div></div>`; }
    return ['📜 Battle reports', h];
  },
  menu() {
    const G = st();
    return ['☰ Menu', `<div class="it"><div class="t">Game speed<span class="sp"></span>${[1, 2, 4, 8].map(s => `<button class="chip ${ui.G.speed === s ? 'on' : ''}" data-speed="${s}">${s}×</button>`).join('')}</div></div>
      <div class="row"><button class="b" data-cmd="save">💾 Save now</button><button class="b red" data-cmd="new">✦ New game</button><a class="b alt" href="../../" style="text-decoration:none">◀ Portal</a></div>
      <h4>How to play</h4><div class="muted" style="line-height:1.5">• Drag to pan, pinch or scroll to zoom, tap to select.<br>• Your home planet never moves and can't be captured, only raided. Upgrade mines for income.<br>• Build a Colony Ship, then tap a free planet → Colonize. Colonies produce their planet's resource and can be captured.<br>• Construction Ship → tap empty space → Star Base: a military depot with turrets, repairs and supply range.<br>• Outside supply range fleets lose 20% speed and attack.<br>• Select a fleet, then tap space to move (redirect any time), tap an enemy to attack, your base to return. Tap the fleet again to deselect. Desktop: right-click to order; phones: long-press.<br>• Battles take time: ships fall one by one. Tap the ⚔ badge to watch, Retreat (the enemy gets a parting volley) or send Reinforcements.<br>• Design ships: lasers beat armor, railguns beat shields, torpedoes skip shields but get shot down by point defense. Mix hull classes for a formation bonus.</div>
      <p class="muted">${D.TITLE} v${ui.G.version} · game time ${clock(G.tick)} · seed ${G.seed}</p>`];
  },
  sbtrain() { const sb = S.byId(st(), ui.view && ui.view.base); return ['🛰 Star Base shipyard', sb ? `<div class="muted">Paid from the depot's supplies: ${D.RES.map(r => ri(r) + fmt(sb.store[r])).join(' ')}</div>` + shipyard(sb) : 'Star Base lost'];
  },
};
// planet surface (city view): the canvas lives in surface.js; taps select a building, the card reuses the same upgrade action
const SF = self.NTSurf;
// one building row (list) or the selected-building card (city view); requirements come from S.bldCheck, same as act()
function bldItem(e, b, isCard) {
  const G = st(), B = D.BUILD[b], lv = e.bld[b] || 0, busy = e.bq && e.bq.b === b, c = S.buildCost(e, b), chk = S.bldCheck(e, b);
  const lvTxt = chk.locked ? '🔒 Locked' : lv ? 'Lv ' + lv : 'Not built';
  const btn = busy ? secs(e.bq.end - G.tick) : chk.max ? '<span class="muted">Max</span>'
    : `<button class="b sm" ${e.bq || !chk.ok ? 'disabled' : ''} data-a='${JSON.stringify({ type: 'upgrade', b })}'>${lv ? 'Upgrade' : 'Build'} · ${S.buildTime(e, b)}s</button>`;
  const out = B.res ? (lv ? ` Now +${S.bldOut(lv)}/s.` : ' Not producing yet.') : '';
  const why = !busy && chk.why.length && !chk.max ? `<div class="req">${chk.why.map(esc).join(' · ')}</div>` : '';
  return `<div class="it${isCard ? ' bsel' : ui.bsel === b ? ' on' : ''}${chk.locked ? ' locked' : ''}"><div class="t"><span class="info" data-tip="bld:${b}">${B.name}</span> <span class="muted">${lvTxt}</span><span class="sp"></span>${btn}${isCard ? '<button class="ib x sm" data-bsel="">✕</button>' : ''}</div>
    <div class="muted">${B.desc}${out}${isCard && e.bq && !busy ? ' Builders busy: ' + D.BUILD[e.bq.b].name + ' ' + secs(e.bq.end - G.tick) : ''}</div>${why}${busy ? prog(e.bq.end, e.bq.len) : chk.locked || chk.max ? '' : `<div class="cost">${costHtml(c, e.res)}</div>`}</div>`;
}
function bldCard(e) {
  const b = ui.bsel, G = st();
  if (!b) return '<div class="muted surf-hint">Tap a building to upgrade it.</div>';
  return bldItem(e, b, true);
}
function surf() {
  if (ui.sheet !== 'home' && ui.sheet !== 'colony') return;
  const G = st(), e = owner(ME);
  if (ui.sheet === 'home') SF.update({ key: 'home', blds: e.bld, hq: e.bld.hq, unlock: b => D.BUILD[b].unlock || 0, bq: e.bq, tick: G.tick, tps: S.TPS, sel: ui.bsel });
  else { const p = S.byId(G, ui.col); if (p) SF.update({ key: SF.surfKey(p.kind, p.type), blds: null, bq: null, tick: G.tick, tps: S.TPS, sel: null }); }
}
SF.view.onTap = b => { ui.bsel = b; ui.touchT = 0; ui.lastHtml = null; renderSheet(); };
function shipyard(base) {
  const G = st(), e = owner(ME), wallet = base.id[0] === 's' ? base.store : e.res;
  let h = '<h4>Shipyard</h4>';
  e.sq.forEach((q, i) => { if (q.base === base.id) h += `<div class="it"><div class="t">⏳ ${esc(e.designs[q.d].name)} ×${q.n}<span class="sp"></span>${q.end ? secs(q.end - G.tick) : 'queued'}<button class="b sm alt" data-a='${JSON.stringify({ type: 'cancelQueue', i })}'>✕</button></div></div>`; });
  for (const d of Object.values(e.designs)) {
    if (d.npc) continue; const h0 = D.HULLS[d.hull], cc = S.civilCheck(G, ME, d.hull, 1), big = base.id[0] === 's' && h0.size > S.sbYardSize(base);
    const why = (h0.req && !e.research[h0.req] ? [D.RESEARCH[h0.req].name + ' research'] : []).concat(cc.why, big ? ['Needs an Orbital Yard module here'] : []);
    const lock = why.length > 0, lock5 = lock || (D.CIVIL[d.hull] && !S.civilCheck(G, ME, d.hull, 5).ok);
    h += `<div class="it${cc.locked ? ' locked' : ''}"><div class="t">${esc(d.name)} <span class="muted${D.CIVIL[d.hull] ? ' info' : ''}" ${D.CIVIL[d.hull] ? `data-tip="civ:${d.hull}"` : ''}>${h0.name}${lock ? ' 🔒' : ''}${D.CIVIL[d.hull] && !cc.locked ? ` · ${cc.have}/${cc.lim}` : ''}</span><span class="sp"></span>
      <button class="b sm" ${lock ? 'disabled' : ''} data-a='${JSON.stringify({ type: 'build', design: d.id, n: 1, base: base.id })}'>+1</button>${D.CIVIL[d.hull] ? '' : `<button class="b sm alt" ${lock5 ? 'disabled' : ''} data-a='${JSON.stringify({ type: 'build', design: d.id, n: 5, base: base.id })}'>+5</button>`}</div>
      ${lock ? `<div class="req">${why.map(esc).join(' · ')}</div>` : ''}<div class="cost">${costHtml(d.s.cost, wallet)} · ${d.s.cmd} cmd · ${d.s.time}s</div></div>`;
  }
  return h;
}
// ---------- ship designer ----------
function modAllowed(id, h, e) { const m = D.MODS[id]; if (m.bays && !h.bays) return 'Carrier only'; if (m.minSize && h.size < m.minSize) return 'Cruiser+'; if (m.req && !e.research[m.req]) return 'Research'; return ''; }
function designer() {
  const G = st(), e = owner(ME), d = ui.des, h = D.HULLS[d.hull];
  let x = '<h4>Hull</h4><div class="chips">';
  for (const k in D.HULLS) { const H = D.HULLS[k]; if (H.npc || H.civ) continue; const lock = H.req && !e.research[H.req];
    x += `<button class="chip ${d.hull === k ? 'on' : ''}" ${lock ? 'disabled' : ''} data-hull="${k}">${H.name}${lock ? ' 🔒' : ''} <span class="muted">${H.cmd}cmd·${H.slots}sl</span></button>`; }
  x += `</div><h4>Modules (${d.mods.filter(Boolean).length}/${h.slots} slots)</h4><div class="slots">`;
  for (let i = 0; i < h.slots; i++) {
    x += `<select data-slot="${i}"><option value="">— empty —</option>`;
    for (const k in D.MODS) { const why = modAllowed(k, h, e), M = D.MODS[k]; x += `<option value="${k}" ${d.mods[i] === k ? 'selected' : ''} ${why ? 'disabled' : ''}>${M.name} (${M.pow || 0}⚡)${why ? ' · ' + why : ''}</option>`; }
    x += '</select>';
  }
  const c = S.BT.compile({ name: d.name, hull: d.hull, mods: d.mods.filter(Boolean) }, e.research), s = c.s || S.BT.compile({ hull: d.hull, mods: d.mods.filter(Boolean) }, e.research, true).s;
  x += `</div><div class="stats">
    <span>Power <b class="${s.used > s.power ? 'bad' : ''}">${s.used}/${s.power}</b></span><span>Hull <b>${s.hp}</b></span><span>Armor <b>${Math.round(s.armor)}</b></span><span>Shield <b>${Math.round(s.shield)}</b></span>
    <span>Evasion <b>${Math.round(s.ev * 100)}%</b></span><span>Speed <b>${s.spd}</b></span><span>Sensor <b>${s.sensor}</b></span><span>Point def. <b>${Math.round(s.pd * 100)}%</b></span>
    <span>Command <b>${s.cmd}</b></span><span>Build <b>${s.time}s</b></span>${s.taunt ? `<span>Taunt <b>×${1 + s.taunt}</b></span>` : ''}${s.escort ? '<span><b>Escort</b> screen</span>' : ''}${s.aura ? '<span><b>Command aura</b></span>' : ''}</div>
    <div class="muted" style="margin-top:6px">Weapons: ${s.weapons.map(w => `${w.name} <i>${w.range}</i> ${w.dmg}${w.shots > 1 ? '×' + w.shots : ''}`).join(', ') || 'none'}</div>
    <div class="cost">Cost ${costHtml(s.cost, e.res)}</div>${c.ok ? '' : `<div class="bad">⚠ ${esc(c.err)}</div>`}
    <div class="row"><input id="dname" value="${esc(d.name)}" maxlength="24" style="flex:1;min-width:120px;background:#0f1a2b;border:1px solid #34465f;border-radius:8px;padding:7px;color:inherit;font:inherit">
    <button class="b" data-cmd="saveDesign" ${c.ok ? '' : 'disabled'}>💾 Save</button><button class="b alt" data-cmd="saveBuild" ${c.ok ? '' : 'disabled'}>Save + build 1</button></div>
    <h4>Designs & templates</h4>`;
  for (const v of Object.values(e.designs)) { if (v.npc || D.HULLS[v.hull].civ) continue; x += `<div class="it"><div class="t">${esc(v.name)} <span class="muted">${D.HULLS[v.hull].name}${v.tpl ? ' · template' : ''}</span><span class="sp"></span><button class="b sm alt" data-load="${v.id}">Edit</button></div><div class="muted">${v.mods.map(m => D.MODS[m].name).join(', ')}</div></div>`; }
  return x;
}
function reportView(id) {
  const r = st().reports.find(x => x.id === id); if (!r) return ['Report', 'Report expired'];
  const side = (s, i) => `<div class="it"><div class="t"><span style="color:${owner(s.owner).color}">●</span>${esc(s.name)}<span class="sp"></span><span class="${(r.winner === 'A') === (i === 0) ? 'good' : 'bad'}">${(r.winner === 'A') === (i === 0) ? 'Won' : 'Lost'}</span></div>
    <div class="muted">Before: ${Object.keys(s.before).map(k => s.before[k] + ' ' + k).join(', ')}<br>After: ${Object.keys(s.after).map(k => s.after[k] + ' ' + k).join(', ') || 'nothing left'}<br>Strength lost ${Math.round(s.lost * 100)}%${r.formation && r.formation[i] ? ' · formation bonus active' : ''}</div></div>`;
  let h = `<div class="muted">${esc(r.outcome)} · at ${r.x}, ${r.y}</div>` + side(r.a, 0) + side(r.b, 1) + '<h4>' + (r.dur ? 'Battle · ' + r.dur + ' s' : 'Rounds') + '</h4><table><tr><th>' + (r.dur ? 'Time' : '#') + '</th><th>Side</th><th>Shots</th><th>Hits</th><th>Shot down</th><th>Dmg shield/armor/hull</th><th>Kills</th></tr>';
  for (const rd of r.rounds) rd.sides.forEach((s, i) => { h += `<tr><td>${i ? '' : rd.r}</td><td style="color:${owner(i ? r.b.owner : r.a.owner).color}">${i ? 'B' : 'A'}</td><td>${s.shots}</td><td>${s.hits}</td><td>${s.intercepted}</td><td>${s.dmg.shield}/${s.dmg.armor}/${s.dmg.hull}</td><td>${s.kills.length ? s.kills.length + ' (' + [...new Set(s.kills)].join(', ') + ')' : ''}</td></tr>`; });
  h += '</table>' + (r.rounds.some(x => x.note) ? `<p class="warn">${r.rounds.filter(x => x.note).map(x => 'Round ' + x.r + ': ' + esc(x.note)).join('<br>')}</p>` : '') +
    (r.dur ? '<p class="muted">One exchange of fire every second; rows sum 5 exchanges. Long-range weapons fire from the 1st, medium from the 2nd, short from the 3rd.</p>' : '<p class="muted">Long-range weapons fire from round 1, medium from 2, short from 3. Fighters ignore range.</p>');
  return ['📜 Battle report', h];
}
function showReport(id) { ui.view = { rep: id }; renderSheet(); $('sh-body').scrollTop = 0; }

// ---------- clicks (event delegation) ----------
document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-a],[data-sheet],[data-x],[data-cmd],[data-speed],[data-hull],[data-load],[data-pick],[data-rep],[data-col],[data-bsel],[data-sbpick],[data-demo]'); if (!t) return;
  const ds = t.dataset;
  if (ds.sheet !== undefined) { ui.sheet === ds.sheet ? closeSheet() : openSheet(ds.sheet); return; }
  if (ds.demo) { ui.demo = ds.demo; card(); clearTimeout(ui.demoT); ui.demoT = setTimeout(() => { ui.demo = null; card(); }, 3000); return; } // demolish needs a 2nd tap within 3 s
  if (ds.sbpick !== undefined) { ui.sbPick = ds.sbpick === '' ? null : +ds.sbpick; ui.sbPickBase = ds.sbbase || ui.sbPickBase; card(); return; }
  if (ds.col) { ui.col = ds.col; ui.sheet = null; openSheet('colony'); return; }
  if (ds.bsel !== undefined) { ui.bsel = ds.bsel || null; ui.lastHtml = null; renderSheet(); return; }
  if (ds.x !== undefined) { deselect(); return; }
  if (ds.rep) { showReport(ds.rep); return; }
  if (ds.speed) { ui.G.speed = +ds.speed; renderSheet(); hud(); return; }
  if (ds.hull) { ui.des.hull = ds.hull; ui.des.mods = ui.des.mods.slice(0, D.HULLS[ds.hull].slots); renderSheet(); return; }
  if (ds.load) { const d = owner(ME).designs[ds.load]; ui.des = { id: d.tpl ? null : d.id, hull: d.hull, mods: d.mods.slice(), name: d.tpl ? d.name + ' Mk2' : d.name }; renderSheet(); $('sh-body').scrollTop = 0; return; }
  if (ds.pick) { const [b, d, k] = JSON.parse(ds.pick), p = ui.picks[b]; p[d] = Math.max(0, (p[d] || 0) + k); renderSheet(); return; }
  if (ds.cmd) return cmd(ds.cmd);
  if (ds.a) {
    const a = JSON.parse(ds.a);
    if (a.focus) { closeSheet(); select(a.focus, true); return; }
    if (a.view) { openSheet(a.view, { base: a.base }); return; }
    const r = act(a);
    if (r.ok && a.type === 'sbModule') { ui.sbPick = null; card(); }
    if (a.type === 'sbDemolish') { ui.demo = null; if (r.ok) { toast('Module demolished: ' + Math.round(D.SB.refund * 100) + '% refunded'); card(); } }
    if (r.ok && a.type === 'jump') select(a.fleet, true);
    if (r.ok && a.type === 'launchMine') { ui.fleet = r.id; toast('Fleet launched → mining'); select(r.id); }
    if (r.ok && a.type === 'launch') { closeSheet(); select(r.id, true); toast('Fleet launched: tap the map to send it'); }
    if (r.ok && (a.type === 'colonize' || a.type === 'starbase')) { select(r.id); toast(a.type === 'colonize' ? 'Colony ship on its way' : 'Construction ship on its way'); }
    if (r.ok && a.type === 'move') { ui.mark = { x: a.x, y: a.y }; select(a.fleet); }
    if (r.ok && (a.type === 'chase' || a.type === 'attack' || a.type === 'mine')) { select(a.fleet); if (a.type !== 'mine') toast('⚔ Attacking', null, 1600); }
    if (r.ok && a.type === 'join') { select(a.fleet); toast('➕ Reinforcing the battle', null, 1600); }
    if (r.ok && a.type === 'retreat') toast('↩ Retreating (took a parting volley)');
  }
});
document.addEventListener('change', ev => {
  const s = ev.target.closest('select[data-slot]'); if (!s) return;
  ui.des.mods[+s.dataset.slot] = s.value || null; ui.des.name = ($('dname') || {}).value || ui.des.name; renderSheet();
});
function cmd(c) {
  if (c === 'save') { ui.G.save(); toast('Game saved'); }
  if (c === 'new') { if (confirm('Start a new galaxy? Your current game will be lost.')) ui.G.newGame(); }
  if (c === 'saveDesign' || c === 'saveBuild') {
    ui.des.name = $('dname').value.trim() || 'Design';
    const r = act({ type: 'saveDesign', design: { id: ui.des.id, name: ui.des.name, hull: ui.des.hull, mods: ui.des.mods.filter(Boolean) } });
    if (r.ok) { ui.des.id = r.id; toast('Design saved: ' + ui.des.name); if (c === 'saveBuild') act({ type: 'build', design: r.id, n: 1 }); renderSheet(); }
  }
}
$('sh-x').onclick = closeSheet;
$('sh-back').onclick = () => { ui.view = null; renderSheet(); };
$('spd').onclick = () => { const v = [1, 2, 4, 8]; ui.G.speed = v[(v.indexOf(ui.G.speed) + 1) % v.length]; hud(); };
for (const id of ['sheet', 'card']) $(id).addEventListener('pointerdown', () => { ui.touchT = performance.now(); });

// ---------- map input: drag pan, pinch/wheel zoom, tap select ----------
// a fleet counts as "selected" when it is mine and is what the card shows; then taps are orders (RoK-style)
function fleetSel(G) { const f = ui.fleet && S.byId(G, ui.fleet); return f && f.owner === ME && ui.sel === f.id ? f : null; }
function deselect() { ui.sel = null; ui.fleet = null; ui.mark = null; card(); hint(); }
function moveTo(f, x, y) { x = Math.max(2, Math.min(198, x)); y = Math.max(2, Math.min(198, y)); const r = act({ type: 'move', fleet: f.id, x, y }); if (r.ok) { ui.mark = { x, y }; select(f.id); toast(f.bat ? '↩ Retreating · moving' : '➜ Moving', null, 1600); } return r.ok; }
// order the fleet at a tapped object. direct = right-click / long-press: attack bases at once too (a plain tap opens their card first)
function command(G, f, obj, wx, wy, direct) {
  if (!obj) return moveTo(f, wx, wy);
  const k = obj.id[0];
  if (k === 'b') { if (f.bat === obj.id) return false; if (obj.a.owner === ME || obj.b.owner === ME) { const r = act({ type: 'join', fleet: f.id, battle: obj.id }); if (r.ok) { select(f.id); toast('➕ Reinforcing the battle', null, 1600); } return true; } return false; }
  if (k === 'a') { if (!(obj.amount > 0)) return moveTo(f, wx, wy); const r = act({ type: 'mine', fleet: f.id, target: obj.id }); if (r.ok) { select(f.id); toast('⛏ Mining: returns home when the hold is full'); } return true; }
  if (k === 'f') { if (obj.owner === ME) return false; const r = act({ type: 'chase', fleet: f.id, target: obj.id }); if (r.ok) { select(f.id); toast('⚔ Attacking ' + (obj.name || owner(obj.owner).name), null, 1600); } return true; }
  if (obj.owner === ME) { const r = act({ type: 'return', fleet: f.id, target: obj.id }); if (r.ok) { select(f.id); toast('⌂ Returning to ' + (k === 's' ? 'Star Base' : obj.kind === 'home' ? 'home' : 'colony'), null, 1600); } return true; }
  if (!obj.owner) return moveTo(f, wx, wy); // free planet: just fly there
  if (direct) { const r = act({ type: 'attack', fleet: f.id, target: obj.id }); if (r.ok) { select(f.id); toast('⚔ Attacking ' + owner(obj.owner).name, null, 1600); } return true; }
  return false; // enemy planet / Star Base: open its card with the big Attack button
}
function tap(sx, sy, touch) {
  const G = st(), myF = fleetSel(G), armed = myF && !S.civil(G, myF);
  const { obj, wx, wy } = R.pick(G, sx, sy, { touch, fleetSel: !!armed });
  if (obj && myF && obj.id === myF.id) return deselect(); // tap the selected fleet again = deselect
  if (armed && command(G, myF, obj, wx, wy, false)) return;
  if (obj) { select(obj.id); return; }
  ui.mark = { x: Math.max(2, Math.min(198, wx)), y: Math.max(2, Math.min(198, wy)) };
  select('space');
}
// right-click (desktop) / long-press (touch): order the selected fleet (or the last one picked) without opening cards
function order(sx, sy, touch) {
  const G = st(), f = ui.fleet && S.byId(G, ui.fleet); if (!f || f.owner !== ME || S.civil(G, f)) return false;
  const { obj, wx, wy } = R.pick(G, sx, sy, { touch, fleetSel: true }); if (obj && obj.id === f.id) return true;
  if (!command(G, f, obj, wx, wy, true) && obj) select(obj.id);
  return true;
}
const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
function hint() {
  const G = st(), f = G && fleetSel(G), el = $('hint'); if (!el) return;
  const txt = !f || S.civil(G, f) ? '' : f.bat ? '⚔ In battle · Retreat on the card · moving away = retreat'
    : fine ? 'Click space to move · click an enemy to attack · right-click = order · click fleet to deselect' : innerWidth < 600 ? 'Tap space: move · enemy: attack · fleet: deselect' : 'Tap space to move · tap enemy to attack · tap fleet to deselect';
  if (el.textContent !== txt) el.textContent = txt; el.classList.toggle('hidden', !txt); document.body.classList.toggle('hint-on', !!txt);
}
function bindMap(cv) {
  const pts = new Map(); let downAt = 0, moved = 0, pinch = null, lpT = 0, lpDone = false, kind = 'mouse';
  cv.addEventListener('pointerdown', e => {
    if (e.button === 2) return; // right button: handled by contextmenu
    cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); kind = e.pointerType; clearTimeout(lpT); lpDone = false;
    if (pts.size === 1) { downAt = performance.now(); moved = 0; const x = e.clientX, y = e.clientY; if (kind !== 'mouse') lpT = setTimeout(() => { if (moved < 10 && pts.size === 1 && order(x, y, true)) { lpDone = true; if (navigator.vibrate) navigator.vibrate(15); } }, 450); }
    else clearTimeout(lpT);
    pinch = null; });
  cv.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p) return;
    if (pts.size === 1) { const dx = e.clientX - p.x, dy = e.clientY - p.y; moved += Math.abs(dx) + Math.abs(dy); if (moved >= 10) clearTimeout(lpT); R.cam.x -= dx / R.unit(); R.cam.y -= dy / R.unit(); }
    p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 2) {
      const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (pinch) { const [wx, wy] = R.toWorld(mx, my); R.cam.z *= d / pinch.d; R.clampCam(); const [nx, ny] = R.toWorld(mx, my); R.cam.x += wx - nx; R.cam.y += wy - ny; R.cam.x -= (mx - pinch.mx) / R.unit(); R.cam.y -= (my - pinch.my) / R.unit(); }
      pinch = { d, mx, my }; moved = 99;
    }
    R.clampCam();
  });
  const up = e => { clearTimeout(lpT); const had = pts.delete(e.pointerId); if (had && !pts.size && moved < 10 && !lpDone && performance.now() - downAt < 500) tap(e.clientX, e.clientY, e.pointerType !== 'mouse'); if (pts.size < 2) pinch = null; };
  cv.addEventListener('contextmenu', e => { e.preventDefault(); order(e.clientX, e.clientY, false); });
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', e => { clearTimeout(lpT); pts.delete(e.pointerId); pinch = null; });
  cv.addEventListener('wheel', e => { e.preventDefault(); const [wx, wy] = R.toWorld(e.clientX, e.clientY); R.cam.z *= Math.exp(-e.deltaY * .0015); R.clampCam(); const [nx, ny] = R.toWorld(e.clientX, e.clientY); R.cam.x += wx - nx; R.cam.y += wy - ny; R.clampCam(); }, { passive: false });
}
// periodic refresh; skip sheet re-render right after a touch so buttons don't vanish under the finger
let lastSheet = 0;
function refresh(force) {
  hud(); hint();
  const now = performance.now();
  if (ui.sel && (force || now - ui.touchT > 600)) card();
  if (ui.sheet && ui.sheet !== 'design' && (force || (now - lastSheet > 1000 && now - ui.touchT > 600))) { lastSheet = now; renderSheet(); }
  else surf();
}
// ---------- tooltips: one table, data-tip="key[:arg]" anywhere ----------
// desktop: hover; touch: tap an info target (non-button), or long-press (~400 ms) a button. Normal taps still act at once.
const USES = { metal: 'every hull, most modules, all buildings and research', crystal: 'lasers, shields, sensors, HQ and most buildings, research',
  gas: 'engines, railguns, torpedoes, artillery, HQ, Fusion Plant, Shipyard', energy: 'shields, reactors, fighters, Orbital Defense, Jammer Array, warp research' };
const BTIP = {
  hq: e => `Each level: +4 fleet command, +1 colony slot every 2 levels, and raises the level cap of every other building.<br>Unlocks: ${Object.keys(D.BUILD).filter(b => D.BUILD[b].unlock).map(b => D.BUILD[b].name + ' at HQ ' + D.BUILD[b].unlock).join(', ')}.`,
  res: (e, b) => `Each level: +2 ${RNAME[D.BUILD[b].res]}/s (Lv 1 gives +4/s). Now +${S.bldOut(e.bld[b])}/s, next +${S.bldOut(e.bld[b] + 1)}/s.`,
  shipyard: e => `Each level after 1: ships build 8% faster. Now ${Math.round(100 * (1 - Math.pow(.92, Math.max(0, e.bld.shipyard - 1))))}% faster. Ships can be built without it, just slower.`,
  lab: e => `Each level after 1: research 8% faster. Now ${Math.round(100 * (1 - Math.pow(.92, Math.max(0, e.bld.lab - 1))))}% faster.`,
  defense: e => `Each level: one more defense platform fights for your home planet in every battle there. Now ${e.bld.defense}.`,
};
const TIPS = {
  res: r => { const G = st(), e = owner(ME), cols = G.planets.filter(p => p.owner === ME && p.kind === 'colony' && D.PLANET[p.type].res === r).length;
    return `<b>${ri(r)} ${RNAME[r]}</b>: ${fmt(e.res[r])} (+${S.production(G, ME)[r]}/s)<br>From: ${D.BUILD[r].name} Lv ${e.bld[r]} (+${S.bldOut(e.bld[r])}/s)${cols ? `, ${cols} ${cols > 1 ? 'colonies' : 'colony'} (+${5 * cols}/s)` : ''}, mining fleets returning cargo, raids.<br>Used for: ${USES[r]}.`; },
  speed: () => 'Game speed. Tap to cycle 1× → 2× → 4× → 8×. Everything (timers, fleets, AI) runs faster.',
  nav: k => ({ home: 'Home planet: city view, buildings and the home shipyard.', fleets: 'Your fleets in space and the garrisons at each base. Launch ships from here.',
    design: 'Ship designer: pick a hull and modules. Lasers beat armor, railguns beat shields, torpedoes skip shields.', research: 'Research: unlock bigger hulls, better weapons, more colonies and warp.',
    reports: 'Battle reports: who won, losses on each side, damage over time.', menu: 'Game speed, save, new game and how to play.' })[k],
  stance: k => ({ aggressive: '<b>Aggressive</b>: when holding position, chases any enemy that enters sensor range. Move orders are always followed.', defensive: "<b>Defensive</b>: holds its order and doesn't chase. It still fights when attacked.",
    passive: '<b>Passive</b>: avoids fights. Flees to the nearest base when an enemy targets it.' })[k],
  warp: () => `<b>Warp Retreat</b>: instantly jump back to the nearest base. The fleet loses ${Math.round(D.CFG.warpLoss * 100)}% of its ships, is damaged (−25%) for ${D.CFG.warpDamaged}s, and the drive cools down for ${D.CFG.warpCooldown}s. Blocked near an enemy Star Base's Jammer Array. Needs the Warp research.`,
  civ: k => { const c = D.CIVIL[k], ck = S.civilCheck(st(), ME, k, 1); return `<b>${D.HULLS[k].name}</b>: unlocks at HQ ${c.unlock}, needs Shipyard Lv ${c.shipyard}. Max alive + queued: ${c.limit.slice().reverse().map(([hq, n]) => `${n} at HQ ${hq}+`).join(', ')}.${ck.why.length ? `<br><span class="req">${ck.why.map(esc).join(' · ')}</span>` : ''}`; },
  sblv: () => `Star Base level 1-${D.SB.maxLv}; max = HQ level ÷ ${D.SB.hqPerLv} (rounded up). Each level: +${Math.round(D.SB.hpPerLv * 100)}% hull and armor, more defense platforms. Module slots open at Lv ${D.SB.slots.join(', ')}; a module's level can't exceed the base level.`,
  mod: k => { const M = D.MODULES[k]; return `<b>${modIcon(k)} ${M.name}</b><br>${M.eff.map((v, i) => `Lv ${i + 1}: ${M.txt(v, i + 1)}`).join('<br>')}<br>One per base. Demolish refunds ${Math.round(D.SB.refund * 100)}%.`; },
  demolish: () => `Demolish this module to free the slot (tap twice to confirm). You get back ${Math.round(D.SB.refund * 100)}% of everything spent on it.`,
  jump: () => 'Jump Gate: instantly move this fleet to another of your Star Bases that has a Jump Gate. Both gates then recharge (120 / 90 / 60 s by gate level).',
  sendmine: () => 'Launches warships from that base (cheapest hulls first, within your command cap) and sends them straight to this field. Hold = 60 per command point; when it is full (or the field runs dry) the fleet flies home, unloads into your resources and rejoins the garrison. The fleet is Passive: it flees home if an enemy targets it.',
  retreat: () => `<b>Retreat</b>: pull this fleet out of the battle and fly home. The enemy gets one free volley at it as it disengages. Any move order mid-battle does the same.`,
  reinforce: () => 'Send this fleet into the battle on your side. It joins as soon as it arrives; several fleets can fight together.',
  autowarp: () => `<b>Auto-warp</b>: during a battle, warp out automatically when the fleet drops below ${Math.round(D.CFG.warpThreshold * 100)}% strength (if the drive is ready).`,
  stat: k => ({ speed: 'Map units per second. Set by the slowest ship and engines. −20% outside supply, −25% while warp-damaged.',
    cmd: 'Command points used by these ships / your fleet cap. Bigger hulls cost more. HQ levels and Logistics raise the cap.',
    power: 'Rough strength: command points weighted by remaining hull and armor. Compare it with enemies before attacking.',
    supply: `Inside ${D.CFG.supplyPlanet} units of your planets (${D.CFG.supplyBase} of Star Bases) a fleet is supplied. Outside, it gets −20% speed and attack.` })[k],
  bld: b => { const e = owner(ME), f = BTIP[b] || (D.BUILD[b].res ? BTIP.res : null), chk = S.bldCheck(e, b);
    return `<b>${D.BUILD[b].name}</b>: ${f ? f(e, b) : D.BUILD[b].desc}${chk.why.length && !chk.max ? `<br><span class="req">${chk.why.map(esc).join(' · ')}</span>` : ''}`; },
};
const tipEl = document.createElement('div'); tipEl.id = 'tip'; tipEl.className = 'tip hidden'; document.body.appendChild(tipEl);
let tipHide = 0, tipHover = 0, lp = 0, lpAt = null, eatClick = false;
function tipText(key) { const i = key.indexOf(':'), k = i < 0 ? key : key.slice(0, i), a = i < 0 ? '' : key.slice(i + 1), f = TIPS[k]; try { return f ? f(a) : ''; } catch (e) { return ''; } }
function showTip(el, ms) {
  const html = tipText(el.dataset.tip); if (!html) return;
  tipEl.innerHTML = html; tipEl.classList.remove('hidden');
  const r = el.getBoundingClientRect(), tw = tipEl.offsetWidth, th = tipEl.offsetHeight, W = innerWidth, H = innerHeight;
  let x = Math.max(6, Math.min(W - tw - 6, r.left + r.width / 2 - tw / 2)), y = r.bottom + 8;
  if (y + th > H - 6) y = Math.max(6, r.top - th - 8);
  tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
  clearTimeout(tipHide); if (ms) tipHide = setTimeout(hideTip, ms);
}
function hideTip() { clearTimeout(tipHide); tipEl.classList.add('hidden'); }
const actionable = el => el.closest('button,a,[data-a],[data-sheet],[data-col],[data-bsel]');
document.addEventListener('pointerover', e => { if (e.pointerType !== 'mouse') return; const t = e.target.closest('[data-tip]'); clearTimeout(tipHover); if (t) tipHover = setTimeout(() => showTip(t), 350); });
document.addEventListener('pointerout', e => { if (e.pointerType !== 'mouse') return; const t = e.target.closest('[data-tip]'); if (t && !t.contains(e.relatedTarget)) { clearTimeout(tipHover); hideTip(); } });
document.addEventListener('pointerdown', e => {
  if (e.target.closest('#tip')) return;
  hideTip(); clearTimeout(lp); eatClick = false;
  if (e.pointerType === 'mouse') return;
  const t = e.target.closest('[data-tip]'); if (!t || !actionable(t)) return;
  lpAt = { x: e.clientX, y: e.clientY }; lp = setTimeout(() => { eatClick = true; showTip(t, 2500); }, 400);
}, true);
document.addEventListener('pointermove', e => { if (lpAt && Math.hypot(e.clientX - lpAt.x, e.clientY - lpAt.y) > 10) { clearTimeout(lp); lpAt = null; } }, true);
document.addEventListener('pointerup', () => { clearTimeout(lp); lpAt = null; }, true);
document.addEventListener('pointercancel', () => { clearTimeout(lp); lpAt = null; }, true);
document.addEventListener('contextmenu', e => { if (e.target.closest('[data-tip]')) e.preventDefault(); });
document.addEventListener('click', e => {
  if (eatClick) { eatClick = false; e.preventDefault(); e.stopPropagation(); return; } // the long-press showed a tip: don't also act
  const t = e.target.closest('[data-tip]'); if (t && !actionable(t)) showTip(t, 2500); // info targets: tap / click shows the tip
}, true);
function markSeen(showLast) { const L = st().log; L.forEach((l, i) => { if (!(showLast && i === L.length - 1)) seen.add(l); }); ui.toasts = true; }
self.NTUI = { ui, markSeen, init(G) { ui.G = G; bindMap($('map')); }, refresh, select, openSheet, closeSheet, showReport, toast, tap, order, card, deselect };
})();
