import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { getConsistencyDialTone } from "../DH_P2.53/scripts/datahub-gamelogs-controls.js";
import { buildWeeklyChart, getWeeklyPalette, getWeeklyPaletteStops, getWeeklyWeekEntry } from "../DH_P2.53/scripts/datahub-comparison/comparisonChartOptions.js";
import { buildScoringProfile, buildScoringSpread, buildSeasonMetricRows } from "../DH_P2.53/scripts/datahub-comparison/comparisonSeasonPanel.js";

const dataHubSource = readFileSync(new URL("../DH_P2.53/scripts/DataHub.js", import.meta.url), "utf8");

test("Compare starts at Week 1 and leaves future projections outside the recorded chart", async () => {
  const source = dataHubSource.match(/async function buildDataHubComparisonPayload\(snapshot\) \{[^]*?\n\}/)[0];
  const context = vm.createContext({
    DATAHUB_MAX_WEEKS: 18,
    getDataHubStatsRowsForSeason: () => [],
    buildDataHubModalRankCache: () => ({}),
    getDataHubComparisonMatchupSummary: () => null,
  });
  vm.runInContext(source, context);
  const current = await context.buildDataHubComparisonPayload({ season: "2026", latestRecordedWeek: 11 });
  assert.deepEqual(Array.from(current.weeks), Array.from({ length: 11 }, (_, i) => i + 1));
  assert.equal(current.week, 12);
  const initial = await context.buildDataHubComparisonPayload({ season: "2026", latestRecordedWeek: 0 });
  assert.deepEqual(Array.from(initial.weeks), []);
  assert.equal(initial.week, 1);
  const archive = await context.buildDataHubComparisonPayload({ season: "2025", latestRecordedWeek: 18 });
  assert.equal(archive.weeks.at(-1), 18);
  assert.equal(archive.week, 18);
});

test("Compare passes only recorded standard PPR to the shared chart and rails", () => {
  const source = dataHubSource.match(/function buildDataHubComparisonWeek\([^]*?\n\}/)[0];
  const context = vm.createContext({
    parseDataHubInjuryDesignation: value => value === "OUT" ? { designation: "OUT" } : null,
  });
  vm.runInContext(source, context);
  const rows = [
    { __playedGame: true, __hasRecordedStats: true, fpt_ppr: 0, fpts_override: 3.5 },
    { __playedGame: true, fpt_ppr: -0.6 },
    { __playedGame: false, fpt_ppr: 0, proj: "OUT" },
    { __hasRecordedStats: false, fpt_ppr: 0, proj: "17", opponent: "@ SEA" },
    { __playedGame: true, fpt_ppr: 0, opponent: "BYE" },
    { __hasRecordedStats: true, fpt_ppr: 22.3, fpts_override: 7 },
  ].map((stats, index) => context.buildDataHubComparisonWeek(index + 1, stats));
  assert.deepEqual(rows.map(row => row.ppr), [0, -0.6, null, null, null, 22.3]);
  assert.deepEqual(rows.map(row => row.status), ["", "", "OUT", "DNP", "BYE", ""]);
});

test("the season payload ranks the count-derived impact rate for qualified players", () => {
  const context = vm.createContext({
    toComparableNumber: (value) => value == null || value === "" ? null : Number(value),
    isDataHubComparisonLowerBetter: () => false,
    DATAHUB_COMPARISON_SEASON_VALUE_KEYS: ["opp", "imp"],
  });
  const functions = ["setDataHubComparisonStat", "setDataHubComparisonRatio",
    "getDataHubComparisonRowAlias", "buildDataHubComparisonSeasonStats",
    "assignDataHubComparisonRanks", "computeDataHubComparisonSeasonRankSets"];
  vm.runInContext(functions.map((name) => dataHubSource.match(new RegExp(`function ${name}\\([^]*?\\n\\}`))[0]).join("\n"), context);
  const players = [
    ["rb", "RB", "200", "50"], ["qb", "QB", "400", "80"],
    ["other", "RB", "4", "4"], ["zero", "RB", "0", "0"],
  ].map(([id, pos, OPP, IMP]) => ({ id, pos, seasonStats: context.buildDataHubComparisonSeasonStats({ OPP, IMP }, id === "rb" ? { imp_per_opp: 0.25 } : {}) }));
  const { positional } = context.computeDataHubComparisonSeasonRankSets(players, new Set(["rb", "qb"]));
  assert.deepEqual(players.slice(0, 2).map(({ seasonStats }) => seasonStats.imp_per_opp), [25, 20]);
  assert.deepEqual([positional.rb.imp_per_opp, positional.qb.imp_per_opp], [1, 1]);
  assert.equal(positional.other, undefined);
  assert.equal(players[3].seasonStats.imp_per_opp, undefined);
});

