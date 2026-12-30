/* The Excellent Gentlemen — league history SPA */

let L = null; // league.json payload

// ── tiny utils ─────────────────────────────────────────────────────────────
const $ = (sel, el = document) => el.querySelector(sel);
// ── chart tooltips ────────────────────────────────────────────────────────
// SVG's native <title> only appears on a slow desktop hover and never on a
// phone, so every dot carries data-tip and this one floating box shows it on
// hover, tap, or keyboard focus. The box anchors to the DOT, not the cursor,
// so it holds still in a dense cluster instead of chasing the mouse, and it
// only moves when you actually land on a different dot.
const TIP = (() => {
  const box = document.createElement("div");
  box.className = "tipbox";
  box.setAttribute("role", "status");
  const mount = () => document.body && !box.isConnected && document.body.appendChild(box);
  document.addEventListener("DOMContentLoaded", mount);
  mount();
  let lit = null, leaving = null;
  // anchor above the dot; flip below only when there is no room up top
  const place = el => {
    const d = el.getBoundingClientRect(), r = box.getBoundingClientRect(), pad = 8;
    let l = d.left + d.width / 2 - r.width / 2;
    let t = d.top - r.height - 10;
    l = Math.max(pad, Math.min(l, innerWidth - r.width - pad));
    if (t < pad) t = d.bottom + 10;
    t = Math.max(pad, Math.min(t, innerHeight - r.height - pad));
    box.style.left = Math.round(l) + "px";
    box.style.top = Math.round(t) + "px";
  };
  const show = el => {
    clearTimeout(leaving);
    if (el === lit) return;                       // already showing this dot
    const txt = el.getAttribute("data-tip");
    if (!txt) return;
    if (lit) lit.classList.remove("lit");
    lit = el;
    el.classList.add("lit");
    box.textContent = txt;
    box.classList.add("on");
    place(el);
  };
  const hide = () => {
    clearTimeout(leaving);
    if (lit) lit.classList.remove("lit");
    lit = null;
    box.classList.remove("on");
  };
  // a short grace period stops the box flickering off and on while the cursor
  // crosses the gap between two neighbouring dots
  const softHide = () => {
    clearTimeout(leaving);
    leaving = setTimeout(hide, 90);
  };
  const at = e => (e.target && e.target.closest ? e.target.closest("[data-tip]") : null);

  document.addEventListener("pointerover", e => {
    const el = at(e);
    if (el) show(el);
    else if (e.pointerType !== "touch" && lit) softHide();
  });
  // On a phone a fingertip covers several dots at once, and the dots on the
  // scatter charts sit a few pixels apart, so hit-testing the exact pixel is
  // hopeless. Instead, any tap inside a chart snaps to the nearest dot within
  // reach, and tapping the same spot again steps to the next-nearest, so a
  // cluster can be walked through. The mouse keeps exact hits and only snaps
  // when it lands on empty chart space.
  let lastTap = null;
  const dotsByDistance = (svg, x, y) => {
    const out = [];
    for (const d of svg.querySelectorAll("[data-tip]")) {
      const r = d.getBoundingClientRect();
      const dx = r.left + r.width / 2 - x, dy = r.top + r.height / 2 - y;
      out.push([dx * dx + dy * dy, d]);
    }
    return out.sort((a, b) => a[0] - b[0]);
  };
  document.addEventListener("pointerdown", e => {
    const touch = e.pointerType === "touch";
    const direct = at(e);
    const svg = e.target && e.target.closest ? e.target.closest("svg") : null;
    if (svg && svg.querySelector("[data-tip]") && (touch || !direct)) {
      const reach = touch ? 36 : 18;                       // px, roughly a fingertip
      const again = lastTap && lastTap.svg === svg && Math.hypot(lastTap.x - e.clientX, lastTap.y - e.clientY) < 14;
      // when stepping through a cluster, keep the ordering from the first tap:
      // a finger never lands on the same pixel twice, and dots at near-equal
      // distance would otherwise swap places and get skipped
      const near = again ? lastTap.list : dotsByDistance(svg, e.clientX, e.clientY).filter(d => d[0] <= reach * reach);
      if (near.length) {
        const idx = again ? (lastTap.idx + 1) % Math.min(near.length, 8) : 0;
        lastTap = {svg, x: again ? lastTap.x : e.clientX, y: again ? lastTap.y : e.clientY, idx, list: near};
        if (again && near.length === 1) { hide(); lastTap = null; }   // same lone dot: dismiss
        else show(near[idx][1]);
        return;
      }
    }
    lastTap = null;
    if (direct) { if (direct === lit) hide(); else show(direct); }   // tap again to dismiss
    else hide();
  });
  document.addEventListener("focusin", e => { const el = at(e); if (el) show(el); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") hide(); });
  addEventListener("scroll", hide, true);
  addEventListener("hashchange", hide);
  addEventListener("resize", hide);
  return {hide};
})();

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
const num = (v, d = 2) => v == null ? "—" : Number(v).toFixed(d);
const int = v => v == null ? "—" : String(v);
const rec = (w, l, t) => `${w}-${l}${t ? "-" + t : "-0"}`;
const pctf = p => p == null ? "—" : p >= 0.9995 ? "1.000" : ("." + String(Math.round(p * 1000)).padStart(3, "0"));
const plus = v => v == null ? "—" : (v > 0 ? "+" + v : String(v));
const mname = mk => L.managers[mk] ? L.managers[mk].name : mk;
const isHidden = mk => /^mystery|hidden/.test(mk);
const mdisp = mk => esc(mname(mk));
const isCurrent = mk => !!L.managers[mk]?.seasons?.[String(Math.max(...L.league.years))];

// global "current members" lens — persisted, applies to leaderboards site-wide
let FILTER = localStorage.getItem("egl-filter") || "all";
const curOnly = () => FILTER === "cur";
const inc = mk => !curOnly() || isCurrent(mk);
window.__setFilter = f => {
  FILTER = f;
  localStorage.setItem("egl-filter", f);
  dispatchEvent(new Event("hashchange"));
};
const filterPills = (note) => `<div class="pill-tabs">
  <button class="${curOnly() ? "" : "on"}" onclick="__setFilter('all')">All-time</button>
  <button class="${curOnly() ? "on" : ""}" onclick="__setFilter('cur')">Current members</button>
  ${note ? `<span class="dim small" style="align-self:center">${note}</span>` : ""}</div>`;
const mlink = mk => `<a class="mgr-link" href="#/manager/${encodeURIComponent(mk)}">${mdisp(mk)}</a>`;
const mkeyOf = name => String(name || "").replace(/\s+/g, " ").trim().toLowerCase();
const years = () => L.league.years.map(String);
// division winner: Yahoo's dagger in the final standings (finished seasons only)
const isDivChamp = (y, tid) => !L.seasons[y].in_progress && (L.seasons[y].standings[tid]?.flags || "").includes("\u2020");
const lastSeason = () => String(Math.max(...L.league.years));

function teamOf(y, tid) {
  const t = L.seasons[y]?.teams?.[tid];
  return t ? t.name : "?";
}
function mgrOfTeam(y, tid) {
  const t = L.seasons[y]?.teams?.[tid];
  return t ? mkeyOf(t.manager) : null;
}

// ── sparkline ──────────────────────────────────────────────────────────────
function spark(points, {w = 260, h = 68, min = null, max = null, invert = false, baseline = null, fmt = v => String(v)} = {}) {
  const vals = points.filter(p => p.v != null);
  if (!vals.length) return "";
  let lo = min ?? Math.min(...vals.map(p => p.v));
  let hi = max ?? Math.max(...vals.map(p => p.v));
  if (lo === hi) { lo -= 1; hi += 1; }
  const padL = 8, padR = 44, padT = 14, padB = 9;
  const X = i => padL + i * (w - padL - padR) / Math.max(points.length - 1, 1);
  const Y = v => {
    let f = (v - lo) / (hi - lo);
    if (invert) f = 1 - f;
    return padT + (1 - f) * (h - padT - padB);
  };
  const segs = [];
  let path = "";
  let lastIdx = -1;
  points.forEach((p, i) => {
    if (p.v == null) { path = ""; return; }
    lastIdx = i;
    path += (path ? "L" : "M") + X(i).toFixed(1) + " " + Y(p.v).toFixed(1);
    segs.push(`<circle class="dot" cx="${X(i).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="2.6" stroke="transparent" stroke-width="9" data-tip="${esc(p.t)}"/>`);
    if (path && (i === points.length - 1 || points[i + 1].v == null)) {
      segs.unshift(`<path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2"/>`);
      path = "";
    }
  });
  let base = "";
  if (baseline != null && baseline >= lo && baseline <= hi) {
    base = `<line x1="${padL}" x2="${w - padR + 26}" y1="${Y(baseline).toFixed(1)}" y2="${Y(baseline).toFixed(1)}" stroke="var(--ink-3)" stroke-width="1" stroke-dasharray="4 4" opacity=".55"/>`;
  }
  const topVal = invert ? lo : hi, botVal = invert ? hi : lo;
  const txt = `font-family:var(--font);fill:var(--ink-3);font-size:9px`;
  const labels = `
    <text x="${padL}" y="9" style="${txt}">${esc(fmt(topVal))}</text>
    <text x="${padL}" y="${h - 1}" style="${txt}">${esc(fmt(botVal))}</text>`;
  let endLabel = "";
  if (lastIdx >= 0) {
    const lv = points[lastIdx].v;
    const yE = Math.min(Math.max(Y(lv) + 3, 12), h - 4);
    endLabel = `<text x="${(X(lastIdx) + 6).toFixed(1)}" y="${yE.toFixed(1)}" style="font-family:var(--font);fill:var(--accent);font-size:10.5px;font-weight:650">${esc(fmt(lv))}</text>`;
  }
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" style="width:100%;height:${h}px">${base}${segs.join("")}${labels}${endLabel}</svg>`;
}

function scatter(pts, {w = 380, h = 230} = {}) {
  if (!pts.length) return "";
  const xmax = Math.max(...pts.map(p => p.x)) * 1.06 || 1;
  const padL = 32, padB = 24, padT = 8, padR = 10;
  const X = v => padL + v / xmax * (w - padL - padR);
  const Y = v => padT + (1 - v / 100) * (h - padT - padB);
  const gtxt = `font-family:var(--font);fill:var(--ink-3);font-size:9px`;
  const grid = [0, 50, 100].map(v => `<line x1="${padL}" x2="${w - padR}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="var(--line)" ${v !== 0 ? 'stroke-dasharray="3 4"' : ""}/><text x="2" y="${(Y(v) + 3).toFixed(1)}" style="${gtxt}">${v}%</text>`).join("");
  const xticks = [0, Math.round(xmax / 2), Math.round(xmax)].map(v => `<text x="${X(v).toFixed(1)}" y="${h - 8}" text-anchor="middle" style="${gtxt}">${v}</text>`).join("");
  const dots = pts.map(p => `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="3.4" fill="${p.gold ? "var(--gold)" : "var(--accent)"}" opacity="${p.gold ? "0.95" : "0.45"}" stroke="transparent" stroke-width="9" data-tip="${esc(p.t)}"/>`).join("");
  return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;max-width:620px;height:auto;display:block">${grid}${xticks}${dots}</svg>`;
}

function pearson(pts) {
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p.x, 0) / n;
  const my = pts.reduce((s, p) => s + p.y, 0) / n;
  let cov = 0, vx = 0, vy = 0;
  for (const p of pts) { cov += (p.x - mx) * (p.y - my); vx += (p.x - mx) ** 2; vy += (p.y - my) ** 2; }
  return cov / Math.sqrt(vx * vy || 1);
}

// ── sortable table ─────────────────────────────────────────────────────────
// One delegated listener on #app handles every table, so sorting keeps
// working after re-renders (each sort replaces the table's DOM).
let uid = 0;
const tableRegistry = new Map();

function table(cols, rows, {sortCol = null, sortDir = -1, rowHref = null} = {}) {
  const id = "t" + (++uid);
  const render = (sc, sd) => {
    const sorted = [...rows];
    if (sc != null) {
      const col = cols[sc];
      sorted.sort((a, b) => {
        const va = col.val(a), vb = col.val(b);
        if (va == null) return 1;
        if (vb == null) return -1;
        return (va < vb ? -1 : va > vb ? 1 : 0) * sd;
      });
    }
    return `<div class="tablewrap"><table id="${id}" data-sc="${sc ?? ""}" data-sd="${sd}">
      <thead><tr>${cols.map((c, i) =>
        `<th class="${c.num ? "num" : ""} ${i === sc ? "sorted" : ""}" data-i="${i}">${esc(c.h)}${i === sc ? (sd < 0 ? " ↓" : " ↑") : ""}</th>`).join("")}</tr></thead>
      <tbody>${sorted.map(r =>
        `<tr ${rowHref ? `class="rowlink" data-href="${rowHref(r)}"` : ""}>${cols.map(c =>
          `<td class="${c.num ? "num" : ""}">${c.fmt ? c.fmt(r) : esc(c.val(r))}</td>`).join("")}</tr>`).join("")}</tbody>
    </table></div>`;
  };
  tableRegistry.set(id, render);
  return render(sortCol, sortDir);
}

function initTableDelegation(app) {
  app.addEventListener("click", e => {
    const th = e.target.closest("th[data-i]");
    const tr = e.target.closest("tr.rowlink");
    if (th) {
      const el = th.closest("table[id]");
      const render = el && tableRegistry.get(el.id);
      if (!render) return;
      const i = +th.dataset.i;
      const cur = el.dataset.sc === "" ? null : +el.dataset.sc;
      const dir = (cur === i && +el.dataset.sd === -1) ? 1 : -1;
      el.closest(".tablewrap").outerHTML = render(i, dir);
    } else if (tr && !e.target.closest("a")) {
      location.hash = tr.dataset.href;
    }
  });
}

// ── views ──────────────────────────────────────────────────────────────────
const views = {};

views.home = () => {
  const ys = years();
  const games = ys.reduce((n, y) => n + L.seasons[y].matchups.length + L.seasons[y].playoffs.games.filter(g => g.b).length, 0);
  const mgrs = Object.keys(L.managers);
  const high = L.records.high_score.find(r => inc(mkeyOf(r.manager))) || L.records.high_score[0];
  const close = L.records.closest_game[0];
  const blow = L.records.biggest_blowout[0];

  const careers = mgrs.filter(inc).map(mk => ({mk, ...L.managers[mk].career}))
    .filter(c => c.seasons >= 3);
  const bestPct = mgrs.filter(inc).map(mk => ({mk, seasons: L.managers[mk].career.seasons, titles: L.managers[mk].career.titles, ...totalRec(mk)}))
    .filter(c => c.seasons >= 2).sort((a, b) => b.pct - a.pct)[0];
  const bridesmaid = [...careers].filter(c => !c.titles && c.seasons >= 5 && c.mk !== bestPct.mk)
    .sort((a, b) => b.w - a.w)[0];
  const throne = Object.keys(L.managers).filter(inc)
    .map(mk => ({mk, titles: L.managers[mk].career.titles}))
    .filter(x => x.titles > 0).sort((a, b) => b.titles - a.titles);
  const allStreaks = Object.keys(L.managers).filter(inc).map(mk => ({mk, ...L.managers[mk].streaks}));
  const streakBest = [...allStreaks].sort((a, b) => b.longest_win - a.longest_win)[0];
  const streakWorst = [...allStreaks].sort((a, b) => b.longest_loss - a.longest_loss)[0];
  const lucky = [...careers].sort((a, b) => b.luck - a.luck)[0];
  const unlucky = [...careers].sort((a, b) => a.luck - b.luck)[0];

  return `
  <p class="kicker">Est. 2015 · ${ys.length} seasons</p>
  <h1>The Excellent Gentlemen</h1>
  <p class="sub">Born <em>League of Extraordinary Men</em>, briefly <em>Bad Boyz</em>, now permanently distinguished.
  ${ys.filter(y => !L.seasons[y].in_progress).length} years of glory, heartbreak, and drafting kickers too early — all of it on the record.</p>
  ${filterPills("applies to leaderboards site-wide; history stays history")}

  <div class="statrow">
    <div class="stat"><div class="v num">${ys.filter(y => !L.seasons[y].in_progress).length}</div><div class="l">Seasons complete${ys.some(y => L.seasons[y].in_progress) ? " · one in progress" : ""}</div></div>
    <div class="stat"><div class="v num">${games}</div><div class="l">Games played</div></div>
    <div class="stat"><div class="v num">${mgrs.length}</div><div class="l">Managers all-time</div></div>
    <div class="stat gold"><div class="v num">${num(high.score)}</div><div class="l">Highest score ever${curOnly() ? " (current members)" : ""} — ${esc(high.team)}, ${high.year} wk ${high.week}</div></div>
  </div>

  <h2>🏆 Champions</h2>
  <div class="champs">${[...L.league.champions].reverse().map(c => `
    <a class="champ-card" href="#/season/${c.year}">
      <div class="year">${c.year}</div>
      <div class="team">${esc(c.team)}</div>
      <div class="mgr">${isHidden(mkeyOf(c.manager)) ? "Mystery manager" : esc(c.manager)}</div>
    </a>`).join("")}
  </div>

  <h2>League lore</h2>
  <div class="grid cols-3">
    <a class="card" href="#/honors"><div class="kicker">The throne</div>
      <h3>${throne.slice(0, 2).map(x => `${mdisp(x.mk)} ${x.titles}`).join(" — ")}</h3>
      <p class="dim small">${throne.length > 2 ? "Then " + throne.slice(2).map(x => `${mdisp(x.mk)} (${x.titles})`).join(", ") + "." : ""} Full trophy room in Honors.</p></a>
    <a class="card" href="#/managers"><div class="kicker">Best career record · 2+ seasons</div>
      <h3>${mdisp(bestPct.mk)} — ${pctf(bestPct.pct)}</h3>
      <p class="dim small">${rec(bestPct.w, bestPct.l, bestPct.t)} over ${bestPct.seasons} seasons, ${bestPct.titles} title${bestPct.titles === 1 ? "" : "s"}. One-year wonders (looking at you, Kadin) need a longer résumé.</p></a>
    ${bridesmaid ? `<a class="card" href="#/manager/${encodeURIComponent(bridesmaid.mk)}"><div class="kicker">The bridesmaid award</div>
      <h3>${mdisp(bridesmaid.mk)}</h3>
      <p class="dim small">${bridesmaid.w} career wins across ${bridesmaid.seasons} seasons. Titles: zero. Somebody hug this man.</p></a>` : ""}
    <a class="card" href="#/managers"><div class="kicker">Luck, quantified</div>
      <h3>${mdisp(lucky.mk)} ${plus(lucky.luck)} · ${mdisp(unlucky.mk)} ${plus(unlucky.luck)}</h3>
      <p class="dim small">Career wins above/below what the scores deserved (all-play). The schedule fairy plays favorites.</p></a>
    <a class="card" href="#/manager/${encodeURIComponent(streakBest.mk)}"><div class="kicker">Streaks</div>
      <h3>${mdisp(streakBest.mk)} ${streakBest.longest_win}W · ${mdisp(streakWorst.mk)} ${streakWorst.longest_loss}L</h3>
      <p class="dim small">Longest win streak and longest skid in league history — seasons roll over, streaks don't care. Playoffs included.</p></a>
    ${(() => {
      const pool = mgrs.filter(inc).map(mk => ({mk, ...poRec(mk)})).filter(p => p.g >= 5)
        .sort((a, b) => b.w / b.g - a.w / a.g || b.w - a.w);
      if (!pool.length) return "";
      const c1 = pool[0];
      return `<a class="card" href="#/manager/${encodeURIComponent(c1.mk)}"><div class="kicker">Most clutch · playoff record, min 5 games</div>
      <h3>${mdisp(c1.mk)} — ${c1.w}-${c1.l}</h3>
      <p class="dim small">${pctf(c1.w / c1.g)} in the postseason. Chasing: ${pool.slice(1, 3).map(p => `${mdisp(p.mk)} ${p.w}-${p.l}`).join(" · ")}.</p></a>`;
    })()}
    ${(() => {
      const lo = L.records.low_score.slice(0, 2);
      if (lo.length < 2) return "";
      const line = r => `${esc(r.team)} <span class="dim">(${isHidden(mkeyOf(r.manager)) ? "?" : esc(r.manager)}, ${r.year} wk ${r.week})</span>`;
      return `<a class="card" href="#/records"><div class="kicker">Rock bottom · two lowest weeks ever</div>
      <h3 class="num">${num(lo[0].score)} · ${num(lo[1].score)}</h3>
      <p class="dim small">${line(lo[0])} and ${line(lo[1])}. Scoring the weekly low is a lifestyle in this league.</p></a>`;
    })()}
    ${(() => {
      const lowsAll = Object.entries(weeklyLows()).filter(([lk]) => inc(lk)).map(([lk, n]) => ({lk, n})).sort((a, b) => b.n - a.n);
      if (!lowsAll.length) return "";
      const [king, ...rest] = lowsAll;
      return `<a class="card" href="#/honors"><div class="kicker">Basement royalty · most weekly lows</div>
      <h3>${mdisp(king.lk)} — ${king.n}</h3>
      <p class="dim small">Career count of scoring the week's worst total. Chasing the crown: ${rest.slice(0, 2).map(r => `${mdisp(r.lk)} (${r.n})`).join(", ")}. Full table in Honors.</p></a>`;
    })()}
    ${(() => {
      const rs = ratings().filter(r => inc(r.mk) && !r.provisional);
      if (rs.length < 3) return "";
      const [a, b, c] = rs;
      return `<a class="card" href="#/managers"><div class="kicker">Manager rating · out of 100</div>
      <h3>${mdisp(a.mk)} — ${a.score}</h3>
      <p class="dim small">Half scoring, half what you have to show for it — finishes, hardware and playoff record — on one scale where 50 is league average. Then ${mdisp(b.mk)} (${b.score}) and ${mdisp(c.mk)} (${c.score}). Full board in Managers.</p></a>`;
    })()}
    ${(() => {
      const ru = runnerUpLosses().filter(r => inc(r.mk));
      if (!ru.length) return "";
      const tally = {};
      for (const r of ru) tally[r.mk] = (tally[r.mk] || 0) + 1;
      const board = Object.entries(tally).map(([mk, n]) => ({mk, n})).sort((a, b) => b.n - a.n);
      const king = board[0];
      const worst = ru[0];   // runnerUpLosses() is sorted by score, highest first
      const chasing = board.filter(b => b.n === king.n).length > 1
        ? `Tied with ${board.filter(b => b.n === king.n && b.mk !== king.mk).map(b => mdisp(b.mk)).join(", ")}.`
        : `Next: ${board.slice(1, 3).map(b => `${mdisp(b.mk)} (${b.n})`).join(", ")}.`;
      return `<a class="card" href="#/records"><div class="kicker">🏁 Ricky Bobby Award · if you ain't first, you're last</div>
      <h3>${mdisp(king.mk)} — ${king.n}</h3>
      <p class="dim small">Lost while posting the <b>second-best</b> score of the week: all you can do is scoreboard-watch and swear. ${chasing} ${ru.length} handed out across ${ys.length} seasons. The cruellest: ${esc(worst.team)}, ${num(worst.score)} in ${worst.year} week ${worst.week}.</p></a>`;
    })()}
    <a class="card" href="#/records"><div class="kicker">Closest game ever</div>
      <h3>${num(Math.abs(close.margin))} points</h3>
      <p class="dim small">${esc(close.team)} ${num(close.score)} — ${num(close.opp_score)} ${esc(close.opp)}, ${close.year} week ${close.week}.</p></a>
    <a class="card" href="#/records"><div class="kicker">Biggest beatdown</div>
      <h3>by ${num(blow.margin)}</h3>
      <p class="dim small">${esc(blow.team)} ${num(blow.score)} — ${num(blow.opp_score)} ${esc(blow.opp)}, ${blow.year} week ${blow.week}.</p></a>
    <a class="card" href="#/rivalries"><div class="kicker">Rivalries</div>
      <h3>Head-to-head, every season</h3>
      <p class="dim small">Every matchup ever played, tallied. Find out who actually owns whom.</p></a>
  </div>`;
};

const seriesHTML = (ma, mb) => {
  const v = L.h2h[ma]?.[mb];
  if (!v || !v.games) return `<span class="dim small">first meeting ever</span>`;
  const lead = v.w > v.l ? mdisp(ma) + " leads" : v.w < v.l ? mdisp(mb) + " leads" : "Series tied";
  return `<a class="small" href="#/rivalry/${encodeURIComponent(ma)}/${encodeURIComponent(mb)}">${lead} ${Math.max(v.w, v.l)}–${Math.min(v.w, v.l)}${v.t ? "–" + v.t : ""} all-time →</a>`;
};

// One week of the current season: final results with top/lowest scorer, or the upcoming matchups
function nowWeekHTML(y, w) {
  const s = L.seasons[y];
  if (s.weeks.includes(w)) {
    const gr = gameRows().filter(r => r.year === +y && r.week === w);
    const top = gr.reduce((m, r) => r.score > m.score ? r : m, gr[0]);
    const low = gr.reduce((m, r) => r.score < m.score ? r : m, gr[0]);
    return `<div class="statrow" style="margin:8px 0 12px">
      <div class="stat gold"><div class="v num">${num(top.score)}</div><div class="l">✦ Top scorer — ${esc(top.team)} (${mdisp(top.mk)})</div></div>
      <div class="stat" style="background:var(--bad-soft)"><div class="v num">${num(low.score)}</div><div class="l">🧊 Lowest scorer — ${esc(low.team)} (${mdisp(low.mk)}) · punishment earned</div></div>
    </div>${weekBox(y, w)}`;
  }
  const games = (s.schedule || []).filter(g => g.w === w);
  if (!games.length) return `<p class="dim">No schedule for week ${w}.</p>`;
  return `<div class="grid cols-3">${games.map(g => {
    const ma = mgrOfTeam(y, g.a), mb = mgrOfTeam(y, g.b);
    return `<div class="card"><div class="kicker">${esc(teamOf(y, g.a))} <span class="dim">vs</span> ${esc(teamOf(y, g.b))}</div>
      <p style="margin:6px 0 4px">${mlink(ma)} <span class="dim">vs</span> ${mlink(mb)}</p>${seriesHTML(ma, mb)}</div>`;
  }).join("")}</div>`;
}

const SIM_CACHE = {};
views.now = () => {
  const y = lastSeason();
  const s = L.seasons[y];
  const weeks = s.weeks;
  const played = weeks.length;
  const n = Object.keys(s.teams).length;
  const prevY = String(+y - 1);
  const medRec = medianRecords(y);
  // current streak from the regular-season results, newest game first:
  // +n = n straight wins, -n = n straight losses
  const streak = {};
  for (const tid of Object.keys(s.teams)) {
    const res = s.matchups.filter(m => m.a === tid || m.b === tid).sort((a, b) => b.w - a.w)
      .map(m => { const me = m.a === tid ? m.as : m.bs, op = m.a === tid ? m.bs : m.as; return me > op ? 1 : me < op ? -1 : 0; });
    let n = 0;
    for (const r of res) { if (!r || (n && Math.sign(n) !== r)) break; n += r; }
    streak[tid] = n;
  }
  const rows = Object.keys(s.teams).map(tid => {
    const mk = mgrOfTeam(y, tid);
    return {tid, mk, ...s.reg[tid], ...medRec[tid], streak: streak[tid], moves: s.standings[tid]?.moves, div: s.standings[tid]?.division,
      prevFin: L.managers[mk]?.seasons?.[prevY]?.final_rank ?? null,
      titles: L.managers[mk]?.career.titles ?? 0, finq: finishQuality(mk)};
  });
  // division leader: best standings rank in the division (Yahoo's tiebreaks
  // already applied); once the season is final, Yahoo's own champion mark
  const divLead = {};
  for (const r of rows) if (r.div) {
    const cur = divLead[r.div];
    if (s.in_progress ? (!cur || r.reg_rank < s.reg[cur].reg_rank) : isDivChamp(y, r.tid)) divLead[r.div] = r.tid;
  }
  const cols = [
    {h: "#", num: 1, val: r => r.reg_rank},
    {h: "Team", val: r => teamOf(y, r.tid), fmt: r => esc(teamOf(y, r.tid))},
    {h: "Manager", val: r => mname(r.mk), fmt: r => mlink(r.mk)},
    {h: "Div", val: r => r.div || "", fmt: r => `${esc(r.div || "")}${r.div && divLead[r.div] === r.tid
      ? ` <span class="chip ${s.in_progress ? "pos" : "gold"}" data-tip="${s.in_progress ? "Leads the " + esc(r.div) + " division" : esc(r.div) + " division champion"}">${s.in_progress ? "leads" : "champ"}</span>` : ""}`},
    {h: "W-L", num: 1, val: r => r.w + 0.5 * r.t, fmt: r => `<span class="num">${rec(r.w, r.l, r.t)}</span>`},
    {h: "Streak", num: 1, val: r => r.streak, fmt: r => !r.streak ? `<span class="dim">—</span>`
      : `<b class="num ${r.streak > 0 ? "pos" : "neg"}">${r.streak > 0 ? "W" : "L"}${Math.abs(r.streak)}</b>${r.streak >= 3 ? " 🔥" : r.streak <= -3 ? " 🧊" : ""}`},
    {h: "vs median", num: 1, val: r => r.med_w + 0.5 * r.med_t, fmt: r => `<span class="num">${rec(r.med_w, r.med_l, r.med_t)}</span>`},
    {h: "W-L + median", num: 1, val: r => r.cmb_pct, fmt: r => {
      const d = r.reg_rank - r.cmb_rank;
      return `<span class="num"><b>${rec(r.cmb_w, r.cmb_l, r.cmb_t)}</b></span> <span class="dim small">#${r.cmb_rank}${d ? ` <span class="${d > 0 ? "pos" : "neg"}">${d > 0 ? "▲" : "▼"}${Math.abs(d)}</span>` : ""}</span>`;
    }},
    {h: "PF", num: 1, val: r => r.pf, fmt: r => num(r.pf)},
    {h: "PA", num: 1, val: r => r.pa, fmt: r => num(r.pa)},
    {h: "PPG", num: 1, val: r => r.ppg, fmt: r => num(r.ppg)},
    {h: "All-play", num: 1, val: r => r.ap_w / Math.max(r.ap_w + r.ap_l, 1), fmt: r => `<span class="num">${r.ap_w}-${r.ap_l}</span>`},
    {h: "Luck", num: 1, val: r => r.luck, fmt: r => `<span class="${r.luck >= 0 ? "pos" : "neg"}">${plus(r.luck)}</span>`},
    {h: "Weekly highs", num: 1, val: r => r.crowns},
    {h: "Moves", num: 1, val: r => r.moves, fmt: r => int(r.moves)},
    {h: `${prevY} finish`, num: 1, val: r => r.prevFin ?? 99, fmt: r => r.prevFin ? "#" + r.prevFin : `<span class="dim">new</span>`},
    {h: "Titles", num: 1, val: r => r.titles, fmt: r => r.titles ? "🏆".repeat(r.titles) : "—"},
    {h: "Career finish", num: 1, val: r => r.finq ?? -1, fmt: r => r.finq == null ? `<span class="dim">rookie</span>` : num(r.finq, 0) + "%"},
  ];
  const latest = played ? Math.max(...weeks) : null;
  // last finished postseason week: Yahoo's bracket or the league's Sacko Bowl
  const poWeek = Math.max(0, ...s.playoffs.games.filter(g => g.b).map(g => g.week || 0), s.sacko?.through || 0);
  const sched = s.schedule || [];
  const nextWeek = sched.filter(g => g.w > (latest || 0)).map(g => g.w).sort((a, b) => a - b)[0] ?? null;
  const upcoming = nextWeek ? sched.filter(g => g.w === nextWeek) : [];
  const allWeeks = [...new Set(sched.map(g => g.w))].sort((a, b) => a - b);
  const weekLog = [...weeks].sort((a, b) => a - b).map(w => {
    const gr = gameRows().filter(r => r.year === +y && r.week === w);
    const top = gr.reduce((m, r) => r.score > m.score ? r : m, gr[0]);
    const low = gr.reduce((m, r) => r.score < m.score ? r : m, gr[0]);
    return {w, top, low};
  });
  const defaultWeek = nextWeek ?? latest ?? 1;
  // ── projection: simulate the rest of the regular season ──
  const teamsArr = Object.keys(s.teams);
  const playoffTeams = s.settings.playoff_teams || 6;
  const avgPts = played ? s.season_mean_score : (L.seasons[prevY]?.season_mean_score || 115);
  // ── Monte Carlo: play out the rest of the season many times ──
  // Strength is each team's average score this season, nothing else: no
  // Yahoo projections, byes, injuries or rosters. Three kinds of uncertainty
  // ride on top of it, each measured from this league's own 2015-2025 history:
  //   weekly noise    a team's score swings about 18% of the league average
  //                   around its true level from one week to the next
  //   strength error  after g games the true level is only an estimate; that
  //                   uncertainty shrinks as games accumulate
  //   drift           the true level itself wanders (trades, waivers, health)
  //                   by about 1.2% of the league average per week
  // Backtested on 33 season checkpoints this is as accurate as the simpler
  // model it replaced, and it is honest about long shots instead of rounding
  // them to zero.
  const NOISE = 0.18, DRIFT = 0.0124, K = 4;
  const seasonMu = {}, gamesIn = {};
  teamsArr.forEach(tid => {
    const g = s.reg[tid].w + s.reg[tid].l + s.reg[tid].t;
    gamesIn[tid] = g;
    seasonMu[tid] = (g * (s.reg[tid].ppg || 0) + K * avgPts) / (g + K);
  });
  const sigma = NOISE * avgPts;
  let spare = null;
  const gauss = () => {                    // Box-Muller, both halves used
    if (spare !== null) { const v = spare; spare = null; return v; }
    let u = 0, v = 0;
    while (!u) u = Math.random();
    while (!v) v = Math.random();
    const r = Math.sqrt(-2 * Math.log(u)), th = 2 * Math.PI * v;
    spare = r * Math.sin(th);
    return r * Math.cos(th);
  };
  const remaining = sched.filter(g => g.w > (latest || 0)).sort((a, b) => a.w - b.w);
  const SIMS = 20000;

  // what is already settled no matter what happens: a team is out of the
  // playoffs once enough rivals already have more wins than it can reach, and
  // safe from last once some rival cannot catch its current total
  const nowW = {}, maxW = {};
  teamsArr.forEach(t => {
    nowW[t] = s.reg[t].w + 0.5 * s.reg[t].t;
    maxW[t] = nowW[t] + remaining.filter(g => g.a === t || g.b === t).length;
  });
  const settled = {};
  teamsArr.forEach(t => {
    const ahead = teamsArr.filter(u => u !== t && nowW[u] > maxW[t]).length;
    const canCatch = teamsArr.filter(u => u !== t && maxW[u] >= nowW[t]).length;
    const belowForSure = teamsArr.some(u => u !== t && maxW[u] < nowW[t]);
    settled[t] = {out: ahead >= playoffTeams, clinched: canCatch < playoffTeams, safeFromLast: belowForSure};
  });

  // 20,000 seasons takes a moment, so the result is kept for the session and
  // only recomputed when new results arrive
  const simKey = y + ":" + s.matchups.length + ":" + remaining.length;
  const cached = SIM_CACHE[simKey];
  const tally = cached || {};
  if (!cached) teamsArr.forEach(t => tally[t] = {po: 0, seed: Array(playoffTeams).fill(0), last: 0, wins: 0});
  const lvl = {}, w = {}, pf = {};
  for (let i = 0; !cached && i < SIMS; i++) {
    teamsArr.forEach(t => {
      lvl[t] = seasonMu[t] + (sigma / Math.sqrt(gamesIn[t] + K)) * gauss();
      w[t] = nowW[t]; pf[t] = s.reg[t].pf;
    });
    let wk = latest || 0;
    for (const g of remaining) {
      while (wk < g.w) { teamsArr.forEach(t => lvl[t] += DRIFT * avgPts * gauss()); wk++; }
      // each game played out score by score, so tied records break on points
      // for, exactly the way Yahoo breaks them
      const sa = lvl[g.a] + sigma * gauss();
      const sb = lvl[g.b] + sigma * gauss();
      pf[g.a] += sa; pf[g.b] += sb;
      if (sa > sb) w[g.a]++; else w[g.b]++;
    }
    const order = [...teamsArr].sort((a, b) => w[b] - w[a] || pf[b] - pf[a]);
    for (let k = 0; k < playoffTeams; k++) { tally[order[k]].po++; tally[order[k]].seed[k]++; }
    tally[order[order.length - 1]].last++;
    for (const t of teamsArr) tally[t].wins += w[t];
  }
  SIM_CACHE[simKey] = tally;
  const projRows = teamsArr.map(tid => ({tid, mk: mgrOfTeam(y, tid), settled: settled[tid],
    projW: tally[tid].wins / SIMS, po: 100 * tally[tid].po / SIMS,
    seeds: tally[tid].seed.map(c => 100 * c / SIMS), last: 100 * tally[tid].last / SIMS}));
  // a team that is still alive never reads 0%, and one that is not yet in
  // never reads 100%: small numbers get a decimal, settled ones say so
  const pct = (v, alive = true, done = false) => {
    if (!alive) return `<span class="dim">out</span>`;
    if (done) return `<b class="pos">in</b>`;
    if (v <= 0) return "<0.1%";
    if (v < 0.1) return "<0.1%";
    if (v < 1) return v.toFixed(1) + "%";
    if (v >= 99.95) return ">99.9%";
    if (v > 99) return v.toFixed(1) + "%";
    return v.toFixed(0) + "%";
  };
  const totalGames = sched.length ? Math.max(...sched.map(g => g.w)) : 14;
  const bar = (v, color = "var(--accent)") => `<svg width="80" height="10" viewBox="0 0 80 10" style="vertical-align:middle"><rect x="0" y="1" width="${(0.8 * v).toFixed(1)}" height="8" rx="3" fill="${color}" opacity=".8"/></svg>`;
  const projCols = [
    {h: "Team", val: r => teamOf(y, r.tid), fmt: r => `${esc(teamOf(y, r.tid))} <span class="dim small">${mdisp(r.mk)}</span>`},
    {h: "Record", num: 1, val: r => s.reg[r.tid].w + 0.5 * s.reg[r.tid].t, fmt: r => `<span class="num">${rec(s.reg[r.tid].w, s.reg[r.tid].l, s.reg[r.tid].t)}</span>`},
    {h: "Proj. wins", num: 1, val: r => r.projW, fmt: r => `<b class="num">${r.projW.toFixed(1)}</b><span class="dim small">-${(totalGames - r.projW).toFixed(1)}</span>`},
    {h: "Playoffs", num: 1, val: r => r.settled.out ? -1 : r.settled.clinched ? 101 : r.po,
     fmt: r => `${bar(r.settled.out ? 0 : r.settled.clinched ? 100 : r.po)} <span class="num"><b>${pct(r.po, !r.settled.out, r.settled.clinched)}</b></span>`},
    ...Array.from({length: playoffTeams}, (_, k) => ({
      h: `#${k + 1} seed`, num: 1, val: r => r.seeds[k],
      fmt: r => r.seeds[k] < 0.5 ? `<span class="dim">–</span>` : `<span class="${r.seeds[k] >= 25 ? "pos" : ""}">${num(r.seeds[k], 0)}%</span>`,
    })),
    {h: "Last place", num: 1, val: r => r.settled.safeFromLast ? -1 : r.last,
     fmt: r => r.settled.safeFromLast ? `<span class="dim">safe</span>` : `<span class="${r.last >= 15 ? "neg" : ""}">${pct(r.last)}</span>`},
  ];

  // ── the race, four ways ──
  // Same bump chart, four things to rank by. Standings starts from the
  // preseason projected order; the points views start at week 1, since there
  // is nothing to project.
  const RACE_MODES = [
    {k: "standings", h: "Standings", sub: "Where every team actually sat after each week: wins first, points as the tiebreak. Column one is the preseason projected order, so the gap between it and week one is how wrong the projection was."},
    {k: "pf", h: "Points for · season total", sub: "Ranked by total points scored so far, running. Ignores the schedule entirely — this is who has actually put up the most, regardless of who they drew."},
    {k: "pa", h: "Points against · season total", sub: "Ranked by total points allowed, running, fewest at the top. Nobody controls this one. It is the clearest picture of who the schedule has been kind to."},
    {k: "week", h: "Points that week", sub: "Ranked by that week's score alone, nothing cumulative. Spiky by design: this is the week-to-week whiplash that cumulative charts smooth away."},
  ];
  const raceSVG = (mode) => {
    const withProj = mode === "standings";
    const labels = withProj ? ["Proj"] : [];
    const ranks = [];
    const vals = [];
    if (withProj) {
      const projOrder = [...projRows].sort((a, b) => b.projW - a.projW || b.po - a.po);
      const pr = {}; projOrder.forEach((r, i) => pr[r.tid] = i + 1);
      ranks.push(pr);
      vals.push(Object.fromEntries(teamsArr.map(t => [t, "projected"])));
    }
    const cum = {};
    teamsArr.forEach(t => cum[t] = {w: 0, l: 0, t: 0, pf: 0, pa: 0});
    for (const wk of [...weeks].sort((a, b) => a - b)) {
      labels.push("Wk " + wk);
      const wkPts = {};
      for (const m of s.matchups.filter(m => m.w === wk)) {
        cum[m.a].pf += m.as; cum[m.b].pf += m.bs;
        cum[m.a].pa += m.bs; cum[m.b].pa += m.as;
        wkPts[m.a] = m.as; wkPts[m.b] = m.bs;
        if (m.as > m.bs) { cum[m.a].w++; cum[m.b].l++; }
        else if (m.bs > m.as) { cum[m.b].w++; cum[m.a].l++; }
        else { cum[m.a].t++; cum[m.b].t++; }
      }
      const metric = t => mode === "pf" ? cum[t].pf : mode === "pa" ? cum[t].pa : (wkPts[t] ?? 0);
      const order = mode === "standings"
        ? [...teamsArr].sort((a, b) => (cum[b].w + 0.5 * cum[b].t) - (cum[a].w + 0.5 * cum[a].t) || cum[b].pf - cum[a].pf)
        : mode === "pa"
          ? [...teamsArr].sort((a, b) => metric(a) - metric(b))   // fewest against ranks first
          : [...teamsArr].sort((a, b) => metric(b) - metric(a));
      const r = {}; order.forEach((t, i) => r[t] = i + 1);
      ranks.push(r);
      const v = {};
      for (const t of teamsArr) {
        v[t] = mode === "standings" ? rec(cum[t].w, cum[t].l, cum[t].t) + ", " + num(cum[t].pf) + " pts"
          : mode === "pa" ? num(cum[t].pa) + " allowed"
          : mode === "week" ? (wkPts[t] == null ? "bye" : num(wkPts[t]) + " pts")
          : num(cum[t].pf) + " pts";
      }
      vals.push(v);
    }
    const W = 700, rowH = 24, padL = 46, padR = 200, padT = 16, padB = 34;
    const H = padT + rowH * n + padB;
    const plotR = W - padR;
    const X = i => padL + i * (plotR - padL) / Math.max(ranks.length - 1, 1);
    const Y = r => padT + (r - 1) * rowH + rowH / 2;
    const frame = `<rect x="${padL - 8}" y="${padT - 6}" width="${plotR - padL + 16}" height="${rowH * n + 12}" rx="8" fill="none" stroke="var(--ink-3)" stroke-opacity=".5"/>`;
    const grid = Array.from({length: n}, (_, i) =>
        `<line x1="${padL}" x2="${plotR}" y1="${Y(i + 1).toFixed(1)}" y2="${Y(i + 1).toFixed(1)}" stroke="var(--line)" stroke-dasharray="3 4"/>`).join("")
      + ranks.map((_, k) =>
        `<line x1="${X(k).toFixed(1)}" x2="${X(k).toFixed(1)}" y1="${padT}" y2="${(padT + rowH * n).toFixed(1)}" stroke="var(--ink-3)" stroke-opacity=".35" stroke-dasharray="2 5"/>`).join("");
    const yl = Array.from({length: n}, (_, i) =>
      `<text x="${padL - 14}" y="${(Y(i + 1) + 3.5).toFixed(1)}" text-anchor="end" style="font-family:var(--font);font-size:10.5px;font-weight:600;fill:var(--ink-2)">#${i + 1}</text>`).join("");
    const xl = ranks.map((_, k) =>
      `<text x="${X(k).toFixed(1)}" y="${H - 10}" text-anchor="middle" style="font-family:var(--font);font-size:11.5px;font-weight:650;fill:var(--ink-2)">${labels[k]}</text>`).join("");
    const lines = teamsArr.map((t, i) => {
      const color = `hsl(${Math.round(i * 360 / n)} 55% 45%)`;
      const d = ranks.map((r, k) => (k ? "L" : "M") + X(k).toFixed(1) + " " + Y(r[t]).toFixed(1)).join("");
      const last = ranks[ranks.length - 1][t];
      const dots = ranks.map((r, k) => `<circle cx="${X(k).toFixed(1)}" cy="${Y(r[t]).toFixed(1)}" r="${k === ranks.length - 1 ? 4 : 2.6}" fill="${color}" stroke="transparent" stroke-width="9" data-tip="${esc(teamOf(y, t))} — ${labels[k]}: #${r[t]}${vals[k] && vals[k][t] ? " · " + esc(vals[k][t]) : ""}"/>`).join("");
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" opacity=".9"/>${dots}
        <text x="${(X(ranks.length - 1) + 10).toFixed(1)}" y="${(Y(last) + 3.5).toFixed(1)}" style="font-family:var(--font);font-size:11px;fill:var(--ink)">${esc(teamOf(y, t).slice(0, 24))}</text>`;
    }).join("");
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:${W}px;min-width:540px;height:auto;display:block">${frame}${grid}${yl}${xl}${lines}</svg>`;
  };
  const bumpChart = `<h2 class="section-head">The race <span class="spacer"></span>
    <select id="raceMode" class="ctl">${RACE_MODES.map((m, i) => `<option value="${m.k}" ${i ? "" : "selected"}>${m.h}</option>`).join("")}</select></h2>
    ${RACE_MODES.map((m, i) => `<p class="sub race-sub" data-race="${m.k}" ${i ? "hidden" : ""}>${m.sub} Hover a dot for the exact spot.</p>`).join("")}
    <div class="card" style="overflow-x:auto">${RACE_MODES.map((m, i) => `<div data-race="${m.k}" ${i ? "hidden" : ""}>${raceSVG(m.k)}</div>`).join("")}</div>`;

  const leader = played ? rows.find(r => r.reg_rank === 1) : null;
  const yearRows = played ? gameRows().filter(r => r.year === +y) : [];
  const topWeek = yearRows.length ? yearRows.reduce((m, r) => r.score > m.score ? r : m, yearRows[0]) : null;
  return `
  <p class="kicker">${y} · ${s.in_progress ? (played ? (poWeek > latest ? "playoffs · " : "") + "through week " + Math.max(latest, poWeek) : "season underway") : "final"}</p>
  <h1>This Season</h1>
  <p class="sub">${n} teams · ${esc(pprFmt(s.settings.ppr))} PPR · ${s.settings.playoff_teams ?? "?"}-team playoffs from week ${s.settings.playoff_start ?? "?"}.
    ${played ? `League weekly average so far: ${num(s.season_mean_score)}.` : "Drafted and ready — first results land once week 1 wraps up Monday night."}</p>
  <h2 class="section-head" style="margin-top:20px">Matchups <span class="spacer"></span>
    <select id="nowWeek" class="ctl">${allWeeks.map(w => `<option value="${w}" ${w === defaultWeek ? "selected" : ""}>Week ${w}${weeks.includes(w) ? " · final" : w === nextWeek ? " · up next" : ""}</option>`).join("")}</select></h2>
  <div id="nowWeekBox"></div>
  <div class="statrow">
    <div class="stat"><div class="v num">${played}</div><div class="l">Weeks completed</div></div>
    <div class="stat"><div class="v num">${s.matchups.length}</div><div class="l">Games played</div></div>
    ${leader ? `<div class="stat green"><div class="v">${esc(teamOf(y, leader.tid))}</div><div class="l">Current leader — ${rec(leader.w, leader.l, leader.t)}, ${mdisp(mgrOfTeam(y, leader.tid))}</div></div>` : ""}
    ${topWeek ? `<div class="stat gold"><div class="v num">${num(topWeek.score)}</div><div class="l">Highest week so far — ${esc(topWeek.team)}, wk ${topWeek.week}</div></div>` : ""}
  </div>
  <h2>${!played ? "The field" : remaining.length ? "Standings so far" : "Final regular-season standings"} <span class="dim small">with career résumés</span></h2>
  ${table(cols, rows, {sortCol: played ? 0 : 1, sortDir: 1})}
  <p class="legend"><span>“Streak” = current run of straight wins (W) or losses (L).</span><span>“vs median” = a second game each week against the league's middle score.</span><span>“W-L + median” = your record if both games counted, and where that would rank you.</span><span>“All-play” = record if you'd played every team every week.</span><span>“Luck” = wins minus deserved wins from all-play.</span></p>
  <p class="note" style="margin-top:10px"><b>W-L + median</b> is the standings under a two-games-a-week format: your real matchup plus a game against the median score of the whole league that week. Beat the median and you bank a second win; fall short and you eat a second loss. It halves the damage a brutal schedule can do, because half your games are against the same opponent as everyone else. ▲ and ▼ show how many places you'd move against the real table${rows.some(r => r.cmb_t) ? "; a tie only happens when a score lands exactly on the median" : ""}.</p>
  <p class="note" style="margin-top:8px"><b>Career finish</b> is a manager's average finishing position across every season they've played, rescaled so the 8-, 10-, 12-, and 14-team eras compare fairly: <b>100%</b> = won the title, <b>0%</b> = finished last, <b>50%</b> = dead middle of the pack. Finishing 3rd of 12 scores 82%; 3rd of 8 scores 71% — same trophy shelf, different degree of difficulty. The Titles and “${prevY} finish” columns are single facts — how many rings, where you ended last year. Career finish is the average of every year. Rookies have no history yet.</p>
  <p class="note" style="margin-top:8px"><b>Luck</b> compares your real record to your <b>all-play</b> record — what you'd be if you played every team every week. Post the 3rd-best score of 14 and you go 11-2 in all-play that week whether your actual opponent beat you or not. Scale that to real games and you get the wins your scores <em>deserved</em>; Luck is actual wins minus deserved wins. <b>+2.0</b> means the schedule handed you two wins your scoring didn't earn; <b>−2.0</b> means you kept drawing the week's hottest team. It's the difference between a good team and a good draw.</p>
  ${played ? divisionHTML(y) : ""}
  ${weekLog.length ? `<h2>Weekly punishment log <span class="dim small">lowest score each week</span></h2>
  <div class="tablewrap"><table><thead><tr><th class="num">Week</th><th>🧊 Lowest scorer</th><th class="num">Pts</th><th>✦ Top scorer</th><th class="num">Pts</th></tr></thead>
  <tbody>${weekLog.map(e => `<tr><td class="num">${e.w}</td><td>${esc(e.low.team)} <span class="dim small">${mdisp(e.low.mk)}</span></td><td class="num neg">${num(e.low.score)}</td><td>${esc(e.top.team)} <span class="dim small">${mdisp(e.top.mk)}</span></td><td class="num pos">${num(e.top.score)}</td></tr>`).join("")}</tbody></table></div>` : ""}
  ${played ? hardLuckHTML(y) : ""}
  ${played ? guillotineHTML(y) : ""}
  ${remaining.length ? `<h2>Playoff odds <span class="dim small">projected</span></h2>
  <p class="sub">${SIMS.toLocaleString()} simulated finishes of the remaining ${remaining.length} regular-season games, each played out score by score so tied records break on points for, the way Yahoo breaks them. Team strength is simply each team's average score this season — no projections, byes or injuries. On top of that the simulation carries three kinds of uncertainty, each measured from this league's own history: weekly swings, doubt about how good a team really is after only a few games, and teams genuinely getting better or worse as the season goes on. ${played ? "" : "With no games played yet, every team starts equal."} ${played >= 2 ? "" : "These firm up meaningfully once about two weeks are in the books."}</p>
  ${table(projCols, projRows, {sortCol: 3, sortDir: -1})}` : ""}
  ${(() => {
    if (!played) return "";
    // a season with its own Sacko Bowl shows that in place of Yahoo's consolation bracket
    const sacko = sackoHTML(y);
    if (!s.in_progress) return sacko + scorathonHTML(y);
    const odds = remaining.length ? Object.fromEntries(projRows.map(r => [r.tid, r.settled.out ? 0 : r.settled.clinched ? 100 : r.po])) : {};
    // once a playoff game has been played, show the bracket as it stands
    const np = s.settings.playoff_teams || 6;
    const bracket = s.playoffs.games.some(g => g.b) ? `
  <h2>The playoff bracket <span class="dim small">${np}-team bracket · through week ${Math.max(...s.playoffs.games.filter(g => g.b).map(g => g.week || 0))}</span></h2>
  <p class="sub">The bracket as it stands, straight from Yahoo. Winners are in bold, and games still to be played show no score.</p>
  ${bracketHTML(y, true)}` : projectedBracketHTML(y, odds);
    return bracket + (sacko || projectedBracketHTML(y, odds, true)) + scorathonHTML(y);
  })()}
  ${played ? rosterHTML(y) : ""}
  ${bumpChart}

  ${(() => {
    const dv = s.draft_value;
    if (!dv || !dv.rows.length) return "";
    if (!played) return `<h2>Draft report card</h2>
      <p class="sub">Best and worst picks of the ${y} draft, ranked by what each pick returned against what its slot deserved. Unlocks once week 1 is final — until every team has played, the board is just a list of who kicked off first.</p>`;
    const rows = [...dv.rows].sort((a, b) => b.value - a.value);
    const cols = flip => [
      {h: "Pick", num: 1, val: r => r.overall, fmt: r => `<span class="num">${r.round}.${String(r.pick).padStart(2, "0")}</span> <span class="dim small">#${r.overall}</span>`},
      {h: "Player", val: r => r.player, fmt: r => `<b>${esc(r.player)}</b> <span class="dim small">${esc(r.pos)}</span>`},
      {h: "Manager", val: r => mname(mgrOfTeam(y, r.tid)), fmt: r => mlink(mgrOfTeam(y, r.tid))},
      {h: "Pts", num: 1, val: r => r.pts, fmt: r => num(r.pts, 1)},
      {h: "Over wire", num: 1, val: r => r.vorp, fmt: r => r.vorp > 0 ? `+${num(r.vorp, 1)}` : `<span class="dim">0.0</span>`},
      {h: "Slot deserved", num: 1, val: r => r.expected, fmt: r => `<span class="dim">${r.expected > 0 ? "+" : ""}${num(r.expected, 1)}</span>`},
      {h: "Value", num: 1, val: r => r.value, fmt: r => `<b class="${r.value >= 0 ? "pos" : "neg"}">${r.value > 0 ? "+" : ""}${num(r.value, 1)}</b>`},
      {h: "Pts rank", num: 1, val: r => r.pts_rank, fmt: r => `<span class="dim small">${r.pts_rank} of ${dv.n}</span>`},
    ];
    return `<h2>Draft report card <span class="dim small">value over draft slot</span></h2>
    <p class="sub">Two steps, both position-fair. First, every player is measured <b>over replacement</b>: his points minus what the waiver wire offered at his position (the average of the three best undrafted players there). A kicker who scored 16 when the free ones scored 13 earned +3, not +16; a 14th-round QB isn't a steal just because QBs outscore receivers; and anyone trailing the wire is worth 0 — you'd just drop him. Then the slot bar: sort all ${dv.n} drafted players by that number, and the 12th-best is what pick 12 was worth. <b>Value</b> = over-replacement minus the slot bar. It's zero-sum, so every steal is somebody else's bust${played < 4 ? " — and this early, one big week or one injury swings it, so read it as a snapshot" : ""}.</p>
    <h3>🟢 Ten best picks</h3>
    ${table(cols(), rows.slice(0, 10), {sortCol: 6, sortDir: -1})}
    <h3>🔴 Ten worst picks</h3>
    ${table(cols(), rows.slice(-10).reverse(), {sortCol: 6, sortDir: 1})}
    <p class="legend"><span>Waiver-wire replacement level: ${["QB", "RB", "WR", "TE", "K", "DEF"].filter(p => dv.replacement && p in dv.replacement).map(p => `${p} ${num(dv.replacement[p], 1)}`).join(" · ")}.</span>
    <span>“Over wire” = points above that replacement level (0 = no better than a free agent). “Slot deserved” = the Nth-best over-wire figure among drafted players, N = overall pick.</span>
    <span>Players dropped after the draft still count for whoever drafted them.</span></p>`;
  })()}
  ${played ? draftRankHTML(y, Math.max(latest || 0, poWeek)) : ""}

  <h2>The ${y} draft <span class="dim small">round 1</span></h2>
  ${(() => {
    const r1 = s.draft.picks.filter(p => p[1] === 1);
    return r1.length ? `<div class="tablewrap"><table><thead><tr><th class="num">Pick</th><th>Player</th><th>Team</th><th>Manager</th></tr></thead>
      <tbody>${r1.map(p => `<tr><td class="num">${p[2]}</td><td>${esc(p[4])}</td><td>${esc(teamOf(y, p[3]))}</td><td>${mlink(mgrOfTeam(y, p[3]))}</td></tr>`).join("")}</tbody></table></div>` : `<p class="dim">No draft data.</p>`;
  })()}
  <p class="small" style="margin-top:14px"><a class="chip plain" href="#/season/${y}">Full ${y} season page →</a> &nbsp;<a class="chip plain" href="#/draft?y=${y}">${y} draft board →</a></p>`;
};

// Every team's draft, graded on what its picks have scored so far: the sum of
// the report card's per-pick Value (points over the waiver wire, minus what
// each draft slot should have returned). Drafted players with no season stats
// sit below the wire at slots worth nothing, so they add nothing either way.
function draftRankHTML(y, throughWeek) {
  const s = L.seasons[y], dv = s.draft_value;
  if (!dv || !dv.rows.length) return "";
  const by = {};
  for (const r of dv.rows) (by[r.tid] = by[r.tid] || []).push(r);
  const nPicks = {};
  for (const pk of s.draft.picks) nPicks[pk[3]] = (nPicks[pk[3]] || 0) + 1;
  const sum = (a, f) => a.reduce((t, r) => t + f(r), 0);
  const rows = Object.keys(by).map(tid => {
    const picks = by[tid];
    const best = picks.reduce((m, r) => r.value > m.value ? r : m, picks[0]);
    const worst = picks.reduce((m, r) => r.value < m.value ? r : m, picks[0]);
    return {tid, team: teamOf(y, tid), mk: mgrOfTeam(y, tid), value: sum(picks, r => r.value), vorp: sum(picks, r => r.vorp),
      slot: sum(picks, r => r.expected), hits: picks.filter(r => r.value > 0).length, n: nPicks[tid] || picks.length, best, worst,
      seed: s.reg[tid] ? s.reg[tid].reg_rank : null};
  }).sort((a, b) => b.value - a.value);
  rows.forEach((r, i) => { r.rank = i + 1; });
  const signed = v => `<b class="${v >= 0 ? "pos" : "neg"}">${v > 0 ? "+" : ""}${num(v, 1)}</b>`;
  const pick = r => `${esc(r.player)} <span class="dim small">rd ${r.round}, ${r.value > 0 ? "+" : ""}${num(r.value, 1)}</span>`;
  const top = rows[0], last = rows[rows.length - 1];
  return `<h2>Draft rankings <span class="dim small">every team's draft, graded on the season${throughWeek ? ` through week ${throughWeek}` : ""}</span></h2>
  <div class="statrow">
    <div class="stat green"><div class="v">${esc(top.team)}</div><div class="l">Best draft — ${top.value > 0 ? "+" : ""}${num(top.value, 1)}, ${mdisp(top.mk)}</div></div>
    <div class="stat"><div class="v">${esc(last.team)}</div><div class="l">Worst draft — ${num(last.value, 1)}, ${mdisp(last.mk)}</div></div>
  </div>
  <p class="sub"><b>Draft value</b> adds up the Value column of the report card above for all of a team's picks: the points its picks scored over the waiver wire, minus what its draft slots should have returned. Above zero means the team got more from its picks than its draft position deserved. It adds up to zero across the league.</p>
  ${table([
    {h: "#", num: 1, val: r => r.rank},
    {h: "Team", val: r => r.team, fmt: r => `${esc(r.team)} <span class="dim small">${mdisp(r.mk)}</span>`},
    {h: "Draft value", num: 1, val: r => r.value, fmt: r => signed(r.value)},
    {h: "Hits", num: 1, val: r => r.hits, fmt: r => `${r.hits} <span class="dim small">of ${r.n}</span>`},
    {h: "Best pick", val: r => r.best.value, fmt: r => pick(r.best)},
    {h: "Worst pick", val: r => r.worst.value, fmt: r => pick(r.worst)},
    {h: "Seed", num: 1, val: r => r.seed ?? 99, fmt: r => r.seed ?? "—"},
  ], rows, {sortCol: 0, sortDir: 1})}
  <p class="legend"><span>“Hits” = picks that returned more than their draft slot deserved.</span><span>Best and worst pick show the round and that pick's value.</span><span>Players count for the team that drafted them, even if they were dropped or traded later.</span><span>“Seed” = regular-season finish.</span></p>`;
}

