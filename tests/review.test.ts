// The owner's review of 2026-12-01: 24/7 trading, a guard per player by tier, interest, levels for players that repaid
// their loan, great trades, style genes found by mutation, duels need trades, every guild candidate a trader, Binance for
// every crypto timeframe, and the bank's daily statements.
import "./tmpdata";
import { test, expect, describe } from "bun:test";
import { newAccountant, decide, settle, accrue, reconcile, weekendPaused, debtFree, nextLevel } from "../src/bot/accountant";
import { newDesk, playerCheck, GUARD_BY_TIER } from "../src/bot/desk";
import { GENES, styleMutations, styleOf, mutate, neighbours, canTake, pointsOf } from "../src/bot/genes";
import { xpOf, erasOf } from "../src/bot/fame";
import { duelsOf } from "../src/desk/scoreboard";
import { breed } from "../src/bot/guild";

describe("24/7 trading (owner review 2026-12-01)", () => {
  const sat = Date.parse("2026-12-05T12:00:00Z"), satBefore = Date.parse("2026-11-28T12:00:00Z");
  test("no weekend pause from alwaysOpenFrom on; older weekends keep theirs; the old pause on request", () => {
    expect(weekendPaused(sat, { alwaysOpenFrom: "2026-12-01T19:00" })).toBe(false);
    expect(weekendPaused(satBefore, { alwaysOpenFrom: "2026-12-01T19:00" })).toBe(true);
    expect(weekendPaused(sat, { weekendPause: true })).toBe(true);
    expect(weekendPaused(Date.parse("2026-12-02T12:00:00Z"), { weekendPause: true })).toBe(false);
  });
});

describe("the guard judges each player by its tier", () => {
  test("a rookie stops at -6% in a day; a Pro only at -9%; the correlation cap is for rookies", () => {
    const k = newDesk(); expect(playerCheck(k, "a#1", "A", 100, 0, "2026-12-02T08:00").stop).toBe(false);
    const r = playerCheck(k, "a#1", "A", 93.5, 0, "2026-12-02T10:00"); expect(r.stop).toBe(true); expect(r.corr).toBe(true);
    playerCheck(k, "b#1", "B", 100, 1, "2026-12-02T08:00"); const p = playerCheck(k, "b#1", "B", 93.5, 1, "2026-12-02T10:00"); expect(p.stop).toBe(false); expect(p.corr).toBe(false);
    expect(playerCheck(k, "a#1", "A", 93.5, 0, "2026-12-03T08:00").stop).toBe(false); // a new Madrid day
    expect(GUARD_BY_TIER.map(g => g.daily)).toEqual([6, 9, 12, 15]);
  });
  test("free trading turns the guard off", () => { const k = newDesk(); playerCheck(k, "a#1", "A", 100, 0, "2026-12-02T08:00"); expect(playerCheck(k, "a#1", "A", 80, 0, "2026-12-02T10:00", true).stop).toBe(false); });
});

describe("the accountant", () => {
  const rules = { graceDays: 7, tiers: [4, 8, 12], minTradesPerWeek: 5, maxStrikes: 3, interestPctWeek: 1, interestFrom: "2026-12-01T19:00" };
  test("interest: 1% a week of what is still owed, from the second week, paid to the bank; the debt never grows", () => {
    const a = newAccountant(250, "2026-12-01T20:00", rules); expect(accrue(a, "2026-12-05T00:00", rules)).toBe(0);
    const fee = accrue(a, "2026-12-09T00:00", rules); expect(fee).toBeCloseTo(2.5); expect(a.debt).toBe(250); expect(a.interestPaid).toBeCloseTo(2.5);
    // The books still balance: cash paid the fee.
    expect(reconcile(a, 250 - fee, 0)).toBeCloseTo(0);
  });
  test("no interest for weeks before interestFrom (replayed histories keep their old books)", () => {
    const a = newAccountant(250, "2026-11-10T00:00", rules); expect(accrue(a, "2026-11-30T00:00", rules)).toBe(0);
  });
  test("after the loan is repaid a new level is a badge, nothing closes, the money stays; the next level is 1 grant higher", () => {
    const a = newAccountant(250, "2026-12-01T20:00", rules); let cash = settle(a, "2026-12-02T10:00", 500, { kind: "milestone" });
    expect(cash).toBe(250); expect(a.debt).toBe(0); expect(debtFree(a)).toBe(true); expect(nextLevel(a)).toBe(500);
    expect(decide(a, 499, rules)).toBeNull(); const d = decide(a, 520, rules); expect(d?.kind).toBe("level");
    cash = settle(a, "2026-12-03T10:00", 520, d!); expect(cash).toBe(520); expect(a.badges).toBe(2); expect(nextLevel(a)).toBe(750);
    expect(decide(a, 600, rules)).toBeNull();
    // Its own money (owner, 2026-12-31): half the grant no longer stops it; only too little to trade with does.
    expect(decide(a, 120, rules)).toBeNull(); expect(decide(a, 25, rules)?.kind).toBe("fired"); expect(decide(newAccountant(250, "2026-12-01T20:00", rules), 120, rules)?.kind).toBe("fired");
  });
});