test("the shared plot preserves tied, negative, zero and missing values with both endpoints and both line styles", () => {
  const week = (week, fpts, extra = {}) => ({ week, stats: { fpts }, ...extra });
  const players = [
    { id: "a", pos: "WR", weeklySeries: [week(1, 0), week(2, -2), week(3, null, { skipped: true, skipLabel: "BYE" })] },
    { id: "b", pos: "WR", weeklySeries: [week(1, 0), week(2, 4), week(3, 8)] },
  ];
  for (const width of [292, 1120]) {
    const weeks = Array.from({ length: 18 }, (_, i) => i + 1);
    const firstChipWidth = 23;
    const { layout, option } = buildWeeklyChart({
      players, statKey: "fpts", weeks, thresholds: {},
      size: { width, height: 180, firstChipWidth },
      measureText: (text) => text.length * 5,
    });
    const [a, b] = option.series.filter(({ type }) => type === "line");
    assert.deepEqual(a.data.slice(0, 4).map(({ value }) => value), [0, -2, null, null]);
    assert.deepEqual(b.data.slice(0, 4).map(({ value }) => value), [0, 4, 8, null]);
    assert.notEqual(a.lineStyle.type, b.lineStyle.type);
    assert.notEqual(a.symbol, b.symbol);
    assert.equal(b.symbolSize, a.symbolSize + 1);
    assert.equal(getWeeklyWeekEntry(players[0], 3, "fpts").status, "BYE");
    assert.equal(option.xAxis.boundaryGap, false);
    assert.equal(option.yAxis.axisLabel.inside, true);
    assert.equal(option.xAxis.axisLabel.interval(0), true);
    assert.equal(option.xAxis.axisLabel.interval(17), true);
    assert.equal(option.yAxis.axisLabel.verticalAlign, "middle");
    assert.equal(option.grid.left + option.yAxis.axisLabel.margin, 1.5);
    assert.equal(layout.xForIndex(0), option.grid.left);
    assert.ok(layout.xForIndex(0) - firstChipWidth / 2 > 1.5 + 10);
    assert.ok(Math.abs(width - layout.xForIndex(17)) <= 17.01);
    assert.equal(layout.indexAtX(layout.xForIndex(17)), 17);
  }
});

test("Compare's consistency meters share all seven Game Logs bands and distinguish zero from unavailable", () => {
  const midpoints = Array.from({ length: 7 }, (_, index) => (index + 0.5) / 7);
  assert.deepEqual(midpoints.map(getConsistencyDialTone), ["pink", "magenta", "violet", "blue", "cyan", "teal", "green"]);
  assert.equal(getConsistencyDialTone(0), "pink");
  assert.equal(getConsistencyDialTone(1), "green");
  assert.equal(getConsistencyDialTone(null), "neutral");
});

test("season matchup rows keep table order, exact values and qualified ranks", () => {
  const stat = (value, rank, display = String(value)) => ({ value, rank, display });
  const columns = ["DB", "paYDS", "paTD", "TTT", "EPA/DB", "FPTS", "PPG"].map((key) => ({ key, label: key }));
  const a = {
    pos: "QB",
    seasonPosRanks: { ppg: 16, fpts: 1 },
    seasonMatchupStats: {
      paYDS: stat(300, 4), paTD: stat(0, 31), TTT: stat(2.3, 2),
      "EPA/DB": stat(-0.4, null, "-0.40"), FPTS: stat(180, null, "180.0"), PPG: stat(-2, null),
    },
  };
  const b = {
    pos: "QB",
    seasonMatchupStats: {
      paYDS: stat(300, 4), TTT: stat(2.6, 26), "EPA/DB": stat(0.4, 8, "+0.40"), PPG: stat(2, 21),
    },
  };
  const rows = buildSeasonMetricRows([a, b], columns);
  assert.deepEqual(rows.map(({ key }) => key), columns.map(({ key }) => key));
  const [dropbacks, yards, touchdowns, time, epa, fpts, ppg] = rows;
  assert.deepEqual(dropbacks.sides.map(({ display }) => display), ["—", "—"]);
  assert.deepEqual(yards.sides.map(({ rank }) => rank), [4, 4]);
  assert.equal(yards.sides[0].barFraction, yards.sides[1].barFraction);
  assert.equal(yards.trailing, null);
  assert.deepEqual(touchdowns.sides.map(({ value }) => value), [0, null]);
  assert.deepEqual(touchdowns.sides.map(({ rank }) => rank), [31, null]);
  assert.ok(touchdowns.sides[0].barFraction > 0);
  assert.equal(touchdowns.sides[1].barFraction, null);
  assert.equal(touchdowns.trailing, null);
  assert.equal(time.trailing, 1);
  assert.ok(time.sides[0].barFraction > time.sides[1].barFraction);
  assert.deepEqual(epa.sides.map(({ display }) => display), ["-0.40", "+0.40"]);
  assert.deepEqual(epa.sides.map(({ rank }) => rank), [null, 8]);
  assert.equal(epa.trailing, null);
  assert.deepEqual(fpts.sides.map(({ rank }) => rank), [1, null]);
  assert.deepEqual(ppg.sides.map(({ rank }) => rank), [null, 21]);

  const mixed = buildSeasonMetricRows([
    { pos: "QB", seasonMatchupStats: { IMP: stat(30, 1) } },
    { pos: "WR", seasonMatchupStats: { IMP: stat(75, 80) } },
  ], [{ key: "IMP", label: "IMP" }]);
  assert.deepEqual(mixed[0].sides.map(({ barFraction }) => barFraction), [1, 1 / 80]);
  assert.equal(mixed[0].trailing, 1);
});