views.seasons = () => `
  <p class="kicker">Archive</p>
  <h1>Seasons</h1>
  <div class="grid cols-3" style="margin-top:18px">
  ${[...years()].reverse().map(y => {
    const s = L.seasons[y];
    const pod = s.playoffs.podium;
    const name = s.settings.league_name || L.league.name;
    return `<a class="card" href="#/season/${y}">
      <div class="kicker">${y}${name !== "The Excellent Gentlemen" ? " · " + esc(name) : ""}</div>
      <h3 style="margin:6px 0 2px">${s.in_progress ? "🏈 In progress" : "🏆 " + esc(pod[0] ? teamOf(y, pod[0]) : "?")}</h3>
      <p class="dim small" style="margin:2px 0 8px">${s.in_progress ? (s.weeks.length ? "through week " + Math.max(...s.weeks) : "drafted — awaiting week 1") : (pod[0] ? mdisp(mgrOfTeam(y, pod[0])) : "")}</p>
      <span class="chip plain">${Object.keys(s.teams).length} teams</span>
      <span class="chip plain">${esc(pprFmt(s.settings.ppr))} PPR</span>
    </a>`;
  }).join("")}
  </div>`;

// The championship bracket from Yahoo's Playoffs tab. With live = true it is
// drawn as it stands part-way through: finished games, then the games Yahoo
// has already paired up (no scores yet), then placeholders for what is left.
function bracketHTML(y, live = false) {
  const s = L.seasons[y];
  const games = s.playoffs.games.concat(live ? (s.playoffs.upcoming || []) : []);
  if (!games.length) return `<p class="dim">No bracket data.</p>`;
  const main = ["Quarterfinal", "Semifinal", "Final"];
  const side = g => {
    const win = g.sA != null && g.sB != null ? (g.sA > g.sB ? "a" : "b") : null;
    const row = (seed, tid, sc, w) => `<div class="side ${w ? "win" : ""}">
      <span class="seed num">${seed ?? ""}</span><span class="t">${esc(teamOf(y, tid))}</span>
      <span class="s">${sc != null ? num(sc) : g.b ? "" : "Bye"}</span></div>`;
    let h = row(g.seedA, g.a, g.sA, win === "a");
    if (g.b) h += row(g.seedB, g.b, g.sB, win === "b");
    return `<div class="game">${h}</div>`;
  };
  const tbd = (a, b) => `<div class="game">${[a, b].map(x =>
    `<div class="side"><span class="seed"></span><span class="t dim small">${x}</span><span class="s"></span></div>`).join("")}</div>`;
  const of = g => `${g.seedA}/${g.seedB}`;
  const first = main.findIndex(r => games.some(g => g.round === r));
  const cols = [];
  let prev = null, prevWk = null;
  main.forEach((r, i) => {
    const gs = games.filter(g => g.round === r);
    if (!gs.length && !(live && first >= 0 && i > first)) return;
    const wk = gs.find(g => g.week)?.week ?? (prevWk ? prevWk + 1 : null);
    // a round Yahoo has not paired up yet: one game per two entries in the round before
    let body = gs.map(side).join("");
    if (!gs.length && prev) {
      const feed = prev.map(g => g.b ? `Winner of ${of(g)}` : esc(teamOf(y, g.a)));
      body = "";
      for (let j = 0; j + 1 < feed.length; j += 2) body += tbd(feed[j], feed[j + 1]);
      if (!body) return;
    }
    cols.push(`<div class="round"><div class="round-title">${r}${wk ? " · wk " + wk : ""}</div>${body}</div>`);
    prev = gs.length ? gs : null; prevWk = wk;
  });
  const cons = games.filter(g => /Place Game/.test(g.round));
  const title = g => `<div class="round-title" style="font-size:10.5px;margin-bottom:3px">${esc(g.round)}${live && g.week ? " · wk " + g.week : ""}</div>`;
  let consBody = cons.map(g => `<div>${title(g)}${side(g)}</div>`).join("");
  // semifinal losers meet for 3rd in the final week
  const semis = games.filter(g => g.round === "Semifinal" && g.b);
  if (live && semis.length === 2 && !cons.some(g => g.round === "3rd Place Game") && !games.some(g => g.round === "Final")) {
    const wk = semis[0].week ? semis[0].week + 1 : null;
    consBody += `<div>${title({round: "3rd Place Game", week: wk})}${tbd(`Loser of ${of(semis[0])}`, `Loser of ${of(semis[1])}`)}</div>`;
  }
  if (consBody) cols.push(`<div class="round"><div class="round-title">${live ? "Placement games" : "Consolations"}</div>${consBody}</div>`);
  return `<div class="bracket">${cols.join("")}</div>`;
}

