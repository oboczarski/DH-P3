import assert from 'node:assert/strict';
import test from 'node:test';
import scoring from '../DH_P2.53/scripts/leaguehub-analysis.js';
import {
  auditLeague, biggestProjectionGap, displaySlot, displayUsername, getStartingSlots, projectionSeverity,
} from '../DH_P2.53/scripts/lineup-audit-analysis.js';

const week = 13;
const season = '2026';
const now = Date.parse('2026-12-05T18:00:00Z');
const kickoff = Date.parse('2026-12-06T18:00:00Z');
const game = { week, game_id: 'game', home: 'PHI', away: 'KC', status: 'pre_game', date: '2026-12-06' };
const score = { game_id: game.game_id, start_time: kickoff, status: 'pre_game' };
const player = (name, position, fields) => ({ full_name: name, position, active: true, team: 'PHI', ...fields });
const yardage = points => ({ rec_yd: points * 10 });

function audit({ slots, starters, bench = [], reserve = [], taxi = [], matchup = {}, matchups, ...changes }) {
  const ids = [...starters, ...bench, ...reserve, ...taxi].filter(Boolean);
  const roster = { roster_id: 1, owner_id: 'owner', players: ids, reserve, taxi };
  const companion = { user_id: 'owner', username: 'manager_handle', display_name: 'Manager', avatar: 'account-avatar',
    metadata: { team_name: 'My Team', avatar: 'https://sleepercdn.com/avatars/league-avatar' } };
  return auditLeague({
    league: { season, roster_positions: [...slots, 'BN', 'RES', 'TAXI'], scoring_settings: { rec_yd: 0.1 } },
    rosters: [roster], users: [companion], players: {}, projections: {},
    matchups: matchups || [{ roster_id: 1, matchup_id: 1, starters, players: ids, ...matchup }],
    schedule: [game], scores: [score], week, now, scoreProjection: scoring.scoreProjection,
    ...changes,
  });
}

test('flags exactly +3 under league scoring and ignores a smaller gain', () => {
  const { teams } = audit({
    slots: ['WR', 'TE'], starters: ['wr', 'te'], bench: ['wrBench', 'teBench'],
    players: { wr: player('Starting WR', 'WR'), wrBench: player('Bench WR', 'WR'), te: player('Starting TE', 'TE'), teBench: player('Bench TE', 'TE') },
    projections: { wr: yardage(10.1), wrBench: yardage(13.1), te: yardage(10), teBench: yardage(12.99) },
  });
  assert.equal(teams[0].status, 'projection');
  assert.equal(teams[0].projectionFlags.length, 1);
  assert.equal(teams[0].projectionFlags[0].incoming.id, 'wrBench');
  assert.equal(teams[0].projectionFlags[0].severity, 'warning');
  assert.ok(Math.abs(biggestProjectionGap(teams[0]) - 3) < 1e-9);
  assert.equal(teams[0].username, 'manager_handle');
  assert.equal(teams[0].leagueAvatar, 'https://sleepercdn.com/avatars/league-avatar');
  assert.equal(teams[0].avatar, 'account-avatar');
});

test('scores TE premium using the league settings rather than the listed PPR total', () => {
  const { teams } = audit({
    slots: ['FLEX'], starters: ['wr'], bench: ['te'],
    league: { season, roster_positions: ['FLEX'], scoring_settings: { rec: 1, bonus_rec_te: 1, rec_yd: 0.1 } },
    players: { wr: player('Starting WR', 'WR'), te: player('Bench TE', 'TE') },
    projections: { wr: { rec: 2, rec_yd: 50, pts_ppr: 7 }, te: { rec: 5, rec_yd: 10, pts_ppr: 6 } },
  });
  assert.equal(biggestProjectionGap(teams[0]), 4);
});

test('uses inclusive 3, 5, 7.5 and 10 point thresholds for the four projection flags', () => {
  const gains = [2.99, 3, 4.99, 5, 7.49, 7.5, 9.99, 10, 10.82];
  assert.deepEqual(gains.map(projectionSeverity), [null, 'warning', 'warning', 'error', 'error', 'major', 'major', 'severe', 'severe']);
});

