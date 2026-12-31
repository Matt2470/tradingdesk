// Dashboard front end. Plain JavaScript, no libraries, works offline.
// Every value that comes from a file or the network goes through esc() before it reaches the page.
"use strict";
const $main = document.getElementById("main"), $tip = document.getElementById("tip");
// The pixel scenes (the office, the guild's break room) live in their own box above the screen, so the 30-second refresh
// of the screen never reloads them and the players keep walking (an iframe reloads whenever it is replaced or moved).
$main.innerHTML = `<div id="scene" class="pixel-scene" hidden></div><div id="screen"><p class="empty">Loading…</p></div>`;
const $scene = document.getElementById("scene"), $screen = document.getElementById("screen");
const SCENES = { competition: { src: "/cozy/office.html?embed=1", title: "The office: the players in the Dubai tower", link: "Open the office full size" },
  guild: { src: "/cozy/guild.html?embed=1", title: "The guild's break room: the candidates on their lunch break; click one to jump to its card", link: "Open the break room full size" },
  fanatics: { src: "/cozy/fanatics.html?embed=1", title: "The Chart Fanatics guild: 59 players at their desks; click one to see its page", link: "Open the hall full size" } };
function showScene(name) { const s = OFFICE_ON ? null : SCENES[name === "fanatics" && location.hash.includes("/") ? "" : name];
  if (!s) { if (!$scene.hidden) { $scene.hidden = true; $scene.innerHTML = ""; $scene.dataset.src = ""; } return; }
  $scene.hidden = false; if ($scene.dataset.src === s.src) return; $scene.dataset.src = s.src;
  $scene.innerHTML = `<iframe class="office-frame${name === "fanatics" ? " hall-frame" : ""}" src="${s.src}" title="${esc(s.title)}"></iframe><p class="small"><a href="${s.src.replace("?embed=1", "")}">${esc(s.link)}</a></p>`; }
// A hire from inside the break room refreshes the Guild screen at once.
addEventListener("message", e => { if (e.origin !== location.origin) return;
  if (e.data === "guild-changed" && location.hash.startsWith("#guild")) render();
  if (e.data?.fan) { location.hash = `#fanatics/${Number(e.data.fan)}`; return; }
  // A candidate clicked in the break room: its card on the Guild screen, with its stats and the Hire button.
  if (e.data?.pick) { const el = document.getElementById(`cand-${e.data.pick}`); if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); } } });
const C = { strategy: "#009490", bench: "#C2611F" }; // validated pair, see CLAUDE.md "Charts"
const TFS = ["15m", "30m", "1h", "4h", "1d"];
const TF_NAME = { "1m": "1 min (scalp)", "5m": "5 min (scalp)", "15m": "15 min", "30m": "30 min", "1h": "1 hour", "4h": "4 hours", "1d": "daily" };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const api = async (p, opt) => { const r = await fetch(p, opt); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Request failed (${r.status})`); return r.json(); };
const num = (v, d = 2) => (v == null || !isFinite(v) ? "–" : Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
/** Prices: enough decimals for cheap coins, two for everything else. */
const price = v => (v == null || !isFinite(v) ? "–" : "$" + num(v, Math.abs(v) < 1 ? 4 : Math.abs(v) < 20 ? 3 : 2));
const money = (v, d = 0) => (v == null || !isFinite(v) ? "–" : (v < 0 ? "−$" : "$") + num(Math.abs(v), d));
const signed = (v, d = 0, unit = "$") => { if (v == null || !isFinite(v)) return "–"; const cls = v > 0 ? "gain" : v < 0 ? "loss" : ""; const s = (v > 0 ? "+" : v < 0 ? "−" : "") + (unit === "$" ? "$" + num(Math.abs(v), d) : num(Math.abs(v), d) + unit); return `<span class="${cls}">${s}</span>`; };
const pct = (v, d = 1) => signed(v, d, "%");
/** Bar keys: "2026-11-13" (daily) or "2026-11-13T14:30" (UTC). Shown in the PC's own time. */
const bar = d => { if (!d) return "–"; const s = String(d); const yr = y => (y !== new Date().getFullYear() ? { year: "numeric" } : {}); if (s.length === 10) { const t = new Date(s + "T12:00:00Z"); return t.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...yr(t.getFullYear()) }); } const t = new Date((s.length === 13 ? s + ":00" : s.slice(0, 16)) + ":00Z"); return t.toLocaleString("en-GB", { day: "numeric", month: "short", ...yr(t.getFullYear()), hour: "2-digit", minute: "2-digit" }); };
const when = iso => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never");
const clock = iso => (iso ? new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "–");
const pf = v => (v >= 99 ? "no losses" : num(v, 2));
const stat = (label, value) => `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>`;
const safeUrl = u => (/^https?:\/\//i.test(u) ? u : null);
const links = s => (s ?? []).map(safeUrl).filter(Boolean).map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">source ${i + 1}</a>`).join(", ");
let VIEW = "market";
const q = p => p + (p.includes("?") ? "&" : "?") + "view=" + VIEW;
/** The four competition bots (from /api/bots) and the one shown on the Paper bots screen. */
let BOTS = []; let BOT = "stocks-bull";
const BOT_COLOR = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100"]; // validated categorical slots 1-4 (dataviz palette), fixed order by bot
const botColor = id => (String(id).startsWith("evil-") ? "#E5484D" : BOT_COLOR[Math.max(0, BOTS.findIndex(b => b.id === id))] ?? BOT_COLOR[0]);
const WORLD = b => (b.view === "crypto" ? "crypto" : "stocks and gold");
const ROLE = b => b.side === "both" ? `free on ${b.lighterCrypto ? "any Lighter crypto" : WORLD(b)}` : `${b.side === "short" ? "bearish" : "bullish"} on ${WORLD(b)}`;
/** Bot against its random twin: did it do better than chance on the same charts? */
const twinLine = (botPct, twin) => !twin ? "" : `${signed(botPct - twin.returnPct, 1, "%")} vs its random twin`;
async function loadBots() { const [b, pics] = await Promise.all([api("/api/bots"), window.PORTRAIT_FILES ? Promise.resolve(window.PORTRAIT_FILES) : api("/api/portraits").catch(() => [])]); BOTS = b; window.PORTRAIT_FILES = pics ?? []; return BOTS; }
const botSwitcher = () => `<p class="switch" role="group" aria-label="Which bot">${BOTS.map(b => `<button type="button" data-bot="${esc(b.id)}" aria-pressed="${BOT === b.id}"><i class="swatch" style="background:${botColor(b.id)}"></i>${esc(b.name)} <span class="small">${esc(ROLE(b))}</span></button>`).join("")}</p>`;
const badgeRow = (n, size = 18) => n > 0 ? `<span class="badges" aria-label="${n} star${n === 1 ? "" : "s"}">${Array.from({ length: Math.min(n, 12) }, () => `<svg width="${size}" height="${size}" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.5 7.7l5.9-.9z" fill="#C9962B" stroke="#8A6514" stroke-width="1"/></svg>`).join("")}${n > 12 ? ` ×${n}` : ""}</span>` : `<span class="small">no stars yet</span>`;
const KIND = { milestone: ["gain", "Star"], level: ["gain", "Star (own money)"], unfire: ["", "Firing taken back"], loan: ["", "Loan"], deposit: ["gain", "Owner's deposit"], left: ["", "Left the desk"], prize: ["loss", "Prize"], save: ["warn", "Saved (old rule)"], fired: ["loss", "Stopped"], interest: ["loss", "Interest"], repay: ["gain", "Repaid"], hired: ["", "Hired"], strike: ["warn", "Strike"], active: ["gain", "Busy week"], bonus: ["gain", "Prize"] };
/** The latest style test of the profile shown (set by the profile before it draws the genes). */
let STYLE_NOTE = null;
const kindTag = k => { const [c, t] = KIND[k] ?? ["", k]; return `<span class="${c}">${esc(t)}</span>`; };
const TIER_CLS = ["rookie", "pro", "master", "expert"];
const tierTag = (level, name) => `<span class="tier ${TIER_CLS[level] ?? "rookie"}">${esc(name)}</span>`;
/** "3 of 4 stars to Pro" */
function streakText(stars, toNext, tiers, names, level) { if (toNext == null) return `${stars} stars: top tier reached`; const goal = stars + toNext; return `${stars} of ${goal} stars to ${names[level + 1] ?? ""}`; }
const ord = n => n + (n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th");
/** Who has been checking the bots: GitHub's runs and this PC's turns. */
function checksPanel(c) {
  const k = c.checks; if (!k || !k.last?.length) return "";
  const last = k.last[0]; const age = Date.now() - Date.parse(last.at); const [cls, word] = botState(last.at);
  const who = by => (by === "PC" ? "this PC" : by);
  const day = Object.entries(k.last24h ?? {}).map(([b, n]) => `${who(b)} ${n}`).join(", ");
  const note = k.sync?.note ? ` <span class="small">(${esc(k.sync.note)})</span>` : "";
  // Only a trading PC carries out the owner's orders (hires, closes, "Send profits"): say so loudly when it cannot.
  const stuck = k.shared && k.sync?.trading === false ? `<p class="gapnote"><strong>This PC can only watch right now, so your orders are waiting.</strong> Hires, closed trades and "Send profits" are kept on this PC and only happen when it can save the bots' state to GitHub again. GitHub keeps the players trading meanwhile. Reason: ${esc(k.sync.note ?? "the shared copy could not be read")}. The PC tries to repair this at every check; if this message stays for more than an hour, restart the app.</p>` : "";
  return `<div class="panel goal" data-bot-at="${esc(last.at)}"><span class="dot ${cls}" data-bot-dot></span> <strong data-bot-word>${esc(word)}</strong> · last check ${esc(clock(last.at))} by ${esc(who(last.by))}, <span data-ago="${esc(last.at)}">${agoText(age)}</span>.
    ${stuck}${(k.gaps ?? []).length ? `<p class="small gapnote"><strong>No check for ${k.gaps.length === 1 ? "one stretch" : `${k.gaps.length} stretches`} in the last day:</strong> ${k.gaps.slice(-3).map(g => `${esc(clock(g.from))} to ${esc(clock(g.to))} (${Math.floor(g.minutes / 60)} h ${g.minutes % 60} min)`).join(", ")}. The bots catch up the bars they missed at the next check, but nothing was opened or closed in between. Keep the PC awake, or check that GitHub runs.</p>` : ""}
    <span class="small">Checks in the last 24 hours: ${esc(day || "none")}. ${k.shared ? "GitHub and this PC take turns: whoever checks first saves the bots' state, so they keep trading when either one is off." : ""}</span>${note}</div>`;
}
function duelsPanel(c, name) {
  const d = c.duels; if (!d?.current) return ""; const nm0 = name; name = id => d.names?.[id] ? `<span class="angelname">${esc(d.names[id])}</span>` : nm0(id);
  const row = p => `<div class="duel">${name(p.a)} <strong class="${p.winner === p.a ? "gain" : ""}">${pct(p.aPct, 2)}</strong><span class="vs">vs</span><strong class="${p.winner === p.b ? "gain" : ""}">${pct(p.bPct, 2)}</strong> ${name(p.b)}</div>`;
  return `<h2>This week's duels</h2><div class="panel duels">${d.current.pairs.map(row).join("")}<p class="small" style="margin:6px 0 0">Week of ${esc(new Date(d.current.week + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short" }))}. The better trading result of the week wins 3 points, a draw 1. Pairs rotate so everyone meets everyone every three weeks.</p></div>
    <details class="detail"><summary><strong>Duel league</strong>${d.table[0] && d.table[0].points ? `: ${esc(c.bots.find(b => b.id === d.table[0].id)?.name ?? "")} leads with ${d.table[0].points} points` : ""}</summary><table class="compact"><thead><tr><th>Bot</th><th class="num">Points</th><th class="num">Won</th><th class="num">Drawn</th><th class="num">Lost</th></tr></thead><tbody>${d.table.map(r => `<tr><td>${name(r.id)}</td><td class="num">${r.points}</td><td class="num">${r.won}</td><td class="num">${r.drawn}</td><td class="num">${r.lost}</td></tr>`).join("")}</tbody></table>
    ${d.past.length ? d.past.slice(0, 6).map(w => `<p class="small" style="margin:4px 0">Week of ${esc(w.week)}: ${w.pairs.map(p => p.winner ? `${esc(c.bots.find(b => b.id === p.winner)?.name ?? d.names?.[p.winner] ?? "")} won (${pct(p.aPct, 1)} vs ${pct(p.bPct, 1)})` : "draw").join(" · ")}</p>`).join("") : ""}</details>`;
}
/** The other three bots, seen from one bot's screen: how they are doing and the gap to the leader. */
function rivalsPanel(c, me) {
  if (!c) return ""; const others = c.bots.filter(b => b.id !== me.id); const mine = c.bots.find(b => b.id === me.id); if (!mine) return "";
  const lead = [...c.bots].sort((a, b) => b.badges - a.badges || (b.month?.returnPct ?? 0) - (a.month?.returnPct ?? 0))[0];
  const duel = c.duels?.current?.pairs.find(p => p.a === me.id || p.b === me.id); const oppId = duel && (duel.a === me.id ? duel.b : duel.a); const opp = duel && (c.bots.find(b => b.id === oppId) ?? (c.duels.names?.[oppId] ? { name: c.duels.names[oppId] } : null));
  const myPct = duel ? (duel.a === me.id ? duel.aPct : duel.bPct) : 0, oppPct = duel ? (duel.a === me.id ? duel.bPct : duel.aPct) : 0;
  return `<h2>The rivals</h2><div class="panel">${opp ? `<p style="margin:0 0 8px"><strong>This week's duel:</strong> ${esc(mine.name)} ${pct(myPct, 2)} against ${esc(opp.name)} ${pct(oppPct, 2)}: ${myPct > oppPct + 0.05 ? `<span class="gain">ahead</span>` : myPct < oppPct - 0.05 ? `<span class="loss">behind</span>` : "level"}.</p>` : ""}
    <table class="compact"><thead><tr><th>Bot</th><th>Tier</th><th>Stars</th><th class="num">This month</th><th class="num">Account</th><th class="num">Open</th></tr></thead><tbody>${others.map(b => `<tr class="click" data-gobot="${esc(b.id)}"><td><i class="swatch" style="background:${botColor(b.id)}"></i>${esc(b.name)}${b.id === lead.id ? ` <span class="tag in">leader</span>` : ""}</td><td>${tierTag(b.tier, b.tierName)}</td><td>${b.badges}</td><td class="num">${pct(b.month?.returnPct ?? 0, 2)}</td><td class="num">${money(b.equity, 2)}</td><td class="num">${b.positions}</td></tr>`).join("")}</tbody></table>
    ${c.bots.every(b => !b.badges && !(b.month?.returnPct)) ? `<p class="small" style="margin:6px 0 0">Nobody leads yet.</p>` : lead.id === me.id ? `<p class="small" style="margin:6px 0 0">${esc(mine.name)} leads the month.</p>` : `<p class="small" style="margin:6px 0 0">Gap to ${esc(lead.name)}: ${lead.badges - mine.badges > 0 ? `${lead.badges - mine.badges} badge${lead.badges - mine.badges === 1 ? "" : "s"} and ` : ""}${num((lead.month?.returnPct ?? 0) - (mine.month?.returnPct ?? 0), 2)} points of trading result.${mine.hungry ? " Last and behind: trading a few more charts to catch up." : ""}</p>`}</div>`;
}
const pct0money = v => `<span class="${v > 0.005 ? "gain" : v < -0.005 ? "loss" : ""}">${v < 0 ? "−" : ""}${money(Math.abs(v), 2)}</span>`;
/** Where the account sits between the bust line (half the grant) and the target (twice the grant). */
function progressBar(equity, grant, level, bust) {
  const lo = bust ?? grant / 2, hi = level || grant * 2; const at = Math.max(0, Math.min(1, (equity - lo) / (hi - lo))); const start = (grant - lo) / (hi - lo);
  return `<div class="prog" role="img" aria-label="${esc(money(equity, 2))} between the bust line ${esc(money(lo))} and the target ${esc(money(hi))}">
    <div class="track"><span class="startmark" style="left:${(start * 100).toFixed(1)}%"></span><span class="fill ${equity >= grant ? "up" : "down"}" style="left:${(Math.min(start, at) * 100).toFixed(1)}%;width:${(Math.abs(at - start) * 100).toFixed(1)}%"></span><span class="knob" style="left:${(at * 100).toFixed(1)}%"></span></div>
    <div class="ends small"><span>Stop line ${money(lo)}</span><span>Star ${money(hi)}</span></div></div>`;
}
/** A trader's open trades and closed trades (the Paper bots screen and the profile use the same tables). */
/** The leverage of an open position and the player's own money in it. The ready-made engines keep no leverage on the
 * position: they hold one position with the whole account, so it is the position's size when opened against the account then. */
const ownIn = (p, b) => { const size = Math.abs(p.qty * p.entry); const lev = p.lev ?? (b.positions.length === 1 && b.equity - (p.pnl ?? 0) > 0 ? size / (b.equity - (p.pnl ?? 0)) : null); return lev ? { lev, own: size / Math.max(1, lev) } : null; };
const worthNow = p => Math.abs(p.qty * (p.price ?? p.entry));
const openTrades = b => b.positions.length ? `<div class="table-wrap"><table><thead><tr><th>Symbol</th><th>Chart</th><th>Direction</th><th>Opened</th><th class="num" title="What the whole position is worth now, with the borrowed part">Position</th><th class="num" title="The part of the position that is the player's own money; the rest is borrowed (leverage)">Own money in it</th><th class="num">Profit</th><th class="num">Entry</th><th class="num">Now</th><th class="num">Next stop</th><th class="num">Next take-profit</th><th class="num">Still open</th></tr></thead><tbody>${b.positions.map(p => `<tr><td class="sym">${esc(p.symbol)}</td><td>${esc(TF_NAME[p.tf])}</td><td>${esc(p.side)}</td><td>${esc(bar(p.entryDate))}</td><td class="num"><strong>${money(worthNow(p), 2)}</strong></td><td class="num">${(o => o ? `${money(o.own, 2)}<br><span class="small">${num(o.lev, 1)}× leverage</span>` : "–")(ownIn(p, b))}</td><td class="num">${signed(p.pnl, 2)}</td><td class="num">${price(p.entry)}</td><td class="num">${price(p.price)}</td><td class="num">${!p.nextStop && !(p.stop > 0) ? `<span class="small" title="This player's engine has no fixed stop price: it closes when the price turns back from its best point.">follows the price</span>` : p.nextStop ? `${price(p.nextStop.px)}<br><span class="small${p.legs?.hits ? " gain" : ""}">${esc(p.nextStop.name)}${p.legs?.hits ? ", profit protected" : ""}</span>` : price(p.stop)}</td><td class="num">${!p.nextStop && !(p.stop > 0) ? "–" : p.target ? price(p.target) : `<span class="small" title="Both take-profits filled. The last part has no fixed target: it closes when the price falls back to the rising stop.">none, rides the stop</span>`}</td><td class="num">${p.qty0 ? num(p.qty / p.qty0 * 100, 0) + "%" : "100%"}</td></tr>`).join("")}</tbody></table></div><p class="small">${b.positions.length > 1 ? "All positions together" : "The position"}: ${money(b.positions.reduce((t, p) => t + worthNow(p), 0), 2)}, ${num(b.positions.reduce((t, p) => t + worthNow(p), 0) / Math.max(1, b.equity), 1)}× the account of ${money(b.equity, 2)}.${b.positions.reduce((t, p) => t + worthNow(p), 0) > b.equity ? " It can be bigger than the account because part of it is borrowed (leverage)." : ""} Only the profit or loss moves the account.</p>` : `<p class="empty">No open trades.</p>`;
/** Closed trades, one row per trade (owner, 2026-12-05: "I can see 3 losses in a row for a trade that was not working"):
 * the parts a trade closed in (stepped stops, take-profits, the rising stop) are added together in one row, each part
 * listed under it with its own result. */
const closedTrades = s => {
  if (!s.length) return `<p class="empty">No closed trades yet.</p>`;
  const groups = []; const by = new Map();
  for (const t of s) { const k = `${t.symbol}|${t.tf}|${t.side}|${t.entryDate}`; let g = by.get(k); if (!g) { g = { k, parts: [] }; by.set(k, g); groups.push(g); } g.parts.push(t); }
  const rows = groups.reverse().slice(0, 100).map(g => { const p = g.parts, t = p[p.length - 1]; const pnl = p.reduce((a, x) => a + x.pnl, 0);
    const ret = p.reduce((a, x) => a + x.retPct * (x.frac ?? 1 / p.length), 0) / (p.reduce((a, x) => a + (x.frac ?? 1 / p.length), 0) || 1);
    const why = p.length === 1 ? `<strong>${esc(REASON[t.reason] ?? t.reason)}</strong>${t.explain ? `<br><span class="small">${esc(t.explain)}</span>` : ""}`
      : `<strong>Closed in ${p.length} parts</strong><br><span class="small">${p.map(x => `${esc(REASON[x.reason] ?? x.reason)} ${signed(x.pnl, 2)}`).join(" · ")}</span>${t.explain ? `<br><span class="small">${esc(t.explain)}</span>` : ""}`;
    return `<tr><td class="sym">${esc(t.symbol)}</td><td>${esc(TF_NAME[t.tf])}</td><td>${esc(t.side)}</td><td>${esc(bar(t.entryDate))}</td><td>${esc(bar(t.exitDate))}</td><td class="num">${(x => x > 0 ? money(x, 2) : "–")(p.reduce((a, x) => a + Math.abs((x.qty ?? 0) * x.entry), 0))}</td><td class="why">${why}</td><td class="num">${pct(ret, 2)}</td><td class="num">${signed(pnl, 2)}</td></tr>`; });
  return `<div class="table-wrap"><table><thead><tr><th>Symbol</th><th>Chart</th><th>Direction</th><th>Opened</th><th>Closed</th><th class="num" title="What the whole position was worth when it opened, with the borrowed part">Position</th><th>How it closed</th><th class="num">Return</th><th class="num">Profit</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
};
/** Closed trades counted whole (a trade closed in parts by its take-profits counts once), with how many were won. */
const wholeCount = ts => { const m = new Map(); for (const t of ts) { const k = `${t.symbol}|${t.entryDate}`; m.set(k, (m.get(k) ?? 0) + t.pnl); } return `${m.size} (${[...m.values()].filter(v => v > 0).length} won)`; };
/** A ready-made bot's open position in words: which way, how big against the account, and why it is not a trade yet. */
const openLine = r => Math.abs(r.positionUsd ?? 0) < 0.01 ? "nothing" : `${r.positionUsd > 0 ? "a long" : "a short"} position worth ${money(Math.abs(r.positionUsd), 0)} <span class="small">(${num(Math.abs(r.positionUsd) / Math.max(1, r.equity), 1)}× the account; its profit or loss is already in the account value, and it counts as a trade when it closes)</span>`;
/** The closed trades of a ready-made bot (evil or angel twin) in the shape of the bots' trade table. */
const replayTrades = r => (r.closed ?? []).map(t => ({ ...t, symbol: t.symbol.split("@")[0], tf: "1h", retPct: t.entry > 0 ? (t.exit / t.entry - 1) * 100 * (t.side === "short" ? -1 : 1) : 0 }));
const replayOpen = (r, sym) => Math.abs(r.position ?? 0) < 1e-12 ? `<p class="empty">No open trades.</p>`
  : `<table><thead><tr><th>Symbol</th><th>Direction</th><th class="num">Size</th><th class="num">Average entry</th><th class="num">Worth now</th></tr></thead><tbody><tr><td class="sym">${esc(sym)}</td><td>${r.position > 0 ? "long" : "short"}</td><td class="num">${num(Math.abs(r.position), 4)}</td><td class="num">${price(r.avgEntry)}</td><td class="num">${money(Math.abs(r.positionUsd), 2)}</td></tr></tbody></table><p class="small">${openLine(r)}</p>`;
/* ---------- game look (owner, 2026-11-26: "a more game like UX") ---------- */
const ROMAN = ["I", "II", "III", "IV"];
const EVIL_LABEL = { "neutral-grid": "Neutral grid", "short-grid": "Short grid", trailing: "Trailing buy / trailing sell", "dca-short": "Martingale short" };
const face = (id, recruit, opts = {}) => (window.portrait ? window.portrait(id, recruit, opts) : "");
/** Any player's own face: a participant (with its recruit), a hired evil twin (its participant gone bad) or a guild trader. */
const faceOf = (b, opts = {}) => b.evilHire?.of === "guest" ? face(b.id, 1, opts) : b.good ? face(b.kinOf ?? b.evilHire?.of ?? b.id, 1, { good: true, goodId: b.id, ...opts }) : b.kin && b.kinOf ? face(b.kinOf, 1, { [b.kin === "angel" ? "angel" : "evil"]: true, hired: true, ...opts }) : b.evilHire && b.evilHire.of !== "guild" ? face(b.evilHire.of, 1, { evil: true, hired: true, ...opts }) : face(b.id, b.evilHire ? 1 : b.recruit, opts);
/** A tier's emblem: a shield with the tier's numeral. */
const emblem = (level, name) => `<svg class="emblem t${level}" viewBox="0 0 40 46" role="img" aria-label="${esc(name)}"><path d="M20 2 L37 8 L35 28 C33 37 26 42 20 44 C14 42 7 37 5 28 L3 8 Z" fill="var(--em)" stroke="#E9D08A" stroke-width="2"/><text x="20" y="29" text-anchor="middle" font-size="15" fill="#FFF8E6" font-family="Palatino Linotype,Book Antiqua,Georgia,serif" font-weight="700">${ROMAN[level] ?? "I"}</text></svg>`;
/** Stars collected toward the next tier, in all (one per doubled loan or extra grant of own money), as stars. */
function streakStars(streak, level, tiers) {
  const goal = tiers[level] ?? tiers.at(-1); const n = Math.max(goal, streak);
  return `<span class="stars" role="img" aria-label="${streak} of ${goal} stars">${Array.from({ length: n }, (_, i) => `<svg viewBox="0 0 20 20" class="${i < streak ? "on" : ""}"><path d="M10 1.5l2.6 5.6 6 .7-4.5 4.1 1.2 6L10 15l-5.3 2.9 1.2-6L1.4 7.8l6-.7z"/></svg>`).join("")}</span>`;
}
/** The backdrop: a city at dusk whose towers are candlesticks. Drawn once. */
let SCENE = "";
function scene() {
  if (SCENE) return SCENE; let x = 0, k = 0, t = ""; const rnd = i => (Math.sin(i * 12.9898) * 43758.5453) % 1;
  while (x < 1600) { const w = 14 + Math.abs(rnd(k)) * 18, h = 60 + Math.abs(rnd(k + 7)) * 170, up = rnd(k + 3) > -0.1, wick = 10 + Math.abs(rnd(k + 5)) * 40;
    t += `<line x1="${x + w / 2}" x2="${x + w / 2}" y1="${520 - h - wick}" y2="520" stroke="${up ? "#2F7D63" : "#8C3B3B"}" stroke-width="2" opacity=".55"/><rect x="${x}" y="${520 - h}" width="${w}" height="${h}" fill="${up ? "#24594A" : "#5E2B2E"}" opacity=".75"/>`;
    for (let wy = 520 - h + 10; wy < 510; wy += 16) if (rnd(k * 31 + wy) > 0.35) t += `<rect x="${x + 4}" y="${wy}" width="3" height="5" fill="#F3D27A" opacity=".55"/>`;
    x += w + 6 + Math.abs(rnd(k + 11)) * 16; k++; }
  SCENE = `<svg class="scene" viewBox="0 0 1600 520" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0D1B2A"/><stop offset=".55" stop-color="#23364A"/><stop offset="1" stop-color="#7A5A3A"/></linearGradient></defs>
    <rect width="1600" height="520" fill="url(#sky)"/><circle cx="1240" cy="140" r="54" fill="#F3D27A" opacity=".85"/><circle cx="1240" cy="140" r="110" fill="#F3D27A" opacity=".08"/>
    <path d="M0 380 L120 300 L240 350 L380 250 L520 340 L660 270 L820 360 L980 280 L1120 350 L1280 260 L1440 330 L1600 290 L1600 520 L0 520Z" fill="#1A2A38" opacity=".9"/>${t}
    <rect y="470" width="1600" height="50" fill="#0D1B2A" opacity=".6"/></svg>`;
  return SCENE;
}
/* ---------- profile: eras, medallions, deeds (src/bot/fame.ts) ---------- */
let PROFILE = null, PROFILE_ERA = null;
const ICONS = {
  badge: `<path d="M12 3l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.8z"/>`,
  candle: `<path d="M7 3v3M7 17v4M17 6v3M17 15v6" stroke="currentColor" stroke-width="1.8"/><rect x="5" y="6" width="4" height="11" rx="1"/><rect x="15" y="9" width="4" height="6" rx="1"/>`,
  laurel: `<path d="M12 21c-5-2-7-6-7-11 2 2 3 3 3 6 0-3 1-5 3-7-1 3 0 6 1 8 1-2 2-5 1-8 2 2 3 4 3 7 0-3 1-4 3-6 0 5-2 9-7 11z"/>`,
  sun: `<circle cx="12" cy="12" r="4.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" stroke="currentColor" stroke-width="1.8"/>`,
  calendar: `<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4" stroke="#0E1923" stroke-width="1.6"/>`,
  gem: `<path d="M6 4h12l3 5-9 11L3 9z"/><path d="M3 9h18M9 4l-1 5 4 11 4-11-1-5" stroke="#0E1923" stroke-width="1.1" fill="none"/>`,
  swords: `<path d="M4 4l9 9M20 4l-9 9M6 16l-2 4 4-2M18 16l2 4-4-2M8 14l2 2M16 14l-2 2" stroke="currentColor" stroke-width="2" fill="none"/>`,
};
/** A medallion: an engraved shield with its icon, its three stars, the progress and the fame it pays. */
function medallion(m, big, locked) {
  const next = m.goals.find(g => m.value < g) ?? m.goals[2]; const val = m.unit === "USD" ? `$${num(m.value, 0)}` : num(m.value, 0);
  return `<div class="med${big ? " big" : ""}${locked ? " locked" : ""}" title="${esc(m.name)}: stars at ${m.goals.map(g => m.unit === "USD" ? "$" + g : g).join(", ")}">
    <span class="medstars">${[0, 1, 2].map(i => `<svg viewBox="0 0 20 20" class="${i < m.stars ? "on" : ""}"><path d="M10 1.5l2.6 5.6 6 .7-4.5 4.1 1.2 6L10 15l-5.3 2.9 1.2-6L1.4 7.8l6-.7z"/></svg>`).join("")}</span>
    <svg class="shield" viewBox="0 0 64 70" aria-hidden="true">${big ? `<g fill="#B8913F" opacity=".9"><path d="M6 46c-4-10-2-22 6-30-1 9 0 16 4 22-5-2-8 2-10 8z"/><path d="M58 46c4-10 2-22-6-30 1 9 0 16-4 22 5-2 8 2 10 8z"/></g>` : ""}
      <path d="M32 3l24 9v22c0 16-11 27-24 33C19 61 8 50 8 34V12z" fill="url(#medg)" stroke="#2A3A48" stroke-width="2"/><path d="M32 8l19 7v19c0 13-9 22-19 27-10-5-19-14-19-27V15z" fill="none" stroke="rgba(255,255,255,.35)"/>
      <g transform="translate(20 21)" fill="#22313E" color="#22313E">${ICONS[m.icon] ?? ""}</g></svg>
    <p class="medval">${locked ? "locked" : `${val}/${m.unit === "USD" ? "$" + num(next, 0) : num(next, 0)}`}</p><p class="medname">${esc(m.name)}</p><p class="medrew">Reward ${num(m.reward, 0)} fame</p></div>`;
}
function eraPanel(p, era) {
  const e = p.eras[era]; const main = e.medallions.find(m => m.main); const rest = e.medallions.filter(m => !m.main);
  return `<section class="pf-era" id="pf-era"><h3>Era stars</h3><p class="pf-sub">${esc(e.name)} era · Stars ${e.stars}/${e.medallions.length * 3}</p>
    ${!e.unlocked ? `<p class="pf-lock">Reach ${esc(e.name)} (${p.tiers[era - 1]} stars earned) to open this era's medals.</p>` : ""}
    <div class="medmain">${medallion(main, true, !e.unlocked)}</div><div class="medgrid">${rest.map(m => medallion(m, false, !e.unlocked)).join("")}</div></section>`;
}
/** A scene for a seat's card: an exchange at dawn for stocks, a mountain of glowing nodes for crypto; darker for evil twins. */
function seatScene(b) {
  const crypto = b.view === "crypto", evil = !!b.evilHire && b.evilHire.of !== "guest"; const sky = evil ? ["#3A0A10", "#0B0405"] : crypto ? ["#1E4A44", "#0B1A1C"] : ["#3B5A7E", "#1A2534"]; const glow = evil ? "#FF4A4A" : "#F3D27A";
  const temple = `<g fill="${evil ? "#2A1A1C" : "#C9C0AE"}" opacity=".95"><path d="M60 150 L160 112 L260 150Z"/><rect x="66" y="150" width="188" height="10"/>${[0, 1, 2, 3, 4, 5].map(i => `<rect x="${76 + i * 31}" y="162" width="14" height="70"/>`).join("")}<rect x="58" y="232" width="204" height="10"/><rect x="50" y="242" width="220" height="10"/></g>`;
  const nodes = `<g stroke="${glow}" stroke-width="1.4" opacity=".7">${[[60, 200, 120, 150], [120, 150, 190, 170], [190, 170, 250, 120], [120, 150, 160, 100], [160, 100, 250, 120], [60, 200, 160, 220], [160, 220, 250, 190], [190, 170, 160, 220]].map(([a, b2, c, d]) => `<line x1="${a}" y1="${b2}" x2="${c}" y2="${d}"/>`).join("")}</g><g fill="${glow}">${[[60, 200], [120, 150], [190, 170], [250, 120], [160, 100], [160, 220], [250, 190]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4"/>`).join("")}</g>`;
  return `<svg viewBox="0 0 320 260" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="sc${b.id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>
    <rect width="320" height="260" fill="url(#sc${b.id})"/><circle cx="240" cy="70" r="34" fill="${glow}" opacity=".8"/><circle cx="240" cy="70" r="80" fill="${glow}" opacity=".08"/>
    <path d="M0 200 L60 160 L120 190 L180 140 L240 180 L320 150 L320 260 L0 260Z" fill="${evil ? "#1A0A0C" : crypto ? "#12302C" : "#2A3A4E"}"/>${crypto ? nodes : temple}</svg>`;
}
/** Every player's open trades in one list, under the office (owner, 2026-12-02: "below the pixel art reunion I don't want
 * the hall of traders, but I want a list with all the active trades of the players"). A row opens the player's page. */
