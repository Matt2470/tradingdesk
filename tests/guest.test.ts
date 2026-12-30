// The guest on trial (owner, 2026-12-30: "analyse this video ... create a bot with the name of its creator, we will try it in
// our system"): the average cross with an averaging basket, its trend filter, its random twin, and its place on the desk.
import { test, expect, describe } from "bun:test";
import "./tmpdata";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { runEvil, basketRate, BASKET, type EngineKind } from "../src/bot/evil";
import { hurst } from "../src/core/indicators";
import { settings, writeJson, P } from "../src/config";
import { newAccountant } from "../src/bot/accountant";
import { newState } from "../src/bot/bot";
import type { Bar } from "../src/core/strategies";

const D = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 3600e3).toISOString().slice(0, 16); const N = 300;
const spec = { kind: "cross-basket" as EngineKind, sym: "TEST", since: D(N), recruit: 1 }; const O = { grant: 250, leverage: 3, costBps: 0, dayEnd: false, noFilter: true };
/** 300 hours that wobble one point around 100 and cross upwards on the last one; every hour 1 point high to low (ATR about 1). */
const base = (): Bar[] => Array.from({ length: N }, (_, i) => { const c = i < N - 22 ? 100 : i < N - 1 ? 99.9 : 102; return { d: D(i), o: 100, h: Math.max(100.5, c), l: 99.5, c, v: 1 }; });
const after = (rows: [number, number, number, number][]): Bar[] => [...base(), ...rows.map(([o, h, l, c], k) => ({ d: D(N + k), o, h, l, c, v: 1 }))];
const inside = (xs: Record<number, number[]>) => (d: string) => { const k = Math.round((Date.parse(d + ":00Z") - Date.parse(D(N) + ":00Z")) / 3600e3); return xs[k] ?? null; };

describe("the Hurst exponent", () => {
  const closes = (r: number[]) => { let x = 0; return [100, ...r.map(v => 100 * Math.exp(x += v))]; };
  test("up, down, up, down: the range never grows, so it is 0 (by hand: R/S is 1 for every chunk)", () => { expect(hurst(closes(Array.from({ length: 200 }, (_, i) => (i % 2 ? -0.01 : 0.01))), 200)).toBeCloseTo(0, 6); });
  test("returns that rise in a straight line: R/S = (m²/8) / √((m²-1)/12), so it is almost 1", () => { const h = hurst(closes(Array.from({ length: 200 }, (_, i) => (i - 100) * 1e-4)), 200); expect(h).toBeGreaterThan(0.99); expect(h).toBeLessThan(1.0001); });
  test("it needs its 200 bars and never reads later ones", () => { const c = closes(Array.from({ length: 260 }, (_, i) => Math.sin(i * i) * 0.01)); expect(hurst(c, 199)).toBeNaN(); expect(hurst(c, 220)).toBe(hurst(c.slice(0, 221), 220)); });
});

