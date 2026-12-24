// The bank's books (owner, 2026-12-24): 100,000 in the bank, 5,000 a week to hire with, every dollar on a line.
import { test, expect, describe } from "bun:test";
import { openBooks, post, rollWeek, postDeposits, readBooks, weekOf, type PlayerMoney } from "../src/bot/books";
const R = { id: "t", bankUsd: 100000, weeklyUsd: 5000 };
const P = (key: string, o: Partial<PlayerMoney> = {}): PlayerMoney => ({ key, name: key.toUpperCase(), owed: 250, working: true, lent: 250, repaid: 0, returned: 0, interest: 0, prizes: 0, lost: 0, ...o });
const thu = "2026-12-24T13:00", mon = "2026-12-28T00:05";
describe("the bank's books", () => {
  test("they open with the bank's money, the first budget, and the loans still out carried over but not lent again", () => {
    const old = [P("a"), P("b", { repaid: 100, owed: 150 }), P("gone", { owed: 0, working: false, lost: 125, repaid: 125 })]; const b = openBooks(R, thu, old); post(b, thu, old);
    expect(b.lines).toHaveLength(2); expect([b.bank, b.budget]).toEqual([95000, 5000]); const v = readBooks(b, old);
    expect(v.carried).toBe(400); expect(v.lent).toBe(0); expect(v.lost).toBe(0); expect(v.profit).toBe(0); expect(v.difference).toBe(0); expect(v.rowsAddUp).toBe(true);
  });
  test("hires come out of the budget; what players give back goes to the bank; a whole life balances by hand", () => {
    const b = openBooks(R, thu, []); post(b, thu, [P("a"), P("b")]); expect([b.bank, b.budget]).toEqual([95000, 4500]);
    const later = [P("a", { repaid: 250, returned: 30, interest: 2.5, prizes: 25, owed: 0 }), P("b", { repaid: 120, lost: 130, owed: 0, working: false })]; post(b, thu, later);
    expect(b.bank).toBe(95000 + 250 + 30 + 2.5 - 25 + 120); expect(b.budget).toBe(4500); const v = readBooks(b, later);
    expect(v.profit).toBe(30 + 2.5 - 25 - 130); expect(v.sheets.map(s => [s.key, s.back, s.result])).toEqual([["a", 282.5, 7.5], ["b", 120, -130]]); expect(v.difference).toBe(0); expect(v.lost).toBe(130);
  });
  test("running it twice writes nothing, and written lines never change", () => {
    const b = openBooks(R, thu, []); const s = [P("a", { interest: 2.5 })]; post(b, thu, s); const lines = structuredClone(b.lines); post(b, thu, s); rollWeek(b, thu); expect(b.lines).toEqual(lines);
    post(b, thu, [P("a", { interest: 5 })]); expect(b.lines.slice(0, lines.length)).toEqual(lines); expect(b.lines).toHaveLength(lines.length + 1);
  });
  test("a firing the owner undid is a new correction line, and the loss is no longer counted", () => {
    const b = openBooks(R, thu, []); post(b, thu, [P("a", { repaid: 200, lost: 50, owed: 0, working: false })]); const back = [P("a")]; post(b, thu, back); const v = readBooks(b, back);
    expect(b.lines.at(-1)).toMatchObject({ kind: "correction", bank: -200, lost: -50 }); expect(b.bank).toBe(95000); expect(v.lost).toBe(0); expect(v.profit).toBe(0); expect(v.difference).toBe(0);
  });
  test("on Monday (Madrid) the unspent budget returns and a new one is given, once, also after weeks away", () => {
    const b = openBooks(R, thu, []); post(b, thu, [P("a")]); rollWeek(b, "2026-12-27T22:59"); expect(b.budget).toBe(4750); rollWeek(b, "2026-12-27T23:00"); expect([b.bank, b.budget, b.week]).toEqual([94750, 5000, "2026-12-28"]);
    rollWeek(b, mon); expect(b.lines.filter(l => l.kind === "budget")).toHaveLength(2); rollWeek(b, "2027-01-20T10:00"); expect([b.bank, b.budget, b.week]).toEqual([94750, 5000, "2027-01-18"]);
    expect(weekOf("2026-12-27T22:59")).toBe("2026-12-21");
  });
  test("a nearly empty bank gives only what it has, never more", () => {
    const b = openBooks({ id: "t", bankUsd: 6000, weeklyUsd: 5000 }, thu, []); post(b, thu, Array.from({ length: 20 }, (_, i) => P(`p${i}`))); rollWeek(b, mon); expect([b.bank, b.budget]).toEqual([0, 1000]);
  });
  test("a later deposit is added once and is not profit; older deposits stay in the old books", () => {
    const b = openBooks(R, thu, []); const d = [{ at: "2026-12-16T06:55", usd: 2000, why: "old" }, { at: "2026-12-30T10:00", usd: 700, why: "new" }]; postDeposits(b, mon, d); postDeposits(b, mon, d);
    expect(b.bank).toBe(95700); expect(readBooks(b, []).profit).toBe(0);
  });
});
