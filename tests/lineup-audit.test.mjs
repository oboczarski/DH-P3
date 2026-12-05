import assert from 'node:assert/strict';
import test from 'node:test';
import scoring from '../DH_P2.53/scripts/leaguehub-analysis.js';
import { auditLeague, biggestUpgrade, getStartingSlots, projectionSeverity } from '../DH_P2.53/scripts/lineup-audit-analysis.js';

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

test('flags exactly +3.5 under league scoring and ignores a smaller gain', () => {
  const { teams } = audit({
    slots: ['WR', 'TE'], starters: ['wr', 'te'], bench: ['wrBench', 'teBench'],
    players: { wr: player('Starting WR', 'WR'), wrBench: player('Bench WR', 'WR'), te: player('Starting TE', 'TE'), teBench: player('Bench TE', 'TE') },
    projections: { wr: yardage(10.1), wrBench: yardage(13.6), te: yardage(10), teBench: yardage(13.49) },
  });
  assert.equal(teams[0].status, 'upgrade');
  assert.equal(teams[0].upgrades.length, 1);
  assert.equal(teams[0].upgrades[0].incoming.id, 'wrBench');
  assert.equal(teams[0].upgrades[0].severity, 'upgrade');
  assert.ok(Math.abs(biggestUpgrade(teams[0]) - 3.5) < 1e-9);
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
  assert.equal(biggestUpgrade(teams[0]), 4);
});

test('uses inclusive 3.5, 5 and 7.5 thresholds for the three projection severities', () => {
  const gains = [3.49, 3.5, 4.99, 5, 7.49, 7.5, 10.82];
  assert.deepEqual(gains.map(projectionSeverity), [null, 'upgrade', 'upgrade', 'major', 'major', 'severe', 'severe']);
});

test('surfaces a questionable +10.82 ahead of smaller options for the same starter', () => {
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
  assert.deepEqual(team.upgrades.map(swap => [swap.incoming.id, swap.severity, Math.round(swap.gain * 100) / 100]), [
    ['questionable', 'severe', 10.82], ['major', 'major', 5], ['small', 'upgrade', 3.8],
  ]);
  assert.equal(team.upgrades[0].incoming.status, 'Questionable');
  assert.equal(team.upgrades[1].incoming.status, 'Doubtful');
  assert.equal(team.bench.find(candidate => candidate.id === 'out').projection, 0);
});

test('keeps each eligible starter comparison and ranks the largest edge first', () => {
  const { teams } = audit({
    slots: ['WR', 'FLEX'], starters: ['wr', 'flex'], bench: ['candidate'],
    players: { wr: player('Wide receiver', 'WR'), flex: player('Flex WR', 'WR'), candidate: player('Bench WR', 'WR') },
    projections: { wr: yardage(4), flex: yardage(6), candidate: yardage(16) },
  });
  const [best] = teams[0].upgrades;
  assert.equal(best.gain, 12);
  assert.equal(best.outgoing.id, 'wr');
  assert.deepEqual(best.alternatives.map(swap => [swap.outgoing.id, swap.gain, swap.severity]), [['flex', 10, 'severe']]);
});

test('moves a healthy starter from superflex to a QB gap and excludes IR, taxi and locked players', () => {
  const early = { ...game, game_id: 'early', home: 'BAL', away: 'CIN' };
  const { teams } = audit({
    slots: ['QB', 'SUPER_FLEX'], starters: ['out', 'qb'], bench: ['rb', 'early', 'doubtful'], reserve: ['ir'], taxi: ['taxi'],
    schedule: [game, early], scores: [score, { game_id: 'early', start_time: now }],
    players: {
      out: player('Out QB', 'QB', { injury_status: 'Out' }), qb: player('Flex QB', 'QB'), rb: player('Bench RB', 'RB'),
      ir: player('Reserve QB', 'QB'), taxi: player('Taxi QB', 'QB'), early: player('Locked QB', 'QB', { team: 'BAL' }),
      doubtful: player('Doubtful QB', 'QB', { injury_status: 'Doubtful' }),
    },
    projections: { out: yardage(22), qb: yardage(20), ir: yardage(19), taxi: yardage(18), early: yardage(17), doubtful: yardage(16) },
  });
  const [team] = teams;
  assert.equal(team.status, 'fix');
  assert.equal(team.fixes.length, 1);
  assert.equal(team.fixes[0].incoming.id, 'rb');
  assert.equal(team.fixes[0].incoming.projection, null);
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
  assert.deepEqual(teams[0].fixes.map(change => [change.slot, change.incoming.id]), [['FLEX', 'wr'], ['RB', 'rb']]);
  assert.deepEqual(teams[0].upgrades.map(swap => [swap.incoming.id, swap.outgoing.id, swap.gain]), [['rb', 'starter', 13]]);
});