test('shows only the largest eligible upgrade for the same starter', () => {
  const { teams } = audit({
    slots: ['WR'], starters: ['starter'], bench: ['small', 'major', 'questionable', 'out', 'pending'],
    players: {
      starter: player('Starting WR', 'WR'), small: player('Small upgrade', 'WR'),
      major: player('Doubtful WR', 'WR', { injury_status: 'Doubtful' }),
      questionable: player('Questionable WR', 'WR', { injury_status: 'Questionable' }),
      out: player('Ruled out WR', 'WR', { injury_status: 'Out' }),
      pending: player('Undetermined WR', 'WR', { injury_status: 'Questionable' }),
    },
    projections: { starter: yardage(8), small: yardage(11.8), major: yardage(13), questionable: yardage(18.82), out: yardage(24) },
  });
  const [team] = teams;
  assert.deepEqual(team.projectionFlags.map(swap => [swap.incoming.id, swap.severity, Math.round(swap.gain * 100) / 100]), [
    ['questionable', 'severe', 10.82],
  ]);
  assert.equal(team.projectionFlags[0].incoming.status, 'Questionable');
  assert.deepEqual(team.projectionFlags[0].alternatives, []);
  assert.equal(team.bench.find(candidate => candidate.id === 'out').projection, 0);
});

test('keeps distinct starter comparisons and ranks the largest edge first', () => {
  const { teams } = audit({
    slots: ['WR', 'FLEX'], starters: ['wr', 'flex'], bench: ['candidate', 'other'],
    players: {
      wr: player('Wide receiver', 'WR'), flex: player('Flex WR', 'WR'),
      candidate: player('Bench WR', 'WR'), other: player('Bench TE', 'TE'),
    },
    projections: { wr: yardage(4), flex: yardage(6), candidate: yardage(16), other: yardage(14) },
  });
  assert.equal(teams[0].projectionFlags.length, 1);
  const [best] = teams[0].projectionFlags;
  assert.equal(best.gain, 12);
  assert.equal(best.outgoing.id, 'wr');
  assert.deepEqual(best.alternatives.map(swap => [swap.outgoing.id, swap.gain, swap.severity]), [['flex', 10, 'severe']]);
});

test('only recommends quarterbacks in QB and superflex even with extra fantasy positions', () => {
  for (const [slot, starterPosition, expected] of [
    ['FLEX', 'WR', 0], ['WR', 'WR', 0], ['REC_FLEX', 'WR', 0], ['QB', 'QB', 1], ['SUPER_FLEX', 'WR', 1],
  ]) {
    const [team] = audit({
      slots: [slot, slot], starters: ['starter', '0'], bench: ['qb'],
      players: {
        starter: player('Starter', starterPosition),
        qb: player('Bench QB', 'QB', { fantasy_positions: ['QB', 'WR'] }),
      },
      projections: { starter: yardage(4), qb: yardage(18) },
    }).teams;
    assert.equal(team.fixes.length, expected, `${slot} availability fixes`);
    assert.equal(team.projectionFlags.length, expected, `${slot} projection flags`);
  }
});

test('moves a dual-position starter to flex by WR eligibility and starts the bench QB in superflex', () => {
  const [team] = audit({
    slots: ['FLEX', 'SUPER_FLEX'], starters: ['wr', 'hunter'], bench: ['qb'],
    players: {
      wr: player('Starting WR', 'WR'),
      hunter: player('Travis Hunter', 'DB', { fantasy_positions: ['DB', 'WR'] }),
      qb: player('Bench QB', 'QB'),
    },
    projections: { wr: yardage(4), hunter: yardage(9), qb: yardage(18) },
  }).teams;
  const [best] = team.projectionFlags;
  assert.equal(best.slot, 'FLEX');
  assert.equal(best.outgoing.id, 'wr');
  assert.equal(best.gain, 14);
  assert.deepEqual(best.moves.map(move => [move.slot, move.player.id]), [['FLEX', 'hunter'], ['SUPER_FLEX', 'qb']]);
});

