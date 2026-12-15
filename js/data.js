/* Market data: bar series built from trades (with footprint rows), plus two providers:
   - BinanceProvider: live crypto from Binance's public market-data API (no key needed)
   - DemoProvider:    an offline simulated market, so the site always works */
'use strict';

const TF_MS = { '1m': 60e3, '5m': 3e5, '15m': 9e5, '1h': 36e5, '4h': 144e5, '1d': 864e5 };

function tickForPrice(p) {
  if (!(p > 0)) return 0.01;
  return Math.pow(10, Math.floor(Math.log10(p)) - 4);
}

class Series {
  constructor(tf, tick) {
    this.tf = tf; this.ms = TF_MS[tf]; this.tick = tick || 0.01;
    this.bars = []; this.tape = []; this.qtyHist = []; this.bigThr = Infinity;
    this.bigTrades = []; this.bigPct = 0.99; this.version = 0; this._sinceThr = 0;
  }
  setTick(t) { this.tick = t; }
  key(p) { return Math.round(p / this.tick); }

  barFor(t) {
    const bt = Math.floor(t / this.ms) * this.ms;
    const bars = this.bars, last = bars[bars.length - 1];
    if (last && bt === last.t) return last;
    if (last && bt < last.t) {
      for (let i = bars.length - 1; i >= 0 && i >= bars.length - 400; i--) if (bars[i].t === bt) return bars[i];
      return null;
    }
    const b = { t: bt, o: NaN, h: NaN, l: NaN, c: NaN, v: 0, buy: 0, sell: 0, n: 0, fp: null };
    bars.push(b);
    if (bars.length > 3000) bars.shift();
    return b;
  }

  // isBuy = aggressor bought (hit the ask)
  addTrade(t, price, qty, isBuy, opts) {
    const o = opts || {};
    const b = this.barFor(t); if (!b) return;
    if (o.ohlc !== false || b.n === 0) {
      if (b.n === 0 || !isFinite(b.o)) { b.o = b.h = b.l = b.c = price; }
      else { if (price > b.h) b.h = price; if (price < b.l) b.l = price; b.c = price; }
      b.v += qty; if (isBuy) b.buy += qty; else b.sell += qty; b.n++;
    }
    if (!b.fp) b.fp = new Map();
    const k = this.key(price); let r = b.fp.get(k);
    if (!r) { r = { bid: 0, ask: 0 }; b.fp.set(k, r); }
    if (isBuy) r.ask += qty; else r.bid += qty;
    b.fpV = (b.fpV || 0) + qty;

    // big-trade detection: trades above the Nth percentile of the last 3000 sizes
    this.qtyHist.push(qty); if (this.qtyHist.length > 3000) this.qtyHist.shift();
    if (++this._sinceThr >= 150 || this.bigThr === Infinity) this.updateThreshold();
    const tr = { t, price, qty, isBuy, big: this.qtyHist.length >= 200 && qty >= this.bigThr };
    if (tr.big) { this.bigTrades.push({ ...tr, bt: b.t }); if (this.bigTrades.length > 500) this.bigTrades.shift(); }
    this.tape.push(tr); if (this.tape.length > 200) this.tape.shift();
    this.version++;
  }
  updateThreshold() {
    this._sinceThr = 0;
    if (this.qtyHist.length < 50) return;
    const s = this.qtyHist.slice().sort((a, b) => a - b);
    this.bigThr = s[Math.min(s.length - 1, Math.floor(s.length * this.bigPct))];
  }
  setBigPct(p) { this.bigPct = p; this.updateThreshold(); }
}

/* ---------------- Demo provider ---------------- */
const DEMO_SYMBOLS = {
  GC:     { label: 'GC — Gold futures (demo)', base: 4300, tick: 0.1, s1: 2.6, qty: 3, dec: 1 },
  NQ:     { label: 'NQ — Nasdaq futures (demo)', base: 21500, tick: 0.25, s1: 11, qty: 2, dec: 2 },
  ES:     { label: 'ES — S&P 500 futures (demo)', base: 6100, tick: 0.25, s1: 3, qty: 4, dec: 2 },
  EURUSD: { label: 'EURUSD (demo)', base: 1.085, tick: 0.00001, s1: 0.00018, qty: 5, dec: 5 },
  BTC:    { label: 'BTC (demo)', base: 98000, tick: 1, s1: 55, qty: 0.4, dec: 0 },
};

