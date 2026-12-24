// The audit of 2026-12-24: honest fills for the ready-made engines, the price tape, own-money boldness, and candidates
// taught by the desk's own record.
import { test, expect, describe } from "bun:test";
import { runEvil, runAngel } from "../src/bot/evil";
import { extendTape, insideHours, tapeOpts } from "../src/desk/tape";
import { tradeLeverage } from "../src/bot/bot";
import { breed, describeStrategist, type StrategistGenes } from "../src/bot/guild";
import type { Shortlist } from "../src/core/select";
import type { Bar } from "../src/core/strategies";
const at = (i: number) => new Date(Date.parse("2026-11-01T00:00:00Z") + i * 3600e3).toISOString().slice(0, 16);
const spec = { kind: "trailing" as const, sym: "T", since: "2026-11-03T00:00", recruit: 1 }; const O = { grant: 250, leverage: 1, costBps: 10 };
// A coin toss: 5-minute steps with no edge at all (seeded), joined into hours. Whatever a rule makes here is not skill.
let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const fine: Bar[] = []; { let p = 100; for (let i = 0; i < 900 * 12; i++) { const o = p; p *= 1 + (rnd() - 0.5) * 0.012; const c = p; fine.push({ d: new Date(Date.parse("2026-11-01T00:00:00Z") + i * 3e5).toISOString().slice(0, 16), o, c, h: Math.max(o, c), l: Math.min(o, c), v: 1 }); } }
const chop: Bar[] = Array.from({ length: 900 }, (_, i) => { const w = fine.slice(i * 12, i * 12 + 12); return { d: at(i), o: w[0].o, c: w[11].c, h: Math.max(...w.map(b => b.h)), l: Math.min(...w.map(b => b.l)), v: 1 }; });
const inside = insideHours([{ bars: fine, perHour: 12 }]);

