// The Chart Fanatics guild's screens: #fanatics (the ranking of the 59 trial players, one per video) and #fanatics/<n>
// (one player: its video, its rules, its tests, its trades). Uses the helpers of app.js; loaded before it.
"use strict";
const FAN = { sort: "result", show: "all", data: null };
const FAN_VERDICT = {
  good: ["fan-good", "Good so far", "30 trades or more, making money after costs, and ahead of its random twin"],
  even: ["", "About even", "30 trades or more and still close to where it started"],
  losing: ["fan-bad", "Losing", "30 trades or more and below its starting money"],
  early: ["fan-early", "Too early", "Fewer than 30 finished trades: luck still decides"],
  out: ["fan-bad", "Out", "The account fell to half, so it stopped trading"],
};
const FAN_PAST = {
  both: ["fan-good", "Old tests: held up twice", "Its rule made money after our costs in both periods of old prices"],
  one: ["", "Old tests: mixed", "Its rule made money after our costs in one period of old prices and not in the other"],
  none: ["fan-bad", "Old tests: lost", "Its rule lost money after our costs in every period of old prices we tested"],
  few: ["fan-early", "Old tests: too few trades", "The rule hardly ever found a trade worth its costs in the old prices"],
};
const FAN_DESK = p => p.seat ? ["fan-good", "At the desk", "It plays at the desk now, with a loan from the accountant; its trial here is over"] : p.desk ? ["", "Left the desk", `It played at the desk until ${p.desk.left ? bar(p.desk.left.at) : "now"}`] : null;
const fanTag = ([cls, text, why]) => `<span class="tag ${cls}" title="${esc(why)}">${esc(text)}</span>`;
const fanUrl = c => `https://www.youtube.com/watch?v=${encodeURIComponent(c.id)}`;
const fanDate = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const fanFace = (c, size) => `<span class="fan-face">${face(`guild-cf-${c.n}`, 1, { size })}</span>`;
const FAN_SORTS = { result: ["Best result", (a, b) => b.resultPct - a.resultPct || b.trades - a.trades], twin: ["Furthest ahead of luck", (a, b) => (b.resultPct - b.twin.resultPct) - (a.resultPct - a.twin.resultPct)], past: ["Best in old tests", (a, b) => { const o = { both: 3, one: 2, few: 1, none: 0 }; return o[b.past] - o[a.past] || (fanTestR(b) - fanTestR(a)); }], trades: ["Most trades", (a, b) => b.trades - a.trades], video: ["Newest video", (a, b) => b.n - a.n] };
const FAN_SHOWS = { all: ["Everyone", () => true], win: ["In profit", p => p.resultPct > 0], open: ["In a trade now", p => p.open.length > 0], past: ["Held up in old tests", p => p.past === "both"], desk: ["At the desk", p => !!p.seat], out: ["Out", p => !!p.out] };
const fanTestR = p => { const t = p.test, n = (t.old?.trades ?? 0) + (t.now?.trades ?? 0); return n ? ((t.old?.trades ?? 0) * (t.old?.avgR ?? 0) + (t.now?.trades ?? 0) * (t.now?.avgR ?? 0)) / n : -9; };

/** A small line of the account; the dashed line is the starting money. */
function fanSpark(p, grant) {
  const v = p.curve.map(q => q.equity).concat(p.equity); if (v.length < 2) return `<svg class="fan-spark" viewBox="0 0 120 34" aria-hidden="true"><line x1="0" x2="120" y1="17" y2="17"/></svg>`;
  const lo = Math.min(grant * 0.97, ...v), hi = Math.max(grant * 1.03, ...v), y = q => (32 - ((q - lo) / (hi - lo)) * 30).toFixed(1);
  return `<svg class="fan-spark" viewBox="0 0 120 34" role="img" aria-label="Account from ${esc(money(v[0], 0))} to ${esc(money(p.equity, 0))}"><line x1="0" x2="120" y1="${y(grant)}" y2="${y(grant)}"/><polyline class="${p.equity >= grant ? "up" : "down"}" points="${v.map((q, i) => `${((i / (v.length - 1)) * 118 + 1).toFixed(1)},${y(q)}`).join(" ")}"/></svg>`;
}
const fanSide = s => `<span class="tag ${s === "short" ? "exit" : "hold"}">${s === "short" ? "Short" : "Long"}</span>`;
const fanNow = p => p.seat ? `<a href="#profile/${esc(p.seat)}">At the desk</a>` : p.ordered ? `<span class="small">On its way to the desk</span>` : p.desk ? `<span class="small">Left the desk</span>` : p.out ? `<span class="small">Out since ${esc(bar(p.out.at))}</span>` : p.open.length ? p.open.slice(0, 2).map(o => `<span class="fan-pos">${o.side === "short" ? "Sold" : "Bought"} ${esc(o.symbol)} ${signed(o.pnl, 2)}</span>`).join("") + (p.open.length > 2 ? `<span class="small">and ${p.open.length - 2} more</span>` : "") : p.waiting.length ? `<span class="small">${p.waiting[0].side === "short" ? "Selling" : "Buying"} ${esc(p.waiting[0].symbol)} at the next open</span>` : `<span class="small">Waiting for its setup</span>`;

