// The Players Guild (owner, 2026-11-27: "a players guild, where I can hire some new trader to our company. There you can
// improve all the working theories that we are testing and get them better each time, so we have more competitive
// participants"). Every week the guild trains a new generation of candidate traders from what the desk is testing:
//   Strategists use our own strategy library. Their genes say which side, which family of strategies (trend or dip
//   buying), whether they want the ADX filter and which chart speeds; their try-out is the playbook those genes would
//   pick from the participants' short lists, scored on the newer data (the part the selection tests on).
//   Bot builders use the Pionex-style bots, improved the angel way (trend filters, stops, weekly re-tuning), each on one
//   Lighter market; their try-out is a replay of the last 21 days.
// Each generation keeps the best candidates of the last one (scored again on the newest data), adds mutants of the best
// (one gene changed) and a newcomer for variety, so the candidates get better as the theories are tested. The owner
// hires from the Guild Screen: a hired strategist becomes a full player with its own seat and loan; a hired bot builder
// plays with its own loan like a hired evil twin. Everything is paper. The random choices are seeded by the generation,
// so the PC and GitHub breed the same candidates.
import { STRATEGIES } from "../core/strategies";
import type { Shortlist } from "../core/select";
import { GENES, STYLE_GROUPS } from "./genes";
import type { EvilKind } from "./evil";

export type Side = "long" | "short" | "both";
export type Family = "trend" | "mean-reversion" | "any";
export type Speed = "scalp" | "intraday" | "swing" | "any";
export type World = "crypto" | "market";
export interface StrategistGenes { side: Side; family: Family; adx: "only" | "never" | "any"; speed: Speed; world: World;
  /** A fade specialist (audit, 2026-12-24): trades the desk's 4-hour fade (settings competition.fade) on every liquid market of its world. */ fade?: boolean }
export interface BuilderGenes { kind: EvilKind; sym: string }
export interface Tryout { fitness: number; trades: number; avgPct: number; pf: number; charts: number; resultPct?: number; worstDropPct?: number; stops?: number; playbook?: { key: string; id: string; name: string; testTrades: number; testPF: number; testAvgPct: number }[] }
/** A bot found by the weekly scouting (owner, 2026-12-01: "the guild should have the pionex or other proven working online
 *  bots ... make an investigation of the best of this week and their strategies and put them in the guild as a
 *  suggestion"): what it is on its own platform, and why it was picked. Our copy runs on our engine of that kind. */
export interface Scout { platform: string; original: string; why: string; url?: string; week: string }
export interface ScoutedBot extends Scout { kind: EvilKind; sym: string; name?: string }
export interface Candidate { id: string; name: string; type: "strategist" | "builder"; genes: StrategistGenes | BuilderGenes; gen: number; parent?: string; tryout: Tryout; text: string; scout?: Scout;
  /** Real traders it was bred from, and how many steps its line is from the first traders (1). */ parents?: string[]; line?: number; /** Style genes nobody in its line had. */ invented?: string[];
  /** Style genes it brings when hired (owner, 2026-12-16: "we want the bold and fierce for the money"); the weekly style
   *  test may change them later like anyone else's. */ style?: string[] }
export interface Guild { gen: number; at: string; candidates: Candidate[]; history: { gen: number; at: string; best: number; bestName: string; avg: number }[]; names: string[]; /** The owner's last "start the guild over" (settings competition.guildFresh). */ fresh?: string }

export const SPEEDS: Record<Exclude<Speed, "any">, string[]> = { scalp: ["1m", "5m"], intraday: ["15m", "30m", "1h"], swing: ["4h", "1d"] };
export const NAMES = ["Max", "Zoe", "Kai", "Luna", "Theo", "Maya", "Ezra", "Iris", "Milo", "Nora", "Ravi", "Sofia", "Jin", "Ada", "Aria", "Omar", "Elena", "Finn", "Mila", "Hugo", "Yara", "Axel", "Lia", "Ivo", "Noa", "Tess", "Dario", "Ines", "Pablo", "Alba", "Rocco", "Vera", "Elio", "Dana", "Bruno", "Gala"];
const isAdx = (id: string) => /_adx$/.test(id);