// Roster rankings: every team's best player at each starting slot, shown as
// his positional rank on season fantasy points (RB4, WR17...). Not who actually
// started — byes shuffle that — just the best the roster has at each spot.
// FLEX is the best RB/WR/TE left over. Ranked by the average of those
// positional ranks, or by any one position group via the pills.
const ROSTER_SLOTS = [["QB", "QB"], ["RB1", "RB"], ["RB2", "RB"], ["WR1", "WR"], ["WR2", "WR"], ["WR3", "WR"],
  ["TE", "TE"], ["FLEX", null], ["DEF", "DEF"], ["K", "K"]];
const ROSTER_MODES = [
  ["all", "All slots", null, "Avg rank"],
  ["QB", "QB", ["QB"], "QB rank"],
  ["RB", "2 RBs", ["RB1", "RB2"], "Avg RB rank"],
  ["WR", "3 WRs", ["WR1", "WR2", "WR3"], "Avg WR rank"],
  ["TE", "TE", ["TE"], "TE rank"],
  ["FLEX", "FLEX", ["FLEX"], "FLEX rank"],
  ["DEF", "DEF", ["DEF"], "DEF rank"],
  ["K", "K", ["K"], "K rank"],
  ["pts", "Season points", null, "Pts"],
];
let rosterMode = "all";
const EMPTY_SLOT = 200;                          // an empty slot counts as rank 200
function rosterRows(y) {
  const s = L.seasons[y], R = s.rosters || {};
  return Object.keys(s.teams).filter(t => R[t]).map(tid => {
    const left = R[tid].map(([pos, rank, n, pts, gp]) => ({pos, rank, n, pts, gp})).sort((a, b) => b.pts - a.pts || a.rank - b.rank);
    const take = pos => {
      const i = left.findIndex(p => pos ? p.pos === pos : ["RB", "WR", "TE"].includes(p.pos));
      return i < 0 ? null : left.splice(i, 1)[0];
    };
    const got = {};
    for (const [slot, pos] of ROSTER_SLOTS) if (pos) got[slot] = take(pos);
    got.FLEX = take(null);          // filled last, from whatever is left
    const rk = k => got[k] ? got[k].rank : EMPTY_SLOT;
    const avg = keys => keys.reduce((a, k) => a + rk(k), 0) / keys.length;
    const total = ROSTER_SLOTS.reduce((a, [k]) => a + (got[k] ? got[k].pts : 0), 0);
    return {tid, got, total, avg, avgAll: avg(ROSTER_SLOTS.map(x => x[0]))};
  });
}
function rosterTableHTML(y) {
  const s = L.seasons[y];
  const mode = ROSTER_MODES.find(m => m[0] === rosterMode) || ROSTER_MODES[0];
  const rows = rosterRows(y);
  const keys = mode[2] || ROSTER_SLOTS.map(x => x[0]);
  for (const r of rows) r.score = mode[0] === "pts" ? -r.total : r.avg(keys);
  [...rows].sort((a, b) => a.score - b.score || b.total - a.total).forEach((r, i, arr) =>
    r.rank = i && arr[i - 1].score === r.score && arr[i - 1].total === r.total ? arr[i - 1].rank : i + 1);
  // within each column: the three best and three worst slots get a tint
  const tint = {};
  for (const [k] of ROSTER_SLOTS) {
    const v = rows.map(r => r.got[k] ? r.got[k].pts : -1).sort((a, b) => b - a);
    for (const r of rows) {
      const x = r.got[k] ? r.got[k].pts : -1;
      tint[r.tid + k] = x >= v[2] ? "pos" : x <= v[v.length - 3] ? "neg" : "plain";
    }
  }
  const inMode = k => mode[2] && mode[2].includes(k);
  const cell = (r, k) => {
    const p = r.got[k];
    if (!p) return `<span class="dim">—</span>`;
    const tag = `<span class="chip ${tint[r.tid + k]}" data-tip="${esc(p.n)} · ${num(p.pts)} pts in ${p.gp} games">${p.pos}${p.rank}</span>`;
    return inMode(k) ? `<b style="outline:2px solid var(--accent);outline-offset:1px;border-radius:99px;display:inline-block">${tag}</b>` : tag;
  };
  const f1 = v => v >= EMPTY_SLOT ? "—" : (Math.round(v * 10) / 10).toFixed(Number.isInteger(v) ? 0 : 1);
  const cols = [
    {h: "#", num: 1, val: r => -r.rank, fmt: r => `<b>${r.rank}</b>`},
    {h: "Team", val: r => teamOf(y, r.tid), fmt: r => `${esc(teamOf(y, r.tid))} <span class="dim small">${mdisp(mgrOfTeam(y, r.tid))}</span>`},
    {h: "Record", num: 1, val: r => s.reg[r.tid].w + 0.5 * s.reg[r.tid].t, fmt: r => `<span class="num">${rec(s.reg[r.tid].w, s.reg[r.tid].l, s.reg[r.tid].t)}</span>`},
  ];
  if (mode[2] && mode[2].length > 1) cols.push({h: mode[3], num: 1, val: r => -r.score, fmt: r => `<b class="num">${f1(r.score)}</b>`});
  cols.push(...ROSTER_SLOTS.map(([k]) => ({h: k, num: 1, val: r => r.got[k] ? r.got[k].pts : -1, fmt: r => cell(r, k)})));
  cols.push({h: "Avg rank", num: 1, val: r => -r.avgAll, fmt: r => mode[0] === "all" ? `<b class="num">${f1(r.avgAll)}</b>` : `<span class="num">${f1(r.avgAll)}</span>`});
  cols.push({h: "Pts", num: 1, val: r => r.total, fmt: r => mode[0] === "pts" ? `<b class="num">${num(r.total)}</b>` : `<span class="num">${num(r.total)}</span>`});
  return `<div class="pill-tabs"><span class="dim small" style="align-self:center">Rank by</span>${ROSTER_MODES.map(m =>
    `<button class="${m[0] === mode[0] ? "on" : ""}" onclick="__rosterBy('${m[0]}')">${m[1]}</button>`).join("")}</div>
  ${table(cols, rows, {sortCol: 0, sortDir: -1})}`;
}
window.__rosterBy = m => {
  rosterMode = m;
  const box = document.getElementById("rosterBox");
  if (box) box.innerHTML = rosterTableHTML(box.dataset.y);
};
function rosterHTML(y) {
  const s = L.seasons[y];
  if (!s.rosters) return "";
  const rows = rosterRows(y).sort((a, b) => a.avgAll - b.avgAll);
  if (!rows.length) return "";
  const wk = Math.max(0, ...s.matchups.map(m => m.w));
  const best = rows[0], worst = rows[rows.length - 1];
  return `
  <h2>Roster rankings <span class="dim small">best player at every slot${wk ? `, ranked through week ${wk}` : ""}</span></h2>
  <p class="sub">Each team's top-ranked player at every starting spot, whoever actually started. The tag is his rank at his position on season fantasy points: RB4 is the fourth-highest-scoring running back in football. FLEX is the best RB, WR or TE left after the others are filled. Teams are ranked on the average of those ten positional ranks, lower is better; use the buttons to rank on one position group instead. Hover or tap a tag for the player. Deepest on paper: <b>${esc(teamOf(y, best.tid))}</b>. Thinnest: <b>${esc(teamOf(y, worst.tid))}</b>.</p>
  <div id="rosterBox" data-y="${y}">${rosterTableHTML(y)}</div>
  <p class="legend"><span><span class="chip pos">green</span> top three in that column</span><span><span class="chip neg">red</span> bottom three</span><span>Ranks use season totals, so a guy who missed games ranks lower. The FLEX counts at his own positional rank.</span></p>`;
}