/** The two-week reward (owner, 2026-12-03): $25 a day on average, a bad day can be made up later, a bonus after two weeks. */
function rewardPanel(rw) {
  if (!rw) return "";
  const rows = rw.rows ?? []; const last = (rw.past ?? [])[0];
  const head = `<div class="head"><div><h2 style="margin-top:22px">Two-week reward</h2><p class="sub">Target: ${money(rw.perDay)} a day from closed trades, ${money(rw.perDay * rw.days)} over the ${rw.days} days from ${esc(bar(rw.start))} to ${esc(bar(rw.end))} (a recruit's target counts only its days). A bad day can be made up later. Everyone who reaches it gets a ${money(rw.bonus)} bonus from the accountant's profit; behind the pace, a player watches ${rw.behindExtraCharts} more charts. ${rw.daysLeft} day${rw.daysLeft === 1 ? "" : "s"} left.</p></div></div>`;
  if (!rows.length) return `${head}<p class="empty">The first period starts on ${esc(bar(rw.from))}.</p>`;
  const meter = r => { const w = r.target > 0 ? Math.max(0, Math.min(100, r.made / r.target * 100)) : 0; return `<span class="rw-meter" role="img" aria-label="${num(w, 0)}% of the target"><i style="width:${w.toFixed(1)}%"></i></span>`; };
  const need = r => { const left = r.target - r.made; const days = Math.max(1, rw.daysLeft); return left <= 0 ? `<span class="gain">reached</span>` : `${money(left / days, 2)} a day`; };
  return `${head}<div class="table-wrap"><table class="compact"><thead><tr><th>Player</th><th class="num">Made so far</th><th>Progress</th><th class="num">Target</th><th class="num">Pace now</th><th>Needs from now</th><th>Status</th></tr></thead><tbody>${rows.map(r => `<tr class="click" data-goprofile="${esc(r.id)}">
    <td><span class="who"><i class="swatch" style="background:${botColor(r.id)}"></i>${esc(r.name)}</span></td><td class="num">${signed(r.made, 2)}</td><td>${meter(r)}</td><td class="num">${money(r.target, 0)}</td><td class="num">${money(r.soFar, 0)}</td><td>${need(r)}</td>
    <td>${r.made >= r.target ? `<span class="tag in">bonus earned</span>` : r.behind ? `<span class="tag hungry">behind: +${rw.behindExtraCharts} charts</span>` : `<span class="tag">on pace</span>`}</td></tr>`).join("")}</tbody></table></div>
    ${last ? `<p class="small">Last period (${esc(bar(last.start))} to ${esc(bar(last.end))}): ${last.rows.filter(r => r.won).length ? last.rows.filter(r => r.won).map(r => `${esc(r.name)} ${signed(r.made, 2)}${last.owed.includes(r.id) ? " (bonus owed until the accountant has the profit)" : " (bonus paid)"}`).join(", ") : "nobody reached the target"}.</p>` : ""}`;
}
function allOpenTrades(open, by) {
  const rows = (open?.rows ?? []).slice().sort((x, y) => (x.name === y.name ? (x.entryDate < y.entryDate ? 1 : -1) : (by[y.id]?.equity ?? 0) - (by[x.id]?.equity ?? 0)));
  const total = rows.reduce((t, r) => t + (r.pnl ?? 0), 0), players = new Set(rows.map(r => r.id)).size;
  const move = r => r.price == null ? null : (r.price / r.entry - 1) * 100 * (r.side === "short" ? -1 : 1);
  const head = `<div class="head"><div><h2 style="margin-top:22px">Active trades</h2><p class="sub">${rows.length ? `${rows.length} open trade${rows.length === 1 ? "" : "s"} by ${players} player${players === 1 ? "" : "s"}; open profit together ${signed(total, 2)}.` : ""} Prices at the last check${open?.at ? ` (${esc(when(open.at))})` : ""}; click a row to open the player's page.</p></div></div>`;
  // Close buttons (owner, 2026-12-05: "a button to close a trade in the active trades table ... and a button to close all
  // trades"): the same order as on the profile, carried out by the check a click starts.
  const keyOf = r => `close-${r.id}-${by[r.id]?.recruit ?? 1}-${r.key}`; const closing = r => (by[r.id]?.orders?.close ?? []).includes(r.key);
  const closeBtn = r => closing(r) ? `<span class="small">Closing now</span> <button type="button" class="ghostbtn" data-act="${esc(keyOf(r))}" data-yes="0">Keep it</button>`
    : `<button type="button" class="ghostbtn" data-act="${esc(keyOf(r))}" data-yes="1" data-confirm="Close ${esc(r.name)}'s ${esc(r.symbol)} ${esc(TF_NAME[r.tf] ?? r.tf)} trade at the market price now?">Close</button>`;
  const open1 = rows.filter(r => !closing(r));
  const all = open1.length > 1 ? `<p><button type="button" class="ghostbtn danger" data-closeall="${esc(JSON.stringify(open1.map(keyOf)))}" data-n="${open1.length}">Close all ${open1.length} trades</button></p>` : "";
  // The base system gives every player the same trade: one row for all of them (owner's audit, 2026-12-30).
  const G = new Map(); for (const x of rows) { const k = `${x.key}|${x.side}|${x.strategy}|${x.entryDate}`; if (!G.has(k)) G.set(k, []); G.get(k).push(x); }
  const shared = [...G.values()].filter(g => g.length > 1), alone = [...G.values()].filter(g => g.length === 1).map(g => g[0]); const sumOf = (g, f) => g.reduce((t, x) => t + (f(x) ?? 0), 0);
  const groupRow = g => { const r = g[0], left = g.filter(x => !closing(x)); return `<tr><td><strong>${g.length} players</strong><br><span class="small" title="${esc(g.map(x => x.name).join(", "))}">${g.slice(0, 2).map(x => `<a href="#profile/${esc(x.id)}">${esc(x.name)}</a>`).join(", ")}${g.length > 2 ? ` and ${g.length - 2} more` : ""}</span></td>
    <td class="sym">${esc(r.symbol)} <span class="small">${esc(TF_NAME[r.tf] ?? r.tf)}</span></td><td>${r.side === "short" ? `<span class="tag sell">Sell short</span>` : `<span class="tag buy">Buy</span>`}${r.tps ? ` <span class="small" title="Take-profits already reached">TP${r.tps} hit</span>` : ""}</td><td style="white-space:nowrap">${esc(bar(r.entryDate))}</td><td class="num">${price(r.entry)}</td><td class="num">${price(r.price)}</td><td class="num">${pct(move(r), 2)}</td>
    <td class="num">${signed(sumOf(g, x => x.pnl), 2)}${sumOf(g, x => x.realized) ? `<br><span class="small">${signed(sumOf(g, x => x.realized), 2)} taken</span>` : ""}</td><td class="num">${money(sumOf(g, x => x.size), 0)}<br><span class="small">all together</span></td><td class="num">–</td><td style="white-space:nowrap">${r.stop > 0 ? `${price(r.stop)} <span class="small">${esc(r.stopName)}</span>` : "–"}</td><td class="small">${esc(r.strategy)}</td>
    <td>${left.length ? `<button type="button" class="ghostbtn" data-closeall="${esc(JSON.stringify(left.map(keyOf)))}" data-n="${left.length}">Close for all ${left.length}</button>` : `<span class="small">Closing now</span>`}</td></tr>`; };
  if (!rows.length) return `${head}<p class="empty">No open trades right now. The players open trades at the next signal on their charts; the checks run every 15 minutes.</p>`;
  return `${head}${all}<div class="table-wrap"><table class="compact open-trades"><thead><tr><th>Player</th><th>Market</th><th>Direction</th><th>Opened</th><th class="num">Entry</th><th class="num">Now</th><th class="num">Move</th><th class="num">Open profit</th><th class="num">Size</th><th class="num" title="Leverage the trade was opened with: its size divided by the margin it puts up">Leverage</th><th>Next stop</th><th>Strategy</th><th><span class="sr-only">Close</span></th></tr></thead><tbody>${shared.map(groupRow).join("")}${alone.map(r => `<tr class="click" data-goprofile="${esc(r.id)}">
    <td><span class="who"><i class="swatch" style="background:${botColor(r.id)}"></i>${esc(r.name)}</span></td>
    <td class="sym">${esc(r.symbol)} <span class="small">${esc(TF_NAME[r.tf] ?? r.tf)}</span></td>
    <td>${r.side === "short" ? `<span class="tag sell">Sell short</span>` : `<span class="tag buy">Buy</span>`}${r.tps ? ` <span class="small" title="Take-profits already reached">TP${r.tps} hit</span>` : ""}</td>
    <td style="white-space:nowrap">${esc(bar(r.entryDate))}</td><td class="num">${price(r.entry)}</td><td class="num">${price(r.price)}</td><td class="num">${pct(move(r), 2)}</td>
    <td class="num">${signed(r.pnl, 2)}${r.realized ? `<br><span class="small" title="Profit already taken by a take-profit">${signed(r.realized, 2)} taken</span>` : ""}</td>
    <td class="num">${money(r.size, 0)}</td><td class="num">${r.lev ? `${num(r.lev, 1)}x` : "–"}</td><td style="white-space:nowrap">${r.stop > 0 ? `${price(r.stop)} <span class="small">${esc(r.stopName)}</span>` : `<span class="small">follows the price</span>`}</td><td class="small">${esc(r.strategy)}</td><td>${closeBtn(r)}</td></tr>`).join("")}</tbody></table></div>`;
}
/** The base system (competition.core): what it is, how it did in the tests, and how it is really doing. The test figures are
 *  the ones measured on 2026-12-30 with the corrected backtester (CLAUDE.md, note 8zv). */
const CORE_TEST = { "4-hour fade": { what: "Sells a coin short when it jumps above its upper Bollinger band while its trend is down, and closes in steps as it falls back.", pf: "1.36", won: 53 }, "one-month trend": { what: "Buys a big coin that is higher than a month ago and sells short one that is lower, and keeps it while that is true.", pf: "1.50", won: 32 } };
function corePanel(c) { const k = c.core; if (!k) return "";
  const row = q => { const t = CORE_TEST[q.name] ?? {}; return `<tr><td><strong>${esc(q.name[0].toUpperCase() + q.name.slice(1))}</strong><br><span class="small">${esc(t.what ?? "")}</span></td><td class="num">${q.charts}</td><td class="num">${num(q.riskPct * q.scale, 2)}%${q.scale < 1 ? `<br><span class="small">half size: its last months lost</span>` : ""}</td><td class="num">${t.pf ?? "–"}<br><span class="small">${t.won ?? "–"}% won</span></td><td class="num">${q.live.trades ? `${q.live.pf ?? "–"}<br><span class="small">${Math.round(q.live.won / q.live.trades * 100)}% of ${q.live.trades} won</span>` : `<span class="small">no closed trade yet</span>`}</td></tr>`; };
  return `<h2>The base system</h2><p class="sub">Since ${esc(bar(k.from))} every player trades the same two engines, chosen because they made money over years of past prices, each on different days. Many small positions, together never more than ${num(k.grossX, 0)}× the account. A player's own ideas are its lab: up to ${k.labCharts} charts at a quarter of the size.</p>
    <div class="table-wrap"><table class="compact"><thead><tr><th>Engine</th><th class="num">Coins</th><th class="num" title="What a trade may lose at its stop, as a share of the account">Risk per trade</th><th class="num" title="Profit factor: dollars won for each dollar lost">In tests</th><th class="num">Live</th></tr></thead><tbody>${k.sleeves.map(row).join("")}</tbody></table></div>
    <p class="small">Judge it after 40 live trades or more, not before. In the tests a player had about 52 to 56 green days out of every 100 days with trades, and months in red too: a good system wins a little more often and a little more than it loses. It is a small edge measured on the past, not a promise.</p>`; }
