// The books (owner, 2026-12-24: "restart all the accountant and bank accounts, give the bank 100.000 and the accountant
// 5000 each week to hire new trainees. Keep a tight book about spend and the give back from the users").
// Two accounts. The BANK holds the owner's money: it opens with `bankUsd`, gives the accountant a hiring budget every
// Monday (Madrid) and receives everything the players give back. The ACCOUNTANT'S BUDGET pays only new loans; what is not
// spent by Sunday returns to the bank, so a budget never piles up. Prizes come out of the bank.
// Every movement is a numbered line that is never changed: at each trading check the players' running totals are compared
// with what is already written, and only the difference becomes new lines. Money that has to be taken back (a firing the
// owner undid) is a new "correction" line. Pretend money. Pure: nothing here reads files or the clock.
import { madridDay } from "./accountant";
export interface BooksRules { /** Names these books; a new value closes them and opens new ones. */ id: string; bankUsd: number; weeklyUsd: number }
/** One player's running totals since it was hired (USD). */
export interface Totals { lent: number; repaid: number; returned: number; interest: number; prizes: number; lost: number }
export interface PlayerMoney extends Totals { key: string; name: string; owed: number; working: boolean }
export type LineKind = "open" | "budget" | "unspent" | "deposit" | "loan" | "repay" | "profit" | "interest" | "prize" | "lost" | "correction";
export interface Line { n: number; d: string; kind: LineKind; key?: string; who: string; /** Change of the bank's balance and of the accountant's budget. */ bank: number; budget: number; /** Loan written off (no money moves). */ lost?: number; bankAfter: number; budgetAfter: number; text: string }
export interface Books { id: string; openedAt: string; start: number; weekly: number; bank: number; budget: number; week: string; lines: Line[]; seen: Record<string, Totals>; names: Record<string, string>;
  /** Loans still out when the books opened, per player: their repayments count here, but lending them is in the old books. */ carried: Record<string, number>;
  deposits: string[]; /** The closed books, as they stood. */ previous: unknown[] }
