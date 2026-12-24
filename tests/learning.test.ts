// Learning and evolution (owner, 2026-12-24): the desk's memory of its closed trades, and children of the traders that made money.
import { test, expect, describe } from "bun:test";
import { remember, winners, mistakes, type Memory } from "../src/bot/memory";
import { heirsOf, childOf, breed, NAMES, type Heir, type StrategistGenes } from "../src/bot/guild";
import { GENES, styleOf } from "../src/bot/genes";
const now = Date.parse("2026-12-24T12:00:00Z"); const day = (n: number, h = 0) => new Date(now - n * 864e5 + h * 3600e3).toISOString().slice(0, 16);
const part = (symbol: string, strategyId: string, n: number, pnl: number, over = {}) => ({ symbol, strategyId, entryDate: day(n), exitDate: day(n, 5), entry: 100, qty: 1, pnl, ...over });
const all = () => true;
describe("the desk's memory", () => {
  test("ten players in the same trade are one lesson; the parts of a trade are added; running twice changes nothing", () => {
    const p = (name: string) => ({ name, open: [], trades: [part("BTC@1h", "a", 2, 1, { qty: 0.5 }), part("BTC@1h", "a", 2, -3, { qty: 0.5, exitDate: day(2, 9) })] });
    const m = remember({ trades: [] }, Array.from({ length: 10 }, (_, i) => p(`P${i}`)), all, now); expect(m.trades).toHaveLength(1); expect(m.trades[0].pct).toBeCloseTo(-2); expect(m.trades[0].by).toHaveLength(10); expect(m.trades[0].exit).toBe(day(2, 9));
    expect(remember(m, [p("P0")], all, now)).toEqual(m);
  });
  test("open trades, random twins, other charts and old trades are left out; a player who left stays remembered", () => {
    const m0 = remember({ trades: [] }, [{ name: "Gone", open: [], trades: [part("ETH@1h", "a", 5, 2)] }], all, now);
    const m = remember(m0, [{ name: "X", open: [`BTC@1h|${day(1)}`], trades: [part("BTC@1h", "a", 1, 2), part("SOL@1h", "random|SOL@1h|a|0.1", 3, 2), part("SOL@1m", "a", 3, 2), part("SOL@1h", "a", 90, 2)] }], k => k.endsWith("@1h"), now);
    expect(m.trades.map(t => t.key)).toEqual(["ETH@1h"]); expect(m.trades[0].by).toEqual(["Gone"]);
  });
  test("winners need 10 different trades; mistakes need 3 and go away when the pair recovers", () => {
    const win = Array.from({ length: 10 }, (_, i) => part(`S${i}@1h`, "good", i + 1, i % 3 ? 3 : -1)); const lose = [1, 2, 3].map(n => part("SOL@1h", "bad", n, -2));
    let m: Memory = remember({ trades: [] }, [{ name: "Ana", open: [], trades: [...win, ...lose] }], all, now);
    expect(winners(m, now).map(w => w.what)).toEqual(["good"]); expect(winners(m, now)[0].by).toEqual(["Ana"]); expect(mistakes(m, now).map(w => w.what)).toEqual(["SOL@1h|bad"]);
    expect(winners({ trades: m.trades.filter(t => t.key !== "S9@1h") }, now)).toHaveLength(0);
    m = remember(m, [{ name: "Ben", open: [], trades: [part("SOL@1h", "bad", 0.5, 9)] }], all, now); expect(mistakes(m, now)).toHaveLength(0);
  });
});
describe("inheritance", () => {
  const g = (o: Partial<StrategistGenes> = {}): StrategistGenes => ({ side: "both", family: "trend", adx: "never", speed: "intraday", world: "crypto", ...o });
  const A: Heir = { name: "Aria", genes: g({ side: "short", adx: "only" }), style: ["style-risk-bold", "style-tp-far"], line: 1, returnPct: 12, trades: 90 }, B: Heir = { name: "Luc", genes: g({ world: "market", family: "any" }), style: ["new-trail-2.5"], line: 2, returnPct: 6, trades: 300 };
  test("only traders with 20 real trades and a profit have children", () => {
    expect(heirsOf([A, B, { ...A, name: "Lucky", trades: 3, returnPct: 90 }, { ...A, name: "Loser", returnPct: -5 }]).map(h => h.name)).toEqual(["Aria", "Luc"]);
  });
  test("a child has only its parents' characteristics, at most one invented gene, one per group, and never Big targets", () => {
    let k = 1; const r = () => { k = (k * 16807) % 2147483647; return k / 2147483647; }; let invented = 0;
    for (let i = 0; i < 200; i++) { const c = childOf(A, B, r); expect(["short", "both"]).toContain(c.genes.side); expect(["trend", "any"]).toContain(c.genes.family); expect(c.genes.adx).not.toBe("only"); expect(c.style).not.toContain("style-tp-far");
      const groups = c.style.map(id => GENES.find(x => x.id === id)!.group); expect(new Set(groups).size).toBe(groups.length); for (const s of c.style) expect([...A.style, ...B.style, ...c.invented]).toContain(s); expect(c.invented.length).toBeLessThanOrEqual(1); invented += c.invented.length; }
    expect(invented).toBeGreaterThan(60); expect(invented).toBeLessThan(140);
  });
  test("a generation has two children one step further, and an inventor; the PC and GitHub breed the same", () => {
    const x = { gen: 5, at: "2026-12-24T12:00", shortlists: { crypto: [], market: [] }, markets: [], builderTryout: () => ({ fitness: 0, trades: 0, avgPct: 0, pf: 0, charts: 0 }), usedNames: [], bold: true, heirs: heirsOf([A, B]) };
    const one = breed(x); expect(breed(x)).toEqual(one); const kids = one.candidates.filter(c => c.parents); expect(kids).toHaveLength(2); for (const c of kids) { expect(c.line).toBe(3); expect(c.parents!.every(p => ["Aria", "Luc"].includes(p))).toBe(true); }
    const inv = one.candidates.filter(c => !c.parents && c.invented); expect(inv).toHaveLength(1); expect(inv[0].line).toBe(1); expect(inv[0].style).toEqual(inv[0].invented!);
    const two = breed({ ...x, gen: 6, prev: one, keep: kids.map(c => c.id) }); expect(two.candidates.find(c => c.id === kids[0].id)).toMatchObject({ parents: kids[0].parents, line: 3 });
  });
  test("no two candidates of a generation share a name, even when every name was used before", () => {
    const x = { gen: 4, at: "2026-12-24T12:00", shortlists: { crypto: [], market: [] }, markets: ["BTC"], builderTryout: () => ({ fitness: 0, trades: 0, avgPct: 0, pf: 0, charts: 0 }), usedNames: [], bold: true, heirs: heirsOf([A, B]) };
    for (let gen = 4; gen < 60; gen++) { const names = breed({ ...x, gen, usedNames: NAMES }).candidates.map(c => c.name); expect(new Set(names).size).toBe(names.length); }
  });
  test("invented genes really change how a trader trades, and never aim further than 1.1x", () => {
    expect(styleOf(["new-risk-2.25", "new-trail-2.5", "new-tp-0.85", "new-fast-1.5"])).toMatchObject({ riskPct: 2.25, trailAtr: 2.5, tpScale: 0.85, fastR: 1.5 }); expect(styleOf([])).toMatchObject({ riskPct: null, trailAtr: null, tpScale: 1, fastR: 1 });
    expect(Math.max(...GENES.filter(x => x.group === "tp" && x.val).map(x => x.val!))).toBeLessThanOrEqual(1.1);
  });
});