describe("genes, great trades and experience", () => {
  test("style genes cost no DNA, are not bought or filled at random, one per group", () => {
    const style = GENES.filter(g => g.branch === "style"); expect(style.filter(g => g.val == null).length).toBe(11); expect(style.filter(g => g.val != null).length).toBe(9); expect(style.every(g => g.cost === 0)).toBe(true); // 11 named, 9 invented steps between them (2026-12-24)
    expect(canTake("style-risk-bold", { who: "x", picks: [] }, 3, 99).ok).toBe(false);
    const filled = mutate(["second-screen"], 6, 1, "seed"); expect(filled.filter(id => id.startsWith("style-")).length).toBeLessThanOrEqual(1);
    for (const n of neighbours(["second-screen", "style-tp-far"], 6, 1, "s")) expect(n).toContain("style-tp-far");
  });
  test("one-change mutations: each other choice of a group, or back to the default", () => {
    const m = styleMutations(["style-risk-bold"]); expect(m.some(x => x.ids.includes("style-risk-careful") && !x.ids.includes("style-risk-bold"))).toBe(true);
    expect(m.some(x => x.ids.length === 0)).toBe(true); expect(m.every(x => x.ids.filter(id => id.startsWith("style-risk")).length <= 1)).toBe(true);
  });
  test("what the style genes change", () => {
    expect(styleOf([])).toMatchObject({ riskPct: null, fastR: 1, fastExit: true, trailAtr: null, tpScale: 1, slipAtr: null, scalpFirst: false });
    expect(styleOf(["style-risk-bold"], true).riskPct).toBe(3); expect(styleOf(["style-risk-bold"]).riskPct).toBe(2.5); expect(styleOf(["style-fast-off"]).fastExit).toBe(false);
  });
  test("great trades earn DNA, a medallion and XP", () => {
    expect(pointsOf({ badges: 0, tiersReached: 0, deeds: 0, greenWeeks: 0, tradesPerWeek: 0, winRate: 0, worstDropPct: 0, minTrades: 5, bigTrades: 2 }).total).toBe(4);
    const e = erasOf({ id: "a", name: "A", badges: 0, streak: 0, bestStreak: 0, tiers: [4, 8, 12], grant: 250, trades: [{ pnl: 130, exitDate: "2026-12-02" }], daily: {}, duelsWon: 0, weekly: [] });
    expect(e.eras[0].medallions.find(m => m.id === "greatTrades")!.stars).toBe(1);
    const x = xpOf({ trades: [{ pnl: 260 }, { pnl: -5 }], badges: 1, stars: 2, grant: 250 }); expect(x.xp).toBe(20 + 15 + 100 + 150 + 300 + 10); expect(x.level).toBe(3);
  });
});

describe("duels need trades (owner review: \"nobody can win a duel without trading\")", () => {
  test("no trades on either side: no contest, no points; only one traded: it wins", () => {
    const now = Date.parse("2026-12-09T12:00:00Z"); const day = (d: string, v: number) => ({ [d]: v });
    const mk = (id: string, idx: number, closes: string[]) => ({ id, name: id, index: idx, daily: { ...day("2026-11-29", 100), ...day("2026-12-06", idx) }, hiredAt: "2026-11-29T00:00", closes });
    const r = duelsOf([mk("a", 101, []), mk("b", 99, ["2026-12-02T10:00"]), mk("c", 103, []), mk("d", 100, [])], now);
    const wk = r.past.find(w => w.week === "2026-11-30")!; const ab = wk.pairs.find(p => (p.a === "a" && p.b === "b") || (p.a === "b" && p.b === "a"));
    if (ab) expect(ab.winner).toBe("b");
    const cd = wk.pairs.find(p => [p.a, p.b].sort().join() === "c,d"); if (cd) { expect(cd.noContest).toBe(true); expect(cd.winner).toBeNull(); }
    const pts = Object.fromEntries(r.table.map(t => [t.id, t.points])); expect((pts.c ?? 0) + (pts.d ?? 0)).toBeLessThanOrEqual(3);
  });
});

describe("the guild: everyone a trader", () => {
  test("without bot builders: nine strategists", () => {
    const g = breed({ gen: 1, at: "2026-12-07T00:00", shortlists: { crypto: [], market: [] }, markets: ["BTC"], builderTryout: () => ({ fitness: 0, trades: 0, avgPct: 0, pf: 0, charts: 1 }), usedNames: [], builders: false });
    expect(g.candidates.length).toBe(9); expect(g.candidates.every(c => c.type === "strategist")).toBe(true);
  });
});

