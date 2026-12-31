import { FAN_VIEW, fanCards, fanDetail, fanOrder, pastOf } from "./desk/fanatics";
import { fanRuleName } from "./desk/fancards";
import { readdirSync } from "node:fs";
// Local dashboard server. Listens on 127.0.0.1 only: nothing here is reachable from the network.
import { join, normalize } from "node:path";
import { ROOT, DATA, P, settings, readJson, writeJson, universe } from "./config";
import { refresh, tick, resumeBot, files, viewOf, evalFile, writeBoard, botFiles, botById, competitors, COMPETITION, checkingSince, OFFICE, TWINS, GUILD, bankOf, readRoster, participants, writeCompetition, goodRecord, deskFull, workingPlayers } from "./pipeline";
import { readBooks } from "./bot/books";
import { activeFans, readBooksFile, playersMoney } from "./desk/roster";
import { answer, ANSWERS, readApprovals, mergeAnswers } from "./bot/office";
import { STRATEGIES } from "./core/strategies";
import { GENES } from "./bot/genes";
import { readFeedback, saveFeedback } from "./feedback";
import { lighterFile, readiness, type LighterSnapshot } from "./data/lighter";

const offline = process.argv.includes("--offline");
const st = settings(); const port = Number(process.env.TD_PORT ?? st.port); const url = `http://127.0.0.1:${port}`;
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
/** Start a check now for an order from the owner (or right after the one already running). */
/** The newest `room` items, newest first (none when there is no room). */
const newest = <T,>(xs: T[], room: number): T[] => xs.slice(Math.max(0, xs.length - Math.max(0, room))).reverse();
// A click (hire, send profits, close, fire...) starts a QUICK check: no downloads, the bots step on the prices already
// saved and the order is carried out in seconds (owner, 2026-12-02: "it was not automatic"). The old check downloaded
// first, which takes 1 to 5 minutes on the PC because Lighter allows one call every 1.3 seconds. When a check is already
// running, the order waits for it to end (it may even be done by it) and a quick check follows.
let quickQueued = false;
function checkSoon() { if (quickQueued) return; quickQueued = true;
  setTimeout(() => { const quick = () => { quickQueued = false; return refresh({ fetch: false }).catch(() => null); };
    if (checkingSince()) refresh().catch(() => null).finally(quick); else quick(); }, 50); }
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".ttf": "font/ttf", ".gif": "image/gif" };

function openWindow() {
  if (process.platform !== "win32") return console.log(`Open ${url}`);
  // Full screen from the start (owner, 2026-12-04: "when the program starts it must be full screen and not half of the
  // screen"). Edge ignores window flags when it joins a browser that is already open, so the app window gets its own small
  // Edge profile (in data/, never published): a separate Edge process that honours them. F11 or the menu button leaves it.
  // Edge's app windows ignore --start-maximized and --start-fullscreen, so the window is opened at the screen's own size
  // (read from Windows), and the page asks for real full screen at the first click (browsers allow it only then).
  const profile = join(DATA, "edge-window"); let size: string[] = [];
  try { const r = Bun.spawnSync(["powershell", "-NoProfile", "-Command", "Add-Type -AssemblyName System.Windows.Forms; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; \"$($b.Width),$($b.Height)\""], { stdout: "pipe", stderr: "ignore", timeout: 8000 });
    const m = /^(\d+),(\d+)/.exec(r.stdout.toString().trim()); if (m) size = ["--window-position=0,0", `--window-size=${m[1]},${m[2]}`]; } catch { /* default size */ }
  try { Bun.spawn(["cmd", "/c", "start", "", "msedge", `--app=${url}`, `--user-data-dir=${profile}`, "--no-first-run", "--start-maximized", ...size], { stdout: "ignore", stderr: "ignore" }); } catch { console.log(`Open ${url} in your browser.`); }
}
async function alreadyRunning() { try { const r = await fetch(url + "/api/ping", { signal: AbortSignal.timeout(1500) }); return (await r.json()).app === "tradingdesk"; } catch { return false; } }