describe("the guest's basket", () => {
  const first = runEvil(after([[102, 102, 102, 102]]), spec, O); const b0 = first.basket!; // opened, nothing else happened
  const step = 102 - b0.next!; // the first extra order sits one step (2.4 ATR), widened by what it would be losing there, below
  test("it buys at the open after the 9-bar average crosses above the 21-bar one, sized so one step is worth 0.3% of the account", () => {
    expect(first.position).toBeGreaterThan(0); expect(b0.orders).toBe(1); expect(b0.since).toBe(D(N)); expect(first.avgEntry).toBe(102);
    // By hand: +0.3% of 250 is 0.75 USD, so units x (target - 102) = 0.75 and that distance is one step of 2.4 ATR (no cost here).
    const d = b0.target - 102; expect(first.position * d).toBeCloseTo(0.75, 6);
    // Next order: loss there = units x step' = 0.3% x step'/step, and the step widens 10% per 1%: step' = step x (1 + 0.03 step'/step) = step / 0.97.
    expect(step).toBeCloseTo(d / 0.97, 6); expect(first.position * (102 - b0.stop)).toBeCloseTo(50, 6); // the stop: 20% of 250
  });
  test("reaching the target closes everything at the target price, never better", () => {
    const r = runEvil(after([[102, 102, 102, 102], [102, 120, 102, 119]]), spec, O); expect(r.position).toBe(0); expect(r.closed).toHaveLength(1); expect(r.closed[0].reason).toBe("target"); expect(r.closed[0].exit).toBeCloseTo(b0.target, 9); expect(r.closed[0].pnl).toBeCloseTo(0.75, 4); expect(r.equity).toBeCloseTo(250.75, 2);
  });
  test("falling adds bigger orders (1.5 times in dollars), at most 5 in all, and never over 3 times the account", () => {
    const one = runEvil(after([[102, 102, 102, 102], [102, 102, b0.next! - 0.01, b0.next!]]), spec, O); expect(one.basket!.orders).toBe(2);
    const usd1 = first.position * 102, usd2 = (one.position - first.position) * b0.next!; expect(usd2 / usd1).toBeCloseTo(1.5, 6);
    const all = runEvil(after([[102, 102, 102, 102], [102, 102, 70, 70]]), { ...spec }, { ...O, inside: inside({ 1: [102, 85, 85, 85] }) }); // 85: below every order, above the stop
    expect(all.basket!.orders).toBe(5); expect(all.basket!.next).toBeNull(); expect(all.position * all.avgEntry).toBeLessThanOrEqual(3 * 250 + 1e-6);
  });
  test("the basket stop closes them all at a 20% loss; a gap fills at the open, which is worse", () => {
    const slide = runEvil(after([[102, 102, 102, 102], [102, 102, 40, 40]]), spec, O); expect(slide.closed[0].reason).toBe("stop"); expect(slide.closed[0].pnl).toBeCloseTo(-50, 3); expect(slide.closed[0].explain).toContain("20%");
    const deep = runEvil(after([[102, 102, 102, 102], [102, 102, 85, 85], [40, 41, 40, 41]]), spec, { ...O, inside: inside({ 1: [102, 85, 85, 85] }) }); const t = deep.closed.find(x => x.reason === "stop") ?? deep.closed[0]; expect(t.exit).toBe(40); expect(t.pnl).toBeLessThan(-50);
  });
  test("costs are inside the target: with 10 bps a side it still ends 0.3% up, at a higher price", () => {
    const r = runEvil(after([[102, 102, 102, 102], [102, 130, 102, 129]]), spec, { ...O, costBps: 10 }); expect(r.closed[0].exit).toBeGreaterThan(b0.target); expect(r.closed[0].pnl).toBeCloseTo(0.75, 3); expect(r.equity).toBeCloseTo(250.75, 2);
  });
  test("a cross below sells short, the same way round", () => {
    const m = after([[98, 98, 98, 98], [98, 98, 80, 81]]).map((b, i) => (i < N ? { ...b, c: 200 - b.c, h: 200 - b.l, l: 200 - b.h } : b)); const r = runEvil(m, spec, O); expect(r.closed[0].side).toBe("short"); expect(r.closed[0].pnl).toBeCloseTo(0.75, 3);
  });
  test("the filter: the same cross in a market that keeps turning back is not traded", () => { expect(runEvil(after([[102, 102, 102, 102]]), spec, { ...O, noFilter: false }).position === 0).toBe(!(hurst(base().map(b => b.c), N - 1, BASKET.hurstBars) > BASKET.trendHurst)); });

  const walk = (() => { let c = 100, h = 7; const r = () => (h = (h * 16807) % 2147483647) / 2147483647 - 0.5; let m = 0; return Array.from({ length: 2600 }, (_, i): Bar => { const o = c; m = 0.6 * m + r() * 1.2; c = Math.max(20, c + m); return { d: D(i), o, h: Math.max(o, c) + Math.abs(r()), l: Math.min(o, c) - Math.abs(r()), c, v: 1 }; }); })();
  const long = { ...spec, since: D(300) }, W = { ...O, noFilter: false, costBps: 5 };
  test("no peeking: cutting off the future never changes the past, and a replay gives the same result twice", () => {
    const a = runEvil(walk, long, W), cut = runEvil(walk.slice(0, 1700), long, W); expect(a.closed.length).toBeGreaterThan(10); expect(cut.closed.length).toBeGreaterThan(5);
    expect(a.closed.slice(0, cut.closed.length)).toEqual(cut.closed); expect(runEvil(walk, long, W)).toEqual(a);
    // Until its first stop line (which starts a fresh 250) every cent of the account comes from the closed baskets and the open one.
    const end = [1700, 1400, 1100, 800, 600].find(k => { const r = runEvil(walk.slice(0, k), long, W); return r.stops + r.badges === 0 && r.closed.length > 2; })!; expect(end).toBeDefined(); const f = runEvil(walk.slice(0, end), long, W);
    expect(f.trades).toBe(f.closed.length); expect(f.equity - 250).toBeCloseTo(f.closed.reduce((t, x) => t + x.pnl, 0) + (f.position ? f.position * (walk[end - 1].c - f.avgEntry) - (f.openFee ?? 0) : 0), 1);
  });
  test("its random twin plays the same baskets at random hours, about as often as the signal came, the same every time", () => {
    const rate = basketRate(walk, D(2600)); expect(rate).toBeGreaterThan(0.002); expect(rate).toBeLessThan(0.08); const o = { ...W, randomEntries: { seed: "guest-x", rate } };
    const r = runEvil(walk, long, o); expect(runEvil(walk, long, o)).toEqual(r); expect(r.closed.length).toBeGreaterThan(5); expect(r.closed.map(t => t.entryDate)).not.toEqual(runEvil(walk, long, W).closed.map(t => t.entryDate)); expect(basketRate(walk.slice(0, 250), D(2600))).toBe(1 / 40);
  });
});