test('uses games rather than projection gaps to identify a bye', () => {
  const byeSchedule = Array.from({ length: 18 }, (_, index) => index + 1).filter(gameWeek => gameWeek !== week)
    .map(gameWeek => ({ game_id: `bye-${gameWeek}`, week: gameWeek, home: 'BUF', away: 'MIA' }));
  const data = {
    slots: ['RB'], starters: ['bye'], bench: ['rb'], players: { bye: player('RB on bye', 'RB', { team: 'BUF' }), rb: player('Bench RB', 'RB') },
    schedule: [game, ...byeSchedule], projections: { bye: yardage(9), rb: yardage(0) },
  };
  const [team] = audit(data).teams;
  assert.equal(team.fixes[0].outgoing.status, 'On bye');
  assert.equal(team.fixes[0].incoming.projection, 0);
  const [partial] = audit({ ...data, schedule: [game, ...byeSchedule.slice(2)] }).teams;
  assert.equal(partial.fixes.length, 0);
  assert.equal(partial.starters[0].availability, 'unknown');
});

test('keeps locked starters and unresolved kickoff times out of actionable swaps', () => {
  const early = { ...game, game_id: 'early', home: 'BAL', away: 'CIN' };
  const { teams } = audit({
    slots: ['WR', 'QB'], starters: ['locked', 'out'], bench: ['wrBench', 'qbBench'],
    schedule: [game, early], scores: [score, { game_id: 'early', start_time: now - 5 }],
    players: { locked: player('Locked WR', 'WR', { team: 'BAL' }), out: player('Locked out QB', 'QB', { team: 'CIN', injury_status: 'Out' }),
      wrBench: player('WR', 'WR'), qbBench: player('QB', 'QB') },
    projections: { locked: yardage(0), wrBench: yardage(18) },
  });
  assert.equal(teams[0].status, 'review');
  assert.equal(teams[0].upgrades.length, 0);
  assert.equal(teams[0].fixes.length, 0);
  assert.match(teams[0].notes[0], /locked after kickoff/);
  const [uncertain] = audit({
    slots: ['WR'], starters: ['wr'], bench: ['sub'], schedule: [{ ...game, date: '2026-12-05' }], scores: [],
    players: { wr: player('WR', 'WR'), sub: player('Bench WR', 'WR') }, projections: { wr: yardage(4), sub: yardage(12) },
  }).teams;
  assert.equal(uncertain.status, 'review');
  assert.equal(uncertain.upgrades.length, 0);
});

test('keeps missing forecasts distinct from zero while honoring dual-position IDP eligibility', () => {
  const data = {
    slots: ['DB'], starters: ['db'], bench: ['multi', 'offense'],
    players: { db: player('Starting DB', 'DB'), multi: player('Dual position', 'LB', { fantasy_positions: ['LB', 'DB'] }), offense: player('Bench WR', 'WR') },
    projections: { multi: yardage(3.5), offense: yardage(20) },
  };
  assert.equal(audit(data).teams[0].upgrades.length, 0);
  assert.equal(audit(data).teams[0].status, 'review');
  assert.equal(audit({ ...data, projections: { ...data.projections, db: yardage(0) } }).teams[0].upgrades[0].incoming.id, 'multi');
});

test('uses the live matchup starters, handles an idle team, and checks pending injury status', () => {
  assert.deepEqual(getStartingSlots(['QB', 'FLEX', 'BN', 'IR', 'RES', 'TAXI']), ['QB', 'FLEX']);
  const data = {
    slots: ['QB'], starters: ['qb'], bench: ['bench'],
    players: { qb: player('Starting QB', 'QB', { injury_status: 'Questionable' }), bench: player('Bench QB', 'QB') },
    projections: { qb: yardage(12), bench: yardage(13) },
  };
  const [team] = audit(data).teams;
  assert.equal(team.status, 'review');
  assert.match(team.notes[0], /is questionable/);
  assert.equal(audit({ ...data, matchup: { matchup_id: null } }).teams[0].status, 'idle');
  assert.equal(audit({ ...data, matchup: { starters: [] } }).teams[0].status, 'review');
});