const FIELDS = ["lent", "repaid", "returned", "interest", "prizes", "lost"] as const;
const c2 = (x: number) => Math.round(x * 100) / 100; const usd = (x: number) => `$${x.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
const zero = (): Totals => ({ lent: 0, repaid: 0, returned: 0, interest: 0, prizes: 0, lost: 0 });
const totals = (p: Totals): Totals => Object.fromEntries(FIELDS.map(f => [f, c2(p[f])])) as unknown as Totals;
/** The Monday of a moment's Madrid week, "YYYY-MM-DD". */
export function weekOf(d: string): string { const t = new Date(madridDay(d) + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10); }
function add(b: Books, d: string, kind: LineKind, who: string, bank: number, budget: number, text: string, more: { key?: string; lost?: number } = {}) {
  b.bank = c2(b.bank + bank); b.budget = c2(b.budget + budget); b.lines.push({ n: b.lines.length + 1, d, kind, ...more, who, bank: c2(bank), budget: c2(budget), bankAfter: b.bank, budgetAfter: b.budget, text });
}
function giveBudget(b: Books, d: string) { const give = Math.min(b.weekly, Math.max(0, b.bank)); b.week = weekOf(d); add(b, d, "budget", "The accountant", -give, give, `Hiring budget for the week of ${b.week}: ${usd(give)}.`); }
export function openBooks(r: BooksRules, d: string, players: PlayerMoney[], previous: unknown[] = []): Books {
  const b: Books = { id: r.id, openedAt: d, start: r.bankUsd, weekly: r.weeklyUsd, bank: 0, budget: 0, week: "", lines: [], seen: {}, names: {}, carried: {}, deposits: [], previous };
  for (const p of players) { b.seen[p.key] = totals(p); b.names[p.key] = p.name; if (p.owed > 0.005) b.carried[p.key] = c2(p.owed); }
  const out = Object.values(b.carried).reduce((t, x) => t + x, 0);
  add(b, d, "open", "The owner", r.bankUsd, 0, `New books: the bank opens with ${usd(r.bankUsd)}.${out ? ` ${Object.keys(b.carried).length} players still owe ${usd(out)} from the old books; what they pay back comes in here.` : ""}`);
  giveBudget(b, d); return b;
}
/** Monday: the unspent budget goes back to the bank and a new one is given. Nothing happens inside the same week. */
export function rollWeek(b: Books, d: string) { if (weekOf(d) <= b.week) return; if (b.budget > 0) add(b, d, "unspent", "The accountant", b.budget, -b.budget, `Unspent hiring budget of the week of ${b.week} back in the bank: ${usd(b.budget)}.`); giveBudget(b, d); }
/** Money the owner adds later (competition.deposits after the opening), once each. */
export function postDeposits(b: Books, d: string, deposits: { at: string; usd: number; why: string }[]) {
  for (const x of deposits) { if (x.at < b.openedAt || b.deposits.includes(x.at)) continue; b.deposits.push(x.at); add(b, d, "deposit", "The owner", x.usd, 0, `The owner added ${usd(x.usd)} to the bank${x.why ? `: ${x.why}` : ""}.`); } }
/** Write what changed since the last time. Running it twice on the same totals writes nothing. */
export function post(b: Books, d: string, players: PlayerMoney[]) {
  const here = new Set(players.map(p => p.key));
  const gone = Object.keys(b.seen).filter(k => !here.has(k) && FIELDS.some(f => b.seen[k][f] !== 0)).map(k => ({ ...zero(), key: k, name: b.names[k] ?? k, owed: 0, working: false }));
  for (const p of [...players, ...gone]) { const now = totals(p), old = b.seen[p.key] ?? zero(); const m = (f: keyof Totals) => c2(now[f] - old[f]); const k = { key: p.key }; b.names[p.key] = p.name;
    const lent = m("lent"), repaid = m("repaid"), profit = m("returned"), interest = m("interest"), prize = m("prizes"), lost = m("lost");
    if (lent > 0) add(b, d, "loan", p.name, 0, -lent, `${p.name} was hired with a loan of ${usd(lent)}.`, k);
    if (repaid > 0) add(b, d, "repay", p.name, repaid, 0, `${p.name} paid back ${usd(repaid)} of its loan${p.working ? `; ${p.owed > 0.005 ? `${usd(p.owed)} still owed` : "the loan is repaid"}` : " when it stopped"}.`, k);
    if (profit > 0) add(b, d, "profit", p.name, profit, 0, `${p.name} gave ${usd(profit)} of profit to the bank.`, k);
    if (interest > 0) add(b, d, "interest", p.name, interest, 0, `${p.name} paid ${usd(interest)} of interest.`, k);
    if (prize > 0) add(b, d, "prize", p.name, -prize, 0, `Prize or reward of ${usd(prize)} paid to ${p.name}.`, k);
    if (lost > 0) add(b, d, "lost", p.name, 0, 0, `${p.name} stopped: ${usd(lost)} of its loan is lost.`, { ...k, lost });
    // Anything that went down is a new line that says so; the first line stays as it was written.
    const back = c2(Math.min(0, repaid) + Math.min(0, profit) + Math.min(0, interest) - Math.min(0, prize) - Math.min(0, lent)), lossBack = Math.min(0, lost);
    if (back !== 0 || lossBack) add(b, d, "correction", p.name, back, 0, `Correction for ${p.name}: ${back ? `${back > 0 ? "+" : "-"}${usd(Math.abs(back))} in the bank` : ""}${back && lossBack ? "; " : ""}${lossBack ? `${usd(-lossBack)} is no longer counted as lost` : ""} (its account was restored or worked out again).`, { ...k, ...(lossBack ? { lost: lossBack } : {}) });
    b.seen[p.key] = now; }
}
export interface Sheet { key: string; name: string; working: boolean; carried: number; lent: number; prizes: number; repaid: number; profit: number; interest: number; back: number; owed: number; lost: number; /** Given back + still owed - received. */ result: number }
/** The books as shown and checked: totals, one sheet per player, one row per week, and whether everything adds up. */
export function readBooks(b: Books, players: PlayerMoney[]) {
  const first = (k: string) => b.carried[k] ?? 0; const by = new Map(players.map(p => [p.key, p])); const keys = new Set([...Object.keys(b.carried), ...b.lines.map(l => l.key).filter((k): k is string => !!k)]);
  const sum = (k: string, kind: LineKind, f: (l: Line) => number) => c2(b.lines.filter(l => l.key === k && l.kind === kind).reduce((t, l) => t + f(l), 0));
  const sheets: Sheet[] = [...keys].map(k => { const p = by.get(k); const carried = first(k), lent = sum(k, "loan", l => -l.budget), repaid = sum(k, "repay", l => l.bank), profit = sum(k, "profit", l => l.bank), interest = sum(k, "interest", l => l.bank), prizes = sum(k, "prize", l => -l.bank), fix = sum(k, "correction", l => l.bank);
    const lost = c2(b.lines.filter(l => l.key === k).reduce((t, l) => t + (l.lost ?? 0), 0)), owed = c2(p?.owed ?? 0), back = c2(repaid + profit + interest + fix);
    return { key: k, name: p?.name ?? b.names[k] ?? k, working: !!p?.working, carried, lent, prizes, repaid, profit, interest, back, owed, lost, result: c2(back + owed - carried - lent - prizes) }; }).sort((x, y) => y.result - x.result || (x.name < y.name ? -1 : 1));
  const tot = (kind: LineKind, f: (l: Line) => number) => c2(b.lines.filter(l => l.kind === kind).reduce((t, l) => t + f(l), 0));
  const weeks = [...new Set(b.lines.map(l => weekOf(l.d)))].map(w => { const ls = b.lines.filter(l => weekOf(l.d) === w), s = (kinds: LineKind[], f: (l: Line) => number) => c2(ls.filter(l => kinds.includes(l.kind)).reduce((t, l) => t + f(l), 0));
    return { week: w, budget: s(["budget"], l => l.budget), hires: ls.filter(l => l.kind === "loan").length, spent: s(["loan"], l => -l.budget), back: s(["repay", "profit", "interest", "correction"], l => l.bank), prizes: s(["prize"], l => -l.bank), lost: c2(ls.reduce((t, l) => t + (l.lost ?? 0), 0)), bankAfter: ls.at(-1)!.bankAfter, budgetLeft: ls.at(-1)!.budgetAfter }; }).reverse();
  let bank = 0, budget = 0; const rows = b.lines.every((l, i) => { bank = c2(bank + l.bank); budget = c2(budget + l.budget); return l.n === i + 1 && l.bankAfter === bank && l.budgetAfter === budget; });
  const carried = c2(Object.values(b.carried).reduce((t, x) => t + x, 0)), lent = tot("loan", l => -l.budget), lost = c2(b.lines.reduce((t, l) => t + (l.lost ?? 0), 0)), owed = c2(players.reduce((t, p) => t + p.owed, 0)), deposits = tot("deposit", l => l.bank);
  const profit = c2(b.bank + b.budget + owed - b.start - deposits - carried); const sheetSum = c2(sheets.reduce((t, s) => t + s.result, 0));
  return { sheets, weeks, carried, lent, repaid: tot("repay", l => l.bank), returned: tot("profit", l => l.bank), interest: tot("interest", l => l.bank), prizes: tot("prize", l => -l.bank), corrections: tot("correction", l => l.bank), deposits, lost, owed, profit,
    /** Every line adds up to the balances, and the players' sheets add up to the profit (a cent a player of rounding). */ rowsAddUp: rows && bank === b.bank && budget === b.budget, difference: c2(sheetSum - profit) };
}
