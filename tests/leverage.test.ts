import { test, expect, describe } from "bun:test";
import { tradeLeverage, newState, step, type BotState } from "../src/bot/bot";
import { rewardPeriod, rewardRow } from "../src/desk/scoreboard";
import { settings, PAPER_LEVERAGE_CEILING, LEVERAGE_CEILING } from "../src/config";
import { synthBars } from "../scripts/make-fixtures";

describe("paper competition leverage (owner, 2026-12-03: 3 to 20x, paper only)", () => {
  const lev = { min: 3, max: 20, marginPct: 20, caps: { NVDA: 10, AAA: null } };
  const pb = (pf?: number) => [{ key: "AAA@1h", id: "x", ...(pf != null ? { testPF: pf } : {}) }];
  test("leverage rises with the chart's profit factor on the newer data", () => {
    expect(tradeLeverage(lev, pb(), "AAA@1h", 0.01, false)).toBe(3);
    expect(tradeLeverage(lev, pb(0.9), "AAA@1h", 0.01, false)).toBe(3);
    expect(tradeLeverage(lev, pb(1.5), "AAA@1h", 0.01, false)).toBe(11.5);
    expect(tradeLeverage(lev, pb(2.6), "AAA@1h", 0.01, false)).toBe(20);
  });
  test("a probe trades at the minimum; the Lighter market's limit and the liquidation distance cap it", () => {
    expect(tradeLeverage(lev, pb(2.6), "AAA@1h", 0.01, true)).toBe(3);
    expect(tradeLeverage(lev, [{ key: "NVDA@1h", id: "x", testPF: 3 }], "NVDA@1h", 0.01, false)).toBe(10);
    expect(tradeLeverage(lev, pb(3), "AAA@1h", 0.04, false)).toBe(10); // 0.4 / 4% stop
    expect(tradeLeverage(lev, pb(3), "AAA@1h", 0.5, false)).toBe(1);
  });
  test("the 3:1 ceiling stays for the real-money setting; the paper ceiling is 20", () => {
    expect(LEVERAGE_CEILING).toBe(3); expect(PAPER_LEVERAGE_CEILING).toBe(20);
    expect(settings().bot.maxLeverage).toBeLessThan(3);
    expect(settings().competition.leverage!.max).toBeLessThanOrEqual(PAPER_LEVERAGE_CEILING);
  });
  test("a trade's size is leverage x margin, and the stop costs at most 40% of the margin", () => {
    const st0 = settings(); const st = { ...st0, bot: { ...st0.bot, riskPctPerTrade: 2, maxLeverage: 20, maxPositions: 8, lev: { ...lev, baseRisk: 2 } } };
    const all = synthBars(3, 900, "2026-06-01", true);
    const s: BotState = newState(250, "2000-01-01"); s.playbook = [{ key: "AAA", id: "ema_pullback", testPF: 1.5 }];
    let seen = false;
    for (let n = 400; n <= 900 && !seen; n += 2) {
      step(s, { AAA: { cls: "stock", complete: all.slice(0, n), partial: null } } as never, { AAA: ["ema_pullback"] }, st as never);
      const p = Object.values(s.positions)[0]; if (!p) continue; seen = true;
      expect(p.lev).toBeGreaterThanOrEqual(3); expect(p.lev).toBeLessThanOrEqual(20);
      const margin = (p.qty0 ?? p.qty) * p.entry / p.lev!; expect(margin).toBeGreaterThan(250 * 0.2 * 0.9); expect(margin).toBeLessThan(250 * 0.2 * 1.1);
      expect((p.qty0 ?? p.qty) * (p.legs?.risk ?? Math.abs(p.entry - p.stop))).toBeLessThanOrEqual(0.4 * margin + 1e-6);
    }
    expect(seen).toBe(true);
  });
});

describe("the two-week reward (owner, 2026-12-03: $25 a day, a bad day can be made up later)", () => {
  const rw = { from: "2026-12-04", days: 14, perDay: 25 };
  const at = (d: string, hhmm = "12:00") => Date.parse(`${d}T${hhmm}:00Z`);
  test("periods of 14 Madrid days from the start", () => {
    expect(rewardPeriod(rw, at("2026-12-03"))).toBeNull();
    expect(rewardPeriod(rw, at("2026-12-10"))).toMatchObject({ start: "2026-12-04", end: "2026-12-17", n: 0 });
    expect(rewardPeriod(rw, at("2026-12-18"))).toMatchObject({ start: "2026-12-18", end: "2026-12-31", n: 1 });
  });
  const tr = (exitDate: string, pnl: number, funding = 0) => ({ exitDate, pnl, funding }) as never;
  test("the period's closed trades count (funding taken off), a bad day made up by a good one", () => {
    const s = { startedAt: "2026-11-23", trades: [tr("2026-12-03T10:00", 99), tr("2026-12-05T10:00", -10), tr("2026-12-06T10:00", 400, 2), tr("2026-12-18T10:00", 50)] };
    const r = rewardRow(rw, s, "2026-12-04", "2026-12-17", null, at("2026-12-18"));
    expect(r).toMatchObject({ made: 388, target: 350, days: 14, behind: false });
  });
  test("a recruit's target counts only its days, and the pace says who is behind", () => {
    const s = { startedAt: "2026-12-10T08:00", trades: [tr("2026-12-10T10:00", 20)] };
    const r = rewardRow(rw, s, "2026-12-04", "2026-12-17", "2026-12-11", at("2026-12-11", "11:00")); // 12:00 in Madrid
    expect(r.target).toBe(50); expect(r.soFar).toBeCloseTo(37.5, 1); expect(r.behind).toBe(true);
    expect(rewardRow(rw, s, "2026-12-04", "2026-12-17", null, at("2026-12-18")).target).toBe(200);
  });
});

describe("the owner's deposit (2026-12-03: 1000 dollars more for the accountant)", () => {
  test("it adds to the money free to lend, is not profit, and shows in the bank statements", async () => {
    const { bankOf } = await import("../src/desk/roster"); const { bankStatements } = await import("../src/desk/scoreboard");
    const st0 = settings(); const st = { ...st0, competition: { ...st0.competition, deposits: [{ at: "2026-12-03T18:52", usd: 1000, why: "test" }] } };
    const noDep = { ...st0, competition: { ...st0.competition, deposits: [] } };
    const a = bankOf(st as never), b = bankOf(noDep as never);
    expect(a.available - b.available).toBeCloseTo(1000, 6); expect(a.profit).toBeCloseTo(b.profit, 6);
    const bs = bankStatements(st as never, [], { fired: [] } as never, 1000 + st0.competition.bankUsd);
    expect(bs.days[0].lines[0]).toMatchObject({ kind: "deposit", amount: 1000 }); expect(bs.matches).toBe(true);
  });
});
