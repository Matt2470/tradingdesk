import { test, expect, describe } from "bun:test";
import { runEvil, evilMarket, EVIL_FOR, type EvilKind } from "../src/bot/evil";
import type { Bar } from "../src/core/strategies";

const hours = (n: number, f: (i: number) => number, start = "2026-11-01T00:00"): Bar[] => {
  const t0 = Date.parse(start + ":00Z");
  return Array.from({ length: n }, (_, i) => { const o = f(i), c = f(i + 1); return { d: new Date(t0 + i * 3600_000).toISOString().slice(0, 16), o, c, h: Math.max(o, c) * 1.001, l: Math.min(o, c) * 0.999, v: 1 }; });
};
const wave = (i: number) => 100 + 4 * Math.sin(i / 6);
const up = (i: number) => (i < 340 ? wave(i) : 100 * 1.004 ** (i - 340));
const down = (i: number) => (i < 340 ? wave(i) : 100 * 0.996 ** (i - 340));
const O = { grant: 250, leverage: 3, costBps: 5 };
const spec = (kind: EvilKind) => ({ kind, sym: "TEST", since: "2026-11-15T04:00", recruit: 1 });

describe("evil twins", () => {
  test("each seat has its Pionex bot", () => { expect(EVIL_FOR).toEqual({ "stocks-bull": "neutral-grid", "stocks-bear": "short-grid", "crypto-bull": "trailing", "crypto-bear": "dca-short" }); });
  test("a neutral grid earns in a sideways market and stays within 3x", () => {
    const bars = hours(700, wave); const r = runEvil(bars, spec("neutral-grid"), { ...O, leverage: 1 }); // 1x: the day-end rule stays out of the way
    expect(r.trades).toBeGreaterThan(20); expect(r.resultPct).toBeGreaterThan(0); expect(r.stops).toBe(0);
    expect(Math.abs(r.positionUsd)).toBeLessThanOrEqual(r.equity * 3 + 1);
  });
  test("a short grid is hurt by a steady rise; the stop line is counted and a fresh grant goes on", () => {
    const r = runEvil(hours(900, up), spec("short-grid"), O); expect(r.resultPct).toBeLessThan(0); expect(r.stops).toBeGreaterThanOrEqual(1);
    expect(r.notes.some(n => /Would have been stopped/.test(n.msg))).toBe(true);
  });
  test("trailing buy rides a rise; trailing sell rides a fall", () => {
    expect(runEvil(hours(900, up), spec("trailing"), O).resultPct).toBeGreaterThan(0);
    expect(runEvil(hours(900, down), spec("trailing"), O).resultPct).toBeGreaterThan(0);
  });
  test("a martingale short takes small profits in a range and is stopped by a strong rise", () => {
    const a = runEvil(hours(700, wave), spec("dca-short"), O); expect(a.trades).toBeGreaterThan(3); expect(a.wins).toBeGreaterThan(0); expect(a.stops).toBe(0);
    const b = runEvil(hours(900, up), spec("dca-short"), O); expect(b.stops).toBeGreaterThanOrEqual(1);
  });
  test("twice the grant: a badge, everything closed, back to 250", () => {
    const r = runEvil(hours(1500, i => (i < 340 ? wave(i) : 100 * 1.006 ** (i - 340))), spec("trailing"), O);
    expect(r.badges).toBeGreaterThanOrEqual(1); expect(r.equity).toBeLessThan(500); expect(r.resultPct).toBeGreaterThan(100);
  });
  test("weekend pause: nothing open while paused", () => {
    const paused = (end: number) => new Date(end).getUTCDay() === 6;
    const r = runEvil(hours(700, wave), spec("neutral-grid"), { ...O, paused });
    const sat = r.curve.filter(c => new Date(c.d + ":00Z").getUTCDay() === 6 && new Date(c.d + ":00Z").getUTCHours() > 1);
    expect(sat.length).toBeGreaterThan(0); expect(new Set(sat.slice(0, 20).map(c => c.equity)).size).toBe(1);
  });
  test("funding: a short is paid when funding is positive", () => {
    const a = runEvil(hours(500, wave), spec("dca-short"), { ...O, fundingPerHour: () => 0.0001 }); expect(a.fundingPaid).toBeLessThan(0);
  });
  test("the same bars give the same result (PC and GitHub agree)", () => {
    const bars = hours(700, wave); expect(runEvil(bars, spec("dca-short"), O)).toEqual(runEvil(bars, spec("dca-short"), O));
  });
  test("the market: the participant's most traded, else the first chart", () => {
    expect(evilMarket([{ symbol: "BTC@1h", exitDate: "2026-11-20" }, { symbol: "ETH@15m", exitDate: "2026-11-21" }, { symbol: "BTC@5m", exitDate: "2026-11-19" }], [], "X")).toBe("BTC");
    expect(evilMarket([], ["NVDA@1h"], "X")).toBe("NVDA"); expect(evilMarket([], [], "X")).toBe("X");
  });
});