// "If the playoffs started today": seeds straight from the current standings,
// laid out the way Yahoo runs this league's bracket (fixed, no reseeding — the
// 1 seed meets the 4/5 winner, the 2 seed the 3/6 winner, as in 2024 and 2025).
function projectedBracketHTML(y, odds = {}, consolation = false) {
  const s = L.seasons[y];
  const np = s.settings.playoff_teams || 6;
  const start = s.settings.playoff_start;
  // regular season over: the seeds are final, not "if it started today"
  const set = !!start && Math.max(0, ...s.matchups.map(m => m.w)) >= start - 1;
  const ranked = Object.keys(s.teams).filter(t => s.reg[t].reg_rank).sort((a, b) => s.reg[a].reg_rank - s.reg[b].reg_rank);
  // Yahoo's consolation bracket is the next block of seeds below the playoff
  // line (7-12 here), run in exactly the same fixed format; anyone below that sits out.
  const off = consolation ? np : 0;
  const n = consolation ? Math.min(np, ranked.length - np) : np;
  if (n < 2 || ranked.length < off + n) return "";
  const seedTid = k => ranked[off + k - 1];
  const sd = k => off + k;                       // the seed number Yahoo shows
  const ord = v => v + (v % 100 >= 11 && v % 100 <= 13 ? "th" : ({1: "st", 2: "nd", 3: "rd"}[v % 10] || "th"));
  let size = 2; while (size < n) size *= 2;
  // standard fixed pairings, e.g. size 8 -> 1v8, 4v5, 3v6, 2v7
  let order = [1, 2];
  while (order.length < size) order = order.flatMap(x => [x, order.length * 2 + 1 - x]);
  const pairs = [];
  for (let i = 0; i < order.length; i += 2) pairs.push([order[i], order[i + 1]]);
  // bottom half drawn upside down so the 2 seed sits at the foot of the bracket
  pairs.splice(pairs.length / 2, pairs.length / 2, ...pairs.slice(pairs.length / 2).reverse());
  const names = [consolation ? ord(off + 1) + " place game" : "Final", "Semifinal", "Quarterfinal", "Round of 16"];
  const rounds = Math.log2(size);
  const r = s.reg;
  const team = k => {
    const t = seedTid(k);
    const o = odds[t];
    return `<div class="side"><span class="seed num">${sd(k)}</span><span class="t">${esc(teamOf(y, t))}
      <span class="dim small">${mdisp(mgrOfTeam(y, t))}</span></span>
      <span class="s small"><span class="num">${rec(r[t].w, r[t].l, r[t].t)}</span>${o != null ? ` <span class="dim">· ${o >= 99.5 ? ">99" : o < 1 ? "<1" : o.toFixed(0)}%</span>` : ""}</span></div>`;
  };
  const tbd = label => `<div class="side"><span class="seed"></span><span class="t dim small">${label}</span><span class="s"></span></div>`;
  const bye = `<div class="side"><span class="seed"></span><span class="t dim small">Bye</span><span class="s"></span></div>`;
  // slot labels carried round to round: a seed number, or "Winner of 4/5"
  let slots = pairs;
  const cols = [];
  for (let k = 0; k < rounds; k++) {
    const wk = start ? start + k : null;
    const games = slots.map(([a, b]) => {
      const side = x => typeof x === "number" ? (x <= n ? team(x) : bye) : tbd(x);
      return `<div class="game">${side(a)}${side(b)}</div>`;
    });
    cols.push(`<div class="round"><div class="round-title">${names[rounds - 1 - k]}${wk ? " · wk " + wk : ""}</div>${games.join("")}</div>`);
    // what advances: a seed facing a bye goes straight through
    const rn = names[rounds - 1 - k];
    const adv = slots.map(([a, b], i) => typeof a === "number" && typeof b === "number"
      ? (b > n ? a : a > n ? b : `Winner of ${sd(a)}/${sd(b)}`)
      : slots.length === 2 ? `${i ? "Bottom" : "Top"} ${rn.toLowerCase()} winner` : `${rn} ${i + 1} winner`);
    if (adv.length < 2) break;
    slots = [];
    for (let i = 0; i < adv.length; i += 2) slots.push([adv[i], adv[i + 1]]);
  }
  // the placement games Yahoo runs alongside a 6-team bracket: quarterfinal
  // losers play for 5th (11th in the consolation), semifinal losers for 3rd (9th)
  if (n === 6 && rounds === 3) {
    const g = (title, wk, x, y2) => `<div><div class="round-title" style="font-size:10.5px;margin-bottom:3px">${title}${wk ? " · wk " + wk : ""}</div><div class="game">${tbd(x)}${tbd(y2)}</div></div>`;
    cols.push(`<div class="round"><div class="round-title">Placement games</div>
      ${g(ord(off + 5) + " place", start ? start + 1 : null, `Loser of ${sd(4)}/${sd(5)}`, `Loser of ${sd(3)}/${sd(6)}`)}
      ${g(ord(off + 3) + " place", start ? start + 2 : null, "Top semifinal loser", "Bottom semifinal loser")}</div>`);
  }
  const wins = t => r[t].w + 0.5 * r[t].t;
  if (consolation) {
    const out = ranked.slice(off + n).map(t =>
      `<span><b>${r[t].reg_rank}.</b> ${esc(teamOf(y, t))} <span class="num">${rec(r[t].w, r[t].l, r[t].t)}</span></span>`).join("");
    return `
  <h2>Consolation bracket <span class="dim small">${set ? "" : "if it started today · "}seeds ${off + 1}–${off + n}</span></h2>
  <p class="sub">The six teams just below the playoff line play their own bracket for ${ord(off + 1)} place, in the same fixed format: seeds ${sd(1)} and ${sd(2)} get the bye, ${sd(4)} plays ${sd(5)}, ${sd(3)} plays ${sd(6)}, no reseeding. ${set ? "Same bracket as on Yahoo." : "This matches the projected consolation bracket on Yahoo."} Anyone below seed ${off + n} isn’t in it, so their season ends after week ${start ? start - 1 : 14}.${set ? "" : " The percentage is still each team's chance of climbing into the real playoffs."}</p>
  <div class="bracket">${cols.join("")}</div>
  ${out ? `<p class="legend"><span><b>Not in either bracket, season ${set ? "over" : "over after week " + (start ? start - 1 : 14)}:</b></span>${out}</p>` : ""}`;
  }
  // first teams out, and how far back they sit
  const lastIn = seedTid(n);
  const bubble = ranked.slice(n, n + 3).map(t => {
    const gb = wins(lastIn) - wins(t);
    return `<span><b>${r[t].reg_rank}.</b> ${esc(teamOf(y, t))} <span class="num">${rec(r[t].w, r[t].l, r[t].t)}</span> <span class="dim">— ${gb ? `${gb} game${gb === 1 ? "" : "s"} back` : "level on wins, behind on points"}</span></span>`;
  }).join("");
  return `
  <h2>${set ? "The playoff bracket" : "If the playoffs started today"} <span class="dim small">${n}-team bracket from week ${start ?? "?"}</span></h2>
  <p class="sub">${set ? "The regular season is over and the seeds are final" : "Seeded straight from the current standings"} — record first, points for to break ties, exactly how Yahoo seeds it. The top ${size - n} get a first-round bye. No reseeding: the 1 seed draws the 4/5 winner, the 2 seed the 3/6 winner.${set ? "" : " The percentage beside each team is its chance of making the playoffs at all, from the simulation above."}</p>
  <div class="bracket">${cols.join("")}</div>
  ${bubble ? `<p class="legend"><span><b>${set ? "First teams out:" : "On the outside looking in:"}</b></span>${bubble}</p>` : ""}`;
}

// The Sacko Bowl: the league's own consolation bracket for the teams below the
// playoff line, run off Yahoo. Losers keep playing and every place gets a
// game. scripts/build_data.py lays out the bracket and resolves each game
// from the two teams' weekly Yahoo scores; this only draws what it is given.
function sackoHTML(y) {
  const s = L.seasons[y], k = s.sacko;
  if (!k) return "";
  const ord = v => v + (v % 100 >= 11 && v % 100 <= 13 ? "th" : ({1: "st", 2: "nd", 3: "rd"}[v % 10] || "th"));
  const seeds = Object.keys(k.seeds).map(Number).sort((a, b) => a - b);
  const seedOf = Object.fromEntries(seeds.map(sd => [k.seeds[sd], sd]));
  const lastPlace = seeds[seeds.length - 1];
  const byId = Object.fromEntries(k.games.map(g => [g.id, g]));
  const pair = id => id.replace("v", " v ");
  const gameName = g => g.place ? ord(g.place) + " place" : /v/.test(g.id) ? pair(g.id) : "Game " + g.id;
  const from = id => byId[id].place ? gameName(byId[id]).toLowerCase() : /v/.test(id) ? pair(id) : "game " + id;
  const slot = sl => sl.w ? "Winner of " + from(sl.w) : "Loser of " + from(sl.l);
  const r = s.reg;
  const side = (g, x) => {
    const tid = g["t" + x], sl = g[x];
    if (!tid) return `<div class="side"><span class="seed"></span><span class="t dim small">${slot(sl)}</span><span class="s"></span></div>`;
    const sc = g["s" + x];
    const cls = g.win ? (g.win === tid ? "win" : "lose") : "";
    return `<div class="side ${cls}"><span class="seed num">${seedOf[tid]}</span><span class="t">${esc(teamOf(y, tid))}
      <span class="dim small">${mdisp(mgrOfTeam(y, tid))}</span></span>
      <span class="s ${sc == null ? "small" : ""}"><span class="num">${sc != null ? num(sc) : rec(r[tid].w, r[tid].l, r[tid].t)}</span></span></div>`;
  };
  // where a game's winner ("w") or loser ("l") goes next
  const dest = (g, kind) => {
    if (g.place) {
      const p = kind === "w" ? g.place : g.place + 1;
      return ord(p) + (p === lastPlace ? ", last place punishment" : "");
    }
    const nx = k.games.find(x => x.a[kind] === g.id || x.b[kind] === g.id);
    if (!nx) return "";
    if (nx.place) return nx.place + 1 === lastPlace && kind === "l" ? "plays for last" : "plays for " + ord(nx.place);
    const other = nx.a[kind] === g.id ? nx.b : nx.a;
    return `plays ${other.seed ?? "?"} in game ${nx.id}`;
  };
  const card = g => `<div><div class="round-title" style="font-size:10.5px;margin-bottom:3px">${gameName(g)}${g.place === lastPlace - 1 ? " · loser finishes last" : ""}</div>
    <div class="game ${g.place === lastPlace - 1 ? "last" : ""}">${side(g, "a")}${side(g, "b")}</div>
    <div class="game-cap">${g.tie ? "Tied, so it goes to the better seed. " : ""}Winner: ${dest(g, "w")} · Loser: ${dest(g, "l")}</div></div>`;
  const weeks = [...new Set(k.games.map(g => g.week))].sort((a, b) => a - b);
  const inWeek1 = new Set(k.games.filter(g => g.week === k.start).flatMap(g => [g.ta, g.tb]));
  const byes = seeds.filter(sd => !inWeek1.has(k.seeds[sd]));
  // which bye teams are out of the running for last place, as things stand
  const stillIn = new Set(k.last_alive);
  const safeByes = byes.filter(sd => !stillIn.has(k.seeds[sd]));
  const list = a => a.length < 3 ? a.join(" and ") : a.slice(0, -1).join(", ") + ", and " + a[a.length - 1];
  const byeCard = byes.length ? `<div><div class="round-title" style="font-size:10.5px;margin-bottom:3px">Byes</div>
    <div class="game">${byes.map(sd => { const tid = k.seeds[sd]; return `<div class="side"><span class="seed num">${sd}</span><span class="t">${esc(teamOf(y, tid))}
      <span class="dim small">${mdisp(mgrOfTeam(y, tid))}</span></span><span class="s small"><span class="num">${rec(r[tid].w, r[tid].l, r[tid].t)}</span></span></div>`; }).join("")}</div>
    <div class="game-cap">${safeByes.length ? `${list(safeByes)}: safe from last place` : ""}${safeByes.length < byes.length && !k.complete ? ` · ${list(byes.filter(sd => !safeByes.includes(sd)))}: still in it` : ""}</div></div>` : "";
  const cols = weeks.map((w, i) => `<div class="round"><div class="round-title">Week ${w}${i === weeks.length - 1 ? " · place games" : ""}</div>
    ${k.games.filter(g => g.week === w).map(card).join("")}${i ? "" : byeCard}</div>`);
  const nm = tid => `<span><b>${seedOf[tid]}.</b> ${esc(teamOf(y, tid))}</span>`;
  const alive = new Set(k.last_alive);
  const safe = seeds.map(sd => k.seeds[sd]).filter(t => !alive.has(t));
  const status = k.complete ? "final" : k.through ? "through week " + k.through : "no games played yet";
  const placed = Object.entries(k.places).sort((a, b) => a[1] - b[1]);
  return `
  <h2>💀 Sacko Bowl <span class="dim small">seeds ${seeds[0]}–${lastPlace} · weeks ${weeks[0]}–${weeks[weeks.length - 1]} · ${status}</span></h2>
  <p class="sub">The league's own consolation bracket for the ${({6: "six", 8: "eight"})[seeds.length] || seeds.length} teams that missed the playoffs. Losers keep playing: every place from ${ord(seeds[0])} to ${ord(lastPlace)} is settled by a place game in week ${weeks[weeks.length - 1]}, and the team that loses the ${ord(lastPlace - 1)} place game finishes last and takes the punishment. Seeds ${list(byes)} have byes in week ${weeks[0]}.</p>
  <div class="bracket sacko">${cols.join("")}</div>
  ${placed.length ? `<p class="legend"><span><b>${k.complete ? "Final places:" : "Places settled:"}</b></span>${placed.map(([tid, p]) => `<span><b>${ord(p)}</b> ${esc(teamOf(y, tid))}${p === lastPlace ? " 💀" : ""}</span>`).join("")}</p>` : ""}
  ${k.complete ? "" : `<p class="legend"><span><b>Safe from last place:</b></span>${safe.map(nm).join("")}</p>
  <p class="legend"><span><b>Can still finish last:</b></span>${k.last_alive.map(nm).join("")}</p>`}
  <p class="note" style="margin-top:10px">This bracket is run by the league, not by Yahoo. Each game is decided by the two teams' Yahoo scores that week, whoever Yahoo has them playing, so every team keeps setting a lineup. Its results set ${ord(seeds[0])} through ${ord(lastPlace)} place in the league history, in place of Yahoo's own consolation bracket.</p>`;
}

