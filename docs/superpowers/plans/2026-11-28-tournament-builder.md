# Tournament Builder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a single-file UtilityBelt applet that builds teams (random or manual) and runs single-elimination or round-robin tournaments, with saved tournaments in localStorage.

**Architecture:** One file `applets/tournament-builder.html`. Pure tournament logic lives in one `<script>` block between `/* TB-LOGIC-START */` and `/* TB-LOGIC-END */` markers, exposed as `var TBLogic = (function(){ … return {…}; })();`. A Node test file extracts that block and runs it in `vm`, so logic is tested without a browser. A second `<script>` holds state, storage I/O and rendering, and calls only `TBLogic`.

**Tech Stack:** Plain HTML/CSS/JS (ES2017, no libraries). Tests: Node 26 built-in `node:test` + `node:assert/strict`.

**Spec:** `docs/superpowers/specs/2026-11-28-tournament-builder-design.md`

## Global Constraints

- One self-contained file `applets/tournament-builder.html`; no external libraries, CDNs, or build step.
- `<head>` includes `<link rel="stylesheet" href="../assets/ub-nav.css">` and `<script src="../assets/ub-nav.js" defer></script>`; body top padding ≥ 52px.
- System font stack, CSS variables, light + dark via `prefers-color-scheme`, own accent colour.
- Storage key `ub-tournament-builder-v1`; corrupt data copied to `ub-tournament-builder-v1-backup`; all localStorage access in try/catch.
- Wording is sport-neutral: "match", "win", "draw", "advances". Never "goals", "sets", "score".
- Points: win 3, draw 1, loss 0. Draws only in league stages.
- No drag-only interactions; tap targets ≥ 44px tall.
- Standings/champions are derived from matches, never stored.
- Work on branch `tournament-builder`; commit only with the user's OK.

## Review Focus

1. **Awkward team counts in a bracket** (2, 3, 5, 6, 7 teams) → correct bye count, byes auto-advance, final exists. Tests in Task 2.
2. **Odd team count in a league, and legs > 1** → one team rests per round, each pair meets exactly `legs` times. Tests in Task 3.
3. **Messy name input** (blank lines, spaces, duplicates, team count > names) → blanks dropped, duplicates kept but reported, team count capped. Tests in Task 1.
4. **Changing an early bracket result after later rounds were played** → downstream results cleared and the count reported before confirm. Tests in Task 2.
5. **Corrupt storage or a junk import file** → app starts empty / shows an error, never a blank page. Tests in Task 4.

---

### Task 1: Scaffold, test harness, name parsing and random split

**Files:**
- Create: `applets/tournament-builder.html`
- Create: `tests/tournament-builder.test.mjs`
- Modify: `index.html` (append to `applets` array)

**Interfaces:**
- Produces:
  - `TBLogic.parseNames(text: string) -> { names: string[], duplicates: string[] }` — split on newlines, trim, drop empty; `duplicates` lists each repeated name once (case-insensitive compare, first spelling).
  - `TBLogic.splitRandom(names: string[], teamCount: number, rng?: () => number) -> string[][]` — Fisher–Yates shuffle with `rng` (default `Math.random`), then deal round-robin into `min(teamCount, names.length)` arrays. Throws `RangeError` if `teamCount < 2`.
  - `TBLogic.uid(prefix: string) -> string` — e.g. `"tm_k3j9x2"`; unique within a page session.
  - Test helper `loadLogic()` in the test file: reads the HTML, takes text between the markers, runs it in `vm.createContext({})`, returns `context.TBLogic`.

- [ ] **Step 1: Create branch** — `git checkout -b tournament-builder`.
- [ ] **Step 2: Scaffold the HTML** with head (title "Tournament Builder", nav links), empty `<main id="app">`, the marked logic script returning `{}`, and an empty app script. Add to `index.html`: `{ name: "Tournament Builder", file: "tournament-builder.html", description: "Split people into teams, then run a knockout bracket or a points league — tap who won." }`.
- [ ] **Step 3: Write failing tests**

```js
test('parseNames trims, drops blanks, reports duplicates', () => {
  const r = L.parseNames('  Sam \n\nLee\n sam\n\t\nAva  ');
  assert.deepEqual(r.names, ['Sam', 'Lee', 'sam', 'Ava']);
  assert.deepEqual(r.duplicates, ['Sam']);
});
test('splitRandom sizes differ by at most 1 and keep every name', () => {
  const names = ['a','b','c','d','e','f','g'];
  const teams = L.splitRandom(names, 3, seeded(1));
  assert.equal(teams.length, 3);
  assert.deepEqual(teams.map(t => t.length).sort(), [2,2,3]);
  assert.deepEqual(teams.flat().sort(), names);
});
test('splitRandom caps team count at number of names', () => {
  assert.equal(L.splitRandom(['a','b'], 5, seeded(1)).length, 2);
});
test('splitRandom rejects fewer than 2 teams', () => {
  assert.throws(() => L.splitRandom(['a','b'], 1), RangeError);
});
```
(`seeded(n)` = small deterministic LCG defined in the test file.)