import { thoughtOf, tauntOf, CHARACTER } from "../src/bot/voice";
describe("voices", () => {
  const base = { id: "stocks-bear", name: "Lucas", week: "2026-11-23", trades: 3, wins: 3, pnl: 8.21, returnPct: 5.7, rank: 1, of: 4, leader: "Lucas", equity: 264, grant: 250, minTrades: 5, badges: 0, streak: 0,
    best: { sym: "AMD", pnl: 4.87 }, worst: null, evil: null, resultPct: 5.7, stopped: false, weekend: false };
  test("every seat has a character; a thought uses the bot's own numbers and stays the same all week", () => {
    expect(Object.keys(CHARACTER).sort()).toEqual(["crypto-bear", "crypto-bull", "stocks-bear", "stocks-bull"]);
    const t = thoughtOf(base); expect(t).toContain("$8.21"); expect(t).toContain("AMD"); expect(t).toContain("2 more closed trades"); expect(thoughtOf(base)).toBe(t);
  });
  test("the most urgent worry comes first: the stop line beats the strike rule", () => {
    expect(thoughtOf({ ...base, equity: 150, pnl: -60, wins: 0 })).toContain("above the stop line");
    expect(thoughtOf({ ...base, stopped: true })).toMatch(/stop line|end of my run/);
  });
  test("the evil twin taunts from its own numbers", () => {
    expect(tauntOf({ kind: "neutral-grid", resultPct: 10, trades: 9, stops: 0, badges: 0 }, { name: "Nico", resultPct: 2 }, "s")).toMatch(/Nico/);
    expect(tauntOf({ kind: "dca-short", resultPct: 0, trades: 0, stops: 0, badges: 0 }, { name: "Valeria", resultPct: 2 }, "s")).toMatch(/Valeria/);
    expect(tauntOf({ kind: "dca-short", resultPct: -20, trades: 9, stops: 1, badges: 0 }, { name: "Valeria", resultPct: 2 }, "s")).toMatch(/stop line|Stopped/);
  });
});

