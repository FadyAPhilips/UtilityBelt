# Tournament Builder — Design

Date: 2026-11-28
Status: draft for approval

## Intent

A new UtilityBelt applet for running casual tournaments: badminton with friends, a Sunday school competition, a FIFA night. It must not care what the game is. It only records **who won** (or a draw, where allowed). It must be quick to use one-handed on a phone and readable on a TV across a room.

## Goals

1. **Team builder** — enter names + a team count and get a random split, or create teams by hand and add members. Teams and members stay editable.
2. **Tournament**, in one of two formats:
   - **Single elimination bracket.**
   - **Points league (round robin)** — no elimination; 3 points for a win, 1 for a draw, 0 for a loss.
3. **Saved tournaments** — a list of past and in-progress tournaments kept in the browser, which can be reopened, renamed and deleted.
4. Works well on phone, laptop and TV.

## Non-goals (v1)

- **Group stage → knockout ("World Cup" format).** Planned for a later version. The data model must allow it without migrating saved data (see Data model).
- Recording scores, goals or any sport-specific stats.
- Double elimination, Swiss pairings, fixed-number-of-rounds leagues.
- Sync between devices or accounts. Data lives in one browser's localStorage.
- Scheduling by time/court.

## Anti-goals

- Anything sport-specific in the UI or wording ("goals", "sets", etc.). Use "match", "win", "draw".
- Needing an internet connection, a build step, or a backend. It must work offline at a court.
- A UI that's fiddly on a phone: no drag-only interactions, no tiny tap targets.

## Constraints (from the project)

- One self-contained file: `applets/tournament-builder.html`. Plain HTML/CSS/JS, no external libraries or CDNs.
- Register it in the `applets` array in `index.html` (name "Tournament Builder", file `tournament-builder.html`, one-line description).
- Include the shared nav in `<head>`: `<link rel="stylesheet" href="../assets/ub-nav.css">` and `<script src="../assets/ub-nav.js" defer></script>`. The badge floats at the top, so leave top padding (other applets use ~52px).
- Follow the existing applet look: system font stack, CSS variables for colors, light + dark via `prefers-color-scheme`, cards/fieldsets with rounded corners. Pick its own accent color.
- Persistence via `localStorage`, wrapped in try/catch as the other applets do.

## Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| **Single file, tournament stored as a list of stages** | Slightly more structure up front; the World Cup format later is "points stage → bracket stage" with no data migration. | **Chosen** |
| Single file, tournament stored with a flat `format: "bracket" \| "league"` | A bit simpler today; forces a migration of saved tournaments when the combined format arrives. | Rejected |
| Multiple files / shared JS modules, or a framework | Breaks the "one page per tool, no build" pattern; frameworks from a CDN need internet. | Rejected |

## Screens and flow

```
Saved tournaments  ──►  Setup (name, format, teams)  ──►  Run (matches + bracket/table)
      ▲                                                          │
      └──────────────────────────── back ────────────────────────┘
```

### 1. Saved tournaments (landing screen)

