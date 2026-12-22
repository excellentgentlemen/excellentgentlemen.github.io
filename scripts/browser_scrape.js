// Yahoo league scraper — runs INSIDE a logged-in Yahoo tab (football.fantasysports.yahoo.com)
// via the Claude in Chrome javascript tool. Yahoo's public API is closed, so pages are fetched
// in-page with the session cookies and parsed with DOMParser. Nothing leaves the browser except
// the JSON you read back.
//
// Usage (paste this whole file as one javascript_exec, then):
//   await window.__egl.scrape(2026, '/f1/8499')                       // current season: base = league path
//   await window.__egl.scrape(2019, '/league/bennettisthebest/2019')  // archived season via slug URL
//   The current-season scrape also reads every team's own score for playoff weeks 15-17
//   (week_scores), which the Sacko Bowl is decided on. Pass other weeks as a third argument.
//   window.__egl.render(2026)   // replaces the page with <pre>JSON</pre>; read it with get_page_text,
//                               // then save as data/raw/scraped/egl_<year>.json and run ingest_season.py
//
// Privacy: the teams page has an Email column in the commissioner view — only the first two
// columns (team, manager) are ever read.

window.__egl = window.__egl || {data: {}};
(() => {
  const sleep = ms => new Promise(z => setTimeout(z, ms));
  const fdoc = async (url) => {
    const r = await fetch(url, {credentials: "same-origin"});
    const d = new DOMParser().parseFromString(await r.text(), "text/html");
    const b = d.createElement("base"); b.href = r.url; d.head.prepend(b);
    d.querySelectorAll("style,script,noscript").forEach(e => e.remove());
    await sleep(350);
    return {d, path: new URL(r.url).pathname};
  };
  const cellsOf = tr => Array.from(tr.querySelectorAll("th,td")).map(c => c.textContent.trim().replace(/\s+/g, " "));
  const tablesOf = doc => Array.from(doc.querySelectorAll("table")).map(t => ({
    h: Array.from(t.querySelectorAll("th")).map(x => x.textContent.trim().replace(/\s+/g, " ")).slice(0, 12),
    r: Array.from(t.querySelectorAll("tbody tr")).map(tr => cellsOf(tr).slice(0, 12)),
  }));
  const samePath = (a, b) => a.replace(/\/$/, "") === b.replace(/\/$/, "");
  const tabAnchor = (doc, label, paths) => Array.from(doc.querySelectorAll("a"))
    .find(a => a.textContent.trim() === label && a.search && paths.some(p => samePath(a.pathname, p)));
  const bracketText = doc => {
    for (const e of doc.querySelectorAll("div,section")) {
      const tx = e.innerText || "";
      if (/(Quarterfinal|Semifinal|Final)/.test(tx) && /\d{2,3}\.\d{2}/.test(tx) && tx.length < 7000) return tx.replace(/\n{2,}/g, "\n");
    }
    return null;
  };

  window.__egl.scrape = async (year, overviewPath, scoreWeeks) => {
    const {d: d0, path: p0} = await fdoc(overviewPath);
    let base;
    const idm = Array.from(d0.querySelectorAll("a")).map(a => a.pathname.match(new RegExp("^/" + year + "/f1/(\\d+)"))).find(Boolean);
    if (idm) base = "/" + year + "/f1/" + idm[1];
    else if (/^\/f1\/\d+/.test(overviewPath)) base = overviewPath.match(/^\/f1\/\d+/)[0];
    else return "FAIL: could not determine league base path for " + year;
    const paths = [overviewPath, p0, base];
    const S = {year, league_id: base.split("/").pop(), base};

    const pod = d0.querySelector("table");
    S.podium = pod ? Array.from(pod.querySelectorAll("tbody tr")).map(cellsOf) : null;
    S.bracket_text = bracketText(d0);

    const stA = tabAnchor(d0, "Standings", paths);
    if (stA) {
      const {d: dS} = await fdoc(stA.href);
      for (const t of dS.querySelectorAll("table")) {
        const h = Array.from(t.querySelectorAll("th")).map(x => x.textContent.trim());
        if (h.some(x => /W-L-T|Pct/.test(x))) {
          S.standings = {h: h.slice(0, 12), r: Array.from(t.querySelectorAll("tbody tr")).map(tr => {
            const a = tr.querySelector('a[href*="/f1/"]');
            const m = a ? a.pathname.match(/\/f1\/\d+\/(\d+)/) : null;
            return [m ? m[1] : ""].concat(cellsOf(tr).slice(0, 10));
          })};
          break;
        }
      }
    }
    const pA = tabAnchor(d0, "Playoffs", paths);
    if (pA) S.playoffs_text = bracketText((await fdoc(pA.href)).d);

    const {d: dD} = await fdoc(base + "/draftresults");
    S.draft = Array.from(dD.querySelectorAll("table")).map(t => ({
      round: (Array.from(t.querySelectorAll("th")).map(x => x.textContent.trim()).find(Boolean) || ""),
      picks: Array.from(t.querySelectorAll("tbody tr")).map(tr => {
        const c = cellsOf(tr);
        const pa = tr.querySelector('a[href*="/nfl/players/"]');
        const pm = pa ? pa.pathname.match(/players\/(\d+)/) : null;
        const ta = tr.querySelector('a[href*="/f1/"]');
        const tm = ta ? ta.pathname.match(/\/f1\/\d+\/(\d+)/) : null;
        return {n: c[0] || "", player: pa ? pa.textContent.trim() : (c[1] || ""), pid: pm ? pm[1] : "", tid: tm ? tm[1] : "", team_txt: c[2] || ""};
      }),
    }));

    const {d: dT} = await fdoc(base + "/teams");
    const tTab = Array.from(dT.querySelectorAll("table")).find(t => Array.from(t.querySelectorAll("th")).some(h => /Manager/.test(h.textContent)));
    S.teams = tTab ? Array.from(tTab.querySelectorAll("tbody tr")).map(tr => {
      const a = tr.querySelector('a[href*="/f1/"]');
      const m = a ? a.pathname.match(/\/f1\/\d+\/(\d+)/) : null;
      const c = cellsOf(tr);
      return [m ? m[1] : "", c[0] || "", c[1] || ""];   // team, manager only — never the email column
    }) : null;

    S.recordbook = tablesOf((await fdoc(base + "/recordbook")).d);
    S.settings = tablesOf((await fdoc(base + "/settings")).d).slice(0, 6);

    const schA = tabAnchor(d0, "Schedule", paths);
    S.schedules = {};
    if (schA) {
      const {d: dSch} = await fdoc(schA.href);
      const schedTable = doc => {
        for (const t of doc.querySelectorAll("table")) {
          const heads = Array.from(t.querySelectorAll("th")).map(h => h.textContent.trim());
          if (heads.includes("Wk") && heads.includes("Opponent")) {
            return Array.from(t.querySelectorAll("tbody tr")).map(tr => Array.from(tr.querySelectorAll("td")).map(td => td.textContent.trim().replace(/\s+/g, " ")).slice(0, 4));
          }
        }
        return null;
      };
      const anchors = [], seen = new Set();
      // only real team names: the page also has "Show all", "More" and similar
      // links with the same path, which would come back as bogus schedules
      const teamNames = new Set((S.teams || []).map(t => t[1]).filter(Boolean));
      for (const a of dSch.querySelectorAll("a")) {
        const nm = a.textContent.trim().replace(/\s+/g, " ");
        if (!nm || seen.has(nm) || (teamNames.size && !teamNames.has(nm))) continue;
        if (samePath(a.pathname, base) && a.search && a.closest("ul")) { seen.add(nm); anchors.push([nm, a.href]); }
      }
      for (const [nm, href] of anchors) {
        const rows = schedTable((await fdoc(href)).d);
        if (rows) S.schedules[nm] = rows;
      }
    }
    // Yahoo's roster-based weekly projections, read from the LIVE league page's matchup
    // module (document.body.innerText has real line breaks; fetched docs don't).
    try { S.projections = window.__egl.projections(); } catch (e) { S.projections = null; }
    // Yahoo does not flip a week to "final" (or refresh the schedule pages) until
    // Tuesday morning, so between the last whistle and that flip the schedule
    // still shows stale partial scores. The live matchup module is correct the
    // whole time, so capture it; "complete" means every roster has finished
    // (live equals projected for all 28 teams), which is safe to treat as final.
    try { S.live_week = window.__egl.liveWeek(); } catch (e) { S.live_week = null; }
    // Every team's own score in each playoff week, from its team page. The Sacko
    // Bowl (the league's own consolation bracket, see build_sacko in build_data.py)
    // is decided on these, and some of its teams have no Yahoo game that week, so
    // no matchup or schedule page carries their score. Live season only; weeks
    // that have not started yet are skipped.
    try {
      const wks = scoreWeeks || (/^\/f1\/\d+/.test(overviewPath) ? [15, 16, 17] : []);
      const cur = (S.live_week && S.live_week.week) || (S.projections && S.projections.week) || null;
      const tids = (S.teams || []).map(t => t[0]).filter(Boolean);
      S.week_scores = wks.length ? await window.__egl.weekScores(base, cur ? wks.filter(w => w <= cur) : wks, tids) : null;
    } catch (e) { S.week_scores = null; }
    try {
      const all = await window.__egl.playerStats(base, year);
      // keep only drafted players — that is all the draft report card needs, and it
      // keeps the payload that has to travel out through the page text channel small
      const want = new Set();
      for (const rd of S.draft) for (const pk of rd.picks) {
        want.add(pk.pid ? pk.pid : "DEF:" + pk.player.split(" (")[0].trim());
      }
      S.player_stats = {};
      for (const k of want) if (all[k]) S.player_stats[k] = {pts: all[k].pts, pos: all[k].pos};
      // and the five best UNDRAFTED players at each position: that is replacement level —
      // what a manager could have had for free off the waiver wire
      S.waiver_top = {};
      for (const [k, v] of Object.entries(all)) {
        if (want.has(k) || !v.pos) continue;
        (S.waiver_top[v.pos] = S.waiver_top[v.pos] || []).push({n: v.n, pts: v.pts});
      }
      for (const p in S.waiver_top) S.waiver_top[p] = S.waiver_top[p].sort((a, b) => b.pts - a.pts).slice(0, 5);
      // Current rosters, every player tagged with his positional rank on season
      // fantasy points (1 + players at that position who scored more). The "ALL"
      // list stops a few hundred deep, so a second pass over rostered-only players
      // picks up stashed / injured guys who sit below that cut.
      try {
        const pool = Object.assign({}, all);
        const taken = await window.__egl.playerStats(base, year, 400, "T");
        for (const [k, v] of Object.entries(taken)) if (!pool[k]) pool[k] = v;
        const teamNames = new Set((S.teams || []).map(t => t[1]));
        const byPos = {};
        for (const v of Object.values(pool)) if (v.pos) (byPos[v.pos] = byPos[v.pos] || []).push(v.pts);
        S.rosters = {};
        for (const v of Object.values(pool)) {
          if (!v.pos || !teamNames.has(v.own)) continue;
          const rank = 1 + byPos[v.pos].filter(x => x > v.pts).length;
          (S.rosters[v.own] = S.rosters[v.own] || []).push([v.pos, rank, v.n, v.pts, v.gp]);
        }
      } catch (e) { S.rosters = null; }
    } catch (e) { S.player_stats = null; S.waiver_top = null; }
    window.__egl.data[year] = S;
    try { sessionStorage.setItem("EGL_" + year, JSON.stringify(S)); } catch (e) {}
    return "OK " + year + " base=" + base + " standings=" + (S.standings ? S.standings.r.length : 0) +
      " draft=" + S.draft.length + " teams=" + (S.teams ? S.teams.length : 0) + " sched=" + Object.keys(S.schedules).length +
      " bracket=" + (S.bracket_text ? 1 : 0) + " players=" + (S.player_stats ? Object.keys(S.player_stats).length : 0) +
      " rostered=" + (S.rosters ? Object.values(S.rosters).reduce((a, r) => a + r.length, 0) : 0) +
      " weekScores=" + (S.week_scores ? Object.entries(S.week_scores).map(([w, r]) => w + ":" + Object.keys(r).length).join(",") : 0);
  };

  // One team's score for one week = the fantasy points of its starters (every
  // roster row whose slot is not BN or IR), summed over the offense, kicker and
  // defense tables on its team page. Checked against Yahoo's matchup scores for
  // 2026 weeks 5, 9 and 14: identical to the cent. "pending" counts starters
  // whose game is not final yet (a bye or an empty slot is done), so a week is
  // only safe to use once pending is 0 for the team.
  // Returns {week: {tid: {pts, starters, pending}}}.
  window.__egl.weekScores = async (base, weeks, tids) => {
    const sleep = ms => new Promise(z => setTimeout(z, ms));
    const out = {};
    for (const week of weeks) {
      out[week] = {};
      for (const tid of tids) {
        let d;
        try {
          const r = await fetch(`${base}/${tid}/team?week=${week}`, {credentials: "same-origin"});
          d = new DOMParser().parseFromString(await r.text(), "text/html");
        } catch (e) { continue; }
        d.querySelectorAll("style,script,noscript").forEach(e => e.remove());
        let pts = 0, starters = 0, pending = 0;
        for (const t of d.querySelectorAll("table")) {
          const hrows = Array.from(t.querySelectorAll("thead tr"));
          const lastH = hrows[hrows.length - 1];
          if (!lastH) continue;
          const ths = Array.from(lastH.querySelectorAll("th")).map(x => x.textContent.trim().replace(/\s+/g, " "));
          const iFp = ths.indexOf("Fan Pts");
          if (ths[0] !== "Pos" || iFp < 0) continue;
          for (const tr of t.querySelectorAll("tbody tr")) {
            const tds = Array.from(tr.querySelectorAll("td")).map(x => x.textContent.trim().replace(/\s+/g, " "));
            if (tds.length < ths.length) continue;
            // the body can carry extra cells between the slot and the stats, so
            // Fan Pts is counted from the right-hand end
            const pos = tds[0], fp = tds[iFp + tds.length - ths.length];
            if (!pos || pos === "BN" || pos === "IR") continue;
            starters++;
            const v = parseFloat(fp);
            if (!isNaN(v)) pts += v;
            if (!(/\bFinal\b/.test(tds[1]) || /\bBye\b/.test(tds[1]) || /\(Empty\)/i.test(tds[1]))) pending++;
          }
        }
        if (starters) out[week][tid] = {pts: Math.round(pts * 100) / 100, starters, pending};
        await sleep(300);
      }
    }
    return out;
  };

  // Parse "Team / record / live / projected vs live / projected / Team / record" blocks from the
  // league overview's matchup module. Returns {week, teams: [{team, live, proj}]}.
  window.__egl.projections = () => {
    const txt = document.body.innerText || "";
    const weekM = txt.match(/Matchups[^\n]*\n\s*Week (\d+)/);
    // blocks look like: Team\n0-0-0\n \n \n40.12\n105.53\n\tvs\t\n6.30\n102.80\n \n \nTeam\n0-0-0
    // once the season starts each record line gains a standing suffix: "0-1-0 | 11th"
    const re = /\n([^\n]+)\n(\d+-\d+-\d+)(?: \| \d+\w*)?\s+([\d.]+)\s+([\d.]+)\s+vs\s+([\d.]+)\s+([\d.]+)\s+([^\n]+)\n(\d+-\d+-\d+)/g;
    const teams = [];
    let m;
    while ((m = re.exec(txt))) {
      teams.push({team: m[1].trim(), live: +m[3], proj: +m[4]});
      teams.push({team: m[7].trim(), live: +m[5], proj: +m[6]});
    }
    return {week: weekM ? +weekM[1] : null, teams};
  };


  // The current week's games straight from the live matchup module, with a flag
  // for whether every roster is done. Used to publish a week that has finished
  // playing but that Yahoo has not finalized yet.
  window.__egl.liveWeek = () => {
    const txt = document.body.innerText || "";
    const week = +(txt.match(/Week (\d+) Matchups/) || [])[1] || null;
    const re = /\n([^\n]+)\n(\d+-\d+-\d+)(?: \| \d+\w*)?\s+([\d.]+)\s+([\d.]+)\s+vs\s+([\d.]+)\s+([\d.]+)\s+([^\n]+)\n(\d+-\d+-\d+)/g;
    const games = [];
    let m, complete = true;
    while ((m = re.exec(txt))) {
      const a = {team: m[1].trim(), live: +m[3], proj: +m[4]};
      const b = {team: m[7].trim(), live: +m[5], proj: +m[6]};
      for (const t of [a, b]) if (!(t.live > 0) || Math.abs(t.live - t.proj) > 0.001) complete = false;
      games.push([a.team, a.live, b.team, b.live]);
    }
    if (!games.length) return null;
    return {week, complete, games};
  };

  // Season fantasy points for every player, from the league Player List (paged).
  // Used for draft best/worst-pick value. Offense + kickers key by Yahoo player id;
  // team defenses have no player id, so they key as "DEF:<Name>".
  // Yahoo inserts a games-played column once the season starts, so the Fan Pts
  // cell is not at a fixed index. Find it from the last header row instead: the
  // body has a couple of leading cells (checkbox, note) with no matching th, so
  // the offset is simply (cells - headers).
  const colOf = (table, name) => {
    const hrows = Array.from(table.querySelectorAll("thead tr"));
    const last = hrows[hrows.length - 1];
    const body = table.querySelector("tbody tr");
    if (!last || !body) return null;
    const ths = Array.from(last.querySelectorAll("th")).map(x => x.textContent.trim().replace(/\s+/g, " "));
    const i = ths.indexOf(name);
    if (i < 0) return null;
    return i + (body.querySelectorAll("td").length - ths.length);
  };
  const fanPtsCol = (table) => colOf(table, "Fan Pts");

  // status "ALL" = every player; "T" = only players on a fantasy roster.
  // Each entry also carries "own" (the "Roster Status" cell: a fantasy team name,
  // "FA" or "W (date)") and "gp" (games played).
  window.__egl.playerStats = async (base, year, maxOff, status = "ALL") => {
    const sleep = ms => new Promise(z => setTimeout(z, ms));
    const out = {};
    const grab = async (pos, last) => {
      let col = null, ownCol = null, gpCol = null;
      for (let c = 0; c <= last; c += 25) {
        const url = `${base}/players?status=${status}&pos=${pos}&stat1=S_S_${year}&sort=PR&sdir=1&count=${c}`;
        let d;
        try {
          const r = await fetch(url, {credentials: "same-origin"});
          d = new DOMParser().parseFromString(await r.text(), "text/html");
        } catch (e) { break; }
        const table = d.querySelector("table");
        if (!table) break;
        if (col === null) { col = fanPtsCol(table); ownCol = colOf(table, "Roster Status"); gpCol = colOf(table, "GP*"); }
        if (col === null) break;
        const trs = table.querySelectorAll("tbody tr");
        if (!trs.length) break;
        for (const tr of trs) {
          const td = Array.from(tr.querySelectorAll("td")).map(x => x.textContent.trim().replace(/\s+/g, " "));
          if (td.length <= col) continue;
          const a = tr.querySelector('a[href*="/nfl/players/"]');
          let key = null, nm = null, ppos = null;
          if (a) {
            const m = a.getAttribute("href").match(/players\/(\d+)/);
            const pm = (td[2] || "").match(/-\s*(QB|RB|WR|TE|K)\b/);
            if (m) { key = m[1]; nm = a.textContent.trim(); ppos = pos === "K" ? "K" : (pm ? pm[1] : null); }
          } else if (pos === "DEF") {
            ppos = "DEF";
            nm = (td[2] || "").replace(/No new player.*$/, "").trim();
            // skip the position-legend rows Yahoo renders in the same table
            if (nm && !/^(Who is|Only |Any )/.test(nm)) key = "DEF:" + nm;
          }
          if (!key) continue;
          out[key] = {n: nm, pts: parseFloat(td[col]) || 0, pos: ppos,
            own: ownCol === null ? null : td[ownCol], gp: gpCol === null ? null : (parseInt(td[gpCol], 10) || 0)};
        }
        await sleep(250);
      }
    };
    await grab("O", maxOff || 400);
    await grab("K", 75);
    await grab("DEF", 75);
    return out;
  };

  window.__egl.render = (year) => {
    const json = JSON.stringify(window.__egl.data[year]);
    const pre = document.createElement("pre");
    pre.id = "egl-data";
    pre.textContent = json;
    document.body.replaceChildren(pre);
    document.title = "egl_" + year;
    return "rendered " + json.length + " chars";
  };
})();
"scraper ready"
