// The cards of the Chart Fanatics players (config/fanatics.json) and who of them sits at the desk. Kept apart from
// src/desk/fanatics.ts so that the roster can read them without a circle of imports. Nothing here trades.
import { join } from "node:path";
import { ROOT, readJson, universe, type CompetitionBot } from "../config";
import { GROUPS, ruleOf } from "../core/fanatics";

export interface PastTest { markets: number; trades: number; from?: string; to?: string; win?: number; /** Average result in multiples of the risk, after costs. */ avgR?: number; pf?: number; /** The same with random entries, and how many of those random runs it beat (%). */ luckR?: number; beats?: number; /** Before costs. */ rawR?: number }
export interface FanCard { n: number; id: string; date: string; title: string; guest: string; name: string; about: string; does: string; changed: string; test: { old: PastTest | null; now: PastTest | null } }
let cards: FanCard[] | null = null;
export const fanCards = (): FanCard[] => (cards ??= readJson<{ players: FanCard[] }>(join(ROOT, "config", "fanatics.json"), { players: [] }).players);
export const fanCard = (n: number) => fanCards().find(c => c.n === n);
/** What the old tests say, in one word: it made money after costs in both periods, in one of them, or in none. */
export function pastOf(t: FanCard["test"]): "both" | "one" | "none" | "few" { const ok = (q: PastTest | null) => !!q && q.trades >= 30 && (q.avgR ?? 0) > 0 && (q.pf ?? 0) > 1; const n = (t.old?.trades ?? 0) + (t.now?.trades ?? 0); if (n < 60) return "few"; return ok(t.old) && ok(t.now) ? "both" : ok(t.old) || ok(t.now) ? "one" : "none"; }

/** A guild player the owner brought to the desk (owner, 2026-12-30: "yes" to the "Bring to the desk" button), kept in
 *  roster.fans: apart from `guests` and `guild`, so a GitHub run still on older code leaves it alone. */
export interface FanHire { id: string; n: number; name: string; hiredAt: string; firedAt?: string;
  /** Not one video's player but one that may use every rule of the guild (n is 0): back at the desk with its own money. */
  free?: { at: string; equity: number; index: number }; /** A Good keeps its story and its duels. */ good?: { at: string; from: string; angel: string }; of?: string;
  /** Its trial in the guild when it left it. */ trial?: { trades: number; resultPct: number; twinPct: number; from: string } }
/** Its seat: guest-cf-10, then guest-cf-10b2 if the owner brings it back after it left. */
export const fanSeat = (n: number, before: number) => `guest-cf-${n}${before ? `b${before + 1}` : ""}`;

const signedR = (v: number | undefined) => `${(v ?? 0) >= 0 ? "+" : "-"}${Math.abs(v ?? 0).toFixed(2)}`;
const testLine = (name: string, t: PastTest | null) => !t ? `${name}: we have no old prices for its markets.` : !t.trades ? `${name}: not one trade worth its costs.`
  : `${name}${t.from && t.to ? ` (${t.from.slice(0, 7)} to ${t.to.slice(0, 7)})` : ""}: ${t.trades} trades, ${t.win ?? 0}% won, ${signedR(t.avgR)} times the risk on an average trade after costs.`;
let coinSet: Set<string> | null = null;
/** The desk player as the rest of the app sees it: a guest with its own rules (no genes, duels, devil or strikes). */
export function fanBot(h: FanHire): CompetitionBot {
  if (h.free) return { id: h.id, name: h.name, view: "crypto", side: "both", motto: "Plays with its own money and may use any of the 59 rules of the Chart Fanatics guild. Every Monday it chooses the ones that held up best.", evil: { kind: "fan", sym: "the markets of the rules it chose", of: h.of ?? "guest", good: !!h.good, fan: 0 } };
  const c = fanCard(h.n), r = ruleOf(h.n), syms = r ? GROUPS[r.group] : []; coinSet ??= new Set(universe().filter(x => x.class === "crypto").map(x => x.symbol)); const coins = syms.filter(s => coinSet!.has(s.split("+")[0])).length;
  const pc = (v: number) => `${v >= 0 ? "+" : "-"}${Math.abs(v).toFixed(1)}%`;
  return { id: h.id, name: h.name, view: coins * 2 > syms.length ? "crypto" : "market", side: !r || r.sides.length > 1 ? "both" : r.sides[0], motto: c?.does ?? "",
    evil: { kind: "fan", sym: syms.length > 4 ? `${syms.slice(0, 3).join(", ")} and ${syms.length - 3} more markets` : syms.join(", "), of: "guest", fan: h.n,
      guest: { id: `cf-${h.n}`, from: { who: c?.guest ?? "", channel: "Chart Fanatics", title: c?.title ?? "", url: `https://www.youtube.com/watch?v=${encodeURIComponent(c?.id ?? "")}`, date: c?.date ?? h.hiredAt.slice(0, 10) },
        tests: [testLine("Older prices", c?.test.old ?? null), testLine("Recent prices", c?.test.now ?? null), ...(h.trial ? [`On trial in the guild since ${h.trial.from.slice(0, 10)}: ${h.trial.trades} finished trade${h.trial.trades === 1 ? "" : "s"}, ${pc(h.trial.resultPct)}; its random twin ${pc(h.trial.twinPct)}.`] : [])] } } };
}
/** "cf10_long" -> "Runaway's video"; anything else unchanged. */
export const fanRuleName = (id: string) => { const m = /^cf(\d+)_/.exec(id); const c = m ? fanCard(+m[1]) : undefined; return c ? `the rules of its video (${c.name})` : id; };
