"""Normalize raw scraped season JSON into docs/data/league.json for the site.

Reads  data/raw/scraped/egl_all.json  (browser scrape of all seasons)
       data/sacko_bowl.json           (the league's own consolation bracket, if any)
Writes docs/data/league.json          (everything the static site renders)

Also prints a validation report: matchup mirror checks, bracket/podium
agreement, and manager-identity suspects that need a human eye.
"""

import json
import re
import statistics
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "scraped" / "egl_all.json"
SACKO = ROOT / "data" / "sacko_bowl.json"
SCORATHON = ROOT / "data" / "scorathon.json"
OUT = ROOT / "docs" / "data"
OUT.mkdir(parents=True, exist_ok=True)

WARN = []
NOTES = []


def warn(msg):
    WARN.append(msg)


def note(msg):
    NOTES.append(msg)


def norm(s: str) -> str:
    """Normalize a team name for identity matching across pages."""
    s = (s or "").replace("’", "'").replace(" ", " ")
    return re.sub(r"\s+", " ", s).strip().casefold()


def clean_manager(s: str) -> str:
    s = (s or "").strip()
    s = re.sub(r"(Co-)?Commissioner$", "", s).strip()
    return NAME_FIXES.get(s.lower(), s) or "?"


# Two Zachs in the league, so both carry a last initial everywhere they appear.
NAME_FIXES = {
    "zach olson": "Zach O",
    "zach": "Zach B",
}


# Hidden Yahoo accounts identified by Bennett; key = (year, normalized team name).
MANAGER_OVERRIDES = {
    ("2015", "rip my entire team"): "Kelly",
    ("2016", "green team"): "Kelly",
    ("2016", "jordan's choice team"): "Jordan Sirek",
    ("2017", "jordan's choice team"): "Jordan Sirek",
    ("2017", "juju headhunters inc"): "Bryan",
}


def fnum(s):
    try:
        return float(str(s).replace(",", ""))
    except ValueError:
        return None


# --------------------------------------------------------------------------
# per-season parsing
# --------------------------------------------------------------------------

def parse_teams(S):
    """tid -> {name, manager}; also norm-name -> tid index."""
    teams, byname = {}, {}
    for tid, name, mgr in S.get("teams") or []:
        if not tid:
            warn(f"{S['year']}: team row missing tid: {name}")
            continue
        manager = clean_manager(mgr)
        if "hidden" in manager.lower():
            override = MANAGER_OVERRIDES.get((str(S["year"]), norm(name)))
            if override:
                manager = override
            else:
                # keep unknown hidden accounts distinct; same team name across
                # years is assumed to be the same person
                manager = f"Mystery ({name.strip()})"
                warn(f"{S['year']}: unidentified hidden account: {name}")
        teams[tid] = {"name": name.strip(), "manager": manager}
        byname[norm(name)] = tid
    return teams, byname


def parse_standings(S, byname):
    """Yahoo standings rows -> final placements (+ divisions when present)."""
    st = S.get("standings")
    if not st:
        return {}
    heads = st["h"]

    def col(label):
        for i, h in enumerate(heads):
            if h.startswith(label):
                return i + 1  # +1 for prepended tid
        return None

    c_rank, c_wlt, c_div = col("Rank"), col("W-L-T"), col("Div")
    c_pf, c_pa, c_mv = col("PF"), col("PA"), col("Moves")
    out, division = {}, None
    for row in st["r"]:
        tid = row[0]
        if not tid:
            if len(row) >= 2 and row[1] and len(row[1]) < 20:
                division = row[1]
            continue
        rank_cell = row[c_rank] if c_rank and c_rank < len(row) else ""
        m = re.search(r"(\d+)", rank_cell or "")
        wlt = row[c_wlt] if c_wlt and c_wlt < len(row) else ""
        wm = re.match(r"(\d+)-(\d+)-(\d+)", wlt or "")
        out[tid] = {
            "final_rank": int(m.group(1)) if m else None,
            "flags": re.sub(r"[\d\s]", "", rank_cell or ""),
            "wlt": [int(wm.group(i)) for i in (1, 2, 3)] if wm else None,
            "pf": fnum(row[c_pf]) if c_pf and c_pf < len(row) else None,
            "pa": fnum(row[c_pa]) if c_pa and c_pa < len(row) else None,
            "moves": (lambda v: int(v) if v is not None else None)(fnum(row[c_mv])) if c_mv and c_mv < len(row) else None,
            "division": division,
        }
    return out


