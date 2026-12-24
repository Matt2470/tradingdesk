// The price tape of a hired engine (audit, 2026-12-24). A hired evil twin or Good is replayed from its hire at every check.
// Its past was recomputed each time with that day's price source, costs and funding, so it could change afterwards: when
// Binance listed MON on 2 Dec 2026 the Good's first nine days disappeared from its history. The tape keeps, hour by hour,
// what the engine really saw: the candle, the cost and the funding of that hour, and the prices inside it in their real
// order (from 5- or 15-minute candles). Hours are only added at the end, never changed, so the replay is append-only.
// From `honestFrom` on the engine fills honestly (EvilOpts.honestFrom); the hours before keep the result that was booked.
import { join } from "node:path";
import { P } from "../config";
import type { Bar } from "../core/strategies";
export interface TapeBar extends Bar { /** Cost per side, bps. */ k: number; /** Funding per hour. */ f: number; /** Prices inside the hour, in order, separated by spaces (compact on disk). */ p?: string }
export interface Tape { sym: string; honestFrom: string; bars: TapeBar[] }
export const TAPE = (id: string) => join(P.bot, `tape-${id}.json`);
const ms = (d: string) => Date.parse(d.slice(0, 16) + ":00Z"); const HOUR = 3600e3; const iso = (t: number) => new Date(t).toISOString().slice(0, 16);

/** The prices inside each hour, from faster candles: only for hours with (nearly) all of them. The finest set wins. */
export function insideHours(sets: { bars: Bar[]; perHour: number }[]): (d: string) => number[] | null {
  const maps = sets.map(({ bars, perHour }) => { const m = new Map<string, Bar[]>(); for (const b of bars) { const k = b.d.slice(0, 13) + ":00"; const a = m.get(k); if (a) a.push(b); else m.set(k, [b]); } return { m, perHour }; });
  return d => { const k = d.slice(0, 13) + ":00"; for (const { m, perHour } of maps) { const a = m.get(k); if (a && a.length >= perHour * 0.9) return a.flatMap(b => (b.c >= b.o ? [b.o, b.l, b.h, b.c] : [b.o, b.h, b.l, b.c])); } return null; };
}
/** Add the finished hours the tape does not have yet. A new tape takes the whole history as it was booked until now, and
 *  is honest from the next hour. An hour waits up to two hours for its faster candles before it is written without them. */
export function extendTape(old: Tape | null, x: { sym: string; hours: Bar[]; inside: (d: string) => number[] | null; costBps: number; funding: number; now: number }): Tape {
  const done = x.hours.filter(b => ms(b.d) + HOUR <= x.now); const row = (b: Bar): TapeBar => { const p = x.inside(b.d); return { d: b.d.slice(0, 16), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, k: x.costBps, f: x.funding, ...(p ? { p: p.join(" ") } : {}) }; };
  if (!old || old.sym !== x.sym) { const bars = done.map(row); return { sym: x.sym, honestFrom: bars.length ? iso(ms(bars.at(-1)!.d) + HOUR) : iso(x.now), bars }; }
  const bars = [...old.bars]; let last = bars.length ? ms(bars.at(-1)!.d) : -Infinity;
  for (const b of done) { const t = ms(b.d); if (t <= last) continue; const r = row(b); if (!r.p && x.now - t < 3 * HOUR) break; bars.push(r); last = t; }
  return { ...old, bars };
}
/** The engine options that come from the tape. */
export function tapeOpts(t: Tape) { const by = new Map(t.bars.map(b => [b.d, b]));
  return { honestFrom: t.honestFrom, inside: (d: string) => by.get(d.slice(0, 16))?.p?.split(" ").map(Number) ?? null, costAt: (d: string) => by.get(d.slice(0, 16))?.k, fundingPerHour: (end: number) => by.get(iso(end - HOUR))?.f ?? 0 }; }