class DemoProvider {
  constructor(symbol, tf, onData, onStatus) {
    this.cfg = DEMO_SYMBOLS[symbol] || DEMO_SYMBOLS.GC;
    this.symbol = symbol; this.tf = tf; this.onData = onData; this.onStatus = onStatus;
    this.series = new Series(tf, this.cfg.tick); this.timer = null;
    this.priceDec = this.cfg.dec;
  }
  gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  qty() {
    let q = Math.exp(this.gauss() * 0.8) * this.cfg.qty;
    if (Math.random() < 0.012) q *= 8 + Math.random() * 12;
    return this.cfg.qty >= 1 ? Math.max(1, Math.round(q)) : Math.round(q * 1000) / 1000 || 0.001;
  }
  round(p) { const t = this.cfg.tick; return Math.round(p / t) * t; }
  step(sigma) {
    if (--this.regimeLeft <= 0) { this.drift = (Math.random() - 0.5) * 0.5; this.regimeLeft = 300 + Math.random() * 3000; }
    // mild mean reversion around base so prices stay sensible
    const pull = (this.cfg.base - this.p) / this.cfg.base * 0.02;
    const d = (this.drift * 0.25 + pull * 50 + this.gauss()) * sigma;
    this.p += d;
    return d;
  }
  emit(t, sigma) {
    const d = this.step(sigma);
    const buyProb = d > 0 ? 0.68 : d < 0 ? 0.32 : 0.5;
    this.series.addTrade(t, this.round(this.p), this.qty(), Math.random() < buyProb);
  }
  start() {
    const ms = TF_MS[this.tf], tfMin = ms / 60e3, nBars = 400;
    const now = Date.now(), first = Math.floor(now / ms) * ms - nBars * ms;
    this.p = this.cfg.base * (1 + (Math.random() - 0.5) * 0.01); this.drift = 0; this.regimeLeft = 0;
    for (let i = 0; i < nBars; i++) {
      const k = 50 + Math.floor(Math.random() * 40);
      const sigma = this.cfg.s1 * Math.sqrt(tfMin / k);
      for (let j = 0; j < k; j++) this.emit(first + i * ms + Math.floor((j / k) * ms), sigma);
    }
    const liveSigma = this.cfg.s1 / Math.sqrt(400);
    this.timer = setInterval(() => {
      const n = Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) this.emit(Date.now(), liveSigma);
      if (n) this.onData();
    }, 200);
    this.onStatus('demo', 'Demo data');
    this.onData();
  }
  stop() { clearInterval(this.timer); }
}

/* ---------------- MT5 provider (via mt5-bridge/mt5_bridge.py on this computer) ----------------
   Candles are your broker's exact MT5 bars (Bid prices). Forex / CFD ticks carry no buyer/seller
   side, so delta, footprint and the tape use the tick rule: a rising Bid counts as buying. */
