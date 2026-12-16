/* App: settings, toolbar, indicator menu, side panel (Insights / Tape / Help), provider switching. */
'use strict';

const STORE_KEY = 'pulse.settings.v1';

const DEFAULTS = {
  source: 'binance', symbol: 'XAUUSDT', demoSymbol: 'GC', tf: '1m', mode: 'candles',
  alignSpot: true, metalOffset: 0, mt5Symbol: 'XAUUSD', mt5Port: 8777,
  sig: { th: 60, minVotes: 3, sl: 1.5, tp: 3, show: true, alert: false, minAdx: 20, trend: 'htf', cost: 0.01, newsMin: 15, exit: 'fixed' },
  paper: { on: true },
  guard: { on: true, lossR: 3, trades: 5 },
  risk: { account: 5000, pct: 1, units: 0 },
  tg: { token: '', chat: '', on: false },
  alerts: [],
  view: { shift: true, shiftPct: 12, autoScroll: true },
  ai: { key: '', model: 'claude-opus-5-5' },
  theme: 'dark', palette: 'gr', imbRatio: 3, bigPct: 99, swingLen: 5, tz: 'local', brand: 'Pulse Terminal',
  ind: {
    ema1: { on: true, len: 9 }, ema2: { on: true, len: 21 }, sma1: { on: false, len: 50 }, sma2: { on: false, len: 200 },
    bb: { on: false, len: 20, mult: 2 }, vwap: { on: true }, ichimoku: { on: false, t: 9, k: 26, s: 52 },
    psar: { on: false, step: 0.02, max: 0.2 }, supertrend: { on: false, len: 10, mult: 3 },
    keltner: { on: false, len: 20, mult: 1.5 }, donchian: { on: false, len: 20 },
    fib: { on: false, lookback: 100 }, dcf: { on: false, len: 20, fc: 20 },
    ast: { on: false, len: 10, mult: 3, train: 100 }, tdi: { on: false, rsi: 13, price: 2, sig: 7, band: 34 },
    volume: { on: true }, delta: { on: true }, cvd: { on: false }, rsi: { on: true, len: 14 },
    macd: { on: false, fast: 12, slow: 26, sig: 9 }, stoch: { on: false, k: 14, d: 3, smooth: 3 },
    atr: { on: false, len: 14 }, adx: { on: false, len: 14 }, cci: { on: false, len: 20 }, obv: { on: false },
    mfi: { on: false, len: 14 }, willr: { on: false, len: 14 },
    profile: { on: true }, bigtrades: { on: true }, imbalance: { on: true }, pred: { on: true }, news: { on: true },
    sniper: { on: true, trend: 50, fast: 21, rsi: 7, cool: 5 }, ddiv: { on: true, left: 5, right: 3 },
    levels: { on: true }, sessions: { on: true },
    smcStructure: { on: true }, smcOB: { on: true }, smcFVG: { on: true }, smcLiq: { on: false }, smcPD: { on: false }, smcSwings: { on: false },
  },
};

const SUB_PANES = ['volume', 'delta', 'cvd', 'rsi', 'tdi', 'macd', 'stoch', 'atr', 'adx', 'cci', 'obv', 'mfi', 'willr'];

const IND_META = [
  { group: 'Moving averages & bands (on price)', items: [
    { id: 'ema1', name: 'EMA — fast', params: { len: 'Length' } },
    { id: 'ema2', name: 'EMA — slow', params: { len: 'Length' } },
    { id: 'sma1', name: 'SMA — medium', params: { len: 'Length' } },
    { id: 'sma2', name: 'SMA — long', params: { len: 'Length' } },
    { id: 'vwap', name: 'VWAP (daily) ±1σ' },
    { id: 'bb', name: 'Bollinger Bands', params: { len: 'Length', mult: 'StdDev' } },
    { id: 'keltner', name: 'Keltner Channels', params: { len: 'Length', mult: 'ATR mult' } },
    { id: 'donchian', name: 'Donchian Channels', params: { len: 'Length' } },
    { id: 'ichimoku', name: 'Ichimoku Cloud', params: { t: 'Tenkan', k: 'Kijun', s: 'Span B' } },
    { id: 'supertrend', name: 'SuperTrend', params: { len: 'ATR length', mult: 'Multiplier' } },
    { id: 'ast', name: 'Adaptive SuperTrend (volatility clusters)', params: { len: 'ATR length', mult: 'Factor', train: 'Training bars' } },
    { id: 'dcf', name: 'Donchian Channel Forecast', params: { len: 'Length', fc: 'Forecast bars' } },
    { id: 'psar', name: 'Parabolic SAR', params: { step: 'Step', max: 'Max' } },
    { id: 'sniper', name: '🎯 Sniper entries (trend + pullback + breakout)', params: { trend: 'Trend EMA', fast: 'Fast EMA', rsi: 'RSI', cool: 'Bars between' } },
  ] },
  { group: 'Oscillators & volume (own pane)', items: [
    { id: 'volume', name: 'Volume + MA20' },
    { id: 'delta', name: 'Delta (buy − sell volume)' },
    { id: 'cvd', name: 'CVD — cumulative volume delta' },
    { id: 'rsi', name: 'RSI', params: { len: 'Length' } },
    { id: 'tdi', name: 'Traders Dynamic Index (TDI)', params: { rsi: 'RSI', price: 'Price line', sig: 'Signal', band: 'Bands' } },
    { id: 'macd', name: 'MACD', params: { fast: 'Fast', slow: 'Slow', sig: 'Signal' } },
    { id: 'stoch', name: 'Stochastic', params: { k: '%K', d: '%D', smooth: 'Smooth' } },
    { id: 'atr', name: 'ATR (volatility)', params: { len: 'Length' } },
    { id: 'adx', name: 'ADX / DMI (trend strength)', params: { len: 'Length' } },
    { id: 'cci', name: 'CCI', params: { len: 'Length' } },
    { id: 'mfi', name: 'Money Flow Index', params: { len: 'Length' } },
    { id: 'willr', name: 'Williams %R', params: { len: 'Length' } },
    { id: 'obv', name: 'On-Balance Volume' },
  ] },
  { group: 'Order flow', items: [
    { id: 'profile', name: 'Volume Profile (POC · VAH · VAL)' },
    { id: 'bigtrades', name: 'Big trades (bubbles)' },
    { id: 'imbalance', name: 'Footprint imbalances (diagonal + stacked)' },
    { id: 'ddiv', name: 'Delta divergence (price vs CVD swings + absorption bars)', params: { left: 'Swing bars left', right: 'Swing bars right' } },
    { id: 'news', name: 'Upcoming news markers on the chart' },
  ] },
  { group: 'Levels & sessions', items: [
    { id: 'levels', name: 'Daily levels — previous day high / low (PDH / PDL) + Asian range' },
    { id: 'sessions', name: 'Session opens — Tokyo, London, New York (follows daylight saving)' },
  ] },
  { group: 'Smart Money Concepts', items: [
    { id: 'smcStructure', name: 'Market structure — BOS / CHoCH' },
    { id: 'smcOB', name: 'Order Blocks (grey when mitigated)' },
    { id: 'smcFVG', name: 'Fair Value Gaps' },
    { id: 'smcLiq', name: 'Liquidity — EQH / EQL + sweeps' },
    { id: 'smcPD', name: 'Premium / Discount zones' },
    { id: 'smcSwings', name: 'Swing labels — HH / HL / LH / LL' },
  ] },
];

const QUICK = [
  { id: 'pred', label: '🔮 Prediction' }, { id: 'sniper', label: '🎯 Sniper' }, { id: 'ddiv', label: 'Δ Divergence' }, { id: 'news', label: '📅 News' }, { id: 'volume', label: 'Vol' }, { id: 'delta', label: 'Delta' }, { id: 'cvd', label: 'CVD' },
  { id: 'rsi', label: 'RSI' }, { id: 'tdi', label: 'TDI' }, { id: 'macd', label: 'MACD' },
  { id: 'dcf', label: 'DC Forecast' }, { id: 'ast', label: 'Adaptive ST' }, { id: 'profile', label: 'Profile' },
  { id: 'imbalance', label: 'Imbalance' }, { id: 'bigtrades', label: 'Big trades' },
  { id: 'smc', label: 'SMC', group: ['smcStructure', 'smcOB', 'smcFVG'] },
  { id: 'lvl', label: 'Levels', group: ['levels', 'sessions'] },
];

// One click switches a whole group of indicators (lengths and other settings are kept).
// Note: the Signal tab only uses the indicators that are ON, so a preset also changes the signal.
const PRESETS = {
  clean: { name: 'Clean — price + averages', on: ['ema1', 'ema2', 'vwap', 'volume', 'pred', 'news', 'levels', 'sessions'] },
  scalp: { name: 'Scalp — 1m / 5m entries', on: ['ema1', 'ema2', 'vwap', 'sniper', 'ddiv', 'volume', 'delta', 'profile', 'imbalance', 'pred', 'news', 'levels', 'sessions'] },
  trend: { name: 'Trend — swing direction', on: ['ema1', 'ema2', 'sma2', 'supertrend', 'adx', 'macd', 'smcStructure', 'pred', 'news', 'levels', 'sessions'] },
  flow: { name: 'Order flow', on: ['vwap', 'volume', 'delta', 'cvd', 'profile', 'bigtrades', 'imbalance', 'ddiv', 'news', 'levels', 'sessions'] },
  full: { name: 'Everything (original default)', on: null },
};

