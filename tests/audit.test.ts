// The architecture audit of 2026-12-01: every speed-up must give exactly the same results as before, and the owner's
// ceilings (20 players working, 30 in the guild) must hold.
import "./tmpdata";
import { test, expect, describe } from "bun:test";
import { buildCtx, I, STRATEGIES } from "../src/core/strategies";
import { pickShortlist, type PickMemo } from "../src/core/select";
import { runBacktest } from "../src/core/backtest";
import { breed } from "../src/bot/guild";
import { synthBars } from "../scripts/make-fixtures";
import { step, newState } from "../src/bot/bot";
import { MAX_PLAYERS_CEILING, MAX_GUILD_CEILING, DEFAULT_COMPETITION, settings } from "../src/config";

describe("speed-ups give the same results", () => {
  test("one indicator context per bars array: same values, rebuilt when the array changes", () => {
    const bars = synthBars(3, 600, "2026-06-01", false);
    const a = buildCtx(bars); expect(buildCtx(bars)).toBe(a);
    const fresh = buildCtx([...bars]); expect(I.ema(a, 20)).toEqual(I.ema(fresh, 20)); expect(I.atr(a, 14)).toEqual(I.atr(fresh, 14));
    bars.push({ ...bars.at(-1)!, d: "2099-01-01", c: bars.at(-1)!.c * 1.01 }); const b = buildCtx(bars);
    expect(b).not.toBe(a); expect(b.n).toBe(601);
  });
  test("a backtest is the same whether its indicators were shared or not", () => {
    const bars = synthBars(11, 900, "2026-06-01", false); const opt = { costBps: 10, maxLosingBars: 10 };
    for (const s of STRATEGIES.slice(0, 8)) { const shared = runBacktest(bars, s, opt); const alone = runBacktest(bars.map(b => ({ ...b })), s, opt); expect(shared.metrics).toEqual(alone.metrics); expect(shared.trades.length).toBe(alone.trades.length); }
  });
  test("short lists picked with the shared backtest memo are identical, for every side", () => {
    const markets = [1, 2, 3].map(k => ({ key: `S${k}@1h`, bars: synthBars(20 + k, 1200, "2026-06-01", false), opt: { costBps: 8, maxLosingBars: 10 } }));
    const gate = { minTrades: 5, minProfitFactor: 1.05 }; const o = { testShare: 0.3, maxStrategies: 4, now: 0 };
    const memo: PickMemo = new Map();
    for (const side of [undefined, "long", "short"] as const) {
      const plain = pickShortlist(markets, gate, { ...o, side }); const fast = pickShortlist(markets, gate, { ...o, side, memo });
      expect(fast).toEqual(plain);
    }
    expect(memo.size).toBeGreaterThan(0);
  });
});

describe("the owner's ceilings (2026-12-01)", () => {
  test("20 players and 30 in the guild at most, by default and as hard ceilings", () => {
    expect(MAX_PLAYERS_CEILING).toBe(20); expect(MAX_GUILD_CEILING).toBe(30);
    expect(DEFAULT_COMPETITION.maxPlayers).toBe(20); expect(DEFAULT_COMPETITION.maxGuild).toBe(30);
  });
  test("a generation never lists more candidates than the cap, and keeps the ones the owner ordered", () => {
    const sl = { pickedAt: "2026-11-23T00:00", testShare: 0.3, maxStrategies: 6, charts: 1, chosen: [], candidates: [] };
    const input = (gen: number, max: number, keep: string[] = [], prev: ReturnType<typeof breed> | null = null) => ({ gen, at: `2026-11-${10 + gen}T08:00`, shortlists: { crypto: [sl], market: [sl] }, markets: ["BTC", "ETH", "SOL"],
      builderTryout: (b: { kind: string; sym: string }) => ({ fitness: b.sym.length, trades: 1, avgPct: 0, pf: 0, charts: 1 }), usedNames: [], prev, keep, max });
    const one = breed(input(1, 30)); expect(one.candidates.length).toBeLessThanOrEqual(30);
    const keepId = one.candidates.at(-1)!.id; const small = breed(input(2, 5, [keepId], one));
    expect(small.candidates.length).toBe(5); expect(small.candidates.some(c => c.id === keepId)).toBe(true);
  });
});

describe("safety found by the audit", () => {
  test("a run on a temporary data folder never syncs with the real bots on GitHub", () => {
    expect(process.env.TD_DATA_DIR).toBeTruthy(); expect(settings().remote).toBeNull();
  });
});