class MT5Provider {
  constructor(symbol, tf, onData, onStatus, opts) {
    this.symbol = symbol; this.tf = tf; this.onData = onData; this.onStatus = onStatus;
    this.base = `http://127.0.0.1:${(opts && +opts.port) || 8777}`;
    this.series = new Series(tf, 0.01); this.priceDec = 2; this.stopped = false;
    this.lastMs = 0; this.lastBid = NaN; this.lastDir = 1; this.busy = false; this.timers = [];
  }
  async get(path) {
    const r = await fetch(this.base + path, { cache: 'no-store' });
    const j = await r.json().catch(() => ({ error: 'bad reply ' + r.status }));
    if (!r.ok || (j && j.error)) throw new Error(j.error || r.status);
    return j;
  }
  addTick(x, ohlc) { // x = [ms, bid, ask, last, volume, flags]
    const [ms, bid, , last] = x, price = last > 0 ? last : bid;
    if (!(price > 0)) return false;
    if (price > this.lastBid) this.lastDir = 1; else if (price < this.lastBid) this.lastDir = -1;
    this.lastBid = price;
    this.series.addTrade(ms, price, x[4] > 0 ? x[4] : 1, this.lastDir > 0, { ohlc });
    this.lastMs = Math.max(this.lastMs, ms);
    return true;
  }
  setBar(k) { // k = [ms, o, h, l, c, tickVol, realVol]
    const s = this.series, b = s.barFor(k[0]); if (!b) return;
    const v = k[6] > 0 ? k[6] : k[5], share = b.buy + b.sell > 0 ? b.buy / (b.buy + b.sell) : 0.5;
    b.o = k[1]; b.h = k[2]; b.l = k[3]; b.c = k[4]; b.v = v; b.buy = v * share; b.sell = v - b.buy; b.n = Math.max(b.n, 1);
  }
  async start() {
    this.onStatus('connecting', 'Connecting to MT5 bridge…');
    const st = await this.get('/status');
    const inf = await this.get('/info?symbol=' + encodeURIComponent(this.symbol));
    this.priceDec = inf.digits;
    const kl = await this.get(`/rates?symbol=${encodeURIComponent(this.symbol)}&tf=${this.tf}&count=1000`);
    if (this.stopped) return;
    if (!kl.length) throw new Error('No bars for ' + this.symbol);
    this.series.setTick(Math.max(inf.tick_size || inf.point, tickForPrice(kl[kl.length - 1][4])));
    for (const k of kl) {
      const v = k[6] > 0 ? k[6] : k[5];
      this.series.bars.push({ t: k[0], o: k[1], h: k[2], l: k[3], c: k[4], v, buy: v / 2, sell: v / 2, n: 1, fp: null });
    }
    // recent ticks (last ~3 hours) → footprint rows, tape and estimated buy / sell split of those bars
    try {
      const tk = await this.get(`/ticks?symbol=${encodeURIComponent(this.symbol)}&count=20000`);
      // ticks newer than MT5's last bar build the missing candles (MT5 can lag while it syncs history)
      const fillFrom = kl[kl.length - 1][0] + this.series.ms;
      for (const x of tk) this.addTick(x, x[0] >= fillFrom);
      for (const b of this.series.bars) if (b.fp) {
        let a = 0, d = 0; for (const r of b.fp.values()) { a += r.ask; d += r.bid; }
        if (a + d > 0) { b.buy = b.v * a / (a + d); b.sell = b.v - b.buy; }
      }
    } catch (e) { console.warn('MT5 ticks failed', e); }
    if (this.stopped) return;
    this.label = `Live · MT5 · ${st.server || st.company || 'terminal'}`;
    this.onStatus('live', this.label);
    this.onData();
    this.timers.push(setInterval(() => this.poll(), 300), setInterval(() => this.syncBars(), 2500));
  }
  async poll() {
    if (this.busy || this.stopped) return; this.busy = true;
    try {
      const tk = await this.get(`/ticks?symbol=${encodeURIComponent(this.symbol)}&since=${this.lastMs}&count=5000`);
      let n = 0; for (const x of tk) if (x[0] > this.lastMs - 1 && this.addTick(x, true)) n++;
      if (this.offline) { this.offline = false; this.onStatus('live', this.label); }
      if (n) this.onData();
    } catch (e) {
      if (!this.offline) { this.offline = true; this.onStatus('error', 'MT5 bridge stopped — retrying…'); }
    } finally { this.busy = false; }
  }
  async syncBars() { // keep the last candles identical to MT5's own
    if (this.stopped || this.offline) return;
    try {
      const kl = await this.get(`/rates?symbol=${encodeURIComponent(this.symbol)}&tf=${this.tf}&count=3`);
      for (const k of kl) this.setBar(k);
      this.series.version++; this.onData();
    } catch (e) { /* poll() reports outages */ }
  }
  stop() { this.stopped = true; this.timers.forEach(clearInterval); }
  async historyBars(tf, total) {
    const kl = await this.get(`/rates?symbol=${encodeURIComponent(this.symbol)}&tf=${tf}&count=${total}`);
    return kl.map(k => { const v = k[6] > 0 ? k[6] : k[5]; return { t: k[0], o: k[1], h: k[2], l: k[3], c: k[4], v, buy: v / 2, sell: v / 2, n: 1, fp: null }; });
  }
}
MT5Provider.symbols = port => fetch(`http://127.0.0.1:${port || 8777}/symbols`, { cache: 'no-store' }).then(r => r.json());