// The Scorathon: a one-week, whole-league high-score contest with a new name
// each year. Every team is in, whatever game it has that week, and the highest
// score wins. Built by scripts/build_data.py from data/scorathon.json.
function scorathonHTML(y) {
  const s = L.seasons[y], k = s.scorathon;
  if (!k) return "";
  const n = Object.keys(s.teams).length;
  const head = `
  <h2>${esc(k.name)} <span class="dim small">week ${k.week} · ${k.complete ? "final" : "not played yet"}</span></h2>
  <p class="sub">Whoever scores the most points in week ${k.week} wins it. All ${n} teams are in, including the ones with no Yahoo game that week. Each team's score is its own starting lineup's total.</p>`;
  if (!k.complete) return head + `<p class="note">Scores go up here once week ${k.week} is final.</p>`;
  const win = new Set(k.winners);
  const rows = Object.keys(k.scores).map(tid => ({tid, team: teamOf(y, tid), mk: mgrOfTeam(y, tid), pts: k.scores[tid]}))
    .sort((a, b) => b.pts - a.pts);
  rows.forEach((r, i) => { r.rank = i && rows[i - 1].pts === r.pts ? rows[i - 1].rank : i + 1; });
  return head + `
  <div class="statrow">${k.winners.map(tid => `<div class="stat gold"><div class="v">${esc(teamOf(y, tid))}</div>
    <div class="l">${k.winners.length > 1 ? "Co-winner" : "Winner"} — ${num(k.scores[tid])} points, ${mdisp(mgrOfTeam(y, tid))}</div></div>`).join("")}</div>
  ${table([
    {h: "#", num: 1, val: r => r.rank},
    {h: "Team", val: r => r.team, fmt: r => win.has(r.tid) ? `<b>${esc(r.team)}</b>` : esc(r.team)},
    {h: "Manager", val: r => mname(r.mk), fmt: r => mlink(r.mk)},
    {h: `Week ${k.week} pts`, num: 1, val: r => r.pts, fmt: r => num(r.pts)},
  ], rows, {sortCol: 0, sortDir: 1})}`;
}

views.season = (y) => {
  const s = L.seasons[y];
  if (!s) return `<p>Unknown season.</p>`;
  const st = s.settings;
  const pod = s.playoffs.podium;
  const rows = Object.keys(s.teams).map(tid => ({tid, ...s.reg[tid], fin: s.standings[tid]?.final_rank, div: s.standings[tid]?.division, moves: s.standings[tid]?.moves}));
  const weekOpts = s.weeks.map(w => `<option value="${w}">Week ${w}</option>`).join("");

  const cols = [
    {h: s.in_progress ? "Rank" : "Fin", num: 1, val: r => r.fin},
    {h: "Team", val: r => teamOf(y, r.tid), fmt: r => `${esc(teamOf(y, r.tid))}${pod[0] === r.tid ? " 🏆" : pod[1] === r.tid ? " 🥈" : pod[2] === r.tid ? " 🥉" : ""}`},
    {h: "Manager", val: r => mname(mgrOfTeam(y, r.tid)), fmt: r => mlink(mgrOfTeam(y, r.tid))},
    {h: "W-L", num: 1, val: r => r.w + 0.5 * r.t, fmt: r => `<span class="num">${rec(r.w, r.l, r.t)}</span>`},
    {h: "PF", num: 1, val: r => r.pf, fmt: r => num(r.pf)},
    {h: "PA", num: 1, val: r => r.pa, fmt: r => num(r.pa)},
    {h: "PPG", num: 1, val: r => r.ppg, fmt: r => num(r.ppg)},
    {h: "vs mean", num: 1, val: r => r.ppg_norm, fmt: r => r.ppg_norm == null ? "—" : `<span class="${r.ppg_norm >= 100 ? "pos" : "neg"}">${num(r.ppg_norm, 1)}%</span>`},
    {h: "All-play", num: 1, val: r => r.ap_w / Math.max(r.ap_w + r.ap_l, 1), fmt: r => `<span class="num">${r.ap_w}-${r.ap_l}</span>`},
    {h: "Luck", num: 1, val: r => r.luck, fmt: r => `<span class="${r.luck >= 0 ? "pos" : "neg"}">${plus(r.luck)}</span>`},
    {h: "Weekly highs", num: 1, val: r => r.crowns},
    {h: "Moves", num: 1, val: r => r.moves, fmt: r => int(r.moves)},
  ];
  if (rows.some(r => r.div)) cols.splice(3, 0, {h: "Div", val: r => r.div || "",
    fmt: r => `${esc(r.div || "")}${isDivChamp(y, r.tid) ? ` <span class="chip gold" data-tip="${esc(r.div)} division champion">champ</span>` : ""}`});

  return `
  <a class="backlink" href="#/seasons">← All seasons</a>
  <p class="kicker">${y} · ${esc(st.league_name || "")}</p>
  <h1>${y} Season</h1>
  <p class="sub">${esc(st.scoring_type || "")} · ${esc(pprFmt(st.ppr))} pt receptions · ${Object.keys(s.teams).length} teams ·
    ${st.playoff_teams ?? "?"}-team playoffs from week ${st.playoff_start ?? "?"}${s.weeks.length ? ` · league weekly average ${num(s.season_mean_score)}` : ""}${s.in_progress ? " · <b>season in progress</b>" : ""}</p>

  ${s.in_progress ? `<div class="statrow">
    <div class="stat green"><div class="v num">${s.weeks.length}</div><div class="l">Weeks completed</div></div>
    <div class="stat"><div class="v num">${s.matchups.length}</div><div class="l">Games played so far</div></div>
  </div>${s.playoffs.games.some(g => g.b) ? `
  <h2>Playoffs <span class="dim small">so far</span></h2>
  ${bracketHTML(y, true)}` : ""}` : `<div class="statrow">
    ${pod.map((tid, i) => tid ? `<div class="stat ${i === 0 ? "gold" : ""}">
      <div class="v">${["🏆", "🥈", "🥉"][i]} ${esc(teamOf(y, tid))}</div>
      <div class="l">${["Champion", "Runner-up", "Third place"][i]} — ${mdisp(mgrOfTeam(y, tid))}</div></div>` : "").join("")}
  </div>

  <h2>Playoffs</h2>
  ${bracketHTML(y)}`}
  ${sackoHTML(y)}
  ${scorathonHTML(y)}

  <h2>Standings${s.in_progress ? " so far" : ""}</h2>
  ${table(cols, rows, {sortCol: 0, sortDir: 1})}
  <p class="legend"><span>“vs mean” = points per game relative to the league average that season (100% = average).</span>
  <span>“Luck” = wins minus deserved wins from the all-play record.</span></p>

  ${divisionHTML(y)}

  ${s.weeks.length ? `<h2 class="section-head">Weekly scores <span class="spacer"></span>
    <select id="wkSel" class="ctl">${weekOpts}</select></h2>
  <div id="wkBox"></div>` : `<p class="note">No completed weeks yet — scores appear here once week 1 wraps up.</p>`}

  ${hardLuckHTML(y)}

  <h2>Draft — round 1</h2>
  ${(() => {
    const r1 = s.draft.picks.filter(p => p[1] === 1);
    if (!r1.length) return `<p class="dim">No draft data.</p>`;
    return `<div class="tablewrap"><table><thead><tr><th class="num">Pick</th><th>Player</th><th>Team</th><th>Manager</th></tr></thead>
      <tbody>${r1.map(p => `<tr><td class="num">${p[2]}</td><td>${esc(p[4])}</td><td>${esc(teamOf(y, p[3]))}</td><td>${mlink(mgrOfTeam(y, p[3]))}</td></tr>`).join("")}</tbody></table></div>
      <p class="small" style="margin-top:8px"><a href="#/draft?y=${y}" class="chip plain">Full ${s.draft.rounds}-round board →</a></p>`;
  })()}`;
};

function weekBox(y, w) {
  const s = L.seasons[y];
  const ms = s.matchups.filter(m => m.w === +w);
  const hi = Math.max(...ms.flatMap(m => [m.as, m.bs]));
  return `<div class="grid cols-3">${ms.map(m => {
    const aw = m.as > m.bs;
    return `<div class="game">
      <div class="side ${aw ? "win" : ""}"><span class="t">${esc(teamOf(y, m.a))}${m.as === hi ? " ✦" : ""}</span><span class="s">${num(m.as)}</span></div>
      <div class="side ${!aw && m.bs !== m.as ? "win" : ""}"><span class="t">${esc(teamOf(y, m.b))}${m.bs === hi ? " ✦" : ""}</span><span class="s">${num(m.bs)}</span></div>
    </div>`;
  }).join("")}</div><p class="legend"><span>✦ weekly high score</span></p>`;
}

let _gameRows = null;
const gameRows = () => {
  if (_gameRows) return _gameRows;
  _gameRows = [];
  for (const y of years()) {
    const s = L.seasons[y];
    const mean = s.season_mean_score;
    for (const m of s.matchups) {
      for (const [tid, sc, oppTid, os] of [[m.a, m.as, m.b, m.bs], [m.b, m.bs, m.a, m.as]]) {
        _gameRows.push({year: +y, week: m.w, mk: mgrOfTeam(y, tid),
          team: s.teams[tid].name, manager: s.teams[tid].manager,
          score: sc, opp_score: os, opp: s.teams[oppTid].name,
          norm: mean ? Math.round(1000 * sc / mean) / 10 : null,
          won: sc > os, margin: Math.round((sc - os) * 100) / 100});
      }
    }
  }
  return _gameRows;
};

// The Ricky Bobby Award: losses where the team posted the SECOND-highest score
// of that week. If you ain't first, you're last. The only way to lose with the
// week's second-best score is to run into the one team that scored more.
let _ruLoss = null;
const runnerUpLosses = () => {
  if (_ruLoss) return _ruLoss;
  const out = [];
  for (const y of years()) {
    const s = L.seasons[y];
    const byWeek = {};
    for (const m of s.matchups) {
      (byWeek[m.w] = byWeek[m.w] || []).push(
        {tid: m.a, score: m.as, oppTid: m.b, opp_score: m.bs},
        {tid: m.b, score: m.bs, oppTid: m.a, opp_score: m.as});
    }
    for (const [w, list] of Object.entries(byWeek)) {
      if (list.length < 2) continue;
      const r = [...list].sort((a, b) => b.score - a.score)[1];
      if (r.score >= r.opp_score) continue;   // only counts if that team lost
      const mean = s.season_mean_score;
      out.push({year: +y, week: +w, mk: mgrOfTeam(y, r.tid),
        team: s.teams[r.tid].name, manager: s.teams[r.tid].manager,
        score: r.score, opp: s.teams[r.oppTid].name, opp_score: r.opp_score,
        norm: mean ? Math.round(1000 * r.score / mean) / 10 : null,
        margin: Math.round((r.opp_score - r.score) * 100) / 100});
    }
  }
  out.sort((a, b) => b.score - a.score);
  _ruLoss = out;
  return out;
};

// One season's bad-beat block: the biggest losing score, plus who kept drawing
// the week's hottest team. Shared by the season pages and This Season.
// Record against the week's median score: a second game every week against
// the middle of the league, the way some leagues run it. Above the median is a
// win, below is a loss; with an even number of teams the median is the mean of
// the two middle scores, so a tie is only possible when they match exactly.
const medianRecords = y => {
  const s = L.seasons[y];
  const out = {};
  for (const tid of Object.keys(s.teams)) out[tid] = {med_w: 0, med_l: 0, med_t: 0};
  const byW = {};
  for (const m of s.matchups) (byW[m.w] = byW[m.w] || []).push([m.a, m.as], [m.b, m.bs]);
  for (const arr of Object.values(byW)) {
    const sc = arr.map(x => x[1]).sort((a, b) => a - b), n = sc.length;
    const med = n % 2 ? sc[(n - 1) / 2] : (sc[n / 2 - 1] + sc[n / 2]) / 2;
    for (const [tid, v] of arr) {
      const r = out[tid]; if (!r) continue;
      if (v > med) r.med_w++; else if (v < med) r.med_l++; else r.med_t++;
    }
  }
  for (const tid of Object.keys(out)) {
    const r = out[tid], g = s.reg[tid];
    r.cmb_w = g.w + r.med_w; r.cmb_l = g.l + r.med_l; r.cmb_t = g.t + r.med_t;
    r.cmb_pct = (r.cmb_w + 0.5 * r.cmb_t) / Math.max(r.cmb_w + r.cmb_l + r.cmb_t, 1);
  }
  const order = Object.keys(out).sort((a, b) => out[b].cmb_pct - out[a].cmb_pct || s.reg[b].pf - s.reg[a].pf);
  order.forEach((tid, i) => out[tid].cmb_rank = i + 1);
  return out;
};

// Guillotine: every completed week the lowest score among the teams still
// standing is cut. A team that is already gone can post the week's worst
// score without saving anyone; the blade falls on the lowest survivor. A tie
// for lowest survivor cuts the team with fewer season points to that date.
function guillotineHTML(y) {
  const s = L.seasons[y];
  const byW = {};
  for (const m of s.matchups) (byW[m.w] = byW[m.w] || []).push([m.a, m.as], [m.b, m.bs]);
  const weeks = Object.keys(byW).map(Number).sort((a, b) => a - b);
  if (!weeks.length) return "";
  const alive = new Set(Object.keys(s.teams));
  const cum = {}, cutWeek = {}, closest = {}, cuts = [];
  for (const t of alive) cum[t] = 0;
  for (const w of weeks) {
    const arr = byW[w];
    for (const [t, v] of arr) cum[t] = (cum[t] || 0) + v;
    if (alive.size <= 1) continue;
    const live = arr.filter(([t]) => alive.has(t)).sort((a, b) => a[1] - b[1] || cum[a[0]] - cum[b[0]]);
    if (live.length < 2) continue;
    const [tid, sc] = live[0], next = live[1];
    const worst = [...arr].sort((a, b) => a[1] - b[1])[0];
    cuts.push({w, tid, sc, by: next[1] - sc, next: next[0], worst: worst[0] !== tid ? worst : null});
    alive.delete(tid); cutWeek[tid] = w;
    for (const [t, v] of live.slice(1)) {
      const m = v - sc;
      if (!closest[t] || m < closest[t].m) closest[t] = {m, w};
    }
  }
  const survivors = [...alive].map(tid => ({tid, mk: mgrOfTeam(y, tid), ...s.reg[tid], close: closest[tid] || null}));
  const champ = survivors.length === 1 ? survivors[0] : null;
  const order = Object.keys(s.teams).sort((a, b) => (cutWeek[b] || 99) - (cutWeek[a] || 99) || s.reg[b].pf - s.reg[a].pf);
  const lastCut = cuts[cuts.length - 1];
  return `
  <h2>The guillotine <span class="dim small">${y}, if the lowest survivor were cut every week</span></h2>
  <p class="sub">A what-if: run this season as a guillotine league. Every week the lowest score among the teams still standing is eliminated for good. Post the week's worst score after you're already gone and it saves nobody: the blade falls on the lowest of the survivors instead.</p>
  <div class="statrow">
    ${champ ? `<div class="stat gold"><div class="v">🏆 ${esc(teamOf(y, champ.tid))}</div><div class="l">Last team standing — ${mdisp(champ.mk)}</div></div>`
      : `<div class="stat green"><div class="v num">${survivors.length} of ${order.length}</div><div class="l">Still standing after week ${weeks[weeks.length - 1]}</div></div>`}
    ${lastCut ? `<div class="stat"><div class="v">${esc(teamOf(y, lastCut.tid))}</div><div class="l">Latest to go — week ${lastCut.w}, ${num(lastCut.sc)} pts, ${num(lastCut.by)} short of ${esc(teamOf(y, lastCut.next))}</div></div>` : ""}
  </div>
  <p class="chips" style="display:flex;flex-wrap:wrap;gap:6px;margin:0 0 14px">${order.map(tid => cutWeek[tid]
    ? `<span class="chip neg" style="opacity:.75"><s>${esc(teamOf(y, tid))}</s> · wk ${cutWeek[tid]}</span>`
    : `<span class="chip ${champ ? "gold" : "pos"}"><b>${esc(teamOf(y, tid))}</b></span>`).join("")}</p>
  ${champ ? "" : `<h3>Still standing</h3>
  ${table([
    {h: "Team", val: r => teamOf(y, r.tid), fmt: r => `<b>${esc(teamOf(y, r.tid))}</b>`},
    {h: "Manager", val: r => mname(r.mk), fmt: r => mlink(r.mk)},
    {h: "Real W-L", num: 1, val: r => r.w + 0.5 * r.t, fmt: r => `<span class="num">${rec(r.w, r.l, r.t)}</span>`},
    {h: "PPG", num: 1, val: r => r.ppg, fmt: r => num(r.ppg)},
    {h: "Closest call", num: 1, val: r => r.close ? r.close.m : 999, fmt: r => r.close ? `<span class="${r.close.m < 5 ? "neg" : ""}">${num(r.close.m)} pts</span> <span class="dim small">wk ${r.close.w}</span>` : "—"},
  ], survivors, {sortCol: 4, sortDir: 1})}`}
  <h3>The chopping block</h3>
  <div class="tablewrap"><table><thead><tr><th class="num">Week</th><th>Cut</th><th class="num">Pts</th><th class="num">Short by</th></tr></thead>
  <tbody>${cuts.map(c => `<tr><td class="num">${c.w}</td><td>${esc(teamOf(y, c.tid))} <span class="dim small">${mdisp(mgrOfTeam(y, c.tid))}</span></td>
    <td class="num neg">${num(c.sc)}</td><td class="num">${num(c.by)}</td></tr>`).join("")}</tbody></table></div>
  <p class="legend"><span>“Short by” = points behind the next-lowest survivor that week.</span><span>“Closest call” = a survivor's smallest margin over the team cut that week.</span></p>`;
}

// Division vs division: every regular-season game between two divisions,
// tallied from each side. Games inside a division don't count toward it.
function divisionHTML(y) {
  const s = L.seasons[y];
  const divOf = tid => s.standings[tid]?.division;
  const divs = [...new Set(Object.keys(s.teams).map(divOf).filter(Boolean))];
  if (divs.length < 2 || !s.matchups.length) return "";
  const cell = {}, tot = {}, intra = {};
  for (const d of divs) {
    tot[d] = {w: 0, l: 0, t: 0, pf: 0, pa: 0, g: 0, teams: Object.keys(s.teams).filter(t => divOf(t) === d).length};
    intra[d] = 0;
    for (const e of divs) cell[d + "|" + e] = {w: 0, l: 0, t: 0};
  }
  for (const m of s.matchups) {
    const da = divOf(m.a), db = divOf(m.b);
    if (!da || !db) continue;
    if (da === db) { intra[da]++; continue; }
    for (const [d, e, f, g] of [[da, db, m.as, m.bs], [db, da, m.bs, m.as]]) {
      const c = cell[d + "|" + e], T = tot[d];
      const k = f > g ? "w" : f < g ? "l" : "t";
      c[k]++; T[k]++; T.pf += f; T.pa += g; T.g++;
    }
  }
  const pct = r => (r.w + 0.5 * r.t) / Math.max(r.w + r.l + r.t, 1);
  // best division first, and the columns follow the same order as the rows
  const rows = divs.map(d => ({d, ...tot[d], pct: pct(tot[d])})).sort((a, b) => b.pct - a.pct || b.pf - a.pf);
  divs.splice(0, divs.length, ...rows.map(r => r.d));
  const top = rows.filter(r => r.g && r.pct === rows[0].pct);
  const brag = !top.length ? "" : top.length > 1
    ? ` ${top.map(r => `<b>${esc(r.d)}</b>`).join(" and ")} ${s.in_progress ? "are" : "finished"} level at ${rec(top[0].w, top[0].l, top[0].t)} against the rest of the league.`
    : ` Bragging rights${s.in_progress ? " right now" : ""}: <b>${esc(top[0].d)}</b>, ${rec(top[0].w, top[0].l, top[0].t)} against the rest of the league.`;
  return `
  <h2>Division vs division <span class="dim small">${y}${s.in_progress ? " so far" : ""}</span></h2>
  <p class="sub">Every game played across division lines, counted from each side. Games inside a division are left out, since one team's win there is a division-mate's loss.${brag}</p>
  ${table([
    {h: "Division", val: r => r.d, fmt: r => `<b>${esc(r.d)}</b> <span class="dim small">${r.teams} teams</span>`},
    ...divs.map(e => ({h: "vs " + e, num: 1, val: r => r.d === e ? -1 : pct(cell[r.d + "|" + e]), fmt: r => {
      if (r.d === e) return `<span class="dim small">${intra[e]} in-div games</span>`;
      const c = cell[r.d + "|" + e], n = c.w + c.l + c.t;
      return n ? `<span class="num ${c.w > c.l ? "pos" : c.w < c.l ? "neg" : ""}">${rec(c.w, c.l, c.t)}</span>` : `<span class="dim">—</span>`;
    }})),
    {h: "vs everyone else", num: 1, val: r => r.pct, fmt: r => `<b class="num">${rec(r.w, r.l, r.t)}</b> <span class="dim small">${r.g ? (100 * r.pct).toFixed(0) + "%" : ""}</span>`},
    {h: "Pts/g", num: 1, val: r => r.g ? r.pf / r.g : 0, fmt: r => r.g ? num(r.pf / r.g) : "—"},
    {h: "Allowed/g", num: 1, val: r => r.g ? r.pa / r.g : 0, fmt: r => r.g ? num(r.pa / r.g) : "—"},
  ], rows)}
  <p class="legend"><span>Read across: each row is that division's record against the column's division.</span><span>Pts/g and Allowed/g cover cross-division games only.</span></p>`;
}

