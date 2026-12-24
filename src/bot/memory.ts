// The desk's memory (owner, 2026-12-24: "make them learn from their mistakes and wins and from the other traders too").
// Every whole trade a player really closed is remembered once, whoever took it: ten players in the same trade are one
// lesson, not ten. Kept 60 days in data/bot/memory.json and shared, so the players learn from the ones who left too.
// How it is used was tested first, on 26 weeks the players had not seen (hourly charts): putting the strategies that were
// winning on the desk first helped a little (17 green weeks instead of 16, +0.21% a trade instead of +0.19%); refusing a
// pair, a strategy or a market because it had just lost made the result worse. So wins set the order, and a mistake is
// traded at half size until its record recovers; nothing is forbidden. Pure: nothing here reads files or the clock.
export interface Memo { /** "SYMBOL@tf" */ key: string; id: string; entry: string; exit: string; /** Result of the whole trade, % of its size. */ pct: number; by: string[] }
export interface Memory { trades: Memo[] }
export const KEEP_DAYS = 60;
type Part = { symbol: string; strategyId: string; entryDate: string; exitDate: string; entry: number; qty: number; pnl: number };
const ms = (d: string) => Date.parse(d.length === 10 ? d + "T00:00:00Z" : d.slice(0, 16) + ":00Z");

/** Add the players' finished trades. `open` lists the positions still open (their closed parts are not a finished trade). */
export function remember(m: Memory, players: { name: string; trades: Part[]; open: string[] }[], keep: (key: string) => boolean, now: number): Memory {
  const all = new Map(m.trades.map(t => [`${t.key}|${t.id}|${t.entry}`, { ...t, by: [...t.by] }]));
  for (const p of players) { const whole = new Map<string, { key: string; id: string; entry: string; exit: string; pnl: number; size: number }>();
    for (const t of p.trades) { if (!keep(t.symbol) || !t.strategyId || t.strategyId.startsWith("random|") || p.open.includes(`${t.symbol}|${t.entryDate}`)) continue; const k = `${t.symbol}|${t.strategyId}|${t.entryDate}`;
      const w = whole.get(k) ?? { key: t.symbol, id: t.strategyId, entry: t.entryDate, exit: t.exitDate, pnl: 0, size: 0 }; w.pnl += t.pnl; w.size += t.qty * t.entry; if (t.exitDate > w.exit) w.exit = t.exitDate; whole.set(k, w); }
    for (const [k, w] of whole) { if (!(w.size > 0)) continue; const old = all.get(k); if (old) { if (!old.by.includes(p.name)) old.by.push(p.name); } else all.set(k, { key: w.key, id: w.id, entry: w.entry, exit: w.exit, pct: +(w.pnl / w.size * 100).toFixed(3), by: [p.name] }); } }
  return { trades: [...all.values()].filter(t => now - ms(t.exit) < KEEP_DAYS * 864e5).sort((a, b) => (a.exit < b.exit ? -1 : a.exit > b.exit ? 1 : a.key + a.id < b.key + b.id ? -1 : 1)) };
}
export interface Lesson { what: string; n: number; won: number; avg: number; pf: number; by: string[] }
function group(m: Memory, days: number, now: number, of: (t: Memo) => string): Lesson[] {
  const g = new Map<string, Memo[]>(); for (const t of m.trades) { if (now - ms(t.exit) >= days * 864e5) continue; const k = of(t); const a = g.get(k); if (a) a.push(t); else g.set(k, [t]); }
  return [...g].map(([what, v]) => { const w = v.reduce((s, t) => s + Math.max(0, t.pct), 0), l = -v.reduce((s, t) => s + Math.min(0, t.pct), 0);
    // Who earned it: the players with the best sum of results in these trades.
    const by = new Map<string, number>(); for (const t of v) for (const n of t.by) by.set(n, (by.get(n) ?? 0) + t.pct);
    return { what, n: v.length, won: v.filter(t => t.pct > 0).length, avg: +((w - l) / v.length).toFixed(3), pf: l > 0 ? w / l : w > 0 ? 9 : 0, by: [...by].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(x => x[0]) }; });
}
/** Strategies that are winning on the desk: 10 different trades or more in 30 days, winning 1.5 for each 1 lost. Best first. */
export const winners = (m: Memory, now: number) => group(m, 30, now, t => t.id).filter(x => x.n >= 10 && x.pf > 1.5).sort((a, b) => b.pf - a.pf || (a.what < b.what ? -1 : 1));
/** Chart-and-strategy pairs that are losing: 3 different trades or more in 45 days, winning under 0.7 for each 1 lost. */
export const mistakes = (m: Memory, now: number) => group(m, 45, now, t => `${t.key}|${t.id}`).filter(x => x.n >= 3 && x.avg < 0 && x.pf < 0.7).sort((a, b) => a.avg - b.avg || (a.what < b.what ? -1 : 1));
