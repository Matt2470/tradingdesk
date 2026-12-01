// board.ts: split out of src/pipeline.ts (audit 2026-12-01), moved verbatim.
import { join } from "node:path";
import { P, settings, universe, readJson, writeJson } from "../config";
import { tickPrices, loadLive, TIMEFRAMES } from "../data/prices";
import { type SlimRow } from "../core/rank";
import { underlying, type BotState } from "../bot/bot";
import { type Shortlist } from "../core/select";
import { lighterIds } from "../data/prices";
import { RefreshResult, timeframes } from "../pipeline";
import { BOARD, STATUS, View, botFiles, competitors, files } from "./roster";
import { writeCompetition } from "./scoreboard";
import { Hours, botView } from "./views";
/** Every tick: new live prices, then the board and the bots' open profit. */
export async function tick(now = Date.now()): Promise<{ updated: number; errors: string[] }> {
  const uni = universe(); const watch = new Set<string>();
  for (const c of competitors()) {
    const b = readJson<{ positions: { symbol: string }[]; pending: { symbol: string }[] } | null>(botFiles(c.id).view, null);
    b?.positions.forEach(p => watch.add(p.symbol)); b?.pending.forEach(p => watch.add(p.symbol));
  }
  for (const v of ["market", "crypto"] as View[]) {
    readJson<{ rows: SlimRow[] }>(files(v).today, { rows: [] }).rows.filter(r => r.action === "enter" || r.action === "hold").forEach(r => watch.add(r.symbol));
  }
  const r = await tickPrices(uni, [...watch], now); const live = loadLive();
  const st = settings();
  for (const c of competitors(st)) {
    const f = botFiles(c.id); const s = readJson<BotState | null>(f.state, null); const b = readJson<{ positions: { key: string; price: number }[]; at: string; hours?: Hours | null } | null>(f.view, null);
    if (!s || !b) continue; const old = new Map(b.positions.map(p => [p.key, p.price]));
    writeJson(f.view, botView(c, s, st, k => live.prices[underlying(k)]?.price ?? old.get(k), b.at, readJson<Shortlist | undefined>(f.shortlist, undefined), b.hours));
  }
  writeJson(join(P.derived, "tick.json"), { at: new Date(now).toISOString(), ...r });
  writeCompetition(now);
  writeBoard(now);
  return r;
}

const ORDER = { enter: 0, exit: 1, hold: 2, wait: 3, "no-strategy": 4, "no-data": 5 } as const;
/** One row per symbol for the Today screen: price, what to do, every timeframe, the bot's position, whether it trades 24/7. */
export function writeBoard(now = Date.now()) {
  const uni = universe(); const live = loadLive(); const st = settings(); const tfs = timeframes(st); const allDay = lighterIds(uni);
  const rows = (["market", "crypto"] as View[]).flatMap(v => readJson<{ rows: SlimRow[] }>(files(v).today, { rows: [] }).rows);
  const bots = competitors(st).map(c => ({ v: c.view, c, b: readJson<ReturnType<typeof botView> | null>(botFiles(c.id).view, null) }));
  const symbols = uni.filter(s => s.class !== "index").map(s => {
    const mine = rows.filter(r => r.symbol === s.symbol); const daily = mine.find(r => r.tf === "1d"); const lp = live.prices[s.symbol];
    const top = [...mine].sort((a, b) => ORDER[a.action] - ORDER[b.action] || b.score - a.score || TIMEFRAMES.indexOf(b.tf) - TIMEFRAMES.indexOf(a.tf))[0] ?? null;
    const pos = bots.flatMap(({ v, c, b }) => (b?.positions ?? []).filter(p => p.symbol === s.symbol).map(p => ({ view: v, bot: c.id, botName: b?.name ?? c.name, ...p })))[0] ?? null;
    const order = bots.flatMap(({ v, c, b }) => (b?.pending ?? []).filter(p => p.symbol === s.symbol).map(p => ({ view: v, bot: c.id, botName: b?.name ?? c.name, ...p })))[0] ?? null;
    const fast = mine.find(r => r.tf === tfs[0]); const lastBarPrice = fast?.livePrice ?? fast?.lastClose ?? daily?.livePrice ?? daily?.lastClose ?? null;
    return {
      symbol: s.symbol, group: s.group, class: s.class, traded: s.traded,
      price: lp?.price ?? lastBarPrice, priceAt: lp?.at ?? null, changePct: lp?.changePct ?? daily?.dayChangePct ?? null, changeLabel: lp?.changeLabel ?? (s.class === "crypto" ? "24 h" : "today"),
      tfs: Object.fromEntries(mine.map(r => [r.tf, { action: r.action, side: r.side, best: r.best, bestName: r.bestName, why: r.why, plan: r.plan, record: r.record, lastDate: r.lastDate, passing: r.passing }])),
      top: top && { tf: top.tf, action: top.action, side: top.side, best: top.best, bestName: top.bestName, why: top.why, plan: top.plan, record: top.record, regime: top.regime },
      bot: pos, order,
      /** Trades around the clock (crypto, or a liquid Lighter market), so the bot trades it; otherwise only watched. */
      allDay: s.class === "crypto" || allDay[s.symbol] != null,
    };
  }).sort((a, b) => (a.bot || a.order ? -1 : 0) - (b.bot || b.order ? -1 : 0) || ORDER[a.top?.action ?? "no-data"] - ORDER[b.top?.action ?? "no-data"] || a.symbol.localeCompare(b.symbol));
  const context = uni.filter(s => s.class === "index").map(s => { const lp = live.prices[s.symbol]; const r = rows.find(x => x.symbol === s.symbol && x.tf === "1d"); return { symbol: s.symbol, price: lp?.price ?? r?.livePrice ?? r?.lastClose ?? null, changePct: lp?.changePct ?? r?.dayChangePct ?? null }; });
  const status = readJson<RefreshResult | null>(STATUS(), null); const t = readJson<{ at: string; errors: string[] } | null>(join(P.derived, "tick.json"), null);
  const slot = 15 * 60000; const next = new Date(Math.floor(now / slot) * slot + slot + 60000).toISOString();
  writeJson(BOARD(), {
    at: new Date(now).toISOString(), timeframes: tfs, symbols, context,
    status: { checkedAt: status?.at ?? null, tookMs: status?.tookMs ?? null, nextCheck: next, pricesAt: live.at, tickErrors: t?.errors ?? [], downloads: status ? { ok: status.fetch.filter(f => f.ok).length, total: status.fetch.length, failed: status.fetch.filter(f => !f.ok).map(f => ({ symbol: f.symbol, tf: f.tf, error: f.error, cached: f.cached })) } : null },
    bots: bots.map(({ v, c, b }) => b && { id: c.id, name: b.name ?? c.name, side: c.side, view: v, grant: b.accountant?.grant ?? null, badges: b.accountant?.badges ?? 0, equity: b.equity, startEquity: b.startEquity, positions: b.positions.length, pending: b.pending.length, trades: b.trades.length, halted: !!b.halted, checked: b.checked }),
  });
}