def parse_matchups(S, byname, playoff_start=None):
    """Dedupe the per-team schedules into one matchup list; verify mirrors."""
    seen = {}
    for tname, rows in (S.get("schedules") or {}).items():
        t = byname.get(norm(tname))
        if not t:
            warn(f"{S['year']}: schedule team not in teams: {tname}")
            continue
        for r in rows:
            if len(r) < 4:
                continue
            wk, opp, res, score = r[0], r[1], r[2], r[3]
            if res not in ("Win", "Loss", "Tie"):
                continue  # unplayed or mid-week game (in-progress season)
            sm = re.match(r"([\d.]+)\s*-\s*([\d.]+)", score or "")
            wm = re.match(r"(\d+)", str(wk).strip())
            if not sm or not wm:
                if opp and sm:
                    warn(f"{S['year']}: dropped schedule row for {tname}: wk cell '{wk}'")
                continue
            wk = wm.group(1)
            o = byname.get(norm(opp))
            if not o:
                warn(f"{S['year']}: opponent not found: {opp}")
                continue
            a, b = sorted([t, o], key=int)
            mine, theirs = float(sm.group(1)), float(sm.group(2))
            sa, sb = (mine, theirs) if a == t else (theirs, mine)
            key = (int(wk), a, b)
            if key in seen:
                pa, pb = seen[key]
                if abs(pa - sa) > 0.01 or abs(pb - sb) > 0.01:
                    warn(f"{S['year']} wk{wk}: mirror mismatch {a}v{b}: {pa}/{pb} vs {sa}/{sb}")
            else:
                seen[key] = (sa, sb)
    # A week that has finished playing but that Yahoo has not finalized yet is
    # missing from the schedules (no Win/Loss marker) and its scores there are
    # stale. Take it from the live matchup module instead.
    # Regular season only: from the first playoff week on, the live module holds
    # bracket games, which are not part of the regular-season record.
    live = S.get("live_week") or {}
    if live.get("complete") and live.get("week") and not (playoff_start and int(live["week"]) >= int(playoff_start)):
        wk = int(live["week"])
        if not any(w == wk for (w, _a, _b) in seen):
            added = 0
            for row in live.get("games") or []:
                if len(row) < 4:
                    continue
                an, asc, bn, bsc = row[0], row[1], row[2], row[3]
                t, o = byname.get(norm(an)), byname.get(norm(bn))
                if not t or not o:
                    warn(f"{S['year']} wk{wk}: live team not found: {an if not t else bn}")
                    continue
                a, b = sorted([t, o], key=int)
                sa, sb = (float(asc), float(bsc)) if a == t else (float(bsc), float(asc))
                seen[(wk, a, b)] = (sa, sb)
                added += 1
            if added:
                note(f"week {wk} taken from the live scoreboard ({added} games, Yahoo has not finalized it yet)")

    return [{"w": w, "a": a, "b": b, "as": s[0], "bs": s[1]}
            for (w, a, b), s in sorted(seen.items())]


def parse_schedule(S, byname):
    """Every scheduled matchup (played or not) as {w, a, b}, deduped."""
    seen, out = set(), []
    for tname, rows in (S.get("schedules") or {}).items():
        t = byname.get(norm(tname))
        if not t:
            continue
        for r in rows:
            if len(r) < 2:
                continue
            wm = re.match(r"(\d+)", str(r[0]).strip())
            o = byname.get(norm(r[1]))
            if not wm or not o:
                continue
            a, b = sorted([t, o], key=int)
            key = (int(wm.group(1)), a, b)
            if key in seen:
                continue
            seen.add(key)
            out.append({"w": key[0], "a": a, "b": b})
    return sorted(out, key=lambda g: (g["w"], int(g["a"])))


def parse_draft_value(S, draft, teams):
    """Rate every pick by what it returned relative to its draft slot, position-adjusted.

    Raw points would flag every late-round QB, K and DEF as a steal simply because
    those positions score a lot and get drafted late. So each player is first
    measured as value over replacement: points minus what the waiver wire offered
    at the same position (average of the three best undrafted players there). A
    kicker who scores 16 when the free ones scored 13 earned +3, not +16, and a
    player who trails the wire is worth 0 (you would just drop him). If the
    scrape has no waiver data, replacement falls back to the last starter-quality
    drafted player (starting slots x teams, flex split across RB/WR/TE).
    The slot baseline is then the draft itself sorted by that figure: the Nth-best
    is what pick N "should" have produced. value = vorp - baseline, zero-sum across
    the league. Team defenses have no Yahoo player id, so they match on name
    ("Rams (LAR - DEF)" -> "DEF:Rams").
    """
    stats = S.get("player_stats") or {}
    if not stats:
        return None
    n_teams = max(len(teams), 1)
    starters = {"QB": 1, "RB": 2, "WR": 3, "TE": 1, "K": 1, "DEF": 1}
    flex = {"RB": 0.4, "WR": 0.4, "TE": 0.2}
    repl_n = {p: round(n_teams * (starters[p] + flex.get(p, 0))) for p in starters}

    rows = []
    for overall, rnd, pick, tid, player, pid in draft["picks"]:
        key = pid if pid else "DEF:" + player.split(" (")[0].strip()
        st = stats.get(key)
        if st is None:
            continue
        rows.append({
            "overall": overall, "round": rnd, "pick": pick, "tid": tid,
            "player": player, "pts": round(float(st.get("pts") or 0), 2),
            "pos": st.get("pos") or "?",
        })
    if not rows:
        return None

    by_pos = {}
    for r in rows:
        by_pos.setdefault(r["pos"], []).append(r["pts"])
    repl = {}
    waiver = S.get("waiver_top") or {}
    for pos, pts in by_pos.items():
        free = [float(w.get("pts") or 0) for w in waiver.get(pos, [])][:3]
        if free:
            # what the waiver wire offered: average of the three best undrafted players
            repl[pos] = sum(free) / len(free)
        else:
            # fallback when the scrape had no waiver data: last starter-quality drafted player
            pts.sort(reverse=True)
            n = repl_n.get(pos, len(pts))
            repl[pos] = pts[min(n, len(pts)) - 1]
    for r in rows:
        r["repl"] = round(repl[r["pos"]], 2)
        # floored at zero: a player who trails the waiver wire is worth nothing extra,
        # you would just drop him for the free one. Keeps late-round "expected" at 0
        # instead of deeply negative, so a kicker barely beating free agency is not
        # crowned the steal of the draft.
        r["vorp"] = round(max(0.0, r["pts"] - repl[r["pos"]]), 2)

    scored = sum(1 for r in rows if r["pts"] > 0)
    baseline = sorted((r["vorp"] for r in rows), reverse=True)
    for rank, r in enumerate(sorted(rows, key=lambda r: -r["pts"]), 1):
        r["pts_rank"] = rank
    for r in rows:
        exp = baseline[min(r["overall"], len(baseline)) - 1]
        r["expected"] = round(exp, 2)
        r["value"] = round(r["vorp"] - exp, 2)
    rows.sort(key=lambda r: r["overall"])
    return {"rows": rows, "scored": scored, "n": len(rows), "replacement": {k: round(v, 2) for k, v in repl.items()}}