describe("the guest on the desk", () => {
  test("its settings are checked: a source with a safe link, and no two guests with one id", async () => {
    const { settings: read } = await import("../src/config"); const g = read().competition.guests!; expect(g.map(x => x.name)).toEqual(["Ayago Bot"]); expect(g[0].from.url).toMatch(/^https:\/\//); expect(g[0].tests.length).toBeGreaterThanOrEqual(4);
  });
  test("a stopped player waiting for a recruit does not hold one of the 20 places", async () => {
    const { workingPlayers, botFiles, competitors, ROSTER, goodRecord, activeHires, publishedFiles } = await import("../src/pipeline"); const st = settings();
    writeJson(ROSTER(), { used: [], fired: [], banned: {}, guests: [{ id: "guest-ayago", key: "guest-ayago", of: "guest", guest: "ayago", kind: "cross-basket", sym: "SOL", name: "Ayago Bot", view: "crypto", hiredAt: D(0), since: D(0) }] });
    const all = competitors(st); expect(all).toHaveLength(5); expect(workingPlayers(st)).toBe(5); expect(activeHires().map(h => h.id)).toEqual(["guest-ayago"]); expect(publishedFiles(st).map(x => x[0])).toContain("bot/tape-guest-ayago.json");
    const g = all[4]; expect(g.evil?.guest?.from.who).toBe("Ignacio Ayago"); expect(g.motto).toContain("1.5 times bigger");
    const s = { ...newState(250, D(0)), accountant: newAccountant(250, D(0), { graceDays: 7, tiers: [4, 8, 12] } as never), fired: { at: D(5), reason: "Stopped" } }; writeJson(botFiles("crypto-bear").state, s); expect(workingPlayers(st)).toBe(4); expect(competitors(st)).toHaveLength(5);
    expect(goodRecord({ slot: "guest-ayago", badges: 2, delivered: 300 } as never)).toBe(false); // a guest is not a guild trader: no rehire
    rmSync(botFiles("crypto-bear").state, { force: true }); rmSync(join(P.bot, "roster.json"), { force: true });
  });
  test("quiet weeks are part of the trial: no strike, no warning", async () => {
    const { weeklyReports } = await import("../src/bot/office"); const { thoughtOf, characterOf } = await import("../src/bot/voice"); const b = { id: "guest-ayago", name: "Ayago Bot", hiredAt: D(0), index: 100, daily: {}, trades: [], events: [], equity: 250, grant: 250, award: 0, debt: 250, strikes: 0, tierName: "Rookie", streak: 0, badges: 0, stopped: null } as never;
    expect(weeklyReports(b, Date.parse(D(60) + ":00Z"), 5).every(w => !/strike/i.test(w.accountant))).toBe(true); expect(weeklyReports({ ...(b as object), index: 99.9, daily: { [D(0).slice(0, 10)]: 100, [D(60).slice(0, 10)]: 99.9 } } as never, Date.parse(D(60) + ":00Z"), 5)[0].accountant).toContain("nothing to judge yet"); expect(characterOf("guest-ayago")).toBe("guest");
    expect(thoughtOf({ id: "guest-ayago", name: "Ayago Bot", week: "2026-01-05", trades: 0, wins: 0, pnl: 0, returnPct: 0, rank: 2, of: 5, equity: 250, grant: 250, minTrades: 0, badges: 0, streak: 0, resultPct: 0, stopped: false, weekend: false })).not.toMatch(/strike/);
  });
});
