// Checks for new BUY / SELL signals every 15 minutes (run by .github/workflows/signals.yml) and sends
// them to Telegram, so alerts arrive even when the website is closed. It loads the website's own code
// (js/indicators.js, js/smc.js, js/signals.js), so the signals are exactly the ones the site shows.
//
// Settings: signals-config.json (download your current settings from the site: ⚙ Settings → Telegram
// alerts → "Download settings for phone alerts", then upload that file to the repo).
// Secrets (repo → Settings → Secrets and variables → Actions): TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID.
// Educational tool — not financial advice.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const TF_MS = { '1m': 60e3, '5m': 3e5, '15m': 9e5, '1h': 36e5, '4h': 144e5, '1d': 864e5 };
const NAMES = { XAUUSDT: 'Gold (XAUUSD)', XAGUSDT: 'Silver (XAGUSD)', BTCUSDT: 'BTC', ETHUSDT: 'ETH' };
const YAHOO = { XAUUSDT: 'GC=F', XAGUSDT: 'SI=F', BTCUSDT: 'BTC-USD', ETHUSDT: 'ETH-USD' };
const FUTURES = new Set(['XAUUSDT', 'XAGUSDT']);

// ---- load the website's signal engine into a sandbox ----
const ctx = vm.createContext({ console });
vm.runInContext(read('js/indicators.js') + '\n' + read('js/smc.js') + '\n' + read('js/signals.js') + '\n;globalThis.__lib = { TA, SMC, SIGNALS };', ctx, { filename: 'site-code.js' });
const { SIGNALS } = ctx.__lib;

const cfg = JSON.parse(read('signals-config.json'));
const statePath = path.join(ROOT, 'data/signal-state.json');
let state = {}; try { state = JSON.parse(fs.readFileSync(statePath, 'utf8')); } catch { state = {}; }

// ---- price data: Binance first, Yahoo Finance as a fallback (Binance blocks some server locations) ----
async function getJSON(url, headers) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (pulse-signal-check)', ...(headers || {}) } });
  if (!r.ok) throw new Error(`${r.status} ${url.split('?')[0]}`);
  return r.json();
}
async function binanceBars(sym, tf, n) {
  const base = FUTURES.has(sym) ? 'https://fapi.binance.com/fapi/v1' : 'https://data-api.binance.vision/api/v3';
  const kl = await getJSON(`${base}/klines?symbol=${sym}&interval=${tf}&limit=${n}`);
  return kl.map(k => { const v = +k[5], buy = +k[9]; return { t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v, buy, sell: v - buy, n: +k[8] || 1, fp: null }; });
}
async function yahooBars(sym, tf) {
  const y = YAHOO[sym]; if (!y) throw new Error('no Yahoo symbol for ' + sym);
  const [interval, range] = tf === '1d' ? ['1d', '5y'] : tf === '4h' || tf === '1h' ? ['1h', '200d'] : ['15m', '60d'];
  const j = await getJSON(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(y)}?interval=${interval}&range=${range}`);
  const r = j.chart.result[0], q = r.indicators.quote[0], out = [];
  r.timestamp.forEach((t, i) => { if (q.close[i] != null && q.open[i] != null) out.push({ t: t * 1000, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] || 0 }); });
  const ms = TF_MS[tf], agg = [];
  for (const b of out) { // build 4h (or keep 1h / 1d) candles on UTC boundaries
    const t = Math.floor(b.t / ms) * ms, last = agg[agg.length - 1];
    if (!last || last.t !== t) agg.push({ ...b, t }); else { last.h = Math.max(last.h, b.h); last.l = Math.min(last.l, b.l); last.c = b.c; last.v += b.v; }
  }
  return agg.map(b => ({ ...b, buy: b.v / 2, sell: b.v / 2, n: 1, fp: null }));
}
async function bars(sym, tf) {
  try { return { b: await binanceBars(sym, tf, 1000), src: 'Binance' }; }
  catch (e) { console.log(`Binance ${sym} ${tf}: ${e.message} — using Yahoo Finance`); return { b: await yahooBars(sym, tf), src: 'Yahoo Finance' }; }
}

// ---- news blackout from the calendar the other Action keeps up to date ----
function newsNear(t, min) {
  if (!min) return null;
  try {
    const ev = JSON.parse(read('data/calendar.json')).events || [];
    return ev.find(e => e.country === 'USD' && e.impact === 'High' && Math.abs(Date.parse(e.date) - t) <= min * 60e3) || null;
  } catch { return null; }
}

async function telegram(text) {
  const tok = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!tok || !chat) { console.log('[no Telegram secrets set] would send:\n' + text); return false; }
  const r = await fetch(`https://api.telegram.org/bot${tok}/sendMessage`, { method: 'POST', body: new URLSearchParams({ chat_id: chat, text, disable_web_page_preview: 'true' }) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) console.log('Telegram error:', j.description || r.status);
  return !!j.ok;
}

