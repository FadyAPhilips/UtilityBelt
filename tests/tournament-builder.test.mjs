import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function loadLogic() {
  const html = readFileSync(new URL('../applets/tournament-builder.html', import.meta.url), 'utf8');
  const start = html.indexOf('/* TB-LOGIC-START */');
  const end = html.indexOf('/* TB-LOGIC-END */');
  if (start < 0 || end < 0) throw new Error('logic markers not found');
  const ctx = vm.createContext({});
  vm.runInContext(html.slice(start, end), ctx);
  // vm objects come from another realm; round-trip through JSON in assertions where needed.
  return ctx.TBLogic;
}
const L = loadLogic();
// Normalise cross-realm values so deepEqual compares plain data.
const plain = (v) => JSON.parse(JSON.stringify(v));

function seeded(n) {
  let s = n >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function results(list) {
  return list.map(([a, b, result], i) => ({ id: 'm' + i, round: 1, slot: i, a, b, result, bye: false, next: null }));
}

/* ---------- Task 1: names and random split ---------- */

test('parseNames trims, drops blanks, reports duplicates', () => {
  const r = plain(L.parseNames('  Sam \n\nLee\n sam\n\t\nAva  '));
  assert.deepEqual(r.names, ['Sam', 'Lee', 'sam', 'Ava']);
  assert.deepEqual(r.duplicates, ['Sam']);
});

test('splitRandom sizes differ by at most 1 and keep every name', () => {
  const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const teams = plain(L.splitRandom(names, 3, seeded(1)));
  assert.equal(teams.length, 3);
  assert.deepEqual(teams.map((t) => t.length).sort(), [2, 2, 3]);
  assert.deepEqual(teams.flat().sort(), names);
});

test('splitRandom caps team count at number of names', () => {
  assert.equal(L.splitRandom(['a', 'b'], 5, seeded(1)).length, 2);
});

test('splitRandom rejects fewer than 2 teams', () => {
  assert.throws(() => L.splitRandom(['a', 'b'], 1), (e) => e.name === 'RangeError');
});

test('uid is unique and prefixed', () => {
  const a = L.uid('tm'), b = L.uid('tm');
  assert.match(a, /^tm_/);
  assert.notEqual(a, b);
});

/* ---------- Task 2: single elimination ---------- */

test('seedPositions(8)', () => assert.deepEqual(plain(L.seedPositions(8)), [1, 8, 4, 5, 2, 7, 3, 6]));

test('bracket for 2 teams is just a final', () => {
  const m = L.buildBracket(['A', 'B']);
  assert.equal(m.length, 1);
  assert.equal(m[0].a, 'A');
  assert.equal(m[0].b, 'B');
  assert.equal(m[0].next, null);
});

test('bracket for 3 teams: seed 1 gets a bye into the final', () => {
  const m = L.buildBracket(['A', 'B', 'C']);
  assert.equal(m.length, 3);
  assert.equal(m.filter((x) => x.bye).length, 1);
  assert.equal(m.find((x) => x.round === 2).a, 'A');
});

for (const [n, byes] of [[5, 3], [6, 2], [7, 1], [8, 0]]) {
  test(`bracket ${n} teams has ${byes} byes`, () => {
    const m = L.buildBracket([...'ABCDEFGH'].slice(0, n));
    assert.equal(m.filter((x) => x.bye).length, byes);
    assert.equal(m.filter((x) => x.round === 1).length, 4);
    assert.equal(m.length, 7);
    for (const b of m.filter((x) => x.bye)) { assert.equal(b.result, 'a'); assert.equal(b.b, null); }
  });
}

function playFourTeamBracket() {
  let m = L.buildBracket(['A', 'B', 'C', 'D']); // R1: A-D, B-C
  const [s1, s2] = m.filter((x) => x.round === 1);
  m = L.setBracketResult(m, s1.id, 'a').matches; // A
  m = L.setBracketResult(m, s2.id, 'a').matches; // B
  const fin = m.find((x) => x.round === 2);
  m = L.setBracketResult(m, fin.id, 'a').matches; // A champion
  return { m, s1, s2, fin };
}

test('changing a round-1 result clears later results that depended on it', () => {
  const { m, s1 } = playFourTeamBracket();
  assert.equal(L.bracketChampion(m), 'A');
  const r = L.setBracketResult(m, s1.id, 'b'); // D beats A instead
  assert.equal(r.cleared, 1);
  const fin2 = r.matches.find((x) => x.round === 2);
  assert.equal(fin2.a, 'D');
  assert.equal(fin2.result, null);
  assert.equal(L.bracketChampion(r.matches), null);
});

test('re-recording the same winner clears nothing', () => {
  const { m, s1 } = playFourTeamBracket();
  const r = L.setBracketResult(m, s1.id, 'a');
  assert.equal(r.cleared, 0);
  assert.equal(L.bracketChampion(r.matches), 'A');
});

test('clearing a result empties the downstream slot', () => {
  const { m, s2 } = playFourTeamBracket();
  const r = L.setBracketResult(m, s2.id, null);
  assert.equal(r.cleared, 1);
  assert.equal(r.matches.find((x) => x.round === 2).b, null);
});

test('setBracketResult does not mutate its input', () => {
  const m = L.buildBracket(['A', 'B']);
  L.setBracketResult(m, m[0].id, 'a');
  assert.equal(m[0].result, null);
});

test('draw is rejected in a bracket', () => {
  const m = L.buildBracket(['A', 'B']);
  assert.throws(() => L.setBracketResult(m, m[0].id, 'draw'));
});

test('bye matches cannot be edited', () => {
  const m = L.buildBracket(['A', 'B', 'C']);
  assert.throws(() => L.setBracketResult(m, m.find((x) => x.bye).id, 'b'));
});

test('roundName', () => {
  assert.equal(L.roundName(3, 3), 'Final');
  assert.equal(L.roundName(2, 3), 'Semifinal');
  assert.equal(L.roundName(1, 3), 'Quarterfinal');
  assert.equal(L.roundName(1, 4), 'Round 1');
});

/* ---------- Task 3: league ---------- */

test('4 teams, 1 leg: 6 matches over 3 rounds, nobody plays twice in a round', () => {
  const m = L.buildLeague(['A', 'B', 'C', 'D'], 1);
  assert.equal(m.length, 6);
  assert.equal(Math.max(...m.map((x) => x.round)), 3);
  for (const r of [1, 2, 3]) {
    const ts = m.filter((x) => x.round === r).flatMap((x) => [x.a, x.b]);
    assert.equal(new Set(ts).size, ts.length);
  }
});

test('5 teams: 10 matches, 5 rounds, exactly one team rests each round', () => {
  const ids = ['A', 'B', 'C', 'D', 'E'];
  const m = L.buildLeague(ids, 1);
  assert.equal(m.length, 10);
  assert.equal(Math.max(...m.map((x) => x.round)), 5);
  for (let r = 1; r <= 5; r++) assert.equal(L.restingTeams(ids, m, r).length, 1);
});

test('2 legs: every pair meets exactly twice, rounds numbered continuously', () => {
  const m = L.buildLeague(['A', 'B', 'C'], 2);
  const count = {};
  for (const x of m) { const k = [x.a, x.b].sort().join(); count[k] = (count[k] || 0) + 1; }
  assert.deepEqual(Object.values(count), [2, 2, 2]);
  assert.equal(Math.max(...m.map((x) => x.round)), 6);
});

test('legs are clamped to 1-4', () => {
  assert.equal(L.buildLeague(['A', 'B'], 9).length, 4);
  assert.equal(L.buildLeague(['A', 'B'], 0).length, 1);
});

test('setLeagueResult sets a draw without mutating input', () => {
  const m = L.buildLeague(['A', 'B'], 1);
  const m2 = L.setLeagueResult(m, m[0].id, 'draw');
  assert.equal(m2[0].result, 'draw');
  assert.equal(m[0].result, null);
});

test('points 3/1/0 and columns', () => {
  // A beats B, A draws C, B beats C
  const rows = L.standings(['A', 'B', 'C'], results([['A', 'B', 'a'], ['A', 'C', 'draw'], ['B', 'C', 'a']]));
  assert.deepEqual(plain(rows.map((r) => [r.teamId, r.pts, r.w, r.d, r.l, r.played])),
    [['A', 4, 1, 1, 0, 2], ['B', 3, 1, 0, 1, 2], ['C', 1, 0, 1, 1, 2]]);
});

test('unplayed matches do not count', () => {
  const rows = L.standings(['A', 'B'], results([['A', 'B', null]]));
  assert.deepEqual(plain(rows.map((r) => r.played)), [0, 0]);
});

test('three-way tie resolved by reapplied head-to-head', () => {
  // A,B,C all 6 pts. 3-way H2H: A 6, B 3, C 3. Reapplied to B,C only: B 3, C 0.
  // (Without reapplication B and C would also tie on wins (2 each) and share 2nd.)
  const fx = [['A', 'B', 'a'], ['A', 'B', 'a'], ['A', 'C', 'b'], ['B', 'C', 'a'], ['B', 'D', 'a'], ['C', 'D', 'a']];
  const rows = L.standings(['A', 'B', 'C', 'D'], results(fx));
  assert.deepEqual(plain(rows.map((r) => r.teamId)), ['A', 'B', 'C', 'D']);
  assert.deepEqual(plain(rows.map((r) => r.rankLabel)), ['1', '2', '3', '4']);
  assert.deepEqual(plain(rows.map((r) => r.pts)), [6, 6, 6, 0]);
});

test('tie on points and head-to-head falls to total wins', () => {
  // A and B: 4 pts each, drew each other. A: 1 win + 1 draw... make wins differ:
  // A beats C (3), draws B (1) = 4, 1 win. B draws A (1), draws C (1), draws D (1), ... need B 4 with 0 wins: 4 draws.
  const fx = [['A', 'B', 'draw'], ['A', 'C', 'a'], ['B', 'C', 'draw'], ['B', 'D', 'draw'], ['B', 'E', 'draw']];
  const rows = L.standings(['A', 'B', 'C', 'D', 'E'], results(fx));
  assert.deepEqual(plain(rows.slice(0, 2).map((r) => [r.teamId, r.pts, r.rankLabel])), [['A', 4, '1'], ['B', 4, '2']]);
});

test('unbreakable tie shares rank and gives joint champions', () => {
  const fx = results([['A', 'B', 'draw']]);
  const rows = L.standings(['A', 'B'], fx);
  assert.deepEqual(plain(rows.map((r) => r.rankLabel)), ['=1', '=1']);
  assert.deepEqual(plain(L.leagueChampions(['A', 'B'], fx)), ['A', 'B']);
});

test('no champion until all matches played', () => {
  const m = L.buildLeague(['A', 'B', 'C'], 1);
  assert.deepEqual(plain(L.leagueChampions(['A', 'B', 'C'], L.setLeagueResult(m, m[0].id, 'a'))), []);
});

/* ---------- Task 4: tournaments, storage, import/export ---------- */

function withTeams(names, type) {
  const t = L.newTournament('T', 1000);
  t.teams = names.map((n, i) => ({ id: 'tm' + i, name: n, members: [] }));
  t.stages[0].type = type || 'bracket';
  return t;
}

test('newTournament has one empty bracket stage in setup', () => {
  const t = L.newTournament('Badminton', 1000);
  assert.equal(t.name, 'Badminton');
  assert.equal(t.status, 'setup');
  assert.equal(t.createdAt, 1000);
  assert.equal(t.stages.length, 1);
  assert.equal(t.stages[0].type, 'bracket');
  assert.equal(t.stages[0].settings.legs, 1);
});

test('startTournament needs 2 teams', () => {
  assert.throws(() => L.startTournament(withTeams(['Solo'])), /at least 2 teams/);
});

test('startTournament rejects duplicate team names, ignoring case', () => {
  assert.throws(() => L.startTournament(withTeams(['Falcons', 'falcons'])), /same name/);
});

test('startTournament rejects blank team names', () => {
  assert.throws(() => L.startTournament(withTeams(['Falcons', '  '])), /needs a name/);
});

test('startTournament builds a 2-team bracket and a 3-team league', () => {
  const b = L.startTournament(withTeams(['A', 'B']));
  assert.equal(b.status, 'running');
  assert.equal(b.stages[0].matches.length, 1);
  assert.deepEqual(plain(b.stages[0].teamIds), ['tm0', 'tm1']);
  const lg = L.startTournament(withTeams(['A', 'B', 'C'], 'league'));
  assert.equal(lg.stages[0].matches.length, 3);
});

test('startTournament uses seeding order when given', () => {
  const t = withTeams(['A', 'B']);
  t.stages[0].seeding = ['tm1', 'tm0'];
  assert.equal(L.startTournament(t).stages[0].matches[0].a, 'tm1');
});

test('refreshStatus marks finished when a champion exists', () => {
  let t = L.startTournament(withTeams(['A', 'B']));
  t.stages[0].matches = L.setBracketResult(t.stages[0].matches, t.stages[0].matches[0].id, 'b').matches;
  t = L.refreshStatus(t);
  assert.equal(t.status, 'finished');
  assert.deepEqual(plain(L.stageChampions(t.stages[0])), ['tm1']);
});

test('parseStored handles null, junk and wrong shape', () => {
  assert.deepEqual(plain(L.parseStored(null)), { state: { version: 1, tournaments: [] }, corrupt: false });
  const bad = L.parseStored('{oops');
  assert.equal(bad.corrupt, true);
  assert.equal(bad.state.tournaments.length, 0);
  assert.equal(L.parseStored('{"tournaments":5}').corrupt, true);
});

test('parseStored keeps valid data', () => {
  const s = { version: 1, tournaments: [L.newTournament('X', 1)] };
  const r = L.parseStored(JSON.stringify(s));
  assert.equal(r.corrupt, false);
  assert.equal(r.state.tournaments[0].name, 'X');
});

test('importData rejects files that are not exports', () => {
  const st = { version: 1, tournaments: [] };
  assert.throws(() => L.importData(st, { hello: 1 }), { message: "This file isn't a Tournament Builder export." });
  assert.throws(() => L.importData(st, null), { message: "This file isn't a Tournament Builder export." });
});

test('importData gives colliding ids a fresh id', () => {
  const t = L.newTournament('X', 1);
  const st = { version: 1, tournaments: [t] };
  const r = L.importData(st, JSON.parse(L.exportData([t])));
  assert.equal(r.added, 1);
  assert.equal(r.state.tournaments.length, 2);
  assert.notEqual(r.state.tournaments[0].id, r.state.tournaments[1].id);
});

test('export then import round-trips a running tournament', () => {
  const t = L.startTournament(withTeams(['A', 'B', 'C'], 'league'));
  const r = L.importData({ version: 1, tournaments: [] }, JSON.parse(L.exportData([t])));
  const out = r.state.tournaments[0];
  const name = (tt, id) => tt.teams.find((x) => x.id === id).name;
  const shape = (tt) => ({ name: tt.name, status: tt.status, type: tt.stages[0].type, teams: tt.teams.map((x) => x.name),
    matches: tt.stages[0].matches.map((m) => [m.round, m.slot, name(tt, m.a), name(tt, m.b), m.result]) });
  assert.deepEqual(plain(shape(out)), plain(shape(t)));
});

test('importData accepts a single tournament object', () => {
  const t = L.newTournament('Solo', 1);
  assert.equal(L.importData({ version: 1, tournaments: [] }, plain(t)).added, 1);
});

/* ---------- Final review fixes ---------- */

const SHALLOW = { name: 'x', teams: [], stages: [] };

test('C1: parseStored repairs shallow-valid but broken tournaments', () => {
  const raw = JSON.stringify({ version: 1, tournaments: [SHALLOW, { name: 'y', teams: [{ name: 'A' }], stages: [{}] }] });
  const r = L.parseStored(raw);
  for (const t of r.state.tournaments) {
    assert.equal(t.stages.length, 1);
    assert.ok(['bracket', 'league'].includes(t.stages[0].type));
    assert.ok(Array.isArray(t.stages[0].matches));
    assert.equal(t.stages[0].settings.legs, 1);
    assert.ok(Array.isArray(t.unassigned));
    for (const tm of t.teams) { assert.equal(typeof tm.id, 'string'); assert.ok(Array.isArray(tm.members)); }
    assert.equal(t.status, 'setup');
  }
});

test('C1: importData repairs a shallow-valid tournament', () => {
  const r = L.importData({ version: 1, tournaments: [] }, SHALLOW);
  const t = r.state.tournaments[0];
  assert.equal(t.stages[0].type, 'bracket');
  assert.ok(Array.isArray(t.stages[0].matches));
});

test('C1: a running tournament with broken matches falls back to setup', () => {
  const t = { name: 'z', status: 'running', teams: [{ id: 'a', name: 'A', members: [] }, { id: 'b', name: 'B', members: [] }],
    stages: [{ type: 'bracket', teamIds: ['a', 'b'], matches: [{ nope: 1 }] }] };
  const out = L.importData({ version: 1, tournaments: [] }, t).state.tournaments[0];
  assert.equal(out.status, 'setup');
  assert.deepEqual(plain(out.stages[0].matches), []);
});

test('I1: import regenerates every id and keeps references consistent', () => {
  const evil = '"><img src=x onerror=alert(1)>';
  let t = withTeams(['A', 'B', 'C']);
  t.teams[0].id = evil; t.teams[0].members = [{ id: evil, name: 'Sam' }];
  t.id = evil;
  t = L.startTournament(t);
  t.stages[0].matches = L.setBracketResult(t.stages[0].matches, t.stages[0].matches.find((m) => !m.bye).id, 'a').matches;
  const out = L.importData({ version: 1, tournaments: [] }, plain(t)).state.tournaments[0];
  assert.ok(!JSON.stringify(out).includes('onerror'));
  const teamIds = out.teams.map((x) => x.id);
  const st = out.stages[0];
  assert.deepEqual(plain(st.teamIds), plain(teamIds));
  assert.deepEqual(plain([...st.seeding].sort()), plain([...teamIds].sort()));
  const matchIds = st.matches.map((m) => m.id);
  for (const m of st.matches) {
    for (const k of ['a', 'b']) if (m[k] !== null) assert.ok(teamIds.includes(m[k]));
    if (m.next) assert.ok(matchIds.includes(m.next.matchId));
  }
  assert.equal(L.stageChampions(st).length, 0);
  assert.equal(st.matches.filter((m) => m.result).length, 2); // the bye + the recorded match survive
});

test('I3: single-member teams are named after the member', () => {
  assert.equal(L.defaultTeamName(['Sam'], 0), 'Sam');
  assert.equal(L.defaultTeamName(['Sam', 'Lee'], 2), 'Team 3');
  assert.equal(L.defaultTeamName([], 0), 'Team 1');
});

test('I1: stored tournaments with unsafe ids get fresh ids', () => {
  const t = withTeams(['A', 'B']);
  t.teams[0].id = '"><b>';
  const r = L.parseStored(JSON.stringify({ version: 1, tournaments: [t] }));
  assert.ok(!JSON.stringify(r.state.tournaments[0]).includes('<b>'));
  assert.equal(r.state.tournaments[0].teams[0].name, 'A');
});

/* ---------- Individuals mode ---------- */

test('playersFromNames makes one single-member entry per name', () => {
  const teams = plain(L.playersFromNames(['Sam', 'Lee']));
  assert.deepEqual(teams.map((t) => t.name), ['Sam', 'Lee']);
  assert.deepEqual(teams.map((t) => t.members.map((m) => m.name)), [['Sam'], ['Lee']]);
  assert.notEqual(teams[0].id, teams[1].id);
});

test('validation talks about players in an individuals tournament', () => {
  const t = withTeams(['Solo']);
  t.solo = true;
  assert.throws(() => L.startTournament(t), /at least 2 players/);
  const d = withTeams(['Sam', 'sam']);
  d.solo = true;
  assert.throws(() => L.startTournament(d), /Two players have the same name/);
});

test('newTournament is not solo; normalize keeps the solo flag', () => {
  assert.equal(L.newTournament('x', 1).solo, false);
  const t = withTeams(['A', 'B']); t.solo = true;
  assert.equal(L.normalizeTournament(plain(t)).solo, true);
  assert.equal(L.normalizeTournament({ name: 'y', teams: [], stages: [] }).solo, false);
});