import { newAccountant, DEFAULT_RULES } from "../src/bot/accountant";
import { erasOf, deedsOf } from "../src/bot/fame";
describe("a hired evil twin: the accountant runs its books", () => {
  test("a badge locks the profit in the award and repays the loan; back to 250", () => {
    const R0 = { ...DEFAULT_RULES, minTradesPerWeek: 0, maxStrikes: 0 }; const a = newAccountant(250, "2026-11-15T04:00", R0);
    const r = runEvil(hours(1500, i => (i < 340 ? wave(i) : 100 * 1.006 ** (i - 340))), spec("trailing"), { ...O, accountant: { a, rules: R0 } });
    expect(a.badges).toBeGreaterThanOrEqual(1); expect(a.repaid + a.award).toBeGreaterThan(0); expect(r.fired).toBeNull(); expect(r.closed.length).toBe(r.trades);
    expect(Object.values(a.months).reduce((t, m) => t + m.trades, 0)).toBe(r.trades);
  });
  test("too few trades a week: strikes, then replaced like any player", () => {
    const a = newAccountant(250, "2026-11-15T04:00", DEFAULT_RULES);
    const r = runEvil(hours(1500, i => (i < 340 ? wave(i) : 100 * 1.006 ** (i - 340))), spec("trailing"), { ...O, leverage: 1, accountant: { a, rules: DEFAULT_RULES } }); // 1x: the day-end rule never closes it
    expect(a.events.some(e => e.kind === "strike")).toBe(true); if (r.fired) expect(r.fired.reason).toMatch(/quiet weeks/);
  });
  test("at the stop line with an empty award it is fired, and nothing trades after", () => {
    const a = newAccountant(250, "2026-11-15T04:00", DEFAULT_RULES);
    const r = runEvil(hours(900, up), spec("dca-short"), { ...O, accountant: { a, rules: DEFAULT_RULES } });
    expect(r.fired).not.toBeNull(); expect(a.events.at(-1)!.kind).toBe("fired"); expect(r.closed.every(t => t.exitDate <= r.fired!.at)).toBe(true);
  });
});
describe("era stars, fame and deeds", () => {
  const base = { id: "a", name: "A", badges: 0, streak: 0, bestStreak: 0, tiers: [4, 8, 12], trades: [] as { pnl: number; exitDate: string }[], daily: {} as Record<string, number>, duelsWon: 0, weekly: [] as number[] };
  test("8 medallions with 3 stars in each of 4 eras (great trades added 2026-12-01); only reached eras count", () => {
    const e = erasOf({ ...base, trades: Array.from({ length: 12 }, (_, i) => ({ pnl: i % 2 ? 6 : -2, exitDate: `2026-11-${10 + i}` })) });
    expect(e.eras).toHaveLength(4); expect(e.eras.every(x => x.medallions.length === 8)).toBe(true);
    expect(e.eras[0].unlocked).toBe(true); expect(e.eras[1].unlocked).toBe(false); expect(e.eras[1].stars).toBe(0);
    expect(e.eras[0].medallions.find(m => m.id === "trades")!.stars).toBe(1); expect(e.eras[0].medallions.find(m => m.id === "bestTrade")!.stars).toBe(1);
    expect(e.fame).toBe(e.eras[0].fame);
  });
  test("reaching Pro opens era II; badges add fame", () => {
    const e = erasOf({ ...base, badges: 4, streak: 4, bestStreak: 4 }); expect(e.eras[1].unlocked).toBe(true); expect(e.eras[0].medallions[0].stars).toBe(3); expect(e.fame).toBeGreaterThan(800);
  });
  test("deeds: firsts go to whoever did it first, records to the best", () => {
    const d = deedsOf([
      { id: "a", name: "A", trades: [{ pnl: 3, exitDate: "2026-11-20T10:00" }], events: [], bestStreak: 0, tiers: [4, 8, 12], weeks: [{ week: "2026-11-16", pct: 2 }] },
      { id: "b", name: "B", trades: [{ pnl: 9, exitDate: "2026-11-21T10:00" }, { pnl: 1, exitDate: "2026-11-22T10:00" }], events: [{ d: "2026-11-22T10:00", kind: "milestone", badges: 1 }], bestStreak: 1, tiers: [4, 8, 12], weeks: [{ week: "2026-11-16", pct: 5 }] }]);
    const by = Object.fromEntries(d.map(x => [x.id, x.holder]));
    expect(by["first-win"]).toBe("a"); expect(by["biggest-trade"]).toBe("b"); expect(by["first-badge"]).toBe("b"); expect(by["best-week"]).toBe("b"); expect(by["win-run"]).toBe("b");
  });
});