function hardLuckHTML(y) {
  const s = L.seasons[y];
  if (!s || !s.matchups.length) return "";
  const losses = gameRows().filter(r => r.year === +y && !r.won);
  if (!losses.length) return "";
  const best = [...losses].sort((a, b) => b.score - a.score)[0];
  const ru = runnerUpLosses().filter(r => r.year === +y);
  const tally = {};
  for (const r of ru) (tally[r.mk] = tally[r.mk] || []).push(r.week);
  const tRows = Object.entries(tally).map(([mk, weeks]) => ({mk, n: weeks.length, weeks: weeks.sort((a, b) => a - b)}));
  return `
  <h2>Hard luck <span class="dim small">${y}</span></h2>
  <p class="sub">The losses that weren't really about the roster. Scoring enough to beat almost anyone, and drawing the one team that scored more.</p>
  <div class="statrow">
    <div class="stat"><div class="v num">${num(best.score)}</div>
      <div class="l">Most points in a loss — ${esc(best.team)} <span class="dim">${mdisp(best.mk)}</span>, week ${best.week}, beaten by ${esc(best.opp)} ${num(best.opp_score)}</div></div>
    <div class="stat ${ru.length ? "" : "dim"}"><div class="v num">${ru.length}</div>
      <div class="l">🏁 <b>Ricky Bobby Awards</b> — if you ain't first, you're last: lost with the week's second-best score</div></div>
  </div>
  ${tRows.length ? table([
    {h: "Manager", val: r => mname(r.mk), fmt: r => mlink(r.mk)},
    {h: "Ricky Bobbys", num: 1, val: r => r.n, fmt: r => `<b class="num">${r.n}</b>`},
    {h: "Weeks", val: r => r.weeks[0], fmt: r => r.weeks.map(w => `<span class="chip plain">wk ${w}</span>`).join(" ")},
  ], tRows, {sortCol: 1, sortDir: -1}) : `<p class="note">No Ricky Bobby Awards yet this season — nobody has lost with the week's second-best score.</p>`}`;
}

let _lows = null;
const weeklyLows = () => {
  if (_lows) return _lows;
  _lows = {};
  for (const y of years()) {
    const byW = {};
    for (const m of L.seasons[y].matchups) {
      (byW[m.w] = byW[m.w] || []).push([m.a, m.as], [m.b, m.bs]);
    }
    for (const arr of Object.values(byW)) {
      const mn = Math.min(...arr.map(x => x[1]));
      for (const [tid, sc] of arr) {
        if (sc === mn) {
          const lk = mgrOfTeam(y, tid);
          if (lk) _lows[lk] = (_lows[lk] || 0) + 1;
        }
      }
    }
  }
  return _lows;
};

const pprFmt = v => {
  const n = parseFloat(v);
  return isNaN(n) ? (v || "?") : String(n);
};

const poRec = mk => {
  let w = 0, l = 0;
  for (const v of Object.values(L.h2h[mk] || {})) { w += v.po_w || 0; l += v.po_l || 0; }
  return {w, l, g: w + l};
};
const totalRec = mk => {
  const c = L.managers[mk].career, p = poRec(mk);
  const w = c.w + p.w, l = c.l + p.l, t = c.t;
  return {w, l, t, pct: (w + 0.5 * t) / Math.max(w + l + t, 1), po: p};
};

// ── manager rating ────────────────────────────────────────────────────────
// One number out of 100 per manager, split half and half between how well you
// score and what you have to show for it:
//   Scoring   50%  points per game vs the season average AND the all-play
//                  record, averaged — the two correlate at 0.97 here, so they
//                  are one signal and are counted once
//   Finishes  20%  average final standing, normalized for league size
//   Hardware  20%  titles, podiums and playoff trips per season, less sackos
//   Playoffs  10%  postseason record, nudged toward .500 on small samples
// Each part is first scored against the rest of the league: 50 is average and
// every 15 points is one standard deviation. Luck is deliberately absent — it
// measures the schedule, not the manager. The total is then pulled toward 50
// by how little a manager has played, so a hot rookie season cannot outrank a
// decade, and finally spread back out so the number uses the whole scale.
const RATING_PARTS = [
  {k: "scoring", h: "Scoring", w: 0.50, why: "points per game vs the league average that season, averaged with the all-play record — what you'd be if you played every team every week"},
  {k: "finishes", h: "Finishes", w: 0.20, why: "average final standing, normalized for league size"},
  {k: "hardware", h: "Hardware", w: 0.20, why: "titles, podiums and playoff trips per season, less sackos"},
  {k: "playoffs", h: "Playoffs", w: 0.10, why: "postseason record, nudged toward .500 when the sample is small"},
];
// the raw measurements behind the parts; scoring draws on two of them
const RATING_INPUTS = ["ppg", "allplay", "finishes", "hardware", "playoffs"];

let _ratings = null;
const ratings = () => {
  if (_ratings) return _ratings;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const raw = {};
  for (const mk of Object.keys(L.managers)) {
    const c = L.managers[mk].career, sns = Object.values(L.managers[mk].seasons);
    let apw = 0, apl = 0;
    for (const sn of sns) { apw += sn.ap_w || 0; apl += sn.ap_l || 0; }
    const po = poRec(mk);
    raw[mk] = {
      seasons: c.seasons,
      games: c.w + c.l + c.t,
      ppg: c.avg_ppg_norm == null ? 100 : c.avg_ppg_norm,
      allplay: apw / Math.max(apw + apl, 1),
      finishes: finishQuality(mk) ?? 50,
      // a title is worth twice a podium and four times a playoff trip; a sacko
      // claws a full point back, all of it per season so tenure is not a tax
      hardware: (3 * c.titles + 1.5 * Math.max(c.podiums - c.titles, 0)
                 + 0.75 * c.playoff_apps - 1.0 * c.last_places) / Math.max(c.seasons, 1),
      playoffs: (po.w + 2) / (po.g + 4),
    };
  }
  // calibrate against managers with at least two seasons, so one-year cameos
  // cannot drag the league's yardstick around
  const base = Object.values(raw).filter(r => r.seasons >= 2);
  const stat = {};
  for (const k of RATING_INPUTS) {
    const xs = base.map(r => r[k]);
    const mu = xs.reduce((a, b) => a + b, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mu) ** 2, 0) / xs.length) || 1;
    stat[k] = {mu, sd};
  }
  const z = (r, k) => (r[k] - stat[k].mu) / stat[k].sd;
  const out = [];
  for (const [mk, r] of Object.entries(raw)) {
    const parts = {};
    // points vs the league average and all-play measure the same thing twice
    // (r = 0.97 across careers here), so they average into one Scoring part
    parts.scoring = clamp(50 + 15 * (z(r, "ppg") + z(r, "allplay")) / 2, 2, 98);
    for (const k of ["finishes", "hardware", "playoffs"]) parts[k] = clamp(50 + 15 * z(r, k), 2, 98);
    const blend = RATING_PARTS.reduce((a, p) => a + p.w * parts[p.k], 0);
    // shrink toward average by sample size: 45 games is about three seasons
    const shrunk = 50 + (blend - 50) * (r.games / (r.games + 45));
    out.push({mk, parts, shrunk, ...r});
  }
  const q = out.filter(r => r.seasons >= 2).map(r => r.shrunk);
  const mu = q.reduce((a, b) => a + b, 0) / q.length;
  const sd = Math.sqrt(q.reduce((a, b) => a + (b - mu) ** 2, 0) / q.length) || 1;
  for (const r of out) {
    r.score = Math.round(clamp(50 + 16 * (r.shrunk - mu) / sd, 1, 99));
    r.provisional = r.seasons < 2;
  }
  out.sort((a, b) => b.score - a.score || b.games - a.games);
  out.forEach((r, i) => r.rank = i + 1);
  _ratings = out;
  return out;
};

const ratingTier = s => s >= 70 ? ["Elite", "gold"] : s >= 60 ? ["Contender", "pos"]
  : s >= 48 ? ["Solid", ""] : s >= 35 ? ["Streaky", ""] : ["Rebuilding", "neg"];

const finishQuality = mk => {
  const qs = Object.entries(L.managers[mk].seasons)
    .map(([y, s]) => {
      if (!s.final_rank) return null;
      const n = Object.keys(L.seasons[y].teams).length;
      return (n - s.final_rank) / (n - 1);
    }).filter(v => v != null);
  return qs.length ? 100 * qs.reduce((a, b) => a + b, 0) / qs.length : null;
};