- [ ] **Step 4: Run** `node --test tests/` → FAIL (`parseNames is not a function`).
- [ ] **Step 5: Implement** `parseNames`, `splitRandom`, `uid`.
- [ ] **Step 6: Run** `node --test tests/` → all pass.

---

### Task 2: Single-elimination bracket logic

**Files:** Modify `applets/tournament-builder.html` (logic block); Test `tests/tournament-builder.test.mjs`

**Interfaces:**
- Match shape (both formats): `{ id, round, slot, a: teamId|null, b: teamId|null, result: null|'a'|'b'|'draw', bye: boolean, next: {matchId, side:'a'|'b'}|null }`.
- Produces:
  - `TBLogic.seedPositions(size: number) -> number[]` — standard placement, 1-based seeds. Build from `[1,2]`; each pass maps every `s` to `[s, len*2+1-s]`.
  - `TBLogic.buildBracket(seedIds: string[]) -> Match[]` — size = next power of 2 ≥ n (n ≥ 2). Round 1 slot `i` pairs positions `2i`,`2i+1`; seed > n is a bye → `bye: true`, real team in `a`, `b: null`, `result: 'a'`, winner already placed in next match. Match at round r slot s links to round r+1 slot `floor(s/2)`, side `s%2===0 ? 'a' : 'b'`. Ordered by round then slot.
  - `TBLogic.setBracketResult(matches, matchId, result: 'a'|'b'|null) -> { matches: Match[], cleared: number }` — returns a deep copy. Places winner in `next` (or `null` when result is null). If the team placed downstream changed and that downstream match had a result, clear it and cascade; `cleared` counts results cleared (not including the edited match). Throws on `'draw'` or on bye matches.
  - `TBLogic.bracketChampion(matches) -> teamId|null` — winner of the final round's single match.
  - `TBLogic.roundName(round, totalRounds) -> string` — `"Final"`, `"Semifinal"`, `"Quarterfinal"`, else `"Round N"`.

- [ ] **Step 1: Write failing tests**

```js
test('seedPositions(8)', () => assert.deepEqual(L.seedPositions(8), [1,8,4,5,2,7,3,6]));
test('bracket for 2 teams is just a final', () => {
  const m = L.buildBracket(['A','B']);
  assert.equal(m.length, 1); assert.equal(m[0].a, 'A'); assert.equal(m[0].b, 'B');
});
test('bracket for 3 teams: seed 1 gets a bye into the final', () => {
  const m = L.buildBracket(['A','B','C']);
  assert.equal(m.length, 3);
  assert.equal(m.filter(x => x.bye).length, 1);
  assert.equal(m.find(x => x.round === 2).a, 'A');
});
for (const [n, byes] of [[5,3],[6,2],[7,1],[8,0]]) test(`bracket ${n} teams has ${byes} byes`, () => {
  const m = L.buildBracket([...'ABCDEFGH'].slice(0, n));
  assert.equal(m.filter(x => x.bye).length, byes);
  assert.equal(m.filter(x => x.round === 1).length, 4);
});
test('changing a round-1 result clears later results that depended on it', () => {
  let m = L.buildBracket(['A','B','C','D']);           // R1: A-D, B-C
  const [s1, s2] = m.filter(x => x.round === 1);
  m = L.setBracketResult(m, s1.id, 'a').matches;        // A
  m = L.setBracketResult(m, s2.id, 'a').matches;        // B
  const fin = m.find(x => x.round === 2);
  m = L.setBracketResult(m, fin.id, 'a').matches;       // A champion
  assert.equal(L.bracketChampion(m), 'A');
  const r = L.setBracketResult(m, s1.id, 'b');          // D beats A instead
  assert.equal(r.cleared, 1);
  const fin2 = r.matches.find(x => x.round === 2);
  assert.equal(fin2.a, 'D'); assert.equal(fin2.result, null);
  assert.equal(L.bracketChampion(r.matches), null);
});
test('re-recording the same winner clears nothing', () => {
  // same setup as above through the final, then:
  // const r = L.setBracketResult(m, s1.id, 'a'); assert.equal(r.cleared, 0); assert.equal(L.bracketChampion(r.matches), 'A');
});
test('draw is rejected in a bracket', () => {
  const m = L.buildBracket(['A','B']);
  assert.throws(() => L.setBracketResult(m, m[0].id, 'draw'));
});
test('roundName', () => {
  assert.equal(L.roundName(3,3), 'Final'); assert.equal(L.roundName(2,3), 'Semifinal');
  assert.equal(L.roundName(1,3), 'Quarterfinal'); assert.equal(L.roundName(1,4), 'Round 1');
});
```