test('moves a healthy starter from superflex to a QB gap and excludes IR, taxi and out players', () => {
  const early = { ...game, game_id: 'early', home: 'BAL', away: 'CIN' };
  const { teams } = audit({
    slots: ['QB', 'SUPER_FLEX'], starters: ['out', 'qb'], bench: ['rb', 'early', 'doubtful'], reserve: ['ir'], taxi: ['taxi'],
    schedule: [game, early], scores: [score, { game_id: 'early', start_time: now }],
    players: {
      out: player('Out QB', 'QB', { injury_status: 'Out' }), qb: player('Flex QB', 'QB'), rb: player('Bench RB', 'RB'),
      ir: player('Reserve QB', 'QB', { injury_status: 'IR', status: 'Inactive', active: false }),
      taxi: player('Taxi QB', 'QB'), early: player('Out QB after kickoff', 'QB', { team: 'BAL', injury_status: 'Out' }),
      doubtful: player('Doubtful QB', 'QB', { injury_status: 'Doubtful' }),
    },
    projections: { out: yardage(22), qb: yardage(20), ir: yardage(19), taxi: yardage(18), early: yardage(17), doubtful: yardage(16) },
  });
  const [team] = teams;
  assert.equal(team.status, 'fix');
  assert.equal(team.fixes.length, 1);
  assert.equal(team.fixes[0].incoming.id, 'rb');
  assert.equal(team.fixes[0].incoming.projection, null);
  assert.equal(team.fixes[0].gain, null);
  assert.deepEqual(team.fixes[0].moves.map(move => [move.slot, move.player.id]), [['QB', 'qb'], ['SUPER_FLEX', 'rb']]);
  assert.deepEqual(team.bench.map(result => result.id).sort(), ['doubtful', 'early', 'rb']);
});

test('fills overlapping gaps with different bench players while preserving the Severe comparison', () => {
  const { teams } = audit({
    slots: ['FLEX', 'RB', 'RB'], starters: ['0', 'out', 'starter'], bench: ['rb', 'wr'],
    players: {
      rb: player('High bench RB', 'RB'), wr: player('Bench WR', 'WR'),
      starter: player('Healthy starter', 'RB'), out: player('Out RB', 'RB', { injury_status: 'Out' }),
    },
    projections: { rb: yardage(15), wr: yardage(8), starter: yardage(2) },
  });
  assert.deepEqual(teams[0].fixes.map(change => [change.slot, change.incoming.id, change.gain]), [['FLEX', 'wr', 8], ['RB', 'rb', 15]]);
  assert.deepEqual(teams[0].projectionFlags.map(swap => [swap.incoming.id, swap.outgoing.id, swap.gain]), [['rb', 'starter', 13]]);
});

test('uses games rather than projection gaps to identify a bye', () => {
  const byeSchedule = Array.from({ length: 18 }, (_, index) => index + 1).filter(gameWeek => gameWeek !== week)
    .map(gameWeek => ({ game_id: `bye-${gameWeek}`, week: gameWeek, home: 'BUF', away: 'MIA' }));
  const data = {
    slots: ['RB'], starters: ['bye'], bench: ['rb'], players: { bye: player('RB on bye', 'RB', { team: 'BUF' }), rb: player('Bench RB', 'RB') },
    schedule: [game, ...byeSchedule], projections: { bye: yardage(9), rb: yardage(0) },
  };
  const [team] = audit(data).teams;
  assert.equal(team.fixes[0].outgoing.status, 'Bye');
  assert.equal(team.fixes[0].gain, 0);
  const [partial] = audit({ ...data, schedule: [game, ...byeSchedule.slice(2)] }).teams;
  assert.equal(partial.fixes.length, 0);
  assert.equal(partial.starters[0].availability, 'unknown');
});