import { evilName, hireKey } from "../src/bot/evil";
describe("a new twin after a hire", () => {
  test("names and hire keys by generation (the first twin keeps the old key)", () => {
    expect(evilName("Catalina")).toBe("Evil Catalina"); expect(evilName("Catalina", 2)).toBe("Evil Catalina II"); expect(evilName("Catalina", 3)).toBe("Evil Catalina III");
    expect(hireKey("crypto-bull", { kind: "trailing", sym: "MON", since: "x", recruit: 1 })).toBe("hire-evil-crypto-bull-1");
    expect(hireKey("crypto-bull", { kind: "trailing", sym: "MON", since: "x", recruit: 1, gen: 2 })).toBe("hire-evil-crypto-bull-1-g2");
  });
  test("a hired twin keeps the account it built: replaying from its start gives the same trades as the twin", () => {
    const bars = hours(900, wave); const a = newAccountant(250, "2026-11-15T04:00", { ...DEFAULT_RULES, minTradesPerWeek: 0, maxStrikes: 0 });
    const twin = runEvil(bars, spec("neutral-grid"), { ...O, leverage: 1 }); const hired = runEvil(bars, spec("neutral-grid"), { ...O, leverage: 1, accountant: { a, rules: { ...DEFAULT_RULES, minTradesPerWeek: 0, maxStrikes: 0 } } });
    expect(hired.trades).toBe(twin.trades); expect(hired.equity).toBeCloseTo(twin.equity, 6);
  });
});

import { runAngel, angelName } from "../src/bot/evil";
describe("angel twins", () => {
  test("the angel copies the evil bot, adds its filters and learns every week from past data only", () => {
    const bars = hours(1200, up); const sp = { kind: "short-grid" as const, sym: "T", since: "2026-11-15T04:00", recruit: 1 };
    const evil = runEvil(bars, sp, O); const angel = runAngel(bars, sp, O, "Evil Lucas");
    expect(angel.lessons.length).toBeGreaterThanOrEqual(2); expect(angel.lessons.at(-1)!.text).toContain("Evil Lucas");
    expect(angel.resultPct).toBeGreaterThan(evil.resultPct); // a short grid in a rising market: the trend filter keeps the angel out
    expect(angelName("Evil Catalina II")).toBe("Angel Catalina II");
  });
  test("a martingale angel has a stop: it is never wiped out the way the evil one is", () => {
    const bars = hours(900, up); const sp = { kind: "dca-short" as const, sym: "T", since: "2026-11-15T04:00", recruit: 1 };
    expect(runAngel(bars, sp, O).stops).toBeLessThanOrEqual(runEvil(bars, sp, O).stops);
  });
  test("the same bars give the same angel (PC and GitHub agree)", () => {
    const bars = hours(900, wave); const sp = { kind: "trailing" as const, sym: "T", since: "2026-11-15T04:00", recruit: 1 };
    expect(runAngel(bars, sp, O)).toEqual(runAngel(bars, sp, O));
  });
});

test("day-end rule: over its own money at the end of a Madrid day, it closes everything, winning or losing", () => {
  const r = runEvil(hours(400, i => 100 * 1.002 ** i), spec("trailing"), O);
  const dayEnd = r.closed.filter(t => t.reason === "day-end");
  expect(dayEnd.length).toBeGreaterThan(0);
  expect(dayEnd.some(t => t.pnl > 0)).toBe(true);
  const dca = runEvil(hours(800, i => 100 * 1.001 ** i), spec("dca-short"), O); // shorts against a rising price
  expect(dca.closed.some(t => t.reason === "day-end" && t.pnl < 0)).toBe(true);
  const one = runEvil(hours(400, i => 100 * 1.002 ** i), spec("trailing"), { ...O, leverage: 1 });
  expect(one.closed.some(t => t.reason === "day-end")).toBe(false);
});