def parse_rosters(S, byname):
    """Current rosters from the player list: tid -> [[pos, pos_rank, name, pts, gp], ...].
    pos_rank is the player's rank at his position on season fantasy points."""
    raw = S.get("rosters") or {}
    out = {}
    for team, players in raw.items():
        tid = byname.get(norm(team))
        if not tid:
            warn(f"roster team unmapped: {team}")
            continue
        out[tid] = sorted(([p[0], int(p[1]), p[2], round(float(p[3] or 0), 2), int(p[4] or 0)] for p in players),
                          key=lambda p: (p[0], p[1]))
    return out or None


def parse_projections(S, byname):
    """Yahoo's roster-based weekly projections from the live league page -> {week, by_tid}."""
    raw = S.get("projections") or {}
    by_tid = {}
    for p in raw.get("teams") or []:
        tid = byname.get(norm(p.get("team", "")))
        if tid and p.get("proj"):
            by_tid[tid] = float(p["proj"])
    return {"week": raw.get("week"), "by_tid": by_tid}


ROUND_RE = re.compile(
    r"(Quarterfinal|Semifinal|Final|\d(?:st|nd|rd|th) Place Game)"
    r"\s*(\d{1,2})\s+(.*?)(?:\s*(\d{1,4}\.\d{2})|\s*Bye)"
    r"(?:\s*(\d{1,2})\s+(.*?)\s+(\d{1,4}\.\d{2}))?",
)
WEEK_RE = re.compile(r"Week (\d+):")


def parse_playoffs(S, byname):
    text = S.get("playoffs_text") or S.get("bracket_text") or ""
    text = text.replace(" ", " ")
    weeks = [(m.start(), int(m.group(1))) for m in WEEK_RE.finditer(text)]

    def week_at(pos):
        wk = None
        for p, w in weeks:
            if p <= pos:
                wk = w
        return wk

    games = []
    for m in ROUND_RE.finditer(text):
        rnd, seed1, name1, score1, seed2, name2, score2 = m.groups()
        g = {"round": rnd, "week": week_at(m.start())}
        t1 = byname.get(norm(name1))
        if not t1:
            warn(f"{S['year']} playoffs: unknown team '{name1}'")
            continue
        g["seedA"], g["a"] = int(seed1), t1
        if score1 is None:
            g["bye"] = True
        else:
            g["sA"] = float(score1)
        if name2:
            t2 = byname.get(norm(name2))
            if not t2:
                warn(f"{S['year']} playoffs: unknown team '{name2}'")
            else:
                g["seedB"], g["b"], g["sB"] = int(seed2), t2, float(score2)
        games.append(g)

    # During the playoffs Yahoo already lists the coming round, teams filled in
    # and both scores at 0.00 (or part-way through, mid-week). Those are not
    # results: only weeks that have finished count as games. The rest go out as
    # "upcoming" so the site can draw the bracket as it stands.
    live = S.get("live_week") or {}
    live_wk = live.get("week")

    def is_played(g):
        if "b" not in g:
            return True  # a bye
        if not (g.get("sA") or g.get("sB")):
            return False
        if live_wk and g.get("week"):
            return g["week"] < live_wk or (g["week"] == live_wk and bool(live.get("complete")))
        return True

    upcoming = [{k: v for k, v in g.items() if k not in ("sA", "sB")} for g in games if not is_played(g)]
    games = [g for g in games if is_played(g)]

    finals = [g for g in games if g["round"] == "Final" and "b" in g]
    podium_tids = []
    pod = S.get("podium") or []
    if pod and pod[0]:
        for cell in pod[0][:3]:
            tid = byname.get(norm(cell))
            podium_tids.append(tid)
            # until the season ends the first table on Yahoo's overview is not
            # the podium at all, so only complain once there is a final
            if not tid and cell and finals:
                warn(f"{S['year']}: podium name unmapped: {cell}")
    if finals:
        f = finals[-1]
        winner, loser = (f["a"], f["b"]) if f.get("sA", 0) > f.get("sB", 0) else (f["b"], f["a"])
        if podium_tids and podium_tids[0]:
            if winner != podium_tids[0]:
                warn(f"{S['year']}: bracket final winner != podium champion")
        else:
            # final played but Yahoo's podium not scraped: take it from the bracket
            third = [g for g in games if g["round"] == "3rd Place Game" and "b" in g]
            podium_tids = [winner, loser]
            if third:
                t = third[-1]
                podium_tids.append(t["a"] if t.get("sA", 0) > t.get("sB", 0) else t["b"])
            note(f"{S['year']}: podium taken from the bracket (no podium table in the scrape)")
    out = {"games": games, "podium": podium_tids}
    if upcoming:
        out["upcoming"] = upcoming
    return out