/** Does a strategy fit these genes? (side, family, ADX filter) */
export const strategyFits = (id: string, g: StrategistGenes) => { const s = STRATEGIES.find(x => x.id === id); if (!s) return false;
  return (g.side === "both" || s.side === g.side) && (g.family === "any" || s.family === g.family) && (g.adx === "any" || (g.adx === "only") === isAdx(id)); };
/** Does a chart ("SYM@tf") fit these genes? (speed) */
export const chartFits = (key: string, g: StrategistGenes) => g.speed === "any" || SPEEDS[g.speed].includes(key.split("@")[1]);

/** A strategist in words. */
export function describeStrategist(g: StrategistGenes, entry?: string[]): string {
  if (g.fade) return `${g.world === "crypto" ? "Crypto" : "Stocks, gold and other Lighter markets"}: fade specialist. Sells short on 4-hour charts when the price spikes above its upper Bollinger band and falls back, on the most liquid markets together. It rests from this trade while it is not working.`;
  const side = g.side === "both" ? "buys or sells short" : g.side === "long" ? "only buys" : "only sells short";
  const fam = g.family === "any" ? "any strategy" : g.family === "trend" ? "trend strategies" : "dip-buying (mean-reversion) strategies";
  const adx = g.adx === "only" ? ", only with the ADX market-type filter" : g.adx === "never" ? ", without the ADX filter" : "";
  const speed = entry?.length ? `on ${entry.map(t => ({ "1h": "1-hour", "4h": "4-hour", "1d": "daily" } as Record<string, string>)[t] ?? t).join(" and ")} charts` : g.speed === "any" ? "on any chart" : g.speed === "scalp" ? "on 1- and 5-minute charts" : g.speed === "intraday" ? "on 15-minute to 1-hour charts" : "on 4-hour and daily charts";
  return `${g.world === "crypto" ? "Crypto" : "Stocks, gold and other Lighter markets"}: ${side} with ${fam}${adx}, ${speed}.`;
}
const KIND_TEXT: Record<EvilKind, string> = { "neutral-grid": "an improved neutral grid", "short-grid": "an improved short grid", trailing: "improved trailing buy / sell", "dca-short": "an improved martingale short" };
export const describeBuilder = (g: BuilderGenes) => `Runs ${KIND_TEXT[g.kind]} on ${g.sym}, re-tuned every week the angel way (trend filter, stops, the best of a few settings on the last 14 days). Once hired it plays like every participant, with our own ${g.kind === "trailing" ? "trend" : "range"} strategies${g.kind === "short-grid" || g.kind === "dca-short" ? ", selling short" : ""}; the try-out shows the engine alone.`;

/** A strategist's try-out: the playbook its genes would pick from the participants' short lists, scored on the newer data. */
export function strategistTryout(g: StrategistGenes, shortlists: Shortlist[], maxCharts = 8, entry?: string[]): Tryout {
  const fits = (key: string) => (g.fade ? key.endsWith("@4h") : entry ? entry.includes(key.split("@")[1]) : chartFits(key, g)); // new trades open only on the entry charts
  const best = new Map<string, { key: string; id: string; name: string; testTrades: number; testPF: number; testAvgPct: number; score: number }>();
  for (const sl of shortlists) for (const c of sl.candidates) { if (!strategyFits(c.id, g)) continue;
    for (const ch of c.charts ?? []) { if (!fits(ch.key) || ch.testTrades < 5 || ch.testPF <= 1) continue;
      const k = `${ch.key}|${c.id}`; const score = Math.min(ch.testPF, 5) * Math.log10(ch.testTrades + 1);
      if (!best.has(k) || best.get(k)!.score < score) best.set(k, { key: ch.key, id: c.id, name: c.name, testTrades: ch.testTrades, testPF: ch.testPF, testAvgPct: ch.testAvgPct, score }); } }
  const pairs = [...best.values()].sort((a, b) => b.score - a.score || (a.key < b.key ? -1 : 1)); const out: typeof pairs = []; const syms = new Set<string>();
  for (const p of pairs) { const s = p.key.split("@")[0]; if (syms.has(s)) continue; syms.add(s); out.push(p); if (out.length >= maxCharts) break; }
  const trades = out.reduce((t, p) => t + p.testTrades, 0); const total = out.reduce((t, p) => t + p.testTrades * p.testAvgPct, 0);
  const pf = trades ? out.reduce((t, p) => t + Math.min(p.testPF, 5) * p.testTrades, 0) / trades : 0;
  return { fitness: +(total * Math.min(pf, 3) / 2).toFixed(3), trades, avgPct: trades ? +(total / trades).toFixed(3) : 0, pf: +pf.toFixed(2), charts: out.length, playbook: out.map(({ score: _s, ...p }) => p) };
}