test("scoring gauges share a signed points scale and distinguish zero from missing", () => {
  const plot = buildScoringProfile([
    { seasonStats: { ppg: -2, ceiling: 12 } },
    { seasonStats: { ppg: 0 } },
  ]);
  assert.equal(plot.rows[1].ppg, 0);
  assert.equal(plot.rows[1].ceiling, null);
  assert.ok(plot.fraction(-2) < plot.fraction(0));
  assert.ok(plot.fraction(0) < plot.fraction(12));
  assert.ok(plot.ticks[0] < 0);
});

test("the scoring distribution includes the ceiling and keeps an evenly spaced axis with at least five ticks", () => {
  const game = (week, fpts, flags = {}) => ({ week, stats: { fpts }, played: true, ...flags });
  const players = [
    { seasonStats: { ceiling: 23.5 }, weeklySeries: [game(1, -2), game(2, 0), game(3, 0), game(4, 18), game(5, 30, { isSkipped: true }), game(6, 15, { played: false }), game(7, 100)] },
    { weeklySeries: [game(1, null)] },
  ];
  const spread = buildScoringSpread(players, [1, 2, 3, 4, 5, 6]);
  const [a, b] = spread.rows;
  assert.deepEqual(a.games.map(({ score }) => score), [-2, 0, 0, 18]);
  assert.deepEqual([a.low, a.median, a.high], [-0.5, 0, 4.5]);
  assert.equal(b.median, null);
  assert.ok(spread.fraction(-2) < spread.fraction(0));
  assert.equal(a.ceiling, 23.5);
  assert.equal(b.ceiling, null);
  assert.ok(spread.fraction(a.ceiling) > spread.fraction(18) && spread.fraction(a.ceiling) <= 1);

  const narrow = buildScoringSpread([{ seasonStats: { ceiling: 1.5 }, weeklySeries: [game(1, 0)] }], [1]);
  assert.ok(narrow.ticks.length >= 5);
  const step = narrow.ticks[1] - narrow.ticks[0];
  assert.ok(narrow.ticks.every((tick, index) => index === 0 || tick - narrow.ticks[index - 1] === step));
  assert.equal(narrow.fraction(narrow.ticks[0]), 0);
  assert.equal(narrow.fraction(narrow.ticks.at(-1)), 1);
});

test("DataHub picker palettes retain the position and color order of both slots", () => {
  const pair = [{ pos: "WR" }, { pos: "WR" }];
  const first = getWeeklyPaletteStops(getWeeklyPalette(pair, 0));
  const second = getWeeklyPaletteStops(getWeeklyPalette(pair, 1));
  assert.deepEqual(first.map(({ color }) => color), ["#FF0AA5", "#D747FF", "#8766FF", "#00DDFA"]);
  assert.deepEqual(second.map(({ color }) => color), ["#004CFF", "#00B3FF", "#00EDFF", "#00FFCB"]);
  const mixed = [{ pos: "RB" }, pair[0]];
  assert.deepEqual(getWeeklyPaletteStops(getWeeklyPalette(mixed, 0)), second);
  assert.deepEqual(getWeeklyPaletteStops(getWeeklyPalette(mixed, 1)), first);
});