test('a projected NFL IR return keeps the starter available even with stale inactive metadata', () => {
  const data = {
    slots: ['WR'], starters: ['return'], bench: ['bench'],
    players: { return: player('Returning WR', 'WR', { injury_status: 'IR', status: 'Inactive', active: false }), bench: player('Bench WR', 'WR') },
    projections: { return: yardage(12), bench: yardage(10) },
  };
  const [team] = audit(data).teams;
  assert.equal(team.status, 'clear');
  assert.equal(team.starters[0].projectedReturn, true);
  assert.equal(team.starters[0].projection, 12);
  assert.equal(team.fixes.length, 0);
  assert.deepEqual(team.notes, []);

  const [comparison] = audit({ ...data, projections: { return: yardage(12), bench: yardage(17) } }).teams;
  assert.equal(comparison.fixes.length, 0);
  assert.equal(comparison.projectionFlags[0].severity, 'error');
});

test('IR still needs a nonzero projection and a confirmed Out designation stays actionable', () => {
  const data = {
    slots: ['WR'], starters: ['ir'], bench: ['bench'],
    players: { ir: player('Injured WR', 'WR', { status: 'Injured Reserve', active: false }), bench: player('Bench WR', 'WR') },
  };
  for (const projections of [{ bench: yardage(7) }, { ir: yardage(0), bench: yardage(7) }]) {
    const [team] = audit({ ...data, projections }).teams;
    assert.equal(team.fixes[0].outgoing.status, 'Injured reserve');
  }

  const [ruledOut] = audit({ ...data, players: { ...data.players, ir: { ...data.players.ir, injury_status: 'Out' } },
    projections: { ir: yardage(12), bench: yardage(7) } }).teams;
  assert.equal(ruledOut.fixes[0].outgoing.status, 'Out');
  assert.equal(ruledOut.starters[0].projection, 0);
});

test('keeps the current week’s upgrades and gaps during and after games', () => {
  const data = {
    slots: ['WR', 'QB', 'TE'], starters: ['wr', 'out', '0'], bench: ['wrBench', 'qbBench', 'teBench'],
    players: {
      wr: player('Starting WR', 'WR', { injury_status: 'Questionable' }), out: player('Out QB', 'QB', { injury_status: 'Out' }),
      wrBench: player('Bench WR', 'WR'), qbBench: player('Bench QB', 'QB'), teBench: player('Bench TE', 'TE'),
    },
    projections: { wr: yardage(4), wrBench: yardage(18), qbBench: yardage(14), teBench: yardage(10) },
  };
  for (const status of ['in_progress', 'final']) {
    const [team] = audit({ ...data, now: kickoff + 3_600_000, scores: [{ ...score, status }] }).teams;
    assert.equal(team.status, 'fix');
    assert.deepEqual(team.fixes.map(swap => [swap.slot, swap.incoming.id]), [['QB', 'qbBench'], ['TE', 'teBench']]);
    assert.deepEqual(team.projectionFlags.map(swap => [swap.incoming.id, swap.outgoing.id, swap.gain]), [['wrBench', 'wr', 14]]);
    assert.equal(team.projectionFlags[0].incoming.lock, 'locked');
    assert.equal(team.projectionFlags[0].outgoing.lock, 'locked');
    assert.deepEqual(team.notes, ['WR · Starting WR (Q.)']);
  }
});

test('current matchup scoring distinguishes players injured after playing from players who were out', () => {
  const [team] = audit({
    slots: ['WR'], starters: ['wr'], bench: ['wrBench', 'out'], now: kickoff + 3_600_000,
    matchup: { starters_points: [2], players_points: { wrBench: 8, out: 0 } },
    players: {
      wr: player('Injured starter', 'WR', { injury_status: 'Out' }),
      wrBench: player('Injured bench WR', 'WR', { injury_status: 'Out' }),
      out: player('Inactive bench WR', 'WR', { injury_status: 'Out' }),
    },
    projections: { wr: yardage(4), wrBench: yardage(12), out: yardage(20) },
  }).teams;
  assert.deepEqual(team.fixes, []);
  assert.deepEqual(team.projectionFlags.map(swap => [swap.incoming.id, swap.outgoing.id, swap.gain]), [['wrBench', 'wr', 8]]);
});