describe("bugs found by the banking audit", () => {
  test("a weekend moment that arrives late never closes a position opened after it", () => {
    // Hourly crypto bars through Sunday 29 Nov 2026 (weekend pause) and Monday 30 Nov.
    const mk = (n: number, start: string) => { const t0 = Date.parse(start + ":00Z"); return synthBars(5, n, "2026-12-01", false).map((b, i) => ({ ...b, d: new Date(t0 + i * 3600e3).toISOString().slice(0, 16) })); };
    const a = mk(400, "2026-11-14T00:00"); const sunday = a.findIndex(b => b.d === "2026-11-29T11:00");
    const s = { ...newState(250, "2026-11-01T00:00"), weekends: true };
    // The bot already lived through Monday 01:00 and holds a short on BBB opened then.
    s.clockMs = Date.parse("2026-11-30T02:00:00Z");
    s.positions["BBB@1h"] = { side: "short", qty: 1, qty0: 1, entry: 100, entryDate: "2026-11-30T01:00", stop: 120, strategyId: "rsi2_dip_short", held: 1 } as never;
    s.last["AAA@1h"] = a[sunday - 1].d; s.last["BBB@1h"] = "2026-11-30T01:00";
    // Chart AAA's Sunday bars arrive only now (late): they are inside the weekend pause.
    step(s, { "AAA@1h": { cls: "crypto", tf: "1h", complete: a.slice(0, sunday + 2), partial: null, clock: "utc" } as never }, {}, settings(), { now: Date.parse("2026-11-30T03:00:00Z") });
    expect(s.positions["BBB@1h"]).toBeTruthy(); expect(s.trades.some(t => t.reason === "weekend")).toBe(false);
  });
});

describe("scalping and fast exits for everyone (owner, 2026-12-01)", () => {
  const fiveMin = (closes: number[]) => { const t0 = Date.parse("2026-12-01T00:00:00Z"); return closes.map((c, i) => ({ d: new Date(t0 + i * 300e3).toISOString().slice(0, 16), o: closes[Math.max(0, i - 1)], h: Math.max(c, closes[Math.max(0, i - 1)]) * 1.001, l: Math.min(c, closes[Math.max(0, i - 1)]) * 0.999, c, v: 1 })); };
  const holder = () => { const s = newState(250, "2026-11-25T00:00");
    s.positions["AAA@1h"] = { side: "long", qty: 1, qty0: 1, entry: 100, entryDate: "2026-11-30T20:00", stop: 96, strategyId: "rsi2_dip", held: 3, legs: { risk: 2, left: 3, hits: 0, stop: 96, best: 100 } } as never;
    s.accountant = undefined as never; return s; };
  test("a trade 1R in profit closes at the next 5-minute open when the 5-minute chart turns", () => {
    const up = Array.from({ length: 300 }, (_, i) => 100 + i * 0.03); const closes = [...up, up.at(-1)! - 1.5, up.at(-1)! - 1.6, up.at(-1)! - 1.7];
    const bars = fiveMin(closes); const s = holder();
    s.last["AAA@5m"] = bars[298].d;
    step(s, { "AAA@5m": { cls: "crypto", tf: "5m", complete: bars, partial: null, clock: "utc" } as never }, {}, settings(), { fastExit: true, now: Date.parse(bars.at(-1)!.d + ":00Z") + 600e3 });
    expect(s.positions["AAA@1h"]).toBeUndefined(); const t = s.trades.at(-1)!; expect(t.reason).toBe("fast-exit"); expect(t.exitDate).toBe(bars[301].d); expect(t.pnl).toBeGreaterThan(0);
  });
  test("no fast exit while the trade is less than 1R in profit", () => {
    const flat = Array.from({ length: 300 }, (_, i) => 100 + i * 0.003); const closes = [...flat, flat.at(-1)! - 0.5, flat.at(-1)! - 0.6];
    const bars = fiveMin(closes); const s = holder(); s.last["AAA@5m"] = bars[298].d;
    step(s, { "AAA@5m": { cls: "crypto", tf: "5m", complete: bars, partial: null, clock: "utc" } as never }, {}, settings(), { fastExit: true, now: Date.parse(bars.at(-1)!.d + ":00Z") + 600e3 });
    expect(s.positions["AAA@1h"]).toBeTruthy();
  });
});

