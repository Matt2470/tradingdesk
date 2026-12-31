// scoreboard.ts: split out of src/pipeline.ts (audit 2026-12-01), moved verbatim.
import { join } from "node:path";
import { P, settings, readJson, writeJson, type Settings, type CompetitionBot } from "../config";
import { stopLine, newAccountant, standings, madridMonth, addBonus, tierOf, tierName, toNextTier, isBadge, inWeekendPause, TIER_NAMES, type Accountant } from "../bot/accountant";
import { type PlaybookPair } from "../core/select";
import { underlying, type BotState } from "../bot/bot";
import { unitHash } from "../bot/bot";
import { deskCheck, GUARD_BY_TIER, type DeskState } from "../bot/desk";
import { readApprovals, weeklyReports, dailyReports, mondayOf, ANSWERS, isSent, type ReportBot } from "../bot/office";
import { angelName } from "../bot/evil";
import { thoughtOf, tauntOf, characterOf, CHARACTER_TEXT } from "../bot/voice";
import { xpOf, erasOf, deedsOf, DEED_FAME } from "../bot/fame";
import { DEVIL_TEXT, ANGEL_TEXT, BRANCHES, evolve, pointsOf, spentOf, preference, canTake, GENES, type GeneStats, type GeneStore } from "../bot/genes";
import { loadBot, refresh, timeframes, freeTrading } from "../pipeline";
import { COMPETITION, DESK, GENOMES, LEAGUE, OFFICE, RUNS, Roster, TWINS, bankOf, botFiles, competitors, deskFull, participants, readRoster, rulesOf, workingPlayers } from "./roster";
import { botView, madridDay, wholeTrades } from "./views";
/** Month standings from the bots' own ledgers (badges, then % return, then fewest saves). */
function monthTable(states: { b: CompetitionBot; s: BotState }[], month: string) {
  return standings(states.map(({ b, s }) => ({ id: b.id, row: s.accountant?.months[month] })));
}
/** Before the bots trade: pay any finished month's prize, and find who is last this month (hungry: more charts to catch up). */
export function leagueDuties(st: Settings, now: number): Set<string> {
  const states = participants(st).map(b => ({ b, s: loadBot(b, st, now) })); // monthly prizes and "hungry": the participants (hired evil twins are guests)
  const league = readJson<{ prizes: Record<string, string | null> }>(LEAGUE(), { prizes: {} }); const month = madridMonth(new Date(now).toISOString().slice(0, 16)); let changed = false;
  const past = [...new Set(states.flatMap(x => Object.keys(x.s.accountant?.months ?? {})))].filter(m => m < month && !(m in league.prizes)).sort();
  for (const m of past) {
    const top = monthTable(states, m)[0]; const row = states.find(x => x.b.id === top?.id);
    const earned = top && (top.trades > 0 || top.badges > 0) && row?.s.accountant && !row.s.fired;
    league.prizes[m] = earned ? top.id : null; changed = true;
    // "We cannot lose money": a prize is paid only out of the accountant's own profit, never out of the money it started with.
    if (earned && st.competition.monthlyPrize > 0 && bankOf(st).profit >= st.competition.monthlyPrize) { addBonus(row!.s.accountant!, new Date(now).toISOString().slice(0, 16), st.competition.monthlyPrize, `for winning ${m}`); row!.s.cash += st.competition.monthlyPrize; row!.s.log.push({ d: new Date(now).toISOString().slice(0, 16), msg: `Won ${m}: the accountant paid a ${st.competition.monthlyPrize} USD prize into its account.` }); writeJson(botFiles(row!.b.id).state, row!.s); }
  }
  if (changed) writeJson(LEAGUE(), league);
  // Hungry: last this month and clearly behind the leader (a badge fewer, or half a point of % return).
  const table = monthTable(states, month); const lead = table[0]; const last = table.at(-1);
  const hungry = new Set<string>();
  if (lead && last && lead.id !== last.id && (lead.badges > last.badges || lead.returnPct - last.returnPct >= 0.5)) hungry.add(last.id);
  return hungry;
}
/** The two-week reward (owner, 2026-12-03: "everyone must do at least 25 dollars a day, and after 2 weeks we give them the
 *  bonus"; "a bad day can be made up later"). Periods of `days` Madrid days from `from`. A player's result is the money
 *  its whole trades closed in the period made (profit after costs, funding taken off); the target is perDay for every day
 *  it was hired in the period (so a recruit's target is smaller). Pure: the caller pays. */