/** Seeded random numbers (the same generation breeds the same candidates on the PC and on GitHub). */
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pickOf = <T,>(r: () => number, xs: readonly T[]) => xs[Math.floor(r() * xs.length) % xs.length];
const SIDES: Side[] = ["long", "short", "both"], FAMS: Family[] = ["trend", "mean-reversion", "any"], ADX = ["only", "never", "any"] as const, SPEED: Speed[] = ["scalp", "intraday", "swing", "any"], WORLDS: World[] = ["crypto", "market"];
const KINDS: EvilKind[] = ["neutral-grid", "short-grid", "trailing", "dca-short"];
const randomStrategist = (r: () => number): StrategistGenes => ({ side: pickOf(r, SIDES), family: pickOf(r, FAMS), adx: pickOf(r, ADX), speed: pickOf(r, SPEED), world: pickOf(r, WORLDS) });
// Bold candidates (owner, 2026-12-16), taught by the desk's own record since the audit of 2026-12-24 (26 unseen weeks of
// hourly charts): they buy and sell short like the Good does, follow trends without the ADX filter (with it the same rules
// lost), keep the desk's take-profits (Big targets turned the edge negative) and leave the 1- to 30-minute charts alone.
// Every one is born with the Bold risk gene plus one more gene that does not touch those findings.
const BOLD_SIDES: Side[] = ["both", "both", "both", "short"], BOLD_SPEED: Speed[] = ["intraday", "any"];
const BOLD_EXTRA = ["style-entry-chase", "style-fast-off"];
const boldStrategist = (r: () => number): StrategistGenes => ({ side: pickOf(r, BOLD_SIDES), family: pickOf(r, ["trend", "any"] as Family[]), adx: pickOf(r, ["never", "any"] as const), speed: pickOf(r, BOLD_SPEED), world: pickOf(r, WORLDS) });
export const boldStyle = (r: () => number) => ["style-risk-bold", pickOf(r, BOLD_EXTRA)];
const STYLE_TEXT: Record<string, string> = { "style-risk-bold": "risks 2.5% a trade (more once its loan is repaid)", "style-entry-chase": "chases entries", "style-tp-far": "aims for big targets", "style-scalp-first": "scalps first", "style-fast-off": "lets winners run" };
export const describeStyle = (ids: string[]) => ids.length ? ` ${ids.includes("style-risk-bold") ? "Bold" : "Style"}: ${ids.map(i => STYLE_TEXT[i] ?? GENES.find(g => g.id === i)?.name.toLowerCase() ?? i).join(", ")}.` : "";
function mutateStrategist(g: StrategistGenes, r: () => number, bold = false): StrategistGenes {
  if (bold) { const k = pickOf(r, ["side", "family", "adx", "world"] as const); const n = { ...g }; // only within what held up
    if (k === "side") n.side = pickOf(r, (["both", "short", "long"] as Side[]).filter(x => x !== g.side)); if (k === "family") n.family = pickOf(r, (["trend", "any"] as Family[]).filter(x => x !== g.family));
    if (k === "adx") n.adx = pickOf(r, (["never", "any"] as const).filter(x => x !== g.adx)); if (k === "world") n.world = pickOf(r, WORLDS.filter(x => x !== g.world)); return n; }
  const k = pickOf(r, ["side", "family", "adx", "speed", "world"] as const); const n = { ...g };
  if (k === "side") n.side = pickOf(r, SIDES.filter(x => x !== g.side)); if (k === "family") n.family = pickOf(r, FAMS.filter(x => x !== g.family));
  if (k === "adx") n.adx = pickOf(r, ADX.filter(x => x !== g.adx)); if (k === "speed") n.speed = pickOf(r, SPEED.filter(x => x !== g.speed)); if (k === "world") n.world = pickOf(r, WORLDS.filter(x => x !== g.world));
  return n;
}
const same = (a: object, b: object) => JSON.stringify(a) === JSON.stringify(b);