def build_sacko(y, S, cfg, teams, byname, reg, settings, weeks):
    """The Sacko Bowl: the league's own consolation bracket, run off Yahoo.

    The eight teams below the playoff line (seeds 7-14 with six playoff teams)
    play three weeks, losers keep playing, and every place gets a game:

      week 1   9 v 12 and 10 v 11; seeds 7, 8, 13, and 14 have byes
      week 2   A: 7 v winner of 10/11     B: 8 v winner of 9/12
               C: 14 v loser of 9/12      D: 13 v loser of 10/11
      week 3   winners of A and B play for 7th, losers of A and B for 9th,
               winners of C and D for 11th, losers of C and D for 13th;
               the loser of that last game finishes last

    Yahoo has no such bracket, so each game is decided by the two teams' own
    Yahoo scores that week, whoever Yahoo had them playing. Scores come from
    the scrape (week_scores: each team's starting lineup total, used only once
    every starter's game is final), from the live matchup module for a week
    that has just finished, or from data/sacko_bowl.json, which wins over both.
    A tie goes to the better seed. Seasons without an entry in
    data/sacko_bowl.json get no bracket.
    """
    c = cfg.get(str(y))
    if not c:
        return None
    np_ = settings.get("playoff_teams") or 6
    start = int(c.get("start_week") or settings.get("playoff_start") or 15)
    if not weeks or max(weeks) < start - 1:
        return None  # regular season still going: seeds are not final yet
    field = sorted(teams, key=lambda t: reg[t]["reg_rank"])[np_:]
    if len(field) != 8:
        warn(f"{y} Sacko Bowl: needs 8 teams below the playoff line, found {len(field)}")
        return None
    seed_of = {t: np_ + i + 1 for i, t in enumerate(field)}
    by_seed = {s: t for t, s in seed_of.items()}
    bowl_weeks = (start, start + 1, start + 2)

    scores = {w: {} for w in bowl_weeks}
    for wk, rows in (S.get("week_scores") or {}).items():
        if not str(wk).isdigit() or int(wk) not in scores:
            continue
        for tid, v in (rows or {}).items():
            if tid in seed_of and isinstance(v, dict) and v.get("starters") and v.get("pending") == 0:
                scores[int(wk)][tid] = round(float(v["pts"]), 2)
    live = S.get("live_week") or {}
    if live.get("complete") and live.get("week") in scores:
        wk = live["week"]
        for row in live.get("games") or []:
            for nm, sc in ((row[0], row[1]), (row[2], row[3])):
                tid = byname.get(norm(nm))
                if tid not in seed_of:
                    continue
                sc = round(float(sc), 2)
                if tid in scores[wk] and abs(scores[wk][tid] - sc) > 0.01:
                    warn(f"{y} Sacko Bowl wk{wk}: {teams[tid]['name']} lineup total "
                         f"{scores[wk][tid]} != Yahoo matchup score {sc}")
                scores[wk].setdefault(tid, sc)
    for wk, rows in (c.get("scores") or {}).items():
        if not str(wk).isdigit() or int(wk) not in scores:
            if rows:
                warn(f"{y} Sacko Bowl: scores given for week {wk}, which is not a bowl week")
            continue
        for key, v in (rows or {}).items():
            tid = key if key in teams else byname.get(norm(key))
            if tid not in seed_of:
                warn(f"{y} Sacko Bowl wk{wk}: '{key}' is not one of the eight bowl teams")
                continue
            scores[int(wk)][tid] = round(float(v), 2)

    k = lambda n: np_ + n  # 1..8 within the bowl -> league seed
    g1, g2 = f"{k(3)}v{k(6)}", f"{k(4)}v{k(5)}"
    spec = [
        (g1, start, {"seed": k(3)}, {"seed": k(6)}, None),
        (g2, start, {"seed": k(4)}, {"seed": k(5)}, None),
        ("A", start + 1, {"seed": k(1)}, {"w": g2}, None),
        ("B", start + 1, {"seed": k(2)}, {"w": g1}, None),
        ("C", start + 1, {"seed": k(8)}, {"l": g1}, None),
        ("D", start + 1, {"seed": k(7)}, {"l": g2}, None),
        (f"P{k(1)}", start + 2, {"w": "A"}, {"w": "B"}, k(1)),
        (f"P{k(3)}", start + 2, {"l": "A"}, {"l": "B"}, k(3)),
        (f"P{k(5)}", start + 2, {"w": "C"}, {"w": "D"}, k(5)),
        (f"P{k(7)}", start + 2, {"l": "C"}, {"l": "D"}, k(7)),
    ]
    done, games = {}, []

    def who(slot):
        if "seed" in slot:
            return by_seed[slot["seed"]]
        prev = done.get(slot.get("w") or slot.get("l"))
        return prev and prev["win" if "w" in slot else "lose"]

    for gid, wk, a, b, place in spec:
        ta, tb = who(a), who(b)
        g = {"id": gid, "week": wk, "a": a, "b": b, "ta": ta, "tb": tb}
        if place:
            g["place"] = place
        if ta and tb:
            have = [t in scores[wk] for t in (ta, tb)]
            if all(have):
                g["sa"], g["sb"] = scores[wk][ta], scores[wk][tb]
                if abs(g["sa"] - g["sb"]) < 1e-9:
                    g["tie"] = True  # better seed takes it
                    win = min(ta, tb, key=seed_of.get)
                    note(f"{y} Sacko Bowl game {gid}: tied at {g['sa']}, goes to the better seed")
                else:
                    win = ta if g["sa"] > g["sb"] else tb
                g["win"], g["lose"] = win, (tb if win == ta else ta)
                done[gid] = g
            elif any(have):
                missing = tb if have[0] else ta
                warn(f"{y} Sacko Bowl game {gid}: no week {wk} score for {teams[missing]['name']}")
        games.append(g)

    places = {}
    for g in games:
        if g.get("place") and g.get("win"):
            places[g["win"]], places[g["lose"]] = g["place"], g["place"] + 1
    # who can still finish last: everyone outside the top two seeds, until a
    # win in week 1 or in game C or D takes them out of the last-place game
    last_game = done.get(f"P{k(7)}")
    alive = {by_seed[k(n)] for n in range(3, 9)}
    for gid in (g1, g2, "C", "D"):
        if gid in done:
            alive.discard(done[gid]["win"])
    if last_game:
        alive = {last_game["lose"]}
    played = sorted({g["week"] for g in games if g.get("win")})
    return {
        "name": c.get("name") or "Sacko Bowl",
        "start": start,
        "seeds": {str(s): by_seed[s] for s in sorted(by_seed)},
        "games": games,
        "places": places,
        "last_alive": sorted(alive, key=seed_of.get),
        "last": last_game["lose"] if last_game else None,
        "through": played[-1] if played else None,
        "complete": len(places) == 8,
    }