import { runAngel, runRandom } from "../src/bot/evil";
import { newAccountant, payOut, DEFAULT_RULES } from "../src/bot/accountant";
describe("the owner's orders and the Goods (owner, 2026-11-30)", () => {
  test("payOut sends what is above the grant from cash, against the loan, without moving the index", () => {
    const a = newAccountant(250, "2026-11-01T00:00"); a.lastEquity = 300; const before = a.index;
    expect(payOut(a, "2026-11-02T00:00", 300, 300)).toBeCloseTo(50); expect(a.debt).toBeCloseTo(200); expect(a.repaid).toBeCloseTo(50); expect(a.lastEquity).toBeCloseTo(250); expect(a.index).toBe(before);
    expect(payOut(a, "2026-11-02T00:00", 240, 240)).toBe(0); // nothing above the grant
    const paid = newAccountant(250, "2026-11-01T00:00"); paid.debt = 0; expect(payOut(paid, "2026-11-02T00:00", 400, 400)).toBe(150); expect(paid.returned).toBeCloseTo(150); expect(paid.delivered).toBeCloseTo(150); // loan repaid: all of it to the bank
  });
  test("replayed orders: close, payout and fire happen at their time, every replay the same", () => {
    const bars = hours(700, wave); const a = newAccountant(250, "2026-11-15T04:00", DEFAULT_RULES);
    const acts = [{ at: "2026-11-20T10:00", kind: "close" as const }, { at: "2026-11-22T10:00", kind: "fire" as const }];
    const r = runEvil(bars, spec("neutral-grid"), { ...O, leverage: 1, accountant: { a, rules: DEFAULT_RULES }, actions: acts });
    expect(r.fired?.reason).toMatch(/Fired by the owner/); expect(r.fired!.at >= "2026-11-22T10:00").toBe(true);
    expect(r.closed.some(t => t.reason === "owner-close")).toBe(true);
    const again = runEvil(bars, spec("neutral-grid"), { ...O, leverage: 1, accountant: { a: newAccountant(250, "2026-11-15T04:00", DEFAULT_RULES), rules: DEFAULT_RULES }, actions: acts });
    expect(again.cash).toBeCloseTo(r.cash, 6);
  });
  test("'Send profits' with a position open (owner, 2026-12-24): it waits and pays everything above the grant, never leaving 0", () => {
    const bars = hours(900, up); const plain = runEvil(bars, spec("trailing"), { ...O, accountant: { a: newAccountant(250, "2026-11-15T04:00", DEFAULT_RULES), rules: DEFAULT_RULES } });
    const open = plain.closed.length ? plain : null; expect(open).not.toBeNull();
    // pick an hour when the trailing engine holds a position and is above the grant
    const mid = "2026-11-17T06:00"; // the trailing engine holds a position here: the old code sent nothing (cash was spent on it)
    const a = newAccountant(250, "2026-11-15T04:00", DEFAULT_RULES);
    const r = runEvil(bars, spec("trailing"), { ...O, accountant: { a, rules: DEFAULT_RULES }, actions: [{ at: mid, kind: "payout" }] });
    const sent = a.events.filter(e => e.kind === "repay").reduce((t, e) => t + (e.amount ?? 0), 0);
    expect(sent).toBeGreaterThan(150); expect(a.delivered).toBeGreaterThan(150);
    const again = newAccountant(250, "2026-11-15T04:00", DEFAULT_RULES); runEvil(bars, spec("trailing"), { ...O, accountant: { a: again, rules: DEFAULT_RULES }, actions: [{ at: mid, kind: "payout" }] });
    expect(again.delivered).toBeCloseTo(a.delivered, 6); expect(r.equity).toBeGreaterThan(0);
  });
  test("a Good: the evil engine until it joins its angel, the angel's engine after, on one account", () => {
    const bars = hours(900, up); const evil = runEvil(bars, spec("trailing"), O);
    const good = runAngel(bars, spec("trailing"), O, "Evil X", "2026-11-28T00:00");
    const before = (r: typeof evil) => r.closed.filter(t => t.exitDate < "2026-11-28T00:00").map(t => t.pnl.toFixed(4)).join();
    expect(before(good)).toBe(before(evil)); // same history before joining
    expect(good.notes.some(n => /Lesson of the week/.test(n.msg) && n.d >= "2026-11-28T00:00")).toBe(true);
    const rnd = runRandom(bars, "2026-11-28T00:00", O, "seed"); expect(rnd.equity).toBeGreaterThan(0); expect(runRandom(bars, "2026-11-28T00:00", O, "seed").equity).toBe(rnd.equity);
  });
});