export interface BreedInput { gen: number; at: string; shortlists: Record<World, Shortlist[]>; markets: string[]; builderTryout: (g: BuilderGenes) => Tryout; usedNames: string[]; prev?: Guild | null; keep?: string[]; /** Most candidates kept (settings competition.maxGuild, at most 30). */ max?: number;
  /** false (owner review 2026-12-01: "you separate bots from participants, they should all be the same and share their
   *  strategies"): no bot builders; nine strategists, the best four kept each week. */ builders?: boolean;
  /** This week's scouted bots (config/guild-scouting.json): each becomes a builder candidate, tried out like the others. */ scouted?: ScoutedBot[];
  /** How many scouted bots sit in the guild at once (default 4); the rest wait on the bench and fill a place when one is hired. */ scoutSlots?: number;
  /** Bold candidates only (settings competition.guildBold): new strategists lean to fast, two-way or short trading and
   *  every new candidate is born with the Bold style genes. */ bold?: boolean;
  /** The traders that really made money, best first (heirsOf): two children a generation, and one inventor. */ heirs?: Heir[];
  /** Charts new trades may open on (settings competition.entryTimeframes): the try-outs are scored on them. */ entry?: string[];
  /** Two of the six strategists are fade specialists, one per world (settings competition.fade): their try-out is the fade's own trades on that world's markets. */ fade?: (world: World) => Tryout }
/** A trader that really played: what its children can inherit (owner, 2026-12-24: "in the new people copy the characteristics
 *  and genes or invent them so we can follow a progress and evolve"). */
