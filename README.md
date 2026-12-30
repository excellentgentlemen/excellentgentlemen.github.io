# Fantasy League History Site

Turns a Yahoo fantasy football league's full history into a static website:
season archives, all-time standings, head-to-head records, record book, and more.

## How it works

1. **Fetch** — Python scripts pull every season of league data from the Yahoo
   Fantasy Sports API and store raw JSON under `data/raw/` (local only).
2. **Build** — a build script normalizes the raw data into compact JSON under
   `docs/data/`.
3. **Site** — `docs/` is a static website (served by GitHub Pages) that renders
   that data. No backend needed.

## One-time setup

1. Create a Yahoo developer app at <https://developer.yahoo.com/apps/>:
   - Redirect URI: exactly `https://localhost:8080`
   - Permissions: **Fantasy Sports — Read**
   - Pick the app type that issues both a Client ID and a Client Secret
     ("Installed Application" / "Confidential Client").
2. Copy `.env.template` to `.env` and fill in the Client ID and Secret.
3. Authorize (opens Yahoo, click Agree, paste the redirect URL back):

   ```
   .venv\Scripts\python scripts\authorize.py
   ```

## Refreshing data (during the season)

```
.venv\Scripts\python scripts\fetch_league.py
.venv\Scripts\python scripts\build_data.py
git add docs/data && git commit -m "Week update" && git push
```

GitHub Pages redeploys automatically on push.

## Sacko Bowl

The league's own consolation bracket for the eight teams below the playoff line
(seeds 7-14, weeks 15-17). Losers keep playing, every place from 7th to 14th gets
a game, and the loser of the 13th place game finishes last. Yahoo cannot run this
bracket, so each game is decided by the two teams' own Yahoo scores that week.

- `data/sacko_bowl.json` turns it on for a season and can hold hand-entered scores.
- `scripts/browser_scrape.js` reads every team's score for weeks 15-17 from its
  team page (`week_scores`), because seeds 13 and 14 have no Yahoo game.
- `scripts/build_data.py` (`build_sacko`) lays out the bracket, resolves the games,
  and, once all four place games are in, replaces Yahoo's final rank for those
  eight teams with the Sacko Bowl places. Yahoo's number is kept as `yahoo_rank`.
- The site shows it on This Season and on the season page (`sackoHTML` in `docs/js/main.js`).


## Scorathon

A one-week, whole-league high-score contest with a new name each year (2026: the
Metapod Week 17 Memorial Fund Championship Weekend Scholarship Scorathon). All
teams are in, and the highest score that week wins.

- `data/scorathon.json` holds each season's name and week, and can hold hand-entered scores.
- Scores come from the same `week_scores` scrape the Sacko Bowl uses.
- `scripts/build_data.py` (`build_scorathon`) publishes the result once every team's week is final.
- The site shows it on This Season, on the season page, and on Honors (`scorathonHTML` in `docs/js/main.js`).