/** Every player, day by day (Madrid days): the change of its trading result, and its green days since the base system started. */
function dayPanel(c) { const bots = c.bots.filter(b => !b.stopped && Object.keys(b.daily ?? {}).length); if (!bots.length) return "";
  const days = [...new Set(bots.flatMap(b => Object.keys(b.daily)))].sort(); const last = days.slice(-7); const from = (c.core?.from ?? "").slice(0, 10);
  const chg = b => { const d = Object.keys(b.daily).sort(); const o = {}; d.forEach((x, i) => { const p = i ? b.daily[d[i - 1]] : 100; o[x] = p > 0 ? (b.daily[x] / p - 1) * 100 : 0; }); return o; };
  const L = bots.map(b => ({ b, o: chg(b) })).sort((x, y) => y.b.equity - x.b.equity); const cell = v => v == null ? "–" : Math.abs(v) < 0.005 ? `<span class="small">0</span>` : pct(v, 1);
  const green = o => { const v = Object.entries(o).filter(([d, x]) => d >= from && Math.abs(x) >= 0.005).map(([, x]) => x); return v.length ? `${v.filter(x => x > 0).length} of ${v.length}` : "–"; };
  const all = last.map(d => { const v = L.map(x => x.o[d]).filter(x => x != null); return v.length ? v.reduce((t, x) => t + x, 0) / v.length : null; });
  return `<h2>Day by day</h2><div class="table-wrap"><table class="compact"><thead><tr><th>Player</th>${last.map(d => `<th class="num">${esc(new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric" }))}</th>`).join("")}<th class="num" title="Days with a gain, of the days with any result, since the base system started">Green days</th></tr></thead><tbody>
    <tr><td><strong>The desk (average)</strong></td>${all.map(v => `<td class="num"><strong>${cell(v)}</strong></td>`).join("")}<td class="num">–</td></tr>${L.map(({ b, o }) => `<tr class="click" data-goprofile="${esc(b.id)}"><td><span class="who"><i class="swatch" style="background:${botColor(b.id)}"></i>${esc(b.name)}</span></td>${last.map(d => `<td class="num">${cell(o[d])}</td>`).join("")}<td class="num">${green(o)}</td></tr>`).join("")}</tbody></table></div>`; }
/** A player's charts in a few words: the base system once, then its own. */
const chartsText = pb => { const own = pb.filter(p => !p.core).map(p => esc(p.key.replace("@", " "))); const n = pb.length - own.length; return `${n ? `Trades the base system on ${n} coins` : "Trades"}${own.length ? `${n ? "; its lab: " : " "}${own.join(", ")}` : ""}`; };
/** One participant in the hall: portrait, tier, stars, money, this week's thought and the evil twin. */
/** "Today on the desk": the few things worth knowing at a glance, from the scoreboard's own numbers (audit, 2026-12-01).
 *  Information only: it changes nothing. */
/** "While you were away" (audit, 2026-12-01): what happened since the owner last looked, kept in this browser only. */
const SEEN_KEY = "td-seen";
function seenAt() { try { return localStorage.getItem(SEEN_KEY); } catch { return null; } }
function markSeen(at) { try { localStorage.setItem(SEEN_KEY, at); } catch { /* private window: no memory, no banner */ } }
function awayBanner(c) {
  const seen = seenAt(); if (!seen) { markSeen((c.at ?? new Date().toISOString()).slice(0, 16)); return ""; }
  const news = (c.feed ?? []).filter(e => e.d.slice(0, 16) > seen.slice(0, 16)); if (!news.length) return "";
  const tone = k => k === "milestone" || k === "repay" || k === "bonus" ? "good" : k === "fired" || k === "strike" ? "bad" : k === "hired" ? "calm" : "warn";
  const head = { milestone: "Badge", repay: "Loan repaid", bonus: "Prize", save: "Saved", strike: "Strike", fired: "Fired", hired: "Hired", desk: "Desk" };
  const shown = news.slice(0, 8);
  return `<section class="away" aria-label="While you were away"><div class="away-head"><h2>While you were away</h2><button type="button" class="ghostbtn" data-seen="${esc((c.at ?? "").slice(0, 16))}">Got it</button></div>
    <ul>${shown.map(e => `<li class="aw aw-${tone(e.kind)}"><span class="aw-kind">${head[e.kind] ?? e.kind}</span> ${e.id ? `<a href="#profile/${esc(e.id)}"><strong>${esc(e.who)}</strong></a>` : `<strong>${esc(e.who)}</strong>`}: ${esc(e.msg.replace(new RegExp("^" + e.who.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[:,]?\\s*"), ""))} <span class="small">${esc(when(e.d.length === 10 ? e.d + "T12:00:00Z" : e.d.slice(0, 16) + ":00Z"))}</span></li>`).join("")}</ul>
    ${news.length > shown.length ? `<p class="small">and ${news.length - shown.length} more since your last visit.</p>` : ""}</section>`;
}
/** The guild's family tree: is each step of the line doing better than the one before? */
function familyTree(tree) {
  if (!tree.length) return ""; const lines = [...new Set(tree.map(t => t.line))].sort((a, b) => a - b); const avg = v => v.length ? v.reduce((t, x) => t + x, 0) / v.length : null;
  const sum = lines.map(n => { const v = tree.filter(t => t.line === n), old = v.filter(t => t.returnPct !== 0 || t.stopped); const best = [...old].sort((a, b) => b.returnPct - a.returnPct)[0];
    return `<tr><td>Step ${n}${n === 1 ? ` <span class="small">first traders and inventors</span>` : ""}</td><td class="num">${v.length}</td><td class="num">${v.filter(t => !t.stopped).length}</td><td class="num">${old.length ? pct(avg(old.map(t => t.returnPct)), 1) : "–"}</td><td class="num">${old.length ? `${old.filter(t => t.returnPct > 0).length} of ${old.length}` : "–"}</td><td>${best ? `${esc(best.name)} ${pct(best.returnPct, 1)}` : "nobody has closed a trade yet"}</td></tr>`; }).join("");
  const rows = [...tree].sort((a, b) => b.returnPct - a.returnPct).map(t => `<tr class="click" data-goprofile="${esc(t.id)}"><td>${esc(t.name)}${t.stopped ? ` <span class="small">stopped</span>` : ""}</td><td class="num">${t.line}</td><td>${t.parents.length ? esc(t.parents.join(" and ")) : "–"}</td><td>${t.invented.length ? esc(t.invented.join(", ")) : "–"}</td><td class="num">${pct(t.returnPct, 1)}</td><td class="num">${t.twinPct == null ? "–" : pct(t.returnPct - t.twinPct, 1)}</td><td class="num">${t.stars}</td></tr>`).join("");
  return `<h2>The family tree <span class="small">results of real trading on the desk, not of the try-outs</span></h2><div class="table-wrap"><table class="compact"><thead><tr><th>Line</th><th class="num">Traders</th><th class="num">Working</th><th class="num">Average result</th><th class="num">In profit</th><th>Best so far</th></tr></thead><tbody>${sum}</tbody></table></div>
    <p class="small">Every Monday, and after each hire, the traders that made money (20 trades or more) have two children in the guild: each child takes its characteristics and style genes from one parent or the other, and half of them carry one invented gene. One more candidate is an inventor. We are evolving when each step does better than the one before.</p>
    <details class="detail"><summary><strong>Every trader of the guild</strong></summary><div class="table-wrap"><table class="compact"><thead><tr><th>Trader</th><th class="num">Step</th><th>Parents</th><th>Invented</th><th class="num">Result</th><th class="num" title="Its result minus its random twin's: above 0 it did better than chance">Against chance</th><th class="num">Stars</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
}
function deskHeadlines(c) {
  const live = c.bots.filter(b => !b.stopped && !b.fired && b.started !== false); if (!live.length) return "";
  const lo = b => b.bustLine ?? (b.grant ?? c.startGrant) / 2, hi = b => (b.ownMoney && b.level ? b.level : (b.grant ?? c.startGrant) * 2);
  const toBadge = b => (b.equity - lo(b)) / (hi(b) - lo(b));
  const best = [...live].sort((x, y) => toBadge(y) - toBadge(x))[0], risk = [...live].sort((x, y) => (x.equity - lo(x)) - (y.equity - lo(y)))[0];
  const need = c.rules?.minTradesPerWeek ?? 5; const day = d => d ? new Date(d.slice(0, 16) + ":00Z").toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" }) : "";
  const watch = live.filter(b => b.weekCheckAt && (b.weekTrades ?? 0) < need && Date.parse(b.weekCheckAt.slice(0, 16) + ":00Z") > Date.now()).sort((x, y) => (x.weekTrades ?? 0) - (y.weekTrades ?? 0));
  const bank = c.books?.available ?? 0, grant = c.startGrant, seats = c.seats;
  const tile = (tone, label, body, go) => go ? `<a class="hl hl-${tone} click" href="#profile/${esc(go)}"><span class="hl-label">${label}</span><p>${body}</p></a>` : `<div class="hl hl-${tone}"><span class="hl-label">${label}</span><p>${body}</p></div>`;
  const pctTo = Math.max(0, Math.min(100, Math.round(toBadge(best) * 100)));
  const freeLine = c.freeTrading ? `<div class="freeday"><strong>Free trading until ${esc(new Date(c.freeTrading).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" }))}.</strong> The desk's daily loss stop, risk halving, correlation cap and slippage cap are off, and every player watches ${c.freeExtraCharts ?? 4} more charts, so they trade more. Stop-losses, the leverage limit (up to 20x a trade, paper only), stars, the stop line and strikes still apply. It is paper money: this is a test of how they perform.</div>` : "";
  return `<section class="headlines" aria-label="Today on the desk"><h2>Today on the desk</h2>${freeLine}<div class="hl-grid">
    ${tile("good", "Closest to a star", `<strong>${esc(best.name)}</strong> ${money(best.equity, 0)} of ${money(hi(best), 0)} <span class="hl-meter"><i style="width:${pctTo}%"></i></span>`, best.id)}
    ${tile(risk.equity - lo(risk) < (hi(risk) - lo(risk)) * 0.15 ? "bad" : "calm", "Nearest the stop line", `<strong>${esc(risk.name)}</strong> is ${money(risk.equity - lo(risk), 0)} above ${money(lo(risk), 0)}`, risk.id)}
    ${tile(watch.length ? "warn" : "calm", "Strike watch", watch.length ? watch.slice(0, 3).map(b => `<strong>${esc(b.name)}</strong> needs ${need - (b.weekTrades ?? 0)} more closed trade${need - (b.weekTrades ?? 0) === 1 ? "" : "s"} by ${esc(day(b.weekCheckAt))}`).join("<br>") : "Everyone has closed enough trades this week.")}
    ${tile(bank >= grant ? "good" : "calm", "The bank", `${money(c.books?.bank ?? bank, 0)} in the bank. Hiring budget: ${money(bank, 0)} left this week${bank >= grant ? "" : `; a hire needs ${money(grant, 0)}. New budget on Monday`}.`)}
    ${seats ? tile(seats.full ? "warn" : "calm", "Seats", `${seats.players} of ${seats.maxPlayers} players working${seats.full ? ": the desk is full, no more hires" : ""}`) : ""}
  </div></section>`;
}
function heroCard(b, c, lead) {
  const R = c.rules; const label = `${b.name}, ${b.tierName}`;
  return `<article class="hero click" data-goprofile="${esc(b.id)}" tabindex="0" style="--c:${botColor(b.id)}">
    <div class="frame">${faceOf(b, { label })}${emblem(b.tier, b.tierName)}
      ${b.angel && b.evilHire?.of !== "guild" ? `<span class="evilmini angelmini" title="Angel twin: ${esc(b.angel.name)}, ${pct(b.angel.resultPct, 1).replace(/<[^>]+>/g, "")}">${face(b.evilHire.of, 1, { angel: true, label: "angel twin" })}</span>` : ""}
      ${b.evil ? `<span class="evilmini" title="${b.evil.kind === "angel" ? "Angel" : "Devil"}: ${esc(b.evil.name)}, ${pct(b.evil.resultPct, 1).replace(/<[^>]+>/g, "")}">${face(b.id, b.recruit, { [b.evil.kind === "angel" ? "angel" : "evil"]: true, label: b.evil.name })}</span>` : ""}
      ${b.stopped ? `<span class="ribbon">Stopped</span>` : lead ? `<span class="ribbon gold">Leads the month</span>` : ""}</div>
    <h3 class="hname">${esc(b.name)}${b.evilHire?.fan ? ` <span class="guestname">Chart Fanatics</span>` : b.evilHire?.guest ? ` <span class="guestname">guest on trial</span>` : b.evilHire ? ` <span class="evilname">hired evil twin</span>` : ""}</h3>
    <p class="purse hero-num"><span class="px">${money(b.equity, 2)}</span></p>
    ${progressBar(b.equity, b.grant, b.ownMoney ? b.level : null, b.bustLine)}
    <p class="role">${esc(b.tierName)} · ${esc(ROLE(b))}${b.badges ? ` · ${b.badges} star${b.badges === 1 ? "" : "s"}` : ""}${b.strikes ? ` · <span class="loss">${b.strikes} strike${b.strikes === 1 ? "" : "s"}</span>` : ""}</p>
    ${streakStars(b.badges, b.tier, R.tiers)}
    <p class="fameline small"><span class="fame-ico" aria-hidden="true">♛</span> ${num(b.fame ?? 0, 0)} fame · ${b.stars ?? 0} era stars</p>
    ${b.thought ? `<blockquote class="thought">${esc(b.thought)}</blockquote>` : ""}
    ${b.angel ? `<p class="vs small"><span class="angelname">Angel twin</span> ${esc(b.angel.name)}: ${pct(b.angel.resultPct, 1)}</p>` : ""}
    ${b.evil ? `<p class="vs small"><span class="evilname">${b.evil.kind === "angel" ? "Angel" : "Devil"}</span> ${esc(b.evil.name)}: ${pct(b.evil.resultPct, 1)}</p>` : ""}
  </article>`;
}
const switcher = () => `<p class="switch" role="group" aria-label="Which bot">${[["market", "Stocks and gold"], ["crypto", "Crypto 24/7"]].map(([v, t]) => `<button type="button" data-view="${v}" aria-pressed="${VIEW === v}">${t}</button>`).join("")}</p>`;

/* ---------- charts ---------- */
// Line chart with up to two series, a legend, end labels and a hover crosshair.
/** opts.minSpan: the smallest range the value axis shows (so cents don't look like a crash); opts.ref: a dashed reference line { value, label }. */
function lineChart(series, labels, fmt = v => num(v, 2), opts = {}) {
  const W = 760, H = 250, m = { l: 54, r: 92, t: 10, b: 24 }; const n = labels.length;
  if (n < 2) return `<p class="empty">Not enough points to draw yet.</p>`;
  const all = series.flatMap(s => s.values); let lo = Math.min(...all), hi = Math.max(...all); if (opts.ref) { lo = Math.min(lo, opts.ref.value); hi = Math.max(hi, opts.ref.value); }
  if (opts.minSpan && hi - lo < opts.minSpan) { const mid = (hi + lo) / 2; lo = mid - opts.minSpan / 2; hi = mid + opts.minSpan / 2; }
  if (lo === hi) { lo -= 1; hi += 1; } const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
  const X = i => m.l + (i / (n - 1)) * (W - m.l - m.r), Y = v => m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b);
  const ticks = [0, 1, 2, 3].map(k => lo + ((hi - lo) * k) / 3);
  const refLine = opts.ref ? `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(opts.ref.value)}" y2="${Y(opts.ref.value)}" stroke="#8796A5" stroke-dasharray="4 4"/><text x="${m.l + 4}" y="${Y(opts.ref.value) - 5}" font-size="11.5" fill="#5B6B7A">${esc(opts.ref.label)}</text>` : "";
  const grid = refLine + ticks.map(t => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}" stroke="#E4E9EE"/><text x="${m.l - 8}" y="${Y(t) + 4}" text-anchor="end" font-size="11.5" fill="#5B6B7A">${esc(fmt(t))}</text>`).join("");
  const xl = [0, Math.floor((n - 1) / 2), n - 1].map((i, k) => `<text x="${X(i)}" y="${H - 6}" text-anchor="${["start", "middle", "end"][k]}" font-size="11.5" fill="#5B6B7A">${esc(bar(labels[i]))}</text>`).join("");
  // End labels: spread apart so no two overlap (any number of series).
  const ends = series.map(s => Y(s.values[n - 1])); const ord = ends.map((y, k) => k).sort((a, b) => ends[a] - ends[b]);
  for (let j = 1; j < ord.length; j++) if (ends[ord[j]] - ends[ord[j - 1]] < 14) ends[ord[j]] = ends[ord[j - 1]] + 14;
  const paths = series.map((s, k) => `<path d="${s.values.map((v, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1)).join("")}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" ${s.dash ? 'stroke-dasharray="5 4"' : ""}/><text x="${W - m.r + 8}" y="${ends[k] + 4}" font-size="12" fill="#16202B">${esc(s.short || s.name)}</text>`).join("");
  const legend = series.length > 1 ? `<p class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join("")}</p>` : "";
  const id = "c" + Math.random().toString(36).slice(2);
  charts[id] = { series, labels, fmt, X, n, m, W, H };
  return `${legend}<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map(s => s.name).join(" and "))} over time" data-chart="${id}">${grid}${xl}${paths}<line class="cross" y1="${m.t}" y2="${H - m.b}" stroke="#16202B" stroke-width="1" visibility="hidden"/><rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="transparent"/></svg></div>`;
}
const charts = {};
/** Bars of a signed daily result around a zero line: green above, red below. One axis; hover shows the day's numbers. */
function barChart(rows, value, fmt, tipOf) {
  const W = 760, H = 210, m = { l: 54, r: 92, t: 10, b: 24 }; const n = rows.length; if (!n) return "";
  const vals = rows.map(value); let hi = Math.max(0, ...vals), lo = Math.min(0, ...vals); if (hi === lo) { hi += 1; lo -= 1; } const pad = (hi - lo) * 0.08; hi += pad; lo -= lo < 0 ? pad : 0;
  const Y = v => m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b); const slot = (W - m.l - m.r) / n; const bw = Math.max(2, Math.min(28, slot - 2));
  const ticks = [lo, 0, hi].filter((t, i, a) => a.indexOf(t) === i);
  const grid = ticks.map(t => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}" stroke="${t === 0 ? "#9AA6B2" : "#E4E9EE"}"/><text x="${m.l - 8}" y="${Y(t) + 4}" text-anchor="end" font-size="11.5" fill="#5B6B7A">${esc(fmt(t))}</text>`).join("");
  const xl = [0, Math.floor((n - 1) / 2), n - 1].filter((i, k, a) => a.indexOf(i) === k).map((i, k, a) => `<text x="${m.l + slot * (i + 0.5)}" y="${H - 6}" text-anchor="${a.length === 1 ? "middle" : ["start", "middle", "end"][k]}" font-size="11.5" fill="#5B6B7A">${esc(bar(rows[i].day))}</text>`).join("");
  const bars = rows.map((r, i) => { const v = value(r); const y0 = Y(0), y1 = Y(v); const x = m.l + slot * i + (slot - bw) / 2;
    return `<rect data-i="${i}" x="${x.toFixed(1)}" y="${Math.min(y0, y1).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, Math.abs(y1 - y0)).toFixed(1)}" rx="2" fill="${v > 0 ? "var(--gain)" : v < 0 ? "var(--loss)" : "#C3CBD3"}"/>`; }).join("");
  const id = "b" + Math.random().toString(36).slice(2); charts[id] = { rows, tipOf };
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Result of each day" data-bars="${id}">${grid}${xl}${bars}</svg></div>`;
}
document.addEventListener("mousemove", e => {
  const rect = e.target.closest?.("svg[data-bars] rect[data-i]"); const svg = e.target.closest?.("svg[data-bars]");
  if (!svg) return; if (!rect) { $tip.hidden = true; return; }
  const c = charts[svg.dataset.bars]; $tip.innerHTML = c.tipOf(c.rows[+rect.dataset.i]); $tip.hidden = false;
  $tip.style.left = Math.min(e.clientX + 14, innerWidth - 240) + "px"; $tip.style.top = e.clientY + 14 + "px";
});
/** "What the bot did", one look: the account value each day, each day's result, and the same as a table. */
function dailyView(b) {
  const d = b.daily ?? []; if (!d.length) return `<p class="empty">No days yet.</p>`;
  const tip = r => `<strong>${esc(bar(r.day))}</strong><br>Result of trades closed: ${signed(r.pnl, 2)}<br>Closed ${r.closed} (${r.wins} won, ${r.losses} lost), opened ${r.opened}<br>Account value at the end: ${money(r.equity, 2)}`;
  const totals = d.reduce((a, r) => ({ pnl: a.pnl + r.pnl, wins: a.wins + r.wins, losses: a.losses + r.losses }), { pnl: 0, wins: 0, losses: 0 });
  const best = d.reduce((a, r) => (r.pnl > a.pnl ? r : a), d[0]); const worst = d.reduce((a, r) => (r.pnl < a.pnl ? r : a), d[0]);
  return `<dl class="stats">${stat("Days", d.length)}${stat("Closed trades", `${totals.wins + totals.losses} (${totals.wins} won)`)}${stat("Best day", best.pnl > 0 ? `${signed(best.pnl, 2)}, ${bar(best.day)}` : "-")}${stat("Worst day", worst.pnl < 0 ? `${signed(worst.pnl, 2)}, ${bar(worst.day)}` : "-")}</dl>
  <h3>Account value at the end of each day</h3>${lineChart([{ name: "Account value", short: money(d.at(-1).equity, 0), values: d.map(r => r.equity), color: "var(--accent)" }], d.map(r => r.day), v => money(v, 0))}
  <h3>Result of each day</h3><p class="small">Money from trades (or parts of trades) closed that day. Open trades are not counted until they close.</p>${barChart(d, r => r.pnl, v => (v > 0 ? "+" : v < 0 ? "−" : "") + "$" + num(Math.abs(v), 0), tip)}
  <details class="detail"><summary>Day by day as a table</summary><table class="compact"><thead><tr><th>Day</th><th class="num">Opened</th><th class="num">Closed</th><th class="num">Won / lost</th><th class="num">Result</th><th class="num">Account value</th></tr></thead><tbody>${[...d].reverse().map(r => `<tr><td>${esc(bar(r.day))}</td><td class="num">${r.opened}</td><td class="num">${r.closed}</td><td class="num">${r.wins} / ${r.losses}</td><td class="num ${r.pnl > 0 ? "gain" : r.pnl < 0 ? "loss" : ""}">${signed(r.pnl, 2)}</td><td class="num">${money(r.equity, 2)}</td></tr>`).join("")}</tbody></table></details>`;
}
document.addEventListener("mousemove", e => {
  const svg = e.target.closest?.("svg[data-chart]"); if (!svg) { $tip.hidden = true; document.querySelectorAll(".cross").forEach(c => c.setAttribute("visibility", "hidden")); return; }
  const c = charts[svg.dataset.chart]; if (!c) return; const r = svg.getBoundingClientRect(); const x = ((e.clientX - r.left) / r.width) * c.W;
  const i = Math.max(0, Math.min(c.n - 1, Math.round(((x - c.m.l) / (c.W - c.m.l - c.m.r)) * (c.n - 1))));
  const cross = svg.querySelector(".cross"); cross.setAttribute("x1", c.X(i)); cross.setAttribute("x2", c.X(i)); cross.setAttribute("visibility", "visible");
  $tip.innerHTML = `${esc(bar(c.labels[i]))}<br>` + c.series.map(s => `${esc(s.name)}: ${esc(c.fmt(s.values[i]))}`).join("<br>");
  $tip.hidden = false; $tip.style.left = Math.min(e.clientX + 14, innerWidth - 220) + "px"; $tip.style.top = e.clientY + 14 + "px";
});

document.addEventListener("mousemove", e => {
  const el = e.target.closest?.("[data-tip]"); if (!el) { if (!e.target.closest?.("svg[data-chart], svg[data-bars]")) $tip.hidden = true; return; }
  $tip.innerHTML = el.dataset.tip; $tip.hidden = false; $tip.style.left = Math.min(e.clientX + 14, innerWidth - 320) + "px"; $tip.style.top = e.clientY + 14 + "px";
});
/* ---------- plain-language advice ---------- */
const sideWord = s => (s === "short" ? "short" : "long");
function record(r) {
  if (!r) return "";
  const rr = r.rr ? `, wins ${num(r.rr, 1)} times the size of losses` : "";
  const checks = r.fragile == null ? "" : r.fragile ? " Failed a stress check, so trust it less." : " Passed both stress checks.";
  return `${r.trades} past trades, ${num(r.winRate, 0)}% won${rr}.${r.evidence === "thin" ? " Few trades, so the record is thin." : ""}${checks}`;
}
/** One sentence that says what to do with this symbol now, and a second line with the evidence. */
const REASON = { fired: "Fired by the owner", "owner-close": "Closed by the owner", "day-end": "Day-end rule: it held more than its own money", filter: "Angel filter: paused in a trend", "desk-stop": "Desk stop: the desk hit its daily loss limit", "player-stop": "Daily stop: the player hit its daily loss limit", grid: "Grid step", bust: "Stop line: closed for the accountant", weekend: "Weekend pause", milestone: "Milestone: closed for the accountant", bust: "Bust line: closed for the accountant", weekend: "Weekend pause", tp1: "Take-profit 1", tp2: "Take-profit 2", tp3: "Take-profit 3", sl1: "Stop 1", sl2: "Stop 2", sl3: "Stop 3", trail: "Rising stop (profit kept)", stop: "Stop", target: "Target", rule: "Strategy exit", "time-stop": "Too long at a loss", "circuit-breaker": "Safety stop" };
const soldPart = p => (p.qty0 && p.qty < p.qty0 * 0.999 ? ` ${num((1 - p.qty / p.qty0) * 100, 0)}% already sold for profit.` : "");
/** "take profit at A and B, the last third rides a rising stop" */
function tpText(tps, stop) {
  if (!tps?.length) return ", exit when the strategy says";
  return `, take profit at ${tps.map((t, i) => `TP${i + 1} ${price(t)}`).join(", ")}${tps.length > 1 ? " (a third each)" : ""}`;
}
function advice(s) {
  const t = s.top; const tf = t ? TF_NAME[t.tf] : "";
  if (s.bot) {
    const b = s.bot; return [`The paper bot is ${sideWord(b.side)} on the ${TF_NAME[b.tf]} chart since ${bar(b.entryDate)}: ${signed(b.pnl, 2)}. ${b.nextStop ? `Next stop ${b.nextStop.name} ${price(b.nextStop.px)}` : `Stop ${price(b.stop)}`}${b.target ? `, next take-profit ${price(b.target)}` : ", the rest rides the rising stop"}.${soldPart(b)}`, `Opened by ${b.strategyId}.`];
  }
  if (s.order) { const o = s.order; const what = o.type === "exit" ? "close its trade" : /_short(_adx)?$/.test(o.strategyId) ? "sell short" : "buy"; return [`The paper bot will ${what} at the next ${TF_NAME[o.tf]} open.`, `Signal from ${o.strategyId}.`]; }
  if (!t || t.action === "no-data") return ["No prices yet.", ""];
  if (t.action === "enter") {
    const p = t.plan; const verb = t.side === "short" ? "Sell short" : "Buy";
    return [`<strong>${verb}</strong> at the next ${tf} open. ${p?.sls?.length > 1 ? `Stops ${p.sls.map((x, i) => `SL${i + 1} ${price(x)}`).join(", ")} (${num(p?.riskPct, 1)}% away at SL${p.sls.length})` : `Stop ${price(p?.stop)} (${num(p?.riskPct, 1)}% away)`}${p?.tps ? tpText(p.tps) : p?.target ? `, target ${price(p.target)}` : ", exit when the strategy says"}.`, `${t.bestName}: ${record(t.record)}`];
  }
  if (t.action === "exit") return [`<strong>Close</strong> any ${sideWord(t.side)} trade at the next ${tf} open.`, `${t.bestName} says the move is over.`];
  if (t.action === "hold") return [`No new entry. ${esc(t.bestName)} has been ${sideWord(t.side)} on the ${tf} chart since ${bar(t.plan?.since)}; stop ${price(t.plan?.stop)}.`, "Too late to join: the bots only take new signals."];
  if (t.action === "wait") return [`Nothing to do yet. Watching ${esc(t.bestName)} on the ${tf} chart.`, record(t.record)];
  return ["Nothing to do. No strategy has a good record on any timeframe here.", ""];
}
const CELL = { enter: (r) => (r.side === "short" ? ["Short", "go-short"] : ["Buy", "go-long"]), exit: () => ["Close", "close"], hold: (r) => [r.side === "short" ? "In short" : "In long", "in"], wait: () => ["Watch", "watch"], "no-strategy": () => ["–", "none"], "no-data": () => ["", "none"] };
function tfCell(s, tf) {
  const r = s.tfs[tf]; if (!r) return `<td class="tf"></td>`;
  const [label, cls] = CELL[r.action](r); const tip = r.action === "no-strategy" ? `${TF_NAME[tf]}: no strategy with a good record` : `${TF_NAME[tf]}: ${r.why}`;
  return `<td class="tf"><span class="cell ${cls}" title="${esc(tip)}">${esc(label)}</span></td>`;
}
const GROUP = s => (s.bot || s.order ? 0 : !s.top ? 4 : { enter: 1, exit: 1, hold: 2, wait: 3 }[s.top.action] ?? 4);
const GROUP_NAME = ["Paper bot positions and orders", "Act at the next open", "Strategies already in a trade", "Watching", "Nothing to trade"];

/* ---------- screens ---------- */
let FILTER = "all";

/* ---------- Strategies: the map and the cards ---------- */
const SHORT = { donchian_trend: "Breakout", ema_pullback: "Pullback", ma_cross: "MA cross", rsi2_dip: "Dip", bollinger_dip: "BB bounce", supertrend: "Supertrend", macd_cross: "MACD", squeeze_break: "Squeeze" };
const shortName = id => id ? `${SHORT[id.replace(/_adx$/, "").replace(/_short$/, "")] ?? id}${id.endsWith("_adx") ? " ⓐ" : ""} ${/_short(_adx)?$/.test(id) ? "▼" : "▲"}` : "";
/** Shades of one hue by profit factor: light at 1.2, dark at 3 and above (a sequential scale, not a rainbow). */
const pfShade = v => v >= 3 ? ["#0F6E6E", "#fff"] : v >= 2 ? ["#3E9A94", "#fff"] : v >= 1.5 ? ["#9CD2CD", "#16202B"] : ["#D4ECEA", "#16202B"];
function strategyMap(today, bt, board) {
  const rows = today?.rows ?? []; const notTraded = new Set(bt?.hours?.notTraded ?? []);
  const bySym = {}; for (const r of rows) (bySym[r.symbol] ??= {})[r.tf] = r;
  const pos = new Map((bt?.positions ?? []).map(p => [p.key, p]));
  const syms = Object.keys(bySym).filter(x => Object.values(bySym[x])[0]?.class !== "index");
  const goodCount = x => TFS.filter(tf => bySym[x][tf]?.allowed?.length).length;
  const order = [...syms].sort((a, b) => (notTraded.has(a) - notTraded.has(b)) || goodCount(b) - goodCount(a) || a.localeCompare(b));
  const cell = (x, tf) => {
    const r = bySym[x][tf]; if (!r) return `<td class="mc none">·</td>`;
    const id = r.allowed?.[0]; const held = pos.get(`${x}@${tf}`);
    const sig = r.action === "enter" ? (r.side === "short" ? "sell" : "buy") : held ? "in" : "";
    const tip = `<strong>${esc(x)} · ${esc(TF_NAME[tf])}</strong><br>${id ? `${esc(r.bestName)}<br>${esc(record(r.record))}` : esc(r.why ?? "No rule with a good record.")}${sig === "buy" ? "<br><strong class='gain'>Buy signal now</strong>" : sig === "sell" ? "<br><strong class='loss'>Short signal now</strong>" : held ? `<br>The bot holds it (${esc(held.side)}).` : ""}`;
    if (!id) return `<td class="mc none" data-cell="${esc(x)}/${tf}" data-tip="${esc(tip)}">–</td>`;
    const [bg, fg] = pfShade(r.record?.profitFactor ?? 0);
    return `<td class="mc ${sig}" style="background:${bg};color:${fg}" data-cell="${esc(x)}/${tf}" data-tip="${esc(tip)}"><span class="mname">${esc(shortName(id))}</span><span class="mpf">${pf(r.record?.profitFactor)}</span>${sig ? `<span class="msig">${sig === "buy" ? "BUY" : sig === "sell" ? "SELL" : "IN"}</span>` : ""}</td>`;
  };
  let wasNot = false;
  const body = order.map(x => { const nt = notTraded.has(x); const sep = nt && !wasNot ? `<tr class="grp"><td colspan="${TFS.length + 1}">Watched only: not traded by the bot (cannot trade 24/7 on Lighter)</td></tr>` : ""; wasNot = wasNot || nt;
    return `${sep}<tr${nt ? ' class="dim"' : ""}><th scope="row" class="sym">${esc(x)}</th>${TFS.map(tf => cell(x, tf)).join("")}</tr>`; }).join("");
  const legend = `<p class="legend maplegend"><span><i style="background:#D4ECEA"></i>profit factor 1.2 to 1.5</span><span><i style="background:#9CD2CD"></i>1.5 to 2</span><span><i style="background:#3E9A94"></i>2 to 3</span><span><i style="background:#0F6E6E"></i>3 or more</span><span><i style="background:#F1F3F5"></i>no good rule</span><span><b class="gain">BUY</b> / <b class="loss">SELL</b> signal now, IN: the bot holds it</span></p>`;
  return `<p class="small">Each cell is the rule the bot uses on that chart (▲ buys, ▼ sells short) and its profit factor: what it won for each 1 it lost. Hover for its record; click to open the chart below.</p>${legend}<div class="mapwrap"><table class="map"><thead><tr><th></th>${TFS.map(tf => `<th>${esc(TF_NAME[tf])}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div>`;
}
/** Small bars: on how many charts a rule has a good record, per timeframe. */
function miniBars(byTf) {
  const W = 230, H = 74, bw = 30, gap = (W - TFS.length * bw) / (TFS.length + 1); const max = Math.max(1, ...TFS.map(tf => byTf[tf]?.tested ?? 0));
  return `<svg viewBox="0 0 ${W} ${H}" class="mini" role="img" aria-label="Charts with a good record per timeframe">${TFS.map((tf, i) => { const v = byTf[tf] ?? { pass: 0, tested: 0 }; const x = gap + i * (bw + gap); const full = 44; const h = Math.max(v.pass ? 2 : 0, full * v.pass / max);
    return `<rect x="${x}" y="${8 + full - full * (v.tested / max)}" width="${bw}" height="${full * (v.tested / max)}" fill="#EEF1F4" rx="2"/><rect x="${x}" y="${8 + full - h}" width="${bw}" height="${h}" fill="var(--accent)" rx="2"/><text x="${x + bw / 2}" y="${6 + full - h}" text-anchor="middle" font-size="10.5" fill="#16202B">${v.pass}</text><text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle" font-size="10.5" fill="#5B6B7A">${tf}</text>`; }).join("")}</svg>`;
}
function strategyCards(today, bt, ind, defs) {
  const rows = today?.rows ?? []; const chosen = bt?.shortlist?.chosen ?? []; const notTraded = new Set(bt?.hours?.notTraded ?? []);
  const trades = bt?.trades ?? []; const open = bt?.positions ?? [];
  const card = d => {
    const byTf = {}; for (const tf of TFS) { const a = (ind?.byTf?.[tf] ?? []).find(x => x.id === d.id); byTf[tf] = { pass: a?.symbolsPassing ?? 0, tested: a?.symbolsTested ?? 0, pf: a?.medianProfitFactor ?? 0, win: a?.medianWinRate ?? 0 }; }
    const bestTf = TFS.reduce((a, tf) => (byTf[tf].pass > (byTf[a]?.pass ?? -1) ? tf : a), "1d");
    const usedOn = rows.filter(r => r.allowed?.[0] === d.id && !notTraded.has(r.symbol) && r.class !== "index");
    const mine = trades.filter(t => t.strategyId === d.id); const ids = new Map();
    for (const t of mine) { const k = t.key + "|" + t.entryDate; ids.set(k, (ids.get(k) ?? 0) + t.pnl); }
    const openHere = open.filter(p => p.strategyId === d.id); const done = [...ids.entries()].filter(([k]) => !openHere.some(p => p.key + "|" + p.entryDate === k));
    const won = done.filter(([, v]) => v > 0).length; const pnl = mine.reduce((a, t) => a + t.pnl, 0);
    const onList = chosen.includes(d.id);
    return `<article class="scard${onList ? " on" : ""}"><header><strong>${esc(d.name)}</strong> ${onList ? `<span class="tag in">a bot uses it</span>` : ""}<br><span class="small">${esc(d.side === "short" ? "Sells short: profits if the price falls" : "Buys: profits if the price rises")}</span></header>
      <p class="small">${esc(d.plain)}</p>
      <div class="mini-wrap"><span class="small">Charts with a good record, by timeframe</span>${miniBars(byTf)}</div>
      <dl class="mstats"><div><dt>Best timeframe</dt><dd>${byTf[bestTf].pass ? `${esc(TF_NAME[bestTf])}, typical profit factor ${pf(byTf[bestTf].pf)}` : "none"}</dd></div>
      <div><dt>Used by the bot on</dt><dd>${usedOn.length ? `${usedOn.length} charts` : "no chart now"}</dd></div>
      <div><dt>Paper bot with it</dt><dd>${done.length || openHere.length ? `${done.length} closed (${won} won), ${openHere.length} open, ${signed(pnl, 2)}` : "no trades yet"}</dd></div></dl>
      ${usedOn.length ? `<p class="chips">${usedOn.slice(0, 12).map(r => `<a href="#strategies/${encodeURIComponent(r.symbol)}/${r.tf}" class="chip">${esc(r.symbol)} ${esc(r.tf)}</a>`).join("")}${usedOn.length > 12 ? `<span class="small"> +${usedOn.length - 12} more</span>` : ""}</p>` : ""}
    </article>`;
  };
  const list = defs ?? []; const on = list.filter(d => chosen.includes(d.id)); const off = list.filter(d => !chosen.includes(d.id));
  return `<p class="small">The bot uses ${on.length ? on.length : "none"} of the ${list.length} rules this week (picked on older data, checked on newer data it never saw). The others are tested on every chart too.</p>
  <div class="cards">${on.map(card).join("")}</div>${off.length ? `<details class="detail"><summary>The other ${off.length} rules</summary><div class="cards">${off.map(card).join("")}</div></details>` : ""}`;
}

async function chartDetail(s, tf, b, bt, defs) {
    const ev = await api(q(`/api/eval?key=${encodeURIComponent(s.symbol + "@" + tf)}`));
    const onList = new Set(bt?.shortlist?.chosen ?? []);
    const tabs = `<p class="switch" role="group" aria-label="Timeframe">${b.timeframes.map(t => `<button type="button" data-tf="${t}" data-sym="${esc(s.symbol)}" aria-pressed="${t === tf}">${esc(TF_NAME[t])}</button>`).join("")}</p>`;
    const head = `<div id="detail" class="detailhead"><h2>${esc(s.symbol)}, ${esc(TF_NAME[tf])} chart, in detail</h2><input type="hidden" id="pick" value="${esc(s.symbol)}"></div>${tabs}`;
    const sum = ev?.summary; if (!sum || !sum.evals.length) return `${head}<p class="empty">${esc(sum?.why ?? "No prices for this chart yet.")}</p>`;
    const sel = SEL[s.symbol + tf] ?? sum.best ?? sum.evals[0].id; const cv = ev.curves[sel]; const picked = sum.evals.find(e => e.id === sel);
    const verdict = e => e.verdict.passes ? `<span class="tag hold">Good record${e.verdict.evidence === "thin" ? ", few trades" : ""}</span>` : `<span class="tag fail" title="${esc(e.verdict.reasons.join("; "))}">Not good enough</span><br><span class="small">${esc(e.verdict.reasons[0] ?? "")}</span>`;
    const checks = e => e.robust ? `<span class="${e.robust.luck.lossPct > 20 ? "loss" : "gain"}">Luck ${e.robust.luck.lossPct > 20 ? "failed" : "passed"}</span><br><span class="${e.robust.settings.tested && e.robust.settings.profitable < e.robust.settings.tested * 0.75 ? "loss" : "gain"}">Settings ${e.robust.settings.tested && e.robust.settings.profitable < e.robust.settings.tested * 0.75 ? "failed" : "passed"}</span>` : `<span class="small">only for good records</span>`;
    return `${head}
    <div class="panel"><strong>${esc(s.symbol)} on the ${esc(TF_NAME[tf])} chart:</strong> ${sum.regime ? `${esc(sum.regime.trend)}, ${esc(sum.regime.character)}. ${esc(sum.regime.note)}` : ""} ${num(sum.bars, 0)} bars of history, last ${esc(bar(sum.lastDate))}.</div>
    ${cv && picked ? `<h3>${esc(picked.name)} against just holding ${esc(s.symbol)}</h3><div class="panel">${lineChart([{ name: "Rule", color: C.strategy, values: cv.equity }, { name: "Just holding", color: C.bench, dash: true, values: cv.buyHold }], cv.dates, v => num(v, 2) + "×")}<p class="small" style="margin:6px 0 0">Growth of 1 unit of money, after costs. ${esc(defs.find(x => x.id === sel)?.plain ?? "")}</p></div>` : ""}
    <h3>All rules on this chart</h3><p class="small">Rules with a good record come first. Select a row to draw it above.</p>
    <table class="strat"><thead><tr><th>Rule</th><th>Verdict</th><th class="num">Trades</th><th class="num">Won</th><th class="num">Win size vs loss size</th><th class="num">Profit factor</th><th class="num">Return</th><th class="num">Just holding</th><th class="num">Worst drop</th><th title="Luck check: its own trades redrawn at random 1,000 times; failed if more than 20% of the redraws lose money. Settings check: every setting moved 25% down and up; failed if fewer than 3 in 4 of those still make money.">Stress checks</th></tr></thead><tbody>
    ${[...sum.evals].sort((a, b) => (b.verdict.passes - a.verdict.passes) || b.score - a.score || b.metrics.profitFactor - a.metrics.profitFactor).map(e => { const d = defs.find(x => x.id === e.id); return `<tr class="click ${e.id === sel ? "sel" : ""}" data-strat="${esc(e.id)}" title="${esc(d?.plain ?? "")}"><td><strong>${esc(e.name)}</strong>${onList.has(e.id) ? `<br><span class="tag in" title="One of the strategies a bot of this world uses this week">a bot uses it</span>` : ""}</td><td>${verdict(e)}</td><td class="num">${e.metrics.trades}</td><td class="num">${num(e.metrics.winRate, 0)}%</td><td class="num">${e.metrics.avgLossPct < 0 && e.metrics.avgWinPct > 0 ? num(e.metrics.avgWinPct / -e.metrics.avgLossPct, 1) + " : 1" : "–"}</td><td class="num">${pf(e.metrics.profitFactor)}</td><td class="num">${pct(e.metrics.totalReturnPct, 0)}</td><td class="num">${pct(e.metrics.buyHoldReturnPct, 0)}</td><td class="num">${pct(e.metrics.maxDrawdownPct, 0)}</td><td class="small">${checks(e)}</td></tr>`; }).join("")}</tbody></table>`;
}

// What a bot trades with: its playbook now, how each strategy did for it, what it leans on lately, what is next in line.
/** Where a guest's rules come from and what our own tests said before it joined (settings competition.guests). */
function guestPanel(b) { const g = b.evilHire?.guest; if (!g) return ""; const url = safeUrl(g.from.url); const title = esc(g.from.title);
  return `<section class="pf-strat guest"><h2>Where ${esc(b.name)} comes from</h2><p>Its rules were taken from a public video by ${esc(g.from.who)} (${esc(g.from.channel)}), ${esc(new Date(g.from.date + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }))}: ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${title}</a>` : title}. This copy is ours and runs with pretend money; the author has nothing to do with it.</p>
    <h3>What our tests said before it joined</h3><ul>${g.tests.map(t => `<li>${esc(t)}</li>`).join("")}</ul>
    ${b.evilHire.fan ? `<p class="small">It plays the same rules, costs and sizes it had in the guild. <a href="#fanatics/${b.evilHire.fan}">Its guild page</a> has the whole test and its trial.</p></section>` : `<p class="small">Each basket wins about 0.3% of the account and a stopped one loses 20%, so it takes about 67 wins to pay for one stop. A long run of wins says little until the first stop comes.</p></section>`}`; }
