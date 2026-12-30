// Audit 2026-12-30: when several stops (or take-profits) filled inside one bar, the backtester closed the trade at the first
// part and forgot the others, so a full stop-out counted as a third of its loss. The paper bots booked every part.
import { test, expect } from "bun:test";
import { runBacktest } from "../src/core/backtest";
import type { Bar, Strategy } from "../src/core/strategies";
const plan = { mode: "ladder" as const, tpR: [1, 2, 3], fractions: [1 / 3, 1 / 3, 1 / 3], trailAtr: 3, slR: [0.5, 0.75], slFractions: [1 / 3, 1 / 3] };
const day = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10);
const run = (last: { o: number; h: number; l: number; c: number }) => { const bars: Bar[] = Array.from({ length: 40 }, (_, i) => ({ d: day(i), o: 100, h: 101, l: 99, c: 100, v: 1 })); bars[31] = { ...bars[31], ...last };
  const s = { id: "t", name: "t", family: "trend", side: "long", plain: "", stopAtr: 5, params: {}, indicators: [], warmup: 20, entry: (_: unknown, i: number) => i === 29, exit: () => false } as unknown as Strategy;
  return runBacktest(bars, s, { costBps: 0, maxLosingBars: 0, exits: plan }).trades[0]; };
test("three stops in one bar: the whole trade is counted, by hand", () => {
  const t = run({ o: 100, h: 100, l: 80, c: 80 }); // risk = 5 ATR of 2 = 10: stops at 95, 92.5 and 90, a third each
  expect(t.exitDate).toBe(day(31)); expect(t.retPct).toBeCloseTo((-5 - 7.5 - 10) / 3, 6);
});
test("three take-profits in one bar: the whole trade is counted, by hand", () => {
  expect(run({ o: 100, h: 135, l: 100, c: 130 }).retPct).toBeCloseTo((10 + 20 + 30) / 3, 6);
});
test("two stops in one bar leave the last third open", () => {
  const t = run({ o: 100, h: 100, l: 92, c: 100 }); expect(t).toBeUndefined();
});
// The paper bots closed the whole position at the first of the prices touched in one bar.
import { step, newState } from "../src/bot/bot";
import { settings } from "../src/config";
const bot = (last: { o: number; h: number; l: number; c: number }) => { const n = 320; const d = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 4 * 3600e3).toISOString().slice(0, 16);
  const bars: Bar[] = Array.from({ length: n }, (_, i) => ({ d: d(i), o: 100, h: 101, l: 99, c: 100, v: 1 })); bars[n - 1] = { ...bars[n - 1], ...last };
  const s = newState(1000, "2020-01-01"); s.last["X@4h"] = bars[n - 4].d; const st = { ...settings(), exits: plan, competition: undefined, backtest: { ...settings().backtest, maxLosingBars: 0 } } as never;
  const strat = { id: "t", name: "t", family: "trend", side: "long", plain: "", stopAtr: 5, params: {}, indicators: [], warmup: 20, entry: (_: unknown, i: number) => i === n - 3, exit: () => false } as unknown as Strategy;
  step(s, { "X@4h": { cls: "crypto", tf: "4h", complete: bars, partial: null } }, { "X@4h": ["t"] }, st, { costBps: 0, lookup: () => strat, dayEnd: false }); return s; };
test("the paper bot books each stop and each take-profit of one bar at its own price", () => {
  const a = bot({ o: 100, h: 100, l: 80, c: 80 }).trades; expect(a.map(t => [t.reason, +t.exit.toFixed(4)])).toEqual([["sl1", 95], ["sl2", 92.5], ["sl3", 90]]);
  const b = bot({ o: 100, h: 135, l: 100, c: 130 }).trades; expect(b.map(t => [t.reason, +t.exit.toFixed(4)])).toEqual([["tp1", 110], ["tp2", 120], ["tp3", 130]]); expect(b[0].qty).toBeCloseTo(b[2].qty, 6);
});