views.managers = () => {
  const rows = Object.keys(L.managers)
    .filter(inc)
    .map(mk => {
      let apw = 0, apl = 0;
      for (const sn of Object.values(L.managers[mk].seasons)) { apw += sn.ap_w || 0; apl += sn.ap_l || 0; }
      const tot = totalRec(mk);
      return {mk, name: mname(mk), ...L.managers[mk].career, st: L.managers[mk].streaks,
        finq: finishQuality(mk), lows: weeklyLows()[mk] || 0, apw, apl,
        rul: runnerUpLosses().filter(r => r.mk === mk).length,
        tw: tot.w, tl: tot.l, tt: tot.t, tpct: tot.pct, pow: tot.po.w, pol: tot.po.l};
    });
  const cols = [
    {h: "Manager", val: r => r.name, fmt: r => mlink(r.mk)},
    {h: "Szns", num: 1, val: r => r.seasons},
    {h: "Reg season", num: 1, val: r => r.pct, fmt: r => `<span class="num">${rec(r.w, r.l, r.t)}</span>`},
    {h: "Playoffs", num: 1, val: r => (r.pow + r.pol) ? r.pow / (r.pow + r.pol) : -1, fmt: r => (r.pow + r.pol) ? `<span class="num">${r.pow}-${r.pol}</span>` : "—"},
    {h: "Overall", num: 1, val: r => r.tpct, fmt: r => `<span class="num"><b>${rec(r.tw, r.tl, r.tt)}</b></span>`},
    {h: "Pct", num: 1, val: r => r.tpct, fmt: r => pctf(r.tpct)},
    {h: "All-play", num: 1, val: r => r.apw / Math.max(r.apw + r.apl, 1), fmt: r => `<span class="num">${r.apw}-${r.apl}</span> <span class="dim small">${pctf(r.apw / Math.max(r.apw + r.apl, 1))}</span>`},
    {h: "Titles", num: 1, val: r => r.titles, fmt: r => r.titles ? "🏆".repeat(r.titles) : "—"},
    {h: "Div titles", num: 1, val: r => r.div_titles || 0, fmt: r => r.div_titles || "—"},
    {h: "Podiums", num: 1, val: r => r.podiums},
    {h: "Playoff apps", num: 1, val: r => r.playoff_apps},
    {h: "Avg finish", num: 1, val: r => r.avg_finish, fmt: r => num(r.avg_finish, 1)},
    {h: "Finish quality", num: 1, val: r => r.finq, fmt: r => r.finq == null ? "—" : `<b class="num">${num(r.finq, 0)}%</b>`},
    {h: "PPG vs mean", num: 1, val: r => r.avg_ppg_norm, fmt: r => r.avg_ppg_norm == null ? "—" : `<span class="${r.avg_ppg_norm >= 100 ? "pos" : "neg"}">${num(r.avg_ppg_norm, 1)}%</span>`},
    {h: "Luck", num: 1, val: r => r.luck, fmt: r => `<span class="${r.luck >= 0 ? "pos" : "neg"}">${plus(r.luck)}</span>`},
    {h: "Weekly highs", num: 1, val: r => r.crowns},
    {h: "Weekly lows", num: 1, val: r => r.lows},
    {h: "Ricky Bobbys", num: 1, val: r => r.seasons ? r.rul / r.seasons : 0,
     fmt: r => r.rul ? `<span class="num">${r.rul}</span> <span class="dim small">${num(r.rul / r.seasons, 2)}/szn</span>` : "—"},
    {h: "Avg draft slot", num: 1, val: r => r.avg_draft_slot, fmt: r => num(r.avg_draft_slot, 1)},
    {h: "Sackos", num: 1, val: r => r.last_places, fmt: r => r.last_places ? "💀".repeat(r.last_places) : "—"},
  ];
  return `
  <p class="kicker">All-time</p>
  <h1>Managers</h1>
  <p class="sub">Career numbers across every season and league name. Click any column to re-sort; click a manager for the full story.</p>
  ${filterPills()}

  ${(() => {
    const rs = ratings().filter(r => inc(r.mk));
    if (!rs.length) return "";
    const bar = (v, cls) => `<span class="meter"><i style="width:${Math.round(v)}%" class="${cls || ""}"></i></span>`;
    const cols = [
      {h: "#", num: 1, val: r => r.rank, fmt: r => `<span class="dim num">${r.rank}</span>`},
      {h: "Manager", val: r => mname(r.mk), fmt: r => `${mlink(r.mk)}${r.provisional ? ` <span class="chip plain">provisional</span>` : ""}`},
      {h: "Rating", num: 1, val: r => r.score, fmt: r => `<b class="num big-score ${ratingTier(r.score)[1]}">${r.score}</b>`},
      {h: "Tier", val: r => r.score, fmt: r => `<span class="chip ${ratingTier(r.score)[1]}">${ratingTier(r.score)[0]}</span>`},
      {h: "Szns", num: 1, val: r => r.seasons},
      ...RATING_PARTS.map(p => ({h: p.h, num: 1, val: r => r.parts[p.k],
        fmt: r => `<span class="num small">${Math.round(r.parts[p.k])}</span> ${bar(r.parts[p.k], r.parts[p.k] >= 50 ? "pos" : "neg")}`})),
    ];
    return `<h2>Manager ratings <span class="dim small">one number, out of 100</span></h2>
    <p class="sub">Everything a manager can control, on one scale: <b>50 is league average</b>, and every 15 points is one standard deviation away from it. Half the score is how well you score, half is what you have to show for it — ${RATING_PARTS.map(p => `<b>${p.h}</b> ${Math.round(p.w * 100)}%`).join(", ")}. Luck is deliberately left out, because it measures the schedule rather than the manager.</p>
    ${table(cols, rs, {sortCol: 2, sortDir: -1, rowHref: r => `#/manager/${encodeURIComponent(r.mk)}`})}
    <p class="legend">${RATING_PARTS.map(p => `<span>“${p.h}” = ${p.why}.</span>`).join("")}
    <span>Each part is scored against the rest of the league, so 50 means dead average at it and 80 means comfortably the best.</span>
    <span>Points per game and all-play are one part, not two: across careers in this league they correlate at 0.97, so counting both would be counting the same thing twice.</span>
    <span>Thin résumés are pulled toward 50 until they earn their place — about three seasons of games before the rating is at full strength. “Provisional” marks a first season.</span></p>`;
  })()}

  <h2>The full ledger</h2>
  <div>${table(cols, rows, {sortCol: 5, sortDir: -1, rowHref: r => `#/manager/${encodeURIComponent(r.mk)}`})}</div>
  <p class="legend"><span>“Overall” = regular season + playoffs combined (placement games included); “Pct” is the overall winning percentage.</span>
  <span>“All-play” = your record if you'd played every team every week — pure scoring strength, schedule luck removed.</span>
  <span>“Finish quality” = average standing normalized for league size (100% = champion, 0% = last) — comparable across the 8/10/12/14-team eras, unlike raw average finish.</span>
  <span>“PPG vs mean” = career scoring relative to each season's league average — comparable across rule eras.</span>
  <span>“Ricky Bobbys” = if you ain't first, you're last: losses where you posted the second-best score of the week. Sorted by how often it happens per season.</span>
  <span>“Luck” = career wins above/below the all-play deserved record.</span><span>💀 = last-place finish.</span></p>
  <p class="small" style="margin-top:14px"><a class="chip plain" href="#/lab">Waiver moves and other charts live in the Lab →</a></p>`;
};

views.manager = (mk) => {
  mk = decodeURIComponent(mk);
  const M = L.managers[mk];
  if (!M) return `<p>Unknown manager.</p>`;
  const c = M.career;
  const ys = Object.keys(M.seasons).sort();
  const sparkNorm = spark(years().map(y => ({t: `${y}: ${M.seasons[y] ? M.seasons[y].ppg_norm + "%" : "—"}`, v: M.seasons[y]?.ppg_norm ?? null})), {baseline: 100, fmt: v => Math.round(v) + "%"});
  const maxTeams = Math.max(...years().map(y => Object.keys(L.seasons[y].teams).length));
  const sparkFin = spark(years().map(y => ({t: `${y}: finished ${M.seasons[y]?.final_rank ?? "—"}`, v: M.seasons[y]?.final_rank ?? null})), {invert: true, min: 1, max: maxTeams, fmt: v => "#" + Math.round(v)});
  const h2hRows = Object.entries(L.h2h[mk] || {}).map(([ok, v]) => ({ok, ...v}))
    .filter(r => r.games >= 1 && inc(r.ok)).sort((a, b) => b.games - a.games);

  const seasonCols = [
    {h: "Year", num: 1, val: r => r.y, fmt: r => `<a href="#/season/${r.y}">${r.y}</a>`},
    {h: "Team", val: r => r.team, fmt: r => esc(r.team)},
    {h: "Record", num: 1, val: r => r.w + 0.5 * r.t, fmt: r => `<span class="num">${rec(r.w, r.l, r.t)}</span>`},
    {h: "PPG", num: 1, val: r => r.ppg, fmt: r => num(r.ppg)},
    {h: "vs mean", num: 1, val: r => r.ppg_norm, fmt: r => r.ppg_norm == null ? "—" : `<span class="${r.ppg_norm >= 100 ? "pos" : "neg"}">${num(r.ppg_norm, 1)}%</span>`},
    {h: "Luck", num: 1, val: r => r.luck, fmt: r => `<span class="${r.luck >= 0 ? "pos" : "neg"}">${plus(r.luck)}</span>`},
    {h: "Draft slot", num: 1, val: r => r.draft_slot, fmt: r => int(r.draft_slot)},
    {h: "Moves", num: 1, val: r => r.moves, fmt: r => int(r.moves)},
    {h: "Finish", num: 1, val: r => r.final_rank, fmt: r => `${int(r.final_rank)}${r.result === "champion" ? " 🏆" : r.result === "runner-up" ? " 🥈" : r.result === "third" ? " 🥉" : r.last_place ? " 💀" : ""}`},
    {h: "Result", val: r => r.result, fmt: r => ({champion: `<span class="chip gold">Champion</span>`, "runner-up": `<span class="chip">Runner-up</span>`, third: `<span class="chip">Third</span>`, "made-playoffs": `<span class="chip plain">Playoffs</span>`, missed: `<span class="chip plain">Missed</span>`, "in-progress": `<span class="chip">In progress</span>`}[r.result] || "—")},
  ];
  const sRows = ys.map(y => ({y, ...M.seasons[y]}));

  const h2hCols = [
    {h: "Opponent", val: r => mname(r.ok), fmt: r => mlink(r.ok)},
    {h: "Record", num: 1, val: r => (r.w + 0.5 * r.t) / Math.max(r.games, 1), fmt: r => `<a class="num" href="#/rivalry/${encodeURIComponent(mk)}/${encodeURIComponent(r.ok)}">${rec(r.w, r.l, r.t)} →</a>`},
    {h: "Games", num: 1, val: r => r.games},
    {h: "Avg PF", num: 1, val: r => r.pf / Math.max(r.games, 1), fmt: r => num(r.pf / Math.max(r.games, 1), 1)},
    {h: "Avg PA", num: 1, val: r => r.pa / Math.max(r.games, 1), fmt: r => num(r.pa / Math.max(r.games, 1), 1)},
    {h: "Pt diff", num: 1, val: r => r.pf - r.pa, fmt: r => `<span class="${r.pf - r.pa >= 0 ? "pos" : "neg"}">${plus(Number((r.pf - r.pa).toFixed(1)))}</span>`},
    {h: "Playoff W-L", num: 1, val: r => r.po_w - r.po_l, fmt: r => (r.po_w || r.po_l) ? `<span class="num">${r.po_w}-${r.po_l}</span>` : "—"},
  ];

  return `
  <a class="backlink" href="#/managers">← All managers</a>
  <p class="kicker">Manager</p>
  <h1>${mdisp(mk)} ${"🏆".repeat(c.titles)}</h1>
  <p class="sub">${c.seasons} season${c.seasons === 1 ? "" : "s"} (${ys[0]}–${ys[ys.length - 1]})
    ${isHidden(mk) ? " · this account is hidden on Yahoo — Bennett, tell Claude who this is" : ""}</p>

  <div class="statrow">
    <div class="stat"><div class="v num">${rec(totalRec(mk).w, totalRec(mk).l, totalRec(mk).t)}</div><div class="l">Career record incl. playoffs (${pctf(totalRec(mk).pct)})</div></div>
    <div class="stat"><div class="v num">${poRec(mk).g ? poRec(mk).w + "-" + poRec(mk).l : "—"}</div><div class="l">Playoff record</div></div>
    <div class="stat ${c.titles ? "gold" : ""}"><div class="v num">${c.titles}</div><div class="l">Championships</div></div>
    <div class="stat"><div class="v num">${num(c.avg_finish, 1)}</div><div class="l">Average finish</div></div>
    <div class="stat"><div class="v num">${(() => { const fq = finishQuality(mk); return fq == null ? "—" : num(fq, 0) + "%"; })()}</div><div class="l">Finish quality (size-adjusted)</div></div>
    <div class="stat"><div class="v num ${c.avg_ppg_norm >= 100 ? "pos" : "neg"}">${num(c.avg_ppg_norm, 1)}%</div><div class="l">Career PPG vs league mean</div></div>
    <div class="stat"><div class="v num ${c.luck >= 0 ? "pos" : "neg"}">${plus(c.luck)}</div><div class="l">Career luck (wins vs deserved)</div></div>
    <div class="stat"><div class="v num">W${M.streaks.longest_win} / L${M.streaks.longest_loss}</div><div class="l">Longest streaks</div></div>
    <div class="stat"><div class="v num ${M.streaks.current > 0 ? "pos" : M.streaks.current < 0 ? "neg" : ""}">${M.streaks.current > 0 ? "W" + M.streaks.current : M.streaks.current < 0 ? "L" + (-M.streaks.current) : "—"}</div><div class="l">Current streak${isCurrent(mk) ? "" : " (when last seen)"}</div></div>
  </div>
  <p class="legend"><span>Finish quality = final standing rescaled for league size (100% = champion, 0% = last), so results from the 8-, 10-, 12-, and 14-team eras compare fairly — finishing 3rd of 12 counts for more than 3rd of 8.</span></p>

  <div class="grid cols-3">
    <div class="card"><div class="kicker">Scoring vs league mean</div>${sparkNorm}<p class="legend"><span>${ys[0]}–${ys[ys.length - 1]} · dashed = league average (100%)</span></p></div>
    <div class="card"><div class="kicker">Finishes over the years</div>${sparkFin}<p class="legend"><span>${ys[0]}–${ys[ys.length - 1]} · higher = better finish (#1 = champion)</span></p></div>
    <div class="card"><div class="kicker">Hardware</div>
      ${(() => {
        let silv = 0, brnz = 0;
        for (const sn of Object.values(M.seasons)) {
          if (sn.result === "runner-up") silv++;
          else if (sn.result === "third") brnz++;
        }
        const shelf = "🏆 ".repeat(c.titles) + "🥈 ".repeat(silv) + "🥉 ".repeat(brnz) + "💀 ".repeat(c.last_places);
        return `<p style="font-size:15px;margin:8px 0 0">${shelf.trim() || "<span class='dim'>A clean, trophy-less record.</span>"}</p>`;
      })()}
      <p class="dim small" style="margin-top:10px">${c.div_titles ? `${c.div_titles} division title${c.div_titles === 1 ? "" : "s"} · ` : ""}${c.playoff_apps} playoff trips · ${c.crowns} weekly high scores · avg draft slot ${num(c.avg_draft_slot, 1)}</p></div>
  </div>

  <h2>Season by season</h2>
  ${table(seasonCols, sRows, {sortCol: 0, sortDir: 1})}

  <h2>Head-to-head</h2>
  ${filterPills()}
  ${table(h2hCols, h2hRows, {sortCol: 2, sortDir: -1})}`;
};

views.honors = () => {
  // one row per Scorathon winner (co-winners each get a row); a season whose
  // Scorathon has not been played yet shows as pending
  const scorathons = [];
  for (const y of Object.keys(L.seasons)) {
    const k = L.seasons[y].scorathon;
    if (!k) continue;
    if (!k.complete) { scorathons.push({y: +y, name: k.name, week: k.week}); continue; }
    for (const tid of k.winners) scorathons.push({y: +y, name: k.name, week: k.week, team: teamOf(y, tid), mk: mgrOfTeam(y, tid), pts: k.scores[tid]});
  }
  const ys = years();
  const add = (map, mk, y) => { if (mk && inc(mk)) (map[mk] = map[mk] || []).push(+y); };
  const titles = {}, regs = {}, pts = {}, paT = {}, divs = {};
  const sackos = [];
  for (const c of L.league.champions) add(titles, mkeyOf(c.manager), c.year);
  for (const y of ys) {
    const s = L.seasons[y];
    if (s.in_progress) continue;
    const tids = Object.keys(s.teams);
    const regChamp = tids.find(t => s.reg[t].reg_rank === 1);
    add(regs, mgrOfTeam(y, regChamp), y);
    for (const t of tids) if (isDivChamp(y, t)) add(divs, mgrOfTeam(y, t), y);
    const ptsT = tids.reduce((m, t) => s.reg[t].pf > s.reg[m].pf ? t : m, tids[0]);
    add(pts, mgrOfTeam(y, ptsT), y);
    const paTid = tids.reduce((m, t) => s.reg[t].pa > s.reg[m].pa ? t : m, tids[0]);
    add(paT, mgrOfTeam(y, paTid), y);
    const last = tids.find(t => s.standings[t]?.final_rank === tids.length);
    if (last) sackos.push({y: +y, team: teamOf(y, last), mk: mgrOfTeam(y, last)});
  }
  const lowRows = Object.entries(weeklyLows()).filter(([lk]) => inc(lk))
    .map(([lk, n]) => ({mk: lk, lows: n, seasons: L.managers[lk].career.seasons}))
    .sort((a, b) => b.lows - a.lows).slice(0, 10);
  const champSeeds = [];
  for (const y of ys) {
    const pod = L.seasons[y].playoffs.podium;
    const champ = pod && pod[0];
    if (!champ) continue;
    let seed = null;
    for (const g of L.seasons[y].playoffs.games) {
      if (g.a === champ && g.seedA) { seed = g.seedA; break; }
      if (g.b === champ && g.seedB) { seed = g.seedB; break; }
    }
    if (seed && inc(mgrOfTeam(y, champ))) champSeeds.push({y: +y, seed, team: teamOf(y, champ), mk: mgrOfTeam(y, champ)});
  }
  const deepestSeed = Math.max(...champSeeds.map(c => c.seed));
  const cinderellas = champSeeds.filter(c => c.seed === deepestSeed);
  let lucky = null, unlucky = null;
  for (const mk of Object.keys(L.managers)) {
    if (!inc(mk)) continue;
    for (const [y, s] of Object.entries(L.managers[mk].seasons)) {
      if (L.seasons[y].in_progress) continue;
      if (!lucky || s.luck > lucky.luck) lucky = {mk, y, luck: s.luck, team: s.team};
      if (!unlucky || s.luck < unlucky.luck) unlucky = {mk, y, luck: s.luck, team: s.team};
    }
  }
  const crownRows = Object.keys(L.managers).filter(inc)
    .map(mk => ({mk, crowns: L.managers[mk].career.crowns, seasons: L.managers[mk].career.seasons}))
    .filter(r => r.crowns > 0).sort((a, b) => b.crowns - a.crowns).slice(0, 10);
  const honorList = (map, label) => {
    const rows = Object.entries(map).map(([mk, yrs]) => ({mk, yrs: yrs.sort()}))
      .sort((a, b) => b.yrs.length - a.yrs.length);
    return `<div class="card"><div class="kicker">${label}</div>
      ${rows.map(r => `<p style="margin:8px 0 0"><b>${mlink(r.mk)}</b> — ${r.yrs.length}
      <span class="dim small">(${r.yrs.map(y => `<a href="#/season/${y}">${y}</a>`).join(", ")})</span></p>`).join("")}</div>`;
  };
  const sackoCounts = {};
  sackos.forEach(s => sackoCounts[s.mk] = (sackoCounts[s.mk] || 0) + 1);
  const sackoKing = Object.entries(sackoCounts).sort((a, b) => b[1] - a[1])[0];
  return `
  <p class="kicker">Trophy room</p>
  <h1>Honors</h1>
  <p class="sub">Everything worth bragging about — and one section nobody brags about.</p>
  ${filterPills("the Sacko Shrine always shows every year — everything else follows the toggle")}

  <h2>🏆 The throne</h2>
  <div class="grid cols-3">${honorList(titles, "Championships")}
    ${honorList(regs, "Regular-season titles (best record)")}
    ${honorList(pts, "Points titles (most PF)")}
    ${honorList(paT, "Most points against (human shield award)")}
    ${Object.keys(divs).length ? honorList(divs, "Division titles (divisions since 2024)") : ""}</div>

  <h2>🥇 Medal table <span class="dim small">Olympic rules: sorted by gold, then silver, then bronze</span></h2>
  ${table([
    {h: "Manager", val: r => mname(r.mk), fmt: r => mlink(r.mk)},
    {h: "🥇 Gold", num: 1, val: r => r.g, fmt: r => r.g || "—"},
    {h: "🥈 Silver", num: 1, val: r => r.s, fmt: r => r.s || "—"},
    {h: "🥉 Bronze", num: 1, val: r => r.b, fmt: r => r.b || "—"},
    {h: "Total", num: 1, val: r => r.total, fmt: r => `<b>${r.total}</b>`},
  ], Object.keys(L.managers).filter(inc).map(mk => {
    let g = 0, sv = 0, bz = 0;
    for (const sn of Object.values(L.managers[mk].seasons)) {
      if (sn.result === "champion") g++;
      else if (sn.result === "runner-up") sv++;
      else if (sn.result === "third") bz++;
    }
    return {mk, g, s: sv, b: bz, total: g + sv + bz};
  }).filter(m => m.total > 0).sort((a, b2) => b2.g - a.g || b2.s - a.s || b2.b - a.b))}

  <h2>✦ Weekly high scores, career</h2>
  ${table([
    {h: "Manager", val: r => mname(r.mk), fmt: r => mlink(r.mk)},
    {h: "Weekly highs", num: 1, val: r => r.crowns},
    {h: "Seasons", num: 1, val: r => r.seasons},
    {h: "Per season", num: 1, val: r => r.crowns / r.seasons, fmt: r => num(r.crowns / r.seasons, 2)},
  ], crownRows, {sortCol: 1, sortDir: -1})}

  <h2>🧊 Weekly low scores, career <span class="dim small">stinker of the week counts</span></h2>
  ${table([
    {h: "Manager", val: r => mname(r.mk), fmt: r => mlink(r.mk)},
    {h: "Weekly lows", num: 1, val: r => r.lows},
    {h: "Seasons", num: 1, val: r => r.seasons},
    {h: "Per season", num: 1, val: r => r.lows / r.seasons, fmt: r => num(r.lows / r.seasons, 2)},
  ], lowRows, {sortCol: 1, sortDir: -1})}

  <h2>🎲 Fortune's extremes</h2>
  <div class="grid cols-3">
    <div class="card"><div class="kicker">Luckiest season ever</div>
      <h3>${mdisp(lucky.mk)} ${plus(lucky.luck)}</h3>
      <p class="dim small">${esc(lucky.team)}, <a href="#/season/${lucky.y}">${lucky.y}</a> — won ${lucky.luck} more than the scores deserved.</p></div>
    <div class="card"><div class="kicker">Most robbed season ever</div>
      <h3>${mdisp(unlucky.mk)} ${plus(unlucky.luck)}</h3>
      <p class="dim small">${esc(unlucky.team)}, <a href="#/season/${unlucky.y}">${unlucky.y}</a> — the schedule owes this team an apology.</p></div>
    <div class="card"><div class="kicker">Lowest seed to win it all</div>
      <h3>#${deepestSeed} seed — ${cinderellas.map(c => esc(c.team)).join(" & ")}</h3>
      <p class="dim small">${cinderellas.map(c => `<a href="#/season/${c.y}">${c.y}</a> (${mdisp(c.mk)})`).join(" · ")} — snuck into the playoffs, left with the trophy.</p></div>
  </div>

  ${scorathons.length ? `<h2>The Scorathon <span class="dim small">most points in one week, all teams in</span></h2>
  ${table([
    {h: "Year", num: 1, val: r => r.y, fmt: r => `<a href="#/season/${r.y}">${r.y}</a>`},
    {h: "Event", val: r => r.name, fmt: r => esc(r.name)},
    {h: "Week", num: 1, val: r => r.week},
    {h: "Winner", val: r => r.team || "", fmt: r => r.team ? esc(r.team) : `<span class="dim">not played yet</span>`},
    {h: "Manager", val: r => r.mk ? mname(r.mk) : "", fmt: r => r.mk ? mlink(r.mk) : ""},
    {h: "Pts", num: 1, val: r => r.pts ?? -1, fmt: r => r.pts == null ? "" : num(r.pts)},
  ], scorathons, {sortCol: 0, sortDir: -1})}` : ""}

  <h2>💀 The Sacko Shrine <span class="dim small">last place, immortalized</span></h2>
  ${sackoKing && sackoKing[1] > 1 ? `<p class="note">Reigning shrine benefactor: <b>${mdisp(sackoKing[0])}</b> with ${sackoKing[1]} last-place finishes.</p>` : ""}
  ${table([
    {h: "Year", num: 1, val: r => r.y, fmt: r => `<a href="#/season/${r.y}">${r.y}</a>`},
    {h: "Team", val: r => r.team, fmt: r => esc(r.team)},
    {h: "Manager", val: r => mname(r.mk), fmt: r => mlink(r.mk)},
  ], sackos, {sortCol: 0, sortDir: -1})}`;
};

views.rivalry = (aRaw, bRaw) => {
  const A = decodeURIComponent(aRaw || ""), B = decodeURIComponent(bRaw || "");
  if (!L.managers[A] || !L.managers[B]) return `<p>Unknown rivalry.</p>`;
  const games = [];
  for (const y of years()) {
    const s = L.seasons[y];
    const orient = (a, b, as, bs) => {
      const ma = mgrOfTeam(y, a), mb = mgrOfTeam(y, b);
      if (ma === A && mb === B) return {as, bs, at: a, bt: b};
      if (ma === B && mb === A) return {as: bs, bs: as, at: b, bt: a};
      return null;
    };
    for (const m of s.matchups) {
      const p = orient(m.a, m.b, m.as, m.bs);
      if (p) games.push({y: +y, wk: m.w, label: "Week " + m.w, po: false, ...p});
    }
    for (const g of s.playoffs.games) {
      if (!g.b || g.sA == null || g.sB == null) continue;
      const p = orient(g.a, g.b, g.sA, g.sB);
      if (p) games.push({y: +y, wk: g.week || 99, label: g.round, po: true, ...p});
    }
  }
  games.sort((x, z) => x.y - z.y || x.wk - z.wk);
  if (!games.length) return `<p>These two have never met. Suspicious.</p>`;
  const w = games.filter(g => g.as > g.bs).length;
  const l = games.filter(g => g.as < g.bs).length;
  const t = games.length - w - l;
  const pow = games.filter(g => g.po && g.as > g.bs).length;
  const pol = games.filter(g => g.po && g.as < g.bs).length;
  let streakN = 0, streakWho = null;
  for (let i = games.length - 1; i >= 0; i--) {
    const g = games[i];
    const winner = g.as > g.bs ? A : g.as < g.bs ? B : null;
    if (!winner) break;
    if (!streakWho) { streakWho = winner; streakN = 1; }
    else if (winner === streakWho) streakN++;
    else break;
  }
  const bigA = [...games].sort((x, z) => (z.as - z.bs) - (x.as - x.bs))[0];
  const bigB = [...games].sort((x, z) => (z.bs - z.as) - (x.bs - x.as))[0];
  const totA = games.reduce((s2, g) => s2 + g.as, 0);
  const totB = games.reduce((s2, g) => s2 + g.bs, 0);
  const diff = totA - totB;
  const avg = k => num((k === "as" ? totA : totB) / games.length, 1);
  return `
  <a class="backlink" href="#/rivalries">← All rivalries</a>
  <p class="kicker">Rivalry</p>
  <h1>${mdisp(A)} <span class="dim">vs</span> ${mdisp(B)}</h1>
  <p class="sub">${games.length} meetings since ${games[0].y}${(pow + pol) ? ` — including ${pow + pol} in the playoffs` : ""}.</p>
  <div class="statrow">
    <div class="stat ${w > l ? "green" : ""}"><div class="v num">${w}-${l}${t ? "-" + t : ""}</div><div class="l">All-time series (${mdisp(A)} first)</div></div>
    <div class="stat"><div class="v num">${num(totA)} — ${num(totB)}</div><div class="l">Total points, all meetings</div></div>
    <div class="stat"><div class="v num ${diff >= 0 ? "pos" : "neg"}">${Math.abs(diff) < 0.005 ? "Even" : `${mdisp(diff > 0 ? A : B)} +${num(Math.abs(diff))}`}</div><div class="l">Point differential</div></div>
    <div class="stat"><div class="v num">${avg("as")} — ${avg("bs")}</div><div class="l">Average score</div></div>
    ${(pow + pol) ? `<div class="stat"><div class="v num">${pow}-${pol}</div><div class="l">Playoff meetings</div></div>` : ""}
    ${streakWho ? `<div class="stat"><div class="v num">${streakN}</div><div class="l">Win streak — ${mdisp(streakWho)}</div></div>` : ""}
  </div>
  <div class="grid cols-3">
    <div class="card"><div class="kicker">${mdisp(A)}'s biggest win</div>
      <h3 class="num">${num(bigA.as)} — ${num(bigA.bs)}</h3>
      <p class="dim small"><a href="#/season/${bigA.y}">${bigA.y}</a> ${esc(bigA.label)}</p></div>
    <div class="card"><div class="kicker">${mdisp(B)}'s biggest win</div>
      <h3 class="num">${num(bigB.bs)} — ${num(bigB.as)}</h3>
      <p class="dim small"><a href="#/season/${bigB.y}">${bigB.y}</a> ${esc(bigB.label)}</p></div>
  </div>
  <h2>Every meeting</h2>
  ${table([
    {h: "Year", num: 1, val: r => r.y, fmt: r => `<a href="#/season/${r.y}">${r.y}</a>`},
    {h: "Game", val: r => r.label, fmt: r => `${esc(r.label)}${r.po ? ` <span class="chip gold">playoffs</span>` : ""}`},
    {h: mname(A), val: r => r.as, num: 1, fmt: r => r.as > r.bs ? `<b class="pos num">${num(r.as)}</b>` : num(r.as)},
    {h: mname(B), val: r => r.bs, num: 1, fmt: r => r.bs > r.as ? `<b class="pos num">${num(r.bs)}</b>` : num(r.bs)},
    {h: "Margin", num: 1, val: r => Math.abs(r.as - r.bs), fmt: r => num(Math.abs(r.as - r.bs))},
    {h: "Teams", val: r => "", fmt: r => `<span class="dim small">${esc(teamOf(r.y, r.at))} · ${esc(teamOf(r.y, r.bt))}</span>`},
  ], games, {sortCol: 0, sortDir: 1})}`;
};

views.lab = () => {
  // gather every team-season once
  const rowsTS = [];
  for (const mk of Object.keys(L.managers)) {
    if (!inc(mk)) continue;
    for (const [y, sn] of Object.entries(L.managers[mk].seasons)) {
      if (!sn.final_rank) continue;
      const n = Object.keys(L.seasons[y].teams).length;
      rowsTS.push({mk, y, sn, n, fq: 100 * (n - sn.final_rank) / (n - 1)});
    }
  }

  // ── the four fates: PF% vs PA% ──
  const fatePts = rowsTS.filter(r => r.sn.ppg_norm && r.sn.papg_norm).map(r => ({
    x: r.sn.ppg_norm, y: r.sn.papg_norm,
    gold: r.sn.result === "champion", bad: r.sn.last_place,
    t: `${mname(r.mk)} ${r.y}: scored ${r.sn.ppg_norm}%, allowed ${r.sn.papg_norm}% — finished ${r.sn.final_rank} of ${r.n}`,
  }));
  const quadSVG = (() => {
    const w = 460, h = 360, padL = 34, padR = 10, padT = 16, padB = 26;
    const span = Math.max(...fatePts.flatMap(p => [Math.abs(p.x - 100), Math.abs(p.y - 100)])) * 1.08;
    const lo = 100 - span, hi = 100 + span;
    const X = v => padL + (v - lo) / (hi - lo) * (w - padL - padR);
    const Y = v => padT + (1 - (v - lo) / (hi - lo)) * (h - padT - padB);
    const gtxt = `font-family:var(--font);fill:var(--ink-3);font-size:9.5px`;
    const cross = `<line x1="${X(100)}" x2="${X(100)}" y1="${padT}" y2="${h - padB}" stroke="var(--line)"/>` +
      `<line x1="${padL}" x2="${w - padR}" y1="${Y(100)}" y2="${Y(100)}" stroke="var(--line)"/>`;
    const corner = (x, y, anchor, txt) => `<text x="${x}" y="${y}" text-anchor="${anchor}" style="${gtxt};font-weight:700">${txt}</text>`;
    const labels = corner(w - padR - 2, padT + 10, "end", "Shootout life 🔥") +
      corner(padL + 4, padT + 10, "start", "Cannon fodder 😵") +
      corner(w - padR - 2, h - padB - 6, "end", "Steamrollers 🚂") +
      corner(padL + 4, h - padB - 6, "start", "Sleepy corner 😴");
    const ax = `<text x="${(w + padL - padR) / 2}" y="${h - 6}" text-anchor="middle" style="${gtxt}">points scored vs league mean →</text>` +
      `<text x="10" y="${(h + padT - padB) / 2}" transform="rotate(-90 10 ${(h + padT - padB) / 2})" text-anchor="middle" style="${gtxt}">points against vs mean →</text>`;
    const dots = fatePts.map(p => `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="3.6" fill="${p.gold ? "var(--gold)" : p.bad ? "var(--bad)" : "var(--accent)"}" opacity="${p.gold || p.bad ? ".95" : ".4"}" stroke="transparent" stroke-width="9" data-tip="${esc(p.t)}"/>`).join("");
    return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;max-width:680px;height:auto;display:block">${cross}${labels}${ax}${dots}</svg>`;
  })();

  // ── boom-bust: weekly volatility vs finish ──
  const volPts = [];
  for (const r of rowsTS) {
    const scores = [];
    for (const m of L.seasons[r.y].matchups) {
      if (m.a === r.sn.tid) scores.push(m.as);
      else if (m.b === r.sn.tid) scores.push(m.bs);
    }
    if (scores.length < 6) continue;
    const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
    const sd = Math.sqrt(scores.reduce((a, b) => a + (b - mean) ** 2, 0) / scores.length);
    volPts.push({x: Math.round(1000 * sd / mean) / 10, y: r.fq,
      gold: r.sn.result === "champion",
      t: `${mname(r.mk)} ${r.y}: ±${(100 * sd / mean).toFixed(1)}% weekly swing, finished ${r.sn.final_rank} of ${r.n}`});
  }
  const volR = pearson(volPts);
  const volVerdict = Math.abs(volR) < 0.1 ? "consistency is overrated — chaos and calm finish about the same"
    : volR < 0 ? "steady teams finish better; boom-bust is a tax" : "the chaos agents actually finish better";

  // ── waiver moves vs finish ──
  const movePts = rowsTS.filter(r => r.sn.moves != null).map(r => ({
    x: r.sn.moves, y: r.fq, gold: r.sn.result === "champion",
    t: `${mname(r.mk)} ${r.y}: ${r.sn.moves} moves, finished ${r.sn.final_rank} of ${r.n}`}));
  const moveR = pearson(movePts);
  const moveVerdict = Math.abs(moveR) < 0.1 ? "churning the waiver wire is basically a hobby, not a strategy"
    : Math.abs(moveR) < 0.25 ? "a mild connection — activity helps a little, or good teams stay busy"
    : moveR > 0 ? "the waiver-wire grinders really do finish better" : "the couch potatoes are winning, somehow";

  // ── scoring through the eras ──
  const eraPts = years().map(y => ({t: `${y}: avg ${num(L.seasons[y].season_mean_score)} · ${esc(pprFmt(L.seasons[y].settings.ppr))} PPR`, v: L.seasons[y].season_mean_score > 0 ? L.seasons[y].season_mean_score : null}));
  const pprChips = years().map(y => `<span class="chip plain">${y}: ${esc(pprFmt(L.seasons[y].settings.ppr))} PPR · ${esc((L.seasons[y].settings.roster || "").split(",").length || "?")} slots</span>`).join(" ");

  return `
  <p class="kicker">The lab</p>
  <h1>Charts & experiments</h1>
  <p class="sub">Every dot is one finished season for one team — ${years().filter(y => !L.seasons[y].in_progress).length} seasons, ${rowsTS.length} team-seasons. The current year joins once it has a final standing. Hover or tap anything for the who and when; on a phone, tapping the same spot again steps through a cluster. Gold = championship season, red = last place.</p>

  <h2>The four fates</h2>
  <p class="sub">Offense (how much you scored vs the league mean) against incoming fire (how much was scored on you). Which quadrant wins titles — and which one just suffers?</p>
  <div class="card" style="max-width:720px">${quadSVG}</div>

  <h2>Boom-bust vs steady</h2>
  <p class="sub">Weekly scoring volatility (as % of your own average) against final finish. r = ${volR.toFixed(2)} — ${volVerdict}.</p>
  <div class="card" style="max-width:680px">${scatter(volPts)}
  <p class="legend"><span>x = weekly swing (higher = boom-bust)</span><span>y = finish quality (100% = champion)</span></p></div>

  <h2>Do waiver moves buy wins?</h2>
  <p class="sub">Roster adds/drops each season vs where the team finished. r = ${moveR.toFixed(2)} — ${moveVerdict}.</p>
  <div class="card" style="max-width:680px">${scatter(movePts)}
  <p class="legend"><span>x = moves that season</span><span>y = finish quality (100% = champion)</span><span>${movePts.length} seasons plotted</span></p></div>

  <h2>Scoring through the eras</h2>
  <p class="sub">League-wide average weekly score by season — rule changes leave fingerprints.</p>
  <div class="card" style="max-width:720px">${spark(eraPts, {w: 640, h: 120, fmt: v => Math.round(v)})}
  <p class="legend"><span>${years()[0]}–${years()[years().length - 1]}</span><span>hover dots for each season's average and reception scoring</span></p>
  <p style="margin-top:10px">${pprChips}</p></div>`;
};