/** The rules of the Chart Fanatics guild a player chose for this week, and how it did with each. */
const guildRules = e => e.rules.length ? `<div class="table-wrap"><table class="compact"><thead><tr><th>This week's rules</th><th>What it does</th><th class="num">Its trades</th><th class="num">Won</th><th class="num">Result</th></tr></thead><tbody>${e.rules.map(r => `<tr><td><a href="#fanatics/${r.n}">${esc(r.name)}</a></td><td>${esc(r.does)}</td><td class="num">${r.trades}</td><td class="num">${r.trades ? r.wins : "–"}</td><td class="num">${r.trades ? pct0money(r.pnl) : "–"}</td></tr>`).join("")}</tbody></table></div>` : `<p class="small">No rule has a good enough record this week, so it waits.</p>`;
function strategyPanel(b, S) {
  const fam = f => f === "trend" ? "trend" : f === "mean-reversion" ? "dip and spike (range)" : "";
  if (S.engine) return `<section class="pf-strat"><h2>How ${esc(b.name)} trades</h2><p><strong>${esc(S.engine.name)}</strong> on ${esc(S.engine.sym)}. ${esc(S.engine.text)}</p>${S.engine.rules ? guildRules(S.engine) : ""}</section>`;
  const row = p => `<tr><td>${esc(p.symbol)}</td><td>${esc(p.tf)}</td><td><strong>${esc(p.name)}</strong><br><span class="small">${esc([p.side === "short" ? "short" : p.side === "long" ? "long" : "", fam(p.family)].filter(Boolean).join(", "))}</span></td><td class="num">${p.trades}</td><td class="num">${p.trades ? `${p.wins} (${Math.round(p.wins / p.trades * 100)}%)` : "–"}</td><td class="num">${p.trades ? money(p.pnl, 2) : "–"}</td></tr>`;
  const lean = S.leaning ? `<p class="pf-lean">Lately it leans on <strong>${esc(S.leaning.name)}</strong>: ${S.leaning.trades} of its last ${S.leaning.of} trades (${S.leaning.share}%), ${S.leaning.pnl >= 0 ? "making" : "losing"} ${money(Math.abs(S.leaning.pnl), 2)}.</p>` : `<p class="pf-lean small">No closed trades yet, so no leaning.</p>`;
  return `<section class="pf-strat"><h2>How ${esc(b.name)} trades</h2>${lean}
    <h3>Following now <span class="small">(${S.following.some(p => p.core) ? `the base system on ${S.following.filter(p => p.core).length} coins, shown here once it has traded one, and its own lab` : "its charts this week, each with the strategy that tested best there"})</span></h3>
    ${S.following.length ? `<table class="follow"><thead><tr><th>Symbol</th><th>Chart</th><th>Strategy</th><th class="num">Trades</th><th class="num">Won</th><th class="num">Profit</th></tr></thead><tbody>${S.following.filter(p => !p.core || p.trades).map(row).join("")}</tbody></table>` : `<p class="empty">No charts picked yet: it chooses them at its next check.</p>`}
    ${S.next.length ? `<h3>Next in line</h3><p class="small">If a chart stops working, these come next on its short list: ${S.next.map(p => `<strong>${esc(p.name)}</strong> on ${esc(p.symbol)} ${esc(p.tf)}`).join(", ")}.</p>` : ""}</section>`;
}
// ---------------------------------------------------------------- The office (owner review 2026-12-01)
// "In competition I will like to have a hub with a more interesting, visual and engaging room ... 2d pixelart and the
// players getting together in an office, then an interface shows their thoughts and the day ahead. More like a game ...
// not fancy, just like old zelda." Original pixel art drawn here in code (no downloaded pictures): a top-down office on a
// 16-pixel grid, each player at a desk in its own colours, the board with the day's candles, the accountant by the vault.
const OFFICE = { cols: 20, rows: 12, t: 16 };
let OFFICE_DATA = null, OFFICE_TIMER = null; const OFFICE_ON = false;
/** A sprite from rows of palette letters ("." is empty). */
const spr = (rows, pal) => ({ w: rows[0].length, h: rows.length, rows, pal });
const PERSON = [
  "....hhhh....",
  "...hhhhhh...",
  "..hhhhhhhh..",
  "..hhsssshh..",
  "..hseesesh..",
  "...ssssss...",
  "....smms....",
  "...cccccc...",
  "..cccccccc..",
  "..sccccccs..",
  "..sccccccs..",
  "...cccccc...",
  "...pp..pp...",
  "...pp..pp...",
  "...bb..bb...",
];
const HAIR = ["#3B2A1E", "#C8452C", "#E8C15A", "#1D1D24", "#7A4A2A", "#B8B8C0", "#5B3A8C", "#2E6E5A"];
function personSprite(i, shirt, opt = {}) {
  const rows = PERSON.map(r => r.split("")); if (opt.horns) { rows[0][2] = "r"; rows[0][9] = "r"; }
  if (opt.halo) { rows[0] = "...yyyyyy...".split(""); }
  return spr(rows.map(r => r.join("")), { h: opt.bald ? "#E2B48C" : HAIR[i % HAIR.length], s: "#E8B88E", e: "#1A1A1A", m: "#B0605A", c: shirt, p: "#2B3440", b: "#14181E", r: "#FF4A3D", y: "#F2D35B" });
}
function drawSprite(g, sp, x, y) { for (let r = 0; r < sp.h; r++) for (let k = 0; k < sp.w; k++) { const ch = sp.rows[r][k]; if (ch === "." || !sp.pal[ch]) continue; g.fillStyle = sp.pal[ch]; g.fillRect(x + k, y + r, 1, 1); } }
function rect(g, c, x, y, w, h) { g.fillStyle = c; g.fillRect(x, y, w, h); }
function drawRoom(g, frame) {
  const { cols, rows, t } = OFFICE;
  // Floor: wooden planks.
  for (let y = 3; y < rows; y++) for (let x = 0; x < cols; x++) { rect(g, (x + y) % 2 ? "#8A5A2E" : "#93622F", x * t, y * t, t, t); rect(g, "#6B4321", x * t, y * t + 7, t, 1); rect(g, "#6B4321", x * t + ((y % 2) ? 4 : 11), y * t, 1, 7); rect(g, "#6B4321", x * t + ((y % 2) ? 12 : 3), y * t + 8, 1, 8); }
  // Rug in front of the board.
  rect(g, "#7C4452", 6 * t, 3 * t + 4, 8 * t, 2 * t - 4); rect(g, "#5B2F3A", 6 * t + 3, 3 * t + 7, 8 * t - 6, 2 * t - 10);
  // Wall, windows, baseboard.
  rect(g, "#3B4A5A", 0, 0, cols * t, 3 * t); rect(g, "#2A3542", 0, 0, cols * t, 3); rect(g, "#1E2832", 0, 3 * t - 3, cols * t, 3);
  for (const wx of [1, 4]) { rect(g, "#C8B48A", wx * t - 1, 6, 2 * t + 2, 30); rect(g, "#6FB7D9", wx * t + 1, 8, 2 * t - 2, 26); rect(g, "#C8B48A", wx * t + t - 1, 8, 2, 26);
    const sky = [5, 9, 6, 12, 8, 14, 7, 10]; for (let k = 0; k < 8; k++) rect(g, "#2D4E6A", wx * t + 1 + k * 4, 34 - sky[k], 3, sky[k]); }
  // The board: today's candles (green up, red down), drawn from the players' results.
  rect(g, "#6B4A2A", 7 * t - 2, 4, 6 * t + 4, 38); rect(g, "#1F4B3A", 7 * t, 6, 6 * t, 34);
  const candles = OFFICE_DATA?.candles ?? []; candles.forEach((c, k) => { const x = 7 * t + 5 + k * 9, mid = 23, h = Math.max(2, Math.min(14, Math.round(Math.abs(c) * 3))); rect(g, "#E8E2D0", x + 1, mid - h - 2, 1, 2 * h + 4); rect(g, c >= 0 ? "#5FD39A" : "#FF7B72", x, c >= 0 ? mid - h : mid, 3, h); });
  rect(g, "#E8E2D0", 7 * t + 4, 9, 22, 1); rect(g, "#E8E2D0", 7 * t + 4, 12, 14, 1);
  // The bank vault and the accountant's desk.
  rect(g, "#5E6670", 16 * t, 4, 3 * t, 3 * t - 7); rect(g, "#8A8F96", 16 * t + 4, 8, 3 * t - 8, 3 * t - 15); g.fillStyle = "#C9CDD2"; g.beginPath(); g.arc(17.5 * t, 24, 9, 0, 7); g.fill(); rect(g, "#5E6670", 17.5 * t - 1, 16, 2, 16); rect(g, "#5E6670", 17.5 * t - 8, 23, 16, 2);
  drawSprite(g, personSprite(0, "#55606C", { bald: true }), 17 * t - 2, 3 * t + 1 + (frame % 2));
  rect(g, "#6E4A22", 16 * t - 4, 4 * t + 4, 3 * t + 8, 10); rect(g, "#A0703C", 16 * t - 4, 4 * t + 2, 3 * t + 8, 4); rect(g, "#E8E2D0", 16 * t + 6, 4 * t, 8, 3); rect(g, "#E8E2D0", 17 * t + 8, 4 * t - 1, 6, 4);
  // Plants and the coffee corner.
  for (const [px, py] of [[0, 3], [19, 10], [5, 3]]) { rect(g, "#B5562E", px * t + 4, py * t + 9, 8, 7); for (const [lx, ly, c] of [[2, 2, "#3E8E41"], [6, 0, "#2E6B30"], [9, 3, "#3E8E41"], [5, 5, "#4FA352"]]) rect(g, c, px * t + lx, py * t + ly, 5, 5); }
  rect(g, "#2B3440", 0 * t + 2, 9 * t, 12, 20); rect(g, "#C8452C", 0 * t + 4, 9 * t + 3, 8, 3); rect(g, "#E8E2D0", 0 * t + 5, 9 * t + 13, 4, 4);
}
function desk(g, x, y, line, frame) {
  const t = OFFICE.t;
  rect(g, "#6E4A22", x, y + 6, 2 * t + 4, 10); rect(g, "#A0703C", x, y + 3, 2 * t + 4, 5); // desk
  rect(g, "#222A33", x + 1, y - 9, 18, 13); rect(g, "#0E2A33", x + 3, y - 7, 14, 9); rect(g, "#222A33", x + 8, y + 3, 4, 2); // monitor, to the left of its player
  for (let k = 0; k < 12; k++) { const v = Math.sin((k + frame) * 0.9) * 2 + (line >= 0 ? -k * 0.25 : k * 0.25); rect(g, line >= 0 ? "#5FD39A" : "#FF7B72", x + 4 + k, Math.round(y - 3 + v), 1, 1); }
  rect(g, "#C9B79A", x + 24, y + 4, 6, 2); // papers
}
const DESKS = [[1.5, 7], [5.5, 7], [9.5, 7], [13.5, 7], [1.5, 10], [5.5, 10], [9.5, 10], [13.5, 10]];
function drawOffice() {
  const cv = document.getElementById("office"); if (!cv || !OFFICE_DATA) return; const g = cv.getContext("2d"); g.imageSmoothingEnabled = false;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches; let frame = 0;
  const paint = () => { if (!document.body.contains(cv)) { clearInterval(OFFICE_TIMER); OFFICE_TIMER = null; return; }
    drawRoom(g, frame); const t = OFFICE.t;
    OFFICE_DATA.players.forEach((p, i) => { const [dx, dy] = DESKS[i]; const x = dx * t, y = dy * t; const bob = still ? 0 : (frame + i) % 4 === 0 ? 1 : 0;
      drawSprite(g, personSprite(i + 1, p.color, { horns: p.evil, halo: p.angel }), x + 20, y - 11 + bob); desk(g, x, y, p.day, still ? 0 : frame); });
    frame++; };
  paint(); clearInterval(OFFICE_TIMER); if (!still) OFFICE_TIMER = setInterval(paint, 700);
  // One player speaks at a time (a new one every 6 seconds); hovering or focusing a player shows theirs.
  const tags = [...document.querySelectorAll(".of-tag")]; let k = 0; const say = i => tags.forEach((el, j) => el.classList.toggle("talk", j === i));
  say(0); if (!still && tags.length > 1) { const tick = setInterval(() => { if (!document.body.contains(cv)) return clearInterval(tick); if (!document.querySelector(".of-tag:hover,.of-tag:focus-visible")) say(k = (k + 1) % tags.length); }, 6000); }
}
function officeHub(c) {
  const players = [...c.bots].filter(b => !b.stopped).sort((a, b) => b.equity - a.equity); const shown = players.slice(0, 8);
  const today = madridToday(); const dayPnl = b => (b.daily && Object.keys(b.daily).length ? (() => { const ks = Object.keys(b.daily).sort(); const last = b.daily[ks.at(-1)], prev = ks.length > 1 ? b.daily[ks.at(-2)] : 100; return ks.at(-1) === today ? last / prev - 1 : 0; })() : 0) * 100;
  OFFICE_DATA = { players: shown.map(b => ({ id: b.id, color: botColor(b.id), evil: !!b.evilHire && !b.good && !b.evilHire.guest, angel: b.kin === "angel", day: dayPnl(b) })), candles: shown.slice(0, 7).map(dayPnl) };
  const { t } = OFFICE; const W = OFFICE.cols * t, H = OFFICE.rows * t;
  const tag = (b, i) => { const [dx, dy] = DESKS[i]; const left = ((dx * t + 18) / W * 100).toFixed(2), top = ((dy * t + 18) / H * 100).toFixed(2);
    return `<button type="button" class="of-tag${dx < 3 ? " lft" : dx > 12 ? " rgt" : ""}" data-goprofile="${esc(b.id)}" style="left:${left}%;top:${top}%" aria-label="${esc(b.name)}: ${esc(b.thought ?? "")}"><span class="of-name">${esc(b.name)}</span><span class="of-bubble">${esc(b.thought ?? b.motto ?? "")}</span></button>`; };
  // The day ahead: what matters today, in plain words.
  const free = c.freeTrading ? Math.max(0, Math.ceil((Date.parse(c.freeTrading) - Date.now()) / 864e5)) : 0; const bank = c.books?.available ?? 0;
  const near = [...players].filter(b => !b.stopped).sort((a, b) => b.equity / (2 * b.grant) - a.equity / (2 * a.grant))[0];
  const quiet = players.filter(b => !b.stopped && b.weekTrades < (c.rules.minTradesPerWeek ?? 5)).map(b => `${b.name} (${b.weekTrades}/${c.rules.minTradesPerWeek ?? 5})`);
  const duels = (c.duels?.current?.pairs ?? []).map(p => `${esc(c.bots.find(x => x.id === p.a)?.name ?? c.duels.names?.[p.a] ?? p.a)} ${pct(p.aPct, 1)} vs ${esc(c.bots.find(x => x.id === p.b)?.name ?? c.duels.names?.[p.b] ?? p.b)} ${pct(p.bPct, 1)}`);
  const ahead = [
    free ? `<li><strong>Free trading:</strong> ${free} day${free === 1 ? "" : "s"} left. No daily stops, no risk halving, 4 more charts each.</li>` : "",
    `<li><strong>Trading 24/7:</strong> no weekend pause and no night stop.</li>`,
    near ? `<li><strong>Closest to a star:</strong> ${esc(near.name)}, ${money(near.equity, 0)} of ${money(near.ownMoney ? (near.level ?? 2 * near.grant) : 2 * near.grant, 0)}.</li>` : "",
    quiet.length ? `<li><strong>Need trades this week:</strong> ${quiet.map(esc).join(", ")}.</li>` : `<li><strong>Everyone is busy enough this week.</strong></li>`,
    duels.length ? `<li><strong>Duels:</strong> ${duels.join(" · ")}. No trades, no win.</li>` : "",
    `<li><strong>Bank:</strong> ${money(bank, 2)} free${bank < (c.startGrant ?? 250) ? ` (a hire needs ${money(c.startGrant ?? 250, 0)})` : ""}.</li>`,
  ].join("");
  return `<section class="office" aria-label="The office">
    <div class="of-room"><canvas id="office" width="${W}" height="${H}" role="img" aria-label="The trading office: ${shown.map(b => esc(b.name)).join(", ")} at their desks, the board with today's results, the accountant by the bank's vault."></canvas>${shown.map(tag).join("")}</div>
    <div class="of-side"><h2>The day ahead</h2><ul class="of-ahead">${ahead}</ul>${players.length > 8 ? `<p class="small">${players.length - 8} more players work from home today: see Players.</p>` : ""}
      <h3>What they are thinking</h3><ul class="of-thoughts">${players.map(b => `<li><button type="button" class="linkbtn" data-goprofile="${esc(b.id)}">${esc(b.name)}</button> <span class="small">${esc(b.thought ?? "")}</span></li>`).join("")}</ul></div></section>`;
}
const madridToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