export interface Heir { name: string; genes: StrategistGenes; style: string[]; line: number; returnPct: number; trades: number }
/** Good enough to have children: at least 20 real trades and money made by trading. Best first; few trades count less. */
export const heirsOf = (xs: Heir[]) => xs.filter(h => h.trades >= 20 && h.returnPct > 0).sort((a, b) => b.returnPct * b.trades / (b.trades + 50) - a.returnPct * a.trades / (a.trades + 50) || (a.name < b.name ? -1 : 1)).slice(0, 4);
const BARRED = ["style-tp-far", "style-scalp-first", "style-trail-wide"]; // measured as losing on hourly charts, or without use there
const styleOptions = (group: string) => GENES.filter(g => g.group === group && !BARRED.includes(g.id)).map(g => g.id);
/** A child of two traders: each characteristic and each style gene comes from one of them, and half the time one is invented. */
export function childOf(a: Heir, b: Heir, r: () => number): { genes: StrategistGenes; style: string[]; invented: string[] } {
  const p = () => (r() < 0.5 ? a : b); const adx = p().genes.adx; const genes: StrategistGenes = { side: p().genes.side, family: p().genes.family, adx: adx === "only" ? "any" : adx, speed: "intraday", world: p().genes.world };
  const style: string[] = []; for (const g of STYLE_GROUPS) { const from = p(); const id = from.style.find(s => styleOptions(g.id).includes(s)); if (id) style.push(id); }
  if (r() < 0.5) return { genes, style, invented: [] };
  const g = pickOf(r, STYLE_GROUPS.filter(x => styleOptions(x.id).length)); const news = styleOptions(g.id).filter(id => !a.style.includes(id) && !b.style.includes(id)); if (!news.length) return { genes, style, invented: [] };
  const id = pickOf(r, news); return { genes, style: [...style.filter(s => !styleOptions(g.id).includes(s)), id], invented: [id] };
}
/** Breed the next generation: keep the best, add mutants of the best and a newcomer; score everyone on the newest data. */
export function breed(x: BreedInput): Guild {
  const r = rng(x.gen * 7919 + 17); const names = [...(x.prev?.names ?? [])]; const taken = new Set([...x.usedNames, ...names]);
  const newName = () => { const free = NAMES.filter(n => !taken.has(n)); const again = NAMES.map(m => `${m} ${x.gen}`).filter(m => !taken.has(m)); const n = free.length ? pickOf(r, free) : again.length ? pickOf(r, again) : `${pickOf(r, NAMES)} ${x.gen}-${names.length}`; taken.add(n); names.push(n); return n; };
  const score = (c0: Omit<Candidate, "tryout" | "text">): Candidate => { const c = c0.style || !x.bold ? c0 : { ...c0, style: boldStyle(r) }; const sty = describeStyle(c.style ?? []);
    return c.type === "strategist"
    ? { ...c, tryout: (c.genes as StrategistGenes).fade && x.fade ? x.fade((c.genes as StrategistGenes).world) : strategistTryout(c.genes as StrategistGenes, x.shortlists[(c.genes as StrategistGenes).world] ?? [], 8, x.entry), text: describeStrategist(c.genes as StrategistGenes, x.entry) + sty }
    : { ...c, tryout: x.builderTryout(c.genes as BuilderGenes), text: describeBuilder(c.genes as BuilderGenes) + sty }; };
  let n = 0; const id = () => `g${x.gen}-${++n}`;
  // The last generation, scored again on the newest data (candidates the owner has ordered stay whatever their score).
  const old = (x.prev?.candidates ?? []).map(c => ({ ...score({ id: c.id, name: c.name, type: c.type, genes: c.genes, gen: c.gen, ...(c.parent ? { parent: c.parent } : {}), ...(c.style ? { style: c.style } : {}), ...(c.parents ? { parents: c.parents } : {}), ...(c.line ? { line: c.line } : {}), ...(c.invented ? { invented: c.invented } : {}) }), ...(c.scout ? { scout: c.scout } : {}) }));
  const rank = (cs: Candidate[]) => [...cs].sort((a, b) => b.tryout.fitness - a.tryout.fitness || (a.id < b.id ? -1 : 1));
  const oldS = rank(old.filter(c => c.type === "strategist")), oldB = rank(old.filter(c => c.type === "builder"));
  const keep = (cs: Candidate[], k: number) => cs.filter((c, i) => i < k || x.keep?.includes(c.id));
  const noBuild = x.builders === false; const nStrat = noBuild ? 9 : x.heirs ? 9 : 6;
  const strat: Candidate[] = keep(oldS, noBuild ? 4 : 3); const build: Candidate[] = noBuild ? oldB.filter(c => x.keep?.includes(c.id)) : keep(oldB, 1);
  const has = (g: object) => [...strat, ...build].some(c => same(c.genes, g));
  // The fade specialists come first: one for each world that has none (in the guild; a hired one leaves its place).
  if (x.fade) for (const world of WORLDS) { const g: StrategistGenes = { side: "short", family: "mean-reversion", adx: "any", speed: "swing", world, fade: true };
    if (strat.some(c => (c.genes as StrategistGenes).fade && c.genes.world === world)) continue; if (strat.length >= nStrat) { const i = strat.findIndex(c => !x.keep?.includes(c.id) && !(c.genes as StrategistGenes).fade); if (i < 0) continue; strat.splice(i, 1); }
    strat.push(score({ id: id(), name: newName(), type: "strategist", genes: g, gen: x.gen, ...(x.bold ? { style: ["style-risk-bold"] } : {}) })); }
  const teachers = strat.filter(c => !(c.genes as StrategistGenes).fade);
  // Children of the traders that really made money, and an inventor whose style nobody on the desk has.
  if (x.heirs) { const H = x.heirs; const key = (g: object, s: string[]) => JSON.stringify([g, [...s].sort()]); const seen = new Set([...strat.map(c => key(c.genes, c.style ?? [])), ...H.map(h => key({ ...h.genes, speed: "intraday" }, h.style))]);
    for (let k = 0, tries = 0; H.length && k < 2 && tries < 40; tries++) { const a = H[k % H.length], b = H.length > 1 ? H.filter(h => h !== a)[Math.floor(r() * (H.length - 1))] : a; const c = childOf(a, b, r); if (seen.has(key(c.genes, c.style)) || !c.style.length) continue; seen.add(key(c.genes, c.style)); k++;
      strat.push(score({ id: id(), name: newName(), type: "strategist", genes: c.genes, gen: x.gen, style: c.style, parents: [...new Set([a.name, b.name])], line: Math.max(a.line, b.line) + 1, ...(c.invented.length ? { invented: c.invented } : {}) })); }
    for (let tries = 0; tries < 40; tries++) { const genes = { ...boldStrategist(r), world: WORLDS[x.gen % 2] }; const news = GENES.filter(g => g.val != null); const one = pickOf(r, news), two = pickOf(r, news.filter(g => g.group !== one.group)); const style = [one.id, two.id];
      if (seen.has(key(genes, style))) continue; strat.push(score({ id: id(), name: newName(), type: "strategist", genes, gen: x.gen, style, line: 1, invented: style })); break; } }
  // Mutants of the best strategists, then newcomers until there are enough.
  for (let tries = 0; strat.length < nStrat && tries < 80; tries++) {
    // The first generation is all newcomers; later ones breed from the best two, with the sixth place left to a newcomer.
    const parent = oldS.length && strat.length < nStrat - 1 && tries < 50 && teachers.length ? teachers[Math.floor(r() * Math.min(2, teachers.length))] : null;
    // Newcomers alternate between the two worlds, so crypto and the other Lighter markets both get candidates.
    const g = parent ? mutateStrategist(parent.genes as StrategistGenes, r, x.bold) : { ...(x.bold ? boldStrategist(r) : randomStrategist(r)), world: WORLDS[strat.length % 2] }; if (has(g)) continue;
    strat.push(score({ id: id(), name: newName(), type: "strategist", genes: g, gen: x.gen, ...(parent ? { parent: parent.name, ...(parent.style ? { style: parent.style } : {}) } : {}) }));
  }
  // Bot builders: the best one stays; a new market or a new bot for the others.
  for (let tries = 0; !noBuild && build.length < 3 && x.markets.length && tries < 40; tries++) {
    const parent = oldB.length && build[0] && tries < 20 ? build[0] : null; const pg = parent?.genes as BuilderGenes | undefined;
    const g: BuilderGenes = pg ? (r() < 0.5 ? { kind: pg.kind, sym: pickOf(r, x.markets) } : { kind: pickOf(r, KINDS.filter(k => k !== pg.kind)), sym: pg.sym }) : { kind: pickOf(r, KINDS), sym: pickOf(r, x.markets) };
    if (has(g)) continue; build.push(score({ id: id(), name: newName(), type: "builder", genes: g, gen: x.gen, ...(parent ? { parent: parent.name } : {}) }));
  }
  // Scouted bots from the weekly investigation: one candidate each (same try-out as a builder), unless one already runs it.
  // Owner, 2026-12-01: a hired bot leaves the guild and "the new guy" from the scouting bench takes its place, so only the
  // first scoutSlots bots of the bench (in the scouting's order, hired ones already left out by the caller) are shown.
  let shown = 0; const inGuild = () => new Set([...strat, ...build].map(c => c.name));
  for (const sb of x.scouted ?? []) { if (shown >= (x.scoutSlots ?? 4)) break; const g: BuilderGenes = { kind: sb.kind, sym: sb.sym }; if (has(g)) { shown++; const i = build.findIndex(c => same(c.genes, g)); // the same bot is already here: it shows where it comes from
      if (i >= 0 && !build[i].scout) build[i] = { ...build[i], scout: { platform: sb.platform, original: sb.original, why: sb.why, ...(sb.url ? { url: sb.url } : {}), week: sb.week } }; continue; }
    shown++; const nm = sb.name ?? ""; const free = !!nm && !x.usedNames.includes(nm) && !inGuild().has(nm); if (free && !names.includes(nm)) names.push(nm); if (nm) taken.add(nm);
    const c = score({ id: id(), name: free ? nm : newName(), type: "builder", genes: g, gen: x.gen });
    build.push({ ...c, scout: { platform: sb.platform, original: sb.original, why: sb.why, ...(sb.url ? { url: sb.url } : {}), week: sb.week }, text: `${c.text} Scouted: ${sb.original} on ${sb.platform}.` }); }
  // At most x.max candidates (owner, 2026-12-01: 30 on the guild at most); the ones the owner ordered are always kept.
  const cap = x.max ?? 30; const ranked = [...rank(strat), ...rank(build)];
  const all = ranked.length <= cap ? ranked : [...ranked.filter(c => x.keep?.includes(c.id)), ...ranked.filter(c => !x.keep?.includes(c.id))].slice(0, Math.max(cap, (x.keep ?? []).length)); const top = rank(strat)[0]; // the history follows the best strategist (the two kinds score on different scales)
  const history = [...(x.prev?.history ?? []), { gen: x.gen, at: x.at, best: top?.tryout.fitness ?? 0, bestName: top?.name ?? "", avg: all.length ? +(all.reduce((t, c) => t + c.tryout.fitness, 0) / all.length).toFixed(3) : 0 }].slice(-52);
  return { gen: x.gen, at: x.at, candidates: all, history, names: names.slice(-200), ...(x.prev?.fresh ? { fresh: x.prev.fresh } : {}) };
}