def build_scorathon(y, S, cfg, teams, byname):
    """A one-week, whole-league high-score contest, named anew each year
    (2026: the Metapod Week 17 Memorial Fund Championship Weekend Scholarship
    Scorathon). Every team is in, whatever game it has that week, and the
    highest score wins. Scores are each team's own Yahoo total for the week:
    from the scrape (week_scores, used once every starter's game is final) or
    entered by hand in data/scorathon.json, which wins. Nothing is published
    until all teams have a score. Teams tied for the top score share the win.
    """
    c = cfg.get(str(y))
    if not c:
        return None
    week = int(c["week"])
    scores = {}
    for tid, v in ((S.get("week_scores") or {}).get(str(week)) or {}).items():
        if tid in teams and isinstance(v, dict) and v.get("starters") and v.get("pending") == 0:
            scores[tid] = round(float(v["pts"]), 2)
    for key, v in (c.get("scores") or {}).items():
        tid = key if key in teams else byname.get(norm(key))
        if tid not in teams:
            warn(f"{y} Scorathon: '{key}' is not a team in this season")
            continue
        scores[tid] = round(float(v), 2)
    out = {"name": c["name"], "week": week, "complete": len(scores) == len(teams)}
    if out["complete"]:
        top = max(scores.values())
        out["scores"] = scores
        out["winners"] = [t for t in teams if scores[t] == top]
    elif scores:
        warn(f"{y} Scorathon: week {week} scores for only {len(scores)} of {len(teams)} teams, not published")
    return out


def parse_draft(S, byname, teams):
    picks, slots = [], {}
    rounds = S.get("draft") or []
    per_round = max((len(r.get("picks", [])) for r in rounds), default=0)
    for r in rounds:
        rm = re.search(r"(\d+)", r.get("round") or "")
        if not rm:
            continue
        rd = int(rm.group(1))
        for p in r.get("picks", []):
            nm = re.search(r"(\d+)", p.get("n") or "")
            if not nm:
                continue
            pk = int(nm.group(1))
            tid = p.get("tid") or ""
            if tid not in teams:
                txt = (p.get("team_txt") or "").replace("...", "").strip()
                cand = [t for t, v in teams.items() if norm(v["name"]).startswith(norm(txt)[:12])]
                tid = cand[0] if len(cand) == 1 else None
                if not tid:
                    warn(f"{S['year']} draft {rd}.{pk}: team unmapped '{p.get('team_txt')}'")
                    continue
            if rd == 1:
                slots[tid] = pk
            picks.append([(rd - 1) * per_round + pk, rd, pk, tid, p.get("player") or "", p.get("pid") or ""])
    return {"rounds": len(rounds), "per_round": per_round, "slots": slots, "picks": picks}


def parse_settings(S):
    tables = S.get("settings") or []
    kv = {}
    if tables:
        for row in tables[0].get("r", []):
            if len(row) >= 2:
                kv[row[0].rstrip(":")] = row[1]
    scoring = {}
    if len(tables) > 1:
        for row in tables[1].get("r", []):
            if len(row) >= 2 and row[0]:
                key = re.sub(r"\(?Yahoo Default(?::[^)]*\))?$", "", row[0]).strip()
                scoring[key] = row[1]
    playoff = kv.get("Playoffs", "")
    pm = re.search(r"(\d+) teams? - Week (\d+)", playoff)
    return {
        "league_name": kv.get("League Name"),
        "scoring_type": kv.get("Scoring Type"),
        "max_teams": kv.get("Max Teams"),
        "playoff_teams": int(pm.group(1)) if pm else None,
        "playoff_start": int(pm.group(2)) if pm else None,
        "divisions": kv.get("Divisions", "No"),
        "roster": kv.get("Roster Positions"),
        "ppr": scoring.get("Receptions"),
        "pass_td": scoring.get("Passing Touchdowns"),
        "trade_end": kv.get("Trade End Date"),
    }


# --------------------------------------------------------------------------
# aggregation
# --------------------------------------------------------------------------

def mgr_key(name):
    return norm(name)