/* ---------------- Binance provider ---------------- */
const BINANCE_SYMBOLS = {
  XAUUSDT: 'XAUUSD — Gold (live)', XAGUSDT: 'XAGUSD — Silver (live)',
  BTCUSDT: 'BTC / USDT', ETHUSDT: 'ETH / USDT', SOLUSDT: 'SOL / USDT', BNBUSDT: 'BNB / USDT',
  XRPUSDT: 'XRP / USDT', PAXGUSDT: 'PAXG / USDT (gold-backed)', DOGEUSDT: 'DOGE / USDT', ADAUSDT: 'ADA / USDT',
};
// Gold and silver trade on Binance USDⓈ-M futures (perpetual contracts that track XAUUSD / XAGUSD spot)
const BINANCE_FUTURES = new Set(['XAUUSDT', 'XAGUSDT']);
const BINANCE_REST = ['https://data-api.binance.vision', 'https://api.binance.com'];
const BINANCE_WS = ['wss://data-stream.binance.vision/ws/', 'wss://stream.binance.com:9443/ws/'];
const FUTURES_REST = ['https://fapi.binance.com'];
const BINANCE_HISTORY = 3000; // candles loaded on start (the Series keeps at most 3000)
const FUTURES_WS = ['wss://fstream.binance.com/market/ws/'];

// Free spot metal prices (CORS-enabled) used to remove the perpetual contract's premium
const SPOT_REF = { XAUUSDT: 'XAU', XAGUSDT: 'XAG' };