describe("the guild: Pionex-style builders and the weekly scouting (owner, 2026-12-01 later)", () => {
  test("scouted bots become builder candidates that say where they come from", () => {
    const g = breed({ gen: 2, at: "2026-12-07T00:00", shortlists: { crypto: [], market: [] }, markets: ["BTC", "ETH"], builderTryout: () => ({ fitness: 1, trades: 3, avgPct: 0.1, pf: 0, charts: 1 }), usedNames: [], builders: true,
      scouted: [{ kind: "neutral-grid", sym: "SOL", platform: "Pionex", original: "Grid Trading Bot", why: "top of the week", week: "2026-12-07" }] });
    const sc = g.candidates.filter(c => c.scout); expect(sc.length).toBe(1); expect(sc[0].scout!.platform).toBe("Pionex"); expect(sc[0].type).toBe("builder");
    const again = breed({ gen: 3, at: "2026-12-14T00:00", shortlists: { crypto: [], market: [] }, markets: ["BTC"], builderTryout: () => ({ fitness: 9, trades: 3, avgPct: 0.1, pf: 0, charts: 1 }), usedNames: [], prev: g, builders: true });
    expect(again.candidates.some(c => c.scout?.platform === "Pionex")).toBe(true);
  });
  test("only four scouted bots at a time; a hired one is replaced by the next on the bench", () => {
    const bench = ["SOL", "ETH", "BTC", "INJ", "DOGE", "XRP"].map((sym, i) => ({ name: `Scout ${i + 1}`, kind: "neutral-grid", sym, platform: "Pionex", original: "Grid", why: "trending", week: "2026-12-07" }));
    const base = { at: "2026-12-07T00:00", shortlists: { crypto: [], market: [] }, markets: ["BTC"], builderTryout: () => ({ fitness: 1, trades: 3, avgPct: 0.1, pf: 0, charts: 1 }), builders: true } as const;
    const g = breed({ ...base, gen: 2, usedNames: [], scouted: bench });
    expect(g.candidates.filter(c => c.scout).map(c => c.name)).toEqual(["Scout 1", "Scout 2", "Scout 3", "Scout 4"].filter(n => g.candidates.some(c => c.name === n)));
    expect(g.candidates.filter(c => c.scout).length).toBe(4);
    // Scout 1 is hired: the caller leaves it out of the bench and out of prev; Scout 5 takes the place.
    const prev = { ...g, candidates: g.candidates.filter(c => c.name !== "Scout 1") };
    const h = breed({ ...base, gen: 3, usedNames: ["Scout 1"], prev, scouted: bench.slice(1) });
    const names = h.candidates.filter(c => c.scout).map(c => c.name);
    expect(names).toContain("Scout 5"); expect(names).not.toContain("Scout 1"); expect(names.length).toBe(4);
    // The refill after a hire keeps everyone else (the pipeline passes every remaining candidate as kept).
    const r2 = breed({ ...base, gen: 3, usedNames: ["Scout 1"], prev, keep: prev.candidates.map(c => c.id), scouted: bench.slice(1) });
    for (const c of prev.candidates) expect(r2.candidates.some(x => x.name === c.name)).toBe(true);
    expect(r2.candidates.filter(c => c.scout).map(c => c.name)).toContain("Scout 5");
  });
});

describe("Binance for every crypto timeframe", () => {
  test("1m bars download and load for scalping; 4h is built from 1h", async () => {
    const { fetchBinance, loadScalp, loadBinance } = await import("../src/data/prices");
    const real = globalThis.fetch; const now = Date.parse("2026-12-01T10:07:30Z");
    globalThis.fetch = (async (url: string) => { const u = new URL(url); const step = ({ "1m": 60e3, "1h": 3600e3 } as Record<string, number>)[u.searchParams.get("interval")!];
      const start = +u.searchParams.get("startTime")!; const rows = []; for (let t = start, i = 0; i < 1000 && t <= now; t += step, i++) rows.push([t, "2", "2.2", "1.8", "2.1", "10"]);
      return new Response(JSON.stringify(rows), { status: 200 }); }) as typeof fetch;
    try {
      const m = await fetchBinance({ symbol: "ARB", yahoo: "", class: "crypto", binance: "ARBUSDT" } as never, "1m", now, false); expect(m.ok).toBe(true); expect(m.lastBar).toBe("2026-12-01T10:06");
      expect(loadScalp("ARB", "1m")!.source).toBe("binance 1m");
      const h = await fetchBinance({ symbol: "ARB", yahoo: "", class: "crypto" } as never, "1h", now, false); expect(h.ok).toBe(true);
      expect(loadBinance("ARB", "4h")!.bars.length).toBeGreaterThan(2000); expect(loadBinance("ARB", "4h")!.source).toBe("binance 4h (built from 1h)");
    } finally { globalThis.fetch = real; }
  });
});