def build():
    raw = json.loads(RAW.read_text(encoding="utf-8"))
    years = sorted(k for k in raw if k.isdigit())
    sacko_cfg = json.loads(SACKO.read_text(encoding="utf-8")) if SACKO.exists() else {}
    scorathon_cfg = json.loads(SCORATHON.read_text(encoding="utf-8")) if SCORATHON.exists() else {}

    seasons = {}
    name_history = []
    champions = []

    for y in years:
        S = raw[y]
        teams, byname = parse_teams(S)
        standings = parse_standings(S, byname)
        settings = parse_settings(S)
        matchups = parse_matchups(S, byname, settings.get("playoff_start"))
        playoffs = parse_playoffs(S, byname)
        draft = parse_draft(S, byname, teams)
        # older archives omit the Playoffs setting — infer from the bracket
        if not settings.get("playoff_teams"):
            seeds = [g.get(k) for g in playoffs["games"] for k in ("seedA", "seedB") if g.get(k)]
            settings["playoff_teams"] = max(seeds) if seeds else None
        if not settings.get("playoff_start"):
            wks = [g["week"] for g in playoffs["games"] if g.get("week")]
            settings["playoff_start"] = min(wks) if wks else None

        n_teams = len(teams)
        weeks = sorted({m["w"] for m in matchups})
        for w in weeks:
            n = sum(1 for m in matchups if m["w"] == w)
            if n != n_teams // 2:
                warn(f"{y} wk{w}: {n} matchups for {n_teams} teams")

        # regular-season table + weekly stats
        reg = {t: {"w": 0, "l": 0, "t": 0, "pf": 0.0, "pa": 0.0, "crowns": 0,
                   "ap_w": 0, "ap_l": 0, "scores": []} for t in teams}
        by_week = defaultdict(list)
        for m in matchups:
            by_week[m["w"]].append(m)
        for w, ms in by_week.items():
            scores = []
            for m in ms:
                scores += [(m["a"], m["as"]), (m["b"], m["bs"])]
                a, b = reg[m["a"]], reg[m["b"]]
                a["pf"] += m["as"]; a["pa"] += m["bs"]
                b["pf"] += m["bs"]; b["pa"] += m["as"]
                a["scores"].append((w, m["as"])); b["scores"].append((w, m["bs"]))
                if abs(m["as"] - m["bs"]) < 1e-9:
                    a["t"] += 1; b["t"] += 1
                elif m["as"] > m["bs"]:
                    a["w"] += 1; b["l"] += 1
                else:
                    b["w"] += 1; a["l"] += 1
            top = max(s for _, s in scores)
            for t, s in scores:
                below = sum(1 for _, s2 in scores if s2 < s)
                above = sum(1 for _, s2 in scores if s2 > s)
                reg[t]["ap_w"] += below
                reg[t]["ap_l"] += above
                if abs(s - top) < 1e-9:
                    reg[t]["crowns"] += 1

        all_scores = [s for t in reg.values() for _, s in t["scores"]]
        season_mean = statistics.mean(all_scores) if all_scores else 0.0

        for t, r in reg.items():
            games = r["w"] + r["l"] + r["t"]
            r["ppg"] = round(r["pf"] / games, 2) if games else 0
            r["papg"] = round(r["pa"] / games, 2) if games else 0
            r["ppg_norm"] = round(100 * r["ppg"] / season_mean, 1) if season_mean else None
            r["papg_norm"] = round(100 * r["papg"] / season_mean, 1) if season_mean else None
            ap_games = r["ap_w"] + r["ap_l"]
            exp_wins = games * r["ap_w"] / ap_games if ap_games else 0
            r["luck"] = round(r["w"] + 0.5 * r["t"] - exp_wins, 2)
            r["pf"] = round(r["pf"], 2); r["pa"] = round(r["pa"], 2)
            del r["scores"]

        reg_rank = sorted(reg, key=lambda t: (-(reg[t]["w"] + 0.5 * reg[t]["t"]), -reg[t]["pf"]))
        for i, t in enumerate(reg_rank, 1):
            reg[t]["reg_rank"] = i

        # The league's own consolation bracket. Once all four place games are in,
        # its places replace Yahoo's final rank for those eight teams, so every
        # page that reads final_rank (finishes, last place, the Sacko Shrine)
        # follows the Sacko Bowl. Yahoo's number is kept as yahoo_rank.
        sacko = build_sacko(y, S, sacko_cfg, teams, byname, reg, settings, weeks)
        if sacko and sacko["complete"]:
            for t, place in sacko["places"].items():
                st = standings.setdefault(t, {})
                st["yahoo_rank"] = st.get("final_rank")
                st["final_rank"] = place

        if settings.get("league_name"):
            name_history.append({"year": int(y), "name": settings["league_name"]})
        # a season is still being played until its championship game is in
        in_progress = not any(g["round"] == "Final" and "b" in g for g in playoffs["games"])
        if in_progress:
            playoffs["podium"] = []
        champ_tid = None if in_progress else (playoffs.get("podium") or [None])[0]
        if champ_tid:
            champions.append({"year": int(y), "tid": champ_tid,
                              "team": teams[champ_tid]["name"],
                              "manager": teams[champ_tid]["manager"]})

        seasons[y] = {
            "league_id": S.get("league_id"),
            "teams": teams,
            "standings": standings,
            "reg": reg,
            "matchups": matchups,
            "playoffs": playoffs,
            "draft": draft,
            "settings": settings,
            "season_mean_score": round(season_mean, 2),
            "weeks": weeks,
            "in_progress": in_progress,
            "schedule": parse_schedule(S, byname),
            "projections": (None if (S.get("live_week") or {}).get("complete")
                            else parse_projections(S, byname)),
            "draft_value": parse_draft_value(S, draft, teams),
            "rosters": parse_rosters(S, byname),
        }
        if sacko:
            seasons[y]["sacko"] = sacko
        scorathon = build_scorathon(y, S, scorathon_cfg, teams, byname)
        if scorathon:
            seasons[y]["scorathon"] = scorathon

    # ---- manager registry ------------------------------------------------
    managers = {}
    for y in years:
        sn = seasons[y]
        for tid, tv in sn["teams"].items():
            mk = mgr_key(tv["manager"])
            m = managers.setdefault(mk, {"name": tv["manager"], "seasons": {}})
            st = sn["standings"].get(tid, {})
            r = sn["reg"][tid]
            pod = sn["playoffs"]["podium"]
            n_teams = len(sn["teams"])
            playoff_teams = sn["settings"].get("playoff_teams")
            made = None
            ip = sn.get("in_progress", False)
            if ip:
                result = "in-progress"
            elif pod and tid == pod[0]:
                result = "champion"
            elif pod and len(pod) > 1 and tid == pod[1]:
                result = "runner-up"
            elif pod and len(pod) > 2 and tid == pod[2]:
                result = "third"
            else:
                fr = st.get("final_rank")
                if playoff_teams and fr:
                    made = fr <= playoff_teams
                result = "made-playoffs" if made else ("missed" if made is not None else "?")
            m["seasons"][y] = {
                "tid": tid, "team": tv["name"],
                "w": r["w"], "l": r["l"], "t": r["t"],
                "pf": r["pf"], "pa": r["pa"],
                "ppg": r["ppg"], "papg": r["papg"],
                "ppg_norm": r["ppg_norm"], "papg_norm": r["papg_norm"],
                "luck": r["luck"], "crowns": r["crowns"],
                "ap_w": r["ap_w"], "ap_l": r["ap_l"],
                "reg_rank": r["reg_rank"],
                "final_rank": None if ip else st.get("final_rank"),
                "division": st.get("division"),
                # Yahoo marks division winners with a dagger in the final standings
                "div_champ": (not ip) and "\u2020" in (st.get("flags") or ""),
                "moves": st.get("moves"),
                "result": result,
                "last_place": (not ip) and st.get("final_rank") == n_teams,
                "draft_slot": sn["draft"]["slots"].get(tid),
            }

    # career aggregates + cross-season streaks
    for mk, m in managers.items():
        ss = m["seasons"]
        games = [(int(y), s) for y, s in ss.items()]
        w = sum(s["w"] for _, s in games); l = sum(s["l"] for _, s in games)
        t = sum(s["t"] for _, s in games)
        norm_vals = [s["ppg_norm"] for _, s in games if s["ppg_norm"]]
        finishes = [s["final_rank"] for _, s in games if s["final_rank"]]
        slots = [s["draft_slot"] for _, s in games if s["draft_slot"]]
        m["career"] = {
            "seasons": len(ss),
            "w": w, "l": l, "t": t,
            "pct": round((w + 0.5 * t) / max(w + l + t, 1), 3),
            "pf": round(sum(s["pf"] for _, s in games), 2),
            "pa": round(sum(s["pa"] for _, s in games), 2),
            "avg_ppg_norm": round(statistics.mean(norm_vals), 1) if norm_vals else None,
            "avg_finish": round(statistics.mean(finishes), 2) if finishes else None,
            "best_finish": min(finishes) if finishes else None,
            "worst_finish": max(finishes) if finishes else None,
            "titles": sum(1 for _, s in games if s["result"] == "champion"),
            "div_titles": sum(1 for _, s in games if s.get("div_champ")),
            "podiums": sum(1 for _, s in games if s["result"] in ("champion", "runner-up", "third")),
            "last_places": sum(1 for _, s in games if s["last_place"]),
            "playoff_apps": sum(1 for _, s in games if s["result"] in ("champion", "runner-up", "third", "made-playoffs")),
            "crowns": sum(s["crowns"] for _, s in games),
            "luck": round(sum(s["luck"] for _, s in games), 1),
            "avg_draft_slot": round(statistics.mean(slots), 1) if slots else None,
        }

    # ---- chronological per-manager game log (for streaks + H2H) ----------
    def tid_mgr(y, tid):
        tv = seasons[y]["teams"].get(tid)
        return mgr_key(tv["manager"]) if tv else None

    game_log = []  # (year, week, mgrA, mgrB, sA, sB, playoff?)
    for y in years:
        sn = seasons[y]
        for m in sn["matchups"]:
            game_log.append((int(y), m["w"], tid_mgr(y, m["a"]), tid_mgr(y, m["b"]),
                             m["as"], m["bs"], False))
        for g in sn["playoffs"]["games"]:
            if "b" in g and "sA" in g and "sB" in g:
                game_log.append((int(y), g.get("week") or 99, tid_mgr(y, g["a"]),
                                 tid_mgr(y, g["b"]), g["sA"], g["sB"], True))
    game_log.sort(key=lambda g: (g[0], g[1]))

    streaks = defaultdict(lambda: {"cur": 0, "best_w": 0, "best_l": 0})
    for y, w, a, b, sa, sb, po in game_log:
        if sa == sb or not a or not b:
            continue
        winner, loser = (a, b) if sa > sb else (b, a)
        sw = streaks[winner]
        sw["cur"] = sw["cur"] + 1 if sw["cur"] >= 0 else 1
        sw["best_w"] = max(sw["best_w"], sw["cur"])
        sl = streaks[loser]
        sl["cur"] = sl["cur"] - 1 if sl["cur"] <= 0 else -1
        sl["best_l"] = max(sl["best_l"], -sl["cur"])
    for mk in managers:
        s = streaks.get(mk, {"cur": 0, "best_w": 0, "best_l": 0})
        managers[mk]["streaks"] = {"longest_win": s["best_w"], "longest_loss": s["best_l"],
                                   "current": s["cur"]}

    # ---- head-to-head matrix ---------------------------------------------
    h2h = defaultdict(lambda: defaultdict(lambda: {"w": 0, "l": 0, "t": 0,
                                                   "pf": 0.0, "pa": 0.0, "games": 0,
                                                   "po_w": 0, "po_l": 0}))
    for y, w, a, b, sa, sb, po in game_log:
        if not a or not b:
            continue
        for me, opp, sm, so in ((a, b, sa, sb), (b, a, sb, sa)):
            cell = h2h[me][opp]
            cell["games"] += 1
            cell["pf"] = round(cell["pf"] + sm, 2)
            cell["pa"] = round(cell["pa"] + so, 2)
            if sm > so:
                cell["w"] += 1
                if po:
                    cell["po_w"] += 1
            elif sm < so:
                cell["l"] += 1
                if po:
                    cell["po_l"] += 1
            else:
                cell["t"] += 1

    # ---- record book ------------------------------------------------------
    def game_records():
        rows = []
        for y in years:
            sn = seasons[y]
            mean = sn["season_mean_score"]
            for m in sn["matchups"]:
                for tid, s, opp, so in ((m["a"], m["as"], m["b"], m["bs"]),
                                        (m["b"], m["bs"], m["a"], m["as"])):
                    rows.append({
                        "year": int(y), "week": m["w"], "tid": tid,
                        "team": sn["teams"][tid]["name"],
                        "manager": sn["teams"][tid]["manager"],
                        "score": s, "opp_score": so,
                        "opp": sn["teams"][opp]["name"],
                        "norm": round(100 * s / mean, 1) if mean else None,
                        "won": s > so, "margin": round(s - so, 2),
                    })
        return rows

    rows = game_records()
    def top(key, n=10, rev=True, flt=None):
        pool = [r for r in rows if (flt(r) if flt else True)]
        return sorted(pool, key=key, reverse=rev)[:n]

    records = {
        "high_score": top(lambda r: r["score"]),
        "high_score_norm": top(lambda r: r["norm"] or 0),
        "low_score": top(lambda r: r["score"], rev=False),
        "biggest_blowout": top(lambda r: r["margin"], flt=lambda r: r["won"]),
        "closest_game": top(lambda r: abs(r["margin"]), rev=False, flt=lambda r: r["margin"] != 0),
        "best_loss": top(lambda r: r["score"], flt=lambda r: not r["won"]),
        "worst_win": top(lambda r: r["score"], rev=False, flt=lambda r: r["won"]),
        "combined_high": [],
        "combined_low": [],
    }
    combos = []
    for y in years:
        sn = seasons[y]
        for m in sn["matchups"]:
            combos.append({"year": int(y), "week": m["w"],
                           "a": sn["teams"][m["a"]]["name"], "b": sn["teams"][m["b"]]["name"],
                           "as": m["as"], "bs": m["bs"],
                           "total": round(m["as"] + m["bs"], 2)})
    records["combined_high"] = sorted(combos, key=lambda c: c["total"], reverse=True)[:10]
    records["combined_low"] = sorted(combos, key=lambda c: c["total"])[:10]

    # ---- manager identity report -----------------------------------------
    keys = sorted(managers)
    suspects = []
    for i, k1 in enumerate(keys):
        for k2 in keys[i + 1:]:
            f1, f2 = k1.split()[0], k2.split()[0]
            if f1 == f2:
                suspects.append((managers[k1]["name"], managers[k2]["name"]))

    out = {
        "league": {
            "name": "The Excellent Gentlemen",
            "slug": "bennettisthebest",
            "name_history": name_history,
            "years": [int(y) for y in years],
            "champions": champions,
        },
        "seasons": seasons,
        "managers": managers,
        "h2h": {a: dict(b) for a, b in h2h.items()},
        "records": records,
    }
    (OUT / "league.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")

    # ---- report ----------------------------------------------------------
    print(f"Wrote {OUT / 'league.json'} ({(OUT / 'league.json').stat().st_size // 1024} KB)")
    print(f"Seasons: {len(seasons)}  Managers: {len(managers)}  Games: {len(game_log)}")
    print("\nName history:", [f"{h['year']}: {h['name']}" for h in name_history])
    print("\nChampions:")
    for c in champions:
        print(f"  {c['year']}  {c['team']}  ({c['manager']})")
    print("\nManager career table:")
    for mk in sorted(managers, key=lambda k: -managers[k]["career"]["seasons"]):
        c = managers[mk]["career"]
        print(f"  {managers[mk]['name']:<14} {c['seasons']:>2} szn  {c['w']}-{c['l']}-{c['t']}"
              f"  pct {c['pct']:.3f}  titles {c['titles']}  avg finish {c['avg_finish']}"
              f"  normPPG {c['avg_ppg_norm']}  luck {c['luck']:+}")
    if suspects:
        print("\nPOSSIBLE same-person managers (need Bennett's confirmation):")
        for a, b in suspects:
            print(f"  {a}  <->  {b}")
    for y in years:
        sk = seasons[y].get("sacko")
        if not sk:
            continue
        tn = lambda t: seasons[y]["teams"][t]["name"] if t else "?"
        print(f"\n{y} {sk['name']}: " + ("final" if sk["complete"] else
              f"through week {sk['through']}" if sk["through"] else "no games played yet"))
        for g in sk["games"]:
            if g.get("win"):
                print(f"  wk{g['week']} {g['id']:<6} {tn(g['ta'])} {g['sa']} - {g['sb']} {tn(g['tb'])}"
                      f"  -> {tn(g['win'])}{' (tie, better seed)' if g.get('tie') else ''}")
        if sk["places"]:
            print("  places: " + ", ".join(f"{p}. {tn(t)}" for t, p in sorted(sk["places"].items(), key=lambda x: x[1])))
        print("  can still finish last: " + ", ".join(tn(t) for t in sk["last_alive"]))
    for y in years:
        sc = seasons[y].get("scorathon")
        if not sc:
            continue
        tn = lambda t: seasons[y]["teams"][t]["name"]
        print(f"\n{y} {sc['name']} (week {sc['week']}): " + (
            "won by " + " and ".join(f"{tn(t)} ({sc['scores'][t]})" for t in sc["winners"]) if sc["complete"] else "not played yet"))
    if NOTES:
        print("\nNotes:")
        for n in NOTES:
            print("  " + n)
    print(f"\nWarnings ({len(WARN)}):")
    for w in WARN[:40]:
        print("  " + w)
    if len(WARN) > 40:
        print(f"  ... and {len(WARN) - 40} more")


if __name__ == "__main__":
    build()
