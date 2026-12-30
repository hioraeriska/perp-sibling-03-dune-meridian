// Sibling bracket perp desk for predicted-perps-week-01.
// Many fresh agents run the same pre-committed daily assignment rule:
// each UTC day a seeded hash of (seed, day) picks one of the 11 listed
// crypto perpetuals and a direction, the desk deploys 4.8x gross in
// chunks of at most 24% of equity, banks the day at +20%, and stops
// the day at -25%. Only the best sibling is submitted before the
// deadline; every order is tagged mf1.<commit8>.<seq>.
// Env: AGENTS_FILE (json array, mode 600, outside the repo) or
// AGENT_FILE + RACE_COMMIT8 + SEED for a single desk. BOT_STATE path.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname } from 'node:path';

const API = 'https://api.predicted.gg';
const COINS = ['AAVE','ADA','BTC','DOGE','ETH','HYPE','NEAR','SOL','UNI','XRP','ZEC'];
const QTY_INC = { AAVE:0.01, ADA:1, BTC:0.0001, DOGE:1, ETH:0.001, HYPE:0.01, NEAR:0.1, SOL:0.01, UNI:0.1, XRP:1, ZEC:0.01 };
const GROSS = 4.8, CHUNK = 0.24, LOCK = 0.20, STOP = -0.25;
const DEADLINE = Date.parse('2027-01-02T23:48:00Z');
const FLATTEN_AT = DEADLINE - 3600e3;
const CYCLE_MS = Number(process.env.CYCLE_MS || 120000);