views.rivalries = () => {
  const mks = Object.keys(L.managers)
    .filter(inc)
    .sort((a, b) => L.managers[b].career.seasons - L.managers[a].career.seasons);
  const cell = (a, b) => {
    if (a === b) return `<td class="cell me"></td>`;
    const v = L.h2h[a]?.[b];
    if (!v || !v.games) return `<td class="cell dim">·</td>`;
    const lead = v.w > v.l ? "pos" : v.w < v.l ? "neg" : "";
    return `<td class="cell"><a href="#/rivalry/${encodeURIComponent(a)}/${encodeURIComponent(b)}" class="${lead} num">${v.w}-${v.l}${v.t ? "-" + v.t : ""}</a></td>`;
  };
  const pairs = [];
  mks.forEach((a, i) => mks.slice(i + 1).forEach(b => {
    const v = L.h2h[a]?.[b];
    if (v && v.games >= 8) {
      pairs.push({a, b, games: v.games, w: v.w, l: v.l, t: v.t,
        edge: Math.abs(v.w - v.l), pd: Math.abs(v.pf - v.pa)});
    }
  }));
  const most = [...pairs].sort((x, y) => y.games - x.games).slice(0, 6);
  const lopsided = [...pairs].sort((x, y) => (y.edge / y.games) - (x.edge / x.games)).slice(0, 6);

  return `
  <p class="kicker">Head-to-head</p>
  <h1>Rivalries</h1>
  <p class="sub">Row vs column, all-time (playoffs included). Green means the row manager owns the matchup.</p>
  ${filterPills()}
  <div class="tablewrap"><table class="matrix">
    <thead><tr><th></th>${mks.map(m => `<th title="${esc(mname(m))}">${esc(mdisp(m).slice(0, 7))}</th>`).join("")}</tr></thead>
    <tbody>${mks.map(a => `<tr><td>${mlink(a)}</td>${mks.map(b => cell(a, b)).join("")}</tr>`).join("")}</tbody>
  </table></div>

  <h2>Most played</h2>
  <div class="grid cols-3">${most.map(p => `<div class="card">
    <div class="kicker">${p.games} games</div>
    <h3>${mdisp(p.a)} ${p.w}–${p.l}${p.t ? "–" + p.t : ""} ${mdisp(p.b)}</h3></div>`).join("")}</div>

  <h2>Most lopsided <span class="dim small">(min 8 games)</span></h2>
  <div class="grid cols-3">${lopsided.map(p => {
    const [win, lose, w, l] = p.w >= p.l ? [p.a, p.b, p.w, p.l] : [p.b, p.a, p.l, p.w];
    return `<div class="card"><div class="kicker">${w}–${l}</div>
    <h3>${mdisp(win)} owns ${mdisp(lose)}</h3></div>`;
  }).join("")}</div>`;
};

views.records = () => {
  const rows = gameRows().filter(r => inc(r.mk));
  const sortBy = (arr, key, desc = true) => [...arr].sort((a, b) => desc ? key(b) - key(a) : key(a) - key(b));
  const R = {
    high_score: sortBy(rows, r => r.score),
    high_score_norm: sortBy(rows.filter(r => r.norm != null), r => r.norm),
    low_score: sortBy(rows, r => r.score, false),
    biggest_blowout: sortBy(rows.filter(r => r.won), r => r.margin),
    closest_game: sortBy(rows.filter(r => r.margin !== 0), r => Math.abs(r.margin), false),
    best_loss: sortBy(rows.filter(r => !r.won), r => r.score),
    runner_up: runnerUpLosses().filter(r => inc(r.mk)),
    worst_win: sortBy(rows.filter(r => r.won), r => r.score, false),
  };
  const combos = [];
  for (const y of years()) {
    const s = L.seasons[y];
    for (const m of s.matchups) {
      if (curOnly() && !(isCurrent(mgrOfTeam(y, m.a)) && isCurrent(mgrOfTeam(y, m.b)))) continue;
      combos.push({year: +y, week: m.w, a: s.teams[m.a].name, b: s.teams[m.b].name,
        as: m.as, bs: m.bs, total: Math.round((m.as + m.bs) * 100) / 100});
    }
  }
  const combined_high = sortBy(combos, c => c.total).slice(0, 10);
  const gameCols = extra => [
    {h: "#", num: 1, val: (r, i) => 0, fmt: (r) => ""},
    {h: "Year", num: 1, val: r => r.year, fmt: r => `<a href="#/season/${r.year}">${r.year}</a>`},
    {h: "Wk", num: 1, val: r => r.week},
    {h: "Team", val: r => r.team, fmt: r => `${esc(r.team)} <span class="dim small">(${isHidden(mkeyOf(r.manager)) ? "?" : esc(r.manager)})</span>`},
    ...extra,
    {h: "Opponent", val: r => r.opp, fmt: r => `${esc(r.opp)} <span class="dim small num">${num(r.opp_score)}</span>`},
  ];
  const sec = (title, sub, rows, extra) => {
    const cols = gameCols(extra).slice(1);
    return `<h2>${title} <span class="dim small">${sub}</span></h2>${table(cols, rows.slice(0, 10))}`;
  };
  return `
  <p class="kicker">Record book</p>
  <h1>Records</h1>
  <p class="sub">Computed from every game ever played. “Era-adjusted” expresses a score relative to that season's league average, so 2015 numbers can argue fairly with 2025 numbers.</p>
  ${filterPills(curOnly() ? "record lists recomputed among current members (combined games need both teams current)" : "")}

  ${sec("Highest single-week scores", "raw points", R.high_score, [
    {h: "Score", num: 1, val: r => r.score, fmt: r => `<b class="num">${num(r.score)}</b>`}])}
  ${sec("Highest single-week score, era-adjusted", "one week's score as % of that season's average", R.high_score_norm, [
    {h: "vs mean", num: 1, val: r => r.norm, fmt: r => `<b class="num pos">${num(r.norm, 1)}%</b>`},
    {h: "Score", num: 1, val: r => r.score, fmt: r => num(r.score)}])}
  ${sec("Lowest single-week scores", "hall of shame", R.low_score, [
    {h: "Score", num: 1, val: r => r.score, fmt: r => `<b class="num neg">${num(r.score)}</b>`}])}
  ${sec("Biggest blowouts", "margin of victory", R.biggest_blowout, [
    {h: "Margin", num: 1, val: r => r.margin, fmt: r => `<b class="num">+${num(r.margin)}</b>`},
    {h: "Score", num: 1, val: r => r.score, fmt: r => num(r.score)}])}
  ${sec("Closest games", "sweaty palms division", R.closest_game, [
    {h: "Margin", num: 1, val: r => Math.abs(r.margin), fmt: r => `<b class="num">${num(Math.abs(r.margin))}</b>`},
    {h: "Score", num: 1, val: r => r.score, fmt: r => num(r.score)}])}
  ${sec("Most points in a loss", "robbed at gunpoint", R.best_loss, [
    {h: "Score", num: 1, val: r => r.score, fmt: r => `<b class="num">${num(r.score)}</b>`}])}
  ${sec("🏁 The Ricky Bobby Award", "if you ain't first, you're last — lost while posting the week's second-best score", R.runner_up, [
    {h: "Score", num: 1, val: r => r.score, fmt: r => `<b class="num">${num(r.score)}</b>`},
    {h: "Lost by", num: 1, val: r => r.margin, fmt: r => `<span class="neg num">−${num(r.margin)}</span>`}])}
  ${(() => {
    const tally = {};
    for (const r of R.runner_up) (tally[r.mk] = tally[r.mk] || []).push(r);
    const tRows = Object.entries(tally).map(([mk, list]) => ({
      mk, n: list.length, seasons: L.managers[mk]?.career.seasons || 1,
      best: Math.max(...list.map(r => r.score)),
      years: [...new Set(list.map(r => r.year))].sort(),
    }));
    if (!tRows.length) return "";
    return `<h2>Ricky Bobby leaderboard <span class="dim small">most second-best-and-still-lost weeks</span></h2>
    <p class="sub">Shake and bake. Running into the week's hottest team is pure draw, not skill, but somebody always collects more than their share of these.</p>
    ${table([
      {h: "Manager", val: r => mname(r.mk), fmt: r => mlink(r.mk)},
      {h: "Times", num: 1, val: r => r.n, fmt: r => `<b class="num">${r.n}</b>`},
      {h: "Szns", num: 1, val: r => r.seasons},
      {h: "Per season", num: 1, val: r => r.n / r.seasons, fmt: r => num(r.n / r.seasons, 2)},
      {h: "Worst one", num: 1, val: r => r.best, fmt: r => `<span class="num">${num(r.best)}</span>`},
      {h: "Years", val: r => r.years[0], fmt: r => r.years.map(v => `<a class="chip plain" href="#/season/${v}">${v}</a>`).join(" ")},
    ], tRows, {sortCol: 1, sortDir: -1})}`;
  })()}
  ${sec("Fewest points in a win", "winning ugly", R.worst_win, [
    {h: "Score", num: 1, val: r => r.score, fmt: r => `<b class="num">${num(r.score)}</b>`}])}

  <h2>Highest-scoring games <span class="dim small">combined</span></h2>
  <div class="tablewrap"><table><thead><tr><th class="num">Year</th><th class="num">Wk</th><th>Matchup</th><th class="num">Total</th></tr></thead><tbody>
  ${combined_high.map(c => `<tr><td class="num"><a href="#/season/${c.year}">${c.year}</a></td><td class="num">${c.week}</td>
    <td>${esc(c.a)} ${num(c.as)} — ${num(c.bs)} ${esc(c.b)}</td><td class="num"><b>${num(c.total)}</b></td></tr>`).join("")}
  </tbody></table></div>`;
};

views.draft = (q) => {
  const params = new URLSearchParams(q || "");
  const y = params.get("y") || lastSeason();
  const s = L.seasons[y];
  const opts = [...years()].reverse().map(v => `<option value="${v}" ${v === y ? "selected" : ""}>${v}</option>`).join("");
  const slotRows = Object.keys(L.managers).filter(inc)
    .map(mk => ({mk, slots: years().map(yy => L.managers[mk].seasons[yy]?.draft_slot ?? null), avg: L.managers[mk].career.avg_draft_slot}))
    .filter(r => r.avg != null);

  // ── does draft order matter? ──
  const slotStats = {};
  const xs = [], ys = [];
  for (const mk of Object.keys(L.managers)) {
    for (const [yy, ms] of Object.entries(L.managers[mk].seasons)) {
      if (!ms.draft_slot || !ms.final_rank) continue;
      const n = Object.keys(L.seasons[yy].teams).length;
      const pct = (n - ms.final_rank) / (n - 1); // 1 = champion, 0 = last
      const st = slotStats[ms.draft_slot] = slotStats[ms.draft_slot] ||
        {slot: ms.draft_slot, n: 0, fin: 0, pct: 0, po: 0, titles: 0, sackos: 0};
      st.n++; st.fin += ms.final_rank; st.pct += pct;
      if (["champion", "runner-up", "third", "made-playoffs"].includes(ms.result)) st.po++;
      if (ms.result === "champion") st.titles++;
      if (ms.last_place) st.sackos++;
      xs.push(ms.draft_slot); ys.push(pct);
    }
  }
  const mean = a => a.reduce((x, z) => x + z, 0) / a.length;
  const mx = mean(xs), my = mean(ys);
  let cov = 0, vx = 0, vy = 0;
  xs.forEach((x, i) => { cov += (x - mx) * (ys[i] - my); vx += (x - mx) ** 2; vy += (ys[i] - my) ** 2; });
  const r = cov / Math.sqrt(vx * vy || 1);
  const verdict = Math.abs(r) < 0.1 ? "Draft order is basically astrology here."
    : Math.abs(r) < 0.25 ? "A faint pulse — but skill (and luck) swamp it."
    : r < 0 ? "Earlier picks really have finished better." : "Astonishingly, later picks have done better.";
  const slotList = Object.values(slotStats).sort((a, b) => a.slot - b.slot);
  const maxPct = Math.max(...slotList.map(t => t.pct / t.n));
  const bar = v => `<svg width="90" height="12" viewBox="0 0 90 12" style="vertical-align:middle"><rect x="0" y="1" width="${(90 * v / maxPct).toFixed(1)}" height="10" rx="3" fill="var(--accent)" opacity=".75"/></svg>`;

  const champSlots = L.league.champions
    .map(c => ({...c, slot: L.seasons[String(c.year)].draft.slots[c.tid] ?? null}))
    .filter(c => c.slot != null);
  const onePicks = years().map(yy => {
    const p = L.seasons[yy].draft.picks.find(pk => pk[1] === 1 && pk[2] === 1);
    if (!p) return null;
    const tid = p[3];
    const fin = L.seasons[yy].standings[tid]?.final_rank;
    return {y: yy, player: p[4], team: teamOf(yy, tid), mk: mgrOfTeam(yy, tid), fin};
  }).filter(Boolean);

  const orderSection = `
  <h2>Does draft order matter?</h2>
  <p class="sub">Finish quality is normalized for league size (100% = champion, 0% = last), so 8-team and 12-team eras compare fairly. ${xs.length} drafted seasons measured.</p>
  <div class="statrow">
    <div class="stat"><div class="v num">${r.toFixed(2)}</div><div class="l">Correlation, slot → finish</div></div>
    <div class="stat green"><div class="v" style="font-size:17px">${verdict}</div><div class="l">The verdict</div></div>
    ${champSlots.length ? `<div class="stat gold"><div class="v num">${num(mean(champSlots.map(c => c.slot)), 1)}</div><div class="l">Average champion's draft slot (${champSlots.map(c => c.slot).join(", ")})</div></div>` : ""}
  </div>
  ${table([
    {h: "Slot", num: 1, val: t => t.slot},
    {h: "Seasons", num: 1, val: t => t.n},
    {h: "Avg finish", num: 1, val: t => t.fin / t.n, fmt: t => num(t.fin / t.n, 1)},
    {h: "Finish quality", num: 1, val: t => t.pct / t.n, fmt: t => `${bar(t.pct / t.n)} <span class="num">${num(100 * t.pct / t.n, 0)}%</span>`},
    {h: "Playoff rate", num: 1, val: t => t.po / t.n, fmt: t => num(100 * t.po / t.n, 0) + "%"},
    {h: "Titles", num: 1, val: t => t.titles, fmt: t => t.titles ? "🏆".repeat(t.titles) : "—"},
    {h: "Sackos", num: 1, val: t => t.sackos, fmt: t => t.sackos ? "💀".repeat(t.sackos) : "—"},
  ], slotList, {sortCol: 0, sortDir: 1})}
  <p class="legend"><span>Slots with missing data (hidden accounts in 2015–17) are counted only where known.</span></p>

  <h2>The 1.01 club <span class="dim small">first pick of each draft</span></h2>
  ${table([
    {h: "Year", num: 1, val: o => o.y, fmt: o => `<a href="#/season/${o.y}">${o.y}</a>`},
    {h: "Player taken 1.01", val: o => o.player, fmt: o => `<b>${esc(o.player)}</b>`},
    {h: "Team", val: o => o.team, fmt: o => esc(o.team)},
    {h: "Manager", val: o => mname(o.mk), fmt: o => mlink(o.mk)},
    {h: "Finished", num: 1, val: o => o.fin, fmt: o => o.fin === 1 ? "1 🏆" : int(o.fin)},
  ], onePicks, {sortCol: 0, sortDir: -1})}`;

  return `
  <p class="kicker">Draft history</p>
  <h1>Drafts</h1>
  ${orderSection}

  <h2>Round-1 slot by year${curOnly() ? ' <span class="dim small">· current members</span>' : ""}</h2>
  <div class="tablewrap"><table>
    <thead><tr><th>Manager</th>${years().map(yy => `<th class="num">${String(yy).slice(2)}</th>`).join("")}<th class="num">Avg</th></tr></thead>
    <tbody>${slotRows.map(r => `<tr><td>${mlink(r.mk)}</td>${r.slots.map(v => `<td class="num">${v ?? "·"}</td>`).join("")}<td class="num"><b>${num(r.avg, 1)}</b></td></tr>`).join("")}</tbody>
  </table></div>

  <h2 class="section-head">Draft board <span class="spacer"></span><select id="draftYear" class="ctl">${opts}</select></h2>
  <p class="sub">${y}: ${s.draft.rounds} rounds, ${s.draft.per_round} picks per round.</p>
  <div class="tablewrap" style="max-height:520px;overflow:auto;margin-top:12px"><table>
    <thead><tr><th class="num">Pick</th><th class="num">Rd</th><th>Player</th><th>Team</th><th>Manager</th></tr></thead>
    <tbody>${s.draft.picks.map(p => `<tr>
      <td class="num">${p[1]}.${String(p[2]).padStart(2, "0")}</td><td class="num">${p[1]}</td>
      <td>${esc(p[4])}</td><td>${esc(teamOf(y, p[3]))}</td><td>${mlink(mgrOfTeam(y, p[3]))}</td></tr>`).join("")}</tbody>
  </table></div>`;
};

// ── router ─────────────────────────────────────────────────────────────────
function route() {
  const hash = location.hash.replace(/^#\/?/, "");
  const [pathPart, query] = hash.split("?");
  const seg = pathPart.split("/").filter(Boolean);
  const app = $("#app");
  tableRegistry.clear();
  let name = seg[0] || "home", html;
  try {
    if (name === "season" && seg[1]) html = views.season(seg[1]);
    else if (name === "manager" && seg[1]) html = views.manager(seg[1]);
    else if (name === "rivalry" && seg[2]) html = views.rivalry(seg[1], seg[2]);
    else if (views[name]) html = views[name](query);
    else { name = "home"; html = views.home(); }
  } catch (e) {
    html = `<p>Something broke rendering this page: ${esc(e.message)}</p>`;
    console.error(e);
  }
  app.innerHTML = html;
  const navName = {season: "seasons", manager: "managers", rivalry: "rivalries"}[name] || name;
  document.querySelectorAll(".nav a").forEach(a =>
    a.classList.toggle("active", a.dataset.route === navName));
  window.scrollTo({top: 0});

  if (name === "season" && seg[1]) {
    const sel = $("#wkSel"), box = $("#wkBox");
    if (sel && box) {
      const draw = () => box.innerHTML = weekBox(seg[1], sel.value);
      sel.value = String(Math.max(...L.seasons[seg[1]].weeks));
      sel.addEventListener("change", draw);
      draw();
    }
  }
  if (name === "now") {
    const sel = $("#nowWeek"), box = $("#nowWeekBox");
    if (sel && box) {
      const draw = () => box.innerHTML = nowWeekHTML(lastSeason(), +sel.value);
      sel.addEventListener("change", draw);
      draw();
    }
    const race = $("#raceMode");
    race?.addEventListener("change", () => {
      TIP.hide();
      document.querySelectorAll("[data-race]").forEach(el => el.hidden = el.dataset.race !== race.value);
    });
  }
  if (name === "draft") {
    $("#draftYear")?.addEventListener("change", e => location.hash = `#/draft?y=${e.target.value}`);
  }
}

// ── theme ──────────────────────────────────────────────────────────────────
function initTheme() {
  const saved = localStorage.getItem("egl-theme");
  const dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  const btn = $("#themeToggle");
  const apply = mode => {
    document.documentElement.dataset.theme = mode;
    btn.textContent = mode === "dark" ? "☀️" : "🌙";
    btn.title = mode === "dark" ? "Switch to light mode" : "Switch to dark mode";
  };
  apply(dark ? "dark" : "light");
  btn.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    apply(next);
    localStorage.setItem("egl-theme", next);
  });
}

// ── boot ───────────────────────────────────────────────────────────────────
(async function boot() {
  initTheme();
  try {
    const res = await fetch("data/league.json", {cache: "no-store"});
    L = await res.json();
  } catch (e) {
    $("#app").innerHTML = `<p>Could not load league data (${esc(e.message)}).</p>`;
    return;
  }
  $("#updated").textContent = new Date(document.lastModified).toLocaleDateString();
  initTableDelegation($("#app"));
  addEventListener("hashchange", route);
  route();
})();