describe("honest fills", () => {
  test("on a coin toss the old guess 'made' money; the real order of prices does not", () => {
    const P = { ...O, rebound: 0.01, trail: 0.02 }; const guess = runEvil(chop, spec, { ...P, honestFrom: "2099-01-01T00:00" }), real = runEvil(chop, spec, { ...P, inside }), worst = runEvil(chop, spec, P);
    expect(guess.index).toBeGreaterThan(real.index * 1.5); expect(real.index).toBeLessThan(110); expect(worst.index).toBeLessThan(guess.index);
  });
  test("after a gap a trailing sell fills at the open, never at the price it missed", () => {
    const bars: Bar[] = Array.from({ length: 80 }, (_, i) => { const p = i < 60 ? 100 : i < 70 ? 100 + (i - 59) * 1.5 : 90; return { d: at(i), o: p, c: p, h: p, l: p, v: 1 }; });
    const r = runEvil(bars, { ...spec, since: at(40) }, { ...O, trail: 0.03 }); const t = r.closed.find(x => x.side === "long")!;
    expect(t.exit).toBe(90); const old = runEvil(bars, { ...spec, since: at(40) }, { ...O, trail: 0.03, honestFrom: "2099-01-01T00:00" }).closed.find(x => x.side === "long")!; expect(old.exit).toBeGreaterThan(110);
  });
  test("hours booked before the switch keep their result; only later hours change", () => {
    const sw = at(400); const mixed = runEvil(chop, spec, { ...O, honestFrom: sw }), before = runEvil(chop.slice(0, 400), spec, { ...O, honestFrom: "2099-01-01T00:00" });
    const cut = (r: typeof mixed) => r.closed.filter(t => t.exitDate < sw && t.reason !== "x").map(t => t.pnl.toFixed(4)).join(); expect(cut(mixed)).toBe(cut(before));
    expect(mixed.closed.length).toBeGreaterThan(before.closed.length);
  });
});
describe("the price tape", () => {
  const five = (h: string): Bar[] => Array.from({ length: 12 }, (_, k) => ({ d: `${h.slice(0, 13)}:${String(k * 5).padStart(2, "0")}`, o: 100 + k, c: 101 + k, h: 102 + k, l: 99 + k, v: 1 }));
  test("hours are only added; a changed source, cost or funding never rewrites the past", () => {
    const now = Date.parse(at(20) + ":00Z"); const x = { sym: "T", inside: insideHours([{ bars: five(at(20)), perHour: 12 }]), costBps: 10, funding: 0.0001 };
    const a = extendTape(null, { ...x, hours: chop.slice(0, 20), now }); expect(a.bars).toHaveLength(20); expect(a.honestFrom).toBe(at(20));
    const b = extendTape(a, { ...x, hours: chop.slice(10, 21).map(q => ({ ...q, o: q.o * 2 })), costBps: 40, funding: 9, now: now + 3600e3 });
    expect(b.bars.slice(0, 20)).toEqual(a.bars); expect(b.bars).toHaveLength(21); const o = tapeOpts(b);
    expect(o.inside(at(20))).toHaveLength(48); expect(o.costAt(at(5))).toBe(10); expect(o.costAt(at(20))).toBe(40); expect(o.fundingPerHour(Date.parse(at(6) + ":00Z"))).toBe(0.0001);
    expect(extendTape(b, { ...x, hours: chop.slice(0, 21), now: now + 3600e3 })).toEqual(b); // same data, nothing changes
  });
  test("an hour waits for its 5-minute candles, but not for ever", () => {
    const now = Date.parse(at(20) + ":00Z"); const x = { sym: "T", inside: () => null, costBps: 10, funding: 0 }; const a = extendTape(null, { ...x, hours: chop.slice(0, 20), now });
    expect(extendTape(a, { ...x, hours: chop.slice(0, 21), now: now + 3600e3 }).bars).toHaveLength(20); expect(extendTape(a, { ...x, hours: chop.slice(0, 24), now: now + 4 * 3600e3 }).bars).toHaveLength(21 + 1);
  });
  test("a Good's weekly lesson after the switch is chosen with honest fills", () => {
    const honest = runAngel(chop, spec, { ...O, inside }, "Evil", spec.since), guess = runAngel(chop, spec, { ...O, inside, honestFrom: "2099-01-01T00:00" }, "Evil", spec.since);
    expect(honest.lessons.length).toBeGreaterThan(2); expect(honest.index).toBeLessThan(guess.index); expect(honest.index).toBeLessThan(120);
  });
});
test("own money: a proven chart gets more leverage, never above the maximum, the market's limit or the stop's", () => {
  const pb = [{ key: "BTC@1h", id: "x", testPF: 1.5 }]; const lev = { min: 3, max: 20, marginPct: 20 };
  const loan = tradeLeverage(lev, pb, "BTC@1h", 0.01, false), own = tradeLeverage({ ...lev, boost: 1.25 }, pb, "BTC@1h", 0.01, false);
  expect(Math.abs(own - loan * 1.25)).toBeLessThan(0.11); expect(tradeLeverage({ ...lev, boost: 2 }, [{ key: "BTC@1h", id: "x", testPF: 3 }], "BTC@1h", 0.001, false)).toBe(20);
  expect(tradeLeverage({ ...lev, boost: 2 }, pb, "BTC@1h", 0.1, false)).toBe(4); expect(tradeLeverage({ ...lev, boost: 2, caps: { BTC: 5 } }, pb, "BTC@1h", 0.001, false)).toBe(5); expect(tradeLeverage({ ...lev, boost: 2 }, pb, "BTC@1h", 0.01, true)).toBe(3);
});
test("the guild: one fade specialist per world, try-outs on the entry charts only, no Big targets, no ADX-only newcomers", () => {
  const sl: Shortlist = { pickedAt: "", testShare: 0.3, maxStrategies: 6, charts: 1, chosen: [], candidates: ["supertrend", "ma_cross_short", "bollinger_dip_short"].map(id => ({ id, name: id, side: "long", pickPass: 1, pickTested: 1, pickMedianPF: 1, testTrades: 9, testPF: 2, testAvgPct: 1, chosen: true, why: "", charts: ["A@1h", "B@5m", "C@4h"].map(key => ({ key, testTrades: 9, testPF: 2, testAvgPct: 1 })) })) };
  const x = { gen: 1, at: "2026-12-24T12:00", shortlists: { crypto: [sl], market: [sl] }, markets: [], builderTryout: () => ({ fitness: 0, trades: 0, avgPct: 0, pf: 0, charts: 0 }), usedNames: [], bold: true, fade: (w: string) => ({ fitness: w === "crypto" ? 5 : 3, trades: 40, avgPct: 1, pf: 2, charts: 18 }), entry: ["1h"] };
  const g = breed(x); const S = g.candidates.filter(c => c.type === "strategist"); const gene = (c: typeof S[number]) => c.genes as StrategistGenes;
  expect(S).toHaveLength(6); expect(S.filter(c => gene(c).fade).map(c => gene(c).world).sort()).toEqual(["crypto", "market"]);
  for (const c of S) { expect(c.style).not.toContain("style-tp-far"); if (!gene(c).fade) { expect(gene(c).adx).not.toBe("only"); expect(c.tryout.playbook!.every(p => p.key.endsWith("@1h"))).toBe(true); } else expect(c.tryout.trades).toBe(40); }
  expect(describeStrategist(gene(S.find(c => gene(c).fade)!))).toContain("fade specialist"); expect(breed(x)).toEqual(g);
  const next = breed({ ...x, gen: 2, prev: g }); expect(next.candidates.filter(c => c.type === "strategist" && gene(c).fade)).toHaveLength(2);
});