describe("free trading day (owner, 2026-12-01)", () => {
  test("it lasts until the owner's time and not a minute more", async () => {
    const { freeTrading } = await import("../src/pipeline");
    const st = { ...settings(), competition: { ...settings().competition, freeTradingUntil: "2026-12-01T23:00:00Z" } };
    expect(freeTrading(st, Date.parse("2026-12-01T10:00:00Z"))).toBe("2026-12-01T23:00:00Z");
    expect(freeTrading(st, Date.parse("2026-12-01T23:00:00Z"))).toBeNull();
    expect(freeTrading({ ...st, competition: { ...st.competition, freeTradingUntil: null } }, 0)).toBeNull();
  });
});

describe("compete mode (owner, 2026-12-01: \"they should be competing, not waiting for the best set up\")", () => {
  test("busy charts first, every passing strategy on a chart, and the twin's rate is the chart's combined rate", async () => {
    const { busyOrder } = await import("../src/core/select");
    const pair = (key: string, id: string, rate: number, avg: number) => ({ key, id, name: id, testTrades: 10, testPF: 1.5, testAvgPct: avg, score: 1, rate });
    const out = busyOrder([pair("A@4h", "s1", 0.01, 3), pair("B@15m", "s2", 0.01, 0.6), pair("B@15m", "s3", 0.01, 0.4)]);
    expect(out[0].key).toBe("B@15m"); // 0.96 trades a day x ~0.5% beats 0.06 a day x 3%
    expect(out[0].ids).toEqual(["s2", "s3"]); expect(out[0].rate).toBeCloseTo(0.02); expect(out.find(p => p.key === "A@4h")!.ids).toEqual(["s1"]);
  });
});

describe("15-minute bars from Binance for Lighter-only crypto (owner, 2026-12-01)", () => {
  test("names map to Binance pairs; 1000x coins are scaled", async () => {
    const { binancePairOf, parseBinanceIntraday } = await import("../src/data/prices");
    expect(binancePairOf("ENA")).toEqual({ pair: "ENAUSDT", scale: 1 }); expect(binancePairOf("1000PEPE")).toEqual({ pair: "PEPEUSDT", scale: 1000 });
    const [b] = parseBinanceIntraday([[Date.parse("2026-12-01T10:15:00Z"), "0.00001", "0.000012", "0.000009", "0.000011", "5000000"]], 1000);
    expect(b.d).toBe("2026-12-01T10:15"); expect(b.c).toBeCloseTo(0.011); expect(b.v).toBe(5000);
  });
  test("downloads 60 days in pages, keeps only finished bars, and remembers coins Binance does not list", async () => {
    const { fetchBinance15, loadLighterOnly } = await import("../src/data/prices");
    const real = globalThis.fetch; const now = Date.parse("2026-12-01T10:07:00Z"); let calls = 0;
    globalThis.fetch = (async (url: string) => { calls++; const u = new URL(url); if (u.searchParams.get("symbol") === "NOPEUSDT") return new Response("{}", { status: 400 });
      const start = +u.searchParams.get("startTime")!; const rows = []; for (let t = start, i = 0; i < 1000 && t <= now; t += 900e3, i++) rows.push([t, "1", "1.1", "0.9", "1.05", "10"]);
      return new Response(JSON.stringify(rows), { status: 200 }); }) as typeof fetch;
    try {
      const ok = await fetchBinance15({ symbol: "ENA", yahoo: "", class: "crypto" } as never, now, false);
      expect(ok.ok).toBe(true); expect(ok.lastBar).toBe("2026-12-01T09:45"); expect(ok.bars).toBeGreaterThan(5700); expect(calls).toBeGreaterThanOrEqual(6);
      expect(loadLighterOnly("ENA", "15m")!.bars.length).toBe(ok.bars); expect(loadLighterOnly("ENA", "30m")!.bars.length).toBeGreaterThan(2800);
      const no = await fetchBinance15({ symbol: "NOPE", yahoo: "", class: "crypto" } as never, now, false); expect(no.skipped).toBe("not listed on Binance");
      const before = calls; const again = await fetchBinance15({ symbol: "NOPE", yahoo: "", class: "crypto" } as never, now + 3600e3, false); expect(again.skipped).toBe("not listed on Binance"); expect(calls).toBe(before);
    } finally { globalThis.fetch = real; }
  });
});