const routes: Record<string, (u: URL, req: Request) => unknown | Promise<unknown>> = {
  "/api/ping": () => ({ app: "tradingdesk" }),
  "/api/board": () => readJson(join(P.derived, "board.json"), null),
  "/api/today": u => ({ ...readJson(files(viewOf(u.searchParams.get("view"))).today, { at: null, rows: [] }), settings: { risk: st.risk, bot: st.bot, backtest: st.backtest, competition: st.competition } }),
  "/api/eval": u => readJson(evalFile(viewOf(u.searchParams.get("view")), u.searchParams.get("key") ?? ""), null),
  "/api/indicators": u => readJson(files(viewOf(u.searchParams.get("view"))).indicators, { at: null, byTf: {} }),
  "/api/strategies": () => STRATEGIES.map(({ id, name, family, side, plain, indicators, stopAtr, targetR }) => ({ id, name, family, side, plain, indicators, stopAtr, targetR: targetR ?? null })),
  // One competition bot: ?bot=stocks-bull (or ?view=crypto for that world's first bot).
  "/api/bot": u => { const id = u.searchParams.get("bot"); const v = u.searchParams.get("view"); const cur = settings();
    const b = id ? botById(id, cur) : competitors(cur).find(x => x.view === viewOf(v)) ?? botById(null, cur); const view = readJson<Record<string, unknown> | null>(botFiles(b.id).view, null); return view && { ...view, checkingSince: checkingSince() }; },
  // Current names: a fired bot's seat shows its recruit's name.
  "/api/bots": () => competitors(settings()).map(({ id, name, view, side, motto, lighterCrypto, evil, kin, kinOf }) => ({ id, name: readJson<{ name?: string } | null>(botFiles(id).view, null)?.name ?? name, view, side, motto: motto ?? "", lighterCrypto: !!lighterCrypto, evil: evil ?? null, kin: kin ?? null, kinOf: kinOf ?? null })),
  "/api/competition": () => { const c = readJson<Record<string, unknown> | null>(COMPETITION(), null); return c && { ...c, checkingSince: checkingSince() }; },
  // The Accountant screen, and the owner's yes or no on a decision waiting there.
  // The decisions are read live (owner, 2026-12-01: "Waiting for your decision does not work": office.json is rewritten
  // only at the next check, so an answer did not show until then).
  // The bank's books (src/bot/books.ts): every line, one sheet per player, one row per week, the checks and the closed books.
  "/api/books": () => { const st = settings(), b = readBooksFile(st); if (!b) return { open: false, bank: bankOf(st) }; const v = readBooks(b, playersMoney(st));
    return { open: true, bank: bankOf(st), openedAt: b.openedAt, lines: [...b.lines].reverse().slice(0, 1000), count: b.lines.length, ...v, previous: b.previous, seats: { players: workingPlayers(st), max: st.competition.maxPlayers }, grant: st.competition.startGrant }; },
  "/api/office": () => { const o = readJson<Record<string, unknown> | null>(OFFICE(), null); if (!o) return null; const list = readApprovals(); mergeAnswers(list);
    // The owner's orders not carried out yet (they leave the answers file when the check does them): shown as "on its way".
    const orders = Object.entries(readJson<Record<string, { answer: string; at: string }>>(ANSWERS(), {})).filter(([k, x]) => x.answer === "yes" && /^(payout|close|fire|unfire|rehire)-/.test(k)).map(([k, x]) => ({ key: k, at: x.at }));
    return { ...o, approvals: [...list].sort((x, y) => (x.at < y.at ? 1 : -1)), orders, checking: checkingSince() }; },
  "/api/twins": () => readJson(TWINS(), null),
  // The Chart Fanatics guild: the ranking (?n=12 adds that player's trades, log and curves). The cards are config/fanatics.json.
  "/api/fanatics": u => { const v = readJson<{ players: { n: number; open: { symbol: string; side: string; qty: number; entry: number; now: number; pnl: number }[] }[] } | null>(FAN_VIEW(), null); const n = Number(u.searchParams.get("n")) || null;
    if (!v) return { players: null, why: settings().competition.fanatics ? "The guild opens at the next check, in a few minutes." : "The guild is switched off in config/settings.json (competition.fanatics)." };
    const cards = new Map(fanCards().map(c => [c.n, c])); const players = v.players.filter(p => cards.has(p.n)).map(p => { const c = cards.get(p.n)!; return { ...p, ...c, past: pastOf(c.test) }; });
    const answers = readJson<Record<string, { answer: string }>>(ANSWERS(), {}); const seat = new Map(activeFans().map(h => [h.n, h.id]));
    return { ...v, players: players.map(p => ({ ...p, seat: seat.get(p.n) ?? null, ordered: answers[fanOrder(p.n)]?.answer === "yes" })), bank: bankOf().available, deskFull: deskFull(), seats: { players: workingPlayers(), max: settings().competition.maxPlayers }, ...(n ? { detail: fanDetail(n) } : {}) }; },
  // Every player's open trades in one small list (owner, 2026-12-02: "a list with all the active trades of the players"),
  // read from the players' screen files the check writes, so it costs nothing to ask every 30 seconds.
  "/api/positions": () => {
    type Pos = { key: string; symbol: string; tf: string; side: string; qty: number; qty0?: number; entry: number; entryDate: string; stop: number; strategyId: string; price?: number; pnl?: number; realized?: number; funding?: number; nextStop?: { px: number; name: string } | null; legs?: { hits?: number }; lev?: number };
    const names = new Map(STRATEGIES.map(s => [s.id, s.name])); const rows: unknown[] = []; let at: string | null = null;
    for (const b of competitors(settings())) {
      const v = readJson<{ name?: string; equity?: number; at?: string; positions?: Pos[] } | null>(botFiles(b.id).view, null); if (!v) continue;
      if (v.at && (!at || v.at > at)) at = v.at;
      for (const p of v.positions ?? []) rows.push({ id: b.id, name: v.name ?? b.name, key: p.key, symbol: p.symbol, tf: p.tf, side: p.side, entry: p.entry, entryDate: p.entryDate, price: p.price ?? null,
        pnl: p.pnl ?? null, realized: p.realized ?? 0, funding: p.funding ?? 0, size: Math.abs(p.qty * (p.price ?? p.entry)), equity: v.equity ?? null, stop: p.nextStop?.px ?? p.stop, stopName: p.nextStop?.name ?? "stop",
        tps: p.legs?.hits ?? 0, lev: p.lev ?? null, strategy: names.get(p.strategyId) ?? fanRuleName(p.strategyId) });
    }
    return { at, rows };
  },
  // The Players Guild: this generation's candidates, the bank, the owner's orders and the guild's hires.
  "/api/guild": () => { const answers = readJson<Record<string, { answer: string }>>(ANSWERS(), {}); const r = readRoster();
    // A hired candidate is a player now: it leaves the guild list (owner, 2026-12-01).
    const hiredKeys = new Set([...(r.guild ?? []), ...(r.evil ?? [])].map(h => h.key)); const g0 = readJson<{ candidates?: { id: string }[] } | null>(GUILD(), null);
    const g = g0 ? { ...g0, candidates: (g0.candidates ?? []).filter(c => !hiredKeys.has(`hire-guild-${c.id}`)) } : null;
    return { guild: g, bank: bankOf(), grant: settings().competition.startGrant, ordered: Object.keys(answers).filter(k => k.startsWith("hire-guild-") && answers[k].answer === "yes").map(k => k.slice(11)),
      // Fired players with a good record (they delivered a profit to the bank): their last trade, why they were fired, and a Rehire button.
      players: workingPlayers(), maxPlayers: settings().competition.maxPlayers, deskFull: deskFull(), maxGuild: settings().competition.maxGuild,
      fired: newest(r.fired.filter(f => goodRecord(f) && !f.rehired), settings().competition.maxGuild - ((g as { candidates?: unknown[] } | null)?.candidates?.length ?? 0)).map(f => { let why = f.why, lastPnl = f.lastPnl;
        if (why == null && f.file) { const old = readJson<{ fired?: { reason?: string }; trades?: { exitDate: string; pnl: number; symbol: string; entryDate: string }[] } | null>(join(P.bot, f.file), null);
          why = old?.fired?.reason ?? ""; const byTrade = new Map<string, { exitDate: string; pnl: number }>(); for (const t of old?.trades ?? []) { const k = `${t.symbol}|${t.entryDate}`; const w = byTrade.get(k); byTrade.set(k, { exitDate: w && w.exitDate > t.exitDate ? w.exitDate : t.exitDate, pnl: (w?.pnl ?? 0) + t.pnl }); }
          lastPnl = +([...byTrade.values()].sort((x, y) => (x.exitDate < y.exitDate ? -1 : 1)).at(-1)?.pnl ?? 0).toFixed(2); }
        return { key: `rehire-${f.slot}-${f.recruit}`, slot: f.slot, name: f.name, badges: f.badges, bestStreak: f.bestStreak, tier: f.tier, trades: f.trades, delivered: f.delivered ?? 0, returned: f.returned ?? 0, lastPnl: lastPnl ?? 0, why: why ?? "", hiredAt: f.hiredAt, firedAt: f.firedAt, side: f.genes?.side ?? null, world: f.genes?.world ?? null, ordered: answers[`rehire-${f.slot}-${f.recruit}`]?.answer === "yes" }; }),
      // The family tree: every trader of the guild, the real traders it came from, and how its own trading really went.
      tree: (() => { const bots = readJson<{ bots?: { id: string; index: number; totalReturnPct: number; badges: number; stopped: unknown; twin: { returnPct: number } | null; report?: unknown; month?: unknown }[] } | null>(COMPETITION(), null)?.bots ?? [];
        return (r.guild ?? []).map(h => { const b = bots.find(x => x.id === h.id), f = r.fired.find(x => x.slot === h.id); return { id: h.id, name: h.name, line: h.line ?? 1, parents: h.parents ?? (h.of ? [competitors(settings()).find(x => x.id === h.of)?.name ?? r.guild?.find(x => x.id === h.of)?.name ?? ""].filter(Boolean) : []), invented: (h.invented ?? []).map(id => GENES.find(x => x.id === id)?.name ?? id),
          hiredAt: h.hiredAt, stopped: !!h.firedAt, returnPct: +(f?.returnPct ?? b?.totalReturnPct ?? 0).toFixed(2), stars: f?.badges ?? b?.badges ?? 0, twinPct: h.firedAt ? null : b?.twin?.returnPct ?? null }; }); })(),
      hired: [...(r.guild ?? []).filter(h => !h.kin).map(h => ({ id: h.id, cand: h.cand, name: h.name, hiredAt: h.hiredAt, firedAt: h.firedAt ?? null, type: "strategist" })), ...(r.evil ?? []).filter(h => h.style === "angel").map(h => ({ id: h.id, cand: h.key.slice(11), name: h.name, hiredAt: h.hiredAt, firedAt: h.firedAt ?? null, type: "builder" }))] }; },
  // Pictures the owner put in web/portraits/ to replace the drawn portraits.
  "/api/portraits": () => { try { return readdirSync(join(ROOT, "web", "portraits")).filter(f => /\.(png|jpe?g|webp)$/i.test(f)); } catch { return []; } },
  // The owner hires an evil twin (or takes the order back before the next check). Kept with the owner's answers on this PC.
  "/api/hire": async (_u, req) => { if (req.method !== "POST") return { error: "use POST" }; const b = await req.json().catch(() => null) as { key?: string; yes?: boolean } | null;
    if (!b || typeof b.key !== "string" || !/^(hire-(cf-\d+|evil-[a-z-]+-\d+(-g\d+)?|guild-g\d+-\d+|(devil|angel)-[a-z0-9-]+-\d+-\d+)|rehire-[a-z0-9-]+-\d+)$/.test(b.key) || typeof b.yes !== "boolean") return { error: "send {key, yes}" };
    const answers = readJson<Record<string, { answer: string; at: string }>>(ANSWERS(), {}); answers[b.key] = { answer: b.yes ? "yes" : "no", at: new Date().toISOString().slice(0, 16) }; writeJson(ANSWERS(), answers); if (b.yes) checkSoon(); return { ok: true, key: b.key, answer: answers[b.key].answer }; },
  // Planning genes was removed in the owner's review (2026-12-01): "I don't want to plan their genes, they will do it".
  "/api/gene": async () => ({ error: "the players choose their own genes now (owner review, 2026-12-01)" }),
  // The owner fires a participant (or takes it back before the next check). Kept with the owner's answers on this PC as
  // fire-<seat>-<recruit>; the next trading check closes its positions, settles its loan and hires a recruit.
  "/api/fire": async (_u, req) => { if (req.method !== "POST") return { error: "use POST" }; const b = await req.json().catch(() => null) as { bot?: string; recruit?: number; yes?: boolean } | null;
    if (!b || typeof b.bot !== "string" || !competitors(settings()).some(p => p.id === b.bot) || !Number.isInteger(b.recruit) || typeof b.yes !== "boolean") return { error: "send {bot, recruit, yes}" };
    const key = `fire-${b.bot}-${b.recruit}`; const answers = readJson<Record<string, { answer: string; at: string }>>(ANSWERS(), {}); if (b.yes) answers[key] = { answer: "yes", at: new Date().toISOString().slice(0, 16) }; else delete answers[key];
    writeJson(ANSWERS(), answers); writeCompetition(); if (b.yes) checkSoon(); return { ok: true, key, fire: b.yes }; },
  // The owner's other orders from the profiles and the Twins screen (owner, 2026-11-30): close a position
  // (close-<bot>-<recruit>-<chart>), send the profit above the grant to the accountant (payout-<bot>-<recruit>), or join a
  // hired evil twin or devil with its angel (fuse-<id>). Kept with the owner's answers; a check starts at once to do it.
  "/api/act": async (_u, req) => { if (req.method !== "POST") return { error: "use POST" }; const b = await req.json().catch(() => null) as { key?: string; yes?: boolean } | null;
    if (!b || typeof b.key !== "string" || typeof b.yes !== "boolean") return { error: "send {key, yes}" };
    const ids = new Set(competitors(settings()).map(p => p.id)); const m = /^(close|payout|fuse)-(.+)$/.exec(b.key); if (!m) return { error: "unknown order" };
    const ok = m[1] === "fuse" ? ids.has(m[2]) : m[1] === "payout" ? /-\d+$/.test(m[2]) && ids.has(m[2].replace(/-\d+$/, "")) : [...ids].some(id => m[2].startsWith(`${id}-`) && /^\d+-\S+@[0-9a-z]+$/.test(m[2].slice(id.length + 1)));
    if (!ok) return { error: "unknown player or chart" };
    const answers = readJson<Record<string, { answer: string; at: string }>>(ANSWERS(), {}); if (b.yes) answers[b.key] = { answer: "yes", at: new Date().toISOString().slice(0, 16) }; else delete answers[b.key];
    writeJson(ANSWERS(), answers); writeCompetition(); if (b.yes) checkSoon(); return { ok: true, key: b.key, ordered: b.yes }; },
  "/api/approve": async (_u, req) => { if (req.method !== "POST") return { error: "use POST" }; const b = await req.json().catch(() => null) as { id?: string; yes?: boolean } | null;
    if (!b || typeof b.id !== "string" || typeof b.yes !== "boolean") return { error: "send {id, yes}" }; const a = answer(b.id, b.yes); if (a && b.yes) checkSoon(); return a ? { ok: true, approval: a } : { error: "no such decision" }; },
  "/api/resume": (u, req) => (req.method === "POST" ? { resumed: resumeBot(botById(u.searchParams.get("bot")).id) } : { error: "use POST" }),
  "/api/lighter": () => { const snap = readJson<LighterSnapshot | null>(lighterFile(), null); const cur = settings();
    return { snapshot: snap, settings: cur.lighter, readiness: readiness(snap, universe().filter(x => x.class === "stock" || x.class === "metal"), cur) }; },
  "/api/feedback": async (_u, req) => (req.method === "POST" ? saveFeedback(await req.json().catch(() => null)) : readFeedback()),
  "/api/status": () => ({ status: readJson(join(P.derived, "status.json"), null), dataDir: P.derived, port }),
  "/api/refresh": async (_u, req) => { if (req.method !== "POST") return { error: "use POST" }; await tick().catch(() => null); return refresh({ fetch: !offline }); },
};

