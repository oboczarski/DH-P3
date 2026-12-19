import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const implementations = [
  ['Rosters', 'rosters-gamelogs-consistency.js', 'getRostersConsistencyAxisWeeks', 'currentGameLogsSeason'],
  ['Rosters shared-app fallback', 'app.js', 'getConsistencyAxisWeeks', 'currentGameLogsSeason'],
  ['DataHub', 'DataHub.js', 'getDataHubConsistencyAxisWeeks', 'currentModalSeason'],
];
const fullSeason = Array.from({ length: 18 }, (_, index) => index + 1);

// Exercise each page's actual week selector with archived rows and the current
// season's schedule/projection placeholders, without network or DOM fixtures.
function createSelector(filename, functionName, seasonKey) {
  const source = fs.readFileSync(new URL(`../DH_P2.53/scripts/${filename}`, import.meta.url), 'utf8');
  const context = vm.createContext({ state: {}, pageType: 'rosters' });
  vm.runInContext(source.match(new RegExp(`function ${functionName}\\([^]*?\\n}`))[0], context);
  return (season, weeklyStats) => {
    context.state[seasonKey] = season;
    context.state.playerWeeklyStats = weeklyStats;
    return Array.from(context[functionName]());
  };
}

const archivedWeeks = Object.fromEntries([...fullSeason].reverse().map((week) => [week, {
  player: { fpt_ppr: week === 18 ? 0 : week, opponent: week === 7 ? 'BYE' : 'BUF' },
}]));
function currentWeeks(latestRecordedWeek) {
  return Object.fromEntries(fullSeason.map((week) => [week, {
    player: {
      fpt_ppr: week <= latestRecordedWeek ? 0 : undefined,
      proj: week > latestRecordedWeek ? (week % 2 ? 15 : 'OUT') : undefined,
      __hasRecordedStats: week <= latestRecordedWeek,
    },
  }]));
}

for (const [prefix, filename, seasonKey, rankConfig] of [
  ['Rosters', 'rosters-gamelogs-consistency.js', 'currentGameLogsSeason', { ROSTERS_CONSISTENCY_RANK_MAX: { WR: 72 } }],
  ['DataHub', 'DataHub.js', 'currentModalSeason', { DATAHUB_RADAR_STATS_CONFIG: { WR: { maxRank: 72 } } }],
]) {
  test(`${prefix} keeps scheduled opponents through absences and marks only confirmed byes`, () => {
    const source = fs.readFileSync(new URL(`../DH_P2.53/scripts/${filename}`, import.meta.url), 'utf8');
    const weeklyStats = {
      1: { player: { opponent: '@ BUF', __hasRecordedStats: true, fpt_ppr: 0 } },
      2: { player: { opponent: 'vs. JAC', __hasRecordedStats: false, proj: 'IR' } },
      3: { player: { opponent: 'BYE', __hasRecordedStats: false } },
      4: { player: { opponent: 'NA' }, peer: { __hasRecordedStats: true } },
      5: { player: { opponent: 'vs BUF', __hasRecordedStats: false } },
    };
    const teams = { BUF: 'Buffalo Bills', JAX: 'Jacksonville Jaguars' };
    const context = vm.createContext({
      state: { [seasonKey]: '2026', playerWeeklyStats: weeklyStats },
      [`get${prefix}CombinedWeeklyStats`]: () => weeklyStats,
      TEAM_COLORS: teams,
      dataHubTeamNames: teams,
      ...rankConfig,
    });
    const names = [`get${prefix}ConsistencyAxisWeeks`, `build${prefix}ConsistencyPanelData`];
    names.push(prefix === 'Rosters' ? 'pluralizeRostersWeeks' : 'dataHubTeamKey');
    for (const name of names) {
      vm.runInContext(source.match(new RegExp(`function ${name}\\([^]*?\\n}`))[0], context);
    }
    const player = { id: 'player', pos: 'WR' };
    const buildPanel = context[`build${prefix}ConsistencyPanelData`];
    const current = buildPanel(player);
    assert.deepEqual(Array.from(current.axisWeeks), [1, 2, 3, 4]);
    assert.deepEqual({ ...current.opponentsByWeek }, { 1: 'BUF', 2: 'JAX', 3: 'BYE' });

    context.state[seasonKey] = '2025';
    weeklyStats[2].player = { opponent: '@ BUF', __playedGame: false, proj: 'SUS' };
    assert.equal(buildPanel(player).opponentsByWeek[2], 'BUF');
  });
}

for (const [label, filename, functionName, seasonKey] of implementations) {
  test(`${label}: archived 2025 consistency includes Weeks 1–18`, () => {
    const select = createSelector(filename, functionName, seasonKey);
    assert.deepEqual(select('2025', archivedWeeks), fullSeason);
  });

  test(`${label}: season switches keep every week through the latest recorded 2026 result`, () => {
    const select = createSelector(filename, functionName, seasonKey);
    assert.deepEqual(select('2026', currentWeeks(9)), fullSeason.slice(0, 9));
    assert.deepEqual(select('2025', archivedWeeks), fullSeason);
    assert.deepEqual(select('2026', currentWeeks(11)), fullSeason.slice(0, 11));
    assert.deepEqual(select('2026', currentWeeks(18)), fullSeason);
    assert.deepEqual(select('2025', archivedWeeks), fullSeason);
  });

  test(`${label}: 2026 keeps recorded zero games and excludes future projection/status rows`, () => {
    const select = createSelector(filename, functionName, seasonKey);
    assert.deepEqual(select('2026', currentWeeks(3)), [1, 2, 3]);
    assert.deepEqual(select('2026', currentWeeks(0)), []);
    assert.deepEqual(select('2026', {}), []);
    assert.deepEqual(select('2025', {}), []);
  });
}