- [ ] **Step 2: Run** `node --test tests/` → new tests FAIL.
- [ ] **Step 3: Implement** the five functions.
- [ ] **Step 4: Run** `node --test tests/` → all pass.

---

### Task 3: League schedule and standings

**Files:** Modify `applets/tournament-builder.html` (logic block); Test `tests/tournament-builder.test.mjs`

**Interfaces:**
- Produces:
  - `TBLogic.buildLeague(teamIds: string[], legs: number) -> Match[]` — circle method: if n odd, add a rest placeholder; fix index 0, rotate the rest each round; round r pairs `i` with `m-1-i`. Pairs with the placeholder produce **no match**. Legs repeat the cycle with rounds numbered continuously and `a`/`b` swapped on odd legs. `bye: false`, `next: null`, `slot` = index within round. `legs` clamped to 1–4.
  - `TBLogic.restingTeams(teamIds, matches, round) -> string[]` — teams with no match in that round.
  - `TBLogic.setLeagueResult(matches, matchId, result: 'a'|'b'|'draw'|null) -> Match[]` — deep copy with that result set.
  - `TBLogic.standings(teamIds, matches) -> Row[]`, `Row = { teamId, played, w, d, l, pts, rank: number, rankLabel: string }` — sorted. Ordering: points; then for each tied group, head-to-head points using only matches between group members; if that splits the group, reapply head-to-head to each still-tied subgroup (only its own members' matches), recursively until no further split; groups still tied fall to total wins; still tied share a rank. `rank` = 1 + number of teams strictly ahead; `rankLabel` is `"=2"` when shared, else `"2"`.
  - `TBLogic.leagueChampions(teamIds, matches) -> string[]` — `[]` until every match has a result; otherwise the teamIds with rank 1.

- [ ] **Step 1: Write failing tests**

```js
test('4 teams, 1 leg: 6 matches over 3 rounds, nobody plays twice in a round', () => {
  const m = L.buildLeague(['A','B','C','D'], 1);
  assert.equal(m.length, 6); assert.equal(Math.max(...m.map(x => x.round)), 3);
  for (const r of [1,2,3]) { const ts = m.filter(x => x.round === r).flatMap(x => [x.a, x.b]); assert.equal(new Set(ts).size, ts.length); }
});
test('5 teams: 10 matches, 5 rounds, exactly one team rests each round', () => {
  const ids = ['A','B','C','D','E']; const m = L.buildLeague(ids, 1);
  assert.equal(m.length, 10);
  for (let r = 1; r <= 5; r++) assert.equal(L.restingTeams(ids, m, r).length, 1);
});
test('2 legs: every pair meets exactly twice', () => {
  const m = L.buildLeague(['A','B','C'], 2);
  const count = {}; for (const x of m) { const k = [x.a, x.b].sort().join(); count[k] = (count[k] || 0) + 1; }
  assert.deepEqual(Object.values(count), [2,2,2]);
});
test('points 3/1/0 and columns', () => {
  // A beats B, A draws C, B beats C
  const rows = L.standings(['A','B','C'], results([['A','B','a'],['A','C','draw'],['B','C','a']]));
  assert.deepEqual(rows.map(r => [r.teamId, r.pts, r.w, r.d, r.l, r.played]),
    [['A',4,1,1,0,2],['B',3,1,0,1,2],['C',1,0,1,1,2]]);
});
test('three-way tie resolved by reapplied head-to-head', () => {
  // A,B,C all 6 pts. 3-way H2H: A 6, B 3, C 3. Reapplied to B,C only: B 3, C 0.
  // (Without reapplication B and C would also tie on wins (2 each) and share 2nd.)
  const fx = [['A','B','a'],['A','B','a'],['A','C','b'],['B','C','a'],['B','D','a'],['C','D','a']];
  const rows = L.standings(['A','B','C','D'], results(fx));
  assert.deepEqual(rows.map(r => r.teamId), ['A','B','C','D']);
  assert.deepEqual(rows.map(r => r.rankLabel), ['1','2','3','4']);
  assert.deepEqual(rows.map(r => r.pts), [6,6,6,0]);
});
test('unbreakable tie shares rank', () => {
  // A draws B only → both 1 pt, H2H level, wins level
  const rows = L.standings(['A','B'], results([['A','B','draw']]));
  assert.deepEqual(rows.map(r => r.rankLabel), ['=1','=1']);
  assert.deepEqual(L.leagueChampions(['A','B'], results([['A','B','draw']])), ['A','B']);
});
test('no champion until all matches played', () => {
  const m = L.buildLeague(['A','B','C'], 1);
  assert.deepEqual(L.leagueChampions(['A','B','C'], L.setLeagueResult(m, m[0].id, 'a')), []);
});
```
(`results(list)` = test helper making Match objects `{id:'m'+i, round:1, slot:i, a, b, result, bye:false, next:null}`.)

- [ ] **Step 2: Run** `node --test tests/` → new tests FAIL.
- [ ] **Step 3: Implement** the five functions.
- [ ] **Step 4: Run** `node --test tests/` → all pass.

---

### Task 4: Tournament objects, storage parsing, import/export

**Files:** Modify `applets/tournament-builder.html` (logic block); Test `tests/tournament-builder.test.mjs`

**Interfaces:**
- Tournament shape exactly as the spec's Data model (single stage in v1; `bye` field added to matches).
- Produces:
  - `TBLogic.newTournament(name: string, now: number) -> Tournament` — `status:'setup'`, empty teams/unassigned, one stage `{ type:'bracket', teamIds:[], settings:{legs:1}, seeding:[], matches:[] }`.
  - `TBLogic.startTournament(t: Tournament) -> Tournament` — validates (≥2 teams, all named, names unique case-insensitively; throws `Error` with a user-facing message otherwise), sets `stage.teamIds` from teams, builds matches (`buildBracket(stage.seeding)` — seeding defaults to team order — or `buildLeague(teamIds, legs)`), `status:'running'`.
  - `TBLogic.stageChampions(stage) -> string[]` — `[bracketChampion]` (or `[]`) for brackets, `leagueChampions` for leagues.
  - `TBLogic.refreshStatus(t) -> Tournament` — `'finished'` when `stageChampions` non-empty, else `'running'` (leaves `'setup'` alone).
  - `TBLogic.parseStored(raw: string|null) -> { state: {version:1, tournaments: Tournament[]}, corrupt: boolean }` — null/empty → empty state, `corrupt:false`; unparsable or wrong shape → empty state, `corrupt:true`.
  - `TBLogic.importData(state, data: unknown) -> { state, added: number }` — accepts one tournament or `{tournaments:[…]}`; each must have string `name`, array `teams`, array `stages`, else throws `Error('This file isn\'t a Tournament Builder export.')`. Colliding tournament ids get a fresh `uid('t')`.
  - `TBLogic.exportData(tournaments: Tournament[]) -> string` — `JSON.stringify({version:1, tournaments}, null, 2)`.

- [ ] **Step 1: Write failing tests** — `startTournament` throws for 1 team, for duplicate names ("Falcons"/"falcons"), and builds 1 match for a 2-team bracket and 3 matches for a 3-team league; `parseStored('{oops')` → `corrupt:true`, `tournaments.length === 0`; `parseStored(null)` → `corrupt:false`; `importData` of `{"hello":1}` throws the exact message above; importing a tournament whose id already exists yields `added:1`, two tournaments, distinct ids; `exportData` → `importData` round-trips a running tournament unchanged except id handling.
- [ ] **Step 2: Run** `node --test tests/` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node --test tests/` → all pass.

---

### Task 5: App shell, storage I/O and Saved Tournaments screen

**Files:** Modify `applets/tournament-builder.html` (CSS + app script)

**Interfaces:**
- Consumes: `TBLogic.parseStored`, `newTournament`, `importData`, `exportData`.
- Produces (app script, used by Tasks 6–7):
  - `state` (module-level) and `save()` — writes `state` to `ub-tournament-builder-v1`, bumping the edited tournament's `updatedAt`.
  - `route` = `{ screen: 'list' } | { screen: 'setup', id } | { screen: 'run', id }`; `go(route)` re-renders; current route mirrored in `location.hash` (`#/`, `#/setup/<id>`, `#/run/<id>`) so refresh keeps your place.
  - `render()` dispatching to `renderList()`, `renderSetup(t)`, `renderRun(t)`.
  - `toast(message, actionLabel?, onAction?)` — bottom toast, auto-hides after 5 s.

Behaviour per spec "Saved tournaments": list sorted by `updatedAt` desc; row shows name, Bracket/League, team count, status (Setup / In progress / Finished · <champion(s)>), updated date; actions Open (setup → setup screen, else run), Rename (prompt), Delete (confirm). "New tournament" creates `newTournament("Tournament – <locale date>")` and opens setup. Export all / Import (file input, `.json`); export per row. Corrupt storage on load → copy raw to backup key and toast "Saved data couldn't be read — started fresh (a backup was kept)." Empty state copy explains the tool.

- [ ] **Step 1: Implement** shell, styles (light/dark variables, cards, ≥44px buttons), list screen, import/export via Blob download.
- [ ] **Step 2: Verify in browser** — open the file, create/rename/delete a tournament, refresh (persists), export then import (duplicate appears), put `{oops` in localStorage and reload (toast, no crash). Check at 375px and 1280px widths.

---

### Task 6: Setup screen and team builder

**Files:** Modify `applets/tournament-builder.html`

**Interfaces:**
- Consumes: `parseNames`, `splitRandom`, `uid`, `startTournament`, `save`, `go`, `toast`.

Behaviour per spec "Setup": name field; format toggle (Bracket / League); league "Each pair plays N times" (1–4). Random split panel: textarea, duplicate warning listing `duplicates`, team-count input (2…names), "Split into teams" / "Reshuffle" (confirm if teams exist). Manual: "Add team". Team cards: rename, add member, rename/remove member, "Move to…" `<select>` per member (teams + Unassigned), delete team (members → unassigned; Unassigned card only when non-empty). Bracket seeding list: Shuffle + up/down buttons; kept in sync with team add/delete. "Start tournament" → `startTournament`, show its error message inline on failure, else `go({screen:'run', id})`. Every edit calls `save()`.

- [ ] **Step 1: Implement.**
- [ ] **Step 2: Verify in browser** — 7 names into 3 teams gives sizes 3/2/2; reshuffle asks first; move a member between teams on a 375px viewport; delete a team → Unassigned appears; duplicate team names block start with a message; start bracket and league both reach run screen.

---

### Task 7: Run screen — match panel, bracket view, standings, finishing

**Files:** Modify `applets/tournament-builder.html`

**Interfaces:**
- Consumes: `setBracketResult`, `setLeagueResult`, `restingTeams`, `standings`, `stageChampions`, `refreshStatus`, `roundName`, `buildBracket`, `buildLeague`, `save`, `toast`.

Behaviour per spec "Run" and "Format rules":
- Current-match panel: first unplayed, non-bye match (by round, slot), labelled "Round N · Match M" (bracket uses `roundName`); two full-width team buttons; "Draw" only in league. Tap records immediately, then `toast('Recorded', 'Undo', …)` restoring the previous matches.
- Bracket edit of a played match: if `setBracketResult(...).cleared > 0`, confirm "This will clear N later result(s)." first.
- Matches tab: all matches grouped by round, each tappable to set/change/clear result; league rounds list resting teams ("X rests"); byes shown as "bye", not tappable.
- Bracket tab: ≥ 900px wide → all rounds as columns with SVG connector lines, winners highlighted; narrower → round tabs, one round at a time.
- Table tab (league): Rank (rankLabel), Team, P, W, D, L, Pts; under 420px hide W/D/L columns behind a "Show W/D/L" toggle.
- Wide layout (≥ 900px): match panel left, bracket/table right; phone: single column with tabs.
- Champion banner when `stageChampions` non-empty: "🏆 <name> wins!" or "Joint champions: A & B".
- Header actions: Edit names (team and member names; members can be added/moved/removed; teams can't be added/removed), "Restart with these teams" (confirm → regenerate matches, status running), Big screen toggle (adds `body.big` → larger type, hides edit actions), Fullscreen (`requestFullscreen` where available, button hidden otherwise).
- After every result: `refreshStatus`, `save()`.

- [ ] **Step 1: Implement.**
- [ ] **Step 2: Verify in browser** — 6-team bracket: byes shown, play to champion, change a quarterfinal winner → confirm shows count, final cleared; Undo toast works. 5-team league: draws, resting team listed, reapplied head-to-head table order matches hand calculation, joint champions banner on a level finish. Big screen and phone (375px) layouts readable; long team names (30 chars) wrap without overflow.

---

### Task 8: Final check

- [ ] **Step 1:** `node --test tests/` → all pass.
- [ ] **Step 2:** Open `index.html`, confirm the new card links to the applet and the back badge returns home.
- [ ] **Step 3:** Run the code-review pass over the branch; fix findings; re-run tests.
- [ ] **Step 4:** Ask the user before committing / merging.