const PALETTES = {
  gr: { name: 'Green / Red', up: '#22c55e', down: '#ef4444' },
  bo: { name: 'Blue / Orange (colour-blind safe)', up: '#3b82f6', down: '#f59e0b' },
  tp: { name: 'Teal / Pink', up: '#14b8a6', down: '#ec4899' },
};

function deepMerge(base, over) {
  const out = Array.isArray(base) ? base.slice() : { ...base };
  if (!over || typeof over !== 'object') return out;
  for (const k of Object.keys(over)) {
    if (base && typeof base[k] === 'object' && base[k] !== null && !Array.isArray(base[k])) out[k] = deepMerge(base[k], over[k]);
    else if (base && k in base) out[k] = over[k];
  }
  return out;
}
const $ = sel => document.querySelector(sel);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

class App {
  constructor() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORE_KEY)); } catch (e) { saved = null; }
    this.st = deepMerge(JSON.parse(JSON.stringify(DEFAULTS)), saved);
    // opened through the MT5 bridge (http://127.0.0.1:<port>) → use MT5 prices on that port
    const onPC = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
    if (onPC && location.port && location.port !== '8765' && !this.st.mt5Chosen) {
      this.st.source = 'mt5'; this.st.mt5Port = +location.port; this.st.mt5Chosen = true;
    }
    // the online site doesn't offer MT5 (browsers block it from reaching the PC)
    if (!onPC) {
      const o = document.querySelector('#source option[value="mt5"]'); if (o) o.remove();
      if (this.st.source === 'mt5') this.st.source = 'binance';
    }
    this.provider = null; this.calc = null; this.smc = null; this.dirty = true;
    this.lastCalcVersion = -1; this.lastCalcAt = 0; this.lastPanelAt = 0; this.sideTab = 'signal';
    this.applyTheme();
    this.chart = new Chart($('#chart'), this);
    this.draw = new Drawings(this);
    this.news = new NEWS.News(this);
    this.ai = new AI.Analyst(this);
    this.x = new EXTRAS.Extras(this);
    this.day = new DAY.Day(this);
    for (const ev of ['beforeunload', 'pagehide']) window.addEventListener(ev, () => { this.leaving = true; });
    window.addEventListener('pageshow', () => { this.leaving = false; });
    this.buildToolbar();
    this.bindSide();
    this.startProvider();
    // schedule the next frame first, so one bad frame can never stop live updates
    const loop = () => { requestAnimationFrame(loop); try { this.tick(); } catch (e) { console.error(e); } };
    requestAnimationFrame(loop);
    setInterval(() => { this.dirty = true; }, 1000); // bar countdown
  }

  save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(this.st)); } catch (e) { /* private mode */ } }

  /* ---------- theme ---------- */
  applyTheme() {
    document.body.dataset.theme = this.st.theme;
    const cs = getComputedStyle(document.body), v = n => cs.getPropertyValue(n).trim();
    const pal = PALETTES[this.st.palette] || PALETTES.gr, light = this.st.theme === 'light';
    for (const [k, val] of [['--up', pal.up], ['--dn', pal.down], ['--up-c', pal.up], ['--dn-c', pal.down]]) document.body.style.setProperty(k, val);
    this.colors = {
      bg: v('--chart-bg'), grid: v('--grid'), gridStrong: v('--grid-strong'), border: v('--border'),
      text: v('--text'), muted: v('--muted'), mutedHex: v('--muted-hex'), cross: v('--muted'),
      crossBg: light ? '#1f2937' : '#e5e7eb', crossText: light ? '#fff' : '#0b0e14',
      accent: v('--accent'), accentHex: v('--accent'),
      up: pal.up, down: pal.down,
      upText: pal.up, downText: pal.down,
      fvgUp: light ? '#0ea5e9' : '#38bdf8', fvgDown: light ? '#c026d3' : '#e879f9',
      ind: {
        ema1: '#f5b83d', ema2: '#38bdf8', sma1: '#a78bfa', sma2: '#f472b6', vwap: '#fb923c', bb: '#94a3b8',
        keltner: '#2dd4bf', donchian: '#818cf8', tenkan: '#38bdf8', kijun: '#f43f5e', psar: light ? '#334155' : '#e2e8f0',
        cvd: '#38bdf8', rsi: '#a78bfa', atr: '#f5b83d', dcf: light ? '#7c3aed' : '#c084fc',
      },
    };
    document.title = this.st.brand + ' — trading terminal';
    const bn = $('#brandName'); if (bn) bn.textContent = this.st.brand;
    this.dirty = true;
  }

  /* ---------- provider ---------- */
  symbolLabel() {
    if (this.st.source === 'demo') return (DEMO_SYMBOLS[this.st.demoSymbol] || DEMO_SYMBOLS.GC).label;
    if (this.st.source === 'mt5') return this.st.mt5Symbol + ' (MT5)';
    return BINANCE_SYMBOLS[this.st.symbol] || this.st.symbol;
  }
  get priceDec() { return this.provider ? this.provider.priceDec : 2; }
  setStatus(kind, text) {
    const el = $('#status'); el.className = 'status ' + kind; el.querySelector('span').textContent = text;
    try { el.title = this.priceSourceNote(); } catch (e) { /* provider not ready */ }
  }
  startProvider() {
    if (this.provider) this.provider.stop();
    this.calc = null; this.smc = null; this.sig = null; this.alertPrimed = false; this.lastCalcVersion = -1; this.chart.lastN = 0;
    this.chart.resetView(this.st.mode === 'footprint' ? 90 : 8);
    const src = this.st.source;
    if (this.news) this.news.refresh();
    if (this.ai) this.ai.claudeText = '';
    if (this.x) { this.x.onProviderStart(); this.x.renderAlerts(); }
    this.draw.setSymbol(src === 'demo' ? 'demo:' + this.st.demoSymbol : src === 'mt5' ? 'mt5:' + this.st.mt5Symbol : 'binance:' + this.st.symbol);
    const onData = () => { this.dirty = true; };
    const onStatus = (k, t) => this.setStatus(k, t);
    if (src === 'mt5') {
      const p = new MT5Provider(this.st.mt5Symbol, this.st.tf, onData, onStatus, { port: this.st.mt5Port });
      p.series.setBigPct(this.st.bigPct / 100);
      this.provider = p; this.loadingText = 'Loading ' + this.st.mt5Symbol + ' from MT5…';
      p.start().catch(err => {
        if (this.provider !== p) return;
        console.warn(err);
        const down = /fetch|network|load failed/i.test(String(err.message || err));
        this.setStatus('error', down ? 'MT5 bridge not running' : 'MT5: ' + (err.message || err));
        this.loadingText = down
          ? 'MT5 bridge not running on this PC — start mt5-bridge (see Help tab), then pick the source again.'
          : 'MT5: ' + (err.message || err);
        this.toast(down ? 'Start the MT5 bridge on this PC first (Help tab → MT5).' : 'MT5: ' + (err.message || err));
      });
      this.refreshMt5Symbols();
    } else if (src === 'demo') {
      this.provider = new DemoProvider(this.st.demoSymbol, this.st.tf, onData, onStatus);
      this.provider.series.setBigPct(this.st.bigPct / 100);
      this.provider.start();
    } else {
      const p = new BinanceProvider(this.st.symbol, this.st.tf, onData, onStatus,
        { align: this.st.alignSpot === true || this.st.alignSpot === 'true', manualOffset: this.st.metalOffset });
      p.series.setBigPct(this.st.bigPct / 100);
      this.provider = p; this.loadingText = 'Loading ' + this.st.symbol + ' from Binance…';
      p.start().catch(err => {
        if (this.provider !== p || this.leaving) return; // a page refresh also cancels the download: keep the chosen source
        console.error(err);
        this.toast(`Couldn't reach Binance (${err.message || err}). Switched to the demo market.`);
        this.st.source = 'demo'; this.save(); this.syncToolbar(); this.startProvider();
      });
    }
    this.dirty = true;
  }

  /* ---------- calculations ---------- */
  compute() {
    const s = this.provider && this.provider.series; if (!s || !s.bars.length) return;
    const b = s.bars.filter(x => isFinite(x.o));
    if (b.length !== s.bars.length) return; // a bar is mid-construction
    const r = this.analyse(b, this.st.tf);
    this.calc = r.calc; this.smc = r.smc; this.sig = r.sig;
    this._consAt = 0;
    this.checkAlert();
  }
  // All indicators + SMC + signals for a list of bars (also used by the multi-timeframe backtest)
  analyse(b, tf) { return SIGNALS.analyse(b, TF_MS[tf], this.st.ind, this.st.sig, this.st.swingLen); }

  /* ---------- multi-timeframe backtest: same indicators + settings on every timeframe ---------- */
  async testAllTimeframes() {
    const p = this.provider;
    if (!p || typeof p.historyBars !== 'function') { this.toast('The all-timeframe test needs live data (Binance or MT5), not the demo market.'); return; }
    const key = this.mtfKey();
    this.mtf = { key, busy: true, rows: [], ranAt: performance.now() }; this._forceSide = true; this.renderSide();
    for (const tf of ['1m', '5m', '15m', '1h', '4h', '1d']) {
      try {
        const b = await p.historyBars(tf, 1500);
        if (this.mtfKey() !== key) return; // symbol or settings changed meanwhile
        const st = this.analyse(b, tf).sig.stats;
        this.mtf.rows.push({ tf, bars: b.length, from: b[0] && b[0].t, st });
      } catch (e) { this.mtf.rows.push({ tf, err: String(e.message || e).slice(0, 60) }); }
      this._forceSide = true; this.renderSide();
    }
    this.mtf.busy = false; this.mtf.at = Date.now(); this.mtf.ranAt = performance.now(); this.x.saveMtfCache(this.mtf);
    this._consAt = 0; this._forceSide = true; this.renderSide();
  }
  mtfKey() { return this.x.mtfKey(); }

  /* ---------- signal alerts ---------- */
  checkAlert() {
    const e = this.sig && this.sig.lastEvent, key = e ? `${this.st.symbol}|${this.st.tf}|${e.t}|${e.dir}` : 'none';
    if (!this.alertPrimed) { this.alertPrimed = true; this.lastAlertKey = key; return; } // don't alert on page load
    if (key === this.lastAlertKey) return;
    this.lastAlertKey = key;
    if (!e || e.i !== this.sig.i) return; // only a signal on the newest closed candle is "new"
    const msg = `${e.dir > 0 ? 'BUY' : 'SELL'} signal · ${this.symbolLabel()} ${this.st.tf} @ ${fmtNum(e.entry != null ? e.entry : e.price, this.priceDec)}`;
    const bo = this.x.blackout();
    if (!bo) this.x.openPaper(e);
    if (bo) { this.toast(msg + ` — paused: high-impact news (${bo.e.title}) within ${this.st.sig.newsMin} min.`); return; }
    const gd = this.x.guardHit();
    if (gd) { this.toast(msg + ` — alerts paused: ${gd}.`); return; }
    this.toast(msg);
    if (this.st.sig.alert) this.x.telegram(msg + (e.sl ? ` · stop ${fmtNum(e.sl, this.priceDec)} · target ${fmtNum(e.tp, this.priceDec)}` : ''));
    if (!this.st.sig.alert) return;
    try {
      const ac = this._ac || (this._ac = new (window.AudioContext || window.webkitAudioContext)());
      [0, 0.18].forEach((d, k) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.frequency.value = e.dir > 0 ? (k ? 990 : 660) : (k ? 440 : 660); g.gain.value = 0.08;
        o.connect(g); g.connect(ac.destination); o.start(ac.currentTime + d); o.stop(ac.currentTime + d + 0.14);
      });
    } catch (err) { /* audio unavailable */ }
    if ('Notification' in window && Notification.permission === 'granted') new Notification(this.st.brand, { body: msg, icon: 'assets/logo.svg' });
  }
  activeSubPanes() { return SUB_PANES.filter(id => this.st.ind[id].on); }

  tick() {
    const s = this.provider && this.provider.series;
    const now = performance.now();
    if (s && s.version !== this.lastCalcVersion && (!this.calc || now - this.lastCalcAt > 250)) {
      this.lastCalcVersion = s.version; this.lastCalcAt = now; this.compute(); this.dirty = true;
    }
    if (this.dirty) {
      this.dirty = false; this.chart.render();
      $('#liveBtn').classList.toggle('show', this.chart.offset > 2);
    }
    if (now - this.lastPanelAt > 500) { this.lastPanelAt = now; this.renderSide(); }
    this.x.tick(now);
  }

  /* ---------- toolbar ---------- */
  buildToolbar() {
    const src = $('#source');
    src.onchange = () => { this.st.source = src.value; this.save(); this.syncToolbar(); this.startProvider(); };
    $('#symbol').onchange = e => {
      const v = e.target.value;
      if (v === '__custom' && this.st.source === 'mt5') {
        const s = (prompt('MT5 symbol exactly as in your Market Watch (e.g. XAUUSD, XAUUSDm, GOLD, EURUSD):', this.st.mt5Symbol) || '').trim();
        if (!/^[\w.#+\-]{2,30}$/.test(s)) { this.syncToolbar(); return; }
        this.st.mt5Symbol = s;
      } else if (this.st.source === 'mt5') this.st.mt5Symbol = v;
      else if (v === '__custom') {
        const s = (prompt('Binance spot symbol (e.g. LINKUSDT, ETHBTC):', '') || '').trim().toUpperCase();
        if (!/^[A-Z0-9]{5,20}$/.test(s)) { this.syncToolbar(); return; }
        this.st.symbol = s;
      } else if (this.st.source === 'demo') this.st.demoSymbol = v; else this.st.symbol = v;
      this.save(); this.syncToolbar(); this.startProvider();
    };
    $('#tfSeg').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      this.st.tf = b.dataset.tf; this.save(); this.syncToolbar(); this.startProvider();
    };
    $('#modeSeg').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      this.st.mode = b.dataset.mode; this.save(); this.syncToolbar();
      this.chart.resetView(this.st.mode === 'footprint' ? 90 : 8);
      if (this.st.mode === 'footprint' && this.st.source === 'binance' && this.st.tf !== '1m')
        this.toast('Footprint needs tick data: on Binance only the most recent bars have it — 1m works best.');
    };
    const pre = $('#preset');
    pre.innerHTML = '<option value="">Preset…</option>' + Object.entries(PRESETS).map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`).join('');
    pre.onchange = () => { const k = pre.value; pre.value = ''; if (k) this.applyPreset(k); };
    const chips = $('#chips');
    chips.innerHTML = QUICK.map(q => `<button data-id="${q.id}">${q.label}</button>`).join('');
    chips.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      const q = QUICK.find(x => x.id === b.dataset.id);
      if (q.group) { const on = !q.group.every(id => this.st.ind[id].on); q.group.forEach(id => { this.st.ind[id].on = on; }); }
      else this.st.ind[q.id].on = !this.st.ind[q.id].on;
      this.save(); this.syncToolbar(); this.dirty = true;
    };
    $('#btnIndicators').onclick = () => this.openIndicators();
    $('#btnSettings').onclick = () => this.openSettings();
    $('#liveBtn').onclick = () => this.chart.resetView();
    $('#zoomCtl').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      const ch = this.chart, anchor = ch.plotW - ch.rightPad;
      if (b.dataset.z === 'in') ch.zoomTo(ch.spacing * 1.3, anchor);
      else if (b.dataset.z === 'out') ch.zoomTo(ch.spacing / 1.3, anchor);
      else if (b.dataset.z === 'pin' || b.dataset.z === 'pout') {
        ch.manualY = true; ch.yZoom = Math.min(20, Math.max(0.05, ch.yZoom * (b.dataset.z === 'pin' ? 1 / 1.25 : 1.25)));
      } else if (b.dataset.z === 'shift') {
        this.st.view.shift = !this.st.view.shift; this.save(); this.syncToolbar();
        this.toast(this.st.view.shift ? `Chart shift on — ${this.st.view.shiftPct}% space after the last candle (change in ⚙ Settings).` : 'Chart shift off — last candle touches the price axis.');
      } else if (b.dataset.z === 'auto') {
        this.st.view.autoScroll = !this.st.view.autoScroll; this.save(); this.syncToolbar();
        if (this.st.view.autoScroll) ch.offset = 0;
        this.toast(this.st.view.autoScroll ? 'Auto-scroll on — the chart follows new ticks (pauses 6 s while you drag).' : 'Auto-scroll off — the chart stays where you scroll it.');
      } else ch.resetView(this.st.mode === 'footprint' ? 90 : 8);
      this.dirty = true;
    };
    $('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) this.closeModal(); });
    window.addEventListener('keydown', e => { if (e.key === 'Escape') this.closeModal(); });
    this.syncToolbar();
  }
  applyPreset(k) {
    const p = PRESETS[k]; if (!p) return;
    for (const id of Object.keys(this.st.ind)) this.st.ind[id].on = p.on ? p.on.includes(id) : DEFAULTS.ind[id].on;
    this.save(); this.syncToolbar(); this.lastCalcVersion = -1; this.dirty = true;
    this.toast(`Preset: ${p.name}. The Signal tab now votes with these indicators.`);
  }
  refreshMt5Symbols() { // fill the symbol list from the MT5 Market Watch
    MT5Provider.symbols(this.st.mt5Port).then(list => {
      if (!Array.isArray(list)) return;
      this.mt5Symbols = list;
      if (this.st.source !== 'mt5') return;
      // the broker doesn't have this name (e.g. Exness uses XAUUSDm) → switch to its gold symbol
      if (list.length && !list.some(s => s.name === this.st.mt5Symbol)) {
        const pick = list.find(s => /XAU|GOLD/i.test(s.name)) || list[0];
        this.st.mt5Symbol = pick.name; this.save(); this.syncToolbar(); this.startProvider(); return;
      }
      this.syncToolbar();
    }).catch(() => {});
  }
  syncToolbar() {
    $('#source').value = this.st.source;
    const sym = $('#symbol');
    if (this.st.source === 'demo') {
      sym.innerHTML = Object.entries(DEMO_SYMBOLS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
      sym.value = this.st.demoSymbol;
    } else if (this.st.source === 'mt5') {
      const list = (this.mt5Symbols || []).map(s => [s.name, s.description ? `${s.name} — ${s.description}` : s.name]);
      if (!list.some(([k]) => k === this.st.mt5Symbol)) list.unshift([this.st.mt5Symbol, this.st.mt5Symbol]);
      sym.innerHTML = list.map(([k, v]) => `<option value="${esc(k)}">${esc(v.slice(0, 40))}</option>`).join('') + '<option value="__custom">Other MT5 symbol…</option>';
      sym.value = this.st.mt5Symbol;
    } else {
      const list = { ...BINANCE_SYMBOLS }; if (!list[this.st.symbol]) list[this.st.symbol] = this.st.symbol;
      sym.innerHTML = Object.entries(list).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('') + '<option value="__custom">Other symbol…</option>';
      sym.value = this.st.symbol;
    }
    document.querySelectorAll('#tfSeg button').forEach(b => b.classList.toggle('on', b.dataset.tf === this.st.tf));
    document.querySelectorAll('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.mode === this.st.mode));
    const zs = document.querySelector('#zoomCtl [data-z="shift"]'), za = document.querySelector('#zoomCtl [data-z="auto"]');
    if (zs) zs.classList.toggle('on', !!this.st.view.shift);
    if (za) za.classList.toggle('on', !!this.st.view.autoScroll);
    document.querySelectorAll('#chips button').forEach(b => {
      const q = QUICK.find(x => x.id === b.dataset.id);
      b.classList.toggle('on', q.group ? q.group.some(id => this.st.ind[id].on) : this.st.ind[q.id].on);
    });
  }

  /* ---------- modals ---------- */
  openModal(title, html, onInput) {
    const m = $('#modal');
    m.querySelector('.modal-title').textContent = title;
    const body = m.querySelector('.modal-body'); body.innerHTML = html;
    body.oninput = body.onchange = onInput;
    m.classList.remove('hidden');
  }
  closeModal() { $('#modal').classList.add('hidden'); }
  openIndicators() {
    const I = this.st.ind;
    const html = IND_META.map(g => `<h4>${g.group}</h4>` + g.items.map(it => `
      <div class="ind-row">
        <label class="check"><input type="checkbox" data-ind="${it.id}" ${I[it.id].on ? 'checked' : ''}><span>${it.name}</span></label>
        <div class="params">${Object.entries(it.params || {}).map(([k, lab]) => `
          <label>${lab}<input type="number" step="any" min="0" data-ind="${it.id}" data-p="${k}" value="${I[it.id][k]}"></label>`).join('')}</div>
      </div>`).join('')).join('') +
      `<div class="modal-foot"><button class="ghost" data-reset>Reset indicators</button><button data-close>Done</button></div>`;
    this.openModal('Indicators', html, e => {
      const el = e.target, id = el.dataset.ind; if (!id) return;
      if (el.dataset.p) { const v = parseFloat(el.value); if (!(v > 0)) return; I[id][el.dataset.p] = v; }
      else I[id].on = el.checked;
      this.save(); this.syncToolbar(); this.lastCalcVersion = -1; this.dirty = true;
    });
    $('#modal [data-reset]').onclick = () => {
      this.st.ind = JSON.parse(JSON.stringify(DEFAULTS.ind)); this.save(); this.syncToolbar(); this.lastCalcVersion = -1; this.openIndicators();
    };
  }
  openSettings() {
    const st = this.st;
    const opt = (list, cur) => Object.entries(list).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${v}</option>`).join('');
    const html = `
      <div class="form">
        <label>Name shown in the header<input type="text" data-k="brand" maxlength="40" value="${esc(st.brand)}"></label>
        <label>Theme<select data-k="theme">${opt({ dark: 'Dark', dim: 'Dim', light: 'Light' }, st.theme)}</select></label>
        <label>Candle colours<select data-k="palette">${opt(Object.fromEntries(Object.entries(PALETTES).map(([k, v]) => [k, v.name])), st.palette)}</select></label>
        <label>Time zone<select data-k="tz">${opt({ local: 'My local time', utc: 'UTC' }, st.tz)}</select></label>
        <label>Gold / silver price<select data-k="alignSpot">${opt({ true: 'Match spot XAUUSD (like TradingView)', false: 'Raw Binance contract price' }, String(st.alignSpot))}</select></label>
        <label>Extra offset to match my broker ($)<input type="number" step="0.01" min="-50" max="50" data-k="metalOffset" value="${st.metalOffset}"></label>
        <label>MT5 bridge port (default 8777)<input type="number" step="1" min="1024" max="65535" data-k="mt5Port" value="${st.mt5Port}"></label>
        <label>Chart shift — space after last candle (%)<input type="number" min="2" max="60" step="1" data-k="view.shiftPct" value="${st.view.shiftPct}"></label>
        <label>Imbalance ratio (footprint)<input type="number" min="1.5" max="10" step="0.5" data-k="imbRatio" value="${st.imbRatio}"></label>
        <label>Big trade = top percentile<input type="number" min="90" max="99.9" step="0.1" data-k="bigPct" value="${st.bigPct}"></label>
        <label>SMC swing length (bars each side)<input type="number" min="2" max="20" step="1" data-k="swingLen" value="${st.swingLen}"></label>
      </div>
      <h4>Telegram alerts</h4>
      <div class="form">
        <label>Bot token (from @BotFather)<input type="password" autocomplete="off" data-k="tg.token" value="${esc(st.tg.token)}" placeholder="123456:ABC…"></label>
        <label>Chat ID (from @userinfobot)<input type="text" autocomplete="off" data-k="tg.chat" value="${esc(st.tg.chat)}" placeholder="e.g. 123456789"></label>
        <label>Send signals &amp; price alerts<select data-k="tg.on">${opt({ false: 'Off', true: 'On' }, String(!!st.tg.on))}</select></label>
        <label>&nbsp;<button class="btn" type="button" data-tgtest>Send a test message</button></label>
      </div>
      <p class="hint"><b>Alerts while this site is closed:</b> the repo's GitHub Action checks gold on 4H and 1D every 15 minutes and sends new signals to the same Telegram chat. Add the secrets <code>TELEGRAM_BOT_TOKEN</code> and <code>TELEGRAM_CHAT_ID</code> in the repo's Settings → Secrets and variables → Actions. To make it use your current settings: <button class="btn" type="button" data-srvcfg>Download settings for phone alerts</button> and upload the file to the repo.</p>
      <p class="hint">The token and chat ID are kept only in this browser — never in the GitHub repo. Anyone with your token can post as your bot, so don't share it. Signal messages need "Sound + notification on a new signal" switched on in the Signal tab.</p>
      <p class="hint">Settings are saved in this browser (localStorage). To change the logo, replace <code>assets/logo.svg</code>.</p>
      <div class="modal-foot"><button class="ghost" data-resetall>Reset everything</button><button data-close>Done</button></div>`;
    this.openModal('Settings', html, e => {
      const el = e.target, k = el.dataset.k; if (!k) return;
      let v = el.value;
      if (el.type === 'number') { v = parseFloat(v); if (!isFinite(v)) return; }
      if (k === 'alignSpot' || k === 'tg.on') v = v === 'true';
      if (k.includes('.')) { const [a, z] = k.split('.'); st[a][z] = v; } else st[k] = v;
      this.save();
      if (k === 'alignSpot' || k === 'metalOffset' || k === 'mt5Port') { clearTimeout(this._restartT); this._restartT = setTimeout(() => this.startProvider(), 600); }
      if (k === 'theme' || k === 'palette' || k === 'brand') this.applyTheme();
      if (k === 'bigPct' && this.provider) this.provider.series.setBigPct(v / 100);
      this.lastCalcVersion = -1; this.dirty = true;
    });
    $('#modal [data-srvcfg]').onclick = () => this.x.downloadServerConfig();
    $('#modal [data-tgtest]').onclick = async () => {
      const r = await this.x.telegram('Test message — Telegram alerts are working ✅', true);
      this.toast(r.skipped ? 'Enter the bot token and chat ID first.' : r.ok ? (r.unverified ? 'Sent — check Telegram (the browser could not confirm delivery).' : 'Test message sent to Telegram.') : 'Telegram error: ' + (r.error || 'unknown'));
    };
    $('#modal [data-resetall]').onclick = () => {
      if (!confirm('Reset all settings and indicators to defaults?')) return;
      this.st = JSON.parse(JSON.stringify(DEFAULTS)); this.save(); this.applyTheme(); this.syncToolbar(); this.closeModal(); this.startProvider();
    };
  }
  toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(this._toastT); this._toastT = setTimeout(() => t.classList.remove('show'), 6000);
  }

  /* ---------- side panel ---------- */
  bindSide() {
    $('#sideTabs').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      this.sideTab = b.dataset.tab;
      document.querySelectorAll('#sideTabs button').forEach(x => x.classList.toggle('on', x === b));
      document.querySelectorAll('.side-body').forEach(x => x.classList.toggle('hidden', x.id !== 'side-' + this.sideTab));
      this._forceSide = true; this.renderSide();
    };
    $('#sideToggle').onclick = () => { document.body.classList.toggle('side-collapsed'); };
    this.buildSignalForm();
  }
  buildSignalForm() {
    const s = this.st.sig;
    $('#sigForm').innerHTML = `
      <button class="sig-btn" id="sigDraw">Draw this trade on the chart</button>
      <h4>Signal settings</h4>
      <div class="form sig-grid">
        <label>Agreement needed (%)<input type="number" min="10" max="100" step="5" data-s="th" value="${s.th}"></label>
        <label>Min. indicators voting<input type="number" min="1" max="20" step="1" data-s="minVotes" value="${s.minVotes}"></label>
        <label>Stop-loss (× ATR)<input type="number" min="0.2" max="10" step="0.1" data-s="sl" value="${s.sl}"></label>
        <label>Take-profit (× ATR)<input type="number" min="0.2" max="20" step="0.1" data-s="tp" value="${s.tp}"></label>
        <label title="Skip signals while ADX is below this (the market is ranging). 0 = off.">Min. ADX — skip ranging (0 = off)<input type="number" min="0" max="60" step="1" data-s="minAdx" value="${s.minAdx}"></label>
        <label title="Only BUY when the trend is up, only SELL when it is down.">Trend filter<select data-s="trend">
          <option value="htf" ${s.trend === 'htf' ? 'selected' : ''}>Higher timeframe</option>
          <option value="ema200" ${s.trend === 'ema200' ? 'selected' : ''}>EMA 200</option>
          <option value="off" ${s.trend === 'off' ? 'selected' : ''}>Off</option></select></label>
        <label title="How a trade is closed. The table under the results compares all four on the same signals.">Exit style<select data-s="exit">${Object.entries(SIGNALS.EXITS).map(([k, v]) => `<option value="${k}" ${s.exit === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label title="Pause new-signal alerts this many minutes before and after a high-impact release for your symbol. 0 = off.">News blackout (± min, 0 = off)<input type="number" min="0" max="120" step="5" data-s="newsMin" value="${s.newsMin}"></label>
        <label title="Spread + commission for one full trade (open and close), as % of price. Gold at 3,600: 0.01% ≈ $0.36.">Spread + fees per trade (% of price)<input type="number" min="0" max="1" step="0.005" data-s="cost" value="${s.cost}"></label>
      </div>
      <button class="sig-btn ghost" id="sigMtf">Test these settings on all timeframes</button>
      <button class="sig-btn ghost" id="sigMkts">Test on gold, silver &amp; BTC</button>
      <label class="check"><input type="checkbox" data-s="show" ${s.show ? 'checked' : ''}><span>Show BUY / SELL marks on the chart</span></label>
      <label class="check"><input type="checkbox" data-s="alert" ${s.alert ? 'checked' : ''}><span>Sound + notification on a new signal</span></label>
      <p class="disclaimer">Signals are rule-based votes of the indicators you switched on, shown for education. They are not financial advice and past results on the loaded history do not predict future results.</p>`;
    $('#sigForm').addEventListener('change', e => {
      const el = e.target, k = el.dataset.s; if (!k) return;
      if (el.type === 'checkbox') {
        s[k] = el.checked;
        if (k === 'alert' && el.checked && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
      } else if (el.tagName === 'SELECT') s[k] = el.value;
      else { const v = parseFloat(el.value); if (!(v >= 0) || (v === 0 && !['minAdx', 'cost', 'newsMin'].includes(k))) return; s[k] = v; }
      this.save(); this.lastCalcVersion = -1; this.dirty = true;
    });
    $('#sigMtf').onclick = () => this.testAllTimeframes();
    $('#sigMkts').onclick = () => this.x.testMarkets();
    const xb = document.createElement('div'); $('#sigForm').insertBefore(xb, $('#sigForm .disclaimer')); this.x.buildForm(xb);
    $('#sigDraw').onclick = () => {
      const p = this.sig && this.sig.plan;
      if (!p) { this.toast('No active BUY or SELL signal right now — nothing to draw.'); return; }
      const bars = this.provider.series.bars, d = this.draw, t0 = bars[this.sig.i].t, t1 = d.tOfIdx(this.sig.i + 25);
      d.setTool('cursor');
      d.add(d.newItem(p.dir > 0 ? 'long' : 'short', [{ t: t0, p: p.entry }, { t: t1, p: p.tp }, { t: t1, p: p.sl }]));
      this.dirty = true;
    };
  }
  /* ---------- one combined view of the four panels (cached ~2 s) ---------- */
  consensus() {
    const now = performance.now();
    if (this._cons && now - (this._consAt || 0) < 2000) return this._cons;
    const g = this.sig, parts = [];
    const lbl = (d, b, s, n) => d > 0 ? b : d < 0 ? s : n;
    if (g) parts.push({ name: 'Technical signal', tab: 'signal', dir: g.dir, txt: lbl(g.dir, 'BUY', 'SELL', 'WAIT'), weight: 2 });
    let rp = null; try { rp = this.ai && this.ai.report(); } catch (e) { rp = null; }
    if (rp) parts.push({ name: 'AI chart read', tab: 'ai', dir: rp.bias, txt: lbl(rp.bias, 'Bullish', 'Bearish', 'Neutral') + (rp.bias ? ` (${rp.conf >= 0.5 ? 'high' : rp.conf >= 0.33 ? 'medium' : 'low'} confidence)` : ''), weight: 1 });
    const ib = this.insightsBias();
    if (ib) parts.push({ name: 'Market overview', tab: 'insights', dir: ib.dir, txt: ib.label + ` (${ib.bull} bull · ${ib.bear} bear)`, weight: 1 });
    let ns = null; try { ns = this.news && this.news.raw ? this.news.summary() : null; } catch (e) { ns = null; }
    if (ns) { const d = ns.lean > 0.4 ? 1 : ns.lean < -0.4 ? -1 : 0; parts.push({ name: 'News / calendar', tab: 'news', dir: d, txt: lbl(d, 'Slightly bullish', 'Slightly bearish', 'Neutral') + ` · risk ${ns.risk.toLowerCase()}`, weight: 1, risk: ns.risk }); }
    const others = parts.filter(x => x.tab !== 'signal'), bull = others.filter(x => x.dir > 0).length, bear = others.filter(x => x.dir < 0).length;
    const tech = g ? g.dir : 0, newsHot = ns && (ns.risk === 'EXTREME' || ns.risk === 'HIGH');
    let verdict, dir = 0, note;
    if (tech) {
      const against = others.filter(x => x.dir === -tech).length, withIt = others.filter(x => x.dir === tech).length;
      dir = tech;
      if (!against && withIt >= 2) { verdict = (tech > 0 ? 'BUY' : 'SELL') + ' · confirmed'; note = 'The signal and the other views point the same way.'; }
      else if (against) { verdict = (tech > 0 ? 'BUY' : 'SELL') + ' · conflicting'; note = `${against} of the other views disagree — the picture is mixed, so treat this signal with extra caution.`; }
      else { verdict = (tech > 0 ? 'BUY' : 'SELL') + ' · weak support'; note = 'Only the signal points this way; the other views are neutral.'; }
    } else {
      const lean = bull >= 2 && !bear ? 1 : bear >= 2 && !bull ? -1 : 0;
      verdict = 'WAIT' + (lean ? (lean > 0 ? ' · leaning bullish' : ' · leaning bearish') : '');
      note = lean ? 'No signal yet. The other views lean one way — wait for the Signal tab to confirm.' : 'No signal, and the views don\'t agree. No trade.';
    }
    if (newsHot) note += ` News risk is ${ns.risk.toLowerCase()}: expect spikes around releases.`;
    if (this.x.blackout()) verdict += ' · news blackout';
    this._cons = { parts, verdict, dir, note, bt: this.x.bestTfLine() }; this._consAt = now;
    return this._cons;
  }
  renderConsensus() {
    const k = this.consensus(), up = this.colors.upText, dn = this.colors.downText, col = d => d > 0 ? up : d < 0 ? dn : 'var(--muted)';
    return `<div class="cons" style="--c:${col(k.dir)}">
      <div class="cons-head"><span class="muted small">Overall view</span><b>${esc(k.verdict)}</b></div>
      ${k.parts.map(x => `<button class="cons-row" data-goto="${x.tab}" title="Open the ${x.tab} tab"><span>${x.name}</span><b style="color:${col(x.dir)}">${x.dir > 0 ? '▲' : x.dir < 0 ? '▼' : '•'} ${esc(x.txt)}</b></button>`).join('')}
      <p class="small muted">${esc(k.note)}</p>${k.bt ? `<p class="small cons-bt">${esc(k.bt)}</p>` : ''}</div>`;
  }
  statsLine(st) {
    const up = this.colors.upText, dn = this.colors.downText;
    if (!st.closed) return '<i class="muted">no finished signals</i>';
    return `<b style="color:${st.netR >= 0 ? up : dn}">${st.netR >= 0 ? '+' : ''}${st.netR.toFixed(1)}R</b> <i class="muted">${st.closed} trades · ${st.winRate.toFixed(0)}% win</i>`;
  }
  renderSignal() {
    const el = $('#sigLive'), g = this.sig, dec = this.priceDec;
    if (!g) { el.innerHTML = '<p class="muted pad">Loading…</p>'; return; }
    const up = this.colors.upText, dn = this.colors.downText, col = d => d > 0 ? up : d < 0 ? dn : 'var(--muted)';
    if (!g.voters) {
      el.innerHTML = `<div class="sig-badge" style="--c:var(--muted)">NO INDICATORS</div><p class="muted">Switch on some indicators (toolbar buttons, a <b>Preset</b>, or <b>ƒx Indicators</b>). Volume, Profile, Big trades and Imbalance don't vote because they don't point a direction.</p>`;
      return;
    }
    const label = g.dir > 0 ? 'BUY' : g.dir < 0 ? 'SELL' : 'WAIT';
    const pct = isFinite(g.score) ? Math.round(Math.abs(g.score) * 100) : 0;
    const agree = g.votes.filter(v => v.v === g.dir && g.dir).length, voted = g.votes.filter(v => v.v != null).length;
    const p = g.plan, st = g.stats, e = g.lastEvent, F = g.filters;
    const ago = e ? g.i - e.i : null;
    const fmtT = t => { const q = this.chart.dateParts(t); return `${q.D} ${MONTHS[q.M]} ${pad2(q.h)}:${pad2(q.m)}`; };
    // the newest signal: active, finished (stop / target hit) or expired (votes no longer agree)
    let lastHtml = '';
    if (e) {
      const state = g.activeEvent === e ? ['active', 'var(--text)']
        : e.result === 'win' ? ['finished — hit target', up] : e.result === 'loss' ? ['finished — hit stop', dn]
        : ['expired — votes no longer agree', 'var(--muted)'];
      lastHtml = `<div class="kv ${g.activeEvent === e ? '' : 'faded'}"><span>${g.activeEvent === e ? 'Signal started' : 'Last signal'}</span><b style="color:${col(e.dir)}">${e.dir > 0 ? 'BUY' : 'SELL'}</b> @ ${fmtNum(e.price, dec)} <i class="muted">(${ago === 0 ? 'this candle' : ago + ' candles ago'})</i> <i style="color:${state[1]}">${state[0]}</i></div>`;
    }
    const trendTxt = F.trend === 'off' ? 'off' : `${F.trend === 'htf' ? (F.htfLabel || 'higher TF') : 'EMA 200'} ${F.trendDir > 0 ? '▲ up' : F.trendDir < 0 ? '▼ down' : '— not enough data'}`;
    const split = st.early && st.late ? `
        <div class="kv"><span>Earlier 70%</span>${this.statsLine(st.early)}</div>
        <div class="kv"><span>Latest 30%</span>${this.statsLine(st.late)}</div>
        <p class="muted small">If only one period is positive, the edge is probably luck or a market phase, not a rule that works.</p>` : '';
    const span = (() => { const b = this.provider.series.bars; if (b.length < 2) return ''; const h = (b[b.length - 1].t - b[0].t) / 36e5; return h < 48 ? h.toFixed(0) + ' hours' : (h / 24).toFixed(1) + ' days'; })();
    el.innerHTML = `
      ${this.x.blackoutHtml()}${this.x.guardHtml()}
      ${this.renderConsensus()}${this.day.signalHtml()}
      <div class="sig-badge" style="--c:${col(g.dir)}">${label}</div>
      <div class="kv"><span>Strength</span><b style="color:${col(g.dir)}">${isFinite(g.score) ? (g.score >= 0 ? '+' : '−') + pct + '%' : '—'}</b> <i class="muted">(needs ±${Math.round(g.th * 100)}%)</i></div>
      <div class="meter sig-meter"><div class="mid"></div><div class="meter-fill" style="left:${g.score >= 0 ? 50 : 50 - pct / 2}%;width:${pct / 2}%;background:${col(g.dir)}"></div></div>
      <div class="kv"><span>Indicators</span>${g.dir ? `${agree} of ${voted} agree` : `${voted} voting, no clear majority`}</div>
      ${g.blocked ? `<div class="kv"><span>Filtered out</span><span>votes say <b style="color:${col(g.rawDir)}">${g.rawDir > 0 ? 'BUY' : 'SELL'}</b> but ${esc(g.blocked)}</span></div>` : ''}
      <div class="kv"><span>Candle</span>last closed · ${fmtT(g.t)}</div>
      <div class="kv"><span>Forming candle</span><span style="color:${col(g.formingDir)}">${g.formingDir > 0 ? 'leaning BUY' : g.formingDir < 0 ? 'leaning SELL' : 'no signal yet'}</span></div>
      ${lastHtml}
      ${p ? `<h4>Suggested levels (ATR-based)</h4>
        <div class="kv"><span>Entry</span>${fmtNum(p.entry, dec)} <i class="muted">(${p.since != null ? 'filled at the open after the signal' : 'open of the current candle'})</i></div>
        <div class="kv"><span>Stop-loss</span><b style="color:${dn}">${fmtNum(p.sl, dec)}</b> <i class="muted">(${this.st.sig.sl} × ATR = ${fmtNum(Math.abs(p.entry - p.sl), dec)})</i></div>
        <div class="kv"><span>Take-profit</span><b style="color:${up}">${fmtNum(p.tp, dec)}</b> <i class="muted">(${this.st.sig.tp} × ATR)</i></div>
        <div class="kv"><span>Risk : reward</span>1 : ${p.rr.toFixed(2)}</div>` : ''}
      ${this.x.riskHtml(p)}
      <h4>Filters</h4>
      <div class="kv"><span>Ranging filter</span>${F.minAdx ? `ADX ${isFinite(F.adx) ? F.adx.toFixed(0) : '—'} ${F.adx >= F.minAdx ? '≥' : '<'} ${F.minAdx} → <b style="color:${F.adx >= F.minAdx ? up : dn}">${F.adx >= F.minAdx ? 'trending, allowed' : 'ranging, blocked'}</b>` : 'off'}</div>
      <div class="kv"><span>Trend filter</span>${trendTxt}</div>
      <h4>Indicator votes</h4>
      ${g.votes.map(v => `<div class="kv"><span>${esc(v.name)}</span><span class="${v.v == null ? 'muted' : ''}"><b style="color:${col(v.v)}">${v.v > 0 ? '▲' : v.v < 0 ? '▼' : '•'}</b> ${esc(v.txt)}</span></div>`).join('')}
      <h4>How these signals did on loaded history</h4>
      ${st.total ? `
        <div class="kv"><span>Signals</span>${st.total} <i class="muted">(${st.closed} finished, ${st.open} still open)</i></div>
        <div class="kv"><span>Win rate</span><b style="color:${(isFinite(st.breakEven) ? st.winRate >= st.breakEven : st.netR >= 0) ? up : dn}">${isFinite(st.winRate) ? st.winRate.toFixed(0) + '%' : '—'}</b> <i class="muted">${isFinite(st.breakEven) ? `(break-even ${st.breakEven.toFixed(0)}% incl. costs)` : `(${SIGNALS.EXITS[st.mode]})`}</i></div>
        <div class="kv"><span>Result</span><b style="color:${st.netR >= 0 ? up : dn}">${st.netR >= 0 ? '+' : ''}${st.netR.toFixed(1)}R</b> <i class="muted">(${st.wins} wins · ${st.losses} losses, avg ${isFinite(st.avgR) ? st.avgR.toFixed(2) : '—'}R)</i></div>
        <div class="kv"><span>Costs</span>${F.costPct}% per trade ≈ ${isFinite(st.avgCostR) ? st.avgCostR.toFixed(2) : '—'}R each</div>
        <div class="kv"><span>Profit factor</span>${isFinite(st.pf) ? st.pf.toFixed(2) : '—'} <i class="muted">(above 1 = made money)</i></div>
        <div class="kv"><span>Worst drawdown</span>${st.maxDD.toFixed(1)}R <i class="muted">· longest losing run ${st.maxStreak}</i></div>
        <canvas class="eq" id="eqCurve"></canvas>
        ${this.x.exitsHtml(st)}
        ${this.x.streakHtml(g.events)}
        ${split}
        <p class="muted small">Tested on the ${this.provider.series.bars.length} candles loaded (about ${span}), entering at the next candle's open, with the stop, target, exit style, filters and costs above. Still a small sample — use the all-timeframe test below for a wider check.</p>
        <div class="sig-hist">${g.events.slice(-8).reverse().map(x => `<div class="kv"><span>${fmtT(x.t)}</span><b style="color:${col(x.dir)}">${x.dir > 0 ? 'BUY' : 'SELL'}</b> ${fmtNum(x.price, dec)} <i class="${x.result === 'win' ? 'up' : x.result === 'loss' ? 'dn' : 'muted'}">${x.exitType || x.result}${isFinite(x.R) ? ` ${x.R >= 0 ? '+' : ''}${x.R.toFixed(2)}R` : ''}</i>${this.x.nearNews(x.t) ? ' <i class="newstag" title="Within the news blackout window of a high-impact release">news</i>' : ''}</div>`).join('')}</div>`
        : '<p class="muted">No signals on the loaded history with these settings. Try lowering "Agreement needed" or "Min. ADX".</p>'}
      ${this.renderMtf()}${this.x.marketsHtml()}`;
    this.x.drawEquity(el.querySelector('#eqCurve'), g.events, st.cutT);
    el.querySelectorAll('[data-goto]').forEach(b => { b.onclick = () => { const t = document.querySelector(`#sideTabs [data-tab="${b.dataset.goto}"]`); if (t) t.click(); }; });
  }
  renderMtf() {
    const m = this.mtf; if (!m) return '';
    if (m.key !== this.mtfKey()) return '<p class="muted small">Settings changed since the all-timeframe test — run it again.</p>';
    const up = this.colors.upText, dn = this.colors.downText;
    const rows = m.rows.map(r => r.err ? `<tr><td>${r.tf}</td><td colspan="4" class="muted">${esc(r.err)}</td></tr>` : `<tr><td>${r.tf.toUpperCase()}</td><td>${r.st.closed}</td><td>${isFinite(r.st.winRate) ? r.st.winRate.toFixed(0) + '%' : '—'}</td><td>${isFinite(r.st.breakEven) ? r.st.breakEven.toFixed(0) + '%' : '—'}</td><td style="color:${r.st.netR >= 0 ? up : dn};font-weight:700">${r.st.closed ? (r.st.netR >= 0 ? '+' : '') + r.st.netR.toFixed(1) + 'R' : '—'}</td></tr>`).join('');
    return `<h4>All timeframes (1500 candles each)</h4>
      <table class="mtf"><thead><tr><th>TF</th><th>Trades</th><th>Win</th><th>Need</th><th>Net</th></tr></thead><tbody>${rows}</tbody></table>
      ${m.busy ? '<p class="muted small">Testing…</p>' : '<p class="muted small">Same indicators, filters, stop / target and costs on each timeframe. "Need" = break-even win rate.</p>'}`;
  }
  renderSide() {
    if (this.sideTab === 'signal') this.renderSignal();
    else if (this.sideTab === 'insights') this.renderInsights();
    else if (this.sideTab === 'news') { const now = performance.now(); const full = this._forceSide || !this._newsAt || now - this._newsAt > 15000; if (full) this._newsAt = now; this.day.renderNews($('#side-news'), full); }
    else if (this.sideTab === 'demo') this.day.demo.render();
    else if (this.sideTab === 'ai') { const now = performance.now(); if (this._forceSide || !this._aiAt || now - this._aiAt > 5000) { this._aiAt = now; this.ai.render($('#side-ai')); } }
    else if (this.sideTab === 'tape') this.renderTape();
    else if (this.sideTab === 'journal' && this._forceSide) this.x.renderJournal($('#side-journal'));
    this._forceSide = false;
  }
  renderTape() {
    const s = this.provider && this.provider.series, el = $('#side-tape');
    if (!s) return;
    const dec = this.priceDec, rows = s.tape.slice(-80).reverse();
    const fmtT = t => { const p = this.chart.dateParts(t); return `${pad2(p.h)}:${pad2(p.m)}:${pad2(p.s)}`; };
    el.innerHTML = `<div class="tape-head"><span>Time</span><span>Price</span><span>Size</span></div>` +
      (rows.length ? rows.map(r => `<div class="tape-row ${r.isBuy ? 'buy' : 'sell'} ${r.big ? 'big' : ''}"><span>${fmtT(r.t)}</span><span>${fmtNum(r.price, dec)}</span><span>${fmtVol(r.qty)}${r.big ? ' ●' : ''}</span></div>`).join('')
        : '<p class="muted pad">Waiting for trades…</p>') +
      `<p class="muted pad small">● = big trade (top ${100 - this.st.bigPct < 1 ? (100 - this.st.bigPct).toFixed(1) : (100 - this.st.bigPct).toFixed(0)}% by size, threshold ${fmtVol(s.bigThr)}).</p>`;
  }
  // the "Market overview" bias from the Insights tab, as data (used by the Overall view card)
  insightsBias() {
    const s = this.provider && this.provider.series, c = this.calc, smc = this.smc;
    if (!s || !s.bars.length || !c) return null;
    const b = s.bars, n = b.length - 1, last = b[n], d = [];
    const e1 = c.ema1[n], e2 = c.ema2[n], fin = isFinite;
    if (fin(e1) && fin(e2)) d.push(e1 > e2 ? 1 : -1);
    if (fin(c.ema200[n])) d.push(last.c > c.ema200[n] ? 1 : -1);
    if (fin(c.vwap.vwap[n])) d.push(last.c > c.vwap.vwap[n] ? 1 : -1);
    if (fin(c.supertrend.dir[n])) d.push(c.supertrend.dir[n]);
    if (fin(c.macd.hist[n])) d.push(c.macd.hist[n] > 0 ? 1 : -1);
    const r = c.rsi[n]; if (fin(r)) d.push(r > 70 ? -1 : r < 30 ? 1 : r > 50 ? 1 : -1);
    const sk = c.stoch.k[n]; if (fin(sk)) d.push(sk > 80 ? -1 : sk < 20 ? 1 : 0);
    if (fin(c.ichimoku.spanA[n]) && fin(c.ichimoku.spanB[n])) { const top = Math.max(c.ichimoku.spanA[n], c.ichimoku.spanB[n]), bot = Math.min(c.ichimoku.spanA[n], c.ichimoku.spanB[n]); d.push(last.c > top ? 1 : last.c < bot ? -1 : 0); }
    if (fin(c.psar.dir[n])) d.push(c.psar.dir[n]);
    const cs = n > 10 ? c.cvd[n] - c.cvd[n - 10] : 0; d.push(cs > 0 ? 1 : cs < 0 ? -1 : 0);
    if (smc && smc.trend) d.push(smc.trend);
    const score = d.reduce((a, x) => a + x, 0), total = d.length || 1;
    const dir = score > total * 0.25 ? 1 : score < -total * 0.25 ? -1 : 0;
    return { dir, label: dir > 0 ? 'Bullish lean' : dir < 0 ? 'Bearish lean' : 'Mixed / neutral', bull: d.filter(x => x > 0).length, bear: d.filter(x => x < 0).length };
  }
  priceSourceNote() {
    const p = this.provider;
    if (this.st.source === 'binance' && p && SPOT_REF[p.symbol]) {
      if (!p.align) return 'Raw Binance perpetual-contract price — not spot. Switch in ⚙ Settings → Gold / silver price.';
      if (p.spotOffset == null) return 'Binance perpetual-contract price. Spot alignment is unavailable right now, so this can differ from spot XAUUSD.';
      return `Binance ${p.symbol} perpetual contract, shifted ${p.spotOffset >= 0 ? '+' : '−'}${Math.abs(p.spotOffset).toFixed(2)} to match spot ${p.symbol.replace('USDT', 'USD')}${p.manualOffset ? `, plus your ${p.manualOffset >= 0 ? '+' : '−'}${Math.abs(p.manualOffset)} broker adjustment` : ''}.`;
    }
    if (this.st.source === 'mt5') return 'Your broker\'s MT5 prices (Bid).';
    if (this.st.source === 'demo') return 'Simulated demo market — not real prices.';
    return 'Binance live price.';
  }
  renderInsights() {
    const el = $('#side-insights'), s = this.provider && this.provider.series, c = this.calc, smc = this.smc;
    if (!s || !s.bars.length || !c) { el.innerHTML = '<p class="muted pad">Loading…</p>'; return; }
    const b = s.bars, n = b.length - 1, last = b[n], dec = this.priceDec;
    const up = this.colors.upText, dn = this.colors.downText;
    const tag = (txt, dir) => `<b style="color:${dir > 0 ? up : dir < 0 ? dn : 'var(--muted)'}">${txt}</b>`;
    const first = b[0], chg = (last.c - first.c) / first.c * 100;
    const signals = [];
    const add = (name, dir, txt) => signals.push({ name, dir, txt });

    // trend
    const e1 = c.ema1[n], e2 = c.ema2[n];
    if (isFinite(e1) && isFinite(e2)) add(`EMA ${this.st.ind.ema1.len}/${this.st.ind.ema2.len}`, e1 > e2 ? 1 : -1, e1 > e2 ? 'fast above slow' : 'fast below slow');
    if (isFinite(c.ema200[n])) add('EMA 200', last.c > c.ema200[n] ? 1 : -1, last.c > c.ema200[n] ? 'price above' : 'price below');
    if (isFinite(c.vwap.vwap[n])) add('VWAP', last.c > c.vwap.vwap[n] ? 1 : -1, last.c > c.vwap.vwap[n] ? 'price above' : 'price below');
    if (isFinite(c.supertrend.dir[n])) add('SuperTrend', c.supertrend.dir[n], c.supertrend.dir[n] === 1 ? 'up-trend' : 'down-trend');
    if (isFinite(c.macd.hist[n])) add('MACD', c.macd.hist[n] > 0 ? 1 : -1, c.macd.hist[n] > 0 ? 'above signal' : 'below signal');
    const r = c.rsi[n];
    if (isFinite(r)) add('RSI', r > 70 ? -1 : r < 30 ? 1 : r > 50 ? 1 : -1, `${r.toFixed(1)} ${r > 70 ? '— overbought' : r < 30 ? '— oversold' : r > 50 ? '— bullish side' : '— bearish side'}`);
    const sk = c.stoch.k[n];
    if (isFinite(sk)) add('Stochastic', sk > 80 ? -1 : sk < 20 ? 1 : 0, `${sk.toFixed(1)} ${sk > 80 ? '— overbought' : sk < 20 ? '— oversold' : ''}`);
    if (isFinite(c.ichimoku.spanA[n]) && isFinite(c.ichimoku.spanB[n])) {
      const top = Math.max(c.ichimoku.spanA[n], c.ichimoku.spanB[n]), bot = Math.min(c.ichimoku.spanA[n], c.ichimoku.spanB[n]);
      add('Ichimoku', last.c > top ? 1 : last.c < bot ? -1 : 0, last.c > top ? 'above cloud' : last.c < bot ? 'below cloud' : 'inside cloud');
    }
    if (isFinite(c.psar.dir[n])) add('Parabolic SAR', c.psar.dir[n], c.psar.dir[n] === 1 ? 'dots below price' : 'dots above price');
    // order flow
    let cvdSlope = 0; if (n > 10) cvdSlope = c.cvd[n] - c.cvd[n - 10];
    add('CVD (10 bars)', cvdSlope > 0 ? 1 : cvdSlope < 0 ? -1 : 0, cvdSlope > 0 ? 'buyers pushing' : 'sellers pushing');
    if (smc && smc.trend) add('Market structure', smc.trend, smc.trend === 1 ? 'bullish' : 'bearish');

    const score = signals.reduce((a, x) => a + x.dir, 0), total = signals.length || 1;
    const pct = Math.round((score / total + 1) * 50);
    const bias = score > total * 0.25 ? ['Bullish lean', 1] : score < -total * 0.25 ? ['Bearish lean', -1] : ['Mixed / neutral', 0];

    const adx = c.adx.adx[n], bbw = c.bb.up[n] - c.bb.lo[n];
    let smcHtml = '<p class="muted">Not enough bars for structure yet.</p>';
    if (smc) {
      const ev = smc.lastEvent;
      const openOB = smc.obs.filter(o => !o.mitigated), openFVG = smc.fvgs.filter(g => !g.filled);
      const near = (list, dir) => {
        const l = list.filter(z => z.dir === dir).sort((a, z) => Math.abs((a.top + a.bot) / 2 - last.c) - Math.abs((z.top + z.bot) / 2 - last.c))[0];
        return l ? `${fmtNum(l.bot, dec)} – ${fmtNum(l.top, dec)}` : '—';
      };
      let pd = '—';
      if (smc.range) { const { hi, lo, eq } = smc.range; const pos = (last.c - lo) / (hi - lo) * 100; pd = `${last.c > eq ? tag('Premium', -1) : tag('Discount', 1)} (${pos.toFixed(0)}% of range)`; }
      smcHtml = `
        <div class="kv"><span>Trend</span>${smc.trend === 1 ? tag('▲ Bullish', 1) : smc.trend === -1 ? tag('▼ Bearish', -1) : tag('—', 0)}</div>
        <div class="kv"><span>Last event</span>${ev ? `${tag(ev.type + (ev.dir === 1 ? ' ▲' : ' ▼'), ev.dir)} @ ${fmtNum(ev.price, dec)} <i class="muted">(${n - ev.i1} bars ago)</i>` : '—'}</div>
        <div class="kv"><span>Position</span>${pd}</div>
        <div class="kv"><span>Nearest bull OB</span>${near(openOB, 1)}</div>
        <div class="kv"><span>Nearest bear OB</span>${near(openOB, -1)}</div>
        <div class="kv"><span>Nearest bull FVG</span>${near(openFVG, 1)}</div>
        <div class="kv"><span>Nearest bear FVG</span>${near(openFVG, -1)}</div>`;
    }
    const ps = this.chart.profileStats, dlt = (last.buy || 0) - (last.sell || 0);
    let imbB = 0, imbS = 0;
    if (last.fp && last.fp.size) {
      const keys = [...last.fp.keys()].sort((a, z) => a - z), ratio = this.st.imbRatio;
      for (let i = 0; i < keys.length; i++) {
        const r0 = last.fp.get(keys[i]), below = last.fp.get(keys[i] - 1), above = last.fp.get(keys[i] + 1);
        if (below && r0.ask >= ratio * Math.max(below.bid, 1e-9) && r0.ask > 0) imbB++;
        if (above && r0.bid >= ratio * Math.max(above.ask, 1e-9) && r0.bid > 0) imbS++;
      }
    }

    el.innerHTML = `
      <div class="price-box">
        <div class="muted small">${esc(this.symbolLabel())} · ${this.st.tf}</div>
        <div class="big-price" style="color:${last.c >= last.o ? up : dn}">${fmtNum(last.c, dec)}</div>
        <div class="small">${tag((chg >= 0 ? '+' : '') + chg.toFixed(2) + '%', chg >= 0 ? 1 : -1)} <span class="muted">over loaded range (${b.length} bars)</span></div>
        <div class="small muted">${esc(this.priceSourceNote())}</div>
      </div>
      <h4>Market overview (all indicators)</h4>
      <p class="muted small">Your trading signal from the indicators you switched on is in the <b>Signal</b> tab.</p>
      <div class="meter"><div class="meter-fill" style="width:${pct}%;background:${bias[1] > 0 ? up : bias[1] < 0 ? dn : 'var(--muted)'}"></div></div>
      <div class="kv"><span>Overall</span>${tag(bias[0], bias[1])} <i class="muted">(${signals.filter(x => x.dir > 0).length} bull · ${signals.filter(x => x.dir < 0).length} bear)</i></div>
      ${signals.map(x => `<div class="kv"><span>${x.name}</span>${tag(x.dir > 0 ? '▲' : x.dir < 0 ? '▼' : '•', x.dir)} <span>${x.txt}</span></div>`).join('')}
      <h4>Volatility & strength</h4>
      <div class="kv"><span>ATR ${this.st.ind.atr.len}</span>${fmtNum(c.atr[n], dec)}</div>
      <div class="kv"><span>ADX</span>${isFinite(adx) ? adx.toFixed(1) + (adx > 25 ? ' — trending' : ' — ranging') : '—'}</div>
      <div class="kv"><span>BB width</span>${isFinite(bbw) ? fmtNum(bbw, dec) : '—'}</div>
      <h4>Market structure (SMC)</h4>${smcHtml}
      <h4>Order flow</h4>
      <div class="kv"><span>Last bar delta</span>${tag((dlt >= 0 ? '+' : '') + fmtVol(dlt), dlt >= 0 ? 1 : -1)}</div>
      <div class="kv"><span>CVD (10 bars)</span>${tag((cvdSlope >= 0 ? '+' : '') + fmtVol(cvdSlope), cvdSlope >= 0 ? 1 : -1)}</div>
      <div class="kv"><span>Imbalances (last bar)</span>${last.fp ? `Buy ${tag(imbB, 1)} / Sell ${tag(imbS, -1)}` : '<i class="muted">no tick data</i>'}</div>
      ${ps ? `<div class="kv"><span>Profile POC</span>${fmtNum(ps.poc, dec)}</div><div class="kv"><span>Value area</span>${fmtNum(ps.val, dec)} – ${fmtNum(ps.vah, dec)}</div>` : ''}
      <div class="kv"><span>Big trades seen</span>${s.bigTrades.length} <i class="muted">(≥ ${fmtVol(s.bigThr)})</i></div>
      <p class="disclaimer">Educational tool. The summary counts indicator states — it is not a trade signal or financial advice.</p>`;
  }
}

window.addEventListener('DOMContentLoaded', () => { window.app = new App(); });