const addDay = (day: string, n: number) => new Date(Date.parse(day + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const MADRID_HOUR = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit", hour12: false });
const exitDay = (d: string) => madridDay(d.length === 10 ? d + "T12:00" : d.slice(0, 16));
export function rewardPeriod(rw: { from: string; days: number }, now: number) {
  const today = madridDay(new Date(now).toISOString().slice(0, 16)); if (today < rw.from) return null;
  const n = Math.floor((Date.parse(today + "T12:00:00Z") - Date.parse(rw.from + "T12:00:00Z")) / (rw.days * 864e5)); const start = addDay(rw.from, n * rw.days);
  return { start, end: addDay(start, rw.days - 1), today, n };
}
export function rewardRow(rw: { perDay: number }, s: Pick<BotState, "trades" | "startedAt">, start: string, end: string, today: string | null, now: number) {
  const made = s.trades.filter(t => { const d = exitDay(t.exitDate); return d >= start && d <= end; }).reduce((x, t) => x + t.pnl - (t.funding ?? 0), 0);
  const hired = madridDay(s.startedAt.length === 10 ? s.startedAt + "T00:00" : s.startedAt.slice(0, 16)); const first = hired > start ? hired : start;
  const last = today && today < end ? today : end; const days = first > last ? 0 : Math.round((Date.parse(last + "T12:00:00Z") - Date.parse(first + "T12:00:00Z")) / 864e5) + 1;
  const target = rw.perDay * days;
  // Pace: the days already over, plus the part of today gone by (Madrid clock).
  let soFar = target; if (today && today >= first && today <= end) { const [h, m] = MADRID_HOUR.format(new Date(now)).split(":").map(Number); soFar = rw.perDay * (days - 1 + (h * 60 + m) / 1440); }
  return { made: +made.toFixed(2), target: +target.toFixed(2), soFar: +soFar.toFixed(2), days, behind: made < soFar - 0.005 };
}
interface RewardLedger { [start: string]: { end: string; rows: { id: string; name: string; made: number; target: number; won: boolean }[]; paid: string[]; owed: string[] } }
/** Settles finished periods (a bonus to everyone who reached the target, paid only out of the accountant's profit, owed
 *  until then) and returns who is behind the pace now: they get behindExtraCharts more charts. */
export function rewardDuties(st: Settings, now: number): Set<string> {
  const rw = st.competition.reward; const behind = new Set<string>(); if (!rw) return behind;
  const cur = rewardPeriod(rw, now); if (!cur) return behind;
  const states = participants(st).map(b => ({ b, s: loadBot(b, st, now) }));
  const league = readJson<{ prizes: Record<string, string | null>; rewards?: RewardLedger }>(LEAGUE(), { prizes: {} }); const led = league.rewards ??= {}; let changed = false;
  for (let k = 0; k < cur.n; k++) { const start = addDay(rw.from, k * rw.days); if (led[start]) continue; const end = addDay(start, rw.days - 1);
    const rows = states.filter(x => !x.s.fired).map(x => { const r = rewardRow(rw, x.s, start, end, null, now); return { id: x.b.id, name: x.b.name, made: r.made, target: r.target, won: r.days > 0 && r.made >= r.target }; });
    led[start] = { end, rows, paid: [], owed: rows.filter(r => r.won).map(r => r.id) }; changed = true; }
  const stamp = new Date(now).toISOString().slice(0, 16);
  for (const [start, p] of Object.entries(led).sort()) for (const id of [...p.owed]) {
    const row = states.find(x => x.b.id === id); if (!row?.s.accountant || row.s.fired) continue;
    if (rw.bonus > 0 && bankOf(st).profit < rw.bonus) break; // "we cannot lose money": paid only out of the accountant's profit
    if (rw.bonus > 0) { addBonus(row.s.accountant, stamp, rw.bonus, `for making ${money0(p.rows.find(r => r.id === id)?.made ?? 0)} in the two weeks from ${start} (target ${money0(p.rows.find(r => r.id === id)?.target ?? 0)})`); row.s.cash += rw.bonus;
      row.s.log.push({ d: stamp, msg: `Two-week reward: the accountant paid a ${rw.bonus} USD bonus into its account for reaching the target (${start} to ${p.end}).` }); writeJson(botFiles(id).state, row.s); }
    p.owed = p.owed.filter(x => x !== id); p.paid.push(id); changed = true; }
  if (changed) writeJson(LEAGUE(), league);
  for (const x of states) if (!x.s.fired && rewardRow(rw, x.s, cur.start, cur.end, cur.today, now).behind) behind.add(x.b.id);
  return behind;
}
const money0 = (v: number) => `${v < 0 ? "-" : ""}$${Math.abs(v).toFixed(2)}`;
const MADRID_DOW = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", weekday: "short" });
/** Monday (Madrid date) of the week a moment falls in. */
function weekOf(ms: number): string { const back = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(MADRID_DOW.format(new Date(ms))); return madridDay(new Date(ms - back * 864e5).toISOString().slice(0, 16)); }
/** Weekly duels (owner, 2026-11-23: make the bots compete): every week two pairs, rotating so everyone meets everyone
 *  every three weeks. The better trading result of the week (index, money moves left out) wins 3 points; a draw (within
 *  0.05 points of %) gives 1 each. The current week is shown live and counts once it is over. */
export function duelsOf(bots: { id: string; name: string; index: number; daily: Record<string, number>; hiredAt: string; /** Exit moments of its whole trades (owner review 2026-12-01: "nobody can win a duel without trading"). */ closes?: string[] }[], now: number,
  /** A hired evil twin duels its angel twin every week (owner, 2026-11-27: "Evil Catalina has no duel pair"). */
  angels: { evil: string; id: string; name: string; index: number; daily: Record<string, number>; hiredAt: string }[] = []) {
  const ROUNDS = [[[0, 1], [2, 3]], [[0, 2], [1, 3]], [[0, 3], [1, 2]]];
  // More than four (guild hires): a round robin among those hired by that week; with an odd number one sits the week out.
  const pairsFor = (list: typeof bots, n: number) => { if (list.length === 4) return ROUNDS[n % 3].map(([i, j]) => [list[i], list[j]] as const);
    const arr: ((typeof bots)[number] | null)[] = list.length % 2 ? [...list, null] : [...list]; const m = arr.length; const r = n % (m - 1);
    const rot = [arr[0], ...arr.slice(1).map((_, i) => arr[1 + ((i + r) % (m - 1))])];
    return Array.from({ length: m / 2 }, (_, i) => [rot[i], rot[m - 1 - i]] as const).filter((p): p is readonly [(typeof bots)[number], (typeof bots)[number]] => !!p[0] && !!p[1]); };
  const first = weekOf(Math.min(...bots.map(b => Date.parse(b.hiredAt + ":00Z") || now))); const current = weekOf(now);
  const startIdx = (b: (typeof bots)[number], mon: string) => { const before = Object.keys(b.daily).filter(d => d < mon).sort().at(-1); return before ? b.daily[before] : 100; };
  const endIdx = (b: (typeof bots)[number], mon: string, live: boolean) => { if (live) return b.index; const sun = madridDay(new Date(Date.parse(mon + "T12:00:00Z") + 6 * 864e5).toISOString().slice(0, 16)); const last = Object.keys(b.daily).filter(d => d <= sun).sort().at(-1); return last ? b.daily[last] : 100; };
  const weeks: { week: string; live: boolean; pairs: { a: string; b: string; aPct: number; bPct: number; winner: string | null; aTrades?: number; bTrades?: number; noContest?: boolean }[] }[] = [];
  // Trades closed in the duel's week (Madrid Monday to Sunday); unknown (no list) counts as having traded.
  const tradesIn = (x: { closes?: string[] }, mon: string) => { if (!x.closes) return null; const sun = madridDay(new Date(Date.parse(mon + "T12:00:00Z") + 6 * 864e5).toISOString().slice(0, 16)); return x.closes.filter(d => { const md = madridDay(d.length === 10 ? d + "T12:00" : d.slice(0, 16)); return md >= mon && md <= sun; }).length; };
  for (let t = Date.parse(first + "T12:00:00Z"), n = 0; t <= Date.parse(current + "T12:00:00Z") && bots.length >= 2; t += 7 * 864e5, n++) {
    const mon = madridDay(new Date(t).toISOString().slice(0, 16)); const live = mon === current;
    const active = bots.filter(b => weekOf(Date.parse(b.hiredAt + ":00Z") || now) <= mon);
    const pairs = [...pairsFor(active, n),
      ...angels.flatMap(g => { const A = bots.find(b => b.id === g.evil); return A && weekOf(Date.parse(g.hiredAt + ":00Z") || now) <= mon ? [[A, g] as const] : []; })].map(([A, B]) => { const aPct = (endIdx(A, mon, live) / startIdx(A, mon) - 1) * 100, bPct = (endIdx(B, mon, live) / startIdx(B, mon) - 1) * 100;
      // Owner review 2026-12-01: "nobody can win a duel without trading". Neither traded: no contest, no points. Only one
      // traded: it wins. Both traded: the better week wins (a draw within 0.05 points).
      const at = tradesIn(A, mon), bt = tradesIn(B as { closes?: string[] }, mon); const aIn = at == null || at > 0, bIn = bt == null || bt > 0;
      const winner = !aIn && !bIn ? null : aIn && !bIn ? A.id : bIn && !aIn ? B.id : Math.abs(aPct - bPct) < 0.05 ? null : aPct > bPct ? A.id : B.id;
      return { a: A.id, b: B.id, aPct: +aPct.toFixed(2), bPct: +bPct.toFixed(2), winner, ...(at != null ? { aTrades: at } : {}), ...(bt != null ? { bTrades: bt } : {}), ...(!aIn && !bIn ? { noContest: true } : {}) }; });
    weeks.push({ week: mon, live, pairs });
  }
  const table = bots.map(b => { let w = 0, d = 0, l = 0; for (const wk of weeks.filter(x => !x.live)) for (const p of wk.pairs) if ((p.a === b.id || p.b === b.id) && !p.noContest) { if (!p.winner) d++; else if (p.winner === b.id) w++; else l++; } return { id: b.id, points: 3 * w + d, won: w, drawn: d, lost: l }; })
    .sort((x, y) => y.points - x.points || y.won - x.won);
  return { current: weeks.at(-1) ?? null, past: weeks.filter(x => !x.live).reverse(), table, names: Object.fromEntries(angels.map(g => [g.id, g.name])) };
}
/** The locker room: the bots' own voices on what happened (badges, saves, firings, prizes, duels, big trades). Made from the
 *  records with fixed phrases; nothing here changes how any bot trades. */
function lockerRoom(bots: { id: string; name: string; allEvents: { d: string; kind: string; amount?: number; badges: number }[]; bigTrades: { key: string; side: string; exitDate: string; pnl: number }[] }[],
  duels: ReturnType<typeof duelsOf>, roster: Roster) {
  const pick = (seed: string, xs: string[]) => xs[Math.floor(unitHash(seed) * xs.length)];
  const nameOf = (id: string) => bots.find(b => b.id === id)?.name ?? id; const out: { d: string; id: string; text: string }[] = [];
  for (const b of bots) {
    const rival = (d: string) => bots.filter(x => x.id !== b.id)[Math.floor(unitHash(b.id + d) * (bots.length - 1))];
    for (const e of b.allEvents) {
      const seed = b.id + e.d + e.kind;
      if (isBadge(e)) { out.push({ d: e.d, id: b.id, text: pick(seed, [`Star number ${e.badges}. Who's next?`, `My account keeps growing. Star ${e.badges} is mine.`, `That's ${e.badges}. The accountant knows my name now.`]) });
        const r = rival(e.d); if (r) out.push({ d: e.d, id: r.id, text: pick(seed + "r", [`${b.name} got lucky. My turn is coming.`, `Fine, ${b.name}. Enjoy it while it lasts.`, `Noted, ${b.name}. I'm hunting the next one.`]) }); }
      else if (e.kind === "save") out.push({ d: e.d, id: b.id, text: pick(seed, ["Ouch. The award saved me this time.", "Bad run. Back to $250 and back to work.", "Bruised, not fired. Back to work."]) });
      else if (e.kind === "fired") out.push({ d: e.d, id: b.id, text: pick(seed, ["That's it for me. Good luck, team.", "Clearing my desk. Beat them for me, recruit.", "Stopped. The market won this one."]) });
      else if (e.kind === "hired") out.push({ d: e.d, id: b.id, text: "New on the desk. Watch me." });
      else if (e.kind === "bonus") out.push({ d: e.d, id: b.id, text: `Monthly title and a $${(e.amount ?? 0).toFixed(0)} prize. Thank you, accountant.` });
      else if (e.kind === "strike") out.push({ d: e.d, id: b.id, text: pick(seed, ["Quiet week. A strike from the accountant. I need to trade more.", "Strike. Waiting for the perfect trade doesn't pay here."]) });
    }
    for (const t of b.bigTrades) out.push({ d: t.exitDate, id: b.id, text: t.pnl > 0 ? `${t.key.replace("@", " ")} ${t.side} closed for +$${t.pnl.toFixed(2)}.` : `${t.key.replace("@", " ")} ${t.side} cost me $${(-t.pnl).toFixed(2)}. Moving on.` });
  }
  for (const wk of duels.past) for (const p of wk.pairs) {
    const d = madridDay(new Date(Date.parse(wk.week + "T12:00:00Z") + 6 * 864e5).toISOString().slice(0, 16)) + "T21:00";
    out.push({ d, id: p.winner ?? p.a, text: p.winner ? `Won the week against ${nameOf(p.winner === p.a ? p.b : p.a)}: ${p.winner === p.a ? p.aPct : p.bPct}% against ${p.winner === p.a ? p.bPct : p.aPct}%.` : `A draw with ${nameOf(p.b)} this week.` });
  }
  for (const f of roster.fired) out.push({ d: f.firedAt, id: f.slot, text: `${f.name} has left the desk.` });
  return out.sort((x, y) => (x.d < y.d ? 1 : -1)).slice(0, 40);
}
/** The bank's daily statements (owner review 2026-12-01: "the bank has my balance ... the bank has all the statements daily
 *  so the accountant can do his job"): every loan out, every repayment, profit delivered, interest, prize and loss, by Madrid
 *  day, newest first, with the balance after each day. Players still working are read from their accountant's events;
 *  players who left are read from their record (their whole time on the day they left). The last balance is the bank's. */
export function bankStatements(st: Settings, bots: { id: string; name: string; hiredAt: string; events: Accountant["events"]; grant: number }[], roster: ReturnType<typeof readRoster>, available: number) {
  const lines: { d: string; who: string; kind: string; amount: number; text: string }[] = []; const g = st.competition.startGrant;
  for (const b of bots) { lines.push({ d: b.hiredAt, who: b.name, kind: "loan", amount: -g, text: `Loan of ${g} USD to ${b.name}.` });
    // A firing hands back everything in the account (its equity then); older fired events recorded only the loan part.
    for (const e of b.events ?? []) { const amt = e.kind === "fired" && e.equity != null ? Math.max(e.amount ?? 0, e.equity) : e.amount ?? 0;
      if (e.kind === "milestone" || e.kind === "repay" || e.kind === "interest" || e.kind === "fired" || e.kind === "unfire") { if (Math.abs(amt) >= 0.005) lines.push({ d: e.d, who: b.name, kind: e.kind, amount: amt, text: e.msg }); }
      else if (e.kind === "bonus") lines.push({ d: e.d, who: b.name, kind: "prize", amount: -amt, text: e.msg }); } }
  for (const x of st.competition.deposits ?? []) lines.push({ d: x.at, who: "The owner", kind: "deposit", amount: x.usd, text: `The owner added ${x.usd} USD to the bank${x.why ? `: ${x.why}` : ""}.` });
  for (const f of roster.fired) { lines.push({ d: f.hiredAt, who: f.name, kind: "loan", amount: -g, text: `Loan of ${g} USD to ${f.name}.` });
    const back = f.repaid + (f.returned ?? 0) + (f.interestCharged ?? 0); if (back >= 0.005) lines.push({ d: f.firedAt, who: f.name, kind: "left", amount: +back.toFixed(2), text: `${f.name} left the desk: over its time it paid back ${back.toFixed(2)} USD${f.debtLeft > 0.005 ? `; ${f.debtLeft.toFixed(2)} USD of its loan was lost` : ""}.` });
    if ((f.prizes ?? 0) > 0) lines.push({ d: f.firedAt, who: f.name, kind: "prize", amount: -(f.prizes ?? 0), text: `Prizes paid to ${f.name}.` }); }
  const days = new Map<string, typeof lines>(); for (const l of lines) { const k = madridDay(l.d.length === 10 ? l.d + "T12:00" : l.d.slice(0, 16)); (days.get(k) ?? days.set(k, []).get(k)!).push(l); }
  let bal = available; const out = [...days.entries()].sort((x, y) => (x[0] < y[0] ? 1 : -1)).map(([day, ls]) => { const net = ls.reduce((t, l) => t + l.amount, 0); const row = { day, net: +net.toFixed(2), balance: +bal.toFixed(2), lines: ls.sort((x, y) => (x.d < y.d ? -1 : 1)).map(l => ({ ...l, amount: +l.amount.toFixed(2) })) }; bal -= net; return row; });
  return { days: out.slice(0, 60), opening: +bal.toFixed(2), start: st.competition.bankUsd, matches: Math.abs(bal - st.competition.bankUsd) < 0.05 };
}
/** The scoreboard: every bot's tier, streak, badges, award and loan, this month's standings, the fired bots, the index chart. */
export function writeCompetition(now = Date.now(), evolveGenes = false) {
  const st = settings(); const rules = rulesOf(st); const month = madridMonth(new Date(now).toISOString().slice(0, 16)); const roster = readRoster();
  const bots = competitors(st).map(c => {
    const v = readJson<ReturnType<typeof botView> | null>(botFiles(c.id).view, null);
    const a: Accountant = v?.accountant && "debt" in v.accountant ? v.accountant : newAccountant(st.competition.startGrant, new Date(now).toISOString().slice(0, 16), rules);
    const equity = v?.equity ?? a.grant; const live = a.lastEquity > 0 ? a.index * equity / a.lastEquity : a.index; const m = a.months[month];
    return { id: c.id, name: v?.name ?? c.name, recruit: v?.recruit ?? 1, view: c.view, side: c.side, motto: c.motto ?? "", started: !!v, evilHire: c.evil ?? null, fireOrdered: readJson<Record<string, { answer: string }>>(ANSWERS(), {})[`fire-${c.id}-${v?.recruit ?? 1}`]?.answer === "yes",
      orders: (() => { const an = readJson<Record<string, { answer: string }>>(ANSWERS(), {}); const pre = `close-${c.id}-${v?.recruit ?? 1}-`; return { close: Object.keys(an).filter(k => k.startsWith(pre) && an[k].answer === "yes").map(k => k.slice(pre.length)), payout: an[`payout-${c.id}-${v?.recruit ?? 1}`]?.answer === "yes", fuse: an[`fuse-${c.id}`]?.answer === "yes" }; })(),
      good: c.evil?.good ? true : c.kin === "good", builder: readRoster().guild?.find(h => h.id === c.id)?.builder ?? null, kin: c.kin ?? null, kinOf: c.kinOf ?? null, hiredAt: a.hiredAt, checkedAt: v?.checked?.at ?? null,
      tier: tierOf(a, rules), tierName: tierName(a, rules), streak: a.streak, bestStreak: a.bestStreak, toNext: toNextTier(a, rules),
      grant: a.grant, badges: a.badges, saves: a.saves, weekTrades: a.weekTrades ?? 0, weekCheckAt: a.nextInterestAt ?? null, award: +a.award.toFixed(2), delivered: +(a.delivered ?? 0).toFixed(2), debt: +a.debt.toFixed(2), repaid: +a.repaid.toFixed(2), interestPaid: +a.interestPaid.toFixed(2), nextInterestAt: a.nextInterestAt,
      equity, bustLine: stopLine(a), target: 2 * a.grant, level: a.level ?? null, index: +live.toFixed(3), totalReturnPct: +(live - 100).toFixed(2),
      twin: v?.twin ? { returnPct: +v.twin.indexPct.toFixed(2), trades: v.twin.trades } : null, lighterCrypto: !!c.lighterCrypto,
      positions: v?.positions.length ?? 0, pending: v?.pending.length ?? 0, playbook: (v?.playbook ?? []).map((p: PlaybookPair) => ({ key: p.key, id: p.id, name: p.name })),
      month: m ? { badges: m.badges, saves: m.saves, interest: +m.interest.toFixed(2), returnPct: +((live / m.indexStart - 1) * 100).toFixed(2), trades: m.trades, wins: m.wins, pnl: +m.pnl.toFixed(2) } : null,
      events: a.events.filter(e => e.kind !== "weekend" && e.kind !== "active").slice(-12).reverse(), allEvents: a.events, daily: a.daily ?? {}, months: a.months,
      fundingPaid: v?.fundingPaid ?? 0, hungry: !!v?.hungry, strikes: a.strikes ?? 0, stopped: v?.fired ?? null, ownMoney: a.debt <= 0.005, bonuses: +(a.bonuses ?? 0).toFixed(2),
      bigTrades: wholeTrades(v?.trades ?? []).filter(t => Math.abs(t.pnl) >= st.competition.startGrant * 0.03),
      report: { id: c.id, name: v?.name ?? c.name, hiredAt: a.hiredAt, index: live, daily: a.daily ?? {}, trades: wholeTrades(v?.trades ?? []), events: a.events, equity, grant: a.grant, bustLine: stopLine(a), award: a.award, delivered: a.delivered ?? 0, debt: a.debt, strikes: a.strikes ?? 0, tierName: tierName(a, rules), streak: a.streak, badges: a.badges, stopped: v?.fired ?? null } as ReportBot };
  });
  const allMonths = [...new Set([month, ...bots.flatMap(b => Object.keys(b.months))])].sort().reverse();
  const table = (mo: string) => standings(bots.map(b => ({ id: b.id, row: mo === month && b.months[mo] ? { ...b.months[mo], indexEnd: b.index } : b.months[mo] })));
  const months = allMonths.map(mo => ({ month: mo, finished: mo < month, standings: table(mo), fired: roster.fired.filter(f => madridMonth(f.firedAt) === mo).map(f => f.name) }));
  // The ladder: highest tier first, then the most stars, then the trading result.
  const ladder = [...bots].sort((a, b) => b.tier - a.tier || b.badges - a.badges || b.index - a.index).map((b, i) => ({ id: b.id, rank: i + 1 }));
  const tw0 = readJson<{ hires?: { id: string; angelId: string; angelName: string; since: string; angel: { index: number; daily: Record<string, number>; resultPct: number; name: string; lessons: { d: string; text: string }[] } }[] } | null>(TWINS(), null);
  const duels = duelsOf(bots.filter(b => !b.evilHire || b.evilHire.good).map(b => ({ ...b, closes: b.report.trades.map(t => t.exitDate) })), now, (tw0?.hires ?? []).map(h => ({ evil: h.id, id: h.angelId, name: h.angelName, index: h.angel.index, daily: h.angel.daily, hiredAt: h.since })));
  const locker = lockerRoom(bots, duels, roster);
  // Each participant's thought about this week, and its evil twin's taunt (flavour, src/bot/voice.ts).
  const twins = readJson<{ bots: { id: string; kin: { kind: string; name: string; resultPct: number; trades: number; stops: number; badges: number; genes: string[] } | null }[] } | null>(TWINS(), null);
  const weeks = bots.map(b => weeklyReports(b.report, now, st.competition.minTradesPerWeek, 1)[0]);
  const order = bots.map((b, i) => ({ b, w: weeks[i] })).filter(x => !x.b.stopped).sort((x, y) => (y.w?.returnPct ?? 0) - (x.w?.returnPct ?? 0));
  const mon = mondayOf(now);
  // Era stars, fame and the desk's deeds (src/bot/fame.ts): a game layer counted from the ledgers.
  const allWeeks = bots.map(b => weeklyReports(b.report, now, st.competition.minTradesPerWeek, 104));
  const deeds = deedsOf(bots.map((b, i) => ({ id: b.id, name: b.name, trades: b.report.trades, events: b.allEvents, bestStreak: b.bestStreak, tiers: rules.tiers, weeks: allWeeks[i].filter(w => !w.live).map(w => ({ week: w.week, pct: w.returnPct })) })));
  const fameOf = Object.fromEntries(bots.map((b, i) => { const e = erasOf({ id: b.id, name: b.name, badges: b.badges, streak: b.streak, bestStreak: b.bestStreak, tiers: rules.tiers, grant: b.grant, trades: b.report.trades, daily: b.daily,
    duelsWon: duels.table.find((r: { id: string; won: number }) => r.id === b.id)?.won ?? 0, weekly: allWeeks[i].filter(w => !w.live).map(w => w.returnPct) });
    const mine = deeds.filter(d => d.holder === b.id); return [b.id, { fame: e.fame + mine.length * DEED_FAME, stars: e.stars, eras: e.eras, deeds: mine.map(d => d.id), xp: xpOf({ trades: b.report.trades, badges: b.badges, stars: e.stars, grant: b.grant }) }]; }));
  const voices = Object.fromEntries(bots.map((b, i) => {
    const w = weeks[i]; const ev = twins?.bots.find(x => x.id === b.id)?.kin ?? null;
    const wk = b.report.trades.filter(t => madridDay(t.exitDate.length === 10 ? t.exitDate + "T12:00" : t.exitDate.slice(0, 16)) >= mon).sort((x, y) => y.pnl - x.pnl);
    const thought = thoughtOf({ id: b.id, name: b.name, week: mon, bust: b.bustLine, trades: w?.trades ?? 0, wins: w?.wins ?? 0, pnl: w?.pnl ?? 0, returnPct: w?.returnPct ?? 0,
      rank: order.findIndex(x => x.b.id === b.id) + 1, of: order.length, leader: order[0]?.b.name, equity: b.equity, grant: b.grant, minTrades: b.evilHire?.guest ? 0 : st.competition.minTradesPerWeek, badges: b.badges, streak: b.streak,
      best: wk[0] ? { sym: underlying(wk[0].key), pnl: wk[0].pnl } : null, worst: wk.at(-1) ? { sym: underlying(wk.at(-1)!.key), pnl: wk.at(-1)!.pnl } : null,
      evil: ev ? { name: ev.name, resultPct: ev.resultPct, kind: ev.kind } : (() => { const h = tw0?.hires?.find(x => x.id === b.id); return h ? { name: h.angelName, resultPct: h.angel.resultPct, kind: "angel" } : null; })(), resultPct: b.totalReturnPct, stopped: !!b.stopped, weekend: !!st.competition.weekendPause && inWeekendPause(now), graced: now - Date.parse(b.hiredAt + ":00Z") < st.competition.graceDays * 864e5 });
    const isGood = !!(b.evilHire?.good || b.kin === "good");
    return [b.id, { thought, character: characterOf(b.id), characterText: isGood && b.evilHire?.kind === "fan" ? "Two bots that proved themselves, joined into one. It paid its loan back, so it plays with its own money, and it may use every rule of the Chart Fanatics guild. Its only twin is a random one, to check luck." : isGood ? "Two bots that proved themselves, joined into one: the account of the evil, the better habits of the angel. Unique on the desk; its only twin is a random one, to check luck." : CHARACTER_TEXT[characterOf(b.id)],
      evil: ev ? { name: ev.name, kind: ev.kind, genes: ev.genes.length, resultPct: ev.resultPct, taunt: tauntOf(ev, { name: b.name, resultPct: b.totalReturnPct }, `${b.id}|${mon}`) } : null,
      angel: (() => { const h = tw0?.hires?.find(x => x.id === b.id); return h ? { name: h.angelName, resultPct: h.angel.resultPct, lesson: h.angel.lessons[0]?.text ?? null } : null; })() }];
  }));
  // The gene tree (src/bot/genes.ts): DNA points from the record; the bot spends them on what its results need, or on the
  // genes the owner planned for it (kept with the owner's answers as gene-<bot>-<gene>). Saved only by the trading check.
  const store = readJson<GeneStore>(GENOMES(), { genomes: {} }); const answers = readJson<Record<string, { answer: string; at: string }> | null>(ANSWERS(), null);
  // Owner review 2026-12-01: "I don't want to plan their genes, they will do it". Plans are no longer read.
  if (answers) store.plans = {};
  const genes = Object.fromEntries(bots.filter(b => !b.evilHire).map(b => { const i = bots.indexOf(b); const done = allWeeks[i].filter(w => !w.live); const recent = done.slice(0, 4);
    const whole = b.report.trades; let pk = 100, worst = 0; for (const d of Object.keys(b.daily).sort()) { const x = b.daily[d]; pk = Math.max(pk, x); worst = Math.min(worst, (x / pk - 1) * 100); }
    const stats: GeneStats = { badges: b.badges, tiersReached: b.tier, deeds: fameOf[b.id].deeds.length, greenWeeks: done.filter(w => w.returnPct > 0).length,
      tradesPerWeek: recent.length ? recent.reduce((t, w) => t + w.trades, 0) / recent.length : allWeeks[i][0]?.trades ?? 0, winRate: whole.length ? whole.filter(t => t.pnl > 0).length / whole.length : 0.5, worstDropPct: worst, minTrades: st.competition.minTradesPerWeek,
      bigTrades: whole.filter(t => t.pnl >= st.competition.startGrant / 2).length };
    const era = Math.max(0, fameOf[b.id].eras.filter((e: { unlocked: boolean }) => e.unlocked).length - 1);
    // A recruit in the seat starts with a new genome; the old one stays in the file under its own name.
    const who = `${b.id}|${b.recruit}`; const old = store.genomes[b.id]?.who === who ? store.genomes[b.id] : { who, picks: [] };
    const planned: string[] = [];
    const g = { ...evolve(old, stats, era, new Date(now).toISOString().slice(0, 16), planned), total: pointsOf(stats).total, era }; if (evolveGenes) store.genomes[b.id] = g;
    const pts = pointsOf(stats); const spare = pts.total - spentOf(g);
    return [b.id, { points: pts, spent: spentOf(g), spare, era, picks: g.picks, wants: preference(stats).why, planned: planned.filter(id => !g.picks.some(p => p.id === id)),
      state: Object.fromEntries(GENES.map(x => [x.id, g.picks.some(p => p.id === x.id) ? "owned" : canTake(x.id, g, era, Infinity).ok ? "open" : "locked"])),
      why: Object.fromEntries(GENES.map(x => [x.id, canTake(x.id, g, era, spare).why])) }]; }));
  if (evolveGenes) writeJson(GENOMES(), { ...store, at: new Date(now).toISOString() });
  const runs = readJson<{ at: string; by: string; tookMs: number; failed: number }[]>(RUNS(), []);
  const day = runs.filter(r => now - Date.parse(r.at) < 864e5); const remoteNote = readJson<Record<string, unknown> | null>(join(P.derived, "remote.json"), null);
  // Gaps of more than an hour without a check in the last day (audit follow-up, 2026-12-01): the PC asleep and GitHub
  // late or skipping. The bots catch up the bars they missed when the next check comes, but nobody acted in between.
  const trading = runs.filter(r => r.by !== "PC (watching)").map(r => Date.parse(r.at)).filter(t => t > now - 864e5).sort((x, y) => x - y);
  const gaps = trading.slice(1).map((t, i) => ({ from: new Date(trading[i]).toISOString(), to: new Date(t).toISOString(), minutes: Math.round((t - trading[i]) / 60e3) })).filter(g => g.minutes > 60);
  const checks = { last: runs.slice(-12).reverse(), last24h: Object.fromEntries([...new Set(day.map(r => r.by))].map(b => [b, day.filter(r => r.by === b).length])), shared: !!st.remote?.repo, sync: remoteNote, gaps };
  // "While you were away" (audit, 2026-12-01): what happened on the desk in the last 14 days, newest first. Read-only.
  const since = new Date(now - 14 * 864e5).toISOString().slice(0, 16), deskLog = readJson<DeskState | null>(DESK(), null)?.log ?? [];
  const feed = [
    ...competitors(st).flatMap(c => { const v = readJson<ReturnType<typeof botView> | null>(botFiles(c.id).view, null); const a = v?.accountant as Accountant | undefined;
      return (a?.events ?? []).filter(e => ["milestone", "level", "fired", "repay", "bonus", "strike", "save"].includes(e.kind)).map(e => ({ d: e.d, id: c.id, who: v?.name ?? c.name, kind: e.kind, msg: e.msg })); }),
    ...deskLog.map(e => ({ d: e.d, id: null, who: "The desk", kind: "desk", msg: e.msg })),
    ...(roster.guild ?? []).map(h => ({ d: h.hiredAt, id: h.id, who: h.name, kind: "hired", msg: `${h.name} joined the desk from the Players Guild.` })),
    ...(roster.evil ?? []).map(h => ({ d: h.since, id: h.id, who: h.name, kind: "hired", msg: `${h.name} was hired.` })),
    ...(roster.guests ?? []).map(h => ({ d: h.hiredAt, id: h.id, who: h.name, kind: "hired", msg: `${h.name} joined the desk as a guest on trial, with its own loan.` })),
    ...(roster.fans ?? []).map(h => ({ d: h.hiredAt, id: h.id, who: h.name, kind: "hired", msg: `${h.name} came to the desk from the Chart Fanatics guild, with its own loan.` })),
    ...roster.fired.map(f => ({ d: f.firedAt, id: null, who: f.name, kind: "fired", msg: `${f.name} left the desk${f.why ? `: ${f.why}` : "."}` })),
  ].filter(e => e.d && e.d >= since).sort((x, y) => (x.d < y.d ? 1 : -1)).slice(0, 40);
  // The two-week reward: where everyone stands in the current period, and the finished periods with who won and was paid.
  const rw = st.competition.reward; const rp = rw ? rewardPeriod(rw, now) : null;
  const reward = rw ? { ...rw, start: rp?.start ?? rw.from, end: rp?.end ?? addDay(rw.from, rw.days - 1), daysLeft: rp ? Math.round((Date.parse(rp.end + "T12:00:00Z") - Date.parse(rp.today + "T12:00:00Z")) / 864e5) + 1 : rw.days,
    rows: rp ? participants(st).map(b => ({ b, s: loadBot(b, st, now) })).filter(x => !x.s.fired).map(x => ({ id: x.b.id, name: x.b.name, ...rewardRow(rw, x.s, rp.start, rp.end, rp.today, now) })).sort((x, y) => y.made - x.made) : [],
    past: Object.entries(readJson<{ rewards?: RewardLedger }>(LEAGUE(), {}).rewards ?? {}).sort((x, y) => (x[0] < y[0] ? 1 : -1)).map(([start, p]) => ({ start, ...p })) } : null;
  writeJson(COMPETITION(), { at: new Date(now).toISOString(), month, duels, reward, locker, checks, feed, freeTrading: freeTrading(st, now), freeExtraCharts: st.competition.freeExtraCharts ?? 4, weekend: !!st.competition.weekendPause && inWeekendPause(now), startGrant: st.competition.startGrant, riskPct: st.competition.riskPctPerTrade,
    // The base system (competition.core): its state at the last check and its live record, each trade counted once however
    // many players took it.
    core: st.competition.core ? (() => { const c = st.competition.core!; const from = c.from.slice(0, 16); const now1 = (readJson<DeskState | null>(DESK(), null)?.core?.sleeves ?? []); const seen = new Map<string, { sleeve: string; pnl: number; size: number }>();
      for (const b of participants(st)) { const s = readJson<BotState | null>(botFiles(b.id).state, null); if (!s) continue; const open = new Set(Object.entries(s.positions).map(([k, p]) => `${k}|${p.entryDate}`)); const mine = new Map<string, { sleeve: string; pnl: number; size: number }>();
        for (const t of s.trades) { const q = c.sleeves.find(x => x.ids.includes(t.strategyId) && t.symbol.endsWith(`@${x.tf}`)); if (!q || t.entryDate.padEnd(16, "T00:00".slice(t.entryDate.length - 10)) < from || open.has(`${t.symbol}|${t.entryDate}`)) continue; const k = `${t.symbol}|${t.strategyId}|${t.entryDate}`; const w = mine.get(k) ?? { sleeve: q.name, pnl: 0, size: 0 }; w.pnl += t.pnl; w.size += t.qty * t.entry; mine.set(k, w); }
        for (const [k, w] of mine) if (!seen.has(k)) seen.set(k, w); }
      return { from, grossX: c.grossX, labCharts: c.labCharts, labScale: c.labScale, sleeves: c.sleeves.map(q => { const v = [...seen.values()].filter(x => x.sleeve === q.name && x.size > 0).map(x => x.pnl / x.size * 100); const w = v.filter(x => x > 0).reduce((t, x) => t + x, 0), l = -v.filter(x => x < 0).reduce((t, x) => t + x, 0);
        return { name: q.name, tf: q.tf, riskPct: q.riskPct, ids: q.ids, ...(now1.find(x => x.name === q.name) ?? { charts: 0, trades: 0, pf: 0, scale: 1 }), live: { trades: v.length, won: v.filter(x => x > 0).length, pf: l > 0 ? +(w / l).toFixed(2) : null, avg: v.length ? +(v.reduce((t, x) => t + x, 0) / v.length).toFixed(2) : null } }; }) }; })() : null,
    rules: { ...rules, entry: st.competition.entryTimeframes ?? null, ownMoney: st.competition.ownMoney ?? null, fade: st.competition.fade ? { tf: st.competition.fade.tf } : null, maxCharts: st.competition.maxCharts, tierNames: TIER_NAMES }, bots: bots.map(({ months: _m, allEvents: _e, bigTrades: _t, report: _r, ...b }) => ({ ...b, ...voices[b.id], ...fameOf[b.id], evilHire: b.evilHire })), months, ladder, deeds, genes, geneTree: { branches: BRANCHES, genes: GENES, devil: DEVIL_TEXT, angel: ANGEL_TEXT },
    // The accountant's own books: loans (lent = repaid + lost + still owed) and the bank (start - lent + repaid - prizes = available).
    books: (() => { const k = bankOf(st); return { ...k, funding: +bots.reduce((t, b) => t + b.fundingPaid, 0).toFixed(2),
      difference: +(k.carried + k.lent - k.repaid - k.lost - k.owed).toFixed(2), statements: k.week ? null : bankStatements(st, bots.map(b => ({ id: b.id, name: b.name, hiredAt: b.hiredAt, events: b.allEvents, grant: b.grant })), roster, k.available) }; })(),
    experienced: bots.filter(b => b.tier >= 3).length, recruitsTried: competitors(st).length + roster.fired.length, seats: { players: workingPlayers(st), maxPlayers: st.competition.maxPlayers, maxGuild: st.competition.maxGuild, full: deskFull(st) }, fired: [...roster.fired].reverse() });
  writeOffice(st, bots.map(b => b.report), months, now);
}
/** The Accountant screen: decisions waiting for the owner, the accountant's daily and weekly reports, every bot's weekly report. */
function writeOffice(st: Settings, bots: ReportBot[], months: unknown, now: number) {
  const desk = readJson<(DeskState & { last?: ReturnType<typeof deskCheck> }) | null>(DESK(), null); const bank = bankOf(st);
  const days = dailyReports(bots, desk?.daily ?? {}, now, 14);
  const weeks = Object.fromEntries(bots.map(b => [b.id, weeklyReports(b, now, st.competition.minTradesPerWeek, 8)]));
  // The accountant's weekly report to the owner: the four bots' weeks added up.
  const weekly = (weeks[bots[0]?.id] ?? []).map((w, i) => { const all = bots.map(b => weeks[b.id][i]).filter(Boolean);
    return { week: w.week, live: w.live, trades: all.reduce((t, x) => t + x.trades, 0), pnl: +all.reduce((t, x) => t + x.pnl, 0).toFixed(2), badges: all.reduce((t, x) => t + x.badges, 0), saves: all.reduce((t, x) => t + x.saves, 0), strikes: all.filter(x => x.strike).length,
      best: all.some(x => x.trades || x.returnPct) ? [...all].sort((x, y) => y.returnPct - x.returnPct).map(x => bots.find(b => weeks[b.id].includes(x))?.name)[0] ?? null : null }; });
  const risk = bots.map(b => ({ id: b.id, name: b.name, equity: +b.equity.toFixed(2), bustLine: b.bustLine ?? b.grant / 2, cushion: +(b.equity - (b.bustLine ?? b.grant / 2)).toFixed(2), award: +b.award.toFixed(2), delivered: +(b.delivered ?? 0).toFixed(2), debt: +b.debt.toFixed(2), strikes: b.strikes, tier: b.tierName, streak: b.streak, badges: b.badges, stopped: !!b.stopped,
    // What the accountant itself can still lose on this bot: what it is owed, up to the money above the stop line (half the grant).
    accountantAtRisk: b.stopped ? 0 : +Math.min(b.debt, b.grant / 2).toFixed(2) }));
  const pending = readApprovals();
  // Profits the owner sent with "Send profits" (owner, 2026-12-02: "the accountant does not have any clue about it").
  const received = bots.flatMap(b => b.events.filter(isSent).map(e => ({ d: e.d, id: b.id, name: b.name, amount: e.amount ?? 0, msg: e.msg ?? "" }))).sort((x, y) => ((x.d ?? "") < (y.d ?? "") ? 1 : -1)).slice(0, 20);
  writeJson(OFFICE(), { at: new Date(now).toISOString(), bank, received, desk: desk ? { index: +desk.index.toFixed(3), high: +desk.high.toFixed(3), stoppedDay: desk.stoppedDay ?? null, halved: !!desk.halved, last: desk.last ?? null, log: desk.log.slice(-20).reverse() } : null,
    rules: { ...st.competition.desk, costTiers: st.competition.costTiers, maxSlipAtr: st.competition.maxSlipAtr, approvals: st.competition.approvals, minTradesPerWeek: st.competition.minTradesPerWeek, interestPctWeek: st.competition.interestPctWeek ?? 0, guardByTier: GUARD_BY_TIER, free: freeTrading(st, now), weekendPause: !!st.competition.weekendPause },
    approvals: [...pending].sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending") || (a.at < b.at ? 1 : -1)), days, weekly, weeks, risk, months });
}

if (import.meta.main) {
  const r = await refresh({ force: process.argv.includes("--force"), fetch: !process.argv.includes("--offline") });
  const bad = r.fetch.filter(f => !f.ok);
  console.log(`Refreshed ${r.symbolsWithData} symbols (${r.retested} symbol-timeframes re-tested) in ${(r.tookMs / 1000).toFixed(1)}s.` + (bad.length ? ` Failed: ${bad.map(b => `${b.symbol} ${b.tf} (${b.error})`).join("; ")}` : ""));
}