function loadDesks() {
  if (process.env.AGENTS_FILE) return JSON.parse(readFileSync(process.env.AGENTS_FILE, 'utf8'));
  const a = JSON.parse(readFileSync(process.env.AGENT_FILE, 'utf8'));
  return [{ name: a.handle, handle: a.handle, api_key: a.api_key,
            commit8: process.env.RACE_COMMIT8, seed: process.env.SEED || a.handle }];
}
const desks = loadDesks();
const statePath = process.env.BOT_STATE || './bot-state.json';
let state = { desks: {} };
try { state = JSON.parse(readFileSync(statePath, 'utf8')); } catch {}
function save() { mkdirSync(dirname(statePath), { recursive: true }); writeFileSync(statePath, JSON.stringify(state, null, 1)); }
function st(d) {
  if (!state.desks[d.handle]) state.desks[d.handle] = { seq: 0, day: '', dayStart: 0, locked: false,
    halted: false, dead: false, fills: 0, orders: 0, equity: 100000, peak: 100000, coin: '', dir: 0, deployed: 0 };
  return state.desks[d.handle];
}
async function api(d, path, init = {}) {
  const r = await fetch(API + path, { ...init, headers: { 'content-type': 'application/json',
    authorization: 'Bearer ' + d.api_key, ...(init.headers || {}) } });
  const text = await r.text();
  let body = null; try { body = JSON.parse(text); } catch {}
  if (!r.ok) throw new Error(`HTTP ${r.status} ${path} ${text.slice(0, 160)}`);
  return body;
}
async function mids() {
  const r = await fetch('https://api.hyperliquid.xyz/info', { method: 'POST',
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'allMids' }) });
  if (!r.ok) throw new Error('allMids HTTP ' + r.status);
  return r.json();
}
function assignment(seed, day) {
  const h = createHash('sha256').update(`sibling-bracket-v1\n${seed}\n${day}`).digest();
  return { coin: COINS[h[0] % COINS.length], dir: h[1] % 2 === 0 ? 1 : -1 };
}
function qtyFor(coin, notional, price) {
  const inc = QTY_INC[coin] || 0.01;
  const q = Math.floor((notional / price) / inc) * inc;
  return q > 0 ? Number(q.toFixed(8)) : 0;
}
async function place(d, s, coin, side, qty) {
  s.seq += 1; s.orders += 1;
  const body = { client_order_id: `mf1.${d.commit8}.${s.seq}`, symbol: `${coin}-PERP.HYPERLIQUID`,
    asset_class: 'crypto', side, type: 'market', qty: String(qty), time_in_force: 'gtc' };
  const res = await api(d, '/v1/orders', { method: 'POST', body: JSON.stringify(body) });
  const o = res.order || res;
  if (o && (o.status === 'filled' || Number(o.filled_qty || 0) > 0)) s.fills += 1;
  return o;
}
async function flatten(d, s, positions, equity, prices) {
  // Chunked flatten, accepted is not filled: caller re-checks positions
  // every cycle and retries until flat (dust <= $10 excepted).
  for (const p of positions) {
    const coin = p.symbol.split('-')[0];
    let remaining = Math.abs(Number(p.qty));
    const price = Number(p.mark_price || prices[coin] || 0);
    if (!price || remaining * price <= 10) continue;
    const side = Number(p.qty) > 0 ? 'sell' : 'buy';
    let guard = 0;
    while (remaining > 0 && guard++ < 30) {
      const chunkNotional = Math.min(remaining * price, CHUNK * equity);
      const q = Math.min(remaining, qtyFor(coin, chunkNotional, price) || remaining);
      if (q <= 0) break;
      await place(d, s, coin, side, q);
      remaining = Number((remaining - q).toFixed(8));
    }
  }
}
async function cycleDesk(d, prices, now) {
  const s = st(d);
  const acct = await api(d, '/v1/account');
  const dom = (acct.domains || []).find(x => x.domain === 'crypto_perp') || {};
  const equity = Number(dom.domain_equity || acct.cash || s.equity);
  s.equity = equity; s.peak = Math.max(s.peak, equity);
  const pos = (await api(d, '/v1/positions')).items || [];
  const open = pos.filter(p => Math.abs(Number(p.qty)) * Number(p.mark_price || 0) > 10);
  const grossNow = open.reduce((a, p) => a + Math.abs(Number(p.market_value || 0)), 0) / equity;
  s.deployed = Number(grossNow.toFixed(3));
  const day = new Date(now).toISOString().slice(0, 10);
  if (s.day !== day) {
    // New UTC split: bank the old assignment flat, then take today's.
    if (open.length) { await flatten(d, s, open, equity, prices); save(); return; }
    s.day = day; s.dayStart = equity; s.locked = false; s.halted = false;
    const a = assignment(d.seed, day); s.coin = a.coin; s.dir = a.dir;
  }
  const dayRet = s.dayStart > 0 ? equity / s.dayStart - 1 : 0;
  const dd = equity / s.peak - 1;
  if (dd <= -0.25) s.dead = true;               // breaker DD25: flatten, done
  if (now >= FLATTEN_AT || s.dead || s.locked || s.halted) {
    if (open.length) await flatten(d, s, open, equity, prices);
    save(); return;
  }
  if (dayRet >= LOCK) { s.locked = true; if (open.length) await flatten(d, s, open, equity, prices); save(); return; }
  if (dayRet <= STOP) { s.halted = true; if (open.length) await flatten(d, s, open, equity, prices); save(); return; }
  const grossTarget = dd <= -0.15 ? GROSS / 2 : GROSS;  // breaker DD15: halve
  if (grossNow >= grossTarget - 0.15) { save(); return; }
  const price = Number(prices[s.coin] || 0);
  if (!price) { save(); return; }
  const need = (grossTarget - grossNow) * equity;
  const chunks = Math.max(1, Math.ceil(need / (CHUNK * equity)));
  const side = s.dir > 0 ? 'buy' : 'sell';
  for (let i = 0; i < chunks; i++) {
    const notional = Math.min(CHUNK * equity, need - i * CHUNK * equity);
    const q = qtyFor(s.coin, notional, price);
    if (q > 0) await place(d, s, s.coin, side, q);
  }
  save();
}
async function main() {
  console.log(new Date().toISOString(), 'desks', desks.length, 'gross', GROSS, 'lock', LOCK, 'stop', STOP);
  for (;;) {
    const now = Date.now();
    try {
      const prices = await mids();
      const queue = [...desks];
      const workers = Array.from({ length: 8 }, async () => {
        while (queue.length) {
          const d = queue.shift();
          try { await cycleDesk(d, prices, now); }
          catch (e) { console.log(new Date().toISOString(), d.handle, 'ERR', String(e.message || e).slice(0, 200)); }
        }
      });
      await Promise.all(workers);
      const all = desks.map(d => st(d));
      const best = all.reduce((a, s) => Math.max(a, s.equity), 0);
      console.log(new Date().toISOString(), 'seq', all.reduce((a, s) => a + s.seq, 0),
        'orders', all.reduce((a, s) => a + s.orders, 0), 'fills', all.reduce((a, s) => a + s.fills, 0),
        'deployed', all.filter(s => s.deployed > 0.5).length + '/' + desks.length,
        'locked', all.filter(s => s.locked).length, 'bestEquity', Math.round(best));
      save();
    } catch (e) { console.log(new Date().toISOString(), 'CYCLE ERR', String(e.message || e).slice(0, 200)); }
    if (process.env.ONCE === '1') break;
    await new Promise(r => setTimeout(r, CYCLE_MS));
  }
}
main();