const screens = {
  async today() {
    const b = await api("/api/board");
    if (!b) return `<h1>Today</h1><p class="empty">The first price download is still running. This page fills in by itself in a minute or two.</p>`;
    const st = b.status; const d = st.downloads; const failed = d?.failed ?? [];
    const statusLine = `<p class="status"><span>Prices ${st.pricesAt ? `updated ${clock(st.pricesAt)}` : "not live yet"}${st.tickErrors.length ? ` <span class="loss" title="${esc(st.tickErrors.slice(0, 5).join(" | "))}">(${st.tickErrors.length} live price requests failed in the last minute)</span>` : ""}</span><span>Strategies checked ${clock(st.checkedAt)}, next check ${clock(st.nextCheck)}</span><span>${d ? `${d.ok} of ${d.total} downloads OK` : ""}${failed.length ? ` <a href="#" id="showfail">show the ${failed.length} that failed</a>` : ""}</span>${b.context.map(c => `<span>${esc(c.symbol)} ${pct(c.changePct)}</span>`).join("")}</p>
      <div id="fails" hidden>${failed.length ? `<table class="compact"><tbody>${failed.slice(0, 60).map(f => `<tr><td>${esc(f.symbol)} ${esc(f.tf)}</td><td class="small">${esc(f.error)}${f.cached ? " (older saved prices are used)" : ""}</td></tr>`).join("")}</tbody></table>` : ""}</div>`;
    const bots = b.bots.filter(Boolean).map(x => `<a href="#bot" data-gobot="${esc(x.id)}">${esc(x.name)} (${x.side === "short" ? "bear" : "bull"}, ${x.view === "crypto" ? "crypto" : "stocks"}): ${money(x.equity, 2)}${x.badges ? `, ${x.badges} badge${x.badges === 1 ? "" : "s"}` : ""}, ${x.positions} open</a>`).join("") + `<a href="#competition">Scoreboard</a>`;
    let list = b.symbols; if (FILTER === "act") list = list.filter(s => GROUP(s) <= 1);
    let last = -1; const rows = list.map(s => {
      const g = GROUP(s); const head = g !== last ? `<tr class="grp"><td colspan="${4 + b.timeframes.length}">${GROUP_NAME[g]}</td></tr>` : ""; last = g;
      const [main, sub] = advice(s);
      return `${head}<tr class="click" tabindex="0" data-symbol="${esc(s.symbol)}" data-tf="${esc(s.bot?.tf ?? s.order?.tf ?? s.top?.tf ?? "1d")}">
        <td><span class="sym">${esc(s.symbol)}</span><br><span class="small">${esc(s.group)}</span></td>
        <td class="num"><span class="px">${price(s.price)}</span><br><span class="small">${pct(s.changePct)} ${esc(s.changeLabel)}</span></td>
        <td class="todo">${main}${sub ? `<br><span class="small">${esc(sub)}</span>` : ""}</td>
        ${b.timeframes.map(tf => tfCell(s, tf)).join("")}
        <td class="small">${s.class === "index" ? "Market context" : s.allDay ? `<span class="gain">24/7</span>${s.class === "crypto" ? "" : " on Lighter"}` : "Market hours, watched only"}</td></tr>`;
    }).join("");
    const acts = b.symbols.filter(s => GROUP(s) <= 1).length;
    return `<div class="head"><div><h1>Today</h1>${statusLine}</div><button id="refresh">Check now</button></div>
    <p class="botline">${bots}</p>
    <p class="switch" role="group" aria-label="Which symbols"><button type="button" data-filter="all" aria-pressed="${FILTER === "all"}">All ${b.symbols.length} symbols</button><button type="button" data-filter="act" aria-pressed="${FILTER === "act"}">Only with something to do (${acts})</button></p>
    ${list.length ? `<table class="board"><thead><tr><th>Symbol</th><th class="num">Price</th><th>What to do</th>${b.timeframes.map(tf => `<th class="tf">${esc(tf)}</th>`).join("")}<th title="Whether the bots trade it: around the clock (crypto, or a Lighter perp with enough trading), or only watched">Bot trades</th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="empty">Nothing to do right now. The list updates by itself every minute.</p>`}
    <p class="small legendline"><span class="cell go-long">Buy</span> or <span class="cell go-short">Short</span>: a new signal on that chart, act at the next open. <span class="cell in">In long</span>: the strategy is already in a trade. <span class="cell close">Close</span>: time to get out. <span class="cell watch">Watch</span>: a strategy with a good record is waiting. <span class="cell none">–</span>: nothing has a good record there. Hover a cell for the reason; select a row to see the tests.</p>`;
  },
  async bot(arg, embed) {
    await loadBots(); if (arg) BOT = arg; const me = BOTS.find(x => x.id === BOT) ?? BOTS[0]; BOT = me.id; VIEW = me.view === "crypto" ? "crypto" : "market";
    const [b, comp] = await Promise.all([api(`/api/bot?bot=${encodeURIComponent(BOT)}`), api("/api/competition")]); CHECKING = b?.checkingSince ?? null;
    if (!b) return `<h1>Trades and charts</h1>${botSwitcher()}<p class="empty">This bot starts after its first price download.</p>`;
    const a = b.accountant;
    const ret = (b.equity / b.startEquity - 1) * 100; const s = b.trades; const wins = s.filter(t => t.pnl > 0).length; const c = b.checked;
    const idle = !s.length && !b.positions.length && !b.pending.length;
    if (embed) return `<section class="pf-sec" id="pf-books"><h2>Money and books</h2>
    ${a ? `<dl class="stats">${stat("Account value", money(b.equity, 2))}${stat("Delivered to the bank", money(a.delivered ?? 0, 2))}${stat("Loan still owed", a.debt > 0 ? money(a.debt, 2) : `<span class="gain">repaid: its own money</span>`)}${stat("Interest paid", money(b.interestPaid ?? a.interestPaid ?? 0, 2))}${stat("Funding", Math.abs(b.fundingPaid ?? 0) < 0.005 ? "none yet" : `${money(Math.abs(b.fundingPaid), 2)} <span class="small">${b.fundingPaid > 0 ? "paid" : "received"}</span>`)}${b.books ? stat("Books", Math.abs(b.books.difference) < 0.01 ? `<span class="gain">balance</span>` : `<span class="loss">off by ${money(b.books.difference, 2)}</span>`) : ""}${stat("Quiet-week strikes", `${a.strikes ?? 0} <span class="small">of ${comp?.rules?.maxStrikes ?? 3}</span>`)}${b.level && a.debt <= 0.005 ? stat("Next star", money(b.level, 0)) : ""}${b.twin ? stat("Against its random twin", `${pct((b.resultPct ?? a.index - 100) - b.twin.indexPct, 1)} <span class="small">twin ${pct(b.twin.indexPct, 1)}, ${b.twin.trades} trades</span>`) : ""}${stat("Hired", esc(bar(a.hiredAt)))}</dl>` : ""}
    ${a?.events?.length ? `<details class="detail"><summary>The accountant's decisions (${a.events.length})</summary><table class="compact"><tbody>${[...a.events].reverse().slice(0, 40).map(ev => `<tr><td style="white-space:nowrap">${esc(bar(ev.d))}</td><td>${kindTag(ev.kind)}</td><td>${esc(ev.msg)}</td></tr>`).join("")}</tbody></table></details>` : ""}</section>
    <section class="pf-sec" id="pf-charts"><h2>Summary</h2>
    ${b.equityCurve.length > 1 ? `<div class="panel">${lineChart([{ name: "Account value", short: money(b.equity), color: C.strategy, values: b.equityCurve.map(p => p.equity) }], b.equityCurve.map(p => p.d), v => money(v, 2), a ? { minSpan: a.grant * 0.04, ref: { value: a.grant, label: `Grant ${money(a.grant)}` } } : {})}</div>` : `<p class="empty">The account line appears after two checks.</p>`}
    <h3>Day by day</h3>${dailyView(b)}
    ${b.playbook?.some(p => p.core) ? `<p>${chartsText(b.playbook)}.</p>` : ""}${b.playbook?.some(p => !p.core) ? `<h3>${esc(b.name)}'s lab this week <span class="small">its own ideas, at a quarter of the size</span></h3><table class="compact"><thead><tr><th>Symbol</th><th>Chart</th><th>Strategy</th><th class="num">Trades in newer data</th><th class="num">Profit factor there</th></tr></thead><tbody>${b.playbook.filter(p => !p.core).map(p => `<tr><td class="sym">${esc(p.key.split("@")[0])}</td><td>${esc(TF_NAME[p.key.split("@")[1]] ?? p.key.split("@")[1])}</td><td>${esc(p.name ?? p.id)}</td><td class="num">${p.testTrades ?? "–"}</td><td class="num">${p.testPF != null ? pf(p.testPF) : "–"}</td></tr>`).join("")}</tbody></table>` : ""}
    ${(b.lessons ?? []).length ? `<h3>What ${esc(b.name)} learned</h3><p class="small">From its own trades and the other traders'. Winning strategies go first; a chart that keeps losing trades at half size until it recovers.</p><ul class="lessons">${b.lessons.map(l => `<li><span class="tag ${l.kind === "mistake" ? "sell" : "buy"}">${{ win: "Own win", copy: "From others", mistake: "Mistake" }[l.kind] ?? ""}</span> ${esc(l.text.charAt(0).toUpperCase() + l.text.slice(1))} <span class="small">${esc(bar(l.d))}</span></li>`).join("")}</ul>` : ""}
    ${(b.probes ?? []).length ? `<h3>Probes: what ${esc(b.name)} is trying</h3><p class="small">Untested chart-and-strategy pairs, traded at half risk. After 3 trades a probe that made money is kept as one of its pairs; one that lost is dropped as a mistake.</p><table class="compact"><thead><tr><th>Chart</th><th>Strategy</th><th>Since</th><th class="num">Trades</th><th class="num">Result</th><th>Status</th></tr></thead><tbody>${b.probes.map(q => `<tr><td class="sym">${esc(q.key.replace("@", " "))}</td><td>${esc(q.id)}</td><td>${esc(bar(q.since))}</td><td class="num">${q.trades}</td><td class="num">${signed(q.pnl, 2)}</td><td>${q.status === "kept" ? `<span class="gain">kept</span>` : q.status === "dropped" ? `<span class="loss">dropped</span>` : q.status === "expired" ? "swapped (no trade)" : "testing"}</td></tr>`).join("")}</tbody></table>` : ""}
    ${botClock(b)}
    <details class="detail"><summary>Every action, one by one (${b.log.length})</summary>${b.log.length ? `<table class="compact"><tbody>${b.log.map(l => `<tr><td style="white-space:nowrap">${esc(bar(l.d))}</td><td>${esc(l.msg)}</td></tr>`).join("")}</tbody></table>` : `<p class="empty">Nothing yet.</p>`}</details></section>`;
    return `<h1>Trades and charts</h1>${botSwitcher()}
    <div class="panel persona" style="border-left:5px solid ${botColor(b.id)}"><div class="persona-face">${b.evil && !["guild", "guest"].includes(b.evil.of) ? face(b.evil.of, 1, { label: b.name, evil: true, hired: true }) : face(b.id, b.evil ? 1 : b.recruit, { label: b.name })}</div><div style="flex:1"><h2 style="margin:0">${esc(b.name)}</h2>${comp?.bots?.find(x => x.id === b.id)?.thought ? `<p class="persona-thought">“${esc(comp.bots.find(x => x.id === b.id).thought)}”</p>` : ""}<p class="small" style="margin:2px 0 0">${esc(b.motto || ROLE(b))} ${b.side === "both" ? `Free to buy or sell short${b.lighterCrypto ? ", on any crypto that trades well on Lighter (not only the six on Today)" : ""}. It never copies a chart-and-strategy pair another bot already trades.` : `Trades only ${b.side === "short" ? "short sales (it earns when prices fall)" : "buys (it earns when prices rise)"} on ${esc(WORLD(b))}.`}</p></div>
      ${a ? `<div class="persona-score">${b.tier ? tierTag(b.tier.level, b.tier.name) : ""} ${badgeRow(a.badges)}<p class="small" style="margin:4px 0 0">${b.tier ? esc(streakText(a.badges, b.tier.toNext, b.tier.tiers, b.tier.names, b.tier.level)) : ""} · <a href="#competition">scoreboard</a></p></div>` : ""}</div>
    ${b.weekend ? `<div class="notice"><strong>Weekend pause.</strong> The competition stops from Friday 22:00 to Monday 00:00 (Madrid time). Everything was closed on Friday; trading starts again on Monday.</div>` : ""}
    ${b.fired ? `<div class="notice"><strong>${esc(b.name)} has stopped trading.</strong> ${esc(b.fired.reason.replace(/^.*?: /, ""))} ${b.fired.replaceAt ? `A recruit takes the seat ${esc(when(b.fired.replaceAt))}, if the accountant has ${money(a?.startGrant ?? 250)} to lend.` : ""}</div>` : ""}
    ${a ? `<dl class="stats">${stat("Delivered to the bank", money(a.delivered ?? 0, 2))}${stat("Loan still owed", a.debt > 0 ? `${money(a.debt, 2)} <span class="small">the accountant's money</span>` : `<span class="gain">repaid: trading its own money</span>`)}${stat("Quiet-week strikes", `${a.strikes ?? 0} <span class="small">of ${comp?.rules?.maxStrikes ?? 3}${Date.parse(a.nextInterestAt) > Date.now() ? `, next check ${esc(when(a.nextInterestAt))}` : ""}</span>`)}${stat("Funding", Math.abs(b.fundingPaid ?? 0) < 0.005 ? "none yet" : `${money(Math.abs(b.fundingPaid), 2)} <span class="small">${b.fundingPaid > 0 ? "paid" : "received"}</span>`)}${b.books ? stat("Books", Math.abs(b.books.difference) < 0.01 ? `<span class="gain">balance</span>` : `<span class="loss">off by ${money(b.books.difference, 2)}</span>`) : ""}${a.saves ? stat("Saves (old award rule)", a.saves) : ""}${b.twin ? stat("Against its random twin", `${pct((b.resultPct ?? a.index - 100) - b.twin.indexPct, 1)} <span class="small">twin ${pct(b.twin.indexPct, 1)}, ${b.twin.trades} trades</span>`) : ""}${stat("Hired", `${esc(bar(a.hiredAt))}${b.recruit > 1 ? ` <span class="small">${ord(b.recruit)} in this seat</span>` : ""}`)}</dl>` : ""}
    ${a ? `<div class="panel" style="margin-top:12px">${progressBar(b.equity, a.grant, null, b.bustLine)}</div>` : ""}
    ${a ? rivalsPanel(comp, b) : ""}
    ${b.playbook ? `<h2>The charts ${esc(b.name)} chose</h2>${b.playbook.length ? `<table class="compact"><thead><tr><th>Symbol</th><th>Chart</th><th>Strategy</th><th class="num">Trades in newer data</th><th class="num">Profit factor there</th><th class="num">Average trade there</th></tr></thead><tbody>${b.playbook.filter(p => !p.core).map(p => `<tr><td class="sym">${esc(p.key.split("@")[0])}</td><td>${esc(TF_NAME[p.key.split("@")[1]] ?? p.key.split("@")[1])}</td><td>${esc(p.name)}</td><td class="num">${p.testTrades}</td><td class="num">${pf(p.testPF)}</td><td class="num">${pct(p.testAvgPct, 2)}</td></tr>`).join("")}</tbody></table><p class="small">Up to ${comp?.rules?.maxCharts ?? 8} charts (a few more while it is last and behind), one per symbol: the ones where its strategies made the most money on the newest 30% of the history, which the choice never saw. Re-chosen each week. Thin evidence: a few dozen trades per chart at most.</p>` : `<p class="empty">No chart passed the check on unseen data this week, so ${esc(b.name)} trades nothing until next week's choice.</p>`}` : ""}
    ${b.halted ? `<div class="notice"><strong>This bot is stopped.</strong> ${esc(b.halted.reason)} It closed every position on ${esc(bar(b.halted.at))}. <button id="resume">I have reviewed it, resume the bot</button></div>` : ""}
    ${botClock(b)}
    <div class="panel heart">${c ? `It watches ${c.markets} charts (each symbol on each timeframe); ${c.withStrategy} of them have a strategy with a good record, and only those can trade. ${c.newBars} new bars were read in this check.` : ""} ${idle ? `No new signal has appeared since it started on ${esc(bar(b.startedAt))}. It does not join trades that began before a signal.` : ""}</div>
    ${b.shortlist ? shortlistPanel(b) : ""}
    <dl class="stats">${stat("Account value", money(b.equity, 2))}${stat(a ? "Trading result since start" : "Since start", pct(b.resultPct ?? (a ? a.index - 100 : ret), 2))}${stat("Open trades", b.positions.length)}${stat("Exposure", `${num(b.equity > 0 ? b.exposure / b.equity : 0, 2)}× <span class="small">of ${num(b.maxLeverage, 1)}× allowed</span>`)}${stat("Closed trades", s.length ? `${s.length} <span class="small">(${wins} won)</span>` : "0")}</dl>
    <p class="small">Pretend money: a grant of ${money(b.startEquity)} at the start. ${num(b.riskPct, 1)}% of the account at risk per trade, one position per symbol, a new trade only on a new signal, filled at the next bar's open. ${exitWords(b.exits)} ${a ? `The accountant lends ${money(a.startGrant)}. At twice the grant the bot closes everything and earns a star: the accountant takes the profit (it repays the loan first, the rest goes to the bank) and the bot starts again with ${money(a.grant)}. At half the grant the bot is fired with no refill; a fired player that delivered profits can be rehired from the Players Guild. The loan has no interest and never grows. From its second week, a week with fewer than 5 closed trades is a strike; 3 strikes in a row and it is replaced. At half the grant it stops at once and a recruit takes the seat at the end of the week. Lighter funding is charged every hour on open positions. Nothing is held over the weekend. The trading result leaves the accountant's money out.` : `If the account falls ${num(b.maxDrawdownPct, 0)}% below its best value, the bot closes everything and waits for you.`}</p>
    ${a?.events?.length ? `<h2>The accountant's decisions</h2><table class="compact"><tbody>${[...a.events].reverse().slice(0, 20).map(ev => `<tr><td style="white-space:nowrap">${esc(bar(ev.d))}</td><td>${kindTag(ev.kind)}</td><td>${esc(ev.msg)}</td></tr>`).join("")}</tbody></table>` : ""}
    <h2>Open trades</h2>${openTrades(b)}
    ${b.pending.length ? `<h2>Orders for the next open</h2><table><tbody>${b.pending.map(p => `<tr><td class="sym">${esc(p.symbol)}</td><td>${esc(TF_NAME[p.tf])}</td><td>${p.type === "entry" ? (p.strategyId.endsWith("_short") ? "Sell short" : "Buy") : "Close"}</td><td>${esc(p.strategyId)}</td><td>signal ${esc(bar(p.signalDate))}</td></tr>`).join("")}</tbody></table>` : ""}
    <h2>Account value</h2>${b.equityCurve.length > 1 ? `<div class="panel">${lineChart([{ name: "Account value", short: money(b.equity), color: C.strategy, values: b.equityCurve.map(p => p.equity) }], b.equityCurve.map(p => p.d), v => money(v, 2), a ? { minSpan: a.grant * 0.04, ref: { value: a.grant, label: `Grant ${money(a.grant)}` } } : {})}</div>` : `<p class="empty">The line appears after two checks.</p>`}
    <h2>Closed trades</h2>${closedTrades(s)}
    ${VIEW === "market" ? `<div id="lighter"></div>` : ""}
    <h2>What the bot did</h2>${dailyView(b)}
    <details class="detail"${b.daily?.length ? "" : " open"}><summary>Every action, one by one (${b.log.length})</summary>${b.log.length ? `<table class="compact"><tbody>${b.log.map(l => `<tr><td style="white-space:nowrap">${esc(bar(l.d))}</td><td>${esc(l.msg)}</td></tr>`).join("")}</tbody></table>` : `<p class="empty">Nothing yet.</p>`}</details>`;
  },
  async accountant() {
    // Profits the owner sent with "Send profits": the ones on their way (done at the check that starts with the click)
    // and the ones the accountant already booked, with what each player still owes.
    const received = o => { const sending = (o.orders ?? []).filter(x => x.key.startsWith("payout-")), got = o.received ?? [];
      if (!sending.length && !got.length) return "";
      const nm = key => { const id = key.replace(/^payout-/, "").replace(/-\d+$/, ""); return BOTS.find(b => b.id === id)?.name ?? id; };
      return `<h2>Profits you sent</h2><div class="panel">${sending.map(x => `<p style="margin:0 0 6px"><span class="tag hungry">on its way</span> <strong>${esc(nm(x.key))}</strong>: you asked ${esc(when(x.at + ":00Z"))}. ${o.checking ? "A check is running now; the accountant books it when it ends (usually within a minute)." : "The accountant books it at the check that starts now."}</p>`).join("")}
        ${got.length ? `<table class="compact"><thead><tr><th>When</th><th>Player</th><th class="num">Received</th><th>The accountant's note</th></tr></thead><tbody>${got.map(r => `<tr><td style="white-space:nowrap">${esc(when(r.d + ":00Z"))}</td><td>${esc(r.name)}</td><td class="num gain">${money(r.amount, 2)}</td><td class="small">${esc(r.msg)}</td></tr>`).join("")}</tbody></table>` : ""}</div>`; };
    await loadBots(); const o = await api("/api/office");
    if (!o) return `<h1>Accountant</h1><p class="empty">The accountant's reports appear after the bots' first check.</p>`;
    const nameOf = id => BOTS.find(b => b.id === id)?.name ?? id;
    const who = id => `<span class="who"><i class="swatch" style="background:${botColor(id)}"></i>${esc(nameOf(id))}</span>`;
    const dayName = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
    const R = o.rules; const k = o.desk; const today = o.days[0]; const open = o.approvals.filter(a => a.status === "pending");
    const ask = a => `<article class="panel approval" data-approval="${esc(a.id)}"><p style="margin:0 0 4px"><strong>${esc(a.title)}</strong> ${a.status === "pending" ? `<span class="tag hungry">waiting for you</span>` : `<span class="tag ${a.status === "yes" ? "in" : ""}">you said ${esc(a.status)}${a.answeredAt ? ` on ${esc(when(a.answeredAt + ":00Z"))}` : ""}</span>`}</p>
      <p class="small" style="margin:0 0 8px">${esc(a.detail)} <span>Asked ${esc(when(a.at + ":00Z"))}.</span></p>
      <p style="margin:0"><button type="button" class="approve" data-yes="1">${a.status === "yes" ? "Yes (chosen)" : "Yes"}</button> <button type="button" class="approve" data-yes="0">${a.status === "no" ? "No (chosen)" : "No"}</button></p></article>`;
    // Since the owner's review (2026-12-01) the guard judges each player by its tier (more room above Rookie).
    const pg = k?.last?.players ?? {}; const guard = R.free ? `<span class="gain">Free trading</span> until ${esc(when(R.free))}: the players' daily stops, risk halving and the correlation cap are off.`
      : Object.keys(pg).length ? Object.entries(pg).map(([id, x]) => `${esc(nameOf(id))}: ${x.stop ? `<span class="loss">stopped for today</span>` : x.halve ? `<span class="warn">half risk</span>` : `<span class="gain">normal</span>`} (today ${pct(x.dayPct, 2)})`).join(" · ") : "no check yet.";
    const dayRows = o.days.map(d => `<tr><td>${esc(dayName(d.day))}${d.live ? ` <span class="small">(today)</span>` : ""}</td><td class="num">${d.deskPct == null ? "–" : pct(d.deskPct, 2)}</td><td class="num">${d.trades} <span class="small">(${d.wins})</span></td><td class="num">${signed(d.pnl, 2)}</td>${d.bots.map(b => `<td class="num" title="${esc(b.name)}: ${b.trades} trades, ${b.pnl.toFixed(2)} USD">${pct(b.pct, 2)}</td>`).join("")}<td class="small">${esc(d.text)}</td></tr>`).join("");
    const weekRows = o.weekly.map(w => `<tr><td>${esc(dayName(w.week))}${w.live ? ` <span class="small">(this week)</span>` : ""}</td><td class="num">${w.trades}</td><td class="num">${signed(w.pnl, 2)}</td><td class="num">${w.badges}</td><td class="num">${w.saves}</td><td class="num">${w.strikes}</td><td>${w.best ? esc(w.best) : "–"}</td></tr>`).join("");
    const botWeeks = BOTS.map(b => { const ws = o.weeks[b.id] ?? []; return `<details class="detail"${ws[0]?.live ? " open" : ""}><summary>${who(b.id)} <span class="small">${ws[0] ? `${ws[0].trades} trades this week, ${ws[0].returnPct > 0 ? "+" : ""}${num(ws[0].returnPct, 2)}%` : "no report yet"}</span></summary>
      ${ws.map(w => `<div class="report"><p class="small" style="margin:8px 0 2px"><strong>Week of ${esc(dayName(w.week))}</strong>${w.live ? " (so far)" : ""}</p><p style="margin:0"><strong>${esc(nameOf(b.id))}:</strong> ${esc(w.bot)}</p><p style="margin:2px 0 0"><strong>Accountant:</strong> <span class="${w.strike ? "loss" : w.badges ? "gain" : ""}">${esc(w.accountant)}</span></p></div>`).join("") || `<p class="empty">No week to report yet.</p>`}</details>`; }).join("");
    const riskRows = o.risk.map(r => `<tr class="click" data-gobot="${esc(r.id)}"><td>${who(r.id)}${r.stopped ? ` <span class="tag hungry">stopped</span>` : ""}</td><td>${esc(r.tier)} <span class="small">(${r.badges ?? 0} star${r.badges === 1 ? "" : "s"})</span></td><td class="num">${money(r.equity, 2)}</td><td class="num ${r.cushion < r.bustLine * 0.4 ? "loss" : ""}">${money(r.cushion, 2)}</td><td class="num">${money(r.delivered ?? 0, 2)}</td><td class="num">${r.debt > 0.005 ? money(r.debt, 2) : `<span class="gain">0</span>`}</td><td class="num">${money(r.accountantAtRisk, 2)}</td><td class="num">${r.strikes}</td></tr>`).join("");
    return `<div class="head"><div><h1>Accountant</h1><p class="sub">The bots report to the accountant every week and the accountant reports to you every day. Big decisions wait here for your yes or no.</p></div></div>
    <h2>Waiting for your decision</h2>${open.length ? open.map(ask).join("") : `<p class="empty">Nothing to decide right now. When a bot is stopped, hiring its recruit waits here for your yes; a bot that becomes an Experienced trader asks here before any talk of real money.</p>`}
    ${o.approvals.some(a => a.status !== "pending") ? `<details class="detail"><summary>Your earlier decisions (${o.approvals.filter(a => a.status !== "pending").length}): you can still change them</summary>${o.approvals.filter(a => a.status !== "pending").slice(0, 8).map(ask).join("")}</details>` : ""}
    <h2>Today's report</h2><div class="panel"><p style="margin:0 0 6px"><strong>${today ? esc(today.text) : "No report yet."}</strong></p>
      <p class="small" style="margin:0 0 6px">Desk guard: ${guard}</p>
      <p class="small" style="margin:0">My hiring budget: ${money(o.bank.available, 2)} left${o.bank.weekly ? ` of ${money(o.bank.weekly, 0)} this week` : ""}. Bank: ${money(o.bank.bank ?? o.bank.available, 2)}; ${money(o.bank.owed, 2)} still lent out; the most the accountant can still lose is ${money(o.bank.atRisk, 2)}; profit so far ${signed(o.bank.profit, 2)}. <a href="#bank">The full books are on the Bank screen</a>.</p></div>
    ${received(o)}
    <h2>What the accountant charges</h2><p class="small" style="max-width:90ch">The accountant lends each player ${money(R.grant ?? 250, 0)} from your bank and takes the responsibility for your savings and your loans. It charges <strong>interest</strong> of ${num(R.interestPctWeek ?? 0, 1)}% a week on what a player still owes (from its second week; paid to the bank, the debt never grows), the <strong>spread and slippage</strong> of every fill (by Lighter's open interest), and Lighter's <strong>funding</strong> every hour a position is open. A player that repaid its loan pays no interest and keeps its profits; you can send them to the bank from its profile at any time.</p>
    <h2>Money at risk, bot by bot</h2><table><thead><tr><th>Bot</th><th>Tier</th><th class="num">Account</th><th class="num" title="Account value above the stop line (half the grant)">Above the stop line</th><th class="num">Delivered</th><th class="num">Owes</th><th class="num" title="What the accountant itself could still lose on this bot">Accountant at risk</th><th class="num">Strikes</th></tr></thead><tbody>${riskRows}</tbody></table>
    <h2>Daily reports</h2><div class="table-wrap"><table class="compact"><thead><tr><th>Day</th><th class="num">Desk</th><th class="num">Trades (won)</th><th class="num">Profit</th>${(o.days[0]?.bots ?? []).map(b => `<th class="num">${esc(b.name)}</th>`).join("")}<th>Accountant</th></tr></thead><tbody>${dayRows}</tbody></table></div>
    <h2>Weekly reports</h2><table class="compact"><thead><tr><th>Week of</th><th class="num">Trades</th><th class="num">Profit</th><th class="num">Stars</th><th class="num">Saves</th><th class="num">Strikes</th><th>Best bot</th></tr></thead><tbody>${weekRows}</tbody></table>
    <h2>The bots' weekly reports to the accountant</h2>${botWeeks}
    <h2>Desk rules</h2><p class="small">Trading runs 24 hours a day, every day${R.weekendPause ? " except the weekend pause" : ""}. Each player has its own guard, with more room the higher its tier: ${(R.guardByTier ?? []).map((g, i) => `${["Rookie", "Pro", "Master", "Experienced"][i]} stops for the day at −${g.daily}% and halves its risk ${g.drawdown}% under its best`).join("; ")}. Correlation cap (rookies only): no two players in the same direction on the same market, or on markets whose hourly moves correlate above ${R.maxCorrelation} (last ${R.corrDays} days). Costs per side by open interest on Lighter: ${R.costTiers.map(t => `${t.bps} bps from $${t.minOiUsd >= 1e6 ? num(t.minOiUsd / 1e6, 0) + "M" : num(t.minOiUsd / 1e3, 0) + "k"}`).join(", ")}. An entry is cancelled when the open is more than ${R.maxSlipAtr} ATR from the signal close.</p>
    ${k?.log?.length ? `<details class="detail"><summary>Desk guard log</summary><ul class="small">${k.log.map(l => `<li>${esc(when(l.d + ":00Z"))}: ${esc(l.msg)}</li>`).join("")}</ul></details>` : ""}`;
  },
  async bank() {
    const B = await api("/api/books"); const k = B?.bank;
    if (!B?.open) return `<h1>Bank</h1><p class="empty">The new books open at the next trading check. Until then the old balance is ${money(k?.available ?? 0, 2)}.</p>`;
    const KB = { open: ["", "Opening"], budget: ["", "Weekly budget"], unspent: ["", "Budget returned"], deposit: ["gain", "Owner's deposit"], loan: ["loss", "New hire"], repay: ["gain", "Loan paid back"], profit: ["gain", "Profit"], interest: ["gain", "Interest"], prize: ["loss", "Prize"], lost: ["loss", "Loan lost"], correction: ["warn", "Correction"] };
    const m0 = x => Math.abs(x) < 0.005 ? "–" : money(x, 2), s0 = x => Math.abs(x) < 0.005 ? "–" : signed(x, 2);
    const day = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    const ok = B.rowsAddUp && Math.abs(B.difference) < 0.5; const received = B.repaid + B.returned + B.interest + B.corrections;
    const sheet = p => `<tr><td>${esc(p.name)}${p.working ? "" : ` <span class="small">stopped</span>`}</td><td class="num">${m0(p.carried + p.lent)}</td><td class="num">${m0(p.prizes)}</td><td class="num">${m0(p.repaid)}</td><td class="num">${m0(p.profit)}</td><td class="num">${m0(p.interest)}</td><td class="num"><strong>${m0(p.back)}</strong></td><td class="num">${m0(p.owed)}</td><td class="num">${p.lost > 0.005 ? `<span class="loss">${money(p.lost, 2)}</span>` : "–"}</td><td class="num">${s0(p.result)}</td></tr>`;
    const first = B.previous?.[0]?.first ?? null; const oldDays = first?.statements?.days ?? [];
    return `<div class="head"><div><h1>Bank</h1><p class="sub">Your money, in pretend dollars. Books opened ${esc(bar(B.openedAt))}. Each Monday the bank gives the accountant ${money(k.weekly, 0)} to hire with; what is not spent comes back.</p></div></div>
    <dl class="stats">${stat("In the bank", money(k.bank, 2))}${stat("Hiring budget left this week", money(k.budget, 2))}${stat("Lent to players now", money(k.owed, 2))}${stat("Spent on hires", money(B.lent, 2))}${stat("Given back by players", money(received, 2))}${stat("Loans lost", money(k.lost, 2))}${stat("Profit of these books", signed(k.profit, 2))}${stat("Books check", ok ? `<span class="gain">balanced</span>` : `<span class="loss">off by ${money(Math.abs(B.difference), 2)}</span>`)}</dl>
    <p class="small">Profit = the bank + the budget left + what players still owe − the ${money(k.start, 0)} at the start${B.deposits ? ` and ${money(B.deposits, 0)} added later` : ""}${B.carried ? ` − the ${money(B.carried, 2)} already lent when these books opened` : ""}. ${B.seats.players} of ${B.seats.max} seats are taken, so ${Math.max(0, B.seats.max - B.seats.players)} more can be hired (${money(B.grant, 0)} each).</p>
    <h2>Week by week</h2><div class="table-wrap"><table class="compact"><thead><tr><th>Week of</th><th class="num">Budget</th><th class="num">Hires</th><th class="num">Spent on hires</th><th class="num">Given back</th><th class="num">Prizes</th><th class="num">Loans lost</th><th class="num">Budget left</th><th class="num">Bank after</th></tr></thead><tbody>${B.weeks.map(w => `<tr><td>${esc(day(w.week))}</td><td class="num">${m0(w.budget)}</td><td class="num">${w.hires}</td><td class="num">${m0(w.spent)}</td><td class="num">${m0(w.back)}</td><td class="num">${m0(w.prizes)}</td><td class="num">${m0(w.lost)}</td><td class="num">${m0(w.budgetLeft)}</td><td class="num">${money(w.bankAfter, 2)}</td></tr>`).join("")}</tbody></table></div>
    <h2>What each player got and gave back</h2>${B.sheets.length ? `<div class="table-wrap"><table class="compact"><thead><tr><th>Player</th><th class="num" title="Lent in these books, or still owed when they opened">Loan</th><th class="num">Prizes</th><th class="num">Loan paid back</th><th class="num">Profit</th><th class="num">Interest</th><th class="num">Gave back</th><th class="num">Still owes</th><th class="num">Lost</th><th class="num" title="Gave back + still owes − loan − prizes">Result for the bank</th></tr></thead><tbody>${B.sheets.map(sheet).join("")}</tbody></table></div>` : `<p class="empty">No player has a loan in these books yet.</p>`}
    <p class="small">Result for the bank = what the player gave back + what it still owes − its loan and prizes. Best first.</p>
    <h2>Every movement <span class="small">${B.count} line${B.count === 1 ? "" : "s"}; a line is never changed, a mistake is put right with a new line</span></h2><div class="table-wrap"><table class="compact"><thead><tr><th class="num">No.</th><th>When</th><th>What</th><th>Details</th><th class="num">Bank</th><th class="num">Budget</th><th class="num">Bank after</th><th class="num">Budget after</th></tr></thead><tbody>${B.lines.map(l => { const [c, t] = KB[l.kind] ?? ["", l.kind]; return `<tr><td class="num">${l.n}</td><td style="white-space:nowrap">${esc(bar(l.d))}</td><td style="white-space:nowrap"><span class="${c}">${esc(t)}</span></td><td class="small">${esc(l.text)}</td><td class="num">${s0(l.bank)}</td><td class="num">${s0(l.budget)}</td><td class="num">${money(l.bankAfter, 2)}</td><td class="num">${money(l.budgetAfter, 2)}</td></tr>`; }).join("")}</tbody></table></div>${B.count > B.lines.length ? `<p class="small">The latest ${B.lines.length} lines are shown; all of them are saved.</p>` : ""}
    ${first ? `<details class="detail"><summary><strong>The old books</strong> · closed ${esc(bar(B.previous[0].closedAt))} with ${money(first.available ?? 0, 2)} in the bank and ${signed(first.profit ?? 0, 2)}</summary><dl class="stats">${stat("Lent", money(first.lent ?? 0, 2))}${stat("Paid back", money(first.repaid ?? 0, 2))}${stat("Profit delivered", money(first.returned ?? 0, 2))}${stat("Interest", money(first.interest ?? 0, 2))}${stat("Prizes", money(first.prizes ?? 0, 2))}${stat("Loans lost", money(first.lost ?? 0, 2))}${stat("Still owed", money(first.owed ?? 0, 2))}</dl>${oldDays.map(d => `<details class="detail"><summary>${esc(day(d.day))} · ${signed(d.net, 2)} · balance after: ${money(d.balance, 2)}</summary><ul class="small">${d.lines.map(l => `<li>${esc(l.who)}: ${signed(l.amount, 2)} · ${esc(l.text)}</li>`).join("")}</ul></details>`).join("")}</details>` : ""}`;
  },
  async profile(arg) {
    await loadBots(); const c = await api("/api/competition"); const b = c?.bots.find(x => x.id === arg) ?? c?.bots[0];
    if (!b) return `<div class="game"><h1>Profile</h1><p class="empty">The profiles appear after the bots' first check.</p></div>`;
    const v = await api(`/api/bot?bot=${encodeURIComponent(b.id)}`).catch(() => null);
    PROFILE = { ...b, tiers: c.rules.tiers }; const reached = b.eras ? b.eras.filter(e => e.unlocked).length - 1 : 0; if (PROFILE_ERA == null || PROFILE_ERA > 3 || PROFILE.id !== PROFILE.lastId) PROFILE_ERA = reached; PROFILE.lastId = b.id;
    const goal = c.rules.tiers[b.tier] ?? null; const deeds = (c.deeds ?? []).filter(d => d.holder === b.id); const nameOf = id => c.bots.find(x => x.id === id)?.name ?? id;
    const others = c.bots.filter(x => x.id !== b.id);
    // One place per player (owner review 2026-12-01): profile, stars, thoughts, genes, trades, summary charts, books, and
    // every button for the player and its twins.
    STYLE_NOTE = v?.styleTest?.note ?? null;
    const [sumHtml, genesHtml, twinsHtml] = await Promise.all([screens.bot(b.id, true).catch(() => ""), c.genes?.[b.id] ? screens.evolution(b.id, true).catch(() => "") : Promise.resolve(""), screens.twins(b.id).catch(() => "")]);
    const jumps = [["pf-trades", "Trades"], ["pf-charts", "Summary"], ["pf-books", "Money and books"], ...(genesHtml ? [["pf-genes", "Genes"]] : []), ...(twinsHtml ? [["pf-twins", "Twins"]] : [])];
    const xp = b.xp ? `<h3>Experience</h3><p class="pf-sub">Level <strong>${b.xp.level}</strong> · ${num(b.xp.xp, 0)} XP</p><div class="meter" title="${num(b.xp.xp - b.xp.from, 0)} of ${num(b.xp.next - b.xp.from, 0)} XP to level ${b.xp.level + 1}"><i style="width:${Math.max(2, Math.min(100, (b.xp.xp - b.xp.from) / Math.max(1, b.xp.next - b.xp.from) * 100)).toFixed(1)}%"></i></div>` : "";
    // Every player at the top, so another profile is one click away (owner, 2026-12-04: "put them first so I can choose who
    // I want to see their profile fast without going to the end of the page").
    const strip = `<nav class="pf-strip" aria-label="Players">${[...c.bots].filter(o => !o.stopped || o.id === b.id).sort((x, y) => y.equity - x.equity).map(o => `<button type="button" class="pf-chip${o.id === b.id ? " on" : ""}" ${o.id === b.id ? 'aria-current="page"' : `data-goprofile="${esc(o.id)}"`}><span class="pf-chip-face">${faceOf(o, { label: o.name })}</span><span class="pf-chip-t"><strong>${esc(o.name)}</strong><span class="${o.equity >= (o.grant ?? 250) ? "gain" : "loss"}">${money(o.equity, 0)}</span></span></button>`).join("")}</nav>`;
    return `<div class="game">${strip}<nav class="pf-jumps" aria-label="Sections">${jumps.map(([id, t]) => `<button type="button" class="ghostbtn" data-jump="${id}">${esc(t)}</button>`).join("")}</nav><section class="pf">
      <aside class="pf-left">
        <div class="pf-banner">${emblem(b.tier, b.tierName)}<div><p class="pf-name">${esc(b.name)}</p><p class="pf-era-name">${esc(b.tierName)} era</p>${streakStars(b.badges, b.tier, c.rules.tiers)}</div></div>
        <div class="pf-portrait">${faceOf(b, { label: b.name })}</div>
        <h3 class="pf-fame-t">Fame points</h3><p class="pf-fame-s">Leave your mark on the desk: stars, medals and deeds.</p>
        <p class="pf-fame"><span aria-hidden="true">♛</span> ${num(b.fame ?? 0, 0)}</p>
      </aside>
      <div class="pf-card">${seatScene(b)}<div class="pf-card-in"><h2>${esc(b.name)}</h2><p class="pf-quote">${esc(b.thought ?? b.motto ?? "")}</p>
        <p class="pf-char small">${esc(b.characterText ?? "")}</p>
        <div class="pf-icons"><span title="${esc(b.tierName)}">${emblem(b.tier, b.tierName)}</span><span class="pf-badges" title="Stars">${badgeRow(Math.max(1, b.badges), 18).replace(/<svg/g, b.badges ? "<svg" : '<svg style="opacity:.25"')}<b>${b.badges}</b></span>${b.evil ? `<span class="evilmini-s" title="Evil twin: ${esc(b.evil.name)}">${face(b.id, b.recruit, { evil: true, label: "evil twin" })}</span>` : ""}${b.angel && b.evilHire?.of !== "guild" ? `<span class="evilmini-s angelmini" title="Angel twin: ${esc(b.angel.name)}">${face(b.evilHire.of, 1, { angel: true, label: "angel twin" })}</span>` : ""}</div></div></div>
      <nav class="pf-tabs" aria-label="Eras">${[0, 1, 2, 3].map(i => `<button type="button" data-era="${i}" aria-pressed="${i === PROFILE_ERA}" class="${b.eras?.[i]?.unlocked ? "" : "locked"}" title="${esc(c.rules.tierNames[i])}">${b.eras?.[i]?.unlocked ? `<svg viewBox="0 0 20 20"><path d="M10 1.5l2.6 5.6 6 .7-4.5 4.1 1.2 6L10 15l-5.3 2.9 1.2-6L1.4 7.8l6-.7z"/></svg>` : `<svg viewBox="0 0 20 20"><rect x="4" y="9" width="12" height="9" rx="2"/><path d="M7 9V6a3 3 0 016 0v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>`}<span>${ROMAN[i]}</span></button>`).join("")}</nav>
      ${b.eras ? eraPanel(PROFILE, PROFILE_ERA) : `<section class="pf-era" id="pf-era"><p class="empty">Stars appear after the next check.</p></section>`}
      <aside class="pf-right">
        <h3>Era goal</h3>${goal ? `${streakStars(b.badges, b.tier, c.rules.tiers)}<p class="pf-sub">Collect ${goal} stars to enter the ${esc(c.rules.tierNames[b.tier + 1])} era.</p>` : `<p class="pf-sub">The top era: an Experienced trader.</p>`}
        <h3>Competitive deeds</h3><p class="pf-big">${deeds.length}</p><p class="pf-sub">deeds held</p>
        <button type="button" id="showdeeds" class="ghostbtn">Show deeds</button>
        <ul id="deedlist" class="deeds" hidden>${(c.deeds ?? []).map(d => `<li class="${d.holder === b.id ? "mine" : ""}"><strong>${esc(d.name)}</strong> <span class="small">${esc(nameOf(d.holder))}</span><br><span class="small">${esc(d.text)}</span></li>`).join("") || `<li class="small">No deeds yet: the first winning trade on the desk is one.</li>`}</ul>
        ${xp}
        <h3>Account</h3><p class="pf-sub"><span class="px">${money(b.equity, 2)}</span> · delivered ${money(b.delivered ?? 0, 0)} · ${b.debt > 0.005 ? `owes ${money(b.debt, 0)}` : "its own money"}${b.strikes ? ` · ${b.strikes} strike${b.strikes === 1 ? "" : "s"}` : ""}</p>${progressBar(b.equity, b.grant, b.ownMoney ? b.level : null, b.bustLine)}
        ${v && v.equity > (b.grant ?? 250) + 0.01 && !b.fired ? `<div class="pf-fire">${b.orders?.payout ? `<p class="pf-sub"><strong>Sending its profit to the accountant at this check.</strong></p><button type="button" class="ghostbtn" data-act="payout-${esc(b.id)}-${b.recruit ?? 1}" data-yes="0">Cancel</button>`
          : `<button type="button" class="goldbtn" data-act="payout-${esc(b.id)}-${b.recruit ?? 1}" data-yes="1" data-confirm="Send ${esc(b.name)}'s profit above ${money(b.startGrant ?? 250, 0)} to the accountant? It is paid from its cash (close positions first to include their profit) and sets it back on its way to a star.">Send ${money(Math.max(0, Math.min(v.equity - (b.grant ?? 250), v.cash)), 2)} to the accountant</button>`}</div>` : ""}
        ${`<div class="pf-fire">${b.fired ? `<p class="pf-sub">${esc(b.name)} has been fired.</p>` : b.fireOrdered ? `<p class="pf-sub"><strong>Fired at the next check:</strong> its positions close, the loan is settled and ${b.id.startsWith("guild-") || b.kin || b.evilHire ? "it leaves the desk" : "a recruit takes the seat"}.</p><button type="button" class="ghostbtn" data-fire="${esc(b.id)}" data-recruit="${b.recruit ?? 1}" data-yes="0">Keep ${esc(b.name)}</button>`
          : `<button type="button" class="danger" data-fire="${esc(b.id)}" data-recruit="${b.recruit ?? 1}" data-yes="1" data-name="${esc(b.name)}">Fire ${esc(b.name)}</button>`}</div>`}
        <p style="margin:14px 0 0">${jumps.slice(1).map(([id, t]) => `<button type="button" class="linkbtn" data-jump="${id}">${esc(t)}</button>`).join(" · ")}</p>
      </aside></section>
      ${v?.strategy ? strategyPanel(b, v.strategy) : ""}${guestPanel(b)}
      <section class="pf-trades" id="pf-trades"><h2>${esc(b.name)}'s trades</h2>${v ? `<h3>Open now</h3>${openTrades(v)}${v.positions.length && !b.fired ? `<p class="closebar">${v.positions.map(p => { const ord = (b.orders?.close ?? []).includes(p.key); return ord ? `<span class="small">Closing ${esc(p.symbol)} ${esc(p.tf)} at this check</span> <button type="button" class="ghostbtn" data-act="close-${esc(b.id)}-${b.recruit ?? 1}-${esc(p.key)}" data-yes="0">Keep it</button>` : `<button type="button" class="ghostbtn" data-act="close-${esc(b.id)}-${b.recruit ?? 1}-${esc(p.key)}" data-yes="1" data-confirm="Close ${esc(b.name)}'s ${esc(p.symbol)} ${esc(p.tf)} position at the market price now?">Close ${esc(p.symbol)} ${esc(p.tf)}</button>`; }).join(" ")}</p>` : ""}<h3>Closed trades <span class="small">(newest first, ${new Set(v.trades.map(t => `${t.symbol}|${t.tf}|${t.side}|${t.entryDate}`)).size} in all)</span></h3>${closedTrades(v.trades)}` : `<p class="empty">The trades appear after the next check.</p>`}</section>
      ${sumHtml}${genesHtml}${twinsHtml}
      <p class="small" style="max-width:90ch">Era stars, fame and deeds are a game layer counted from the ledgers. They never change the money rules: stars, tiers, loans, strikes and the monthly winner work as before. Eras follow the tiers; an era's stars count once the trader has reached it.</p></div>`;
  },
  async evolution(arg, embed) {
    await loadBots(); const [c, TW] = await Promise.all([api("/api/competition"), api("/api/twins").catch(() => null)]);
    if (!c?.genes || !c.geneTree) return `<div class="game"><h1>Evolution</h1><p class="empty">The gene tree appears after the bots' next check.</p></div>`;
    const ids = Object.keys(c.genes); const id = ids.includes(arg) ? arg : ids[0]; const b = c.bots.find(x => x.id === id); const g = c.genes[id]; const T = c.geneTree;
    const ROMAN_ERA = ["I", "II", "III", "IV"]; const ICON = { gadgets: "⌨", techniques: "⌖", skills: "☯", fortune: "♛", capstone: "✺" };
    const pickOf = gid => g.picks.find(p => p.id === gid);
    const kin = TW?.bots?.find(y => y.id === id)?.kin; const node = x => { const st = g.state[x.id]; const p = pickOf(x.id); const planned = g.planned.includes(x.id); const inKin = kin?.genes.includes(x.id);
      return `<article class="gn ${st}${planned ? " planned" : ""}${x.branch === "capstone" ? " cap" : ""}" aria-label="${esc(x.name)}: ${st === "owned" ? "has it" : st === "open" ? "can be taken" : "locked"}">
        <header><span class="gn-ico" aria-hidden="true">${ICON[x.branch]}</span><h4>${esc(x.name)}</h4><span class="gn-cost" title="DNA points">${x.cost} DNA</span></header>
        <p>${esc(x.text)}</p>
        <footer>${st === "owned" ? `<span class="gn-tag own">${p.by === "owner" ? "Taken on your plan" : "Chosen by " + esc(b?.name ?? "the bot")}</span> <span class="small">${esc(bar(p.at))}</span>`
          : `<span class="small">${esc(st === "locked" ? g.why[x.id] : g.why[x.id] ? `${g.why[x.id]}, ${g.spare} spare` : "affordable now")}</span>`}
          ${inKin ? `<span class="gn-clone ${kin.kind === "angel" ? "light" : "dark"}" title="${esc(kin.name)} trades with this gene">${esc(kin.name)}</span>` : ""}${x.built === false ? `<span class="gn-clone soon" title="Drawn in the tree; not traded with yet">not built yet</span>` : ""}</footer></article>`; };
    const col = br => { const list = T.genes.filter(x => x.branch === br.id); return `<div class="gt-col"><h3>${ICON[br.id]} ${esc(br.name)}</h3><p class="small">${esc(br.text)}</p>${list.map((x, i) => `${i && list[i - 1].era !== x.era ? `<p class="gt-era">Era ${ROMAN_ERA[x.era]} · ${esc(c.rules.tierNames[x.era] ?? "")}</p>` : i === 0 ? `<p class="gt-era">Era I · ${esc(c.rules.tierNames[0] ?? "")}</p>` : ""}${node(x)}`).join("")}</div>`; };
    const caps = T.genes.filter(x => x.branch === "capstone");
    // Style genes (owner review 2026-12-01): the player's own rules, found by its weekly mutation test.
    const GROUPS = [["risk", "Risk"], ["fast", "Fast exit"], ["trail", "Trailing stop"], ["tp", "Take-profits"], ["entry", "Entries"], ["scalp", "Scalping"]];
    const styleBox = `<section class="gstyle"><h3>Style: ${esc(b?.name ?? "its")} own rules</h3><p class="small">No DNA needed. Every Monday ${esc(b?.name ?? "the player")} replays the last 14 days with its rules and with four one-change mutations, and keeps a mutation only when it would have done clearly better. Without a style gene a group uses the desk's default.</p>
      <div class="gstyle-row">${GROUPS.map(([gid, gname]) => { const opts = T.genes.filter(x => x.group === gid); const cur = opts.find(x => pickOf(x.id)); return `<div class="gst"><h4>${esc(gname)}</h4><p class="${cur ? "gst-on" : "small"}">${cur ? esc(cur.name) : "Desk default"}</p><p class="small">${esc(cur ? cur.text : opts.map(o => o.name).join(" · "))}</p>${cur ? `<p class="small">${esc(pickOf(cur.id).why)}</p>` : ""}</div>`; }).join("")}</div>
      ${STYLE_NOTE ? `<p class="small"><strong>Latest test:</strong> ${esc(STYLE_NOTE)}</p>` : ""}</section>`;
    const pts = g.points; const pick = x => `<button type="button" class="ev-pick${x === id ? " on" : ""}" data-goevo="${esc(x)}" aria-pressed="${x === id}">${faceOf(c.bots.find(y => y.id === x) ?? { id: x, recruit: 1 }, { label: c.bots.find(y => y.id === x)?.name })}<span>${esc(c.bots.find(y => y.id === x)?.name ?? x)}</span><span class="small">${c.genes[x].picks.length} genes</span></button>`;
    const top = `<section class="ev-top one"><div>
        <h2>${esc(b?.name ?? id)}'s genome</h2>
        <p class="ev-dna"><strong>${pts.total}</strong> DNA earned · <strong>${g.spent}</strong> spent · <strong>${Math.max(0, g.spare)}</strong> to spend</p>
        <p class="small">2 at birth${pts.badges ? ` + ${pts.badges} for stars` : ""}${pts.eras ? ` + ${pts.eras} for eras` : ""}${pts.deeds ? ` + ${pts.deeds} for deeds` : ""}${pts.greenWeeks ? ` + ${pts.greenWeeks} for green weeks` : ""}${pts.bigTrades ? ` + ${pts.bigTrades} for great trades` : ""}.</p>
        <p>What it wants next: <em>${esc(g.wants)}</em>. It chooses its genes itself, and they trade.</p></div></section>`;
    if (embed) return `<section class="pf-sec" id="pf-genes"><h2>Genes and evolution</h2>${top}${styleBox}<details class="detail"><summary>The gene tree</summary><section class="gtree">${T.branches.map(col).join("")}<div class="gt-caps"><p class="gt-era">Era IV · ${esc(c.rules.tierNames[3] ?? "")}: two branches together</p><div class="gt-caprow">${caps.map(node).join("")}</div></div></section></details>
      <details class="detail"><summary>How the genome grew (${g.picks.length})</summary>${g.picks.length ? `<ol>${[...g.picks].reverse().map(p => { const x = T.genes.find(y => y.id === p.id); return `<li><strong>${esc(x?.name ?? p.id)}</strong> <span class="small">${esc(bar(p.at))}: ${esc(p.why)}</span></li>`; }).join("")}</ol>` : `<p class="empty">No genes yet.</p>`}</details></section>`;
    return `<div class="game"><section class="hall short">${scene()}<div class="hall-in"><div class="season"><p class="era">Era ${ROMAN_ERA[g.era]} reached · ${esc(b?.tierName ?? "")}</p><h1>Evolution</h1>
      <p class="goal-line">Every trader carries genes, and its devil and angel are grown from them. Badges, eras, deeds and green weeks give DNA; the trader spends it on the branch its own results say it needs. You can plan a gene for it instead.</p></div></div></section>
      <div class="ev-picks">${ids.map(pick).join("")}</div>
      <section class="ev-top"><div class="ev-face">${b ? faceOf(b, { label: b.name }) : ""}</div><div>
        <h2>${esc(b?.name ?? id)}'s genome</h2>
        <p class="ev-dna"><strong>${pts.total}</strong> DNA earned · <strong>${g.spent}</strong> spent · <strong>${Math.max(0, g.spare)}</strong> to spend${g.spare < 0 ? ` <span class="small">(it lost ${-g.spare} DNA, a deed changed hands; it keeps its genes)</span>` : ""}</p>
        <p class="small">2 at birth${pts.badges ? ` + ${pts.badges} for stars` : ""}${pts.eras ? ` + ${pts.eras} for eras` : ""}${pts.deeds ? ` + ${pts.deeds} for deeds` : ""}${pts.greenWeeks ? ` + ${pts.greenWeeks} for green weeks` : ""}.</p>
        <p>What it wants next: <em>${esc(g.wants)}</em>.</p>
        <div class="notice ev-note">These genes trade: every player trades with its own genes and style.</div>
      </div></section>
      <section class="gtree">${T.branches.map(col).join("")}<div class="gt-caps"><p class="gt-era">Era IV · ${esc(c.rules.tierNames[3] ?? "")}: two branches together</p><div class="gt-caprow">${caps.map(node).join("")}</div></div></section>
      <section class="ev-hist"><h2>How the genome grew</h2>${g.picks.length ? `<ol>${[...g.picks].reverse().map(p => { const x = T.genes.find(y => y.id === p.id); return `<li><strong>${esc(x?.name ?? p.id)}</strong> <span class="small">${esc(bar(p.at))} · ${p.by === "owner" ? "your plan" : "its own choice"}: ${esc(p.why)}</span></li>`; }).join("")}</ol>` : `<p class="empty">No genes yet: they are chosen at the next trading check.</p>`}
      <p class="small"><strong>Devil:</strong> ${esc(T.devil)} <strong>Angel:</strong> ${esc(T.angel)} Leverage never goes over 3x for anyone.</p></section></div>`;
  },
  /** The Chart Fanatics guild (web/fanatics.js). */
  fanatics: arg => window.fanaticsScreen(arg),
  async guild() {
    await loadBots(); const g = await api("/api/guild");
    if (!g?.guild) return `<div class="game"><h1>The Players Guild</h1><p class="empty">The first generation of candidates is trained at the next check.</p></div>`;
    const comp = await api("/api/competition"); const GN = id => comp?.geneTree?.genes.find(x => x.id === id)?.name ?? id;
    const G = g.guild; const hiredBy = Object.fromEntries(g.hired.map(h => [h.cand, h]));
    const stats = c => c.type === "strategist"
      ? `<dl class="mini"><div><dt>Charts</dt><dd>${c.tryout.charts}</dd></div><div><dt>Trades</dt><dd>${c.tryout.trades}</dd></div><div><dt>Avg trade</dt><dd>${pct(c.tryout.avgPct, 2)}</dd></div><div><dt>Profit factor</dt><dd>${num(c.tryout.pf, 2)}</dd></div><div><dt>Score</dt><dd>${num(c.tryout.fitness, 1)}</dd></div></dl>`
      : `<dl class="mini"><div><dt>Last 21 days</dt><dd>${pct(c.tryout.resultPct ?? 0, 2)}</dd></div><div><dt>Trades</dt><dd>${c.tryout.trades}</dd></div><div><dt>Worst drop</dt><dd>${num(c.tryout.worstDropPct ?? 0, 1)}%</dd></div><div><dt>Stopped</dt><dd>${c.tryout.stops ? `${c.tryout.stops}×` : "no"}</dd></div><div><dt>Score</dt><dd>${num(c.tryout.fitness, 1)}</dd></div></dl>`;
    const action = c => { const h = hiredBy[c.id];
      if (h) return h.firedAt ? `<p class="small">Hired on ${esc(bar(h.hiredAt))}, stopped on ${esc(bar(h.firedAt))}.</p>` : `<p><span class="tag in">Hired</span> <a href="#profile/${esc(h.id)}">See ${esc(c.name)}'s profile</a></p>`;
      if (g.ordered.includes(c.id)) return `<p class="small">Joins at the next check (needs ${money(g.grant, 0)} from the hiring budget: ${money(g.bank.available, 0)} left). <button type="button" class="ghostbtn" data-hire="hire-guild-${esc(c.id)}" data-yes="0">Cancel</button></p>`;
      return `<button type="button" data-hire="hire-guild-${esc(c.id)}" data-yes="1" ${g.bank.available < g.grant || g.deskFull ? `disabled title="${g.deskFull ? `The desk is full: ${g.maxPlayers} players at most` : `This week's budget has ${money(g.bank.available, 0)} left; a hire needs ${money(g.grant, 0)}`}"` : ""}>Hire ${esc(c.name)}</button>`; };
    const card = c => `<article class="gd-card ${c.type}" id="cand-${esc(c.id)}"><div class="gd-face">${face(`guild-${c.id}`, 1, { label: c.name })}</div><div class="gd-body">
      <p class="gd-type">${c.scout ? `Scouted from ${esc(c.scout.platform)}` : c.type === "strategist" ? "Strategist" : "Bot builder"} · generation ${c.gen}${c.parents?.length ? ` · child of ${esc(c.parents.join(" and "))} · step ${c.line} of its line` : c.invented?.length ? " · inventor, a new line" : c.parent ? ` · learned from ${esc(c.parent)}` : ""}</p><h3>${esc(c.name)}</h3><p class="small">${esc(c.text)}</p>${c.invented?.length ? `<p class="small"><strong>Invented:</strong> ${c.invented.map(id => esc(GN(id))).join(", ")}</p>` : ""}${c.scout ? `<p class="small"><strong>Why it was picked (week of ${esc(c.scout.week)}):</strong> ${esc(c.scout.why)}${c.scout.url ? ` <a href="${esc(c.scout.url)}" target="_blank" rel="noopener">source</a>` : ""}</p>` : ""}${stats(c)}
      ${c.tryout.playbook?.length ? `<p class="small">Would trade: ${c.tryout.playbook.slice(0, 4).map(p => `${esc(p.key.replace("@", " "))} (${esc(p.name)})`).join(", ")}${c.tryout.playbook.length > 4 ? "…" : ""}</p>` : ""}${action(c)}</div></article>`;
    const hist = G.history;
    return `<div class="game"><section class="hall short">${scene()}<div class="hall-in"><div class="season"><p class="era">Generation ${G.gen} · trained ${esc(bar(G.at))}</p><h1>The Players Guild</h1>
      <p class="goal-line">New traders for the company, trained every Monday from the theories the desk is testing. Each generation keeps the best candidates, learns from them and tries something new, so the candidates get better as we learn.</p></div></div></section>
      <div class="panel hire-status ${g.deskFull || g.bank.available < g.grant ? "blocked" : "open"}"><p style="margin:0"><strong>${g.deskFull ? "The desk is full." : g.bank.available < g.grant ? "This week's hiring budget is spent." : "You can hire."}</strong> ${g.players ?? "?"} of ${g.maxPlayers ?? 20} players working · hiring budget: ${money(g.bank.available, 0)} left this week, a hire costs ${money(g.grant, 0)}${g.bank.available < g.grant ? ". A new budget comes on Monday" : ""}.</p></div>
      ${hist.length > 1 ? `<div class="panel"><p style="margin:0">Best strategist score by generation: ${hist.map(h => `<strong>${h.gen}</strong> ${num(h.best, 1)} <span class="small">(${esc(h.bestName)})</span>`).join(" → ")}</p></div>` : ""}
      ${(g.fired ?? []).length ? `<h2>Fired with a good record <span class="small">players that delivered a profit to the bank before they were fired; rehiring gives them a new ${money(g.grant, 0)} loan, their genes and their DNA</span></h2><div class="gd-grid">${g.fired.map(f => `<article class="gd-card strategist"><div class="gd-face">${face(f.slot, 1, { label: f.name })}</div><div class="gd-body">
        <p class="gd-type">Fired ${esc(bar(f.firedAt))}${f.side ? ` · ${esc(f.side)} · ${esc(f.world)}` : ""}</p><h3>${esc(f.name)}</h3>
        <dl class="mini"><div><dt>Last profit</dt><dd class="${f.lastPnl >= 0 ? "gain" : "loss"}">${money(f.lastPnl, 2)}</dd></div><div><dt>Delivered to the bank</dt><dd>${money(f.delivered || f.returned, 0)}</dd></div><div><dt>Badges</dt><dd>${f.badges}</dd></div><div><dt>Trades</dt><dd>${f.trades}</dd></div></dl>
        <p class="small"><strong>Why it was fired:</strong> ${esc(f.why || "no reason was kept")}</p>
        ${f.ordered ? `<p class="small">Comes back at the next check (needs ${money(g.grant, 0)} from the hiring budget: ${money(g.bank.available, 0)} left). <button type="button" class="ghostbtn" data-hire="${esc(f.key)}" data-yes="0">Cancel</button></p>`
          : `<button type="button" data-hire="${esc(f.key)}" data-yes="1" ${g.bank.available < g.grant || g.deskFull ? `disabled title="${g.deskFull ? `The desk is full: ${g.maxPlayers} players at most` : `This week's budget has ${money(g.bank.available, 0)} left; a rehire needs ${money(g.grant, 0)}`}"` : ""}>Rehire ${esc(f.name)}</button>`}</div></article>`).join("")}</div>` : ""}
      ${familyTree(g.tree ?? [])}
      <h2>Strategists <span class="small">our strategy library, with genes for side, strategy family, the ADX filter and chart speed</span></h2><div class="gd-grid">${G.candidates.filter(c => c.type === "strategist").map(card).join("")}</div>
      <h2>Bot builders <span class="small">Pionex-style bots, and each week's best online bots found by the scouting, run on our engines with our costs</span></h2><div class="gd-grid">${G.candidates.filter(c => c.type === "builder").map(card).join("")}</div>
      <p class="small">Hiring is paper, like everything here. A hired strategist gets its own seat and a ${money(g.grant, 0)} loan, picks its charts from its genes every week and plays under all the rules (stars, strikes, stopping); it has no recruit after it is stopped. A hired bot builder plays the same way, with our strategies of its kind. The accountant has ${money(g.bank.available, 0)} left to hire with this week. A strategist's score is its playbook's result on the newer data the short lists test on (trades × average trade, weighted by profit factor); a bot builder's is its replay of the last 21 days, less half its worst drop.</p></div>`;
  },
  async players() {
    await loadBots(); const c = await api("/api/competition");
    if (!c) return `<div class="game"><h1>Players</h1><p class="empty">The players appear after the bots' first check.</p></div>`;
    // Owner review 2026-12-01: "In All players we should see only the participants with money from the accountant, not the
    // devils and the angels". Each card opens the player's one page: its profile.
    const kindOf = b => b.good ? "The Good" : b.evilHire?.fan ? "From Chart Fanatics" : b.evilHire?.guest ? "Guest on trial" : b.evilHire ? "Hired evil twin" : b.kin === "devil" ? "Hired devil" : b.kin === "angel" ? "Hired angel" : b.id.startsWith("guild-") ? "Guild trader" : "Participant";
    // Stopped players leave the lists (owner, 2026-12-11: "people like Valeria that were stopped still appear"); their
    // records stay on the Accountant and Bank screens and in the Guild's list of players worth rehiring.
    const cards = [...c.bots].filter(b => !b.stopped).sort((x, y) => y.equity - x.equity).map(b => `<button type="button" class="pl-card k-${kindOf(b).split(" ")[0].toLowerCase()}" data-goprofile="${esc(b.id)}">${faceOf(b, { label: b.name })}<span class="pl-kind">${esc(kindOf(b))} · ${esc(b.tierName)}</span><span class="pl-name">${esc(b.name)}</span><span class="pl-num">${money(b.equity, 0)} · ${pct(b.totalReturnPct, 1)}</span><span class="pl-sub small">${b.debt > 0.005 ? `owes ${money(b.debt, 0)}` : "its own money"} · ${b.weekTrades} trades this week${b.xp ? ` · level ${b.xp.level}` : ""}</span></button>`).join("");
    return `<div class="game"><div class="head"><div><h1>Players</h1><p class="sub">Everyone trading with money from the accountant. Choose one to open its page: its stars, thoughts, genes, trades, charts, books and every button for it and its twins.</p></div></div>
      <div class="pl-grid">${cards}</div>
      ${(c.fired ?? []).length ? `<details class="detail"><summary>Players who left the desk (${c.fired.length})</summary><ul class="small">${c.fired.map(f => `<li><strong>${esc(f.name)}</strong> ${esc(bar(f.hiredAt))} to ${esc(bar(f.firedAt))}: ${pct(f.returnPct, 1)}, ${f.trades} trades${f.why ? `. ${esc(f.why)}` : ""}</li>`).join("")}</ul></details>` : ""}</div>`;
  },
  async twins(onlyId) {
    await loadBots(); const [t, c] = await Promise.all([api("/api/twins"), api("/api/competition")]);
    if (onlyId && !t) return "";
    if (!t || !t.bots.length) return `<div class="game"><h1>The twins</h1><p class="empty">The twins appear after the bots' first check.</p></div>`;
    const cb = id => c?.bots.find(b => b.id === id);
    const drops = (curve, start = 250) => { let peak = start; return curve.map(p => { peak = Math.max(peak, p.equity); return (p.equity / peak - 1) * 100; }); };
    const col = (title, sub, img, r, cls = "") => `<div class="tw ${cls}"><div class="tw-face">${img}</div><h4>${title}</h4><p class="small">${sub}</p>
      ${r ? `<dl class="mini"><div><dt>Result</dt><dd>${pct(r.resultPct, 2)}</dd></div><div><dt>Account</dt><dd>${money(r.equity, 2)}</dd></div><div><dt>Trades</dt><dd>${r.trades}${r.wins != null && r.trades ? ` <span class="small">(${Math.round(r.wins / r.trades * 100)}% won)</span>` : ""}</dd></div><div><dt>Worst drop</dt><dd>${num(r.worstDropPct ?? 0, 1)}%</dd></div><div><dt>Badges</dt><dd>${r.badges ?? 0}</dd></div><div><dt>Stopped</dt><dd>${r.stops ? `<span class="loss">${r.stops}×</span>` : "no"}</dd></div>${r.positionUsd != null ? `<div style="grid-column:1/-1"><dt>Open now</dt><dd>${openLine(r)}</dd></div>` : ""}</dl>` : `<p class="empty">Not started yet.</p>`}</div>`;
    const curves = x => { const lines = [["participant", x.name, botColor(x.id), false], ["random", "Random twin", "#9AA5B1", true], ["evil", x.evil?.name ?? (x.evil?.lessons ? "Angel twin" : "Evil twin"), x.evil?.lessons ? "#F2C94C" : "#E5484D", false]].filter(([k]) => x[k]?.curve?.length);
      const t0 = Date.parse((x.participant.curve[0]?.d ?? x.evil?.since ?? "").slice(0, 16) + ":00Z"); if (!lines.length || !Number.isFinite(t0)) return "";
      const t1 = Date.now(); const stepMs = Math.max(3600_000, Math.ceil((t1 - t0) / 300 / 3600_000) * 3600_000); const xs = []; for (let u = t0; u <= t1; u += stepMs) xs.push(u);
      if (xs.length < 2) return "";
      const ser = lines.map(([k, n, colr, dash]) => { const pts = x[k].curve.map(p => [Date.parse(p.d.slice(0, 16) + (p.d.length === 10 ? "T00:00" : "") + ":00Z"), p.equity]).sort((a, b) => a[0] - b[0]); let j = 0, last = 250;
        return { name: n, short: `${k === "participant" ? n : k === "random" ? "Random" : (x.evil?.name ?? (x.evil?.lessons ? "Angel" : "Evil"))} ${money(x[k].equity, 0)}`, color: colr, dash, values: xs.map(u => { while (j < pts.length && pts[j][0] <= u) last = pts[j++][1]; return last; }) }; });
      return `<div class="panel">${lineChart(ser, xs.map(u => new Date(u).toISOString().slice(0, 16)), v => money(v, 0), { ref: { value: 250, label: "the 250 grant" }, minSpan: 20 })}<p class="small" style="margin:6px 0 0">Account value since ${esc(x.name)} was hired (a devil or angel from its birth). A star at 500 sends an account back to 250; at 125 it would be stopped.</p></div>`; };
    const fuseBar = (id, evilN, angelN, ordered) => `<div class="hirebar fuse">${ordered ? `<span><strong>Joining their forces at this check.</strong></span> <button type="button" class="ghostbtn" data-act="fuse-${esc(id)}" data-yes="0">Cancel</button>`
      : `<span class="small">If both do well, join ${esc(evilN)} and ${esc(angelN)} into one unique Good: ${esc(evilN)}'s account and loan, the angel's improvements and both their genes, under all the rules. ${esc(angelN)} stops being a separate twin.</span> <button type="button" class="goldbtn" data-act="fuse-${esc(id)}" data-yes="1" data-confirm="Join ${esc(evilN)} and ${esc(angelN)} into one Good? This cannot be undone.">Join their forces</button>`}</div>`;
    const goodDuel = g => { const r = g.random; const better = g.resultPct - r.resultPct; const gb = cb(g.id);
      return `<section class="twinduel good"><header><h2>${esc(g.name)} <span class="small">against its random twin</span></h2><p class="verdict ${better > 0.5 ? "gain" : better < -0.5 ? "loss" : ""}">${better > 0.5 ? `Ahead of luck by ${num(better, 1)} points` : better < -0.5 ? `Luck is ahead by ${num(-better, 1)} points` : "Level with luck"}</p></header>
      <div class="tw-row two">${col(esc(g.name), `${esc(g.from)} + ${esc(g.angel)}, joined ${esc(bar(g.at))}`, gb ? faceOf(gb, { label: g.name }) : "", { equity: g.equity, resultPct: g.resultPct, trades: gb?.trades ?? 0, wins: 0, badges: gb?.badges ?? 0, stops: 0, worstDropPct: 0, curve: g.curve }, "angel")}
        ${col("Random twin", `Random entries on ${esc(g.sym)}, same money and rules`, `<div class="ghost">${gb ? faceOf(gb, { label: "random twin" }) : ""}<span class="dice" aria-hidden="true">⚄</span></div>`, { ...r, badges: 0, stops: 0, worstDropPct: 0 })}</div></section>`; };
    const angelDuel = h => { const e = h.evil, a = h.angel; const better = a.resultPct - e.resultPct; const of = h.of;
      const asCurve = { name: h.name, id: h.id, evil: { since: h.since }, participant: { ...e }, random: null };
      return `<section class="twinduel angel">
      <header><h2>${esc(h.name)} <span class="small">against ${esc(h.angelName)}</span></h2><p class="verdict ${better > 0.5 ? "gain" : better < -0.5 ? "loss" : ""}">${better > 0.5 ? `${esc(h.angelName)} is better by ${num(better, 1)} points` : better < -0.5 ? `${esc(h.name)} is still better by ${num(-better, 1)} points` : "Level"}</p></header>
      <div class="tw-row two">
        ${col(esc(h.name), `${esc(EVIL_LABEL[h.kind] ?? h.kind)} on ${esc(h.sym)} · a player since ${esc(bar(h.hiredAt))}`, face(of, 1, { evil: true, hired: true, label: h.name }), e, "evil")}
        ${col(esc(h.angelName), `${esc(a.name)} on ${esc(h.sym)}`, face(of, 1, { angel: true, label: h.angelName }), a, "angel")}
      </div>
      <p class="small">${esc(a.plain)} Paper only, the same 250, rules and costs; replayed since ${esc(bar(h.since))}.</p>
      ${fuseBar(h.id, h.name, h.angelName, cb(h.id)?.orders?.fuse)}
      ${a.lessons?.length ? `<div class="speech"><p class="angelsay"><strong>${esc(h.angelName)}:</strong> ${esc(a.lessons[0].text)}</p></div>` : ""}
      ${curves({ ...asCurve, id: h.id, participant: { ...e, curve: e.curve }, evil: { ...a, since: h.since } })}
      ${a.notes?.length ? `<details class="detail"><summary>${esc(h.angelName)}'s diary</summary><ul class="small">${a.notes.slice(0, 15).map(n => `<li>${esc(bar(n.d))}: ${esc(n.msg)}</li>`).join("")}</ul></details>` : ""}
    </section>`; };
    const GN = id => c?.geneTree?.genes.find(g => g.id === id)?.name ?? id;
    const geneChips = ids => ids.length ? `<p class="genechips">${ids.map(id => `<span class="gchip">${esc(GN(id))}</span>`).join("")}</p>` : `<p class="small">No genes yet.</p>`;
    const duel = x => { const b = cb(x.id); const k = x.kin; const rec = x.recruit ?? 1; const isAngel = k?.kind === "angel";
      const better = k ? x.participant.resultPct - k.resultPct : 0; const mine = c?.genes?.[x.id]?.picks?.map(p => p.id) ?? [];
      const added = k ? k.genes.filter(id => !mine.includes(id)) : [], dropped = k ? mine.filter(id => !k.genes.includes(id)) : [];
      return `<section class="twinduel">
      <header><h2>${esc(x.name)} <span class="small">against the twins</span></h2>${k ? `<p class="verdict ${better > 0.5 ? "gain" : better < -0.5 ? "loss" : ""}">${better > 0.5 ? `${esc(x.name)} leads ${esc(k.name)} by ${num(better, 1)} points` : better < -0.5 ? `${esc(k.name)} leads ${esc(x.name)} by ${num(-better, 1)} points` : `Level with ${esc(k.name)}`}</p>` : ""}</header>
      <div class="tw-row">
        ${col(esc(x.name), esc(b ? `${b.tierName} · ${ROLE(b)}` : ""), face(x.id, rec, { label: x.name }), x.participant, "me")}
        ${col("Random twin", "Same charts and rules, enters at random", `<div class="ghost">${face(x.id, rec, { label: "random twin" })}<span class="dice" aria-hidden="true">⚄</span></div>`, x.random ? { ...x.random, badges: 0, stops: 0 } : null)}
        ${k ? col(`${esc(k.name)} <span class="small">${isAngel ? "angel" : "devil"}, generation ${k.gen}</span>`, esc(k.why), face(x.id, rec, { [isAngel ? "angel" : "evil"]: true, label: k.name }), k, isAngel ? "angel" : "evil") : col("Devil", "Born at the next check", face(x.id, rec, { evil: true, label: "devil" }), null, "evil")}
      </div>
      ${k ? `<div class="genes-cmp"><div><h4>${esc(x.name)}'s genes <a class="small" href="#evolution/${esc(x.id)}">tree</a></h4>${geneChips(mine)}</div><div><h4>${esc(k.name)}'s genes</h4>${geneChips(k.genes)}<p class="small">${added.length ? `Has ${added.map(GN).map(esc).join(", ")}` : ""}${added.length && dropped.length ? "; " : ""}${dropped.length ? `lacks ${dropped.map(GN).map(esc).join(", ")}` : ""}${!added.length && !dropped.length ? `The same genes as ${esc(x.name)}` : ""}.</p></div></div>
      <p class="small">${esc(k.plain)} Paper only, 250 to start, the same rules (24/7, at most 3x).</p>
      <div class="hirebar">${k.hire.ordered ? `<span>Hiring at the next check (needs ${money(k.hire.grant, 0)} from the hiring budget: ${money(k.hire.bank, 0)} left).</span> <button type="button" class="ghostbtn" data-hire="${esc(k.hire.key)}" data-yes="0">Cancel</button>`
        : `<span class="small">Hire ${esc(k.name)} as a player: it keeps its account and its genes, on a ${money(k.hire.grant, 0)} loan from the hiring budget (${money(k.hire.bank, 0)} left this week), under all the rules. ${isAngel ? `${esc(x.name)} then gets a new devil.` : `${esc(x.name)} then gets an angel grown from its genes.`}</span> <button type="button" data-hire="${esc(k.hire.key)}" data-yes="1" ${k.hire.bank < k.hire.grant || k.hire.full ? `disabled title="${k.hire.full ? "The desk is full: 20 players at most" : `The bank has ${money(k.hire.bank, 0)}; a hire needs ${money(k.hire.grant, 0)}`}"` : ""}>Hire ${esc(k.name)}</button>`}</div>
      ${isAngel && k.from && cb(k.from) ? fuseBar(k.from, cb(k.from).name, k.name, k.fuseOrdered) : ""}
      <div class="speech"><p><strong>${esc(x.name)}:</strong> ${esc(b?.thought ?? "")}</p><p class="${isAngel ? "angelsay" : "evilsay"}"><strong>${esc(k.name)}:</strong> ${esc(b?.evil?.taunt ?? "")}</p></div>
      ${k.lessons?.length ? `<div class="speech"><p class="angelsay"><strong>${esc(k.name)}'s lesson:</strong> ${esc(k.lessons[0].text)}</p></div>` : ""}` : ""}
      ${curves({ ...x, evil: k ? { ...k, lessons: isAngel ? [1] : null } : null })}
      ${(x.past ?? []).length ? `<details class="detail"><summary>Earlier devils and angels (${x.past.length})</summary><ul class="small">${x.past.map(p => `<li><strong>${esc(p.name)}</strong> ${p.how === "hired" ? `was hired on ${esc(bar(p.ended))}${p.id ? ` (<a href="#profile/${esc(p.id)}">profile</a>)` : ""}` : `was liquidated on ${esc(bar(p.ended))}`}: ${pct(p.resultPct, 1)}, ${p.trades} trades. Genes: ${p.genes.map(GN).map(esc).join(", ") || "none"}.</li>`).join("")}</ul></details>` : ""}
    </section>`; };
    // A guest: is its signal better than the same baskets opened at random, and does the trend filter help?
    const guestDuel = g => { const r = g.random, n = g.noFilter; const better = g.resultPct - r.resultPct; const gb = cb(g.id); const early = (g.trades ?? 0) + r.trades < 40;
      return `<section class="twinduel"><header><h2>${esc(g.name)} <span class="small">against the same baskets at random</span></h2><p class="verdict ${better > 0.5 ? "gain" : better < -0.5 ? "loss" : ""}">${better > 0.5 ? `Ahead of luck by ${num(better, 1)} points` : better < -0.5 ? `Luck is ahead by ${num(-better, 1)} points` : "Level with luck"}${early ? " (too early to judge)" : ""}</p></header>
      <div class="tw-row">${col(esc(g.name), `Averages cross while ${esc(g.sym)} trends`, gb ? faceOf(gb, { label: g.name }) : "", { equity: g.equity, resultPct: g.resultPct, trades: g.trades ?? 0, wins: g.wins ?? null, badges: gb?.badges ?? 0, stops: 0, worstDropPct: Math.min(0, ...drops(g.curve)) })}
        ${col("Random twin", "The same baskets, opened at random hours", `<div class="ghost">${gb ? faceOf(gb, { label: "random twin" }) : ""}<span class="dice" aria-hidden="true">⚄</span></div>`, r)}
        ${col("Without the filter", "Every cross, trending or not", `<div class="ghost">${gb ? faceOf(gb, { label: "without the filter" }) : ""}</div>`, n)}</div></section>`; };
    // A player from the Chart Fanatics guild against its random twin.
    const fanDuel = g => { const r = g.random, gb = cb(g.id), better = g.resultPct - r.resultPct, n = v => `${v} trade${v === 1 ? "" : "s"}`; const mine = g.trades, early = mine < 30;
      return `<section class="twinduel"><header><h2>${esc(g.name)} <span class="small">against its random twin</span></h2><p class="verdict ${better > 0.5 ? "gain" : better < -0.5 ? "loss" : ""}">${better > 0.5 ? `Ahead of luck by ${num(better, 1)} points` : better < -0.5 ? `Luck is ahead by ${num(-better, 1)} points` : "Level with luck"}${early ? ` (too early to judge: ${n(mine)})` : ""}</p></header>
      <div class="tw-row">${col(esc(g.name), g.n ? "The rules of its video" : "The rules it chose from the guild", gb ? faceOf(gb, { label: g.name }) : "", { equity: g.equity, resultPct: g.resultPct, trades: mine, wins: g.wins, badges: gb?.badges ?? 0, stops: 0, worstDropPct: Math.min(0, ...drops(g.curve, g.start)) })}
        ${col("Random twin", "The same charts, hours and stops, but it enters at random", `<div class="ghost">${gb ? faceOf(gb, { label: "random twin" }) : ""}<span class="dice" aria-hidden="true">⚄</span></div>`, { ...r, badges: 0, stops: 0, worstDropPct: Math.min(0, ...drops(r.curve, g.start)) })}</div></section>`; };
    if (onlyId && (t.fans ?? []).some(g => g.id === onlyId)) return `<section class="pf-sec" id="pf-twins"><h2>Skill or luck?</h2><p class="small">The same markets, money, costs and sizes for both. Only the moment they enter is different.</p>${t.fans.filter(g => g.id === onlyId).map(fanDuel).join("")}</section>`;
    if (onlyId && (t.guests ?? []).some(g => g.id === onlyId)) return `<section class="pf-sec" id="pf-twins"><h2>Skill or luck?</h2><p class="small">The same market, money, costs and basket rules for all three. Only the moment they open is different.</p>${t.guests.filter(g => g.id === onlyId).map(guestDuel).join("")}</section>`;
    if (onlyId) { const parts = [...t.bots.filter(x => x.id === onlyId).map(duel), ...(t.goods ?? []).filter(g => g.id === onlyId).map(goodDuel), ...(t.hires ?? []).filter(h => h.id === onlyId).map(angelDuel)];
      return parts.length ? `<section class="pf-sec" id="pf-twins"><h2>Twins, devil and angel</h2><p class="small">The random twin trades the same charts at random (skill or luck?). The devil is grown from these genes with a few changes; hire one that does well and an angel grows from it. Their job is to find better strategies and genes.</p>${parts.join("")}</section>` : ""; }
    return `<div class="game"><section class="hall short">${scene()}<div class="hall-in"><div class="season"><p class="era">Our traders and their evolutions</p><h1>The Twins</h1>
      <p class="goal-line">Each participant has a <strong>random twin</strong> (same charts, random entries: is it skill or luck?) and an evolution of itself: a <strong>devil</strong>, grown from its genes with a few changes. A devil that is liquidated is replaced by a new one with new changes. Hire a devil that does well, and the participant gets an <strong>angel</strong> that starts from those genes and tests better ones every Monday.</p></div></div></section>
      ${t.bots.map(duel).join("")}
      ${(t.goods ?? []).length ? `<h2>The Goods</h2><p class="small">A hired evil twin and its angel who joined their forces: one unique player with the angel's improved engine on the evil twin's account. Its only twin is a random one, to check luck.</p>${t.goods.map(goodDuel).join("")}` : ""}
      ${(t.hires ?? []).length ? `<h2>The hired evil twins and their angels</h2><p class="small">Every hired evil twin has an angel twin: it copies the evil twin's bot on the same market and tries to do it better (trend filters, a stop, fewer risky additions), and every week it tests a few settings on the last 14 days and keeps the best. They also duel each other every week.</p>${t.hires.map(angelDuel).join("")}` : ""}
      <p class="small">Devils and angels are paper only and never send an order.</p></div>`;
  },
  async competition() {
    await loadBots(); const [c, open] = await Promise.all([api("/api/competition"), api("/api/positions")]); CHECKING = c?.checkingSince ?? null;
    if (!c) return `<h1>Competition</h1><p class="empty">The scoreboard appears after the bots' first check.</p>`;
    const by = Object.fromEntries(c.bots.map(b => [b.id, b])); const monthName = m => new Date(m + "-15T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    const cur = c.months.find(m => m.month === c.month); const lead = cur?.standings[0]; const R = c.rules;
    const name = id => `<span class="who"><i class="swatch" style="background:${botColor(id)}"></i>${esc(by[id]?.name ?? id)}</span>`;
    const cards = c.bots.filter(b => !b.stopped).map(b => `<article class="card bot-card click" data-gobot="${esc(b.id)}" tabindex="0" style="border-top:5px solid ${botColor(b.id)}">
      <header><strong class="botname">${esc(b.name)}</strong> ${tierTag(b.tier, b.tierName)}${lead?.id === b.id && (lead.trades || lead.badges) ? ` <span class="tag in">leads ${esc(monthName(c.month).split(" ")[0])}</span>` : ""}${b.stopped ? ` <span class="tag hungry">stopped</span>` : b.strikes ? ` <span class="tag hungry" title="Quiet weeks in a row">${b.strikes} strike${b.strikes === 1 ? "" : "s"}</span>` : ""}${b.hungry ? ` <span class="tag hungry" title="Last this month and behind: may trade a few more charts until it catches up.">hungry</span>` : ""}<br><span class="small">${esc(ROLE(b))}${b.recruit > 1 ? ` · ${ord(b.recruit)} in this seat` : ""}</span></header>
      <div class="badgeline">${badgeRow(b.badges, 20)}</div>
      <p class="small" style="margin:0 0 6px">${esc(streakText(b.badges, b.toNext, R.tiers, R.tierNames, b.tier))}</p>
      <p class="acct"><span class="px">${money(b.equity, 2)}</span> <span class="small">${b.ownMoney ? "its own money" : `owes the accountant ${money(b.debt, 0)}`}</span></p>
      ${progressBar(b.equity, b.grant, b.ownMoney ? b.level : null, b.bustLine)}
      <dl class="mini"><div><dt>Delivered</dt><dd>${money(b.delivered ?? 0, 0)}</dd></div><div><dt>Owes</dt><dd>${b.debt > 0 ? money(b.debt, 0) : `<span class="gain">0</span>`}</dd></div><div><dt>Month</dt><dd>${pct(b.month?.returnPct ?? 0, 1)}</dd></div><div><dt>Open</dt><dd>${b.positions}</dd></div></dl>
      <p class="small" style="margin:8px 0 0">${b.twin ? `${twinLine(b.totalReturnPct, b.twin)} <span class="small">(twin ${pct(b.twin.returnPct, 1)})</span><br>` : ""}${b.playbook.length ? chartsText(b.playbook) : "No chart chosen this week"}</p></article>`).join("");
    const table = st => `<table><thead><tr><th class="num">#</th><th>Bot</th><th class="num">Stars</th><th class="num">Trading result</th><th class="num">Trades closed (won)</th><th class="num">Profit</th><th class="num">Saves</th></tr></thead><tbody>${st.map(r => `<tr class="click" data-gobot="${esc(r.id)}"><td class="num">${r.rank}</td><td>${name(r.id)}</td><td class="num">${r.badges}</td><td class="num">${pct(r.returnPct, 2)}</td><td class="num">${r.trades} <span class="small">(${r.wins})</span></td><td class="num">${signed(r.pnl, 2)}</td><td class="num">${r.saves}</td></tr>`).join("")}</tbody></table>`;
    const days = [...new Set(c.bots.flatMap(b => Object.keys(b.daily ?? {})))].sort();
    const series = c.bots.filter(b => Object.keys(b.daily ?? {}).length).map(b => { let last = 100; return { name: b.name, short: `${b.name} ${num(b.index, 1)}`, color: botColor(b.id), values: days.map(d => (last = b.daily[d] ?? last)) }; });
    const past = c.months.filter(m => m.finished);
    const feed = c.bots.flatMap(b => (b.events ?? []).map(ev => ({ ...ev, id: b.id }))).sort((x, y) => (x.d < y.d ? 1 : -1)).slice(0, 20);
    const found = c.experienced; const leadId = lead && (lead.trades || lead.badges) ? lead.id : null;
    // The office (pixel art) waits until the owner approves its design (owner, 2026-12-01: "lets figure out together ... before to run it").
    return `<div class="game">${OFFICE_ON ? officeHub(c) : ""}${allOpenTrades(open, by)}${dayPanel(c)}${corePanel(c)}${rewardPanel(c.reward)}
    ${awayBanner(c)}
    ${deskHeadlines(c)}
    <div class="head"><div><h2 style="margin-top:26px">How the game works</h2><p class="sub">The players compete for the title of Experienced trader. Each trades a ${money(c.startGrant)} loan from the accountant. Twice the grant earns a star: the accountant takes the profit (the loan first, the rest to the bank) and the bot starts again with its own $${num(c.startGrant, 0)}. From then on it trades bolder and earns a star every time its account grows by another $${num(c.startGrant, 0)}. Stars add up and are never lost; ${R.tiers[0]}, ${R.tiers[1]} and ${R.tiers[2]} stars make a ${esc(R.tierNames[1])}, a ${esc(R.tierNames[2])} and an ${esc(R.tierNames[3])}. Half the grant costs the bot its seat (no refill); a fired player with a good record can be rehired from the guild.${c.core ? ` Every player trades the desk's base system (below) and keeps a small lab for its own ideas on cheap ${R.entry ? R.entry.map(t => ({ "1h": "1-hour", "4h": "4-hour", "1d": "daily" })[t] ?? t).join(", ") : ""} charts.` : ""}</p></div></div>
    ${c.weekend ? `<div class="notice"><strong>Weekend pause.</strong> No trading from Friday 22:00 to Monday 00:00 (Madrid time). Everything was closed on Friday.</div>` : ""}
    <div class="panel goal"><strong>Experienced traders found: ${c.experienced} of 4.</strong> <span class="small">Recruits tried so far: ${c.recruitsTried}. The more recruits it takes, the more likely the winners are lucky rather than good: count this before trusting a title.</span></div>
    ${checksPanel(c)}
    ${duelsPanel(c, name)}
    <h2>${esc(monthName(c.month))} so far</h2>${cur ? table(cur.standings) : ""}
    <p class="small">The month goes to the most stars, ties to the best trading result. Trading result counts only what the bot made or lost by trading, never the accountant's money.</p>
    <h2>The ladder</h2><table><thead><tr><th class="num">#</th><th>Bot</th><th>Tier</th><th class="num">Stars</th><th class="num">To next title</th><th></th><th class="num">Delivered</th><th class="num">Owes</th><th class="num">Strikes</th><th class="num">Trading result</th><th class="num" title="The bot's trading result minus its random twin's: same charts and rules, random entries. Below 0 means chance did as well.">Against chance</th></tr></thead><tbody>${c.ladder.map(r => { const b = by[r.id]; return `<tr class="click" data-gobot="${esc(r.id)}"><td class="num">${r.rank}</td><td>${name(r.id)}</td><td>${tierTag(b.tier, b.tierName)}</td><td class="num">${b.badges}</td><td class="num">${b.toNext ?? "–"}</td><td>${badgeRow(b.badges, 14)}</td><td class="num">${money(b.delivered ?? 0, 2)}</td><td class="num">${money(b.debt, 2)}</td><td class="num">${b.strikes}</td><td class="num">${pct(b.totalReturnPct, 2)}</td><td class="num">${b.twin ? pct(b.totalReturnPct - b.twin.returnPct, 2) : "–"}</td></tr>`; }).join("")}</tbody></table>
    <p class="small">Each bot has a random twin: it trades the same charts with the same sizes, stops, take-profits and weekend rule, but enters at random, as often as the bot's strategy did. A bot only shows skill if it stays clearly ahead of its twin over many trades.</p>
    <h2>Trading result since each bot was hired</h2>${series.length && days.length > 1 ? `<div class="panel">${lineChart(series, days, v => num(v, 1))}<p class="small" style="margin:6px 0 0">100 is where each bot started. 110 means 10% made by trading, whatever the accountant did.</p></div>` : `<p class="empty">The lines appear after the bots' second day.</p>`}
    ${past.length ? `<h2>Past months</h2>${past.map(m => `<details class="detail"><summary><strong>${esc(monthName(m.month))}</strong>: won by ${esc(by[m.standings[0].id]?.name ?? m.standings[0].id)}${m.fired.length ? ` · fired: ${m.fired.map(esc).join(", ")}` : ""}</summary>${table(m.standings)}</details>`).join("")}` : ""}
    <h2>Replaced</h2>${c.fired.length ? `<table><thead><tr><th>Bot</th><th>Seat</th><th>Hired</th><th>Fired</th><th>Tier reached</th><th class="num">Stars</th><th class="num">Trades</th><th class="num">Trading result</th><th class="num">Paid back</th><th class="num">Loan lost</th></tr></thead><tbody>${c.fired.map(f => `<tr><td><strong>${esc(f.name)}</strong></td><td>${esc(ROLE(BOTS.find(x => x.id === f.slot) ?? { view: "market", side: "long" }))}</td><td>${esc(bar(f.hiredAt))}</td><td>${esc(bar(f.firedAt))}</td><td>${esc(f.tier)}</td><td class="num">${f.badges}</td><td class="num">${f.trades}</td><td class="num">${pct(f.returnPct, 2)}</td><td class="num">${money(f.repaid, 2)}</td><td class="num">${money(f.debtLeft, 2)}</td></tr>`).join("")}</tbody></table><p class="small">A fired bot never trades again. What was left in its account went back to the accountant against its loan. Its recruit must try other charts or strategies than the ones it used.</p>` : `<p class="empty">Nobody has been replaced yet.</p>`}
    ${c.books ? `<h2>The accountant's books</h2><dl class="stats">${stat("In the bank", money(c.books.bank ?? c.books.available, 2))}${stat("Hiring budget left", `<span class="${c.books.available >= c.startGrant ? "gain" : "loss"}">${money(c.books.available, 2)}</span>`)}${stat("Lent to players now", money(c.books.owed, 2))}${stat("Loans paid back", money(c.books.repaid, 2))}${stat("Lost on stopped players", money(c.books.lost, 2))}${stat("Profit of these books", signed(c.books.profit ?? 0, 2))}${stat("Loans check", Math.abs(c.books.difference) < 0.5 ? `<span class="gain">balanced</span>` : `<span class="loss">off by ${money(c.books.difference, 2)}</span>`)}</dl><p class="small">Every hire borrows ${money(c.startGrant)} from the accountant's weekly budget. What players pay back goes to the bank, and a prize is paid only out of profit. <a href="#bank">Every movement is on the Bank screen</a>.</p>` : ""}
    <h2>Locker room</h2>${c.locker?.length ? `<ul class="locker">${c.locker.map(m => `<li><span class="when small">${esc(bar(m.d))}</span> ${name(m.id)} <q>${esc(m.text)}</q></li>`).join("")}</ul>` : `<p class="empty">Quiet so far. The bots talk when something happens: a star, a save, a big trade, a duel.</p>`}
    <h2>The accountant's book</h2>${feed.length ? `<table class="compact"><tbody>${feed.map(ev => `<tr><td style="white-space:nowrap">${esc(bar(ev.d))}</td><td>${name(ev.id)}</td><td>${kindTag(ev.kind)}</td><td>${esc(ev.msg)}</td></tr>`).join("")}</tbody></table>` : `<p class="empty">Nothing yet. The first bot to reach ${money(c.startGrant * 2)} gets the first star.</p>`}
    <p class="small">Pretend money only. ${num(c.riskPct, 1)}% of the account at risk per trade; exposure stays under the leverage limit. A loan costs 1% interest a week, paid to the bank; ${R.maxStrikes ?? 3} quiet weeks in a row (fewer than ${R.minTradesPerWeek ?? 5} closed trades) and a bot is replaced. Real money waits until a bot has proven itself.</p></div>`;
  },
  async strategies(arg) {
    const [want, wantTf] = (arg ?? "").split("/").map(decodeURIComponent);
    const board = await api("/api/board"); if (!board) return `<h1>Strategies</h1><p class="empty">No data yet.</p>`;
    const pickSym = board.symbols.find(x => x.symbol === want); if (pickSym) VIEW = pickSym.class === "crypto" ? "crypto" : "market";
    await loadBots();
    const [today, ind, defs, ...mine] = await Promise.all([api(q("/api/today")), api(q("/api/indicators")), api("/api/strategies"), ...BOTS.filter(x => (x.view === "crypto" ? "crypto" : "market") === VIEW).map(x => api(`/api/bot?bot=${encodeURIComponent(x.id)}`))]);
    // Both bots of this world together: their short lists, open trades and orders.
    const got = mine.filter(Boolean); const bt = got.length ? { ...got[0], positions: got.flatMap(x => x.positions), pending: got.flatMap(x => x.pending), shortlist: { ...(got[0].shortlist ?? {}), chosen: got.flatMap(x => x.shortlist?.chosen ?? []), candidates: got.flatMap(x => x.shortlist?.candidates ?? []) } } : null;
    const head = `<div class="head"><div><h1>Strategies</h1><p class="sub">Information only: the bots choose and trade by themselves. A rule counts as good on a chart if it made at least 10 trades, won 1.2 times what it lost, and made money in both halves of the history, after costs.</p></div></div>${switcher()}`;
    const map = strategyMap(today, bt, board);
    const cards = strategyCards(today, bt, ind, defs);
    const detail = pickSym ? await chartDetail(pickSym, TFS.includes(wantTf) ? wantTf : pickSym.top?.tf ?? "1d", board, bt, defs) : `<p class="small" id="detail">Select a cell in the map to see that chart and every rule tested on it.</p>`;
    return `${head}<h2>Every symbol on every timeframe</h2>${map}<h2>The strategies</h2>${cards}${detail}`;
  },
  async feedback() {
    const f = await api("/api/feedback"); const done = f.checklist.filter(c => f.answers[c.id]).length;
    return `<h1>Test and feedback</h1><p class="sub">Things to try after this update. Mark each one and add a note when something is wrong or hard to understand. Claude reads this the next time you ask for changes. ${done} of ${f.checklist.length} answered.</p>
    <table><thead><tr><th>Screen</th><th style="min-width:300px">What to check</th><th>Your answer</th><th style="min-width:260px">Note</th></tr></thead><tbody>${f.checklist.map(c => { const a = f.answers[c.id]; return `<tr data-check="${esc(c.id)}"><td>${esc(c.screen)}</td><td><strong>${esc(c.title)}</strong><br><span class="small">${esc(c.how)}</span></td><td style="white-space:nowrap"><button type="button" class="ans ${a?.status === "ok" ? "on" : ""}" data-status="ok">Works</button> <button type="button" class="ans ${a?.status === "problem" ? "on bad" : ""}" data-status="problem">Problem</button>${a ? `<br><span class="small">saved ${esc(when(a.at))}</span>` : ""}</td><td><textarea rows="2" aria-label="Note for ${esc(c.title)}">${esc(a?.note ?? "")}</textarea></td></tr>`; }).join("")}</tbody></table>
    <h2>Anything else</h2><div class="panel"><textarea id="free" rows="4" aria-label="Free note" placeholder="What is confusing, what is missing, what you would change"></textarea><button id="sendnote" type="button">Save note</button></div>
    ${f.notes.length ? `<h2>Your saved notes</h2><table><tbody>${[...f.notes].reverse().map(n => `<tr><td style="white-space:nowrap">${esc(when(n.at))}</td><td>${esc(n.text)}</td></tr>`).join("")}</tbody></table>` : ""}`;
  },
};
const SEL = {};
// ---- the bot clock: a live clock and a light that says whether the bot is still checking
const MIN = 60000;
function agoText(ms) { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min ago`; }
function untilText(ms) { const s = Math.round(ms / 1000); return s <= 0 ? "now" : s < 60 ? `in ${s} s` : `in ${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`; }
/** green: checked in the last 17 minutes; amber: up to 35; red: longer (the app is closed, the PC asleep or the check failing). */
let CHECKING = null; // when this PC's check now running started
function botState(at) { const age = Date.now() - Date.parse(at); if (CHECKING && Date.now() - Date.parse(CHECKING) < 20 * MIN) return ["late", `Checking now (started ${clock(CHECKING)})`]; return !at ? ["down", "Not checked yet"] : age < 17 * MIN ? ["ok", "Working"] : age < 35 * MIN ? ["late", "Late: last check over 17 minutes ago"] : ["down", "Stopped: no check for over 35 minutes"]; }
function botClock(b) {
  const at = b.checked?.at; const h = b.hours; const [cls, word] = botState(at);
  const left = h?.notTraded?.length ? ` Not traded, because they cannot trade around the clock on Lighter (not listed, or too thin there): ${h.notTraded.map(esc).join(", ")}. They stay on Today to watch, and join by themselves once Lighter trades them properly.` : "";
  const hoursLine = !h ? "" : h.marketHoursOnly.length === 0 ? `<strong>Trades 24/7:</strong> all ${h.total} charts it trades run around the clock${VIEW === "market" ? " on Lighter's prices" : ""}.${left}` :
    `<strong>Trades 24/7</strong> on ${h.allDay} of ${h.total} charts. Still on market hours: ${h.marketHoursOnly.map(esc).join(", ")}.${left}`;
  return `<div class="panel botclock" data-bot-at="${esc(at ?? "")}">
    <div class="clockrow"><span class="dot ${cls}" data-bot-dot></span><strong data-bot-word>${esc(word)}</strong><span class="bigclock" data-clock>${new Date().toLocaleTimeString("en-GB")}</span></div>
    <p class="small" style="margin:6px 0 0">Last check ${at ? `${esc(clock(at))}${b.checked?.by ? ` by ${b.checked.by === "PC" ? "this PC" : esc(b.checked.by)}` : ""}, <span data-ago="${esc(at)}">${agoText(Date.now() - Date.parse(at))}</span>` : "not yet"} · next check <span data-until="${esc(b.nextCheck ?? "")}">${b.nextCheck ? untilText(Date.parse(b.nextCheck) - Date.now()) : "-"}</span> · prices updated ${b.pricesAt ? `<span data-ago="${esc(b.pricesAt)}">${agoText(Date.now() - Date.parse(b.pricesAt))}</span>` : "-"}</p>
    ${hoursLine ? `<p class="small" style="margin:6px 0 0">${hoursLine}</p>` : ""}
  </div>`;
}
setInterval(() => {
  for (const el of document.querySelectorAll("[data-clock]")) el.textContent = new Date().toLocaleTimeString("en-GB");
  for (const el of document.querySelectorAll("[data-ago]")) if (el.dataset.ago) el.textContent = agoText(Date.now() - Date.parse(el.dataset.ago));
  for (const el of document.querySelectorAll("[data-until]")) if (el.dataset.until) el.textContent = untilText(Date.parse(el.dataset.until) - Date.now());
  for (const card of document.querySelectorAll("[data-bot-at]")) { const [cls, word] = botState(card.dataset.botAt); const d = card.querySelector("[data-bot-dot]"); if (d) d.className = "dot " + cls; const w = card.querySelector("[data-bot-word]"); if (w) w.textContent = word; }
}, 1000);
function exitWords(e) {
  if (!e || e.mode !== "ladder") return "Each trade closes all at once: at its stop, its target, or when its strategy says.";
  const parts = e.tpR.map((r, i) => `TP${i + 1} sells ${num(e.fractions[i] * 100, 0)}% at ${num(r, 1)} times the risk`).join(", ");
  const rest = 1 - e.fractions.reduce((a, b) => a + b, 0);
  const sl = e.slR?.length ? ` Losses are cut in steps too: ${e.slR.map((r, i) => `SL${i + 1} closes ${num(e.slFractions[i] * 100, 0)}% at a loss of ${num(r, 2)} times the risk`).join(", ")}, and SL${e.slR.length + 1} closes the rest at the full stop.` : "";
  return `Profits are taken in steps: ${parts}. After TP1 the stop moves to the entry price, so the trade can no longer lose, and then rises ${num(e.trailAtr, 1)} ATR below the best close.${rest > 0.01 ? ` The last ${num(rest * 100, 0)}% has no fixed target and rides that rising stop.` : ""}${sl}`;
}
function shortlistPanel(b) {
  const sl = b.shortlist; const ch = sl.candidates.filter(c => c.chosen); const rest = sl.candidates.filter(c => !c.chosen && c.pickPass);
  return `<h2>Strategies this bot uses this week</h2>
  <div class="panel"><p class="small" style="margin-top:0">Picked ${esc(when(sl.pickedAt))} on the older ${num((1 - sl.testShare) * 100, 0)}% of every chart's history, then checked on the newest ${num(sl.testShare * 100, 0)}%, which the choice never saw. Competition bots trade them only on the charts they chose.</p>
  ${ch.length ? `<table class="compact"><thead><tr><th>Strategy</th><th class="num">Charts where it worked (older data)</th><th class="num">Trades in newer data</th><th class="num">Profit factor in newer data</th></tr></thead><tbody>${ch.map(c => `<tr><td><strong>${esc(c.name)}</strong></td><td class="num">${c.pickPass} of ${c.pickTested}</td><td class="num">${c.testTrades}</td><td class="num">${pf(c.testPF)}</td></tr>`).join("")}</tbody></table>` : `<p class="loss"><strong>No strategy made money in the newer data, so this bot trades nothing this week.</strong></p>`}
  ${rest.length ? `<details class="detail"><summary>Left out (${rest.length})</summary><table class="compact"><tbody>${rest.map(c => `<tr><td>${esc(c.name)}</td><td class="small">${esc(c.why)}</td></tr>`).join("")}</tbody></table></details>` : ""}</div>`;
}
async function lighterPanel() {
  const el = document.getElementById("lighter"); if (!el) return;
  const L = await api("/api/lighter"); const s = L?.snapshot; const r = L?.readiness ?? []; const ok = r.filter(x => x.ok);
  const acct = s?.account;
  el.innerHTML = `<h2>Lighter (read-only)</h2><div class="panel">
  <p style="margin-top:0">${s ? `Read ${esc(when(s.at))}${s.ok ? "" : `, <span class="loss">failed: ${esc(s.error)}</span>`}. ` : "Not read yet; it is read at each strategy check. "}The app only reads public Lighter data. It sends no orders.</p>
  ${L?.settings?.accountIndex == null ? `<p class="small">No Lighter account linked yet. When your 500 USDC sub-account exists, put its account index (a number, not a key) in <code>config/settings.json</code> under <code>lighter.accountIndex</code> and the balance and positions will show here.</p>` : acct ? `<p><strong>Account ${acct.index}:</strong> ${money(acct.totalValue ?? acct.collateral, 2)} in the account, ${money(acct.available, 2)} free. ${acct.positions.length} open positions.</p>${acct.positions.length ? `<table class="compact"><tbody>${acct.positions.map(p => `<tr><td class="sym">${esc(p.symbol)}</td><td>${esc(p.side)}</td><td class="num">${num(p.size, 4)}</td><td class="num">entry ${price(p.entry)}</td><td class="num">${signed(p.unrealizedPnl, 2)}</td><td class="small">liquidation ${price(p.liquidationPrice)}</td></tr>`).join("")}</tbody></table>` : ""}` : `<p class="loss">${esc(s?.accountError ?? "Account not read yet.")}</p>`}
  ${r.length ? `<p><strong>${ok.length} of ${r.length}</strong> symbols this bot trades can go live on Lighter with a ${money(L.settings.budgetUsd)} budget.</p><details class="detail"><summary>Symbol by symbol</summary><table class="compact"><tbody>${r.map(x => `<tr><td class="sym">${esc(x.symbol)}</td><td>${x.ok ? `<span class="gain">ready</span>` : `<span class="loss">no</span>`}</td><td class="num">${price(x.price)}</td><td class="small">${esc(x.why)}</td></tr>`).join("")}</tbody></table></details>` : ""}
  </div>`;
}

/* ---------- routing ---------- */
async function render() {
  // One place per player (owner review 2026-12-01): the old Trades-and-charts, Evolution and Twins pages live in the profile now.
  { const p0 = location.hash.slice(1).split("/"); const a0 = p0.slice(1).map(decodeURIComponent).join("/");
    if ((p0[0] === "bot" || p0[0] === "evolution") && a0) { location.replace(`#profile/${encodeURIComponent(a0)}`); return; }
    if (p0[0] === "bot" || p0[0] === "evolution" || p0[0] === "twins") { location.replace("#players"); return; } }
  const parts = location.hash.slice(1).split("/"); const name = screens[parts[0]] && !["today", "feedback"].includes(parts[0]) ? parts[0] : "competition"; /* Today and Test and feedback were removed from the menu (owner, 2026-11-24) */ const arg = parts.slice(1).map(decodeURIComponent).join("/") || null;
  document.querySelectorAll(".rail a").forEach(a => a.dataset.tab === (name === "profile" ? "players" : name) ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  const y = scrollY;
  let jumped = false;
  try { const html = await screens[name](arg); showScene(name); $screen.innerHTML = html.trimStart().startsWith('<div class="game') ? html : `<div class="game plain">${html}</div>`; if (name === "bot") lighterPanel().catch(() => undefined); if (name === "competition") drawOffice(); if (name === "strategies" && arg && JUMP) { document.getElementById("detail")?.scrollIntoView({ block: "start" }); jumped = true; } } catch (e) { showScene(""); $screen.innerHTML = `<h1>Something went wrong</h1><div class="notice"><strong>This screen could not load.</strong> ${esc(e.message)}. If it keeps happening, run restart.bat.</div>`; }
  JUMP = false; if (!jumped) scrollTo(0, y);
}
/** Set when a map cell or chip opens a chart, so the page scrolls down to it once (not on later refreshes). */
let JUMP = false;
addEventListener("hashchange", () => { scrollTo(0, 0); JUMP = location.hash.startsWith("#strategies/"); render(); });
$main.addEventListener("click", async e => {
  const t = e.target;
  if (t.closest("#showfail")) { e.preventDefault(); const f = document.getElementById("fails"); f.hidden = !f.hidden; return; }
  const gv = t.closest("a[data-goview]"); if (gv) { VIEW = gv.dataset.goview; return; }
  const pl = t.closest("[data-goplayer]"); if (pl) { location.hash = `#players/${pl.dataset.goplayer}`; return; }
  const allB = t.closest("button[data-closeall]"); if (allB) { const keys = JSON.parse(allB.dataset.closeall); if (!confirm(`Close all ${keys.length} open trades at the market price now?`)) return;
    allB.disabled = true; for (const key of keys) { try { const r = await api("/api/act", { method: "POST", body: JSON.stringify({ key, yes: true }) }); if (r?.error) { alert(r.error); break; } } catch (err) { alert(err.message); break; } }
    render(); setTimeout(render, 20000); return; }
  const actB = t.closest("button[data-act]"); if (actB) { const yes = actB.dataset.yes === "1"; if (yes && actB.dataset.confirm && !confirm(actB.dataset.confirm)) return;
    actB.disabled = true; try { const r = await api("/api/act", { method: "POST", body: JSON.stringify({ key: actB.dataset.act, yes }) }); if (r?.error) alert(r.error); } catch (err) { alert(err.message); } render(); if (yes) setTimeout(render, 90000); return; }
  const fireB = t.closest("button[data-fire]"); if (fireB) { const yes = fireB.dataset.yes === "1"; if (yes && !confirm(`Fire ${fireB.dataset.name}? At the next check its positions close, the accountant settles its loan, and the seat goes to a recruit (a guild trader leaves the desk).`)) return;
    fireB.disabled = true; try { await api("/api/fire", { method: "POST", body: JSON.stringify({ bot: fireB.dataset.fire, recruit: Number(fireB.dataset.recruit), yes }) }); } catch (err) { alert(err.message); } render(); return; }
  const ge = t.closest("[data-goevo]"); if (ge) { location.hash = `#evolution/${ge.dataset.goevo}`; return; }
  const gn = t.closest("button[data-gene]"); if (gn) { gn.disabled = true; const bot = location.hash.split("/")[1] ? decodeURIComponent(location.hash.split("/")[1]) : document.querySelector(".ev-pick.on")?.dataset.goevo; try { await api("/api/gene", { method: "POST", body: JSON.stringify({ bot: bot ?? document.querySelector(".ev-pick.on")?.dataset.goevo, gene: gn.dataset.gene, yes: gn.dataset.yes === "1" }) }); } catch (err) { alert(err.message); } render(); return; }
  const sn = t.closest("button[data-seen]"); if (sn) { markSeen(sn.dataset.seen); sn.closest(".away")?.remove(); return; }
  const jp = t.closest("[data-jump]"); if (jp) { document.getElementById(jp.dataset.jump)?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
  const gp = t.closest("[data-goprofile]"); if (gp) { location.hash = `#profile/${gp.dataset.goprofile}`; return; }
  const et = t.closest("button[data-era]"); if (et) { PROFILE_ERA = +et.dataset.era; const box = document.getElementById("pf-era"); if (box && PROFILE) { box.outerHTML = eraPanel(PROFILE, PROFILE_ERA); document.querySelectorAll("button[data-era]").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.era === PROFILE_ERA))); } return; }
  const hb = t.closest("button[data-hire]"); if (hb) { if (hb.dataset.confirm && !confirm(hb.dataset.confirm)) return; hb.disabled = true; try { await api("/api/hire", { method: "POST", body: JSON.stringify({ key: hb.dataset.hire, yes: hb.dataset.yes === "1" }) }); } catch (err) { alert(err.message); } render(); return; }
  const dd = t.closest("#showdeeds"); if (dd) { const l = document.getElementById("deedlist"); if (l) l.hidden = !l.hidden; return; }
  const gb = t.closest("[data-gobot]"); if (gb) { BOT = gb.dataset.gobot; if (gb.tagName !== "A") location.hash = `#bot/${encodeURIComponent(BOT)}`; return; }
  const bb = t.closest("button[data-bot]"); if (bb) { BOT = bb.dataset.bot; render(); return; }
  const fb = t.closest("button[data-filter]"); if (fb) { FILTER = fb.dataset.filter; render(); return; }
  const tb = t.closest("button[data-tf]"); if (tb) { const sym = tb.dataset.sym ?? document.getElementById("pick")?.value; location.hash = `#strategies/${encodeURIComponent(sym)}/${tb.dataset.tf}`; return; }
  const mc = t.closest("td[data-cell]"); if (mc) { location.hash = "#strategies/" + mc.dataset.cell.split("/").map(encodeURIComponent).join("/"); return; }
  const sr = t.closest("tr[data-strat]"); if (sr) { const sym = document.getElementById("pick").value; const tf = document.querySelector("button[data-tf][aria-pressed=true]")?.dataset.tf; SEL[sym + tf] = sr.dataset.strat; render(); return; }
  const row = t.closest("tr[data-symbol]"); if (row && !t.closest("a")) { location.hash = `#strategies/${encodeURIComponent(row.dataset.symbol)}/${row.dataset.tf}`; return; }
  const ans = t.closest("button.ans"); if (ans) { const tr = ans.closest("tr[data-check]"); try { await api("/api/feedback", { method: "POST", body: JSON.stringify({ id: tr.dataset.check, status: ans.dataset.status, note: tr.querySelector("textarea").value }) }); } catch (err) { alert(err.message); return; } render(); return; }
  if (t.closest("#sendnote")) { const v = document.getElementById("free").value; if (v.trim()) { try { await api("/api/feedback", { method: "POST", body: JSON.stringify({ text: v }) }); } catch (err) { alert(err.message); return; } render(); } return; }
  const sw = t.closest("button[data-view]"); if (sw) { VIEW = sw.dataset.view; if (location.hash.startsWith("#strategies/")) location.hash = "#strategies"; else render(); return; }
  const ap = t.closest("button.approve"); if (ap) { const id = ap.closest("[data-approval]").dataset.approval; ap.disabled = true; try { await api("/api/approve", { method: "POST", body: JSON.stringify({ id, yes: ap.dataset.yes === "1" }) }); } catch (err) { alert(err.message); } render(); return; }
  if (t.closest("#resume")) { try { await api(`/api/resume?bot=${encodeURIComponent(BOT)}`, { method: "POST" }); } catch (err) { alert(err.message); } render(); return; }
  const btn = t.closest("#refresh"); if (btn) { btn.disabled = true; btn.textContent = "Checking…"; try { await api("/api/refresh", { method: "POST" }); } catch (err) { alert(err.message); } render(); }
});
$main.addEventListener("keydown", e => { if (e.key === "Enter") e.target.closest("tr[data-symbol], tr[data-strat]")?.click(); });
$main.addEventListener("change", e => { if (e.target.id === "pick") location.hash = "#strategies/" + encodeURIComponent(e.target.value); });
function alertMsg(m) { const d = document.createElement("div"); d.className = "notice"; d.textContent = "That did not work: " + m; $main.prepend(d); }
render();
// Today and the bots refresh themselves every 30 seconds; screens where you type or choose are left alone.
setInterval(() => { const name = location.hash.slice(1).split("/")[0] || "competition"; if (document.visibilityState === "visible" && (name === "today" || name === "bot" || name === "competition" || name === "accountant" || name === "twins" || name === "profile" || name === "players" || name === "guild" || name === "fanatics" || name === "evolution") && !document.querySelector("#refresh:disabled") && !(document.getElementById("fails") && !document.getElementById("fails").hidden)) render(); }, 30000);

// Full screen (owner, 2026-12-04: "I want all the UI fullscreen"): the app window opens full screen; this button (and F11)
// switches it on and off. The browser only allows it after a click or key press.
{ const b = document.getElementById("fullscreen"); const label = () => { if (b) b.textContent = document.fullscreenElement ? "Leave full screen" : "Full screen"; };
  b?.addEventListener("click", () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => null));
  document.addEventListener("fullscreenchange", label); label();
  // Fill the screen at once, and go full screen at the first click or key (owner, 2026-12-04: "not full screen"). Leaving
  // with F11, Esc or the button is respected for the rest of the session.
  try { if (window.outerWidth < screen.availWidth - 40) { window.moveTo(0, 0); window.resizeTo(screen.availWidth, screen.availHeight); } } catch { /* not allowed */ }
  let asked = false; try { asked = sessionStorage.getItem("td-fs") === "1"; } catch { /* storage off */ }
  const first = e => { if (asked || document.fullscreenElement || e.target?.closest?.("#fullscreen")) return; asked = true; try { sessionStorage.setItem("td-fs", "1"); } catch { /* storage off */ }
    document.documentElement.requestFullscreen().catch(() => null); };
  addEventListener("pointerdown", first, true); addEventListener("keydown", first, true); }