const fmt = (v, d) => Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const sig = cfg.sig, now = Date.now();
let sent = 0;
for (const sym of cfg.markets || ['XAUUSDT']) {
  for (const tf of cfg.timeframes || ['4h', '1d']) {
    try {
      const { b, src } = await bars(sym, tf);
      if (b.length < 250) { console.log(`${sym} ${tf}: only ${b.length} candles, skipped`); continue; }
      const r = SIGNALS.analyse(b, TF_MS[tf], cfg.ind, sig, cfg.swingLen || 5).sig, e = r.lastEvent, st = r.stats;
      console.log(`${sym} ${tf} (${src}, ${b.length} candles): now ${r.dir > 0 ? 'BUY' : r.dir < 0 ? 'SELL' : 'WAIT'}; backtest ${st.closed} trades, ${st.netR.toFixed(1)}R`);
      if (!e || e.i !== r.i) continue;                  // only a signal on the newest closed candle is new
      const key = `${sym}|${tf}|${e.t}|${e.dir}`;
      if (state[key]) continue;                          // already sent
      state[key] = now;
      const dec = e.entry > 1000 ? 2 : e.entry > 10 ? 3 : 5, news = newsNear(now, sig.newsMin);
      const lines = [
        `${e.dir > 0 ? '🟢 BUY' : '🔴 SELL'} — ${NAMES[sym] || sym} ${tf.toUpperCase()}`,
        `Entry ≈ ${fmt(e.entry, dec)} (next candle open) · Stop ${fmt(e.sl, dec)}${sig.exit === 'trail' ? ' (trailing)' : ` · Target ${fmt(e.tp, dec)}`}`,
        `Exit style: ${SIGNALS.EXITS[sig.exit] || 'fixed'} · R:R 1:${(sig.tp / sig.sl).toFixed(1)}`,
        `Backtest here: ${st.closed} trades, ${isFinite(st.winRate) ? st.winRate.toFixed(0) : '—'}% win, ${st.netR >= 0 ? '+' : ''}${st.netR.toFixed(1)}R after costs`,
        news ? `⚠ High-impact news: USD ${news.title} at ${new Date(news.date).toUTCString().slice(17, 22)} UTC — expect spikes.` : null,
        src !== 'Binance' ? `(prices from ${src}; levels can differ slightly from your broker)` : null,
        'Rule-based signal for education — not financial advice.',
      ].filter(Boolean);
      if (await telegram(lines.join('\n'))) sent++;
    } catch (err) { console.log(`${sym} ${tf}: ${err.message}`); }
  }
}
// keep the state file small: forget alerts older than 30 days
for (const [k, t] of Object.entries(state)) if (now - t > 30 * 864e5) delete state[k];
fs.mkdirSync(path.dirname(statePath), { recursive: true });
fs.writeFileSync(statePath, JSON.stringify(state, null, 1) + '\n');
console.log(`done — ${sent} alert(s) sent`);