function fanRow(p, rank, grant) {
  return `<article class="fan" id="fan-${p.n}" data-gofan="${p.n}">
    <span class="fan-rank">${rank}</span>${fanFace(p, 58)}
    <div class="fan-who"><h3><a href="#fanatics/${p.n}">${esc(p.name)}</a>${p.stars ? badgeRow(p.stars, 15) : ""}</h3>
      <p class="fan-video"><a href="${esc(fanUrl(p))}" target="_blank" rel="noopener noreferrer">${esc(p.title)}</a> <span class="small">with ${esc(p.guest)}, ${esc(fanDate(p.date))}</span></p>
      <p class="fan-about">${esc(p.about)}</p>
      <p class="fan-tags">${FAN_DESK(p) ? fanTag(FAN_DESK(p)) + " " : ""}${fanTag(FAN_VERDICT[p.verdict])} ${fanTag(FAN_PAST[p.past])} <span class="tag">${esc(TF_NAME[p.tf] ?? p.tf)} charts</span></p></div>
    <div class="fan-money"><strong>${pct(p.resultPct, 1)}</strong><span>${esc(money(p.equity, 2))}</span>${fanSpark(p, grant)}</div>
    <dl class="fan-nums"><div><dt>Trades</dt><dd>${p.trades}${p.trades ? ` <span class="small">(${p.wins} won)</span>` : ""}</dd></div><div><dt>Random twin</dt><dd>${pct(p.twin.resultPct, 1)}</dd></div><div><dt>Now</dt><dd>${fanNow(p)}</dd></div></dl></article>`;
}
const fanSwitch = (key, all, label) => `<div class="switch" role="group" aria-label="${esc(label)}">${Object.entries(all).map(([k, [t]]) => `<button type="button" data-fan="${key}:${k}" aria-pressed="${FAN[key] === k}">${esc(t)}</button>`).join("")}</div>`;
function fanList(D) {
  const list = D.players.filter(FAN_SHOWS[FAN.show][1]).sort(FAN_SORTS[FAN.sort][1]);
  return `<p class="small">${list.length} of ${D.players.length} players, sorted by ${esc(FAN_SORTS[FAN.sort][0].toLowerCase())}.</p>${list.length ? `<div class="fans">${list.map((p, i) => fanRow(p, i + 1, D.rules.grant)).join("")}</div>` : `<p class="empty">Nobody here right now. Choose "Everyone" to see all the players.</p>`}`;
}
/** Who has done enough to be brought to the desk: 30 trades, a profit after costs, ahead of its random twin. */
function fanReady(D) { const ready = D.players.filter(p => p.verdict === "good" && !p.seat && !p.desk && !p.out).sort(FAN_SORTS.result[1]);
  return `<section class="panel fan-lead"><h2>Ready for the desk</h2>${ready.length ? `<p>${ready.length === 1 ? "This player has" : "These players have"} ${D.rules.minTrades} finished trades or more, a profit after costs, and a lead over ${ready.length === 1 ? "its random twin" : "their random twins"}. Open one to bring it to the desk.</p>
    <div class="fan-watch">${ready.map(p => `<a href="#fanatics/${p.n}">${fanFace(p, 44)}<span><strong>${esc(p.name)}</strong><span class="small">${p.trades} trades</span><span>${pct(p.resultPct, 1)}</span></span></a>`).join("")}</div>` : `<p>Nobody yet. It takes ${D.rules.minTrades} finished trades, a profit after costs and a lead over its random twin. Players who get there appear here, and each player's page has a "Bring to the desk" button.</p>`}</section>`; }
function fanBest(D) { const good = D.players.filter(p => p.past === "both"); if (!good.length) return "";
  return `<section class="panel fan-lead"><h2>The ones to watch</h2><p>On old prices, after our costs, only ${good.length} of the ${D.players.length} rules made money in both periods we tested. Most of the others come out close to zero before costs, and the costs turn that into a loss. Old results are a reason to watch, not a promise.</p>
    <div class="fan-watch">${good.sort((a, b) => fanTestR(b) - fanTestR(a)).map(p => `<a href="#fanatics/${p.n}">${fanFace(p, 44)}<span><strong>${esc(p.name)}</strong><span class="small">${esc(p.guest)}</span><span>${p.seat ? "At the desk" : `${pct(p.resultPct, 1)} now`}</span></span></a>`).join("")}</div></section>`; }

const fanMult = v => (v == null ? "–" : `<span class="${v > 0 ? "gain" : v < 0 ? "loss" : ""}">${v > 0 ? "+" : v < 0 ? "−" : ""}${num(Math.abs(v), 2)}</span>`);
function fanTests(p) {
  const row = (name, t) => !t ? `<tr><td>${name}</td><td colspan="6" class="small">No old prices for these markets.</td></tr>` : !t.trades ? `<tr><td>${name}</td><td colspan="6" class="small">Not one trade worth its costs.</td></tr>` : `<tr><td>${name}<br><span class="small">${esc(t.from.slice(0, 7))} to ${esc(t.to.slice(0, 7))}, ${t.markets} market${t.markets === 1 ? "" : "s"}</span></td><td class="num">${num(t.trades, 0)}</td><td class="num">${t.win}%</td><td class="num">${fanMult(t.avgR)}</td><td class="num">${pf(t.pf)}</td><td class="num">${fanMult(t.luckR)}</td><td class="num">${fanMult(t.rawR)}</td></tr>`;
  return `<h2>What the old prices say</h2><p class="sub">The rule was run on past prices before it joined, with our costs. The result is in times the risk: +0.50 means it made half of what it risked on an average trade.</p>
    <div class="table-wrap"><table><thead><tr><th>Period</th><th class="num">Trades</th><th class="num">Won</th><th class="num">Average result</th><th class="num">Profit factor</th><th class="num">Random entries</th><th class="num">Before costs</th></tr></thead><tbody>${row("Older prices", p.test.old)}${row("Recent prices", p.test.now)}</tbody></table></div>`;
}
/** The step from the guild to the desk: what it has shown so far, what changes there, and the button. */
function fanBring(D, p) {
  const g = D.rules.grant, need = D.rules.minTrades, nm = esc(p.name), full = D.deskFull, poor = (D.bank ?? 0) < g; const end = p.desk ? `Its trial here ended on ${esc(bar(p.desk.at))} with ${esc(money(p.desk.equity, 2))}.` : "";
  if (p.seat) return `<section class="panel fan-bring"><h2>At the desk</h2><p>${nm} plays at the desk now, with a loan from the accountant. ${end}</p><p><a class="goldbtn" href="#profile/${esc(p.seat)}">Open its profile</a></p></section>`;
  if (p.out) return "";
  const wait = full ? `The desk is full (${D.seats.players} of ${D.seats.max} places). Fire somebody to make room.` : poor ? `This week's hiring budget has ${esc(money(D.bank ?? 0, 0))} left, and a loan is ${esc(money(g, 0))}. New money comes on Monday.` : "";
  if (p.ordered) return `<section class="panel fan-bring"><h2>On its way to the desk</h2><p>${wait || `${nm} sits down at the desk at the next check, in a minute or two.`}</p><p><button type="button" class="ghostbtn" data-hire="hire-cf-${p.n}" data-yes="0">Cancel</button></p></section>`;
  const left = p.desk?.left, shown = left ? `It played at the desk until ${esc(bar(left.at))} and ended there at ${pct(left.resultPct, 1)}.` : p.verdict === "good" ? `It has proved itself so far: ${p.trades} finished trades, a profit after costs, and ahead of its random twin.`
    : p.verdict === "losing" ? `It has not proved itself: ${p.trades} finished trades and it is losing money.` : p.verdict === "even" ? `It has not proved itself: ${p.trades} finished trades without a clear profit over its random twin.`
    : `It has not proved itself yet: ${p.trades} of the ${need} finished trades we ask for. You can bring it now, but a short record is mostly luck.`;
  return `<section class="panel fan-bring"><h2>Bring ${nm} ${left ? "back " : ""}to the desk</h2><p>${shown}</p><p>At the desk it plays the same rules with a new ${esc(money(g, 0))} loan from the accountant: a star at ${esc(money(g * 2, 0))}, out at ${esc(money(g / 2, 0))}, and interest every week.${p.desk ? "" : " Its trial here ends, and its open trades close at the market price."}</p>
    <p><button type="button" class="goldbtn" data-hire="hire-cf-${p.n}" data-yes="1" ${p.desk ? "" : `data-confirm="Bring ${nm} to the desk? Its trial in the guild ends and its open trades close at the market price."`} ${wait ? "disabled" : ""}>Bring to the desk</button>${wait ? ` <span class="small">${wait}</span>` : ""}</p></section>`;
}
const FAN_REASON = { stop: "Stop", target: "Target reached", rule: "Its own exit rule", "guild-stop": "Account at half", "to-desk": "Left for the desk" };
function fanPage(D, n) {
  const p = D.players.find(q => q.n === n), d = D.detail; if (!p) return `<h1>Chart Fanatics guild</h1><p class="empty">There is no player number ${esc(n)}. <a href="#fanatics">Back to the ranking</a></p>`;
  const rank = [...D.players].sort(FAN_SORTS.result[1]).indexOf(p) + 1, nums = D.players.map(q => q.n).sort((a, b) => b - a), k = nums.indexOf(n), side = (q, after) => { if (!q) return "<span></span>"; const nm = esc(D.players.find(z => z.n === q).name); return `<a href="#fanatics/${q}">${after ? `${nm} →` : `← ${nm}`}</a>`; };
  const curve = (d?.curve ?? []), days = curve.map(q => q.d), twin = (() => { const t = d?.twinCurve ?? []; let i = 0, v = D.rules.grant; return days.map(x => { while (i < t.length && t[i].d <= x) v = t[i++].equity; return v; }); })();
  return `<div class="game fan-page"><p class="fan-nav">${side(nums[k - 1], false)}<a href="#fanatics">All the players</a>${side(nums[k + 1], true)}</p>
    <header class="fan-head">${fanFace(p, 120)}<div><h1>${esc(p.name)}</h1><p class="sub">Number ${rank} of ${D.players.length} in the Chart Fanatics guild. Video ${p.n} of ${D.players.length}, counted from the oldest.</p><p>${FAN_DESK(p) ? fanTag(FAN_DESK(p)) + " " : ""}${fanTag(FAN_VERDICT[p.verdict])} ${fanTag(FAN_PAST[p.past])} <span class="tag">${esc(TF_NAME[p.tf] ?? p.tf)} charts</span> <span class="tag">${p.sides.length > 1 ? "Buys and sells short" : p.sides[0] === "short" ? "Only sells short" : "Only buys"}</span> ${p.stars ? badgeRow(p.stars) : ""}</p></div></header>
    <dl class="stats">${stat("Account", `${esc(money(p.equity, 2))} ${pct(p.resultPct, 1)}`)}${stat("Finished trades", `${p.trades}${p.trades ? `, ${p.wins} won` : ""}`)}${stat("Average trade", `${fanMult(p.trades ? p.avgR : null)} times the risk`)}${stat("Profit factor", p.trades ? pf(p.pf) : "–")}${stat("Random twin", pct(p.twin.resultPct, 1))}${stat("Worst drop", `${num(p.worstPct, 1)}%`)}</dl>
    ${fanBring(D, p)}
    <section class="panel fan-tag-panel"><h2>The video</h2><p class="fan-title"><a href="${esc(fanUrl(p))}" target="_blank" rel="noopener noreferrer">${esc(p.title)}</a></p><p class="small">Chart Fanatics, ${esc(fanDate(p.date))}. Guest: ${esc(p.guest)}.</p><p>${esc(p.about)}</p>
      <h3>What this player does</h3><p>${esc(p.does)}</p><h3>What is different from the video</h3><p>${esc(p.changed)}</p><p class="small">This player is our own copy of the ideas in a public video. ${esc(p.guest)} and the channel have nothing to do with it, and its results say nothing about theirs.</p></section>
    <h2>Its account</h2>${curve.length > 1 ? lineChart([{ name: p.name, color: C.strategy, values: curve.map(q => q.equity) }, { name: "Random twin", color: C.bench, dash: true, values: twin }], days, v => money(v, 0)) : `<p class="empty">The line starts after the first checks.</p>`}
    <h2>Open trades</h2>${p.open.length ? `<div class="table-wrap"><table><thead><tr><th>Market</th><th>Direction</th><th>Opened</th><th class="num">Entry</th><th class="num">Now</th><th class="num">Result</th><th class="num">Size</th><th class="num">Stop</th><th class="num">Target</th></tr></thead><tbody>${p.open.map(o => `<tr><td class="sym">${esc(o.symbol)}</td><td>${fanSide(o.side)}</td><td>${esc(bar(o.entryDate))}</td><td class="num">${price(o.entry)}</td><td class="num">${price(o.now)}</td><td class="num">${signed(o.pnl, 2)}</td><td class="num">${money(o.size, 0)}</td><td class="num">${price(o.stop)}</td><td class="num">${o.target == null ? "none" : price(o.target)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="empty">${p.out ? "It is out of the guild and trades no more." : "No open trades. It waits for its setup."}</p>`}
    <h2>Finished trades</h2>${d?.trades?.length ? `<div class="table-wrap"><table><thead><tr><th>Market</th><th>Direction</th><th>Opened</th><th>Closed</th><th class="num">Entry</th><th class="num">Exit</th><th class="num">Result</th><th class="num">Times the risk</th><th>Why it closed</th></tr></thead><tbody>${d.trades.map(t => `<tr><td class="sym">${esc(t.symbol)}</td><td>${fanSide(t.side)}</td><td>${esc(bar(t.entryDate))}</td><td>${esc(bar(t.exitDate))}</td><td class="num">${price(t.entry)}</td><td class="num">${price(t.exit)}</td><td class="num">${signed(t.pnl, 2)}</td><td class="num">${fanMult(t.r)}</td><td>${esc(FAN_REASON[t.reason] ?? t.reason)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="empty">No finished trades yet.</p>`}
    ${fanTests(p)}
    <details class="detail"><summary>Its log and the markets it watches</summary><p class="small">Watches ${esc((d?.markets ?? []).join(", "))}.</p><ul class="plain">${(d?.log ?? []).map(l => `<li><span class="small">${esc(bar(l.d))}</span> ${esc(l.msg)}</li>`).join("") || "<li>Nothing yet.</li>"}</ul></details></div>`;
}
window.fanaticsScreen = async arg => {
  const n = arg && /^\d+$/.test(arg) ? Number(arg) : null; const D = FAN.data = await api("/api/fanatics" + (n ? `?n=${n}` : ""));
  if (!D.players) return `<h1>Chart Fanatics guild</h1><p class="empty">${esc(D.why ?? "The guild opens at the next check.")}</p>`;
  if (n) return fanPage(D, n); const T = D.totals;
  return `<div class="game fan-guild"><h1>Chart Fanatics guild</h1><p class="sub">${T.players} players on trial, one for each video of the Chart Fanatics channel. Each one trades the rules of its video with ${esc(money(D.rules.grant))} of pretend money, the same costs as our players and a random twin beside it. We are looking for the few that are worth keeping.</p>
    <dl class="stats">${stat("Playing", `${T.playing} of ${T.players}`)}${T.desk ? stat("At the desk", T.desk) : ""}${stat("Their money", `${esc(money(T.equity, 0))} ${pct((T.equity / T.purse - 1) * 100, 1)}`)}${stat("In profit", T.winning)}${stat("Good so far", T.good)}${stat("Open trades", T.open)}${stat("Finished trades", num(T.trades, 0))}</dl>
    <p class="small">Last check ${esc(when(D.at))} by ${esc(D.by === "PC" ? "this PC" : D.by)}. They risk ${D.rules.riskPct}% of the account per trade, skip a trade when costs would take more than a quarter of the risk, and leave when the account falls to ${esc(money(D.rules.stopAt))}. This money is separate from the accountant's.</p>
    ${fanReady(D)}${fanBest(D)}<h2>The ranking</h2><div class="fan-tools">${fanSwitch("show", FAN_SHOWS, "Which players")}${fanSwitch("sort", FAN_SORTS, "Order")}</div><div id="fan-list">${fanList(D)}</div></div>`;
};
document.addEventListener("click", e => {
  const b = e.target.closest?.("button[data-fan]"); if (b) { const [k, v] = b.dataset.fan.split(":"); FAN[k] = v; for (const q of document.querySelectorAll(`button[data-fan^="${k}:"]`)) q.setAttribute("aria-pressed", String(q === b)); const el = document.getElementById("fan-list"); if (el && FAN.data?.players) el.innerHTML = fanList(FAN.data); return; }
  const r = e.target.closest?.("[data-gofan]"); if (r && !e.target.closest("a")) location.hash = `#fanatics/${r.dataset.gofan}`;
});