if (await alreadyRunning()) { if (process.argv.includes("--open")) openWindow(); console.log("TradingDesk is already running."); process.exit(0); }

const OWN = (h: string) => h === `127.0.0.1:${port}` || h === `localhost:${port}`;
/** The request comes from this PC's dashboard: the address it asked for is this server, and a page that sends an order
 *  (anything but GET) is the dashboard itself. Requests from scripts on this PC send no Origin and are allowed. */
function sameMachine(req: Request): boolean {
  if (!OWN(req.headers.get("host") ?? "")) return false;
  if (req.method === "GET" || req.method === "HEAD") return true;
  const o = req.headers.get("origin"); if (!o) return true;
  try { return OWN(new URL(o).host); } catch { return false; }
}
Bun.serve({
  port, hostname: "127.0.0.1", idleTimeout: 180, // a full price update takes longer than Bun's 10 s default
  async fetch(req) {
    const u = new URL(req.url);
    // Only this PC's own dashboard may use the API (audit 2026-12-01): another web page open in the browser could
    // otherwise send "fire", "hire" or "close" to 127.0.0.1, or reach it through a look-alike address (DNS rebinding).
    if (u.pathname.startsWith("/api/") && !sameMachine(req)) return json({ error: "refused: requests must come from the TradingDesk page on this PC" }, 403);
    const h = routes[u.pathname];
    if (h) { try { return json(await h(u, req)); } catch (e) { return json({ error: (e as Error).message }, 500); } }
    if (u.pathname.startsWith("/api/")) return json({ error: "unknown route" }, 404);
    const rel = normalize(u.pathname === "/" ? "/index.html" : u.pathname).replace(/^([/\\])+/, "");
    if (rel.includes("..")) return new Response("Not found", { status: 404 });
    const f = Bun.file(join(ROOT, "web", rel));
    if (!(await f.exists())) return new Response("Not found", { status: 404 });
    return new Response(f, { headers: { "content-type": TYPES[rel.slice(rel.lastIndexOf("."))] ?? "application/octet-stream", "cache-control": "no-store" } });
  },
});
console.log(`TradingDesk running at ${url}`);
// Keep Windows awake while TradingDesk runs (owner, 2026-12-01: the PC slept from 08:03 to 16:47 on the free trading day
// and nobody traded). A hidden PowerShell asks Windows not to sleep (ES_CONTINUOUS | ES_SYSTEM_REQUIRED; the screen may
// still turn off) and exits when this app exits, which hands sleep back to Windows. settings.keepAwake: false turns it off.
if (process.platform === "win32" && settings().keepAwake !== false && !process.argv.includes("--offline")) {
  const ps = `$s=Add-Type -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);' -Name P -Namespace W -PassThru; $null=$s::SetThreadExecutionState(0x80000001); try { Wait-Process -Id ${process.pid} } catch {}`;
  try { Bun.spawn(["powershell", "-NoProfile", "-WindowStyle", "Hidden", "-Command", ps], { stdout: "ignore", stderr: "ignore" }); console.log("Keeping the PC awake while TradingDesk runs (settings.keepAwake)."); } catch { /* no PowerShell: Windows' own sleep settings apply */ }
}
// Every tick: live prices. When a 15-minute bar has closed (checked one minute later, so the price server has it): a full refresh.
const SLOT = 15 * 60000; let slot = -1; let busy = false;
async function loop() {
  if (busy) return; busy = true;
  try {
    const now = Date.now(); const s = Math.floor((now - 60000) / SLOT);
    if (!offline) await tick(now).catch(e => console.error("Live prices failed:", e.message));
    if (s !== slot) { slot = s; await refresh({ fetch: !offline, now }); } else if (offline) writeBoard(now);
  } catch (e) { console.error("Refresh failed:", (e as Error).message); } finally { busy = false; }
}
loop(); setInterval(loop, Math.max(15, st.tickSeconds) * 1000);
if (process.argv.includes("--open")) openWindow();
