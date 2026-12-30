// The base system (owner, 2026-12-30): sized by the risk to the stop, one basket with its own limits, exits as tested.
import { test, expect, describe } from "bun:test";
import { step, newState, exposureOf, twinId, twinStrategy, type BotOpts, type MarketView } from "../src/bot/bot";
import { settings } from "../src/config";
import { STRATEGIES } from "../src/core/strategies";
import type { Bar, Strategy } from "../src/core/strategies";
const ladder = { mode: "ladder" as const, tpR: [1, 2, 3], fractions: [1 / 3, 1 / 3, 1 / 3], trailAtr: 3, slR: [0.5, 0.75], slFractions: [1 / 3, 1 / 3] }, single = { mode: "single" as const, tpR: [], fractions: [], trailAtr: 0 };
const D = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 4 * 3600e3).toISOString().slice(0, 16); const N = 330;
const flat = (tail: Partial<Bar>[] = []): Bar[] => Array.from({ length: N }, (_, i) => ({ d: D(i), o: 100, h: 101, l: 99, c: 100, v: 1, ...(tail[i - (N - tail.length)] ?? {}) }));
const enterAt = N - 6; const strat = (id = "t") => ({ id, name: id, family: "trend", side: "long", plain: "", stopAtr: 5, params: {}, indicators: [], warmup: 20, entry: (_: unknown, i: number) => i === enterAt, exit: () => false }) as unknown as Strategy;
const st = (() => { const s = settings(); return { ...s, exits: ladder, competition: undefined, backtest: { ...s.backtest, maxLosingBars: 0 }, bot: { ...s.bot, maxPositions: 2, maxPerGroup: 1, maxLeverage: 20, maxDrawdownPct: 0, lev: { min: 3, max: 20, marginPct: 20, baseRisk: 2, caps: {} } } } as never; })();
const mk = (keys: string[], tail: Partial<Bar>[] = []): Record<string, MarketView> => Object.fromEntries(keys.map(k => [k, { cls: "crypto", group: "coins", tf: "4h", complete: flat(tail), partial: null }]));
const go = (keys: string[], core: BotOpts["core"], o: Partial<BotOpts> = {}, tail: Partial<Bar>[] = [], ids = ["t"]) => { const s = newState(1000, "2020-01-01"); for (const k of keys) s.last[k] = D(enterAt - 1); return step(s, mk(keys, tail), Object.fromEntries(keys.map(k => [k, ids])), st, { costBps: 0, dayEnd: false, weekendPause: false, lookup: id => (id === "t" ? strat() : undefined), core, ...o }); };
const charts = (keys: string[], riskPct = 1.5, exits: typeof ladder | typeof single = ladder) => ({ charts: Object.fromEntries(keys.map(k => [k, { ids: ["t"], riskPct, exits }])), grossX: 3 });
describe("the base system", () => {
  test("a trade risks its share of the account down to the stop: 1.5% of 1,000 over a 10-point stop is 1.5 units, by hand", () => {
    const p = go(["A@4h"], charts(["A@4h"])).positions["A@4h"]; expect(p.qty).toBeCloseTo(1.5, 6); expect(p.stop).toBeCloseTo(90, 6); expect(p.core).toBe(true); expect(p.lev).toBe(3);
  });
  test("it is one basket: the position, group and correlation limits do not stop it, and it does not use up the lab's places", () => {
    const base = ["A@4h", "B@4h", "C@4h", "D@4h"]; const s = go([...base, "X@4h", "Y@4h", "Z@4h"], charts(base), { blocked: k => (base.includes(k) ? "too alike" : null) });
    expect(base.every(k => s.positions[k]?.core)).toBe(true); expect(["X@4h", "Y@4h", "Z@4h"].filter(k => s.positions[k])).toHaveLength(1); // one per group, as before
  });
  test("all of it together stays under grossX times the account", () => {
    const keys = Array.from({ length: 12 }, (_, i) => `C${i}@4h`); const s = go(keys, charts(keys, 3)); const held = exposureOf(s, () => 100); expect(held).toBeLessThanOrEqual(3000 + 1e-6); expect(held).toBeGreaterThan(2900); expect(s.log.some(l => /base system/.test(l.msg))).toBe(true);
  });
  test("each sleeve keeps its tested exits: the trend's single exit takes no profit in steps, and genes do not touch it", () => {
    const up = [{}, { h: 135, c: 130 }, { o: 130, h: 131, l: 129, c: 130 }, { o: 130, h: 131, l: 129, c: 130 }]; const a = go(["A@4h"], charts(["A@4h"], 1.5, single), { pyramid: true }, up), b = go(["A@4h"], charts(["A@4h"]), { pyramid: true }, up);
    expect(a.trades).toHaveLength(0); expect(a.positions["A@4h"].qty).toBeCloseTo(1.5, 6); expect(b.trades.map(t => t.reason)).toEqual(["tp1", "tp2", "tp3"]);
  });
  test("the second-opinion gene does not silence a chart whose two rules trade opposite sides", () => {
    expect(go(["A@4h"], { charts: { "A@4h": { ids: ["t", "month_trend_short"], riskPct: 1.5, exits: ladder } }, grossX: 3 }, { agree: true }, [], ["t", "month_trend_short"]).positions["A@4h"]).toBeDefined();
  });
  test("the random twin sizes the same charts the same way", () => {
    const id = twinId("A@4h", "bollinger_dip_short", 1); const s = newState(1000, "2020-01-01"); s.last["A@4h"] = D(N - 4); step(s, mk(["A@4h"]), { "A@4h": [id] }, st, { costBps: 0, dayEnd: false, weekendPause: false, lookup: twinStrategy, core: { charts: { "A@4h": { ids: ["bollinger_dip_short"], riskPct: 1.5, exits: ladder } }, grossX: 3 } });
    const p = s.positions["A@4h"]; expect(p.core).toBe(true); expect(p.qty * Math.abs(p.stop - 100)).toBeCloseTo(15, 4);
  });
  test("without a base system nothing changes: margin and leverage size the trade (3x of a 20% margin, halved here by 1% risk)", () => { const p = go(["A@4h"], undefined).positions["A@4h"]; expect(p.core).toBeUndefined(); expect(p.qty * 100).toBeCloseTo(300, 4); });
  test("the shipped settings name real strategies, keep the trend's coins out of the fade, and stay inside the limits", () => {
    const c = settings().competition.core!; for (const q of c.sleeves) for (const id of q.ids) expect(STRATEGIES.some(x => x.id === id)).toBe(true); expect(c.grossX).toBeLessThanOrEqual(3); expect(c.sleeves.every(q => q.riskPct <= 2)).toBe(true); expect(c.sleeves.find(q => q.tf === "1d")!.symbols).toHaveLength(6);
  });
});