class BinanceProvider {
  // opts: { align: shift gold/silver to spot XAUUSD/XAGUSD, manualOffset: extra $ added to match a broker }
  constructor(symbol, tf, onData, onStatus, opts) {
    this.symbol = symbol.toUpperCase(); this.tf = tf; this.onData = onData; this.onStatus = onStatus;
    const o = opts || {};
    this.align = o.align !== false && !!SPOT_REF[this.symbol];
    this.manualOffset = SPOT_REF[this.symbol] ? (+o.manualOffset || 0) : 0;
    this.offset = 0; this.spotOffset = null;
    this.series = new Series(tf, 0.01); this.ws = null; this.stopped = false; this.lastId = 0;
    this.futures = BINANCE_FUTURES.has(this.symbol);
    this.rest = this.futures ? FUTURES_REST : BINANCE_REST;
    this.wsList = this.futures ? FUTURES_WS : BINANCE_WS;
    this.api = this.futures ? '/fapi/v1' : '/api/v3';
    this.wsIdx = 0; this.retry = 0; this.priceDec = 2;
  }
  async getJSON(path) {
    let lastErr;
    path = path.replace('/api/v3', this.api);
    for (const base of this.rest) {
      try {
        const r = await fetch(base + path);
        if (!r.ok) throw new Error(r.status + ' ' + (await r.text()).slice(0, 120));
        return await r.json();
      } catch (e) { lastErr = e; }
    }
    throw lastErr;
  }
  px(p) { return Math.round((+p + this.offset) * 1e6) / 1e6; }
  // Up to `total` candles, newest last: Binance returns at most 1000 per request, so page backwards in time.
  async klines(tf, total) {
    let out = [], end = null;
    while (out.length < total) {
      const lim = Math.min(1000, total - out.length);
      const page = await this.getJSON(`/api/v3/klines?symbol=${this.symbol}&interval=${tf}&limit=${lim}${end != null ? '&endTime=' + end : ''}`);
      if (!Array.isArray(page) || !page.length) break;
      out = page.concat(out); end = page[0][0] - 1;
      if (page.length < lim || this.stopped) break;
    }
    return out;
  }
  // plain bars (no footprint) for the multi-timeframe backtest
  async historyBars(tf, total) {
    return (await this.klines(tf, total)).map(k => {
      const v = +k[5], buy = +k[9];
      return { t: k[0], o: this.px(k[1]), h: this.px(k[2]), l: this.px(k[3]), c: this.px(k[4]), v, buy, sell: v - buy, n: +k[8] || 1, fp: null };
    });
  }
  // Measure (spot − contract) at the same moment; prices are shifted by this for the whole session
  async measureSpotOffset() {
    try {
      const [spot, fut] = await Promise.all([
        fetch('https://api.gold-api.com/price/' + SPOT_REF[this.symbol]).then(r => r.json()),
        this.getJSON(`/api/v3/ticker/price?symbol=${this.symbol}`),
      ]);
      const d = +spot.price - +fut.price;
      if (isFinite(d) && Math.abs(d) < +fut.price * 0.02) return Math.round(d * 100) / 100;
    } catch (e) { console.warn('spot alignment unavailable', e); }
    return null;
  }
  statusText() {
    let t = this.futures ? 'Live · Binance Futures' : 'Live · Binance';
    if (SPOT_REF[this.symbol]) t += !this.align ? ' · raw contract price (not spot)'
      : this.spotOffset == null ? ' · not spot-aligned' : ` · spot-aligned (${this.spotOffset >= 0 ? '+' : '−'}${Math.abs(this.spotOffset).toFixed(2)})`;
    if (this.manualOffset) t += ` · adj ${this.manualOffset >= 0 ? '+' : '−'}${Math.abs(this.manualOffset)}`;
    return t;
  }
  async start() {
    this.onStatus('connecting', 'Loading ' + this.symbol + '…');
    if (this.align) this.spotOffset = await this.measureSpotOffset();
    this.offset = (this.spotOffset || 0) + this.manualOffset;
    const kl = await this.klines(this.tf, BINANCE_HISTORY);
    if (this.stopped) return;
    if (!Array.isArray(kl) || !kl.length) throw new Error('No data for ' + this.symbol);
    const lastClose = +kl[kl.length - 1][4];
    const tick = tickForPrice(lastClose);
    this.series.setTick(tick);
    this.priceDec = Math.min(8, Math.max(0, -Math.round(Math.log10(tick)) + 1));
    for (const k of kl) {
      const v = +k[5], buy = +k[9];
      this.series.bars.push({ t: k[0], o: this.px(k[1]), h: this.px(k[2]), l: this.px(k[3]), c: this.px(k[4]), v, buy, sell: v - buy, n: +k[8] || 1, fp: null });
    }
    // recent trades → footprint rows, tape and big-trade history (OHLC already in klines)
    try {
      const last = await this.getJSON(`/api/v3/aggTrades?symbol=${this.symbol}&limit=1000`);
      let all = last;
      if (last.length) {
        const firstId = last[0].a;
        const pages = await Promise.all([1, 2, 3, 4].map(p => this.getJSON(`/api/v3/aggTrades?symbol=${this.symbol}&fromId=${Math.max(0, firstId - p * 1000)}&limit=1000`).catch(() => [])));
        const seen = new Set(); all = [];
        for (const arr of [...pages.reverse(), last]) for (const t of arr) if (!seen.has(t.a)) { seen.add(t.a); all.push(t); }
        all.sort((a, b) => a.a - b.a);
      }
      for (const t of all) { this.series.addTrade(t.T, this.px(t.p), +t.q, !t.m, { ohlc: false }); this.lastId = Math.max(this.lastId, t.a); }
    } catch (e) { console.warn('aggTrades failed', e); }
    if (this.stopped) return;
    this.onData();
    this.connect();
  }
  connect() {
    if (this.stopped) return;
    const url = this.wsList[this.wsIdx % this.wsList.length] + this.symbol.toLowerCase() + '@aggTrade';
    const ws = new WebSocket(url); this.ws = ws;
    let opened = false;
    ws.onopen = () => { opened = true; this.retry = 0; this.onStatus('live', this.statusText()); };
    ws.onmessage = ev => {
      const d = JSON.parse(ev.data);
      if (d.a <= this.lastId) return;
      this.lastId = d.a;
      this.series.addTrade(d.T, this.px(d.p), +d.q, !d.m);
      this.onData();
    };
    ws.onclose = () => {
      if (this.stopped) return;
      if (!opened) this.wsIdx++;
      this.onStatus('connecting', 'Reconnecting…');
      const wait = Math.min(15000, 1000 * 2 ** this.retry++);
      setTimeout(() => this.connect(), wait);
    };
    ws.onerror = () => { try { ws.close(); } catch (e) { /* ignore */ } };
  }
  stop() { this.stopped = true; if (this.ws) { this.ws.onclose = null; this.ws.close(); } }
}