test('keeps unresolved kickoff times in review', () => {
  const [uncertain] = audit({
    slots: ['WR'], starters: ['wr'], bench: ['sub'], schedule: [{ ...game, date: '2026-12-05' }], scores: [],
    players: { wr: player('WR', 'WR'), sub: player('Bench WR', 'WR') }, projections: { wr: yardage(4), sub: yardage(12) },
  }).teams;
  assert.equal(uncertain.status, 'review');
  assert.equal(uncertain.projectionFlags.length, 0);
});

test('keeps missing forecasts distinct from zero while honoring dual-position IDP eligibility', () => {
  const data = {
    slots: ['DB'], starters: ['db'], bench: ['multi', 'offense'],
    players: { db: player('Starting DB', 'DB'), multi: player('Dual position', 'LB', { fantasy_positions: ['LB', 'DB'] }), offense: player('Bench WR', 'WR') },
    projections: { multi: yardage(3.5), offense: yardage(20) },
  };
  assert.equal(audit(data).teams[0].projectionFlags.length, 0);
  assert.equal(audit(data).teams[0].status, 'review');
  assert.equal(audit({ ...data, projections: { ...data.projections, db: yardage(0) } }).teams[0].projectionFlags[0].incoming.id, 'multi');
});

test('uses the live matchup starters, handles an idle team, and checks pending injury status', () => {
  assert.deepEqual(getStartingSlots(['QB', 'FLEX', 'BN', 'IR', 'RES', 'TAXI']), ['QB', 'FLEX']);
  assert.deepEqual(['FLEX', 'SUPER_FLEX', 'RB'].map(displaySlot), ['FLX', 'SFLX', 'RB']);
  const data = {
    slots: ['QB'], starters: ['qb'], bench: ['bench'],
    players: { qb: player('Starting QB', 'QB', { injury_status: 'Questionable' }), bench: player('Bench QB', 'QB') },
    projections: { qb: yardage(12), bench: yardage(13) },
  };
  const [team] = audit(data).teams;
  assert.equal(team.status, 'review');
  assert.equal(team.notes[0], 'QB · Starting QB (Q.)');
  assert.equal(audit({ ...data, matchup: { matchup_id: null } }).teams[0].status, 'idle');
  assert.equal(audit({ ...data, matchup: { starters: [] } }).teams[0].status, 'review');
});

test('keeps surnames and suffixes intact in the move instructions and summary', () => {
  const { teams } = audit({
    slots: ['WR', 'FLEX', 'SUPER_FLEX'], starters: ['wr', 'flex', 'qb'], bench: ['te'],
    players: {
      wr: player('Amon-Ra St. Brown', 'WR', { first_name: 'Amon-Ra', last_name: 'St. Brown' }),
      flex: player('Marvin Harrison Jr.', 'WR', { first_name: 'Marvin', last_name: 'Harrison Jr.' }),
      qb: player('Kellan Dorf III', 'QB'),
      te: player('James Lewis IV', 'TE', { first_name: 'James', last_name: 'Lewis' }),
    },
  });
  assert.deepEqual([...teams[0].starters, ...teams[0].bench].map(result => [result.lastName, result.shortName]), [
    ['St. Brown', 'A. St. Brown'], ['Harrison Jr.', 'M. Harrison Jr.'],
    ['Dorf III', 'K. Dorf III'], ['Lewis IV', 'J. Lewis IV'],
  ]);
});

test('preserves handle capitalization without substituting a nickname', () => {
  assert.equal(displayUsername('the_oracle', 'The_Oracle'), 'The_Oracle');
  assert.equal(displayUsername('teamcaptain', 'Coach Nickname', 'TeamCaptain'), 'TeamCaptain');
  assert.equal(displayUsername('handle', 'handle', 'Handle'), 'Handle');
  assert.equal(displayUsername('Manager_23', 'Team Name'), 'Manager_23');
  assert.equal(displayUsername(undefined, 'Unverified Name'), '');
});