- "New tournament" button at the top.
- One list, most recently updated first, no fixed slot count. Each row: name, format (Bracket / League), team count, status (Setup / In progress / Finished + champion name), last updated date.
- Row actions: Open, Rename, Delete (with confirm).
- **Export / Import (builder's call to include — recommended):** export one tournament (or all) as a JSON file; import a JSON file. This is the only way to move a tournament from a phone to a TV laptop, since storage is per-browser.
- Empty state explains what the tool does and points at "New tournament".

### 2. Setup

Fields: tournament name (default "Tournament – <date>"), format (Bracket / League), and for League: **"Each pair plays N times"** (1–4, default 1).

**Team builder** — two modes on the same screen, switchable at any time:

- **Random split:** a textarea of names (one per line; blank lines and surrounding whitespace ignored; duplicates allowed but flagged), a team count (2 … number of names), and a "Split into teams" button. Split is a uniform shuffle dealt round-robin, so team sizes differ by at most 1. "Reshuffle" redoes it. Setting team count = number of names gives everyone their own "team" (singles).
- **Manual:** "Add team" creates an empty team; each team has an "add member" input.

- **Individuals** (added 2026-11-28): everyone competes as themselves. Names go in a textarea → "Add these players", or one at a time via "Add player". Each player is stored as a one-member team named after them (`tournament.solo = true`), so brackets, leagues, seeding and storage are unchanged. Cards show just the player name (rename / remove; no members, no Unassigned pool). All wording switches from "team(s)" to "player(s)". Switching between Individuals and a team mode clears the current entries after a confirm and puts everyone's names back in the names box (merged, no duplicates).

In the team modes the result is a list of team cards that can be edited:
- Rename a team (default names "Team 1", "Team 2", …).
- Add, rename, remove a member.
- **Move a member to another team** via a "Move to…" picker on the member (works on phone). Drag-and-drop on desktop is optional extra, never the only way.
- Delete a team (its members go back to an "Unassigned" pool, shown only when non-empty, from which they can be moved).

Validation before starting: at least 2 teams, every team has a name, team names unique. Empty teams are allowed (a team can be just a name, e.g. FIFA players entered as team names).

**Seeding (Bracket only):** teams are randomly ordered by default with a "Shuffle seeding" button and up/down controls to reorder by hand.

"Start tournament" generates the matches and moves to Run.

**After starting:** team and member *names* stay editable (fix typos). Adding/removing teams is locked; to change the field, the user restarts (a "Restart with these teams" action that discards results after confirm). This is my call, to keep brackets and schedules consistent.

### 3. Run

**Layout adapts to width:**

- **Phone (narrow):** a single column. Top: the **next unplayed match** as two big tap targets (team names, full width), with a "Draw" button between them in League mode only. Below: tabs for *Matches* and *Bracket* or *Table*.
- **Laptop / TV (wide):** current match on one side, bracket or standings on the other.

```
Phone                          Wide
┌──────────────────┐           ┌───────────────┬───────────────────────────┐
│ Round 2 · Match 3│           │ Round 2·Match3│  Bracket / Standings      │
│ ┌──────────────┐ │           │ [ Falcons  ]  │                           │
│ │   Falcons    │ │           │   [ Draw ]    │                           │
│ └──────────────┘ │           │ [ Comets   ]  │                           │
│     [ Draw ]     │           │               │                           │
│ ┌──────────────┐ │           │ Up next: …    │                           │
│ │   Comets     │ │           │               │                           │
│ └──────────────┘ │           └───────────────┴───────────────────────────┘
│ [Matches][Table] │
└──────────────────┘
```

- **Any match can be recorded in any order** from the Matches list, not only "next". The current-match panel just suggests the first unplayed one.
- Tapping a winner records it immediately; an **Undo** toast appears for a few seconds. A recorded result can also be changed later from the match list.
- **Big-screen toggle** (builder's call, recommended): a button that scales type up and hides setup controls for showing on a TV; plus a Fullscreen button using the Fullscreen API where supported.
- When all matches are done, show a champion banner (or tied champions in League — see tiebreakers).

## Format rules

### Single elimination

- Bracket size = next power of 2 ≥ team count. Byes = size − team count, given to the top seeds (seed order from setup). A bye auto-advances and is shown as "bye", not as a match to record.
- Standard seeding placement (1 v 16, 8 v 9, …) so byes and top seeds are spread across the bracket.
- **No draws.** Each match is "pick who advances".
- Changing an earlier result: if the winner changes, every later match that depended on it is cleared (after confirm listing how many results will be cleared).
- No third-place match in v1 (my call; easy to add later as a stage option).
- Bracket view: wide screens show all rounds as columns with connecting lines (`applets/merge-tree.html` already draws bracket diagrams; reuse its approach where it helps). Phones show one round at a time with round tabs (Round 1 / Quarterfinal / Semifinal / Final), winners highlighted.

### Points league (round robin)

- Schedule with the circle method: each round every team plays at most once; with an odd team count one team rests each round (shown as "rests"). Repeated N times for "each pair plays N times", swapping home/away order on alternate legs (order is cosmetic).
- Each match result is: Team A wins, Team B wins, or Draw.
- Points: win 3, draw 1, loss 0.
- Standings table columns: Rank, Team, Played, W, D, L, Pts. Phones may hide W/D/L behind a tap if too narrow.
- **Tiebreakers (in order):** (1) points; (2) head-to-head points among only the tied teams — **reapplied recursively**: if head-to-head splits a tied group but leaves a smaller subgroup still level, recompute head-to-head using only that subgroup's matches, repeating until nothing changes; (3) total wins; (4) still tied → shared rank (shown as "=2"). Example: A, B, C level on points; head-to-head among all three puts A first; B and C are then separated by their own B v C result; if still level, by total wins; else shared. (Decided by the user.) Tied teams at the top after all matches → "Joint champions". (Proposed by me, accepted in conversation.)
- Finished = every scheduled match has a result.

## Data model

One localStorage key, e.g. `ub-tournament-builder-v1`, holding:

```js
{
  version: 1,
  tournaments: [
    {
      id: "t_…",
      name: "Badminton Sunday",
      createdAt: 1764300000000,
      updatedAt: 1764300000000,
      status: "setup" | "running" | "finished",
      teams: [ { id: "tm_…", name: "Falcons", members: [ { id: "p_…", name: "Sam" } ] } ],
      unassigned: [ { id: "p_…", name: "Lee" } ],
      stages: [
        {
          id: "s_…",
          type: "bracket" | "league",
          // which teams play this stage; for v1 always all teams.
          // later: a league stage's top N feed a bracket stage.
          teamIds: ["tm_…"],
          settings: { legs: 1 },            // league only
          seeding: ["tm_…"],                // bracket only
          matches: [
            {
              id: "m_…",
              round: 1,                     // 1-based
              slot: 0,                      // position within round (bracket layout)
              a: "tm_…" | null,             // null = not yet known (bracket) or bye
              b: "tm_…" | null,
              result: null | "a" | "b" | "draw",
              // bracket only: where the winner goes
              next: { matchId: "m_…", side: "a" | "b" } | null
            }
          ]
        }
      ]
    }
  ]
}
```

- v1 tournaments always have exactly one stage. The stage list is there so the combined format can be added later without migrating saved data.
- Standings and champions are **derived** from matches, never stored, so editing a result can't leave stale totals.
- Save on every change. On load, if the stored JSON is missing or unparsable, start empty (don't crash) and keep the bad value under a backup key.
- Export/import use the same tournament object shape. Import gives imported tournaments fresh ids if they collide.

## Left to the builder

- Exact visual design, accent color, breakpoints, and the bracket's drawing technique (SVG vs CSS), within the constraints above.
- Whether to add drag-and-drop for members on desktop.
- How to structure the JS internally. Keeping the tournament logic (split, schedule, bracket build, standings) as pure functions separate from rendering is strongly encouraged so it can be checked independently.
- Wording of empty states, confirms and toasts.

## Calls I made (for review)

- One saved-tournament list instead of fixed slots.
- Teams can't be added/removed after start; names stay editable; "Restart with these teams" instead.
- Byes go to top seeds; standard seeding placement.
- Editing an earlier bracket result clears dependent results after confirm.
- No third-place match in v1.
- Byes get an explicit marker in the match data (e.g. `bye: true`), not just `null`, so "bye" and "not yet known" are distinguishable.
- "Split" / "Reshuffle" replaces any hand-edited teams, after a confirm.
- Members (unlike teams) can still be added, removed and moved after the tournament starts, since they don't affect matches.
- Export/Import JSON and the big-screen toggle are recommended inclusions.
