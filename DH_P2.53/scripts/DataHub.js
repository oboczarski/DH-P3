import { normalizeSheetHeader, parseDataHubStatValue } from "./datahub-stat-source.js";
import { createDataHubGameLogsProfile, historicalSosSource } from "./datahub-gamelogs-profile.js?v=DH3.72-local-matchups";
import { get2026QualifierOptions } from "./datahub-stats-season.js";
import { getDataHubStatsPeriodOptions, getDataHubWeeklyColumns, getDataHubWeeklyColumnGroups, getDataHubWeeklyTableSourceRows } from "./datahub-stats-period.js";
import { buildStatsPositionalRanks, hasStatsScoringQualifierException, isStatsSeasonRankQualified } from "./datahub-stats-positional-ranks.js";
// Version the migrated loader too: standalone DataHub visits may not yet have
// app.js's service worker to refresh an older unversioned module from HTTP cache.
import { loadDataHub2026Season, load2026WeeklySourceData, load2026WeeklyCsvData, load2026ProjectionSourceData } from "./datahub-2026-data.js?v=DH3.81-generated-2026";
import { load2026DataManifest } from "./generated-2026-data.js";
import { attachDataHubStatsHelp, getDataHubStatDefinition, setDataHubStatTooltip } from "./datahub-stats-help.js?v=DH3.64a-air-yards-icon";
import { load2026TeamStats, build2026TeamRanks, get2026TeamStatColor, TEAM_SUMMARY_FIELDS } from "./datahub-team-stats.js?v=DH3.62-datahub-gamelogs-parity";
import { resolveGameLogsNavigation, rankWeeklyMetricValues, buildConsistencyRankChart, getConsistencyRankPlotValue, summarizeConsistencyGames, isConsistencyProductionStat, getConsistencyAverageLabelCenter, getConsistencyDialTone } from "./datahub-gamelogs-controls.js?v=DH3.81-compare";

const dataHubMobileView = window.DynastyHubMobileView;

// ---------------------------------------------------------------------------
// Hero copy and filter labels that drive the surrounding page shell.
// ---------------------------------------------------------------------------
// DataHub hero titles:
// the visible page title now follows the active Stats vs Trade Values tab so
// each content view shows the requested heading without touching other pages.
const PAGE_TITLES = Object.freeze({
  stats: "2026 Stats & Advanced Analytics",
  "adp-values": "Trade Values & ADP",
  rookies: "2026 Rookie Prospect Grades",
});
const CONTENT_PAGE_VIEWS = new Set(["stats", "adp-values", "rookies-career", "rookies-trade"]);
// DataHub top-tab routing:
// rookies owns two local content modes now, but the visible top page tab still
// remains the single "Rookies" shell control used by the hero/chart state.
const DATAHUB_PAGE_TAB_TO_CONTENT_VIEW = Object.freeze({
  stats: "stats",
  "adp-values": "adp-values",
  rookies: "rookies-career",
});
const STATS_CATEGORY_KEYS = Object.freeze(["overview", "passing", "rushing", "receiving"]);
const TRADE_VALUES_CATEGORY_KEYS = Object.freeze(["all", "qb", "rb", "wr", "te", "flx"]);
const ROOKIES_CAREER_CATEGORY_KEYS = STATS_CATEGORY_KEYS;
const ROOKIES_TRADE_CATEGORY_KEYS = TRADE_VALUES_CATEGORY_KEYS;
const DATAHUB_STATS_FAMILY_VIEWS = new Set(["stats", "rookies-career"]);
const DATAHUB_TRADE_FAMILY_VIEWS = new Set(["adp-values", "rookies-trade"]);
const STATS_ACTIVE_VIEW_LABELS = Object.freeze({
  overview: "OVERVIEW (ALL)",
  passing: "PASSING (QB)",
  rushing: "RUSHING (RB)",
  receiving: "RECEIVING (W/T)",
});
const STATS_CATEGORY_CONFIGS = Object.freeze([
  Object.freeze({ key: "overview", label: "OVERVIEW", meta: "(ALL)", ariaLabel: "OVERVIEW (ALL)" }),
  Object.freeze({ key: "passing", label: "PASSING", meta: "(QB)", ariaLabel: "PASSING (QB)" }),
  Object.freeze({ key: "rushing", label: "RUSHING", meta: "(RB)", ariaLabel: "RUSHING (RB)" }),
  Object.freeze({ key: "receiving", label: "RECEIVING", meta: "(W/T)", ariaLabel: "RECEIVING (W/T)" }),
]);
const TRADE_VALUES_ACTIVE_VIEW_LABELS = Object.freeze({
  all: "ALL",
  qb: "QB",
  rb: "RB",
  wr: "WR",
  te: "TE",
  flx: "FLX",
});
const TRADE_VALUES_CATEGORY_CONFIGS = Object.freeze([
  Object.freeze({ key: "all", label: "ALL", ariaLabel: "ALL" }),
  Object.freeze({ key: "qb", label: "QB", ariaLabel: "QB" }),
  Object.freeze({ key: "rb", label: "RB", ariaLabel: "RB" }),
  Object.freeze({ key: "wr", label: "WR", ariaLabel: "WR" }),
  Object.freeze({ key: "te", label: "TE", ariaLabel: "TE" }),
  Object.freeze({ key: "flx", label: "FLX", ariaLabel: "FLX" }),
]);

// DataHub view-specific filter controls:
// these configs drive the chip labels, active-view meta text, and which filter
// state belongs to Stats versus Trade Values so tab switches restore the last
// valid selection for each table instead of sharing one category key.
const VIEW_FILTER_CONFIGS = Object.freeze({
  stats: Object.freeze({
    defaultCategory: "overview",
    activeViewLabels: STATS_ACTIVE_VIEW_LABELS,
    categories: STATS_CATEGORY_CONFIGS,
    supportsReceivingSubfilters: true,
  }),
  "adp-values": Object.freeze({
    defaultCategory: "all",
    activeViewLabels: TRADE_VALUES_ACTIVE_VIEW_LABELS,
    categories: TRADE_VALUES_CATEGORY_CONFIGS,
    supportsReceivingSubfilters: false,
  }),
  "rookies-career": Object.freeze({
    defaultCategory: "overview",
    activeViewLabels: STATS_ACTIVE_VIEW_LABELS,
    categories: STATS_CATEGORY_CONFIGS,
    supportsReceivingSubfilters: true,
  }),
  "rookies-trade": Object.freeze({
    defaultCategory: "all",
    activeViewLabels: TRADE_VALUES_ACTIVE_VIEW_LABELS,
    categories: TRADE_VALUES_CATEGORY_CONFIGS,
    supportsReceivingSubfilters: false,
  }),
});

// Stats-only qualifier controls:
// these category configs drive the new middle-row qualifier UI so each Stats
// category can reset to its requested defaults while keeping the team filter
// independent from those per-category qualifier resets.
const STATS_QUALIFIER_CONFIGS = Object.freeze({
  overview: Object.freeze({
    defaultStat: "SNP%",
    defaultThreshold: 70,
    defaultShowAll: true,
    stats: Object.freeze({
      "SNP%": Object.freeze([70, 60, 50, 40, 30]),
      GM_P: Object.freeze([17, 14, 10, 7, 4]),
    }),
  }),
  passing: Object.freeze({
    defaultStat: "paATT",
    defaultThreshold: 200,
    defaultShowAll: false,
    stats: Object.freeze({
      DB: Object.freeze([500, 400, 300]),
      paATT: Object.freeze([400, 300, 200, 100]),
      GM_P: Object.freeze([17, 14, 10, 7, 4]),
    }),
  }),
  rushing: Object.freeze({
    defaultStat: "CAR",
    defaultThreshold: 100,
    defaultShowAll: false,
    stats: Object.freeze({
      CAR: Object.freeze([200, 150, 100, 75, 50]),
      "SNP%": Object.freeze([70, 60, 50, 40, 30]),
      GM_P: Object.freeze([17, 14, 10, 7, 4]),
    }),
  }),
  receiving: Object.freeze({
    defaultStat: "RR",
    defaultThreshold: 220,
    defaultShowAll: false,
    stats: Object.freeze({
      RR: Object.freeze([450, 380, 300, 220, 180]),
      TGT: Object.freeze([110, 100, 90, 80]),
      "SNP%": Object.freeze([70, 60, 50, 40, 30]),
      GM_P: Object.freeze([17, 14, 10, 7, 4]),
    }),
  }),
});
const DATAHUB_CONTROL_TEAM_LOGO_KEY_MAP = Object.freeze({
  WSH: "was",
  WAS: "was",
  JAC: "jax",
  JAX: "jax",
  LA: "lar",
});

// ---------------------------------------------------------------------------
// Top 60 positional chart reference data.
// ---------------------------------------------------------------------------
// This keeps the imported Top60ChrtW widget page-local to DataHub and preserves
// the exact static series/count data from the reference bundle for v1.
const DATAHUB_TOP60_CHART_DATA = Object.freeze([
  { rank: 1, QB: 0, RB: 1, WR: 0, TE: 0 },
  { rank: 2, QB: 0, RB: 1, WR: 1, TE: 0 },
  { rank: 3, QB: 1, RB: 1, WR: 1, TE: 0 },
  { rank: 4, QB: 1, RB: 2, WR: 1, TE: 0 },
  { rank: 5, QB: 1, RB: 3, WR: 1, TE: 0 },
  { rank: 6, QB: 1, RB: 4, WR: 1, TE: 0 },
  { rank: 7, QB: 2, RB: 4, WR: 1, TE: 0 },
  { rank: 8, QB: 2, RB: 4, WR: 2, TE: 0 },
  { rank: 9, QB: 3, RB: 4, WR: 2, TE: 0 },
  { rank: 10, QB: 4, RB: 4, WR: 2, TE: 0 },
  { rank: 11, QB: 5, RB: 4, WR: 2, TE: 0 },
  { rank: 12, QB: 5, RB: 4, WR: 3, TE: 0 },
  { rank: 13, QB: 6, RB: 4, WR: 3, TE: 0 },
  { rank: 14, QB: 6, RB: 5, WR: 3, TE: 0 },
  { rank: 15, QB: 6, RB: 5, WR: 3, TE: 1 },
  { rank: 16, QB: 7, RB: 5, WR: 3, TE: 1 },
  { rank: 17, QB: 7, RB: 5, WR: 4, TE: 1 },
  { rank: 18, QB: 8, RB: 5, WR: 4, TE: 1 },
  { rank: 19, QB: 9, RB: 5, WR: 4, TE: 1 },
  { rank: 20, QB: 9, RB: 6, WR: 4, TE: 1 },
  { rank: 21, QB: 10, RB: 6, WR: 4, TE: 1 },
  { rank: 22, QB: 11, RB: 6, WR: 4, TE: 1 },
  { rank: 23, QB: 12, RB: 6, WR: 4, TE: 1 },
  { rank: 24, QB: 12, RB: 6, WR: 5, TE: 1 },
  { rank: 25, QB: 12, RB: 7, WR: 5, TE: 1 },
  { rank: 26, QB: 12, RB: 7, WR: 5, TE: 2 },
  { rank: 27, QB: 12, RB: 7, WR: 6, TE: 2 },
  { rank: 28, QB: 12, RB: 8, WR: 6, TE: 2 },
  { rank: 29, QB: 13, RB: 8, WR: 6, TE: 2 },
  { rank: 30, QB: 14, RB: 8, WR: 6, TE: 2 },
  { rank: 31, QB: 14, RB: 8, WR: 7, TE: 2 },
  { rank: 32, QB: 14, RB: 9, WR: 7, TE: 2 },
  { rank: 33, QB: 15, RB: 9, WR: 7, TE: 2 },
  { rank: 34, QB: 15, RB: 10, WR: 7, TE: 2 },
  { rank: 35, QB: 15, RB: 11, WR: 7, TE: 2 },
  { rank: 36, QB: 16, RB: 11, WR: 7, TE: 2 },
  { rank: 37, QB: 17, RB: 11, WR: 7, TE: 2 },
  { rank: 38, QB: 18, RB: 11, WR: 7, TE: 2 },
  { rank: 39, QB: 18, RB: 11, WR: 8, TE: 2 },
  { rank: 40, QB: 19, RB: 11, WR: 8, TE: 2 },
  { rank: 41, QB: 19, RB: 12, WR: 8, TE: 2 },
  { rank: 42, QB: 19, RB: 13, WR: 8, TE: 2 },
  { rank: 43, QB: 19, RB: 14, WR: 8, TE: 2 },
  { rank: 44, QB: 19, RB: 14, WR: 9, TE: 2 },
  { rank: 45, QB: 20, RB: 14, WR: 9, TE: 2 },
  { rank: 46, QB: 20, RB: 14, WR: 10, TE: 2 },
  { rank: 47, QB: 20, RB: 15, WR: 10, TE: 2 },
  { rank: 48, QB: 20, RB: 15, WR: 11, TE: 2 },
  { rank: 49, QB: 20, RB: 15, WR: 12, TE: 2 },
  { rank: 50, QB: 20, RB: 15, WR: 13, TE: 2 },
  { rank: 51, QB: 20, RB: 15, WR: 14, TE: 2 },
  { rank: 52, QB: 20, RB: 16, WR: 14, TE: 2 },
  { rank: 53, QB: 21, RB: 16, WR: 14, TE: 2 },
  { rank: 54, QB: 21, RB: 17, WR: 14, TE: 2 },
  { rank: 55, QB: 21, RB: 18, WR: 14, TE: 2 },
  { rank: 56, QB: 21, RB: 18, WR: 15, TE: 2 },
  { rank: 57, QB: 21, RB: 18, WR: 16, TE: 2 },
  { rank: 58, QB: 21, RB: 18, WR: 17, TE: 2 },
  { rank: 59, QB: 21, RB: 19, WR: 17, TE: 2 },
  { rank: 60, QB: 21, RB: 20, WR: 17, TE: 2 },
]);

const DATAHUB_TOP60_CHART_SERIES = Object.freeze([
  Object.freeze({
    key: "QB",
    count: 21,
    pct: 35.0,
    lineStart: "#ff9a3d",
    lineEnd: "#ff4187",
    areaStart: "#ff9a3d",
    areaEnd: "#ff4187",
    glow: "rgba(255, 120, 90, 0.34)",
  }),
  Object.freeze({
    key: "RB",
    count: 20,
    pct: 33.3,
    lineStart: "#1ac2ff",
    lineEnd: "#06ff97",
    areaStart: "#64d8ff",
    areaEnd: "#06ffa8",
    glow: "rgba(100, 216, 255, 0.34)",
  }),
  Object.freeze({
    key: "WR",
    count: 17,
    pct: 28.3,
    lineStart: "#8153ff",
    lineEnd: "#0299fe",
    areaStart: "#6e10fb",
    areaEnd: "#0d72ff",
    glow: "rgba(124, 111, 255, 0.34)",
  }),
  Object.freeze({
    key: "TE",
    count: 2,
    pct: 3.3,
    lineStart: "#ff6bc8",
    lineEnd: "#7f2fff",
    areaStart: "#ff6bc8",
    areaEnd: "#7f2fff",
    glow: "rgba(255, 107, 200, 0.30)",
  }),
]);

// Trade Values chart row limit:
// the SFLX comparison chart now derives its Top 15 from the same live KTC/ADP
// rows as the table instead of retaining a separate player snapshot here.
const DATAHUB_TRADE_VALUES_CHART_LIMIT = 15;

const DATAHUB_TRADE_VALUES_CHART_POSITIONS = Object.freeze([
  Object.freeze({
    key: "QB",
    lineStart: "#ff6441",
    lineEnd: "#fe2a78",
    glow: "rgba(255,120,90,0.34)",
    badgeColor: "#d37be9",
  }),
  Object.freeze({
    key: "RB",
    lineStart: "#1ac2ff",
    lineEnd: "#06ff97",
    glow: "rgba(100,216,255,0.34)",
    badgeColor: "#66fccc",
  }),
  Object.freeze({
    key: "WR",
    lineStart: "#8153ff",
    lineEnd: "#0299fe",
    glow: "rgba(124,111,255,0.34)",
    badgeColor: "#60b5ff",
  }),
  Object.freeze({
    key: "TE",
    lineStart: "#ff4187",
    lineEnd: "#6a00ff",
    glow: "rgba(255,107,200,0.30)",
    badgeColor: "#7e51fc",
  }),
]);

const DATAHUB_TRADE_VALUES_CHART_COLORS = Object.freeze({
  ktc: "#17c9ff",
  mid: "#3d1bff",
  adp: "#9205fd",
});

const DATAHUB_HERO_CHART_CONFIGS = Object.freeze({
  stats: Object.freeze({
    key: "stats",
    template: "standard",
    title: "PPR · Top 60  — Positional Distribution",
    ariaLabel: "Top 60 positional distribution chart",
    xAxisLabel: "Rank",
    yAxisLabel: "Count",
    renderSummary: renderDataHubTop60SummaryChips,
    buildOption: buildDataHubTop60ChartOption,
  }),
  "adp-values": Object.freeze({
    key: "adp-values",
    template: "standard",
    title: "SFLX · Top 15 — KTC Rank vs. ADP",
    ariaLabel: "Top 15 KTC Rank vs. ADP chart",
    xAxisLabel: "",
    yAxisLabel: "Player",
    renderSummary: renderDataHubTradeValuesSummaryChips,
    buildOption: buildDataHubTradeValuesChartOption,
  }),
  rookies: Object.freeze({
    key: "rookies",
    template: "rookies",
    title: "2026 NFL Prospect Grades • Tier Map",
    ariaLabel: "2026 rookie prospect tier map chart",
  }),
});

const DATAHUB_STANDARD_CHART_TEMPLATE = `
  <div class="datahub-top60-chart__header">
    <h2 data-chart-title></h2>
  </div>

  <div class="datahub-top60-chart__body">
    <div class="datahub-top60-chart__shell">
      <div class="datahub-top60-chart__plot" data-chart-canvas></div>
      <div class="datahub-top60-chart__axis datahub-top60-chart__axis--x" data-chart-axis-x></div>
      <div class="datahub-top60-chart__axis datahub-top60-chart__axis--y" data-chart-axis-y></div>
    </div>

    <div class="datahub-top60-chart__chips" data-chart-summary></div>
  </div>
`;

const DATAHUB_ROOKIES_CHART_TEMPLATE = `
  <div class="datahub-top60-chart__header datahub-top60-chart__header--rookies">
    <h2 data-chart-title></h2>
    <div class="datahub-rookies-chart__legend" aria-label="Tier legend">
      <span class="datahub-rookies-chart__legend-item datahub-rookies-chart__legend-item--1">
        <span class="datahub-rookies-chart__legend-dot"></span>
        Tier 1
      </span>
      <span class="datahub-rookies-chart__legend-item datahub-rookies-chart__legend-item--2">
        <span class="datahub-rookies-chart__legend-dot"></span>
        Tier 2
      </span>
      <span class="datahub-rookies-chart__legend-item datahub-rookies-chart__legend-item--3">
        <span class="datahub-rookies-chart__legend-dot"></span>
        Tier 3
      </span>
      <span class="datahub-rookies-chart__legend-item datahub-rookies-chart__legend-item--4">
        <span class="datahub-rookies-chart__legend-dot"></span>
        Tier 4
      </span>
    </div>
  </div>

  <div class="datahub-top60-chart__body datahub-top60-chart__body--rookies">
    <div class="datahub-rookies-chart__shell" data-rookies-chart-shell>
      <div class="datahub-rookies-chart__plot" data-chart-canvas></div>
    </div>
  </div>
`;

const DATAHUB_ROOKIES_TEAM_LOGO_KEY_MAP = Object.freeze({
  WSH: "was",
  WAS: "was",
  JAC: "jax",
  JAX: "jax",
  LA: "lar",
});

// Rookies hero chart reference data:
// targets the rookies-tab tier-map widget only. Grades are rounded up to whole
// numbers here, and rank order mirrors the career CSV so each fixed tier slot
// receives the same prospect shown at that position in the Rankings table.
// Each player also carries a team abbreviation so the chart can render the
// matching local NFL logo inside the player orb.
const DATAHUB_ROOKIES_CHART_PLAYERS = Object.freeze([
  { rank: 1, sleeperId: "13287", name: "Jeremiyah Love", grade: 94, tier: 1, pos: "RB", team: "ARI" },
  { rank: 2, sleeperId: "13269", name: "Fernando Mendoza", grade: 90, tier: 2, pos: "QB", team: "LV" },
  { rank: 3, sleeperId: "13279", name: "Carnell Tate", grade: 89, tier: 2, pos: "WR", team: "TEN" },
  { rank: 4, sleeperId: "13281", name: "Jordyn Tyson", grade: 88, tier: 2, pos: "WR", team: "NO" },
  { rank: 5, sleeperId: "13294", name: "Makai Lemon", grade: 87, tier: 2, pos: "WR", team: "PHI" },
  { rank: 6, sleeperId: "13298", name: "KC Concepcion", grade: 84, tier: 3, pos: "WR", team: "CLE" },
  { rank: 7, sleeperId: "13417", name: "De'Zhaun Stribling", grade: 83, tier: 3, pos: "WR", team: "SF" },
  { rank: 8, sleeperId: "13330", name: "Kenyon Sadiq", grade: 81, tier: 3, pos: "TE", team: "NYJ" },
  { rank: 9, sleeperId: "13276", name: "Omar Cooper Jr.", grade: 81, tier: 3, pos: "WR", team: "NYJ" },
  { rank: 10, sleeperId: "13286", name: "Jadarian Price", grade: 79, tier: 3, pos: "RB", team: "SEA" },
  { rank: 11, sleeperId: "13349", name: "Eli Stowers", grade: 79, tier: 3, pos: "TE", team: "PHI" },
  { rank: 12, sleeperId: "13301", name: "Antonio Williams", grade: 77, tier: 4, pos: "WR", team: "WAS" },
  { rank: 13, sleeperId: "13346", name: "Denzel Boston", grade: 76, tier: 4, pos: "WR", team: "CLE" },
  { rank: 14, sleeperId: "13345", name: "Jonah Coleman", grade: 75, tier: 4, pos: "RB", team: "DEN" },
  { rank: 15, sleeperId: "13274", name: "Germie Bernard", grade: 74, tier: 4, pos: "WR", team: "PIT" },
  { rank: 16, sleeperId: "13296", name: "Caleb Douglas", grade: 73, tier: 4, pos: "WR", team: "MIA" },
  { rank: 17, sleeperId: "13311", name: "Chris Bell", grade: 73, tier: 4, pos: "WR", team: "MIA" },
  { rank: 18, sleeperId: "13414", name: "Kaelon Black", grade: 72, tier: 4, pos: "RB", team: "SF" },
  { rank: 19, sleeperId: "13285", name: "Malachi Fields", grade: 72, tier: 4, pos: "WR", team: "NYG" },
]);

const DATAHUB_ROOKIES_TIER_LABELS = Object.freeze({
  1: "Tier 1",
  2: "Tier 2",
  3: "Tier 3",
  4: "Tier 4",
});

const DATAHUB_ROOKIES_TIER_KEYS = Object.freeze([2, 3, 4]);
const DATAHUB_ROOKIES_REFERENCE_CENTER_X = 600;
const DATAHUB_ROOKIES_REFERENCE_CENTER_Y = 600;

// Rookies chart orbit geometry:
// keeps the tier ring centerlines evenly spaced while mirroring the side-pair
// angles so the left/right green and red nodes read as lightly paired clusters.
// The angle arrays are fixed physical orb slots. startSlotIndex only chooses
// which fixed slot receives the first ranked player in that tier, preserving
// clockwise rank order without moving the orbs themselves.
const DATAHUB_ROOKIES_GEOMETRY = Object.freeze({
  centerNodeRadius: 102,
  centerScale: 0.94,
  outerScale: 1.04,
  backdropInset: 18,
  chartPadding: { top: 14, right: 12, bottom: 12, left: 12 },
  coreOrbit3Radius: 170,
  coreRingInnerRadius: 128,
  bands: {
    2: { radius: 218, width: 70, nodeRadius: 57, angles: [315, 45, 135, 225] },
    3: { radius: 337, width: 74, nodeRadius: 48, angles: [74, 106, 180, 254, 286, 0], startSlotIndex: 3 },
    4: {
      radius: 456,
      width: 76,
      nodeRadius: 42,
      angles: [330, 30, 62, 118, 150, 210, 242, 298],
      startSlotIndex: 5,
    },
  },
  radialOffsets: {},
});

const DATAHUB_ROOKIES_REFERENCE_PLAYERS = (() => {
  const tierIndices = { 2: 0, 3: 0, 4: 0 };

  return DATAHUB_ROOKIES_CHART_PLAYERS.map((player) => {
    const basePlayer = {
      ...player,
      shortName: formatDataHubRookiesShortName(player.name, false),
      teamLogoSrc: getDataHubRookiesTeamLogoSrc(player.team),
    };

    if (player.tier === 1) {
      return {
        ...basePlayer,
        angle: 0,
        x: DATAHUB_ROOKIES_REFERENCE_CENTER_X,
        y: DATAHUB_ROOKIES_REFERENCE_CENTER_Y,
        nodeRadius: DATAHUB_ROOKIES_GEOMETRY.centerNodeRadius,
      };
    }

    const band = DATAHUB_ROOKIES_GEOMETRY.bands[player.tier];
    const slotIndex = (tierIndices[player.tier]++ + (band.startSlotIndex || 0)) % band.angles.length;
    const angle = band.angles[slotIndex];
    const radius = band.radius + (DATAHUB_ROOKIES_GEOMETRY.radialOffsets[player.name] || 0);
    const point = dataHubPolarToCartesian(
      DATAHUB_ROOKIES_REFERENCE_CENTER_X,
      DATAHUB_ROOKIES_REFERENCE_CENTER_Y,
      radius,
      angle,
    );

    return {
      ...basePlayer,
      angle,
      x: point.x,
      y: point.y,
      nodeRadius: band.nodeRadius,
    };
  });
})();

const DATAHUB_ROOKIES_REFERENCE_EXTENTS = (() => {
  const bounds = {
    minX: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  };
  const outerBand = DATAHUB_ROOKIES_GEOMETRY.bands[4];

  dataHubExpandBounds(
    bounds,
    DATAHUB_ROOKIES_REFERENCE_CENTER_X,
    DATAHUB_ROOKIES_REFERENCE_CENTER_Y,
    outerBand.radius + outerBand.nodeRadius + DATAHUB_ROOKIES_GEOMETRY.backdropInset,
  );
  dataHubExpandBounds(
    bounds,
    DATAHUB_ROOKIES_REFERENCE_CENTER_X,
    DATAHUB_ROOKIES_REFERENCE_CENTER_Y,
    DATAHUB_ROOKIES_GEOMETRY.coreOrbit3Radius,
  );

  DATAHUB_ROOKIES_REFERENCE_PLAYERS.forEach((player) => {
    dataHubExpandBounds(
      bounds,
      player.x,
      player.y,
      player.tier === 1 ? player.nodeRadius + 34 : player.nodeRadius + 15,
    );
  });

  return {
    left: DATAHUB_ROOKIES_REFERENCE_CENTER_X - bounds.minX,
    right: bounds.maxX - DATAHUB_ROOKIES_REFERENCE_CENTER_X,
    top: DATAHUB_ROOKIES_REFERENCE_CENTER_Y - bounds.minY,
    bottom: bounds.maxY - DATAHUB_ROOKIES_REFERENCE_CENTER_Y,
  };
})();

// ---------------------------------------------------------------------------
// Column order is the main structural source of truth for each category view.
// These arrays simultaneously define:
// 1. visible column order
// 2. which columns remain frozen (the first view-specific sticky columns)
// 3. which fields participate in search/sort for that view
// 4. how column groups must line up with the rendered table
// ---------------------------------------------------------------------------
// Trade Values table groups:
// the market columns are split into parallel 1QB and SFLX trios so the
// compact Trade Values view can compare each format left-to-right.
const ONE_QB_MARKET_DATA_COLUMNS = ["KTC 1QB", "1QB ADP", "1QB DIFF"];
const SFLX_MARKET_DATA_COLUMNS = ["KTC SFLX", "SFLX ADP", "SFLX DIFF"];
const MARKET_DATA_COLUMNS = [...ONE_QB_MARKET_DATA_COLUMNS, ...SFLX_MARKET_DATA_COLUMNS];
const BLANK_PLACEHOLDER_COLUMNS = new Set();
const ROOKIES_IDENTITY_COLUMNS = Object.freeze(["index", "PLAYER", "POS"]);
const ROOKIES_DRAFT_COLUMNS = Object.freeze(["TM", "RD & PK#", "OVR_PK"]);
const ROOKIES_DRAFT_WITH_AGE_COLUMNS = Object.freeze(["TM", "AGE", "RD & PK#", "OVR_PK"]);
const ROOKIES_PROSPECT_RANK_COLUMNS = Object.freeze(["TIER", "RK", "GRD"]);
const ROOKIES_OVERVIEW_INFO_COLUMNS = Object.freeze(["AGE", "CFB", "HT", "WT", "40dsh"]);
const ROOKIES_CAREER_TOTAL_COLUMNS = Object.freeze(["Gs", "tYDS", "tTD", "OPP", "IMP/OPP"]);
// Rookies layout groups:
// the default overview keeps AGE in Info, while every other Rookies table
// keeps AGE in Draft so the requested Draft/Prospect Ranks split stays stable.
const ROOKIES_OVERVIEW_LEAD_COLUMNS = Object.freeze([
  ...ROOKIES_DRAFT_COLUMNS,
  ...ROOKIES_PROSPECT_RANK_COLUMNS,
]);
const ROOKIES_STANDARD_LEAD_COLUMNS = Object.freeze([
  ...ROOKIES_DRAFT_WITH_AGE_COLUMNS,
  ...ROOKIES_PROSPECT_RANK_COLUMNS,
]);
const HIDDEN_ROOKIE_RANK_COLUMNS = Object.freeze(["OVR-RK", "POS-RK"]);

// Trade Values table layout:
// this view intentionally stays compact and reuses one shared schema across all
// category filters, so category changes only affect which players are shown and
// never introduce the passing/rushing/receiving stat groups back into the table.
const TRADE_VALUES_COLUMN_SET = [
  "RK",
  "PLAYER",
  "POS",
  "TM",
  "AGE",
  "FPTS",
  "PPG",
  ...MARKET_DATA_COLUMNS,
];
const ROOKIES_TRADE_COLUMN_SET = [
  ...ROOKIES_IDENTITY_COLUMNS,
  ...ROOKIES_STANDARD_LEAD_COLUMNS,
  ...MARKET_DATA_COLUMNS,
];

// Stats totals: TD(t) follows YPG(t) in Overview and YDS(t) in positional tables;
// each positional General Prod. & Eff. group ends with the source-backed TDS%.
const STATS_COLUMN_SETS = {
  overview: [
    "RK",
    "PLAYER",
    "POS",
    "TM",
    "AGE",
    "FPTS",
    "PPG",
    "G",
    "SNP%",
    "YDS(t)",
    "YPG(t)",
    "TD(t)",
    "OPP",
    "IMP",
    "IMP/OPP",
    // Overview (ALL): append the source-backed touchdown share to Overview Stats.
    "TDS%",
    "FPOE",
    "CSTY%",
    "CL",
  ],
  passing: [
    "RK",
    "PLAYER",
    "POS",
    "TM",
    "AGE",
    "G",
    "FPTS",
    "PPG",
    "paATT",
    "CMP",
    "paYDS",
    "paTD",
    "pa1D",
    "SAC",
    "INT",
    "CMP%",
    "paRTG",
    "EPA/DB",
    "CPOE",
    "TTT",
    "PRS%",
    "DP%",
    "paYPG",
    "pIMP/A",
    "ruYDS",
    "ruTD",
    "CAR",
    "YPC",
    "YDS(t)",
    "TD(t)",
    "FUM",
    "IMP/G",
    "IMP/OPP",
    "TDS%",
    "FPOE",
    "CSTY%",
    "CL",
  ],
  rushing: [
    "RK",
    "PLAYER",
    "POS",
    "TM",
    "AGE",
    "G",
    "FPTS",
    "PPG",
    "CAR",
    "ruYDS",
    "ruTD",
    "ru1D",
    "MTF",
    "YCO",
    "RYOE",
    "SNP%",
    "YPC",
    "ELU",
    "MTF/A",
    "YCO/A",
    "EXPLSV%",
    "ruYPG",
    "REC",
    "recYDS",
    "recTD",
    "YPRR",
    "TS%",
    "TGT",
    "YAC",
    "rec1D",
    "YDS(t)",
    "TD(t)",
    "FUM",
    "IMP/G",
    "IMP/OPP",
    "TDS%",
    "FPOE",
    "CSTY%",
    "CL",
  ],
  receiving: [
    "RK",
    "PLAYER",
    "POS",
    "TM",
    "AGE",
    "G",
    "FPTS",
    "PPG",
    "TGT",
    "REC",
    "recYDS",
    "recTD",
    "rec1D",
    "RR",
    "RZ Tgt",
    "TS%",
    "YPRR",
    "TPRR",
    "1DRR",
    "recYPG",
    "AY%",
    "YAC",
    "YPR",
    "CAR",
    "ruYDS",
    "ruTD",
    "YPC",
    "SNP%",
    "IMP/G",
    "YDS(t)",
    "TD(t)",
    "FUM",
    "IMP/OPP",
    "TDS%",
    "FPOE",
    "CSTY%",
    "CL",
  ],
};
// Rookie career table schemas:
// these page-local column sets mirror the requested college-career layouts,
// while keeping each visible metric in exactly one group so DataHub can keep
// column groups, widths, and separators stable.
const ROOKIES_CAREER_COLUMN_SETS = {
  overview: [
    ...ROOKIES_IDENTITY_COLUMNS,
    ...ROOKIES_OVERVIEW_LEAD_COLUMNS,
    ...ROOKIES_OVERVIEW_INFO_COLUMNS,
    ...ROOKIES_CAREER_TOTAL_COLUMNS,
  ],
  passing: [
    ...ROOKIES_IDENTITY_COLUMNS,
    ...ROOKIES_STANDARD_LEAD_COLUMNS,
    ...ROOKIES_CAREER_TOTAL_COLUMNS,
    "paATT",
    "CMP",
    "paYDS",
    "paTD",
    "pa1D",
    "pIMP",
    "INT",
    "SAC",
    "CMP%",
    "YPA",
    "pIMP/ATT",
    "ruYDS",
    "ruTD",
    "CAR",
    "YPC",
    "CFB",
    "HT",
    "WT",
    "40dsh",
  ],
  rushing: [
    ...ROOKIES_IDENTITY_COLUMNS,
    ...ROOKIES_STANDARD_LEAD_COLUMNS,
    ...ROOKIES_CAREER_TOTAL_COLUMNS,
    "CAR",
    "ruYDS",
    "ruTD",
    "ru1D",
    "MTF",
    "YCO",
    "YPC",
    "MTF/A",
    "YCO/A",
    "EXPLSV%",
    "TGT",
    "REC",
    "recYDS",
    "recTD",
    "CFB",
    "HT",
    "WT",
    "40dsh",
  ],
  receiving: [
    ...ROOKIES_IDENTITY_COLUMNS,
    ...ROOKIES_STANDARD_LEAD_COLUMNS,
    ...ROOKIES_CAREER_TOTAL_COLUMNS,
    "TGT",
    "REC",
    "recYDS",
    "recTD",
    "rec1D",
    "RR",
    "YAC",
    "AY",
    "YPR",
    "YPRR",
    "1DRR",
    "IMP/RR",
    "TGT%",
    "tgtQBR",
    "CTST%",
    "DROP%",
    "CFB",
    "HT",
    "WT",
    "40dsh",
  ],
};

const PAGE_VIEW_COLUMN_SETS = Object.freeze({
  stats: STATS_COLUMN_SETS,
  "adp-values": createCategoryMap(TRADE_VALUES_CATEGORY_KEYS, TRADE_VALUES_COLUMN_SET),
  "rookies-career": ROOKIES_CAREER_COLUMN_SETS,
  "rookies-trade": createCategoryMap(ROOKIES_TRADE_CATEGORY_KEYS, ROOKIES_TRADE_COLUMN_SET),
});

// ---------------------------------------------------------------------------
// CSV alias map. A null alias means the current local CSV does not provide that
// field, but the column still exists in the reference layout and should render
// as "NA" until a future integration supplies live values.
// ---------------------------------------------------------------------------
const SOURCE_ALIASES = {
  // 2026 QB Stats displays AY/A while DH and the weekly CSV publish AYA.
  "AY/A": "AYA",
  index: null,
  PLAYER: "NM",
  RK: "PRK_PPR",
  FPTS: "FPT_PPR",
  G: "GM",
  "KTC 1QB": null,
  "KTC SFLX": null,
  "1QB ADP": null,
  "SFLX ADP": null,
  "1QB DIFF": null,
  "SFLX DIFF": null,
  VALUE: null,
  ADP: null,
  "POS·ADP": null,
  PPG: null,
};

// ---------------------------------------------------------------------------
// Local Lucide SVG fragments.
// These are kept inline so DataHub can use the requested icon set without
// adding a runtime icon dependency or changing the page-local rendering model.
// ---------------------------------------------------------------------------
const DATAHUB_LUCIDE_ICON_MARKUP = Object.freeze({
  CircleUser: '<circle cx="12" cy="12" r="10" /><circle cx="12" cy="10" r="3" /><path d="M7 20.662V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.662" />',
  Sparkles: '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z" /><path d="M20 2v4" /><path d="M22 4h-4" /><circle cx="4" cy="20" r="2" />',
  CircleFadingPlus: '<path d="M12 2a10 10 0 0 1 7.38 16.75" /><path d="M12 8v8" /><path d="M16 12H8" /><path d="M2.5 8.875a10 10 0 0 0-.5 3" /><path d="M2.83 16a10 10 0 0 0 2.43 3.4" /><path d="M4.636 5.235a10 10 0 0 1 .891-.857" /><path d="M8.644 21.42a10 10 0 0 0 7.631-.38" />',
  Gem: '<path d="M10.5 3 8 9l4 13 4-13-2.5-6" /><path d="M17 3a2 2 0 0 1 1.6.8l3 4a2 2 0 0 1 .013 2.382l-7.99 10.986a2 2 0 0 1-3.247 0l-7.99-10.986A2 2 0 0 1 2.4 7.8l2.998-3.997A2 2 0 0 1 7 3z" /><path d="M2 9h20" />',
  Astroid: '<path d="M12.983 21.186a1 1 0 0 1-1.966 0 10 10 0 0 0-8.203-8.203 1 1 0 0 1 0-1.966 10 10 0 0 0 8.203-8.203 1 1 0 0 1 1.966 0 10 10 0 0 0 8.203 8.203 1 1 0 0 1 0 1.966 10 10 0 0 0-8.203 8.203" />',
  BadgePercent: '<path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z" /><path d="m15 9-6 6" /><path d="M9 9h.01" /><path d="M15 15h.01" />',
  BadgeMinus: '<path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z" /><line x1="8" x2="16" y1="12" y2="12" />',
  BadgeDollarSign: '<path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z" /><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8" /><path d="M12 18V6" />',
  CircleDollarSign: '<circle cx="12" cy="12" r="10" /><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8" /><path d="M12 18V6" />',
  RulerDimensionLine: '<path d="M10 15v-3" /><path d="M14 15v-3" /><path d="M18 15v-3" /><path d="M2 8V4" /><path d="M22 6H2" /><path d="M22 8V4" /><path d="M6 15v-3" /><rect x="2" y="12" width="20" height="8" rx="2" />',
  ChartSpline: '<path d="M3 3v16a2 2 0 0 0 2 2h16" /><path d="M7 16c.5-2 1.5-7 4-7 2 0 2 3 4 3 2.5 0 4.5-5 5-7" />',
  SignalHigh: '<path d="M2 20h.01" /><path d="M7 20v-4" /><path d="M12 20v-8" /><path d="M17 20V8" />',
  RefreshCw: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" /><path d="M8 16H3v5" />',
  ArrowUpToLine: '<path d="M5 3h14" /><path d="m18 13-6-6-6 6" /><path d="M12 7v14" />',
  Crosshair: '<circle cx="12" cy="12" r="10" /><line x1="22" x2="18" y1="12" y2="12" /><line x1="6" x2="2" y1="12" y2="12" /><line x1="12" x2="12" y1="6" y2="2" /><line x1="12" x2="12" y1="22" y2="18" />',
  ChartScatter: '<circle cx="7.5" cy="7.5" r=".5" fill="currentColor" /><circle cx="18.5" cy="5.5" r=".5" fill="currentColor" /><circle cx="11.5" cy="11.5" r=".5" fill="currentColor" /><circle cx="7.5" cy="16.5" r=".5" fill="currentColor" /><circle cx="17.5" cy="14.5" r=".5" fill="currentColor" /><path d="M3 3v16a2 2 0 0 0 2 2h16" />',
  ChevronsLeftRightEllipsis: '<path d="M12 12h.01" /><path d="M16 12h.01" /><path d="m17 7 5 5-5 5" /><path d="m7 7-5 5 5 5" /><path d="M8 12h.01" />',
  MapPinCheckInside: '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" /><path d="m9 10 2 2 4-4" />',
  ArrowBigDownDash: '<path d="M14 8a1 1 0 0 1 1 1v2a1 1 0 0 0 1 1h3.293a.707.707 0 0 1 .5 1.207l-6.939 6.939a1.207 1.207 0 0 1-1.708 0l-6.94-6.94a.707.707 0 0 1 .5-1.206H8a1 1 0 0 0 1-1V9a1 1 0 0 1 1-1z" /><path d="M9 4h6" />',
  Tablets: '<circle cx="7" cy="7" r="5" /><circle cx="17" cy="17" r="5" /><path d="M12 17h10" /><path d="m3.46 10.54 7.08-7.08" />',
  Sparkle: '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z" />',
  RefreshCcwDot: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" /><path d="M16 16h5v5" /><circle cx="12" cy="12" r="1" />',
  Flame: '<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4" />',
  LocateFixed: '<line x1="2" x2="5" y1="12" y2="12" /><line x1="19" x2="22" y1="12" y2="12" /><line x1="12" x2="12" y1="2" y2="5" /><line x1="12" x2="12" y1="19" y2="22" /><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="3" />',
  RedoDot: '<circle cx="12" cy="17" r="1" /><path d="M21 7v6h-6" /><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7" />',
  ClockFading: '<path d="M12 2a10 10 0 0 1 7.38 16.75" /><path d="M12 6v6l4 2" /><path d="M2.5 8.875a10 10 0 0 0-.5 3" /><path d="M2.83 16a10 10 0 0 0 2.43 3.4" /><path d="M4.636 5.235a10 10 0 0 1 .891-.857" /><path d="M8.644 21.42a10 10 0 0 0 7.631-.38" />',
  SquareActivity: '<rect width="18" height="18" x="3" y="3" rx="2" /><path d="M17 12h-2l-2 5-2-10-2 5H7" />',
  Split: '<path d="M16 3h5v5" /><path d="M8 3H3v5" /><path d="M12 22v-8.3a4 4 0 0 0-1.172-2.872L3 3" /><path d="m15 9 6-6" />',
  BowArrow: '<path d="M17 3h4v4" /><path d="M18.575 11.082a13 13 0 0 1 1.048 9.027 1.17 1.17 0 0 1-1.914.597L14 17" /><path d="M7 10 3.29 6.29a1.17 1.17 0 0 1 .6-1.91 13 13 0 0 1 9.03 1.05" /><path d="M7 14a1.7 1.7 0 0 0-1.207.5l-2.646 2.646A.5.5 0 0 0 3.5 18H5a1 1 0 0 1 1 1v1.5a.5.5 0 0 0 .854.354L9.5 18.207A1.7 1.7 0 0 0 10 17v-2a1 1 0 0 0-1-1z" /><path d="M9.707 14.293 21 3" />',
  CircleDotDashed: '<path d="M10.1 2.18a9.93 9.93 0 0 1 3.8 0" /><path d="M17.6 3.71a9.95 9.95 0 0 1 2.69 2.7" /><path d="M21.82 10.1a9.93 9.93 0 0 1 0 3.8" /><path d="M20.29 17.6a9.95 9.95 0 0 1-2.7 2.69" /><path d="M13.9 21.82a9.94 9.94 0 0 1-3.8 0" /><path d="M6.4 20.29a9.95 9.95 0 0 1-2.69-2.7" /><path d="M2.18 13.9a9.93 9.93 0 0 1 0-3.8" /><path d="M3.71 6.4a9.95 9.95 0 0 1 2.7-2.69" /><circle cx="12" cy="12" r="1" />',
  Tractor: '<path d="m10 11 11 .9a1 1 0 0 1 .8 1.1l-.665 4.158a1 1 0 0 1-.988.842H20" /><path d="M16 18h-5" /><path d="M18 5a1 1 0 0 0-1 1v5.573" /><path d="M3 4h8.129a1 1 0 0 1 .99.863L13 11.246" /><path d="M4 11V4" /><path d="M7 15h.01" /><path d="M8 10.1V4" /><circle cx="18" cy="18" r="2" /><circle cx="7" cy="15" r="5" />',
  Route: '<circle cx="6" cy="19" r="3" /><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15" /><circle cx="18" cy="5" r="3" />',
  ArrowUp10: '<path d="m3 8 4-4 4 4" /><path d="M7 4v16" /><path d="M17 10V4h-2" /><path d="M15 10h4" /><rect x="15" y="14" width="4" height="6" ry="2" />',
  Bus: '<path d="M8 6v6" /><path d="M15 6v6" /><path d="M2 12h19.6" /><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3" /><circle cx="7" cy="18" r="2" /><path d="M9 18h5" /><circle cx="16" cy="18" r="2" />',
  Atom: '<circle cx="12" cy="12" r="1" /><path d="M20.2 20.2c2.04-2.03.02-7.36-4.5-11.9-4.54-4.52-9.87-6.54-11.9-4.5-2.04 2.03-.02 7.36 4.5 11.9 4.54 4.52 9.87 6.54 11.9 4.5Z" /><path d="M15.7 15.7c4.52-4.54 6.54-9.87 4.5-11.9-2.03-2.04-7.36-.02-11.9 4.5-4.52 4.54-6.54 9.87-4.5 11.9 2.03 2.04 7.36.02 11.9-4.5Z" />',
  Fan: '<path d="M10.827 16.379a6.082 6.082 0 0 1-8.618-7.002l5.412 1.45a6.082 6.082 0 0 1 7.002-8.618l-1.45 5.412a6.082 6.082 0 0 1 8.618 7.002l-5.412-1.45a6.082 6.082 0 0 1-7.002 8.618l1.45-5.412Z" /><path d="M12 12v.01" />',
  ChartNoAxesCombined: '<path d="M12 16v5" /><path d="M16 14v7" /><path d="M20 10v11" /><path d="m22 3-8.646 8.646a.5.5 0 0 1-.708 0L9.354 8.354a.5.5 0 0 0-.707 0L2 15" /><path d="M4 18v3" /><path d="M8 14v7" />',
  LayersPlus: '<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 .83.18 2 2 0 0 0 .83-.18l8.58-3.9a1 1 0 0 0 0-1.831z" /><path d="M16 17h6" /><path d="M19 14v6" /><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 .825.178" /><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l2.116-.962" />',
  TrendingUp: '<path d="M16 7h6v6" /><path d="m22 7-8.5 8.5-5-5L2 17" />',
  TrendingUpDown: '<path d="M14.828 14.828 21 21" /><path d="M21 16v5h-5" /><path d="m21 3-9 9-4-4-6 6" /><path d="M21 8V3h-5" />',
  Gauge: '<path d="m12 14 4-4" /><path d="M3.34 19a10 10 0 1 1 17.32 0" />',
  ShieldBan: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" /><path d="m4.243 5.21 14.39 12.472" />',
  HandHelping: '<path d="M11 12h2a2 2 0 1 0 0-4h-3c-.6 0-1.1.2-1.4.6L3 14" /><path d="m7 18 1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a2 2 0 0 0-2.75-2.91l-4.2 3.9" /><path d="m2 13 6 6" />',
  CircleCheckBig: '<path d="M21.801 10A10 10 0 1 1 17 3.335" /><path d="m9 11 3 3L22 4" />',
  GitPullRequestDraft: '<circle cx="18" cy="18" r="3" /><circle cx="6" cy="6" r="3" /><path d="M18 6V5" /><path d="M18 11v-1" /><line x1="6" x2="6" y1="9" y2="21" />',
  HandCoins: '<path d="M11 15h2a2 2 0 1 0 0-4h-3c-.6 0-1.1.2-1.4.6L3 17" /><path d="m7 21 1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a2 2 0 0 0-2.75-2.91l-4.2 3.9" /><path d="m2 16 6 6" /><circle cx="16" cy="9" r="2.9" /><circle cx="6" cy="5" r="3" />',
  GitCompareArrows: '<circle cx="5" cy="6" r="3" /><path d="M12 6h5a2 2 0 0 1 2 2v7" /><path d="m15 9-3-3 3-3" /><circle cx="19" cy="18" r="3" /><path d="M12 18H7a2 2 0 0 1-2-2V9" /><path d="m9 15 3 3-3 3" />',
  GitCompare: '<circle cx="18" cy="18" r="3" /><circle cx="6" cy="6" r="3" /><path d="M13 6h3a2 2 0 0 1 2 2v7" /><path d="M11 18H8a2 2 0 0 1-2-2V9" />',
  GitPullRequestArrow: '<circle cx="5" cy="6" r="3" /><path d="M5 9v12" /><circle cx="19" cy="18" r="3" /><path d="m15 9-3-3 3-3" /><path d="M12 6h5a2 2 0 0 1 2 2v7" />',
  PlaneTakeoff: '<path d="M2 22h20" /><path d="M6.36 17.4 4 17l-2-4 1.1-.55a2 2 0 0 1 1.8 0l.17.1a2 2 0 0 0 1.8 0L8 12 5 6l.9-.45a2 2 0 0 1 2.09.2l4.02 3a2 2 0 0 0 2.1.2l4.19-2.06a2.41 2.41 0 0 1 1.73-.17L21 7a1.4 1.4 0 0 1 .87 1.99l-.38.76c-.23.46-.6.84-1.07 1.08L7.58 17.2a2 2 0 0 1-1.22.18Z" />',
  Waypoints: '<path d="m10.586 5.414-5.172 5.172" /><path d="m18.586 13.414-5.172 5.172" /><path d="M6 12h12" /><circle cx="12" cy="20" r="2" /><circle cx="12" cy="4" r="2" /><circle cx="20" cy="12" r="2" /><circle cx="4" cy="12" r="2" />',
  ListStart: '<path d="M3 5h6" /><path d="M3 12h13" /><path d="M3 19h13" /><path d="m16 8-3-3 3-3" /><path d="M21 19V7a2 2 0 0 0-2-2h-6" />',
  TramFront: '<rect width="16" height="16" x="4" y="3" rx="2" /><path d="M4 11h16" /><path d="M12 3v8" /><path d="m8 19-2 3" /><path d="m18 22-2-3" /><path d="M8 15h.01" /><path d="M16 15h.01" />',
  Rocket: '<path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5" /><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09" /><path d="M9 12a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.4 22.4 0 0 1-4 2z" /><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 .05 5 .05" />',
  Joystick: '<path d="M21 17a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-2Z" /><path d="M6 15v-2" /><path d="M12 15V9" /><circle cx="12" cy="6" r="3" />',
  Bomb: '<circle cx="11" cy="13" r="9" /><path d="M14.35 4.65 16.3 2.7a2.41 2.41 0 0 1 3.4 0l1.6 1.6a2.4 2.4 0 0 1 0 3.4l-1.95 1.95" /><path d="m22 2-1.5 1.5" />',
  MoveDiagonal: '<path d="M11 19H5v-6" /><path d="M13 5h6v6" /><path d="M19 5 5 19" />',
  Diff: '<path d="M12 3v14" /><path d="M5 10h14" /><path d="M5 21h14" />',
  Bolt: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /><circle cx="12" cy="12" r="4" />',
  Zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />',
  Trash2: '<path d="M10 11v6" /><path d="M14 11v6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path d="M3 6h18" /><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />',
  Radiation: '<path d="M12 12h.01" /><path d="M14 15.4641a4 4 0 0 1-4 0L7.52786 19.74597 A 1 1 0 0 0 7.99303 21.16211 10 10 0 0 0 16.00697 21.16211 1 1 0 0 0 16.47214 19.74597z" /><path d="M16 12a4 4 0 0 0-2-3.464l2.472-4.282a1 1 0 0 1 1.46-.305 10 10 0 0 1 4.006 6.94A1 1 0 0 1 21 12z" /><path d="M8 12a4 4 0 0 1 2-3.464L7.528 4.254a1 1 0 0 0-1.46-.305 10 10 0 0 0-4.006 6.94A1 1 0 0 0 3 12z" />',
  DraftTicket: '<path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2.5a2.5 2.5 0 0 0 0 5V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2.5a2.5 2.5 0 0 0 0-5z" /><path d="M8 8v8" /><path d="M12 10h5" /><path d="M12 14h4" />',
  DraftMedal: '<path d="M8 2h8l-2 6h-4z" /><path d="M10 8 7 13" /><path d="m14 8 3 5" /><circle cx="12" cy="16" r="5" /><path d="M12 13v6" /><path d="M9.5 16h5" />',
});

// Rookie RK header icon:
// use the requested Tabler laurel-wreath rank glyph across both rookie
// subviews while keeping DataHub's helper-owned outer <svg> wrapper intact.
const ROOKIE_RK_HEADER_ICON_MARKUP = [
  '<path d="M6.436 8a8.6 8.6 0 0 0 -.436 2.727c0 4.017 2.686 7.273 6 7.273s6 -3.256 6 -7.273a8.6 8.6 0 0 0 -.436 -2.727" />',
  '<path d="M14.5 21s-.682 -3 -2.5 -3s-2.5 3 -2.5 3" />',
  '<path d="M18.52 5.23c.292 1.666 -1.02 2.77 -1.02 2.77s-1.603 -.563 -1.895 -2.23c-.292 -1.666 1.02 -2.77 1.02 -2.77s1.603 .563 1.895 2.23" />',
  '<path d="M21.094 12.14c-1.281 1.266 -3.016 .76 -3.016 .76s-.454 -1.772 .828 -3.04c1.28 -1.266 3.016 -.76 3.016 -.76s.454 1.772 -.828 3.04" />',
  '<path d="M17.734 18.826c-1.5 -.575 -1.734 -2.19 -1.734 -2.19s1.267 -1.038 2.767 -.462c1.5 .575 1.733 2.19 1.733 2.19s-1.267 1.038 -2.767 .462" />',
  '<path d="M6.267 18.826c1.5 -.575 1.733 -2.19 1.733 -2.19s-1.267 -1.038 -2.767 -.462c-1.5 .575 -1.733 2.19 -1.733 2.19s1.267 1.038 2.767 .462" />',
  '<path d="M2.906 12.14c1.281 1.266 3.016 .76 3.016 .76s.454 -1.772 -.828 -3.04c-1.281 -1.265 -3.016 -.76 -3.016 -.76s-.454 1.772 .828 3.04" />',
  '<path d="M5.48 5.23c-.292 1.666 1.02 2.77 1.02 2.77s1.603 -.563 1.895 -2.23c.292 -1.666 -1.02 -2.77 -1.02 -2.77s-1.603 .563 -1.895 2.23" />',
  '<path d="M11 9l1 -1v6" />',
].join("");

const DATAHUB_MATERIAL_SYMBOL_VIEW_BOX = "0 -960 960 960";

// DataHub filled Material column header icons:
// these requested 960-viewBox paths are used anywhere the matching stat column
// appears inside DataHub, while CSS keeps the fill treatment scoped to this page.
const TIER_HEADER_ICON_MARKUP = '<path d="M75-155q-35-35-35-85t35-85q35-35 85-35 9 0 17.5 1.5T194-355l162-223q-17-21-26.5-47t-9.5-55q0-66 47-113t113-47q66 0 113 47t47 113q0 29-10 55t-27 47l163 223q8-2 16.5-3.5T800-360q50 0 85 35t35 85q0 50-35 85t-85 35q-50 0-85-35t-35-85q0-19 5.5-36.5T701-308L539-531q-5 2-9.5 3t-9.5 3v172q35 12 57.5 43t22.5 70q0 50-35 85t-85 35q-50 0-85-35t-35-85q0-39 22.5-69.5T440-353v-172q-5-2-9.5-3t-9.5-3L259-308q10 14 15.5 31.5T280-240q0 50-35 85t-85 35q-50 0-85-35Z" />';
const GAMES_HEADER_ICON_MARKUP = '<path d="M200-80q-33 0-56.5-23.5T120-160v-560q0-33 23.5-56.5T200-800h40v-40q0-17 11.5-28.5T280-880q17 0 28.5 11.5T320-840v40h320v-40q0-17 11.5-28.5T680-880q17 0 28.5 11.5T720-840v40h40q33 0 56.5 23.5T840-720v560q0 33-23.5 56.5T760-80H200Zm0-80h560v-400H200v400Zm280-240q-17 0-28.5-11.5T440-440q0-17 11.5-28.5T480-480q17 0 28.5 11.5T520-440q0 17-11.5 28.5T480-400Zm-188.5-11.5Q280-423 280-440t11.5-28.5Q303-480 320-480t28.5 11.5Q360-457 360-440t-11.5 28.5Q337-400 320-400t-28.5-11.5ZM640-400q-17 0-28.5-11.5T600-440q0-17 11.5-28.5T640-480q17 0 28.5 11.5T680-440q0 17-11.5 28.5T640-400ZM480-240q-17 0-28.5-11.5T440-280q0-17 11.5-28.5T480-320q17 0 28.5 11.5T520-280q0 17-11.5 28.5T480-240Zm-188.5-11.5Q280-263 280-280t11.5-28.5Q303-320 320-320t28.5 11.5Q360-297 360-280t-11.5 28.5Q337-240 320-240t-28.5-11.5ZM640-240q-17 0-28.5-11.5T600-280q0-17 11.5-28.5T640-320q17 0 28.5 11.5T680-280q0 17-11.5 28.5T640-240Z" />';
const OPP_HEADER_ICON_MARKUP = '<path d="M240-100q-58 0-99-41t-41-99q0-58 41-99t99-41q58 0 99 41t41 99q0 22-6.5 42.5T354-159v-27q30 13 62 19.5t64 6.5q123 0 212.5-80T797-439q2-17 14-29t29-12q17 0 28.5 12t9.5 29q-16 152-129 255.5T480-80q-45 0-88-9.5T309-118q-16 9-33.5 13.5T240-100Zm240-240q-58 0-99-41t-41-99q0-58 41-99t99-41q58 0 99 41t41 99q0 58-41 99t-99 41Zm0-460q-123 0-212.5 80T163-521q-2 17-14 29t-29 12q-17 0-28.5-12T82-521q16-152 129-255.5T480-880q45 0 88 9.5t83 28.5q16-9 33.5-13.5T720-860q58 0 99 41t41 99q0 58-41 99t-99 41q-58 0-99-41t-41-99q0-22 6.5-42.5T606-801v27q-30-13-62-19.5t-64-6.5Z" />';
const IMP_OPP_HEADER_ICON_MARKUP = '<path d="m421-340 31 30q12 12 28 12t28-12l31-30h41q17 0 28.5-11.5T620-380v-41l30-31q12-12 12-28t-12-28l-30-31v-41q0-17-11.5-28.5T580-620h-41l-38-37q-9-9-21-9t-21 9l-38 37h-41q-17 0-28.5 11.5T340-580v41l-30 31q-12 12-12 28t12 28l30 31v41q0 17 11.5 28.5T380-340h41Zm-75 180H240q-33 0-56.5-23.5T160-240v-106l-77-78q-11-12-17-26.5T60-480q0-15 6-29.5T83-536l77-78v-106q0-33 23.5-56.5T240-800h106l78-77q12-11 26.5-17t29.5-6q15 0 29.5 6t26.5 17l78 77h106q33 0 56.5 23.5T800-720v106l77 78q11 12 17 26.5t6 29.5q0 15-6 29.5T877-424l-77 78v106q0 33-23.5 56.5T720-160H614l-78 77q-12 11-26.5 17T480-60q-15 0-29.5-6T424-83l-78-77Zm34-80 100 100 100-100h140v-140l100-100-100-100v-140H580L480-820 380-720H240v140L140-480l100 100v140h140Zm100-240Z" />';
const TTD_HEADER_ICON_MARKUP = '<path d="m200-531-100-57q-9-5-14.5-14.5T80-623v-114q0-11 5.5-20.5T100-772l100-57q9-5 20-5t20 5l100 57q9 5 14.5 14.5T360-737v114q0 11-5.5 20.5T340-588l-100 57q-9 5-20 5t-20-5Zm460 91v-142l100 59q19 11 29.5 29t10.5 40v188q0 22-10.5 40T760-197l-160 93q-19 11-40 11t-40-11l-160-93q-19-11-29.5-29T320-266v-188q0-22 10.5-40t29.5-29l100-59v142q0 42 29 71t71 29q42 0 71-29t29-71Zm-60-200v200q0 17-11.5 28.5T560-400q-17 0-28.5-11.5T520-440v-400q0-17 11.5-28.5T560-880h245q24 0 36 21t-2 41l-24 36q-7 10-7 22t7 22l24 36q14 20 2 41t-36 21H600Z" />';
const FORTY_DASH_HEADER_ICON_MARKUP = '<path d="M574.5-774.5Q560-789 560-810t14.5-35.5Q589-860 610-860t35.5 14.5Q660-831 660-810t-14.5 35.5Q631-760 610-760t-35.5-14.5Zm0 660Q560-129 560-150t14.5-35.5Q589-200 610-200t35.5 14.5Q660-171 660-150t-14.5 35.5Q631-100 610-100t-35.5-14.5Zm160-520Q720-649 720-670t14.5-35.5Q749-720 770-720t35.5 14.5Q820-691 820-670t-14.5 35.5Q791-620 770-620t-35.5-14.5Zm0 380Q720-269 720-290t14.5-35.5Q749-340 770-340t35.5 14.5Q820-311 820-290t-14.5 35.5Q791-240 770-240t-35.5-14.5Zm60-190Q780-459 780-480t14.5-35.5Q809-530 830-530t35.5 14.5Q880-501 880-480t-14.5 35.5Q851-430 830-430t-35.5-14.5ZM184.5-750Q289-863 441-878q16-2 27.5 9.5T480-840q0 16-10.5 28T443-798q-121 14-202 104t-81 214q0 125 81 214.5T443-162q16 2 26.5 14t10.5 28q0 17-11.5 28.5T441-82Q288-97 184-210T80-480q0-157 104.5-270Zm239 326.5Q400-447 400-480q0-5 .5-10.5T403-501l-55-55q-11-11-11-28t11-28q11-11 28-11t28 11l55 55q4-1 21-3 33 0 56.5 23.5T560-480q0 33-23.5 56.5T480-400q-33 0-56.5-23.5Z" />';
const AGE_HEADER_ICON_MARKUP = '<path d="M200-80q-33 0-56.5-23.5T120-160v-560q0-33 23.5-56.5T200-800h40v-40q0-17 11.5-28.5T280-880q17 0 28.5 11.5T320-840v40h320v-40q0-17 11.5-28.5T680-880q17 0 28.5 11.5T720-840v40h40q33 0 56.5 23.5T840-720v187q0 17-11.5 28.5T800-493q-17 0-28.5-11.5T760-533v-27H200v400h232q17 0 28.5 11.5T472-120q0 17-11.5 28.5T432-80H200Zm378.5-18.5Q520-157 520-240t58.5-141.5Q637-440 720-440t141.5 58.5Q920-323 920-240T861.5-98.5Q803-40 720-40T578.5-98.5ZM740-248v-92q0-8-6-14t-14-6q-8 0-14 6t-6 14v91q0 8 3 15.5t9 13.5l61 61q6 6 14 6t14-6q6-6 6-14t-6-14l-61-61Z" />';
const FPTS_HEADER_ICON_MARKUP = '<path d="M436.41-436.41v114.74q0 18.52 12.58 31.05 12.58 12.53 31.01 12.53t31.01-12.53q12.58-12.53 12.58-31.05v-114.74h114.74q18.52 0 31.05-12.58 12.53-12.58 12.53-31.01t-12.53-31.01q-12.53-12.58-31.05-12.58H523.59v-114.74q0-18.52-12.58-31.05-12.58-12.53-31.01-12.53t-31.01 12.53q-12.58 12.53-12.58 31.05v114.74H321.67q-18.52 0-31.05 12.58-12.53 12.58-12.53 31.01t12.53 31.01q12.53 12.58 31.05 12.58h114.74ZM480-71.87q-84.65 0-159.1-32.1-74.44-32.1-129.64-87.29-55.19-55.2-87.29-129.65-32.1-74.46-32.1-159.11 0-84.65 32.1-159.09 32.1-74.43 87.29-129.63 55.2-55.19 129.65-87.29 74.46-32.1 159.11-32.1 84.65 0 159.09 32.1 74.43 32.1 129.63 87.29 55.19 55.2 87.29 129.64 32.1 74.45 32.1 159.1v317.13q0 37.78-26.61 64.39t-64.39 26.61H480Zm0-91q132.57 0 224.85-92.28T797.13-480q0-132.57-92.28-224.85T480-797.13q-132.57 0-224.85 92.28T162.87-480q0 132.57 92.28 224.85T480-162.87ZM480-480Z" />';
const PLAYER_HEADER_ICON_MARKUP = '<path d="M367-527q-47-47-47-113t47-113q47-47 113-47t113 47q47 47 47 113t-47 113q-47 47-113 47t-113-47ZM160-240v-32q0-34 17.5-62.5T224-378q62-31 126-46.5T480-440q66 0 130 15.5T736-378q29 15 46.5 43.5T800-272v32q0 33-23.5 56.5T720-160H240q-33 0-56.5-23.5T160-240Z" />';
const POSITION_HEADER_ICON_MARKUP = '<path d="M856-390 570-104q-12 12-27 18t-30 6q-15 0-30-6t-27-18L103-457q-11-11-17-25.5T80-513v-287q0-33 23.5-56.5T160-880h287q16 0 31 6.5t26 17.5l352 353q12 12 17.5 27t5.5 30q0 15-5.5 29.5T856-390ZM260-640q25 0 42.5-17.5T320-700q0-25-17.5-42.5T260-760q-25 0-42.5 17.5T200-700q0 25 17.5 42.5T260-640Z" />';
const GRD_HEADER_ICON_MARKUP = '<path d="M21,8c-1.45,0-2.26,1.44-1.93,2.51l-3.55,3.56c-0.3-0.09-0.74-0.09-1.04,0l-2.55-2.55C12.27,10.45,11.46,9,10,9 c-1.45,0-2.27,1.44-1.93,2.52l-4.56,4.55C2.44,15.74,1,16.55,1,18c0,1.1,0.9,2,2,2c1.45,0,2.26-1.44,1.93-2.51l4.55-4.56 c0.3,0.09,0.74,0.09,1.04,0l2.55,2.55C12.73,16.55,13.54,18,15,18c1.45,0,2.27-1.44,1.93-2.52l3.56-3.55 C21.56,12.26,23,11.45,23,10C23,8.9,22.1,8,21,8z"/><polygon points="15,9 15.94,6.93 18,6 15.94,5.07 15,3 14.08,5.07 12,6 14.08,6.93"/><polygon points="3.5,11 4,9 6,8.5 4,8 3.5,6 3,8 1,8.5 3,9"/>';
const FANTASY_GROUP_ICON_MARKUP = '<path d="M0 0h24v24H0z" fill="none"/><path d="M19 9l1.25-2.75L23 5l-2.75-1.25L19 1l-1.25 2.75L15 5l2.75 1.25L19 9zm-7.5.5L9 4 6.5 9.5 1 12l5.5 2.5L9 20l2.5-5.5L17 12l-5.5-2.5zM19 15l-1.25 2.75L15 19l2.75 1.25L19 23l1.25-2.75L23 19l-2.75-1.25L19 15z"/>';
const PROSPECT_RANKS_GROUP_ICON_MARKUP = '<path d="M120-120q-17 0-28.5-11.5T80-160v-400q0-17 11.5-28.5T120-600h140q17 0 28.5 11.5T300-560v400q0 17-11.5 28.5T260-120H120Zm290 0q-17 0-28.5-11.5T370-160v-640q0-17 11.5-28.5T410-840h140q17 0 28.5 11.5T590-800v640q0 17-11.5 28.5T550-120H410Zm290 0q-17 0-28.5-11.5T660-160v-320q0-17 11.5-28.5T700-520h140q17 0 28.5 11.5T880-480v320q0 17-11.5 28.5T840-120H700Z" />';
const GENERAL_GROUP_ICON_MARKUP = '<path d="M480-520q-50 0-85-35t-35-85q0-50 35-85t85-35q50 0 85 35t35 85q0 50-35 85t-85 35ZM240-356q0-21 10.5-39.5T279-425q45-26 95-40.5T480-480q56 0 106 14.5t95 40.5q18 11 28.5 29.5T720-356q0 32-22 54t-54 22H316q-32 0-54-22t-22-54Zm431-475q-15-8-21.5-23.5t.5-31.5q7-16 22-22t30 2q65 34 116 85.5T904-704q8 15 3 31t-21 23q-16 7-31.5.5T831-671q-28-51-68.5-91.5T671-831Zm-382 0q-51 28-91.5 68.5T129-671q-8 15-23.5 21.5T74-650q-16-7-21-23t3-31q35-64 86-115.5T258-905q15-8 30.5-2.5T311-886q7 16 0 31.5T289-831ZM129-289q28 51 68.5 91.5T289-129q15 8 22 23.5t0 31.5q-7 16-23 21.5T256-55q-64-34-115.5-86T55-258q-8-15-2.5-30.5T74-311q16-7 31.5 0t23.5 22Zm702 0q8-15 23.5-22t31.5 0q16 7 22 22.5t-2 30.5q-34 65-85.5 116T704-56q-15 8-31 3t-23-21q-7-16-.5-31.5T671-129q51-28 91.5-68.5T831-289Z" />';
const OVERVIEW_STATS_GROUP_ICON_MARKUP = '<path d="M521-830q0-20 15-32t34-8q115 26 196.5 108.5T872-564q4 17-7.5 30.5T833-520H602q-4 0-7-2t-5-6q-9-21-25-37.5T529-591q-4-2-6-4.5t-2-6.5v-228ZM389-91q-134-31-221-139T81-480q0-142 87-249.5T389-869q20-5 36 8.5t16 34.5v226q0 1-6 8-34 14-54 44.5T361-480q0 37 20 66.5t54 43.5q2 1 6 8v228q0 21-16 34.5T389-91Zm176 2q-17 4-30.5-7.5T521-126v-233q0-4 2-7t6-5q20-9 36-25t25-36q1-2 11-8h232q18 0 30 15t8 34q-25 115-108 196.5T565-89Z" />';

// Rookies Draft group icon:
// this uses the requested filled Material-style path for the Draft column
// group only, without changing the default 24x24 stroke group icons.
const ROOKIE_DRAFT_GROUP_ICON_MARKUP = '<path d="M162.87-554.02v311.15-474.26 163.11Zm409.8 437.37q15.68 0 26.29-10.61 10.61-10.6 10.61-26.28 0-15.68-10.61-26.29-10.61-10.6-26.29-10.6-15.67 0-26.28 10.6-10.61 10.61-10.61 26.29t10.61 26.28q10.61 10.61 26.28 10.61Zm233.79-400.48q15.68 0 26.28-10.61 10.61-10.6 10.61-26.28 0-15.68-10.61-26.29-10.6-10.6-26.28-10.6-15.68 0-26.29 10.6-10.6 10.61-10.6 26.29t10.6 26.28q10.61 10.61 26.29 10.61Zm-400-2.39q18.19 0 30.65-12.46 12.46-12.45 12.46-30.65t-12.46-30.65q-12.46-12.46-30.65-12.46H284.54q-18.19 0-30.65 12.46-12.46 12.45-12.46 30.65t12.46 30.65q12.46 12.46 30.65 12.46h121.92Zm0 165.26q18.19 0 30.65-12.46 12.46-12.45 12.46-30.65t-12.46-30.65q-12.46-12.46-30.65-12.46H284.54q-18.19 0-30.65 12.46-12.46 12.45-12.46 30.65t12.46 30.65q12.46 12.46 30.65 12.46h121.92ZM162.87-151.87q-37.78 0-64.39-26.61t-26.61-64.39v-474.26q0-37.78 26.61-64.39t64.39-26.61h679.76q19.15 0 32.33 13.17 13.17 13.18 13.17 32.33t-13.17 32.33q-13.18 13.17-32.33 13.17H162.87v474.26h165.98q19.15 0 32.32 13.17 13.18 13.18 13.18 32.33t-13.18 32.33q-13.17 13.17-32.32 13.17H162.87Zm322.65 85.53q-35.95-35.91-35.95-87.2 0-39.72 22.5-71.08t57.5-44.08v-82.69q0-19.15 13.17-32.33 13.17-13.17 32.33-13.17h188.28v-41.98q-35-12.72-57.5-44.08-22.5-31.35-22.5-71.07 0-51.3 35.95-87.2 35.96-35.91 87.16-35.91 51.19 0 87.15 35.91 35.96 35.9 35.96 87.2 0 39.72-22.5 71.07-22.5 31.36-57.5 44.08v82.7q0 19.15-13.18 32.32-13.17 13.18-32.32 13.18H615.78v41.97q35 12.72 57.5 44.08t22.5 71.08q0 51.29-35.95 87.2-35.96 35.91-87.16 35.91-51.19 0-87.15-35.91Z" />';

// Rookies RD/PK and PK# header icons:
// these two Material-style filled paths replace only the draft pick column
// headers while keeping the underlying data keys unchanged for sorting/data.
const ROOKIE_RD_PK_HEADER_ICON_MARKUP = '<path d="M480-643.59q-67.67 0-115.63 47.96-47.96 47.96-47.96 115.63 0 45.48 22.5 83.84 22.5 38.36 62.5 60.07 16.96 8.96 23.58 26.25 6.62 17.3-1.34 34.25-7.95 15.44-23.51 22.44-15.55 7-30.99-.96-64.43-31.91-102.29-92.94Q229-408.09 229-480q0-104.54 73.23-177.77T480-731q73.63 0 135.52 38.7 61.89 38.69 92.57 105.84 6.71 15.2-.14 30.39-6.86 15.2-22.3 21.92-17.43 7.72-34.87.36-17.43-7.36-26.63-24.56-21.48-40-60.07-62.62-38.6-22.62-84.08-22.62Zm0-163.82q-136.87 0-232.14 95.27-95.27 95.27-95.27 232.14 0 128.39 84.31 220.42 84.32 92.04 211.47 104.75 18.67 2.24 32.13 16.32t12.22 32.75q-1.24 18.43-13.7 30.27-12.45 11.84-30.65 10.6-80.63-5.72-150.4-40.91-69.77-35.2-121.71-91.49-51.93-56.3-81.39-129.07T65.41-480q0-86.11 32.58-161.74 32.57-75.63 88.61-131.66 56.03-56.04 131.66-88.61 75.63-32.58 161.74-32.58 162.74 0 282.71 110.35 119.96 110.35 132.4 272.85 2 17.43-10.34 29.89-12.33 12.46-30.53 13.7-18.67 1.23-33.25-11.84-14.58-13.08-16.82-31.75-15.71-123.83-106.41-209.93-90.69-86.09-217.76-86.09ZM783.67-94.5l-131.76-131-27.37 83.11q-5.71 15.91-21.87 15.53-16.15-.38-21.63-16.53l-88.61-295.83q-4.23-12.67 5.72-22.63 9.96-9.95 22.63-5.72l295.83 88.61q16.15 5.48 16.53 21.63.38 16.16-15.53 21.87l-83.11 27.37 132 131.76q17.72 17.72 17.72 40.92 0 23.19-17.72 40.91-17.72 17.72-41.41 17.72-23.7 0-41.42-17.72Z" />';
const ROOKIE_PK_NUMBER_HEADER_ICON_MARKUP = '<path d="M480-112.35 354.09-70.46q-7.72 2.24-14.68 3.48-6.95 1.24-13.91 1.24-36.54 0-63.77-25.73-27.23-25.73-27.23-65.27v-213.69L133.13-534.89q-6.96-11.2-10.31-23.25-3.36-12.06-3.36-24.49 0-12.44 3.36-24.49 3.35-12.05 10.31-23.25l132.65-214.5q12.44-20.39 32.93-31.83 20.49-11.43 44.4-11.43h273.78q23.91 0 44.4 11.43 20.49 11.44 32.93 31.83l132.65 214.5q6.96 11.2 10.31 23.25 3.36 12.05 3.36 24.49 0 12.43-3.36 24.49-3.35 12.05-10.31 23.25L725.5-370.43v213.69q0 39.54-27.23 65.27-27.23 25.73-63.86 25.73-6.87 0-13.82-1.24-6.96-1.24-14.68-3.48L480-112.35Zm0-95.48 154.5 51.09v-120.39h-309v120.39L480-207.83Zm-136.89-160.3h273.78l132.65-214.5-132.65-214.5H343.11l-132.65 214.5 132.65 214.5Zm95.85-173.59 131.67-132.67q11.96-12.96 29.77-12.58 17.82.38 30.77 12.34 13.2 12.96 13.46 30.89.26 17.94-12.7 30.89L470.78-451.7q-13.67 13.68-31.94 13.56-18.27-.12-31.95-13.56l-78.78-79.02q-12.96-12.89-12.96-30.62t12.96-30.68q12.96-12.96 30.53-12.84 17.58.12 30.53 12.84l49.79 50.3ZM480-277.13H325.5h309H480Z" />';

// Rookies HT and WT header icons:
// these Material-style filled paths replace only the Info-group height/weight
// column headers while preserving the existing HT/WT data and labels.
const ROOKIE_HT_HEADER_ICON_MARKUP = '<path d="M320.89-103.97q-74.43-32.1-129.63-87.29-55.19-55.2-87.29-129.63-32.1-74.44-32.1-159.11 0-84.67 32.1-159.11 32.1-74.43 87.29-129.63 55.2-55.19 129.63-87.29 74.44-32.1 159.11-32.1 84.67 0 159.11 32.1 74.43 32.1 129.63 87.29 55.19 55.2 87.29 129.63 32.1 74.44 32.1 159.11 0 84.67-32.1 159.11-32.1 74.43-87.29 129.63-55.2 55.19-129.63 87.29-74.44 32.1-159.11 32.1-84.67 0-159.11-32.1Zm116-274.96-32.41-32.42q-11.96-11.95-30.03-11.83-18.08.11-30.04 12.07-11.95 11.96-11.95 29.91 0 17.96 11.95 29.92l103.52 103.76q13.68 13.67 32.07 13.67t32.07-13.67l103.28-103.52Q627.3-363 627.42-381.2q.12-18.19-12.07-30.15-11.96-11.95-30.15-11.83-18.2.11-30.16 12.07l-32.17 32.18v-202.14l32.17 32.18q11.96 11.96 30.16 11.96 18.19 0 30.15-11.96 11.95-11.96 11.95-30.15 0-18.2-11.95-30.16L512.07-712.48q-13.68-13.67-32.07-13.67t-32.07 13.67L344.41-608.96q-11.95 11.96-11.95 30.04 0 18.07 11.95 30.03 11.96 12.19 30.16 12.07 18.19-.11 30.15-12.07l32.17-32.18v202.14Z" />';
const ROOKIE_WT_HEADER_ICON_MARKUP = '<path d="M117.37-111.87q-19.15 0-32.33-13.17-13.17-13.18-13.17-32.33t13.17-32.33q13.18-13.17 32.33-13.17H434.5V-645.8q-25.04-9.48-43.33-27.88-18.28-18.41-27.76-43.45H245.74L351.67-468.7q5.72 12.44 6.84 25.61 1.12 13.18-1.12 26.61-9 47.2-51.65 73.27-42.65 26.08-88.37 26.08-45.72 0-88.37-26.08-42.65-26.07-51.65-73.27-2.24-13.43-1.12-26.61 1.12-13.17 6.84-25.61l106.17-248.43h-31.87q-19.15 0-32.33-13.17-13.17-13.18-13.17-32.33t13.17-32.33q13.18-13.17 32.33-13.17h206.04q13.2-35.48 44.92-57.74 31.71-22.26 71.67-22.26t71.67 22.26q31.72 22.26 44.92 57.74h206.04q19.15 0 32.33 13.17 13.17 13.18 13.17 32.33t-13.17 32.33q-13.18 13.17-32.33 13.17h-31.87L876.93-468.7q5.72 12.44 6.84 25.61 1.12 13.18-1.12 26.61-9 47.2-51.65 73.27-42.65 26.08-88.37 26.08-45.72 0-88.37-26.08-42.65-26.07-51.65-73.27-2.24-13.43-1.12-26.61 1.12-13.17 6.84-25.61l105.93-248.43H596.59q-9.48 25.04-27.76 43.45-18.29 18.4-43.33 27.88v442.93h317.13q19.15 0 32.33 13.17 13.17 13.18 13.17 32.33t-13.17 32.33q-13.18 13.17-32.33 13.17H117.37Zm553.85-334.35h142.82l-71.41-165.63-71.41 165.63Zm-525.02 0h142.82l-71.65-165.63-71.17 165.63ZM480-724.3q16.28 0 27.18-11.15 10.91-11.14 10.91-27.18 0-16.28-10.91-27.19-10.9-10.9-27.18-10.9-16.04 0-27.07 10.9-11.02 10.91-11.02 27.19 0 16.04 11.02 27.18Q463.96-724.3 480-724.3Z" />';

// DataHub shared filled header icons:
// TM keeps the team glyph, while every DataHub CFB column gets the requested
// graduation-cap glyph through the normal column-icon map.
const TEAM_HEADER_ICON_MARKUP = '<path d="M115.22-723.96v-92.65q0-12.43 10.81-19.27 10.82-6.84 22.25-1.12l91.89 46.33q12.44 5.95 12.44 20.39 0 14.43-12.44 20.39l-91.89 46.32q-11.43 5.72-22.25-1.11-10.81-6.84-10.81-19.28Zm607.41 0v-92.65q0-12.43 10.82-19.27 10.81-6.84 22.25-1.12l91.89 46.33q12.43 5.95 12.43 20.39 0 14.43-12.43 20.39l-91.89 46.32q-11.44 5.72-22.25-1.11-10.82-6.84-10.82-19.28Zm-286.7-41.43v-92.65q0-12.44 10.82-19.28 10.82-6.83 22.25-1.12l91.89 46.33q12.44 5.96 12.44 20.39 0 14.44-12.44 20.39L469-745q-11.43 5.72-22.25-1.12t-10.82-19.27ZM331.22-78.2Q222.7-88 146.8-118.05q-75.89-30.06-75.89-76.45V-560q0-27.15 32.46-50.45 32.46-23.29 87.89-40.87 55.44-17.57 129.99-27.67 74.55-10.1 158.75-10.1t158.75 10.1q74.55 10.1 129.99 27.67 55.43 17.58 87.89 40.87 32.46 23.3 32.46 50.45v365.5q0 47.15-76.39 76.85-76.4 29.69-185.16 39.98-10.19 1-17.91-6.22-7.72-7.22-7.72-17.41v-54.87q0-50.96-35.48-86.44-35.47-35.48-86.43-35.48-50.96 0-86.43 35.48-35.48 35.48-35.48 86.44v53.63q0 10.95-7.96 18.15-7.96 7.19-18.91 6.19ZM480-523.59q93.41 0 160.92-10.78 67.51-10.78 108.56-24.83-8.13-6.43-80.78-22.66-72.66-16.23-188.7-16.23-116.04 0-188.81 16.23-72.78 16.23-80.67 22.66 41.05 14.05 108.56 24.83 67.51 10.78 160.92 10.78Z" />';
const CFB_HEADER_ICON_MARKUP = '<path d="M840-320v-236L518-381q-18 10-38 10t-38-10L104-565q-11-6-15.5-15T84-600q0-11 4.5-20t15.5-15l338-184q9-5 18.5-7.5T480-829q10 0 19.5 2.5T518-819l381 208q10 5 15.5 14.5T920-576v256q0 17-11.5 28.5T880-280q-17 0-28.5-11.5T840-320ZM442-141 242-249q-20-11-31-30t-11-41v-152l242 131q18 10 38 10t38-10l242-131v152q0 22-11 41t-31 30L518-141q-9 5-18.5 7.5T480-131q-10 0-19.5-2.5T442-141Z" />';
const MTF_A_HEADER_ICON_MARKUP = '<path d="m720.24-175.11-32.17 32.18q-12.68 12.67-31.33 12.67t-32.33-13.67q-12.67-12.68-12.79-31.83-.12-19.15 12.55-31.83l31.42-32.17-31.18-31.17q-12.67-12.68-12.67-31.33t12.67-32.33q13.44-13.67 32.21-13.79 18.77-.12 32.45 13.55l31.17 31.18 31.17-31.94q12.68-13.67 31.45-13.67t32.44 13.67q13.68 13.68 13.56 32.45-.12 18.77-13.79 32.44l-30.94 30.94 31.94 31.93q13.67 13.68 13.17 31.95t-14.17 31.95q-13.68 12.67-31.95 13.05-18.27.38-31.71-13.05l-31.17-31.18ZM263.6-211.14q10.66-10.66 10.66-26.23 0-15.56-10.66-26.23-10.67-10.66-26.23-10.66-15.57 0-26.23 10.66-10.66 10.67-10.66 26.23 0 15.57 10.66 26.23t26.23 10.66q15.56 0 26.23-10.66Zm-26.23 99.27q-52.39 0-88.95-36.55-36.55-36.56-36.55-88.95t36.55-88.95q36.56-36.55 88.95-36.55 36.76 0 67.62 19.78 30.86 19.79 46.29 53.59 36.61-10.28 59.92-40.13 23.3-29.85 23.3-67.98v-164.78q0-84.44 59.34-143.77 59.33-59.34 143.77-59.34h35.24l-26.63-26.63q-13.2-13.2-12.58-31.49.62-18.29 14.53-32.21 13.68-13.67 32.45-13.67 18.77 0 32.45 13.67l103 103.76q13.67 13.68 13.67 32.07t-13.67 32.07l-104 103.76q-12.68 12.67-31.57 12.93-18.89.26-33.28-13.89-13.2-12.44-13.2-30.99 0-18.55 12.44-31.75l26.63-26.63h-35.48q-46.65 0-79.38 32.73t-32.73 79.38v164.78q0 74.2-47.96 130.29-47.95 56.1-121.15 69.58-12.72 38.44-45.53 62.15-32.82 23.72-73.49 23.72Zm2.15-543.72-32.17 32.18q-12.68 12.67-31.33 12.67t-32.32-13.67q-12.68-12.68-12.8-31.83-.12-19.15 12.56-31.83l31.41-32.17-31.17-31.17q-12.68-12.68-12.68-31.33t12.68-32.33q13.43-13.67 32.2-13.79 18.77-.12 32.45 13.56l31.17 31.17 31.18-31.94q12.67-13.67 31.44-13.67 18.77 0 32.45 13.67 13.67 13.68 13.55 32.45-.12 18.77-13.79 32.45l-30.94 30.93 31.94 31.94q13.67 13.67 13.17 31.94-.5 18.27-14.17 31.95-13.68 12.67-31.95 13.05-18.27.38-31.7-13.05l-31.18-31.18Z" />';
const YCO_A_HEADER_ICON_MARKUP = '<path d="M520.32-118.46q-4.1-6.21-2.86-15.17l36.56-260.63H404.93q-28.34 0-40.78-24.87-12.43-24.87 3.72-47.74l274.37-375.65q5.72-6.96 13.05-8.58 7.34-1.62 14.06.86 6.72 2.48 10.81 8.7 4.1 6.21 2.86 15.17L646.46-565.5H795.3q28.35 0 40.91 24.87 12.55 24.87-3.6 47.74L558.24-117.48q-5.72 6.96-13.06 8.58-7.33 1.62-14.05-.86-6.72-2.48-10.81-8.7Zm-362.95-104.8q-19.15 0-32.33-13.17-13.17-13.18-13.17-32.33t13.17-32.33q13.18-13.17 32.33-13.17H409.8q22.87 0 34.07 14.17 11.2 14.18 11.2 31.33 0 16.91-11.32 31.21-11.32 14.29-34.19 14.29H157.37Zm-40-211q-19.15 0-32.33-13.17-13.17-13.18-13.17-32.33t13.17-32.33q13.18-13.17 32.33-13.17h106.89q22.87 0 34.19 14.17 11.31 14.18 11.31 31.33 0 16.91-11.31 31.21-11.32 14.29-34.19 14.29H117.37Zm80-211q-19.15 0-32.33-13.17-13.17-13.18-13.17-32.33t13.17-32.33q13.18-13.17 32.33-13.17h180.26q22.87 0 34.19 14.17 11.31 14.18 11.31 31.33 0 16.91-11.31 31.21-11.32 14.29-34.19 14.29H197.37Z" />';
const YCO_HEADER_ICON_MARKUP = '<path d="M202.87-202.87h70.2v-554.26h-70.2v554.26Zm-91 7.41v-569.32q0-34.68 24.58-59.01 24.57-24.34 59.01-24.34h85.26q34.67 0 59.01 24.34 24.34 24.33 24.34 59.01v569.32q0 34.44-24.34 59.01-24.34 24.58-59.01 24.58h-85.26q-34.44 0-59.01-24.58-24.58-24.57-24.58-59.01ZM681.5-434.5H480q-19.15 0-32.33-13.17Q434.5-460.85 434.5-480t13.17-32.33Q460.85-525.5 480-525.5h201.5l-27.39-27.39q-12.44-12.44-12.44-30.73t13.92-32.21q12.67-12.91 31.82-12.91 19.16 0 32.07 12.91l103.76 103.76q13.67 13.68 13.67 32.07t-13.67 32.07l-104 104q-12.67 12.67-31.57 12.93-18.89.26-32.8-13.89-12.44-12.44-12.44-31.11t12.44-31.11l26.63-27.39ZM447.67-770.3q-13.17-13.18-13.17-32.33t13.17-32.33q13.18-13.17 32.33-13.17t32.33 13.17q13.17 13.18 13.17 32.33t-13.17 32.33q-13.18 13.17-32.33 13.17t-32.33-13.17Zm161.44 0q-13.18-13.18-13.18-32.33t13.18-32.33q13.17-13.17 32.32-13.17 19.16 0 32.33 13.17 13.17 13.18 13.17 32.33t-13.17 32.33q-13.17 13.17-32.33 13.17-19.15 0-32.32-13.17Zm161.19 0q-13.17-13.18-13.17-32.33t13.17-32.33q13.18-13.17 32.33-13.17t32.33 13.17q13.17 13.18 13.17 32.33t-13.17 32.33q-13.18 13.17-32.33 13.17T770.3-770.3ZM447.67-125.04q-13.17-13.18-13.17-32.33t13.17-32.33q13.18-13.17 32.33-13.17t32.33 13.17q13.17 13.18 13.17 32.33t-13.17 32.33q-13.18 13.17-32.33 13.17t-32.33-13.17Zm161.44 0q-13.18-13.18-13.18-32.33t13.18-32.33q13.17-13.17 32.32-13.17 19.16 0 32.33 13.17 13.17 13.18 13.17 32.33t-13.17 32.33q-13.17 13.17-32.33 13.17-19.15 0-32.32-13.17Zm161.19 0q-13.17-13.18-13.17-32.33t13.17-32.33q13.18-13.17 32.33-13.17t32.33 13.17q13.17 13.18 13.17 32.33t-13.17 32.33q-13.18 13.17-32.33 13.17t-32.33-13.17Zm-567.43-77.83h70.2-70.2Z" />';
const MTF_HEADER_ICON_MARKUP = '<path d="M323.59-274.5q-19.16 0-32.33-13.17-13.17-13.18-13.17-32.33t13.17-32.33q13.17-13.17 32.33-13.17h146.84q-11.84-14.85-19.15-32.1-7.3-17.25-11.58-36.9H240q-19.15 0-32.33-13.17Q194.5-460.85 194.5-480t13.17-32.33Q220.85-525.5 240-525.5h199.7q4.28-19.65 11.58-36.9 7.31-17.25 19.15-32.1H320q-19.15 0-32.33-13.17Q274.5-620.85 274.5-640t13.17-32.33Q300.85-685.5 320-685.5h320q85.39 0 145.45 60.05Q845.5-565.39 845.5-480q0 85.15-60.05 145.33Q725.39-274.5 640-274.5H323.59Zm316.41-91q47.85 0 81.17-33.45Q754.5-432.39 754.5-480q0-47.85-33.33-81.17Q687.85-594.5 640-594.5q-47.61 0-81.05 33.33Q525.5-527.85 525.5-480q0 47.61 33.45 81.05Q592.39-365.5 640-365.5Zm-480 91q-19.15 0-32.33-13.17Q114.5-300.85 114.5-320t13.17-32.33Q140.85-365.5 160-365.5h32.59q19.15 0 32.32 13.17 13.18 13.18 13.18 32.33t-13.18 32.33q-13.17 13.17-32.32 13.17H160ZM640-480Z" />';

// DataHub passing/receiving production header icons:
// these filled Material paths target the named stat columns while later
// class assignment keeps each column independently adjustable in CSS.
const REC_HEADER_ICON_MARKUP = '<path d="m575-87-255-72v-361h64q7 0 14 1.5t14 3.5l277 103q14 5 22.5 18t8.5 27q0 21-14.5 34T672-320H567q-5 0-7.5-.5T553-323l-45-17q-8-3-16 1t-10 11q-2 8 1 15t11 10l59 21q2 1 6 1.5t7 .5h274q32 0 56 23t24 57L625-89q-10 4-24.5 4.5T575-87ZM80-160v-280q0-33 23.5-56.5T160-520q33 0 56.5 23.5T240-440v280q0 33-23.5 56.5T160-80q-33 0-56.5-23.5T80-160Zm477-471 199-198q11-11 27.5-11.5T812-829q11 11 11 28t-11 28L585-546q-12 12-28 12t-28-12L415-660q-12-12-11.5-28t12.5-28q12-11 28-11.5t28 11.5l85 85Z" />';
const CMP_HEADER_ICON_MARKUP = '<path d="m424-408-86-86q-11-11-28-11t-28 11q-11 11-11 28t11 28l114 114q12 12 28 12t28-12l226-226q11-11 11-28t-11-28q-11-11-28-11t-28 11L424-408Zm56 328q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z" />';
const PAYDS_HEADER_ICON_MARKUP = '<path d="M520-748q-57 51-88.5 119.5T400-484q0 91 43.5 170.5T565-186q14 9 19.5 24.5T582-131q-8 15-23 20.5t-29-2.5q-98-59-154-157.5T320-484q0-91 36-172.5T458-800h-98q-17 0-28.5-11.5T320-840q0-17 11.5-28.5T360-880h200q17 0 28.5 11.5T600-840v200q0 17-11.5 28.5T560-600q-17 0-28.5-11.5T520-640v-108Z" />';
const DROP_PERCENT_HEADER_ICON_MARKUP = '<path d="M462.97-94q-8.08-2.98-14.8-9.7L340.59-211.28q-12.92-12.92-12.92-31.57t12.68-32.32q13.67-13.68 32.44-13.68 18.78 0 32.45 13.68l29.26 29.26v-156.18q-69-15.43-114.5-71.01-45.5-55.57-45.5-129.29 0-85.39 60.05-145.45 60.06-60.05 145.45-60.05 85.39 0 145.45 60.05 60.05 60.06 60.05 145.45 0 73.72-45.5 129.29-45.5 55.58-114.5 71.01v156.18l30.26-30.02q12.91-12.68 31.45-12.8 18.53-.12 32.2 13.56 12.92 12.91 12.92 31.94t-12.92 31.95L511.83-103.7q-6.72 6.72-14.8 9.7-8.07 2.98-17.03 2.98T462.97-94Zm98.2-427.22q33.33-33.32 33.33-81.17t-33.33-81.18q-33.32-33.32-81.17-33.32t-81.17 33.32q-33.33 33.33-33.33 81.18 0 47.85 33.33 81.17 33.32 33.33 81.17 33.33t81.17-33.33ZM480-602.39Z" />';
const PRS_PERCENT_HEADER_ICON_MARKUP = '<path d="M71.87-717.13q0-37.78 26.61-64.39t64.39-26.61h634.26q37.78 0 64.39 26.61t26.61 64.39v71.63q0 19.15-13.17 32.33Q861.78-600 842.63-600t-32.33-13.17q-13.17-13.18-13.17-32.33v-71.63H162.87v71.63q0 19.15-13.17 32.33Q136.52-600 117.37-600t-32.33-13.17q-13.17-13.18-13.17-32.33v-71.63Zm91 565.26q-37.78 0-64.39-26.61t-26.61-64.39v-71.63q0-19.15 13.17-32.33Q98.22-360 117.37-360t32.33 13.17q13.17 13.18 13.17 32.33v71.63h634.26v-71.63q0-19.15 13.17-32.33Q823.48-360 842.63-360t32.33 13.17q13.17 13.18 13.17 32.33v71.63q0 37.78-26.61 64.39t-64.39 26.61H162.87ZM421-285.5q10-5.5 15-16.5l124-248 44 88q5 11 15 16.5t21 5.5h208.13q17 0 28.5-11.5t11.5-28.5q0-17-11.5-28.5t-28.5-11.5H665l-69-138q-5-11-15-15.5t-21-4.5q-11 0-21 4.5T524-658L400-410l-44-88q-5-11-15-16.5t-21-5.5H111.87q-17 0-28.5 11.5T71.87-480q0 17 11.5 28.5t28.5 11.5H295l69 138q5 11 15 16.5t21 5.5q11 0 21-5.5ZM480-480Z" />';
const RYOE_HEADER_ICON_MARKUP = '<path d="M239.98-478.07q27.43-68.86 65.61-132.26 38.17-63.39 86.08-120.02l-53.19-11q-22.63-4.48-44.26 2.24-21.63 6.72-37.79 22.87L132.59-592.39q-16.92 16.91-12.82 40.66 4.1 23.75 26.49 33.19l93.72 40.47Zm601.87-400.04q-106.72-3.33-203.06 41.72-96.33 45.04-171.81 120.52-49.44 49.43-87.01 106.75-37.58 57.32-65.77 120.75-5.96 14.67-5.6 30.09.36 15.41 11.55 26.61l124.52 124.52q11.2 11.19 26.61 11.55 15.42.36 30.09-5.83 63.2-28.44 120.63-65.9 57.44-37.45 106.87-86.89 75.48-75.48 120.52-171.69 45.05-96.22 41.72-202.94 0-9.19-4.36-18.15-4.36-8.96-11.08-15.67-6.71-6.72-15.67-11.08t-18.15-4.36Zm-277 248.32q0-32.67 22.52-55.19 22.52-22.52 55.3-22.52 32.79 0 55.31 22.52 22.52 22.52 22.52 55.19 0 32.66-22.52 55.18-22.52 22.52-55.31 22.52-32.78 0-55.3-22.52-22.52-22.52-22.52-55.18Zm-73.78 402.57 40.23 93.96q9.44 22.63 33.19 27.11t40.9-12.68l123.85-123.84q16.15-16.16 22.87-38.17 6.72-22.01 2.24-44.64l-10.24-53.19q-57.39 47.91-120.4 85.96-63.01 38.06-132.64 65.49Zm-339.35-90.3q37.39-37.39 90.26-37.77 52.87-.38 90.26 37.01 37.39 37.39 37.39 90.26 0 52.87-37.39 90.26-50.39 50.39-119.72 60.11-69.32 9.72-139.15 18.24 8.52-69.83 18.62-139.16 10.1-69.32 59.73-118.95Z" />';
const PASS_REC_TD_HEADER_ICON_MARKUP = '<path d="m438-454.63-56.33-55.57q-11.71-11.71-29.05-11.71t-29.82 12.48q-11.71 11.71-11.71 29.43t11.71 29.43l83.13 83.14q13.68 13.67 32.07 13.67t32.07-13.67L637.2-534.57q12.47-12.47 12.09-29.43-.38-16.96-12.09-29.43-12.48-12.48-29.82-12.86-17.34-.38-29.81 12.09L438-454.63ZM320.26-84.02l-57.28-97.05-108.81-23.76q-16.91-3.47-27.22-17.65-10.32-14.17-8.32-31.32l11-111.57-74.04-85.04Q44.15-463.09 44.15-480t11.44-29.59l74.04-85.04-11-111.57q-2-17.15 8.32-31.32 10.31-14.18 27.22-17.65l108.81-23.76 57.28-97.05q8.96-14.67 24.99-19.89 16.03-5.22 31.95 1.5L480-850.85l102.8-43.52q15.92-6.72 31.95-1.5t24.99 19.89l57.28 97.05 108.81 23.76q16.91 3.47 27.22 17.65 10.32 14.17 8.32 31.32l-11 111.57 74.04 85.04q11.44 12.68 11.44 29.59t-11.44 29.59l-74.04 85.04 11 111.57q2 17.15-8.32 31.32-10.31 14.18-27.22 17.65l-108.81 23.76-57.28 97.05q-8.96 14.67-24.99 19.89-16.03 5.22-31.95-1.5L480-109.15 377.2-65.63q-15.92 6.72-31.95 1.5t-24.99-19.89Zm58.94-81.57L480-209.35l102.8 43.76 55.29-95.04 108.56-25.52-9.52-111.05 72.8-82.8-72.8-84.8 9.52-111.05-108.56-23.52-57.29-95.04L480-750.65l-102.8-43.76-55.29 95.04-108.56 23.52 9.52 111.05-72.8 84.8 72.8 82.8-9.52 113.05 108.56 23.52 57.29 95.04ZM480-480Z" />';
const PASS_REC_FIRST_DOWN_HEADER_ICON_MARKUP = '<path d="M451.53-59.93q-13.79-4.48-26.23-13.68L188.17-251.46q-17.15-12.67-26.72-31.97-9.58-19.3-9.58-40.87v-475.22q0-37.78 26.61-64.39t64.39-26.61h474.26q37.78 0 64.39 26.61t26.61 64.39v475.22q0 21.57-9.58 40.87-9.57 19.3-26.72 31.97L534.7-73.61q-12.44 9.2-26.23 13.68-13.8 4.47-28.47 4.47-14.67 0-28.47-4.47ZM480-146.22l237.13-177.85v-475.45H242.87v475.45L480-146.22Zm-42-332.32-54.8-54.81q-12.48-12.48-29.44-12.1-16.96.38-29.43 12.1-12.48 12.48-12.86 29.82-.38 17.33 12.1 29.81l82.6 82.37q13.63 13.44 31.81 13.44 18.17 0 31.85-13.44L637.2-558.48q12.47-12.48 12.09-29.43-.38-16.96-12.09-29.44-12.48-12.48-29.82-12.86-17.34-.38-29.81 12.1L438-478.54Zm42-320.98H242.87h474.26H480Z" />';

// DataHub receiving/rushing header icon swaps:
// these filled Material-style paths are used anywhere the matching column
// appears, while CSS gives each column an independent desktop/mobile size hook.
const YPR_HEADER_ICON_MARKUP = '<path d="M112.59-171.87q-18.68 0-31.49-13.05-12.82-13.06-12.82-32.93 0-17.95 12.34-30.29t30.29-12.34h12.94Q78.76-303.2 54.6-360.22q-24.17-57.02-24.17-119.3 0-92.68 50.58-168.01 50.58-75.34 133.01-110.82 16.68-7.48 32.61 1.36 15.94 8.84 21.17 26.75 5.24 17.67-4.09 33.35-9.34 15.67-26.01 24.63-54.09 26.76-86.37 78.09-32.29 51.32-32.29 113.41 0 46.65 18.97 87.64t53.14 72.27v-21.3q0-17.48 12.34-29.46t31.97-11.98q18.67 0 31.37 12.7 12.69 12.69 12.69 31.37v122.15q0 19.15-13.17 32.33-13.18 13.17-32.33 13.17H112.59Zm333.91-24.39q-15.2 5.72-27.51-4.48-12.32-10.19-17.32-27.11-5-16.67.72-32.11 5.72-15.43 21.15-22.39 57.57-25.76 92.23-78.68 34.66-52.93 34.66-117.25 0-46.42-18.72-87.4-18.73-40.99-52.91-72.04v21.31q0 17.71-12.45 29.93-12.46 12.22-31.85 12.22-18.67 0-31.49-12.82-12.81-12.81-12.81-31.49v-121.91q0-19.15 13.17-32.32 13.17-13.18 32.33-13.18h121.67q18.67 0 31.49 12.94 12.81 12.93 12.81 32.56 0 18.2-12.45 30.65-12.46 12.46-30.65 12.46h-12.94q45.09 42.72 69.37 99.5t24.28 119.07q0 95.67-53.05 171.98-53.06 76.32-139.73 110.56Zm292.07-442.89-19.94 19.93q-12.43 12.44-31.11 12.44-18.67 0-31.11-12.44-12.43-12.43-12.43-31.11 0-18.67 12.43-31.1l94.63-94.64q13.68-13.67 32.07-13.67t32.06 13.67l94.63 94.64q12.44 13.19 12.44 31.48 0 18.3-13.2 30.73-13.19 12.44-31.61 12.82-18.41.38-30.84-12.82l-19.42-19.41v442.46q0 18.67-12.81 31.49-12.82 12.81-31.49 12.81-18.67 0-31.49-12.81-12.81-12.82-12.81-31.49v-442.98Z" />';
const YAC_HEADER_ICON_MARKUP = '<path d="M391.05-106.27q-36.55-36.56-36.55-88.95t36.55-88.94q36.56-36.56 88.95-36.56t88.95 36.56q36.55 36.55 36.55 88.94t-36.55 88.95Q532.39-69.72 480-69.72t-88.95-36.55Zm43.45-607.58-66.67 65.92Q355.15-635.26 336.5-635q-18.65.26-32.33-13.17-12.91-12.68-12.91-31.83t12.91-32.07l143.76-143.76Q461.61-869.5 480-869.5t32.07 13.67l143.76 143.76Q669.5-698.39 669-680t-14.17 32.07q-13.68 12.67-31.95 13.05-18.27.38-31.71-13.05l-65.67-65.68v267.39q0 19.15-13.17 32.33-13.18 13.17-32.33 13.17t-32.33-13.17q-13.17-13.18-13.17-32.33v-267.63Z" />';
const CTST_HEADER_ICON_MARKUP = '<path d="m298.7-777.57-21.77-64q-4.47-12.91 1.86-25.46 6.34-12.56 20.01-17.04 12.92-4.47 25.47 2.12 12.56 6.6 17.03 19.52l21.77 63.23q4.47 12.92-2.24 25.47-6.72 12.56-19.63 17.03-13.68 4.48-25.85-1.35-12.18-5.84-16.65-19.52Zm147-52.43v-60q0-14.67 9.81-24.49 9.82-9.81 24.49-9.81 14.67 0 24.49 9.81 9.81 9.82 9.81 24.49v60q0 14.67-9.81 24.49-9.82 9.81-24.49 9.81-14.67 0-24.49-9.81-9.81-9.82-9.81-24.49Zm152 30.57 21-63q4.47-12.92 16.65-19.14 12.17-6.21 25.85-1.73 12.91 4.47 19.63 17.15 6.71 12.67 2.24 25.58l-21.77 63q-4.47 12.92-17.03 19.52-12.55 6.59-25.47 2.12-12.91-4.48-19.25-17.54-6.33-13.05-1.85-25.96Zm63.19 730.54q-34.96-5.24-61.29-28.22-26.34-22.98-37.34-55.93l-33.76-106q-11.72-36.68-.52-72.61 11.19-35.94 40.54-59.42l48.52 151.05q2 8 9 11.5t15 1.5q8-2 11-9t1-15l-80.32-254.02q-13.24-42.2 2.74-82.89 15.97-40.7 54.41-61.7l14-7.76q16.91-8.96 34.95-3.62 18.03 5.34 26.98 22.25l160.64 298.72q3.8 7.61 11.03 11.79 7.23 4.18 15.6 4.18 9.56 1.68 16.01 10.44 6.44 8.76 4.44 19.04l-31.8 213.68q-2.48 19.15-17.27 29.7-14.8 10.56-33.95 8.08L660.89-68.89Zm-361.02 0L130.26-43.13q-19.15 2.48-33.94-8.08-14.8-10.55-17.28-29.7L46.52-289.8q-2-10.29 4.45-19.05 6.44-8.76 16.01-10.43 8.37 0 15.6-4.19 7.22-4.18 11.03-11.79l161.35-303.5q8.95-16.91 26.99-22.25 18.03-5.34 34.94 3.62l14 7.76q38.44 21 54.41 61.7 15.98 40.69 2.74 82.89l-81.08 254.02q-2 8 1 15t11 9q8 2 15-1.5t9-11.5l48.52-151.81q30.11 23.48 41.3 59.8 11.2 36.31-.52 72.99l-33.76 106q-11 32.95-37.34 55.93-26.33 22.98-61.29 28.22Z" />';
const RUTD_HEADER_ICON_MARKUP = '<path d="m480-381 70.5 42.65q12.67 7.96 25.11-.74 12.43-8.69 8.96-23.37L566-443l62.98-54.7q11.43-10.19 6.84-24.37-4.6-14.17-20.28-15.41L533-544l-32.37-76.26q-5.72-13.91-20.63-13.91t-20.63 13.91L427-544l-82.54 6.52q-15.68 1.24-20.28 15.41-4.59 14.18 6.84 24.37L394-443l-18.57 80.54q-3.47 14.68 8.96 23.37 12.44 8.7 25.11.74L480-381ZM344.8-151.87H242.87q-37.78 0-64.39-26.61t-26.61-64.39V-344.8l-70.54-71.55q-12.68-13.43-19.4-29.97-6.71-16.53-6.71-33.68t6.71-33.68q6.72-16.54 19.4-29.97l70.54-71.55v-101.93q0-37.78 26.61-64.39t64.39-26.61H344.8l71.55-70.54q13.67-12.68 30.08-19.4 16.42-6.71 33.57-6.71t33.57 6.71q16.41 6.72 30.08 19.4l71.55 70.54h101.93q37.78 0 64.39 26.61t26.61 64.39v101.93l70.54 71.55q12.68 13.67 19.4 30.08 6.71 16.42 6.71 33.57t-6.71 33.57q-6.72 16.41-19.4 30.08l-70.54 71.55v101.93q0 37.78-26.61 64.39t-64.39 26.61H615.2l-71.55 70.54q-13.43 12.68-29.97 19.4-16.53 6.71-33.68 6.71t-33.68-6.71q-16.54-6.72-29.97-19.4l-71.55-70.54Zm38.55-91L480-146.22l96.65-96.65h140.48v-140.48L813.78-480l-96.65-96.65v-140.48H576.65L480-813.78l-96.65 96.65H242.87v140.48L146.22-480l96.65 96.65v140.48h140.48ZM480-480Z" />';
const RZ_TGT_HEADER_ICON_MARKUP = '<path d="M125.04-770.3q-13.17-13.18-13.17-32.33t13.17-32.33q13.18-13.17 32.33-13.17t32.33 13.17q13.17 13.18 13.17 32.33T189.7-770.3q-13.18 13.17-32.33 13.17t-32.33-13.17Zm161.44 0q-13.18-13.18-13.18-32.33t13.18-32.33q13.17-13.17 32.32-13.17 19.16 0 32.33 13.17 13.17 13.18 13.17 32.33t-13.17 32.33q-13.17 13.17-32.33 13.17-19.15 0-32.32-13.17Zm161.19 0q-13.17-13.18-13.17-32.33t13.17-32.33q13.18-13.17 32.33-13.17t32.33 13.17q13.17 13.18 13.17 32.33t-13.17 32.33q-13.18 13.17-32.33 13.17t-32.33-13.17Zm161.44 0q-13.18-13.18-13.18-32.33t13.18-32.33q13.17-13.17 32.32-13.17 19.16 0 32.33 13.17 13.17 13.18 13.17 32.33t-13.17 32.33q-13.17 13.17-32.33 13.17-19.15 0-32.32-13.17ZM125.04-125.04q-13.17-13.18-13.17-32.33t13.17-32.33q13.18-13.17 32.33-13.17t32.33 13.17q13.17 13.18 13.17 32.33t-13.17 32.33q-13.18 13.17-32.33 13.17t-32.33-13.17Zm161.44 0q-13.18-13.18-13.18-32.33t13.18-32.33q13.17-13.17 32.32-13.17 19.16 0 32.33 13.17 13.17 13.18 13.17 32.33t-13.17 32.33q-13.17 13.17-32.33 13.17-19.15 0-32.32-13.17Zm161.19 0q-13.17-13.18-13.17-32.33t13.17-32.33q13.18-13.17 32.33-13.17t32.33 13.17q13.17 13.18 13.17 32.33t-13.17 32.33q-13.18 13.17-32.33 13.17t-32.33-13.17Zm161.44 0q-13.18-13.18-13.18-32.33t13.18-32.33q13.17-13.17 32.32-13.17 19.16 0 32.33 13.17 13.17 13.18 13.17 32.33t-13.17 32.33q-13.17 13.17-32.33 13.17-19.15 0-32.32-13.17Zm148.02-32.33v-645.26q0-19.15 13.17-32.33 13.18-13.17 32.33-13.17t32.33 13.17q13.17 13.18 13.17 32.33v645.26q0 19.15-13.17 32.33-13.18 13.17-32.33 13.17t-32.33-13.17q-13.17-13.18-13.17-32.33Zm-600-277.13q-19.15 0-32.21-13.17-13.05-13.18-13.05-32.33t13.17-32.21q13.18-13.05 32.33-13.05h231.46l-27.4-27.39Q349-565.09 349-583.38t13.91-32.21q12.68-12.91 31.83-12.91t32.06 12.91l101.85 103.52q13.68 13.68 13.68 32.07t-13.68 32.07L426.8-344.17q-12.91 12.91-32.06 12.91-19.15 0-31.83-12.91Q349-358.09 349-376.38t12.43-30.73l27.4-27.39h-231.7Z" />';
const EPA_DB_HEADER_ICON_MARKUP = '<path d="m422.43-343.59 31 30.24q11.29 11.28 26.57 11.28 15.28 0 26.57-11.28l31-30.24h41.23q16.05 0 26.95-10.9 10.9-10.9 10.9-26.94v-41l30.24-31q11.28-11.29 11.28-26.57 0-15.28-11.28-26.57l-30.24-31v-41.23q0-16.05-10.9-26.95-10.9-10.9-26.95-10.9h-41.23l-36.33-35.57q-9-9-21.24-9-12.24 0-21.24 9l-36.33 35.57h-41q-16.04 0-26.94 10.9-10.9 10.9-10.9 26.95v41.23l-30.24 31q-11.28 11.29-11.28 26.57 0 15.28 11.28 26.57l30.24 31v41q0 16.04 11.02 26.94 11.02 10.9 27.06 10.9h40.76ZM344.8-151.87H242.87q-37.78 0-64.39-26.61t-26.61-64.39V-344.8l-70.54-71.55q-12.68-13.43-19.4-29.97-6.71-16.53-6.71-33.68t6.71-33.68q6.72-16.54 19.4-29.97l70.54-71.55v-101.93q0-37.78 26.61-64.39t64.39-26.61H344.8l71.55-70.54q13.67-12.68 30.08-19.4 16.42-6.71 33.57-6.71t33.57 6.71q16.41 6.72 30.08 19.4l71.55 70.54h101.93q37.78 0 64.39 26.61t26.61 64.39v101.93l70.54 71.55q12.68 13.67 19.4 30.08 6.71 16.42 6.71 33.57t-6.71 33.57q-6.72 16.41-19.4 30.08l-70.54 71.55v101.93q0 37.78-26.61 64.39t-64.39 26.61H615.2l-71.55 70.54q-13.43 12.68-29.97 19.4-16.53 6.71-33.68 6.71t-33.68-6.71q-16.54-6.72-29.97-19.4l-71.55-70.54Zm38.55-91L480-146.22l96.65-96.65h140.48v-140.48L813.78-480l-96.65-96.65v-140.48H576.65L480-813.78l-96.65 96.65H242.87v140.48L146.22-480l96.65 96.65v140.48h140.48ZM480-480Z" />';
const TGT_HEADER_ICON_MARKUP = '<path d="M525.5-192.89v115.52q0 19.15-13.17 32.33Q499.15-31.87 480-31.87t-32.33-13.17Q434.5-58.22 434.5-77.37v-115.52l-14.33 14.33q-12.67 12.67-31.44 12.67-18.77 0-32.21-13.44-12.67-12.67-12.67-31.82t12.67-31.83l91.65-91.65q13.68-13.67 31.95-13.67t31.95 13.67l91.65 91.65q12.67 12.68 13.17 31.33t-13.17 32.32q-12.68 12.68-31.45 13.18t-32.2-12.18l-14.57-14.56ZM192.89-434.74H77.37q-19.15 0-32.33-13.17-13.17-13.18-13.17-32.33t13.17-32.33q13.18-13.17 32.33-13.17h115.52l-14.33-14.33q-12.67-12.67-12.67-31.44 0-18.77 13.44-32.21 12.67-12.67 31.82-12.67t31.83 12.67l91.65 91.65q13.67 13.68 13.67 31.95t-13.67 31.95l-91.65 91.65q-12.68 12.67-31.33 13.17t-32.32-13.17q-12.68-12.68-13.18-31.45t12.18-32.2l14.56-14.57Zm574.46.24 14.32 14.33q12.68 12.67 12.68 31.44 0 18.77-13.44 32.21-12.67 12.67-31.82 12.67-19.16 0-31.83-12.67l-91.65-91.65q-13.68-13.68-13.68-31.95t13.68-31.95l91.65-91.65q12.67-12.67 31.33-13.17 18.65-.5 32.32 13.17 12.68 12.68 13.18 31.45t-12.18 32.2l-14.56 14.57h115.52q19.15 0 32.33 13.17 13.17 13.18 13.17 32.33t-13.17 32.33q-13.18 13.17-32.33 13.17H767.35ZM480-416.89q-26.43 0-44.77-18.34-18.34-18.34-18.34-44.77 0-26.43 18.34-45.01T480-543.59q26.43 0 45.01 18.58T543.59-480q0 26.43-18.58 44.77-18.58 18.34-45.01 18.34Zm-45.5-350.46v-115.52q0-19.15 13.17-32.33 13.18-13.17 32.33-13.17t32.33 13.17q13.17 13.18 13.17 32.33v115.52l14.57-14.56q12.67-12.68 31.44-12.56 18.77.12 32.21 13.56 12.67 12.67 12.67 31.82 0 19.16-12.67 31.83l-91.65 91.65q-13.68 13.68-31.95 13.68t-31.95-13.68l-91.65-91.65q-12.67-12.67-13.05-31.45-.38-18.77 13.05-32.2 12.68-12.68 31.45-13.06 18.77-.38 32.2 12.3l14.33 14.32Z" />';

// DataHub market / rate header icon swaps:
// KTC value columns use the requested filled Material-style money cycle glyph,
// while CMP% and CSTY% each keep their own corrected rate/consistency glyphs.
const KTC_HEADER_ICON_MARKUP = '<path d="M486-315.91q33.48 0 55.78-15.02 22.31-15.03 22.31-47.07 0-28.04-23.67-45.57-23.66-17.52-83.55-39.08-62.11-21.96-90.45-51.68-28.33-29.71-28.33-77.67 0-41 27.9-74.86t78.1-44.57v-11.66q0-14.95 10.98-25.93Q466.04-760 481-760q14.96 0 25.93 10.98 10.98 10.98 10.98 25.93v11.66q29 2.47 53.38 19.85 24.38 17.38 39.38 42.86 7.24 11.72.88 24.94-6.35 13.21-21.07 18.69-13.48 5.24-27.08.88-13.6-4.36-22.31-15.59-10.24-11.77-25.12-19.03-14.88-7.26-35.4-7.26-32.85 0-50.75 14.17-17.91 14.16-17.91 38.72 0 25.29 22.52 40.29 22.53 15 82.29 35 72.71 26 96.95 61.59 24.24 35.6 24.24 78.32 0 29.72-10 52.08-10 22.35-26.62 37.97-16.62 15.62-38.62 25-22 9.38-46.76 14.38v11.66q0 14.95-10.98 25.93Q493.96-200 479-200q-14.96 0-25.93-10.98-10.98-10.98-10.98-25.93v-13.66q-37.05-8-64.41-30-27.35-22-43.59-56.71-6.48-14.72.62-28.44 7.09-13.71 21.81-19.19 13.48-5.24 27.08.5 13.6 5.74 20.83 18.45 13.77 25.53 34.79 37.79 21.02 12.26 46.78 12.26Zm-6.24 283.32q-112 0-206-50.04T118.8-216.48v60.31q0 18.43-12.57 31.01-12.58 12.57-31.01 12.57-18.44 0-31.01-12.57-12.58-12.58-12.58-31.01v-161.92q0-19.15 13.17-32.32 13.18-13.18 32.33-13.18h161.91q18.44 0 31.01 12.58 12.58 12.58 12.58 31.01t-12.58 31.01q-12.57 12.58-31.01 12.58h-55.41q48 70.56 125.78 113.49Q387.2-120 479.76-120q139.09 0 240.71-91.97 101.62-91.96 117.05-228.25 2.24-17.19 15.44-27.53 13.19-10.34 30.63-10.34 18.19 0 31.27 11.1 13.07 11.1 11.07 27.29-7.71 86.2-45.79 160.3-38.07 74.1-98.15 128.95-60.08 54.86-137.41 86.36-77.34 31.5-164.82 31.5ZM480-840q-139.09 0-240.71 91.97-101.62 91.96-117.05 228.25-2.24 17.19-15.44 27.53-13.19 10.34-30.63 10.34-18.43 0-31.27-11.58-12.83-11.58-10.83-28.25 7.71-85.24 45.55-158.98 37.84-73.74 97.67-128.6 59.84-54.85 137.3-86.47 77.45-31.62 165.41-31.62 112 0 206.24 50.28 94.24 50.28 154.72 133.61v-60.31q0-18.43 12.69-31.01 12.7-12.57 31.13-12.57 18.44 0 31.01 12.57 12.58 12.58 12.58 31.01v161.92q0 19.15-13.17 32.32-13.18 13.18-32.33 13.18H720.96q-18.44 0-31.01-12.58-12.58-12.58-12.58-31.01t12.58-31.01q12.57-12.58 31.01-12.58h55.41q-48.72-71.28-126.98-113.84Q571.13-840 480-840Z" />';
const CMP_PERCENT_HEADER_ICON_MARKUP = '<path d="M274.5-715.61q-50.22 42.57-79.61 103.36T165.5-480q0 111.89 68.68 195.6 68.69 83.7 174.02 109.66 17.15 4.72 27.22 19.89 10.08 15.18 10.08 33.33t-12.2 30.7q-12.19 12.56-28.1 9.08Q262.33-108.7 168.41-218.2 74.5-327.7 74.5-480q0-88.37 34.47-163.93 34.46-75.57 94.12-130.57h-48.11q-19.15 0-32.33-13.17-13.17-13.18-13.17-32.33t13.17-32.33q13.18-13.17 32.33-13.17H320q19.15 0 32.33 13.17Q365.5-839.15 365.5-820v165.02q0 19.15-13.17 32.33-13.18 13.17-32.33 13.17t-32.33-13.17q-13.17-13.18-13.17-32.33v-60.63ZM423-414.02l194.46-194.46q13.19-13.19 30.63-12.81 17.43.38 30.63 13.57 12.43 13.2 12.81 30.63.38 17.44-12.81 30.63L454.83-322.8q-13.68 13.43-31.83 13.43t-31.83-13.43L281.04-433.46q-12.43-12.19-12.81-30.13-.38-17.93 12.81-31.13 12.44-12.43 30.63-12.43 18.2 0 30.63 12.43l80.7 80.7ZM756.91-185.5h48.11q19.15 0 32.33 13.17 13.17 13.18 13.17 32.33t-13.17 32.33Q824.17-94.5 805.02-94.5H640q-19.15 0-32.33-13.17Q594.5-120.85 594.5-140v-165.02q0-19.15 13.17-32.33 13.18-13.17 32.33-13.17t32.33 13.17q13.17 13.18 13.17 32.33v60.63q50.22-43.33 79.61-103.74T794.5-480q0-111.89-68.68-195.6-68.69-83.7-174.02-109.66-17.15-4.72-27.22-19.89-10.08-15.18-10.08-33.33t12.2-30.7q12.19-12.56 28.1-9.08 142.87 27.43 236.79 138.37Q885.5-628.96 885.5-480q0 88.37-34.47 163.93-34.46 75.57-94.12 130.57Z" />';
const CSTY_HEADER_ICON_MARKUP = '<path d="M171.48-483.3q0 79.02 38.43 147.47 38.44 68.46 104.74 111.26 15.44 10.92 20.82 28.33 5.38 17.41-3.82 33.33-9.19 16.91-28.08 21.65-18.9 4.74-35.09-4.94-88.46-54.71-138.23-144.08-49.77-89.37-49.77-193.26 0-23.37 2.9-45.98 2.9-22.61 7.95-45.22l-9.9 6.09q-14.71 9.48-31.07 2.94-16.36-6.53-25.08-21.96-9.19-16.16-4.33-34.57 4.85-18.41 21.01-27.61l121.24-70.24q16.15-9.19 34.68-4.21 18.53 4.97 27.73 21.13l69.76 120.24q9.2 16.15 4.22 34.68-4.98 18.53-21.13 27.73-16.16 9.19-36.24 4.57-20.09-4.62-26.18-21.48l-25.87-45.13q-8.84 23.93-13.77 48.86-4.92 24.94-4.92 50.4ZM480-792.59q-35.98 0-71.55 8.83-35.58 8.83-67.75 25.48-17.63 8-35.93 4.3-18.29-3.69-27.25-19.85-9.95-17.91-4-36.56 5.96-18.65 23.87-27.65 42.37-23.13 88.28-34.34 45.92-11.21 94.33-11.21 76.37 0 146.6 27.83 70.23 27.83 126.27 80.48v-11.42q0-17.71 13.53-28.73 13.53-11.03 31.97-11.03 19.15 0 32.33 13.18 13.17 13.17 13.17 32.32v140q0 19.16-13.17 32.33-13.18 13.17-32.33 13.17h-140q-19.15 0-32.33-13.17-13.17-13.17-13.17-32.33 0-19.15 13.17-32.32 13.18-13.18 32.33-13.18h52.98Q667.5-737 607.64-764.79q-59.86-27.8-127.64-27.8Zm237.93 505.18q32.27-38.5 49.87-84.33 17.61-45.83 18.81-95.93 1.43-19.16 14.73-33.47 13.29-14.32 32.44-14.32t32.21 15.16q13.05 15.15 12.1 34.06-1.68 59.98-20.98 115.1-19.31 55.12-54.96 103.53-37.56 51.52-89.27 88.4-51.71 36.88-112.79 56.08l7.61 4.56q14.95 8.72 17.88 26.66 2.92 17.93-6.04 33.37-9.43 16.15-27.46 20.63-18.04 4.48-34.19-4.72l-121.76-70q-16.15-9.2-21.13-27.85-4.98-18.65 4.22-34.8l70-120.76q9.19-16.16 27.35-20.75 18.15-4.6 34.3 4.83 15.91 9.2 21.01 27.61 5.1 18.42-4.1 34.33l-28.15 47.93q52.46-9.67 98.17-36.69 45.72-27.02 80.13-68.63Z" />';

// Rookies tier badges:
// each TIER value gets the requested icon while the badge inherits the existing
// rookie-tier heat color through currentColor in both Rookies subviews.
const ROOKIE_CAREER_TIER_BADGE_ICONS = Object.freeze({
  1: DATAHUB_LUCIDE_ICON_MARKUP.Gem,
  2: DATAHUB_LUCIDE_ICON_MARKUP.Rocket,
  3: DATAHUB_LUCIDE_ICON_MARKUP.Atom,
  4: DATAHUB_LUCIDE_ICON_MARKUP.TrendingUp,
  5: DATAHUB_LUCIDE_ICON_MARKUP.ShieldBan,
  6: DATAHUB_LUCIDE_ICON_MARKUP.BadgeMinus,
  7: DATAHUB_LUCIDE_ICON_MARKUP.Trash2,
  8: DATAHUB_LUCIDE_ICON_MARKUP.Radiation,
});

// ---------------------------------------------------------------------------
// Lucide icon paths (24×24 viewBox, stroke-based). Only columns used in this
// app are listed here — no full icon library is loaded or bundled.
// ---------------------------------------------------------------------------
// AY/A uses Material Symbols airline_stops: its curved flight-path arrow
// represents air yards per attempt and is reserved for this column header.
const AIR_YARDS_PER_ATTEMPT_HEADER_ICON_MARKUP = '<path d="M360-200v-80h80q-15-138-118-229T80-600v-80q129 0 237 68t163 184q38-81 100-143.5T719-680H560v-80h280v280h-80v-132q-93 57-160 141t-80 191h80v80H360Z"/>';
const COLUMN_ICONS = {
  index:     "M4 6h16M4 12h8M4 18h4", // Row index lines
  RK:        "M4 6h16M4 12h8M4 18h4", // Hash-like lines
  PLAYER:    PLAYER_HEADER_ICON_MARKUP,
  POS:       POSITION_HEADER_ICON_MARKUP,
  TM:        TEAM_HEADER_ICON_MARKUP, // Filled team icon for team headers
  AGE:       AGE_HEADER_ICON_MARKUP,
  G:         GAMES_HEADER_ICON_MARKUP,
  Gs:        GAMES_HEADER_ICON_MARKUP,
  CFB:       CFB_HEADER_ICON_MARKUP,
  HT:        "M21 6H3M21 18H3M8 6v12M16 6v12", // Ruler
  WT:        "M7 6h10l2 4-2 8H7L5 10l2-4zM9.5 13h5", // Weight/scale
  "40dsh":   FORTY_DASH_HEADER_ICON_MARKUP,
  GRD:       GRD_HEADER_ICON_MARKUP,
  TIER:      TIER_HEADER_ICON_MARKUP,
  "OVR-RK":  DATAHUB_LUCIDE_ICON_MARKUP.ArrowUpToLine,
  "RD & PK#": DATAHUB_LUCIDE_ICON_MARKUP.DraftTicket,
  OVR_PK:    DATAHUB_LUCIDE_ICON_MARKUP.DraftMedal,
  "POS-RK":  DATAHUB_LUCIDE_ICON_MARKUP.ListStart,
  FPTS:      FPTS_HEADER_ICON_MARKUP,
  PPG:       DATAHUB_LUCIDE_ICON_MARKUP.CircleFadingPlus,
  tYDS:      DATAHUB_LUCIDE_ICON_MARKUP.RulerDimensionLine,
  tTD:       TTD_HEADER_ICON_MARKUP,
  "KTC 1QB": KTC_HEADER_ICON_MARKUP,
  "KTC SFLX": KTC_HEADER_ICON_MARKUP,
  "1QB ADP": DATAHUB_LUCIDE_ICON_MARKUP.TrendingUpDown,
  "SFLX ADP": DATAHUB_LUCIDE_ICON_MARKUP.TrendingUpDown,
  "1QB DIFF": DATAHUB_LUCIDE_ICON_MARKUP.Diff,
  "SFLX DIFF": DATAHUB_LUCIDE_ICON_MARKUP.Diff,
  VALUE:     "M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6", // DollarSign
  ADP:       "M18 20V10M12 20V4M6 20v-6", // BarChart2
  "POS·ADP": "M3 6h18M7 12h10M11 18h2", // ListFilter (3 lines decreasing)
  SNP:       "M22 12h-4l-3 9L9 3l-3 9H2", // Activity
  "SNP%":    DATAHUB_LUCIDE_ICON_MARKUP.BadgePercent,
  "YDS(t)":  DATAHUB_LUCIDE_ICON_MARKUP.RulerDimensionLine,
  "YPG(t)":  DATAHUB_LUCIDE_ICON_MARKUP.ChartSpline,
  OPP:       OPP_HEADER_ICON_MARKUP,
  IMP:       "M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83", // Sun/Impact
  "IMP/OPP": IMP_OPP_HEADER_ICON_MARKUP,
  "CSTY%":   CSTY_HEADER_ICON_MARKUP,
  CL:        DATAHUB_LUCIDE_ICON_MARKUP.ArrowUpToLine,
  paYDS:     PAYDS_HEADER_ICON_MARKUP,
  paTD:      PASS_REC_TD_HEADER_ICON_MARKUP,
  "CMP%":    CMP_PERCENT_HEADER_ICON_MARKUP,
  paATT:     DATAHUB_LUCIDE_ICON_MARKUP.ChartScatter,
  paRTG:     DATAHUB_LUCIDE_ICON_MARKUP.Flame,
  "EPA/DB":  EPA_DB_HEADER_ICON_MARKUP,
  CPOE:      DATAHUB_LUCIDE_ICON_MARKUP.RedoDot,
  CMP:       CMP_HEADER_ICON_MARKUP,
  YPA:       DATAHUB_LUCIDE_ICON_MARKUP.ChartSpline,
  "AY/A":    AIR_YARDS_PER_ATTEMPT_HEADER_ICON_MARKUP,
  paYPG:     DATAHUB_LUCIDE_ICON_MARKUP.BowArrow,
  ruYDS:     DATAHUB_LUCIDE_ICON_MARKUP.Route,
  ruTD:      RUTD_HEADER_ICON_MARKUP,
  // NFL total touchdowns reuses the requested rushing-TD glyph, independently
  // of the college-career tTD field and its existing icon.
  "TD(t)":   RUTD_HEADER_ICON_MARKUP,
  pa1D:      PASS_REC_FIRST_DOWN_HEADER_ICON_MARKUP,
  "IMP/G":   DATAHUB_LUCIDE_ICON_MARKUP.Fan,
  pIMP:      "M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10zM8 12l3 3 5-5", // Target+check
  "pIMP/A":  DATAHUB_LUCIDE_ICON_MARKUP.CircleDotDashed,
  "pIMP/ATT": DATAHUB_LUCIDE_ICON_MARKUP.CircleDotDashed,
  CAR:       DATAHUB_LUCIDE_ICON_MARKUP.Bus,
  YPC:       DATAHUB_LUCIDE_ICON_MARKUP.Atom,
  TTT:       DATAHUB_LUCIDE_ICON_MARKUP.ClockFading,
  "PRS%":    PRS_PERCENT_HEADER_ICON_MARKUP,
  "DP%":     DATAHUB_LUCIDE_ICON_MARKUP.Split,
  SAC:       DATAHUB_LUCIDE_ICON_MARKUP.ArrowBigDownDash,
  INT:       DATAHUB_LUCIDE_ICON_MARKUP.Tablets,
  FUM:       "M12 9v4M12 17h.01M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z", // AlertCircle
  FPOE:      DATAHUB_LUCIDE_ICON_MARKUP.LayersPlus,
  REC:       REC_HEADER_ICON_MARKUP,
  recYDS:    DATAHUB_LUCIDE_ICON_MARKUP.Split,
  TGT:       DATAHUB_LUCIDE_ICON_MARKUP.Crosshair,
  ELU:       YCO_A_HEADER_ICON_MARKUP,
  "MTF/A":   DATAHUB_LUCIDE_ICON_MARKUP.Joystick,
  "YCO/A":   MTF_HEADER_ICON_MARKUP,
  MTF:       MTF_A_HEADER_ICON_MARKUP,
  YCO:       YCO_HEADER_ICON_MARKUP,
  "EXPLSV%": DATAHUB_LUCIDE_ICON_MARKUP.Bomb,
  ru1D:      PASS_REC_FIRST_DOWN_HEADER_ICON_MARKUP,
  RYOE:      RYOE_HEADER_ICON_MARKUP,
  recTD:     PASS_REC_TD_HEADER_ICON_MARKUP,
  rec1D:     PASS_REC_FIRST_DOWN_HEADER_ICON_MARKUP,
  YAC:       YAC_HEADER_ICON_MARKUP,
  "TS%":     DATAHUB_LUCIDE_ICON_MARKUP.RefreshCcwDot,
  YPRR:      DATAHUB_LUCIDE_ICON_MARKUP.GitCompareArrows,
  TPRR:      DATAHUB_LUCIDE_ICON_MARKUP.GitCompare,
  "1DRR":    DATAHUB_LUCIDE_ICON_MARKUP.GitPullRequestArrow,
  recYPG:    DATAHUB_LUCIDE_ICON_MARKUP.ChartSpline,
  "AY%":     DATAHUB_LUCIDE_ICON_MARKUP.PlaneTakeoff,
  AY:        DATAHUB_LUCIDE_ICON_MARKUP.PlaneTakeoff,
  YPR:       YPR_HEADER_ICON_MARKUP,
  RR:        DATAHUB_LUCIDE_ICON_MARKUP.GitPullRequestDraft,
  "IMP/RR":  DATAHUB_LUCIDE_ICON_MARKUP.CircleDotDashed,
  "TGT%":    DATAHUB_LUCIDE_ICON_MARKUP.BadgePercent,
  tgtQBR:    DATAHUB_LUCIDE_ICON_MARKUP.Flame,
  "CTST%":   CTST_HEADER_ICON_MARKUP,
  "DROP%":   DROP_PERCENT_HEADER_ICON_MARKUP,
  "RZ Tgt":  RZ_TGT_HEADER_ICON_MARKUP,
  ruYPG:     DATAHUB_LUCIDE_ICON_MARKUP.ChartSpline,
};

// DataHub Stats QB/RB additions: filled Material Symbols from
// google/material-design-icons (symbols/web, outlined fill1, 24px). Keep the
// SVG fragments inline through the existing registry; no runtime font is needed.
// CAR/G uses the supplied filled repeat/per-game glyph in both the QB and RB
// Stats table headers; its column data and formatting are unchanged.
const CAR_PER_GAME_HEADER_ICON_MARKUP = '<path d="M80-180v-80h57q-47-42-72-99.5T40-480q0-107 67-189.5T280-774v82q-72 20-116 78.5T120-481q0 50 21 93.5t59 75.5v-68h80v200H80Zm320-6v-82q72-20 116-78.5T560-479q0-50-21-93.5T480-648v68h-80v-200h200v80h-57q47 42 72 99.5T640-480q0 107-67 189.5T400-186Zm340 26v-488l-44 44-56-56 140-140 140 140-57 56-43-43v487h-80Z"/>';
const STATS_COLUMN_ICON_OVERRIDES = Object.freeze({
  // Overview touchdown share uses Material Symbols donut_large (outlined fill1,
  // 24px), a distinct glyph unused by the other DataHub column headers.
  overview: Object.freeze({
    "TDS%": '<path d="M441-82Q287-97 184-211T81-480q0-155 103-269t257-129v120q-104 14-172 93t-68 185q0 106 68 185t172 93v120Zm80 0v-120q94-12 159-78t79-160h120q-14 143-114.5 243.5T521-82Zm238-438q-14-94-79-160t-159-78v-120q143 14 243.5 114.5T879-520H759Z"/>',
  }),
  rushing: Object.freeze({
    // YBC's supplied glyph rotates 90 degrees counterclockwise around the
    // Material viewBox center in the RB Stats table header.
    "YBC": '<g transform="rotate(-90 480 -480)"><path d="M760-360q-51 0-85.5-34.5T640-480q0-51 34.5-85.5T760-600q51 0 85.5 34.5T880-480q0 51-34.5 85.5T760-360Zm-400 80-56-57 103-103H80v-80h327L304-624l56-56 200 200-200 200Z"/></g>',
    // Requested RZ Att glyph rotated 90 degrees clockwise around the Material viewBox center.
    "RZ Att": '<g transform="rotate(90 480 -480)"><path d="M243-277q17-17 17-43t-17-43q-17-17-43-17t-43 17q-17 17-17 43t17 43q17 17 43 17t43-17Zm145.5-174.5Q400-463 400-480t-11.5-28.5Q377-520 360-520t-28.5 11.5Q320-497 320-480t11.5 28.5Q343-440 360-440t28.5-11.5Zm0-160Q400-623 400-640t-11.5-28.5Q377-680 360-680t-28.5 11.5Q320-657 320-640t11.5 28.5Q343-600 360-600t28.5-11.5ZM120-120v-80h720v80H120Zm123-477q17-17 17-43t-17-43q-17-17-43-17t-43 17q-17 17-17 43t17 43q17 17 43 17t43-17Zm0 160q17-17 17-43t-17-43q-17-17-43-17t-43 17q-17 17-17 43t17 43q17 17 43 17t43-17Zm145.5 145.5Q400-303 400-320t-11.5-28.5Q377-360 360-360t-28.5 11.5Q320-337 320-320t11.5 28.5Q343-280 360-280t28.5-11.5Zm306-14Q700-311 700-320t-5.5-14.5Q689-340 680-340t-14.5 5.5Q660-329 660-320t5.5 14.5Q671-300 680-300t14.5-5.5ZM120-760v-80h720v80H120Zm574.5 134.5Q700-631 700-640t-5.5-14.5Q689-660 680-660t-14.5 5.5Q660-649 660-640t5.5 14.5Q671-620 680-620t14.5-5.5Zm0 160Q700-471 700-480t-5.5-14.5Q689-500 680-500t-14.5 5.5Q660-489 660-480t5.5 14.5Q671-460 680-460t14.5-5.5Zm-146-146Q560-623 560-640t-11.5-28.5Q537-680 520-680t-28.5 11.5Q480-657 480-640t11.5 28.5Q503-600 520-600t28.5-11.5Zm0 160Q560-463 560-480t-11.5-28.5Q537-520 520-520t-28.5 11.5Q480-497 480-480t11.5 28.5Q503-440 520-440t28.5-11.5Zm0 160Q560-303 560-320t-11.5-28.5Q537-360 520-360t-28.5 11.5Q480-337 480-320t11.5 28.5Q503-280 520-280t28.5-11.5ZM120-200v-560 560Z"/></g>',
    // Requested GL Att glyph rotated 180 degrees around the Material viewBox center.
    "GL Att": '<g transform="rotate(180 480 -480)"><path d="M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm308.5-251.5Q520-383 520-400t-11.5-28.5Q497-440 480-440t-28.5 11.5Q440-417 440-400t11.5 28.5Q463-360 480-360t28.5-11.5ZM200-400h160q0-50 35-85t85-35q50 0 85 35t35 85h160v-360H200v360Z"/></g>',
    "RYOE/A": '<path d="M160-80v-237q0-20 9.5-38t26.5-29l44-29q7 84 22 143t47 131L160-80Zm209-80q-35-66-52-140t-17-153q0-125 49.5-235.5T480-856q81 57 130.5 167.5T660-453q0 78-17 151.5T591-160H369Zm111-280q33 0 56.5-23.5T560-520q0-33-23.5-56.5T480-600q-33 0-56.5 23.5T400-520q0 33 23.5 56.5T480-440ZM800-80l-149-59q32-72 47-131t22-143l44 29q17 11 26.5 29t9.5 38v237Z"/>', // Material Symbols: rocket.
    // YBC/A uses the supplied connected-points glyph in the RB efficiency header.
    "YBC/A": '<path d="M120-240q-33 0-56.5-23.5T40-320q0-33 23.5-56.5T120-400h10.5q4.5 0 9.5 2l182-182q-2-5-2-9.5V-600q0-33 23.5-56.5T400-680q33 0 56.5 23.5T480-600q0 2-2 20l102 102q5-2 9.5-2h21q4.5 0 9.5 2l142-142q-2-5-2-9.5V-640q0-33 23.5-56.5T840-720q33 0 56.5 23.5T920-640q0 33-23.5 56.5T840-560h-10.5q-4.5 0-9.5-2L678-420q2 5 2 9.5v10.5q0 33-23.5 56.5T600-320q-33 0-56.5-23.5T520-400v-10.5q0-4.5 2-9.5L420-522q-5 2-9.5 2H400q-2 0-20-2L198-340q2 5 2 9.5v10.5q0 33-23.5 56.5T120-240Z"/>',
    "CAR/G": CAR_PER_GAME_HEADER_ICON_MARKUP,
    "TGT/G": '<path d="M480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-80q-100 0-170-70t-70-170q0-100 70-170t170-70q100 0 170 70t70 170q0 100-70 170t-170 70Zm0-80q66 0 113-47t47-113q0-66-47-113t-113-47q-66 0-113 47t-47 113q0 66 47 113t113 47Zm0-80q-33 0-56.5-23.5T400-480q0-33 23.5-56.5T480-560q33 0 56.5 23.5T560-480q0 33-23.5 56.5T480-400Z"/>', // Material Symbols: target.
    // RB receiving additions use previously unused filled Material Symbols:
    // step_over shows progress after the catch; pie_chart shows receiving yard share.
    // TPRR and recYPG retain their existing stat icons from the receiving view.
    "YACR": '<path d="M480-200q-50 0-85-35t-35-85q0-50 35-85t85-35q50 0 85 35t35 85q0 50-35 85t-85 35ZM163-480q14-119 104-199.5T479-760q73 0 135 29.5T720-650v-110h80v280H520v-80h168q-32-54-86.5-87T480-680q-88 0-155 57t-81 143h-81Z"/>',
    "recYS%": '<path d="M520-520v-356q143 15 241.5 114T876-520H520ZM441-85q-152-15-254.5-128T84-480q0-155 102.5-268T441-876v791Zm79 0v-356h356q-14 143-113.5 242.5T520-85Z"/>',
  }),
  // QB 2026 additions use the requested filled Material Symbols through the same
  // inline registry as the RB headers, with CAR/G retaining its shared icon.
  passing: Object.freeze({
    // Use the existing Material viewBox/fill and responsive QB icon sizing.
    "AY/A": AIR_YARDS_PER_ATTEMPT_HEADER_ICON_MARKUP,
    "EPA": '<path d="M120-160v-240h120v240H120Zm200-240v-200h120v200H320Zm200-200v-200h120v200H520Zm200 440v-640h120v640H720Z"/>',
    // Requested DB glyph rotates 90 degrees clockwise about the Material viewBox center.
    "DB": '<g transform="rotate(90 480 -480)"><path d="M680-280q-72 0-127-45.5T484-440H272q-12 27-37 43.5T180-380q-42 0-71-29t-29-71q0-42 29-71t71-29q30 0 55 16.5t37 43.5h212q14-69 69-114.5T680-680q83 0 141.5 58.5T880-480q0 83-58.5 141.5T680-280Zm85-115q35-35 35-85t-35-85q-35-35-85-35t-85 35q-35 35-35 85t35 85q35 35 85 35t85-35Z"/></g>',
    "BLTZ%": '<path d="M508.5-291.5Q520-303 520-320t-11.5-28.5Q497-360 480-360t-28.5 11.5Q440-337 440-320t11.5 28.5Q463-280 480-280t28.5-11.5ZM440-440h80v-240h-80v240Zm40 412L346-160H160v-186L28-480l132-134v-186h186l134-132 134 132h186v186l132 134-132 134v186H614L480-28Zm0-112 100-100h140v-140l100-100-100-100v-140H580L480-820 380-720H240v140L140-480l100 100v140h140l100 100Zm0-340Z"/>',
    "TmPa%": '<path d="M480-80q-83 0-156-31.5t-127-86Q143-252 111.5-325T80-480q0-157 104-270t256-128v120q-103 14-171.5 92.5T200-480q0 116 82 198t198 82q66 0 123.5-28t96.5-76l104 60q-54 75-139 119.5T480-80Zm366-238-104-60q9-24 13.5-49.5T760-480q0-107-68.5-185.5T520-758v-120q152 15 256 128t104 270q0 44-8 85t-26 77Z"/>',
    "CAR/G": CAR_PER_GAME_HEADER_ICON_MARKUP,
  }),
});

// 2026 W/T Stats headers reuse the RB glyphs for identical receiving stats.
// New metrics use previously unused filled Material Symbols (outlined fill1,
// 24px) through the same inline renderer, with no icon-font dependency.
const STATS_RECEIVING_COLUMN_ICON_OVERRIDES_2026 = Object.freeze({
  "TGT/G": STATS_COLUMN_ICON_OVERRIDES.rushing["TGT/G"],
  YACR: STATS_COLUMN_ICON_OVERRIDES.rushing.YACR,
  // W/T reception share uses the filled Material Symbols join_inner glyph;
  // the shared portion distinguishes this percentage from yard/TD shares.
  "RECS%": '<path d="M320-200q-117 0-198.5-81.5T40-480q0-117 81.5-198.5T320-760q27 0 52.5 5t49.5 14q-17 14-32 30.5T362-676q-10-2-20.5-3t-21.5-1q-83 0-141.5 58.5T120-480q0 83 58.5 141.5T320-280q11 0 21.5-1t20.5-3q13 18 28 34.5t32 30.5q-24 9-49.5 14t-52.5 5Zm320 0q-27 0-52.5-5T538-219q17-14 32-30.5t28-34.5q11 2 21 3t21 1q83 0 141.5-58.5T840-480q0-83-58.5-141.5T640-680q-11 0-21 1t-21 3q-13-18-28-34.5T538-741q24-9 49.5-14t52.5-5q117 0 198.5 81.5T920-480q0 117-81.5 198.5T640-200Zm-160-50q-57-39-88.5-100T360-480q0-69 31.5-130T480-710q57 39 88.5 100T600-480q0 69-31.5 130T480-250Z"/>',
  "recYS%": STATS_COLUMN_ICON_OVERRIDES.rushing["recYS%"],
  // REC/G uses stacked_line_chart to distinguish catch volume per game from yards.
  "REC/G": '<path d="m140-100-60-60 300-300 160 160 284-320 56 56-340 384-160-160-240 240Zm0-240-60-60 300-300 160 160 284-320 56 56-340 384-160-160-240 240Z"/>',
  "10+ Tgt": '<path d="M400-400h80q33 0 56.5-23.5T560-480v-160q0-33-23.5-56.5T480-720h-40q-33 0-56.5 23.5T360-640v40q0 33 23.5 56.5T440-520h40v40h-80v80Zm80-200h-40v-40h40v40ZM320-240q-33 0-56.5-23.5T240-320v-480q0-33 23.5-56.5T320-880h480q33 0 56.5 23.5T880-800v480q0 33-23.5 56.5T800-240H320ZM160-80q-33 0-56.5-23.5T80-160v-560h80v560h560v80H160Zm500-360h80v-80h80v-80h-80v-80h-80v80h-80v80h80v80Z"/>', // filter_9_plus: ten or more.
  AY: '<path d="M340-80v-60l80-60v-220L80-320v-80l340-200v-220q0-25 17.5-42.5T480-880q25 0 42.5 17.5T540-820v220l340 200v80L540-420v220l80 60v60l-140-40-140 40Z"/>', // flight: air yards.
  "recIMP/R": '<path d="M360-720h80v-80h-80v80Zm160 0v-80h80v80h-80ZM360-400v-80h80v80h-80Zm320-160v-80h80v80h-80Zm0 160v-80h80v80h-80Zm-160 0v-80h80v80h-80Zm160-320v-80h80v80h-80Zm-240 80v-80h80v80h-80ZM200-160v-640h80v80h80v80h-80v80h80v80h-80v320h-80Zm400-320v-80h80v80h-80Zm-160 0v-80h80v80h-80Zm-80-80v-80h80v80h-80Zm160 0v-80h80v80h-80Zm80-80v-80h80v80h-80Z"/>', // sports_score: receiving impact per reception.
  "AY/Tgt": '<path d="M160-760v-80h640v80H160Zm280 640v-408L336-424l-56-56 200-200 200 200-56 56-104-104v408h-80Z"/>', // vertical_align_top: target depth.
  "recTDS%": '<path d="M593-520q-9-26-27.5-45.5T521-594v-284q143 14 243.5 114.5T879-520H593ZM441-82Q287-97 184-211T81-480q0-155 103-269t257-129v284q-36 13-58 44.5T361-480q0 38 22 68.5t58 43.5v286Zm80 0v-286q26-9 44.5-27.5T593-440h286q-14 143-114.5 243.5T521-82Z"/>', // donut_small: receiving touchdown share.
});

// ---------------------------------------------------------------------------
// Column group definitions per view. Each group has a label and lists the
// exact columns it spans (in-order, matching the active page-view column set).
// The frozen pane uses a view-scoped group config so Stats-only header icon
// changes can land without leaking into the Trade Values identity pane.
// The scrollable pane uses the
// per-category groups for either the Stats or Trade Values table mode.
// ---------------------------------------------------------------------------
const CURRENT_INFO_GROUP_ICON = '<path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"/><line x1="12" x2="12" y1="16" y2="12"/><line x1="12" x2="12.01" y1="8" y2="8"/>';
const CURRENT_TRADE_FANTASY_GROUP_ICON = "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z";
const CURRENT_OVERVIEW_STATS_GROUP_ICON = "M18 20V10M12 20V4M6 20v-6";
const CURRENT_RECEIVING_GROUP_ICON = '<g transform="rotate(-90 12 12)"><path d="M14.828 14.828 21 21"/><path d="M21 16v5h-5"/><path d="m21 3-9 9-4-4-6 6"/><path d="M21 8V3h-5"/></g>';
// DataHub Receiving / Receiving Efficiency group header icon:
// both shared group headers use a two-layer Material composite. The right fork
// layer is translated so its vertical arrow aligns with the left fork arrow.
const RECEIVING_GROUP_EXISTING_ICON_MARKUP = '<path class="stats-table__group-header-icon-layer stats-table__group-header-icon-layer--receiving-existing" d="m520-687-36 36q-12 12-28 11.5T428-652q-11-12-11.5-28t11.5-28l104-104q12-12 28-12t28 12l104 104q11 11 11.5 27.5T692-652q-11 11-28 11t-28-11l-36-35v527q0 17-11.5 28.5T560-120q-17 0-28.5-11.5T520-160v-120q-18-64-63.5-94.5T357-405q-11 0-22 1.5t-22 3.5l36 36q11 11 11 27.5T348-308q-11 11-28 11t-28-11L188-412q-12-12-12-28t12-28l104-104q11-11 27.5-11.5T348-572q11 11 11 28t-11 28l-35 36q9-2 19-3t21-1q44 0 88 13.5t79 44.5v-261Z" />';
const RECEIVING_GROUP_ADDED_ICON_MARKUP = '<g class="stats-table__group-header-icon-layer stats-table__group-header-icon-layer--receiving-added" transform="translate(160 0)"><path d="M371.5-131.5Q360-143 360-160v-527l-36 35q-11 11-28 11t-28-11q-12-12-11.5-28.5T268-708l104-104q12-12 28-12t28 12l104 104q12 12 11.5 28T532-652q-12 12-28 12.5T476-651l-36-36v261q35-31 79-44.5t88-13.5q11 0 21 1t19 3l-35-36q-11-11-11-28t11-28q12-12 28.5-11.5T668-572l104 104q12 12 12 28t-12 28L668-308q-11 11-28 11t-28-11q-12-12-12-28.5t11-27.5l36-36q-11-2-22-3.5t-22-1.5q-54 0-99.5 30.5T440-280v120q0 17-11.5 28.5T400-120q-17 0-28.5-11.5Z" /></g>';
const RECEIVING_EFFICIENCY_GROUP_ICON_MARKUP = `${RECEIVING_GROUP_EXISTING_ICON_MARKUP}${RECEIVING_GROUP_ADDED_ICON_MARKUP}`;
const CURRENT_ADV_RUSHING_GROUP_ICON = '<path d="m10.586 5.414-5.172 5.172"/><path d="m18.586 13.414-5.172 5.172"/><path d="M6 12h12"/><circle cx="12" cy="20" r="2"/><circle cx="12" cy="4" r="2"/><circle cx="20" cy="12" r="2"/><circle cx="4" cy="12" r="2"/>';
// DataHub Ceiling & Consistency group header icon:
// this filled Material-style trend glyph is used by the existing DataHub
// ceiling group headers; rookies currently do not render a group with this
// label, so the active effect is on the Stats-family ceiling groups.
const CURRENT_CEILING_GROUP_ICON = '<path d="M82-520q15-152 128-256t270-104q83 0 155.5 31.5t127 86q54.5 54.5 86 127t31.5 155q0 82.5-31.5 155.5t-86 127.5q-54.5 54.5-127 86T480-80q-53 0-103-13t-95-39q-18-10-20-29t14-35q9-9 23-11t25 5q37 20 76 31t80 11q133 0 226.5-93.5T800-480q0-133-93.5-226.5T480-800q-123 0-213 80.5T162-520q-2 17-13.5 28.5T120-480q-17 0-28.5-12T82-520Zm398 40Zm160-24v64q0 17 11.5 28.5T680-400q17 0 28.5-11.5T720-440v-160q0-17-11.5-28.5T680-640H520q-17 0-28.5 11.5T480-600q0 17 11.5 28.5T520-560h64L438-414l-92-77q-12-10-27.5-9T292-488L139-335q-10 10-11.5 23.5T133-286q10 17 29 19t33-12l127-127 92 77q12 10 27.5 9t26.5-12l172-172Z" />';
const TRADE_VALUES_ONE_QB_GROUP_ICON = DATAHUB_LUCIDE_ICON_MARKUP.BadgeDollarSign;
const TRADE_VALUES_SFLX_GROUP_ICON = DATAHUB_LUCIDE_ICON_MARKUP.CircleDollarSign;

// Stats group-header vs column-header icon colors:
// keep these as separate constant maps even when they currently use the same
// hex values so future icon-color tweaks can target group headers without
// having to touch the column-header icon color assignments.
const SHARED_GROUP_HEADER_ICON_COLORS = Object.freeze({
  GENERAL: "#6cb0fe",
  INFO: "#888bff",
  FANTASY: "#dfc689",
  OVERVIEW_STATS: "#8454ff",
  CEILING: "#ff6752",
});

const SHARED_COLUMN_ICON_COLORS = Object.freeze({
  GENERAL: "#7ebafd",
  INFO: "#828be2",
  FANTASY: "#ac9a70",
  OVERVIEW_STATS: "#6E35FF",
  CEILING: "#fd6759",
});

// Rookies Draft column icon color:
// TM and AGE need to match the already-approved RD/PK and PK# purple without
// changing those tuned icons or relying on one shared group-wide edit point.
const ROOKIES_DRAFT_PICK_COLUMN_ICON_COLOR = "#be75ff";

const PASSING_GROUP_HEADER_ICON_COLORS = Object.freeze({
  PASSING_PRODUCTION: "#fd8787",
  PASSING_EFFICIENCY: "#ff2782",
  RUSHING: "#1cffd3",
  GENERAL_PROD_EFF: "#8454ff",
  CEILING: "#ff6752",
});

const PASSING_COLUMN_ICON_COLORS = Object.freeze({
  PASSING_PRODUCTION: "#ffa0a0",
  PASSING_EFFICIENCY: "#ff4593",
  RUSHING: "#5ce0c6",
  GENERAL_PROD_EFF: "#6E35FF",
  CEILING: "#fd6759",
});

const RECEIVING_GROUP_HEADER_ICON_COLORS = Object.freeze({
  RECEIVING_PRODUCTION: "#4289ff",
  RECEIVING_EFFICIENCY: "#0975ff",
  RUSHING: "#1cffd3",
  GENERAL_PROD_EFF: "#8454ff",
  CEILING: "#ff6752",
});

const RECEIVING_COLUMN_ICON_COLORS = Object.freeze({
  RECEIVING_PRODUCTION: "#4a82df",
  RECEIVING_EFFICIENCY: "#207ffc",
  RUSHING: "#5ce0c6",
  GENERAL_PROD_EFF: "#6E35FF",
  CEILING: "#fd6759",
});

const RUSHING_GROUP_HEADER_ICON_COLORS = Object.freeze({
  RUSHING_PRODUCTION: "#1cffd3",
  RUSHING_EFFICIENCY: "#05e1b7",
  RECEIVING: "#4289ff",
  GENERAL_PROD_EFF: "#8454ff",
  CEILING: "#ff6752",
});

const RUSHING_COLUMN_ICON_COLORS = Object.freeze({
  RUSHING_PRODUCTION: "#5ce0c6",
  RUSHING_EFFICIENCY: "#1aba9c",
  RECEIVING: "#4a86e8",
  GENERAL_PROD_EFF: "#6E35FF",
  CEILING: "#fd6759",
});

// Rookie career heat families:
// these names are attached to Rankings & Career Stats column groups so each
// stat area can keep the same percentile tier logic while rendering in its own
// color scale.
const ROOKIE_CAREER_FORMATTING_FAMILIES = Object.freeze({
  GENERAL: "career-info",
  PROSPECT: "career-prospect",
  INFO: "career-info",
  CAREER_TOTALS: "career-total",
  PASSING_PRODUCTION: "career-passing-production",
  PASSING_EFFICIENCY: "career-passing-efficiency",
  RUSHING: "career-rushing",
  RUSHING_PRODUCTION: "career-rushing-production",
  RUSHING_EFFICIENCY: "career-rushing-efficiency",
  RECEIVING: "career-receiving",
  RECEIVING_PRODUCTION: "career-receiving-production",
  RECEIVING_EFFICIENCY: "career-receiving-efficiency",
});

function createDataHubColumnGroup({
  label,
  ariaLabel = label,
  icon,
  iconViewBox = "0 0 24 24",
  iconClassName = "",
  columns,
  groupIconColor,
  columnIconColor = groupIconColor,
  columnIconColors = null,
  formatFamily = null,
}) {
  return Object.freeze({
    label,
    ariaLabel,
    icon,
    iconViewBox,
    iconClassName,
    columns: Object.freeze([...columns]),
    groupIconColor,
    columnIconColor,
    columnIconColors: columnIconColors ? Object.freeze({ ...columnIconColors }) : null,
    formatFamily,
  });
}

const FROZEN_GROUPS = Object.freeze({
  stats: Object.freeze([
    createDataHubColumnGroup({
      label: "GENERAL",
      icon: GENERAL_GROUP_ICON_MARKUP,
      iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
      iconClassName: "stats-table__group-header-icon--general-material",
      columns: ["RK", "PLAYER", "POS"],
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.GENERAL,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.GENERAL,
    }),
  ]),
  "adp-values": Object.freeze([
    createDataHubColumnGroup({
      label: "GENERAL",
      icon: GENERAL_GROUP_ICON_MARKUP,
      iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
      iconClassName: "stats-table__group-header-icon--general-material",
      columns: ["RK", "PLAYER", "POS"],
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.GENERAL,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.GENERAL,
    }),
  ]),
  "rookies-trade": Object.freeze([
    createDataHubColumnGroup({
      label: "GENERAL",
      icon: GENERAL_GROUP_ICON_MARKUP,
      iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
      iconClassName: "stats-table__group-header-icon--general-material",
      columns: ROOKIES_IDENTITY_COLUMNS,
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.GENERAL,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.GENERAL,
    }),
  ]),
  "rookies-career": Object.freeze({
    overview: Object.freeze([
      createDataHubColumnGroup({
        label: "GENERAL",
        icon: GENERAL_GROUP_ICON_MARKUP,
        iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
        iconClassName: "stats-table__group-header-icon--general-material",
        columns: ROOKIES_IDENTITY_COLUMNS,
        groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.GENERAL,
        columnIconColor: SHARED_COLUMN_ICON_COLORS.GENERAL,
      }),
    ]),
    passing: Object.freeze([
      createDataHubColumnGroup({
        label: "GENERAL",
        icon: GENERAL_GROUP_ICON_MARKUP,
        iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
        iconClassName: "stats-table__group-header-icon--general-material",
        columns: ROOKIES_IDENTITY_COLUMNS,
        groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.GENERAL,
        columnIconColor: SHARED_COLUMN_ICON_COLORS.GENERAL,
      }),
    ]),
    rushing: Object.freeze([
      createDataHubColumnGroup({
        label: "GENERAL",
        icon: GENERAL_GROUP_ICON_MARKUP,
        iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
        iconClassName: "stats-table__group-header-icon--general-material",
        columns: ROOKIES_IDENTITY_COLUMNS,
        groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.GENERAL,
        columnIconColor: SHARED_COLUMN_ICON_COLORS.GENERAL,
      }),
    ]),
    receiving: Object.freeze([
      createDataHubColumnGroup({
        label: "GENERAL",
        icon: GENERAL_GROUP_ICON_MARKUP,
        iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
        iconClassName: "stats-table__group-header-icon--general-material",
        columns: ROOKIES_IDENTITY_COLUMNS,
        groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.GENERAL,
        columnIconColor: SHARED_COLUMN_ICON_COLORS.GENERAL,
      }),
    ]),
  }),
});

const BASE_COLUMN_GROUPS = Object.freeze({
  overview: Object.freeze([
    createDataHubColumnGroup({
      label: "INFO",
      icon: CURRENT_INFO_GROUP_ICON,
      columns: ["TM", "AGE"],
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.INFO,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.INFO,
    }),
    createDataHubColumnGroup({
      label: "FANTASY",
      icon: FANTASY_GROUP_ICON_MARKUP,
      iconClassName: "stats-table__group-header-icon--fantasy-material",
      columns: ["FPTS", "PPG"],
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.FANTASY,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.FANTASY,
    }),
    createDataHubColumnGroup({
      label: "OVERVIEW STATS",
      icon: OVERVIEW_STATS_GROUP_ICON_MARKUP,
      iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
      iconClassName: "stats-table__group-header-icon--overview-stats-material",
      // Overview total touchdowns follows YPG(t); TDS% stays last in this group.
      columns: ["G", "SNP%", "YDS(t)", "YPG(t)", "TD(t)", "OPP", "IMP", "IMP/OPP", "TDS%"],
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.OVERVIEW_STATS,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.OVERVIEW_STATS,
    }),
    createDataHubColumnGroup({
      label: "CEILING & CONSISTENCY",
      icon: CURRENT_CEILING_GROUP_ICON,
      iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
      iconClassName: "stats-table__group-header-icon--ceiling-material",
      // Stats overview ceiling group:
      // mirrors the Passing/Rushing/Receiving group so default overview keeps
      // FPOE, consistency, and ceiling under the same header treatment.
      columns: ["FPOE", "CSTY%", "CL"],
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.CEILING,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.CEILING,
    }),
  ]),
  passing: Object.freeze([
    createDataHubColumnGroup({
      label: "INFO",
      icon: CURRENT_INFO_GROUP_ICON,
      columns: ["TM", "AGE", "G"],
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.INFO,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.INFO,
    }),
    createDataHubColumnGroup({
      label: "FANTASY",
      icon: FANTASY_GROUP_ICON_MARKUP,
      iconClassName: "stats-table__group-header-icon--fantasy-material",
      columns: ["FPTS", "PPG"],
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.FANTASY,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.FANTASY,
    }),
    createDataHubColumnGroup({
      label: "PASSING PRODUCTION",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.Crosshair,
      columns: ["paATT", "CMP", "paYDS", "paTD", "pa1D", "SAC", "INT"],
      groupIconColor: PASSING_GROUP_HEADER_ICON_COLORS.PASSING_PRODUCTION,
      columnIconColor: PASSING_COLUMN_ICON_COLORS.PASSING_PRODUCTION,
    }),
    createDataHubColumnGroup({
      label: "PASSING EFFICIENCY",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.Sparkle,
      columns: ["CMP%", "paRTG", "EPA/DB", "CPOE", "TTT", "PRS%", "DP%", "paYPG", "pIMP/A"],
      groupIconColor: PASSING_GROUP_HEADER_ICON_COLORS.PASSING_EFFICIENCY,
      columnIconColor: PASSING_COLUMN_ICON_COLORS.PASSING_EFFICIENCY,
    }),
    createDataHubColumnGroup({
      label: "RUSHING",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.Tractor,
      columns: ["ruYDS", "ruTD", "CAR", "YPC"],
      groupIconColor: PASSING_GROUP_HEADER_ICON_COLORS.RUSHING,
      columnIconColor: PASSING_COLUMN_ICON_COLORS.RUSHING,
    }),
    createDataHubColumnGroup({
      label: "GENERAL PROD. & EFF.",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.ChartNoAxesCombined,
      columns: ["YDS(t)", "TD(t)", "FUM", "IMP/G", "IMP/OPP", "TDS%"],
      groupIconColor: PASSING_GROUP_HEADER_ICON_COLORS.GENERAL_PROD_EFF,
      columnIconColor: PASSING_COLUMN_ICON_COLORS.GENERAL_PROD_EFF,
    }),
    createDataHubColumnGroup({
      label: "CEILING & CONSISTENCY",
      icon: CURRENT_CEILING_GROUP_ICON,
      iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
      iconClassName: "stats-table__group-header-icon--ceiling-material",
      columns: ["FPOE", "CSTY%", "CL"],
      groupIconColor: PASSING_GROUP_HEADER_ICON_COLORS.CEILING,
      columnIconColor: PASSING_COLUMN_ICON_COLORS.CEILING,
    }),
  ]),
  rushing: Object.freeze([
    createDataHubColumnGroup({
      label: "INFO",
      icon: CURRENT_INFO_GROUP_ICON,
      columns: ["TM", "AGE", "G"],
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.INFO,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.INFO,
    }),
    createDataHubColumnGroup({
      label: "FANTASY",
      icon: FANTASY_GROUP_ICON_MARKUP,
      iconClassName: "stats-table__group-header-icon--fantasy-material",
      columns: ["FPTS", "PPG"],
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.FANTASY,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.FANTASY,
    }),
    createDataHubColumnGroup({
      label: "RUSHING PRODUCTION",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.Tractor,
      columns: ["CAR", "ruYDS", "ruTD", "ru1D", "MTF", "YCO", "RYOE"],
      groupIconColor: RUSHING_GROUP_HEADER_ICON_COLORS.RUSHING_PRODUCTION,
      columnIconColor: RUSHING_COLUMN_ICON_COLORS.RUSHING_PRODUCTION,
    }),
    createDataHubColumnGroup({
      label: "RUSHING EFFICIENCY",
      icon: CURRENT_ADV_RUSHING_GROUP_ICON,
      columns: ["SNP%", "YPC", "ELU", "MTF/A", "YCO/A", "EXPLSV%", "ruYPG"],
      groupIconColor: RUSHING_GROUP_HEADER_ICON_COLORS.RUSHING_EFFICIENCY,
      columnIconColor: RUSHING_COLUMN_ICON_COLORS.RUSHING_EFFICIENCY,
    }),
    createDataHubColumnGroup({
      label: "RECEIVING",
      icon: RECEIVING_EFFICIENCY_GROUP_ICON_MARKUP,
      iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
      iconClassName: "stats-table__group-header-icon--receiving-composite-material",
      columns: ["REC", "recYDS", "recTD", "YPRR", "TS%", "TGT", "YAC", "rec1D"],
      groupIconColor: RUSHING_GROUP_HEADER_ICON_COLORS.RECEIVING,
      columnIconColor: RUSHING_COLUMN_ICON_COLORS.RECEIVING,
    }),
    createDataHubColumnGroup({
      label: "GENERAL PROD. & EFF.",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.ChartNoAxesCombined,
      columns: ["YDS(t)", "TD(t)", "FUM", "IMP/G", "IMP/OPP", "TDS%"],
      groupIconColor: RUSHING_GROUP_HEADER_ICON_COLORS.GENERAL_PROD_EFF,
      columnIconColor: RUSHING_COLUMN_ICON_COLORS.GENERAL_PROD_EFF,
    }),
    createDataHubColumnGroup({
      label: "CEILING & CONSISTENCY",
      icon: CURRENT_CEILING_GROUP_ICON,
      iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
      iconClassName: "stats-table__group-header-icon--ceiling-material",
      columns: ["FPOE", "CSTY%", "CL"],
      groupIconColor: RUSHING_GROUP_HEADER_ICON_COLORS.CEILING,
      columnIconColor: RUSHING_COLUMN_ICON_COLORS.CEILING,
    }),
  ]),
  receiving: Object.freeze([
    createDataHubColumnGroup({
      label: "INFO",
      icon: CURRENT_INFO_GROUP_ICON,
      columns: ["TM", "AGE", "G"],
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.INFO,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.INFO,
    }),
    createDataHubColumnGroup({
      label: "FANTASY",
      icon: FANTASY_GROUP_ICON_MARKUP,
      iconClassName: "stats-table__group-header-icon--fantasy-material",
      columns: ["FPTS", "PPG"],
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.FANTASY,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.FANTASY,
    }),
    createDataHubColumnGroup({
      label: "RECEIVING PRODUCTION",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.TrendingUp,
      columns: ["TGT", "REC", "recYDS", "recTD", "rec1D", "RR", "RZ Tgt"],
      groupIconColor: RECEIVING_GROUP_HEADER_ICON_COLORS.RECEIVING_PRODUCTION,
      columnIconColor: RECEIVING_COLUMN_ICON_COLORS.RECEIVING_PRODUCTION,
    }),
    createDataHubColumnGroup({
      label: "RECEIVING EFFICIENCY",
      icon: RECEIVING_EFFICIENCY_GROUP_ICON_MARKUP,
      iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
      iconClassName: "stats-table__group-header-icon--receiving-composite-material",
      columns: ["TS%", "YPRR", "TPRR", "1DRR", "recYPG", "AY%", "YAC", "YPR"],
      groupIconColor: RECEIVING_GROUP_HEADER_ICON_COLORS.RECEIVING_EFFICIENCY,
      columnIconColor: RECEIVING_COLUMN_ICON_COLORS.RECEIVING_EFFICIENCY,
    }),
    createDataHubColumnGroup({
      label: "RUSHING",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.Tractor,
      columns: ["CAR", "ruYDS", "ruTD", "YPC"],
      groupIconColor: RECEIVING_GROUP_HEADER_ICON_COLORS.RUSHING,
      columnIconColor: RECEIVING_COLUMN_ICON_COLORS.RUSHING,
    }),
    createDataHubColumnGroup({
      label: "GENERAL PROD. & EFF.",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.ChartNoAxesCombined,
      columns: ["SNP%", "IMP/G", "YDS(t)", "TD(t)", "FUM", "IMP/OPP", "TDS%"],
      groupIconColor: RECEIVING_GROUP_HEADER_ICON_COLORS.GENERAL_PROD_EFF,
      columnIconColor: RECEIVING_COLUMN_ICON_COLORS.GENERAL_PROD_EFF,
    }),
    createDataHubColumnGroup({
      label: "CEILING & CONSISTENCY",
      icon: CURRENT_CEILING_GROUP_ICON,
      iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
      iconClassName: "stats-table__group-header-icon--ceiling-material",
      columns: ["FPOE", "CSTY%", "CL"],
      groupIconColor: RECEIVING_GROUP_HEADER_ICON_COLORS.CEILING,
      columnIconColor: RECEIVING_COLUMN_ICON_COLORS.CEILING,
    }),
  ]),
});
// DataHub 2026 Passing (QB) Stats: replace only the requested column lists,
// inheriting the existing header icons/colors and retaining the 2025 schema.
const STATS_PASSING_GROUP_COLUMNS_2026 = Object.freeze({
  "PASSING PRODUCTION": Object.freeze([
    "paATT", "CMP", "paYDS", "paTD", "pa1D", "EPA", "SAC", "INT", "DB",
  ]),
  "PASSING EFFICIENCY": Object.freeze([
    // Keep the 2026 table and its Focus/Sort menus in the requested QB order.
    "CMP%", "paRTG", "EPA/DB", "CPOE", "TTT", "PRS%", "BLTZ%", "DP%", "AY/A", "paYPG", "pIMP/A", "TmPa%",
  ]),
  RUSHING: Object.freeze(["ruYDS", "ruTD", "CAR", "YPC", "CAR/G"]),
});
const STATS_PASSING_COLUMN_GROUPS_2026 = Object.freeze(BASE_COLUMN_GROUPS.passing.map((group) => Object.freeze({
  ...group,
  columns: STATS_PASSING_GROUP_COLUMNS_2026[group.label] || group.columns,
})));
// Derive the QB columns from the groups to keep order and group spans aligned.
const STATS_PASSING_COLUMNS_2026 = Object.freeze([
  "RK", "PLAYER", "POS",
  ...STATS_PASSING_COLUMN_GROUPS_2026.flatMap((group) => group.columns),
]);
// The Passing table gives QB1 to the highest deep pass rate in each period.
const PASSING_TABLE_HIGHER_IS_BETTER = Object.freeze(["DP%"]);

// DataHub 2026 Rushing (RB) Stats: copy the group metadata/colors and replace
// only the requested column lists. The historical/shared schema stays intact.
const STATS_RUSHING_GROUP_COLUMNS_2026 = Object.freeze({
  "RUSHING PRODUCTION": Object.freeze([
    "CAR", "ruYDS", "ruTD", "ru1D", "MTF", "YCO", "RYOE", "YBC", "SNP%", "RZ Att", "GL Att",
  ]),
  "RUSHING EFFICIENCY": Object.freeze([
    "YPC", "ELU", "MTF/A", "YCO/A", "EXPLSV%", "RYOE/A", "YBC/A", "ruYPG", "CAR/G",
  ]),
  RECEIVING: Object.freeze([
    // 2026 RB Stats: insert the route/catch rates beside their source stats,
    // then finish the Receiving group with per-game yards and yard share.
    "REC", "recYDS", "recTD", "YPRR", "TS%", "TPRR", "TGT", "TGT/G", "YAC", "YACR", "rec1D", "recYPG", "recYS%",
  ]),
});
const STATS_RUSHING_COLUMN_GROUPS_2026 = Object.freeze(BASE_COLUMN_GROUPS.rushing.map((group) => Object.freeze({
  ...group,
  columns: STATS_RUSHING_GROUP_COLUMNS_2026[group.label] || group.columns,
})));
// Derive the scrollable column order from its groups so both header rows agree;
// RK/PLAYER/POS retain the existing frozen General pane and its sizing/icons.
const STATS_RUSHING_COLUMNS_2026 = Object.freeze([
  "RK", "PLAYER", "POS",
  ...STATS_RUSHING_COLUMN_GROUPS_2026.flatMap((group) => group.columns),
]);

// Current-season W/T Stats owns these exact production/efficiency orders.
// Deriving the columns from the groups keeps spans aligned while leaving the
// archived 2025, Rookies, and RB schemas unchanged.
const STATS_RECEIVING_GROUP_COLUMNS_2026 = Object.freeze({
  "RECEIVING PRODUCTION": Object.freeze([
    "TGT", "REC", "recYDS", "recTD", "rec1D", "YAC", "RR", "RZ Tgt", "10+ Tgt", "AY",
  ]),
  "RECEIVING EFFICIENCY": Object.freeze([
    "TS%", "YPRR", "TPRR", "1DRR", "recYPG", "TGT/G", "recIMP/R",
    // W/T-only addition: reception market share sits immediately before yard share.
    "YACR", "AY%", "AY/Tgt", "YPR", "REC/G", "RECS%", "recYS%", "recTDS%",
  ]),
});
const STATS_RECEIVING_COLUMN_GROUPS_2026 = Object.freeze(BASE_COLUMN_GROUPS.receiving.map((group) => Object.freeze({
  ...group,
  columns: STATS_RECEIVING_GROUP_COLUMNS_2026[group.label] || group.columns,
})));
const STATS_RECEIVING_COLUMNS_2026 = Object.freeze([
  "RK", "PLAYER", "POS",
  ...STATS_RECEIVING_COLUMN_GROUPS_2026.flatMap((group) => group.columns),
]);

function createRookiesDraftGroup({
  columns = ROOKIES_DRAFT_WITH_AGE_COLUMNS,
  formatFamily = null,
} = {}) {
  return createDataHubColumnGroup({
    // Rookies Draft group:
    // targets the rookie-tab tables and owns only team/age/draft-capital
    // columns, letting the Prospect Ranks columns move into their own group.
    label: "DRAFT",
    icon: ROOKIE_DRAFT_GROUP_ICON_MARKUP,
    iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
    iconClassName: "stats-table__group-header-icon--material-filled stats-table__group-header-icon--rookie-draft",
    columns,
    groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.INFO,
    columnIconColor: SHARED_COLUMN_ICON_COLORS.INFO,
    columnIconColors: {
      TM: ROOKIES_DRAFT_PICK_COLUMN_ICON_COLOR,
      AGE: ROOKIES_DRAFT_PICK_COLUMN_ICON_COLOR,
    },
    formatFamily,
  });
}

function createRookiesProspectRanksGroup({ formatFamily = null } = {}) {
  return createDataHubColumnGroup({
    // Rookies Prospect Ranks group:
    // isolates tier, overall/position rank, and grade so every Rookies table
    // can share the requested Prospect Ranks label and ordering.
    label: "PROSPECT RANKS",
    icon: PROSPECT_RANKS_GROUP_ICON_MARKUP,
    iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
    iconClassName: "stats-table__group-header-icon--prospect-ranks",
    columns: ROOKIES_PROSPECT_RANK_COLUMNS,
    groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.FANTASY,
    columnIconColor: SHARED_COLUMN_ICON_COLORS.FANTASY,
    formatFamily,
  });
}

const ROOKIES_CAREER_SCROLL_GROUPS = Object.freeze({
  overview: Object.freeze([
    createRookiesDraftGroup({
      columns: ROOKIES_DRAFT_COLUMNS,
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.PROSPECT,
    }),
    createRookiesProspectRanksGroup({
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.PROSPECT,
    }),
    createDataHubColumnGroup({
      label: "INFO",
      icon: CURRENT_INFO_GROUP_ICON,
      columns: ROOKIES_OVERVIEW_INFO_COLUMNS,
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.INFO,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.INFO,
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.INFO,
    }),
    createDataHubColumnGroup({
      label: "CAREER TOTALS",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.ChartNoAxesCombined,
      columns: ROOKIES_CAREER_TOTAL_COLUMNS,
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.OVERVIEW_STATS,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.OVERVIEW_STATS,
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.CAREER_TOTALS,
    }),
  ]),
  passing: Object.freeze([
    createRookiesDraftGroup({
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.PROSPECT,
    }),
    createRookiesProspectRanksGroup({
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.PROSPECT,
    }),
    createDataHubColumnGroup({
      label: "CAREER TOTALS (PA+RU)",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.ChartNoAxesCombined,
      columns: ROOKIES_CAREER_TOTAL_COLUMNS,
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.OVERVIEW_STATS,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.OVERVIEW_STATS,
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.CAREER_TOTALS,
    }),
    createDataHubColumnGroup({
      label: "PASSING PRODUCTION",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.Crosshair,
      columns: ["paATT", "CMP", "paYDS", "paTD", "pa1D", "pIMP", "INT", "SAC"],
      groupIconColor: PASSING_GROUP_HEADER_ICON_COLORS.PASSING_PRODUCTION,
      columnIconColor: PASSING_COLUMN_ICON_COLORS.PASSING_PRODUCTION,
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.PASSING_PRODUCTION,
    }),
    createDataHubColumnGroup({
      label: "PASSING EFFICIENCY",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.Sparkle,
      // Rookies Passing Efficiency:
      // ATT belongs only in Passing Production, so this group starts at CMP%
      // and no longer repeats the same source attempts column under an alias.
      columns: ["CMP%", "YPA", "pIMP/ATT"],
      groupIconColor: PASSING_GROUP_HEADER_ICON_COLORS.PASSING_EFFICIENCY,
      columnIconColor: PASSING_COLUMN_ICON_COLORS.PASSING_EFFICIENCY,
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.PASSING_EFFICIENCY,
    }),
    createDataHubColumnGroup({
      label: "RUSHING",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.Tractor,
      columns: ["ruYDS", "ruTD", "CAR", "YPC"],
      groupIconColor: PASSING_GROUP_HEADER_ICON_COLORS.RUSHING,
      columnIconColor: PASSING_COLUMN_ICON_COLORS.RUSHING,
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.RUSHING,
    }),
    createDataHubColumnGroup({
      label: "INFO",
      icon: CURRENT_INFO_GROUP_ICON,
      columns: ["CFB", "HT", "WT", "40dsh"],
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.INFO,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.INFO,
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.INFO,
    }),
  ]),
  rushing: Object.freeze([
    createRookiesDraftGroup({
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.PROSPECT,
    }),
    createRookiesProspectRanksGroup({
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.PROSPECT,
    }),
    createDataHubColumnGroup({
      label: "CAREER TOTALS (RU+REC)",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.ChartNoAxesCombined,
      columns: ROOKIES_CAREER_TOTAL_COLUMNS,
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.OVERVIEW_STATS,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.OVERVIEW_STATS,
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.CAREER_TOTALS,
    }),
    createDataHubColumnGroup({
      label: "RUSHING PRODUCTION",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.Tractor,
      columns: ["CAR", "ruYDS", "ruTD", "ru1D", "MTF", "YCO"],
      groupIconColor: RUSHING_GROUP_HEADER_ICON_COLORS.RUSHING_PRODUCTION,
      columnIconColor: RUSHING_COLUMN_ICON_COLORS.RUSHING_PRODUCTION,
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.RUSHING_PRODUCTION,
    }),
    createDataHubColumnGroup({
      label: "RUSHING EFFICIENCY",
      icon: CURRENT_ADV_RUSHING_GROUP_ICON,
      columns: ["YPC", "MTF/A", "YCO/A", "EXPLSV%"],
      groupIconColor: RUSHING_GROUP_HEADER_ICON_COLORS.RUSHING_EFFICIENCY,
      columnIconColor: RUSHING_COLUMN_ICON_COLORS.RUSHING_EFFICIENCY,
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.RUSHING_EFFICIENCY,
    }),
    createDataHubColumnGroup({
      label: "RECEIVING",
      icon: RECEIVING_EFFICIENCY_GROUP_ICON_MARKUP,
      iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
      iconClassName: "stats-table__group-header-icon--receiving-composite-material",
      columns: ["TGT", "REC", "recYDS", "recTD"],
      groupIconColor: RUSHING_GROUP_HEADER_ICON_COLORS.RECEIVING,
      columnIconColor: RUSHING_COLUMN_ICON_COLORS.RECEIVING,
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.RECEIVING,
    }),
    createDataHubColumnGroup({
      label: "INFO",
      icon: CURRENT_INFO_GROUP_ICON,
      columns: ["CFB", "HT", "WT", "40dsh"],
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.INFO,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.INFO,
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.INFO,
    }),
  ]),
  receiving: Object.freeze([
    createRookiesDraftGroup({
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.PROSPECT,
    }),
    createRookiesProspectRanksGroup({
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.PROSPECT,
    }),
    createDataHubColumnGroup({
      label: "CAREER TOTALS (REC+RU)",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.ChartNoAxesCombined,
      columns: ROOKIES_CAREER_TOTAL_COLUMNS,
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.OVERVIEW_STATS,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.OVERVIEW_STATS,
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.CAREER_TOTALS,
    }),
    createDataHubColumnGroup({
      label: "RECEIVING PRODUCTION",
      icon: DATAHUB_LUCIDE_ICON_MARKUP.TrendingUp,
      columns: ["TGT", "REC", "recYDS", "recTD", "rec1D", "RR", "YAC", "AY"],
      groupIconColor: RECEIVING_GROUP_HEADER_ICON_COLORS.RECEIVING_PRODUCTION,
      columnIconColor: RECEIVING_COLUMN_ICON_COLORS.RECEIVING_PRODUCTION,
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.RECEIVING_PRODUCTION,
    }),
    createDataHubColumnGroup({
      label: "RECEIVING EFFICIENCY",
      icon: RECEIVING_EFFICIENCY_GROUP_ICON_MARKUP,
      iconViewBox: DATAHUB_MATERIAL_SYMBOL_VIEW_BOX,
      iconClassName: "stats-table__group-header-icon--receiving-composite-material",
      columns: ["YPR", "YPRR", "1DRR", "IMP/RR", "TGT%", "tgtQBR", "CTST%", "DROP%"],
      groupIconColor: RECEIVING_GROUP_HEADER_ICON_COLORS.RECEIVING_EFFICIENCY,
      columnIconColor: RECEIVING_COLUMN_ICON_COLORS.RECEIVING_EFFICIENCY,
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.RECEIVING_EFFICIENCY,
    }),
    createDataHubColumnGroup({
      label: "INFO",
      icon: CURRENT_INFO_GROUP_ICON,
      columns: ["CFB", "HT", "WT", "40dsh"],
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.INFO,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.INFO,
      formatFamily: ROOKIE_CAREER_FORMATTING_FAMILIES.INFO,
    }),
  ]),
});

const PAGE_VIEW_COLUMN_GROUPS = Object.freeze({
  stats: BASE_COLUMN_GROUPS,
  "adp-values": createCategoryMap(TRADE_VALUES_CATEGORY_KEYS, [
    createDataHubColumnGroup({
      label: "INFO",
      icon: CURRENT_INFO_GROUP_ICON,
      columns: ["TM", "AGE"],
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.INFO,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.INFO,
    }),
    createDataHubColumnGroup({
      label: "FANTASY",
      icon: FANTASY_GROUP_ICON_MARKUP,
      iconClassName: "stats-table__group-header-icon--fantasy-material",
      columns: ["FPTS", "PPG"],
      groupIconColor: SHARED_GROUP_HEADER_ICON_COLORS.FANTASY,
      columnIconColor: SHARED_COLUMN_ICON_COLORS.FANTASY,
    }),
    createDataHubColumnGroup({
      label: "1QB",
      // Trade Values market groups:
      // keep 1QB and SFLX on separate group-header icons so each market lane
      // can evolve independently without changing the column-header icons.
      icon: TRADE_VALUES_ONE_QB_GROUP_ICON,
      columns: ONE_QB_MARKET_DATA_COLUMNS,
      groupIconColor: "#74efff",
      columnIconColor: "#74efff",
    }),
    createDataHubColumnGroup({
      label: "SFLX",
      icon: TRADE_VALUES_SFLX_GROUP_ICON,
      columns: SFLX_MARKET_DATA_COLUMNS,
      groupIconColor: "#d97dff",
      columnIconColor: "#d97dff",
    }),
  ]),
  "rookies-career": ROOKIES_CAREER_SCROLL_GROUPS,
  "rookies-trade": createCategoryMap(ROOKIES_TRADE_CATEGORY_KEYS, [
    createRookiesDraftGroup(),
    createRookiesProspectRanksGroup(),
    createDataHubColumnGroup({
      label: "1QB",
      icon: TRADE_VALUES_ONE_QB_GROUP_ICON,
      columns: ONE_QB_MARKET_DATA_COLUMNS,
      groupIconColor: "#74efff",
      columnIconColor: "#74efff",
    }),
    createDataHubColumnGroup({
      label: "SFLX",
      icon: TRADE_VALUES_SFLX_GROUP_ICON,
      columns: SFLX_MARKET_DATA_COLUMNS,
      groupIconColor: "#d97dff",
      columnIconColor: "#d97dff",
    }),
  ]),
});

function createCategoryMap(keys, value) {
  return Object.freeze(
    keys.reduce((map, key) => {
      map[key] = cloneSharedCategoryValue(value);
      return map;
    }, {}),
  );
}

function cloneSharedCategoryValue(value) {
  if (Array.isArray(value)) {
    return value.map((entry) => (
      typeof entry === "object" && entry !== null
        ? {
          ...entry,
          columns: Array.isArray(entry.columns) ? [...entry.columns] : entry.columns,
          columnIconColors: entry.columnIconColors ? { ...entry.columnIconColors } : entry.columnIconColors,
        }
        : entry
    ));
  }
  return value;
}

function getStatsQualifierConfig(category = VIEW_FILTER_CONFIGS.stats.defaultCategory) {
  return STATS_QUALIFIER_CONFIGS[category] || STATS_QUALIFIER_CONFIGS.overview;
}

function createDefaultStatsQualifierState(category = VIEW_FILTER_CONFIGS.stats.defaultCategory, season = "2026") {
  const config = getStatsQualifierConfig(category);
  return {
    qualifierStat: config.defaultStat,
    qualifierThreshold: season === "2026"
      ? get2026QualifierOptions(config.defaultStat).find((option) => option.isDefault).value
      : String(config.defaultThreshold),
    // Overview starts unfiltered in both seasons; category-specific defaults stay intact.
    showAll: Boolean(config.defaultShowAll),
    team: "",
    teams: [],
  };
}

function createDefaultTradeEntityFilterState() {
  return {
    vets: true,
    rookies: true,
    picks: true,
  };
}

function createDefaultTradeMarketColumnFilterState() {
  return {
    ktc: true,
    adp: true,
  };
}

function isDataHubStatsFamilyView(pageView = state.activePageView) {
  return DATAHUB_STATS_FAMILY_VIEWS.has(pageView);
}

function isDataHubTradeFamilyView(pageView = state.activePageView) {
  return DATAHUB_TRADE_FAMILY_VIEWS.has(pageView);
}

function isDataHubRookiesCareerView(pageView = state.activePageView) {
  return pageView === "rookies-career";
}

function isDataHubRookiesTradeView(pageView = state.activePageView) {
  return pageView === "rookies-trade";
}

function isDataHubRookiesView(pageView = state.activePageView) {
  return isDataHubRookiesCareerView(pageView) || isDataHubRookiesTradeView(pageView);
}

function isRookieProspectRankColumn(columnName) {
  return columnName === RK_COLUMN && isDataHubRookiesView();
}

function isFormattedDataHubColumn(columnName) {
  // Rookies RK heat:
  // the Prospect Ranks RK column is formatted from OVR-RK values, while
  // legacy non-Rookies RK remains the plain rendered row-order column.
  return !NON_FORMATTED_COLUMNS.has(columnName) || isRookieProspectRankColumn(columnName);
}

function getActiveRookiesSubview() {
  return state.activeRookiesSubview === "rookies-trade"
    ? "rookies-trade"
    : "rookies-career";
}

function getStickyColumnCount(pageView = state.activePageView, category = state.activeCategory) {
  if (pageView === "rookies-career") {
    // Rookie career sticky identity:
    // TM now scrolls inside Draft and Gs lives in Career Totals, so
    // all rookie career categories freeze only index, player, and position.
    return 3;
  }

  return 3;
}

function resetStatsQualifierDefaultsForCategory(category = state.activeCategory) {
  const defaults = createDefaultStatsQualifierState(category, state.statsSeason);
  state.statsFilters.qualifierStat = defaults.qualifierStat;
  state.statsFilters.qualifierThreshold = defaults.qualifierThreshold;
  state.statsFilters.showAll = defaults.showAll;
}

// Resolve the selected tier against loaded-week metadata each time we render or
// filter. 2025 keeps its existing full-season thresholds and selection behavior.
function getStatsQualifierOptions(category = state.activeCategory, qualifierStat = state.statsFilters.qualifierStat) {
  if (state.statsSeason === "2026") {
    return get2026QualifierOptions(qualifierStat, getStatsTableQualifierWeeks());
  }
  return (getStatsQualifierConfig(category).stats?.[qualifierStat] || []).map((threshold) => ({
    value: String(threshold),
    threshold,
    label: formatQualifierThresholdLabel(qualifierStat, threshold),
  }));
}

function getDefaultThresholdForStat(category = state.activeCategory, qualifierStat = state.statsFilters.qualifierStat) {
  const options = getStatsQualifierOptions(category, qualifierStat);
  return (options.find((option) => option.isDefault) || options[0])?.value || "";
}

function isAllowedStatsQualifierStat(category = state.activeCategory, qualifierStat = state.statsFilters.qualifierStat) {
  const config = getStatsQualifierConfig(category);
  return Object.prototype.hasOwnProperty.call(config.stats, qualifierStat);
}

function formatQualifierThresholdLabel(qualifierStat, threshold) {
  return qualifierStat === "SNP%" ? `${threshold}%` : String(threshold);
}

function getSelectedStatsTeams() {
  // DataHub Stats team multi-select:
  // supports the new `teams` array while tolerating any legacy single-team
  // value until the next sync writes the normalized state.
  const rawTeams = Array.isArray(state.statsFilters.teams)
    ? state.statsFilters.teams
    : [state.statsFilters.team];
  return [...new Set(
    rawTeams
      .map((team) => String(team || "").trim())
      .filter(Boolean),
  )];
}

function setSelectedStatsTeams(teams) {
  // DataHub Stats team multi-select:
  // all team filtering reads from this array; the legacy string is cleared so
  // old single-team state cannot fight the current multi-select menu.
  state.statsFilters.teams = [...new Set(
    (Array.isArray(teams) ? teams : [teams])
      .map((team) => String(team || "").trim())
      .filter(Boolean),
  )];
  state.statsFilters.team = "";
}

function syncSelectedStatsTeamsToOptions(options) {
  const validTeams = new Set(options.map((option) => option.value).filter(Boolean));
  setSelectedStatsTeams(getSelectedStatsTeams().filter((team) => validTeams.has(team)));
}

function getDataHubTeamOptions() {
  const sourceRows = getDataHubStatsRowsForSeason();
  const uniqueTeams = [...new Set(
    sourceRows
      .map((row) => String(row.TM || "").trim())
      .filter((team) => team && team !== "NA"),
  )].sort();

  return [
    { value: "", label: "All Teams" },
    ...uniqueTeams.map((team) => ({ value: team, label: team })),
  ];
}

function getDataHubControlTeamLogoSrc(team) {
  const teamKey = String(team || "FA").trim().toUpperCase() || "FA";
  const normalizedKey = DATAHUB_CONTROL_TEAM_LOGO_KEY_MAP[teamKey] || teamKey.toLowerCase();
  return `../assets/NFL_logos_svg/${normalizedKey}.svg`;
}

function getTradeEntityExperience(...values) {
  for (const value of values) {
    const normalizedValue = String(value ?? "").trim();
    if (!normalizedValue || normalizedValue.toUpperCase() === "NA" || normalizedValue.toUpperCase() === "#N/A") {
      continue;
    }

    const parsedValue = Number(normalizedValue);
    if (Number.isFinite(parsedValue)) {
      return parsedValue;
    }
  }

  return null;
}

function getTradeEntityBucket(pos, primaryExperience, fallbackExperience) {
  if (String(pos || "").trim().toUpperCase() === "RDP") {
    return "pick";
  }

  const experience = getTradeEntityExperience(primaryExperience, fallbackExperience);
  return experience === 0 ? "rookie" : "vet";
}

// Trade Values visibility/entity controls:
// keep the adp-values-only toggle row mirrored across both control mounts so
// market columns and entity buckets can be controlled without touching Stats.
function syncTradeEntityControls(mount) {
  if (!mount.tradeEntityRow) {
    return;
  }

  const isTradeValuesView = state.activePageView === "adp-values";
  mount.tradeEntityRow.hidden = !isTradeValuesView;
  if (!isTradeValuesView) {
    return;
  }

  mount.tradeMarketToggles.forEach((button) => {
    const filterKey = button.dataset.tradeMarketToggle;
    const isActive = Boolean(state.tradeMarketColumnFilters[filterKey]);
    button.setAttribute("aria-pressed", String(isActive));
    button.classList.toggle("is-active", isActive);
  });

  mount.tradeEntityToggles.forEach((button) => {
    const filterKey = button.dataset.tradeEntityToggle;
    const isActive = Boolean(state.tradeEntityFilters[filterKey]);
    button.setAttribute("aria-pressed", String(isActive));
    button.classList.toggle("is-active", isActive);
  });
}

// Rookies subview controls:
// the Rookies top tab owns a dedicated first-row switcher so the page title
// and hero/chart shell stay on one tab while the table swaps between datasets.
function syncRookiesModeControls(mount) {
  if (!mount.rookiesModeRow) {
    return;
  }

  const shouldShow = state.activePageTab === "rookies";
  mount.rookiesModeRow.hidden = !shouldShow;
  if (!shouldShow) {
    return;
  }

  const activeSubview = getActiveRookiesSubview();
  mount.rookiesModeButtons.forEach((button) => {
    const isActive = button.dataset.rookiesSubview === activeSubview;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-selected", String(isActive));
  });
}

// DataHub Stats receiving subfilters:
// mirrors the dedicated Stats page by swapping the Receiving chip into inline
// WR / TE buttons, while always keeping at least one nested filter active.
function resetDataHubReceivingFilters() {
  RECEIVING_SUBFILTER_KEYS.forEach((key) => {
    state.receivingFilters[key] = true;
  });
}

function toggleDataHubReceivingFilter(key) {
  if (!RECEIVING_SUBFILTER_KEYS.includes(key)) {
    return false;
  }

  const isActive = Boolean(state.receivingFilters[key]);
  if (isActive) {
    const activeCount = RECEIVING_SUBFILTER_KEYS.reduce((count, filterKey) => (
      state.receivingFilters[filterKey] ? count + 1 : count
    ), 0);
    if (activeCount <= 1) {
      return false;
    }
  }

  state.receivingFilters[key] = !isActive;
  return true;
}

// ---------------------------------------------------------------------------
// Table formatting and layout invariants.
// ---------------------------------------------------------------------------
// Rookies rank split:
// `index` is the rendered row-order column used only by Rookies identity panes,
// while RK is the Prospect Ranks overall-rank field in Rookies tables.
const INDEX_COLUMN = "index";
const RK_COLUMN = "RK";
const NON_FORMATTED_COLUMNS = new Set([
  INDEX_COLUMN,
  RK_COLUMN,
  "PLAYER",
  "POS",
  "TM",
  "AGE",
  "CFB",
  "HT",
  "WT",
  "G",
  ...BLANK_PLACEHOLDER_COLUMNS,
]);
const NON_SORTABLE_COLUMNS = new Set([INDEX_COLUMN, RK_COLUMN, ...BLANK_PLACEHOLDER_COLUMNS]);
// CSTY% is intentionally absent: higher consistency rates earn better heat tiers.
const INVERTED_COLUMNS = new Set([
  RK_COLUMN,
  "ADP",
  "POS·ADP",
  "1QB ADP",
  "SFLX ADP",
  "1QB DIFF",
  "SFLX DIFF",
  "OVR-RK",
  "RD & PK#",
  "OVR_PK",
  "POS-RK",
  "TIER",
  "40dsh",
  "DROP%",
  "INT",
  "FUM",
  "PRS%",
]);
const NEUTRAL_COLUMNS = new Set(["TTT", "CL"]);
const PPG_COLUMNS = new Set(["PPG"]);
const ROOKIE_DRAFT_COLUMNS = new Set(["RD & PK#", "OVR_PK"]);
const KTC_COLUMNS = new Set(["KTC 1QB", "KTC SFLX"]);
const ADP_COLUMNS = new Set(["1QB ADP", "SFLX ADP", "ADP", "POS·ADP"]);
const DIFF_COLUMNS = new Set(["1QB DIFF", "SFLX DIFF"]);
const PLAYER_COLUMN = "PLAYER";
const FPTS_COLUMN = "FPTS";
const FORMATTING_TOP_RANGE_LIMIT = 160;
// DataHub table performance percentiles: these inclusive lower bounds define
// tiers 1–5 within each column's best 160 values; anything below 25% is tier 0.
const FORMATTING_PERCENTILE_CUTOFFS = Object.freeze([0.25, 0.55, 0.70, 0.85, 0.925]);
const ALL_COLUMNS = [...new Set([
  ...Object.values(STATS_COLUMN_SETS).flat(),
  ...STATS_RUSHING_COLUMNS_2026,
  ...STATS_PASSING_COLUMNS_2026,
  ...STATS_RECEIVING_COLUMNS_2026,
  ...Object.values(ROOKIES_CAREER_COLUMN_SETS).flat(),
  ...ROOKIES_TRADE_COLUMN_SET,
  ...HIDDEN_ROOKIE_RANK_COLUMNS,
  ...MARKET_DATA_COLUMNS,
  "VALUE",
  "ADP",
  "POS·ADP",
  // Hidden Stats qualifier fields:
  // keep these source columns on the normalized row object even when they are
  // not visible in the table so the new minimum qualifier controls can filter
  // against the original season CSV values.
  "GM_P",
  "DB",
])];
const COMPACT_SCROLL_COLUMN_SCALE = 1.3;
const DEFAULT_COLUMN_WIDTH = 94;
const DEFAULT_COMPACT_COLUMN_WIDTH = 58;
// DataHub table-view defaults:
// each real content view owns its own baseline sort so switching between the
// Stats grid and the Trade Values & ADP grid immediately lands on the intended
// primary metric for that specific table.
const DEFAULT_SORT_BY_VIEW = Object.freeze({
  stats: Object.freeze({
    column: "FPTS",
    direction: "desc",
  }),
  "adp-values": Object.freeze({
    column: "KTC SFLX",
    direction: "desc",
  }),
  "rookies-career": Object.freeze({
    column: "RK",
    direction: "asc",
  }),
  "rookies-trade": Object.freeze({
    // Rookie trade view default sort:
    // ADP is the requested landing sort for this subview, and because lower
    // ADP is better it should open in ascending order on first render.
    column: "SFLX ADP",
    direction: "asc",
  }),
});
const LOWER_IS_BETTER_SORT_COLUMNS = new Set([
  RK_COLUMN,
  "AGE",
  "OVR-RK",
  "RD & PK#",
  "OVR_PK",
  "POS-RK",
  "TIER",
  "40dsh",
  "ADP",
  "POS·ADP",
  "1QB ADP",
  "SFLX ADP",
  "1QB DIFF",
  "SFLX DIFF",
  "DROP%",
  "TTT",
  "PRS%",
  "SAC",
  "INT",
  "FUM",
]);
const TEXT_SORT_COLUMNS = new Set(["PLAYER", "POS", "TM", "CFB", "HT", "WT"]);
const COLUMN_LABELS = Object.freeze({
  index: "Index",
  "RD & PK#": "RD/PK",
  OVR_PK: "PK#",
});
const GRID_TEXT_COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});
const SORT_ICON_PATHS = Object.freeze({
  ArrowDownWideNarrow: [
    "m3 16 4 4 4-4",
    "M7 20V4",
    "M11 4h10",
    "M11 8h7",
    "M11 12h4",
  ],
  ArrowUpWideNarrow: [
    "m3 8 4-4 4 4",
    "M7 4v16",
    "M11 20h10",
    "M11 16h7",
    "M11 12h4",
  ],
  ArrowDownNarrowWide: [
    "m3 16 4 4 4-4",
    "M7 20V4",
    "M11 4h4",
    "M11 8h7",
    "M11 12h10",
  ],
  ArrowUpNarrowWide: [
    "m3 8 4-4 4 4",
    "M7 4v16",
    "M11 20h4",
    "M11 16h7",
    "M11 12h10",
  ],
});

const CATEGORY_FILTERS = {
  overview: (row) => Boolean(row.POS && row.POS !== "NA"),
  passing: (row, appState) => CATEGORY_FILTERS.qb(row, appState),
  rushing: (row, appState) => CATEGORY_FILTERS.rb(row, appState),
  receiving: (row, appState) =>
    (row.POS === "WR" && appState.receivingFilters.WR) ||
    (row.POS === "TE" && appState.receivingFilters.TE),
  all: (row) => Boolean(row.POS && row.POS !== "NA"),
  qb: (row) => row.POS === "QB",
  rb: (row) => row.POS === "RB",
  wr: (row) => row.POS === "WR",
  te: (row) => row.POS === "TE",
  flx: (row) => row.POS === "RB" || row.POS === "WR" || row.POS === "TE",
};
const RECEIVING_SUBFILTER_KEYS = Object.freeze(["WR", "TE"]);
const TRADE_ENTITY_FILTER_KEYS = Object.freeze(["vets", "rookies", "picks"]);
const TRADE_MARKET_COLUMN_FILTER_KEYS = Object.freeze(["ktc", "adp"]);

const MOBILE_BREAKPOINT = 719;

const COLUMN_WIDTHS = {
  index: 78,
  RK: 78,
  PLAYER: 172,
  POS: 86,
  TM: 82,
  AGE: 78,
  CFB: 120,
  HT: 88,
  WT: 96,
  "40dsh": 86,
  Gs: 72,
  // Rookies prospect columns:
  // these fields appear in the rookies grids only, and get a little extra
  // width so grade/rank values do not feel cramped on either career or trade.
  GRD: 98,
  TIER: 90,
  "OVR-RK": 104,
  // Rookies Draft column widths:
  // these keys still match the raw CSV fields, but the visible headers are now
  // shorter RD/PK and PK#, so the table should not keep the old wide headers.
  "RD & PK#": 96,
  OVR_PK: 78,
  "POS-RK": 100,
  FPTS: 110,
  PPG: 92,
  tYDS: 98,
  tTD: 84,
  "KTC 1QB": 96,
  "KTC SFLX": 96,
  "1QB ADP": 96,
  "SFLX ADP": 100,
  "1QB DIFF": 96,
  "SFLX DIFF": 96,
  VALUE: 100,
  ADP: 92,
  "POS·ADP": 116,
  G: 72,
  "SNP%": 94,
  "YDS(t)": 108,
  "YPG(t)": 102,
  "TD(t)": 88,
  OPP: 90,
  IMP: 88,
  "IMP/OPP": 102,
  "TDS%": 96,
  "CSTY%": 94,
  CL: 86,
  paYDS: 104,
  paTD: 90,
  "CMP%": 92,
  paATT: 96,
  paRTG: 98,
  "EPA/DB": 96,
  CPOE: 94,
  // New QB Stats headers use the same desktop spacing as adjacent passing rates.
  EPA: 94,
  DB: 82,
  "BLTZ%": 96,
  "AY/A": 90,
  "TmPa%": 100,
  CMP: 90,
  YPA: 84,
  paYPG: 96,
  ruYDS: 100,
  ruTD: 88,
  pa1D: 88,
  "IMP/G": 96,
  pIMP: 90,
  "pIMP/A": 96,
  "pIMP/ATT": 98,
  CAR: 88,
  YPC: 88,
  TTT: 88,
  "PRS%": 90,
  "DP%": 90,
  SAC: 82,
  INT: 82,
  FUM: 84,
  FPOE: 92,
  REC: 88,
  recYDS: 104,
  TGT: 88,
  ELU: 88,
  "MTF/A": 92,
  "YCO/A": 92,
  MTF: 86,
  YCO: 86,
  "EXPLSV%": 96,
  ru1D: 86,
  RYOE: 92,
  // 2026 RB additions: reserve enough header/value space in the scrolling pane.
  YBC: 88,
  "RZ Att": 96,
  "GL Att": 96,
  "RYOE/A": 96,
  "YBC/A": 92,
  "CAR/G": 92,
  "TGT/G": 92,
  "REC/G": 92,
  recTD: 88,
  rec1D: 88,
  YAC: 88,
  YACR: 88,
  "TS%": 86,
  YPRR: 88,
  TPRR: 88,
  "1DRR": 88,
  recYPG: 96,
  "RECS%": 96,
  "recYS%": 96,
  // W/T additions reserve space for their literal headers and rate values.
  "recTDS%": 96,
  "10+ Tgt": 98,
  "recIMP/R": 106,
  "AY/Tgt": 92,
  "AY%": 84,
  AY: 84,
  YPR: 84,
  RR: 84,
  "IMP/RR": 96,
  "TGT%": 84,
  tgtQBR: 98,
  "CTST%": 88,
  "DROP%": 88,
  "RZ Tgt": 98,
};

const TRADE_VALUES_COLUMN_WIDTHS = Object.freeze({
  RK: 88,
  PLAYER: 210,
  POS: 96,
  TM: 94,
  AGE: 88,
  FPTS: 126,
  PPG: 108,
  "KTC 1QB": 152,
  "KTC SFLX": 152,
  "1QB ADP": 128,
  "SFLX ADP": 130,
  "1QB DIFF": 118,
  "SFLX DIFF": 120,
});
const ROOKIES_CAREER_COLUMN_WIDTHS = Object.freeze({
  ...COLUMN_WIDTHS,
  // Rookies Draft/Prospect Ranks widths:
  // RK is now a combined overall + position-rank cell, while index keeps the
  // old narrow row-order slot. Career and trade maps share these exact values.
  index: COLUMN_WIDTHS.RK,
  RK: 112,
});
const ROOKIES_TRADE_COLUMN_WIDTHS = Object.freeze({
  ...TRADE_VALUES_COLUMN_WIDTHS,
  index: ROOKIES_CAREER_COLUMN_WIDTHS.index,
  TM: ROOKIES_CAREER_COLUMN_WIDTHS.TM,
  AGE: ROOKIES_CAREER_COLUMN_WIDTHS.AGE,
  TIER: ROOKIES_CAREER_COLUMN_WIDTHS.TIER,
  "RD & PK#": ROOKIES_CAREER_COLUMN_WIDTHS["RD & PK#"],
  OVR_PK: ROOKIES_CAREER_COLUMN_WIDTHS.OVR_PK,
  RK: ROOKIES_CAREER_COLUMN_WIDTHS.RK,
  GRD: ROOKIES_CAREER_COLUMN_WIDTHS.GRD,
});

const MOBILE_COLUMN_WIDTHS = {
  index: 28,
RK: 23,
PLAYER: 75,
POS: 54,
TM: 39,
AGE: 44,
// Rookie info columns on mobile:
// tighten these four widths so the rookies career tables fit more cleanly
// across the small-screen scroll pane without changing desktop sizing.
CFB: 64,
HT: 40,
WT: 42,
"40dsh": 48,
Gs: 42,
GRD: 46,
TIER: 44,
"OVR-RK": 55,
// Mobile Rookies Draft column widths:
// reduce the draft-pick headers after the visible labels changed to RD/PK
// and PK#, keeping small-screen Draft groups from taking excess width.
"RD & PK#": 50,
OVR_PK: 41,
"POS-RK": 60,
FPTS: 48,
PPG: 42,
tYDS: 47,
tTD: 44,
"KTC 1QB": 60,
"KTC SFLX": 60,
"1QB ADP": 60,
"SFLX ADP": 62,
"1QB DIFF": 60,
"SFLX DIFF": 60,
VALUE: 62,
ADP: 52,
"POS·ADP": 64,
G: 34,
"SNP%": 49,
"YDS(t)": 52,
"YPG(t)": 52,
"TD(t)": 47,
OPP: 44,
IMP: 44,
"IMP/OPP": 62,
"TDS%": 50,
"CSTY%": 55,
CL: 40,
paYDS: 54,
paTD: 47,
"CMP%": 52,

paATT: 50,
paRTG: 52,
"EPA/DB": 58,
CPOE: 50,
// Compact QB additions stay inside the table's existing horizontal scroller.
EPA: 44,
DB: 40,
"BLTZ%": 52,
"AY/A": 48,
"TmPa%": 55,
CMP: 46,
YPA: 50,
paYPG: 52,
ruYPG: 51,
ruYDS: 51,
ruTD: 48,
pa1D: 45,
"IMP/G": 49,
pIMP: 52,
"pIMP/A": 53,
"pIMP/ATT": 62,
CAR: 44,
YPC: 42,
TTT: 42,
"PRS%": 49,
"DP%": 44,
SAC: 45,
INT: 40,
FUM: 44,

FPOE: 50,
REC: 44,
recYDS: 54,
TGT: 42,
ELU: 44,
"MTF/A": 52,
"YCO/A": 57,
MTF: 43,
YCO: 45,
"EXPLSV%": 64,
ru1D: 44,
RYOE: 48,
// Mobile 2026 RB additions: compact widths keep the expanded table scrollable.
YBC: 45,
"RZ Att": 51,
"GL Att": 52,
"RYOE/A": 58,
"YBC/A": 54,
"CAR/G": 55,
"TGT/G": 54,
"REC/G": 55,
recTD: 51,
rec1D: 49,
YAC: 48,
YACR: 51,
"TS%": 42,
YPRR: 47,
TPRR: 47,
"1DRR": 48,
recYPG: 56,
"RECS%": 56,
"recYS%": 57,
// Compact W/T additions stay in the existing horizontal scrolling pane.
"recTDS%": 61,
"10+ Tgt": 54,
"recIMP/R": 62,
"AY/Tgt": 56,
"AY%": 46,
AY: 42,
YPR: 46,
RR: 38,
"IMP/RR": 60,
"TGT%": 54,
tgtQBR: 64,
"CTST%": 60,
"DROP%": 60,
"RZ Tgt": 50,
};

const TRADE_VALUES_MOBILE_COLUMN_WIDTHS = Object.freeze({
  // Mobile Trade Values frozen columns:
  // keep the left frozen pane aligned to the same widths as the Stats table
  // so the mobile identity columns feel identical across both real views.
  RK: MOBILE_COLUMN_WIDTHS.RK,
  PLAYER: MOBILE_COLUMN_WIDTHS.PLAYER,
  POS: MOBILE_COLUMN_WIDTHS.POS,
  TM: 40,
  AGE: 45,
  FPTS: 48,
  PPG: 46,
  // Mobile Trade Values market groups:
  // tighten only the 1QB / SFLX market columns so the shorter trade-values
  // schema fits more comfortably on mobile without affecting the Stats view.
  "KTC 1QB": 63,
  "KTC SFLX": 66,
  "1QB ADP": 61,
  "SFLX ADP": 64,
  "1QB DIFF": 63,
  "SFLX DIFF": 65,
});
const ROOKIES_CAREER_MOBILE_COLUMN_WIDTHS = Object.freeze({
  ...MOBILE_COLUMN_WIDTHS,
  // Mobile Rookies Passing Production widths:
  // these override only the Rookies tab so ATT/YDS/TD/1D do not inherit the
  // wider NFL Stats mobile widths while the main Stats passing table is left
  // unchanged. Values mirror similarly short rookie columns after scroll scale.
  paATT: 46,
  CMP: 46,
  paYDS: 50,
  paTD: 40,
  pa1D: 42,
  pIMP: 46,
  INT: 42,
  SAC: 42,
  // Mobile Rookies Draft/Prospect Ranks widths:
  // match career/trade layouts column-for-column while giving combined RK
  // enough room for examples like "83 (QB · 24)" without clipping.
  index: MOBILE_COLUMN_WIDTHS.RK,
  RK: 42,
});
const ROOKIES_TRADE_MOBILE_COLUMN_WIDTHS = Object.freeze({
  ...TRADE_VALUES_MOBILE_COLUMN_WIDTHS,
  index: ROOKIES_CAREER_MOBILE_COLUMN_WIDTHS.index,
  TM: ROOKIES_CAREER_MOBILE_COLUMN_WIDTHS.TM,
  AGE: ROOKIES_CAREER_MOBILE_COLUMN_WIDTHS.AGE,
  TIER: ROOKIES_CAREER_MOBILE_COLUMN_WIDTHS.TIER,
  "RD & PK#": ROOKIES_CAREER_MOBILE_COLUMN_WIDTHS["RD & PK#"],
  OVR_PK: ROOKIES_CAREER_MOBILE_COLUMN_WIDTHS.OVR_PK,
  RK: ROOKIES_CAREER_MOBILE_COLUMN_WIDTHS.RK,
  GRD: ROOKIES_CAREER_MOBILE_COLUMN_WIDTHS.GRD,
});

// ---------------------------------------------------------------------------
// Runtime state. This app keeps a single in-memory dataset and re-renders the
// two-pane table whenever view state changes.
// ---------------------------------------------------------------------------
const state = {
  // DataHub table mode:
  // tracks which top page tab should actively drive the grid layout. The
  // non-grid tabs can still borrow the active shell styling, while rookies
  // now swaps between two page-local table modes under one top page tab.
  activePageTab: "stats",
  activePageView: "stats",
  // Rookies subview state:
  // keeps the rookies page-tab on its own two-mode switcher so the hero/chart
  // shell stays on "Rookies" while the grid swaps between career and trade data.
  activeRookiesSubview: "rookies-career",
  // Hidden valuation context:
  // the visible 1-QB / SFLX toggle was removed from the DataHub hero, but the
  // local modal and ownership summaries still default to 1-QB KTC data.
  primaryTab: "1-QB",
  activeCategoryByView: {
    stats: VIEW_FILTER_CONFIGS.stats.defaultCategory,
    "adp-values": VIEW_FILTER_CONFIGS["adp-values"].defaultCategory,
    "rookies-career": VIEW_FILTER_CONFIGS["rookies-career"].defaultCategory,
    "rookies-trade": VIEW_FILTER_CONFIGS["rookies-trade"].defaultCategory,
  },
  activeCategory: "overview",
  receivingFilters: {
    WR: true,
    TE: true,
  },
  // DataHub 2026 has its own maintained season CSV snapshot. Keep historical
  // 2025 rows separate; season games played still drive qualifier progression.
  statsSeason: "2026",
  // A table-only week selection leaves the season snapshots used by Game Logs,
  // Compare and Trade Values intact. The generated index lists recorded weeks.
  statsWeek: null,
  statsRecordedWeeks: undefined,
  statsWeeklySource: null,
  statsWeeklyRows: {},
  statsWeeklyPositionalRanks: {},
  stats2026: { rows: [], rawRows: [], weeklyRows: {}, weeksOfData: 1, loaded: false },
  // Stats-only position ranks are tied to each season's full qualified source,
  // so table search, category, and Show All never change a displayed rank.
  statsPositionalRanksBySeason: { "2026": new WeakMap(), "2025": new WeakMap() },
  statsPassingDpRanksBySeason: {},
  showStatsPositionalRanks: true,
  stats2026Promise: null,
  seasonDataCache: Object.create(null),
  seasonDataPromises: Object.create(null),
  comparisonDataCache: Object.create(null),
  comparisonDataPromises: Object.create(null),
  statsFilters: createDefaultStatsQualifierState(),
  statsFiltersBySeason: {
    "2026": null,
    "2025": null,
  },
  // Trade Values entity toggles:
  // keep the three adp-values row filters in page-local state so desktop and
  // mobile controls stay mirrored while tab switches preserve the session.
  tradeEntityFilters: createDefaultTradeEntityFilterState(),
  // Trade Values market-column toggles:
  // keep KTC and ADP visibility in page-local state. DIFF columns are derived
  // from both sources, so they hide whenever either market source is disabled.
  tradeMarketColumnFilters: createDefaultTradeMarketColumnFilterState(),
  // FOCUS owns session-only visibility per page/category/season; sorting and
  // source/rank calculations continue to use the complete active schema.
  focusHiddenGroupsByView: new Map(),
  searchText: "",
  rawSeasonRows: [],
  statsRowsBase: [],
  tradeRowsBase: [],
  rookieCareerRowsByCategory: {
    overview: [],
    passing: [],
    rushing: [],
    receiving: [],
  },
  rookieTradeRowsBase: [],
  rookieProspectByPlayerId: Object.create(null),
  rookieDataLoaded: false,
  statsRowsByPlayerId: Object.create(null),
  rows: [],
  visibleRows: [],
  searchedRows: [],
  displayedRows: [],
  gridRefs: null,
  gridShellKey: "",
  gridScroll: {
    horizontal: 0,
    vertical: 0,
  },
  supplementalDataLoaded: false,
  // Hero chart widget state:
  // keep the DataHub chart widgets local to this page so the shared desktop
  // panel and mobile modal can swap between Stats and Trade Values safely.
  heroChartWidgets: {
    desktop: null,
    mobile: null,
  },
  isChartModalOpen: false,
  // DataHub comparison modal:
  // tracks the lazy React island lifecycle separately from the existing chart
  // and game-log modals so opening Compare does not affect other modal flows.
  isComparisonModalOpen: false,
  isComparisonModalOpening: false,
  comparisonModalTriggerButton: null,
  ktcSheetData: {
    "1-QB": createEmptyKtcSheetStore(),
    SFLX: createEmptyKtcSheetStore(),
  },
  ktcLookups: {
    "1-QB": Object.create(null),
    SFLX: Object.create(null),
  },
  adpByPlayerId: Object.create(null),
  sort: createDefaultSort("stats"),
  isCompactViewport: isCompactViewport(),
  columnFormatting: Object.create(null),
  // DataHub game logs modal state:
  // keep all modal data local to this page so the DataHub port never depends on
  // shared Stats-page globals or app.js startup wiring.
  modalRankCache: Object.create(null),
  sleeperPlayers: Object.create(null),
  userId: "",
  username: "",
  ownershipContext: null,
  ownershipPreferredKtcMode: "oneqb",
  leagues: [],
  careerStatsByPlayer: null,
  playerSeasonStats: Object.create(null),
  playerSeasonRanks: Object.create(null),
  playerWeeklyStats: Object.create(null),
  weeklyStats: Object.create(null),
  comparisonData: null,
  currentGameLogsPlayer: null,
  currentGameLogsPlayerRanks: null,
  currentGameLogsSummary: null,
  currentGameLogsFooterStats: null,
  currentGameLogsView: "gl",
  currentGameLogsKeyPeriod: "gl",
  currentConsistencyData: null,
  currentConsistencyStat: "fpts",
  currentModalSeason: "2026",
  currentGameLogsTriggerButton: null,
};

// ---------------------------------------------------------------------------
// DOM anchors that define the page shell around the custom table renderer.
// ---------------------------------------------------------------------------
const mainTitle = document.querySelector("#main-title");
const activeViewLabel = document.querySelector("#active-view-label");
const posRanksMeta = document.querySelector("[data-pos-ranks-meta]");
const posRanksToggle = document.querySelector("[data-pos-ranks-toggle]");
const rowCount = document.querySelector("#row-count");
const sortMetaPill = document.querySelector("#sort-meta-pill");
const focusMetaPill = document.querySelector("#focus-meta-pill");
const sortMetaControl = document.querySelector("[data-sort-meta-control]");
const sortMetaMenu = document.querySelector("#sort-meta-menu");
let activeSortMetaTrigger = sortMetaPill;
let sortMetaLayoutFrame = 0;
const chartToggleButton = document.querySelector("[data-chart-modal-toggle]");
const chartModal = document.querySelector("#datahub-chart-modal");
const chartModalOverlay = chartModal?.querySelector(".datahub-chart-modal__overlay");
const chartModalCloseButton = chartModal?.querySelector("[data-chart-modal-close]");
const chartDesktopPanel = document.querySelector("[data-chart-panel='desktop']");
const chartDesktopRoot = document.querySelector("[data-chart-widget='desktop']");
const chartMobileRoot = document.querySelector("[data-chart-widget='mobile']");
const comparisonModalRoot = document.querySelector("#datahub-comparison-modal-root");
const comparisonOpenButtons = Array.from(document.querySelectorAll("[data-comparison-modal-open]"));
const overlay = document.querySelector("#datahub-page-loading");
const overlayTitle = document.querySelector("#overlay-title");
const overlayDescription = document.querySelector("#overlay-description");
const overlayActions = document.querySelector("#overlay-actions");
const filePickerButton = document.querySelector("#file-picker-button");
const filePickerInput = document.querySelector("#file-picker-input");
const gridContainer = document.querySelector("#player-grid");
const gameLogsModal = document.querySelector("#game-logs-modal");
const modalOverlay = document.querySelector("#game-logs-modal .modal-overlay");
const gameLogsModalTabList = document.querySelector("#game-logs-modal .gamelogs-modal-tabs");
const modalPlayerName = document.querySelector("#modal-player-name");
const modalPlayerVitals = document.querySelector("#modal-player-vitals");
const modalSummaryChips = document.querySelector("#modal-summary-chips");
const modalBody = document.querySelector("#modal-body");
const statsKeyContainer = document.querySelector("#stats-key-container");
const radarChartContainer = document.querySelector("#radar-chart-container");
const consistencyContainer = document.querySelector("#consistency-container");
const gameLogsModalTabs = Array.from(
  document.querySelectorAll("#game-logs-modal .gamelogs-modal-tab"),
);
const gameLogsViewButtons = Array.from(
  document.querySelectorAll("#game-logs-modal .gamelogs-view-option"),
);
const gameLogsSeasonDropdown = document.querySelector("#game-logs-modal [data-gamelogs-season-dropdown]");
const gameLogsSeasonToggle = document.querySelector("#game-logs-modal [data-gamelogs-season-toggle]");
const gameLogsSeasonLabel = document.querySelector("#game-logs-modal [data-gamelogs-season-label]");
const gameLogsSeasonMenu = document.querySelector("#game-logs-modal [data-gamelogs-season-menu]");
const gameLogsSeasonOptions = Array.from(
  document.querySelectorAll("#game-logs-modal [data-gamelogs-season-value]"),
);
const gameLogsNavButtons = Array.from(
  document.querySelectorAll("#game-logs-modal [data-gamelogs-panel]"),
);
const gameLogsDock = gameLogsModal?.querySelector("[data-gamelogs-dock]");
const gameLogsPerformanceControl = gameLogsModal?.querySelector("[data-gamelogs-performance-control]");
const gameLogsPerformanceToggle = gameLogsModal?.querySelector("[data-gamelogs-performance-toggle]");
const gameLogsStatDropdown = gameLogsModal?.querySelector("[data-gamelogs-stat-dropdown]");
const gameLogsStatToggle = gameLogsModal?.querySelector("[data-gamelogs-stat-toggle]");
const gameLogsStatMenu = gameLogsModal?.querySelector("[data-gamelogs-stat-menu]");
const pageTabs = document.querySelector(".page-tabs");
const pageTabButtons = Array.from(document.querySelectorAll(".page-tabs .page-tab"));
const primaryTabButtons = Array.from(
  document.querySelectorAll("[data-primary-tab]"),
);
// DataHub controls live in two mounts:
// desktop and mobile each get their own hero-shell control mount so layout can
// diverge per breakpoint while the underlying DataHub state stays synced.
const controlMounts = Array.from(document.querySelectorAll("[data-control-scope]")).map((root) => ({
  root,
  rookiesModeRow: root.querySelector("[data-rookies-mode-row]"),
  categoryRow: root.querySelector("[data-category-row]"),
  receivingSubfilters: root.querySelector("[data-receiving-subfilters]"),
  tradeEntityRow: root.querySelector("[data-trade-entity-row]"),
  qualifierRow: root.querySelector("[data-qualifier-row]"),
  qualifierStat: root.querySelector("[data-qualifier-stat]"),
  qualifierThreshold: root.querySelector("[data-qualifier-threshold]"),
  qualifierStatShell: root.querySelector('[data-qualifier-dropdown="stat"]'),
  qualifierThresholdShell: root.querySelector('[data-qualifier-dropdown="threshold"]'),
  qualifierStatToggle: root.querySelector('[data-qualifier-toggle="stat"]'),
  qualifierThresholdToggle: root.querySelector('[data-qualifier-toggle="threshold"]'),
  qualifierStatValue: root.querySelector('[data-qualifier-value="stat"]'),
  qualifierThresholdValue: root.querySelector('[data-qualifier-value="threshold"]'),
  qualifierStatMenu: root.querySelector('[data-qualifier-menu="stat"]'),
  qualifierThresholdMenu: root.querySelector('[data-qualifier-menu="threshold"]'),
  qualifierShowAll: root.querySelector("[data-qualifier-show-all]"),
  statsSeasonSelect: root.querySelector("[data-stats-season]"),
  statsSeasonShell: root.querySelector("[data-stats-season-shell]"),
  statsSeasonValue: root.querySelector("[data-stats-season-value]"),
  statsSeasonMenu: root.querySelector("[data-stats-season-menu]"),
  teamFilterShell: root.querySelector("[data-team-filter-shell]"),
  teamFilterToggle: root.querySelector("[data-team-filter-toggle]"),
  teamFilterValue: root.querySelector("[data-team-filter-value]"),
  teamFilterMenu: root.querySelector("[data-team-filter-menu]"),
  tradeMarketToggles: Array.from(root.querySelectorAll("[data-trade-market-toggle]")),
  tradeEntityToggles: Array.from(root.querySelectorAll("[data-trade-entity-toggle]")),
  rookiesModeButtons: Array.from(root.querySelectorAll("[data-rookies-subview]")),
  playerSearch: root.querySelector("[data-player-search]"),
  playerSearchClear: root.querySelector("[data-player-search-clear]"),
}));
const playerSearchInputs = controlMounts
  .map(({ playerSearch }) => playerSearch)
  .filter((input) => input instanceof HTMLInputElement);
const playerSearchClearButtons = controlMounts
  .map(({ playerSearchClear }) => playerSearchClear)
  .filter((button) => button instanceof HTMLButtonElement);
let hasWarnedMissingEcharts = false;
// DataHub navigation stays fully page-local: these buttons and the shared More
// dropdown are wired here instead of relying on app.js so the page remains a
// standalone bundle.
const navButtons = Array.from(document.querySelectorAll(".main-nav .nav-item[data-nav]"));
const moreToggles = Array.from(document.querySelectorAll(".nav-more-toggle"));
const moreDropdown = document.querySelector("#datahubMoreMenu");
const moreDropdownItems = Array.from(
  document.querySelectorAll("#datahubMoreMenu .nav-more-item"),
);

const PAGE_ROUTES = Object.freeze({
  home: "../index.html",
  rosters: "../rosters/rosters.html",
  ownership: "../ownership/ownership.html",
  datahub: "../datahub/datahub.html",
  leaguehub: "../leaguehub/leaguehub.html",
  research: "../research/research.html",
  contact: "../contact/contact.html",
});

const TROPHY_ROOM_HOST = "trophyroom.dynastyhub.pro";

function buildTrophyRoomUserUrl(parsedUrl, username) {
  // DataHub Trophy Room menu: route known Sleeper users directly to their clean Trophy Room profile URL.
  parsedUrl.pathname = `/user/${encodeURIComponent(username)}`;
  parsedUrl.search = "";
  parsedUrl.hash = "";
  return parsedUrl.toString();
}

// Data Hub intentionally mirrors the Stats page KTC + ADP wiring locally so
// this page stays standalone and does not rely on app.js startup state.
const GOOGLE_SHEET_ID = "1MDTf1IouUIrm4qabQT9E5T0FsJhQtmaX55P32XK5c_0";
const KTC_SHEET_BY_FORMAT = Object.freeze({
  "1-QB": "KTC_1QB",
  SFLX: "KTC_SFLX",
});
const ADP_SHEET_NAME = "ADP_2026";
// Rookie career CSV inputs:
// these local files back the dedicated rookies grid only, and they stay
// separated by category so the requested career tables do not depend on SZN.csv.
const ROOKIE_CSV_URLS_BY_CATEGORY = Object.freeze({
  overview: "../data/CFB-26Class_CrStats/ALL-Cr.csv",
  passing: "../data/CFB-26Class_CrStats/QB-Cr.csv",
  rushing: "../data/CFB-26Class_CrStats/RB-Cr.csv",
  receiving: "../data/CFB-26Class_CrStats/WT-Cr.csv",
});

let supplementalDataPromise = null;
let dataHub2026ProjectionPreparationPromise = null;
let dataHub2026WeeklyPromise = null;
let dataHubHistoricalSeasonPromise = null;
let rookieDataPromise = null;
let dataHubComparisonModulePromise = null;
let dataHubComparisonStylesPromise = null;
let dataHubComparisonReactRoot = null;
let dataHubComparisonView = null;

let activeMoreToggle = null;
let moreCloseTimer = 0;

initializeApp();

// ---------------------------------------------------------------------------
// Boot sequence. Order matters: the shell UI is synced first, the table frame
// is rendered immediately, and the dataset loads on top of the persistent
// overlay so the layout stays stable even before CSV import completes.
// ---------------------------------------------------------------------------
function initializeApp() {
  const savedView = dataHubMobileView?.read();
  if (savedView) restoreDataHubMobileControls(savedView);
  attachEventListeners();
  syncPageTabButtons();
  syncUiState();
  updatePageTabsGlint();
  renderTable();
  showOverlay({
    title: "Crunching Numbers.. Building Data Hub..",
    description:
      "Building out the Data Hub. Loading season stats, rankings, player values, and ADP feeds.",
  });
  loadInitialData(savedView);
  // Warm future projections immediately without adding them to the page's
  // loading barrier. DRK/schedule and all modal rendering remain on demand.
  void prepareDataHub2026Projections().catch((error) => console.warn("DataHub projection preload failed.", error));

  if (document.fonts?.ready) {
    document.fonts.ready
      .then(() => {
        updatePageTabsGlint();
        scheduleSortMetaLayout();
      })
      .catch(() => {});
  }
}

// Save the mobile grid's state and active player by ID on the tab's history
// entry. Restoring the view uses freshly loaded data and the normal renderers.
function captureDataHubMobileView() {
  const player = state.currentGameLogsPlayer;
  return {
    tab: state.activePageTab,
    rookiesSubview: state.activeRookiesSubview,
    categories: state.activeCategoryByView,
    season: state.statsSeason,
    week: state.activePageView === "stats" ? state.statsWeek : null,
    search: state.searchText,
    sort: state.sort,
    receiving: state.receivingFilters,
    qualifier: state.statsFilters,
    tradeEntities: state.tradeEntityFilters,
    tradeColumns: state.tradeMarketColumnFilters,
    hiddenGroups: [...getFocusHiddenGroups()],
    positionRanks: state.showStatsPositionalRanks,
    gridScroll: saveGridScrollPositions(),
    pageScroll: [window.scrollX, window.scrollY],
    chartOpen: state.isChartModalOpen,
    comparison: state.isComparisonModalOpen || state.isComparisonModalOpening ? {
      ...dataHubComparisonView,
      scroll: comparisonModalRoot?.querySelector(".dh-compare-body")?.scrollTop || 0,
    } : null,
    player: player && !gameLogsModal.classList.contains("hidden") ? {
      id: String(player.id),
      season: state.currentModalSeason,
      view: state.currentGameLogsView,
      stat: state.currentConsistencyStat,
      keyPeriod: state.currentGameLogsKeyPeriod,
      ownershipOnly: isDataHubOwnershipOnlyModal(),
      ownership: gameLogsModal.classList.contains("is-ownership-view"),
      team: gameLogsModal.classList.contains("is-team-view"),
      scroll: dataHubMobileView.saveGameLogsScroll(gameLogsModal),
    } : null,
  };
}

function restoreDataHubMobileControls(view) {
  if (Object.hasOwn(DATAHUB_PAGE_TAB_TO_CONTENT_VIEW, view.tab)) state.activePageTab = view.tab;
  if (view.rookiesSubview === "rookies-trade") state.activeRookiesSubview = view.rookiesSubview;
  state.activePageView = resolveDataHubContentView();
  Object.assign(state.activeCategoryByView, view.categories);
  state.activeCategory = getStoredCategoryForView();
  state.statsSeason = view.season === "2025" ? "2025" : "2026";
  state.searchText = typeof view.search === "string" ? view.search : "";
  state.sort = view.sort || createDefaultSort(state.activePageView);
  Object.assign(state.receivingFilters, view.receiving);
  Object.assign(state.tradeEntityFilters, view.tradeEntities);
  Object.assign(state.tradeMarketColumnFilters, view.tradeColumns);
  state.showStatsPositionalRanks = view.positionRanks !== false;
  state.focusHiddenGroupsByView.set(getFocusViewKey(), new Set(view.hiddenGroups));
}

async function restoreDataHubMobileGrid(view) {
  // Restore a recorded week through the existing period selector and wait
  // until the scrollers have real rows before applying their saved offsets.
  if (view.week && state.activePageView === "stats" && state.statsSeason === "2026") {
    try {
      await ensureDataHubWeeklyRows();
      selectDataHubStatsPeriod(`2026-wk-${view.week}`);
    } catch (error) {
      console.warn("Unable to restore the DataHub weekly table.", error);
    }
  }
  if ((state.statsWeek || null) === view.week) {
    Object.assign(state.statsFilters, view.qualifier);
    state.sort = view.sort || state.sort;
    syncUiState();
    refreshGrid();
    restoreGridScrollPositions(state.gridRefs, view.gridScroll);
  }
  window.scrollTo(...view.pageScroll);
}

async function restoreDataHubMobileModal(view) {
  const saved = view.player;
  if (!saved) {
    if (view.comparison) await openDataHubComparisonModal(null, view.comparison);
    else if (view.chartOpen) openDataHubChartModal();
    return;
  }
  const request = dataHubGameLogsRequestSeq;
  if (saved.season === "2025" && !saved.ownershipOnly) await warmDataHubHistoricalSeason();
  if (request !== dataHubGameLogsRequestSeq) return;

  const findPlayer = rows => rows.find(row => row.__meta.playerId === saved.id);
  if (saved.ownershipOnly) {
    const row = findPlayer(state.rows);
    if (row) await openDataHubRookieOwnership(row);
  } else {
    const row = findPlayer(getDataHubStatsRowsForSeason(saved.season)) || findPlayer(state.rows)
      || findPlayer(getDataHubStatsRowsForSeason("2026")) || findPlayer(getDataHubStatsRowsForSeason("2025"));
    if (row) {
      await openDataHubGameLogs(row, null, { season: saved.season, view: saved.view, consistencyStat: saved.stat });
    }
  }
  if (request + 1 !== dataHubGameLogsRequestSeq) return;
  if (saved.view === "key") {
    state.currentGameLogsKeyPeriod = saved.keyPeriod === "szn" ? "szn" : "gl";
    syncDataHubGameLogsNavigation();
  }
  if (saved.ownership && !saved.ownershipOnly) switchDataHubModalTab("ownership");
  if (saved.team) gameLogsModal.querySelector('[data-gamelogs-panel="team"]')?.click();
  dataHubMobileView.restoreGameLogsScroll(gameLogsModal, saved.scroll);
}

// ---------------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------------
function attachEventListeners() {
  attachNavigationListeners();
  // Stats grid meta toggle: keep one session-wide visibility choice while
  // category, season, and page-tab changes continue to use the same ranks.
  posRanksToggle?.addEventListener("click", () => {
    state.showStatsPositionalRanks = !state.showStatsPositionalRanks;
    syncStatsPositionalRankMeta();
    renderTable();
  });
  // DataHub modal wiring is deferred until the current script finishes
  // evaluating so the local game-logs constants are initialized first.
  queueMicrotask(() => {
    attachGameLogsModalListeners();
    // DataHub page key and header help stay local to this standalone bundle.
    attachDataHubStatsHelp();
  });

  pageTabButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const nextPageTab = button.dataset.pageTab;
      if (!nextPageTab || nextPageTab === state.activePageTab) {
        return;
      }

      // DataHub top-tab selection:
      // rookies keeps its own hero/chart shell on the top page tab, while the
      // underlying grid view is resolved from the rookies-only switcher state.
      state.activePageTab = nextPageTab;
      syncPageTabButtons();
      updatePageTabsGlint();

      if (nextPageTab === "rookies" && !state.rookieDataLoaded) {
        ensureDataHubRookieData().catch(() => {});
      }
      if (dataHubMobileView && nextPageTab !== "stats") void warmDataHubHistoricalSeason();

      const nextPageView = resolveDataHubContentView(nextPageTab);
      if (!CONTENT_PAGE_VIEWS.has(nextPageView)) {
        return;
      }

      if (nextPageView === state.activePageView) {
        syncUiState();
        return;
      }

      state.activePageView = nextPageView;
      state.activeCategory = getStoredCategoryForView(nextPageView);
      state.sort = createDefaultSort(nextPageView);
      state.rows = getActiveRowsForView(nextPageView);
      syncUiState();
      refreshGrid();
    });
  });

  primaryTabButtons.forEach((button) => {
    button.addEventListener("click", () => {
      if (state.primaryTab === button.dataset.primaryTab) {
        return;
      }

      state.primaryTab = button.dataset.primaryTab;
      syncUiState();

      // The 1-QB / SFLX tabs switch valuation context only; rebuild the same
      // season rows against the already-cached KTC + ADP lookups.
      if (!state.supplementalDataLoaded) {
        ensureDataHubSupplementalData().then(() => {
          rebuildDataHubRows();
        });
        return;
      }

      rebuildDataHubRows();
    });
  });

  controlMounts.forEach((mount) => {
    const {
      rookiesModeRow,
      categoryRow,
      receivingSubfilters,
      tradeEntityRow,
      qualifierStat,
      qualifierThreshold,
      qualifierStatToggle,
      qualifierThresholdToggle,
      qualifierStatMenu,
      qualifierThresholdMenu,
      qualifierShowAll,
      teamFilterShell,
      teamFilterToggle,
      teamFilterMenu,
      rookiesModeButtons,
      playerSearch,
      playerSearchClear,
    } = mount;

    rookiesModeRow?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-rookies-subview]");
      if (!(button instanceof HTMLButtonElement) || state.activePageTab !== "rookies") {
        return;
      }

      const nextSubview = button.dataset.rookiesSubview;
      if (!CONTENT_PAGE_VIEWS.has(nextSubview) || nextSubview === state.activePageView) {
        return;
      }

      state.activeRookiesSubview = nextSubview;
      state.activePageView = nextSubview;
      state.activeCategory = getStoredCategoryForView(nextSubview);
      state.sort = createDefaultSort(nextSubview);
      state.rows = getActiveRowsForView(nextSubview);
      if (nextSubview === "rookies-career" && state.activeCategory === "receiving") {
        resetDataHubReceivingFilters();
      }
      syncUiState();
      refreshGrid();
    });

    categoryRow?.addEventListener("click", (event) => {
      const receivingFilterButton = event.target.closest("[data-receiving-filter]");
      if (receivingFilterButton instanceof HTMLButtonElement) {
        if (!isDataHubStatsFamilyView() || state.activeCategory !== "receiving") {
          return;
        }

        const filterKey = receivingFilterButton.dataset.receivingFilter;
        if (!toggleDataHubReceivingFilter(filterKey)) {
          return;
        }

        syncUiState();
        refreshGrid();
        return;
      }

      const button = event.target.closest("[data-category]");
      if (!(button instanceof HTMLButtonElement)) {
        return;
      }

      const nextCategory = button.dataset.category;
      if (!nextCategory || nextCategory === state.activeCategory) {
        return;
      }

      const previousCategory = state.activeCategory;
      state.activeCategory = nextCategory;
      state.activeCategoryByView[state.activePageView] = nextCategory;
      if (isDataHubStatsFamilyView()) {
        if (nextCategory === "receiving" && previousCategory !== "receiving") {
          resetDataHubReceivingFilters();
        }
        if (state.activePageView === "stats") {
          resetStatsQualifierDefaultsForCategory(nextCategory);
        }
      }
      syncUiState();
      refreshGrid();
    });

    receivingSubfilters?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-receiving-filter]");
      if (!(button instanceof HTMLButtonElement)) {
        return;
      }

      const key = button.dataset.receivingFilter;
      if (!key) {
        return;
      }

      if (!toggleDataHubReceivingFilter(key)) {
        return;
      }
      syncUiState();
      refreshGrid();
    });

    tradeEntityRow?.addEventListener("click", (event) => {
      if (state.activePageView !== "adp-values") {
        return;
      }

      const marketButton = event.target.closest("[data-trade-market-toggle]");
      if (marketButton instanceof HTMLButtonElement) {
        const filterKey = marketButton.dataset.tradeMarketToggle;
        if (!TRADE_MARKET_COLUMN_FILTER_KEYS.includes(filterKey)) {
          return;
        }

        // Trade Values market-column toggles:
        // hide KTC or ADP column families directly in the table schema. DIFF
        // columns depend on both markets and are removed by the column helper
        // whenever either source is toggled off.
        state.tradeMarketColumnFilters[filterKey] = !state.tradeMarketColumnFilters[filterKey];
        syncUiState();
        refreshGrid();
        return;
      }

      const button = event.target.closest("[data-trade-entity-toggle]");
      if (!(button instanceof HTMLButtonElement)) {
        return;
      }

      const filterKey = button.dataset.tradeEntityToggle;
      if (!TRADE_ENTITY_FILTER_KEYS.includes(filterKey)) {
        return;
      }

      // Trade Values entity toggles:
      // keep the KTC-driven row set intact while letting the control row hide
      // vets, rookies, and picks in any combination within the current view.
      state.tradeEntityFilters[filterKey] = !state.tradeEntityFilters[filterKey];
      syncUiState();
      refreshGrid();
    });

    // DataHub search input:
    // route all native input/search events through the same state update so the
    // custom clear buttons and duplicated desktop/mobile fields stay mirrored.
    const handlePlayerSearchInput = (event) => {
      state.searchText = event.target.value;
      syncSearchInputs(playerSearch);
      refreshGrid();
    };
    playerSearch?.addEventListener("input", handlePlayerSearchInput);
    playerSearch?.addEventListener("search", handlePlayerSearchInput);

    // DataHub search clear:
    // clears on pointerdown so touch/mobile taps cannot lose the clear action
    // before a synthetic click fires; click remains for keyboard/mouse fallback.
    playerSearchClear?.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      clearDataHubPlayerSearch(playerSearch);
    });
    playerSearchClear?.addEventListener("click", (event) => {
      event.preventDefault();
      clearDataHubPlayerSearch(playerSearch);
    });

    qualifierStatToggle?.addEventListener("click", () => {
      if (state.activePageView !== "stats") {
        return;
      }

      toggleDataHubQualifierMenu(mount, "stat");
    });

    qualifierThresholdToggle?.addEventListener("click", () => {
      if (state.activePageView !== "stats") {
        return;
      }

      toggleDataHubQualifierMenu(mount, "threshold");
    });

    qualifierStatMenu?.addEventListener("click", (event) => {
      if (state.activePageView !== "stats") {
        return;
      }

      const option = event.target.closest("[data-qualifier-option]");
      if (!(option instanceof HTMLButtonElement)) {
        return;
      }

      const nextStat = option.dataset.qualifierOption;
      if (!isAllowedStatsQualifierStat(state.activeCategory, nextStat)) {
        return;
      }

      // DataHub Min Qualifiers stat dropdown:
      // choosing an option exits Show All and lets the existing is-filtering
      // active border apply exactly as the current qualifier UI defines it.
      state.statsFilters.showAll = false;
      state.statsFilters.qualifierStat = nextStat;
      state.statsFilters.qualifierThreshold = getDefaultThresholdForStat(state.activeCategory, nextStat);
      closeAllDataHubQualifierMenus();
      syncUiState();
      refreshGrid();
    });

    qualifierThresholdMenu?.addEventListener("click", (event) => {
      if (state.activePageView !== "stats") {
        return;
      }

      const option = event.target.closest("[data-qualifier-option]");
      if (!(option instanceof HTMLButtonElement)) {
        return;
      }

      // DataHub Min Qualifiers threshold dropdown:
      // threshold selection also exits Show All so the qualifier fields regain
      // their existing active gradient-border state.
      state.statsFilters.showAll = false;
      state.statsFilters.qualifierThreshold = option.dataset.qualifierOption || "";
      closeAllDataHubQualifierMenus();
      syncUiState();
      refreshGrid();
    });

    qualifierStat?.addEventListener("change", (event) => {
      if (state.activePageView !== "stats") {
        return;
      }

      const nextStat = event.target.value;
      if (!isAllowedStatsQualifierStat(state.activeCategory, nextStat)) {
        return;
      }

      state.statsFilters.showAll = false;
      state.statsFilters.qualifierStat = nextStat;
      state.statsFilters.qualifierThreshold = getDefaultThresholdForStat(state.activeCategory, nextStat);
      syncUiState();
      refreshGrid();
    });

    qualifierThreshold?.addEventListener("change", (event) => {
      if (state.activePageView !== "stats") {
        return;
      }

      state.statsFilters.showAll = false;
      state.statsFilters.qualifierThreshold = event.target.value;
      syncUiState();
      refreshGrid();
    });

    qualifierShowAll?.addEventListener("change", (event) => {
      if (state.activePageView !== "stats") {
        return;
      }

      state.statsFilters.showAll = Boolean(event.target.checked);
      syncUiState();
      refreshGrid();
    });

    // Custom period controls share one selection across desktop/mobile, with
    // roving keyboard focus and independently saved filters for each period.
    mount.statsSeasonSelect?.addEventListener("click", () => toggleDataHubStatsSeasonMenu(mount));
    mount.statsSeasonSelect?.addEventListener("keydown", (event) => {
      if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
      event.preventDefault();
      toggleDataHubStatsSeasonMenu(mount, { forceOpen: true });
    });
    mount.statsSeasonMenu?.addEventListener("click", (event) => {
      const option = event.target.closest("[data-stats-period-option]");
      if (!(option instanceof HTMLButtonElement)) return;
      selectDataHubStatsPeriod(option.dataset.statsPeriodOption);
      closeAllDataHubStatsSeasonMenus({ restoreFocus: true });
    });
    mount.statsSeasonMenu?.addEventListener("keydown", (event) => handleStatsSeasonMenuKeydown(event, mount));

    teamFilterToggle?.addEventListener("click", () => {
      if (state.activePageView !== "stats") {
        return;
      }

      const shouldOpen = teamFilterMenu?.hidden !== false;
      closeAllDataHubTeamMenus();
      closeAllDataHubQualifierMenus();
      closeAllDataHubStatsSeasonMenus();
      if (teamFilterMenu) {
        teamFilterMenu.hidden = !shouldOpen;
      }
      if (teamFilterShell) {
        teamFilterShell.dataset.open = String(shouldOpen);
      }
      teamFilterToggle.setAttribute("aria-expanded", String(shouldOpen));
    });

    teamFilterMenu?.addEventListener("click", (event) => {
      if (state.activePageView !== "stats") {
        return;
      }

      event.stopPropagation();
      const clearButton = event.target.closest("[data-team-filter-clear]");
      if (clearButton instanceof HTMLButtonElement) {
        setSelectedStatsTeams([]);
        syncUiState();
        refreshGrid();
        return;
      }

      const option = event.target.closest("[data-team-option]");
      if (!(option instanceof HTMLButtonElement)) {
        return;
      }

      // DataHub NFL team multi-select:
      // options toggle in place and the menu remains open so users can select
      // multiple teams before dismissing the dropdown.
      const nextTeam = option.dataset.teamOption || "";
      const selectedTeams = getSelectedStatsTeams();
      const nextTeams = selectedTeams.includes(nextTeam)
        ? selectedTeams.filter((team) => team !== nextTeam)
        : [...selectedTeams, nextTeam];
      setSelectedStatsTeams(nextTeams);
      syncUiState();
      refreshGrid();
    });
  });

  // Both DataHub meta pills control the same popup. Remember its opener so
  // Escape and sort selection return keyboard focus to the correct pill.
  [focusMetaPill, sortMetaPill].forEach((pill) => {
    pill?.addEventListener("click", (event) => {
      event.stopPropagation();
      activeSortMetaTrigger = pill;
      toggleSortMetaDropdown();
    });
    pill?.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowDown") return;
      event.preventDefault();
      activeSortMetaTrigger = pill;
      openSortMetaDropdown({ focusSelected: true });
    });
  });

  sortMetaMenu?.addEventListener("click", (event) => {
    const focusOption = event.target.closest("[data-focus-group], [data-focus-toggle-all]");
    if (focusOption instanceof HTMLButtonElement) {
      const hiddenGroups = getFocusHiddenGroups();
      if (focusOption.hasAttribute("data-focus-toggle-all")) {
        toggleAllFocusGroups();
      } else {
        const groupLabel = focusOption.dataset.focusGroup;
        if (!getFocusColumnGroups().some((group) => group.label === groupLabel)) return;
        if (hiddenGroups.has(groupLabel)) hiddenGroups.delete(groupLabel);
        else hiddenGroups.add(groupLabel);
      }
      // Visibility changes only rebuild table presentation, preserving the
      // sorted rows, qualifiers and popup scroll/focus for successive toggles.
      renderTable();
      syncFocusMetaOptions();
      return;
    }
    const option = event.target.closest("[data-sort-column]");
    if (!(option instanceof HTMLButtonElement)) {
      return;
    }

    if (option.dataset.sortDefault === "true") {
      applyDefaultSortState();
      closeSortMetaDropdown({ restoreFocus: true });
      return;
    }

    const columnName = option.dataset.sortColumn;
    if (!columnName) {
      return;
    }

    applySortColumnCycle(columnName);
    closeSortMetaDropdown({ restoreFocus: true });
  });

  sortMetaMenu?.addEventListener("keydown", handleSortMetaMenuKeydown);
  // Resize/font changes recalculate the native sticky stop and pill midpoint.
  const sortMetaResizeObserver = new ResizeObserver(scheduleSortMetaLayout);
  if (sortMetaMenu) sortMetaResizeObserver.observe(sortMetaMenu);
  if (sortMetaControl) sortMetaResizeObserver.observe(sortMetaControl);
  window.addEventListener("resize", scheduleSortMetaLayout);

  chartToggleButton?.addEventListener("click", () => {
    if (state.isChartModalOpen) {
      closeDataHubChartModal();
      return;
    }
    openDataHubChartModal();
  });

  comparisonOpenButtons.forEach((button) => {
    button.addEventListener("click", () => {
      if (button.disabled || state.isComparisonModalOpening) {
        return;
      }
      openDataHubComparisonModal(button);
    });
  });

  chartModal?.addEventListener("click", (event) => {
    if (event.target?.closest?.("[data-chart-modal-close]")) {
      closeDataHubChartModal();
    }
  });
  chartModalOverlay?.addEventListener("click", closeDataHubChartModal);
  document.addEventListener("click", (event) => {
    if (!event.target?.closest?.("[data-sort-meta-control]")) {
      closeSortMetaDropdown();
    }

    if (!event.target?.closest?.("[data-team-filter-shell]")) {
      closeAllDataHubTeamMenus();
    }

    if (!event.target?.closest?.("[data-qualifier-dropdown]")) {
      closeAllDataHubQualifierMenus();
    }
    if (!event.target?.closest?.("[data-stats-season-shell]")) {
      closeAllDataHubStatsSeasonMenus();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.isChartModalOpen) {
      closeDataHubChartModal();
    }
    if (event.key === "Escape") {
      closeSortMetaDropdown();
      closeAllDataHubTeamMenus();
      closeAllDataHubQualifierMenus();
      closeAllDataHubStatsSeasonMenus({ restoreFocus: true });
    }
  });

  filePickerButton.addEventListener("click", () => filePickerInput.click());
  filePickerInput.addEventListener("change", handlePickedFile);

  window.addEventListener("load", updatePageTabsGlint);
  window.addEventListener("resize", handleViewportResize, { passive: true });
}

// Primary DataHub nav + More dropdown wiring.
// Notes:
// - Internal routes mirror the existing app page structure.
// - Trophy Room keeps the same optional `?user=` forwarding used elsewhere.
// - The dropdown is shared between mobile and desktop toggles and positioned
//   directly beneath whichever visible More button opens it.
function attachNavigationListeners() {
  navButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const target = button.dataset.nav;
      if (!target) {
        return;
      }

      closeMoreDropdown({ immediate: true });
      navigateToPage(target);
    });
  });

  if (!moreDropdown) {
    return;
  }

  moreToggles.forEach((toggle) => {
    toggle.addEventListener("click", (event) => {
      event.stopPropagation();

      if (activeMoreToggle === toggle && moreDropdown.classList.contains("is-open")) {
        closeMoreDropdown();
        return;
      }

      openMoreDropdown(toggle);
    });
  });

  moreDropdownItems.forEach((item) => {
    item.addEventListener("click", () => {
      const page = item.dataset.nav;
      const externalUrl = item.dataset.url;

      closeMoreDropdown({ immediate: true });

      if (externalUrl) {
        window.location.href = buildExternalUrl(externalUrl);
        return;
      }

      if (page) {
        navigateToPage(page);
      }
    });
  });

  document.addEventListener("click", (event) => {
    if (!moreDropdown.classList.contains("is-open")) {
      return;
    }

    const clickedToggle = moreToggles.some((toggle) => toggle.contains(event.target));
    if (clickedToggle || moreDropdown.contains(event.target)) {
      return;
    }

    closeMoreDropdown();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeMoreDropdown();
    }
  });

  window.addEventListener(
    "scroll",
    () => {
      if (!moreDropdown.classList.contains("is-open")) {
        return;
      }

      if (!activeMoreToggle || !isElementVisible(activeMoreToggle)) {
        closeMoreDropdown({ immediate: true });
        return;
      }

      positionMoreDropdown(activeMoreToggle);
    },
    { passive: true },
  );
}

function navigateToPage(page) {
  const destination = buildInternalUrl(page);
  if (!destination) {
    return;
  }

  window.location.href = destination;
}

function buildInternalUrl(page) {
  const route = PAGE_ROUTES[page];
  if (!route) {
    return null;
  }

  const username = readStoredUsername();
  if (!username || page === "home" || page === "datahub") {
    return route;
  }

  const separator = route.includes("?") ? "&" : "?";
  return `${route}${separator}username=${encodeURIComponent(username)}`;
}

function readStoredUsername() {
  try {
    return (localStorage.getItem("sleeper_username") || "").trim();
  } catch (error) {
    return "";
  }
}

function buildExternalUrl(rawUrl) {
  if (!rawUrl) {
    return rawUrl;
  }

  let parsed;
  try {
    parsed = new URL(rawUrl, window.location.origin);
  } catch (error) {
    return rawUrl;
  }

  if (parsed.hostname !== TROPHY_ROOM_HOST) {
    return parsed.toString();
  }

  const username = readStoredUsername();
  if (!username) {
    return parsed.toString();
  }

  return buildTrophyRoomUserUrl(parsed, username);
}

function openMoreDropdown(toggle) {
  if (!moreDropdown) {
    return;
  }

  window.clearTimeout(moreCloseTimer);
  activeMoreToggle = toggle;
  syncMoreToggleState(toggle, true);

  moreDropdown.hidden = false;
  moreDropdown.setAttribute("aria-hidden", "false");
  positionMoreDropdown(toggle);

  requestAnimationFrame(() => {
    if (activeMoreToggle !== toggle) {
      return;
    }

    moreDropdown.classList.add("is-open");
  });
}

function closeMoreDropdown(options = {}) {
  if (!moreDropdown) {
    return;
  }

  const { immediate = false } = options;

  window.clearTimeout(moreCloseTimer);
  moreDropdown.classList.remove("is-open");
  moreDropdown.setAttribute("aria-hidden", "true");
  syncMoreToggleState(activeMoreToggle, false);
  activeMoreToggle = null;

  if (immediate) {
    moreDropdown.hidden = true;
    return;
  }

  moreCloseTimer = window.setTimeout(() => {
    if (!moreDropdown.classList.contains("is-open")) {
      moreDropdown.hidden = true;
    }
  }, 190);
}

function syncMoreToggleState(activeToggle, isExpanded) {
  moreToggles.forEach((toggle) => {
    const expanded = toggle === activeToggle && isExpanded;
    toggle.setAttribute("aria-expanded", String(expanded));
  });
}

function positionMoreDropdown(toggle) {
  if (!moreDropdown || !toggle) {
    return;
  }

  const wasHidden = moreDropdown.hidden;
  const previousVisibility = moreDropdown.style.visibility;

  if (wasHidden) {
    moreDropdown.hidden = false;
    moreDropdown.style.visibility = "hidden";
  }

  const rect = toggle.getBoundingClientRect();
  const margin = 12;
  const gap = state.isCompactViewport ? 8 : 10;
  const menuWidth = moreDropdown.offsetWidth || 0;
  const menuHeight = moreDropdown.offsetHeight || 0;
  const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
  const viewportHeight = window.innerHeight;

  let left = rect.left + (rect.width / 2) - (menuWidth / 2);
  left = Math.max(margin, Math.min(left, viewportWidth - margin - menuWidth));

  let top = rect.bottom + gap;
  const aboveTop = rect.top - menuHeight - gap;
  if (top + menuHeight + margin > viewportHeight && aboveTop >= margin) {
    top = aboveTop;
  }

  moreDropdown.style.left = `${Math.round(left)}px`;
  moreDropdown.style.top = `${Math.round(top)}px`;
  moreDropdown.style.right = "auto";
  moreDropdown.style.bottom = "auto";

  if (wasHidden) {
    moreDropdown.hidden = true;
    moreDropdown.style.visibility = previousVisibility;
  }
}

function isElementVisible(element) {
  if (!element) {
    return false;
  }

  return element.offsetParent !== null;
}

async function loadInitialData(savedView) {
  try {
    // Only the active season is on the first render's critical path.
    if (state.statsSeason === "2026") await ensureDataHub2026Data();
    else await ensureDataHubHistoricalSeason();
    if (!savedView) hideOverlay();

    // On phones, the current Stats tab can stay smaller by loading archived
    // stats and rookie tables when their views need them. Trade Values still
    // loads the historical metadata used for team, age and Game Logs support.
    const archive = !dataHubMobileView || state.activePageTab !== "stats"
      ? warmDataHubHistoricalSeason() : null;
    const enrichment = ensureDataHubSupplementalData()
      .then(() => {
        rebuildDataHubRows();
        if (!dataHubMobileView || state.activePageTab === "rookies") return ensureDataHubRookieData();
      })
      .catch((error) => {
        console.error("Data Hub enrichment refresh failed.", error);
      });
    if (savedView) {
      if (state.activePageTab !== "stats") await Promise.all([archive, enrichment]);
      await restoreDataHubMobileGrid(savedView)
        .catch(error => console.warn("Unable to restore the mobile DataHub table.", error));
      hideOverlay();
      await restoreDataHubMobileModal(savedView)
        .catch(error => console.warn("Unable to restore the mobile DataHub dialog.", error));
    }
    dataHubMobileView?.saveOnHide(captureDataHubMobileView);
  } catch (error) {
    console.error(error);
    showOverlay({
      title: "Unable to load season data",
      description: `${error.message} Please reload to retry.`,
      showActions: state.statsSeason === "2025",
    });
  }
}

function warmDataHubHistoricalSeason() {
  return ensureDataHubHistoricalSeason().catch(error => console.warn("Unable to load the DataHub 2025 season archive.", error));
}

function ensureDataHubHistoricalSeason() {
  if (!dataHubHistoricalSeasonPromise) {
    dataHubHistoricalSeasonPromise = fetchCsvText().then(applyCsvText)
      .catch(error => { dataHubHistoricalSeasonPromise = null; throw error; });
  }
  return dataHubHistoricalSeasonPromise;
}

// Stats, Game Logs and Compare share the season snapshot. Its single tracked
// source is 2026_Season.csv, converted into browser-ready data at build time.
async function ensureDataHub2026Data() {
  if (state.stats2026.loaded) return state.stats2026;
  if (!state.stats2026Promise) {
    state.stats2026Promise = loadDataHub2026Season({
      parseCsv,
    }).then((source) => {
      state.stats2026 = { ...source, rows: [], loaded: true };
      rebuildDataHubRows();
      return state.stats2026;
    }).finally(() => { state.stats2026Promise = null; });
  }
  return state.stats2026Promise;
}

// The generated index populates the period menu and starts the live PROJ
// request without downloading detailed results. Game Logs and Stats week
// views share the detailed read when first requested.
function ensureDataHubWeeklyRows() {
  if (!dataHub2026WeeklyPromise) {
    dataHub2026WeeklyPromise = load2026WeeklyCsvData({ parseCsv }).then(source => {
      if (Object.keys(source.weekErrors).length) dataHub2026WeeklyPromise = null;
      else state.statsWeeklySource = source;
      return source;
    }).catch(error => { dataHub2026WeeklyPromise = null; throw error; });
  }
  return dataHub2026WeeklyPromise;
}

function prepareDataHub2026Projections() {
  if (!dataHub2026ProjectionPreparationPromise) {
    dataHub2026ProjectionPreparationPromise = (async () => {
      const manifest = await load2026DataManifest();
      const cutoff = manifest
        ? { latestRecordedWeek: manifest.latestRecordedWeek, weekErrors: {} }
        : await ensureDataHubWeeklyRows();
      state.statsRecordedWeeks = manifest?.recordedWeeks;
      syncUiState();
      const projectionSource = await load2026ProjectionSourceData({ weeklySource: cutoff, parseCsv });
      if (Object.keys(projectionSource.projectionErrors).length) {
        console.warn("DataHub skipped unavailable 2026 projections:", projectionSource.projectionErrors);
      }
      return projectionSource;
    })().catch((error) => { dataHub2026ProjectionPreparationPromise = null; throw error; });
  }
  return dataHub2026ProjectionPreparationPromise;
}

function getDataHubStatsRowsForSeason(season = state.statsSeason) {
  return season === "2026" ? state.stats2026.rows : state.statsRowsBase;
}

function getStatsPeriodValue() {
  return state.statsWeek ? `2026-wk-${state.statsWeek}` : state.statsSeason;
}

function isDataHubWeeklyStatsView() {
  return state.activePageView === "stats" && state.statsSeason === "2026" && Boolean(state.statsWeek);
}

// Weekly volume filters and scoring exceptions use a single game's period.
// Full-season qualifiers still advance only from DH's games-played metadata.
function getStatsTableQualifierWeeks() {
  return isDataHubWeeklyStatsView() ? 1 : state.stats2026.weeksOfData;
}

function selectDataHubStatsPeriod(value) {
  const option = getDataHubStatsPeriodOptions(state.statsWeeklySource?.weeklyRows, state.statsRecordedWeeks)
    .find((item) => item.value === value);
  if (state.activePageView !== "stats" || !option || value === getStatsPeriodValue()) return;
  state.statsFiltersBySeason[getStatsPeriodValue()] = { category: state.activeCategory, filters: state.statsFilters };
  state.statsSeason = option.season;
  state.statsWeek = option.week;
  const saved = state.statsFiltersBySeason[value];
  state.statsFilters = saved?.category === state.activeCategory
    ? saved.filters : createDefaultStatsQualifierState(state.activeCategory, option.season);
  closeAllDataHubQualifierMenus();
  closeAllDataHubTeamMenus();
  closeSortMetaDropdown();
  rebuildDataHubWeeklyStatsRows();
  syncUiState();
  refreshGrid();
  const pending = option.week && !state.statsWeeklySource
    ? ensureDataHubWeeklyRows().then(source => {
      const error = source.weekErrors[option.week];
      if (error) throw new Error(error);
      if (!isDataHubWeeklyStatsView() || getStatsPeriodValue() !== value) return;
      rebuildDataHubWeeklyStatsRows();
      syncUiState();
      refreshGrid();
    })
    : option.season === "2025" ? ensureDataHubHistoricalSeason() : null;
  void pending?.catch(error => console.warn(`Unable to load DataHub period ${value}.`, error));
}

async function fetchCsvText() {
  // DataHub season stats: reuse the same shipped SZN.csv as the Stats page, but
  // resolve it from this page's folder so the standalone reference bundle works in DH-P3.
  const seasonCsvUrl = new URL("../data/NFL-2025_Stats/SZN.csv", window.location.href);
  const response = await fetch(seasonCsvUrl, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Unable to load SZN.csv (${response.status})`);
  }
  return response.text();
}

// Supplemental data mirrors the Stats page merge behavior locally:
// - KTC_1QB / KTC_SFLX provide the dual-format trade value context
// - ADP_2026 provides the dual-format ADP context
async function ensureDataHubSupplementalData() {
  if (state.supplementalDataLoaded) {
    return;
  }

  if (supplementalDataPromise) {
    return supplementalDataPromise;
  }

  supplementalDataPromise = (async () => {
    const [oneQbSheetData, sflxSheetData, adpLookup] = await Promise.all([
      fetchKtcSheetData(KTC_SHEET_BY_FORMAT["1-QB"]),
      fetchKtcSheetData(KTC_SHEET_BY_FORMAT.SFLX),
      fetchDataHubAdpLookup(),
    ]);

    state.ktcSheetData["1-QB"] = oneQbSheetData;
    state.ktcSheetData.SFLX = sflxSheetData;
    state.ktcLookups["1-QB"] = oneQbSheetData.byPlayerId;
    state.ktcLookups.SFLX = sflxSheetData.byPlayerId;
    state.adpByPlayerId = adpLookup;
    state.supplementalDataLoaded = true;
  })()
    .catch((error) => {
      console.error("Data Hub supplemental data load failed.", error);
      state.ktcSheetData["1-QB"] = createEmptyKtcSheetStore();
      state.ktcSheetData.SFLX = createEmptyKtcSheetStore();
      state.ktcLookups["1-QB"] = Object.create(null);
      state.ktcLookups.SFLX = Object.create(null);
      state.adpByPlayerId = Object.create(null);
      state.supplementalDataLoaded = true;
    })
    .finally(() => {
      supplementalDataPromise = null;
    });

  return supplementalDataPromise;
}

async function fetchGoogleSheetCsv(sheetName) {
  const url = `https://docs.google.com/spreadsheets/d/${GOOGLE_SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`;
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) {
    throw new Error(`Failed to fetch ${sheetName}: ${response.status}`);
  }
  return response.text();
}

function createEmptyKtcSheetStore() {
  return {
    entities: [],
    byPlayerId: Object.create(null),
    byEntityKey: Object.create(null),
  };
}

async function fetchKtcSheetData(sheetName) {
  try {
    const csvText = await fetchGoogleSheetCsv(sheetName);
    return parseKtcSheetData(csvText);
  } catch (error) {
    console.error(`Unable to load Data Hub KTC sheet: ${sheetName}`, error);
    return createEmptyKtcSheetStore();
  }
}

async function fetchDataHubAdpLookup() {
  try {
    const csvText = await fetchGoogleSheetCsv(ADP_SHEET_NAME);
    const rows = parseCsv(csvText);
    const adpLookup = Object.create(null);

    rows.forEach((row) => {
      const normalizedRow = buildNormalizedSheetRow(row);
      const playerId = getNormalizedSheetValue(normalizedRow, "SLPR_ID");
      if (!playerId) {
        return;
      }

      adpLookup[playerId] = {
        sflxAdp: toFloatOrNull(getNormalizedSheetValue(normalizedRow, "SFLX_ADP")),
        pprAdp: toFloatOrNull(getNormalizedSheetValue(normalizedRow, "PPR_ADP")),
        // ADP_2026 positional-rank mapping:
        // P-SF_ADP accompanies the 1QB/PPR ADP value, while POS_ADP accompanies
        // SFLX ADP. Name them by their actual destination to prevent inversion.
        oneQbPosRank: toFloatOrNull(getNormalizedSheetValue(normalizedRow, ["P-SF_ADP", "POS_SF_ADP"])),
        sflxPosRank: toFloatOrNull(getNormalizedSheetValue(normalizedRow, "POS_ADP")),
      };
    });

    return adpLookup;
  } catch (error) {
    console.error("Unable to load Data Hub ADP sheet.", error);
    return Object.create(null);
  }
}

function parseKtcSheetData(csvText) {
  const rows = parseCsv(csvText);
  const ktcSheetData = createEmptyKtcSheetStore();

  rows.forEach((row) => {
    const normalizedRow = buildNormalizedSheetRow(row);
    const entity = buildKtcSheetEntity(normalizedRow);
    if (!entity) {
      return;
    }

    ktcSheetData.entities.push(entity);
    if (entity.playerId) {
      ktcSheetData.byPlayerId[entity.playerId] = entity;
    }
    if (entity.entityKey) {
      ktcSheetData.byEntityKey[entity.entityKey] = entity;
    }
  });

  return ktcSheetData;
}

function buildKtcSheetEntity(normalizedRow) {
  const name = getNormalizedSheetValue(normalizedRow, ["PLAYER NAME", "PLAYER", "NAME"]);
  const pos = getNormalizedSheetValue(normalizedRow, "POS").toUpperCase();
  const playerId = getNormalizedSheetValue(normalizedRow, "SLPR_ID");

  if (!name && !playerId) {
    return null;
  }

  return {
    name,
    pos,
    playerId: !playerId || playerId === "NA" ? "" : playerId,
    team: getNormalizedSheetValue(normalizedRow, "TM").toUpperCase(),
    entityKey: buildKtcEntityKey(name, pos),
    ktc: toIntegerOrNull(getNormalizedSheetValue(normalizedRow, ["VALUE", "KTC"])),
    overallRank: toIntegerOrNull(getNormalizedSheetValue(normalizedRow, ["RANK", "OVR", "OVERALL", "SCA"])),
    posRank: getNormalizedSheetValue(normalizedRow, ["POS RK", "POS_RK", "POS|RK", "POS | RK", "POS·RK"]),
    age: toFloatOrNull(getNormalizedSheetValue(normalizedRow, "AGE")),
    rookieYear: getNormalizedSheetValue(normalizedRow, ["RY", "ROOKIE YEAR"]),
    experience: getTradeEntityExperience(getNormalizedSheetValue(normalizedRow, ["EXP", "YEARS"])),
    tier: getNormalizedSheetValue(normalizedRow, "TIER"),
    trend: getNormalizedSheetValue(normalizedRow, "TREND"),
    sheetAdp: toFloatOrNull(getNormalizedSheetValue(normalizedRow, "ADP")),
  };
}

function buildKtcEntityKey(name, pos) {
  const normalizedName = String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  const normalizedPos = String(pos || "").trim().toUpperCase();

  if (!normalizedName && !normalizedPos) {
    return "";
  }

  return `${normalizedName}::${normalizedPos}`;
}

function getKtcSheetEntity(sheetData, playerId, entityKey) {
  if (playerId && sheetData?.byPlayerId?.[playerId]) {
    return sheetData.byPlayerId[playerId];
  }

  if (entityKey && sheetData?.byEntityKey?.[entityKey]) {
    return sheetData.byEntityKey[entityKey];
  }

  return null;
}

function buildNormalizedSheetRow(row) {
  const normalizedRow = new Map();
  Object.entries(row || {}).forEach(([key, value]) => {
    normalizedRow.set(
      normalizeSheetHeader(key).toUpperCase(),
      typeof value === "string" ? value.trim() : String(value ?? "").trim(),
    );
  });
  return normalizedRow;
}

function getNormalizedSheetValue(normalizedRow, names) {
  const candidates = Array.isArray(names) ? names : [names];
  for (const name of candidates) {
    const value = normalizedRow.get(normalizeSheetHeader(name).toUpperCase());
    if (value !== undefined) {
      return value;
    }
  }
  return "";
}

function toIntegerOrNull(value) {
  const parsedValue = Number.parseInt(String(value || "").trim(), 10);
  return Number.isNaN(parsedValue) ? null : parsedValue;
}

function toFloatOrNull(value) {
  const parsedValue = Number.parseFloat(String(value || "").trim());
  return Number.isNaN(parsedValue) ? null : parsedValue;
}

function getActiveKtcLookup() {
  return state.primaryTab === "SFLX"
    ? state.ktcLookups.SFLX
    : state.ktcLookups["1-QB"];
}

async function ensureDataHubRookieData() {
  if (state.rookieDataLoaded) {
    return;
  }

  if (rookieDataPromise) {
    return rookieDataPromise;
  }

  rookieDataPromise = (async () => {
    const rookieCsvRowsByCategory = {
      overview: [],
      passing: [],
      rushing: [],
      receiving: [],
    };

    const rookieProspectByPlayerId = Object.create(null);
    await Promise.all(
      Object.entries(ROOKIE_CSV_URLS_BY_CATEGORY).map(async ([category, relativeUrl]) => {
        const csvText = await fetchDataHubText(new URL(relativeUrl, window.location.href));
        const rows = parseCsv(csvText);
        rookieCsvRowsByCategory[category] = rows;
        rows.forEach((row) => {
          mergeRookieProspectLookupEntry(rookieProspectByPlayerId, row, category);
        });
      }),
    );

    state.rookieProspectByPlayerId = rookieProspectByPlayerId;
    state.rookieCareerRowsByCategory = {
      overview: buildRookieCareerRowsForCategory("overview", rookieCsvRowsByCategory.overview),
      passing: buildRookieCareerRowsForCategory("passing", rookieCsvRowsByCategory.passing),
      rushing: buildRookieCareerRowsForCategory("rushing", rookieCsvRowsByCategory.rushing),
      receiving: buildRookieCareerRowsForCategory("receiving", rookieCsvRowsByCategory.receiving),
    };
    state.rookieTradeRowsBase = buildRookieTradeRowsBase(state.tradeRowsBase, rookieProspectByPlayerId);
    state.rookieDataLoaded = true;
    state.rows = getActiveRowsForView();
  })()
    .catch((error) => {
      console.error("Unable to load Data Hub rookie career CSVs.", error);
      state.rookieProspectByPlayerId = Object.create(null);
      state.rookieCareerRowsByCategory = {
        overview: [],
        passing: [],
        rushing: [],
        receiving: [],
      };
      state.rookieTradeRowsBase = [];
      state.rookieDataLoaded = true;
    })
    .finally(() => {
      rookieDataPromise = null;
      if (isDataHubRookiesView()) {
        syncUiState();
        refreshGrid();
      }
    });

  return rookieDataPromise;
}

function buildRookieCareerRowsForCategory(category, rows) {
  return rows.map((row) => normalizeRow(buildRookieCareerSourceRow(category, row)));
}

function buildRookieCareerSourceRow(category, row) {
  const playerId = getRookiePlayerId(row);
  const playerLookup = playerId ? state.rookieProspectByPlayerId[playerId] : null;
  const overallRank = getFirstUsableRookieValue(row["OVR-RK"], playerLookup?.["OVR-RK"]);
  const sourceRow = {
    SLPR_ID: playerId,
    PLAYER: getFirstUsableRookieValue(row.PLAYER, playerLookup?.PLAYER),
    POS: getFirstUsableRookieValue(row.POS, playerLookup?.POS),
    // Rookies career TM:
    // prefer the TM field carried directly in the CSV row (overview/ALL-Cr.csv)
    // or via the merged prospect lookup, then fall back to the KTC-based
    // resolver so the column stays populated for any players not yet in the CSVs.
    TM: getFirstUsableRookieValue(row.TM, playerLookup?.TM) || resolveRookieCareerTeam(playerId),
    AGE: getFirstUsableRookieValue(row.AGE, playerLookup?.AGE),
    CFB: getFirstUsableRookieValue(row.CFB, playerLookup?.CFB),
    HT: getFirstUsableRookieValue(row.HT, playerLookup?.HT),
    WT: getFirstUsableRookieValue(row.WT, playerLookup?.WT),
    "40dsh": getFirstUsableRookieValue(row["40dsh"], playerLookup?.["40dsh"]),
    Gs: getFirstUsableRookieValue(row.Gs, playerLookup?.Gs),
    GRD: getFirstUsableRookieValue(row.GRD, playerLookup?.GRD),
    TIER: getFirstUsableRookieValue(row.TIER, playerLookup?.TIER),
    // Rookies Prospect Ranks RK:
    // RK is now the visible overall-rank column for every career category,
    // while POS-RK is kept as hidden data for the parenthetical display.
    RK: overallRank,
    "OVR-RK": overallRank,
    "POS-RK": getFirstUsableRookieValue(row["POS-RK"], playerLookup?.["POS-RK"]),
    // Updated CFB draft fields:
    // carry round/pick and overall pick values into every rookies career
    // category so Draft columns stay populated after category
    // switches.
    "RD & PK#": getFirstUsableRookieValue(row["RD & PK#"], playerLookup?.["RD & PK#"]),
    OVR_PK: getFirstUsableRookieValue(row.OVR_PK, playerLookup?.OVR_PK),
    tYDS: row.tYDS,
    tTD: row.tTD,
    OPP: row.OPP,
    "IMP/OPP": row["IMP/OPP"],
    __hasGameLogsSupport: false,
  };

  if (category === "overview") {
    return sourceRow;
  }

  if (category === "passing") {
    sourceRow.paATT = row.paATT;
    sourceRow.CMP = row.CMP;
    sourceRow.paYDS = row.paYDS;
    sourceRow.paTD = row.paTD;
    sourceRow.pa1D = row.pa1D;
    sourceRow.pIMP = row.pIMP;
    sourceRow.INT = row.INT;
    sourceRow.SAC = row.SAC;
    sourceRow["CMP%"] = row["CMP%"];
    sourceRow.YPA = row.YPA;
    sourceRow["pIMP/ATT"] = row["pIMP/ATT"];
    sourceRow.ruYDS = row.ruYDS;
    sourceRow.ruTD = row.ruTD;
    sourceRow.CAR = row.CAR;
    sourceRow.YPC = row.YPC;
    return sourceRow;
  }

  if (category === "rushing") {
    sourceRow.CAR = row.CAR;
    sourceRow.ruYDS = row.ruYDS;
    sourceRow.ruTD = row.ruTD;
    sourceRow.ru1D = row.ru1D;
    sourceRow.MTF = row.MTF;
    sourceRow.YCO = row.YCO;
    sourceRow.YPC = row.YPC;
    sourceRow["MTF/A"] = row["MTF/A"];
    sourceRow["YCO/A"] = row["YCO/A"];
    sourceRow["EXPLSV%"] = row["EXPLSV%"];
    sourceRow.TGT = row.TGT;
    sourceRow.REC = row.REC;
    sourceRow.recYDS = row.recYDS;
    sourceRow.recTD = row.recTD;
    return sourceRow;
  }

  sourceRow.TGT = row.TGT;
  sourceRow.REC = row.REC;
  sourceRow.recYDS = row.recYDS;
  sourceRow.recTD = row.recTD;
  sourceRow.rec1D = row.rec1D ?? row["1D"];
  sourceRow.RR = row.RR;
  sourceRow.YAC = row.YAC;
  sourceRow.AY = row.AY;
  sourceRow.YPR = row.YPR;
  sourceRow.YPRR = row.YPRR;
  sourceRow["1DRR"] = row["1DRR"];
  sourceRow["IMP/RR"] = row["IMP/RR"];
  sourceRow["TGT%"] = row["TGT%"];
  sourceRow.tgtQBR = row.tgtQBR;
  sourceRow["CTST%"] = row["CTST%"];
  sourceRow["DROP%"] = row["DROP%"];
  return sourceRow;
}

function buildRookieTradeRowsBase(tradeRowsBase, rookieProspectByPlayerId) {
  return tradeRowsBase
    .filter((row) => String(row?.__meta?.tradeEntityBucket || "").trim().toLowerCase() === "rookie")
    .map((row) => {
      const playerId = String(row?.__meta?.playerId || row?.SLPR_ID || "").trim();
      const prospect = rookieProspectByPlayerId?.[playerId] || null;
      return {
        ...row,
        // Rookie Trade Values TM:
        // prefer the ALL-Cr.csv CSV team over the KTC trade row team so the
        // Rookies trade table shows the same team as the career table.
        TM: getFirstUsableRookieValue(prospect?.TM, row.TM),
        // prefer the new ALL-Cr.csv prospect AGE joined by SLPR_ID, falling
        // back to the KTC/SZN trade row age so non-age fields stay unchanged.
        AGE: getFirstUsableRookieValue(prospect?.AGE, row.AGE),
        GRD: sanitizeValue(prospect?.GRD),
        TIER: sanitizeValue(prospect?.TIER),
        // Rookies Trade Values RK:
        // override the KTC row rank with the joined prospect OVR-RK, and keep
        // POS-RK hidden so the combined RK cell can append position rank detail.
        RK: sanitizeValue(prospect?.["OVR-RK"]),
        "OVR-RK": sanitizeValue(prospect?.["OVR-RK"]),
        "POS-RK": sanitizeValue(prospect?.["POS-RK"]),
        // Rookie Trade Values draft fields:
        // populate the Draft group from the CFB career lookup while
        // leaving KTC market data on the original trade row.
        "RD & PK#": sanitizeValue(prospect?.["RD & PK#"]),
        OVR_PK: sanitizeValue(prospect?.OVR_PK),
      };
    });
}

function mergeRookieProspectLookupEntry(store, row, category = "overview") {
  const playerId = getRookiePlayerId(row);
  if (!playerId) {
    return;
  }

  const previous = store[playerId] || {};
  store[playerId] = {
    SLPR_ID: playerId,
    PLAYER: getFirstUsableRookieValue(previous.PLAYER, row.PLAYER),
    POS: getFirstUsableRookieValue(previous.POS, row.POS),
    // Rookie prospect team lookup:
    // QB-Cr.csv, RB-Cr.csv, and WT-Cr.csv (passing/rushing/receiving) are the
    // authoritative source for TM per position. Their TM always wins over
    // ALL-Cr.csv (overview). Since CSVs load in parallel via Promise.all we
    // handle both orderings:
    //   - position-specific finishes first  → sets TM; overview won't overwrite
    //   - overview finishes first           → sets TM; position-specific overwrites
    TM: category === "overview"
      ? getFirstUsableRookieValue(previous.TM, row.TM)   // don't overwrite if position CSV already wrote
      : getFirstUsableRookieValue(row.TM, previous.TM),  // position CSV always wins
    AGE: getFirstUsableRookieValue(previous.AGE, row.AGE),
    CFB: getFirstUsableRookieValue(previous.CFB, row.CFB),
    HT: getFirstUsableRookieValue(previous.HT, row.HT),
    WT: getFirstUsableRookieValue(previous.WT, row.WT),
    "40dsh": getFirstUsableRookieValue(previous["40dsh"], row["40dsh"]),
    Gs: getFirstUsableRookieValue(previous.Gs, row.Gs),
    GRD: getFirstUsableRookieValue(previous.GRD, row.GRD),
    TIER: getFirstUsableRookieValue(previous.TIER, row.TIER),
    "OVR-RK": getFirstUsableRookieValue(previous["OVR-RK"], row["OVR-RK"]),
    "POS-RK": getFirstUsableRookieValue(previous["POS-RK"], row["POS-RK"]),
    // Rookie prospect draft lookup:
    // keep the new CFB draft columns available to both rookies subviews from
    // the shared SLPR_ID merge path.
    "RD & PK#": getFirstUsableRookieValue(previous["RD & PK#"], row["RD & PK#"]),
    OVR_PK: getFirstUsableRookieValue(previous.OVR_PK, row.OVR_PK),
  };
}

function getRookiePlayerId(row) {
  return String(row?.SLPR_ID || row?.slpr_id || "").trim();
}

function getFirstUsableRookieValue(...values) {
  const usableValue = values.find((value) => !isRookieLookupMissingValue(value));
  return usableValue == null ? "" : usableValue;
}

function isRookieLookupMissingValue(value) {
  const normalizedValue = String(value ?? "").trim().toUpperCase();
  return !normalizedValue || normalizedValue === "NA" || normalizedValue === "#N/A";
}

function resolveRookieCareerTeam(playerId) {
  const sflxTeam = String(state.ktcLookups?.SFLX?.[playerId]?.team || "").trim().toUpperCase();
  if (sflxTeam && sflxTeam !== "NA") {
    return sflxTeam;
  }

  const oneQbTeam = String(state.ktcLookups?.["1-QB"]?.[playerId]?.team || "").trim().toUpperCase();
  if (oneQbTeam && oneQbTeam !== "NA") {
    return oneQbTeam;
  }

  return "UD";
}

// Rebuild both Stats seasons and the Trade Values rows from their cached sources.
// The Trade Fantasy group reads the normalized 2026 DH rows used by default
// Stats, while its other identity and market fields keep their existing sources.
function rebuildDataHubRows() {
  const oneQbSheetData = state.ktcSheetData["1-QB"] || createEmptyKtcSheetStore();
  const sflxSheetData = state.ktcSheetData.SFLX || createEmptyKtcSheetStore();
  const oneQbLookup = oneQbSheetData.byPlayerId || Object.create(null);
  const sflxLookup = sflxSheetData.byPlayerId || Object.create(null);
  const adpLookup = state.adpByPlayerId || Object.create(null);
  const statsRowsBase = state.rawSeasonRows.map((row) => {
    const enrichedRow = enrichSeasonRow(row, {
      oneQbLookup,
      sflxLookup,
      adpLookup,
    });
    return normalizeRow(enrichedRow);
  });
  const statsRowsByPlayerId = buildStatsRowsByPlayerId(statsRowsBase);
  const stats2026Rows = state.stats2026.rawRows.map((row) => {
    const enrichedRow = enrichSeasonRow(row, { oneQbLookup, sflxLookup, adpLookup });
    if (["WR", "TE"].includes(row.POS)) {
      // 2026 W/T displays the workbook's recAY field as AY; recIMP/R is
      // already an exact source header and keeps its per-reception value.
      enrichedRow.AY = row.recAY;
    }
    return normalizeRow(enrichedRow);
  });
  const tradeRowsBase = buildTradeRowsBase({
    sflxSheetData,
    oneQbSheetData,
    adpLookup,
    statsRowsByPlayerId,
    fantasy2026RowsByPlayerId: buildStatsRowsByPlayerId(stats2026Rows),
  });

  state.statsRowsBase = statsRowsBase;
  state.stats2026.rows = stats2026Rows;
  rebuildDataHubWeeklyStatsRows();
  rebuildStatsPositionalRanks();
  state.tradeRowsBase = tradeRowsBase;
  if (state.rookieDataLoaded) {
    state.rookieTradeRowsBase = buildRookieTradeRowsBase(tradeRowsBase, state.rookieProspectByPlayerId);
  }
  state.statsRowsByPlayerId = statsRowsByPlayerId;
  state.rows = getActiveRowsForView();
  state.modalRankCache = buildDataHubModalRankCache(getDataHubStatsRowsForSeason(state.currentModalSeason), state.currentModalSeason);

  syncUiState();
  refreshGrid();
}

// Rank every Stats schema, including the newer QB/RB/W/T columns. This pool is
// independent of the visible category, search and selected qualifier threshold.
function rebuildStatsPositionalRanks() {
  const columns = [...Object.values(STATS_COLUMN_SETS).flat(), ...STATS_PASSING_COLUMNS_2026, ...STATS_RUSHING_COLUMNS_2026, ...STATS_RECEIVING_COLUMNS_2026];
  const elapsedWeeks2025 = getStatsElapsedWeeks("2025");
  state.statsPositionalRanksBySeason["2025"] = buildStatsPositionalRanks(state.statsRowsBase, columns, "2025", 18, elapsedWeeks2025);
  const { rows, defaultRanks, weeksOfData } = state.stats2026;
  const elapsedWeeks = getStatsElapsedWeeks("2026");
  state.statsPositionalRanksBySeason["2026"] = defaultRanks && elapsedWeeks === weeksOfData
    ? new WeakMap(rows.map(row => [row, defaultRanks[row.__meta.playerId] || {}]))
    : buildStatsPositionalRanks(rows, columns, "2026", weeksOfData, elapsedWeeks);

  // Rank the Passing table's DP% separately so Compare can keep reading its existing season rank index.
  state.statsPassingDpRanksBySeason["2025"] = buildStatsPositionalRanks(
    state.statsRowsBase, PASSING_TABLE_HIGHER_IS_BETTER, "2025", 18, elapsedWeeks2025, PASSING_TABLE_HIGHER_IS_BETTER,
  );
  state.statsPassingDpRanksBySeason["2026"] = buildStatsPositionalRanks(
    rows, PASSING_TABLE_HIGHER_IS_BETTER, "2026", weeksOfData, elapsedWeeks, PASSING_TABLE_HIGHER_IS_BETTER,
  );
}

// Normalize each completed week's own CSV lines through the existing table
// formatter. Enrichment supplies market metadata only, never season statistics.
function rebuildDataHubWeeklyStatsRows() {
  const sourceRows = state.statsWeeklySource?.weeklyRows || {};
  const week = state.statsWeek;
  if (!week || !sourceRows[week]) return;
  const lookups = { oneQbLookup: state.ktcSheetData["1-QB"]?.byPlayerId || {},
    sflxLookup: state.ktcSheetData.SFLX?.byPlayerId || {}, adpLookup: state.adpByPlayerId || {} };
  const columns = [...Object.values(STATS_COLUMN_SETS).flat(), ...STATS_PASSING_COLUMNS_2026, ...STATS_RUSHING_COLUMNS_2026, ...STATS_RECEIVING_COLUMNS_2026];
  const rows = getDataHubWeeklyTableSourceRows(sourceRows, week).map(row => normalizeRow(enrichSeasonRow(row, lookups)));
  state.statsWeeklyRows[week] = rows;
  state.statsWeeklyPositionalRanks[week] = buildStatsPositionalRanks(
    rows, getDataHubWeeklyColumns(columns), "2026", 1, 1, PASSING_TABLE_HIGHER_IS_BETTER,
  );
}

// Use the same recorded-week cutoff as Game Logs' divider when WK data exists.
// Before modal-only WK loading, DH games progression supplies the season week;
// this preserves independent main-table loading and the existing volume gates.
function getStatsElapsedWeeks(season = state.statsSeason) {
  const recordedWeek = state.seasonDataCache[season]?.latestRecordedWeek;
  if (Number.isFinite(recordedWeek) && recordedWeek > 0) return recordedWeek;
  return season === "2026" ? state.stats2026.weeksOfData : DATAHUB_MAX_WEEKS;
}

function buildStatsRowsByPlayerId(rows) {
  const rowsByPlayerId = Object.create(null);

  rows.forEach((row) => {
    const playerId = String(row?.__meta?.playerId || "").trim();
    if (!playerId) {
      return;
    }

    rowsByPlayerId[playerId] = row;
  });

  return rowsByPlayerId;
}

function getActiveRowsForView(pageView = state.activePageView) {
  if (pageView === "adp-values") {
    // Trade Values row source:
    // keep the full KTC_SFLX-driven row set available here so the view-level
    // entity toggles can hide vets, rookies, and picks later in one place.
    return [...state.tradeRowsBase];
  }

  if (pageView === "rookies-trade") {
    return [...state.rookieTradeRowsBase];
  }

  if (pageView === "rookies-career") {
    return [...(state.rookieCareerRowsByCategory[state.activeCategory] || [])];
  }

  return isDataHubWeeklyStatsView()
    ? [...(state.statsWeeklyRows[state.statsWeek] || [])]
    : [...getDataHubStatsRowsForSeason()];
}

function buildTradeRowsBase({ sflxSheetData, oneQbSheetData, adpLookup, statsRowsByPlayerId, fantasy2026RowsByPlayerId }) {
  return (sflxSheetData.entities || []).map((sflxEntity) => {
    const entityKey = sflxEntity.entityKey || buildKtcEntityKey(sflxEntity.name, sflxEntity.pos);
    const oneQbEntity = getKtcSheetEntity(oneQbSheetData, sflxEntity.playerId, entityKey);
    const statsRow = sflxEntity.playerId ? statsRowsByPlayerId[sflxEntity.playerId] : null;
    // Trade Values Fantasy group: copy the default Stats tab's 2026 FPTS and
    // PPG for the same player. Keep 2025 rows out of this season's values.
    const fantasy2026Row = sflxEntity.playerId ? fantasy2026RowsByPlayerId[sflxEntity.playerId] : null;
    const adpEntry = sflxEntity.playerId ? adpLookup?.[sflxEntity.playerId] : null;
    const oneQbAdpValue = Number.isFinite(adpEntry?.pprAdp) ? adpEntry.pprAdp : oneQbEntity?.sheetAdp;
    const sflxAdpValue = Number.isFinite(adpEntry?.sflxAdp) ? adpEntry.sflxAdp : sflxEntity.sheetAdp;
    // Trade Values entity classification:
    // targets the DataHub Trade Values entity filters and the Rookies Trade
    // Values subview. Rookie status comes from KTC EXP === 0 only; TM stays
    // display-only here so drafted rookies are not misclassified as vets.
    const resolvedTeam = resolveTradeEntityTeam(sflxEntity, statsRow);
    const tradeEntityExperience = getTradeEntityExperience(sflxEntity.experience, oneQbEntity?.experience);
    const tradeEntityBucket = getTradeEntityBucket(sflxEntity.pos, sflxEntity.experience, oneQbEntity?.experience);
    const tradeSourceRow = {
      PLAYER: sflxEntity.name,
      "PLAYER NAME": sflxEntity.name,
      SLPR_ID: sflxEntity.playerId,
      RK: formatIntegerString(sflxEntity.overallRank),
      POS: sflxEntity.pos,
      TM: resolvedTeam,
      AGE: formatTradeEntityAge(sflxEntity.age, statsRow?.AGE),
      G: fantasy2026Row?.G,
      FPTS: fantasy2026Row?.FPTS,
      PPG: fantasy2026Row?.PPG,
      VALUE: formatIntegerString(oneQbEntity?.ktc),
      ADP: formatFixedString(oneQbAdpValue, 1),
      "POS·ADP": formatFixedString(adpEntry?.oneQbPosRank, 1),
      "POS RK": sflxEntity.posRank,
      RY: sflxEntity.rookieYear,
      EXP: tradeEntityExperience,
      "KTC 1QB": formatIntegerString(oneQbEntity?.ktc),
      "KTC SFLX": formatIntegerString(sflxEntity.ktc),
      "1QB ADP": formatFixedString(oneQbAdpValue, 1),
      "SFLX ADP": formatFixedString(sflxAdpValue, 1),
      "1QB DIFF": formatTradeDiffString(getTradeDiffValue(oneQbEntity?.overallRank, oneQbAdpValue)),
      "SFLX DIFF": formatTradeDiffString(getTradeDiffValue(sflxEntity.overallRank, sflxAdpValue)),
      __oneQbOverallRank: oneQbEntity?.overallRank ?? null,
      __sflxOverallRank: sflxEntity.overallRank ?? null,
      // Live ADP positional ranks:
      // carry the format-specific ranks from ADP_2026 as metadata so the table
      // can display WR12-style annotations without changing sortable values.
      __oneQbAdpPosRank: adpEntry?.oneQbPosRank ?? null,
      __sflxAdpPosRank: adpEntry?.sflxPosRank ?? null,
      __oneQbDiffWinner: getTradeDiffWinner(oneQbEntity?.overallRank, oneQbAdpValue),
      __sflxDiffWinner: getTradeDiffWinner(sflxEntity.overallRank, sflxAdpValue),
      __hasGameLogsSupport: Boolean(statsRow?.__meta?.playerId),
      __tradeEntityType: sflxEntity.pos === "RDP" ? "pick" : "player",
      __tradeEntityBucket: tradeEntityBucket,
    };

    return normalizeRow(tradeSourceRow);
  });
}

function resolveTradeEntityTeam(entity, statsRow) {
  const sheetTeam = String(entity?.team || "").trim().toUpperCase();
  if (sheetTeam && sheetTeam !== "NA") {
    return sheetTeam;
  }

  const statsTeam = String(statsRow?.TM || "").trim().toUpperCase();
  return statsTeam || "FA";
}

function formatTradeEntityAge(ageValue, fallbackAge) {
  const resolvedAge = Number.isFinite(ageValue)
    ? ageValue
    : toComparableNumber(fallbackAge);
  return formatFixedString(resolvedAge, 1);
}

function enrichSeasonRow(sourceRow, { oneQbLookup, sflxLookup, adpLookup }) {
  const enrichedRow = { ...sourceRow };
  const playerId = String(sourceRow.SLPR_ID || sourceRow.slpr_id || "").trim();
  const oneQbEntry = playerId ? oneQbLookup?.[playerId] : null;
  const sflxEntry = playerId ? sflxLookup?.[playerId] : null;
  const adpEntry = playerId ? adpLookup?.[playerId] : null;
  const fallbackRank = toComparableNumber(sourceRow.RK ?? sourceRow.PRK_PPR);
  const gamesPlayed = getDataHubGamesPlayedValue(sourceRow);
  const fantasyPoints = toComparableNumber(sourceRow.FPTS ?? sourceRow.FPT_PPR);
  const ppg = computePpgValue(fantasyPoints, gamesPlayed);

  // DataHub table enrichment:
  // attach both KTC formats and both ADP formats to every row so the Stats
  // tab can omit market columns entirely while the Trade Values tab can render
  // both league formats side-by-side from the same cached dataset.
  enrichedRow.RK = formatIntegerString(oneQbEntry?.overallRank ?? fallbackRank);
  enrichedRow["KTC 1QB"] = formatIntegerString(oneQbEntry?.ktc);
  enrichedRow["KTC SFLX"] = formatIntegerString(sflxEntry?.ktc);
  enrichedRow["1QB ADP"] = formatFixedString(adpEntry?.pprAdp, 1);
  enrichedRow["SFLX ADP"] = formatFixedString(adpEntry?.sflxAdp, 1);
  const oneQbDiff = getTradeDiffValue(oneQbEntry?.overallRank, adpEntry?.pprAdp);
  const sflxDiff = getTradeDiffValue(sflxEntry?.overallRank, adpEntry?.sflxAdp);
  enrichedRow["1QB DIFF"] = formatTradeDiffString(oneQbDiff);
  enrichedRow["SFLX DIFF"] = formatTradeDiffString(sflxDiff);
  enrichedRow.__oneQbOverallRank = oneQbEntry?.overallRank ?? null;
  enrichedRow.__sflxOverallRank = sflxEntry?.overallRank ?? null;
  enrichedRow.__oneQbDiffWinner = getTradeDiffWinner(oneQbEntry?.overallRank, adpEntry?.pprAdp);
  enrichedRow.__sflxDiffWinner = getTradeDiffWinner(sflxEntry?.overallRank, adpEntry?.sflxAdp);
  // Legacy modal metadata fields:
  // keep the hidden default 1-QB context available for page-local modal and
  // ownership summaries that still read the existing VALUE / ADP fields.
  enrichedRow.VALUE = formatIntegerString(oneQbEntry?.ktc);
  enrichedRow.ADP = formatFixedString(adpEntry?.pprAdp, 1);
  enrichedRow["POS·ADP"] = formatFixedString(adpEntry?.oneQbPosRank, 1);
  enrichedRow.PPG = formatFixedString(ppg, 1);
  enrichedRow.__hasGameLogsSupport = Boolean(playerId && String(sourceRow.POS || "").trim().toUpperCase() !== "RDP");

  return enrichedRow;
}

function computePpgValue(fantasyPoints, gamesPlayed) {
  if (!Number.isFinite(fantasyPoints)) {
    return null;
  }

  if (!Number.isFinite(gamesPlayed) || gamesPlayed <= 0) {
    return null;
  }

  return fantasyPoints / gamesPlayed;
}

// DataHub PPG source:
// mirror the Stats page season CSV path by preferring `GM_P` / aliased `G` for
// games played, with `GM` only as a final fallback for rows that lack the season
// totals field.
function getDataHubGamesPlayedValue(source = {}) {
  return toComparableNumber(source.GM_P ?? source.G ?? source.GM);
}

function formatIntegerString(value) {
  if (!Number.isFinite(value)) {
    return null;
  }
  return String(Math.round(value));
}

function formatFixedString(value, decimals) {
  if (!Number.isFinite(value)) {
    return null;
  }
  return Number(value).toFixed(decimals);
}

function getTradeDiffValue(ktcRank, adpValue) {
  if (!Number.isFinite(ktcRank) || !Number.isFinite(adpValue)) {
    return null;
  }

  return Math.abs(Number(ktcRank) - Number(adpValue));
}

function getTradeDiffWinner(ktcRank, adpValue) {
  if (!Number.isFinite(ktcRank) || !Number.isFinite(adpValue)) {
    return "";
  }

  if (Number(ktcRank) === Number(adpValue)) {
    return "";
  }

  return Number(ktcRank) < Number(adpValue) ? "ktc" : "adp";
}

function formatTradeDiffString(value) {
  if (!Number.isFinite(value)) {
    return null;
  }

  return Number(value).toFixed(1).replace(/\.0$/, "");
}

async function handlePickedFile(event) {
  const [file] = event.target.files || [];
  if (!file) {
    return;
  }

  try {
    showOverlay({
      title: "Importing SZN.csv",
      description:
        "Parsing the selected local file and merging it with the Data Hub KTC + ADP lookups.",
    });
    await ensureDataHubSupplementalData();
    const csvText = await file.text();
    applyCsvText(csvText);
    hideOverlay();
  } catch (error) {
    console.error(error);
    showOverlay({
      title: "Could not read the selected file",
      description:
        "Select the local SZN.csv file from this folder and try again.",
      showActions: true,
    });
  } finally {
    filePickerInput.value = "";
  }
}

// Normalize the current CSV payload into app state, then rebuild every derived
// view (formatting tiers, search results, row count, and the two-pane table).
function applyCsvText(csvText) {
  state.rawSeasonRows = parseCsv(csvText).filter(
    (row) => (row.NM || "").trim() || (row.POS || "").trim(),
  );

  rebuildDataHubRows();
}

// Refreshing the grid always follows the same pipeline:
// category filter -> formatting metrics -> free-text search -> sort -> render.
function refreshGrid() {
  ensureValidActiveSort();
  rebuildGridData();
  applySortedRows();
}

// DataHub sort performance pass:
// cache the expensive category/search work once so repeated header clicks only
// redo the active sort and render instead of rebuilding the whole pipeline.
function rebuildGridData() {
  state.visibleRows = getVisibleRows();
  state.searchedRows = state.visibleRows.filter(matchesSearch);
  // DataHub conditional formatting:
  // calculate tiers from the post-filter, post-search rows so the visible table
  // always drives the active heat range rather than the hidden remainder.
  state.columnFormatting = buildColumnFormatting(state.searchedRows);
}

function applySortedRows() {
  state.displayedRows = sortRows(state.searchedRows);
  renderTable();
  updateSortMetaPill();
  updateRowCount();
}

function resolveDataHubContentView(pageTab = state.activePageTab) {
  if (CONTENT_PAGE_VIEWS.has(pageTab)) {
    return pageTab;
  }

  if (pageTab === "rookies") {
    return getActiveRookiesSubview();
  }

  return DATAHUB_PAGE_TAB_TO_CONTENT_VIEW[pageTab] || state.activePageView || "stats";
}

function getDataHubHeroTitle(pageTab = state.activePageTab) {
  if (pageTab === "stats") return `${state.statsSeason}${state.statsWeek ? ` WK·${state.statsWeek}` : ""} Stats & Advanced Analytics`;
  return PAGE_TITLES[pageTab]
    || PAGE_TITLES[resolveDataHubContentView(pageTab)]
    || PAGE_TITLES.stats;
}

// Sync the non-table shell controls so the header, chips, and receiving
// subfilters stay aligned with the active in-memory state.
function syncUiState() {
  const viewConfig = getViewFilterConfig();
  state.activeCategory = getStoredCategoryForView(state.activePageView);
  state.rows = getActiveRowsForView();
  ensureValidActiveSort();
  syncPageTabButtons();
  mainTitle.textContent = getDataHubHeroTitle();
  activeViewLabel.textContent = getActiveViewLabelText();
  syncStatsPositionalRankMeta();
  updateSortMetaPill();
  syncComparisonControls();
  document.body.dataset.datahubView = state.activePageView;
  document.body.dataset.datahubTab = state.activePageTab;

  primaryTabButtons.forEach((button) => {
    const isActive = button.dataset.primaryTab === state.primaryTab;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-selected", String(isActive));
  });

  controlMounts.forEach((mount) => {
    mount.root.dataset.view = state.activePageView;
    syncRookiesModeControls(mount);
    renderCategoryButtons(viewConfig, mount.categoryRow);
    renderReceivingSubfilters(viewConfig, mount.receivingSubfilters);
    if (mount.receivingSubfilters) {
      // DataHub now mirrors the Stats-page receiving interaction:
      // WR / TE render inside the Receiving category slot, so the legacy extra
      // row stays empty and hidden in every control mount.
      mount.receivingSubfilters.hidden = true;
    }
    syncTradeEntityControls(mount);
    syncStatsQualifierControls(mount);
  });

  syncSearchInputs();
  syncDataHubChartUi();
}

function syncComparisonControls() {
  const canOpenComparison = Boolean(comparisonModalRoot && getDataHubStatsRowsForSeason().length);
  comparisonOpenButtons.forEach((button) => {
    const isDisabled = !canOpenComparison || state.isComparisonModalOpening;
    button.disabled = isDisabled;
    button.setAttribute("aria-disabled", String(isDisabled));
    button.classList.toggle("is-loading", state.isComparisonModalOpening);
    if (state.isComparisonModalOpening) {
      button.setAttribute("aria-busy", "true");
    } else {
      button.removeAttribute("aria-busy");
    }
  });
}

// ---------------------------------------------------------------------------
// DataHub hero chart widgets
// ---------------------------------------------------------------------------
// These helpers keep the chart lane shared between page views while swapping
// the underlying widget content so Stats and Trade Values can each own the
// same desktop panel and mobile modal without duplicating the shell markup.
function syncDataHubChartUi() {
  const chartConfig = getDataHubHeroChartConfig();
  const shouldShowChart = Boolean(chartConfig);

  if (chartDesktopPanel) {
    chartDesktopPanel.hidden = !shouldShowChart || state.isCompactViewport;
  }

  if (chartToggleButton) {
    chartToggleButton.hidden = !shouldShowChart || !state.isCompactViewport;
    chartToggleButton.setAttribute("aria-expanded", String(state.isChartModalOpen));
  }

  if (!shouldShowChart) {
    closeDataHubChartModal({ restoreFocus: false });
    return;
  }

  if (state.isCompactViewport) {
    if (chartDesktopPanel) {
      chartDesktopPanel.hidden = true;
    }

    if (state.isChartModalOpen) {
      const mobileWidget = ensureDataHubHeroChartWidget("mobile", chartConfig.key);
      requestAnimationFrame(() => {
        mobileWidget?.resize?.();
      });
    }
    return;
  }

  closeDataHubChartModal({ restoreFocus: false });
  const desktopWidget = ensureDataHubHeroChartWidget("desktop", chartConfig.key);
  requestAnimationFrame(() => {
    desktopWidget?.resize?.();
  });
}

function getDataHubHeroChartConfig(viewKey = state.activePageTab) {
  return DATAHUB_HERO_CHART_CONFIGS[viewKey]
    || DATAHUB_HERO_CHART_CONFIGS[resolveDataHubContentView(viewKey)]
    || null;
}

function getDataHubHeroChartRoot(widgetKey) {
  return widgetKey === "mobile" ? chartMobileRoot : chartDesktopRoot;
}

function syncDataHubHeroChartFrame(widgetRoot, chartConfig) {
  if (!widgetRoot || !chartConfig) {
    return;
  }

  const chartTitle = widgetRoot.querySelector("[data-chart-title]");
  const chartAxisX = widgetRoot.querySelector("[data-chart-axis-x]");
  const chartAxisY = widgetRoot.querySelector("[data-chart-axis-y]");

  widgetRoot.dataset.chartView = chartConfig.key;
  widgetRoot.setAttribute("aria-label", chartConfig.ariaLabel);

  if (chartTitle) {
    chartTitle.textContent = chartConfig.title;
  }

  if (chartAxisX) {
    chartAxisX.textContent = chartConfig.xAxisLabel || "";
    chartAxisX.hidden = !chartConfig.xAxisLabel;
  }

  if (chartAxisY) {
    chartAxisY.textContent = chartConfig.yAxisLabel || "";
    chartAxisY.hidden = !chartConfig.yAxisLabel;
  }
}

function ensureDataHubHeroChartWidget(widgetKey, viewKey = state.activePageTab) {
  const widgetRoot = getDataHubHeroChartRoot(widgetKey);
  if (!widgetRoot) {
    return null;
  }

  const chartConfig = getDataHubHeroChartConfig(viewKey);
  if (!chartConfig) {
    return null;
  }

  const existingWidget = state.heroChartWidgets?.[widgetKey];
  if (existingWidget?.viewKey === chartConfig.key && existingWidget.root === widgetRoot) {
    syncDataHubHeroChartFrame(widgetRoot, chartConfig);
    // Live Trade Values chart refresh:
    // supplemental KTC/ADP feeds can finish after this widget is first mounted,
    // so refresh an existing widget whenever the page shell resynchronizes.
    existingWidget.refresh?.();
    return existingWidget;
  }

  if (existingWidget) {
    existingWidget.dispose?.();
    state.heroChartWidgets[widgetKey] = null;
  }

  const widget = createDataHubHeroChartWidget(widgetRoot, widgetKey, chartConfig);
  state.heroChartWidgets[widgetKey] = widget;
  return widget;
}

function getDataHubHeroChartMarkup(chartConfig) {
  return chartConfig?.template === "rookies"
    ? DATAHUB_ROOKIES_CHART_TEMPLATE
    : DATAHUB_STANDARD_CHART_TEMPLATE;
}

function ensureDataHubHeroChartMarkup(widgetRoot, chartConfig) {
  if (!widgetRoot || !chartConfig) {
    return;
  }

  if (widgetRoot.dataset.chartTemplate === chartConfig.template) {
    return;
  }

  widgetRoot.innerHTML = getDataHubHeroChartMarkup(chartConfig);
  widgetRoot.dataset.chartTemplate = chartConfig.template;
}

function createDataHubHeroChartWidget(widgetRoot, widgetKey, chartConfig) {
  if (chartConfig.template === "rookies") {
    return createDataHubRookiesChartWidget(widgetRoot, widgetKey, chartConfig);
  }

  return createDataHubStandardHeroChartWidget(widgetRoot, widgetKey, chartConfig);
}

function createDataHubStandardHeroChartWidget(widgetRoot, widgetKey, chartConfig) {
  ensureDataHubHeroChartMarkup(widgetRoot, chartConfig);
  const chartCanvas = widgetRoot.querySelector("[data-chart-canvas]");
  const summaryHost = widgetRoot.querySelector("[data-chart-summary]");

  if (!chartCanvas || !summaryHost) {
    return null;
  }

  syncDataHubHeroChartFrame(widgetRoot, chartConfig);

  const echartsApi = getDataHubEchartsApi();
  if (!echartsApi) {
    chartConfig.renderSummary(summaryHost);
    return {
      key: widgetKey,
      viewKey: chartConfig.key,
      root: widgetRoot,
      refresh: () => chartConfig.renderSummary(summaryHost),
      resize: () => {},
      dispose: () => {},
    };
  }

  const chart = echartsApi.init(chartCanvas, null, { renderer: "svg" });
  const refresh = () => {
    // Standard chart data refresh:
    // rebuild both the plot and its summary from current in-memory rows while
    // preserving the existing chart instance, resize observer, and shell.
    chartConfig.renderSummary(summaryHost);
    chart.setOption(chartConfig.buildOption(echartsApi), true);
  };
  refresh();

  const resize = () => {
    if (!widgetRoot.isConnected || chart.isDisposed()) {
      return;
    }
    chart.resize();
  };

  const resizeObserver = typeof ResizeObserver === "function"
    ? new ResizeObserver(() => resize())
    : null;
  resizeObserver?.observe(widgetRoot);

  return {
    key: widgetKey,
    viewKey: chartConfig.key,
    root: widgetRoot,
    chart,
    refresh,
    resize,
    dispose: () => {
      resizeObserver?.disconnect();
      if (!chart.isDisposed()) {
        chart.dispose();
      }
    },
  };
}

function getDataHubEchartsApi() {
  if (window.echarts) {
    return window.echarts;
  }

  if (!hasWarnedMissingEcharts) {
    console.warn("DataHub chart widget skipped because ECharts is unavailable.");
    hasWarnedMissingEcharts = true;
  }

  return null;
}

function renderDataHubTop60SummaryChips(summaryHost) {
  summaryHost.innerHTML = DATAHUB_TOP60_CHART_SERIES
    .map((series) => `
      <div
        class="datahub-top60-chart__stat-chip"
        style="
          --datahub-chart-chip-line: linear-gradient(90deg, ${series.lineStart}, ${series.lineEnd});
          --datahub-chart-chip-dot: linear-gradient(135deg, ${series.lineStart}, ${series.lineEnd});
          box-shadow:
            0 2px 8px rgba(0,0,0,0.28),
            inset 0 1px 0 rgba(255,255,255,0.03),
            0 0 0 1px rgba(255,255,255,0.02),
            0 -3px 10px ${series.glow};
        "
      >
        <div class="datahub-top60-chart__stat-chip-top">
          <span class="datahub-top60-chart__stat-dot"></span>
          <span class="datahub-top60-chart__stat-label">${series.key}</span>
        </div>

        <div class="datahub-top60-chart__stat-chip-bottom">
          <span class="datahub-top60-chart__stat-count">${series.count}</span>
          <span class="datahub-top60-chart__stat-meta">
            <span class="datahub-top60-chart__stat-sub">Top 60</span>
            <span class="datahub-top60-chart__stat-pct">${series.pct.toFixed(1)}%</span>
          </span>
        </div>
      </div>
    `)
    .join("");
}

function renderDataHubTradeValuesSummaryChips(summaryHost) {
  const chartData = getDataHubTradeValuesChartData();
  const summaries = DATAHUB_TRADE_VALUES_CHART_POSITIONS.map((positionGroup) => {
    const players = chartData.filter((row) => row.pos === positionGroup.key);
    const count = players.length;
    const totalShift = players.reduce((sum, row) => sum + (row.adp - row.ktc), 0);
    const avgDiff = count ? totalShift / count : 0;

    return {
      ...positionGroup,
      count,
      avgDiff,
      // No sign — just the absolute diff value for display.
      shiftText: count ? Math.abs(avgDiff).toFixed(1) : "-",
      // Green for diffs under 3 (QB/RB/WR), reddish for 3+ (TE).
      shiftColor:
        count > 0
          ? Math.abs(avgDiff) < 3
            ? "#06ff97"
            : "#ff4187"
          : "rgba(255,255,255,0.72)",
    };
  });

  summaryHost.innerHTML = summaries
    .map((item) => `
      <div
        class="datahub-top60-chart__stat-chip"
        style="
          --datahub-chart-chip-line: linear-gradient(90deg, ${item.lineStart}, ${item.lineEnd});
          --datahub-chart-chip-dot: linear-gradient(135deg, ${item.lineStart}, ${item.lineEnd});
          --datahub-chart-chip-glow: ${item.glow};
          --datahub-chart-shift-color: ${item.shiftColor};
          box-shadow:
            0 2px 8px rgba(0,0,0,0.28),
            inset 0 1px 0 rgba(255,255,255,0.03),
            0 0 0 1px rgba(255,255,255,0.02),
            0 -3px 10px ${item.glow};
        "
      >
        <div class="datahub-top60-chart__stat-chip-top">
          <span class="datahub-top60-chart__stat-dot"></span>
          <span class="datahub-top60-chart__stat-label">${item.key}</span>
        </div>

        <div class="datahub-top60-chart__stat-chip-bottom datahub-top60-chart__stat-chip-bottom--split">
          <div class="datahub-top60-chart__stat-block">
            <span class="datahub-top60-chart__stat-count">${item.count}</span>
            <span class="datahub-top60-chart__stat-sub">COUNT</span>
          </div>
          <span class="datahub-top60-chart__stat-divider" aria-hidden="true"></span>
          <div class="datahub-top60-chart__stat-block">
            <span class="datahub-top60-chart__stat-count datahub-top60-chart__stat-shift">${item.shiftText}</span>
            <span class="datahub-top60-chart__stat-sub">AVG DIFF</span>
          </div>
        </div>
      </div>
    `)
    .join("");
}

function getDataHubTradeValuesChartData() {
  const supportedPositions = new Set(
    DATAHUB_TRADE_VALUES_CHART_POSITIONS.map((positionGroup) => positionGroup.key),
  );

  // Live Trade Values chart dataset:
  // select the current SFLX ADP top 15 from the fully enriched trade rows, then
  // reverse them for the chart's bottom-to-top category-axis presentation.
  return (state.tradeRowsBase || [])
    .map((row) => ({
      name: formatDataHubTradeValuesChartName(row?.__meta?.fullName || row?.PLAYER),
      fullName: String(row?.__meta?.fullName || row?.PLAYER || "").trim(),
      pos: String(row?.__meta?.pos || row?.POS || "").trim().toUpperCase(),
      ktc: toComparableNumber(row?.__meta?.ktcSflxRank),
      adp: toComparableNumber(row?.["SFLX ADP"]),
    }))
    .filter((row) => (
      supportedPositions.has(row.pos)
      && Number.isFinite(row.ktc)
      && Number.isFinite(row.adp)
    ))
    .sort((left, right) => left.adp - right.adp)
    .slice(0, DATAHUB_TRADE_VALUES_CHART_LIMIT)
    .sort((left, right) => right.adp - left.adp);
}

function formatDataHubTradeValuesChartName(playerName) {
  // Trade Values chart labels:
  // reuse the table's first-initial abbreviation and remove its single space
  // after the period so live names stay inside the chart's compact Y-axis lane.
  return abbreviatePlayerName(playerName).replace(". ", ".");
}

function buildDataHubTop60ChartOption(echartsApi) {
  return {
    animationDuration: 450,
    backgroundColor: "transparent",
    grid: {
      left: 30,
      right: 8,
      top: 16,
      bottom: 44,
      containLabel: false,
    },
    tooltip: {
      trigger: "axis",
      backgroundColor: "rgba(5,6,11,0.96)",
      borderColor: "rgba(255,255,255,0.10)",
      borderWidth: 1,
      textStyle: {
        color: "#fff",
        fontSize: 12,
        fontFamily: "'Product Sans', 'Google Sans', sans-serif",
      },
      axisPointer: {
        type: "line",
        lineStyle: {
          color: "rgba(255,255,255,0.14)",
          width: 1,
        },
      },
      extraCssText:
        "border-radius:16px; box-shadow:0 16px 40px rgba(0,0,0,.45); padding:10px 12px;",
      formatter(params) {
        const items = params
          .map((entry) => {
            const series = DATAHUB_TOP60_CHART_SERIES.find((item) => item.key === entry.seriesName);
            if (!series) {
              return "";
            }

            return `
              <div style="display:flex; align-items:center; justify-content:space-between; gap:20px; margin-top:4px;">
                <div style="display:flex; align-items:center; gap:8px; color:rgba(255,255,255,.78);">
                  <span style="
                    width:10px;
                    height:10px;
                    border-radius:999px;
                    display:inline-block;
                    background: linear-gradient(135deg, ${series.lineStart}, ${series.lineEnd});
                  "></span>
                  ${entry.seriesName}
                </div>
                <div style="font-weight:700; color:#fff;">${entry.value[1]}</div>
              </div>
            `;
          })
          .join("");

        return `
          <div style="font-size:11px; text-transform:uppercase; letter-spacing:.18em; color:rgba(255,255,255,.55); margin-bottom:6px;">
            Rank ${params[0]?.axisValue ?? ""}
          </div>
          ${items}
        `;
      },
    },
    xAxis: {
      type: "value",
      min: 0,
      max: 60,
      interval: 12,
      axisLabel: {
        color: "rgba(255,255,255,0.76)",
        fontSize: 11,
        fontWeight: 300,
        fontFamily: "'Product Sans', 'Google Sans', sans-serif",
        formatter(value) {
          return Number.isInteger(value) ? String(value) : "";
        },
      },
      axisLine: {
        lineStyle: {
          color: "rgba(255,255,255,0.14)",
        },
      },
      axisTick: {
        show: false,
      },
      splitLine: {
        show: false,
      },
    },
    yAxis: {
      type: "value",
      min: 0,
      max: 22,
      interval: 2,
      axisLabel: {
        color: "rgba(255,255,255,0.76)",
        fontSize: 11,
        fontWeight: 300,
        fontFamily: "'Product Sans', 'Google Sans', sans-serif",
      },
      axisLine: {
        lineStyle: {
          color: "rgba(255,255,255,0)",
        },
      },
      axisTick: {
        show: false,
      },
      splitLine: {
        show: true,
        lineStyle: {
          color: "rgba(255,255,255,0.05)",
          type: "dotted",
        },
      },
    },
    series: buildDataHubTop60ChartSeries(echartsApi),
  };
}

function buildDataHubTop60ChartSeries(echartsApi) {
  return DATAHUB_TOP60_CHART_SERIES.map((series) => ({
    name: series.key,
    type: "line",
    smooth: 0.55,
    showSymbol: false,
    symbol: "none",
    z: 3,
    lineStyle: {
      width: 3,
      color: createDataHubTop60LineGradient(echartsApi, series.lineStart, series.lineEnd),
      cap: "round",
      join: "round",
    },
    areaStyle: {
      color: createDataHubTop60AreaGradient(echartsApi, series.areaStart, series.areaEnd),
    },
    emphasis: {
      focus: "series",
    },
    data: DATAHUB_TOP60_CHART_DATA.map((row) => [row.rank, row[series.key]]),
  }));
}

function createDataHubTop60LineGradient(echartsApi, start, end) {
  return new echartsApi.graphic.LinearGradient(0, 0, 1, 0, [
    { offset: 0, color: start },
    { offset: 0.42, color: start },
    { offset: 0.82, color: end },
    { offset: 1, color: end },
  ]);
}

function createDataHubTop60AreaGradient(echartsApi, start, end) {
  return new echartsApi.graphic.LinearGradient(0, 0, 1, 0, [
    { offset: 0, color: echartsApi.color.modifyAlpha(start, 0.44) },
    { offset: 0.4, color: echartsApi.color.modifyAlpha(start, 0.32) },
    { offset: 0.82, color: echartsApi.color.modifyAlpha(end, 0.21) },
    { offset: 1, color: echartsApi.color.modifyAlpha(end, 0.14) },
  ]);
}

function buildDataHubTradeValuesChartOption(echartsApi) {
  const chartData = getDataHubTradeValuesChartData();
  const adpData = chartData.map((row) => row.adp);
  const ktcData = chartData.map((row) => row.ktc);
  const chartMaxValue = Math.max(20, ...adpData, ...ktcData);
  const chartAxisMax = Math.ceil(chartMaxValue / 5) * 5;

  return {
    animationDuration: 450,
    backgroundColor: "transparent",
    grid: {
      left: 90,
      right: 20,
      top: 6,
      bottom: 24,
      containLabel: false,
    },
    legend: {
      top: 6,
      right: 24,
      itemHeight: 14,
      itemWidth: 14,
      data: [
        { name: "ADP", icon: "roundRect" },
        { name: "KTC Rank", icon: "roundRect" },
      ],
      textStyle: {
        color: "rgba(255,255,255,0.8)",
        fontSize: 12,
        fontFamily: "'Product Sans', 'Google Sans', sans-serif",
      },
    },
    tooltip: {
      trigger: "axis",
      backgroundColor: "rgba(10, 11, 16, 0.95)",
      borderColor: "rgba(255,255,255,0.08)",
      borderWidth: 1,
      textStyle: {
        color: "#fff",
        fontSize: 13,
        fontFamily: "'Product Sans', 'Google Sans', sans-serif",
      },
      axisPointer: {
        type: "shadow",
        shadowStyle: {
          color: "rgba(255,255,255,0.03)",
        },
      },
      extraCssText:
        "border-radius:8px; box-shadow:0 8px 30px rgba(0,0,0,0.6); padding:6px 9px; backdrop-filter:blur(8px);",
      formatter(params) {
        return buildDataHubTradeValuesTooltip(params, chartData);
      },
    },
    xAxis: {
      type: "value",
      min: 0,
      max: chartAxisMax,
      interval: 5,
      axisLine: {
        show: false,
      },
      axisTick: {
        show: false,
      },
      axisLabel: {
        color: "rgba(255,255,255,0.76)",
        fontSize: 11,
        fontWeight: 500,
        margin: 0,
      },
      splitLine: {
        show: true,
        lineStyle: {
          color: "rgba(255,255,255,0.05)",
          type: "dotted",
        },
      },
    },
    yAxis: {
      type: "category",
      data: chartData.map((row) => row.name),
      axisLabel: {
        formatter(value, index) {
          const player = chartData[index];
          if (!player) {
            return value;
          }
          return `{name|${player.name}  •  }{pos${player.pos}|${player.pos}}`;
        },
        rich: {
          name: {
            color: "rgba(255,255,255,0.76)",
            fontSize: 9,
            fontWeight: 600,
            fontFamily: "'Product Sans', 'Google Sans', sans-serif",
          },
          posQB: {
            color: "#d37be9",
            fontSize: 9,
            fontWeight: 400,
            fontFamily: "'Product Sans', 'Google Sans', sans-serif",
          },
          posRB: {
            color: "#66fccc",
            fontSize: 9,
            fontWeight: 400,
            fontFamily: "'Product Sans', 'Google Sans', sans-serif",
          },
          posWR: {
            color: "#60b5ff",
            fontSize: 9,
            fontWeight: 400,
            fontFamily: "'Product Sans', 'Google Sans', sans-serif",
          },
          posTE: {
            color: "#7e51fc",
            fontSize: 9,
            fontWeight: 400,
            fontFamily: "'Product Sans', 'Google Sans', sans-serif",
          },
        },
        interval: 0,
        margin: 4,
      },
      axisLine: {
        show: true,
        lineStyle: {
          color: "rgba(255,255,255,0.10)",
        },
      },
      axisTick: {
        show: false,
      },
    },
    series: [
      {
        name: "Connector",
        type: "custom",
        renderItem(params, api) {
          const y = api.coord([0, api.value(2)])[1];
          const x0 = api.coord([api.value(0), api.value(2)])[0];
          const x1 = api.coord([api.value(1), api.value(2)])[0];
          const minX = Math.min(x0, x1);
          const maxX = Math.max(x0, x1);

          return {
            type: "rect",
            transition: ["shape"],
            shape: {
              x: minX - 6,
              y: y - 6,
              width: maxX - minX + 12,
              height: 12,
              r: 6,
            },
            style: api.style({
              fill: new echartsApi.graphic.LinearGradient(0, 0, 1, 0, [
                {
                  offset: 0,
                  color: x0 < x1 ? DATAHUB_TRADE_VALUES_CHART_COLORS.ktc : DATAHUB_TRADE_VALUES_CHART_COLORS.adp,
                },
                { offset: 0.5, color: DATAHUB_TRADE_VALUES_CHART_COLORS.mid },
                {
                  offset: 1,
                  color: x0 < x1 ? DATAHUB_TRADE_VALUES_CHART_COLORS.adp : DATAHUB_TRADE_VALUES_CHART_COLORS.ktc,
                },
              ]),
            }),
          };
        },
        data: chartData.map((row, index) => [row.ktc, row.adp, index]),
        z: 3,
        tooltip: { show: false },
      },
      {
        name: "KTC Rank",
        type: "scatter",
        symbol: "circle",
        symbolSize: 12,
        itemStyle: { color: DATAHUB_TRADE_VALUES_CHART_COLORS.ktc },
        data: ktcData,
        z: 2,
      },
      {
        name: "ADP",
        type: "scatter",
        symbol: "circle",
        symbolSize: 12,
        itemStyle: { color: DATAHUB_TRADE_VALUES_CHART_COLORS.adp },
        data: adpData,
        z: 2,
      },
    ],
  };
}

function buildDataHubTradeValuesTooltip(params, chartData) {
  if (!Array.isArray(params) || params.length === 0) {
    return "";
  }

  const playerIndex = params[0]?.dataIndex ?? 0;
  const player = chartData[playerIndex];
  const ktcPoint = params.find((entry) => entry.seriesName === "KTC Rank");

  return `
    <div style="font-size:12px; font-weight:600; color:rgba(255,255,255,0.9); margin-bottom:6px; display:flex; align-items:center; border-bottom:1px solid rgba(255,255,255,0.1); padding-bottom:4px;">
      ${player?.fullName || player?.name || params[0]?.name || ""}
      ${buildDataHubTradeValuesPosBadge(player?.pos)}
    </div>
    <div style="display:flex; justify-content:space-between; gap:24px; margin-bottom:2px; align-items:center;">
      <div style="display:flex; align-items:center; gap:6px;">
        <span style="width:8px; height:8px; border-radius:50%; background:${DATAHUB_TRADE_VALUES_CHART_COLORS.adp};"></span>
        <span style="color:rgba(255,255,255,0.7); font-size:12px;">ADP</span>
      </div>
      <strong style="font-size:14px; color:#fff;">${Number.isFinite(player?.adp) ? player.adp.toFixed(1) : ""}</strong>
    </div>
    <div style="display:flex; justify-content:space-between; gap:24px; align-items:center;">
      <div style="display:flex; align-items:center; gap:6px;">
        <span style="width:8px; height:8px; border-radius:50%; background:${DATAHUB_TRADE_VALUES_CHART_COLORS.ktc};"></span>
        <span style="color:rgba(255,255,255,0.7); font-size:12px;">KTC Rank</span>
      </div>
      <strong style="font-size:14px; color:#fff;">${ktcPoint?.value ?? ""}</strong>
    </div>
  `;
}

function buildDataHubTradeValuesPosBadge(position) {
  if (!position) {
    return "";
  }

  const badgeColors = {
    QB: "#d37be9",
    RB: "#66fccc",
    WR: "#60b5ff",
    TE: "#7e51fc",
  };
  const badgeColor = badgeColors[position] || "rgba(255,255,255,0.7)";

  return `<span style="background:${badgeColor}26; color:${badgeColor}; padding:2px 6px; border-radius:4px; font-weight:600; font-size:10px; margin-left:6px;">${position}</span>`;
}

function dataHubCssVar(styles, name, fallback = "") {
  const value = styles.getPropertyValue(name).trim();
  return value || fallback;
}

function dataHubCssNum(styles, name, fallback = 0) {
  const value = Number.parseFloat(dataHubCssVar(styles, name));
  return Number.isFinite(value) ? value : fallback;
}

function dataHubCssList(styles, name, fallback) {
  const matches = dataHubCssVar(styles, name).match(/-?\d*\.?\d+/g);
  return matches ? matches.map((match) => Number.parseFloat(match)) : fallback;
}

function dataHubClamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function dataHubAlpha(echartsApi, color, value) {
  return echartsApi.color.modifyAlpha(color, value);
}

function dataHubIsVisiblePaint(paint) {
  if (!paint || paint === "transparent" || paint === "none") {
    return false;
  }

  if (typeof paint !== "string") {
    return true;
  }

  const rgba = paint.match(/rgba?\(([^)]+)\)/i);
  if (!rgba) {
    return true;
  }

  const parts = rgba[1].split(",").map((part) => Number.parseFloat(part.trim()));
  return parts.length < 4 || parts[3] > 0.002;
}

function getDataHubRookiesTeamLogoSrc(team) {
  const teamKey = String(team || "FA").trim().toUpperCase() || "FA";
  const normalizedKey = DATAHUB_ROOKIES_TEAM_LOGO_KEY_MAP[teamKey] || teamKey.toLowerCase();
  return `../assets/NFL_logos_svg/${normalizedKey}.svg`;
}

function formatDataHubRookiesShortName(name, includeInitial = true) {
  const parts = String(name || "").trim().split(" ").filter(Boolean);
  if (parts.length <= 1) {
    return String(name || "");
  }

  // Rookies chart name chips:
  // keep suffix names like "Omar Cooper Jr." readable in the compact orb chip
  // instead of collapsing to "O. Jr."; outer nodes use last-name chips to keep
  // the larger team logos readable without causing side-cluster overlap.
  const suffixes = new Set(["jr.", "sr.", "ii", "iii", "iv", "v"]);
  const lastPart = parts[parts.length - 1].toLowerCase();
  const finalName = suffixes.has(lastPart)
    ? `${parts[parts.length - 2]} ${parts[parts.length - 1]}`
    : parts[parts.length - 1];

  return includeInitial ? `${parts[0][0]}. ${finalName}` : finalName;
}

function dataHubPolarToCartesian(cx, cy, radius, angleFromTop) {
  const angle = ((angleFromTop - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(angle),
    y: cy + radius * Math.sin(angle),
  };
}

function dataHubVectorFromAngle(angleFromTop) {
  const angle = ((angleFromTop - 90) * Math.PI) / 180;
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

function dataHubExpandBounds(bounds, x, y, radius) {
  bounds.minX = Math.min(bounds.minX, x - radius);
  bounds.maxX = Math.max(bounds.maxX, x + radius);
  bounds.minY = Math.min(bounds.minY, y - radius);
  bounds.maxY = Math.max(bounds.maxY, y + radius);
}

function dataHubBuildTierMap(builder) {
  return {
    2: builder(2),
    3: builder(3),
    4: builder(4),
  };
}

// Rookies chart tier typography:
// builds a full 1-4 map for label settings that need separate center, Tier 2,
// Tier 3, and Tier 4 CSS controls instead of the older center/outer split.
function dataHubBuildRookiesAllTierMap(builder) {
  return {
    1: builder(1),
    2: builder(2),
    3: builder(3),
    4: builder(4),
  };
}

function readDataHubRookiesChartTheme(shellEl, echartsApi) {
  const styles = getComputedStyle(shellEl);
  const tierColor = (tier) => dataHubCssVar(styles, `--tier-${tier}`);

  return {
    fontFamily: dataHubCssVar(
      styles,
      "--chart-font-family",
      '"Product Sans", "Google Sans", sans-serif',
    ),
    text: {
      strong: dataHubCssVar(styles, "--chart-text-strong", "#fff"),
      name: dataHubCssVar(styles, "--chart-text-name", "rgba(255,255,255,0.94)"),
    },
    tooltip: {
      background: dataHubCssVar(styles, "--chart-tooltip-bg", "rgba(7,11,28,0.96)"),
      border: dataHubCssVar(styles, "--chart-tooltip-border", "rgba(255,255,255,0.08)"),
      muted: dataHubCssVar(styles, "--chart-tooltip-text-muted", "rgba(255,255,255,0.7)"),
      shadow: dataHubCssVar(styles, "--chart-tooltip-shadow", "0 16px 48px rgba(0,0,0,0.45)"),
      radius: dataHubCssVar(styles, "--chart-tooltip-radius", "14px"),
      padding: dataHubCssVar(styles, "--chart-tooltip-padding", "10px 12px"),
    },
    positions: {
      QB: dataHubCssVar(styles, "--pos-qb", "#fc3688"),
      RB: dataHubCssVar(styles, "--pos-rb", "#25f4c5"),
      WR: dataHubCssVar(styles, "--pos-wr", "#48d1ff"),
      TE: dataHubCssVar(styles, "--pos-te", "#8d63ff"),
    },
    tiers: {
      1: { color: tierColor(1), label: DATAHUB_ROOKIES_TIER_LABELS[1] },
      2: { color: tierColor(2), label: DATAHUB_ROOKIES_TIER_LABELS[2] },
      3: { color: tierColor(3), label: DATAHUB_ROOKIES_TIER_LABELS[3] },
      4: { color: tierColor(4), label: DATAHUB_ROOKIES_TIER_LABELS[4] },
    },
    bands: dataHubBuildTierMap((tier) => ({
      stroke: dataHubCssVar(styles, `--tier-${tier}-band-stroke`),
      fill: dataHubCssVar(styles, `--tier-${tier}-band-fill`),
    })),
    graphics: {
      outerBackdropFill: dataHubCssVar(styles, "--chart-outer-backdrop-fill"),
      outerBackdropStroke: dataHubCssVar(styles, "--chart-outer-backdrop-stroke"),
      outerAccentStroke: dataHubCssVar(styles, "--chart-outer-accent-stroke"),
      bandEdgeInner: dataHubCssVar(styles, "--chart-band-edge-inner"),
      bandEdgeOuter: dataHubCssVar(styles, "--chart-band-edge-outer"),
      coreOrbitStroke: dataHubCssVar(styles, "--chart-core-orbit-3-stroke"),
      coreRingInnerStroke: dataHubCssVar(styles, "--chart-core-ring-inner-stroke"),
      bandDash: {
        aMin: dataHubCssNum(styles, "--chart-band-dash-a-min", 0.25),
        aScale: dataHubCssNum(styles, "--chart-band-dash-a-scale", 1),
        bMin: dataHubCssNum(styles, "--chart-band-dash-b-min", 4),
        bScale: dataHubCssNum(styles, "--chart-band-dash-b-scale", 1),
      },
      bandRingWidth: {
        min: dataHubCssNum(styles, "--chart-band-ring-line-min", 21),
        scale: dataHubCssNum(styles, "--chart-band-ring-line-scale", 15),
      },
      coreRingInnerDash: {
        aMin: dataHubCssNum(styles, "--chart-core-ring-inner-dash-a-min", 1),
        aScale: dataHubCssNum(styles, "--chart-core-ring-inner-dash-a-scale", 2.2),
        bMin: dataHubCssNum(styles, "--chart-core-ring-inner-dash-b-min", 1),
        bScale: dataHubCssNum(styles, "--chart-core-ring-inner-dash-b-scale", 1.4),
      },
      coreRingInnerWidth: {
        min: dataHubCssNum(styles, "--chart-core-ring-inner-line-min", 1),
        scale: dataHubCssNum(styles, "--chart-core-ring-inner-line-scale", 21.4),
      },
    },
    connectors: {
      opacity: dataHubCssNum(styles, "--connector-opacity", 0.62),
      shadowBlurMin: dataHubCssNum(styles, "--connector-shadow-blur-min", 4),
      shadowBlurScale: dataHubCssNum(styles, "--connector-shadow-blur-scale", 6.2),
      gradient: {
        start: dataHubCssNum(styles, "--connector-gradient-start-alpha", 0.04),
        mid: dataHubCssNum(styles, "--connector-gradient-mid-alpha", 0.48),
        end: dataHubCssNum(styles, "--connector-gradient-end-alpha", 0.84),
        tail: dataHubCssNum(styles, "--connector-gradient-tail-alpha", 0.28),
      },
      highlight: {
        widthFactor: dataHubCssNum(styles, "--connector-highlight-width-factor", 0.34),
        start: dataHubCssNum(styles, "--connector-highlight-start-alpha", 0.04),
        mid: dataHubCssNum(styles, "--connector-highlight-mid-alpha", 0.18),
        end: dataHubCssNum(styles, "--connector-highlight-end-alpha", 0.24),
      },
      tiers: dataHubBuildTierMap((tier) => ({
        color: dataHubCssVar(styles, `--connector-tier-${tier}-color`, tierColor(tier)),
        widthMin: dataHubCssNum(styles, `--connector-tier-${tier}-width-min`, 1),
        widthScale: dataHubCssNum(styles, `--connector-tier-${tier}-width-scale`, 4),
      })),
    },
    nodes: {
      haloOpacity: {
        center: dataHubCssNum(styles, "--chart-node-halo-opacity-center", 0.06),
        outer: dataHubCssNum(styles, "--chart-node-halo-opacity-outer", 0.091),
      },
      haloBlur: {
        center: dataHubCssNum(styles, "--chart-node-halo-blur-center", 6),
        outer: dataHubCssNum(styles, "--chart-node-halo-blur-outer", 6),
        tiers: dataHubBuildTierMap((tier) => (
          dataHubCssNum(styles, `--chart-node-halo-blur-tier-${tier}`, 6)
        )),
      },
      haloSpread: {
        center: {
          min: dataHubCssNum(styles, "--chart-node-halo-spread-center-min", 16),
          scale: dataHubCssNum(styles, "--chart-node-halo-spread-center-scale", 34),
        },
        tiers: dataHubBuildTierMap((tier) => ({
          min: dataHubCssNum(styles, `--chart-node-halo-spread-tier-${tier}-min`, 5),
          scale: dataHubCssNum(styles, `--chart-node-halo-spread-tier-${tier}-scale`, 11),
        })),
      },
      shadowFill: dataHubCssVar(styles, "--chart-node-sphere-shadow-fill", "rgba(3,8,20,0.6)"),
      shadowOffset: {
        center: dataHubCssNum(styles, "--chart-node-sphere-shadow-offset-center", 0.08),
        outer: dataHubCssNum(styles, "--chart-node-sphere-shadow-offset-outer", 0.12),
      },
      fill: {
        center: dataHubCssVar(styles, "--chart-node-shell-fill-center", "rgba(255,255,255,0.06)"),
        tiers: dataHubBuildTierMap((tier) => (
          dataHubCssVar(styles, `--chart-node-fill-tier-${tier}`)
        )),
      },
      shell: {
        highlight: {
          center: dataHubCssNum(styles, "--chart-node-shell-highlight-alpha-center", 0.2),
          outer: dataHubCssNum(styles, "--chart-node-shell-highlight-alpha-outer", 0.12),
        },
        edge: {
          center: dataHubCssNum(styles, "--chart-node-shell-edge-alpha-center", 0.42),
          outer: dataHubCssNum(styles, "--chart-node-shell-edge-alpha-outer", 0.3),
        },
      },
      rim: {
        alpha: {
          center: dataHubCssNum(styles, "--chart-node-rim-alpha-center", 0.96),
          outer: dataHubCssNum(styles, "--chart-node-rim-alpha-outer", 0.88),
        },
        width: {
          center: {
            min: dataHubCssNum(styles, "--chart-node-rim-width-center-min", 2.4),
            factor: dataHubCssNum(styles, "--chart-node-rim-width-center-factor", 0.082),
          },
          outer: {
            min: dataHubCssNum(styles, "--chart-node-rim-width-outer-min", 1.2),
            factor: dataHubCssNum(styles, "--chart-node-rim-width-outer-factor", 0.094),
          },
        },
        inner: {
          color: dataHubCssVar(styles, "--chart-node-inner-rim-color", "rgba(255,255,255,1)"),
          alpha: {
            center: dataHubCssNum(styles, "--chart-node-inner-rim-alpha-center", 0.18),
            outer: dataHubCssNum(styles, "--chart-node-inner-rim-alpha-outer", 0.12),
          },
          width: {
            center: dataHubCssNum(styles, "--chart-node-inner-rim-width-center", 1.35),
            outer: dataHubCssNum(styles, "--chart-node-inner-rim-width-outer", 0.9),
          },
        },
      },
      sphere: {
        edgeShadow: dataHubCssVar(styles, "--chart-node-sphere-edge-shadow", "rgba(6,10,24,0.94)"),
        specularCore: dataHubCssVar(styles, "--chart-node-sphere-specular-core", "rgba(255,255,255,0.98)"),
        specularSoft: dataHubCssVar(styles, "--chart-node-sphere-specular-soft", "rgba(255,255,255,0.58)"),
        specularGlint: dataHubCssVar(styles, "--chart-node-sphere-specular-glint", "rgba(255,255,255,0.82)"),
        highlightFade: dataHubCssVar(styles, "--chart-node-sphere-highlight-fade", "rgba(255,255,255,0)"),
        colorAlpha: {
          inner: dataHubCssNum(styles, "--chart-node-sphere-color-alpha-inner", 0.22),
          mid: dataHubCssNum(styles, "--chart-node-sphere-color-alpha-mid", 0.5),
          edge: dataHubCssNum(styles, "--chart-node-sphere-color-alpha-edge", 0.96),
        },
      },
      specular: {
        offset: {
          center: {
            x: dataHubCssNum(styles, "--chart-node-specular-offset-x-center", -0.52),
            y: dataHubCssNum(styles, "--chart-node-specular-offset-y-center", -0.72),
          },
          outer: {
            x: dataHubCssNum(styles, "--chart-node-specular-offset-x-outer", -0.2),
            y: dataHubCssNum(styles, "--chart-node-specular-offset-y-outer", -0.3),
          },
        },
        radius: {
          center: dataHubCssNum(styles, "--chart-node-specular-radius-center", 0.17),
          outer: dataHubCssNum(styles, "--chart-node-specular-radius-outer", 0.48),
        },
        opacity: {
          center: dataHubCssNum(styles, "--chart-node-specular-opacity-center", 0.04),
          outer: dataHubCssNum(styles, "--chart-node-specular-opacity-outer", 0.26),
        },
      },
      glint: {
        offset: {
          center: {
            x: dataHubCssNum(styles, "--chart-node-glint-offset-x-center", -0.22),
            y: dataHubCssNum(styles, "--chart-node-glint-offset-y-center", -0.52),
          },
          outer: {
            x: dataHubCssNum(styles, "--chart-node-glint-offset-x-outer", -0.12),
            y: dataHubCssNum(styles, "--chart-node-glint-offset-y-outer", -0.36),
          },
        },
        size: {
          center: dataHubCssNum(styles, "--chart-node-glint-size-center", 0.09),
          outer: dataHubCssNum(styles, "--chart-node-glint-size-outer", 0.12),
        },
        alpha: {
          center: dataHubCssNum(styles, "--chart-node-glint-alpha-center", 0.26),
          outer: dataHubCssNum(styles, "--chart-node-glint-alpha-outer", 0.58),
        },
      },
      centerInner: {
        fill: dataHubCssVar(styles, "--chart-node-inner-fill-center", "rgba(18,10,39,0.42)"),
        stroke: dataHubCssVar(styles, "--chart-node-inner-stroke-center", "rgba(255,255,255,0.16)"),
        strokeWidth: dataHubCssNum(styles, "--chart-node-inner-stroke-width-center", 1),
      },
      centerGradient: {
        start1: dataHubCssVar(styles, "--chart-center-gradient-stop-1", "rgba(246,237,255,0.98)"),
        start2: dataHubCssVar(styles, "--chart-center-gradient-stop-2", "rgba(196,162,244,0.94)"),
        end: dataHubCssVar(styles, "--chart-center-gradient-stop-4", "rgba(40,11,82,1)"),
      },
      nameChip: {
        padding: {
          center: dataHubCssList(styles, "--chart-name-chip-padding-center", [1, 5, 3, 4]),
          outer: dataHubCssList(styles, "--chart-name-chip-padding-outer", [1, 3, 2, 3]),
        },
        bg: {
          center: dataHubCssVar(styles, "--chart-name-chip-bg-center", "rgba(10,16,36,0.28)"),
          outer: dataHubCssVar(styles, "--chart-name-chip-bg-outer", "rgba(33,41,55,0.9)"),
        },
        borderWidth: dataHubCssNum(styles, "--chart-name-chip-border-width", 1),
        borderRadius: dataHubCssNum(styles, "--chart-name-chip-border-radius", 999),
        borderAlpha: {
          center: dataHubCssNum(styles, "--chart-name-chip-border-alpha-center", 0.5),
          outer: dataHubCssNum(styles, "--chart-name-chip-border-alpha-outer", 0.38),
        },
        shadowBlur: {
          center: dataHubCssNum(styles, "--chart-name-chip-shadow-blur-center", 3),
          outer: dataHubCssNum(styles, "--chart-name-chip-shadow-blur-outer", 2),
        },
        shadowAlpha: {
          center: dataHubCssNum(styles, "--chart-name-chip-shadow-alpha-center", 0.3),
          outer: dataHubCssNum(styles, "--chart-name-chip-shadow-alpha-outer", 0.32),
        },
        rank: {
          gap: dataHubCssNum(styles, "--chart-name-rank-gap", 2),
          color: dataHubCssVar(styles, "--chart-name-rank-color", "rgba(255,255,255,0.82)"),
          shadowColor: dataHubCssVar(styles, "--chart-name-rank-shadow-color", "rgba(0,0,0,0.6)"),
          shadowBlur: dataHubCssNum(styles, "--chart-name-rank-shadow-blur", 1.6),
          // Rookies chart rank labels:
          // lets each tier independently tune rank size and weight from CSS
          // while retaining the shared rank color/shadow controls.
          tiers: dataHubBuildRookiesAllTierMap((tier) => ({
            weight: dataHubCssNum(styles, `--chart-name-rank-font-weight-tier-${tier}`, 700),
            factor: dataHubCssNum(
              styles,
              `--chart-name-rank-font-factor-tier-${tier}`,
              tier === 1 ? 0.92 : 0.86,
            ),
            min: dataHubCssNum(
              styles,
              `--chart-name-rank-font-min-tier-${tier}`,
              tier === 1 ? 10 : 5.35,
            ),
            max: dataHubCssNum(
              styles,
              `--chart-name-rank-font-max-tier-${tier}`,
              tier === 1 ? 12 : 8.2,
            ),
          })),
        },
      },
    },
    type: {
      stackGap: {
        center: dataHubCssNum(styles, "--chart-pos-grade-gap-center", 1.15),
        outer: dataHubCssNum(styles, "--chart-pos-grade-gap-outer", 0.55),
      },
      posLift: {
        center: dataHubCssNum(styles, "--chart-pos-label-lift-center", 6),
        outer: dataHubCssNum(styles, "--chart-pos-label-lift-outer", 3.2),
      },
      pos: {
        center: {
          weight: dataHubCssNum(styles, "--chart-pos-font-weight-center", 700),
          factor: dataHubCssNum(styles, "--chart-pos-font-factor-center", 0.31),
          min: dataHubCssNum(styles, "--chart-pos-font-min-center", 14),
          max: dataHubCssNum(styles, "--chart-pos-font-max-center", 14.3),
        },
        outer: {
          weight: dataHubCssNum(styles, "--chart-pos-font-weight-outer", 700),
          factor: dataHubCssNum(styles, "--chart-pos-font-factor-outer", 0.42),
          min: dataHubCssNum(styles, "--chart-pos-font-min-outer", 8.5),
          max: dataHubCssNum(styles, "--chart-pos-font-max-outer", 9.5),
          bumpByTier: dataHubBuildTierMap((tier) => (
            dataHubCssNum(styles, `--chart-pos-font-bump-tier-${tier}`, 0)
          )),
        },
        shadow: {
          color: dataHubCssVar(styles, "--chart-pos-shadow-color", "rgba(0,0,0,0.58)"),
          blur: {
            center: dataHubCssNum(styles, "--chart-pos-shadow-blur-center", 4.2),
            outer: dataHubCssNum(styles, "--chart-pos-shadow-blur-outer", 2.2),
          },
          offsetX: dataHubCssNum(styles, "--chart-pos-shadow-offset-x", 0),
          offsetY: dataHubCssNum(styles, "--chart-pos-shadow-offset-y", 0.7),
          underlay: {
            center: {
              color: dataHubCssVar(styles, "--chart-pos-underlay-color-center", "rgba(4,1,12,0.9)"),
              bump: dataHubCssNum(styles, "--chart-pos-underlay-size-bump-center", 0.1),
              offsetX: dataHubCssNum(styles, "--chart-pos-underlay-offset-x-center", 0.3),
              offsetY: dataHubCssNum(styles, "--chart-pos-underlay-offset-y-center", 1.05),
            },
            outer: {
              color: dataHubCssVar(styles, "--chart-pos-underlay-color-outer", "rgba(4,1,12,0.82)"),
              bump: dataHubCssNum(styles, "--chart-pos-underlay-size-bump-outer", 0.05),
              offsetX: dataHubCssNum(styles, "--chart-pos-underlay-offset-x-outer", 0.15),
              offsetY: dataHubCssNum(styles, "--chart-pos-underlay-offset-y-outer", 0.8),
            },
            tier3: {
              color: dataHubCssVar(styles, "--chart-pos-underlay-color-tier-3", "rgba(4,1,12,0.9)"),
              bump: dataHubCssNum(styles, "--chart-pos-underlay-size-bump-tier-3", 0.08),
              offsetX: dataHubCssNum(styles, "--chart-pos-underlay-offset-x-tier-3", 0.2),
              offsetY: dataHubCssNum(styles, "--chart-pos-underlay-offset-y-tier-3", 0.95),
            },
          },
        },
      },
      team: {
        gap: {
          center: dataHubCssNum(styles, "--chart-name-logo-gap-center", 4),
          outer: dataHubCssNum(styles, "--chart-name-logo-gap-outer", 2.4),
        },
        logo: {
          center: {
            factor: dataHubCssNum(styles, "--chart-name-logo-size-factor-center", 0.58),
            min: dataHubCssNum(styles, "--chart-name-logo-size-min-center", 16),
            max: dataHubCssNum(styles, "--chart-name-logo-size-max-center", 21),
          },
          tiers: dataHubBuildTierMap((tier) => ({
            factor: dataHubCssNum(styles, `--chart-name-logo-size-factor-tier-${tier}`, 0.68),
            min: dataHubCssNum(styles, `--chart-name-logo-size-min-tier-${tier}`, 10),
            max: dataHubCssNum(styles, `--chart-name-logo-size-max-tier-${tier}`, 14.2),
          })),
          opacity: dataHubCssNum(styles, "--chart-name-logo-opacity", 0.98),
          shadowColor: dataHubCssVar(styles, "--chart-name-logo-shadow-color", "rgba(0,0,0,0.68)"),
          shadowBlur: {
            center: dataHubCssNum(styles, "--chart-name-logo-shadow-blur-center", 5.2),
            outer: dataHubCssNum(styles, "--chart-name-logo-shadow-blur-outer", 3.2),
          },
          wellFill: dataHubCssVar(styles, "--chart-name-logo-well-fill", "rgba(255,255,255,0.09)"),
          wellStroke: dataHubCssVar(styles, "--chart-name-logo-well-stroke", "rgba(255,255,255,0.18)"),
        },
      },
      grade: {
        center: {
          weight: dataHubCssNum(styles, "--chart-grade-font-weight-center", 400),
          factor: dataHubCssNum(styles, "--chart-grade-font-factor-center", 1),
          min: dataHubCssNum(styles, "--chart-grade-font-min-center", 42),
          max: dataHubCssNum(styles, "--chart-grade-font-max-center", 42),
        },
        outer: {
          weight: dataHubCssNum(styles, "--chart-grade-font-weight-outer", 400),
          factor: dataHubCssNum(styles, "--chart-grade-font-factor-outer", 0.82),
          min: dataHubCssNum(styles, "--chart-grade-font-min-outer", 9.2),
          max: dataHubCssNum(styles, "--chart-grade-font-max-outer", 13.4),
          bumpByTier: dataHubBuildTierMap((tier) => (
            dataHubCssNum(styles, `--chart-grade-font-bump-tier-${tier}`, 0)
          )),
        },
        shadow: {
          color: dataHubCssVar(styles, "--chart-grade-shadow-color-center", "rgba(3,1,12,0.98)"),
          blur: dataHubCssNum(styles, "--chart-grade-shadow-blur-center", 10.5),
          offsetX: dataHubCssNum(styles, "--chart-grade-shadow-offset-x-center", 0.45),
          offsetY: dataHubCssNum(styles, "--chart-grade-shadow-offset-y-center", 2.2),
          underlayColor: dataHubCssVar(styles, "--chart-grade-underlay-color-center", "rgba(2,1,10,0.96)"),
          underlayBump: dataHubCssNum(styles, "--chart-grade-underlay-size-bump-center", 0.15),
          underlayOffsetX: dataHubCssNum(styles, "--chart-grade-underlay-offset-x-center", 0.65),
          underlayOffsetY: dataHubCssNum(styles, "--chart-grade-underlay-offset-y-center", 2.85),
        },
      },
      name: {
        // Rookies chart last-name labels:
        // exposes font size and weight per tier so label hierarchy can be tuned
        // without changing the rank or team-logo sizing rules.
        tiers: dataHubBuildRookiesAllTierMap((tier) => ({
          weight: dataHubCssNum(styles, `--chart-name-font-weight-tier-${tier}`, 400),
          factor: dataHubCssNum(
            styles,
            `--chart-name-font-factor-tier-${tier}`,
            tier === 1
              ? dataHubCssNum(styles, "--chart-name-font-factor-center", 0.34)
              : dataHubCssNum(styles, "--chart-name-font-factor-outer", 0.5),
          ),
          min: dataHubCssNum(
            styles,
            `--chart-name-font-min-tier-${tier}`,
            tier === 1
              ? dataHubCssNum(styles, "--chart-name-font-min-center", 11)
              : dataHubCssNum(styles, "--chart-name-font-min-outer", 6),
          ),
          max: dataHubCssNum(
            styles,
            `--chart-name-font-max-tier-${tier}`,
            tier === 1
              ? dataHubCssNum(styles, "--chart-name-font-max-center", 14.2)
              : dataHubCssNum(styles, "--chart-name-font-max-outer", 8.5),
          ),
          floor: dataHubCssNum(styles, `--chart-name-font-floor-tier-${tier}`, (
            tier === 1 ? 0 : dataHubCssNum(styles, "--chart-name-font-floor-outer", 5.7)
          )),
          midCutoff: dataHubCssNum(styles, "--chart-name-font-mid-cutoff", 10),
          midReduction: dataHubCssNum(styles, "--chart-name-font-mid-reduction", 0.5),
          longCutoff: dataHubCssNum(styles, "--chart-name-font-long-cutoff", 13),
          longReduction: dataHubCssNum(styles, "--chart-name-font-long-reduction", 0.9),
        })),
      },
    },
  };
}

function getDataHubRookiesOuterNameSize(shortName, nodeRadius, nameTheme) {
  let size = dataHubClamp(nodeRadius * nameTheme.factor, nameTheme.min, nameTheme.max);

  if (shortName.length >= nameTheme.longCutoff) {
    size -= nameTheme.longReduction;
  } else if (shortName.length >= nameTheme.midCutoff) {
    size -= nameTheme.midReduction;
  }

  return Math.max(nameTheme.floor, size);
}

function getDataHubRookiesNameTextWidth(echartsApi, text, font, fontSize) {
  const measuredWidth = echartsApi?.format?.getTextRect?.(String(text || ""), font)?.width;
  if (Number.isFinite(measuredWidth) && measuredWidth > 0) {
    return measuredWidth;
  }

  // Rookies chart name chip measurement:
  // gives the text/logo layout a proportional fallback instead of raw string
  // length, preventing names with narrow letters from leaving oversized gaps.
  return Array.from(String(text || "")).reduce((width, character) => {
    if (character === " " || character === "." || character === "'") {
      return width + fontSize * 0.24;
    }

    if ("ilIjtfr".includes(character)) {
      return width + fontSize * 0.32;
    }

    if ("mwMW".includes(character)) {
      return width + fontSize * 0.74;
    }

    return width + fontSize * 0.52;
  }, 0);
}

function computeDataHubRookiesChartLayout(width, height, theme, echartsApi) {
  const { chartPadding } = DATAHUB_ROOKIES_GEOMETRY;
  const availableWidth = width - chartPadding.left - chartPadding.right;
  const availableHeight = height - chartPadding.top - chartPadding.bottom;
  const scale = Math.min(
    availableWidth / (2 * Math.max(DATAHUB_ROOKIES_REFERENCE_EXTENTS.left, DATAHUB_ROOKIES_REFERENCE_EXTENTS.right)),
    availableHeight / (2 * Math.max(DATAHUB_ROOKIES_REFERENCE_EXTENTS.top, DATAHUB_ROOKIES_REFERENCE_EXTENTS.bottom)),
  ) * 0.985;
  const center = {
    x: chartPadding.left + availableWidth / 2,
    y: chartPadding.top + availableHeight / 2,
  };
  const bands = DATAHUB_ROOKIES_TIER_KEYS.map((tier) => ({
    tier,
    radius: DATAHUB_ROOKIES_GEOMETRY.bands[tier].radius * scale,
    width: DATAHUB_ROOKIES_GEOMETRY.bands[tier].width * scale,
  }));
  const players = DATAHUB_ROOKIES_REFERENCE_PLAYERS.map((player) => {
    const isCenter = player.tier === 1;
    const posTheme = isCenter ? theme.type.pos.center : theme.type.pos.outer;
    const gradeTheme = isCenter ? theme.type.grade.center : theme.type.grade.outer;
    const nameTheme = theme.type.name.tiers[player.tier];
    const rankTheme = theme.nodes.nameChip.rank.tiers[player.tier];
    const teamLogoTheme = isCenter
      ? theme.type.team.logo.center
      : theme.type.team.logo.tiers[player.tier];
    const nodeRadius = player.nodeRadius * scale * (
      isCenter ? DATAHUB_ROOKIES_GEOMETRY.centerScale : DATAHUB_ROOKIES_GEOMETRY.outerScale
    );
    const posFontSize = dataHubClamp(nodeRadius * posTheme.factor, posTheme.min, posTheme.max)
      + (isCenter ? 0 : posTheme.bumpByTier[player.tier] || 0);
    const gradeFontSize = dataHubClamp(nodeRadius * gradeTheme.factor, gradeTheme.min, gradeTheme.max)
      + (isCenter ? 0 : gradeTheme.bumpByTier[player.tier] || 0);
    const nameFontSize = isCenter
      ? dataHubClamp(nodeRadius * nameTheme.factor, nameTheme.min, nameTheme.max)
      : getDataHubRookiesOuterNameSize(player.shortName, nodeRadius, nameTheme);
    const teamLogoSize = dataHubClamp(
      nodeRadius * teamLogoTheme.factor,
      teamLogoTheme.min,
      teamLogoTheme.max,
    );
    const nameLogoGap = isCenter ? theme.type.team.gap.center : theme.type.team.gap.outer;
    const nameChipPadding = isCenter ? theme.nodes.nameChip.padding.center : theme.nodes.nameChip.padding.outer;
    const nameFont = `${nameTheme.weight} ${nameFontSize}px ${theme.fontFamily}`;
    const rankFontSize = dataHubClamp(
      nameFontSize * rankTheme.factor,
      rankTheme.min,
      rankTheme.max,
    );
    const rankFont = `${rankTheme.weight} ${rankFontSize}px ${theme.fontFamily}`;
    const rankLabel = `#${player.rank}`;
    const rankTextWidth = getDataHubRookiesNameTextWidth(
      echartsApi,
      rankLabel,
      rankFont,
      rankFontSize,
    );
    const nameTextWidth = getDataHubRookiesNameTextWidth(
      echartsApi,
      player.shortName,
      nameFont,
      nameFontSize,
    );
    const nameRankGap = theme.nodes.nameChip.rank.gap;
    const nameChipWidth = (
      nameChipPadding[3]
      + rankTextWidth
      + nameRankGap
      + nameTextWidth
      + nameLogoGap
      + teamLogoSize
      + nameChipPadding[1]
    );
    const nameChipHeight = (
      Math.max(nameFontSize * (isCenter ? 1.15 : 1.12), rankFontSize * 1.1, teamLogoSize)
      + nameChipPadding[0]
      + nameChipPadding[2]
    );
    const posGap = isCenter ? theme.type.stackGap.center : theme.type.stackGap.outer;
    const posSeparation = Math.round((
      (posFontSize * (isCenter ? 0.58 : 0.54))
      + (gradeFontSize * (isCenter ? 0.62 : 0.58))
    ) / 2 + posGap);

    return {
      ...player,
      color: theme.tiers[player.tier].color,
      posColor: theme.positions[player.pos],
      x: center.x + (player.x - DATAHUB_ROOKIES_REFERENCE_CENTER_X) * scale,
      y: center.y + (player.y - DATAHUB_ROOKIES_REFERENCE_CENTER_Y) * scale,
      nodeRadius,
      shellRadius: isCenter ? nodeRadius + Math.max(7, 10 * scale) : nodeRadius,
      haloRadius: nodeRadius + Math.max(
        isCenter
          ? theme.nodes.haloSpread.center.min
          : theme.nodes.haloSpread.tiers[player.tier].min,
        (
          isCenter
            ? theme.nodes.haloSpread.center.scale
            : theme.nodes.haloSpread.tiers[player.tier].scale
        ) * scale,
      ),
      innerRadius: isCenter ? Math.max(14, nodeRadius - Math.max(4, 14 * scale)) : 0,
      posFontSize,
      teamLogoSize,
      nameLogoGap,
      nameRankGap,
      rankLabel,
      rankFontSize,
      rankFontWeight: rankTheme.weight,
      rankTextWidth,
      nameFontWeight: nameTheme.weight,
      nameTextWidth,
      nameChipWidth,
      nameChipHeight,
      gradeFontSize,
      posSeparation,
      gradeOffsetY: isCenter ? -nodeRadius * 0.01 : nodeRadius * 0.04,
      nameFontSize,
      // Rookies chart name chips:
      // drops each chip toward the lower rim so the player name/logo strip
      // stops competing with the grade text in the center of the orb.
      nameOffsetY: isCenter
        ? nodeRadius * 0.82
        : player.tier === 4
          ? nodeRadius * 1.02
          : player.tier === 3
            ? nodeRadius * 0.9
            : nodeRadius * 0.8,
    };
  });

  const bounds = {
    minX: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  };
  const outerBackdropRadius = (
    DATAHUB_ROOKIES_GEOMETRY.bands[4].radius
    + DATAHUB_ROOKIES_GEOMETRY.bands[4].nodeRadius
    + DATAHUB_ROOKIES_GEOMETRY.backdropInset
  ) * scale;

  dataHubExpandBounds(bounds, center.x, center.y, outerBackdropRadius);
  dataHubExpandBounds(bounds, center.x, center.y, DATAHUB_ROOKIES_GEOMETRY.coreOrbit3Radius * scale);
  players.forEach((player) => {
    dataHubExpandBounds(bounds, player.x, player.y, player.haloRadius);

    // Rookies chart chip fit:
    // includes the lowered name/logo chip in the fit bounds so the chart can
    // shift as a group instead of letting bottom or side chips clip.
    const chipCenterY = player.y + player.nameOffsetY;
    bounds.minX = Math.min(bounds.minX, player.x - player.nameChipWidth / 2);
    bounds.maxX = Math.max(bounds.maxX, player.x + player.nameChipWidth / 2);
    bounds.minY = Math.min(bounds.minY, chipCenterY - player.nameChipHeight / 2);
    bounds.maxY = Math.max(bounds.maxY, chipCenterY + player.nameChipHeight / 2);
  });

  let shiftX = 0;
  let shiftY = 0;
  const minX = chartPadding.left;
  const maxX = width - chartPadding.right;
  const minY = chartPadding.top;
  const maxY = height - chartPadding.bottom;

  if (bounds.minX < minX) {
    shiftX = minX - bounds.minX;
  } else if (bounds.maxX > maxX) {
    shiftX = maxX - bounds.maxX;
  }

  if (bounds.minY < minY) {
    shiftY = minY - bounds.minY;
  } else if (bounds.maxY > maxY) {
    shiftY = maxY - bounds.maxY;
  }

  const shiftedPlayers = (shiftX || shiftY)
    ? players.map((player) => ({
      ...player,
      x: player.x + shiftX,
      y: player.y + shiftY,
    }))
    : players;

  return {
    width,
    height,
    scale,
    bands,
    center: { x: center.x + shiftX, y: center.y + shiftY },
    outerBackdropRadius,
    coreOrbit3Radius: DATAHUB_ROOKIES_GEOMETRY.coreOrbit3Radius * scale,
    coreRingInnerRadius: DATAHUB_ROOKIES_GEOMETRY.coreRingInnerRadius * scale,
    players: shiftedPlayers,
    centerPlayer: shiftedPlayers.find((player) => player.tier === 1),
    outerPlayers: shiftedPlayers.filter((player) => player.tier !== 1),
  };
}

function buildDataHubRookiesDashPair(config, scale) {
  return [
    Math.max(config.aMin, config.aScale * scale),
    Math.max(config.bMin, config.bScale * scale),
  ];
}

function buildDataHubRookiesConnectorGradient(path, theme, isHighlight, echartsApi) {
  const { start, end, color } = path;
  const stops = isHighlight
    ? [
      { offset: 0, color: dataHubAlpha(echartsApi, theme.text.strong, theme.connectors.highlight.start) },
      { offset: 0.36, color: dataHubAlpha(echartsApi, theme.text.strong, theme.connectors.highlight.mid) },
      { offset: 0.84, color: dataHubAlpha(echartsApi, color, theme.connectors.highlight.end) },
      { offset: 1, color: dataHubAlpha(echartsApi, color, 0) },
    ]
    : [
      { offset: 0, color: dataHubAlpha(echartsApi, theme.text.strong, theme.connectors.gradient.start) },
      { offset: 0.24, color: dataHubAlpha(echartsApi, theme.text.strong, theme.connectors.gradient.start * 0.72) },
      { offset: 0.52, color: dataHubAlpha(echartsApi, color, theme.connectors.gradient.mid) },
      { offset: 0.86, color: dataHubAlpha(echartsApi, color, theme.connectors.gradient.end) },
      { offset: 1, color: dataHubAlpha(echartsApi, color, theme.connectors.gradient.tail) },
    ];

  return new echartsApi.graphic.LinearGradient(start[0], start[1], end[0], end[1], stops, true);
}

function buildDataHubRookiesConnectorPaths(layout, theme) {
  const startRadius = layout.centerPlayer.nodeRadius + Math.max(8, 12 * layout.scale);

  return layout.outerPlayers.map((player) => {
    const direction = dataHubVectorFromAngle(player.angle);
    const tierTheme = theme.connectors.tiers[player.tier];
    const start = [
      layout.center.x + direction.x * startRadius,
      layout.center.y + direction.y * startRadius,
    ];
    const end = [
      player.x - direction.x * player.shellRadius,
      player.y - direction.y * player.shellRadius,
    ];

    return {
      tier: player.tier,
      color: tierTheme.color,
      start,
      end,
      coords: [start, end],
      width: Math.max(tierTheme.widthMin, tierTheme.widthScale * layout.scale),
      shadowBlur: Math.max(
        theme.connectors.shadowBlurMin,
        theme.connectors.shadowBlurScale * layout.scale,
      ),
    };
  });
}

function buildDataHubRookiesConnectorSeries(paths, theme, isHighlight, echartsApi) {
  return {
    type: "lines",
    coordinateSystem: "cartesian2d",
    polyline: false,
    silent: true,
    z: isHighlight ? 3 : 2,
    data: paths.map((path) => ({
      coords: path.coords,
      lineStyle: {
        color: buildDataHubRookiesConnectorGradient(path, theme, isHighlight, echartsApi),
        width: path.width * (isHighlight ? theme.connectors.highlight.widthFactor : 1),
        opacity: isHighlight ? 1 : theme.connectors.opacity,
        shadowColor: path.color,
        shadowBlur: isHighlight ? 0 : path.shadowBlur,
        cap: "round",
      },
    })),
  };
}

function pushDataHubRookiesCircle(target, cx, cy, radius, fill, stroke, lineWidth, style = {}) {
  if (
    (!dataHubIsVisiblePaint(fill) || radius <= 0)
    && (!dataHubIsVisiblePaint(stroke) || !lineWidth || radius <= 0)
  ) {
    return;
  }

  target.push({
    type: "circle",
    silent: true,
    shape: { cx, cy, r: radius },
    style: {
      fill,
      stroke,
      lineWidth,
      ...style,
    },
  });
}

function buildDataHubRookiesGraphics(layout, theme) {
  const elements = [];
  const bandDash = buildDataHubRookiesDashPair(theme.graphics.bandDash, layout.scale);
  const innerDash = buildDataHubRookiesDashPair(theme.graphics.coreRingInnerDash, layout.scale);
  const bandRingWidth = Math.max(
    theme.graphics.bandRingWidth.min,
    theme.graphics.bandRingWidth.scale * layout.scale,
  );

  pushDataHubRookiesCircle(
    elements,
    layout.center.x,
    layout.center.y,
    layout.outerBackdropRadius,
    theme.graphics.outerBackdropFill,
    theme.graphics.outerBackdropStroke,
    1,
  );

  pushDataHubRookiesCircle(
    elements,
    layout.center.x,
    layout.center.y,
    layout.bands[layout.bands.length - 1].radius
      + layout.bands[layout.bands.length - 1].width / 2
      + Math.max(2, 8 * layout.scale),
    "transparent",
    theme.graphics.outerAccentStroke,
    1,
  );

  layout.bands.forEach((band) => {
    const bandTheme = theme.bands[band.tier];

    pushDataHubRookiesCircle(
      elements,
      layout.center.x,
      layout.center.y,
      band.radius,
      "transparent",
      bandTheme.fill,
      band.width,
    );
    pushDataHubRookiesCircle(
      elements,
      layout.center.x,
      layout.center.y,
      band.radius,
      "transparent",
      bandTheme.stroke,
      bandRingWidth,
      { lineDash: bandDash },
    );
    pushDataHubRookiesCircle(
      elements,
      layout.center.x,
      layout.center.y,
      band.radius - band.width / 2,
      "transparent",
      theme.graphics.bandEdgeInner,
      1,
    );
    pushDataHubRookiesCircle(
      elements,
      layout.center.x,
      layout.center.y,
      band.radius + band.width / 2,
      "transparent",
      theme.graphics.bandEdgeOuter,
      1,
    );
  });

  pushDataHubRookiesCircle(
    elements,
    layout.center.x,
    layout.center.y,
    layout.coreOrbit3Radius,
    "transparent",
    theme.graphics.coreOrbitStroke,
    1,
  );

  pushDataHubRookiesCircle(
    elements,
    layout.center.x,
    layout.center.y,
    layout.coreRingInnerRadius,
    "transparent",
    theme.graphics.coreRingInnerStroke,
    Math.max(
      theme.graphics.coreRingInnerWidth.min,
      theme.graphics.coreRingInnerWidth.scale * layout.scale,
    ),
    { lineDash: innerDash },
  );

  return elements;
}

function buildDataHubRookiesShellGradient(color, fillColor, theme, isCenter, echartsApi) {
  return new echartsApi.graphic.RadialGradient(0.28, 0.24, 1, [
    {
      offset: 0,
      color: dataHubAlpha(
        echartsApi,
        theme.text.strong,
        isCenter ? theme.nodes.shell.highlight.center : theme.nodes.shell.highlight.outer,
      ),
    },
    { offset: 0.22, color: dataHubAlpha(echartsApi, color, theme.nodes.sphere.colorAlpha.inner * 0.52) },
    { offset: 0.74, color: fillColor },
    {
      offset: 1,
      color: dataHubAlpha(
        echartsApi,
        color,
        isCenter ? theme.nodes.shell.edge.center : theme.nodes.shell.edge.outer,
      ),
    },
  ]);
}

function buildDataHubRookiesOuterBodyGradient(color, fillColor, theme, echartsApi) {
  return new echartsApi.graphic.RadialGradient(0.34, 0.26, 0.94, [
    { offset: 0, color: dataHubAlpha(echartsApi, theme.text.strong, 0.12) },
    { offset: 0.16, color: dataHubAlpha(echartsApi, color, theme.nodes.sphere.colorAlpha.inner) },
    { offset: 0.48, color: dataHubAlpha(echartsApi, color, theme.nodes.sphere.colorAlpha.mid) },
    { offset: 0.8, color: fillColor },
    { offset: 0.96, color: dataHubAlpha(echartsApi, color, theme.nodes.sphere.colorAlpha.edge) },
    { offset: 1, color: theme.nodes.sphere.edgeShadow },
  ]);
}

function buildDataHubRookiesCenterBodyGradient(color, theme, echartsApi) {
  return new echartsApi.graphic.RadialGradient(0.3, 0.24, 1, [
    { offset: 0, color: dataHubAlpha(echartsApi, theme.text.strong, 0.18) },
    { offset: 0.08, color: theme.nodes.centerGradient.start1 },
    { offset: 0.24, color: theme.nodes.centerGradient.start2 },
    { offset: 0.54, color: dataHubAlpha(echartsApi, color, Math.max(0.68, theme.nodes.sphere.colorAlpha.mid)) },
    { offset: 0.8, color },
    { offset: 1, color: theme.nodes.centerGradient.end },
  ]);
}

function buildDataHubRookiesHighlightGradient(theme, isCenter, echartsApi) {
  return new echartsApi.graphic.RadialGradient(0.34, 0.28, 1, [
    {
      offset: 0,
      color: dataHubAlpha(
        echartsApi,
        theme.nodes.sphere.specularCore,
        isCenter ? 0.54 : 0.42,
      ),
    },
    {
      offset: 0.34,
      color: dataHubAlpha(
        echartsApi,
        theme.nodes.sphere.specularSoft,
        isCenter ? 0.28 : 0.22,
      ),
    },
    { offset: 1, color: theme.nodes.sphere.highlightFade },
  ]);
}

function buildDataHubRookiesTextLayer({
  x,
  y,
  text,
  fill,
  font,
  shadow,
  padding,
  backgroundColor,
  borderColor,
  borderWidth,
  borderRadius,
  shadowBlur,
  shadowColor,
  textAlign = "center",
  textVerticalAlign = "middle",
}) {
  return {
    type: "text",
    x,
    y,
    silent: true,
    style: {
      text,
      fill,
      font,
      ...(shadow ? {
        shadowColor: shadow.color,
        shadowBlur: shadow.blur,
        shadowOffsetX: shadow.offsetX,
        shadowOffsetY: shadow.offsetY,
      } : {}),
      ...(padding ? { padding } : {}),
      ...(backgroundColor ? { backgroundColor } : {}),
      ...(borderColor ? { borderColor } : {}),
      ...(borderWidth ? { borderWidth } : {}),
      ...(borderRadius ? { borderRadius } : {}),
      ...(shadowBlur ? { shadowBlur } : {}),
      ...(shadowColor ? { shadowColor } : {}),
      textAlign,
      textVerticalAlign,
    },
  };
}

function buildDataHubRookiesImageLayer({
  x,
  y,
  width,
  height,
  image,
  opacity,
  shadowBlur,
  shadowColor,
}) {
  return {
    type: "image",
    silent: true,
    style: {
      image,
      x: x - width / 2,
      y: y - height / 2,
      width,
      height,
      opacity,
      shadowBlur,
      shadowColor,
    },
  };
}

function buildDataHubRookiesNameChipGroup(item, x, y, theme, isCenter, echartsApi) {
  const chipPadding = isCenter ? theme.nodes.nameChip.padding.center : theme.nodes.nameChip.padding.outer;
  const chipX = x - item.nameChipWidth / 2;
  const chipY = y + item.nameOffsetY - item.nameChipHeight / 2;
  const rankX = chipX + chipPadding[3];
  const textX = rankX + item.rankTextWidth + item.nameRankGap;
  const imageX = textX + item.nameTextWidth + item.nameLogoGap + item.teamLogoSize / 2;
  const imageY = chipY + item.nameChipHeight / 2;
  const chipColor = item.color;

  // Rookies chart name chip:
  // draws rank, last-name label, and team logo together at the bottom of each
  // orb so player order and team identity are readable without grade overlap.
  return {
    type: "group",
    silent: true,
    children: [
      {
        type: "rect",
        silent: true,
        shape: {
          x: chipX,
          y: chipY,
          width: item.nameChipWidth,
          height: item.nameChipHeight,
          r: theme.nodes.nameChip.borderRadius,
        },
        style: {
          fill: isCenter ? theme.nodes.nameChip.bg.center : theme.nodes.nameChip.bg.outer,
          stroke: dataHubAlpha(
            echartsApi,
            chipColor,
            isCenter ? theme.nodes.nameChip.borderAlpha.center : theme.nodes.nameChip.borderAlpha.outer,
          ),
          lineWidth: theme.nodes.nameChip.borderWidth,
          shadowBlur: isCenter ? theme.nodes.nameChip.shadowBlur.center : theme.nodes.nameChip.shadowBlur.outer,
          shadowColor: dataHubAlpha(
            echartsApi,
            chipColor,
            isCenter ? theme.nodes.nameChip.shadowAlpha.center : theme.nodes.nameChip.shadowAlpha.outer,
          ),
        },
      },
      buildDataHubRookiesTextLayer({
        x: rankX,
        y: chipY + item.nameChipHeight / 2,
        text: item.rankLabel,
        fill: theme.nodes.nameChip.rank.color,
        font: `${item.rankFontWeight} ${item.rankFontSize}px ${theme.fontFamily}`,
        textAlign: "left",
        shadow: {
          color: theme.nodes.nameChip.rank.shadowColor,
          blur: theme.nodes.nameChip.rank.shadowBlur,
          offsetX: 0,
          offsetY: 0.5,
        },
      }),
      buildDataHubRookiesTextLayer({
        x: textX,
        y: chipY + item.nameChipHeight / 2,
        text: item.shortName,
        fill: theme.text.name,
        font: `${item.nameFontWeight} ${item.nameFontSize}px ${theme.fontFamily}`,
        textAlign: "left",
      }),
      {
        type: "circle",
        silent: true,
        shape: {
          cx: imageX,
          cy: imageY,
          r: item.teamLogoSize * 0.62,
        },
        style: {
          fill: theme.type.team.logo.wellFill,
          stroke: theme.type.team.logo.wellStroke,
          lineWidth: Math.max(0.35, item.teamLogoSize * 0.045),
        },
      },
      buildDataHubRookiesImageLayer({
        x: imageX,
        y: imageY,
        width: item.teamLogoSize,
        height: item.teamLogoSize,
        image: item.teamLogoSrc,
        opacity: theme.type.team.logo.opacity,
        shadowBlur: isCenter
          ? theme.type.team.logo.shadowBlur.center
          : theme.type.team.logo.shadowBlur.outer,
        shadowColor: theme.type.team.logo.shadowColor,
      }),
    ],
  };
}

function getDataHubRookiesPositionUnderlay(item, posShadow) {
  if (item.tier === 1) {
    return posShadow.underlay.center;
  }

  return item.tier === 3 ? posShadow.underlay.tier3 : posShadow.underlay.outer;
}

function buildDataHubRookiesNodeSeries(players, theme, echartsApi) {
  return {
    type: "custom",
    coordinateSystem: "cartesian2d",
    z: 10,
    data: players.map((player, index) => [player.x, player.y, index]),
    renderItem(params, api) {
      const item = players[api.value(2)];
      const isCenter = item.tier === 1;
      const point = api.coord([item.x, item.y]);
      const x = point[0];
      const y = point[1];
      const posTheme = isCenter ? theme.type.pos.center : theme.type.pos.outer;
      const gradeTheme = isCenter ? theme.type.grade.center : theme.type.grade.outer;
      const posShadow = theme.type.pos.shadow;
      const gradeShadow = theme.type.grade.shadow;
      const posTextY = Math.round(
        y
          + item.gradeOffsetY
          - item.posSeparation
          - (isCenter ? theme.type.posLift.center : theme.type.posLift.outer),
      );
      const gradeTextY = Math.round(y + item.gradeOffsetY);
      const underlay = getDataHubRookiesPositionUnderlay(item, posShadow);
      const rimWidth = Math.max(
        isCenter ? theme.nodes.rim.width.center.min : theme.nodes.rim.width.outer.min,
        item.nodeRadius * (
          isCenter ? theme.nodes.rim.width.center.factor : theme.nodes.rim.width.outer.factor
        ),
      );
      const bodyRadius = item.shellRadius - Math.max(0.7, rimWidth * 0.72);
      const shadowOffsetFactor = isCenter
        ? theme.nodes.shadowOffset.center
        : theme.nodes.shadowOffset.outer;
      const specularOffset = isCenter
        ? theme.nodes.specular.offset.center
        : theme.nodes.specular.offset.outer;
      const glintOffset = isCenter
        ? theme.nodes.glint.offset.center
        : theme.nodes.glint.offset.outer;
      const posShadowStyle = {
        color: posShadow.color,
        blur: isCenter ? posShadow.blur.center : posShadow.blur.outer,
        offsetX: posShadow.offsetX,
        offsetY: posShadow.offsetY,
      };
      const gradeShadowStyle = {
        color: gradeShadow.color,
        blur: gradeShadow.blur,
        offsetX: gradeShadow.offsetX,
        offsetY: gradeShadow.offsetY,
      };
      const children = [];

      pushDataHubRookiesCircle(
        children,
        x + Math.round(item.nodeRadius * shadowOffsetFactor * 0.72),
        y + Math.round(item.nodeRadius * shadowOffsetFactor),
        item.shellRadius * (isCenter ? 1.08 : 1.05),
        theme.nodes.shadowFill,
        "transparent",
        0,
        { opacity: isCenter ? 0.58 : 0.82 },
      );
      pushDataHubRookiesCircle(
        children,
        x,
        y,
        item.haloRadius,
        item.color,
        "transparent",
        0,
        {
          opacity: isCenter ? theme.nodes.haloOpacity.center : theme.nodes.haloOpacity.outer,
          shadowBlur: isCenter ? theme.nodes.haloBlur.center : theme.nodes.haloBlur.tiers[item.tier],
          shadowColor: item.color,
        },
      );
      pushDataHubRookiesCircle(
        children,
        x,
        y,
        item.shellRadius,
        buildDataHubRookiesShellGradient(
          item.color,
          isCenter ? theme.nodes.fill.center : theme.nodes.fill.tiers[item.tier],
          theme,
          isCenter,
          echartsApi,
        ),
        "transparent",
        0,
      );
      pushDataHubRookiesCircle(
        children,
        x,
        y,
        item.shellRadius - rimWidth * 0.5,
        "transparent",
        dataHubAlpha(
          echartsApi,
          item.color,
          isCenter ? theme.nodes.rim.alpha.center : theme.nodes.rim.alpha.outer,
        ),
        rimWidth,
      );
      pushDataHubRookiesCircle(
        children,
        x,
        y,
        bodyRadius,
        isCenter
          ? buildDataHubRookiesCenterBodyGradient(item.color, theme, echartsApi)
          : buildDataHubRookiesOuterBodyGradient(
            item.color,
            theme.nodes.fill.tiers[item.tier],
            theme,
            echartsApi,
          ),
        "transparent",
        0,
      );
      pushDataHubRookiesCircle(
        children,
        x + bodyRadius * specularOffset.x,
        y + bodyRadius * specularOffset.y,
        bodyRadius * (
          isCenter ? theme.nodes.specular.radius.center : theme.nodes.specular.radius.outer
        ),
        buildDataHubRookiesHighlightGradient(theme, isCenter, echartsApi),
        "transparent",
        0,
        {
          opacity: isCenter
            ? theme.nodes.specular.opacity.center
            : theme.nodes.specular.opacity.outer,
        },
      );
      pushDataHubRookiesCircle(
        children,
        x + bodyRadius * glintOffset.x,
        y + bodyRadius * glintOffset.y,
        bodyRadius * (isCenter ? theme.nodes.glint.size.center : theme.nodes.glint.size.outer),
        dataHubAlpha(
          echartsApi,
          theme.nodes.sphere.specularGlint,
          isCenter ? theme.nodes.glint.alpha.center : theme.nodes.glint.alpha.outer,
        ),
        "transparent",
        0,
      );

      if (isCenter) {
        pushDataHubRookiesCircle(
          children,
          x,
          y,
          item.innerRadius,
          new echartsApi.graphic.RadialGradient(0.34, 0.28, 0.98, [
            { offset: 0, color: dataHubAlpha(echartsApi, theme.text.strong, 0.14) },
            { offset: 0.26, color: theme.nodes.centerInner.fill },
            { offset: 1, color: dataHubAlpha(echartsApi, item.color, 0.24) },
          ]),
          theme.nodes.centerInner.stroke,
          theme.nodes.centerInner.strokeWidth,
        );
      }

      pushDataHubRookiesCircle(
        children,
        x,
        y,
        bodyRadius + Math.max(0.2, rimWidth * 0.12),
        "transparent",
        dataHubAlpha(
          echartsApi,
          theme.nodes.rim.inner.color,
          isCenter ? theme.nodes.rim.inner.alpha.center : theme.nodes.rim.inner.alpha.outer,
        ),
        isCenter ? theme.nodes.rim.inner.width.center : theme.nodes.rim.inner.width.outer,
      );

      children.push(
        buildDataHubRookiesTextLayer({
          x: x + underlay.offsetX,
          y: posTextY + underlay.offsetY,
          text: item.pos,
          fill: underlay.color,
          font: `${posTheme.weight} ${item.posFontSize + underlay.bump}px ${theme.fontFamily}`,
          shadow: posShadowStyle,
        }),
        buildDataHubRookiesTextLayer({
          x,
          y: posTextY,
          text: item.pos,
          fill: item.posColor,
          font: `${posTheme.weight} ${item.posFontSize}px ${theme.fontFamily}`,
          shadow: posShadowStyle,
        }),
      );

      if (isCenter) {
        children.push(
          buildDataHubRookiesTextLayer({
            x: x + gradeShadow.offsetX * 0.7,
            y: gradeTextY + gradeShadow.offsetY * 0.7,
            text: String(item.grade),
            fill: dataHubAlpha(echartsApi, gradeShadow.color, 0.82),
            font: `${gradeTheme.weight} ${item.gradeFontSize + 0.1}px ${theme.fontFamily}`,
            shadow: gradeShadowStyle,
          }),
          buildDataHubRookiesTextLayer({
            x: x + gradeShadow.underlayOffsetX,
            y: gradeTextY + gradeShadow.underlayOffsetY,
            text: String(item.grade),
            fill: gradeShadow.underlayColor,
            font: `${gradeTheme.weight} ${item.gradeFontSize + gradeShadow.underlayBump}px ${theme.fontFamily}`,
          }),
        );
      }

      children.push(
        buildDataHubRookiesTextLayer({
          x,
          y: gradeTextY,
          text: String(item.grade),
          fill: theme.text.strong,
          font: `${gradeTheme.weight} ${item.gradeFontSize}px ${theme.fontFamily}`,
          shadow: isCenter ? {
            color: gradeShadow.color,
            blur: gradeShadow.blur * 0.34,
            offsetX: gradeShadow.offsetX * 0.32,
            offsetY: gradeShadow.offsetY * 0.32,
          } : null,
        }),
        buildDataHubRookiesNameChipGroup(item, x, y, theme, isCenter, echartsApi),
      );

      return {
        type: "group",
        z2: isCenter ? 20 : 10 + item.tier,
        children,
      };
    },
    tooltip: {
      formatter(params) {
        const item = players[params.dataIndex];
        const safeName = dataHubEscapeHtml(item.name);
        const safeTeam = dataHubEscapeHtml(item.team);
        const safePos = dataHubEscapeHtml(item.pos);
        const safeLogo = dataHubEscapeHtml(item.teamLogoSrc);

        return `
          <div style="font-family:${theme.fontFamily}; min-width:148px;">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:6px;">
              <div style="font-size:13px; font-weight:700;">${safeName}</div>
              <img src="${safeLogo}" alt="${safeTeam}" width="18" height="18" style="display:block; object-fit:contain; filter:drop-shadow(0 0 5px rgba(255,255,255,0.18));" />
            </div>
            <div style="font-size:11px; color:${theme.tooltip.muted};">#${item.rank} · ${theme.tiers[item.tier].label} · ${safePos} · ${safeTeam}</div>
            <div style="margin-top:6px; font-size:12px; font-weight:700;">Grade: ${item.grade}</div>
          </div>
        `;
      },
    },
  };
}

// DataHub rookies chart widget:
// ports the standalone tier-map ECharts widget into the shared desktop/mobile
// chart roots while keeping its own markup, geometry, and resize lifecycle local.
function createDataHubRookiesChartWidget(widgetRoot, widgetKey, chartConfig) {
  ensureDataHubHeroChartMarkup(widgetRoot, chartConfig);
  syncDataHubHeroChartFrame(widgetRoot, chartConfig);

  const shellEl = widgetRoot.querySelector("[data-rookies-chart-shell]");
  const chartEl = widgetRoot.querySelector("[data-chart-canvas]");
  if (!shellEl || !chartEl) {
    return null;
  }

  const echartsApi = getDataHubEchartsApi();
  if (!echartsApi) {
    return {
      key: widgetKey,
      viewKey: chartConfig.key,
      root: widgetRoot,
      resize: () => {},
      dispose: () => {},
    };
  }

  // Rookies chart renderer:
  // SVG keeps the tier-map text and local SVG team logos crisp when users zoom;
  // this static 19-node widget is light enough to avoid table performance risk.
  const chart = echartsApi.init(chartEl, null, { renderer: "svg" });
  let themeCache = null;
  let lastWidth = 0;
  let lastHeight = 0;
  let renderFrame = 0;

  const getTheme = (force = false) => {
    if (!themeCache || force) {
      themeCache = readDataHubRookiesChartTheme(shellEl, echartsApi);
    }

    return themeCache;
  };

  const syncShellAtmosphere = (layout) => {
    shellEl.style.setProperty("--core-x", `${layout.center.x}px`);
    shellEl.style.setProperty("--core-y", `${layout.center.y}px`);
  };

  const render = (forceTheme = false) => {
    if (chart.isDisposed()) {
      return;
    }

    const width = chartEl.clientWidth;
    const height = chartEl.clientHeight;
    if (!width || !height) {
      return;
    }

    if (!forceTheme && width === lastWidth && height === lastHeight) {
      return;
    }

    lastWidth = width;
    lastHeight = height;

    const theme = getTheme(forceTheme);
    const layout = computeDataHubRookiesChartLayout(width, height, theme, echartsApi);
    const connectorPaths = buildDataHubRookiesConnectorPaths(layout, theme);

    syncShellAtmosphere(layout);
    chart.resize({ width, height });
    chart.setOption({
      animationDuration: 700,
      animationEasing: "cubicOut",
      backgroundColor: "transparent",
      grid: { left: 0, right: 0, top: 0, bottom: 0, containLabel: false },
      xAxis: { type: "value", min: 0, max: width, show: false },
      yAxis: { type: "value", min: 0, max: height, inverse: true, show: false },
      tooltip: {
        trigger: "item",
        backgroundColor: theme.tooltip.background,
        borderColor: theme.tooltip.border,
        borderWidth: 1,
        textStyle: {
          color: theme.text.strong,
          fontFamily: theme.fontFamily,
        },
        extraCssText: `box-shadow:${theme.tooltip.shadow}; border-radius:${theme.tooltip.radius}; padding:${theme.tooltip.padding};`,
      },
      graphic: buildDataHubRookiesGraphics(layout, theme),
      series: [
        buildDataHubRookiesConnectorSeries(connectorPaths, theme, false, echartsApi),
        buildDataHubRookiesConnectorSeries(connectorPaths, theme, true, echartsApi),
        buildDataHubRookiesNodeSeries(layout.players, theme, echartsApi),
      ],
    }, true);
  };

  const queueRender = (forceTheme = false) => {
    cancelAnimationFrame(renderFrame);
    renderFrame = requestAnimationFrame(() => render(forceTheme));
  };

  queueRender(true);

  const resizeObserver = typeof ResizeObserver === "function"
    ? new ResizeObserver(() => queueRender())
    : null;
  resizeObserver?.observe(shellEl);

  if (document.fonts?.ready) {
    document.fonts.ready
      .then(() => queueRender(true))
      .catch(() => {});
  }

  return {
    key: widgetKey,
    viewKey: chartConfig.key,
    root: widgetRoot,
    chart,
    resize: () => queueRender(true),
    dispose: () => {
      cancelAnimationFrame(renderFrame);
      resizeObserver?.disconnect();
      if (!chart.isDisposed()) {
        chart.dispose();
      }
    },
  };
}

function openDataHubChartModal() {
  if (!state.isCompactViewport || !chartModal || chartToggleButton?.hidden) {
    return;
  }

  state.isChartModalOpen = true;
  chartModal.classList.remove("hidden");
  chartModal.setAttribute("aria-hidden", "false");
  document.body.classList.add("datahub-chart-modal-open");
  chartToggleButton?.setAttribute("aria-expanded", "true");

  requestAnimationFrame(() => {
    const widget = ensureDataHubHeroChartWidget("mobile", state.activePageTab);
    requestAnimationFrame(() => {
      widget?.resize?.();
      chartModalCloseButton?.focus?.();
    });
  });
}

function closeDataHubChartModal({ restoreFocus = true } = {}) {
  if (!chartModal) {
    return;
  }

  state.isChartModalOpen = false;
  chartModal.classList.add("hidden");
  chartModal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("datahub-chart-modal-open");
  chartToggleButton?.setAttribute("aria-expanded", "false");

  if (restoreFocus && state.isCompactViewport) {
    chartToggleButton?.focus?.();
  }
}

const DATAHUB_COMPARISON_REACT_URL = "https://cdn.jsdelivr.net/npm/react@18.3.1/+esm";
const DATAHUB_COMPARISON_REACT_DOM_URL = "https://cdn.jsdelivr.net/npm/react-dom@18.3.1/client/+esm";
const DATAHUB_COMPARISON_STYLES_URL = "../scripts/datahub-comparison/DataHubComparisonModal.css?v=DH3.89-compare-weekly-alignment";
const DATAHUB_COMPARISON_WEEKLY_STAT_KEYS = Object.freeze([
  "fpts",
  "pass_yd",
  "pass_td",
  "pass_att",
  "pass_cmp",
  "cmp_pct",
  "pass_int",
  "pass_sack",
  "rush_att",
  "rush_yd",
  "rush_td",
  "ypc",
  "rush_yac",
  "yco_per_att",
  "mtf",
  "mtf_per_att",
  "rec_tgt",
  "rec",
  "rec_yd",
  "rec_td",
  "rr",
  "ypr",
  "yprr",
  "ts_per_rr",
  "first_down_rec_rate",
  "snp_pct",
  "yds_total",
  "imp",
  "fpoe",
  "epa_per_db",
  "cpoe",
  "ttt",
]);
const DATAHUB_COMPARISON_SEASON_STAT_KEYS = Object.freeze([
  "fpts",
  "ppg",
  "games_played",
  "snp_pct",
  "yds_total",
  "imp",
  "imp_per_g",
  "fpoe",
  "csty_pct",
  "ceiling",
  "pass_att",
  "pass_cmp",
  "cmp_pct",
  "pass_yd",
  "pass_td",
  "pass_int",
  "pass_sack",
  "pass_rtg",
  "epa_per_db",
  "cpoe",
  "ttt",
  "rush_att",
  "rush_yd",
  "rush_td",
  "ypc",
  "rush_yac",
  "yco_per_att",
  "mtf",
  "mtf_per_att",
  "rec_tgt",
  "rec",
  "rec_yd",
  "rec_td",
  "rr",
  "ypr",
  "yprr",
  "ts_per_rr",
  "first_down_rec_rate",
]);

async function ensureDataHubComparisonModule() {
  if (!dataHubComparisonModulePromise) {
    // DataHub comparison React island:
    // import React, ReactDOM, and the local component bundle only from the
    // Compare click path so the main DataHub page has zero upfront React cost.
    dataHubComparisonModulePromise = Promise.all([
      import(DATAHUB_COMPARISON_REACT_URL),
      import(DATAHUB_COMPARISON_REACT_DOM_URL),
      import("./datahub-comparison/DataHubComparisonModal.js?v=DH3.89-mobile-resume"),
    ])
      .then(([reactModule, reactDomModule, comparisonModule]) => {
        const React = reactModule.default || reactModule;
        const ReactDOMClient = reactDomModule.default || reactDomModule;
        const Component = comparisonModule.createDataHubComparisonModal(React);
        return { React, ReactDOMClient, Component };
      })
      .catch((error) => {
        dataHubComparisonModulePromise = null;
        throw error;
      });
  }

  return dataHubComparisonModulePromise;
}

function ensureDataHubComparisonStyles() {
  const existingLink = document.querySelector("link[data-datahub-comparison-css]");
  if (existingLink?.dataset.loaded === "true") {
    return Promise.resolve();
  }
  if (existingLink && dataHubComparisonStylesPromise) {
    return dataHubComparisonStylesPromise;
  }
  if (!dataHubComparisonStylesPromise) {
    // DataHub comparison lazy stylesheet:
    // inject modal-specific CSS only from the Compare open path so the main
    // DataHub page does not pay for React island styling before activation.
    dataHubComparisonStylesPromise = new Promise((resolve, reject) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = new URL(DATAHUB_COMPARISON_STYLES_URL, window.location.href).href;
      link.dataset.datahubComparisonCss = "true";
      link.addEventListener("load", () => {
        link.dataset.loaded = "true";
        resolve();
      }, { once: true });
      link.addEventListener("error", () => {
        dataHubComparisonStylesPromise = null;
        link.remove();
        reject(new Error("Unable to load comparison modal styles."));
      }, { once: true });
      document.head.appendChild(link);
    });
  }
  return dataHubComparisonStylesPromise;
}

function getDataHubComparisonReactRoot(ReactDOMClient) {
  if (!comparisonModalRoot || !ReactDOMClient?.createRoot) {
    return null;
  }

  if (!dataHubComparisonReactRoot) {
    dataHubComparisonReactRoot = ReactDOMClient.createRoot(comparisonModalRoot);
  }

  return dataHubComparisonReactRoot;
}

async function openDataHubComparisonModal(triggerButton = null, resumeView = null) {
  if (!comparisonModalRoot || state.isComparisonModalOpening || !getDataHubStatsRowsForSeason().length) {
    return;
  }

  const season = state.statsSeason;
  dataHubComparisonView = resumeView;
  state.isComparisonModalOpening = true;
  state.comparisonModalTriggerButton = triggerButton || document.activeElement;
  syncComparisonControls();

  try {
    const [, comparisonModule] = await Promise.all([
      ensureDataHubComparisonStyles(),
      ensureDataHubComparisonModule(),
      ensureDataHubComparisonStatsData(season),
      // Compare needs the background valuation feed before taking its snapshot
      // so opening early still sorts the picker by the active format's KTC.
      ensureDataHubSupplementalData(),
    ]);
    if (season !== state.statsSeason) return;
    const payload = buildDataHubComparisonPayload();
    if (!payload.players.length) {
      throw new Error("No eligible players are available for comparison.");
    }
    // Resume the same comparison against fresh season data. Players that
    // have left the comparison pool free up their picker slots.
    if (resumeView) {
      const available = new Set(payload.players.map(player => player.id));
      payload.defaults = { ...payload.defaults, ...resumeView,
        selectedPlayerIds: (resumeView.selectedPlayerIds || []).filter(id => available.has(id)) };
    }

    const root = getDataHubComparisonReactRoot(comparisonModule.ReactDOMClient);
    if (!root) {
      throw new Error("Unable to mount the comparison modal.");
    }

    state.isComparisonModalOpen = true;
    document.body.classList.add("datahub-comparison-modal-open");
    root.render(comparisonModule.React.createElement(comparisonModule.Component, {
      payload,
      onClose: closeDataHubComparisonModal,
      onViewChange: dataHubMobileView ? view => { dataHubComparisonView = view; } : undefined,
    }));
  } catch (error) {
    console.error("Unable to open DataHub comparison modal.", error);
    showDataHubComparisonLoadError(error);
  } finally {
    state.isComparisonModalOpening = false;
    syncComparisonControls();
  }
}

function closeDataHubComparisonModal({ restoreFocus = true } = {}) {
  state.isComparisonModalOpen = false;
  dataHubComparisonView = null;
  document.body.classList.remove("datahub-comparison-modal-open");
  if (dataHubComparisonReactRoot) {
    dataHubComparisonReactRoot.render(null);
  } else {
    comparisonModalRoot?.replaceChildren();
  }

  const triggerButton = state.comparisonModalTriggerButton;
  state.comparisonModalTriggerButton = null;
  if (restoreFocus && triggerButton?.focus) {
    triggerButton.focus();
  }
}

function showDataHubComparisonLoadError(error) {
  if (!comparisonModalRoot) {
    return;
  }

  state.isComparisonModalOpen = true;
  document.body.classList.add("datahub-comparison-modal-open");
  if (dataHubComparisonReactRoot) {
    dataHubComparisonReactRoot.render(null);
  }
  comparisonModalRoot.replaceChildren();

  // Comparison load error:
  // create a tiny non-React fallback only when the lazy import/data path fails,
  // so users get a dismissible modal instead of a silent dead Compare button.
  const shell = document.createElement("div");
  shell.className = "dh-compare-modal dh-compare-modal--error";
  const overlayEl = document.createElement("div");
  overlayEl.className = "dh-compare-modal__overlay";
  const dialog = document.createElement("section");
  dialog.className = "dh-compare-modal__dialog dh-compare-modal__dialog--error";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-label", "Comparison unavailable");
  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "dh-compare-close";
  closeButton.setAttribute("aria-label", "Close comparison");
  closeButton.textContent = "×";
  const title = document.createElement("h2");
  title.textContent = "Comparison unavailable";
  const message = document.createElement("p");
  message.className = "dh-compare-error-message";
  message.textContent = error?.message || "The player comparison modal could not be loaded.";
  dialog.append(closeButton, title, message);
  shell.append(overlayEl, dialog);
  comparisonModalRoot.append(shell);
  overlayEl.addEventListener("click", closeDataHubComparisonModal);
  closeButton.addEventListener("click", closeDataHubComparisonModal);
  closeButton.focus();
}

function getDataHubComparisonTeamLogoSrc(team) {
  const teamKey = String(team || "FA").trim().toUpperCase() || "FA";
  if (!teamKey || teamKey === "FA" || teamKey === "UD" || isMissingValue(teamKey) || /\d+(?:ST|ND|RD|TH)$/.test(teamKey)) {
    return "";
  }

  return getDataHubTeamLogoSrc(teamKey);
}

function setDataHubComparisonStat(target, key, ...values) {
  const value = values
    .map((entry) => toComparableNumber(entry))
    .find((entry) => Number.isFinite(entry));
  if (Number.isFinite(value)) {
    target[key] = value;
  }
}

function setDataHubComparisonRatio(target, key, numeratorKey, denominatorKey, scale = 1) {
  if (target[key] !== undefined) {
    return;
  }
  const numerator = toComparableNumber(target[numeratorKey]);
  const denominator = toComparableNumber(target[denominatorKey]);
  if (Number.isFinite(numerator) && Number.isFinite(denominator) && denominator > 0) {
    target[key] = (numerator / denominator) * scale;
  }
}

const DATAHUB_COMPARISON_ALL_WEEKS_URL = "../data/NFL-2025_Stats/AllWks_2025.csv";
const DATAHUB_COMPARISON_THRESHOLDS_URL = "../data/NFL-2025_Stats/POS-STAT_THRESHOLDS.csv";
const DATAHUB_COMPARISON_SEASON_RANKS_URL = "../data/NFL-2025_Stats/SZN_RKs.csv";
const DATAHUB_COMPARISON_META_KEYS = new Set(["WK", "SLPR_ID", "NM", "POS", "AGE", "TM", "VS"]);
const DATAHUB_COMPARISON_SEASON_VALUE_KEYS = Object.freeze([
  "fpts", "ppg", "games_played", "snp_pct", "yds_total", "imp", "opp",
  "imp_per_g", "fpoe", "csty_pct", "ceiling", "pass_att", "pass_cmp",
  "cmp_pct", "pass_yd", "pa_ypg", "pass_td", "pass_fd", "pass_int", "pass_sack",
  "pass_rtg", "epa_per_db", "cpoe", "ttt", "prs_pct", "rush_att",
  "rush_yd", "ru_ypg", "rush_td", "rush_fd", "ypc", "rush_yac", "yco_per_att",
  "mtf", "mtf_per_att", "rec_tgt", "rec", "rec_yd", "rec_td", "rec_fd",
  "rec_yar", "rec_ypg", "rec_yms", "team_pass_pct", "rr", "ypr", "yprr", "ts_per_rr", "first_down_rec_rate",
]);
const DATAHUB_COMPARISON_QB_LOWER_BETTER = new Set(["ttt", "prs_pct", "pass_sack", "pass_int"]);
const DATAHUB_COMPARISON_STATS_CATEGORIES = Object.freeze({
  overview: "overview", QB: "passing", RB: "rushing", WR: "receiving", TE: "receiving",
});

// DataHub comparison full-prompt data bridge:
// supersedes the first lightweight comparison payload while keeping the same
// lazy React island entry point. The new path fetches AllWks/threshold data
// only after Compare is opened, preserving the main DataHub page startup cost.
async function ensureDataHubComparisonStatsData(season = state.statsSeason) {
  if (!state.comparisonDataCache[season] && !state.comparisonDataPromises[season]) {
    state.comparisonDataPromises[season] = (async () => {
      const [snapshot, thresholdText, allWeeksText] = await Promise.all([
        ensureDataHubGameLogsData(season),
        // Retain the existing chart calibration; all player values/ranks below
        // come exclusively from the selected season's data.
        fetchDataHubText(new URL(DATAHUB_COMPARISON_THRESHOLDS_URL, window.location.href)),
        season === "2025" ? fetchDataHubText(new URL(DATAHUB_COMPARISON_ALL_WEEKS_URL, window.location.href)) : "",
      ]);
      const thresholdData = parseDataHubComparisonThresholdRows(parseCsv(thresholdText));
      const weeklyData = season === "2025"
        ? parseDataHubComparisonAllWeeksRows(parseCsv(allWeeksText))
        : buildDataHub2026ComparisonWeeks(snapshot.weeklyStats);
      const data = {
        snapshot,
        seasonStats: snapshot.seasonStats,
        seasonRanks: snapshot.seasonRanks,
        thresholds: thresholdData.byPos,
        thresholdStatKeys: thresholdData.statKeys,
        weeklyRows: weeklyData.rows,
        weeklyByPlayer: weeklyData.byPlayer,
        weeklyRanks: computeDataHubComparisonWeeklyRanks(weeklyData.rows, thresholdData.byPos),
      };
      state.comparisonDataCache[season] = data;
      return data;
    })().finally(() => { delete state.comparisonDataPromises[season]; });
  }
  const data = state.comparisonDataCache[season] || await state.comparisonDataPromises[season];
  if (season === state.statsSeason) {
    activateDataHubSeasonSnapshot(data.snapshot);
    state.comparisonData = data;
  }
  return data;
}

function buildDataHub2026ComparisonWeeks(weeklyStats) {
  const rows = [];
  const byPlayer = Object.create(null);
  Object.entries(state.stats2026.weeklyRows).forEach(([week, sourceRows]) => {
    sourceRows.forEach((row) => {
      const id = String(row.SLPR_ID);
      const stats = weeklyStats[week]?.[id] || {};
      const entry = { week: Number(week), playerId: id, name: row["PLAYER NAME"], pos: row.POS, team: row.TM, opponent: stats.opponent, stats };
      rows.push(entry);
      if (!byPlayer[id]) byPlayer[id] = Object.create(null);
      byPlayer[id][week] = entry;
    });
  });
  return { rows, byPlayer };
}

function parseDataHubComparisonAllWeeksRows(rows) {
  const parsedRows = [];
  const byPlayer = Object.create(null);
  rows.forEach((row) => {
    const playerId = String(row.SLPR_ID || row.slpr_id || "").trim();
    const week = toComparableNumber(row.WK);
    if (!playerId || !Number.isFinite(week)) {
      return;
    }
    const stats = {};
    Object.entries(row).forEach(([key, value]) => {
      if (DATAHUB_COMPARISON_META_KEYS.has(key)) {
        return;
      }
      const numericValue = toComparableNumber(value);
      if (Number.isFinite(numericValue)) {
        stats[key] = numericValue;
      }
    });
    const entry = {
      week,
      playerId,
      name: String(row.NM || "").trim(),
      pos: String(row.POS || "").trim().toUpperCase(),
      team: String(row.TM || "").trim().toUpperCase(),
      opponent: String(row.VS || "").trim(),
      stats,
    };
    parsedRows.push(entry);
    if (!byPlayer[playerId]) {
      byPlayer[playerId] = Object.create(null);
    }
    byPlayer[playerId][week] = entry;
  });
  return { rows: parsedRows, byPlayer };
}

function parseDataHubComparisonThresholdRows(rows) {
  const byPos = Object.create(null);
  const statKeys = new Set();
  rows.forEach((row) => {
    const pos = String(row.POS || "").trim().toUpperCase();
    const stat = String(row.STAT || "").trim();
    const category = String(row.CATEGORY || "").trim().toUpperCase();
    const value = toComparableNumber(row.VALUE);
    if (!pos || !stat || !category || !Number.isFinite(value)) {
      return;
    }
    if (!byPos[pos]) byPos[pos] = Object.create(null);
    if (!byPos[pos][stat]) byPos[pos][stat] = Object.create(null);
    byPos[pos][stat][category] = {
      value,
      operator: String(row.OPERATOR || "").trim(),
      altOperator: String(row.ALT_OPERATOR || "").trim(),
    };
    statKeys.add(stat);
  });
  return { byPos, statKeys: Array.from(statKeys) };
}

function isDataHubComparisonLowerBetter(pos, statKey, thresholds = state.comparisonData?.thresholds) {
  const safePos = String(pos || "").trim().toUpperCase();
  if (safePos === "QB" && DATAHUB_COMPARISON_QB_LOWER_BETTER.has(statKey)) {
    return true;
  }
  const threshold = thresholds?.[safePos]?.[statKey];
  return Boolean(threshold && Object.values(threshold).some((entry) => entry?.altOperator));
}

function isDataHubComparisonWeeklyRankQualified(entry) {
  const pos = entry?.pos;
  const stats = entry?.stats || {};
  if (pos === "QB") return (Number(stats.pass_att) || 0) >= 10;
  if (pos === "RB") return (Number(stats.rush_att) || 0) >= 5;
  if (pos === "WR" || pos === "TE") return (Number(stats.rr) || 0) >= 10;
  return false;
}

function getDataHubComparisonWeeklySkipLabel(statsForWeek, allWeeksEntry = null) {
  const opponent = String(statsForWeek?.opponent || allWeeksEntry?.opponent || "").trim().toUpperCase();
  if (opponent === "BYE") {
    return "BYE";
  }
  if (shouldSkipDataHubConsistencyWeek(statsForWeek)) {
    return formatDataHubProjReason(statsForWeek?.proj) || "DNP";
  }
  const rawFantasyPoints = statsForWeek?.fpts_override ?? statsForWeek?.fpt_ppr ?? statsForWeek?.fpts;
  const numericFantasyPoints = Number(rawFantasyPoints);
  const projectionReason = formatDataHubProjReason(statsForWeek?.proj);
  if (Number(statsForWeek?.snp_pct) === 0 && (!Number.isFinite(numericFantasyPoints) || numericFantasyPoints <= 0.5)) {
    return projectionReason || "DNP";
  }
  return "";
}

function getDataHubComparisonWeeklyValueKeys() {
  return Array.from(new Set([
    ...(state.comparisonData?.thresholdStatKeys || []),
    ...DATAHUB_COMPARISON_WEEKLY_STAT_KEYS,
    ...DATAHUB_COMPARISON_SEASON_VALUE_KEYS,
  ]));
}

function buildDataHubComparisonWeeklyValues(statsForWeek) {
  const values = {};
  if (!statsForWeek || !Object.keys(statsForWeek).length) {
    return values;
  }
  getDataHubComparisonWeeklyValueKeys().forEach((statKey) => {
    const value = getDataHubGameLogStatValue(statKey, statsForWeek);
    if (Number.isFinite(value)) {
      values[statKey] = value;
    }
  });
  return values;
}

function computeDataHubComparisonWeeklyRanks(weeklyRows, thresholds) {
  const ranks = Object.create(null);
  const grouped = new Map();
  weeklyRows
    .filter(isDataHubComparisonWeeklyRankQualified)
    .forEach((entry) => {
      const key = `${entry.week}:${entry.pos}`;
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(entry);
    });

  grouped.forEach((entries) => {
    const pos = entries[0]?.pos;
    Object.keys(thresholds?.[pos] || {}).forEach((statKey) => {
      const values = entries
        .map((entry) => ({
          entry,
          value: getDataHubGameLogStatValue(statKey, entry.stats),
        }))
        .filter((item) => Number.isFinite(item.value));
      if (!values.length) {
        return;
      }
      const lowerBetter = isDataHubComparisonLowerBetter(pos, statKey, thresholds);
      values.sort((left, right) => lowerBetter ? left.value - right.value : right.value - left.value);
      let currentRank = 0;
      let previousValue = null;
      values.forEach((item, index) => {
        if (previousValue === null || item.value !== previousValue) {
          currentRank = index + 1;
          previousValue = item.value;
        }
        if (!ranks[item.entry.week]) ranks[item.entry.week] = Object.create(null);
        if (!ranks[item.entry.week][item.entry.playerId]) ranks[item.entry.week][item.entry.playerId] = Object.create(null);
        ranks[item.entry.week][item.entry.playerId][statKey] = currentRank;
      });
    });
  });
  return ranks;
}

function assignDataHubComparisonRanks(items, lowerBetter) {
  const ranks = Object.create(null);
  const sorted = items
    .filter((item) => Number.isFinite(item.value))
    .sort((left, right) => lowerBetter ? left.value - right.value : right.value - left.value);
  let currentRank = 0;
  let previousValue = null;
  sorted.forEach((item, index) => {
    if (previousValue === null || item.value !== previousValue) {
      currentRank = index + 1;
      previousValue = item.value;
    }
    ranks[item.playerId] = currentRank;
  });
  return ranks;
}

function computeDataHubComparisonSeasonRankSets(players, qualifiedIds = null) {
  const overall = Object.create(null);
  const positional = Object.create(null);
  const statKeys = new Set();
  players.forEach((player) => {
    Object.keys(player.seasonStats || {}).forEach((statKey) => statKeys.add(statKey));
  });

  statKeys.forEach((statKey) => {
    // All FPTS aliases rank every numeric source value, including zero/negative
    // totals. Other modal stats use the default volume or scoring-exception pool.
    const isFpts = ["fpts", "fpts_ppr", "fpt_ppr"].includes(statKey);
    const allItems = players.filter((player) => isFpts || !qualifiedIds || qualifiedIds.has(player.id)).map((player) => ({
      playerId: player.id,
      pos: player.pos,
      value: toComparableNumber(player.seasonStats?.[statKey]),
    })).filter((item) => Number.isFinite(item.value));
    if (allItems.length) {
      const lowerBetter = allItems.length > 0 && allItems.every((item) => isDataHubComparisonLowerBetter(item.pos, statKey));
      const assigned = assignDataHubComparisonRanks(allItems, lowerBetter);
      Object.entries(assigned).forEach(([playerId, rank]) => {
        if (!overall[playerId]) overall[playerId] = Object.create(null);
        overall[playerId][statKey] = rank;
      });
    }

    ["QB", "RB", "WR", "TE"].forEach((pos) => {
      const posItems = allItems.filter((item) => item.pos === pos);
      if (!posItems.length) return;
      const assigned = assignDataHubComparisonRanks(posItems, isDataHubComparisonLowerBetter(pos, statKey));
      Object.entries(assigned).forEach(([playerId, rank]) => {
        if (!positional[playerId]) positional[playerId] = Object.create(null);
        positional[playerId][statKey] = rank;
      });
    });
  });
  return { overall, positional };
}

function buildDataHubComparisonStatGroups(season) {
  // Compare uses full-season Stats groups, even when opened from a weekly
  // table, another category, or Trade Values. Reuse the exact header SVGs.
  const overviewGroups = ["OVERVIEW STATS", "FANTASY", "CEILING & CONSISTENCY"];
  const groupsByCategory = Object.fromEntries([...new Set(Object.values(DATAHUB_COMPARISON_STATS_CATEGORIES))].map((category) => {
    const tableGroups = getDataHubStatsSeasonColumnGroups(category, season);
    const groups = category === "overview"
      ? overviewGroups.map((label) => tableGroups.find((group) => group.label === label)).filter(Boolean)
      : tableGroups.filter((group) => group.label !== "INFO" && !overviewGroups.includes(group.label));
    const columnColors = buildColumnIconColorMap(tableGroups);
    return [category, groups.map((group) => ({
      key: group.label,
      label: group.label.toLowerCase().replace(/\b[a-z]/g, (initial) => initial.toUpperCase()),
      icon: buildGroupHeaderRow([], [group]).querySelector("svg")?.outerHTML,
      columns: group.columns.map((columnName) => ({
        key: columnName,
        label: COLUMN_LABELS[columnName] || columnName,
        name: getDataHubStatDefinition(columnName)?.name || columnName,
        icon: createHeaderCell({ name: columnName, width: 0 }, columnColors.get(columnName), category, season)
          .querySelector("svg.stats-table__head-icon")?.outerHTML,
      })),
    }))];
  }));
  return Object.fromEntries(Object.entries(DATAHUB_COMPARISON_STATS_CATEGORIES).map(([position, category]) =>
    [position, groupsByCategory[category]],
  ));
}

function buildDataHubComparisonPayload() {
  const matchupGroups = buildDataHubComparisonStatGroups(state.statsSeason);
  const matchupColumns = new Set(Object.values(matchupGroups).flat().flatMap((group) => group.columns.map(({ key }) => key)));
  const players = buildDataHubComparisonPlayers(matchupColumns);
  // Compare's shared chart starts at Week 1 for both seasons. For 2026, stop
  // at the last recorded CSV week so projection rows never extend the axis.
  const latestWeek = state.statsSeason === "2026"
    ? (state.comparisonData?.weeklyRows || []).reduce((latest, entry) =>
      entry.stats?.__hasRecordedStats ? Math.max(latest, entry.week) : latest, 0)
    : DATAHUB_MAX_WEEKS;
  const chartWeeks = Array.from({ length: Math.min(latestWeek, DATAHUB_MAX_WEEKS) }, (_, index) => index + 1);
  const qualifiedIds = getDataHubGameLogsQualifiedIds(state.statsSeason);
  const computedRanks = computeDataHubComparisonSeasonRankSets(players, qualifiedIds);
  const enrichedPlayers = players.map((player) => {
    const computedPositionRanks = computedRanks.positional[player.id] || {};
    const seasonPosRanks = {
      ...computedPositionRanks,
      ...(player.sourceSeasonRanks || {}),
    };

    // Comparison season-rank bridge:
    // The modal snapshot supplies the expanded qualified stat ranks. Preserve
    // equivalent computed FPTS/PPG ranks for the Compare season-stat bridge.
    if (Number.isFinite(computedPositionRanks.fpts)) {
      seasonPosRanks.fpts = computedPositionRanks.fpts;
    }
    if (Number.isFinite(computedPositionRanks.ppg)) {
      seasonPosRanks.ppg = computedPositionRanks.ppg;
    }

    const { sourceSeasonRanks, ...comparisonPlayer } = player;
    return {
      ...comparisonPlayer,
      seasonOverallRanks: computedRanks.overall[player.id] || {},
      seasonPosRanks,
    };
  });

  return {
    revision: Date.now(),
    season: state.statsSeason,
    // DataHub comparison payload:
    // expose the same two-player head-to-head limit enforced by the lazy
    // React island so future consumers cannot advertise a third slot.
    maxPlayers: 2,
    weeks: chartWeeks,
    defaults: {
      weeklyStat: "fpts",
      // Compare modal initial state:
      // begin empty so the user explicitly owns both head-to-head slots.
      selectedPlayerIds: [],
    },
    thresholds: state.comparisonData?.thresholds || Object.create(null),
    matchupGroups,
    players: enrichedPlayers,
  };
}

function buildDataHubComparisonPlayers(matchupColumns) {
  const combinedWeeklyStats = getDataHubCombinedWeeklyStats();
  return getDataHubStatsRowsForSeason()
    .map((row) => buildDataHubComparisonPlayer(row, combinedWeeklyStats, matchupColumns))
    .filter(Boolean)
    .sort((left, right) => {
      const leftFpts = Number.isFinite(left.fpts) ? left.fpts : -Infinity;
      const rightFpts = Number.isFinite(right.fpts) ? right.fpts : -Infinity;
      if (leftFpts !== rightFpts) return rightFpts - leftFpts;
      return left.name.localeCompare(right.name);
    });
}

function buildDataHubComparisonPlayer(row, combinedWeeklyStats, matchupColumns) {
  const meta = row?.__meta || {};
  const playerId = String(meta.playerId || row?.SLPR_ID || "").trim();
  const pos = String(meta.pos || row?.POS || "").trim().toUpperCase();
  const weeklyByPlayer = state.comparisonData?.weeklyByPlayer?.[playerId] || null;
  const hasGameLogWeeks = Object.values(combinedWeeklyStats || {}).some((playersForWeek) => Boolean(playersForWeek?.[playerId]));
  if (!playerId || !pos || pos === "RDP" || (!weeklyByPlayer && !hasGameLogWeeks)) {
    return null;
  }

  const name = String(meta.displayName || meta.name || row.PLAYER || row.NM || "").trim();
  const fullName = String(meta.fullName || name).trim();
  const team = String(meta.team || row.TM || "FA").trim().toUpperCase() || "FA";
  const seasonStats = buildDataHubComparisonSeasonStats(playerId, row);
  const sourceSeasonRanks = buildDataHubComparisonSeasonRanks(playerId);
  // Stat Matchups uses the table's season values and qualified positional
  // ranks. Use its category's formatter regardless of the originating view.
  const category = DATAHUB_COMPARISON_STATS_CATEGORIES[pos] || "overview";
  const tableRanks = state.statsPositionalRanksBySeason?.[state.statsSeason]?.get(row);
  const seasonMatchupStats = Object.create(null);
  for (const column of matchupColumns) {
    const sourceValue = toComparableNumber(row[column]);
    if (!Number.isFinite(sourceValue)) continue;
    // Archived IMP/OPP uses a fraction in the CSV. Keep the comparison
    // display in percentage points while preserving the table's rank.
    const impactRate = column === "IMP/OPP" ? seasonStats.imp_per_opp : null;
    seasonMatchupStats[column] = {
      value: impactRate ?? sourceValue,
      rank: tableRanks?.[column] ?? null,
      display: impactRate == null ? formatDisplayValue(column, row[column], category) : formatDataHubPercentage(impactRate),
    };
  }

  return {
    id: playerId,
    name,
    fullName,
    pos,
    team,
    teamLogoSrc: getDataHubComparisonTeamLogoSrc(team),
    age: Number.isFinite(meta.age) ? meta.age : toComparableNumber(row.AGE),
    rank: Number.isFinite(meta.rank) ? meta.rank : toComparableNumber(row.RK),
    // Compare picker sorting uses the current 1QB/SFLX lookup directly; row
    // metadata can predate background enrichment. Preserve zero and missing.
    ktc: toComparableNumber(getActiveKtcLookup()?.[playerId]?.ktc),
    fpts: Number.isFinite(seasonStats.fpts) ? seasonStats.fpts : meta.fpts,
    ppg: Number.isFinite(seasonStats.ppg) ? seasonStats.ppg : meta.ppg,
    hasGameLogsSupport: true,
    searchText: [name, fullName, pos, team].filter(Boolean).join(" ").toLowerCase(),
    seasonStats,
    seasonMatchupStats,
    sourceSeasonRanks,
    weeklySeries: buildDataHubComparisonWeeklySeries(playerId, combinedWeeklyStats),
  };
}

function buildDataHubComparisonSeasonStats(playerId, row) {
  const sourceStats = state.comparisonData?.seasonStats?.[playerId] || state.playerSeasonStats?.[playerId] || {};
  const meta = row?.__meta || {};
  const stats = {};

  Object.entries(sourceStats).forEach(([key, value]) => {
    // Compare normalizes IMP/OPP from season counts below because the
    // published rate uses different units across the season exports.
    if (key !== "imp_per_opp" && Number.isFinite(value)) {
      stats[key] = value;
    }
  });

  setDataHubComparisonStat(stats, "fpts", sourceStats.fpts_ppr, sourceStats.fpt_ppr, sourceStats.fpts, meta.fpts, row.FPTS, row.FPT_PPR);
  setDataHubComparisonStat(stats, "ppg", sourceStats.ppg, meta.ppg, row.PPG);
  setDataHubComparisonStat(stats, "games_played", sourceStats.games_played, meta.gmPlayed, row.G, row.GM);
  DATAHUB_COMPARISON_SEASON_VALUE_KEYS.forEach((key) => {
    if (stats[key] === undefined) {
      setDataHubComparisonStat(stats, key, sourceStats[key], row[getDataHubComparisonRowAlias(key)]);
    }
  });
  if (stats.yds_total === undefined) {
    const totalYards = (Number(stats.pass_yd) || 0) + (Number(stats.rush_yd) || 0) + (Number(stats.rec_yd) || 0);
    if (totalYards) stats.yds_total = totalYards;
  }

  // Comparison season-stat recovery:
  // retain CSV values as authoritative, then derive only absent rate/per-game
  // fields from the same season row so every position radar has a complete
  // position bundle even when an export omits a convenience column.
  setDataHubComparisonRatio(stats, "ppg", "fpts", "games_played");
  setDataHubComparisonRatio(stats, "pa_ypg", "pass_yd", "games_played");
  setDataHubComparisonRatio(stats, "ru_ypg", "rush_yd", "games_played");
  setDataHubComparisonRatio(stats, "rec_ypg", "rec_yd", "games_played");
  setDataHubComparisonRatio(stats, "cmp_pct", "pass_cmp", "pass_att", 100);
  setDataHubComparisonRatio(stats, "ypc", "rush_yd", "rush_att");
  setDataHubComparisonRatio(stats, "yco_per_att", "rush_yac", "rush_att");
  setDataHubComparisonRatio(stats, "mtf_per_att", "mtf", "rush_att");
  setDataHubComparisonRatio(stats, "yprr", "rec_yd", "rr");
  setDataHubComparisonRatio(stats, "first_down_rec_rate", "rec_fd", "rr");
  setDataHubComparisonRatio(stats, "imp_per_g", "imp", "games_played");
  // Include the count-derived percentage before ranking so mixed-position
  // efficiency bars compare the same rate the row displays.
  setDataHubComparisonRatio(stats, "imp_per_opp", "imp", "opp", 100);
  return stats;
}

function buildDataHubComparisonSeasonRanks(playerId) {
  const sourceRanks = state.comparisonData?.seasonRanks?.[playerId] || state.playerSeasonRanks?.[playerId] || {};
  const ranks = {};
  Object.entries(sourceRanks).forEach(([key, value]) => {
    if (Number.isFinite(value)) {
      ranks[key] = value;
    }
  });
  setDataHubComparisonStat(ranks, "fpts", sourceRanks.fpt_ppr, sourceRanks.fpts, sourceRanks.fpts_ppr);
  DATAHUB_COMPARISON_SEASON_VALUE_KEYS.forEach((key) => {
    if (ranks[key] === undefined) {
      setDataHubComparisonStat(ranks, key, sourceRanks[key]);
    }
  });
  return ranks;
}

function getDataHubComparisonRowAlias(statKey) {
  const aliases = {
    pass_att: "paATT",
    pass_cmp: "CMP",
    cmp_pct: "CMP%",
    pass_yd: "paYDS",
    pass_td: "paTD",
    pass_fd: "pa1D",
    pass_int: "INT",
    pass_sack: "SAC",
    pass_rtg: "paRTG",
    pa_ypg: "paYPG",
    epa_per_db: "EPA/DB",
    cpoe: "CPOE",
    ttt: "TTT",
    prs_pct: "PRS%",
    rush_att: "CAR",
    rush_yd: "ruYDS",
    ru_ypg: "ruYPG",
    rush_td: "ruTD",
    rush_fd: "ru1D",
    rush_yac: "YCO",
    yco_per_att: "YCO/A",
    mtf_per_att: "MTF/A",
    rec_tgt: "TGT",
    rec_yd: "recYDS",
    rec_td: "recTD",
    rec_fd: "rec1D",
    rec_yar: "YAC",
    rec_ypg: "recYPG",
    rec_yms: "recYS%",
    team_pass_pct: "TmPa%",
    ts_per_rr: "TS%",
    first_down_rec_rate: "1DRR",
    games_played: "G",
    fpts: "FPTS",
    ppg: "PPG",
    yds_total: "YDS(t)",
    // Compare's mixed-position efficiency chart uses season opportunity counts.
    imp: "IMP",
    opp: "OPP",
    imp_per_g: "IMP/G",
    csty_pct: "CSTY%",
    ceiling: "CL",
  };
  return aliases[statKey] || statKey;
}

function buildDataHubComparisonWeeklySeries(playerId, combinedWeeklyStats = getDataHubCombinedWeeklyStats()) {
  const weeklyByPlayer = state.comparisonData?.weeklyByPlayer?.[playerId] || {};
  const weeklyRanks = state.comparisonData?.weeklyRanks || {};
  return Array.from({ length: DATAHUB_MAX_WEEKS }, (_, index) => {
    const week = index + 1;
    const sourceEntry = weeklyByPlayer[week] || null;
    const gameLogStats = combinedWeeklyStats?.[week]?.[playerId] || null;
    const rawStats = {
      ...(sourceEntry?.stats || {}),
      ...(gameLogStats || {}),
    };
    const opponent = String(gameLogStats?.opponent || sourceEntry?.opponent || "").trim();
    const skipLabel = getDataHubComparisonWeeklySkipLabel({ ...rawStats, opponent }, sourceEntry);
    const stats = buildDataHubComparisonWeeklyValues(rawStats);
    const isSkipped = Boolean(skipLabel);
    const isPlayed = Boolean(!isSkipped && Object.keys(stats).length);
    return {
      week,
      opponent,
      played: isPlayed,
      skipped: isSkipped,
      isPlayed,
      isSkipped,
      skipLabel,
      skipReason: skipLabel,
      stats,
      rawStats,
      ranks: weeklyRanks?.[week]?.[playerId] || {},
    };
  });
}

function resizeDataHubHeroCharts() {
  state.heroChartWidgets.desktop?.resize?.();
  if (state.isChartModalOpen) {
    state.heroChartWidgets.mobile?.resize?.();
  }
}

// Limit the new QB/RB/W/T table schemas/formatting/icons to the 2026 Stats selection.
// Season switching automatically restores the original 2025 configuration.
function is2026PassingStatsView() {
  return state.activePageView === "stats" && state.activeCategory === "passing" && state.statsSeason === "2026";
}

function is2026RushingStatsView() {
  return state.activePageView === "stats" && state.activeCategory === "rushing" && state.statsSeason === "2026";
}

function is2026ReceivingStatsView() {
  return state.activePageView === "stats" && state.activeCategory === "receiving" && state.statsSeason === "2026";
}

function getActiveColumnSet() {
  const viewSets = PAGE_VIEW_COLUMN_SETS[state.activePageView] || PAGE_VIEW_COLUMN_SETS.stats;
  const columns = is2026ReceivingStatsView() ? STATS_RECEIVING_COLUMNS_2026
    : is2026RushingStatsView() ? STATS_RUSHING_COLUMNS_2026
    : is2026PassingStatsView() ? STATS_PASSING_COLUMNS_2026
    : viewSets[state.activeCategory]
    || viewSets[getDefaultCategory(state.activePageView)]
    || PAGE_VIEW_COLUMN_SETS.stats.overview;
  return isDataHubWeeklyStatsView() ? getDataHubWeeklyColumns(columns) : getVisibleTradeMarketColumns(columns);
}

function getDataHubStatsSeasonColumnGroups(category, season) {
  if (season === "2026") {
    if (category === "receiving") return STATS_RECEIVING_COLUMN_GROUPS_2026;
    if (category === "rushing") return STATS_RUSHING_COLUMN_GROUPS_2026;
    if (category === "passing") return STATS_PASSING_COLUMN_GROUPS_2026;
  }
  return BASE_COLUMN_GROUPS[category] || BASE_COLUMN_GROUPS.overview;
}

function getActiveColumnGroups() {
  const viewGroups = PAGE_VIEW_COLUMN_GROUPS[state.activePageView] || PAGE_VIEW_COLUMN_GROUPS.stats;
  const groups = state.activePageView === "stats"
    ? getDataHubStatsSeasonColumnGroups(state.activeCategory, state.statsSeason)
    : viewGroups[state.activeCategory] || viewGroups[getDefaultCategory(state.activePageView)] || BASE_COLUMN_GROUPS.overview;
  return isDataHubWeeklyStatsView() ? getDataHubWeeklyColumnGroups(groups) : getVisibleTradeMarketColumnGroups(groups);
}

// FOCUS derives its options before applying its own visibility mask, so hidden
// groups stay available to restore. Match only the exact General/Info headers:
// "GENERAL PROD. & EFF." remains a normal toggleable statistical group.
function getFocusColumnGroups() {
  return getActiveColumnGroups().filter((group) =>
    group.columns.length && !["GENERAL", "INFO"].includes(String(group.label).toUpperCase()),
  );
}

function getFocusViewKey() {
  return [state.activePageView, state.activeCategory, state.activePageView === "stats" ? state.statsSeason : ""].join("|");
}

function getFocusHiddenGroups() {
  const key = getFocusViewKey();
  if (!state.focusHiddenGroupsByView.has(key)) state.focusHiddenGroupsByView.set(key, new Set());
  return state.focusHiddenGroupsByView.get(key);
}

function toggleAllFocusGroups() {
  // FOCUS bulk action applies only to the current view's toggleable groups.
  // All on means hide all; any off means restore all. General/Info never enter
  // this list, and hidden groups from other views/market filters stay intact.
  const groups = getFocusColumnGroups();
  const hiddenGroups = getFocusHiddenGroups();
  const allOn = groups.every((group) => !hiddenGroups.has(group.label));
  groups.forEach((group) => {
    if (allOn) hiddenGroups.add(group.label);
    else hiddenGroups.delete(group.label);
  });
}

function getFocusedColumnSet() {
  const hiddenGroups = getFocusHiddenGroups();
  const hiddenColumns = new Set(getFocusColumnGroups()
    .filter((group) => hiddenGroups.has(group.label))
    .flatMap((group) => group.columns));
  return getActiveColumnSet().filter((columnName) => !hiddenColumns.has(columnName));
}

function getFocusedColumnGroups() {
  const visibleColumns = new Set(getFocusedColumnSet());
  return getActiveColumnGroups()
    .map((group) => ({ ...group, columns: group.columns.filter((column) => visibleColumns.has(column)) }))
    .filter((group) => group.columns.length);
}

function shouldFilterTradeMarketColumns(pageView = state.activePageView) {
  return pageView === "adp-values";
}

function isTradeMarketColumnVisible(columnName) {
  if (!shouldFilterTradeMarketColumns()) {
    return true;
  }

  if (KTC_COLUMNS.has(columnName)) {
    return Boolean(state.tradeMarketColumnFilters.ktc);
  }

  if (ADP_COLUMNS.has(columnName)) {
    return Boolean(state.tradeMarketColumnFilters.adp);
  }

  if (DIFF_COLUMNS.has(columnName)) {
    return Boolean(state.tradeMarketColumnFilters.ktc && state.tradeMarketColumnFilters.adp);
  }

  return true;
}

function getVisibleTradeMarketColumns(columns) {
  if (!shouldFilterTradeMarketColumns()) {
    return columns;
  }

  return columns.filter((columnName) => isTradeMarketColumnVisible(columnName));
}

function getVisibleTradeMarketColumnGroups(groups) {
  if (!shouldFilterTradeMarketColumns()) {
    return groups;
  }

  // Trade Values market column groups:
  // mirror the active column visibility inside the group headers so colspan,
  // group separators, icon colors, and body cells all remain aligned.
  return groups
    .map((group) => ({
      ...group,
      columns: group.columns.filter((columnName) => isTradeMarketColumnVisible(columnName)),
    }))
    .filter((group) => group.columns.length > 0);
}

function getTradeMarketColumnStateKey() {
  if (!shouldFilterTradeMarketColumns()) {
    return "market:all";
  }

  return `market:ktc-${state.tradeMarketColumnFilters.ktc ? "on" : "off"}:adp-${state.tradeMarketColumnFilters.adp ? "on" : "off"}`;
}

function getActiveFrozenColumnGroups() {
  const frozenGroups = FROZEN_GROUPS[state.activePageView] || FROZEN_GROUPS.stats;
  if (Array.isArray(frozenGroups)) {
    return frozenGroups;
  }

  return frozenGroups[state.activeCategory]
    || frozenGroups[getDefaultCategory(state.activePageView)]
    || FROZEN_GROUPS.stats;
}

// Stats header icon overrides:
// a handful of column names appear in multiple category tables with different
// requested icons, so resolve the active icon from the current stats category
// before falling back to the shared column icon registry.
function getActiveColumnIconMarkup(columnName, statsCategory = state.activePageView === "stats" ? state.activeCategory : null, season = state.statsSeason) {
  if (season === "2026" && statsCategory === "receiving" && STATS_RECEIVING_COLUMN_ICON_OVERRIDES_2026[columnName]) {
    return STATS_RECEIVING_COLUMN_ICON_OVERRIDES_2026[columnName];
  }
  if (statsCategory !== null) {
    // The touchdown-share column keeps its Overview glyph in all four Stats
    // categories; the existing Material fill hook supplies each group's color.
    if (columnName === "TDS%") return STATS_COLUMN_ICON_OVERRIDES.overview["TDS%"];
    const categoryOverrides = STATS_COLUMN_ICON_OVERRIDES[statsCategory];
    if (categoryOverrides?.[columnName]) {
      return categoryOverrides[columnName];
    }
  }

  // Rookie header icon swaps:
  // the rookie tab owns custom RK and selected header glyphs so both subviews can
  // share the requested Tabler icons without changing non-rookie table headers.
  if (statsCategory === null && isDataHubRookiesView()) {
    if (columnName === RK_COLUMN) {
      return ROOKIE_RK_HEADER_ICON_MARKUP;
    }

    if (columnName === "RD & PK#") {
      return ROOKIE_RD_PK_HEADER_ICON_MARKUP;
    }

    if (columnName === "OVR_PK") {
      return ROOKIE_PK_NUMBER_HEADER_ICON_MARKUP;
    }

    if (columnName === "HT") {
      return ROOKIE_HT_HEADER_ICON_MARKUP;
    }

    if (columnName === "WT") {
      return ROOKIE_WT_HEADER_ICON_MARKUP;
    }

    if (columnName === "pIMP") {
      // Rookies pIMP header icon:
      // the rookie passing-impact column uses the same impact glyph as the
      // Stats IMP column without changing non-rookie pIMP tables.
      return COLUMN_ICONS.IMP;
    }

  }

  return COLUMN_ICONS[columnName];
}

function getViewFilterConfig(pageView = state.activePageView) {
  return VIEW_FILTER_CONFIGS[pageView] || VIEW_FILTER_CONFIGS.stats;
}

function getDefaultCategory(pageView = state.activePageView) {
  return getViewFilterConfig(pageView).defaultCategory;
}

function getStoredCategoryForView(pageView = state.activePageView) {
  const viewConfig = getViewFilterConfig(pageView);
  const storedCategory = state.activeCategoryByView?.[pageView];
  const categoryExists = viewConfig.categories.some(({ key }) => key === storedCategory);
  return categoryExists ? storedCategory : viewConfig.defaultCategory;
}

function getActiveViewLabelText() {
  const viewConfig = getViewFilterConfig();
  // DataHub Stats-family position meta: use the active position alone on
  // mobile, including the current WR/TE subfilter, to fit the rank toggle.
  if (state.isCompactViewport && isDataHubStatsFamilyView()) {
    if (state.activeCategory === "overview") return "ALL";
    if (state.activeCategory === "passing") return "QB";
    if (state.activeCategory === "rushing") return "RB";
    if (state.activeCategory === "receiving") {
      if (!state.receivingFilters.WR) return "TE";
      if (!state.receivingFilters.TE) return "WR";
      return "WR/TE";
    }
  }
  return viewConfig.activeViewLabels[state.activeCategory]
    || viewConfig.activeViewLabels[viewConfig.defaultCategory]
    || "";
}

function syncStatsPositionalRankMeta() {
  if (posRanksMeta) posRanksMeta.hidden = state.activePageView !== "stats";
  posRanksToggle?.setAttribute("aria-pressed", String(state.showStatsPositionalRanks));
}

function getActiveDefaultSort(pageView = state.activePageView) {
  const configuredDefault = createDefaultSort(pageView);
  const activeColumns = getActiveColumnSet();
  if (activeColumns.includes(configuredDefault.column) && isSortableColumn(configuredDefault.column)) {
    return configuredDefault;
  }

  const fallbackColumns = pageView === "adp-values"
    ? ["SFLX ADP", "1QB ADP", "KTC SFLX", "KTC 1QB", "PPG", "FPTS", "RK", "PLAYER"]
    : activeColumns;
  const fallbackColumn = fallbackColumns.find((columnName) =>
    activeColumns.includes(columnName) && isSortableColumn(columnName),
  );

  return fallbackColumn
    ? { column: fallbackColumn, direction: getInitialSortDirection(fallbackColumn) }
    : configuredDefault;
}

function ensureValidActiveSort() {
  const activeColumns = getActiveColumnSet();
  if (activeColumns.includes(state.sort.column) && isSortableColumn(state.sort.column)) {
    return;
  }

  state.sort = getActiveDefaultSort(state.activePageView);
}

function syncSearchInputs(sourceInput = null) {
  playerSearchInputs.forEach((input) => {
    if (input === sourceInput) {
      return;
    }
    if (input.value !== state.searchText) {
      input.value = state.searchText;
    }
  });
  syncSearchClearButtons();
}

function syncSearchClearButtons() {
  const hasSearchText = state.searchText.length > 0;
  playerSearchClearButtons.forEach((button) => {
    button.hidden = !hasSearchText;
    button.disabled = !hasSearchText;
    button.setAttribute("aria-hidden", hasSearchText ? "false" : "true");
  });
}

function clearDataHubPlayerSearch(sourceInput = null) {
  if (!state.searchText && !sourceInput?.value) {
    return false;
  }

  // DataHub player search clear:
  // reset the shared search state once, then let the existing sync/refresh
  // pipeline update both desktop and mobile inputs plus the rendered table.
  state.searchText = "";
  syncSearchInputs();
  refreshGrid();
  focusDataHubSearchInput(sourceInput);
  return true;
}

function focusDataHubSearchInput(input) {
  if (!(input instanceof HTMLInputElement)) {
    return;
  }

  requestAnimationFrame(() => {
    try {
      input.focus({ preventScroll: true });
    } catch (error) {
      input.focus();
    }
  });
}

function getResolvedSortState() {
  ensureValidActiveSort();
  return {
    column: state.sort.column,
    direction: state.sort.direction,
  };
}

function updateSortMetaPill() {
  if (!sortMetaPill) {
    return;
  }

  const { column } = getResolvedSortState();
  const label = document.createElement("span");
  label.id = "sort-meta-pill-label";
  label.className = "meta-pill__label";
  label.textContent = getColumnLabel(column);

  const iconWrap = document.createElement("span");
  iconWrap.className = "meta-pill__icon";

  // Sort meta pill icon:
  // mirror the same active sort icon used by the matching table header so the
  // shell summary always reflects the exact current sort mode and direction.
  const sortIcon = createSortIndicatorIcon(column);
  if (sortIcon) {
    sortIcon.classList.add("meta-pill__sort-icon");
    iconWrap.append(sortIcon);
  }

  const chevron = createSortMetaChevronIcon();

  sortMetaPill.setAttribute("aria-label", `Sort table by ${getColumnLabel(column)}`);
  sortMetaPill.replaceChildren(label, iconWrap, chevron);
  renderSortMetaMenu();
}

function createSortMetaChevronIcon() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.classList.add("meta-pill__chevron");

  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "m6 9 6 6 6-6");
  svg.append(path);
  return svg;
}

function getActiveSortableColumns() {
  return getActiveColumnSet().filter((columnName) => isSortableColumn(columnName));
}

function renderSortMetaMenu() {
  if (!sortMetaMenu) {
    return;
  }

  // Keep popup position and keyboard focus when a live FOCUS toggle redraws
  // these controls. View changes start at the top with the new view's groups.
  const viewKey = getFocusViewKey();
  const sameView = sortMetaMenu.dataset.viewKey === viewKey;
  const savedScroll = sameView ? (sortMetaMenu.querySelector(".sort-meta-menu__scroll")?.scrollTop || 0) : 0;
  const focusedButton = sortMetaMenu.contains(document.activeElement) ? document.activeElement : null;
  const focusedGroup = focusedButton?.dataset.focusGroup;
  const focusedToggleAll = focusedButton?.hasAttribute("data-focus-toggle-all");
  // Headers sit outside the shared scroll surface so both stay frozen even
  // when FOCUS reaches its sticky stop and the sort options keep scrolling.
  const headers = document.createElement("div");
  headers.className = "sort-meta-menu__headers";
  headers.append(createSortMetaSectionHeading("FOCUS"), createSortMetaSectionHeading("SORTED BY"));
  const scroller = document.createElement("div");
  scroller.className = "sort-meta-menu__scroll";
  const focusColumn = document.createElement("section");
  focusColumn.className = "sort-meta-menu__focus";
  focusColumn.setAttribute("aria-label", "Focus column groups");
  const toggleAll = document.createElement("button");
  toggleAll.type = "button";
  toggleAll.className = "focus-meta-toggle-all";
  toggleAll.dataset.focusToggleAll = "true";
  toggleAll.textContent = "Toggle All";
  focusColumn.append(toggleAll);
  getFocusColumnGroups().forEach((group) => focusColumn.append(createFocusMetaOption(group)));

  const sortColumn = document.createElement("section");
  sortColumn.className = "sort-meta-menu__sort";
  const sortList = document.createElement("div");
  sortList.setAttribute("role", "listbox");
  sortList.setAttribute("aria-label", "Sort table by");
  sortList.append(createSortMetaDefaultMenuOption());
  // The top row already represents this view's default stat (FPTS in Stats).
  // Omit its duplicate and PLAYER from this menu only; table-header sorting
  // and the remaining stat options retain their existing behavior.
  const defaultSort = getActiveDefaultSort(state.activePageView);
  getActiveSortableColumns()
    .filter((columnName) => columnName !== defaultSort.column && columnName !== "PLAYER")
    .forEach((columnName) => sortList.append(createSortMetaMenuOption(columnName)));
  sortColumn.append(sortList);
  scroller.append(focusColumn, sortColumn);
  sortMetaMenu.replaceChildren(headers, scroller);
  sortMetaMenu.dataset.viewKey = viewKey;
  scroller.scrollTop = savedScroll;
  syncFocusMetaOptions();
  if (sameView && (focusedGroup || focusedToggleAll)) {
    const replacement = Array.from(focusColumn.querySelectorAll("button")).find((button) =>
      focusedToggleAll ? button.hasAttribute("data-focus-toggle-all") : button.dataset.focusGroup === focusedGroup,
    );
    replacement?.focus({ preventScroll: true });
  }
  scheduleSortMetaLayout();
}

function createSortMetaSectionHeading(text) {
  const heading = document.createElement("h3");
  heading.className = "sort-meta-menu__heading";
  heading.textContent = text;
  return heading;
}

function createFocusMetaOption(group) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "focus-meta-option";
  button.dataset.focusGroup = group.label;
  button.setAttribute("role", "switch");
  button.setAttribute("aria-checked", String(!getFocusHiddenGroups().has(group.label)));
  button.setAttribute("aria-label", `${group.label} columns`);
  const label = document.createElement("span");
  label.className = "focus-meta-option__label";
  label.textContent = group.label;
  // Reuse the actual group-header renderer, including filled Material glyphs,
  // viewBox and group colors, instead of introducing a second icon registry.
  const icon = buildGroupHeaderRow([], [group]).querySelector("svg");
  if (icon) button.append(icon);
  const toggle = document.createElement("span");
  toggle.className = "focus-meta-option__toggle";
  toggle.setAttribute("aria-hidden", "true");
  toggle.textContent = "✔︎";
  button.append(label, toggle);
  return button;
}

function syncFocusMetaOptions() {
  // Keep existing popup nodes during toggles: replacing a sticky column can
  // make native scroll anchoring reset the menu even after restoring scrollTop.
  // Updating switch states in place also retains touch and keyboard focus.
  const hiddenGroups = getFocusHiddenGroups();
  sortMetaMenu?.querySelectorAll("[data-focus-group]").forEach((button) => {
    button.setAttribute("aria-checked", String(!hiddenGroups.has(button.dataset.focusGroup)));
  });
  const allOn = getFocusColumnGroups().every((group) => !hiddenGroups.has(group.label));
  sortMetaMenu?.querySelector("[data-focus-toggle-all]")?.setAttribute("aria-label",
    allOn ? "Toggle All: hide all statistical column groups" : "Toggle All: show all statistical column groups");
}

function createSortMetaColumnIcon(columnName) {
  const colors = buildColumnIconColorMap([...getActiveFrozenColumnGroups(), ...getActiveColumnGroups()]);
  // The header renderer owns category-specific glyphs and filled-icon hooks.
  // Reuse its SVG so menu icons remain identical even for shared stat aliases.
  const icon = createHeaderCell({ name: columnName, width: 0 }, colors.get(columnName)).querySelector("svg.stats-table__head-icon");
  if (icon) icon.classList.add("sort-meta-option__column-icon");
  return icon;
}

function scheduleSortMetaLayout() {
  if (sortMetaLayoutFrame) return;
  sortMetaLayoutFrame = requestAnimationFrame(() => {
    sortMetaLayoutFrame = 0;
    if (!isSortMetaDropdownOpen()) return;
    const focusColumn = sortMetaMenu.querySelector(".sort-meta-menu__focus");
    const scroller = sortMetaMenu.querySelector(".sort-meta-menu__scroll");
    if (focusColumn && scroller) {
      const availableHeight = scroller.clientHeight;
      // One native scroller moves both columns. A negative sticky offset lets
      // long FOCUS lists scroll until their last toggle reaches the bottom;
      // then only the taller sort list continues, with no spacer or jump.
      sortMetaMenu.style.setProperty("--focus-sticky-top", `${Math.min(0, availableHeight - focusColumn.offsetHeight)}px`);
    }
    // Anchor at the pills' midpoint; clamp only if a narrow viewport would
    // clip the menu. Its original desktop/mobile widths remain unchanged.
    const pills = [focusMetaPill, sortMetaPill].map((pill) => pill.getBoundingClientRect());
    const midpoint = (pills[0].left + pills[0].width / 2 + pills[1].left + pills[1].width / 2) / 2;
    const width = sortMetaMenu.getBoundingClientRect().width;
    const left = Math.max(9, Math.min(midpoint - width / 2, document.documentElement.clientWidth - width - 9));
    sortMetaMenu.style.left = `${left - sortMetaControl.getBoundingClientRect().left}px`;
  });
}

function createSortMetaDefaultMenuOption() {
  const defaultSort = getActiveDefaultSort(state.activePageView);
  const isActive = isDefaultSortActive();
  const defaultLabel = getColumnLabel(defaultSort.column);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "sort-meta-option sort-meta-option--default";
  button.dataset.sortColumn = defaultSort.column;
  button.dataset.columnName = defaultSort.column;
  button.dataset.sortDefault = "true";
  button.setAttribute("role", "option");
  button.setAttribute("aria-selected", String(isActive));
  button.classList.toggle("is-active", isActive);
  button.setAttribute(
    "aria-label",
    `Default sort: ${defaultLabel}, ${defaultSort.direction === "asc" ? "ascending" : "descending"}`,
  );

  const label = document.createElement("span");
  label.className = "sort-meta-option__label";
  label.textContent = defaultLabel;

  const stateWrap = document.createElement("span");
  stateWrap.className = "sort-meta-option__state";

  // Sort dropdown default option:
  // targets the first menu row only and always resets the table to the active
  // view's baseline column/direction. Its visible label is only the stat name.
  if (isActive) {
    const sortIcon = createSortIndicatorIcon(defaultSort.column);
    if (sortIcon) {
      sortIcon.classList.add("sort-meta-option__icon");
      stateWrap.append(sortIcon);
    }
  }

  const directionText = document.createElement("span");
  directionText.className = "sort-meta-option__direction";
  directionText.textContent = defaultSort.direction.toUpperCase();
  stateWrap.append(directionText);

  const columnIcon = createSortMetaColumnIcon(defaultSort.column);
  if (columnIcon) button.append(columnIcon);
  button.append(label, stateWrap);
  return button;
}

function createSortMetaMenuOption(columnName) {
  const { column, direction } = getResolvedSortState();
  const isActive = columnName === column && !isDefaultSortActive();
  const columnLabel = getColumnLabel(columnName);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "sort-meta-option";
  button.dataset.sortColumn = columnName;
  button.dataset.columnName = columnName;
  button.setAttribute("role", "option");
  button.setAttribute("aria-selected", String(isActive));
  button.classList.toggle("is-active", isActive);
  button.setAttribute(
    "aria-label",
    isActive
      ? `${columnLabel}, sorted ${direction === "asc" ? "ascending" : "descending"}`
      : `Sort by ${columnLabel}`,
  );

  const label = document.createElement("span");
  label.className = "sort-meta-option__label";
  label.textContent = columnLabel;

  const stateWrap = document.createElement("span");
  stateWrap.className = "sort-meta-option__state";

  // Sort dropdown option state:
  // targets the active menu row only and reuses the same icon logic as the
  // header/pill indicators so the direction shown in all three places matches.
  if (isActive) {
    const sortIcon = createSortIndicatorIcon(columnName);
    if (sortIcon) {
      sortIcon.classList.add("sort-meta-option__icon");
      stateWrap.append(sortIcon);
    }

    const directionText = document.createElement("span");
    directionText.className = "sort-meta-option__direction";
    directionText.textContent = direction.toUpperCase();
    stateWrap.append(directionText);
  }

  const columnIcon = createSortMetaColumnIcon(columnName);
  if (columnIcon) button.append(columnIcon);
  button.append(label, stateWrap);
  return button;
}

function isSortMetaDropdownOpen() {
  return Boolean(sortMetaMenu && sortMetaMenu.hidden === false);
}

function isDefaultSortActive() {
  const defaultSort = getActiveDefaultSort(state.activePageView);
  return state.sort.column === defaultSort.column
    && state.sort.direction === defaultSort.direction;
}

function applyDefaultSortState() {
  // DataHub sort default reset:
  // used by the menu's first row so the top option always returns the
  // current table view to its configured baseline sort.
  state.sort = getActiveDefaultSort(state.activePageView);
  applySortedRows();
}

function openSortMetaDropdown({ focusSelected = false } = {}) {
  if (!sortMetaPill || !sortMetaMenu) {
    return;
  }

  closeAllDataHubStatsSeasonMenus();
  renderSortMetaMenu();
  sortMetaMenu.hidden = false;
  [focusMetaPill, sortMetaPill].forEach((pill) => pill?.setAttribute("aria-expanded", "true"));
  sortMetaControl?.classList.add("is-open");
  scheduleSortMetaLayout();

  if (focusSelected) {
    requestAnimationFrame(() => {
      const selectedOption = sortMetaMenu.querySelector('[aria-selected="true"]');
      const firstOption = sortMetaMenu.querySelector("[data-sort-column]");
      const focusOption = sortMetaMenu.querySelector("[data-focus-group]");
      (activeSortMetaTrigger === focusMetaPill ? focusOption : (selectedOption || firstOption))?.focus?.();
    });
  }
}

function closeSortMetaDropdown({ restoreFocus = false } = {}) {
  if (!sortMetaPill || !sortMetaMenu || sortMetaMenu.hidden) {
    return;
  }

  sortMetaMenu.hidden = true;
  [focusMetaPill, sortMetaPill].forEach((pill) => pill?.setAttribute("aria-expanded", "false"));
  sortMetaControl?.classList.remove("is-open");

  if (restoreFocus) {
    activeSortMetaTrigger?.focus?.();
  }
}

function toggleSortMetaDropdown() {
  if (isSortMetaDropdownOpen()) {
    closeSortMetaDropdown();
    return;
  }

  openSortMetaDropdown();
}

function handleSortMetaMenuKeydown(event) {
  if (!sortMetaMenu) {
    return;
  }

  const inFocusColumn = document.activeElement?.closest?.(".sort-meta-menu__focus");
  const options = Array.from(sortMetaMenu.querySelectorAll(inFocusColumn
    ? "[data-focus-toggle-all], [data-focus-group]" : "[data-sort-column]"));
  if (!options.length) {
    return;
  }

  const currentIndex = Math.max(0, options.indexOf(document.activeElement));

  if (event.key === "Escape") {
    event.preventDefault();
    closeSortMetaDropdown({ restoreFocus: true });
    return;
  }

  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const direction = event.key === "ArrowDown" ? 1 : -1;
    const nextIndex = (currentIndex + direction + options.length) % options.length;
    options[nextIndex].focus();
    return;
  }

  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    const target = event.key === "ArrowLeft"
      ? sortMetaMenu.querySelector("[data-focus-group]")
      : sortMetaMenu.querySelector('[aria-selected="true"], [data-sort-column]');
    target?.focus();
    return;
  }

  if (event.key === "Home" || event.key === "End") {
    event.preventDefault();
    const nextIndex = event.key === "Home" ? 0 : options.length - 1;
    options[nextIndex].focus();
  }
}

function createCategoryChipButton(category, isActive) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "category-chip";
  if (!category.meta) {
    button.classList.add("category-chip--single-line");
  }
  button.dataset.category = category.key;
  button.setAttribute("role", "tab");
  button.setAttribute("aria-selected", String(isActive));
  button.setAttribute("aria-label", category.ariaLabel || category.label);
  button.classList.toggle("is-active", isActive);

  const label = document.createElement("span");
  label.className = "category-chip__label";
  label.textContent = category.label;
  button.append(label);

  if (category.meta) {
    const meta = document.createElement("span");
    meta.className = "category-chip__meta";
    meta.textContent = category.meta;
    button.append(meta);
  }

  return button;
}

function createStatsReceivingCategoryControl(category) {
  const wrapper = document.createElement("div");
  const isExpanded = state.activeCategory === "receiving";
  wrapper.className = "datahub-receiving-filter-shell";
  wrapper.classList.toggle("is-expanded", isExpanded);

  const triggerButton = createCategoryChipButton(category, isExpanded);
  triggerButton.classList.add("datahub-receiving-filter-trigger");
  triggerButton.setAttribute("aria-pressed", String(isExpanded));

  const expandedGroup = document.createElement("div");
  expandedGroup.className = "datahub-receiving-filter-inline";
  expandedGroup.setAttribute("aria-hidden", String(!isExpanded));

  RECEIVING_SUBFILTER_KEYS.forEach((position) => {
    const isActive = Boolean(state.receivingFilters[position]);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "category-chip category-chip--single-line datahub-receiving-filter-chip";
    button.dataset.receivingFilter = position;
    button.setAttribute("aria-pressed", String(isActive));
    button.classList.toggle("is-active", isActive);
    button.textContent = position;
    expandedGroup.append(button);
  });

  wrapper.append(triggerButton, expandedGroup);
  return wrapper;
}

function renderCategoryButtons(viewConfig, categoryRow) {
  if (!categoryRow) {
    return;
  }

  const isTradeFamilyView = isDataHubTradeFamilyView();
  const isStatsFamilyView = isDataHubStatsFamilyView();
  categoryRow.dataset.view = state.activePageView;
  categoryRow.setAttribute(
    "aria-label",
    isTradeFamilyView ? "Trade values position filters" : "Stat categories",
  );

  const fragment = document.createDocumentFragment();
  viewConfig.categories.forEach((category) => {
    if (isStatsFamilyView && category.key === "receiving") {
      // Stats-family receiving category:
      // keep the WR / TE controls inside the original Receiving slot so the
      // interaction matches the dedicated Stats page instead of using a second row.
      fragment.append(createStatsReceivingCategoryControl(category));
      return;
    }

    fragment.append(createCategoryChipButton(category, category.key === state.activeCategory));
  });

  categoryRow.replaceChildren(fragment);
}

function renderReceivingSubfilters(viewConfig, receivingSubfilters) {
  if (!receivingSubfilters) {
    return;
  }

  void viewConfig;
  receivingSubfilters.replaceChildren();
}

// Stats qualifier controls:
// keep the new middle-row dropdowns/toggle mirrored between the desktop and
// mobile mounts while only exposing them in the real Stats table view.
function syncStatsQualifierControls(mount) {
  if (!mount.qualifierRow) {
    return;
  }

  const isStatsView = state.activePageView === "stats";
  mount.qualifierRow.hidden = !isStatsView;
  if (!isStatsView) {
    closeAllDataHubStatsSeasonMenus();
    if (mount.teamFilterMenu) {
      mount.teamFilterMenu.hidden = true;
    }
    if (mount.qualifierStatMenu) {
      mount.qualifierStatMenu.hidden = true;
    }
    if (mount.qualifierThresholdMenu) {
      mount.qualifierThresholdMenu.hidden = true;
    }
    if (mount.teamFilterShell) {
      mount.teamFilterShell.dataset.open = "false";
    }
    if (mount.qualifierStatShell) {
      mount.qualifierStatShell.dataset.open = "false";
    }
    if (mount.qualifierThresholdShell) {
      mount.qualifierThresholdShell.dataset.open = "false";
    }
    if (mount.teamFilterToggle) {
      mount.teamFilterToggle.setAttribute("aria-expanded", "false");
    }
    mount.qualifierStatToggle?.setAttribute("aria-expanded", "false");
    mount.qualifierThresholdToggle?.setAttribute("aria-expanded", "false");
    return;
  }

  if (!isAllowedStatsQualifierStat(state.activeCategory, state.statsFilters.qualifierStat)) {
    resetStatsQualifierDefaultsForCategory(state.activeCategory);
  }

  const qualifierConfig = getStatsQualifierConfig(state.activeCategory);
  const statOptions = Object.keys(qualifierConfig.stats).map((statKey) => ({
    value: statKey,
    label: statKey,
  }));
  const qualifiersActive = !state.statsFilters.showAll;
  syncQualifierSelectOptions(
    mount.qualifierStat,
    statOptions,
    state.statsFilters.qualifierStat,
  );
  syncQualifierDropdownControl(mount, {
    kind: "stat",
    options: statOptions,
    selectedValue: state.statsFilters.qualifierStat,
    inactivePlaceholder: "Set Stat",
    qualifiersActive,
  });

  const thresholdOptions = getStatsQualifierOptions();

  if (!thresholdOptions.some((option) => option.value === state.statsFilters.qualifierThreshold)) {
    state.statsFilters.qualifierThreshold = getDefaultThresholdForStat(
      state.activeCategory,
      state.statsFilters.qualifierStat,
    );
  }

  syncQualifierSelectOptions(
    mount.qualifierThreshold,
    thresholdOptions,
    state.statsFilters.qualifierThreshold,
  );
  syncQualifierDropdownControl(mount, {
    kind: "threshold",
    options: thresholdOptions,
    selectedValue: state.statsFilters.qualifierThreshold,
    inactivePlaceholder: "Set Min",
    qualifiersActive,
  });

  syncStatsSeasonMenu(mount);

  const teamOptions = getDataHubTeamOptions();
  syncSelectedStatsTeamsToOptions(teamOptions);
  syncTeamFilterControl(mount, teamOptions);

  if (mount.qualifierShowAll instanceof HTMLInputElement) {
    mount.qualifierShowAll.checked = state.statsFilters.showAll;
  }

  mount.qualifierRow.dataset.showAll = String(state.statsFilters.showAll);
  mount.qualifierRow.dataset.qualifierActive = String(qualifiersActive);
  mount.qualifierStat?.closest(".qualifier-field")?.classList.toggle("is-filtering", qualifiersActive);
  mount.qualifierThreshold?.closest(".qualifier-field")?.classList.toggle("is-filtering", qualifiersActive);
  mount.qualifierStat?.closest(".qualifier-field")?.classList.toggle("is-dimmed", !qualifiersActive);
  mount.qualifierThreshold?.closest(".qualifier-field")?.classList.toggle("is-dimmed", !qualifiersActive);
  mount.qualifierShowAll?.closest(".qualifier-toggle")?.classList.toggle("is-active", state.statsFilters.showAll);
  mount.qualifierShowAll?.closest(".qualifier-toggle")?.classList.toggle("is-dimmed", !state.statsFilters.showAll);
}

function syncQualifierSelectOptions(select, options, selectedValue) {
  if (!(select instanceof HTMLSelectElement)) {
    return;
  }

  const fragment = document.createDocumentFragment();
  options.forEach((optionConfig) => {
    const option = document.createElement("option");
    option.value = optionConfig.value;
    option.textContent = optionConfig.label;
    fragment.append(option);
  });

  select.replaceChildren(fragment);
  select.disabled = false;
  select.value = options.some((option) => option.value === selectedValue)
    ? selectedValue
    : (options[0]?.value || "");
}

// DataHub's compact period list is custom on every device. Keep its scroll and
// keyboard focus during background CSV/enrichment refreshes and mirror selection.
function syncStatsSeasonMenu(mount) {
  const menu = mount.statsSeasonMenu;
  const toggle = mount.statsSeasonSelect;
  if (!menu || !toggle || !mount.statsSeasonValue) return;
  const options = getDataHubStatsPeriodOptions(state.statsWeeklySource?.weeklyRows, state.statsRecordedWeeks);
  const value = getStatsPeriodValue();
  const selected = options.find((option) => option.value === value) || options[0];
  mount.statsSeasonValue.textContent = selected.label;
  toggle.title = selected.label;
  toggle.setAttribute("aria-label", `Stats period: ${selected.label}`);
  toggle.setAttribute("aria-expanded", String(!menu.hidden));
  const signature = `${options.map((option) => option.value).join("|")}|${value}`;
  if (menu.dataset.signature === signature) return;
  const focusedValue = menu.contains(document.activeElement) ? document.activeElement.dataset.statsPeriodOption : null;
  const scrollTop = menu.scrollTop;
  const fragment = document.createDocumentFragment();
  options.forEach((option) => {
    if (option.divider) {
      const divider = document.createElement("div");
      divider.className = "stats-season-menu__divider";
      divider.setAttribute("role", "presentation");
      fragment.append(divider);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = `stats-season-menu__option${option.week ? " stats-season-menu__option--week" : ""}`;
    button.dataset.statsPeriodOption = option.value;
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", String(option.value === value));
    button.tabIndex = option.value === (focusedValue || value) ? 0 : -1;
    const label = document.createElement("span");
    label.textContent = option.label;
    const check = document.createElement("span");
    check.className = "stats-season-menu__check";
    check.setAttribute("aria-hidden", "true");
    check.textContent = "✓";
    button.append(label, check);
    fragment.append(button);
  });
  menu.replaceChildren(fragment);
  menu.dataset.signature = signature;
  if (focusedValue) menu.querySelector(`[data-stats-period-option="${focusedValue}"]`)?.focus({ preventScroll: true });
  menu.scrollTop = scrollTop;
}

function toggleDataHubStatsSeasonMenu(mount, { forceOpen = false } = {}) {
  if (state.activePageView !== "stats" || !mount.statsSeasonMenu) return;
  const shouldOpen = forceOpen || mount.statsSeasonMenu.hidden;
  closeAllDataHubStatsSeasonMenus();
  closeAllDataHubQualifierMenus();
  closeAllDataHubTeamMenus();
  closeSortMetaDropdown();
  mount.statsSeasonMenu.hidden = !shouldOpen;
  mount.statsSeasonShell.dataset.open = String(shouldOpen);
  mount.statsSeasonSelect.setAttribute("aria-expanded", String(shouldOpen));
  if (shouldOpen) {
    const options = Array.from(mount.statsSeasonMenu.querySelectorAll("[data-stats-period-option]"));
    const selected = options.find((option) => option.getAttribute("aria-selected") === "true") || options[0];
    options.forEach((option) => { option.tabIndex = option === selected ? 0 : -1; });
    selected?.focus({ preventScroll: true });
    selected?.scrollIntoView({ block: "nearest" });
  }
}

function closeAllDataHubStatsSeasonMenus({ restoreFocus = false } = {}) {
  controlMounts.forEach((mount) => {
    if (!mount.statsSeasonMenu) return;
    const wasOpen = !mount.statsSeasonMenu.hidden;
    mount.statsSeasonMenu.hidden = true;
    mount.statsSeasonShell.dataset.open = "false";
    mount.statsSeasonSelect.setAttribute("aria-expanded", "false");
    if (restoreFocus && wasOpen) mount.statsSeasonSelect.focus({ preventScroll: true });
  });
}

function handleStatsSeasonMenuKeydown(event, mount) {
  if (event.key === "Escape") {
    event.preventDefault();
    closeAllDataHubStatsSeasonMenus({ restoreFocus: true });
    return;
  }
  // Let Tab move to the next control before hiding the focused list option.
  if (event.key === "Tab") {
    setTimeout(() => closeAllDataHubStatsSeasonMenus(), 0);
    return;
  }
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const options = Array.from(mount.statsSeasonMenu.querySelectorAll("[data-stats-period-option]"));
  const current = options.indexOf(document.activeElement);
  const index = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1
    : (current + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
  options.forEach((option, optionIndex) => { option.tabIndex = optionIndex === index ? 0 : -1; });
  options[index]?.focus({ preventScroll: true });
  options[index]?.scrollIntoView({ block: "nearest" });
}

function syncQualifierDropdownControl(mount, config) {
  const {
    kind,
    options,
    selectedValue,
    inactivePlaceholder,
    qualifiersActive,
  } = config;
  const menu = kind === "stat" ? mount.qualifierStatMenu : mount.qualifierThresholdMenu;
  const valueEl = kind === "stat" ? mount.qualifierStatValue : mount.qualifierThresholdValue;
  const toggle = kind === "stat" ? mount.qualifierStatToggle : mount.qualifierThresholdToggle;

  if (!menu || !valueEl || !toggle) {
    return;
  }

  const selectedOption = options.find((option) => option.value === selectedValue)
    || options[0]
    || { value: "", label: inactivePlaceholder };
  valueEl.textContent = qualifiersActive ? (selectedOption.triggerLabel || selectedOption.label) : inactivePlaceholder;
  // GM_P menu labels retain High/Middle/Low even when all values equal one;
  // the compact trigger shows the numeric value with the full tier in its title.
  toggle.title = qualifiersActive ? selectedOption.label : inactivePlaceholder;

  const fragment = document.createDocumentFragment();
  options.forEach((optionConfig) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "qualifier-menu__option";
    button.dataset.qualifierOption = optionConfig.value;
    button.setAttribute("role", "option");
    const isSelected = qualifiersActive && optionConfig.value === selectedValue;
    button.setAttribute("aria-selected", String(isSelected));
    button.classList.toggle("is-active", isSelected);
    button.textContent = optionConfig.label;
    fragment.append(button);
  });

  menu.replaceChildren(fragment);
  toggle.setAttribute("aria-expanded", String(menu.hidden === false));
}

function syncTeamFilterControl(mount, options) {
  if (!mount.teamFilterMenu || !mount.teamFilterValue || !mount.teamFilterToggle) {
    return;
  }

  const selectedTeams = getSelectedStatsTeams();
  const selectedTeamSet = new Set(selectedTeams);
  const fragment = document.createDocumentFragment();
  mount.teamFilterMenu.setAttribute("aria-multiselectable", "true");

  const clearButton = document.createElement("button");
  clearButton.type = "button";
  clearButton.className = "team-filter__clear";
  clearButton.dataset.teamFilterClear = "true";
  clearButton.disabled = selectedTeams.length === 0;
  clearButton.textContent = selectedTeams.length ? "CLEAR / Show All" : "All Teams";
  fragment.append(clearButton);

  options
    .filter((optionConfig) => optionConfig.value)
    .forEach((optionConfig) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "team-filter__option";
      button.dataset.teamOption = optionConfig.value;
      button.setAttribute("role", "option");
      const isSelected = selectedTeamSet.has(optionConfig.value);
      button.setAttribute("aria-selected", String(isSelected));
      button.classList.toggle("is-active", isSelected);
      button.append(buildTeamFilterContent(optionConfig));
      fragment.append(button);
    });

  mount.teamFilterMenu.replaceChildren(fragment);

  mount.teamFilterValue.replaceChildren(buildTeamFilterSummary(selectedTeams, options));
  mount.teamFilterShell?.classList.toggle("is-selected", selectedTeams.length > 0);
  mount.teamFilterToggle.setAttribute("aria-expanded", String(mount.teamFilterMenu.hidden === false));
}

function buildTeamFilterSummary(selectedTeams, options) {
  // DataHub team filter summary:
  // no selection reads as All Teams; one selection keeps the normal logo label;
  // multi-select collapses into a compact count plus a small logo stack.
  if (!selectedTeams.length) {
    return buildTeamFilterContent({ value: "", label: "All Teams" }, { compact: true });
  }

  if (selectedTeams.length === 1) {
    const activeOption = options.find((option) => option.value === selectedTeams[0])
      || { value: selectedTeams[0], label: selectedTeams[0] };
    return buildTeamFilterContent(activeOption, { compact: true });
  }

  const wrapper = document.createElement("span");
  wrapper.className = "team-filter__content team-filter__content--multi";
  const logoStack = document.createElement("span");
  logoStack.className = "team-filter__logo-stack";
  selectedTeams.filter((team) => team !== "UD" && team !== "FA").slice(0, 3).forEach((team) => {
    const logo = document.createElement("img");
    logo.className = "team-logo glow team-filter__logo team-filter__logo--stacked";
    logo.src = getDataHubControlTeamLogoSrc(team);
    logo.alt = team;
    logo.width = 16;
    logo.height = 16;
    logo.loading = "lazy";
    logoStack.append(logo);
  });

  const label = document.createElement("span");
  label.className = "team-filter__text";
  label.textContent = `${selectedTeams.length} Teams`;
  wrapper.append(logoStack, label);
  return wrapper;
}

function buildTeamFilterContent(optionConfig, options = {}) {
  const { compact = false } = options;
  const wrapper = document.createElement("span");
  wrapper.className = "team-filter__content";

  // DH includes unattached players (UD); render their label without requesting
  // a nonexistent NFL logo, just as we already do for free agents.
  if (optionConfig.value && optionConfig.value !== "FA" && optionConfig.value !== "UD") {
    const logo = document.createElement("img");
    logo.className = "team-logo glow team-filter__logo";
    logo.src = getDataHubControlTeamLogoSrc(optionConfig.value);
    logo.alt = optionConfig.label;
    logo.width = compact ? 16 : 18;
    logo.height = compact ? 16 : 18;
    logo.loading = "lazy";
    wrapper.append(logo);
  } else if (optionConfig.value === "FA" || optionConfig.value === "UD") {
    const fallback = document.createElement("span");
    fallback.className = "team-filter__fallback";
    fallback.textContent = optionConfig.value;
    wrapper.append(fallback);
  }

  const label = document.createElement("span");
  label.className = "team-filter__text";
  label.textContent = optionConfig.label;
  wrapper.append(label);

  return wrapper;
}

function toggleDataHubQualifierMenu(mount, kind) {
  // DataHub custom qualifier menus:
  // opening a stat or threshold menu only changes dropdown visibility; active
  // qualifier styling remains controlled by the existing is-filtering class.
  const menu = kind === "stat" ? mount.qualifierStatMenu : mount.qualifierThresholdMenu;
  const shell = kind === "stat" ? mount.qualifierStatShell : mount.qualifierThresholdShell;
  const toggle = kind === "stat" ? mount.qualifierStatToggle : mount.qualifierThresholdToggle;
  if (!menu || !shell || !toggle) {
    return;
  }

  const shouldOpen = menu.hidden !== false;
  closeAllDataHubQualifierMenus();
  closeAllDataHubTeamMenus();
  closeAllDataHubStatsSeasonMenus();
  menu.hidden = !shouldOpen;
  shell.dataset.open = String(shouldOpen);
  toggle.setAttribute("aria-expanded", String(shouldOpen));
}

function closeAllDataHubQualifierMenus() {
  controlMounts.forEach((mount) => {
    if (mount.qualifierStatMenu) {
      mount.qualifierStatMenu.hidden = true;
    }
    if (mount.qualifierThresholdMenu) {
      mount.qualifierThresholdMenu.hidden = true;
    }
    if (mount.qualifierStatShell) {
      mount.qualifierStatShell.dataset.open = "false";
    }
    if (mount.qualifierThresholdShell) {
      mount.qualifierThresholdShell.dataset.open = "false";
    }
    mount.qualifierStatToggle?.setAttribute("aria-expanded", "false");
    mount.qualifierThresholdToggle?.setAttribute("aria-expanded", "false");
  });
}

function closeAllDataHubTeamMenus() {
  controlMounts.forEach((mount) => {
    if (mount.teamFilterMenu) {
      mount.teamFilterMenu.hidden = true;
    }
    if (mount.teamFilterShell) {
      mount.teamFilterShell.dataset.open = "false";
    }
    if (mount.teamFilterToggle) {
      mount.teamFilterToggle.setAttribute("aria-expanded", "false");
    }
  });
}

// Desktop-only glint positioning for the top page tabs. This depends on the
// actual rendered tab widths, so it is recalculated on load, resize, and when
// fonts finish loading.
function updatePageTabsGlint() {
  if (!pageTabs) {
    return;
  }

  if (isCompactViewport()) {
    pageTabs.style.removeProperty("--page-tabs-glint-left");
    pageTabs.style.removeProperty("--page-tabs-glint-width");
    return;
  }

  const activeTab = pageTabs.querySelector(".page-tab.is-active");
  if (!activeTab) {
    return;
  }

  const tabsRect = pageTabs.getBoundingClientRect();
  const activeRect = activeTab.getBoundingClientRect();
  const glowCenter = activeRect.left - tabsRect.left + (activeRect.width / 2);
  const glowWidth = Math.max(56, Math.min(activeRect.width * 0.72, 128));

  pageTabs.style.setProperty("--page-tabs-glint-left", `${glowCenter}px`);
  pageTabs.style.setProperty("--page-tabs-glint-width", `${glowWidth}px`);
}

// Page-view tab shell state stays UI-only for the current placeholder tabs.
// It keeps one tab visually active and updates accessibility state without
// changing the table, hero copy, or any loaded data.
function syncPageTabButtons(nextActiveButton = null) {
  if (!pageTabButtons.length) {
    return;
  }

  const activeButton = nextActiveButton
    ?? pageTabButtons.find((button) => button.dataset.pageTab === state.activePageTab)
    ?? pageTabButtons.find((button) => button.classList.contains("is-active"))
    ?? pageTabButtons[0];

  pageTabButtons.forEach((button) => {
    const isActive = button === activeButton;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-selected", String(isActive));
  });
}

function updateRowCount() {
  const displayedRows = state.displayedRows.length;
  rowCount.textContent = `${displayedRows} row${displayedRows === 1 ? "" : "s"}`;
}

// Render the DataHub grid as one persistent shell:
// - frozen header
// - scroll header
// - one shared vertical scroller for both body tables
// - one dedicated horizontal scrollbar for the right-side columns
// The shell only rebuilds when the table structure changes; sorts/searches
// simply repopulate the tbody nodes and preserve scroll positions.
function renderTable() {
  const allColumns = getFocusedColumnSet();
  const stickyColumnCount = getStickyColumnCount();
  const frozenNames = allColumns.slice(0, stickyColumnCount);
  const scrollNames = allColumns.slice(stickyColumnCount);
  const { columns: frozenCols, totalWidth: frozenWidth } = buildColumnLayout(frozenNames);
  const { columns: scrollCols, totalWidth: scrollWidth } = buildColumnLayout(
    scrollNames,
    COMPACT_SCROLL_COLUMN_SCALE,
  );
  const nextShellKey = getGridShellKey();
  const savedScroll = saveGridScrollPositions();

  let refs = state.gridRefs;
  if (!refs || state.gridShellKey !== nextShellKey) {
    refs = createGridShell({
      frozenCols,
      frozenWidth,
      scrollCols,
      scrollWidth,
    });
    state.gridRefs = refs;
    state.gridShellKey = nextShellKey;
    gridContainer.replaceChildren(refs.frame);
  } else {
    refs.frozenColumns = frozenCols;
    refs.scrollColumns = scrollCols;
    refs.frame.style.setProperty("--datahub-frozen-width", `${frozenWidth}px`);
    refs.frame.style.setProperty("--datahub-scroll-width", `${scrollWidth}px`);
  }

  renderGridBodyRows(refs);
  updateGridHeaderSortState(refs);
  syncGridContentHeight(refs);
  restoreGridScrollPositions(refs, savedScroll);
}

function getGridShellKey() {
  return [
    state.activePageView,
    state.activeCategory,
    getTradeMarketColumnStateKey(),
    getFocusViewKey(),
    getFocusedColumnSet().join(","),
    state.isCompactViewport ? "compact" : "regular",
  ].join("|");
}

// Shared-scroll shell:
// the frozen side and the scrollable side live inside one vertical scroller so
// the panes stop chasing each other during touch/wheel scroll.
function createGridShell({ frozenCols, frozenWidth, scrollCols, scrollWidth }) {
  const frame = document.createElement("div");
  frame.className = "table-frame";
  frame.style.setProperty("--datahub-frozen-width", `${frozenWidth}px`);
  frame.style.setProperty("--datahub-scroll-width", `${scrollWidth}px`);

  const frozenCorner = document.createElement("div");
  frozenCorner.className = "datahub-frozen-corner";
  const frozenHeaderTable = buildHeaderTable(
    frozenCols,
    frozenWidth,
    getActiveFrozenColumnGroups(),
    "frozen-header",
  );
  frozenCorner.append(frozenHeaderTable);

  const scrollHeaderShell = document.createElement("div");
  scrollHeaderShell.className = "datahub-scroll-header-shell";
  const scrollHeaderInner = document.createElement("div");
  scrollHeaderInner.className = "datahub-scroll-header-inner";
  const scrollHeaderTable = buildHeaderTable(
    scrollCols,
    scrollWidth,
    getFocusedColumnGroups(),
    "scroll-header",
  );
  scrollHeaderInner.append(scrollHeaderTable);
  scrollHeaderShell.append(scrollHeaderInner);

  const vscrollContainer = document.createElement("div");
  vscrollContainer.className = "datahub-vscroll-container";
  const vscrollContent = document.createElement("div");
  vscrollContent.className = "datahub-vscroll-content";

  const frozenBody = document.createElement("div");
  frozenBody.className = "datahub-frozen-body";
  const frozenBodyTable = buildBodyTable(frozenCols, frozenWidth, "frozen-body");
  const frozenBodyTbody = frozenBodyTable.tBodies[0];
  frozenBody.append(frozenBodyTable);

  const scrollBodyOverlay = document.createElement("div");
  scrollBodyOverlay.className = "datahub-scroll-body-overlay";
  const scrollBodyInner = document.createElement("div");
  scrollBodyInner.className = "datahub-scroll-body-inner";
  const scrollBodyTable = buildBodyTable(scrollCols, scrollWidth, "scroll-body");
  const scrollBodyTbody = scrollBodyTable.tBodies[0];
  scrollBodyInner.append(scrollBodyTable);
  scrollBodyOverlay.append(scrollBodyInner);

  vscrollContent.append(frozenBody, scrollBodyOverlay);
  vscrollContainer.append(vscrollContent);

  const hscrollShell = document.createElement("div");
  hscrollShell.className = "datahub-hscroll-shell";
  const hscrollBar = document.createElement("div");
  hscrollBar.className = "datahub-hscroll-bar";
  const hscrollSpacer = document.createElement("div");
  hscrollSpacer.className = "datahub-hscroll-spacer";
  hscrollBar.append(hscrollSpacer);
  hscrollShell.append(hscrollBar);

  frame.append(frozenCorner, scrollHeaderShell, vscrollContainer, hscrollShell);

  const refs = {
    frame,
    frozenColumns: frozenCols,
    scrollColumns: scrollCols,
    frozenHeaderTable,
    scrollHeaderShell,
    scrollHeaderInner,
    scrollHeaderTable,
    vscrollContainer,
    vscrollContent,
    frozenBody,
    frozenBodyTable,
    frozenBodyTbody,
    scrollBodyOverlay,
    scrollBodyInner,
    scrollBodyTable,
    scrollBodyTbody,
    hscrollBar,
    hscrollSpacer,
    horizontalSyncFrame: 0,
    pendingScrollLeft: 0,
    headerCells: Array.from(frame.querySelectorAll("th[data-column-name]")),
  };

  bindGridShellEvents(refs);
  syncGridHorizontalOffset(refs, 0);
  return refs;
}

function buildHeaderTable(columns, totalWidth, groups, paneType) {
  const table = createTableBase(
    columns,
    totalWidth,
    paneType,
    paneType.startsWith("frozen") ? "Player identity header" : "Player stats header",
  );
  const thead = document.createElement("thead");
  thead.append(buildGroupHeaderRow(columns, groups));
  const columnIconColors = buildColumnIconColorMap(groups);

  // Compute group-start columns so the column header cells at each group
  // boundary get a matching left border that connects to the group header row
  // border-right directly above them.
  const groupStartCols = getGroupStartColumnSet(groups);

  const columnRow = document.createElement("tr");
  columns.forEach((column) => {
    const th = createHeaderCell(column, columnIconColors.get(column.name));
    if (groupStartCols.has(column.name)) {
      th.classList.add("stats-table__header-cell--group-start");
    }
    columnRow.append(th);
  });
  thead.append(columnRow);
  table.append(thead);
  return table;
}

function buildColumnIconColorMap(groups) {
  const colorMap = new Map();
  groups.forEach((group) => {
    group.columns.forEach((columnName) => {
      // Group header exceptions:
      // some rookie columns, like TM inside Draft, need a per-column
      // header icon color while still belonging to a different group header.
      const color = group.columnIconColors?.[columnName]
        || group.columnIconColor
        || group.groupIconColor
        || group.iconColor;
      if (!color) {
        return;
      }
      colorMap.set(columnName, color);
    });
  });
  return colorMap;
}

function buildBodyTable(columns, totalWidth, paneType) {
  const table = createTableBase(
    columns,
    totalWidth,
    paneType,
    paneType.startsWith("frozen") ? "Player identity columns" : "Player stats columns",
  );
  table.append(document.createElement("tbody"));
  return table;
}

function createTableBase(columns, totalWidth, paneType, ariaLabel) {
  const table = document.createElement("table");
  table.className = "stats-table";
  table.dataset.pane = paneType;
  table.setAttribute("aria-label", ariaLabel);
  table.style.setProperty("--table-width", `${totalWidth}px`);

  const colgroup = document.createElement("colgroup");
  columns.forEach((column) => {
    const col = document.createElement("col");
    col.style.width = `${column.width}px`;
    col.style.minWidth = `${column.width}px`;
    col.style.maxWidth = `${column.width}px`;
    colgroup.append(col);
  });
  table.append(colgroup);
  return table;
}

function renderGridBodyRows(refs) {
  // Compute group-start columns for the scroll body so each body row can carry
  // a left-border class that visually connects to the group header row borders.
  const activeGroups = getFocusedColumnGroups();
  const scrollGroupStartCols = getGroupStartColumnSet(activeGroups);

  renderTableBody(refs.frozenBodyTbody, refs.frozenColumns, false);
  renderTableBody(refs.scrollBodyTbody, refs.scrollColumns, true, scrollGroupStartCols);
}

function renderTableBody(tbody, columns, showEmptyState, groupStartCols = new Set()) {
  const fragment = document.createDocumentFragment();

  if (showEmptyState && !state.displayedRows.length) {
    fragment.append(createEmptyStateRow(columns.length));
  } else {
    state.displayedRows.forEach((row, rowIndex) => {
      const tr = document.createElement("tr");
      tr.className = "stats-table__body-row";
      tr.dataset.rowIndex = rowIndex;
      applyRookieCareerTierSeparatorRowState(tr, row, rowIndex);
      columns.forEach((column) => tr.append(createBodyCell(row, column, rowIndex, groupStartCols)));
      fragment.append(tr);
    });
  }

  tbody.replaceChildren(fragment);
}

function applyRookieCareerTierSeparatorRowState(tr, row, rowIndex) {
  const tier = getRookieCareerTierSeparatorTier(row, rowIndex);
  if (!tier) {
    return;
  }

  // Rankings & Career Stats tier separators:
  // mark only the first rendered row for each T1+ tier in the default RK sort.
  // Any alternate table sort skips these classes so tier borders do not drift
  // into arbitrary positions after players are reordered.
  tr.classList.add(
    "stats-table__body-row--rookie-tier-start",
    `stats-table__body-row--rookie-tier-start-${tier}`,
  );
}

function getRookieCareerTierSeparatorTier(row, rowIndex) {
  if (!shouldRenderRookieCareerTierSeparators()) {
    return null;
  }

  const tier = getRookieTierStyleLevel(row?.TIER);
  if (tier < 1 || tier > 8) {
    return null;
  }

  const previousTier = rowIndex > 0
    ? getRookieTierStyleLevel(state.displayedRows[rowIndex - 1]?.TIER)
    : 0;

  return previousTier === tier ? null : tier;
}

function shouldRenderRookieCareerTierSeparators() {
  if (!isDataHubRookiesCareerView()) {
    return false;
  }

  const defaultSort = createDefaultSort("rookies-career");
  return getActiveSortColumn() === defaultSort.column
    && state.sort.direction === defaultSort.direction;
}

function updateGridHeaderSortState(refs) {
  refs.headerCells.forEach((headerCell) => {
    const columnName = headerCell.dataset.columnName;
    headerCell.setAttribute("aria-sort", getAriaSort(columnName));

    const indicator = headerCell.querySelector(".stats-table__sort-indicator");
    if (!indicator) {
      return;
    }

    const sortIcon = createSortIndicatorIcon(columnName);
    indicator.replaceChildren();
    indicator.classList.toggle("is-active", Boolean(sortIcon));
    if (sortIcon) {
      indicator.append(sortIcon);
    }
  });
}

// Shared body-height contract:
// body wrappers are absolutely positioned, so one measured content height keeps
// the shared vertical scroller aligned without row-by-row height syncing.
function syncGridContentHeight(refs) {
  const maxHeight = Math.max(
    refs.frozenBodyTable.offsetHeight,
    refs.scrollBodyTable.offsetHeight,
    0,
  );

  const nextHeight = maxHeight > 0 ? `${maxHeight}px` : "100%";
  refs.frozenBody.style.height = nextHeight;
  refs.scrollBodyOverlay.style.height = nextHeight;
  refs.vscrollContent.style.height = nextHeight;
  refs.vscrollContent.style.minHeight = nextHeight;
}

function bindGridShellEvents(refs) {
  refs.hscrollBar.addEventListener("scroll", () => {
    state.gridScroll.horizontal = refs.hscrollBar.scrollLeft;
    scheduleGridHorizontalSync(refs, refs.hscrollBar.scrollLeft);
  }, { passive: true });

  refs.vscrollContainer.addEventListener("scroll", () => {
    state.gridScroll.vertical = refs.vscrollContainer.scrollTop;
  }, { passive: true });

  const surfaces = [
    refs.vscrollContainer,
    refs.frozenBody,
    refs.scrollBodyOverlay,
    refs.scrollHeaderShell,
  ];
  surfaces.forEach((surface) => {
    surface.addEventListener("wheel", (event) => {
      routeGridHorizontalWheel(event, refs);
    }, { passive: false });
  });

  attachGridTouchHorizontalScroll(refs.frozenBody, refs);
  attachGridTouchHorizontalScroll(refs.scrollBodyOverlay, refs);
  attachGridTouchHorizontalScroll(refs.scrollHeaderShell, refs);
}

function routeGridHorizontalWheel(event, refs) {
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY)
    ? event.deltaX
    : (event.shiftKey ? event.deltaY : 0);
  if (!delta) {
    return;
  }

  const previousScrollLeft = refs.hscrollBar.scrollLeft;
  refs.hscrollBar.scrollLeft += delta;
  if (refs.hscrollBar.scrollLeft !== previousScrollLeft) {
    state.gridScroll.horizontal = refs.hscrollBar.scrollLeft;
    scheduleGridHorizontalSync(refs, refs.hscrollBar.scrollLeft);
    event.preventDefault();
  }
}

function attachGridTouchHorizontalScroll(surface, refs) {
  let touchActive = false;
  let isHorizontalGesture = null;
  let touchStartX = 0;
  let touchStartY = 0;
  let lastTouchX = 0;
  let lastTimestamp = 0;
  const DECELERATION_RATE = 0.998;
  const VELOCITY_HISTORY_LIMIT = 6;
  const MOMENTUM_START_VELOCITY = 0.08;
  const MOMENTUM_STOP_VELOCITY = 0.015;
  const MIN_VELOCITY_SAMPLE_MS = 8;
  const HORIZONTAL_THRESHOLD = 1;
  const DIRECTION_LOCK_RATIO = 1.1;
  const velocitySamples = [];
  let lastVelocitySign = 0;
  let momentumFrame = 0;

  const cancelMomentum = () => {
    if (momentumFrame) {
      cancelAnimationFrame(momentumFrame);
      momentumFrame = 0;
    }
  };

  const applyImmediateScroll = (deltaX) => {
    const before = refs.hscrollBar.scrollLeft;
    const after = setGridHorizontalScrollLeft(refs, before - deltaX);
    return after !== before;
  };

  const startMomentum = (initialVelocity) => {
    cancelMomentum();
    if (!Number.isFinite(initialVelocity) || Math.abs(initialVelocity) < MOMENTUM_START_VELOCITY) {
      return;
    }

    let velocity = initialVelocity;
    let previousFrameTime = performance.now();
    const MAX_ELAPSED_MS = 64;
    const STEP_MAX_MS = 16;

    const step = (now) => {
      const elapsed = Math.min(now - previousFrameTime, MAX_ELAPSED_MS);
      previousFrameTime = now;
      let remaining = elapsed;

      while (remaining > 0) {
        const dt = Math.min(remaining, STEP_MAX_MS);
        const delta = velocity * dt;
        if (delta !== 0) {
          const moved = applyImmediateScroll(delta);
          if (!moved) {
            momentumFrame = 0;
            return;
          }
        }

        velocity *= Math.pow(DECELERATION_RATE, dt);
        remaining -= dt;
        if (Math.abs(velocity) <= MOMENTUM_STOP_VELOCITY) {
          break;
        }
      }

      if (Math.abs(velocity) > MOMENTUM_STOP_VELOCITY) {
        momentumFrame = requestAnimationFrame(step);
      } else {
        momentumFrame = 0;
      }
    };

    momentumFrame = requestAnimationFrame(step);
  };

  const resetTouchState = () => {
    touchActive = false;
    isHorizontalGesture = null;

    if (velocitySamples.length >= 2) {
      let weightedSum = 0;
      let weightTotal = 0;
      for (let index = 0; index < velocitySamples.length; index += 1) {
        const weight = index + 1;
        weightedSum += velocitySamples[index] * weight;
        weightTotal += weight;
      }
      startMomentum(weightTotal ? (weightedSum / weightTotal) : 0);
    }

    velocitySamples.length = 0;
    lastVelocitySign = 0;
  };

  surface.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1) {
      return;
    }

    const touch = event.touches[0];
    cancelMomentum();
    touchActive = true;
    isHorizontalGesture = null;
    touchStartX = touch.clientX;
    touchStartY = touch.clientY;
    lastTouchX = touch.clientX;
    lastTimestamp = event.timeStamp;
    velocitySamples.length = 0;
    lastVelocitySign = 0;
  }, { passive: true });

  surface.addEventListener("touchmove", (event) => {
    if (!touchActive || event.touches.length !== 1) {
      return;
    }

    const touch = event.touches[0];
    const deltaXFromStart = touch.clientX - touchStartX;
    const deltaYFromStart = touch.clientY - touchStartY;
    const deltaX = touch.clientX - lastTouchX;
    const elapsed = event.timeStamp - lastTimestamp;

    if (isHorizontalGesture === null) {
      const absX = Math.abs(deltaXFromStart);
      const absY = Math.abs(deltaYFromStart);
      if (absX > HORIZONTAL_THRESHOLD && absX > absY * DIRECTION_LOCK_RATIO) {
        isHorizontalGesture = true;
      } else if (absY > HORIZONTAL_THRESHOLD && absY > absX * DIRECTION_LOCK_RATIO) {
        isHorizontalGesture = false;
      }
    }

    if (isHorizontalGesture) {
      event.preventDefault();

      if (elapsed >= MIN_VELOCITY_SAMPLE_MS) {
        const instantaneousVelocity = deltaX / elapsed;
        const sign = Math.sign(instantaneousVelocity);
        if (sign !== 0 && lastVelocitySign !== 0 && sign !== lastVelocitySign) {
          velocitySamples.length = 0;
        }
        if (sign !== 0) {
          lastVelocitySign = sign;
        }
        velocitySamples.push(instantaneousVelocity);
        if (velocitySamples.length > VELOCITY_HISTORY_LIMIT) {
          velocitySamples.shift();
        }
      }

      if (deltaX !== 0) {
        const moved = applyImmediateScroll(deltaX);
        if (!moved) {
          velocitySamples.length = 0;
          lastVelocitySign = 0;
        }
      }
    }

    lastTouchX = touch.clientX;
    lastTimestamp = event.timeStamp;
  }, { passive: false });

  surface.addEventListener("touchend", resetTouchState, { passive: true });
  surface.addEventListener("touchcancel", resetTouchState, { passive: true });
}

function setGridHorizontalScrollLeft(refs, nextScrollLeft) {
  refs.hscrollBar.scrollLeft = nextScrollLeft;
  const appliedScrollLeft = refs.hscrollBar.scrollLeft;
  state.gridScroll.horizontal = appliedScrollLeft;
  syncGridHorizontalOffset(refs, appliedScrollLeft);
  return appliedScrollLeft;
}

function scheduleGridHorizontalSync(refs, scrollLeft) {
  refs.pendingScrollLeft = scrollLeft;
  if (refs.horizontalSyncFrame) {
    return;
  }

  refs.horizontalSyncFrame = requestAnimationFrame(() => {
    refs.horizontalSyncFrame = 0;
    syncGridHorizontalOffset(refs, refs.pendingScrollLeft);
  });
}

function syncGridHorizontalOffset(refs, scrollLeft) {
  refs.scrollHeaderInner.style.transform = `translate3d(-${scrollLeft}px, 0, 0)`;
  refs.scrollBodyInner.style.transform = `translate3d(-${scrollLeft}px, 0, 0)`;
}

function saveGridScrollPositions() {
  const nextScroll = {
    horizontal: state.gridRefs?.hscrollBar?.scrollLeft ?? state.gridScroll.horizontal,
    vertical: state.gridRefs?.vscrollContainer?.scrollTop ?? state.gridScroll.vertical,
  };
  state.gridScroll = nextScroll;
  return nextScroll;
}

function restoreGridScrollPositions(refs, savedScroll = state.gridScroll) {
  const horizontal = Math.max(0, savedScroll?.horizontal ?? 0);
  refs.hscrollBar.scrollLeft = horizontal;
  syncGridHorizontalOffset(refs, refs.hscrollBar.scrollLeft);

  const maxVertical = Math.max(
    0,
    refs.vscrollContainer.scrollHeight - refs.vscrollContainer.clientHeight,
  );
  refs.vscrollContainer.scrollTop = Math.min(
    Math.max(0, savedScroll?.vertical ?? 0),
    maxVertical,
  );

  state.gridScroll = {
    horizontal: refs.hscrollBar.scrollLeft,
    vertical: refs.vscrollContainer.scrollTop,
  };
}

function isSortableColumn(columnName) {
  if (columnName === INDEX_COLUMN) {
    return false;
  }

  if (columnName === RK_COLUMN) {
    return isDataHubRookiesView();
  }

  return !NON_SORTABLE_COLUMNS.has(columnName);
}

function buildColumnLayout(columnNames, compactScaleFactor = 1) {
  let totalWidth = 0;
  const scale = state.isCompactViewport ? compactScaleFactor : 1;

  const columns = columnNames.map((name, index) => {
    const width = Math.round(getColumnWidth(name) * scale);
    totalWidth += width;
    return { name, index, width };
  });

  return { columns, totalWidth };
}

function appendDataHubIconMarkup(svg, iconMarkup) {
  if (!iconMarkup) {
    return;
  }

  if (iconMarkup.startsWith("<")) {
    svg.innerHTML = iconMarkup;
    return;
  }

  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", iconMarkup);
  svg.append(path);
}

function createHeaderCell(column, columnIconColor, statsCategory = state.activePageView === "stats" ? state.activeCategory : null, season = state.statsSeason) {
  // An explicit Stats context lets Compare render another category's icons
  // while leaving the active table and its sort controls in place.
  const category2026 = season === "2026" ? statsCategory : null;
  const rookieHeader = statsCategory === null && isDataHubRookiesView();
  const th = document.createElement("th");
  th.className = "stats-table__header-cell";
  th.dataset.columnName = column.name;
  th.scope = "col";
  applyColumnStyle(th, column);
  th.setAttribute("aria-sort", getAriaSort(column.name));

  // Index/RK header handling:
  // Rookies use an icon-only row-order index plus a separate sortable RK
  // Prospect Ranks column; non-Rookies keep their existing static RK header.
  const isSortable = isSortableColumn(column.name);
  const headerControl = document.createElement(isSortable ? "button" : "div");
  headerControl.className = "stats-table__head-button";
  // Resolve the source column, rather than the shortened rookie display label,
  // so every Stats/Market/Rookies header gets the correct full stat name.
  setDataHubStatTooltip(headerControl, column.name, { rookie: rookieHeader });
  if (isSortable) {
    headerControl.type = "button";
    headerControl.setAttribute("aria-label", `Sort by ${getColumnLabel(column.name)}`);
    headerControl.addEventListener("click", () => handleHeaderSort(column.name));
  } else {
    headerControl.classList.add("stats-table__head-button--static");
  }

  if (column.name === INDEX_COLUMN) {
    th.setAttribute("aria-label", "Row index");
    headerControl.setAttribute("aria-label", "Row index");
  }

  // Column icon coloring:
  // the Stats rebuild uses group-owned column colors that are separate from the
  // group-header icon color so future header-icon recolors stay isolated.
  const iconMarkup = getActiveColumnIconMarkup(column.name, statsCategory, season);
  if (iconMarkup) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.classList.add("stats-table__head-icon");
    if (column.name === RK_COLUMN && rookieHeader) {
      // Rookie RK header icon:
      // the denser laurel-wreath markup gets a dedicated class so both rookie
      // subviews can keep the approved compact 18px treatment.
      svg.classList.add("stats-table__head-icon--rookie-rk");
    }
    if ((column.name === "RD & PK#" || column.name === "OVR_PK") && rookieHeader) {
      // Rookie draft column header icons:
      // RD/PK and PK# use requested Material-style filled glyphs with separate
      // classes so each icon can be tuned independently on desktop and mobile.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--rookie-draft-material");
      if (column.name === "RD & PK#") {
        svg.classList.add("stats-table__head-icon--rookie-rd-pk");
      }
      if (column.name === "OVR_PK") {
        svg.classList.add("stats-table__head-icon--rookie-pk-number");
      }
    }
    if (
      column.name === "AGE"
      && rookieHeader
      && (isDataHubRookiesTradeView() || state.activeCategory !== "overview")
    ) {
      // Rookies Draft AGE header icon:
      // AGE is in Draft for rookie subviews outside the career overview, while
      // overview keeps AGE in Info; this class only targets the Draft cases.
      svg.classList.add("stats-table__head-icon--rookie-draft-age");
    }
    if ((column.name === "HT" || column.name === "WT") && rookieHeader) {
      // Rookie Info column header icons:
      // HT and WT use requested Material-style filled glyphs with separate
      // classes so each can be tuned independently on desktop and mobile.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--rookie-info-material");
      if (column.name === "HT") {
        svg.classList.add("stats-table__head-icon--rookie-ht");
      }
      if (column.name === "WT") {
        svg.classList.add("stats-table__head-icon--rookie-wt");
      }
    }
    if (category2026 === "passing" && STATS_COLUMN_ICON_OVERRIDES.passing[column.name]) {
      // New QB headers follow the existing inline Material viewBox/fill method
      // and inherit the icon color from their production/efficiency/rushing group.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--qb-2026-material");
    }
    if (category2026 === "rushing" && STATS_COLUMN_ICON_OVERRIDES.rushing[column.name]) {
      // 2026 RB additions use the existing inline SVG renderer, Material viewBox,
      // and a page-local filled-icon hook with the active group color.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--rb-2026-material");
    }
    if (category2026 === "receiving" && STATS_RECEIVING_COLUMN_ICON_OVERRIDES_2026[column.name]) {
      // W/T additions and reused RB icons keep their Material coordinates and
      // fill treatment while inheriting the current receiving group color.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--wt-2026-material");
    }
    if (column.name === "PLAYER") {
      // DataHub PLAYER column header icon:
      // PLAYER gets its own class instead of the shared Material class so
      // desktop and mobile CSS can be tuned without affecting any other icon.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--player-material");
    }
    if (column.name === "POS") {
      // DataHub POS column header icon:
      // POS gets its own class instead of the shared Material class so
      // desktop and mobile CSS can be tuned without affecting PLAYER or others.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--position-material");
    }
    if (["TIER", "AGE", "G", "Gs", "FPTS", "OPP", "IMP/OPP", "TDS%", "tTD", "40dsh"].includes(column.name)) {
      // DataHub filled Material stat column icons:
      // these requested 960-viewBox paths apply to every matching DataHub
      // table column while CSS keeps the visual treatment page-scoped.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--datahub-material");
      if (column.name === "TIER") {
        svg.classList.add("stats-table__head-icon--tier-material");
      }
      if (column.name === "AGE") {
        svg.classList.add("stats-table__head-icon--age-material");
      }
      if (column.name === "G") {
        svg.classList.add("stats-table__head-icon--games-material");
      }
      if (column.name === "Gs") {
        svg.classList.add("stats-table__head-icon--games-started-material");
      }
      if (column.name === "FPTS") {
        svg.classList.add("stats-table__head-icon--fpts-material");
      }
      if (column.name === "OPP") {
        svg.classList.add("stats-table__head-icon--opp-material");
      }
      if (column.name === "IMP/OPP") {
        svg.classList.add("stats-table__head-icon--imp-opp-material");
      }
      if (column.name === "tTD") {
        svg.classList.add("stats-table__head-icon--ttd-material");
      }
      if (column.name === "40dsh") {
        svg.classList.add("stats-table__head-icon--40dsh-material");
      }
    }
    if (column.name === "TM") {
      // TM column header icon:
      // gives Team its own Material header class so desktop/mobile CSS edits
      // do not affect CFB or other filled DataHub column icons.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--tm-material");
    }
    if (column.name === "CFB") {
      // CFB column header icon:
      // keeps the college glyph on a separate class from TM so each header can
      // be sized and nudged independently on desktop and mobile.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--cfb-material");
    }
    if (column.name === "CMP") {
      // CMP column header icon:
      // uses the requested filled completion glyph with a dedicated hook so
      // passing-completion edits do not affect REC or CMP%.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--cmp-material");
    }
    if (column.name === "SAC") {
      // SAC column header icon:
      // keeps the stroke sack glyph but adds an individual desktop/mobile CSS
      // hook so sack sizing can be changed without affecting other columns.
      svg.classList.add("stats-table__head-icon--sac");
    }
    if (column.name === "CPOE") {
      // CPOE column header icon:
      // keeps the stroke expected-completion glyph and isolates its responsive
      // sizing from PRS%, EPA/DB, and other passing-efficiency headers.
      svg.classList.add("stats-table__head-icon--cpoe");
    }
    if (column.name === "paYDS") {
      // paYDS/YDS column header icon:
      // the shared paYDS data key also renders as YDS in rookie Passing
      // Production, so this targets both labels without touching rushing yards.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--payds-material");
    }
    if (column.name === "REC") {
      // REC column header icon:
      // uses the requested filled reception glyph with its own hook so
      // receiving-catch sizing can be adjusted independently from CMP.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--rec-material");
    }
    if (column.name === "TGT") {
      // TGT column header icon:
      // now uses the same stroke crosshair glyph as the Passing Production
      // group icon, with a separate hook from RZ Tgt and other target columns.
      svg.classList.add("stats-table__head-icon--tgt-production");
    }
    if (column.name === "MTF") {
      // MTF column header icon:
      // uses the restored former MTF filled glyph with a dedicated sizing
      // class so it stays independently tunable on desktop and mobile.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--mtf-material");
    }
    if (column.name === "ELU") {
      // ELU column header icon:
      // now uses the current YCO/A filled glyph, with its own hook so elusive
      // rating sizing can be adjusted separately from YCO/A and MTF.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--elu-material");
    }
    if (column.name === "YCO/A") {
      // YCO/A column header icon:
      // now uses the current MTF filled glyph and gets an individual hook so
      // its size can be tuned independently from ELU, MTF, and YCO.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--yco-a-material");
    }
    if (column.name === "YCO") {
      // YCO column header icon:
      // uses the requested filled after-contact glyph with a separate hook from
      // YCO/A so each rushing column can be adjusted independently.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--yco-material");
    }
    if (column.name === "YPR") {
      // YPR column header icon:
      // uses the requested filled Material-style yards-per-reception glyph and
      // a dedicated class for desktop/mobile size tuning.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--ypr-material");
    }
    if (column.name === "YAC") {
      // YAC column header icon:
      // applies the requested filled Material-style yards-after-catch glyph in
      // every table where YAC appears, including stats-category subsections.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--yac-material");
    }
    if (column.name === "AY" && category2026 !== "receiving") {
      // AY column header icon:
      // historical/rookie tables keep the stroke glyph's sizing hook;
      // current W/T uses the filled Material hook above.
      svg.classList.add("stats-table__head-icon--ay");
    }
    if (column.name === "GRD") {
      // GRD column header icon:
      // uses the requested 24px filled prospect-grade glyph anywhere the
      // DataHub grade column appears, without changing the Prospect group icon.
      svg.classList.add("stats-table__head-icon--grd-material");
    }
    if (column.name === "CTST%") {
      // CTST% column header icon:
      // uses the requested filled Material-style contested-catch glyph with an
      // isolated sizing hook so it does not affect other percent headers.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--ctst-material");
    }
    if (column.name === "DROP%") {
      // DROP% column header icon:
      // uses the requested filled Material-style dropped-pass glyph anywhere
      // DROP% appears, with a dedicated class for responsive tuning.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--drop-percent-material");
    }
    if (column.name === "PRS%") {
      // PRS% column header icon:
      // uses the requested filled Material-style pressure-rate glyph and stays
      // independent from CPOE, SAC, and other passing-efficiency columns.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--prs-percent-material");
    }
    if (column.name === "RYOE") {
      // RYOE column header icon:
      // swaps in the requested filled Material-style rushing-over-expected
      // glyph without touching the other rushing production icons.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--ryoe-material");
    }
    if (column.name === "ruTD" || column.name === "TD(t)") {
      // Rushing and total touchdowns share the requested filled Material badge,
      // including the existing mobile sizing through the page-scoped CSS hook.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--rutd-material");
    }
    if (column.name === "paTD" || column.name === "recTD") {
      // Passing/receiving TD column header icons:
      // paTD and recTD share the requested filled badge glyph, while ruTD
      // remains handled by its separate rushing-touchdown block above.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      if (column.name === "paTD") {
        svg.classList.add("stats-table__head-icon--patd-material");
      }
      if (column.name === "recTD") {
        svg.classList.add("stats-table__head-icon--rectd-material");
      }
    }
    if (column.name === "ru1D" || column.name === "pa1D" || column.name === "rec1D") {
      // First-down column header icons:
      // ru1D, pa1D, and rec1D share the requested filled shield-check glyph,
      // while each column keeps its own class for desktop/mobile tuning.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      if (column.name === "ru1D") {
        svg.classList.add("stats-table__head-icon--ru1d-material");
      }
      if (column.name === "pa1D") {
        svg.classList.add("stats-table__head-icon--pa1d-material");
      }
      if (column.name === "rec1D") {
        svg.classList.add("stats-table__head-icon--rec1d-material");
      }
    }
    if (column.name === "KTC 1QB") {
      // KTC 1QB column header icon:
      // uses the requested filled Material-style value-cycle glyph with its own
      // sizing hook so 1QB KTC can be tuned separately from SFLX KTC.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--ktc-1qb-material");
    }
    if (column.name === "KTC SFLX") {
      // KTC SFLX column header icon:
      // uses the requested filled Material-style value-cycle glyph with a
      // separate class from KTC 1QB for independent desktop/mobile sizing.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--ktc-sflx-material");
    }
    if (column.name === "CMP%") {
      // CMP% column header icon:
      // uses the corrected filled Material-style completion-check cycle glyph
      // and keeps an individual sizing class for this passing-rate column.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--cmp-percent-material");
    }
    if (column.name === "TS%") {
      // TS% column header icon:
      // now uses the former CMP% stroke icon, with a separate sizing class so
      // target-share edits do not affect CMP% or other receiving columns.
      svg.classList.add("stats-table__head-icon--ts-percent");
    }
    if (column.name === "CSTY%") {
      // CSTY% column header icon:
      // uses the requested filled Material-style consistency-cycle glyph with
      // its own hook apart from FPOE and CL in the same group.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--csty-percent-material");
    }
    if (column.name === "EPA/DB") {
      // EPA/DB column header icon:
      // uses the requested filled Material-style opportunity badge glyph with
      // a separate hook from CPOE, CMP%, and passing-efficiency neighbors.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--epa-db-material");
    }
    if (column.name === "RZ Tgt") {
      // RZ Tgt column header icon:
      // uses the requested filled red-zone target glyph with an isolated
      // desktop/mobile hook separate from target and route-run icons.
      svg.setAttribute("viewBox", DATAHUB_MATERIAL_SYMBOL_VIEW_BOX);
      svg.classList.add("stats-table__head-icon--rz-tgt-material");
    }
    if (columnIconColor) {
      svg.style.setProperty("--column-icon-color", columnIconColor);
      if (column.name === "paYDS") {
        // paYDS dotted yard line:
        // the line is drawn on the header button via CSS, so pass the same
        // column color there without changing other DataHub header controls.
        headerControl.style.setProperty("--column-icon-color", columnIconColor);
      }
    }
    appendDataHubIconMarkup(svg, iconMarkup);
    headerControl.append(svg);
  }

  const label = document.createElement("span");
  label.className = "stats-table__head-label";
  label.textContent = getColumnLabel(column.name);

  headerControl.append(label);

  if (isSortable) {
    const indicator = document.createElement("span");
    indicator.className = "stats-table__sort-indicator";
    indicator.setAttribute("aria-hidden", "true");
    const sortIcon = createSortIndicatorIcon(column.name);
    if (sortIcon) {
      indicator.classList.add("is-active");
      indicator.append(sortIcon);
    }
    headerControl.append(indicator);
  }

  th.append(headerControl);
  return th;
}

function createBodyCell(row, column, rowIndex, groupStartCols = new Set()) {
  const rawValue = row[column.name];
  const value = column.name === INDEX_COLUMN
    ? String(rowIndex + 1)
    : (column.name === RK_COLUMN && !isDataHubRookiesView() ? String(rowIndex + 1) : rawValue);
  const rookieTierSeparatorTier = column.name === "TIER"
    ? getRookieCareerTierSeparatorTier(row, rowIndex)
    : null;
  const td = document.createElement("td");
  td.classList.add("stats-table__body-cell");

  if (rookieTierSeparatorTier) {
    td.classList.add("stats-table__body-cell--rookie-tier-label");
  }

  // Mark body cells at column-group boundaries so CSS can draw a continuous
  // vertical separator that connects to the group header row border above.
  if (groupStartCols.has(column.name)) {
    td.classList.add("stats-table__body-cell--group-start");
  }

  applyColumnStyle(td, column);

  td.classList.add(...getCellClassNames(column.name, value, row));
  td.title = BLANK_PLACEHOLDER_COLUMNS.has(column.name) ? "" : formatCellValue(value);

  const content = document.createElement("div");
  content.className = "stats-table__cell-content";

  // DataHub player trigger:
  // the frozen PLAYER cell becomes the page-local game logs launcher so taps and
  // clicks can open the DataHub-owned modal without app.js.
  if (column.name === PLAYER_COLUMN) {
    content.append(createPlayerTriggerButton(row));
  } else if (column.name === RK_COLUMN) {
    // Rookies Prospect Ranks RK:
    // render OVR-RK as the main value and append POS-RK in smaller text. Legacy
    // non-Rookies RK cells continue to show the current rendered row order.
    if (isDataHubRookiesView()) {
      content.append(createRookieProspectRankDisplay(row, value));
    } else {
      content.textContent = value;
    }
  } else if (column.name === "TM") {
    // DataHub TM cell logo swap:
    // render the same team-logo treatment used by the local modal so the table
    // shows logos while sort/search still operate on the raw team abbreviation.
    content.append(createDataHubTableTeamLogo(rawValue));
  } else if (isDataHubTradeFamilyView() && isTradeValuesRichColumn(column.name)) {
    // Trade Values table renderers:
    // keep the stored cell data numeric for sorting and heat formatting, while
    // the displayed KTC and DIFF cells add the requested rank/suffix typography.
    content.append(createTradeValuesRichCell(column.name, row, value));
  } else if (state.activePageView === "stats" && state.showStatsPositionalRanks && Number.isFinite(getStatsPositionalRank(row, column.name))) {
    // DataHub Stats value annotation: show only default-qualified position
    // ranks directly below actual numeric stats inside the existing row height.
    content.append(createStatsPositionalMetric(row, column.name, value));
  } else if (column.name === FPTS_COLUMN && !isMissingValue(value)) {
    const chip = createFptsChip(value);
    if (state.activePageView === "stats") {
      const statValue = document.createElement("span");
      statValue.className = "stats-table__stat-value";
      statValue.textContent = chip.textContent;
      chip.replaceChildren(statValue);
    }
    content.append(chip);
  } else if (column.name === "POS") {
    // POS column badge:
    // replace plain position text with a pill-shaped badge that shows a colored
    // dot + position abbreviation. Rendered for both desktop and mobile tables.
    content.append(createPosBadge(value));
  } else if (column.name === "TIER") {
    // Rookies TIER badge:
    // both Rookies subviews use the same icon badge; career rows also anchor
    // the tier-divider label in this cell for the default RK sort.
    if (isDataHubRookiesView() && !isMissingValue(value)) {
      content.append(createRookieTierBadge(value));
    } else {
      content.textContent = formatDisplayValue(column.name, value);
    }
    if (rookieTierSeparatorTier) {
      content.append(createRookieCareerTierSeparatorLabel(rookieTierSeparatorTier));
    }
  } else {
    // Stats numeric values get their own sizing hook; identity, NA text and
    // rank annotations keep their existing font sizes.
    if (state.activePageView === "stats" && !["AGE", "POS", "TM", "PLAYER", "RK", "index"].includes(column.name)
      && Number.isFinite(toComparableNumber(value))) {
      const statValue = document.createElement("span");
      statValue.className = "stats-table__stat-value";
      statValue.textContent = formatDisplayValue(column.name, value);
      content.append(statValue);
    } else {
      content.textContent = formatDisplayValue(column.name, value);
    }
  }

  td.append(content);
  return td;
}

function getStatsPositionalRank(row, columnName) {
  if (isDataHubWeeklyStatsView()) return state.statsWeeklyPositionalRanks[state.statsWeek]?.get(row)?.[columnName] ?? null;
  if (state.activeCategory === "passing" && columnName === "DP%") {
    return state.statsPassingDpRanksBySeason[state.statsSeason]?.get(row)?.[columnName] ?? null;
  }
  return state.statsPositionalRanksBySeason[state.statsSeason]?.get(row)?.[columnName] ?? null;
}

function createStatsPositionalMetric(row, columnName, value) {
  const rank = getStatsPositionalRank(row, columnName);
  const position = row.POS;
  const metric = document.createElement("span");
  metric.classList.add("stats-position-metric");
  metric.replaceChildren();
  metric.setAttribute("aria-label", `${formatDisplayValue(columnName, value)} ${position} rank ${rank}`);

  const number = document.createElement("span");
  number.className = "stats-position-metric__value stats-table__stat-value";
  number.textContent = formatDisplayValue(columnName, value);
  const annotation = document.createElement("span");
  annotation.className = "stats-position-metric__annotation";
  annotation.setAttribute("aria-hidden", "true");
  const rankPosition = document.createElement("span");
  rankPosition.className = "stats-position-metric__position";
  rankPosition.textContent = position;
  const rankNumber = document.createElement("span");
  rankNumber.className = "stats-position-metric__rank";
  rankNumber.textContent = String(rank);
  const opening = document.createElement("span");
  opening.className = "stats-position-metric__position";
  opening.textContent = "(";
  const closing = document.createElement("span");
  closing.className = "stats-position-metric__position";
  closing.textContent = ")";
  annotation.append(opening, rankPosition, rankNumber, closing);
  metric.append(number, annotation);
  return metric;
}

function createRookieCareerTierSeparatorLabel(tier) {
  const label = document.createElement("span");
  label.className = `stats-table__tier-divider-label stats-table__tier-divider-label--tier-${tier}`;
  label.setAttribute("aria-label", `TIER ${tier}`);

  // Rankings & Career Stats divider label:
  // render only the tier text on the divider; the TIER cell badge carries the
  // tier-specific icon so the divider label stays compact.
  const text = document.createElement("span");
  text.className = "stats-table__tier-divider-text";
  text.textContent = `TIER⌁${tier}`;
  label.append(text);

  return label;
}

function createRookieProspectRankDisplay(row, value) {
  const wrapper = document.createElement("span");
  wrapper.className = "stats-table__rookie-rk";

  // Combined Rookies RK display:
  // main text is OVR-RK; when POS-RK exists, append the requested compact
  // position-qualified rank using hair spaces around the separator.
  const main = document.createElement("span");
  main.className = "stats-table__rookie-rk-main";
  main.textContent = formatCellValue(value);
  wrapper.append(main);

  const position = String(row?.POS || "").trim().toUpperCase();
  const posRank = row?.["POS-RK"];
  if (!isMissingValue(value) && position && !isMissingValue(posRank)) {
    const detail = document.createElement("span");
    detail.className = "stats-table__rookie-rk-pos";
    detail.textContent = `(${position}\u200A·\u200A${formatCellValue(posRank)})`;
    wrapper.append(detail);
  }

  return wrapper;
}

function createRookieTierBadge(value) {
  const tier = getRookieTierStyleLevel(value);
  const badge = document.createElement("span");
  badge.className = `stats-table__rookie-tier-badge stats-table__rookie-tier-badge--tier-${tier}`;
  if (!tier) {
    badge.classList.add("stats-table__rookie-tier-badge--nr");
  }
  badge.setAttribute("aria-label", tier ? `Tier ${tier}` : formatCellValue(value));

  // Rookies TIER badge:
  // use the tier-specific Lucide glyph and render the label as T# in both
  // Rookies subviews while preserving raw data for sorting.
  const iconMarkup = ROOKIE_CAREER_TIER_BADGE_ICONS[tier];
  if (iconMarkup) {
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("focusable", "false");
    icon.classList.add("stats-table__rookie-tier-badge-icon");
    appendDataHubIconMarkup(icon, iconMarkup);
    badge.append(icon);
  }

  const text = document.createElement("span");
  text.className = "stats-table__rookie-tier-badge-text";
  text.textContent = tier
    ? `T${tier}`
    : String(formatCellValue(value)).replace(/^T-?/, "");
  badge.append(text);

  return badge;
}

function createPlayerTriggerButton(row) {
  const playerLabel = formatPlayerColumnDisplayValue(row);
  const opensRookieOwnership = isDataHubRookiesView() && canOpenDataHubOwnership(row);
  const opensGameLogs = !opensRookieOwnership && canOpenDataHubGameLogs(row);
  if (!opensRookieOwnership && !opensGameLogs) {
    const text = document.createElement("span");
    text.className = "stats-player-btn stats-player-btn--static";
    text.textContent = playerLabel;
    return text;
  }

  const button = document.createElement("button");
  button.type = "button";
  button.className = "stats-player-btn";
  button.setAttribute(
    "aria-label",
    opensRookieOwnership
      ? `Open ownership for ${playerLabel}`
      : `Open game logs for ${playerLabel}`,
  );
  button.textContent = playerLabel;
  button.addEventListener("click", () => {
    // Rookies PLAYER trigger:
    // both dedicated rookie subviews open the Ownership pane directly and do
    // not enter the veteran Game Logs/tabbed-modal path below.
    if (opensRookieOwnership) {
      openDataHubRookieOwnership(row, button);
      return;
    }
    openDataHubGameLogs(row, button);
  });
  return button;
}

function formatPlayerColumnDisplayValue(row) {
  const formattedValue = formatCellValue(row?.PLAYER);
  if (!state.isCompactViewport) {
    return formattedValue;
  }

  if (isTradeValuePickRow(row)) {
    return abbreviateTradePickYear(formattedValue);
  }

  return abbreviatePlayerName(formattedValue);
}

function isTradeValuePickRow(row) {
  const meta = row?.__meta || {};
  return meta.tradeEntityType === "pick"
    || meta.pos === "RDP"
    || String(row?.POS || "").trim().toUpperCase() === "RDP";
}

function abbreviateTradePickYear(label) {
  if (isMissingValue(label)) {
    return "NA";
  }

  // Mobile Trade Values pick labels:
  // preserve pick bucket text while shortening a leading four-digit season to
  // YY so "2027 Mid 1st" renders as "27 Mid 1st" instead of "2. Mid 1st".
  return String(label).trim().replace(/^20(\d{2})(?=\s+)/, "$1");
}

function createDataHubTableTeamLogo(value) {
  const teamKey = String(value || "FA").trim().toUpperCase() || "FA";
  if (!teamKey || teamKey === "FA" || isMissingValue(teamKey)) {
    return createDataHubTableTeamFallback("FA");
  }

  // Trade Values sheet-only teams:
  // rookies currently use UD and pick rows use ordinal team placeholders like
  // 1st, so these entries should stay as clean text chips instead of loading
  // NFL logo assets that do not exist for those pseudo-team values.
  if (teamKey === "UD" || /\d+(?:ST|ND|RD|TH)$/.test(teamKey)) {
    return createDataHubTableTeamFallback(teamKey);
  }

  const logo = document.createElement("img");
  logo.className = "team-logo glow";
  logo.src = getDataHubTeamLogoSrc(teamKey);
  logo.alt = teamKey;
  logo.width = 20;
  logo.height = 20;
  logo.loading = "eager";
  logo.decoding = "async";
  logo.addEventListener("error", () => {
    if (logo.isConnected) {
      logo.replaceWith(createDataHubTableTeamFallback(teamKey));
    }
  }, { once: true });
  return logo;
}

function createDataHubTableTeamFallback(teamKey) {
  const fallback = document.createElement("span");
  fallback.className = "stats-table__team-fallback";
  fallback.textContent = teamKey;
  return fallback;
}

function canOpenDataHubGameLogs(rowOrMeta) {
  const meta = rowOrMeta?.__meta || rowOrMeta;
  return Boolean(meta?.hasGameLogsSupport && meta?.playerId && meta.pos !== "RDP");
}

function canOpenDataHubOwnership(rowOrMeta) {
  const meta = rowOrMeta?.__meta || rowOrMeta;
  return Boolean(meta?.playerId && meta.pos !== "RDP");
}

function createFptsChip(value) {
  const chip = document.createElement("span");
  const tier = getFormattingTier(FPTS_COLUMN, value);
  chip.className = `stats-table__fpts-chip stats-table__fpts-chip--tier-${tier}`;
  chip.textContent = formatDisplayValue(FPTS_COLUMN, value);
  return chip;
}

// DataHub POS column badge:
// renders a compact pill-shaped position badge (QB/RB/WR/TE) with a colored
// dot and position text. Used in place of plain text in the POS column for
// both the Stats and Trade Values tables on desktop and mobile.
const POS_BADGE_COLORS = Object.freeze({
  QB: "#ff4187",
  RB: "#06ffa8",
  WR: "#3881ff",
  TE: "#7f2fff",
});

function createPosBadge(posValue) {
  const pos = String(posValue || "").trim().toUpperCase();
  const color = POS_BADGE_COLORS[pos] || "rgba(202, 222, 247, 0.7)";

  const badge = document.createElement("span");
  badge.className = `dh-pos-badge dh-pos-badge--${pos.toLowerCase()}`;

  // Colored dot — matches the badge text color per position spec
  const dot = document.createElement("span");
  dot.className = "dh-pos-badge__dot";
  dot.setAttribute("aria-hidden", "true");
  dot.style.background = color;

  const label = document.createElement("span");
  label.className = "dh-pos-badge__label";
  label.textContent = pos || "—";

  badge.append(dot, label);
  return badge;
}

function isTradeValuesRichColumn(columnName) {
  // Trade Val. & ADP-only annotation scope:
  // add positional ranks to the top-level Trade Values table without changing
  // the separate Rookies Trade Values subview that shares this renderer.
  if (columnName === "1QB ADP" || columnName === "SFLX ADP") {
    return state.activePageView === "adp-values";
  }

  return columnName === "KTC 1QB"
    || columnName === "KTC SFLX"
    || columnName === "1QB DIFF"
    || columnName === "SFLX DIFF";
}

function createTradeValuesRichCell(columnName, row, value) {
  const meta = row.__meta || {};
  const wrapper = document.createElement("span");
  wrapper.className = "trade-value-metric";

  const valueNode = document.createElement("span");
  valueNode.className = "trade-value-metric__value";
  valueNode.textContent = formatDisplayValue(columnName, value);
  wrapper.append(valueNode);

  const annotation = buildTradeValuesAnnotation(columnName, meta);
  if (annotation) {
    wrapper.append(annotation);
  }

  return wrapper;
}

function buildTradeValuesAnnotation(columnName, meta) {
  if (columnName === "KTC 1QB" || columnName === "KTC SFLX") {
    const rank = columnName === "KTC 1QB" ? meta.ktcOneQbRank : meta.ktcSflxRank;
    if (!Number.isFinite(rank)) {
      return null;
    }

    const annotation = document.createElement("span");
    annotation.className = "trade-value-metric__annotation";

    const open = document.createElement("span");
    open.className = "trade-value-metric__annotation-bracket";
    open.textContent = "(";

    const rankNumber = document.createElement("span");
    rankNumber.className = "trade-value-metric__rank-number";
    rankNumber.textContent = String(Math.round(rank));

    const suffix = document.createElement("span");
    suffix.className = "trade-value-metric__rank-suffix";
    suffix.textContent = getDataHubOrdinalSuffix(rank);

    const close = document.createElement("span");
    close.className = "trade-value-metric__annotation-bracket";
    close.textContent = ")";

    annotation.append(open, rankNumber, suffix, close);
    return annotation;
  }

  if (columnName === "1QB ADP" || columnName === "SFLX ADP") {
    const position = String(meta.pos || "").trim().toUpperCase();
    const rank = columnName === "1QB ADP" ? meta.adpOneQbPosRank : meta.adpSflxPosRank;
    if (!position || !Number.isFinite(rank)) {
      return null;
    }

    // Trade Values ADP annotation:
    // append the live format-specific positional rank as `(WR12)` while the
    // base ADP value remains untouched for sorting, filtering, and heat tiers.
    const annotation = document.createElement("span");
    annotation.className = "trade-value-metric__annotation";

    const open = document.createElement("span");
    open.className = "trade-value-metric__annotation-bracket";
    open.textContent = "(";

    const positionRank = document.createElement("span");
    positionRank.className = "trade-value-metric__rank-number";
    positionRank.textContent = `${position}${Math.round(rank)}`;

    const close = document.createElement("span");
    close.className = "trade-value-metric__annotation-bracket";
    close.textContent = ")";

    annotation.append(open, positionRank, close);
    return annotation;
  }

  if (columnName === "1QB DIFF" || columnName === "SFLX DIFF") {
    const winner = columnName === "1QB DIFF" ? meta.diffOneQbWinner : meta.diffSflxWinner;
    if (!winner) {
      return null;
    }

    const suffix = document.createElement("span");
    suffix.className = "trade-value-metric__diff-suffix";
    // Trade Values DIFF suffix:
    // mark the winner source on the suffix itself so CSS can color ADP and
    // KTC independently without affecting the numeric portion of the cell.
    suffix.dataset.diffWinner = winner;
    suffix.textContent = winner;
    return suffix;
  }

  return null;
}

function createEmptyStateRow(columnCount) {
  const tr = document.createElement("tr");
  tr.className = "stats-table__empty-row";

  const td = document.createElement("td");
  td.className = "stats-table__empty-cell";
  td.colSpan = columnCount;
  td.textContent = "No players match the current view.";

  tr.append(td);
  return tr;
}

function applyColumnStyle(cell, column) {
  cell.style.setProperty("--column-width", `${column.width}px`);
}

function getColumnLabel(columnName) {
  const baseLabel = Object.prototype.hasOwnProperty.call(COLUMN_LABELS, columnName)
    ? COLUMN_LABELS[columnName]
    : columnName;

  if (!isDataHubRookiesCareerView()) {
    return baseLabel;
  }

  return baseLabel.replace(/^(pa|ru|rec)/, "");
}

// ---------------------------------------------------------------------------
// Group header row builder
// ---------------------------------------------------------------------------
function buildGroupHeaderRow(columns, groups) {
  const tr = document.createElement("tr");
  void columns;

  groups.forEach((group) => {
    const th = document.createElement("th");
    th.className = "stats-table__group-header-cell";
    th.colSpan = group.columns.length;
    if (group.ariaLabel) {
      th.setAttribute("aria-label", group.ariaLabel);
    }

    const inner = document.createElement("div");
    inner.className = "stats-table__group-header-inner";

    if (group.icon) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", group.iconViewBox || "0 0 24 24");
      svg.setAttribute("aria-hidden", "true");
      svg.setAttribute("focusable", "false");
      svg.classList.add("stats-table__group-header-icon");
      if (group.iconClassName) {
        svg.classList.add(...String(group.iconClassName).split(/\s+/).filter(Boolean));
      }
      if (group.label === "INFO") {
        // INFO group header icon:
        // render-time class keeps every Info group adjustable in CSS without
        // changing each group definition or affecting non-Info group icons.
        svg.classList.add("stats-table__group-header-icon--info");
      }
      if (group.label === "RECEIVING PRODUCTION") {
        // Receiving Production group header icon:
        // gives this specific group label its own responsive CSS hook separate
        // from Receiving Efficiency and generic receiving icons.
        svg.classList.add("stats-table__group-header-icon--receiving-production");
      }
      const groupIconColor = group.groupIconColor || group.iconColor;
      if (groupIconColor) {
        svg.style.setProperty("--group-icon-color", groupIconColor);
      }
      appendDataHubIconMarkup(svg, group.icon);
      inner.append(svg);
    }

    // Icon-only groups:
    // rookie career TM/AGE uses a General icon without repeating the General
    // text label; all regular groups continue to render their visible label.
    if (group.label) {
      const label = document.createElement("span");
      label.textContent = group.label;
      inner.append(label);
    }

    th.append(inner);
    tr.append(th);
  });

  return tr;
}

// ---------------------------------------------------------------------------
// Group separator helpers
// ---------------------------------------------------------------------------
// Compute a Set of column names that begin a new group boundary.
// The first group is skipped because there is no separator before it.
// Used to apply matching left-border classes on column header th and body td
// cells so the visual divider connects to the group header row border above.
function getGroupStartColumnSet(groups) {
  const set = new Set();
  if (!groups || groups.length < 2) return set;
  for (let i = 1; i < groups.length; i++) {
    const group = groups[i];
    if (group.columns && group.columns.length > 0) {
      set.add(group.columns[0]);
    }
  }
  return set;
}

// ---------------------------------------------------------------------------
// Sorting, filtering, and viewport responsiveness
// ---------------------------------------------------------------------------
function getAriaSort(columnName) {
  if (!isSortableColumn(columnName)) {
    return "none";
  }

  if (getActiveSortColumn() !== columnName) {
    return "none";
  }

  return state.sort.direction === "asc" ? "ascending" : "descending";
}

function createDefaultSort(pageView = "stats") {
  const defaultSort = DEFAULT_SORT_BY_VIEW[pageView] || DEFAULT_SORT_BY_VIEW.stats;
  return { ...defaultSort };
}

function createSortIndicatorIcon(columnName) {
  const iconKey = getSortIndicatorIconKey(columnName);
  if (!iconKey) {
    return null;
  }

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.classList.add("stats-table__sort-icon");

  SORT_ICON_PATHS[iconKey].forEach((segment) => {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", segment);
    svg.append(path);
  });

  return svg;
}

function getSortIndicatorIconKey(columnName) {
  if (!isSortableColumn(columnName)) {
    return null;
  }

  if (getActiveSortColumn() !== columnName) {
    return null;
  }

  if (LOWER_IS_BETTER_SORT_COLUMNS.has(columnName)) {
    return state.sort.direction === "asc"
      ? "ArrowDownNarrowWide"
      : "ArrowUpNarrowWide";
  }

  return state.sort.direction === "desc"
    ? "ArrowDownWideNarrow"
    : "ArrowUpWideNarrow";
}

function getInitialSortDirection(columnName) {
  if (TEXT_SORT_COLUMNS.has(columnName) || LOWER_IS_BETTER_SORT_COLUMNS.has(columnName)) {
    return "asc";
  }

  return "desc";
}

function getOppositeSortDirection(direction) {
  return direction === "asc" ? "desc" : "asc";
}

function handleHeaderSort(columnName) {
  applySortColumnCycle(columnName);
}

function applySortColumnCycle(columnName) {
  if (!isSortableColumn(columnName)) {
    return;
  }

  // DataHub table sort cycle:
  // most columns use preferred -> opposite -> reset-to-view-default, while the
  // active view's default column cycles default -> opposite -> default.
  const defaultSort = getActiveDefaultSort(state.activePageView);

  if (columnName === defaultSort.column) {
    if (state.sort.column === columnName && state.sort.direction === defaultSort.direction) {
      state.sort = {
        column: columnName,
        direction: getOppositeSortDirection(defaultSort.direction),
      };
    } else {
      state.sort = defaultSort;
    }
    applySortedRows();
    return;
  }

  if (state.sort.column !== columnName) {
    state.sort = {
      column: columnName,
      direction: getInitialSortDirection(columnName),
    };
  } else if (state.sort.direction === getInitialSortDirection(columnName)) {
    state.sort = {
      column: columnName,
      direction: getOppositeSortDirection(state.sort.direction),
    };
  } else {
    state.sort = defaultSort;
  }

  applySortedRows();
}

function getVisibleRows() {
  const predicate = CATEGORY_FILTERS[state.activeCategory]
    || CATEGORY_FILTERS[getDefaultCategory(state.activePageView)]
    || CATEGORY_FILTERS.overview;
  return state.rows.filter((row) => {
    if (!predicate(row, state)) {
      return false;
    }

    if (state.activePageView === "stats" && !matchesStatsControlFilters(row)) {
      return false;
    }

    if (state.activePageView === "adp-values" && !matchesTradeEntityFilters(row)) {
      return false;
    }

    return true;
  });
}

function matchesStatsControlFilters(row) {
  return matchesStatsQualifierFilter(row) && matchesStatsTeamFilter(row);
}

function matchesStatsQualifierFilter(row) {
  if (state.statsFilters.showAll) {
    return true;
  }

  const qualifierValue = toComparableNumber(row[state.statsFilters.qualifierStat]);
  const thresholdValue = getStatsQualifierOptions().find((option) => option.value === state.statsFilters.qualifierThreshold)?.threshold;

  // The scoring exception applies only to this player's default positional
  // stat and its default minimum. Custom stats and stricter/lower tiers retain
  // their selected filtering behavior; team and position filters still apply.
  const positionalStat = { QB: "paATT", RB: "CAR", WR: "RR", TE: "RR" }[row.POS];
  const defaultThreshold = state.statsSeason === "2026"
    ? get2026QualifierOptions(positionalStat, getStatsTableQualifierWeeks()).find((option) => option.isDefault)?.threshold
    : ({ QB: 200, RB: 100, WR: 220, TE: 220 })[row.POS];
  if (state.statsFilters.qualifierStat === positionalStat && thresholdValue === defaultThreshold
    && hasStatsScoringQualifierException(row, isDataHubWeeklyStatsView() ? 1 : getStatsElapsedWeeks())) return true;

  if (!Number.isFinite(qualifierValue) || !Number.isFinite(thresholdValue)) {
    return false;
  }

  return qualifierValue >= thresholdValue;
}

function matchesStatsTeamFilter(row) {
  const selectedTeams = getSelectedStatsTeams();
  if (!selectedTeams.length) {
    return true;
  }

  return selectedTeams.includes(String(row.TM || "").trim());
}

function matchesTradeEntityFilters(row) {
  const tradeEntityBucket = String(row?.__meta?.tradeEntityBucket || "").trim().toLowerCase();
  if (tradeEntityBucket === "pick") {
    return Boolean(state.tradeEntityFilters.picks);
  }
  if (tradeEntityBucket === "rookie") {
    return Boolean(state.tradeEntityFilters.rookies);
  }
  if (tradeEntityBucket === "vet") {
    return Boolean(state.tradeEntityFilters.vets);
  }
  return true;
}

function matchesSearch(row) {
  const query = state.searchText.trim().toLowerCase();
  if (!query) {
    return true;
  }

  return getActiveColumnSet().some((columnName) => {
    const value = row[columnName];
    return !isMissingValue(value) && String(value).toLowerCase().includes(query);
  });
}

function sortRows(rows) {
  const sortColumn = getActiveSortColumn();
  if (isDataHubRookiesCareerView() && sortColumn === RK_COLUMN) {
    return rows
      .map((row, index) => ({ row, index }))
      .sort((left, right) => {
        const rankResult = compareRookieCareerRankRows(
          left.row,
          right.row,
          state.sort.direction,
        );
        if (rankResult !== 0) {
          return rankResult;
        }

        const posFallback = comparePreparedGridValues(
          toComparableValue(left.row.POS),
          toComparableValue(right.row.POS),
        );
        if (posFallback !== 0) {
          return posFallback;
        }

        return left.index - right.index;
      })
      .map((entry) => entry.row);
  }

  const directionMultiplier = state.sort.direction === "desc" ? -1 : 1;
  const sortableRows = filterRowsForActiveSort(rows, sortColumn);

  return sortableRows
    .map((row, index) => ({
      row,
      index,
      rookieBottomPriority: getRookieSortBottomPriority(row, sortColumn),
      primaryValue: toComparableValue(row[sortColumn]),
      rankValue: sortColumn === "RK" ? null : toComparableValue(row.RK),
      playerValue: toComparableValue(row.PLAYER),
      posValue: toComparableValue(row.POS),
    }))
    .sort((left, right) => {
      const rookieBottomResult = left.rookieBottomPriority - right.rookieBottomPriority;
      if (rookieBottomResult !== 0) {
        return rookieBottomResult;
      }

      const primaryResult = comparePreparedGridValues(left.primaryValue, right.primaryValue);
      if (primaryResult !== 0) {
        return primaryResult * directionMultiplier;
      }

      if (sortColumn !== "RK") {
        const rankFallback = isDataHubRookiesCareerView()
          ? compareRookieCareerRankRows(left.row, right.row, "asc", { includePlayerFallback: false })
          : comparePreparedGridValues(left.rankValue, right.rankValue);
        if (rankFallback !== 0) {
          return rankFallback;
        }
      }

      const playerFallback = comparePreparedGridValues(left.playerValue, right.playerValue);
      if (playerFallback !== 0) {
        return playerFallback;
      }

      const posFallback = comparePreparedGridValues(left.posValue, right.posValue);
      if (posFallback !== 0) {
        return posFallback;
      }

      return left.index - right.index;
    })
    .map((entry) => entry.row);
}

function getRookieSortBottomPriority(row, sortColumn) {
  if (!isDataHubRookiesView()) {
    return 0;
  }

  // Rookies table active-sort bottom-pinning:
  // targets the currently sorted column only, so rows with "-", "NR", or "NA"
  // in that specific stat land below rows that have sortable data. Do not fall
  // back to RK here, because RK should not decide bottom placement for GRD,
  // tYDS, receiving, rushing, market, or any other active sort column.
  if (isRookieBottomSortValue(row?.[sortColumn])) {
    return 1;
  }

  return 0;
}

function isRookieBottomSortValue(value) {
  if (isMissingValue(value)) {
    return true;
  }

  const normalizedValue = String(value ?? "").trim().toUpperCase();
  return normalizedValue === "-" || normalizedValue === "NR" || normalizedValue === "N/A";
}

function compareRookieCareerRankRows(
  leftRow,
  rightRow,
  direction = "asc",
  { includePlayerFallback = true } = {},
) {
  const leftRank = getRookieCareerRankMeta(leftRow);
  const rightRank = getRookieCareerRankMeta(rightRow);

  if (leftRank.isRanked !== rightRank.isRanked) {
    return leftRank.isRanked ? -1 : 1;
  }

  if (leftRank.isRanked && rightRank.isRanked) {
    const rankResult = leftRank.value - rightRank.value;
    if (rankResult !== 0) {
      return direction === "desc" ? -rankResult : rankResult;
    }
  } else {
    const nrYardsResult = compareRookieCareerNrYards(leftRow, rightRow);
    if (nrYardsResult !== 0) {
      return nrYardsResult;
    }
  }

  if (!includePlayerFallback) {
    return 0;
  }

  return comparePreparedGridValues(
    toComparableValue(leftRow?.PLAYER),
    toComparableValue(rightRow?.PLAYER),
  );
}

function getRookieCareerRankMeta(row) {
  const rankNumber = toComparableNumber(row?.RK);
  return {
    isRanked: rankNumber != null,
    value: rankNumber,
  };
}

function compareRookieCareerNrYards(leftRow, rightRow) {
  const leftYards = toComparableNumber(leftRow?.tYDS);
  const rightYards = toComparableNumber(rightRow?.tYDS);

  if (leftYards == null && rightYards == null) {
    return 0;
  }

  if (leftYards == null) {
    return 1;
  }

  if (rightYards == null) {
    return -1;
  }

  return rightYards - leftYards;
}

// Active sort value guard:
// when a column is the selected sort key, rows without a real value in that
// column are removed from the rendered table so NA entries never linger.
function filterRowsForActiveSort(rows, sortColumn) {
  if (isDataHubRookiesView()) {
    return rows;
  }

  return rows.filter((row) => !isMissingValue(row[sortColumn]));
}

function getActiveSortColumn() {
  const columns = getActiveColumnSet();
  if (!columns.includes(state.sort.column) || !isSortableColumn(state.sort.column)) {
    return getActiveDefaultSort(state.activePageView).column;
  }

  return state.sort.column;
}

function getColumnWidth(columnName) {
  const widths = getActiveWidthMap();
  return widths[columnName]
    ?? (state.isCompactViewport ? DEFAULT_COMPACT_COLUMN_WIDTH : DEFAULT_COLUMN_WIDTH);
}

function getActiveWidthMap() {
  // Trade-family table sizing:
  // widen only the market-data schemas so the shorter trade layouts fill more
  // of the grid width while the stats and rookie-career tables keep their
  // existing per-column sizing.
  if (state.activePageView === "adp-values") {
    return state.isCompactViewport ? TRADE_VALUES_MOBILE_COLUMN_WIDTHS : TRADE_VALUES_COLUMN_WIDTHS;
  }

  if (state.activePageView === "rookies-trade") {
    return state.isCompactViewport
      ? ROOKIES_TRADE_MOBILE_COLUMN_WIDTHS
      : ROOKIES_TRADE_COLUMN_WIDTHS;
  }

  if (state.activePageView === "rookies-career") {
    return state.isCompactViewport
      ? ROOKIES_CAREER_MOBILE_COLUMN_WIDTHS
      : ROOKIES_CAREER_COLUMN_WIDTHS;
  }

  return state.isCompactViewport ? MOBILE_COLUMN_WIDTHS : COLUMN_WIDTHS;
}

function isCompactViewport() {
  return window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT}px)`).matches;
}

let resizeFrame = 0;

function handleViewportResize() {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    closeAllDataHubTeamMenus();
    closeAllDataHubStatsSeasonMenus();
    const nextCompact = isCompactViewport();
    if (nextCompact !== state.isCompactViewport) {
      if (!nextCompact && state.isChartModalOpen) {
        closeDataHubChartModal({ restoreFocus: false });
      }
      state.isCompactViewport = nextCompact;
      activeViewLabel.textContent = getActiveViewLabelText();
      renderTable();
    }

    syncDataHubChartUi();
    resizeDataHubHeroCharts();
    updatePageTabsGlint();
  });
}

// ---------------------------------------------------------------------------
// CSV normalization and source parsing
// ---------------------------------------------------------------------------
// Convert source CSV rows into the layout-friendly record shape expected by the
// renderer. Every column in ALL_COLUMNS is populated so the table structure can
// stay stable even when the source file omits optional fields. Derived fields
// like RK / VALUE / ADP / POS·ADP / PPG can override the CSV aliases by using
// the final layout column name directly on the enriched source row.
function normalizeRow(sourceRow) {
  const normalized = {};
  // Table share columns accept both header generations during the workbook
  // update. An explicit new header, including an unavailable cell, wins.
  const shareSource = { ...sourceRow };
  Object.entries(sourceRow).forEach(([header, value]) => {
    const renamedHeader = normalizeSheetHeader(header);
    if (renamedHeader !== header && !(renamedHeader in sourceRow)) shareSource[renamedHeader] = value;
  });
  sourceRow = shareSource;

  for (const columnName of ALL_COLUMNS) {
    if (BLANK_PLACEHOLDER_COLUMNS.has(columnName)) {
      normalized[columnName] = "";
      continue;
    }

    // Keep share percentages in percentage points for sorting and positional
    // ranks as well as display; absent values stay unavailable, valid zero stays zero.
    if (columnName === "RECS%" || /^(pa|ru|rec)?(TDS|YS)%$/.test(columnName)) {
      normalized[columnName] = sanitizeValue(parseDataHubStatValue(columnName, sourceRow[columnName]));
      continue;
    }

    if (sourceRow[columnName] !== undefined) {
      normalized[columnName] = sanitizeValue(sourceRow[columnName]);
      continue;
    }

    const alias = Object.prototype.hasOwnProperty.call(SOURCE_ALIASES, columnName)
      ? SOURCE_ALIASES[columnName]
      : columnName;

    if (alias === null) {
      normalized[columnName] = "NA";
      continue;
    }

    const rawValue = sourceRow[alias];
    normalized[columnName] = sanitizeValue(rawValue);
  }

  // DataHub modal metadata:
  // store the non-display values needed by the game logs modal directly on the
  // row so the table can stay detached from any shared Stats page state.
  normalized.__meta = buildDataHubRowMeta(sourceRow, normalized);

  return normalized;
}

function sanitizeValue(value) {
  const text = typeof value === "string" ? value.trim() : value;
  if (text === "" || text == null || text === "#N/A") {
    return "NA";
  }
  return String(text);
}

function parseCsv(csvText) {
  const rows = [];
  let current = "";
  let row = [];
  let insideQuotes = false;

  for (let index = 0; index < csvText.length; index += 1) {
    const char = csvText[index];
    const nextChar = csvText[index + 1];

    if (char === '"') {
      if (insideQuotes && nextChar === '"') {
        current += '"';
        index += 1;
      } else {
        insideQuotes = !insideQuotes;
      }
      continue;
    }

    if (char === "," && !insideQuotes) {
      row.push(current);
      current = "";
      continue;
    }

    if ((char === "\n" || char === "\r") && !insideQuotes) {
      if (char === "\r" && nextChar === "\n") {
        index += 1;
      }
      row.push(current);
      current = "";
      rows.push(row);
      row = [];
      continue;
    }

    current += char;
  }

  if (current.length > 0 || row.length > 0) {
    row.push(current);
    rows.push(row);
  }

  const [headerRow = [], ...dataRows] = rows;
  const headers = headerRow.map((header) => header.replace(/^\uFEFF/, "").trim());

  return dataRows
    .filter((values) => values.some((value) => value !== ""))
    .map((values) =>
      headers.reduce((record, header, index) => {
        record[header] = values[index] ?? "";
        return record;
      }, {}),
    );
}

// ---------------------------------------------------------------------------
// Cell styling and value formatting
// ---------------------------------------------------------------------------
// Class assignment mirrors the current table styling system. This deliberately
// uses plain column/value/row inputs instead of old grid-library style params
// so future agents can read it as custom renderer logic, not adapter code.
function getCellClassNames(columnName, value, row = null) {
  const classes = ["dh-grid-cell"];

  if (columnName === PLAYER_COLUMN) {
    classes.push("player-cell");
  } else {
    classes.push("center-cell");
  }

  if (BLANK_PLACEHOLDER_COLUMNS.has(columnName)) {
    classes.push("plain-cell", "blank-placeholder-cell");
    return classes;
  }

  const missingValue = isMissingValue(value);

  if (!isFormattedDataHubColumn(columnName)) {
    classes.push("plain-cell");
  } else {
    classes.push("formatted-cell");
  }

  if (missingValue) {
    classes.push("na-cell");
    return classes;
  }

  if (columnName === FPTS_COLUMN) {
    classes.push("fpts-cell", `fpts-cell--tier-${getFormattingTier(columnName, value)}`);
    return classes;
  }

  // Rookie tier column:
  // use the explicit rookie tier palette instead of percentile-based heat so
  // each tier number keeps one stable color in both rookies subviews.
  if (columnName === "TIER" && isDataHubRookiesView()) {
    const rookieTierStyle = getRookieTierStyleLevel(value);
    classes.push("heat-cell", "heat-cell--rookie-tier", `heat-cell--tier-${rookieTierStyle}`);
    return classes;
  }

  // Rookie GRD column:
  // color grade cells from the row's TIER value so prospect grade values share
  // the same table-specific tier palette as their tier label.
  if (columnName === "GRD" && isDataHubRookiesView()) {
    const rookieTierStyle = getRookieTierStyleLevel(row?.TIER);
    classes.push("heat-cell", "heat-cell--rookie-tier", `heat-cell--tier-${rookieTierStyle}`);
    return classes;
  }

  // Rookie draft columns:
  // RD & PK# and OVR_PK use their own draft position values for conditional
  // formatting, but render through the same fixed 1-8 color palette as TIER so
  // draft capital reads consistently across both rookies subviews.
  if (ROOKIE_DRAFT_COLUMNS.has(columnName) && isDataHubRookiesView()) {
    const rookieDraftStyle = getRookieDraftStyleLevel(columnName, value);
    classes.push("heat-cell", "heat-cell--rookie-tier", `heat-cell--tier-${rookieDraftStyle}`);
    return classes;
  }

  if (isFormattedDataHubColumn(columnName)) {
    const family = getFormattingFamily(columnName);
    const tier = getFormattingTier(columnName, value);
    classes.push("heat-cell", `heat-cell--${family}`, `heat-cell--tier-${tier}`);
  }

  return classes;
}

function getRookieDraftStyleLevel(columnName, value) {
  if (isMissingValue(value) || String(value).trim() === "--") {
    return 0;
  }

  // RD & PK# values are stored like "1.03"; the round prefix maps directly to
  // the TIER palette level so first-round picks get the best tier color.
  if (columnName === "RD & PK#") {
    const roundMatch = String(value).trim().match(/\d+/);
    if (!roundMatch) {
      return 0;
    }
    return clamp(Number.parseInt(roundMatch[0], 10), 1, 8);
  }

  // OVR_PK values are absolute draft picks. Bucket them by 32-pick NFL rounds
  // so the column uses the same 1-8 color scale as RD & PK# and TIER.
  const overallPick = toComparableNumber(value);
  if (overallPick == null || overallPick <= 0) {
    return 0;
  }
  return clamp(Math.ceil(overallPick / 32), 1, 8);
}

function formatCellValue(value) {
  return isMissingValue(value) ? (isDataHubRookiesView() ? "-" : "NA") : value;
}

function getRookieTierStyleLevel(value) {
  const numericTier = toComparableNumber(value);
  if (numericTier != null && numericTier >= 1 && numericTier <= 8) {
    return Math.round(numericTier);
  }

  const match = String(value ?? "").match(/\d+/);
  if (!match) {
    return 0;
  }

  const parsedTier = Number.parseInt(match[0], 10);
  return parsedTier >= 1 && parsedTier <= 8 ? parsedTier : 0;
}

function formatDisplayValue(columnName, value, statsCategory = state.activePageView === "stats" ? state.activeCategory : null) {
  // Stat Matchups can format a season stat using its table category even
  // when the user opened Compare from another part of Data Hub.
  const category2026 = state.statsSeason === "2026" ? statsCategory : null;
  // 2026 QB Stats: AY/A is a source-backed rate; round only its display.
  if (columnName === "AY/A" && category2026 === "passing") {
    const numericValue = toComparableNumber(value);
    return numericValue == null ? formatCellValue(value) : numericValue.toFixed(2);
  }
  if (BLANK_PLACEHOLDER_COLUMNS.has(columnName)) {
    return "";
  }

  // DataHub table display rules: round these exact stats across every table
  // where present, without changing the numeric source used for sorting/heat.
  if (["RZ Att", "GL Att", "YBC", "IMP/G", "CPOE", "TD(t)"].includes(columnName)) {
    const numericValue = toComparableNumber(value);
    if (numericValue == null) return formatCellValue(value);
    if (columnName === "CPOE") {
      const formatted = `${numericValue.toFixed(1)}%`;
      return numericValue > 0 ? `+${formatted}` : formatted;
    }
    return numericValue.toFixed(0);
  }

  if (columnName === FPTS_COLUMN) {
    const numericValue = toComparableNumber(value);
    return numericValue == null ? formatCellValue(value) : numericValue.toFixed(1);
  }

  // Share columns always show the renamed percentage units, including the
  // Overview TDS% and W/T RECS% columns; use their supplied source percentages.
  if (columnName === "RECS%" || /^(pa|ru|rec)?(TDS|YS)%$/.test(columnName)) {
    // normalizeRow has already converted fractions; do not rescale a 1% share.
    const numericValue = toComparableNumber(value);
    return numericValue == null ? formatCellValue(value) : formatDataHubPercentage(numericValue);
  }

  // New QB table fields use the Game Logs parsing/formatting contract, keeping
  // missing cells unavailable and underlying DH values unrounded for sorting.
  if (category2026 === "passing" && ["EPA", "DB", "BLTZ%", "TmPa%", "CAR/G"].includes(columnName)) {
    const numericValue = ["BLTZ%", "TmPa%"].includes(columnName)
      ? parseDataHubStatValue(columnName, value) : toComparableNumber(value);
    if (numericValue == null) return formatCellValue(value);
    if (columnName === "EPA") return formatDataHubSignedEpaValue(numericValue);
    if (columnName === "DB") return numericValue.toFixed(0);
    if (columnName.endsWith("%")) return formatDataHubPercentage(numericValue);
    return numericValue.toFixed(1);
  }

  // DataHub 2026 Rushing table: per-game /G and YPG columns display one
  // decimal place. Keep the unrounded source for sorting/heat tiers and preserve NA.
  if (category2026 === "rushing" && (columnName.endsWith("/G") || columnName.endsWith("YPG"))) {
    const numericValue = toComparableNumber(value);
    return numericValue == null ? formatCellValue(value) : numericValue.toFixed(1);
  }

  // RB receiving rates keep the workbook's units: TPRR is a decimal ratio,
  // and YACR is yards per reception. Shares are formatted above for every view.
  if (category2026 === "rushing" && ["TPRR", "YACR"].includes(columnName)) {
    const numericValue = parseDataHubStatValue(columnName, value);
    if (numericValue == null) return formatCellValue(value);
    return numericValue.toFixed(columnName === "TPRR" ? 3 : 1);
  }

  // W/T Stats uses DH units without rounding the stored sorting/rank values.
  // Route/reception ratios retain three decimals; yards/per-game values retain tenths.
  if (category2026 === "receiving" && ["TS%", "AY%", "TPRR", "1DRR", "recIMP/R", "recYPG", "TGT/G", "REC/G", "YACR", "AY/Tgt"].includes(columnName)) {
    const numericValue = parseDataHubStatValue(columnName, value);
    if (numericValue == null) return formatCellValue(value);
    if (["TS%", "AY%"].includes(columnName)) return formatDataHubPercentage(numericValue);
    if (["TPRR", "1DRR", "recIMP/R"].includes(columnName)) return numericValue.toFixed(3);
    if (["recYPG", "TGT/G", "REC/G", "YACR", "AY/Tgt"].includes(columnName)) return numericValue.toFixed(1);
  }

  // Rookie GRD display:
  // targets the rookies career/trade grade column and keeps grade precision
  // stable across source CSVs. RB/WT career files store whole-number grades,
  // so render numeric grades with one decimal to match Overview and Passing.
  if (columnName === "GRD" && isDataHubRookiesView()) {
    const numericValue = toComparableNumber(value);
    return numericValue == null ? formatCellValue(value) : numericValue.toFixed(1);
  }

  const formattedValue = formatCellValue(value);

  // Rookie tier display:
  // keep the stored value numeric for sorting/filtering, but render the table
  // value with the requested T- prefix in both rookies subviews.
  if (columnName === "TIER" && isDataHubRookiesView() && !isMissingValue(value)) {
    return `T-${formattedValue}`;
  }

  if (columnName !== PLAYER_COLUMN || !state.isCompactViewport) {
    return formattedValue;
  }

  return abbreviatePlayerName(formattedValue);
}

function abbreviatePlayerName(name) {
  if (isMissingValue(name)) {
    return "NA";
  }

  const parts = String(name).trim().split(/\s+/);
  if (parts.length < 2) {
    return String(name);
  }

  const [first, ...rest] = parts;
  return `${first.charAt(0)}. ${rest.join(" ")}`;
}

function buildColumnFormatting(rows) {
  const formatting = Object.create(null);
  const columns = getActiveColumnSet();

  columns.forEach((columnName) => {
    if (!isFormattedDataHubColumn(columnName)) {
      return;
    }

    const values = rows
      .map((row) => toComparableNumber(row[columnName]))
      .filter((numericValue) => numericValue != null);

    if (!values.length) {
      return;
    }

    formatting[columnName] = createColumnMetric(values, columnName);
  });

  return formatting;
}

function createColumnMetric(values, columnName) {
  const sorted = [...values].sort((left, right) => left - right);
  const isInverted = INVERTED_COLUMNS.has(columnName);
  const limitedSorted = sorted.length > FORMATTING_TOP_RANGE_LIMIT
    ? (isInverted
      ? sorted.slice(0, FORMATTING_TOP_RANGE_LIMIT)
      : sorted.slice(sorted.length - FORMATTING_TOP_RANGE_LIMIT))
    : sorted;
  const floorValue = limitedSorted.length
    ? (isInverted ? limitedSorted[limitedSorted.length - 1] : limitedSorted[0])
    : null;

  return {
    sorted: limitedSorted,
    isFlat: limitedSorted[0] === limitedSorted[limitedSorted.length - 1],
    isInverted,
    floorValue,
  };
}

function getFormattingTier(columnName, value) {
  const metric = state.columnFormatting[columnName];
  const numericValue = toComparableNumber(value);

  if (!metric || numericValue == null) {
    return 0;
  }

  // Apply the best-160 floor before flat-column handling so worse values
  // always stay in tier 0, even when all retained values are tied.
  if (
    metric.floorValue != null
    && (
      (metric.isInverted && numericValue > metric.floorValue)
      || (!metric.isInverted && numericValue < metric.floorValue)
    )
  ) {
    return 0;
  }

  // Preserve the existing fallback for columns whose retained values are equal.
  if (metric.isFlat) {
    return 2;
  }

  const clampedValue = metric.floorValue == null
    ? numericValue
    : (metric.isInverted
      ? Math.min(numericValue, metric.floorValue)
      : Math.max(numericValue, metric.floorValue));
  const percentile = getPercentileRank(metric.sorted, clampedValue);
  const normalized = metric.isInverted
    ? 1 - percentile
    : percentile;

  // Equality belongs to the higher tier, matching the requested cutoffs.
  return FORMATTING_PERCENTILE_CUTOFFS.reduce(
    (tier, cutoff) => tier + Number(normalized >= cutoff),
    0,
  );
}

function getRookieCareerFormattingFamily(columnName) {
  if (!isDataHubRookiesCareerView()) {
    return null;
  }

  // Rankings & Career Stats group heat:
  // resolve the active column group before choosing a CSS family so Overview,
  // Passing, Rushing, Receiving, and supporting groups no longer reuse one
  // generic heat color scale.
  const group = getActiveColumnGroups().find((groupConfig) =>
    groupConfig.formatFamily && groupConfig.columns.includes(columnName),
  );
  return group?.formatFamily || null;
}

function getFormattingFamily(columnName) {
  const rookieCareerFamily = getRookieCareerFormattingFamily(columnName);
  if (rookieCareerFamily) {
    return rookieCareerFamily;
  }

  // Stats CSTY% uses the Trade Values DIFF violet scale, separate from the
  // default heat palette, while its higher-is-better tier direction stays intact.
  if (state.activePageView === "stats" && columnName === "CSTY%") {
    return "diff";
  }

  if (NEUTRAL_COLUMNS.has(columnName)) {
    return "neutral";
  }

  if (PPG_COLUMNS.has(columnName)) {
    return "ppg";
  }

  if (isDataHubTradeFamilyView()) {
    if (KTC_COLUMNS.has(columnName)) {
      return "ktc";
    }
    if (ADP_COLUMNS.has(columnName)) {
      return "adp";
    }
    if (DIFF_COLUMNS.has(columnName)) {
      return "diff";
    }
  }

  return "heat";
}

function getPercentileRank(sortedValues, value) {
  if (sortedValues.length <= 1) {
    return 0.5;
  }

  const upperIndex = upperBound(sortedValues, value) - 1;
  return clamp(upperIndex / (sortedValues.length - 1), 0, 1);
}

function upperBound(values, target) {
  let low = 0;
  let high = values.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (values[middle] <= target) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return low;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function comparePreparedGridValues(valueA, valueB) {
  const aMissing = valueA == null;
  const bMissing = valueB == null;

  if (aMissing && bMissing) {
    return 0;
  }

  if (aMissing) {
    return 1;
  }

  if (bMissing) {
    return -1;
  }

  if (typeof valueA === "number" && typeof valueB === "number") {
    return valueA - valueB;
  }

  return GRID_TEXT_COLLATOR.compare(String(valueA), String(valueB));
}

function toComparableValue(value) {
  if (isMissingValue(value)) {
    return null;
  }

  const raw = String(value).trim();
  const parsedNumber = toComparableNumber(raw);

  if (parsedNumber != null) {
    return parsedNumber;
  }

  return raw.toUpperCase();
}

function toComparableNumber(value) {
  if (isMissingValue(value)) {
    return null;
  }

  const normalized = String(value).trim().replace(/,/g, "").replace(/%$/g, "");
  const parsedNumber = Number(normalized);

  if (Number.isNaN(parsedNumber)) {
    return null;
  }

  return parsedNumber;
}

function isMissingValue(value) {
  return value == null || value === "" || value === "NA" || value === "#N/A";
}

function showOverlay({ title, description, showActions = false }) {
  overlayTitle.textContent = title;
  overlayDescription.textContent = description;
  overlayActions.hidden = !showActions;
  overlay.classList.remove("is-hidden");
}

function hideOverlay() {
  overlay.classList.add("is-hidden");
}

// ---------------------------------------------------------------------------
// DataHub game logs modal subsystem
// ---------------------------------------------------------------------------
// This block recreates the Stats-page game logs experience inside DataHub only.
// It owns the modal data flow, rendering, and behavior locally so DataHub never
// relies on shared Stats/app.js wiring at runtime.
const DATAHUB_SLEEper_API_BASE = "https://api.sleeper.app/v1";
const DATAHUB_GAME_LOGS_YEAR = "2025";
const DATAHUB_MAX_WEEKS = 18;
const DATAHUB_TEAM_LOGO_KEY_MAP = Object.freeze({
  WSH: "was",
  WAS: "was",
  JAC: "jax",
  JAX: "jax",
  LA: "lar",
});
const DATAHUB_CAREER_STATS_CSV_PATH = "../data/NFL16-25/NFL-PlayerData_16-25.csv";
// Career advanced fields are source-backed for 2025/2026 only. Historical
// target/reception/carry per-game rates are calculated for older seasons only.
const DATAHUB_CAREER_ADVANCED_STATS = new Set(["TS%", "TPRR", "YPRR", "SNP%", "MTF/A", "YCO/A", "EXPLSV%", "CPOE", "EPA", "EPA/DB"]);
const DATAHUB_CAREER_PER_GAME_TOTALS = Object.freeze({ "TGT/G": "TGT", "REC/G": "REC", "CAR/G": "CAR" });
// Game Logs Career tiers 5 through 1 use inclusive positional-rank limits.
// WR has wider intervals; QB/RB/TE share limits, with worse ranks in tier 0.
const DATAHUB_CAREER_FORMATTING_RANK_CUTOFFS = Object.freeze([6, 12, 18, 24, 36]);
const DATAHUB_CAREER_FORMATTING_WR_RANK_CUTOFFS = Object.freeze([12, 24, 36, 48, 60]);
const DATAHUB_CAREER_GROUP_ICONS = Object.freeze({
  // DataHub game logs Career table:
  // local group icon markup keeps the self-contained modal independent from
  // app.js while preserving the same stat-section visual language.
  season: {
    color: "#888bff",
    markup: '<path d="M11.5 21h-5.5a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v6" /><path d="M16 3v4" /><path d="M8 3v4" /><path d="M4 11h16" /><path d="M15 19l2 2l4 -4" />',
  },
  "fantasy-points": {
    color: "#dfc689",
    filled: true,
    markup: '<path d="M19 19h-14c-.5 0 -.9 -.3 -1 -.8l-2 -10c0 -.4 .1 -.8 .5 -1.1c.4 -.2 .8 -.2 1.1 0l4.1 3.3l3.4 -5.1c.4 -.6 1.3 -.6 1.7 0l3.4 5.1l4.1 -3.3c.3 -.3 .8 -.3 1.1 0c.4 .2 .5 .6 .5 1.1l-2 10c0 .5 -.5 .8 -1 .8z" />',
  },
  "points-per-game": {
    color: "#a8ceff",
    markup: '<path d="M12 6l4 6l5 -4l-2 10h-14l-2 -10l5 4l4 -6" />',
  },
  passing: {
    color: "#fd8787",
    markup: '<circle cx="12" cy="12" r="10" /><line x1="22" x2="18" y1="12" y2="12" /><line x1="6" x2="2" y1="12" y2="12" /><line x1="12" x2="12" y1="6" y2="2" /><line x1="12" x2="12" y1="22" y2="18" />',
  },
  rushing: {
    color: "#1cffd3",
    markup: CURRENT_ADV_RUSHING_GROUP_ICON,
  },
  receiving: {
    color: "#4289ff",
    markup: CURRENT_RECEIVING_GROUP_ICON,
  },
  total: {
    color: "#8454ff",
    markup: CURRENT_OVERVIEW_STATS_GROUP_ICON,
  },
});
const DATAHUB_CAREER_WR_TE_SECTIONS = Object.freeze([
  { id: "season", label: "SEASON", tone: "season", stats: ["SZN", "TM", "G"] },
  { id: "fantasy", label: "FANTASY", tone: "fantasy", stats: ["FPTS", "PPG"] },
  // WR/TE Career receiving order uses abbreviated TD/YDS/YPG display labels.
  { id: "receiving", label: "RECEIVING", tone: "receiving", stats: ["TGT", "TS%", "TPRR", "TGT/G", "REC", "REC/G", "recTD", "recYDS", "YPR", "YPRR", "recYPG"] },
  { id: "rushing", label: "RUSHING", tone: "rushing", stats: ["CAR", "ruYDS", "YPC", "ruTD", "ruYPG"] },
  { id: "total", label: "TOTAL", tone: "total", stats: ["ttlYDS", "ttlTD"] },
]);
const DATAHUB_CAREER_STAT_SECTIONS_BY_POS = Object.freeze({
  QB: Object.freeze([
    { id: "season", label: "SEASON", tone: "season", stats: ["SZN", "TM", "G"] },
    { id: "fantasy", label: "FANTASY", tone: "fantasy", stats: ["FPTS", "PPG"] },
    { id: "passing", label: "PASSING", tone: "passing", stats: ["CMP", "paATT", "CMP%", "paYDS", "paTD", "INT", "paYPG", "CPOE", "EPA", "EPA/DB"] },
    { id: "rushing", label: "RUSHING", tone: "rushing", stats: ["CAR", "ruYDS", "YPC", "ruTD", "ruYPG"] },
    { id: "total", label: "TOTAL", tone: "total", stats: ["ttlYDS", "ttlTD"] },
  ]),
  RB: Object.freeze([
    { id: "season", label: "SEASON", tone: "season", stats: ["SZN", "TM", "G"] },
    { id: "fantasy", label: "FANTASY", tone: "fantasy", stats: ["FPTS", "PPG"] },
    // Only RB Career gets the expanded rushing order; QB/WR/TE keep theirs.
    { id: "rushing", label: "RUSHING", tone: "rushing", stats: ["SNP%", "CAR", "ruYDS", "YPC", "ruTD", "ruYPG", "CAR/G", "MTF/A", "YCO/A", "EXPLSV%"] },
    { id: "receiving", label: "RECEIVING", tone: "receiving", stats: ["TGT", "REC", "recYDS", "YPR", "recTD", "recYPG"] },
    { id: "total", label: "TOTAL", tone: "total", stats: ["ttlYDS", "ttlTD"] },
  ]),
  WR: DATAHUB_CAREER_WR_TE_SECTIONS,
  TE: DATAHUB_CAREER_WR_TE_SECTIONS,
});
const DATAHUB_STATS_KEY_SECTIONS = [
  {
    id: "fantasy",
    label: "Fantasy",
    tone: "all",
    items: [
      { abbr: "FPOE", desc: "Fantasy Points Over Expected" },
      { abbr: "FPTS", desc: "Fantasy Points (PPR)" },
      { abbr: "PPG", desc: "Points Per Game" },
    ],
  },
  {
    id: "passing",
    label: "Passing",
    tone: "passing",
    items: [
      { abbr: "CMP", desc: "Completions" },
      { abbr: "CMP%", desc: "Completion Percentage" },
      { abbr: "CPOE", desc: "Completion Percentage Over Expected" },
      { abbr: "EPA/DB", desc: "Expected Points Added per Dropback" },
      { abbr: "INT", desc: "Interceptions" },
      { abbr: "pa1D", desc: "Passing First Downs" },
      { abbr: "paATT", desc: "Passing Attempts" },
      { abbr: "paRTG", desc: "Passer Rating" },
      { abbr: "paTD", desc: "Passing Touchdowns" },
      { abbr: "paYDS", desc: "Passing Yards" },
      { abbr: "pIMP", desc: "Passing Impact Plays" },
      { abbr: "pIMP/A", desc: "Passing Impact per Attempt" },
      { abbr: "PRS%", desc: "Pressure Rate" },
      { abbr: "SAC", desc: "Sacks Taken" },
      { abbr: "TTT", desc: "Time to Throw" },
    ],
  },
  {
    id: "rushing",
    label: "Rushing",
    tone: "rushing",
    items: [
      { abbr: "CAR", desc: "Carries" },
      { abbr: "ELU", desc: "Elusiveness Rating" },
      { abbr: "EXPLSV%", desc: "Explosive Rush Rate" },
      { abbr: "MTF", desc: "Missed Tackles Forced" },
      { abbr: "MTF/A", desc: "Missed Tackles per Attempt" },
      { abbr: "ru1D", desc: "Rushing First Downs" },
      { abbr: "ruTD", desc: "Rushing Touchdowns" },
      { abbr: "ruTDS%", desc: "Rushing Touchdown Share" },
      { abbr: "ruYS%", desc: "Rushing Yard Share" },
      { abbr: "ruYDS", desc: "Rushing Yards" },
      { abbr: "YCO", desc: "Yards After Contact" },
      { abbr: "YCO/A", desc: "Yards After Contact per Attempt" },
      { abbr: "YPC", desc: "Yards per Carry" },
    ],
  },
  {
    id: "receiving",
    label: "Receiving",
    tone: "receiving",
    items: [
      { abbr: "1DRR", desc: "First Downs per Route Run" },
      // Current WR/TE additions are documented in DataHub's own modal key.
      { abbr: "10+ Tgt", desc: "10+ Yard Targets" },
      { abbr: "AY%", desc: "Air Yards Share" },
      { abbr: "AY/Tgt", desc: "Air Yards per Target" },
      { abbr: "REC", desc: "Receptions" },
      { abbr: "REC/G", desc: "Receptions per Game" },
      { abbr: "rec1D", desc: "Receiving First Downs" },
      { abbr: "recTD", desc: "Receiving Touchdowns" },
      { abbr: "recYDS", desc: "Receiving Yards" },
      // Explain the expanded RB receiving columns in this page's modal key.
      { abbr: "recYPG", desc: "Receiving Yards per Game" },
      { abbr: "RECS%", desc: "Receptions Market Share" },
      { abbr: "recYS%", desc: "Receiving Yard Share" },
      { abbr: "recTDS%", desc: "Receiving Touchdown Share" },
      { abbr: "RR", desc: "Routes Run" },
      { abbr: "RZ Tgt", desc: "Red Zone Targets" },
      { abbr: "TGT", desc: "Targets" },
      { abbr: "TGT/G", desc: "Targets per Game" },
      { abbr: "TPRR", desc: "Targets per Route Run" },
      { abbr: "TS%", desc: "Target Share" },
      { abbr: "YAC", desc: "Yards After Catch" },
      { abbr: "YACR", desc: "Yards After Catch per Reception" },
      { abbr: "YPR", desc: "Yards per Reception" },
      { abbr: "YPRR", desc: "Yards per Route Run" },
    ],
  },
  {
    id: "general",
    label: "General",
    tone: "all",
    items: [
      { abbr: "ADP", desc: "Average Draft Position" },
      { abbr: "AGE", desc: "Player Age" },
      // DataHub Game Logs key mirrors the page key's concise definitions.
      { abbr: "CL", desc: "Ceiling · AVG of Top 3 Games" },
      { abbr: "CSTY%", desc: "Consistency Rate" },
      { abbr: "FUM", desc: "Fumbles Lost" },
      { abbr: "G", desc: "Games Played" },
      { abbr: "IMP", desc: "Impact Plays" },
      { abbr: "IMP/G", desc: "Impact Plays per Game" },
      { abbr: "IMP/OPP", desc: "Impact per Opportunity" },
      { abbr: "POS", desc: "Position" },
      { abbr: "POS·ADP", desc: "Positional ADP" },
      { abbr: "RK", desc: "Overall Rank" },
      { abbr: "SNP%", desc: "Snap Share" },
      { abbr: "TM", desc: "Team" },
      { abbr: "VALUE", desc: "Trade Value" },
      { abbr: "YDS(t)", desc: "Total Yards" },
      { abbr: "YPG(t)", desc: "Yards per Game (Total)" },
      { abbr: "TDS%", desc: "Touchdown Share" },
      { abbr: "TD(t)", desc: "Total Touchdowns" },
      { abbr: "YS%", desc: "Yard Share" },
    ],
  },
];
const DATAHUB_PLAYER_STAT_HEADER_MAP = {
  // NFL total touchdowns reads the exact source field; Career tTD/ttlTD keeps
  // its separate contract and cannot substitute for a missing sheet total.
  "TD(t)": "td_total",
  // Renamed total/rushing shares remain source-backed. Receiving shares below
  // retain rec_yms/rec_tms so existing Season and radar rank consumers agree.
  "TDS%": "tds_pct",
  "YS%": "ys_pct",
  "ruTDS%": "rush_tms",
  "ruYS%": "rush_yms",
  "paTDS%": "pass_tms",
  "paYS%": "pass_yms",
  paATT: "pass_att",
  CMP: "pass_cmp",
  "CMP PCT": "cmp_pct",
  "CMP%": "cmp_pct",
  paYDS: "pass_yd",
  paTD: "pass_td",
  pa1D: "pass_fd",
  // DataHub 2026 QB Game Logs: the weekly CSV and DH use these exact headers.
  // Keep their internal keys available to the weekly table and season footer.
  EPA: "epa",
  "EPA/DB": "epa_per_db",
  CPOE: "cpoe",
  "BLTZ%": "blitz_pct",
  DB: "dropbacks",
  "TmPa%": "team_pass_pct",
  "DP%": "dp_pct",
  // QB 2026 Weekly/Season values read AYA directly, displaying AY/A.
  AYA: "adjusted_ypa",
  "IMP/G": "imp_per_g",
  paRTG: "pass_rtg",
  pIMP: "pass_imp",
  "pIMP/A": "pass_imp_per_att",
  INT: "pass_int",
  SAC: "pass_sack",
  TTT: "ttt",
  "PRS%": "prs_pct",
  CAR: "rush_att",
  ruYDS: "rush_yd",
  YPC: "ypc",
  ruTD: "rush_td",
  ru1D: "rush_fd",
  MTF: "mtf",
  ELU: "elu",
  RYOE: "ryoe",
  // DataHub 2026 RB Game Logs: preserve the WK/DH source headers for weekly
  // rushing values; the table uses middle dots for the two attempt labels.
  "RYOE/A": "ryoe_per_att",
  "RZ Att": "rz_att",
  "GL Att": "gl_att",
  // DataHub 2026 RB Season view: parse these exact DH totals and rates so
  // season values and positional ranks use the same source data.
  YBC: "rush_ybc",
  "YBC/A": "ybc_per_att",
  "CAR/G": "car_per_g",
  "TGT/G": "tgt_per_g",
  // Current receiving tables and Season views use the DH rate directly.
  "REC/G": "rec_per_g",
  YCO: "rush_yac",
  "YCO/A": "yco_per_att",
  "ExplRu%": "expl_ru_pct",
  "EXPLSV%": "expl_ru_pct",
  "MTF/A": "mtf_per_att",
  TGT: "rec_tgt",
  REC: "rec",
  recYDS: "rec_yd",
  recTD: "rec_td",
  rec1D: "rec_fd",
  YAC: "rec_yar",
  // 2026 RB receiving rates come directly from DH/WK for both modal views.
  YACR: "rec_yacr",
  TPRR: "tprr",
  // W/T RECS% reads its exact DH/WK source column for values and ranks.
  "RECS%": "recs_pct",
  "recYS%": "rec_yms",
  // W/T DH/WK headers are parsed directly for weekly/Season values and ranks.
  "recTDS%": "rec_tms",
  "10+ Tgt": "tgt_10_plus",
  "AY/Tgt": "ay_per_tgt",
  YPR: "ypr",
  RR: "rr",
  "RZ Tgt": "rz_tgt",
  "TS%": "ts_per_rr",
  "CSTY%": "csty_pct",
  YPRR: "yprr",
  "1DRR": "first_down_rec_rate",
  IMP: "imp",
  FUM: "fum",
  SNP: "snp",
  "SNP%": "snp_pct",
  "YDS(t)": "yds_total",
  FPOE: "fpoe",
  aFPOE: "fpoe",
  CL: "ceiling",
  "YPG(t)": "ypg",
  paYPG: "pa_ypg",
  ruYPG: "ru_ypg",
  recYPG: "rec_ypg",
  "AY%": "ay_pct",
  PROJ: "proj",
  FPT_PPR: "fpt_ppr",
  FPTS_PPR: "fpt_ppr",
};
const DATAHUB_WEEKLY_META_HEADER_MAP = {
  VS: "opponent",
  vsRK: "opponent_rank",
};
// DataHub Performance uses the same top-first, clockwise position axes as
// the comparison Season radar. The 13-axis QB/RB bundles stay page-local.
const DATAHUB_RADAR_STATS_CONFIG = {
  QB: {
    stats: ["fpts", "ppg", "cmp_pct", "pass_rtg", "imp", "epa_per_db", "cpoe", "ttt", "pass_yd", "rush_yd", "team_pass_pct", "csty_pct", "ceiling"],
    labels: ["FPTS", "PPG", "CMP%", "paRTG", "IMP(TD+1D)", "EPA/DB", "CPOE", "TTT", "paYDS", "ruYDS", "TmPa%", "CSTY%", "CL"],
    maxRank: 36,
  },
  RB: {
    stats: ["fpts", "ppg", "snp_pct", "ypc", "imp", "expl_ru_pct", "mtf_per_att", "yco_per_att", "ts_per_rr", "yprr", "yds_total", "csty_pct", "ceiling"],
    labels: ["FPTS", "PPG", "SNP%", "YPC", "IMP(TD+1D)", "EXPLSV%", "MTF/A", "YCO/A", "TS%", "YPRR", "YDS(t)", "CSTY%", "CL"],
    maxRank: 48,
  },
  WR: {
    stats: ["fpts", "ppg", "yds_total", "imp", "rec_tgt", "ts_per_rr", "rec", "yprr", "rec_yar", "rec_yms", "csty_pct", "ceiling"],
    labels: ["FPTS", "PPG", "YDS(t)", "IMP(TD+1D)", "TGT", "TS%", "REC", "YPRR", "YAC", "recYS%", "CSTY%", "CL"],
    maxRank: 72,
  },
  TE: {
    stats: ["fpts", "ppg", "yds_total", "imp", "rec_tgt", "ts_per_rr", "rec", "yprr", "rec_yar", "rec_yms", "csty_pct", "ceiling"],
    labels: ["FPTS", "PPG", "YDS(t)", "IMP(TD+1D)", "TGT", "TS%", "REC", "YPRR", "YAC", "recYS%", "CSTY%", "CL"],
    maxRank: 24,
  },
};
const DATAHUB_SZN_PROGRESS_THRESHOLDS = {
  QB: [
    { rank: 1, pct: 100 },
    { rank: 13, pct: 75 },
    { rank: 26, pct: 50 },
    { rank: 39, pct: 25 },
    { rank: 53, pct: 0 },
  ],
  RB: [
    { rank: 1, pct: 100 },
    { rank: 16, pct: 75 },
    { rank: 32, pct: 50 },
    { rank: 48, pct: 25 },
    { rank: 65, pct: 0 },
  ],
  WR: [
    { rank: 1, pct: 100 },
    { rank: 24, pct: 75 },
    { rank: 48, pct: 50 },
    { rank: 72, pct: 25 },
    { rank: 96, pct: 0 },
  ],
  TE: [
    { rank: 1, pct: 100 },
    { rank: 13, pct: 75 },
    { rank: 26, pct: 50 },
    { rank: 39, pct: 25 },
    { rank: 53, pct: 0 },
  ],
};
const DATAHUB_SZN_STAT_SECTIONS_BY_POS = {
  QB: [
    { label: "FANTASY", tone: "all", stats: ["fpts", "ppg", "fpoe"] },
    {
      label: "PASSING PRODUCTION",
      tone: "passing",
      stats: ["pass_att", "pass_cmp", "pass_yd", "pass_td", "pass_fd", "pass_imp", "pass_sack", "pass_int"],
    },
    {
      label: "PASSING EFFICIENCY",
      tone: "passing",
      stats: ["epa_per_db", "cpoe", "pass_rtg", "cmp_pct", "pass_imp_per_att", "ttt", "prs_pct", "dp_pct", "pa_ypg"],
    },
    { label: "RUSHING PRODUCTION", tone: "rushing", stats: ["rush_att", "rush_yd", "rush_td"] },
    { label: "RUSHING EFFICIENCY", tone: "rushing", stats: ["ypc"] },
    { label: "GENERAL PRODUCTION", tone: "all", stats: ["yds_total", "fum"] },
    { label: "GENERAL EFFICIENCY", tone: "all", stats: ["imp_per_g"] },
  ],
  RB: [
    { label: "FANTASY", tone: "all", stats: ["fpts", "ppg", "fpoe"] },
    { label: "RUSHING PRODUCTION", tone: "rushing", stats: ["snp_pct", "rush_att", "rush_yd", "rush_td", "rush_fd", "rush_yac", "mtf"] },
    { label: "RUSHING EFFICIENCY", tone: "rushing", stats: ["ypc", "elu", "mtf_per_att", "yco_per_att", "expl_ru_pct", "ryoe", "ru_ypg"] },
    { label: "RECEIVING PRODUCTION", tone: "receiving", stats: ["rec_tgt", "rec", "rec_yd", "rec_td", "rec_fd", "rec_yar"] },
    { label: "RECEIVING EFFICIENCY", tone: "receiving", stats: ["ts_per_rr", "yprr"] },
    { label: "GENERAL PRODUCTION", tone: "all", stats: ["yds_total", "fum"] },
    { label: "GENERAL EFFICIENCY", tone: "all", stats: ["imp_per_g"] },
  ],
  WR: [
    { label: "FANTASY", tone: "all", stats: ["fpts", "ppg", "fpoe"] },
    { label: "RECEIVING PRODUCTION", tone: "receiving", stats: ["rec_tgt", "rec", "rec_yd", "rec_td", "rec_fd", "rec_yar", "rr", "rz_tgt"] },
    { label: "RECEIVING EFFICIENCY", tone: "receiving", stats: ["ts_per_rr", "yprr", "first_down_rec_rate", "ypr", "rec_ypg", "ay_pct"] },
    { label: "GENERAL PRODUCTION", tone: "all", stats: ["yds_total", "rush_att", "rush_yd", "rush_td", "fum"] },
    { label: "GENERAL EFFICIENCY", tone: "all", stats: ["snp_pct", "imp_per_g"] },
  ],
  TE: [
    { label: "FANTASY", tone: "all", stats: ["fpts", "ppg", "fpoe"] },
    { label: "RECEIVING PRODUCTION", tone: "receiving", stats: ["rec_tgt", "rec", "rec_yd", "rec_td", "rec_fd", "rec_yar", "rr", "rz_tgt"] },
    { label: "RECEIVING EFFICIENCY", tone: "receiving", stats: ["ts_per_rr", "yprr", "first_down_rec_rate", "ypr", "rec_ypg", "ay_pct"] },
    { label: "GENERAL PRODUCTION", tone: "all", stats: ["yds_total", "rush_att", "rush_yd", "rush_td"] },
    { label: "GENERAL EFFICIENCY", tone: "all", stats: ["snp_pct", "fum", "imp_per_g"] },
  ],
};
// DataHub 2026 RB Game Logs Season view: update only the requested RB
// sections while keeping the archived 2025 configuration intact.
const DATAHUB_RB_SZN_SECTIONS_2026 = DATAHUB_SZN_STAT_SECTIONS_BY_POS.RB.map((section) => {
  if (section.label === "RUSHING PRODUCTION") {
    return { ...section, stats: [
      "snp_pct", "rush_att", "rush_yd", "rush_td", "rush_fd", "rush_yac",
      "rush_ybc", "mtf", "rz_att", "gl_att",
    ] };
  }
  if (section.label === "RUSHING EFFICIENCY") {
    return { ...section, stats: [
      "ypc", "elu", "mtf_per_att", "yco_per_att", "ybc_per_att",
      "expl_ru_pct", "ryoe", "ryoe_per_att", "ru_ypg", "car_per_g",
    ] };
  }
  if (section.label === "RECEIVING EFFICIENCY") {
    // 2026 RB Season view: use the requested receiving-efficiency order only.
    return { ...section, stats: ["ts_per_rr", "tprr", "tgt_per_g", "yprr", "ypr", "rec_ypg", "rec_per_g", "rec_yms"] };
  }
  return section;
});
// Current WR and TE Season views use the same requested receiving sections,
// but preserve each position's existing Fantasy and General sections and 2025.
const DATAHUB_WR_TE_SZN_SECTIONS_2026 = Object.freeze(Object.fromEntries(["WR", "TE"].map((position) => [
  position,
  DATAHUB_SZN_STAT_SECTIONS_BY_POS[position].map((section) => {
    if (section.label === "RECEIVING PRODUCTION") {
      return { ...section, stats: ["rec_tgt", "rec", "rec_yd", "rec_td", "rec_fd", "rec_yar", "rr", "rz_tgt", "tgt_10_plus"] };
    }
    if (section.label === "RECEIVING EFFICIENCY") {
      return { ...section, stats: ["ts_per_rr", "yprr", "tprr", "tgt_per_g", "rec_yacr", "first_down_rec_rate", "rec_ypg", "rec_per_g", "ay_pct", "ay_per_tgt", "rec_yms", "rec_tms"] };
    }
    return section;
  }),
])));
const DATAHUB_CONSISTENCY_THRESHOLD_MAP = {
  QB: { solid: 16, high: 22 },
  RB: { solid: 12, high: 18 },
  WR: { solid: 12, high: 18 },
  TE: { solid: 11, high: 17 },
  DEFAULT: { solid: 14, high: 20 },
  FLEX: { solid: 14, high: 20 },
};
const DATAHUB_MAX_CONSISTENCY_POINTS = 40;

// Consistency Chart Line Color
const DATAHUB_CONSISTENCY_BUCKET_STYLES = {
  high: { color: "#00ffc1" },
  solid: { color: "#00c5ff" },
  low: { color: "#c26cfc" },
};
const DATAHUB_CONSISTENCY_HUD_CONDITIONAL_COLORS = {
  high: "#5dfdca",
  solid: "#47befd",
  low: "#d3a5ff",
};
const DATAHUB_SVG_NS = "http://www.w3.org/2000/svg";
// DataHub modal icon map:
// targets the Game Logs modal controls and generated Season title icon.
// It keeps modal icons on the same inline SVG/Lucide-style path contract used
// elsewhere on this page, so the modal stays self-contained and font-free.
const DATAHUB_MODAL_ICON_PATHS = {
  season: '<path d="M3 3v18h18"></path><path d="M7 16v-4"></path><path d="M12 16V8"></path><path d="M17 16v-7"></path>',
};
const DATAHUB_CONSISTENCY_LINE_FILTER_ID = "datahub-consistency-line-glow";
const DATAHUB_CONSISTENCY_AREA_FILTER_ID = "datahub-consistency-area-glow";
const DATAHUB_CONSISTENCY_AREA_GRADIENT_ID = "datahub-consistency-area-gradient";
const DATAHUB_CONSISTENCY_GRADIENT_COLORS = {
  low: "#c26cfc10",
  solid: "#005cff10",
  high: "#00ffc110",
};
// Base inset for the outer weeks before tightening the chip clearance.
const DATAHUB_CONSISTENCY_EDGE_PADDING_PCT = 3.8;
const DATAHUB_CONSISTENCY_VERTICAL_PADDING_PCT = 8;
const DATAHUB_CONSISTENCY_PROJECTION_SKIP_CODES = new Set(["IR", "OUT", "PUP", "BYE", "Q", "D"]);
const DATAHUB_LEAGUE_COLOR_PALETTE = [
  "#a6e7ff",
  "#7fd4ff",
  "#8ec1ff",
  "#9d9eff",
  "#bf8cff",
  "#ef9dff",
  "#93f4cf",
  "#f2bc8a",
];
const DATAHUB_SLEEPER_DYNASTY_LEAGUE_TYPE = 2;
const DATAHUB_LEAGUE_ABBR_OVERRIDES = {
  "dynasty hub": "DH",
  "ff d-league": "DL",
  "the most important league": "TMIL",
  "big boofers club bbc": "BBC",
  "trade hoard eat league": "THE",
  "dynasty footballers": "DFB",
  "la leaguaaa dynasty est2024": "LLGA",
  "la leaugaaa dynasty est2024": "LLGA",
};
const DATAHUB_STAT_LABELS = buildDataHubStatLabels();
const DATAHUB_NO_FALLBACK_KEYS = new Set([
  // QB efficiency rates must never become summed weekly rates or missing zeroes.
  "adjusted_ypa",
  "td_total",
  // Share fields use the supplied season percentage, never a weekly sum.
  "tds_pct", "ys_pct", "rush_tms", "rush_yms", "pass_tms", "pass_yms",
  // Receiving rates must stay unavailable when DH/WK omits the source value.
  "recs_pct",
  "tprr", "rec_yacr", "rec_yms",
  "rec_tms", "tgt_10_plus", "ay_per_tgt", "rec_per_g",
  "yprr",
  "ts_per_rr",
  "imp_per_g",
  "epa_per_db",
  "cpoe",
  "epa",
  "blitz_pct",
  "dropbacks",
  "team_pass_pct",
  "snp_pct",
  "prs_pct",
  "ypr",
  "first_down_rec_rate",
  "expl_ru_pct",
  "ryoe_per_att",
  "rz_att",
  "gl_att",
  "rush_ybc",
  "ybc_per_att",
  "car_per_g",
  "tgt_per_g",
]);
const DATAHUB_QB_LOG_ORDER = [
  "fpts", "proj", "pass_rtg", "pass_yd", "pass_td", "cmp_pct", "yds_total",
  "rush_yd", "rush_td", "pass_att", "pass_cmp", "pass_fd", "imp_per_g",
  "pass_imp", "pass_imp_per_att", "rush_att", "ypc", "ttt", "prs_pct",
  "pass_sack", "pass_int", "fum", "fpoe",
];
// DataHub QB weekly Game Logs: use this order only for 2026. The 2025 QB
// order above stays intact; the Season view uses its own section config.
const DATAHUB_QB_LOG_ORDER_2026 = [
  "fpts", "proj", "pass_rtg", "pass_yd", "pass_td", "yds_total",
  "rush_yd", "rush_td", "cmp_pct", "pass_att", "pass_cmp", "cpoe",
  "rush_att", "ypc", "epa", "epa_per_db", "pass_imp_per_att",
  // QB 2026 weekly additions follow BLTZ% before the turnover counts.
  "pass_fd", "ttt", "prs_pct", "blitz_pct", "adjusted_ypa", "dp_pct", "pass_sack", "pass_int",
  "dropbacks", "team_pass_pct", "fpoe",
];
const DATAHUB_RB_LOG_ORDER = [
  "fpts", "proj", "snp_pct", "rush_att", "rush_yd", "ypc", "rush_td", "rec",
  "rec_yd", "rec_tgt", "ts_per_rr", "yds_total", "elu", "mtf_per_att",
  "yco_per_att", "mtf", "rush_yac", "rush_fd", "rec_td", "rec_fd", "rec_yar",
  "imp_per_g", "fum", "fpoe",
];
// DataHub 2026 RB weekly Game Logs: use the WK/DH source order without
// changing the 2025 RB table or the separate Season view.
const DATAHUB_RB_LOG_ORDER_2026 = [
  "fpts", "proj", "snp_pct", "rush_att", "rush_yd", "ypc", "rush_td",
  "rec_tgt", "rec", "ts_per_rr", "rec_yd", "rec_td", "yds_total",
  "elu", "mtf_per_att", "yco_per_att", "mtf", "rush_yac",
  "expl_ru_pct", "ryoe", "ryoe_per_att", "rz_att", "gl_att", "rush_fd",
  "rr", "yprr", "tprr", "ypr", "rec_fd", "rec_yar", "rec_yacr", "imp_per_g", "fum", "fpoe",
];
const DATAHUB_WR_TE_LOG_ORDER = [
  "fpts", "proj", "snp_pct", "rec_tgt", "rec", "ts_per_rr", "rec_yd", "rec_td",
  "yprr", "rec_fd", "first_down_rec_rate", "rec_yar", "ypr", "imp_per_g", "rr",
  "fpoe", "yds_total", "rush_att", "rush_yd", "rush_td", "ypc", "fum",
];
// Default 2026 WR/TE weekly order is independent of the historical array above.
const DATAHUB_WR_TE_LOG_ORDER_2026 = [
  "fpts", "proj", "snp_pct", "rec_tgt", "rec", "ts_per_rr", "rec_yd", "rec_td",
  "yprr", "tprr", "rec_fd", "first_down_rec_rate", "rec_yar", "rec_yacr", "ypr",
  // Market shares belong to Season and Stats only, not the weekly table.
  "imp_per_g", "rz_tgt", "tgt_10_plus", "ay_pct", "rr",
  "fpoe", "yds_total", "rush_att", "rush_yd", "rush_td", "ypc", "fum",
];
const DATAHUB_RANK_COLOR_THRESHOLDS = [
  { v: 24, c: "#8bebcdbb" },
  { v: 48, c: "#97ebe3ab" },
  { v: 72, c: "#7dd1ffaa" },
  { v: 96, c: "#48a6ffaa" },
  { v: 120, c: "#957cffbb" },
  { v: 156, c: "#a642ffbb" },
  { v: 180, c: "#cf60ffcc" },
  { v: 204, c: "#ff6fe1cc" },
  { v: 250, c: "#ff2eb2" },
];
let dataHubGameLogsRequestSeq = 0;
let dataHubRadarChartInstance = null;
let dataHubCurveSvg = null;
let dataHubCareerStatsLoadPromise = null;
let dataHubOwnershipContextLoadPromise = null;
let dataHubOwnershipContextLoadKey = "";
const dataHubAssignedLeagueColors = new Map();
let dataHubNextLeagueColorIndex = 0;
const DATAHUB_INJURY_DESIGNATION_COLORS = {
  IR: "#d93d76",
  SUS: "#d93d76",
  BYE: "#c3a8fb",
  Q: "#fd9a3dff",
  D: "#e780c3ff",
  PUP: "#d47dc6",
  DNP: "rgba(255, 174, 227, 0.47)",
  OUT: "#d47dc6",
};

function buildDataHubStatLabels() {
  const labels = {};
  Object.entries(DATAHUB_PLAYER_STAT_HEADER_MAP).forEach(([header, key]) => {
    labels[key] = header;
  });
  labels.fpts = "FPTS";
  labels.ppg = "PPG";
  labels.ts_per_rr = "TS%";
  labels.fpoe = "FPOE";
  labels.expl_ru_pct = "EXPLSV%";
  labels.adjusted_ypa = "AY/A";
  return labels;
}

// DataHub modal icon helper:
// targets JS-generated icon surfaces inside the Game Logs modal only.
// It creates the same inline stroke SVG structure the page already uses for
// table/group icons, so the modal can drop Font Awesome without changing its
// event or data wiring.
function createDataHubModalIcon(iconKey, extraClassName = "") {
  const iconMarkup = DATAHUB_MODAL_ICON_PATHS[iconKey];
  if (!iconMarkup) {
    return null;
  }

  const svg = document.createElementNS(DATAHUB_SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.classList.add("datahub-modal-icon");
  if (extraClassName) {
    extraClassName.split(/\s+/).filter(Boolean).forEach((className) => {
      svg.classList.add(className);
    });
  }

  if (iconMarkup.startsWith("<")) {
    svg.innerHTML = iconMarkup;
  } else {
    const path = document.createElementNS(DATAHUB_SVG_NS, "path");
    path.setAttribute("d", iconMarkup);
    svg.appendChild(path);
  }

  return svg;
}

function buildDataHubRowMeta(sourceRow, normalizedRow) {
  const playerId = String(sourceRow.SLPR_ID || sourceRow.slpr_id || "").trim();
  const pos = String(sourceRow.POS || normalizedRow.POS || "").trim().toUpperCase();
  const team = String(sourceRow.TM || normalizedRow.TM || "FA").trim().toUpperCase() || "FA";
  const playerName = String(
    sourceRow.PLAYER
      || sourceRow["PLAYER NAME"]
      || sourceRow.NM
      || normalizedRow.PLAYER
      || "",
  ).trim();
  const ktcEntry = playerId ? getActiveKtcLookup()?.[playerId] : null;
  const gmPlayed = getDataHubGamesPlayedValue({
    GM_P: sourceRow.GM_P,
    G: normalizedRow.G,
    GM: sourceRow.GM,
  });
  const fpts = toComparableNumber(sourceRow.FPTS ?? sourceRow.FPT_PPR ?? normalizedRow.FPTS);
  // DataHub game logs modal PPG ranks:
  // keep the page-local modal aligned with the Stats page pipeline by storing the
  // same two-decimal computed FPTS/G value that stats.js ranks on, while the table
  // can keep its own rounded PPG display text without affecting the summary chip ranks.
  const computedPpg = computePpgValue(fpts, gmPlayed);
  const ppg = toComparableNumber(
    formatFixedString(computedPpg, 2) ?? sourceRow.PPG ?? normalizedRow.PPG,
  );
  const ktcOneQbRank = toComparableNumber(sourceRow.__oneQbOverallRank);
  const ktcSflxRank = toComparableNumber(sourceRow.__sflxOverallRank);
  const adpOneQbPosRank = toComparableNumber(sourceRow.__oneQbAdpPosRank);
  const adpSflxPosRank = toComparableNumber(sourceRow.__sflxAdpPosRank);
  const hasGameLogsSupport = sourceRow.__hasGameLogsSupport != null
    ? Boolean(sourceRow.__hasGameLogsSupport)
    : Boolean(playerId && pos !== "RDP");
  return {
    playerId,
    name: playerName,
    fullName: playerName,
    displayName: playerName,
    pos,
    team,
    rank: toComparableNumber(sourceRow.RK ?? sourceRow.PRK_PPR ?? normalizedRow.RK),
    age: toComparableNumber(sourceRow.AGE ?? normalizedRow.AGE),
    gmPlayed,
    value: toComparableNumber(sourceRow.VALUE ?? normalizedRow.VALUE),
    fpts,
    ppg,
    adp: toComparableNumber(sourceRow.ADP ?? normalizedRow.ADP),
    posAdp: toComparableNumber(sourceRow["POS·ADP"] ?? normalizedRow["POS·ADP"]),
    posRankText: formatDataHubPosRankText(pos, ktcEntry?.posRank || sourceRow["POS RK"] || sourceRow["POS | RK"] || normalizedRow["POS·ADP"]),
    overallKtcRank: toIntegerOrNull(ktcEntry?.overallRank),
    ktc: toIntegerOrNull(ktcEntry?.ktc),
    ktcOneQbRank,
    ktcSflxRank,
    adpOneQbPosRank,
    adpSflxPosRank,
    diffOneQbWinner: String(sourceRow.__oneQbDiffWinner || ""),
    diffSflxWinner: String(sourceRow.__sflxDiffWinner || ""),
    tradeEntityType: String(sourceRow.__tradeEntityType || ""),
    tradeEntityBucket: String(sourceRow.__tradeEntityBucket || ""),
    hasGameLogsSupport,
  };
}

function formatDataHubPosRankText(pos, sourceText) {
  const cleanPos = String(pos || "").trim().toUpperCase();
  const raw = String(sourceText || "").trim();
  if (raw.includes("·")) {
    return raw.replace(/\s+/g, "");
  }
  if (raw.includes("|")) {
    return raw.replace("|", "·").replace(/\s+/g, "");
  }
  const numericRank = parseDataHubPosRankNumber(raw);
  if (cleanPos && Number.isFinite(numericRank)) {
    return `${cleanPos}·${numericRank}`;
  }
  return cleanPos ? `${cleanPos}·NA` : "NA";
}

function parseDataHubPosRankNumber(posRankText) {
  const match = String(posRankText || "").match(/(\d+)/);
  if (!match) {
    return null;
  }
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) ? parsed : null;
}

// DataHub modal rank pools share the Stats exception in both seasons. FPTS
// always uses the complete source; PPG and other stats retain qualification.
function getDataHubGameLogsQualifiedIds(season, elapsedWeeks = getStatsElapsedWeeks(season)) {
  return new Set(getDataHubStatsRowsForSeason(season)
    .filter((row) => isStatsSeasonRankQualified(row, season, state.stats2026.weeksOfData, elapsedWeeks))
    .map((row) => row.__meta.playerId));
}

function buildDataHubModalRankCache(rows, season = "2025") {
  const players = rows.filter((row) => row.__meta?.playerId && ["QB", "RB", "WR", "TE"].includes(row.POS)).map((row) => ({
    id: row.__meta.playerId, pos: row.POS,
    seasonStats: { fpts: row.__meta.fpts, ppg: row.__meta.ppg },
  }));
  const ranks = computeDataHubComparisonSeasonRankSets(players, getDataHubGameLogsQualifiedIds(season));
  return Object.fromEntries(players.map((player) => [player.id, {
    posRank: ranks.positional[player.id]?.fpts,
    ppgPosRank: ranks.positional[player.id]?.ppg,
    overallRank: ranks.overall[player.id]?.fpts,
    ppgOverallRank: ranks.overall[player.id]?.ppg,
  }]));
}


// TEAM DIRECTORY MODEL START
// Data Hub Game Logs team directory: only the selected season's source rows
// define membership (DH in 2026). The player index supplies metadata, never extra
// players; page search, qualification, and league ownership do not hide source rows.
const dataHubTeamPositions = ['QB', 'RB', 'WR', 'TE'];
const dataHubTeamNames = {
  ARI: 'Arizona Cardinals', ATL: 'Atlanta Falcons', BAL: 'Baltimore Ravens', BUF: 'Buffalo Bills',
  CAR: 'Carolina Panthers', CHI: 'Chicago Bears', CIN: 'Cincinnati Bengals', CLE: 'Cleveland Browns',
  DAL: 'Dallas Cowboys', DEN: 'Denver Broncos', DET: 'Detroit Lions', GB: 'Green Bay Packers',
  HOU: 'Houston Texans', IND: 'Indianapolis Colts', JAX: 'Jacksonville Jaguars', KC: 'Kansas City Chiefs',
  LAC: 'Los Angeles Chargers', LAR: 'Los Angeles Rams', LV: 'Las Vegas Raiders', MIA: 'Miami Dolphins',
  MIN: 'Minnesota Vikings', NE: 'New England Patriots', NO: 'New Orleans Saints', NYG: 'New York Giants',
  NYJ: 'New York Jets', PHI: 'Philadelphia Eagles', PIT: 'Pittsburgh Steelers', SEA: 'Seattle Seahawks',
  SF: 'San Francisco 49ers', TB: 'Tampa Bay Buccaneers', TEN: 'Tennessee Titans', WAS: 'Washington Commanders',
};
const dataHubTeamStatColumns = {
  QB: [['CMP%', 'cmp_pct', 'percent', 'Completion percentage'], ['paRTG', 'pass_rtg', 'decimal', 'Passer rating'], ['paYDS', 'pass_yd', 'integer', 'Passing yards'], ['ruYDS', 'rush_yd', 'integer', 'Rushing yards'], ['TD(t)', 'team_total_td', 'integer', 'Passing TD + rushing TD']],
  RB: [['SNP%', 'snp_pct', 'percent', 'Snap share'], ['CAR', 'rush_att', 'integer', 'Carries'], ['YPC', 'ypc', 'decimal', 'Yards per carry'], ['YDS(t)', 'yds_total', 'integer', 'Rushing yards + receiving yards'], ['TD(t)', 'team_total_td', 'integer', 'Rushing TD + receiving TD']],
  WR: [['TGT', 'rec_tgt', 'integer', 'Targets'], ['REC', 'rec', 'integer', 'Receptions'], ['recYDS', 'rec_yd', 'integer', 'Receiving yards'], ['recTD', 'rec_td', 'integer', 'Receiving touchdowns'], ['YAC', 'rec_yar', 'integer', 'Receiving yards after catch']],
  TE: [['TGT', 'rec_tgt', 'integer', 'Targets'], ['REC', 'rec', 'integer', 'Receptions'], ['recYDS', 'rec_yd', 'integer', 'Receiving yards'], ['recTD', 'rec_td', 'integer', 'Receiving touchdowns'], ['YAC', 'rec_yar', 'integer', 'Receiving yards after catch']],
};
function dataHubTeamNumber(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const number = Number(String(value).replace(/[% ,]/g, ''));
  return Number.isFinite(number) ? number : null;
}
function dataHubTeamKey(team) {
  const key = String(team || '').trim().toUpperCase();
  return ({ WSH: 'WAS', JAC: 'JAX', LA: 'LAR' })[key] || key;
}
function dataHubTeamStats(source, pos) {
  const stats = Object.fromEntries(Object.entries(source || {}).map(([key, value]) => [key, dataHubTeamNumber(value)]));
  stats.fpts = dataHubTeamNumber(source?.fpts_ppr ?? source?.fpt_ppr ?? source?.fpts);
  stats.ppg = dataHubTeamNumber(source?.ppg);
  if (stats.ppg === null && stats.games_played > 0 && stats.fpts !== null) stats.ppg = stats.fpts / stats.games_played;
  // TD(t) has a position-specific meaning. Never treat absent components as zero,
  // and do not reuse Career ttlTD (which excludes passing touchdowns for QBs).
  const tdKeys = pos === 'QB' ? ['pass_td', 'rush_td'] : ['rush_td', 'rec_td'];
  stats.team_total_td = dataHubTeamNumber(source?.['TD(t)']);
  if (stats.team_total_td === null) stats.team_total_td = tdKeys.every(key => stats[key] !== null && stats[key] !== undefined)
    ? tdKeys.reduce((sum, key) => sum + stats[key], 0) : null;
  if (stats.yds_total == null) stats.yds_total = ['rush_yd', 'rec_yd'].every(key => stats[key] != null)
    ? stats.rush_yd + stats.rec_yd : null;
  if (stats.cmp_pct == null && stats.pass_att > 0 && stats.pass_cmp != null) stats.cmp_pct = 100 * stats.pass_cmp / stats.pass_att;
  if (stats.ypc == null && stats.rush_att > 0 && stats.rush_yd != null) stats.ypc = stats.rush_yd / stats.rush_att;
  return stats;
}
function dataHubTeamFormat(value, format = 'integer') {
  const number = dataHubTeamNumber(value);
  if (number === null) return '—';
  // Team-card zero values use a hyphen; source numbers still drive ranks/sorting.
  if (number === 0) return '-';
  if (format === 'percent') return `${number.toFixed(1)}%`;
  return format === 'decimal' ? number.toFixed(1) : String(Math.round(number));
}
function dataHubTeamDerivedRanks(seasonStats, qualifiedIds) {
  // Team-card G and TD(t) extend the existing season formatting with league-wide
  // positional ranks. Preserve the modal's qualifier pool and shared ranks for ties.
  const result = Object.create(null);
  for (const pos of dataHubTeamPositions) {
    const pool = Object.entries(seasonStats).filter(([id, source]) => source?.pos === pos && qualifiedIds.has(id))
      .map(([id, source]) => ({ id, stats: dataHubTeamStats(source, pos) }));
    for (const key of ['games_played', 'team_total_td']) {
      const candidates = pool.filter(player => player.stats[key] != null).sort((a, b) => b.stats[key] - a.stats[key]);
      let previous = null, rank = 0;
      candidates.forEach((player, index) => {
        if (player.stats[key] !== previous) rank = index + 1;
        previous = player.stats[key];
        (result[player.id] ||= {})[key] = rank;
      });
    }
  }
  return result;
}
function dataHubTeamStatColor(player, key) {
  // Reuse Game Logs' position-specific rank palette and age rules; unavailable
  // values and unqualified ranks stay neutral rather than implying performance.
  const value = dataHubTeamNumber(key === 'age' || key === 'ktc' ? player[key] : player.stats[key]);
  if (value === null) return '';
  if (key === 'age') return getDataHubVitalsColor('AGE', player.pos, value) || '';
  const rank = dataHubTeamNumber(player.statRanks?.[key]);
  return rank > 0 ? getDataHubConditionalColorByRank(rank, player.pos) : '';
}
function dataHubTeamFptsRank(player) {
  // Team-card names show the selected season's own FPTS positional rank.
  // Zero/missing totals get no label; negative earned totals remain source-backed.
  const points = dataHubTeamNumber(player.stats?.fpts);
  const rank = dataHubTeamNumber(player.statRanks?.fpts);
  return points !== null && points !== 0 && Number.isInteger(rank) && rank > 0
    ? `${player.pos}${rank}` : '';
}
function dataHubTeamPlayers(team) {
  const teamKey = dataHubTeamKey(team);
  const seasonStats = state.playerSeasonStats || {};
  const playerIndex = state.sleeperPlayers || {};
  const rowsById = new Map(getDataHubStatsRowsForSeason(state.currentModalSeason).map(row => [String(row.__meta.playerId), row]));
  const ids = Object.keys(seasonStats);
  const derivedRanks = dataHubTeamDerivedRanks(seasonStats, getDataHubGameLogsQualifiedIds(state.currentModalSeason));
  const players = [];
  for (const id of ids) {
    const player = playerIndex[id] || {};
    const source = seasonStats[id];
    if (!source || typeof source !== 'object') continue;
    const row = rowsById.get(id);
    const meta = row?.__meta || {};
    const pos = String(source?.pos || meta.pos || player.position || player.fantasy_positions?.[0] || '').toUpperCase();
    if (!dataHubTeamPositions.includes(pos)) continue;
    // The selected season's team takes precedence over today's player index so
    // historical/traded players cannot leak into the wrong team's season view.
    if (dataHubTeamKey(source?.team || meta.team || player.team) !== teamKey) continue;
    const valuation = getActiveKtcLookup()?.[id] || {};
    const name = String(player.full_name || `${player.first_name || ''} ${player.last_name || ''}`.trim()
      || meta.fullName || meta.name || valuation.name || `Player ${id}`).trim();
    const ktc = dataHubTeamNumber(valuation.ktc);
    const age = dataHubTeamNumber(source.age ?? meta.age ?? valuation.age ?? player.age);
    // Player Game Logs expects a position-prefixed rank string, including when
    // a valuation feed supplies only a numeric rank.
    const rank = String(valuation.posRank ?? meta.posRankText ?? '').match(/\d+/)?.[0];
    const seasonRanks = state.playerSeasonRanks?.[id] || {};
    const summaryRanks = state.modalRankCache?.[id] || {};
    players.push({ id, name, fullName: name, pos, team: teamKey, ktc, age,
      posRank: rank ? `${pos}·${rank}` : null, overallRank: valuation.overallRank ?? meta.overallKtcRank,
      stats: dataHubTeamStats(source, pos), statRanks: { ...derivedRanks[id], ...seasonRanks,
        // The summary cache must belong to this card, not the original open player.
        fpts: summaryRanks.posRank ?? seasonRanks.fpts ?? seasonRanks.fpts_ppr,
        ppg: summaryRanks.ppgPosRank ?? seasonRanks.ppg, ktc: dataHubTeamNumber(rank) } });
  }
  // Unknown KTC stays below any known value. Stable name/ID tie breaks make
  // the position groups deterministic without inheriting Stats table sorting.
  return players.sort((a, b) => dataHubTeamPositions.indexOf(a.pos) - dataHubTeamPositions.indexOf(b.pos)
    || (b.ktc ?? -1) - (a.ktc ?? -1) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
// TEAM DIRECTORY MODEL END

let dataHubTeamTrigger = null;
let dataHubTeamStatsPromise = null;
let dataHubTeamViewRevision = 0;
// DataHub owns the Rosters-style profile. All data comes from this page's
// existing snapshots; the only extra request is current NFL week metadata.
const dataHubGameLogsProfile = createDataHubGameLogsProfile({
  modal: gameLogsModal, state, teamNames: dataHubTeamNames,
  loadTeamStats: ensureDataHub2026TeamStatsLoaded, loadNflWeek: loadDataHubProfileNflWeek,
  getOpponentDefenseRank: value => getDataHubOpponentDefenseRank(Number(value)),
  getOpponentRankColor: (rank, direction) => getDataHubOpponentRankColor(direction === 'descending' ? 33 - rank : rank),
  ordinalSuffix: rank => `${rank}${getDataHubOrdinalSuffix(rank)}`,
  // Reuse DataHub's current injury codes/colors without treating BYE or a
  // weekly projection cell as an injury in the Game Logs profile heading.
  getInjuryDesignation: id => {
    const injury = parseDataHubInjuryDesignation(state.sleeperPlayers?.[id]?.injury_status);
    return injury?.designation !== 'BYE' && Object.hasOwn(DATAHUB_INJURY_DESIGNATION_COLORS, injury?.designation) ? injury : null;
  },
});
let dataHubProfileNflWeekPromise = null;
function loadDataHubProfileNflWeek() {
  return dataHubProfileNflWeekPromise ||= fetchDataHubJson(`${DATAHUB_SLEEper_API_BASE}/state/nfl`)
    .then(info => String(info?.season) === '2026' && info?.season_type === 'regular'
      && Number.isInteger(Number(info.week)) && Number(info.week) >= 1 && Number(info.week) <= 18 ? Number(info.week) : null)
    .catch(() => { dataHubProfileNflWeekPromise = null; return null; });
}
// Profile records and the Team pane share a lazy, retryable TM_STAT read.
function ensureDataHub2026TeamStatsLoaded() {
  return dataHubTeamStatsPromise ||= load2026TeamStats({ parseCsv })
    .then(teams => ({ teams, ranks: build2026TeamRanks(teams) }))
    .catch(error => { dataHubTeamStatsPromise = null; throw error; });
}

function dataHubResetTeamView({ restoreFocus = false } = {}) {
  // Invalidate pending TM_STAT updates when leaving or closing the team pane.
  dataHubTeamViewRevision += 1;
  const pane = gameLogsModal?.querySelector('#gamelogs-team-pane');
  gameLogsModal?.classList.remove('is-team-view');
  pane?.classList.add('hidden');
  syncDataHubGameLogsNavigation();
  if (restoreFocus && state.currentGameLogsView === "consistency") renderDataHubConsistencyChart();
  if (restoreFocus && state.currentGameLogsView === "career") syncDataHubCareerRowHeights();
  if (restoreFocus && dataHubTeamTrigger?.isConnected) dataHubTeamTrigger.focus({ preventScroll: true });
  dataHubTeamTrigger = null;
}
async function dataHubUpdateTeamSummary(team, season, revision) {
  // Fetch TM_STAT lazily, independently of DH/player loading. A late response
  // can update only the same open team/season; failures remain retryable.
  if (season !== '2026') return;
  const summary = gameLogsModal.querySelector('.team-modal-summary');
  const status = summary.querySelector('.team-modal-summary-status');
  status.textContent = 'Loading team metrics…';
  status.hidden = false;
  summary.setAttribute('aria-busy', 'true');
  try {
    const { teams, ranks } = await ensureDataHub2026TeamStatsLoaded();
    if (revision !== dataHubTeamViewRevision || !gameLogsModal.classList.contains('is-team-view')) return;
    summary.querySelectorAll('[data-team-summary-stat]').forEach(node => {
      const key = node.dataset.teamSummaryStat;
      const value = teams[team]?.[key];
      // Team-header yards/game retain the sheet's decimal precision; ranks
      // and their colors use the same per-game field rather than season totals.
      node.textContent = value == null ? '—' : key.endsWith('%') ? `${value.toFixed(1)}%` : value.toFixed(1);
      const rank = ranks[team]?.[key];
      node.style.color = get2026TeamStatColor(key, value == null ? null : rank);
      node.parentElement.querySelector('.team-modal-metric-rank').textContent = value != null && rank ? `(${rank})` : '';
    });
    summary.title = teams[team] ? '2026 team play rates and yards per game · TM_STAT' : 'Team stats unavailable in TM_STAT';
    status.textContent = teams[team] ? '' : 'Team metrics unavailable.';
    status.hidden = Boolean(teams[team]);
  } catch (error) {
    if (revision === dataHubTeamViewRevision) {
      summary.title = 'Team stats unavailable. Reopen the team view to retry.';
      status.textContent = 'Team metrics unavailable. Reopen to retry.';
    }
    console.warn('Unable to load team summary.', error);
  } finally {
    summary.removeAttribute('aria-busy');
  }
}
function dataHubTeamCard(player) {
  const escape = dataHubEscapeHtml;
  const fptsRank = dataHubTeamFptsRank(player);
  // DataHub team-modal cards show the current Sleeper injury beside the position
  // tag. Keep an unranked injured player's base position; BYE/unknown text is omitted.
  const injury = parseDataHubInjuryDesignation(state.sleeperPlayers?.[player.id]?.injury_status);
  const injuryCode = injury?.designation !== 'BYE' && Object.hasOwn(DATAHUB_INJURY_DESIGNATION_COLORS, injury?.designation)
    ? injury.designation : '';
  const positionLabel = fptsRank || (injuryCode ? player.pos : '');
  const rankMarkup = positionLabel ? `<span class="team-player-fpts-rank" title="${fptsRank ? 'Season PPR FPTS position rank' : 'Player position'}" style="color:${escape(fptsRank ? dataHubTeamStatColor(player, 'fpts') : 'var(--team-position-color)')}">${escape(positionLabel)}</span>` : '';
  const injuryMarkup = injuryCode ? `<span class="team-player-injury" role="img" aria-label="Injury designation: ${escape(injuryCode)}" style="color:${escape(DATAHUB_INJURY_DESIGNATION_COLORS[injuryCode])}">${escape(injuryCode)}</span>` : '';
  // Restore the team card's ten requested metrics in two five-stat rows:
  // general/valuation first, then position-specific production, with native colors.
  const basic = [['Age', 'age', 'decimal', 'Player age'], ['G', 'games_played', 'integer', 'Games played'], ['FPTS', 'fpts', 'decimal', 'Season PPR fantasy points'], ['PPG', 'ppg', 'decimal', 'PPR fantasy points per game'], ['KTC', 'ktc', 'integer', 'KeepTradeCut value']];
  const statMarkup = (columns, extra) => `<span class="team-player-stats${extra ? ' team-player-stats--position' : ''}">${columns.map(([label, key, format, title]) => {
    const value = key === 'age' || key === 'ktc' ? player[key] : player.stats[key];
    // Zero placeholders stay dim and neutral rather than inheriting a rank color.
    const isZero = dataHubTeamNumber(value) === 0;
    const color = isZero ? '' : dataHubTeamStatColor(player, key);
    return `<span class="team-player-stat${key === 'ktc' ? ' team-player-stat--ktc' : ''}" title="${escape(title)}"><span class="team-player-stat-label">${escape(label)}</span><span class="team-player-stat-value${isZero ? ' team-player-stat-value--zero' : ''}"${color ? ` style="color:${escape(color)}"` : ''}>${escape(dataHubTeamFormat(value, format))}</span></span>`;
  }).join('')}</span>`;
  return `<button type="button" class="team-player-card" data-team-player-id="${escape(player.id)}" aria-label="Open ${escape(player.name)} Game Logs${fptsRank ? `, season FPTS rank ${escape(fptsRank)}` : ''}${injuryCode ? `, injury designation ${escape(injuryCode)}` : ''}" title="${escape(player.name)} — open Game Logs">
    <span class="team-player-card-heading"><span class="team-player-name">${escape(player.name)}</span>${rankMarkup}${injuryMarkup}<span class="team-player-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></span></span>
    ${statMarkup(basic, false)}${statMarkup(dataHubTeamStatColumns[player.pos], true)}
  </button>`;
}
function dataHubFitTeamText() {
  const pane = gameLogsModal?.querySelector('#gamelogs-team-pane');
  if (!gameLogsModal?.classList.contains('is-team-view')) return;
  // Fit full names and both five-stat rows, including after a font loads. Inline
  // desktop captions/values scale together so flex redistribution cannot clip one.
  const fitNode = (node, minimum) => {
    const size = Number.parseFloat(getComputedStyle(node).fontSize);
    if (node.scrollWidth > node.clientWidth && node.clientWidth > 0) {
      node.style.fontSize = `${Math.max(minimum, size * node.clientWidth / node.scrollWidth - 0.2)}px`;
    }
  };
  pane?.querySelectorAll('.team-player-name, .team-player-stat-value, .team-player-stat-label').forEach(node => { node.style.fontSize = ''; });
  pane?.querySelectorAll('.team-player-name').forEach(node => fitNode(node, 8));
  pane?.querySelectorAll('.team-player-stat').forEach(stat => {
    const label = stat.querySelector('.team-player-stat-label'), value = stat.querySelector('.team-player-stat-value');
    const style = getComputedStyle(stat);
    if (style.flexDirection === 'column') { fitNode(label, 6.5); fitNode(value, 8); return; }
    const measure = node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().width;
    };
    const width = measure(label) + measure(value), gap = Number.parseFloat(style.columnGap) || 0;
    if (width + gap > stat.clientWidth && stat.clientWidth > 0) {
      const scale = Math.max(0, stat.clientWidth - gap - 1) / width;
      label.style.fontSize = `${Math.max(6.5, Number.parseFloat(getComputedStyle(label).fontSize) * scale)}px`;
      value.style.fontSize = `${Math.max(8, Number.parseFloat(getComputedStyle(value).fontSize) * scale)}px`;
    }
  });
}
function dataHubOpenTeamView(trigger) {
  const pane = gameLogsModal?.querySelector('#gamelogs-team-pane');
  const team = dataHubTeamKey(trigger.dataset.teamModalOpen || state.currentGameLogsPlayer?.team);
  if (!pane || !dataHubTeamNames[team] || gameLogsModal.classList.contains('loading')) return;
  const players = dataHubTeamPlayers(team);
  const revision = ++dataHubTeamViewRevision;
  dataHubTeamTrigger = trigger;
  closeDataHubGameLogsSeasonMenu();
  pane.querySelector('.team-modal-season').textContent = `${state.currentModalSeason} SEASON · PPR`;
  // Keep the requested team metrics in the existing subtitle. The 2026-only
  // source leaves historical values blank instead of displaying another season.
  pane.querySelector('.team-modal-header').innerHTML = `<img class="team-modal-logo" src="${getDataHubTeamLogoSrc(team)}" alt="${team}" width="48" height="48"><div class="team-modal-heading"><h3 id="team-modal-title">${dataHubEscapeHtml(dataHubTeamNames[team])}</h3><p class="team-modal-summary" title="${state.currentModalSeason === '2026' ? '2026 team play rates and yards per game · TM_STAT' : 'TM_STAT team stats are available for 2026'}"><span class="team-modal-player-count">${players.length} players</span>${TEAM_SUMMARY_FIELDS.map(key => `<span class="team-modal-metric">${({ 'paYds/G': 'PaYPG', 'ruYds/G': 'RuYPG' })[key] || key}: <strong data-team-summary-stat="${key}">—</strong> <span class="team-modal-metric-rank" data-team-summary-rank="${key}"></span></span>`).join('')}<span class="team-modal-summary-status" role="status" aria-live="polite" hidden></span></p></div>`;
  const groupNames = { QB: 'Quarterbacks', RB: 'Running backs', WR: 'Wide receivers', TE: 'Tight ends' };
  const body = pane.querySelector('.team-modal-body');
  // DataHub team view stacks full-width QB/RB/WR/TE sections in a fixed order.
  // Each section keeps its KTC-sorted players in the two-card responsive grid.
  body.innerHTML = dataHubTeamPositions.map(pos => {
    const group = players.filter(player => player.pos === pos);
    return `<section class="team-position-group" data-position="${pos}" aria-labelledby="team-position-${pos}"><h4 id="team-position-${pos}" class="team-position-heading"><span class="team-position-badge">${pos}</span><span>${groupNames[pos]}</span><span class="team-position-divider" aria-hidden="true"></span><span class="team-position-count">${group.length}</span></h4><div class="team-player-grid">${group.map(dataHubTeamCard).join('')}</div>${group.length ? '' : '<p class="team-position-empty">No players listed</p>'}</section>`;
  }).join('');
  body.scrollTop = 0;
  gameLogsModal.classList.add('is-team-view');
  pane.classList.remove('hidden');
  closeDataHubConsistencyStatMenu();
  syncDataHubGameLogsNavigation();
  void dataHubUpdateTeamSummary(team, state.currentModalSeason, revision);
  requestAnimationFrame(dataHubFitTeamText);
  document.fonts?.ready.then(dataHubFitTeamText);
  pane.querySelector('[data-team-modal-back]').focus({ preventScroll: true });
}
function dataHubTeamKeydown(event) {
  if (!gameLogsModal?.classList.contains('is-team-view') || event.key !== 'Tab') return;
  const controls = [...gameLogsModal.querySelectorAll('#gamelogs-team-pane button, #gamelogs-team-pane [tabindex="0"], .gamelogs-bottom-nav button:enabled')];
  const first = controls[0], last = controls[controls.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
}


function closeDataHubGameLogsSeasonMenu() {
  // DataHub Game Logs modal season dropdown:
  // collapses the page-local season menu and keeps aria-expanded in sync with
  // the visible dropdown state.
  gameLogsSeasonMenu?.classList.add("hidden");
  gameLogsSeasonToggle?.setAttribute("aria-expanded", "false");
}

function syncDataHubGameLogsSeasonToggleState(view = state.currentGameLogsView) {
  // DataHub Game Logs modal season dropdown:
  // marks the year selector as active only for the year-backed GameLog/Season
  // views, and visually disables it when Career is selected.
  if (!gameLogsSeasonToggle) {
    return;
  }
  const normalizedView = view === "career" ? "career" : (view === "szn" ? "szn" : "gl");
  const isYearBackedView = normalizedView === "gl" || normalizedView === "szn";
  gameLogsSeasonToggle.classList.toggle("is-active", isYearBackedView);
  gameLogsSeasonToggle.classList.toggle("is-disabled", !isYearBackedView);
  gameLogsSeasonToggle.setAttribute("aria-disabled", isYearBackedView ? "false" : "true");
  if (!isYearBackedView) {
    closeDataHubGameLogsSeasonMenu();
  }
}

function toggleDataHubGameLogsSeasonMenu() {
  // DataHub Game Logs modal season dropdown:
  // opens the styled 2025/2026 menu in the same nav row as the view switcher.
  if (!gameLogsSeasonMenu || !gameLogsSeasonToggle) {
    return;
  }
  if (gameLogsSeasonToggle.getAttribute("aria-disabled") === "true") {
    closeDataHubGameLogsSeasonMenu();
    return;
  }
  const shouldOpen = gameLogsSeasonMenu.classList.contains("hidden");
  gameLogsSeasonMenu.classList.toggle("hidden", !shouldOpen);
  gameLogsSeasonToggle.setAttribute("aria-expanded", shouldOpen ? "true" : "false");
}

function setDataHubSelectedGameLogsSeason(season, { resetCareer = true } = {}) {
  // DataHub Game Logs modal season dropdown:
  // tracks the year for the loaded GameLog/Season snapshot; Career retains its
  // historical CSV source and remains independent of the season switch.
  const normalizedSeason = season === "2026" ? "2026" : DATAHUB_GAME_LOGS_YEAR;
  state.currentModalSeason = normalizedSeason;
  if (gameLogsSeasonLabel) {
    gameLogsSeasonLabel.textContent = normalizedSeason;
  }
  gameLogsSeasonOptions.forEach((option) => {
    const isSelected = option.dataset.gamelogsSeasonValue === normalizedSeason;
    option.classList.toggle("is-selected", isSelected);
    option.setAttribute("aria-selected", isSelected ? "true" : "false");
  });
  if (resetCareer && state.currentGameLogsView === "career") {
    setDataHubGameLogsView("gl");
  }
}

function syncDataHubCareerRowHeights() {
  // DataHub Career table row alignment:
  // after the Career view is visible, measure matching body rows in the frozen
  // and horizontal panes and lock both sides to the same pixel height.
  const careerNode = modalBody?.querySelector(".game-logs-career-view:not(.hidden)");
  if (!careerNode) {
    return;
  }
  const frozenRows = Array.from(careerNode.querySelectorAll(".career-stats-frozen-pane tbody tr"));
  const scrollRows = Array.from(careerNode.querySelectorAll(".career-stats-scroll-table-wrap tbody tr"));
  if (!frozenRows.length || !scrollRows.length) {
    return;
  }
  [...frozenRows, ...scrollRows].forEach((row) => {
    row.style.height = "";
    row.style.minHeight = "";
    row.style.maxHeight = "";
    row.querySelectorAll("td").forEach((cell) => {
      cell.style.height = "";
      cell.style.minHeight = "";
      cell.style.maxHeight = "";
    });
  });
  window.requestAnimationFrame(() => {
    const visibleCareerNode = modalBody?.querySelector(".game-logs-career-view:not(.hidden)");
    if (!visibleCareerNode) {
      return;
    }
    const visibleFrozenRows = Array.from(visibleCareerNode.querySelectorAll(".career-stats-frozen-pane tbody tr"));
    const visibleScrollRows = Array.from(visibleCareerNode.querySelectorAll(".career-stats-scroll-table-wrap tbody tr"));
    const rowCount = Math.min(visibleFrozenRows.length, visibleScrollRows.length);
    for (let index = 0; index < rowCount; index += 1) {
      const frozenRow = visibleFrozenRows[index];
      const scrollRow = visibleScrollRows[index];
      const rowHeight = Math.ceil(Math.max(
        frozenRow.getBoundingClientRect().height,
        scrollRow.getBoundingClientRect().height,
      ));
      if (!Number.isFinite(rowHeight) || rowHeight <= 0) {
        continue;
      }
      [frozenRow, scrollRow].forEach((row) => {
        row.style.height = `${rowHeight}px`;
        row.style.minHeight = `${rowHeight}px`;
        row.style.maxHeight = `${rowHeight}px`;
        row.querySelectorAll("td").forEach((cell) => {
          cell.style.height = `${rowHeight}px`;
          cell.style.minHeight = `${rowHeight}px`;
          cell.style.maxHeight = `${rowHeight}px`;
        });
      });
    }
  });
}

function attachGameLogsModalListeners() {
  if (!gameLogsModal || gameLogsModal.dataset.datahubWired) {
    return;
  }
  gameLogsModal.dataset.datahubWired = "true";
  initializeDataHubStatsKeyMarkup();

  gameLogsModal.addEventListener("click", (event) => {
    if (event.target?.closest?.(".modal-close-btn")) {
      closeDataHubModal();
      return;
    }

    // DataHub team navigation uses its own season and KTC snapshots; switching
    // back preserves the player's selected view and all existing modal panels.
    const teamTrigger = event.target?.closest?.("[data-team-modal-open]");
    if (teamTrigger) {
      dataHubOpenTeamView(teamTrigger);
      return;
    }
    if (event.target?.closest?.("[data-team-modal-back]")) {
      dataHubResetTeamView({ restoreFocus: true });
      return;
    }
    const teamPlayer = event.target?.closest?.("[data-team-player-id]");
    if (teamPlayer) {
      const player = dataHubTeamPlayers(state.currentGameLogsPlayer?.team)
        .find(entry => entry.id === teamPlayer.dataset.teamPlayerId);
      if (player) {
        const season = state.currentModalSeason;
        dataHubResetTeamView();
        openDataHubGameLogs({ __meta: { ...player, playerId: player.id, hasGameLogsSupport: true } }, null, { season });
      }
      return;
    }

    const seasonToggle = event.target?.closest?.("[data-gamelogs-season-toggle]");
    if (seasonToggle) {
      event.preventDefault();
      toggleDataHubGameLogsSeasonMenu();
      return;
    }

    const seasonOption = event.target?.closest?.("[data-gamelogs-season-value]");
    if (seasonOption) {
      event.preventDefault();
      const season = seasonOption.dataset.gamelogsSeasonValue;
      const player = state.currentGameLogsPlayer;
      closeDataHubGameLogsSeasonMenu();
      if (player && season !== state.currentModalSeason) {
        const row = getDataHubStatsRowsForSeason(season).find((entry) => entry.__meta.playerId === player.id)
          || { __meta: { playerId: player.id, name: player.name, fullName: player.fullName, pos: player.pos, team: player.team, hasGameLogsSupport: true } };
        openDataHubGameLogs(row, null, { season, view: state.currentGameLogsView === "career" ? "gl" : state.currentGameLogsView, consistencyStat: state.currentConsistencyStat });
      }
      return;
    }

    // DataHub ownership prompt escape hatch:
    // keep the missing-username recovery entirely inside the local modal by
    // letting users jump straight back to Game Logs without leaving DataHub.
    if (event.target?.closest?.("[data-datahub-ownership-back]")) {
      switchDataHubModalTab("gamelogs");
    }
  });
  gameLogsModal.addEventListener("submit", (event) => {
    const promptForm = event.target?.closest?.("[data-datahub-ownership-form]");
    if (!(promptForm instanceof HTMLFormElement)) {
      return;
    }

    // DataHub ownership username submit:
    // intercept the inline prompt form so the ownership tab can resolve the
    // Sleeper user locally without redirecting or depending on app.js.
    event.preventDefault();
    handleDataHubOwnershipUsernameSubmit(promptForm);
  });
  gameLogsModal.addEventListener("input", (event) => {
    const promptInput = event.target?.closest?.("[data-datahub-ownership-input]");
    if (!(promptInput instanceof HTMLInputElement)) {
      return;
    }

    // DataHub ownership prompt status reset:
    // clear stale validation text as soon as the user edits the username field
    // so retries feel responsive inside the modal.
    clearDataHubOwnershipPromptStatus(promptInput.form);
  });
  modalOverlay?.addEventListener("click", closeDataHubModal);
  gameLogsModal.addEventListener("keydown", dataHubTeamKeydown);
  window.addEventListener("resize", dataHubFitTeamText);
  // Team cards can reveal a font after fonts.ready already resolved; refit
  // when that face finishes loading so long names never spill into adjacent cards.
  document.fonts?.addEventListener("loadingdone", dataHubFitTeamText);
  document.addEventListener("click", (event) => {
    if (!gameLogsSeasonDropdown?.contains(event.target)) {
      closeDataHubGameLogsSeasonMenu();
    }
    if (!gameLogsStatDropdown?.contains(event.target)) {
      closeDataHubConsistencyStatMenu();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && gameLogsModal && !gameLogsModal.classList.contains("hidden")) {
      if (gameLogsStatMenu && !gameLogsStatMenu.classList.contains("hidden")) {
        closeDataHubConsistencyStatMenu({ restoreFocus: true });
        return;
      }
      if (gameLogsSeasonMenu && !gameLogsSeasonMenu.classList.contains("hidden")) {
        closeDataHubGameLogsSeasonMenu();
        return;
      }
      closeDataHubModal();
    }
  });
  window.addEventListener("resize", () => {
    if (state.currentGameLogsView === "career") {
      syncDataHubCareerRowHeights();
    }
    if (state.currentGameLogsView === "consistency" && !gameLogsModal?.classList.contains("hidden")) {
      renderDataHubConsistencyChart();
    }
  });
  gameLogsModalTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const key = tab.dataset.modalTab;
      if (key) {
        switchDataHubModalTab(key);
      }
    });
  });
  gameLogsViewButtons.forEach((button) => {
    button.addEventListener("click", () => {
      setDataHubGameLogsView(button.dataset.gamelogsView);
    });
  });
  gameLogsNavButtons.forEach((button) => {
    button.addEventListener("click", () => {
      // DataHub dock: every press selects its destination, even if its top
      // Weekly/Season segment is already visually active in a related panel.
      const view = button.dataset.gamelogsPanel;
      if (view === "team") {
        dataHubOpenTeamView(button);
        return;
      }
      dataHubResetTeamView();
      setDataHubGameLogsView(view);
    });
  });
  gameLogsPerformanceToggle?.addEventListener("click", () => {
    setDataHubGameLogsView(resolveGameLogsNavigation(state.currentGameLogsView).performanceAction);
  });
  attachDataHubConsistencyStatListeners();
}

function openDataHubModal(season = state.statsSeason) {
  if (!gameLogsModal) {
    return;
  }
  dataHubResetTeamView();
  // Veteran modal mode:
  // explicitly restore the existing tab strip before every Game Logs launch so
  // a previous rookie-only Ownership open can never alter veteran behavior.
  setDataHubModalOwnershipOnly(false);
  gameLogsModal.classList.remove("hidden");
  statsKeyContainer?.classList.add("hidden");
  radarChartContainer?.classList.add("hidden");
  consistencyContainer?.classList.add("hidden");
  setDataHubSelectedGameLogsSeason(season, { resetCareer: false });
  closeDataHubGameLogsSeasonMenu();
  setDataHubGameLogsView("gl");
  switchDataHubModalTab("gamelogs");
}

function closeDataHubModal() {
  dataHubResetTeamView();
  dataHubGameLogsRequestSeq += 1;
  dataHubGameLogsProfile.invalidate();
  if (!gameLogsModal) {
    return;
  }
  gameLogsModal.classList.add("hidden");
  gameLogsModal.classList.remove("loading");
  gameLogsModal.querySelector(".game-logs-loading-container")?.remove();
  closeDataHubGameLogsSeasonMenu();
  closeDataHubConsistencyStatMenu();
  modalBody?.classList.remove("loading");
  modalBody?.replaceChildren();
  statsKeyContainer?.classList.add("hidden");
  radarChartContainer?.classList.add("hidden");
  consistencyContainer?.classList.add("hidden");
  if (dataHubRadarChartInstance) {
    dataHubRadarChartInstance.destroy();
    dataHubRadarChartInstance = null;
  }
  if (dataHubCurveSvg) {
    dataHubCurveSvg.remove();
    dataHubCurveSvg = null;
  }
  const radarContent = radarChartContainer?.querySelector(".radar-chart-content");
  if (radarContent) {
    radarContent.innerHTML = "";
  }
  const ownershipBody = document.querySelector("#glOwnershipBody");
  const ownershipChips = document.querySelector("#glOwnershipSummaryChips");
  const ownershipLeft = document.querySelector("#glOwnershipLeft");
  const ownershipVitals = document.querySelector("#glOwnershipPlayerVitals");
  if (ownershipBody) ownershipBody.innerHTML = "";
  if (ownershipChips) ownershipChips.innerHTML = "";
  if (ownershipLeft) ownershipLeft.innerHTML = "";
  if (ownershipVitals) ownershipVitals.innerHTML = "";
  clearDataHubPendingPlayerButton();
  state.currentGameLogsPlayer = null;
  state.currentGameLogsPlayerRanks = null;
  state.currentGameLogsSummary = null;
  state.currentGameLogsFooterStats = null;
  state.currentConsistencyData = null;
  state.currentConsistencyStat = "fpts";
  setDataHubModalOwnershipOnly(false);
}

function setDataHubModalOwnershipOnly(isOwnershipOnly) {
  if (!gameLogsModal) {
    return;
  }

  // Rookie Ownership modal mode:
  // hide the Game Logs/Ownership tab interface only for direct rookie opens;
  // the veteran launcher calls this with false and retains the original UI.
  gameLogsModal.classList.toggle("gamelogs-modal-container--ownership-only", isOwnershipOnly);
  gameLogsModal.dataset.modalMode = isOwnershipOnly ? "ownership-only" : "gamelogs";
  gameLogsModalTabList?.classList.toggle("hidden", isOwnershipOnly);
  if (isOwnershipOnly) {
    gameLogsModalTabList?.setAttribute("aria-hidden", "true");
  } else {
    gameLogsModalTabList?.removeAttribute("aria-hidden");
  }
}

function isDataHubOwnershipOnlyModal() {
  return gameLogsModal?.dataset.modalMode === "ownership-only";
}

function openDataHubOwnershipOnlyModal() {
  dataHubGameLogsProfile.invalidate();
  if (!gameLogsModal) {
    return;
  }

  dataHubResetTeamView();

  setDataHubModalOwnershipOnly(true);
  gameLogsModal.classList.remove("hidden", "loading");
  gameLogsModal.querySelector(".game-logs-loading-container")?.remove();
  statsKeyContainer?.classList.add("hidden");
  radarChartContainer?.classList.add("hidden");
  consistencyContainer?.classList.add("hidden");
  switchDataHubModalTab("ownership");
}

function setDataHubGameLogsView(view) {
  // DataHub only: content and navigation share one state. The top switcher's
  // visual selection describes the data period; pressing it still opens the
  // full Weekly, Season or Career table, including an already-selected period.
  const normalizedView = resolveGameLogsNavigation(view).content;
  // The existing Key overlay keeps the period it was opened from. Career's
  // reference view continues to use Weekly, as in the previous modal.
  if (normalizedView === "key" && state.currentGameLogsView !== "key") {
    state.currentGameLogsKeyPeriod = resolveGameLogsNavigation(state.currentGameLogsView).topView === "szn" ? "szn" : "gl";
  }
  state.currentGameLogsView = normalizedView;
  closeDataHubGameLogsSeasonMenu();
  closeDataHubConsistencyStatMenu();
  modalBody?.querySelectorAll(".game-logs-table-container, .no-logs[data-gamelogs-view='gl']").forEach((node) => {
    node.classList.toggle("hidden", normalizedView !== "gl");
  });
  modalBody?.querySelectorAll(".game-logs-szn-view").forEach((node) => {
    node.classList.toggle("hidden", normalizedView !== "szn");
  });
  modalBody?.querySelectorAll(".game-logs-career-view").forEach((node) => {
    node.classList.toggle("hidden", normalizedView !== "career");
  });
  statsKeyContainer?.classList.toggle("hidden", normalizedView !== "key");
  radarChartContainer?.classList.toggle("hidden", normalizedView !== "performance");
  consistencyContainer?.classList.toggle("hidden", normalizedView !== "consistency");
  syncDataHubGameLogsNavigation();
  if (normalizedView === "performance" && state.currentGameLogsPlayer && !gameLogsModal?.classList.contains("loading")) {
    renderDataHubRadarChart(state.currentGameLogsPlayer.id, state.currentGameLogsPlayer.pos);
  }
  if (normalizedView === "consistency") renderDataHubConsistencyChart();
  if (normalizedView === "career") {
    syncDataHubCareerRowHeights();
  }
}

function syncDataHubGameLogsNavigation() {
  const navigation = resolveGameLogsNavigation(state.currentGameLogsView);
  const topView = navigation.content === "key" ? state.currentGameLogsKeyPeriod : navigation.topView;
  const isTeamView = gameLogsModal?.classList.contains("is-team-view");
  const isOwnershipView = gameLogsModal?.classList.contains("is-ownership-view");
  gameLogsDock?.classList.toggle("hidden", Boolean(isOwnershipView));
  syncDataHubGameLogsSeasonToggleState(topView);
  gameLogsViewButtons.forEach((button) => {
    const active = button.dataset.gamelogsView === topView;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  gameLogsNavButtons.forEach((button) => {
    const active = button.dataset.gamelogsPanel === (isTeamView ? "team" : navigation.navView);
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
    if (button.dataset.gamelogsPanel === "team") {
      button.disabled = !dataHubTeamNames[dataHubTeamKey(state.currentGameLogsPlayer?.team)];
    }
    if (button.dataset.gamelogsPanel === "performance") {
      button.setAttribute("aria-controls", navigation.content === "szn" ? "modal-body" : "radar-chart-container");
    }
  });
  gameLogsPerformanceControl?.classList.toggle("hidden", isTeamView || !navigation.performanceAction);
  gameLogsStatDropdown?.classList.toggle("hidden", isTeamView || navigation.content !== "consistency");
  const isSeasonStats = navigation.content === "szn";
  const currentLabel = gameLogsPerformanceControl?.querySelector("[data-gamelogs-performance-current]");
  const actionLabel = gameLogsPerformanceControl?.querySelector("[data-gamelogs-performance-action]");
  if (currentLabel) currentLabel.textContent = isSeasonStats ? "Season Stats" : "Performance Overview";
  if (actionLabel) actionLabel.textContent = isSeasonStats ? "Performance Overview" : "Season Stats";
  gameLogsPerformanceToggle?.setAttribute("aria-controls", isSeasonStats ? "radar-chart-container" : "modal-body");
}

function switchDataHubModalTab(tabKey) {
  const gameLogsPane = document.querySelector("#gamelogs-tab-pane");
  const ownershipPane = document.querySelector("#gamelogs-ownership-pane");
  if (!gameLogsPane || !ownershipPane) {
    return;
  }
  // Ownership-only rookie opens cannot be switched into Game Logs, even if a
  // future caller attempts to change the hidden tab state programmatically.
  const resolvedTabKey = isDataHubOwnershipOnlyModal() ? "ownership" : tabKey;
  gameLogsModalTabs.forEach((button) => {
    const isActive = button.dataset.modalTab === resolvedTabKey;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-selected", isActive ? "true" : "false");
  });
  // Veterans keep one live profile above both lower views. Direct rookie
  // Ownership launches retain their original standalone header and skip logs.
  const ownershipOnly = isDataHubOwnershipOnlyModal();
  gameLogsModal.classList.toggle("is-ownership-view", resolvedTabKey === "ownership");
  if (ownershipOnly) {
    gameLogsModal.insertBefore(ownershipPane, gameLogsModal.querySelector("#gamelogs-team-pane"));
    ownershipPane.setAttribute("role", "dialog");
    ownershipPane.setAttribute("aria-modal", "true");
    ownershipPane.setAttribute("aria-labelledby", "glOwnershipPlayerName");
    ownershipPane.removeAttribute("aria-label");
  } else {
    if (ownershipPane.parentElement !== gameLogsPane) gameLogsPane.appendChild(ownershipPane);
    ownershipPane.setAttribute("role", "region");
    ownershipPane.setAttribute("aria-label", "Player ownership");
    ownershipPane.removeAttribute("aria-modal");
    ownershipPane.removeAttribute("aria-labelledby");
    gameLogsPane.classList.remove("hidden");
  }
  if (resolvedTabKey === "ownership") {
    gameLogsPane.classList.toggle("hidden", ownershipOnly);
    ownershipPane.classList.remove("hidden");
    const playerId = String(state.currentGameLogsPlayer?.id || "").trim();
    if (playerId) {
      renderDataHubOwnershipPane(playerId);
      // On phones the historical identity fallback may only be needed once
      // the Ownership pane is opened from a current-season player.
      if (dataHubMobileView && !state.statsRowsBase.length) {
        const request = dataHubGameLogsRequestSeq;
        void warmDataHubHistoricalSeason().then(() => {
          if (request === dataHubGameLogsRequestSeq && gameLogsModal.classList.contains("is-ownership-view")) {
            renderDataHubOwnershipPane(playerId);
          }
        });
      }
      if (state.userId && !hasDataHubOwnershipContextLoaded()) {
        loadDataHubOwnershipContextForUser()
          .then(() => {
            if (state.currentGameLogsPlayer?.id) {
              renderDataHubOwnershipPane(state.currentGameLogsPlayer.id);
            }
          })
          .catch(() => {
            const body = document.querySelector("#glOwnershipBody");
            if (body) {
              body.innerHTML = '<div class="ownership-modal-empty">Unable to load ownership data right now.</div>';
            }
          });
      }
    }
  } else {
    gameLogsPane.classList.remove("hidden");
    ownershipPane.classList.add("hidden");
  }
  closeDataHubConsistencyStatMenu();
  syncDataHubGameLogsNavigation();
  // Returning from Ownership after a resize needs the visible chart's actual
  // dimensions; its SVG cannot be measured while the player pane is hidden.
  if (resolvedTabKey === "gamelogs" && state.currentGameLogsView === "consistency") renderDataHubConsistencyChart();
  if (resolvedTabKey === "gamelogs" && state.currentGameLogsView === "career") syncDataHubCareerRowHeights();
}

async function openDataHubRookieOwnership(row, triggerButton = null) {
  const meta = row?.__meta;
  if (!isDataHubRookiesView() || !canOpenDataHubOwnership(meta)) {
    return;
  }

  const requestSeq = ++dataHubGameLogsRequestSeq;
  const playerId = String(meta.playerId || "").trim();
  const isStaleRequest = () => requestSeq !== dataHubGameLogsRequestSeq;
  state.currentGameLogsPlayer = buildDataHubModalPlayer(meta);
  state.currentGameLogsPlayerRanks = null;
  state.currentGameLogsSummary = null;
  setDataHubPendingPlayerButton(triggerButton);

  // Direct rookie Ownership launch:
  // open the existing page-local Ownership dialog immediately, with its tab
  // strip suppressed, and intentionally skip ensureDataHubGameLogsData().
  openDataHubOwnershipOnlyModal();
  renderDataHubOwnershipPane(playerId);

  try {
    await Promise.all([
      fetchDataHubSleeperPlayers().catch((error) => {
        console.error("Unable to refresh Sleeper player details for rookie ownership.", error);
      }),
      ensureDataHubSupplementalData(),
      bootstrapDataHubUserContext(),
    ]);
    if (isStaleRequest()) {
      return;
    }

    state.currentGameLogsPlayer = buildDataHubModalPlayer(meta);
    renderDataHubOwnershipPane(playerId);

    if (state.userId && !hasDataHubOwnershipContextLoaded()) {
      await loadDataHubOwnershipContextForUser();
      if (isStaleRequest()) {
        return;
      }
      renderDataHubOwnershipPane(playerId);
    }
  } catch (error) {
    console.error("Unable to prepare DataHub rookie ownership data.", error);
    if (isStaleRequest()) {
      return;
    }
    const body = document.querySelector("#glOwnershipBody");
    if (body) {
      body.innerHTML = '<div class="ownership-modal-empty">Unable to load ownership data right now.</div>';
    }
  } finally {
    if (!isStaleRequest()) {
      clearDataHubPendingPlayerButton();
    }
  }
}

async function openDataHubGameLogs(row, triggerButton = null, { season = state.statsSeason, view = "gl", consistencyStat = "fpts" } = {}) {
  const meta = row?.__meta;
  if (!canOpenDataHubGameLogs(meta)) {
    return;
  }
  const requestSeq = ++dataHubGameLogsRequestSeq;
  state.currentGameLogsPlayer = null;
  state.currentGameLogsPlayerRanks = null;
  state.currentGameLogsSummary = null;
  state.currentConsistencyData = null;
  state.currentConsistencyStat = consistencyStat;
  const isStaleRequest = () => requestSeq !== dataHubGameLogsRequestSeq;

  // DataHub player-tap feedback:
  // promote the clicked name button into a scoped loading state immediately so
  // the interaction feels responsive even before the modal data promise settles.
  setDataHubPendingPlayerButton(triggerButton);

  const loadingPlayer = buildDataHubModalPlayer(meta);
  state.currentGameLogsPlayer = loadingPlayer;
  prepareDataHubModalForLoading(loadingPlayer);
  openDataHubModal(season);
  dataHubGameLogsProfile.begin(loadingPlayer);
  state.currentGameLogsView = view;
  showDataHubLoadingPanel();

  try {
    const snapshot = await ensureDataHubGameLogsData(season);
    if (isStaleRequest()) {
      return;
    }

    activateDataHubSeasonSnapshot(snapshot);
    const seasonMeta = getDataHubStatsRowsForSeason(season).find((entry) => entry.__meta.playerId === meta.playerId)?.__meta
      || { ...meta, fpts: null, ppg: null, gmPlayed: null };
    const player = buildDataHubModalPlayer(seasonMeta);
    state.currentGameLogsPlayer = player;
    modalPlayerName.textContent = player.fullName || player.name || "Player";
    dataHubGameLogsProfile.updateName(player);

    const gameLogs = await fetchDataHubGameLogs(player.id, season);
    if (isStaleRequest()) {
      return;
    }

    const playerRanks = buildDataHubPlayerRanks(player.id, seasonMeta);
    if (isStaleRequest()) {
      return;
    }

    await renderDataHubGameLogs(gameLogs, player, playerRanks, requestSeq);
  } catch (error) {
    console.error("Unable to prepare DataHub game logs data.", error);
    if (isStaleRequest()) {
      return;
    }
    clearDataHubPendingPlayerButton();
    gameLogsModal?.classList.remove("loading");
    gameLogsModal?.querySelector(".game-logs-loading-container")?.remove();
    modalBody?.classList.remove("loading");
  }
}

function buildDataHubModalPlayer(meta) {
  const playerData = state.sleeperPlayers?.[meta.playerId] || {};
  const firstName = String(playerData.first_name || "").trim();
  const lastName = String(playerData.last_name || "").trim();
  const fullName = `${firstName} ${lastName}`.trim() || meta.fullName || meta.name;
  return {
    id: meta.playerId,
    name: meta.name,
    fullName,
    pos: meta.pos || playerData.position || "WR",
    team: meta.team || playerData.team || "FA",
    ktc: Number.isFinite(meta.ktc) ? meta.ktc : (Number.isFinite(meta.value) ? meta.value : 0),
    posRank: meta.posRankText,
    overallRank: Number.isFinite(meta.overallKtcRank) ? meta.overallKtcRank : meta.rank,
  };
}

function prepareDataHubModalForLoading(player) {
  // DataHub modal pre-open state:
  // clear prior player chrome before async game log work starts so the modal can
  // open instantly with the new player name and the existing loading panel.
  modalPlayerName.textContent = player.fullName || player.name || "Player";
  modalPlayerVitals?.replaceChildren();
  modalSummaryChips?.replaceChildren();
  modalBody?.replaceChildren();
  document.querySelector("#modal-header .modal-header-left-container")?.remove();
}

function setDataHubPendingPlayerButton(button) {
  if (state.currentGameLogsTriggerButton && state.currentGameLogsTriggerButton !== button) {
    clearDataHubPendingPlayerButton(state.currentGameLogsTriggerButton);
  }
  if (!button) {
    state.currentGameLogsTriggerButton = null;
    return;
  }

  state.currentGameLogsTriggerButton = button;
  button.classList.add("is-loading");
  button.setAttribute("aria-busy", "true");
}

function clearDataHubPendingPlayerButton(button = state.currentGameLogsTriggerButton) {
  if (!button) {
    state.currentGameLogsTriggerButton = null;
    return;
  }

  button.classList.remove("is-loading");
  button.removeAttribute("aria-busy");
  if (state.currentGameLogsTriggerButton === button) {
    state.currentGameLogsTriggerButton = null;
  }
}

function showDataHubLoadingPanel() {
  const modalContent = gameLogsModal?.querySelector(".modal-content");
  if (!modalContent || !modalBody) {
    return;
  }
  modalBody.classList.add("loading");
  gameLogsModal.classList.add("loading");
  modalContent.querySelector(".game-logs-loading-container")?.remove();
  const panel = document.createElement("div");
  panel.className = "game-logs-loading-container";
  panel.innerHTML = `
    <div class="game-logs-loading-content">
      <div class="game-logs-loading-spinner"></div>
      <p class="game-logs-loading-message">
        <strong>Syncing Game Logs ⇄</strong>
        Fetching DataHub game log data for the selected player.<br /><br />
        — This may take a few seconds...
      </p>
    </div>
    <p class="game-logs-loading-footer">
      <em>DataHub keeps the modal self-contained, so the first open hydrates all local game log sources for this session.</em>
    </p>
  `;
  modalContent.appendChild(panel);
}

// Cache by year, and return immutable-in-use snapshots. Callers activate a
// snapshot only after their request guard passes, so late requests cannot mix years.
async function ensureDataHubGameLogsData(season = state.currentModalSeason) {
  if (state.seasonDataCache[season]) return state.seasonDataCache[season];
  if (!state.seasonDataPromises[season]) {
    state.seasonDataPromises[season] = (async () => {
      await Promise.all([
        fetchDataHubSleeperPlayers(), ensureDataHubSupplementalData(), bootstrapDataHubUserContext(),
        dataHubMobileView && season === "2025" ? warmDataHubHistoricalSeason() : null,
      ]);
      let seasonStats, seasonRanks, weeklyStats, profileSource;
      if (season === "2026") {
        const source = await ensureDataHub2026Data();
        // Weekly CSV/schedule are modal-only dependencies. Reuse the season CSV so
        // opening Game Logs or Compare does not change volume thresholds or
        // totals; recorded weeks refine only the Stats scoring exception.
        const [recordedSource, projectionSource] = await Promise.all([
          ensureDataHubWeeklyRows(), prepareDataHub2026Projections()
        ]);
        const weeklySource = await load2026WeeklySourceData({
          seasonRows: source.rawRows,
          parseCsv,
          weeklySource: recordedSource,
          projectionSource,
          scheduleUrl: new URL("../data/NFL-2026_Stats/NFL-Schedule/Schedule2026.csv", window.location.href),
        });
        source.weeklyRows = weeklySource.weeklyRows;
        // Profile SOS retains the complete calculated allowance/schedule maps from this same
        // read. Defense display reversal never changes these underlying ranks.
        profileSource = { scheduleByTeam: weeklySource.scheduleByTeam, defenseByTeam: weeklySource.defenseByTeam,
          matchupRanksByTeam: weeklySource.matchupRanksByTeam };
        if (Object.keys(weeklySource.weekErrors).length) {
          console.warn("DataHub skipped unavailable or invalid 2026 weeks:", weeklySource.weekErrors);
        }
        seasonStats = parseDataHubSeasonStatsRows(source.rawRows);
        weeklyStats = Object.fromEntries(Object.entries(source.weeklyRows).map(([week, rows]) => [week, parseDataHubWeeklyStatsRows(rows)]));
      } else {
        const [seasonText, rankText, ...weekTexts] = await Promise.all([
          fetchCsvText(),
          fetchDataHubText(new URL(DATAHUB_COMPARISON_SEASON_RANKS_URL, window.location.href)),
          ...Array.from({ length: DATAHUB_MAX_WEEKS }, (_, index) => fetchDataHubText(new URL(`../data/NFL-2025_Stats/WeeklyStats/WK${index + 1}.csv`, window.location.href), { allowFailure: true })),
        ]);
        // Historical SOS reuses the archive already fetched for these logs.
        profileSource = historicalSosSource(weekTexts.map((text, index) => ({ week: index + 1, rows: parseCsv(text) })));
        seasonStats = parseDataHubSeasonStatsRows(parseCsv(seasonText));
        seasonRanks = parseDataHubSeasonRanksRows(parseCsv(rankText));
        weeklyStats = Object.fromEntries(weekTexts.map((text, index) => [index + 1, parseDataHubWeeklyStatsRows(parseCsv(text))]));
      }
      // Share the results cutoff with the Stats scoring exception and divider.
      // Schedule/projection-only rows and BYEs do not advance the season week.
      const latestRecordedWeek = Object.entries(weeklyStats).reduce((latest, [week, players]) => (
        Object.values(players).some((stats) => isDataHubRecordedWeek(stats, stats.pos, season))
          ? Math.max(latest, Number(week)) : latest
      ), 0);
      // Rebuild every modal stat rank together: adding exception players must
      // renumber the full qualified pool, not just fill their missing ranks.
      const rankPlayers = Object.entries(seasonStats).map(([id, stats]) => ({
        id, pos: stats.pos, seasonStats: { ...stats, fpts: stats.fpts_ppr },
      }));
      seasonRanks = computeDataHubComparisonSeasonRankSets(rankPlayers,
        getDataHubGameLogsQualifiedIds(season, latestRecordedWeek || getStatsElapsedWeeks(season))).positional;
      profileSource = { ...profileSource, latestRecordedWeek };
      const snapshot = { season, seasonStats, seasonRanks, weeklyStats, latestRecordedWeek, profileSource };
      state.seasonDataCache[season] = snapshot;
      rebuildStatsPositionalRanks();
      if (state.activePageView === "stats") refreshGrid();
      return snapshot;
    })().finally(() => { delete state.seasonDataPromises[season]; });
  }
  return state.seasonDataPromises[season];
}

function activateDataHubSeasonSnapshot(snapshot) {
  state.playerSeasonStats = snapshot.seasonStats;
  state.playerSeasonRanks = snapshot.seasonRanks;
  state.playerWeeklyStats = snapshot.weeklyStats;
  state.weeklyStats = snapshot.weeklyStats;
  state.modalRankCache = buildDataHubModalRankCache(getDataHubStatsRowsForSeason(snapshot.season), snapshot.season);
}

async function bootstrapDataHubUserContext() {
  const queryUsername = new URLSearchParams(window.location.search).get("username") || "";
  const storedUsername = readStoredUsername();
  const username = String(queryUsername || storedUsername || "").trim();
  state.username = username;
  if (!username) {
    state.userId = "";
    return;
  }
  try {
    const user = await fetchDataHubJson(`${DATAHUB_SLEEper_API_BASE}/user/${encodeURIComponent(username)}`);
    state.userId = user?.user_id || "";
    if (user?.user_id) {
      state.username = user.display_name || user.username || username;
    }
    if (queryUsername) {
      try {
        localStorage.setItem("sleeper_username", username);
      } catch (error) {}
    }
  } catch (error) {
    state.userId = "";
  }
}

async function fetchDataHubSleeperPlayers({ force = false } = {}) {
  if (!force && Object.keys(state.sleeperPlayers || {}).length) {
    return state.sleeperPlayers;
  }
  const payload = await fetchDataHubJson(`${DATAHUB_SLEEper_API_BASE}/players/nfl`);
  state.sleeperPlayers = payload || Object.create(null);
  return state.sleeperPlayers;
}

async function fetchDataHubGameLogs(playerId, season = state.currentModalSeason) {
  const snapshot = await ensureDataHubGameLogsData(season);
  return Object.entries(snapshot.weeklyStats)
    .filter(([, players]) => players[playerId])
    .map(([week, players]) => ({ week: Number(week), stats: players[playerId] }))
    .sort((left, right) => left.week - right.week);
}

function getDataHubCombinedWeeklyStats() {
  // Season and weekly CSVs are authoritative for 2026; archived CSVs supply
  // 2025. Never overlay a different live Sleeper season onto either dataset.
  return state.weeklyStats;
}

function buildDataHubPlayerRanks(playerId, meta) {
  const cacheEntry = state.modalRankCache?.[playerId] || {};
  return {
    total_pts: Number.isFinite(meta?.fpts) ? meta.fpts.toFixed(1) : "0.0",
    ppg: Number.isFinite(meta?.ppg) ? meta.ppg.toFixed(1) : "0.0",
    posRank: cacheEntry.posRank || null,
    overallRank: cacheEntry.overallRank || null,
    ppgPosRank: cacheEntry.ppgPosRank || null,
    ppgOverallRank: cacheEntry.ppgOverallRank || null,
    gamesPlayed: Number.isFinite(meta?.gmPlayed) ? meta.gmPlayed : 0,
  };
}

function parseDataHubSeasonStatsRows(rows) {
  const seasonStats = Object.create(null);
  rows.forEach((row) => {
    const playerId = String(row.SLPR_ID || row.slpr_id || "").trim();
    if (!playerId) {
      return;
    }
    const stats = {};
    Object.entries(row).forEach(([header, value]) => {
      const normalizedHeader = normalizeSheetHeader(header);
      if (normalizedHeader !== header && normalizedHeader in row) return;
      if (normalizedHeader === "SLPR_ID") {
        return;
      }
      const statKey = DATAHUB_PLAYER_STAT_HEADER_MAP[normalizedHeader];
      if (statKey) {
        const parsedValue = parseDataHubStatValue(normalizedHeader, value);
        if (parsedValue !== null) {
          stats[statKey] = parsedValue;
        }
      }
    });
    stats.pos = String(row.POS || "").trim().toUpperCase();
    stats.team = String(row.TM || "").trim().toUpperCase() || "FA";
    stats.games_played = getDataHubGamesPlayedValue(row);
    stats.fpts_ppr = toComparableNumber(row.FPT_PPR ?? row.FPTS_PPR ?? row.FPTS);
    stats.fpt_ppr = stats.fpts_ppr;
    stats.ppg = Number.isFinite(toComparableNumber(row.PPG))
      ? toComparableNumber(row.PPG)
      : computePpgValue(stats.fpts_ppr, stats.games_played);
    seasonStats[playerId] = stats;
  });
  return seasonStats;
}

function parseDataHubSeasonRanksRows(rows) {
  const rankRows = Object.create(null);
  rows.forEach((row) => {
    const playerId = String(row.SLPR_ID || row.slpr_id || "").trim();
    if (!playerId) {
      return;
    }
    const ranks = {};
    Object.entries(row).forEach(([header, value]) => {
      const normalizedHeader = normalizeSheetHeader(header);
      if (normalizedHeader === "SLPR_ID") {
        return;
      }
      const statKey = DATAHUB_PLAYER_STAT_HEADER_MAP[normalizedHeader];
      if (!statKey) {
        return;
      }
      const parsedRank = toComparableNumber(value);
      if (Number.isFinite(parsedRank)) {
        ranks[statKey] = parsedRank;
      }
    });
    rankRows[playerId] = ranks;
  });
  return rankRows;
}

function parseDataHubWeeklyStatsRows(rows) {
  const weeklyStats = Object.create(null);
  rows.forEach((row) => {
    const playerId = String(row.SLPR_ID || row.slpr_id || "").trim();
    if (!playerId) {
      return;
    }
    // Retain position for season-wide recorded-week detection, using the same
    // stat order as the player's Game Logs rows.
    const stats = { pos: String(row.POS || "").trim().toUpperCase() };
    Object.entries(row).forEach(([header, value]) => {
      const normalizedHeader = normalizeSheetHeader(header);
      if (normalizedHeader !== header && normalizedHeader in row) return;
      if (normalizedHeader === "SLPR_ID") {
        return;
      }
      const metaKey = DATAHUB_WEEKLY_META_HEADER_MAP[normalizedHeader];
      if (metaKey) {
        if (metaKey === "opponent_rank") {
          const numericValue = toComparableNumber(value);
          if (Number.isFinite(numericValue)) {
            stats[metaKey] = numericValue;
          }
        } else if (String(value || "").trim()) {
          stats[metaKey] = String(value || "").trim();
        }
        return;
      }
      const statKey = DATAHUB_PLAYER_STAT_HEADER_MAP[normalizedHeader];
      if (!statKey) {
        return;
      }
      if (normalizedHeader === "PROJ") {
        stats[statKey] = String(value ?? "").trim();
        return;
      }
      const parsedValue = parseDataHubStatValue(normalizedHeader, value);
      if (parsedValue !== null) {
        stats[statKey] = parsedValue;
      }
    });
    if (typeof row.__hasRecordedStats === "boolean") stats.__hasRecordedStats = row.__hasRecordedStats;
    weeklyStats[playerId] = stats;
  });
  return weeklyStats;
}

async function fetchDataHubJson(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Request failed: ${response.status}`);
  }
  return response.json();
}

async function fetchDataHubText(url, options = {}) {
  const { allowFailure = false } = options;
  try {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`Request failed: ${response.status}`);
    }
    return response.text();
  } catch (error) {
    if (allowFailure) {
      return "";
    }
    throw error;
  }
}

function getDataHubCareerSectionsForPosition(position) {
  // DataHub game logs Career table:
  // resolves the position-specific stat groups locally so this modal does not
  // depend on the Rosters/app.js career implementation.
  const normalizedPos = String(position || "").trim().toUpperCase();
  return DATAHUB_CAREER_STAT_SECTIONS_BY_POS[normalizedPos] || DATAHUB_CAREER_STAT_SECTIONS_BY_POS.WR;
}

function getDataHubCareerDisplaySections(sections) {
  // DataHub game logs Career table:
  // expands the source Fantasy group into the requested FPTS and PPG rank/value
  // groups while leaving the source CSV columns untouched.
  return (sections || []).flatMap((section) => {
    if (section?.id !== "fantasy") {
      return [section];
    }
    return [
      { id: "fantasy-points", label: "FANTASY POINTS", tone: "fantasy", stats: ["FPTS_POS_RK", "FPTS_VALUE", "FPTS_OVR_RK"] },
      { id: "points-per-game", label: "POINTS PER GAME", tone: "fantasy", stats: ["PPG_POS_RK", "PPG_VALUE", "PPG_OVR_RK"] },
    ];
  });
}

function parseDataHubCareerStatsRows(rows) {
  // DataHub game logs Career table:
  // converts the shipped multi-season CSV into SLPR_ID-keyed arrays once, then
  // keeps each player's seasons sorted newest-to-oldest for modal rendering.
  const rowsByPlayer = Object.create(null);
  rows.forEach((row) => {
    const playerId = String(row.SLPR_ID || "").trim();
    if (!playerId) {
      return;
    }
    if (!rowsByPlayer[playerId]) {
      rowsByPlayer[playerId] = [];
    }
    rowsByPlayer[playerId].push(row);
  });
  Object.values(rowsByPlayer).forEach((playerRows) => {
    playerRows.sort((left, right) => {
      const leftSeason = Number.parseInt(left.SZN, 10);
      const rightSeason = Number.parseInt(right.SZN, 10);
      const safeLeft = Number.isFinite(leftSeason) ? leftSeason : -Infinity;
      const safeRight = Number.isFinite(rightSeason) ? rightSeason : -Infinity;
      return safeRight - safeLeft;
    });
  });
  return rowsByPlayer;
}

function getDataHubCareerNumber(value) {
  const text = String(value ?? "").trim().replace(/,/g, "").replace(/%$/, "");
  if (!text) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

function getDataHubCareerStatNumber(row, statKey) {
  // Career ranks use source precision, the same historical rate calculations
  // as the cells, and consistent percentage units. Unavailable years stay null.
  const season = Number(row.SZN);
  if (DATAHUB_CAREER_ADVANCED_STATS.has(statKey) && ![2025, 2026].includes(season)) return null;
  if (Object.prototype.hasOwnProperty.call(DATAHUB_CAREER_PER_GAME_TOTALS, statKey) && season >= 2016 && season <= 2025) {
    const games = getDataHubCareerNumber(row.G);
    const total = getDataHubCareerNumber(row[DATAHUB_CAREER_PER_GAME_TOTALS[statKey]]);
    return games > 0 && total !== null ? total / games : null;
  }
  const number = getDataHubCareerNumber(row[statKey]);
  if (number !== null && ["TS%", "SNP%", "EXPLSV%", "CPOE"].includes(statKey)) {
    return String(row[statKey]).includes("%") || Math.abs(number) > 1.5 || statKey === "CPOE" ? number : number * 100;
  }
  return number;
}

function assignDataHubCareerPositionalRanks(rows) {
  // Rank only Career's four stat groups, within each year and position. Keep
  // 2025/2026 DataHub eligibility; older CSVs have no RR qualification field,
  // so those years compare players with recorded games. Fantasy ranks stay separate.
  const maxGames = rows.filter((row) => String(row.SZN).trim() === "2026")
    .reduce((maximum, row) => {
      const games = getDataHubCareerNumber(row.G);
      return Number.isInteger(games) && games >= 0 && games <= 17 ? Math.max(maximum, games) : maximum;
    }, 0);
  const qualifierWeeks = Math.max(1, Math.min(18, Math.floor(maxGames >= 14 ? maxGames + 1 : maxGames)));
  const pools = new Map();
  rows.forEach((row) => {
    row.__careerPositionalRanks = Object.create(null);
    if (!String(row.SLPR_ID ?? "").trim() || !["QB", "RB", "WR", "TE"].includes(row.POS)
      || !(getDataHubCareerNumber(row.G) > 0)) return;
    const season = String(row.SZN).trim();
    if (["2025", "2026"].includes(season) && !isStatsSeasonRankQualified({
      ...row, __meta: { fpts: getDataHubCareerNumber(row.FPT_PPR) ?? getDataHubCareerNumber(row.FPTS) },
    }, season, qualifierWeeks, season === "2026" ? qualifierWeeks : 18)) return;
    const key = `${season}:${row.POS}`;
    if (!pools.has(key)) pools.set(key, []);
    pools.get(key).push(row);
  });
  pools.forEach((pool) => {
    const stats = getDataHubCareerSectionsForPosition(pool[0].POS)
      .filter((section) => ["passing", "receiving", "rushing", "total"].includes(section.id))
      .flatMap((section) => section.stats);
    stats.forEach((statKey) => {
      const candidates = pool.map((row) => ({ row, value: getDataHubCareerStatNumber(row, statKey) }))
        .filter(({ value }) => value !== null);
      // As in the DataHub Stats table, fewer interceptions rank higher.
      const direction = statKey === "INT" ? 1 : -1;
      candidates.sort((left, right) => direction * (left.value - right.value));
      let previous = null;
      let rank = 0;
      candidates.forEach(({ row, value }, index) => {
        if (value !== previous) rank = index + 1;
        previous = value;
        row.__careerPositionalRanks[statKey] = rank;
      });
    });
  });
}

function getDataHubCareerFormattingTier(rank, position) {
  // Career colors follow the same positional rank shown beneath the stat.
  // Missing/unqualified ranks stay unformatted; INT already ranks in reverse.
  if (!Number.isInteger(rank) || rank < 1 || !["QB", "RB", "WR", "TE"].includes(position)) return null;
  const cutoffs = position === "WR" ? DATAHUB_CAREER_FORMATTING_WR_RANK_CUTOFFS : DATAHUB_CAREER_FORMATTING_RANK_CUTOFFS;
  const interval = cutoffs.findIndex((cutoff) => rank <= cutoff);
  return interval === -1 ? 0 : 5 - interval;
}

function assignDataHubCareerFormatting(rows) {
  // Only Career's four stat groups use these fixed rank intervals, so the same
  // rank always gets the same tier across stats/seasons, regardless of pool size.
  // Existing qualification and separate Fantasy Points/PPG colors stay intact.
  rows.forEach((row) => {
    row.__careerFormattingTiers = Object.create(null);
    const stats = getDataHubCareerSectionsForPosition(row.POS)
      .filter((section) => ["passing", "receiving", "rushing", "total"].includes(section.id))
      .flatMap((section) => section.stats);
    stats.forEach((statKey) => {
      const tier = getDataHubCareerFormattingTier(row.__careerPositionalRanks?.[statKey], row.POS);
      if (tier !== null) row.__careerFormattingTiers[statKey] = tier;
    });
  });
}

function buildDataHubCareerRows(historicalRows, season2025Rows, season2026Rows) {
  // Career keeps historical totals/fantasy ranks. The 2025 advanced and rank
  // qualification fields join from SZN; 2026 stays backed by its own DH rows.
  const advancedById = new Map(season2025Rows.map((row) => [String(row.SLPR_ID).trim(), row]));
  const rows = historicalRows.filter((row) => String(row.SZN).trim() !== "2026").map((source) => {
    const row = { ...source };
    if (String(row.SZN).trim() === "2025") {
      const advanced = advancedById.get(String(row.SLPR_ID).trim());
      DATAHUB_CAREER_ADVANCED_STATS.forEach((key) => { row[key] = advanced?.[key] ?? row[key]; });
      // Qualification needs routes and unrounded PPR points from this year.
      row.RR = advanced?.RR ?? row.RR;
      row.FPT_PPR = advanced?.FPT_PPR ?? row.FPT_PPR;
    }
    return row;
  });
  const currentRows = season2026Rows.filter((row) => ["QB", "RB", "WR", "TE"].includes(row.POS)).map((source) => {
    const games = getDataHubCareerNumber(source.GM_P);
    const points = getDataHubCareerNumber(source.FPT_PPR);
    const rushTd = getDataHubCareerNumber(source.ruTD);
    const recTd = getDataHubCareerNumber(source.recTD);
    return {
      ...source,
      SZN: "2026", G: source.GM_P, PLAYER: source["PLAYER NAME"],
      FPTS: points === null ? "-" : points.toFixed(1),
      PPG: games > 0 && points !== null ? (points / games).toFixed(2) : "-",
      ttlYDS: source["YDS(t)"],
      // The shipped Career ttlTD contract counts rushing + receiving TDs.
      ttlTD: rushTd !== null && recTd !== null ? String(rushTd + recTd) : "-",
      "FPTS RK": "-", "FPTS POS RK": "-", "PPG RK": "-", "PPG POS RK": "-",
    };
  });
  // New Career fantasy ranks use unrounded DH points/rates. Preserve the
  // sheet's FPTS positional rank and compute the missing overall/PPG ranks
  // across players with recorded games, including real zero-point seasons.
  for (const metric of ["FPTS", "PPG"]) {
    const valueForRow = (row) => {
      const points = getDataHubCareerNumber(row.FPT_PPR);
      const games = getDataHubCareerNumber(row.G);
      return points !== null && games > 0 ? (metric === "FPTS" ? points : points / games) : null;
    };
    const assignRanks = (pool, positional = false) => {
      const entries = pool.map((row) => ({ row, value: valueForRow(row) }))
        .filter((entry) => entry.value !== null).sort((a, b) => b.value - a.value);
      let previous = null;
      let rank = 0;
      entries.forEach(({ row, value }, index) => {
        if (value !== previous) rank = index + 1;
        previous = value;
        const sourceRank = metric === "FPTS" ? getDataHubCareerNumber(row.PRK_PPR) : null;
        row[positional ? `${metric} POS RK` : `${metric} RK`] = positional
          ? `${row.POS}·${sourceRank > 0 ? sourceRank : rank}` : String(rank);
      });
    };
    assignRanks(currentRows);
    for (const position of ["QB", "RB", "WR", "TE"]) assignRanks(currentRows.filter((row) => row.POS === position), true);
  }
  const careerRows = [...rows, ...currentRows];
  assignDataHubCareerPositionalRanks(careerRows);
  assignDataHubCareerFormatting(careerRows);
  return parseDataHubCareerStatsRows(careerRows);
}

async function ensureDataHubCareerStatsLoaded() {
  // Read Career/2025 SZN/2026 season CSV independently of the modal year. A failed
  // supplemental source preserves historical rows and retries on the next open.
  if (state.careerStatsByPlayer) return state.careerStatsByPlayer;
  if (!dataHubCareerStatsLoadPromise) {
    dataHubCareerStatsLoadPromise = (async () => {
      const results = await Promise.allSettled([
        fetchDataHubText(new URL(DATAHUB_CAREER_STATS_CSV_PATH, window.location.href)).then(parseCsv),
        fetchCsvText().then(parseCsv),
        ensureDataHub2026Data().then((source) => source.rawRows),
      ]);
      if (results[0].status === "rejected") throw results[0].reason;
      results.slice(1).forEach((result, index) => {
        if (result.status === "rejected") console.warn(`DataHub Career ${2025 + index} source unavailable.`, result.reason);
      });
      const rowsByPlayer = buildDataHubCareerRows(results[0].value,
        results[1].status === "fulfilled" ? results[1].value : [],
        results[2].status === "fulfilled" ? results[2].value : []);
      if (results.every((result) => result.status === "fulfilled")) state.careerStatsByPlayer = rowsByPlayer;
      return rowsByPlayer;
    })().finally(() => { dataHubCareerStatsLoadPromise = null; });
  }
  return dataHubCareerStatsLoadPromise;
}

function getDataHubCareerHeaderLabel(statKey) {
  const labelMap = {
    FPTS_VALUE: "FPTS",
    FPTS_POS_RK: "POS·RK",
    FPTS_OVR_RK: "OVR·RK",
    PPG_VALUE: "PPG",
    PPG_POS_RK: "POS·RK",
    PPG_OVR_RK: "OVR·RK",
    paATT: "ATT",
    paYDS: "YDS",
    paTD: "TD",
    paYPG: "YPG",
    ruYDS: "YDS",
    ruTD: "TD",
    ruYPG: "YPG",
    recYDS: "YDS",
    recTD: "TD",
    recYPG: "YPG",
    ttlYDS: "YDS",
    ttlTD: "TD",
  };
  return labelMap[statKey] || statKey;
}

function formatDataHubCareerCellValue(row, statKey) {
  // DataHub game logs Career table:
  // preserves real zeroes from the CSV while normalizing empty-ish values into
  // the same muted dash used by the DataHub modal tables.
  const season = Number(row?.SZN);
  if (DATAHUB_CAREER_ADVANCED_STATS.has(statKey) && ![2025, 2026].includes(season)) return "-";
  if (Object.prototype.hasOwnProperty.call(DATAHUB_CAREER_PER_GAME_TOTALS, statKey)) {
    // Only 2016–2025 per-game rates are calculated. 2026 stays DH-backed.
    const rate = row ? getDataHubCareerStatNumber(row, statKey) : null;
    return rate === null ? "-" : rate.toFixed(1);
  }
  if (DATAHUB_CAREER_ADVANCED_STATS.has(statKey)) {
    const number = row ? getDataHubCareerStatNumber(row, statKey) : null;
    if (number === null) return "-";
    if (["TS%", "SNP%", "EXPLSV%", "CPOE"].includes(statKey)) {
      return `${statKey === "CPOE" && number > 0 ? "+" : ""}${number.toFixed(1)}%`;
    }
    if (["EPA", "EPA/DB"].includes(statKey)) return `${number > 0 ? "+" : ""}${number.toFixed(statKey === "EPA" ? 1 : 2)}`;
    return number.toFixed(["TPRR", "MTF/A"].includes(statKey) ? 3 : 2);
  }
  if (!row || !Object.prototype.hasOwnProperty.call(row, statKey)) {
    return "—";
  }
  const text = String(row[statKey] ?? "").trim();
  if (!text || text.toUpperCase() === "NA" || text.toUpperCase() === "N/A") {
    return "—";
  }
  return text;
}

function parseDataHubCareerRankNumber(value) {
  const text = String(value ?? "").replace(/,/g, "").trim();
  if (!text || text.toUpperCase() === "NA" || text.toUpperCase() === "N/A") {
    return null;
  }
  const match = text.match(/\d+/);
  if (!match) {
    return null;
  }
  const number = Number.parseInt(match[0], 10);
  return Number.isFinite(number) ? number : null;
}

function formatDataHubCareerPosRankText(value) {
  const text = String(value ?? "").trim();
  if (!text || text.toUpperCase() === "NA" || text.toUpperCase() === "N/A") {
    return "—";
  }
  return text
    .replace(/[\s\u2000-\u200A\u202F\u205F\u3000]*·[\s\u2000-\u200A\u202F\u205F\u3000]*/g, "·")
    .replace(/[\s\u2000-\u200A\u202F\u205F\u3000]+/g, "");
}

function createDataHubCareerGroupHeaderContent(section) {
  // DataHub game logs Career table:
  // renders the group icon and label using DataHub-local SVG markup so each
  // section can match the Data Hub table style without shared CSS/JS imports.
  const inner = document.createElement("div");
  inner.className = "career-stats-group-header-inner";
  const iconConfig = DATAHUB_CAREER_GROUP_ICONS[section?.id] || DATAHUB_CAREER_GROUP_ICONS[section?.tone];
  if (iconConfig?.markup) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const sectionIdClass = String(section?.id || "").replace(/[^a-z0-9_-]/gi, "-");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.classList.add("career-stats-group-header-icon");
    if (sectionIdClass) {
      svg.classList.add(`career-stats-group-header-icon--${sectionIdClass}`);
    }
    if (iconConfig.filled) {
      svg.classList.add("career-stats-group-header-icon--filled");
    }
    svg.style.setProperty("--career-group-icon-color", iconConfig.color || "currentColor");
    appendDataHubIconMarkup(svg, iconConfig.markup);
    inner.append(svg);
  }
  const label = document.createElement("span");
  label.textContent = section?.label || "";
  inner.append(label);
  return inner;
}

function getDataHubCareerTeamLogoKey(team) {
  const teamKey = String(team || "").trim().toUpperCase();
  const knownTeams = new Set([
    "ARI", "ATL", "BAL", "BUF", "CAR", "CHI", "CIN", "CLE", "DAL", "DEN",
    "DET", "GB", "HOU", "IND", "JAC", "JAX", "KC", "LAC", "LAR", "LA",
    "LV", "MIA", "MIN", "NE", "NO", "NYG", "NYJ", "PHI", "PIT", "SEA",
    "SF", "TB", "TEN", "WAS", "WSH",
  ]);
  if (!knownTeams.has(teamKey)) {
    return null;
  }
  return getDataHubNormalizedTeamLogoKey(teamKey);
}

function appendDataHubCareerTeamCellContent(cell, row) {
  // DataHub game logs Career table:
  // renders the TM column as the local NFL logo when the CSV team is a single
  // franchise, with text fallback for aggregate values like 2TM or FA.
  const teamText = formatDataHubCareerCellValue(row, "TM");
  const teamKey = teamText === "—" ? "" : teamText.toUpperCase();
  const logoKey = getDataHubCareerTeamLogoKey(teamKey);
  const chip = document.createElement("span");
  chip.className = "career-stats-team-logo-chip";
  chip.dataset.team = teamKey || "NA";
  if (logoKey) {
    const img = document.createElement("img");
    img.className = "team-logo glow career-stats-team-logo";
    img.src = `../assets/NFL_logos_svg/${logoKey}.svg`;
    img.alt = teamKey;
    img.width = 24;
    img.height = 24;
    img.loading = "lazy";
    img.decoding = "async";
    chip.append(img);
  } else {
    chip.textContent = teamText;
    chip.classList.add("career-stats-team-logo-chip--text");
  }
  cell.append(chip);
}

function getDataHubCareerFantasyValueMeta(row, statKey, position) {
  const isFpts = statKey.startsWith("FPTS");
  const valueKey = isFpts ? "FPTS" : "PPG";
  const posRankKey = isFpts ? "FPTS POS RK" : "PPG POS RK";
  const posRankNumber = parseDataHubCareerRankNumber(row?.[posRankKey]);
  return {
    value: formatDataHubCareerCellValue(row, valueKey),
    color: getDataHubConditionalColorByRank(posRankNumber, position),
  };
}

function appendDataHubCareerFantasyRankCellContent(cell, row, statKey, position) {
  // DataHub game logs Career table:
  // keeps FPTS/PPG values as regular cells while rendering rank-only columns as
  // compact Data Hub chips with the same conditional rank color helpers.
  const isFpts = statKey.startsWith("FPTS");
  const overallRankKey = isFpts ? "FPTS RK" : "PPG RK";
  const posRankKey = isFpts ? "FPTS POS RK" : "PPG POS RK";
  const overallRankNumber = parseDataHubCareerRankNumber(row?.[overallRankKey]);
  const posRankRaw = row?.[posRankKey];
  const posRankNumber = parseDataHubCareerRankNumber(posRankRaw);
  const posRankColor = getDataHubConditionalColorByRank(posRankNumber, position);
  const overallRankColor = getDataHubRankColor(overallRankNumber);
  const chip = document.createElement("span");
  chip.className = "career-stats-fantasy-chip";

  if (statKey.endsWith("_POS_RK")) {
    chip.classList.add("career-stats-fantasy-chip--rank", "career-stats-fantasy-chip--pos-rank");
    const posSegment = document.createElement("span");
    posSegment.className = "career-stats-fantasy-pos-rank";
    posSegment.textContent = formatDataHubCareerPosRankText(posRankRaw);
    if (posRankColor && posRankColor !== "inherit") {
      posSegment.style.color = posRankColor;
    }
    chip.append(posSegment);
  } else {
    chip.classList.add("career-stats-fantasy-chip--rank", "career-stats-fantasy-chip--ovr-rank");
    const rankSegment = overallRankNumber !== null
      ? createDataHubRankAnnotation(overallRankNumber, { wrapInParens: false, ordinal: true, variant: "career" })
      : document.createElement("span");
    rankSegment.classList.add("career-stats-fantasy-rank");
    if (overallRankNumber === null) {
      rankSegment.textContent = "—";
    }
    if (overallRankColor && overallRankColor !== "inherit") {
      rankSegment.style.color = overallRankColor;
    }
    chip.append(rankSegment);
  }

  cell.append(chip);
}

function getDataHubCareerColumnClass(statKey) {
  if (statKey === "SZN") return "career-stats-col--season";
  if (statKey === "TM") return "career-stats-col--team";
  if (statKey === "G") return "career-stats-col--games";
  if (statKey === "FPTS_VALUE" || statKey === "PPG_VALUE") return "career-stats-col--fantasy-value";
  if (statKey.endsWith("_POS_RK")) return "career-stats-col--fantasy-pos-rank";
  if (statKey.endsWith("_OVR_RK")) return "career-stats-col--fantasy-ovr-rank";
  // Expanded Career rates need room for three decimals and their full labels.
  if (statKey === "EXPLSV%") return "career-stats-col--wide-stat";
  if (DATAHUB_CAREER_ADVANCED_STATS.has(statKey) || Object.prototype.hasOwnProperty.call(DATAHUB_CAREER_PER_GAME_TOTALS, statKey)) return "career-stats-col--rate";
  return "career-stats-col--stat";
}

function appendDataHubCareerStatCellContent(cell, row, statKey) {
  // Career-only value/rank stack matches the main Stats parenthesized position
  // treatment. CSS fixes its height so neither table pane's rows can expand.
  const value = formatDataHubCareerCellValue(row, statKey);
  const rank = row.__careerPositionalRanks?.[statKey];
  if (!Number.isFinite(rank)) {
    const number = document.createElement("span");
    number.className = "career-stats-heat-value";
    number.textContent = value;
    cell.append(number);
    return;
  }
  const metric = document.createElement("span");
  metric.className = "career-stats-position-metric";
  metric.setAttribute("aria-label", `${value} ${row.POS} rank ${rank}`);
  const number = document.createElement("span");
  number.className = "career-stats-position-metric__value career-stats-heat-value";
  number.textContent = value;
  const annotation = document.createElement("span");
  annotation.className = "career-stats-position-metric__annotation";
  annotation.setAttribute("aria-hidden", "true");
  for (const [text, className] of [["(", "position"], [row.POS, "position"], [String(rank), "rank"], [")", "position"]]) {
    const segment = document.createElement("span");
    segment.className = `career-stats-position-metric__${className}`;
    segment.textContent = text;
    annotation.append(segment);
  }
  metric.append(number, annotation);
  cell.append(metric);
}

async function renderDataHubCareerStatsView({ container, player, requestSeq }) {
  // DataHub game logs Career table:
  // builds a dedicated table replacement inside #modal-body so Career, GameLog,
  // and Season remain separate modal views with no shared-page dependencies.
  if (!container) {
    return;
  }
  const isStaleRequest = () => Number.isFinite(requestSeq) && requestSeq !== dataHubGameLogsRequestSeq;
  if (isStaleRequest()) {
    return;
  }
  container.innerHTML = "";
  container.classList.add("game-logs-career-view");

  const renderEmptyState = (message) => {
    container.innerHTML = "";
    const empty = document.createElement("div");
    empty.className = "career-stats-empty";
    empty.textContent = message;
    container.append(empty);
  };

  let rowsByPlayer;
  try {
    rowsByPlayer = await ensureDataHubCareerStatsLoaded();
  } catch (error) {
    console.error("Failed to load DataHub career stats CSV.", error);
    renderEmptyState("Career stats are unavailable right now.");
    return;
  }
  if (isStaleRequest()) {
    return;
  }

  const playerId = String(player?.id || "").trim();
  const careerRows = playerId ? (rowsByPlayer?.[playerId] || []) : [];
  if (!careerRows.length) {
    renderEmptyState("No career stats found for this player.");
    return;
  }

  const position = String(player?.pos || player?.position || careerRows[0]?.POS || "WR").trim().toUpperCase();
  const sections = getDataHubCareerDisplaySections(getDataHubCareerSectionsForPosition(position));
  const columns = sections.flatMap((section) => section.stats.map((statKey) => ({ statKey, section })));
  const frozenSections = sections.filter((section) => section.id === "season");
  const scrollSections = sections.filter((section) => section.id !== "season");
  const frozenColumns = columns.filter(({ section }) => section.id === "season");
  const scrollColumns = columns.filter(({ section }) => section.id !== "season");

  const tableContainer = document.createElement("div");
  tableContainer.className = "career-stats-table-container";
  tableContainer.dataset.rowCount = String(careerRows.length);
  // Career table row-height tiers (mobile-first):
  //   ≥10 rows → --full (compact; 2026 can extend history to 11 seasons)
  //   ≤4  rows → --short (roomiest)
  //   ≤7  rows → --medium
  //   8-9 rows → default (no class, sweet-spot height)
  if (careerRows.length >= 10) {
    tableContainer.classList.add("career-stats-table-container--full");
  } else if (careerRows.length <= 4) {
    tableContainer.classList.add("career-stats-table-container--short");
  } else if (careerRows.length <= 7) {
    tableContainer.classList.add("career-stats-table-container--medium");
  }

  const buildCareerTablePane = (paneSections, paneColumns, paneClass) => {
    const pane = document.createElement("div");
    pane.className = paneClass;
    const table = document.createElement("table");
    table.className = "career-stats-table";

    const colgroup = document.createElement("colgroup");
    paneColumns.forEach(({ statKey }) => {
      const col = document.createElement("col");
      col.className = getDataHubCareerColumnClass(statKey);
      // Only the variable name is inline: desktop/mobile Career CSS owns every
      // actual width, including separate passing/rushing/receiving/total YDS/TD.
      if (!["SZN", "TM", "G"].includes(statKey)) {
        const widthKey = statKey.toLowerCase().replace(/_value$/, "").replace(/_pos_rk$/, "-pos-rank")
          .replace(/_ovr_rk$/, "-ovr-rank").replace(/%/g, "-pct").replace(/\//g, "-per-");
        col.style.width = `var(--career-${widthKey}-col-width, var(--career-stat-col-width))`;
      }
      colgroup.append(col);
    });
    table.append(colgroup);

    const thead = document.createElement("thead");
    const groupRow = document.createElement("tr");
    paneSections.forEach((section, sectionIndex) => {
      const th = document.createElement("th");
      const sectionIdClass = String(section?.id || "").replace(/[^a-z0-9_-]/gi, "-");
      th.className = `career-stats-group-header career-stats-group-header--${section.tone || section.id}`;
      if (sectionIdClass) {
        th.classList.add(`career-stats-group-header--${sectionIdClass}`);
      }
      if (sectionIndex > 0) {
        th.classList.add("career-stats-group-header--group-start");
      }
      th.colSpan = section.stats.length;
      th.append(createDataHubCareerGroupHeaderContent(section));
      groupRow.append(th);
    });
    thead.append(groupRow);

    const headerRow = document.createElement("tr");
    paneColumns.forEach(({ statKey, section }, columnIndex) => {
      const th = document.createElement("th");
      const sectionIdClass = String(section?.id || "").replace(/[^a-z0-9_-]/gi, "-");
      th.className = `career-stats-header career-stats-header--${section.tone || section.id}`;
      if (sectionIdClass) {
        th.classList.add(`career-stats-header--${sectionIdClass}`);
      }
      if (columnIndex > 0 && paneColumns[columnIndex - 1]?.section.id !== section.id) {
        th.classList.add("career-stats-colgroup-start");
      }
      th.textContent = getDataHubCareerHeaderLabel(statKey);
      // Career stat groups repeat YDS/TD/RK labels; keep help stat-specific.
      setDataHubStatTooltip(th, statKey);
      headerRow.append(th);
    });
    thead.append(headerRow);
    table.append(thead);

    const tbody = document.createElement("tbody");
    careerRows.forEach((row) => {
      const tr = document.createElement("tr");
      paneColumns.forEach(({ statKey, section }, columnIndex) => {
        const td = document.createElement("td");
        td.className = `career-stats-cell career-stats-cell--${section.tone || section.id}`;
        // Only the four added stat groups receive CSS tier colors. Fantasy
        // values and rank chips keep their original markup and inline colors.
        if (["passing", "receiving", "rushing", "total"].includes(section.id)) {
          td.dataset.careerGroup = section.id;
          const tier = row.__careerFormattingTiers?.[statKey];
          if (Number.isFinite(tier)) {
            td.classList.add("career-stats-cell--formatted");
            td.dataset.careerTier = String(tier);
          }
        }
        if (columnIndex > 0 && paneColumns[columnIndex - 1]?.section.id !== section.id) {
          td.classList.add("career-stats-colgroup-start");
        }
        if (statKey === "SZN") {
          td.classList.add("career-stats-cell--szn");
          td.textContent = formatDataHubCareerCellValue(row, statKey);
        } else if (statKey === "TM") {
          td.classList.add("career-stats-cell--team");
          appendDataHubCareerTeamCellContent(td, row);
        } else if (statKey === "FPTS_VALUE" || statKey === "PPG_VALUE") {
          td.classList.add("career-stats-cell--fantasy-value");
          const valueMeta = getDataHubCareerFantasyValueMeta(row, statKey, position);
          td.textContent = valueMeta.value;
          if (valueMeta.color && valueMeta.color !== "inherit") {
            td.style.color = valueMeta.color;
          }
        } else if (statKey.startsWith("FPTS_") || statKey.startsWith("PPG_")) {
          td.classList.add("career-stats-cell--fantasy-chip");
          appendDataHubCareerFantasyRankCellContent(td, row, statKey, position);
        } else if (["passing", "receiving", "rushing", "total"].includes(section.id)) {
          appendDataHubCareerStatCellContent(td, row, statKey);
        } else {
          td.textContent = formatDataHubCareerCellValue(row, statKey);
        }
        tr.append(td);
      });
      tbody.append(tr);
    });
    table.append(tbody);
    pane.append(table);
    return pane;
  };

  const frozenPane = buildCareerTablePane(frozenSections, frozenColumns, "career-stats-frozen-pane");
  const scrollPane = document.createElement("div");
  scrollPane.className = "career-stats-scroll-pane";
  const hScroll = document.createElement("div");
  hScroll.className = "career-stats-hscroll";
  hScroll.append(buildCareerTablePane(scrollSections, scrollColumns, "career-stats-scroll-table-wrap"));
  scrollPane.append(hScroll);

  tableContainer.append(frozenPane, scrollPane);
  container.append(tableContainer);
}

async function renderDataHubGameLogs(gameLogs, player, playerRanks, requestSeq) {
  if (requestSeq !== dataHubGameLogsRequestSeq) {
    return;
  }
  if (modalBody) {
    modalBody.classList.remove("loading");
  }
  if (gameLogsModal) {
    gameLogsModal.classList.remove("loading");
    gameLogsModal.querySelector(".game-logs-loading-container")?.remove();
  }
  clearDataHubPendingPlayerButton();
  state.currentGameLogsPlayer = player;
  state.currentGameLogsPlayerRanks = playerRanks;
  state.currentGameLogsSummary = {
    fpts: playerRanks.total_pts,
    ppg: playerRanks.ppg,
  };
  renderDataHubModalHeader(player, playerRanks);
  const tableNode = renderDataHubGameLogsTable(gameLogs, player, playerRanks);
  const seasonNode = renderDataHubSeasonStatsView(player, gameLogs, playerRanks);
  const careerNode = document.createElement("div");
  careerNode.className = "game-logs-career-view hidden";
  modalBody?.replaceChildren();
  if (tableNode) modalBody?.appendChild(tableNode);
  if (seasonNode) modalBody?.appendChild(seasonNode);
  modalBody?.appendChild(careerNode);
  await renderDataHubCareerStatsView({ container: careerNode, player, requestSeq });
  if (requestSeq !== dataHubGameLogsRequestSeq) {
    return;
  }
  if (statsKeyContainer) {
    statsKeyContainer.classList.add("hidden");
    modalBody?.appendChild(statsKeyContainer);
  }
  if (radarChartContainer) {
    radarChartContainer.classList.add("hidden");
    modalBody?.appendChild(radarChartContainer);
  }
  if (consistencyContainer) {
    consistencyContainer.classList.add("hidden");
    modalBody?.appendChild(consistencyContainer);
    prepareDataHubConsistencyPanel(player);
  }
  setDataHubGameLogsView(state.currentGameLogsView || "gl");
}

function renderDataHubModalHeader(player, playerRanks) {
  const header = document.querySelector("#modal-header");
  if (!header) {
    return;
  }
  header.querySelector(".modal-header-left-container")?.remove();
  const left = document.createElement("div");
  left.className = "modal-header-left-container";
  left.innerHTML = `
    <div class="player-tag modal-pos-tag ${dataHubEscapeHtml(player.pos)}">${dataHubEscapeHtml(player.pos)}</div>
    ${getDataHubTeamLogoMarkup(player.team, { interactive: true })}
  `;
  header.insertBefore(left, header.firstChild);
  modalPlayerName.textContent = player.fullName || player.name || "Player";
  if (modalPlayerVitals) {
    modalPlayerVitals.innerHTML = "";
    modalPlayerVitals.appendChild(createDataHubPlayerVitalsElement(getDataHubPlayerVitals(player.id, player), { variant: "modal", pos: player.pos }));
  }
  if (modalSummaryChips) {
    modalSummaryChips.innerHTML = `
      <div class="gamelogs-summary-chip">
        <h4>
          <span class="chip-header-value" style="color:${getDataHubConditionalColorByRank(playerRanks.posRank, player.pos)}">${playerRanks.total_pts}</span>
          <span class="chip-unit"> FPTS</span>
        </h4>
        <div class="chip-values">
          <span class="pos-rank-container">
            <span class="chip-pos-rank-label pos-color-${dataHubEscapeHtml(player.pos)}">${dataHubEscapeHtml(player.pos)}·</span>
            <span style="color:${getDataHubConditionalColorByRank(playerRanks.posRank, player.pos)}">${playerRanks.posRank || "NA"}</span>
          </span>
          <span class="chip-separator">•</span>
          <span style="color:${getDataHubRankColor(playerRanks.overallRank)}">${Number.isFinite(playerRanks.overallRank) ? `#${playerRanks.overallRank}` : "NA"}</span>
        </div>
      </div>
      <div class="gamelogs-summary-chip">
        <h4>
          <span class="chip-header-value" style="color:${getDataHubConditionalColorByRank(playerRanks.ppgPosRank, player.pos)}">${playerRanks.ppg}</span>
          <span class="chip-unit"> PPG</span>
        </h4>
        <div class="chip-values">
          <span class="pos-rank-container">
            <span class="chip-pos-rank-label pos-color-${dataHubEscapeHtml(player.pos)}">${dataHubEscapeHtml(player.pos)}·</span>
            <span style="color:${getDataHubConditionalColorByRank(playerRanks.ppgPosRank, player.pos)}">${playerRanks.ppgPosRank || "NA"}</span>
          </span>
          <span class="chip-separator">•</span>
          <span style="color:${getDataHubRankColor(playerRanks.ppgOverallRank)}">${Number.isFinite(playerRanks.ppgOverallRank) ? `#${playerRanks.ppgOverallRank}` : "NA"}</span>
        </div>
      </div>
      <div class="gamelogs-summary-chip">
        <h4>
          <span class="chip-header-value" style="color:${getDataHubKtcColor(player.ktc)}">${Number.isFinite(player.ktc) ? Math.round(player.ktc) : "NA"}</span>
          <span class="chip-unit"> KTC</span>
        </h4>
        <div class="chip-values">
          <span class="pos-rank-container">
            <span class="chip-pos-rank-label pos-color-${dataHubEscapeHtml(player.pos)}">${dataHubEscapeHtml(player.pos)}·</span>
            <span style="color:${getDataHubConditionalColorByRank(parseDataHubPosRankNumber(player.posRank), player.pos)}">${parseDataHubPosRankNumber(player.posRank) || "NA"}</span>
          </span>
          <span class="chip-separator">•</span>
          <span style="color:${getDataHubRankColor(player.overallRank)}">${Number.isFinite(player.overallRank) ? `#${player.overallRank}` : "NA"}</span>
        </div>
      </div>
    `;
  }
  dataHubGameLogsProfile.compose(player);
}

// DataHub modal parity:
// keep the weekly table, SZN view, and radar markup/logic aligned with the
// Stats page implementation while still using DataHub-local data sources.
function renderDataHubGameLogsTable(gameLogs, player, playerRanks) {
  const container = document.createElement("div");
  container.className = "game-logs-table-container";
  container.dataset.gamelogsView = "gl";

  if (!gameLogs.length) {
    const empty = document.createElement("p");
    empty.className = "no-logs";
    empty.dataset.gamelogsView = "gl";
    empty.textContent = `No game logs found for ${player.fullName || player.name} for the current season.`;
    return empty;
  }

  const is2026QbLog = player.pos === "QB" && state.currentModalSeason === "2026";
  const is2026RbLog = player.pos === "RB" && state.currentModalSeason === "2026";
  const is2026WtLog = ["WR", "TE"].includes(player.pos) && state.currentModalSeason === "2026";
  const orderedStatKeys = getDataHubLogOrderForPosition(player.pos, state.currentModalSeason);
  const statLabels = DATAHUB_STAT_LABELS;
  const seasonTotals = state.playerSeasonStats?.[player.id] || null;
  const logsByWeek = new Map(gameLogs.map((entry) => [Number(entry.week), entry]));
  const COLUMN_WIDTHS = {
    week: 56,
    proj: 32,
    snp_pct: 44,
    ts_per_rr: 38,
    // Three-decimal 2026 W/T route rates need room for the value plus padding.
    first_down_rec_rate: is2026WtLog ? 44 : 30,
    yds_total: 37,
    rush_att: 34,
    rush_td: 35,
    rush_yd: 44,
    rec_tgt: 41,
    rec: 36,
    rec_yd: 38,
    rec_td: 44,
    ypr: 40,
    yprr: 42,
    // Keep the new RB weekly headers compact in the same horizontal scroller.
    tprr: 44,
    rec_yacr: 44,
    // W/T receiving counts and shares keep their full labels in compact cells.
    rz_tgt: 54,
    tgt_10_plus: 60,
    ay_pct: 44,
    rec_yms: 58,
    rec_tms: 58,
    ryoe_per_att: 56,
    rz_att: 50,
    gl_att: 50,
    expl_ru_pct: 58,
    imp_per_g: 45,
    pass_rtg: 48,
    pass_yd: 40,
    pass_td: 36,
    pass_att: 38,
    pass_cmp: 38,
    pass_imp_per_att: 44,
    epa: 42,
    blitz_pct: 48,
    adjusted_ypa: 44,
    dp_pct: 44,
    dropbacks: 38,
    team_pass_pct: 52,
    prs_pct: 42,
    ttt: 38,
    yco_per_att: 44,
    ypc: 40,
    mtf_per_att: 44,
    fpts: 45,
    ktc: 80,
    pass_fd: 36,
    pass_imp: 36,
    pass_int: 34,
    pass_sack: 34,
    rush_fd: 36,
    mtf: 36,
    elu: 36,
    rush_yac: 36,
    rec_fd: 36,
    rec_yar: 36,
    rr: 36,
    imp: 36,
    fum: 36,
    fpoe: 36,
    ypg: 36,
    pa_ypg: 36,
    ru_ypg: 36,
    rec_ypg: 36,
  };
  const DEFAULT_COLUMN_WIDTH = 54;
  const tableColumns = [{
    id: "week",
    accessorKey: "week",
    header: () => is2026QbLog || is2026RbLog || is2026WtLog ? "WK · VS" : "WK  ·  VS ",
    size: COLUMN_WIDTHS.week,
    meta: {
      headerClass: "week-column-header",
      cellClass: "week-cell",
      footerClass: "week-column-header",
      statKey: null,
    },
  }];

  orderedStatKeys.forEach((statKey) => {
    if (!statLabels[statKey]) return;
    const statGroup = getDataHubStatGroup(statKey);
    tableColumns.push({
      id: statKey,
      accessorKey: statKey,
      // DataHub 2026 RB weekly table: the source columns are RZ Att and GL
      // Att, while these two compact headers use the requested middle dot.
      header: () => is2026RbLog && statKey === "rz_att" ? "RZ·Att"
        : is2026RbLog && statKey === "gl_att" ? "GL·Att" : statLabels[statKey],
      size: COLUMN_WIDTHS[statKey] || DEFAULT_COLUMN_WIDTH,
      meta: {
        headerClass: statGroup ? `gamelog-header-${statGroup}` : undefined,
        cellClass: statKey === "proj" ? "proj-cell" : undefined,
        footerClass: statKey === "proj" ? "proj-cell" : undefined,
        statKey,
      },
    });
  });

  const createTextDescriptor = (text, style) => ({
    render(td) {
      td.textContent = text;
      if (style) {
        Object.assign(td.style, style);
      }
    },
  });
  const buildWeekDescriptor = (week, statsForWeek) => ({
    render(td) {
      const opponent = String(statsForWeek?.opponent || "").trim().toUpperCase();
      // DataHub's Weekly opponent tag displays defense strength, matching
      // Rosters/Matchups. Convert only the label; retain the source rank and
      // leave BYE/missing/invalid ranks unavailable in either season.
      const opponentRank = opponent === "BYE" ? null : getDataHubOpponentDefenseRank(statsForWeek?.opponent_rank);
      const opponentRankColor = getDataHubOpponentRankColor(opponentRank);
      const weekTag = document.createElement("div");
      weekTag.className = "gamelog-week-tag";

      const weekNumberLine = document.createElement("div");
      weekNumberLine.className = "gamelog-week-tag-number";
      weekNumberLine.textContent = `WK-${week}`;
      weekTag.appendChild(weekNumberLine);

      if (opponent) {
        const opponentLine = document.createElement("div");
        opponentLine.className = "gamelog-week-tag-opponent";
        if (opponent === "BYE") {
          opponentLine.textContent = "BYE";
        } else {
          const opponentText = document.createElement("span");
          opponentText.className = "gamelog-week-tag-opponent-text";
          opponentText.textContent = opponent;
          if (opponentRankColor) {
            opponentText.style.color = opponentRankColor;
          }
          opponentLine.appendChild(opponentText);

          const opponentRankDisplay = getDataHubRankDisplayText(opponentRank);
          if (opponentRankDisplay !== "NA") {
            const separator = document.createElement("span");
            separator.className = "gamelog-week-tag-separator";
            separator.textContent = " • ";
            opponentLine.appendChild(separator);

            const rankSpan = document.createElement("span");
            rankSpan.className = "gamelog-week-tag-rank";
            rankSpan.title = "Defense rank: 1 = best defense / fewest fantasy points allowed; 32 = most allowed";
            if (opponentRankColor) {
              rankSpan.style.color = opponentRankColor;
            }

            const rankNumber = document.createElement("span");
            rankNumber.className = "gamelog-week-tag-rank-number";
            rankNumber.textContent = String(opponentRank);
            rankSpan.appendChild(rankNumber);

            const suffix = document.createElement("span");
            suffix.className = "gamelog-week-tag-rank-suffix";
            suffix.textContent = getDataHubOrdinalSuffix(opponentRank);
            rankSpan.appendChild(suffix);

            opponentLine.appendChild(rankSpan);
          }
        }
        weekTag.appendChild(opponentLine);
      }

      td.textContent = "";
      td.appendChild(weekTag);
    },
  });

  const tableRows = [];
  const rowsMeta = [];
  const gameLogsWithData = [];
  for (let week = 1; week <= DATAHUB_MAX_WEEKS; week += 1) {
    const weekEntry = logsByWeek.get(week) || null;
    const stats = weekEntry?.stats || state.playerWeeklyStats?.[week]?.[player.id] || null;
    const opponent = String(stats?.opponent || "").trim().toUpperCase();
    const isByeWeek = opponent === "BYE";
    const liveFptsValue = Number.isFinite(stats?.fpts_override) ? stats.fpts_override : null;
    const hasRecordedStat = stats
      ? orderedStatKeys.some((statKey) => {
        if (!statLabels[statKey] || statKey === "proj") return false;
        return Number.isFinite(getDataHubGameLogStatValue(statKey, stats, is2026RbLog, is2026WtLog));
      })
      : false;
    const isLiveWeek = stats?.__live === true || (liveFptsValue !== null && !hasRecordedStat);
    const isUnplayedWeek = !isDataHubRecordedWeek(stats, player.pos, state.currentModalSeason);
    const rowMeta = {
      week,
      isPlayed: !isUnplayedWeek,
      rowClasses: [],
    };
    if (isByeWeek) rowMeta.rowClasses.push("bye-week-row");
    if (isUnplayedWeek) rowMeta.rowClasses.push("unplayed-week-row");
    else if (isLiveWeek) rowMeta.rowClasses.push("live-week-row");

    const rowData = { week: buildWeekDescriptor(week, stats) };
    let rowFptsDash = false;

    for (const statKey of orderedStatKeys) {
      if (!statLabels[statKey]) continue;
      if (isUnplayedWeek) {
        if (statKey === "proj") {
          const projectionDisplay = getDataHubGameLogProjectionDisplay(stats, week);
          const designation = parseDataHubInjuryDesignation(projectionDisplay);
          rowData[statKey] = createTextDescriptor(
            projectionDisplay || "",
            designation ? { color: designation.color } : undefined,
          );
        } else {
          rowData[statKey] = createTextDescriptor("-");
        }
        continue;
      }

      if (!stats) {
        rowData[statKey] = createTextDescriptor("-");
        continue;
      }

      if (statKey === "proj") {
        const projectionDisplay = getDataHubGameLogProjectionDisplay(stats, week);
        const designation = parseDataHubInjuryDesignation(projectionDisplay);
        rowData[statKey] = createTextDescriptor(
          projectionDisplay || "",
          designation ? { color: designation.color } : undefined,
        );
        continue;
      }

      const rawValue = getDataHubGameLogStatValue(statKey, stats, is2026RbLog, is2026WtLog);
      const displayValue = formatDataHubGameLogCellValue(statKey, rawValue, is2026QbLog, is2026RbLog, is2026WtLog);
      if (statKey === "fpts" && displayValue === "-") {
        rowFptsDash = true;
      }
      rowData[statKey] = createTextDescriptor(displayValue);
    }

    if (rowFptsDash && !isByeWeek) {
      rowMeta.rowClasses.push("dnp-week-row");
    }

    if (!isUnplayedWeek && stats) {
      gameLogsWithData.push({ week, stats });
    }
    tableRows.push(rowData);
    rowsMeta.push(rowMeta);
  }

  const {
    aggregatedTotals,
    snapPctValues,
    statValueCounts,
  } = buildDataHubGameLogsDataContext(gameLogsWithData);
  const footerStats = buildDataHubFooterStats(player, playerRanks, seasonTotals, aggregatedTotals, gameLogsWithData);
  state.currentGameLogsFooterStats = footerStats;

  const createSectionTable = () => {
    const table = document.createElement("table");
    table.className = "game-logs-table";
    return table;
  };
  const columnSizes = tableColumns.map((column) => Number.isFinite(column.size) ? column.size : DEFAULT_COLUMN_WIDTH);
  const totalColumns = tableColumns.length;
  const totalTableWidth = columnSizes.reduce((sum, size) => sum + size, 0);
  // Enlarge only this modal's desktop columns with its text; mobile keeps the
  // original widths. Include the wider week chip once in the full table width.
  const scaledWidth = (size, week = false) => `calc(${size}px * var(--gamelogs-weekly-scale, 1)${week ? ' + var(--gamelogs-weekly-week-inset, 0px)' : ''})`;
  const tableWidth = scaledWidth(totalTableWidth, true);

  const headerWrap = document.createElement("div");
  headerWrap.className = "game-logs-table-header";
  const headerTable = createSectionTable();
  const headerThead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  tableColumns.forEach((column, index) => {
    const th = document.createElement("th");
    if (column.meta?.headerClass) {
      column.meta.headerClass.split(" ").forEach((className) => {
        if (className) th.classList.add(className);
      });
    }
    th.textContent = typeof column.header === "function" ? column.header({}) : (column.header || "");
    // Weekly Game Logs use internal stat keys for unambiguous header help.
    setDataHubStatTooltip(th, column.id);
    const width = columnSizes[index] || DEFAULT_COLUMN_WIDTH;
    th.style.width = scaledWidth(width, index === 0);
    th.style.minWidth = scaledWidth(width, index === 0);
    th.style.maxWidth = scaledWidth(width, index === 0);
    headerRow.appendChild(th);
  });
  headerThead.appendChild(headerRow);
  headerTable.appendChild(headerThead);
  headerWrap.appendChild(headerTable);

  const bodyWrap = document.createElement("div");
  bodyWrap.className = "game-logs-table-body";
  const bodyTable = createSectionTable();
  const bodyTbody = document.createElement("tbody");
  tableRows.forEach((rowData, index) => {
    const tr = document.createElement("tr");
    const meta = rowsMeta[index];
    if (meta) {
      meta.domRow = tr;
      meta.rowClasses.forEach((className) => tr.classList.add(className));
    }
    tableColumns.forEach((column, columnIndex) => {
      const td = document.createElement("td");
      if (column.meta?.cellClass) {
        column.meta.cellClass.split(" ").forEach((className) => {
          if (className) td.classList.add(className);
        });
      }
      const descriptor = rowData[column.id];
      if (descriptor?.render) {
        descriptor.render(td);
      }
      const width = columnSizes[columnIndex] || DEFAULT_COLUMN_WIDTH;
      td.style.width = scaledWidth(width, columnIndex === 0);
      td.style.minWidth = scaledWidth(width, columnIndex === 0);
      td.style.maxWidth = scaledWidth(width, columnIndex === 0);
      tr.appendChild(td);
    });
    bodyTbody.appendChild(tr);
  });
  bodyTable.appendChild(bodyTbody);
  bodyWrap.appendChild(bodyTable);

  // Separate recorded weeks from the remaining schedule using this source's
  // actual results, not the current week of a different Sleeper season.
  // Use the season-wide results cutoff so a player's injury or BYE cannot
  // shorten elapsed weeks used by the Stats qualification exception.
  const dividerIndex = getStatsElapsedWeeks(state.currentModalSeason);
  const dividerRow = document.createElement("tr");
  dividerRow.className = "week-divider-row";
  const dividerCell = document.createElement("td");
  dividerCell.colSpan = totalColumns;
  dividerRow.appendChild(dividerCell);
  bodyTbody.insertBefore(dividerRow, rowsMeta[Math.max(0, Math.min(dividerIndex, rowsMeta.length))]?.domRow || null);

  const footerWrap = document.createElement("div");
  footerWrap.className = "game-logs-table-footer";
  const footerTable = createSectionTable();
  const footerTfoot = document.createElement("tfoot");

  const footerHeaderRow = document.createElement("tr");
  tableColumns.forEach((column, index) => {
    const th = document.createElement("th");
    if (index === 0) th.classList.add("modal-table-footer-label", "week-column-header");
    if (column.meta?.headerClass) {
      column.meta.headerClass.split(" ").forEach((className) => {
        if (className) th.classList.add(className);
      });
    }
    th.textContent = column.id === "week"
      ? "SZN"
      : (typeof column.header === "function" ? column.header({}) : (column.header || ""));
    // Season footer labels use the same help as their weekly columns.
    setDataHubStatTooltip(th, column.id === "week" ? "SZN" : column.id);
    const width = columnSizes[index] || DEFAULT_COLUMN_WIDTH;
    th.style.width = scaledWidth(width, index === 0);
    th.style.minWidth = scaledWidth(width, index === 0);
    th.style.maxWidth = scaledWidth(width, index === 0);
    footerHeaderRow.appendChild(th);
  });
  footerTfoot.appendChild(footerHeaderRow);

  const footerRow = document.createElement("tr");
  const totalTh = document.createElement("th");
  totalTh.className = "modal-table-footer-label week-column-header";
  const gamesPlayed = Number.isFinite(seasonTotals?.games_played)
    ? Math.round(seasonTotals.games_played)
    : gameLogsWithData.length;
  totalTh.innerHTML = `<span class="season-label">${state.currentModalSeason}</span><br><span class="gp-label">(GP: ${gamesPlayed})</span>`;
  totalTh.style.width = scaledWidth(columnSizes[0] || DEFAULT_COLUMN_WIDTH, true);
  totalTh.style.minWidth = scaledWidth(columnSizes[0] || DEFAULT_COLUMN_WIDTH, true);
  totalTh.style.maxWidth = scaledWidth(columnSizes[0] || DEFAULT_COLUMN_WIDTH, true);
  footerRow.appendChild(totalTh);

  tableColumns.slice(1).forEach((column, index) => {
    const td = document.createElement("td");
    const width = columnSizes[index + 1] || DEFAULT_COLUMN_WIDTH;
    td.style.width = scaledWidth(width);
    td.style.minWidth = scaledWidth(width);
    td.style.maxWidth = scaledWidth(width);
    if (column.meta?.cellClass) {
      column.meta.cellClass.split(" ").forEach((className) => {
        if (className) td.classList.add(className);
      });
    }
    const statKey = column.meta?.statKey;
    if (!statKey) {
      footerRow.appendChild(td);
      return;
    }
    if (statKey === "proj") {
      td.textContent = "-";
      footerRow.appendChild(td);
      return;
    }

    let displayValue = getDataHubGameLogsSeasonDisplayValue({
      key: statKey,
      seasonTotals,
      aggregatedTotals,
      snapPctValues,
      statValueCounts,
      gameLogsWithData,
      player,
      playerRanks,
    });
    // RB 2026 footer per-game totals use the unrounded source and tenths,
    // matching the weekly cells and separate Season view.
    if (is2026RbLog && statKey !== "imp_per_g" && /(?:\/G|YPG)$/.test(DATAHUB_STAT_LABELS[statKey]) && Number.isFinite(Number(displayValue))) {
      const value = Number.isFinite(seasonTotals?.[statKey]) ? seasonTotals[statKey] : Number(displayValue);
      displayValue = value.toFixed(1);
    }
    const rankValue = getDataHubSeasonRankValue(player.id, statKey);
    const rankAnnotation = createDataHubRankAnnotation(rankValue, {
      wrapInParens: false,
      ordinal: true,
      variant: "gamelogs-footer",
    });
    rankAnnotation.classList.add("stat-rank-annotation--bulleted");

    const bulletPrefix = document.createElement("span");
    bulletPrefix.className = "stat-rank-bullet";
    bulletPrefix.textContent = "•";
    const bulletSuffix = document.createElement("span");
    bulletSuffix.className = "stat-rank-bullet";
    bulletSuffix.textContent = "•";
    rankAnnotation.insertBefore(bulletPrefix, rankAnnotation.firstChild);
    rankAnnotation.appendChild(bulletSuffix);
    // Missing footer ranks use the requested muted color on both breakpoints.
    rankAnnotation.style.color = Number.isFinite(rankValue) && rankValue > 0
      ? getDataHubConditionalColorByRank(rankValue, player.pos) : "#5c6576";

    const valueSpan = document.createElement("span");
    valueSpan.className = "stat-value";
    valueSpan.textContent = displayValue;
    td.appendChild(valueSpan);
    td.appendChild(rankAnnotation);
    td.classList.add("has-rank-annotation");
    footerRow.appendChild(td);
  });
  footerTfoot.appendChild(footerRow);
  footerTable.appendChild(footerTfoot);
  footerWrap.appendChild(footerTable);

  if (Number.isFinite(totalTableWidth) && totalTableWidth > 0) {
    headerTable.style.width = tableWidth;
    headerTable.style.minWidth = tableWidth;
    bodyTable.style.width = tableWidth;
    bodyTable.style.minWidth = tableWidth;
    footerTable.style.width = tableWidth;
    footerTable.style.minWidth = tableWidth;
  }

  const hScroll = document.createElement("div");
  hScroll.className = "game-logs-hscroll";
  const hContent = document.createElement("div");
  hContent.className = "game-logs-hscroll-content";
  // DataHub Weekly: the flex column must span the same full width as all
  // three tables. Otherwise its vertically scrolling body clips later stats
  // while the overflow-visible header/footer continue scrolling into view.
  hContent.style.width = tableWidth;
  hContent.appendChild(headerWrap);
  hContent.appendChild(bodyWrap);
  hContent.appendChild(footerWrap);
  hScroll.appendChild(hContent);
  container.appendChild(hScroll);
  return container;
}

function getDataHubLogOrderForPosition(position, season = "2025") {
  const pos = String(position || "").trim().toUpperCase();
  if (pos === "QB") return season === "2026" ? DATAHUB_QB_LOG_ORDER_2026 : DATAHUB_QB_LOG_ORDER;
  if (pos === "RB") return season === "2026" ? DATAHUB_RB_LOG_ORDER_2026 : DATAHUB_RB_LOG_ORDER;
  if ((pos === "WR" || pos === "TE") && season === "2026") return DATAHUB_WR_TE_LOG_ORDER_2026;
  return DATAHUB_WR_TE_LOG_ORDER;
}

// Recorded-week detection mirrors Game Logs' played-row rules for every
// position; missing 2026 placeholders are rejected by the stat accessor.
function isDataHubRecordedWeek(stats, position, season) {
  if (!stats || String(stats.opponent || "").toUpperCase() === "BYE") return false;
  return stats.__live === true || Number.isFinite(stats.fpts_override)
    || getDataHubLogOrderForPosition(position, season).some((key) => key !== "proj"
      && Number.isFinite(getDataHubGameLogStatValue(key, stats, season === "2026" && position === "RB", season === "2026" && ["WR", "TE"].includes(position))));
}

function buildDataHubGameLogsDataContext(gameLogs) {
  const aggregatedTotals = Object.create(null);
  const snapPctValues = [];
  const statValueCounts = {};
  gameLogs.forEach(({ stats }) => {
    Object.entries(stats || {}).forEach(([key, value]) => {
      if (!Number.isFinite(value)) return;
      if (key === "snp_pct") {
        snapPctValues.push(value);
      } else {
        aggregatedTotals[key] = (aggregatedTotals[key] || 0) + value;
      }
      statValueCounts[key] = (statValueCounts[key] || 0) + 1;
    });
  });
  return { aggregatedTotals, snapPctValues, statValueCounts };
}

function buildDataHubFooterStats(player, playerRanks, seasonTotals, aggregatedTotals, gameLogsWithData) {
  const footerStats = Object.create(null);
  const statOrder = getDataHubLogOrderForPosition(player.pos, state.currentModalSeason);
  footerStats.fpts = Number(playerRanks.total_pts);
  footerStats.ppg = Number(playerRanks.ppg);
  statOrder.forEach((statKey) => {
    if (statKey === "proj") {
      footerStats[statKey] = null;
      return;
    }
    footerStats[statKey] = computeDataHubSeasonValue(statKey, seasonTotals, aggregatedTotals, gameLogsWithData, playerRanks);
  });
  footerStats.__gamesPlayed = gameLogsWithData.length;
  return footerStats;
}

function computeDataHubSeasonValue(statKey, seasonTotals, aggregatedTotals, gameLogs, playerRanks) {
  if (statKey === "fpts") {
    return Number(playerRanks.total_pts);
  }
  if (statKey === "ppg") {
    return Number(playerRanks.ppg);
  }
  if (Number.isFinite(seasonTotals?.[statKey])) {
    return seasonTotals[statKey];
  }
  if (DATAHUB_NO_FALLBACK_KEYS.has(statKey) && !Number.isFinite(seasonTotals?.[statKey])) {
    return null;
  }
  if (statKey === "yds_total") {
    return (aggregatedTotals.pass_yd || 0) + (aggregatedTotals.rush_yd || 0) + (aggregatedTotals.rec_yd || 0);
  }
  if (statKey === "fpoe") {
    return Number.isFinite(aggregatedTotals.fpoe) ? aggregatedTotals.fpoe : null;
  }
  if (statKey === "pa_ypg") {
    const gamesPlayed = Number.isFinite(seasonTotals?.games_played) ? seasonTotals.games_played : gameLogs.length;
    const totalPassYds = aggregatedTotals.pass_yd || 0;
    return gamesPlayed > 0 ? totalPassYds / gamesPlayed : null;
  }
  if (statKey === "ru_ypg") {
    const gamesPlayed = Number.isFinite(seasonTotals?.games_played) ? seasonTotals.games_played : gameLogs.length;
    const totalRushYds = aggregatedTotals.rush_yd || 0;
    return gamesPlayed > 0 ? totalRushYds / gamesPlayed : null;
  }
  if (statKey === "rec_ypg") {
    const gamesPlayed = Number.isFinite(seasonTotals?.games_played) ? seasonTotals.games_played : gameLogs.length;
    const totalRecYds = aggregatedTotals.rec_yd || 0;
    return gamesPlayed > 0 ? totalRecYds / gamesPlayed : null;
  }
  if (statKey === "dp_pct") {
    const total = Number.isFinite(aggregatedTotals.dp_pct) ? aggregatedTotals.dp_pct : null;
    const count = gameLogs
      .map(({ stats }) => Number(stats?.dp_pct))
      .filter(Number.isFinite)
      .length;
    return total !== null && count > 0 ? total / count : null;
  }
  if (statKey === "snp_pct") {
    const snapValues = gameLogs
      .map(({ stats }) => Number(stats?.snp_pct))
      .filter(Number.isFinite);
    if (!snapValues.length) return null;
    return snapValues.reduce((sum, value) => sum + value, 0) / snapValues.length;
  }
  if (statKey === "imp_per_g") {
    const gamesPlayed = Math.max(1, gameLogs.length);
    const impactTotal = Number.isFinite(aggregatedTotals.imp)
      ? aggregatedTotals.imp
      : (aggregatedTotals.pass_fd || 0)
        + (aggregatedTotals.rush_fd || 0)
        + (aggregatedTotals.rec_fd || 0)
        + (aggregatedTotals.pass_td || 0)
        + (aggregatedTotals.rush_td || 0)
        + (aggregatedTotals.rec_td || 0);
    return impactTotal / gamesPlayed;
  }
  if (statKey === "ypc") {
    const attempts = aggregatedTotals.rush_att || 0;
    return attempts > 0 ? (aggregatedTotals.rush_yd || 0) / attempts : null;
  }
  if (statKey === "yco_per_att") {
    const attempts = aggregatedTotals.rush_att || 0;
    return attempts > 0 ? (aggregatedTotals.rush_yac || 0) / attempts : null;
  }
  if (statKey === "mtf_per_att") {
    const attempts = aggregatedTotals.rush_att || 0;
    return attempts > 0 ? (aggregatedTotals.mtf || 0) / attempts : null;
  }
  if (statKey === "ypr") {
    const receptions = aggregatedTotals.rec || 0;
    return receptions > 0 ? (aggregatedTotals.rec_yd || 0) / receptions : null;
  }
  if (statKey === "yprr") {
    const routes = aggregatedTotals.rr || 0;
    return routes > 0 ? (aggregatedTotals.rec_yd || 0) / routes : null;
  }
  if (statKey === "ts_per_rr") {
    const routes = aggregatedTotals.rr || 0;
    return routes > 0 ? ((aggregatedTotals.rec_tgt || 0) / routes) * 100 : null;
  }
  if (statKey === "first_down_rec_rate") {
    const receptions = aggregatedTotals.rec || 0;
    return receptions > 0 ? (aggregatedTotals.rec_fd || 0) / receptions : null;
  }
  if (statKey === "pass_imp_per_att") {
    const attempts = aggregatedTotals.pass_att || 0;
    return attempts > 0 ? ((aggregatedTotals.pass_imp || 0) / attempts) * 100 : null;
  }
  if (statKey === "pass_rtg") {
    const gamesWithPassAttempts = gameLogs.filter(({ stats }) => (stats?.pass_att || 0) > 0).length;
    return gamesWithPassAttempts > 0 ? (aggregatedTotals.pass_rtg || 0) / gamesWithPassAttempts : null;
  }
  if (statKey === "cmp_pct") {
    const attempts = aggregatedTotals.pass_att || 0;
    return attempts > 0 ? ((aggregatedTotals.pass_cmp || 0) / attempts) * 100 : null;
  }
  return Number.isFinite(aggregatedTotals[statKey]) ? aggregatedTotals[statKey] : null;
}

function getDataHubGameLogStatValue(statKey, stats, is2026RbLog = false, is2026WtLog = false) {
  if (!stats || stats.__hasRecordedStats === false) return null;
  // The newly visible 2026 QB deep-pass rate preserves a missing WK cell.
  if (statKey === "dp_pct" && state.currentModalSeason === "2026") {
    return Number.isFinite(stats.dp_pct) ? stats.dp_pct : null;
  }
  if (DATAHUB_NO_FALLBACK_KEYS.has(statKey) || (is2026RbLog && ["ryoe", "rr", "ypr"].includes(statKey))
    || (is2026WtLog && ["rr", "rz_tgt", "ay_pct"].includes(statKey))) {
    // Source-backed weekly cells keep missing values blank; RB 2026 also
    // reads RYOE, RR, and YPR from WK directly. W/T counts and air-yard share
    // also remain unavailable when their WK cells have no recorded value.
    return Number.isFinite(stats[statKey]) ? stats[statKey] : null;
  }
  if (statKey === "fpts") {
    if (Number.isFinite(stats.fpts_override)) return stats.fpts_override;
    if (Number.isFinite(stats.fpt_ppr)) return stats.fpt_ppr;
    return Number.isFinite(stats.fpts) ? stats.fpts : null;
  }
  if (statKey === "yds_total") {
    const totalYards = (Number.isFinite(stats.pass_yd) ? stats.pass_yd : 0)
      + (Number.isFinite(stats.rush_yd) ? stats.rush_yd : 0)
      + (Number.isFinite(stats.rec_yd) ? stats.rec_yd : 0);
    return totalYards > 0 ? totalYards : (Number.isFinite(stats.yds_total) ? stats.yds_total : 0);
  }
  if (statKey === "ypc") {
    const attempts = Number(stats.rush_att) || 0;
    return attempts > 0 ? (Number(stats.rush_yd) || 0) / attempts : 0;
  }
  if (statKey === "yco_per_att") {
    const attempts = Number(stats.rush_att) || 0;
    return attempts > 0 ? (Number(stats.rush_yac) || 0) / attempts : 0;
  }
  if (statKey === "mtf_per_att") {
    const attempts = Number(stats.rush_att) || 0;
    return attempts > 0 ? (Number(stats.mtf) || 0) / attempts : 0;
  }
  if (statKey === "pass_imp_per_att") {
    // DataHub 2026 QB Game Logs: prefer the weekly CSV's pIMP/A value.
    // Historical 2025 keeps its existing calculated display behavior.
    if (state.currentModalSeason === "2026" && Number.isFinite(stats.pass_imp_per_att)) {
      return stats.pass_imp_per_att;
    }
    const attempts = Number(stats.pass_att) || 0;
    return attempts > 0 ? ((Number(stats.pass_imp) || 0) / attempts) * 100 : 0;
  }
  if (statKey === "ts_per_rr") {
    const routes = Number(stats.rr) || 0;
    return routes > 0 ? ((Number(stats.rec_tgt) || 0) / routes) * 100 : 0;
  }
  if (statKey === "yprr") {
    const routes = Number(stats.rr) || 0;
    return routes > 0 ? (Number(stats.rec_yd) || 0) / routes : 0;
  }
  if (statKey === "ypr") {
    const receptions = Number(stats.rec) || 0;
    return receptions > 0 ? (Number(stats.rec_yd) || 0) / receptions : 0;
  }
  if (statKey === "first_down_rec_rate") {
    const receptions = Number(stats.rec) || 0;
    return receptions > 0 ? (Number(stats.rec_fd) || 0) / receptions : 0;
  }
  if (statKey === "imp_per_g") {
    if (Number.isFinite(stats.imp_per_g)) return stats.imp_per_g;
    if (Number.isFinite(stats.imp)) return stats.imp;
    return 0;
  }
  if (statKey === "cmp_pct") {
    const attempts = Number(stats.pass_att) || 0;
    return attempts > 0 ? ((Number(stats.pass_cmp) || 0) / attempts) * 100 : 0;
  }
  if (["prs_pct", "snp_pct", "ttt"].includes(statKey)) {
    return Number.isFinite(stats[statKey]) ? stats[statKey] : 0;
  }
  return Number.isFinite(stats[statKey]) ? stats[statKey] : 0;
}

function formatDataHubGameLogCellValue(statKey, value, is2026QbLog = false, is2026RbLog = false, is2026WtLog = false) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return statKey === "fpts" ? "-" : "N/A";
  }
  const numericValue = Number(value);
  if (Number.isNaN(numericValue)) {
    return statKey === "fpts" ? "-" : "N/A";
  }
  // QB Weekly: AY/A retains hundredths; DP% uses the source percentage points.
  if (is2026QbLog && statKey === "adjusted_ypa") return numericValue.toFixed(2);
  if (is2026QbLog && statKey === "dp_pct") return formatDataHubPercentage(numericValue);
  // Weekly Game Logs: exact count/impact stats use whole numbers; CPOE is
  // percentage points with one decimal and a plus sign only for positive values.
  if (["rz_att", "gl_att", "rush_ybc", "imp_per_g"].includes(statKey)) return numericValue.toFixed(0);
  if (statKey === "cpoe") {
    const formatted = `${numericValue.toFixed(1)}%`;
    return numericValue > 0 ? `+${formatted}` : formatted;
  }
  if (is2026QbLog && (statKey === "epa" || statKey === "epa_per_db")) {
    // DataHub 2026 QB weekly Game Logs: sign nonzero EPA values like the
    // season summary while keeping zero unsigned.
    return formatDataHubSignedEpaValue(numericValue);
  }
  if (is2026RbLog && statKey === "expl_ru_pct") {
    // WK EXPLSV% may be stored as a fraction or percentage points.
    const normalized = Math.abs(numericValue) <= 1.5 ? numericValue * 100 : numericValue;
    return `${normalized.toFixed(1)}%`;
  }
  // DataHub 2026 RB weekly per-game columns match the Season view's tenths.
  if (is2026RbLog && /(?:\/G|YPG)$/.test(DATAHUB_STAT_LABELS[statKey])) return numericValue.toFixed(1);
  if (is2026RbLog && statKey === "ryoe_per_att") return numericValue.toFixed(2);
  // Preserve DH/WK receiving rate precision; TPRR is a ratio, not a percentage.
  if ((is2026RbLog || is2026WtLog) && statKey === "tprr") return numericValue.toFixed(3);
  if ((is2026RbLog || is2026WtLog) && statKey === "rec_yacr") return numericValue.toFixed(1);
  // Current W/T shares retain percentage units and route rates retain DH/WK
  // thousandths; count fields render whole numbers, including real zeroes.
  if (is2026WtLog && ["ay_pct", "rec_yms", "rec_tms"].includes(statKey)) return formatDataHubPercentage(numericValue);
  if (is2026WtLog && statKey === "first_down_rec_rate") return numericValue.toFixed(3);
  if (is2026WtLog && ["rz_tgt", "tgt_10_plus", "rr"].includes(statKey)) return numericValue.toFixed(0);
  if (statKey === "yco_per_att") return numericValue.toFixed(2);
  if (["mtf_per_att", "ypc", "ttt", "ypr", "yprr", "first_down_rec_rate"].includes(statKey)) {
    return numericValue.toFixed(2);
  }
  if (["pass_imp_per_att", "prs_pct", "snp_pct", "ts_per_rr", "cmp_pct", "blitz_pct", "team_pass_pct"].includes(statKey)) {
    return `${numericValue.toFixed(1)}%`;
  }
  if (["pass_rtg", "fpts"].includes(statKey)) {
    return numericValue.toFixed(1);
  }
  return Number.isInteger(numericValue) ? String(numericValue) : numericValue.toFixed(2);
}

function formatDataHubRadarStatValue(statKey, value) {
  // Performance axes retain whole-number totals and the source's percentage
  // units; the precision matches the comparison Season radar for every stat.
  if (value === null || value === undefined || value === "") return "N/A";
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return typeof value === "string" ? value : "N/A";
  if (["cmp_pct", "snp_pct", "ts_per_rr", "prs_pct", "csty_pct", "rec_yms", "team_pass_pct"].includes(statKey)) return `${numericValue.toFixed(1)}%`;
  if (statKey === "expl_ru_pct") return `${numericValue.toFixed(2)}%`;
  if (statKey === "cpoe") return `${numericValue > 0 ? "+" : ""}${numericValue.toFixed(1)}%`;
  if (statKey === "epa_per_db") return `${numericValue > 0 ? "+" : ""}${numericValue.toFixed(2)}`;
  if (["fpts", "ppg", "pass_rtg", "rec_ypg", "ceiling"].includes(statKey)) return numericValue.toFixed(1);
  if (["rec", "rec_tgt", "yds_total", "imp", "pass_yd", "rush_yd", "rec_yar"].includes(statKey)) return String(Math.round(numericValue));
  return numericValue.toFixed(2);
}

function formatDataHubPercentage(value, decimals = 1) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return `${(0).toFixed(decimals)}%`;
  }
  return `${numericValue.toFixed(decimals)}%`;
}

function formatDataHubSignedEpaValue(value) {
  const formatted = Number(value).toFixed(2);
  return value > 0 ? `+${formatted}` : formatted;
}

function getDataHubRankDisplayText(rank) {
  if (rank === null || rank === undefined || Number.isNaN(rank)) {
    return "NA";
  }
  const rankText = String(rank).trim();
  if (!rankText) return "NA";
  const upper = rankText.toUpperCase();
  if (upper === "NA" || upper === "N/A") return "NA";
  return rankText;
}

function createDataHubRankAnnotation(rank, { wrapInParens = true, ordinal = false, variant = "default" } = {}) {
  const span = document.createElement("span");
  span.className = `stat-rank-annotation stat-rank-variant-${variant}`;
  const displayText = getDataHubRankDisplayText(rank);
  const numericRank = Number(displayText);

  if (displayText !== "NA" && Number.isFinite(numericRank)) {
    if (wrapInParens) span.appendChild(document.createTextNode("("));
    const numberNode = document.createElement("span");
    numberNode.className = "stat-rank-number";
    numberNode.textContent = String(numericRank);
    span.appendChild(numberNode);
    if (ordinal) {
      const suffixNode = variant === "ktc"
        ? document.createElement("span")
        : document.createElement("sup");
      suffixNode.className = `stat-rank-suffix stat-rank-suffix-${variant}`;
      suffixNode.textContent = getDataHubOrdinalSuffix(numericRank);
      span.appendChild(suffixNode);
    }
    if (wrapInParens) span.appendChild(document.createTextNode(")"));
    return span;
  }

  span.textContent = wrapInParens ? `(${displayText})` : displayText;
  return span;
}

// DataHub weekly PROJ cells and Consistency share the same SNP-aware label.
// Preserve explicit injury text; 2026 uses OUT for an actual zero-snap row even
// when SNP% is blank. Keep the archived table's SNP%/DNP fallback unchanged.
function getDataHubGameLogProjectionDisplay(stats, week = null) {
  const projection = String(stats?.proj ?? "").trim();
  if (state.currentModalSeason === "2026" && Number.isFinite(week)
      && week > (state.seasonDataCache["2026"]?.latestRecordedWeek || 0)) return projection;
  const is2026 = state.currentModalSeason === "2026";
  const zeroSnaps = is2026 ? stats?.snp === 0 : Number(stats?.snp_pct) === 0;
  return zeroSnaps && !parseDataHubInjuryDesignation(projection) ? (is2026 ? "OUT" : "DNP") : projection;
}

function parseDataHubInjuryDesignation(rawValue) {
  if (rawValue === undefined || rawValue === null) return null;
  const trimmed = String(rawValue).trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  if (["NA", "N/A", "UNDEFINED", "NULL"].includes(upper)) return null;
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return null;
  let primaryToken = upper.split(/\s+/)[0]?.replace(/[^A-Z]/g, "") || "";
  if (!primaryToken) return null;
  if (primaryToken.startsWith("QUESTION")) primaryToken = "Q";
  else if (primaryToken.startsWith("DOUBT")) primaryToken = "D";
  else if (primaryToken === "OUT") primaryToken = "OUT";
  else if (primaryToken.includes("IR")) primaryToken = "IR";
  else if (primaryToken.startsWith("PUP")) primaryToken = "PUP";
  else if (primaryToken.startsWith("DNP")) primaryToken = "DNP";
  const color = DATAHUB_INJURY_DESIGNATION_COLORS[primaryToken] || "var(--datahub-modal-text-secondary)";
  return { designation: primaryToken, color, raw: trimmed };
}

function getDataHubGameLogsSeasonDisplayValue({
  key,
  seasonTotals,
  aggregatedTotals,
  snapPctValues,
  statValueCounts,
  gameLogsWithData,
  player,
  playerRanks,
}) {
  if (key === "proj") return "-";
  let displayValue;
  const is2026WtSeason = state.currentModalSeason === "2026" && ["WR", "TE"].includes(player?.pos);

  if (DATAHUB_NO_FALLBACK_KEYS.has(key)
    || (key === "rec_ypg" && state.currentModalSeason === "2026" && player?.pos === "RB")
    || (is2026WtSeason && ["rec_ypg", "ay_pct", "rz_tgt", "rr"].includes(key))) {
    // The added 2026 receiving Season rows use DH values; missing receiving yard
    // rates cannot fall back to summed weekly ratios or fabricated zeroes.
    const raw = seasonTotals && typeof seasonTotals[key] === "number" ? seasonTotals[key] : null;
    if (raw === null) {
      displayValue = "N/A";
    } else if (key === "adjusted_ypa") {
      // QB Season and Weekly footer share the published DH AY/A rate.
      displayValue = Number(raw).toFixed(2);
    } else if (["rz_att", "gl_att", "rush_ybc", "imp_per_g"].includes(key)) {
      // Season view and weekly footer share these whole-number display rules.
      displayValue = Number(raw).toFixed(0);
    } else if (key === "expl_ru_pct") {
      const normalized = Math.abs(raw) <= 1.5 ? raw * 100 : raw;
      displayValue = formatDataHubPercentage(normalized);
    } else if (["snp_pct", "prs_pct", "ts_per_rr", "cmp_pct", "blitz_pct", "team_pass_pct", "rec_yms", "rec_tms"].includes(key) || (is2026WtSeason && key === "ay_pct")) {
      displayValue = formatDataHubPercentage(raw);
    } else if (key === "tprr") {
      displayValue = Number(raw).toFixed(3);
    } else if (["rec_yacr", "rec_ypg", "rec_per_g"].includes(key)) {
      displayValue = Number(raw).toFixed(1);
    } else if (is2026WtSeason && key === "first_down_rec_rate") {
      displayValue = Number(raw).toFixed(3);
    } else if (is2026WtSeason && ["tgt_per_g", "ay_per_tgt"].includes(key)) {
      displayValue = Number(raw).toFixed(1);
    } else if (key === "cpoe") {
      const formatted = formatDataHubPercentage(raw, 1);
      displayValue = raw > 0 ? `+${formatted}` : formatted;
    } else if (key === "epa" && state.currentModalSeason === "2026" && player?.pos === "QB") {
      // DataHub 2026 QB Game Logs footer: mirror the signed weekly EPA cells.
      displayValue = formatDataHubSignedEpaValue(raw);
    } else if (key === "epa_per_db") {
      const formatted = Number(raw).toFixed(2);
      displayValue = raw > 0 ? `+${formatted}` : formatted;
    } else if (["ryoe_per_att", "ybc_per_att", "car_per_g", "tgt_per_g"].includes(key) && state.currentModalSeason === "2026" && player?.pos === "RB") {
      // DataHub 2026 RB Season values and weekly footer: show DH
      // per-attempt/per-game rates with two decimals.
      displayValue = Number(raw).toFixed(2);
    } else {
      displayValue = Number.isInteger(raw) ? String(raw) : Number(raw).toFixed(2);
    }
    return displayValue;
  }

  if (key === "fpts") {
    const summaryFpts = playerRanks?.total_pts;
    if (summaryFpts !== null && summaryFpts !== undefined && summaryFpts !== "") {
      return typeof summaryFpts === "number" ? summaryFpts.toFixed(1) : String(summaryFpts);
    }
    const numericValue = computeDataHubSeasonValue(key, seasonTotals, aggregatedTotals, gameLogsWithData, playerRanks);
    return Number.isFinite(numericValue) ? Number(numericValue).toFixed(1) : "N/A";
  }

  if (key === "ppg") {
    const summaryPpg = playerRanks?.ppg;
    if (summaryPpg !== null && summaryPpg !== undefined && summaryPpg !== "") {
      return typeof summaryPpg === "number" ? summaryPpg.toFixed(1) : String(summaryPpg);
    }
    const numericValue = computeDataHubSeasonValue(key, seasonTotals, aggregatedTotals, gameLogsWithData, playerRanks);
    return Number.isFinite(numericValue) ? Number(numericValue).toFixed(1) : "N/A";
  }

  if (key === "fpoe") {
    const hasSeasonValue = seasonTotals && typeof seasonTotals.fpoe === "number" && Number.isFinite(seasonTotals.fpoe);
    const hasAggregatedValue = aggregatedTotals && Object.prototype.hasOwnProperty.call(aggregatedTotals, "fpoe")
      && typeof aggregatedTotals.fpoe === "number" && Number.isFinite(aggregatedTotals.fpoe);
    if (!hasSeasonValue && !hasAggregatedValue) return "N/A";
    const value = hasSeasonValue ? seasonTotals.fpoe : aggregatedTotals.fpoe;
    return Number(value).toFixed(1);
  }

  if (["pa_ypg", "ru_ypg", "rec_ypg"].includes(key)) {
    const perGameValue = computeDataHubSeasonValue(key, seasonTotals, aggregatedTotals, gameLogsWithData, playerRanks);
    return Number.isFinite(perGameValue) ? Number(perGameValue).toFixed(1) : "N/A";
  }

  if (key === "dp_pct") {
    let pctValue = seasonTotals && typeof seasonTotals.dp_pct === "number" ? seasonTotals.dp_pct : null;
    if (pctValue === null) {
      const hasTotal = aggregatedTotals && typeof aggregatedTotals.dp_pct === "number" && Number.isFinite(aggregatedTotals.dp_pct);
      const count = typeof statValueCounts?.dp_pct === "number" ? statValueCounts.dp_pct : 0;
      if (hasTotal && count > 0) pctValue = aggregatedTotals.dp_pct / count;
    }
    if (pctValue === null || pctValue === undefined || !Number.isFinite(Number(pctValue))) {
      return "N/A";
    }
    const normalized = Math.abs(pctValue) <= 1.5 ? pctValue * 100 : pctValue;
    return formatDataHubPercentage(normalized, 1);
  }

  if (key === "pass_rtg") {
    const rating = computeDataHubSeasonValue(key, seasonTotals, aggregatedTotals, gameLogsWithData, playerRanks);
    if (!Number.isFinite(rating)) return "N/A";
    return Number.isInteger(rating) ? String(rating) : Number(rating).toFixed(1);
  }

  if (["pass_imp_per_att", "prs_pct", "cmp_pct", "snp_pct", "ts_per_rr"].includes(key)) {
    const pctValue = computeDataHubSeasonValue(key, seasonTotals, aggregatedTotals, gameLogsWithData, playerRanks);
    if (!Number.isFinite(pctValue)) return "N/A";
    return formatDataHubPercentage(pctValue);
  }

  if (["ypc", "yco_per_att", "mtf_per_att", "ttt", "imp_per_g", "yprr", "ypr", "first_down_rec_rate"].includes(key)) {
    const numericValue = computeDataHubSeasonValue(key, seasonTotals, aggregatedTotals, gameLogsWithData, playerRanks);
    if (!Number.isFinite(numericValue)) return "N/A";
    if (key === "ttt" && Number.isInteger(numericValue)) return String(numericValue);
    return Number.isInteger(numericValue) ? String(numericValue) : Number(numericValue).toFixed(2);
  }

  const totalValue = computeDataHubSeasonValue(key, seasonTotals, aggregatedTotals, gameLogsWithData, playerRanks);
  if (!Number.isFinite(totalValue)) return "N/A";
  return Number.isInteger(totalValue) ? String(totalValue) : Number(totalValue).toFixed(2);
}

// DataHub Game Logs Season headers reuse this page's table-group glyphs by
// name. Both General sections match the combined production/efficiency group;
// their existing Season colors and labels remain local to the modal.
function createDataHubSeasonSectionHeaderContent(section) {
  const label = section.label || "SECTION";
  const groupLabel = ["GENERAL PRODUCTION", "GENERAL EFFICIENCY"].includes(label)
    ? "GENERAL PROD. & EFF."
    : label;
  const group = Object.values(BASE_COLUMN_GROUPS).flat().find((candidate) => candidate.label === groupLabel);
  const content = document.createElement("span");
  content.className = "datahub-gamelogs-szn-section-content";

  if (group?.icon) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", group.iconViewBox || "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.classList.add("datahub-gamelogs-szn-section-icon");
    if (group.iconClassName?.includes("material")) {
      svg.classList.add("datahub-gamelogs-szn-section-icon--filled");
    }
    appendDataHubIconMarkup(svg, group.icon);
    content.appendChild(svg);
  }

  const text = document.createElement("span");
  text.textContent = label;
  content.appendChild(text);
  return content;
}

function renderDataHubSeasonStatsView(player, gameLogs, playerRanks) {
  const container = document.createElement("div");
  container.className = "game-logs-szn-view hidden";
  const seasonTotals = state.playerSeasonStats?.[player.id] || null;
  const orderedStatKeys = getDataHubLogOrderForPosition(player.pos);
  const {
    aggregatedTotals,
    snapPctValues,
    statValueCounts,
  } = buildDataHubGameLogsDataContext(gameLogs);

  const title = document.createElement("div");
  title.className = "gamelogs-szn-title";
  title.setAttribute("role", "heading");
  title.setAttribute("aria-level", "3");

  const titleIcon = createDataHubModalIcon("season", "gamelogs-szn-title-icon");
  if (titleIcon) {
    title.appendChild(titleIcon);
  }

  const titleText = document.createElement("span");
  titleText.className = "gamelogs-szn-title-text";
  titleText.textContent = "Season Stats";
  title.appendChild(titleText);

  const gamesPlayed = Number.isFinite(seasonTotals?.games_played)
    ? Math.round(seasonTotals.games_played)
    : null;
  if (gamesPlayed !== null) {
    const games = document.createElement("span");
    games.className = "gamelogs-szn-title-games";
    const gamesLabel = document.createElement("span");
    gamesLabel.className = "gamelogs-szn-title-games-label";
    gamesLabel.textContent = "G:";
    const gamesValue = document.createElement("span");
    gamesValue.className = "gamelogs-szn-title-games-value";
    gamesValue.textContent = String(gamesPlayed);
    games.appendChild(gamesLabel);
    games.appendChild(gamesValue);
    title.appendChild(games);
  }

  const list = document.createElement("div");
  list.className = "gamelogs-szn-list";
  // DataHub 2026 QB/RB/W/T Game Logs Season view: use the requested section
  // orders for each position while preserving the historical 2025 sections.
  const sections = player.pos === "QB" && state.currentModalSeason === "2026"
    ? DATAHUB_SZN_STAT_SECTIONS_BY_POS.QB.map((section) => {
      if (section.label === "PASSING PRODUCTION") {
        // QB 2026 Season view: EPA belongs directly below pa1D.
        return { ...section, stats: [
          "pass_att", "pass_cmp", "pass_yd", "pass_td", "pass_fd", "epa",
          "pass_imp", "pass_sack", "pass_int", "dropbacks",
        ] };
      }
      if (section.label === "PASSING EFFICIENCY") {
        return { ...section, stats: [
          "epa_per_db", "cpoe", "pass_rtg", "cmp_pct", "pass_imp_per_att",
          // QB 2026 Season: AY/A belongs directly after DP%.
          "ttt", "prs_pct", "blitz_pct", "dp_pct", "adjusted_ypa", "pa_ypg", "team_pass_pct",
        ] };
      }
      return section;
    })
    : player.pos === "RB" && state.currentModalSeason === "2026"
      ? DATAHUB_RB_SZN_SECTIONS_2026
      : ["WR", "TE"].includes(player.pos) && state.currentModalSeason === "2026"
        ? DATAHUB_WR_TE_SZN_SECTIONS_2026[player.pos]
        : DATAHUB_SZN_STAT_SECTIONS_BY_POS[player.pos] || [];
  const usedKeys = new Set();
  const appendSeasonStatRow = (statKey) => {
    if (!DATAHUB_STAT_LABELS[statKey] || statKey === "proj" || usedKeys.has(statKey)) {
      return false;
    }
    const labelText = DATAHUB_STAT_LABELS[statKey];
    const rankValue = getDataHubSeasonRankValue(player.id, statKey);
    const rankColor = getDataHubSznStatRankColor(rankValue, player.pos);
    const fillCoreColor = getDataHubSznStatFillCoreColor(rankValue, player.pos);
    const rankBoxShadow = getDataHubSznStatRankBoxShadow(rankValue, player.pos, rankColor);
    const progressPercent = computeDataHubSznProgressPercent(rankValue, player.pos);
    let displayValue = getDataHubGameLogsSeasonDisplayValue({
      key: statKey,
      seasonTotals,
      aggregatedTotals,
      snapPctValues,
      statValueCounts,
      gameLogsWithData: gameLogs,
      player,
      playerRanks,
    });
    // DataHub 2026 RB Season view: round /G and YPG displays to one decimal
    // from the unrounded DH values, keeping unavailable cells as-is.
    if (state.currentModalSeason === "2026" && player.pos === "RB"
      && statKey !== "imp_per_g" && /(?:\/G|YPG)$/.test(labelText) && Number.isFinite(Number(displayValue))) {
      const value = Number.isFinite(seasonTotals?.[statKey]) ? seasonTotals[statKey] : Number(displayValue);
      displayValue = value.toFixed(1);
    }

    const row = document.createElement("div");
    row.className = "gamelogs-szn-row";
    const statGroup = getDataHubStatGroup(statKey);
    if (statGroup) row.classList.add(`gamelogs-szn-row--${statGroup}`);

    const label = document.createElement("div");
    label.className = "gamelogs-szn-label";
    label.textContent = labelText;
    // Season stat labels share the concise desktop header help glossary.
    setDataHubStatTooltip(label, statKey);

    const bar = document.createElement("div");
    bar.className = "gamelogs-szn-bar";
    bar.setAttribute("role", "img");
    bar.setAttribute("aria-label", `${labelText} rank ${getDataHubRankDisplayText(rankValue)}`);

    const fill = document.createElement("div");
    fill.className = "gamelogs-szn-bar-fill";
    fill.style.width = `${progressPercent}%`;
    if (progressPercent > 0) {
      const gradient = buildDataHubSznFillCoreGradient(fillCoreColor);
      if (gradient) {
        fill.style.backgroundImage = gradient;
        fill.style.backgroundColor = "transparent";
      } else if (fillCoreColor && fillCoreColor !== "inherit") {
        fill.style.backgroundImage = "none";
        fill.style.backgroundColor = fillCoreColor;
      }
      if (rankColor && rankColor !== "inherit") {
        fill.style.border = `1px solid ${rankColor}`;
        fill.style.boxShadow = rankBoxShadow;
      }
    }
    bar.appendChild(fill);

    const rankAnnotation = createDataHubRankAnnotation(rankValue, {
      wrapInParens: false,
      ordinal: true,
      variant: "szn",
    });
    rankAnnotation.classList.add("gamelogs-szn-bar-rank");
    if (rankColor && rankColor !== "inherit") {
      rankAnnotation.style.color = rankColor;
    }
    const rankPosition = Math.min(98, Math.max(2, Number.isFinite(progressPercent) ? progressPercent : 0));
    rankAnnotation.style.setProperty("--szn-rank-pos", `${rankPosition}%`);
    bar.appendChild(rankAnnotation);

    const value = document.createElement("div");
    value.className = "gamelogs-szn-value";
    const valueMain = document.createElement("span");
    valueMain.className = "gamelogs-szn-value-main";
    const valueText = String(displayValue ?? "").trim();
    if (valueText.endsWith("%") && valueText.length > 1) {
      const numberPart = document.createElement("span");
      numberPart.className = "gamelogs-szn-value-number";
      numberPart.textContent = valueText.slice(0, -1);
      const percentPart = document.createElement("span");
      percentPart.className = "gamelogs-szn-value-percent";
      percentPart.textContent = "%";
      valueMain.appendChild(numberPart);
      valueMain.appendChild(percentPart);
    } else {
      valueMain.textContent = valueText;
    }
    value.appendChild(valueMain);

    row.appendChild(label);
    row.appendChild(bar);
    row.appendChild(value);
    list.appendChild(row);
    usedKeys.add(statKey);
    return true;
  };

  sections.forEach((section) => {
    const visibleKeys = (section.stats || []).filter((statKey) => DATAHUB_STAT_LABELS[statKey] && statKey !== "proj" && !usedKeys.has(statKey));
    if (!visibleKeys.length) return;

    const header = document.createElement("div");
    header.className = "gamelogs-szn-section-header";
    if (section.tone) header.classList.add(`gamelogs-szn-section-header--${section.tone}`);
    header.setAttribute("role", "heading");
    header.setAttribute("aria-level", "4");
    header.appendChild(createDataHubSeasonSectionHeaderContent(section));
    list.appendChild(header);

    visibleKeys.forEach((statKey) => {
      appendSeasonStatRow(statKey);
    });
  });

  if (!sections.length) {
    orderedStatKeys.forEach((statKey) => {
      appendSeasonStatRow(statKey);
    });
  }

  container.appendChild(title);
  container.appendChild(list);
  return container;
}

function computeDataHubSznProgressPercent(rank, position) {
  const numericRank = Number(rank);
  if (!Number.isFinite(numericRank) || numericRank <= 0) {
    return 0;
  }
  const thresholds = DATAHUB_SZN_PROGRESS_THRESHOLDS[String(position || "").trim().toUpperCase()] || DATAHUB_SZN_PROGRESS_THRESHOLDS.WR;
  const sortedThresholds = thresholds.slice().sort((left, right) => left.rank - right.rank);
  if (numericRank <= sortedThresholds[0].rank) return sortedThresholds[0].pct;
  if (numericRank >= sortedThresholds[sortedThresholds.length - 1].rank) return sortedThresholds[sortedThresholds.length - 1].pct;
  for (let index = 0; index < sortedThresholds.length - 1; index += 1) {
    const start = sortedThresholds[index];
    const end = sortedThresholds[index + 1];
    if (numericRank >= start.rank && numericRank <= end.rank) {
      const progress = (numericRank - start.rank) / Math.max(1, end.rank - start.rank);
      return start.pct + ((end.pct - start.pct) * progress);
    }
  }
  return 0;
}

function getDataHubSeasonRankValue(playerId, statKey) {
  const ranks = state.playerSeasonRanks?.[playerId];
  if (statKey === "fpts") {
    return state.currentGameLogsPlayerRanks?.posRank || state.modalRankCache?.[playerId]?.posRank || null;
  }
  if (statKey === "ppg") {
    return state.currentGameLogsPlayerRanks?.ppgPosRank || state.modalRankCache?.[playerId]?.ppgPosRank || null;
  }
  return Number.isFinite(ranks?.[statKey]) ? ranks[statKey] : null;
}

function getDataHubStatGroup(statKey) {
  if ([
    "pass_att", "pass_cmp", "pass_yd", "pass_td", "pass_fd", "pass_imp", "pass_rtg",
    "pass_imp_per_att", "pass_int", "pass_sack", "ttt", "prs_pct", "cmp_pct", "epa_per_db", "cpoe", "dp_pct", "pa_ypg",
    "epa", "blitz_pct", "dropbacks", "team_pass_pct", "adjusted_ypa",
  ].includes(statKey)) return "passing";
  if ([
    "rush_att", "rush_yd", "rush_td", "rush_fd", "ypc", "elu", "mtf_per_att", "yco_per_att",
    "mtf", "rush_yac", "ryoe", "ryoe_per_att", "rz_att", "gl_att", "expl_ru_pct", "ru_ypg",
    "rush_ybc", "ybc_per_att", "car_per_g",
  ].includes(statKey)) return "rushing";
  if ([
    "rec_tgt", "rec", "rec_yd", "rec_td", "rec_fd", "rec_yar", "ts_per_rr", "yprr", "ypr",
    "rr", "rz_tgt", "first_down_rec_rate", "rec_ypg", "ay_pct", "tgt_per_g",
    "tprr", "rec_yacr", "rec_yms",
    "rec_tms", "tgt_10_plus", "ay_per_tgt", "rec_per_g",
  ].includes(statKey)) return "receiving";
  return "all";
}

function getDataHubSznStatRankColor(rank, position) {
  if (typeof rank !== "number" || rank <= 0) return "inherit";
  const normalizedPos = typeof position === "string" ? position.trim().toUpperCase() : "";
  const thresholds = normalizedPos === "WR"
    ? [
      { v: 12, c: "#00FFFFB5" },
      { v: 24, c: "#1b7affec" },
      { v: 36, c: "#3300ff" },
      { v: 48, c: "#5700FF" },
      { v: 60, c: "#8732ff" },
      { v: 72, c: "#ea08ff" },
    ]
    : [
      { v: 8, c: "#00FFFFB5" },
      { v: 16, c: "#1b7affec" },
      { v: 24, c: "#3300ff" },
      { v: 32, c: "#5700FF" },
      { v: 40, c: "#8732ff" },
      { v: 50, c: "#ea08ff" },
    ];
  for (const threshold of thresholds) {
    if (rank <= threshold.v) return threshold.c;
  }
  return "#63616c";
}

function buildDataHubSznFillCoreGradient(fillCoreColor) {
  if (!fillCoreColor || fillCoreColor === "inherit") return null;
  return `linear-gradient(90deg, ${fillCoreColor} 0%, ${fillCoreColor} 100%)`;
}

function getDataHubSznStatFillCoreColor(rank, position) {
  if (typeof rank !== "number" || rank <= 0) return "inherit";
  const normalizedPos = typeof position === "string" ? position.trim().toUpperCase() : "";
  const thresholds = normalizedPos === "WR"
    ? [
      { v: 12, c: "#DEF5" },
      { v: 24, c: "#DEF3" },
      { v: 36, c: "#DEF5" },
      { v: 48, c: "#DEF5" },
      { v: 60, c: "#DEF3" },
      { v: 72, c: "#DEF6" },
    ]
    : [
      { v: 8, c: "#def5" },
      { v: 16, c: "#def3" },
      { v: 24, c: "#def5" },
      { v: 32, c: "#def5" },
      { v: 40, c: "#def3" },
      { v: 50, c: "#def6" },
    ];
  for (const threshold of thresholds) {
    if (rank <= threshold.v) return threshold.c;
  }
  return "#7f7e99";
}

function getDataHubSznStatRankBoxShadow(rank, position, rankColor) {
  if (typeof rank !== "number" || rank <= 0 || !rankColor || rankColor === "inherit") return "none";
  const normalizedPos = typeof position === "string" ? position.trim().toUpperCase() : "";
  const thresholds = normalizedPos === "WR"
    ? [
      { v: 12, s: `inset 0 0 4px 1px ${rankColor}` },
      { v: 24, s: `inset 0 0 5px 1px ${rankColor}` },
      { v: 36, s: `inset 0 0 5px 1px ${rankColor}` },
      { v: 48, s: `inset 0 0 5px 1px ${rankColor}` },
      { v: 60, s: `inset 0 0 5px 1px ${rankColor}` },
      { v: 72, s: `inset 0 0 5px 1px ${rankColor}` },
    ]
    : [
      { v: 8, s: `inset 0 0 4px 1px ${rankColor}` },
      { v: 16, s: `inset 0 0 5px 1px ${rankColor}` },
      { v: 24, s: `inset 0 0 5px 1px ${rankColor}` },
      { v: 32, s: `inset 0 0 5px 1px ${rankColor}` },
      { v: 40, s: `inset 0 0 5px 1px ${rankColor}` },
      { v: 50, s: `inset 0 0 5px 1px ${rankColor}` },
    ];
  for (const threshold of thresholds) {
    if (rank <= threshold.v) return threshold.s;
  }
  return `inset 0 0 8px 1px ${rankColor}, 0 0 2px ${rankColor}`;
}

const dataHubPlayerRadarBackgroundPlugin = {
  id: "dataHubPlayerRadarBackground",
  beforeDraw(chart, args, options) {
    const scale = chart.scales?.r;
    if (!scale) return;
    const { ctx } = chart;
    const centerX = scale.xCenter;
    const centerY = scale.yCenter;
    const angleStep = (Math.PI * 2) / chart.data.labels.length;
    const startAngle = -Math.PI / 2;
    const maxRadius = scale.drawingArea;
    const levels = options.levels || [];
    levels.forEach((level) => {
      const radius = maxRadius * (level.ratio ?? 1);
      ctx.beginPath();
      ctx.strokeStyle = level.stroke || "rgba(151, 166, 210, 0.15)";
      ctx.fillStyle = level.fill || "transparent";
      ctx.lineWidth = 1;
      chart.data.labels.forEach((label, index) => {
        const angle = startAngle + angleStep * index;
        const x = centerX + Math.cos(angle) * radius;
        const y = centerY + Math.sin(angle) * radius;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });
  },
};

const dataHubPlayerRadarLabelPlugin = {
  id: "dataHubPlayerRadarLabels",
  afterDatasetsDraw(chart, args, options) {
    const dataset = chart.data.datasets[0];
    const scale = chart.scales?.r;
    if (!dataset?.data || !scale) return;
    const { ctx } = chart;
    // Below 320 canvas pixels, smaller ranks and a capped offset prevent
    // the 13-axis rank suffixes from touching the outside stat/value groups.
    const compact = chart.width < 320;
    const mobile = window.matchMedia("(max-width: 640px)").matches;
    const desktop = window.matchMedia("(min-width: 869px)").matches;
    const fontSize = desktop ? (compact ? 11 : 13) : compact ? (mobile ? 10 : 9) : chart.width < 420 ? 11 : 12;
    ctx.save();
    ctx.font = `${fontSize}px "Product Sans", "Google Sans", sans-serif`;
    ctx.textBaseline = "middle";
    dataset.data.forEach((value, index) => {
      const angle = -Math.PI / 2 + Math.PI * 2 * index / dataset.data.length;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      // Dense 12/13-axis Performance ranks follow the axis angle, rather
      // than the original eight-axis offsets. A minimum radius clears the
      // center when several stats have unavailable or low positional ranks.
      // The enlarged mobile plot places ranks just inside their points so
      // centered outside labels retain a clear gap from the rank suffixes.
      const offset = desktop ? -20 : mobile ? -18 : sin < -0.3 ? 8 : (sin > 0.3 && Math.abs(cos) > 0.3 ? 13 : 15);
      const rankRadius = Math.max(compact ? 34 : 40, scale.getDistanceFromCenterForValue(value) + offset);
      const radius = compact ? Math.min(scale.drawingArea * 0.95, rankRadius) : rankRadius;
      const x = scale.xCenter + cos * radius, y = scale.yCenter + sin * radius;
      const rank = dataset.rawRanks?.[index];
      ctx.fillStyle = getDataHubConditionalColorByRank(rank, dataset.position);
      const number = Number.isFinite(rank) ? String(Math.round(rank)) : "NA";
      const suffix = Number.isFinite(rank) ? getDataHubOrdinalSuffix(Math.round(rank)) : "";
      ctx.font = `${fontSize}px "Product Sans", "Google Sans", sans-serif`;
      const numberWidth = ctx.measureText(number).width;
      ctx.font = `${fontSize * 0.7}px "Product Sans", "Google Sans", sans-serif`;
      const suffixWidth = suffix ? ctx.measureText(suffix).width + 1 : 0;
      const width = numberWidth + suffixWidth;
      const left = x - width / 2;
      ctx.textAlign = "left";
      ctx.font = `${fontSize}px "Product Sans", "Google Sans", sans-serif`;
      ctx.fillText(number, left, y);
      ctx.font = `${fontSize * 0.7}px "Product Sans", "Google Sans", sans-serif`;
      if (suffix) ctx.fillText(suffix, left + numberWidth + 1, y - 2);
    });
    ctx.restore();
  },
};

const dataHubPlayerRadarAxisLabelsPlugin = {
  id: "dataHubPlayerRadarAxisLabels",
  afterDraw(chart, args, options) {
    const scale = chart.scales?.r;
    const dataset = chart.data.datasets[0];
    if (!scale || !dataset) return;
    const { ctx } = chart;
    const narrow = chart.width < 420;
    const compact = chart.width < 320;
    const mobile = window.matchMedia("(max-width: 640px)").matches;
    const desktop = window.matchMedia("(min-width: 869px)").matches;
    const labelSize = desktop ? (narrow ? 13 : 14) : mobile ? (compact ? 11 : 12) : compact ? 10 : narrow ? 11 : 12;
    const valueSize = desktop ? (narrow ? 12 : 13) : mobile ? (compact ? 10 : 11) : compact ? 9 : narrow ? 10 : 11;
    const labelFont = `500 ${labelSize}px "Product Sans", "Google Sans", sans-serif`;
    const noteFont = `300 ${labelSize * 0.85}px "Product Sans", "Google Sans", sans-serif`;
    ctx.save();
    chart.data.labels.forEach((label, index) => {
      const angle = -Math.PI / 2 + Math.PI * 2 * index / chart.data.labels.length;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      // The lower axis groups move inward slightly to reserve space for the
      // value's second line. Center mobile label/value pairs on each axis:
      // the same text needs
      // only half its width outside the ring, leaving room for a larger plot.
      // Desktop retains its outward alignment and existing offsets.
      const labelOffset = desktop ? 12 : mobile ? (compact ? 8 : 10) : narrow ? 12 : 16;
      const radius = scale.drawingArea + labelOffset
        + ((sin < 0 ? 2 : -3) + (compact ? 4 : 0)) * Math.pow(Math.abs(sin), 4);
      const x = scale.xCenter + cos * radius, y = scale.yCenter + sin * radius;
      const align = mobile || desktop ? "center" : cos > 0.18 ? "left" : cos < -0.18 ? "right" : "center";
      const statKey = dataset.statKeys[index];
      ctx.font = labelFont;
      ctx.textAlign = align;
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = "#EAEBF0";
      if (statKey === "imp") {
        // Draw IMP and its parenthetical explanation independently so the
        // requested TD+1D suffix is visibly lighter without widening the axis.
        const mainWidth = ctx.measureText("IMP").width;
        ctx.font = noteFont;
        const noteWidth = ctx.measureText("(TD+1D)").width;
        const width = mainWidth + noteWidth;
        const left = align === "right" ? x - width : align === "center" ? x - width / 2 : x;
        ctx.textAlign = "left";
        ctx.font = labelFont;
        ctx.fillText("IMP", left, y);
        ctx.font = noteFont;
        ctx.fillText("(TD+1D)", left + mainWidth, y);
      } else {
        ctx.fillText(label, x, y);
      }
      ctx.textAlign = align;
      ctx.textBaseline = "top";
      ctx.font = `${valueSize}px "Product Sans", "Google Sans", sans-serif`;
      ctx.fillStyle = getDataHubConditionalColorByRank(dataset.rawRanks[index], dataset.position);
      ctx.fillText(`• ${formatDataHubRadarStatValue(statKey, dataset.statValues[index])} •`, x, y + 3);
    });
    ctx.restore();
  },
};

function renderDataHubRadarChart(playerId, position) {
  const container = radarChartContainer?.querySelector(".radar-chart-content");
  if (!container) return;

  container.innerHTML = "";
  const radarData = getDataHubRadarData(playerId, position);
  if (!radarData || !window.Chart) {
    container.innerHTML = '<p class="no-data-message">No radar data available for this position.</p>';
    return;
  }

  const canvas = document.createElement("canvas");
  canvas.id = "player-radar-canvas";
  container.appendChild(canvas);

  if (dataHubRadarChartInstance) {
    dataHubRadarChartInstance.destroy();
    dataHubRadarChartInstance = null;
  }

  const ctx = canvas.getContext("2d");
  // Reserve room for both outside text lines at every canvas width. Chart.js
  // recalculates its radius on resize; label placement uses actual chart size.
  // DataHub desktop Performance matches its larger modal text. Center labels
  // and keep ranks inside the plot so they fit the narrower card on resize.
  const desktopRadar = window.matchMedia("(min-width: 869px)").matches;
  const radarLayoutPadding = desktopRadar
    ? { top: 40, bottom: 44, left: 62, right: 62 }
    : { top: 34, bottom: 36, left: 76, right: 76 };
  const scaleMax = 100;

  dataHubRadarChartInstance = new window.Chart(ctx, {
    type: "radar",
    data: {
      labels: radarData.labels,
      datasets: [{
        label: "Player Rank",
        data: radarData.ranks,
        rawRanks: radarData.rawRanks,
        statValues: radarData.statValues,
        statKeys: radarData.statKeys,
        position,
        fill: true,
        backgroundColor: "rgba(83, 0, 255, 0.33)",
        borderColor: "#6700ff",
        borderWidth: 2,
        pointBackgroundColor: "#6300ff",
        pointBorderColor: "#0D0E1B",
        pointRadius: 4.5,
        analyzerLabels: true,
        order: 2,
      }],
    },
    options: {
      responsive: true,
      // Mobile Performance reserves only half the centered label width on
      // each side, enlarging the plot and text. Resize keeps both the phone
      // and the larger desktop label groups fitted inside their canvas.
      onResize(chart, size) {
        const mobile = window.matchMedia("(max-width: 640px)").matches;
        const desktop = window.matchMedia("(min-width: 869px)").matches;
        const sidePadding = desktop ? 62 : mobile ? (size.width < 320 ? 42 : 46) : size.width < 320 ? 66 : 76;
        chart.options.layout.padding.left = sidePadding;
        chart.options.layout.padding.right = sidePadding;
      },
      maintainAspectRatio: false,
      events: [],
      layout: {
        padding: radarLayoutPadding,
      },
      elements: {
        line: { tension: 0.4 },
      },
      scales: {
        r: {
          beginAtZero: true,
          suggestedMin: 0,
          suggestedMax: scaleMax,
          max: scaleMax,
          grid: { display: false },
          angleLines: { display: false },
          ticks: { display: false },
          pointLabels: { display: false },
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: { enabled: false },
        dataHubPlayerRadarBackground: {
          levels: [
            { ratio: 0.95, fill: "#2c334f62", stroke: "#525a7739", lineWidth: 1 },
            { ratio: 0.75, fill: "#2D345153", stroke: "#525a7729", lineWidth: 1 },
            { ratio: 0.55, fill: "#2F365250", stroke: "#525a7729", lineWidth: 1 },
            { ratio: 0.35, fill: "#30375455", stroke: "#525a7729", lineWidth: 1 },
            { ratio: 0.18, fill: "#31385565", stroke: "#525a7735", lineWidth: 1 },
          ],
        },
        dataHubPlayerRadarLabels: {},
        dataHubPlayerRadarAxisLabels: {},
      },
    },
    plugins: [dataHubPlayerRadarBackgroundPlugin, dataHubPlayerRadarLabelPlugin, dataHubPlayerRadarAxisLabelsPlugin],
  });

  const scale = dataHubRadarChartInstance.scales?.r;
  if (scale) {
    const gradient = ctx.createRadialGradient(scale.xCenter, scale.yCenter, 0, scale.xCenter, scale.yCenter, scale.drawingArea);
    gradient.addColorStop(0, "rgba(121, 0, 245, 0.13)");
    gradient.addColorStop(0.4, "rgba(92, 0, 255, 0.20)");
    gradient.addColorStop(0.78, "rgba(75, 0, 255, 0.34)");
    gradient.addColorStop(1, "rgba(34, 0, 255, 0.91)");
    dataHubRadarChartInstance.data.datasets[0].backgroundColor = gradient;
    dataHubRadarChartInstance.update("none");
  }
}

function getDataHubRadarData(playerId, position) {
  const config = DATAHUB_RADAR_STATS_CONFIG[position];
  if (!config) return null;

  const radarData = {
    labels: config.labels,
    ranks: [],
    rawRanks: [],
    statValues: [],
    statKeys: config.stats,
    maxRank: config.maxRank,
  };
  const footerStats = state.currentGameLogsFooterStats || {};
  const seasonTotals = state.playerSeasonStats?.[playerId] || null;
  const playerRanks = state.currentGameLogsPlayerRanks || null;
  const summarySnapshot = state.currentGameLogsSummary || null;

  config.stats.forEach((statKey) => {
    const rankValue = getDataHubSeasonRankValue(playerId, statKey);
    radarData.rawRanks.push(rankValue);

    let statValue;
    if (statKey === "ppg") {
      statValue = playerRanks?.ppg;
    } else {
      // Season metrics newly exposed by this radar come directly from the
      // active season row, preserving zero and unavailable source values.
      const sourceStatKeys = ["imp", "pass_yd", "rush_yd", "rec_yar", "rec_yms", "team_pass_pct", "csty_pct", "ceiling", "yprr", "expl_ru_pct"];
      statValue = sourceStatKeys.includes(statKey) ? seasonTotals?.[statKey] : footerStats[statKey];
      if (statValue === undefined) {
        if (statKey === "fpts") {
          statValue = summarySnapshot?.fpts;
          if (statValue === undefined && typeof seasonTotals?.fpts_ppr === "number") {
            statValue = seasonTotals.fpts_ppr;
          }
        } else if (statKey === "ypc") {
          const attempts = Number(seasonTotals?.rush_att) || 0;
          statValue = attempts > 0 ? (Number(seasonTotals?.rush_yd) || 0) / attempts : null;
        } else if (statKey === "yco_per_att") {
          const attempts = Number(seasonTotals?.rush_att) || 0;
          statValue = attempts > 0 ? (Number(seasonTotals?.rush_yac) || 0) / attempts : null;
        } else if (statKey === "mtf_per_att") {
          const attempts = Number(seasonTotals?.rush_att) || 0;
          statValue = attempts > 0 ? (Number(seasonTotals?.mtf) || 0) / attempts : null;
        } else if (statKey === "pass_imp_per_att") {
          const attempts = Number(seasonTotals?.pass_att) || 0;
          statValue = attempts > 0 ? ((Number(seasonTotals?.pass_imp) || 0) / attempts) * 100 : null;
        } else if (typeof seasonTotals?.[statKey] === "number") {
          statValue = seasonTotals[statKey];
        } else {
          statValue = null;
        }
      }
    }

    if (typeof statValue === "string") {
      const trimmed = statValue.trim();
      if (!trimmed) statValue = null;
      else if (statKey !== "fpts" && statKey !== "ppg") {
        const numericCandidate = Number(trimmed);
        statValue = Number.isNaN(numericCandidate) ? trimmed : numericCandidate;
      }
    }
    radarData.statValues.push(statValue);

    if (rankValue === null || rankValue === undefined || Number.isNaN(rankValue)) {
      radarData.ranks.push(10);
    } else if (rankValue <= 1) {
      radarData.ranks.push(85);
    } else if (rankValue >= config.maxRank) {
      radarData.ranks.push(10);
    } else if (rankValue <= 7) {
      radarData.ranks.push(85 - ((rankValue - 1) / 6) * 12);
    } else {
      radarData.ranks.push(73 - ((rankValue - 7) / (config.maxRank - 7)) * 63);
    }
  });

  return radarData;
}

function initializeDataHubStatsKeyMarkup() {
  document.querySelectorAll(".stats-key-shared-body").forEach((container) => {
    container.innerHTML = buildDataHubStatsKeyMarkup();
  });
}

function buildDataHubStatsKeyMarkup() {
  return `
    <div class="stats-key-sections">
      ${DATAHUB_STATS_KEY_SECTIONS.map((section) => `
        <section class="stats-key-section stats-key-section--${section.tone}">
          <div class="stats-key-section-header stats-key-section-header--${section.tone}">${section.label}</div>
          <div class="stats-key-section-body">
            ${section.items
              .slice()
              .sort((left, right) => left.abbr.localeCompare(right.abbr, undefined, { numeric: true, sensitivity: "base" }))
              .map((item) => `
                <div class="stats-key-item">
                  <span class="stats-key-abbr">${item.abbr}</span>
                  <span class="stats-key-desc">${item.desc}</span>
                </div>
              `)
              .join("")}
          </div>
        </section>
      `).join("")}
    </div>
  `;
}

// DataHub Game Logs only: published matchup ranks run in the opposite direction
// to defense strength. Keep raw CSV/DRK rows intact and never round an invalid
// rank into a valid one; player performance ranks use their existing helpers.
function getDataHubOpponentDefenseRank(rank) {
  return Number.isInteger(rank) && rank >= 1 && rank <= 32 ? 33 - rank : null;
}

// Reverse the opponent tag's color bands with its displayed defense rank:
// low ranks are tough matchups (pink), high ranks favorable (mint). Both the
// opponent text and rank use this scale, preserving each defense's difficulty.
function getDataHubOpponentRankColor(rank) {
  if (!Number.isInteger(rank) || rank < 1 || rank > 32) return null;
  if (rank <= 8) return "#c456b1e0";
  if (rank <= 16) return "#c093ebe0";
  if (rank <= 24) return "#73b9e7e0";
  if (rank <= 32) return "#82d8bee0";
  return null;
}

function prepareDataHubConsistencyPanel(player) {
  state.currentConsistencyData = buildDataHubConsistencyPanelData(player);
  renderDataHubConsistencyStatOptions(player);
}

function getDataHubConsistencyStatOptions(player = state.currentGameLogsPlayer) {
  return getDataHubLogOrderForPosition(player?.pos, state.currentModalSeason)
    .filter((key) => key !== "proj" && DATAHUB_STAT_LABELS[key]);
}

function renderDataHubConsistencyStatOptions(player) {
  if (!gameLogsStatMenu) return;
  const options = getDataHubConsistencyStatOptions(player);
  if (!options.includes(state.currentConsistencyStat)) state.currentConsistencyStat = "fpts";
  gameLogsStatMenu.replaceChildren(...options.map((key) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "gamelogs-stat-option";
    button.dataset.consistencyStat = key;
    button.setAttribute("role", "option");
    button.textContent = key === "fpts" ? "PPR FPTS" : DATAHUB_STAT_LABELS[key];
    return button;
  }));
  syncDataHubConsistencyStatControl();
}

function syncDataHubConsistencyStatControl() {
  const key = state.currentConsistencyStat;
  const label = gameLogsStatDropdown?.querySelector("[data-gamelogs-stat-value]");
  const mode = gameLogsStatDropdown?.querySelector("[data-gamelogs-stat-mode]");
  if (label) label.textContent = key === "fpts" ? "PPR FPTS" : DATAHUB_STAT_LABELS[key];
  if (mode) mode.textContent = key === "fpts" ? "Weekly scoring" : `${state.currentGameLogsPlayer?.pos || "Position"} weekly ranks`;
  gameLogsStatMenu?.querySelectorAll("[data-consistency-stat]").forEach((option) => {
    const selected = option.dataset.consistencyStat === key;
    option.classList.toggle("is-selected", selected);
    option.setAttribute("aria-selected", String(selected));
    option.tabIndex = selected ? 0 : -1;
  });
}

function closeDataHubConsistencyStatMenu({ restoreFocus = false } = {}) {
  gameLogsStatMenu?.classList.add("hidden");
  gameLogsStatToggle?.setAttribute("aria-expanded", "false");
  if (restoreFocus) gameLogsStatToggle?.focus({ preventScroll: true });
}

function openDataHubConsistencyStatMenu(edge) {
  if (!gameLogsStatMenu || state.currentGameLogsView !== "consistency") return;
  closeDataHubGameLogsSeasonMenu();
  gameLogsStatMenu.classList.remove("hidden");
  gameLogsStatToggle?.setAttribute("aria-expanded", "true");
  const options = [...gameLogsStatMenu.querySelectorAll("[data-consistency-stat]")];
  const option = edge === "first" ? options[0] : edge === "last" ? options.at(-1)
    : options.find((entry) => entry.getAttribute("aria-selected") === "true");
  option?.focus({ preventScroll: true });
  option?.scrollIntoView({ block: "nearest" });
}

function attachDataHubConsistencyStatListeners() {
  // The DataHub stat picker is a keyboard-operable listbox anchored above its
  // trigger. Escape restores focus; Tab and outside clicks dismiss it without
  // changing the selected statistic or closing the Player Game Log dialog.
  gameLogsStatToggle?.addEventListener("click", () => {
    if (gameLogsStatToggle.getAttribute("aria-expanded") === "true") closeDataHubConsistencyStatMenu();
    else openDataHubConsistencyStatMenu();
  });
  gameLogsStatToggle?.addEventListener("keydown", (event) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    openDataHubConsistencyStatMenu(event.key === "End" || event.key === "ArrowUp" ? "last" : "first");
  });
  gameLogsStatMenu?.addEventListener("click", (event) => {
    const key = event.target.closest("[data-consistency-stat]")?.dataset.consistencyStat;
    if (!getDataHubConsistencyStatOptions().includes(key)) return;
    state.currentConsistencyStat = key;
    syncDataHubConsistencyStatControl();
    closeDataHubConsistencyStatMenu({ restoreFocus: true });
    renderDataHubConsistencyChart();
  });
  gameLogsStatMenu?.addEventListener("keydown", (event) => {
    if (event.key === "Tab") {
      closeDataHubConsistencyStatMenu({ restoreFocus: true });
      return;
    }
    const options = [...gameLogsStatMenu.querySelectorAll("[data-consistency-stat]")];
    const index = options.indexOf(document.activeElement);
    let next = index;
    if (event.key === "ArrowDown") next = (index + 1) % options.length;
    else if (event.key === "ArrowUp") next = (index - 1 + options.length) % options.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = options.length - 1;
    else return;
    event.preventDefault();
    options[next]?.focus();
  });
}

function getDataHubConsistencyStatValue(key, stats, position) {
  // Reuse Weekly's accessors/precision, but never let their display fallbacks
  // manufacture a zero for an unavailable metric in a new ranked chart.
  if (!stats || stats.__hasRecordedStats === false) return null;
  const is2026 = state.currentModalSeason === "2026";
  const read = () => getDataHubGameLogStatValue(key, stats, is2026 && position === "RB", is2026 && ["WR", "TE"].includes(position));
  if (key === "fpts") return read();
  if (key === "yds_total") {
    const parts = [stats.pass_yd, stats.rush_yd, stats.rec_yd].filter(Number.isFinite);
    return parts.length ? parts.reduce((sum, value) => sum + value, 0) : Number.isFinite(stats.yds_total) ? stats.yds_total : null;
  }
  if (Number.isFinite(stats[key])) return read();
  if (DATAHUB_NO_FALLBACK_KEYS.has(key) || (is2026 && position === "RB" && ["ryoe", "rr", "ypr"].includes(key))
    || (is2026 && ["WR", "TE"].includes(position) && ["rr", "rz_tgt", "ay_pct"].includes(key))) return null;
  const dependencies = {
    ypc: ["rush_att", "rush_yd"], yco_per_att: ["rush_att", "rush_yac"], mtf_per_att: ["rush_att", "mtf"],
    pass_imp_per_att: ["pass_att", "pass_imp"], ts_per_rr: ["rr", "rec_tgt"], yprr: ["rr", "rec_yd"],
    ypr: ["rec", "rec_yd"], first_down_rec_rate: ["rec", "rec_fd"], cmp_pct: ["pass_att", "pass_cmp"], imp_per_g: ["imp"],
  }[key];
  return dependencies?.every((dependency) => Number.isFinite(stats[dependency])) ? read() : null;
}

function buildDataHubConsistencyMetricData(base, key) {
  // DataHub Consistency: build every same-position player's season from actual
  // played games. Weekly ranks drive the zones; season summaries drive the HUD
  // and its positional ranks. Filters and future projection rows do not enter.
  if (!base) return null;
  const weeklyStats = getDataHubCombinedWeeklyStats();
  const position = base.position;
  const lowerBetter = ["ttt", "prs_pct", "pass_sack", "pass_int", "fum", "dp_pct"].includes(key);
  const playerSeries = new Map();
  const playedCounts = new Map();
  const skippedLabels = {};
  const visibleWeeks = new Set(base.axisWeeks);
  const lastRecordedWeek = base.axisWeeks.at(-1);
  Object.keys(weeklyStats || {}).map(Number).filter((week) => Number.isFinite(week) && week <= lastRecordedWeek)
    .sort((a, b) => a - b).forEach((week) => {
      const rows = weeklyStats[week] || {};
      const entries = [];
      Object.entries(rows).forEach(([playerId, stats]) => {
        const pos = String(stats.pos || state.playerSeasonStats?.[playerId]?.pos || state.sleeperPlayers?.[playerId]?.position || "").trim().toUpperCase();
        if (pos !== position) return;
        // Weekly's SNP-aware status also excludes archived zero-snap DNP rows
        // from per-game denominators, while played zero/negative games remain.
        const projection = getDataHubGameLogProjectionDisplay(stats);
        const bye = String(stats.opponent || "").trim().toUpperCase() === "BYE";
        if (bye || shouldSkipDataHubConsistencyWeek(stats, projection)) {
          if (playerId === base.playerId) skippedLabels[week] = bye ? "BYE" : formatDataHubProjReason(projection);
          return;
        }
        // Missed-game rows often have no recorded statistics. Preserve their
        // chart designation before rejecting them from the played-game math.
        if (stats.__hasRecordedStats === false) return;
        playedCounts.set(playerId, (playedCounts.get(playerId) || 0) + 1);
        const value = getDataHubConsistencyStatValue(key, stats, position);
        if (Number.isFinite(value)) entries.push({ playerId, value, opponent: stats.opponent || "" });
        else if (playerId === base.playerId) skippedLabels[week] = "—";
      });
      const ranks = rankWeeklyMetricValues(entries, lowerBetter);
      entries.forEach(({ playerId, value, opponent }) => {
        if (!playerSeries.has(playerId)) playerSeries.set(playerId, []);
        playerSeries.get(playerId).push({ week, value, rank: ranks.get(playerId), opponent });
      });
    });
  const chartFor = (series) => key === "fpts"
    ? { rankMode: false, thresholds: getDataHubConsistencyThresholds(position), chartSeries: series.map((entry) => ({ ...entry, pts: clampDataHubConsistencyPoints(entry.value), originalPts: entry.value })) }
    : buildConsistencyRankChart(series, position, key);
  const summaries = new Map([...playedCounts].map(([playerId, gamesPlayed]) => {
    const chart = chartFor(playerSeries.get(playerId) || []);
    return [playerId, summarizeConsistencyGames(chart.chartSeries, chart.thresholds, gamesPlayed, lowerBetter)];
  }));
  // Season-volume qualification still applies to the HUD's season ranks.
  // The chart's weekly-rank average includes every recorded rank in the series.
  const qualifiedIds = getDataHubGameLogsQualifiedIds(state.currentModalSeason);
  const rankSummary = (field, ascending = false, qualifiedOnly = true) => rankWeeklyMetricValues([...summaries]
    .filter(([playerId]) => !qualifiedOnly || qualifiedIds.has(playerId))
    .map(([playerId, summary]) => ({ playerId, value: summary[field] })), ascending).get(base.playerId);
  const chart = chartFor(playerSeries.get(base.playerId) || []);
  const summary = summaries.get(base.playerId) || summarizeConsistencyGames([], chart.thresholds, 0, lowerBetter);
  // Match Rosters' mean weekly positional rank on non-FPTS charts. DataHub's
  // default PPR line continues to use the page's season CSV PPG.
  const seasonPpg = state.playerSeasonStats?.[base.playerId]?.ppg;
  const averageValue = key === "fpts" && summary.gamesPlayed > 0 && Number.isFinite(seasonPpg) ? seasonPpg : summary.averageValue;
  const averageRank = key === "fpts" ? rankSummary("averageValue", lowerBetter, false)
    : Number.isFinite(summary.averageValue) ? chart.chartSeries.reduce((sum, entry) => sum + entry.rank, 0) / chart.chartSeries.length : null;
  return {
    ...base, ...chart, ...summary,
    statKey: key,
    series: chart.chartSeries,
    chartSeries: chart.chartSeries.filter(({ week }) => visibleWeeks.has(week)),
    weeksChartedLabel: pluralizeDataHubWeeks(chart.chartSeries.filter(({ week }) => visibleWeeks.has(week)).length),
    skippedLabels,
    consistencyRank: rankSummary("consistencyPct"),
    ceilingRank: rankSummary("ceilingValue", lowerBetter),
    averageValue,
    averageRank,
    // Individual production points can sit on the zero baseline. The AVG
    // reference uses the rank scale for every available average.
    averagePlotValue: key === "fpts" ? clampDataHubConsistencyPoints(averageValue) : getConsistencyRankPlotValue(averageValue, averageRank, chart.rankMax),
  };
}

function getDataHubConsistencyAxisWeeks() {
  const weeks = Object.keys(state.playerWeeklyStats || {})
    .map(Number)
    .filter(Number.isFinite)
    .sort((left, right) => left - right);
  if (state.currentModalSeason !== "2026") return weeks;
  // DataHub Consistency keeps the opening weeks as results arrive. The last
  // recorded week sets the right edge because the feed includes future slots.
  const recordedWeeks = weeks.filter((week) => Object.values(state.playerWeeklyStats?.[week] || {}).some((stats) => stats.__hasRecordedStats));
  const latestWeek = recordedWeeks.at(-1);
  return weeks.filter((week) => week <= latestWeek);
}

function clampDataHubConsistencyPoints(value) {
  if (!Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, Math.min(DATAHUB_MAX_CONSISTENCY_POINTS, value));
}

function pluralizeDataHubWeeks(count) {
  if (!count) return "No weeks charted";
  return count === 1 ? "1 week charted" : `${count} weeks charted`;
}

function buildDataHubConsistencyPanelData(player) {
  if (!player?.id) return null;
  const axisWeeks = getDataHubConsistencyAxisWeeks();
  if (!axisWeeks.length) return null;
  const position = String(player.pos || state.sleeperPlayers?.[player.id]?.position || "FLEX").trim().toUpperCase();
  // Use DataHub's active weekly snapshot for every shown matchup, including
  // confirmed BYEs and missed games. Participation stays in the stat series.
  const weeklyStats = getDataHubCombinedWeeklyStats();
  const opponentsByWeek = {};
  axisWeeks.forEach((week) => {
    const matchup = weeklyStats[week]?.[player.id]?.opponent || "";
    const team = dataHubTeamKey(matchup.trim().replace(/^(?:@|vs\.?)\s*/i, ""));
    if (team === "BYE" || Object.hasOwn(dataHubTeamNames, team)) opponentsByWeek[week] = team;
  });
  // The base owns only player/axis context. The selected metric supplies both
  // chart and HUD values, avoiding a stale FPTS snapshot after stat switches.
  return {
    playerId: player.id,
    position,
    axisWeeks,
    opponentsByWeek,
    weekRangeLabel: axisWeeks[0] === axisWeeks.at(-1) ? `Week ${axisWeeks[0]}` : `Weeks ${axisWeeks[0]}–${axisWeeks.at(-1)}`,
    ceilingRankMax: DATAHUB_RADAR_STATS_CONFIG[position]?.maxRank || 32,
  };
}

function shouldSkipDataHubConsistencyWeek(statsForWeek, projectionDisplay = statsForWeek?.proj) {
  if (!statsForWeek) {
    return false;
  }
  const rawFantasyPoints = statsForWeek.fpts_override ?? statsForWeek.fpt_ppr ?? statsForWeek.fpts;
  const numericFantasyPoints = Number(rawFantasyPoints);
  if (Number.isFinite(numericFantasyPoints) && numericFantasyPoints > 0.5) {
    return false;
  }
  // Consistency passes its SNP-aware display; Compare retains its own rules.
  const rawProj = projectionDisplay;
  if (rawProj === undefined || rawProj === null) {
    return false;
  }
  if (typeof rawProj === "number" && Number.isFinite(rawProj)) {
    return false;
  }
  const trimmedProj = String(rawProj).trim();
  if (!trimmedProj) {
    return false;
  }
  const numericProjection = Number(trimmedProj);
  if (Number.isFinite(numericProjection)) {
    return false;
  }
  return DATAHUB_CONSISTENCY_PROJECTION_SKIP_CODES.has(trimmedProj.toUpperCase()) || true;
}

function formatDataHubProjReason(rawProj) {
  if (rawProj === undefined || rawProj === null) {
    return "";
  }
  const text = String(rawProj).trim();
  return text ? text.toUpperCase() : "";
}

function formatDataHubHudPercentage(value, decimals = 1) {
  if (!Number.isFinite(value)) {
    return "N/A";
  }
  return `${Number(value).toFixed(decimals)}%`;
}

function formatDataHubConsistencyMetricAverage(data, value) {
  if (!Number.isFinite(value)) return "N/A";
  if (!data?.rankMode) return value.toFixed(1);
  // DataHub Consistency production summaries cap decimals below; other stats
  // retain Season/Weekly totals' units and precision. Format the calculated
  // average directly without reading season totals or recalculating it here.
  const key = data.statKey;
  // The chart already has the top-three/last-five mean for these ratios.
  // Format that value directly because the Season formatter expects totals.
  if (["ypc", "mtf_per_att", "yco_per_att"].includes(key)) return value.toFixed(2);
  // Production totals become fractional after averaging: cap their display at
  // one decimal, preserving integers/zero without unnecessary trailing .0.
  if (isConsistencyProductionStat(key)) {
    const formatted = String(Number(value.toFixed(1)));
    return key === "epa" && value > 0 ? `+${formatted}` : formatted;
  }
  const formatted = getDataHubGameLogsSeasonDisplayValue({
    key,
    seasonTotals: { [key]: value },
    aggregatedTotals: {},
    snapPctValues: [],
    statValueCounts: {},
    gameLogsWithData: [],
    player: { pos: data.position },
    playerRanks: {},
  });
  // Season/Weekly totals apply this final RB per-game precision after their
  // shared formatter. Mirror that display-only adjustment for HUD averages.
  if (state.currentModalSeason === "2026" && data.position === "RB" && key !== "imp_per_g"
    && /(?:\/G|YPG)$/.test(DATAHUB_STAT_LABELS[key])) return value.toFixed(1);
  return formatted;
}

function renderDataHubConsistencyAverage(pointsLayer, data) {
  if (!Number.isFinite(data.averageValue) || !Number.isFinite(data.averagePlotValue)) return;
  // The reference lives inside the same plot layer, so resizing and the padded
  // scoring/rank scale keep the dotted line aligned with the weekly points.
  const average = document.createElement("div");
  average.className = "weekly-average";
  average.style.top = `${yFromDataHubConsistencyPoints(data.averagePlotValue)}%`;
  const label = document.createElement("span");
  label.className = "weekly-average__label";
  label.textContent = data.rankMode ? `AVG: ${data.position}${Math.round(data.averageRank)}`
    : `AVG: ${formatDataHubConsistencyMetricAverage(data, data.averageValue)}`;
  average.title = data.rankMode ? "Average weekly positional rank across recorded games (label rounded to the nearest whole rank)" : "Season points per game";
  average.appendChild(label);
  pointsLayer.appendChild(average);
  // Keep the horizontal anchor stable and center the label directly on the
  // dotted line. Move only the label to the nearest clear row above/below if
  // it would cover a weekly point, its chip, or a missed-game designation.
  const plot = pointsLayer.getBoundingClientRect();
  const bounds = label.getBoundingClientRect();
  const reference = average.getBoundingClientRect();
  const lineY = reference.top + reference.height / 2;
  const obstacles = [...pointsLayer.querySelectorAll(".weekly-point, .weekly-point-label, .weekly-skip-label")]
    .map((node) => node.getBoundingClientRect());
  const centerY = getConsistencyAverageLabelCenter(lineY, bounds, plot, obstacles);
  // Absolute child coordinates start inside the line's one-pixel border.
  label.style.top = `${centerY - reference.top - average.clientTop}px`;
  average.dataset.labelPlacement = Math.abs(centerY - lineY) < 1 ? "on-line" : centerY < lineY ? "above" : "below";
}

function getDataHubRankAccentColor(rank) {
  if (!Number.isFinite(rank)) return "#f8faff";
  if (rank <= 12) return "#7cf5ff";
  if (rank <= 24) return "#56c4ff";
  return "#d3a5ff";
}

function applyDataHubRankStyling({ rank, metricValueEl, metricSubEl, circleValueEl }) {
  const color = getDataHubRankAccentColor(rank);
  if (metricValueEl) metricValueEl.style.color = color;
  if (circleValueEl) circleValueEl.style.color = color;
  if (metricSubEl) {
    const valueNode = metricSubEl.querySelector(".metric-sub-value");
    if (valueNode) {
      valueNode.textContent = Number.isFinite(rank) ? `${rank}` : "NA";
      valueNode.style.color = color;
    }
  }
}

function updateDataHubConsistencyHud(data) {
  if (!consistencyContainer) {
    return;
  }
  consistencyContainer.querySelector("[data-week-range]")?.replaceChildren(document.createTextNode(data?.weekRangeLabel || "Weeks —"));
  consistencyContainer.querySelector("[data-weeks-charted]")?.replaceChildren(document.createTextNode(data?.weeksChartedLabel || "No weeks charted"));
  const consistencyRankEl = consistencyContainer.querySelector("[data-consistency-rank]");
  if (consistencyRankEl) {
    consistencyRankEl.textContent = Number.isFinite(data?.consistencyRank) ? `#${data.consistencyRank}` : "NA";
  }
  const ceilingValueEl = consistencyContainer.querySelector("[data-ceiling-value]");
  if (ceilingValueEl) {
    ceilingValueEl.textContent = formatDataHubConsistencyMetricAverage(data, data?.ceilingValue);
  }
  const consistencyCircleValue = consistencyContainer.querySelector("[data-consistency-circle-value]");
  if (consistencyCircleValue) {
    consistencyCircleValue.textContent = formatDataHubHudPercentage(data?.consistencyPct);
  }
  const ceilingCircleValue = consistencyContainer.querySelector("[data-ceiling-circle-rank]");
  if (ceilingCircleValue) {
    ceilingCircleValue.innerHTML = Number.isFinite(data?.ceilingRank)
      ? `${Math.round(data.ceilingRank)}<span class="ceiling-rank-suffix">${getDataHubOrdinalSuffix(Math.round(data.ceilingRank))}</span>`
      : "NA";
  }
  applyDataHubRankStyling({
    rank: data?.consistencyRank,
    metricValueEl: consistencyRankEl,
    metricSubEl: null,
  });
  applyDataHubRankStyling({
    rank: data?.ceilingRank,
    metricValueEl: ceilingValueEl,
    metricSubEl: null,
  });
  const cstyCountEl = consistencyContainer.querySelector("[data-insight-cstycount]");
  if (cstyCountEl) {
    const made = Number.isFinite(data?.solidHighCount) ? data.solidHighCount : null;
    const total = Number.isFinite(data?.totalWeeks) ? data.totalWeeks : null;
    if (made !== null && total !== null && total > 0) {
      const color = getDataHubRankAccentColor(data?.consistencyRank);
      cstyCountEl.innerHTML = `<span class="csty-made" style="color:${color}">${made}</span><span class="hud-insight-suffix">/${total}</span>`;
    } else {
      cstyCountEl.textContent = "—";
    }
  }
  const bigGameEl = consistencyContainer.querySelector("[data-insight-best]");
  if (bigGameEl) {
    const highCount = Number.isFinite(data?.highWeekCount) ? data.highWeekCount : null;
    const gamesPlayed = Number.isFinite(data?.gamesPlayed)
      ? data.gamesPlayed
      : (Number.isFinite(data?.totalWeeks) ? data.totalWeeks : null);
    if (highCount !== null && gamesPlayed !== null && gamesPlayed > 0) {
      const percentage = (highCount / gamesPlayed) * 100;
      const color = percentage > 40
        ? DATAHUB_CONSISTENCY_HUD_CONDITIONAL_COLORS.high
        : (percentage < 23 ? DATAHUB_CONSISTENCY_HUD_CONDITIONAL_COLORS.low : DATAHUB_CONSISTENCY_HUD_CONDITIONAL_COLORS.solid);
      bigGameEl.style.color = "";
      bigGameEl.innerHTML = `<span style="color:${color}">${percentage.toFixed(1)}</span><span class="hud-insight-suffix">%</span>`;
    } else {
      bigGameEl.textContent = "—";
      bigGameEl.style.color = "";
    }
  }
  const lastFiveEl = consistencyContainer.querySelector("[data-insight-last5]");
  if (lastFiveEl) {
    if (Number.isFinite(data?.lastFiveAvg)) {
      const bucket = getDataHubConsistencyBucket(data.rankMode ? data.lastFivePlotValue : data.lastFiveAvg, data.thresholds || getDataHubConsistencyThresholds(data?.position));
      const color = bucket?.name === "high"
        ? DATAHUB_CONSISTENCY_HUD_CONDITIONAL_COLORS.high
        : (bucket?.name === "solid" ? DATAHUB_CONSISTENCY_HUD_CONDITIONAL_COLORS.solid : DATAHUB_CONSISTENCY_HUD_CONDITIONAL_COLORS.low);
      lastFiveEl.style.color = "";
      lastFiveEl.innerHTML = `<span style="color:${color}">${formatDataHubConsistencyMetricAverage(data, data.lastFiveAvg)}</span><span class="hud-insight-suffix"> ${data.rankMode ? DATAHUB_STAT_LABELS[data.statKey] : "fpts"}</span>`;
    } else {
      lastFiveEl.textContent = "—";
      lastFiveEl.style.color = "";
    }
  }
}

function showDataHubConsistencyEmptyState(chartBox, message) {
  if (!chartBox) {
    return;
  }
  let emptyEl = chartBox.querySelector(".consistency-empty-state");
  if (!emptyEl) {
    emptyEl = document.createElement("div");
    emptyEl.className = "consistency-empty-state";
    chartBox.appendChild(emptyEl);
  }
  emptyEl.textContent = message;
  emptyEl.classList.remove("hidden");
}

function hideDataHubConsistencyEmptyState(chartBox) {
  const emptyEl = chartBox?.querySelector(".consistency-empty-state");
  if (emptyEl) {
    emptyEl.classList.add("hidden");
  }
}

function renderDataHubConsistencyChart() {
  // The HUD, average reference and plot now share one selected-metric snapshot.
  const data = buildDataHubConsistencyMetricData(state.currentConsistencyData, state.currentConsistencyStat);
  const chartBox = document.querySelector("#weekly-chart-box");
  const pointsLayer = document.querySelector("#weekly-chart-points");
  const xAxisEl = document.querySelector("#weekly-chart-x-axis");
  if (!chartBox || !pointsLayer || !xAxisEl) {
    return;
  }
  updateDataHubConsistencyHud(data);
  pointsLayer.dataset.rankMode = String(Boolean(data?.rankMode));
  if (data?.rankMode) {
    pointsLayer.style.setProperty("--rank-high-edge", `${yFromDataHubConsistencyPoints(data.thresholds.high)}%`);
    pointsLayer.style.setProperty("--rank-solid-edge", `${yFromDataHubConsistencyPoints(data.thresholds.solid)}%`);
  }
  chartBox.setAttribute("role", "img");
  const description = data?.rankMode
    ? `${DATAHUB_STAT_LABELS[data.statKey]} weekly ${data.position} positional ranks. Green 1–12; blue 13–${data.rankZones.blueEnd}; purple ${data.rankZones.purpleStart}+. Point labels emphasize positional ranks with statistic values as secondary captions.`
    : "Weekly PPR fantasy points with position-specific scoring zones.";
  chartBox.setAttribute("aria-label", description + (Number.isFinite(data?.averageValue)
    ? data.rankMode ? ` Average weekly positional rank: ${data.position}${Math.round(data.averageRank)}.`
      : ` Average per played game: ${formatDataHubConsistencyMetricAverage(data, data.averageValue)}.` : ""));
  requestAnimationFrame(() => {
    if (state.currentGameLogsView !== "consistency" || gameLogsModal?.classList.contains("hidden")
      || gameLogsModal?.classList.contains("is-team-view") || document.querySelector("#gamelogs-tab-pane")?.classList.contains("hidden")) return;
    // Use layout dimensions so the modal's opening scale animation does not
    // affect the positions shared by the curve, chips and axis.
    const plotStyle = getComputedStyle(pointsLayer);
    const plot = {
      left: parseFloat(plotStyle.left),
      width: parseFloat(plotStyle.width),
      height: parseFloat(plotStyle.height),
    };
    if (!data) {
      const axisWeeks = getDataHubConsistencyAxisWeeks();
      const weekXs = getDataHubConsistencyWeekXs(plot.width, axisWeeks.length);
      renderDataHubConsistencyXAxis(xAxisEl, { axisWeeks }, plot, weekXs);
      renderDataHubConsistencyZoneSummary(null);
      pointsLayer.querySelectorAll(".weekly-point, .weekly-skip-label, .weekly-average").forEach((node) => node.remove());
      if (dataHubCurveSvg) {
        dataHubCurveSvg.remove();
        dataHubCurveSvg = null;
      }
      showDataHubConsistencyEmptyState(chartBox, "Consistency data unavailable.");
      hydrateDataHubConsistencyProgressCircles(data);
      return;
    }
    renderDataHubConsistencyZoneSummary(data);
    const weekXs = renderDataHubConsistencyPoints(pointsLayer, data, plot);
    renderDataHubConsistencyXAxis(xAxisEl, data, plot, weekXs);
    hydrateDataHubConsistencyProgressCircles(data);
    const hasVisibleStatus = data.axisWeeks.some((week) => data.skippedLabels?.[week]);
    if (!data.chartSeries.length && !hasVisibleStatus) {
      showDataHubConsistencyEmptyState(chartBox, data.rankMode ? `No ${DATAHUB_STAT_LABELS[data.statKey]} recorded for these weeks.` : "No fantasy points recorded yet.");
    } else {
      hideDataHubConsistencyEmptyState(chartBox);
    }
  });
}

function getDataHubConsistencyThresholds(position) {
  return DATAHUB_CONSISTENCY_THRESHOLD_MAP[String(position || "").trim().toUpperCase()]
    || DATAHUB_CONSISTENCY_THRESHOLD_MAP.DEFAULT;
}

function renderDataHubConsistencyZoneSummary(data) {
  const container = document.querySelector("#weekly-zone-summary");
  if (!container) {
    return;
  }
  const lowEl = container.querySelector("[data-zone-low]");
  const solidEl = container.querySelector("[data-zone-solid]");
  const highEl = container.querySelector("[data-zone-high]");
  const lowThresholdEl = container.querySelector("[data-threshold-low]");
  const solidThresholdEl = container.querySelector("[data-threshold-solid]");
  const highThresholdEl = container.querySelector("[data-threshold-high]");
  const resetCounts = () => {
    if (lowEl) lowEl.textContent = "0";
    if (solidEl) solidEl.textContent = "0";
    if (highEl) highEl.textContent = "0";
  };
  const resetThresholds = () => {
    if (lowThresholdEl) lowThresholdEl.textContent = "";
    if (solidThresholdEl) solidThresholdEl.textContent = "";
    if (highThresholdEl) highThresholdEl.textContent = "";
  };
  if (!data || (!data.series?.length && !data.rankMode)) {
    resetCounts();
    resetThresholds();
    return;
  }
  const thresholds = data.thresholds || getDataHubConsistencyThresholds(data.position);
  const solidRounded = Math.round(thresholds.solid);
  const highRounded = Math.round(thresholds.high);
  if (lowThresholdEl) lowThresholdEl.textContent = data.rankMode ? `(${data.rankZones.purpleStart}+):` : `(<${solidRounded}):`;
  if (solidThresholdEl) solidThresholdEl.textContent = data.rankMode ? `(13–${data.rankZones.blueEnd}):` : `(${solidRounded}-${highRounded}):`;
  if (highThresholdEl) highThresholdEl.textContent = data.rankMode ? "(1–12):" : `(≥${highRounded}):`;
  let low = 0;
  let solid = 0;
  let high = 0;
  (data.chartSeries || data.series).forEach((entry) => {
    const points = entry?.pts;
    if (!Number.isFinite(points)) {
      return;
    }
    if (points >= thresholds.high) {
      high += 1;
    } else if (points >= thresholds.solid) {
      solid += 1;
    } else {
      low += 1;
    }
  });
  if (lowEl) lowEl.textContent = String(low);
  if (solidEl) solidEl.textContent = String(solid);
  if (highEl) highEl.textContent = String(high);
}

function renderDataHubConsistencyXAxis(xAxisEl, data, plot, weekXs) {
  xAxisEl.innerHTML = "";
  // Keep the compact mobile week prefix and number together above the logo.
  const isMobile = typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(max-width: 540px)").matches;
  const weeks = data.axisWeeks;
  const playedWeeks = new Set(data.chartSeries?.map((entry) => entry.week));
  // Translate the shared plot positions into the axis's own coordinate space.
  // Its side insets differ from the SVG, especially on narrow phones.
  const axisOffset = plot.left - parseFloat(getComputedStyle(xAxisEl).left);
  const slotWidth = weeks.length > 1 ? weekXs[1] - weekXs[0] : plot.width;
  xAxisEl.style.setProperty("--axis-week-width", `${slotWidth}px`);
  if (weeks.length > 1 && plot.width > 0) {
    xAxisEl.dataset.padding = (weekXs[0] / plot.width) * 100;
  } else {
    delete xAxisEl.dataset.padding;
  }
  weeks.forEach((week, slotIndex) => {
    const label = document.createElement("span");
    const weekText = document.createElement("span");
    weekText.className = "axis-week-text";
    if (isMobile) {
      const prefix = document.createElement("span");
      prefix.className = "axis-week-prefix";
      prefix.textContent = "wk";
      const number = document.createElement("span");
      number.className = "axis-week-number";
      number.textContent = `${week}`;
      weekText.append(prefix, number);
    } else {
      weekText.textContent = `WK${week}`;
    }
    label.append(weekText);
    const opponent = data?.opponentsByWeek?.[week];
    if (opponent === "BYE") {
      const bye = document.createElement("span");
      bye.className = "axis-week-bye";
      bye.textContent = "BYE";
      label.append(bye);
    } else if (opponent) {
      const logo = document.createElement("img");
      logo.className = "axis-week-opponent-logo";
      logo.dataset.opponent = opponent;
      logo.src = getDataHubTeamLogoSrc(opponent);
      logo.alt = opponent;
      label.append(logo);
    }
    if (playedWeeks.size && !playedWeeks.has(week)) {
      weekText.classList.add("axis-week-missed");
    }
    label.style.left = `${axisOffset + weekXs[slotIndex]}px`;
    xAxisEl.appendChild(label);
  });
}

function ensureDataHubCurveInfrastructure(pointsLayer) {
  if (!dataHubCurveSvg) {
    dataHubCurveSvg = document.createElementNS(DATAHUB_SVG_NS, "svg");
    dataHubCurveSvg.setAttribute("class", "weekly-curve-layer");
    dataHubCurveSvg.style.position = "absolute";
    dataHubCurveSvg.style.inset = "0";
    dataHubCurveSvg.style.pointerEvents = "none";
  }
  if (!pointsLayer.contains(dataHubCurveSvg)) {
    pointsLayer.prepend(dataHubCurveSvg);
  }
  let defs = dataHubCurveSvg.querySelector("defs");
  if (!defs) {
    defs = document.createElementNS(DATAHUB_SVG_NS, "defs");
    dataHubCurveSvg.appendChild(defs);
  }
  let areaPath = dataHubCurveSvg.querySelector(".weekly-area-path");
  if (!areaPath) {
    areaPath = document.createElementNS(DATAHUB_SVG_NS, "path");
    areaPath.setAttribute("class", "weekly-area-path");
    dataHubCurveSvg.appendChild(areaPath);
  }
  let lineGroup = dataHubCurveSvg.querySelector(".weekly-line-group");
  if (!lineGroup) {
    lineGroup = document.createElementNS(DATAHUB_SVG_NS, "g");
    lineGroup.setAttribute("class", "weekly-line-group");
    dataHubCurveSvg.appendChild(lineGroup);
  }
  if (areaPath.nextSibling !== lineGroup) {
    dataHubCurveSvg.insertBefore(areaPath, lineGroup);
  }
  return { svg: dataHubCurveSvg, defs, areaPath, lineGroup };
}

function clampDataHubGradientOffset(value) {
  return Math.min(1, Math.max(0, value));
}

function updateDataHubConsistencyAreaGradient(defs, height, thresholds) {
  let gradient = defs.querySelector(`#${DATAHUB_CONSISTENCY_AREA_GRADIENT_ID}`);
  if (!gradient) {
    gradient = document.createElementNS(DATAHUB_SVG_NS, "linearGradient");
    gradient.id = DATAHUB_CONSISTENCY_AREA_GRADIENT_ID;
    defs.appendChild(gradient);
  }
  gradient.setAttribute("gradientUnits", "userSpaceOnUse");
  gradient.setAttribute("x1", "0");
  gradient.setAttribute("y1", `${height}`);
  gradient.setAttribute("x2", "0");
  gradient.setAttribute("y2", "0");
  const solidOffset = clampDataHubGradientOffset((thresholds?.solid || 0) / DATAHUB_MAX_CONSISTENCY_POINTS);
  const highOffset = clampDataHubGradientOffset((thresholds?.high || 0) / DATAHUB_MAX_CONSISTENCY_POINTS);
  const stops = [
    { offset: 0, color: DATAHUB_CONSISTENCY_GRADIENT_COLORS.low },
    { offset: solidOffset, color: DATAHUB_CONSISTENCY_GRADIENT_COLORS.solid },
    { offset: highOffset, color: DATAHUB_CONSISTENCY_GRADIENT_COLORS.high },
    { offset: 1, color: DATAHUB_CONSISTENCY_GRADIENT_COLORS.high },
  ];
  while (gradient.firstChild) {
    gradient.removeChild(gradient.firstChild);
  }
  stops.forEach((stopDef) => {
    const stop = document.createElementNS(DATAHUB_SVG_NS, "stop");
    stop.setAttribute("offset", clampDataHubGradientOffset(stopDef.offset).toFixed(3));
    stop.setAttribute("stop-color", stopDef.color);
    gradient.appendChild(stop);
  });
}

function ensureDataHubConsistencyLineFilter(defs) {
  let filter = defs.querySelector(`#${DATAHUB_CONSISTENCY_LINE_FILTER_ID}`);
  if (filter) {
    return;
  }
  filter = document.createElementNS(DATAHUB_SVG_NS, "filter");
  filter.id = DATAHUB_CONSISTENCY_LINE_FILTER_ID;
  // DataHub Consistency: equal adjacent ranks produce a horizontal path with
  // a zero-height bounding box. Use the SVG viewport for the glow region so
  // those valid flat connections remain visible instead of being filtered out.
  filter.setAttribute("filterUnits", "userSpaceOnUse");
  filter.setAttribute("x", "-10%");
  filter.setAttribute("y", "-10%");
  filter.setAttribute("width", "120%");
  filter.setAttribute("height", "120%");
  const shadow = document.createElementNS(DATAHUB_SVG_NS, "feDropShadow");
  shadow.setAttribute("dx", "0");
  shadow.setAttribute("dy", "1");
  shadow.setAttribute("stdDeviation", "0.5");
  shadow.setAttribute("flood-color", "#d2e6fa");
  shadow.setAttribute("flood-opacity", "0.06");
  filter.appendChild(shadow);
  defs.appendChild(filter);
}

function ensureDataHubConsistencyAreaFilter(defs) {
  let filter = defs.querySelector(`#${DATAHUB_CONSISTENCY_AREA_FILTER_ID}`);
  if (filter) {
    return;
  }
  filter = document.createElementNS(DATAHUB_SVG_NS, "filter");
  filter.id = DATAHUB_CONSISTENCY_AREA_FILTER_ID;
  filter.setAttribute("x", "-40%");
  filter.setAttribute("y", "-60%");
  filter.setAttribute("width", "200%");
  filter.setAttribute("height", "240%");
  const shadow = document.createElementNS(DATAHUB_SVG_NS, "feDropShadow");
  shadow.setAttribute("dx", "0");
  shadow.setAttribute("dy", "10");
  shadow.setAttribute("stdDeviation", "30");
  shadow.setAttribute("flood-color", "#38bdf8");
  shadow.setAttribute("flood-opacity", "0.22");
  filter.appendChild(shadow);
  defs.appendChild(filter);
}

function getDataHubSegmentThresholds(thresholds) {
  if (!thresholds) {
    return [];
  }
  return Array.from(new Set([thresholds.solid, thresholds.high].filter(Number.isFinite))).sort((left, right) => left - right);
}

function createDataHubCubicSegment(p0, p1, value0, value1) {
  const deltaX = (p1.x - p0.x) * 0.35;
  return {
    p0,
    c1: { x: p0.x + deltaX, y: p0.y },
    c2: { x: p1.x - deltaX, y: p1.y },
    p1,
    v0: value0,
    v1: value1,
  };
}

function lerpDataHubPoint(left, right, t) {
  return {
    x: left.x + ((right.x - left.x) * t),
    y: left.y + ((right.y - left.y) * t),
  };
}

function splitDataHubCubicSegment(segment, t) {
  const { p0, c1, c2, p1, v0, v1 } = segment;
  const p01 = lerpDataHubPoint(p0, c1, t);
  const p12 = lerpDataHubPoint(c1, c2, t);
  const p23 = lerpDataHubPoint(c2, p1, t);
  const p012 = lerpDataHubPoint(p01, p12, t);
  const p123 = lerpDataHubPoint(p12, p23, t);
  const p0123 = lerpDataHubPoint(p012, p123, t);
  const splitValue = v0 + ((v1 - v0) * t);
  return [
    {
      p0,
      c1: p01,
      c2: p012,
      p1: p0123,
      v0,
      v1: splitValue,
    },
    {
      p0: p0123,
      c1: p123,
      c2: p23,
      p1,
      v0: splitValue,
      v1,
    },
  ];
}

function splitDataHubSegmentByThresholds(segment, thresholds) {
  if (!thresholds.length) {
    return [segment];
  }
  const delta = segment.v1 - segment.v0;
  if (delta === 0) {
    return [segment];
  }
  const breakpoints = thresholds
    .map((threshold) => {
      const minValue = Math.min(segment.v0, segment.v1);
      const maxValue = Math.max(segment.v0, segment.v1);
      if (threshold <= minValue || threshold >= maxValue) {
        return null;
      }
      const t = (threshold - segment.v0) / delta;
      return t > 0 && t < 1 ? t : null;
    })
    .filter((value) => value !== null)
    .sort((left, right) => left - right);
  if (!breakpoints.length) {
    return [segment];
  }
  const segments = [];
  let remaining = segment;
  let previousT = 0;
  breakpoints.forEach((originalT) => {
    const adjustedT = (originalT - previousT) / (1 - previousT);
    const [leftSegment, rightSegment] = splitDataHubCubicSegment(remaining, adjustedT);
    segments.push(leftSegment);
    remaining = rightSegment;
    previousT = originalT;
  });
  segments.push(remaining);
  return segments;
}

function dataHubCubicSegmentToPath(segment) {
  const { p0, c1, c2, p1 } = segment;
  return `M ${p0.x} ${p0.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p1.x} ${p1.y}`;
}

function buildDataHubCurvePath(points) {
  if (points.length < 2) {
    return "";
  }
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    const deltaX = (end.x - start.x) * 0.35;
    path += ` C ${start.x + deltaX} ${start.y}, ${end.x - deltaX} ${end.y}, ${end.x} ${end.y}`;
  }
  return path;
}

function buildDataHubAreaPath(points, height) {
  if (points.length < 2) {
    return "";
  }
  const curvePath = buildDataHubCurvePath(points);
  const lastPoint = points[points.length - 1];
  const firstPoint = points[0];
  return `${curvePath} L ${lastPoint.x} ${height} L ${firstPoint.x} ${height} Z`;
}

function extendDataHubCurvePoints(points, startX, endX) {
  const first = points[0];
  const last = points.at(-1);
  return [
    ...(first.x > startX ? [{ ...first, x: startX }] : []),
    ...points,
    ...(last.x < endX ? [{ ...last, x: endX }] : []),
  ];
}

function drawDataHubSegmentedCurve(pointsLayer, points, plot, weekXs, thresholds) {
  const { width, height } = plot;
  if (!points.length || !width || !height) return;
  const { svg, defs, areaPath, lineGroup } = ensureDataHubCurveInfrastructure(pointsLayer);
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("width", width);
  svg.setAttribute("height", height);
  updateDataHubConsistencyAreaGradient(defs, height, thresholds);
  ensureDataHubConsistencyLineFilter(defs);
  ensureDataHubConsistencyAreaFilter(defs);
  // Keep the shaded area full-width. Limit the stroke to the visible week
  // range, carrying the nearest value through any missed edge weeks as before.
  const areaPoints = extendDataHubCurvePoints(points, 0, width);
  areaPath.setAttribute("d", buildDataHubAreaPath(areaPoints, height));
  areaPath.setAttribute("fill", `url(#${DATAHUB_CONSISTENCY_AREA_GRADIENT_ID})`);
  areaPath.setAttribute("fill-opacity", "0.92");
  areaPath.setAttribute("filter", `url(#${DATAHUB_CONSISTENCY_AREA_FILTER_ID})`);
  lineGroup.innerHTML = "";
  const linePoints = extendDataHubCurvePoints(points, weekXs[0], weekXs.at(-1));
  const thresholdValues = getDataHubSegmentThresholds(thresholds);
  for (let index = 0; index < linePoints.length - 1; index += 1) {
    const baseSegment = createDataHubCubicSegment(
      linePoints[index],
      linePoints[index + 1],
      linePoints[index].value,
      linePoints[index + 1].value,
    );

    const splitSegments = splitDataHubSegmentByThresholds(baseSegment, thresholdValues);
    splitSegments.forEach((segment) => {
      const path = document.createElementNS(DATAHUB_SVG_NS, "path");
      path.setAttribute("d", dataHubCubicSegmentToPath(segment));
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", getDataHubConsistencyBucket((segment.v0 + segment.v1) / 2, thresholds).color);
      path.setAttribute("stroke-width", "2");
      path.setAttribute("stroke-linecap", "round");
      path.setAttribute("stroke-linejoin", "round");
      path.setAttribute("filter", `url(#${DATAHUB_CONSISTENCY_LINE_FILTER_ID})`);
      lineGroup.appendChild(path);
    });
  }
}

function getDataHubConsistencyWeekXs(width, weekCount, edgeChips = []) {
  if (weekCount <= 1) return weekCount ? [width / 2] : [];
  // Reduce the side inset by 3px where possible. Reserve 2px of clearance
  // for wider stat or status chips and keep them centered on their ticks.
  const preferredInset = Math.max(width * DATAHUB_CONSISTENCY_EDGE_PADDING_PCT / 100, 16) - 3;
  const chipInset = Math.max(0, ...edgeChips.map(chip => chip.offsetWidth / 2 + 2));
  const inset = Math.min(Math.max(preferredInset, chipInset), width / 2);
  const span = width - inset * 2;
  return Array.from({ length: weekCount }, (_, index) => inset + span * (index / (weekCount - 1)));
}

function yFromDataHubConsistencyPoints(points) {
  const clamped = Math.max(0, Math.min(points, DATAHUB_MAX_CONSISTENCY_POINTS));
  const rawPct = (1 - (clamped / DATAHUB_MAX_CONSISTENCY_POINTS)) * 100;
  const paddedRange = 100 - (DATAHUB_CONSISTENCY_VERTICAL_PADDING_PCT * 2);
  return DATAHUB_CONSISTENCY_VERTICAL_PADDING_PCT + ((rawPct / 100) * paddedRange);
}

function renderDataHubConsistencyPoints(pointsLayer, data, plot) {
  pointsLayer.querySelectorAll(".weekly-point, .weekly-skip-label, .weekly-average").forEach((node) => node.remove());
  if (dataHubCurveSvg) {
    dataHubCurveSvg.remove();
    dataHubCurveSvg = null;
  }
  const { chartSeries, axisWeeks } = data;
  const markers = new Map();
  chartSeries.forEach((entry) => {
    const pctY = yFromDataHubConsistencyPoints(entry.pts);
    const bucket = getDataHubConsistencyBucket(entry.pts, data.thresholds);
    const pointEl = document.createElement("div");
    pointEl.className = "weekly-point";
    pointEl.dataset.zone = bucket.name;
    pointEl.style.setProperty("--point-color", bucket.color);
    pointEl.style.top = `${pctY}%`;
    const rawValue = Number.isFinite(entry.originalPts) ? entry.originalPts : entry.pts;
    const position = data.position;
    const formattedValue = data.rankMode
      ? formatDataHubGameLogCellValue(data.statKey, rawValue, state.currentModalSeason === "2026" && position === "QB", state.currentModalSeason === "2026" && position === "RB", state.currentModalSeason === "2026" && ["WR", "TE"].includes(position))
      : rawValue.toFixed(1);
    pointEl.title = `WK${entry.week}: ${formattedValue}${data.rankMode ? ` ${DATAHUB_STAT_LABELS[data.statKey]} · ${position}${entry.rank}` : " PPR FPTS"}${entry.opponent ? ` vs ${entry.opponent}` : ""}`;
    if (entry.baselineProduction) pointEl.title += " · No positive production; plotted at the baseline";
    const label = document.createElement("div");
    label.className = `weekly-point-label weekly-point-label--${bucket.name}`;
    // Ranked chips put the metric in the small upper caption and the
    // rank in the large, conditionally colored lower line. Reuse the existing
    // responsive typography roles; default FPTS keeps its week/value chip.
    if (!data.rankMode) {
      const suffix = document.createElement("span");
      suffix.className = "weekly-point-label__suffix";
      suffix.textContent = `wk${entry.week}`;
      label.appendChild(suffix);
    }
    const valueSpan = document.createElement("span");
    valueSpan.className = data.rankMode ? "weekly-point-label__suffix weekly-point-label__metric" : "weekly-point-label__value";
    const valueNumber = document.createElement("span");
    if (!data.rankMode) valueNumber.style.color = bucket.color;
    valueNumber.textContent = formattedValue;
    valueSpan.appendChild(valueNumber);
    if (!data.rankMode && Number.isFinite(rawValue) && rawValue > DATAHUB_MAX_CONSISTENCY_POINTS) {
      label.classList.add("weekly-point-label--capped");
    }
    label.appendChild(valueSpan);
    if (data.rankMode) {
      const rankLabel = document.createElement("span");
      rankLabel.className = "weekly-point-label__value weekly-point-label__rank";
      rankLabel.style.color = bucket.color;
      const positionLabel = document.createElement("span");
      positionLabel.className = "weekly-point-label__position";
      positionLabel.textContent = position;
      rankLabel.append(positionLabel, document.createTextNode(String(entry.rank)));
      label.appendChild(rankLabel);
    }
    pointEl.appendChild(label);
    pointsLayer.appendChild(pointEl);
    markers.set(entry.week, { element: pointEl, chip: label, value: entry.pts, pctY });
  });
  const skipped = data.skippedLabels || {};
  axisWeeks.forEach((week) => {
    if (!skipped[week] || markers.has(week)) {
      return;
    }
    const previous = [...chartSeries].reverse().find((entry) => entry.week < week);
    const next = chartSeries.find((entry) => entry.week > week);
    let interpolatedPoints = null;
    if (previous && next && next.week !== previous.week) {
      const t = (week - previous.week) / (next.week - previous.week);
      interpolatedPoints = previous.pts + ((next.pts - previous.pts) * t);
    } else if (previous) {
      interpolatedPoints = previous.pts;
    } else if (next) {
      interpolatedPoints = next.pts;
    }
    const marker = document.createElement("div");
    marker.className = "weekly-skip-label";
    marker.textContent = skipped[week];
    marker.title = `WK${week}: ${skipped[week]}`;
    // With no neighboring game, center the status without inventing a score.
    marker.style.top = Number.isFinite(interpolatedPoints) ? `${yFromDataHubConsistencyPoints(interpolatedPoints)}%` : "50%";
    pointsLayer.appendChild(marker);
    markers.set(week, { element: marker, chip: marker });
  });
  const edgeChips = [markers.get(axisWeeks[0])?.chip, markers.get(axisWeeks.at(-1))?.chip].filter(Boolean);
  const weekXs = getDataHubConsistencyWeekXs(plot.width, axisWeeks.length, edgeChips);
  const curvePoints = [];
  axisWeeks.forEach((week, index) => {
    const marker = markers.get(week);
    if (!marker) return;
    const x = weekXs[index];
    marker.element.style.left = `${x}px`;
    if (Number.isFinite(marker.value)) {
      curvePoints.push({ x, y: (marker.pctY / 100) * plot.height, value: marker.value });
    }
  });
  drawDataHubSegmentedCurve(pointsLayer, curvePoints, plot, weekXs, data.thresholds);
  renderDataHubConsistencyAverage(pointsLayer, data);
  return weekXs;
}

function styleDataHubConsistencyDial(circle, progress, hasValue) {
  if (!circle) return;
  circle.style.setProperty("--progress", String(progress));
  circle.dataset.hasProgress = String(hasValue && progress > 0);
  circle.dataset.dialTone = getConsistencyDialTone(hasValue ? progress : null);
}

function hydrateDataHubConsistencyProgressCircles(data) {
  // The rate uses its actual percentage; ceiling keeps its positional-rank
  // normalization so rank 1 receives the strongest (green) palette. The same
  // progress drives the arc, inner echo and endpoint without changing data.
  const consistencyCircle = consistencyContainer?.querySelector(".progress-circle--consistency");
  const pctValue = data && Number.isFinite(data.consistencyPct)
    ? Math.max(0, Math.min(100, data.consistencyPct)) / 100
    : 0;
  if (consistencyCircle) {
    styleDataHubConsistencyDial(consistencyCircle, pctValue, Number.isFinite(data?.consistencyPct));
    consistencyCircle.setAttribute("aria-label", `Season consistency rate: ${formatDataHubHudPercentage(data?.consistencyPct)}`);
  }
  const ceilingCircle = consistencyContainer?.querySelector(".progress-circle--ceiling");
  if (ceilingCircle) {
    const rankMax = Math.max(2, data?.ceilingRankMax || 24);
    const rank = Number.isFinite(data?.ceilingRank) ? data.ceilingRank : rankMax;
    const normalized = Math.max(0, Math.min(1, (rankMax - rank) / (rankMax - 1)));
    styleDataHubConsistencyDial(ceilingCircle, normalized, Number.isFinite(data?.ceilingRank));
    ceilingCircle.setAttribute("aria-label", Number.isFinite(data?.ceilingRank)
      ? `Ceiling positional rank: ${Math.round(data.ceilingRank)} of ${rankMax}`
      : "Ceiling positional rank: no data");
  }
}

function getDataHubConsistencyBucket(points, thresholds) {
  if (!Number.isFinite(points)) return { ...DATAHUB_CONSISTENCY_BUCKET_STYLES.low, name: "low" };
  if (points >= thresholds.high) return { ...DATAHUB_CONSISTENCY_BUCKET_STYLES.high, name: "high" };
  if (points >= thresholds.solid) return { ...DATAHUB_CONSISTENCY_BUCKET_STYLES.solid, name: "solid" };
  return { ...DATAHUB_CONSISTENCY_BUCKET_STYLES.low, name: "low" };
}

// DataHub ownership league filtering:
// targets the page-local Game Logs Ownership tab so DataHub matches the
// dynasty-only league behavior from Rosters without depending on app.js.
function getDataHubSleeperLeagueType(league) {
  const parsedType = Number.parseInt(league?.settings?.type, 10);
  return Number.isFinite(parsedType) ? parsedType : null;
}

function isDataHubDynastyLeague(league) {
  return getDataHubSleeperLeagueType(league) === DATAHUB_SLEEPER_DYNASTY_LEAGUE_TYPE;
}

function filterDataHubDynastyLeagues(leagues) {
  return Array.isArray(leagues) ? leagues.filter(isDataHubDynastyLeague) : [];
}

async function loadDataHubOwnershipContextForUser() {
  const cacheKey = String(state.userId || "").trim();
  if (!cacheKey) {
    return null;
  }
  if (hasDataHubOwnershipContextLoaded(cacheKey)) {
    return state.ownershipContext;
  }
  if (dataHubOwnershipContextLoadPromise && dataHubOwnershipContextLoadKey === cacheKey) {
    return dataHubOwnershipContextLoadPromise;
  }
  dataHubOwnershipContextLoadKey = cacheKey;
  dataHubOwnershipContextLoadPromise = (async () => {
    const currentYear = new Date().getFullYear();
    const leagues = await fetchDataHubJson(`${DATAHUB_SLEEper_API_BASE}/user/${cacheKey}/leagues/nfl/${currentYear}`);
    const dynastyLeagues = filterDataHubDynastyLeagues(leagues);
    const sortedDynastyLeagues = [...dynastyLeagues].sort((left, right) => {
      const leftName = String(left?.name || "");
      const rightName = String(right?.name || "");
      return leftName.localeCompare(rightName);
    });

    // DataHub ownership color reset:
    // rebuild the league palette assignment from the same filtered/sorted league
    // set each time user context changes so abbreviations stay deterministic.
    dataHubAssignedLeagueColors.clear();
    dataHubNextLeagueColorIndex = 0;

    const leaguePayloads = await Promise.allSettled(
      sortedDynastyLeagues.map(async (league) => {
        const [rosters, users] = await Promise.all([
          fetchDataHubJson(`${DATAHUB_SLEEper_API_BASE}/league/${league.league_id}/rosters`),
          fetchDataHubJson(`${DATAHUB_SLEEper_API_BASE}/league/${league.league_id}/users`),
        ]);
        return { league, rosters, users };
      }),
    );
    const hydratedLeagues = [];
    const failures = [];
    leaguePayloads.forEach((result, index) => {
      if (result.status === "fulfilled") {
        hydratedLeagues.push(result.value);
      } else {
        const fallbackName = sortedDynastyLeagues[index]?.name || `League ${index + 1}`;
        failures.push(fallbackName || `League ${index + 1}`);
      }
    });
    state.ownershipContext = {
      cacheKey,
      leagues: hydratedLeagues,
      failures,
      requestedLeagueCount: sortedDynastyLeagues.length,
      emptyMessage: sortedDynastyLeagues.length
        ? ""
        : "No dynasty leagues found for this user right now.",
    };
    return state.ownershipContext;
  })()
    .finally(() => {
      dataHubOwnershipContextLoadPromise = null;
      dataHubOwnershipContextLoadKey = "";
    });
  return dataHubOwnershipContextLoadPromise;
}

function hasDataHubOwnershipContextLoaded(cacheKey = String(state.userId || "").trim()) {
  return Boolean(
    cacheKey
    && state.ownershipContext?.cacheKey === cacheKey
    && Array.isArray(state.ownershipContext?.leagues),
  );
}

function isDataHubOwnershipPaneVisible() {
  const ownershipPane = document.querySelector("#gamelogs-ownership-pane");
  return Boolean(
    gameLogsModal
    && !gameLogsModal.classList.contains("hidden")
    && ownershipPane
    && !ownershipPane.classList.contains("hidden"),
  );
}

// DataHub inline ownership prompt:
// this replaces the old tooltip-only guard when no Sleeper username is stored,
// keeping the recovery flow inside the local ownership pane.
function renderDataHubOwnershipUsernamePrompt({ bodyEl, usernameValue = "" } = {}) {
  if (!bodyEl) {
    return;
  }

  const ownershipOnly = isDataHubOwnershipOnlyModal();
  const promptCopy = ownershipOnly
    ? "Data Hub will use it to load your dynasty league exposure for this player."
    : "Data Hub will use it to load your dynasty league exposure for this player, or you can jump right back to the regular game logs view.";
  const backToGameLogsButton = ownershipOnly
    ? ""
    : `
          <button type="button" class="ownership-username-prompt__button ownership-username-prompt__button--secondary" data-datahub-ownership-back>
            Back to Game Logs
          </button>`;

  bodyEl.innerHTML = `
    <section class="ownership-username-prompt" aria-labelledby="datahubOwnershipPromptTitle">
      <div class="ownership-username-prompt__badge">
        <svg class="ownership-username-prompt__badge-icon" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="10"></circle>
          <path d="m15 9-6 6"></path>
          <path d="M9 9h.01"></path>
          <path d="M15 15h.01"></path>
        </svg>
        <span>Ownership Access</span>
      </div>
      <h4 class="ownership-username-prompt__title" id="datahubOwnershipPromptTitle">Please enter a Sleeper username to view ownership data.</h4>
      <p class="ownership-username-prompt__copy">${promptCopy}</p>
      <form class="ownership-username-prompt__form" data-datahub-ownership-form novalidate>
        <label class="ownership-username-prompt__label" for="datahubOwnershipUsernameInput">Sleeper Username</label>
        <div class="ownership-username-prompt__field">
          <svg class="ownership-username-prompt__field-icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="8" r="4"></circle>
            <path d="M4 20a8 8 0 0 1 16 0"></path>
          </svg>
          <input
            id="datahubOwnershipUsernameInput"
            class="ownership-username-prompt__input"
            data-datahub-ownership-input
            type="text"
            inputmode="text"
            autocomplete="username"
            autocapitalize="none"
            spellcheck="false"
            placeholder="Enter your Sleeper username"
            value="${dataHubEscapeHtml(usernameValue)}"
          />
        </div>
        <p class="ownership-username-prompt__status" data-datahub-ownership-status aria-live="polite" hidden></p>
        <div class="ownership-username-prompt__actions">
          <button type="submit" class="ownership-username-prompt__button ownership-username-prompt__button--primary" data-datahub-ownership-submit>
            Load Ownership
          </button>
          ${backToGameLogsButton}
        </div>
      </form>
    </section>
  `;
}

function setDataHubOwnershipPromptPending(form, isPending) {
  if (!(form instanceof HTMLFormElement)) {
    return;
  }

  form.classList.toggle("is-loading", isPending);
  form.querySelectorAll("input, button").forEach((control) => {
    control.disabled = Boolean(isPending);
  });
}

function setDataHubOwnershipPromptStatus(form, message = "", tone = "") {
  if (!(form instanceof HTMLFormElement)) {
    return;
  }

  const statusEl = form.querySelector("[data-datahub-ownership-status]");
  if (!(statusEl instanceof HTMLElement)) {
    return;
  }

  statusEl.textContent = message;
  if (tone) {
    statusEl.dataset.tone = tone;
  } else {
    delete statusEl.dataset.tone;
  }
  statusEl.hidden = !message;
}

function clearDataHubOwnershipPromptStatus(form) {
  setDataHubOwnershipPromptStatus(form, "", "");
}

async function handleDataHubOwnershipUsernameSubmit(form) {
  if (!(form instanceof HTMLFormElement)) {
    return;
  }

  const usernameInput = form.querySelector("[data-datahub-ownership-input]");
  if (!(usernameInput instanceof HTMLInputElement)) {
    return;
  }

  const username = String(usernameInput.value || "").trim();
  if (!username) {
    setDataHubOwnershipPromptStatus(form, "Enter a Sleeper username before loading ownership data.", "error");
    usernameInput.focus();
    return;
  }

  setDataHubOwnershipPromptPending(form, true);
  setDataHubOwnershipPromptStatus(form, "Looking up your Sleeper leagues…", "loading");

  let userId = "";
  let resolvedUsername = username;
  try {
    const user = await fetchDataHubJson(`${DATAHUB_SLEEper_API_BASE}/user/${encodeURIComponent(username)}`);
    userId = String(user?.user_id || "").trim();
    if (user?.user_id) {
      resolvedUsername = user.display_name || user.username || username;
    }
    if (!userId) {
      throw new Error("missing-user-id");
    }
  } catch (error) {
    const isMissingUser = String(error?.message || "").includes("404") || error?.message === "missing-user-id";
    setDataHubOwnershipPromptPending(form, false);
    setDataHubOwnershipPromptStatus(
      form,
      isMissingUser
        ? "We couldn’t find that Sleeper username. Please try again."
        : "We couldn’t verify that Sleeper username right now. Please try again.",
      "error",
    );
    usernameInput.focus();
    usernameInput.select();
    return;
  }

  // DataHub ownership username hydration:
  // store the confirmed Sleeper identity locally, then hydrate the ownership
  // pane using the same page-local loading path as any previously known user.
  state.username = resolvedUsername;
  state.userId = userId;
  state.ownershipContext = null;
  dataHubOwnershipContextLoadPromise = null;
  dataHubOwnershipContextLoadKey = "";
  try {
    localStorage.setItem("sleeper_username", username);
  } catch (error) {}

  const playerId = String(state.currentGameLogsPlayer?.id || "").trim();
  if (!playerId) {
    setDataHubOwnershipPromptPending(form, false);
    setDataHubOwnershipPromptStatus(form, "Open a player card before loading ownership data.", "error");
    return;
  }

  renderDataHubOwnershipPane(playerId);
  try {
    await loadDataHubOwnershipContextForUser();
    if (isDataHubOwnershipPaneVisible() && state.currentGameLogsPlayer?.id === playerId) {
      renderDataHubOwnershipPane(playerId);
    }
  } catch (error) {
    const bodyEl = document.querySelector("#glOwnershipBody");
    if (isDataHubOwnershipPaneVisible() && state.currentGameLogsPlayer?.id === playerId && bodyEl) {
      bodyEl.innerHTML = '<div class="ownership-modal-empty">Unable to load ownership data right now.</div>';
    }
  }
}

// DataHub Ownership exposure tiers:
// targets the inline Ownership tab inside the DataHub Game Logs modal.
// It mirrors the Rosters/Ownership count-based tier classes locally so DataHub
// can render exposure colors without importing app.js or page-shared CSS.
const DATAHUB_OWNERSHIP_EXPOSURE_CF_COUNT_TIERS = [
  { minCount: 20, className: "ownership-exposure--tier-20" },
  { minCount: 19, className: "ownership-exposure--tier-19" },
  { minCount: 18, className: "ownership-exposure--tier-18" },
  { minCount: 17, className: "ownership-exposure--tier-17" },
  { minCount: 16, className: "ownership-exposure--tier-16" },
  { minCount: 15, className: "ownership-exposure--tier-15" },
  { minCount: 14, className: "ownership-exposure--tier-14" },
  { minCount: 13, className: "ownership-exposure--tier-13" },
  { minCount: 12, className: "ownership-exposure--tier-12" },
  { minCount: 11, className: "ownership-exposure--tier-11" },
  { minCount: 10, className: "ownership-exposure--tier-10" },
  { minCount: 9, className: "ownership-exposure--tier-9" },
  { minCount: 8, className: "ownership-exposure--tier-8" },
  { minCount: 7, className: "ownership-exposure--tier-7" },
  { minCount: 6, className: "ownership-exposure--tier-6" },
  { minCount: 5, className: "ownership-exposure--tier-5" },
  { minCount: 4, className: "ownership-exposure--tier-4" },
  { minCount: 3, className: "ownership-exposure--tier-3" },
  { minCount: 2, className: "ownership-exposure--tier-2" },
  { minCount: 1, className: "ownership-exposure--tier-1" },
];

function getDataHubOwnershipExposureTierClassByCount(count) {
  const safeCount = Number.isFinite(count)
    ? Math.max(0, Math.round(count))
    : 0;
  const tierConfig = DATAHUB_OWNERSHIP_EXPOSURE_CF_COUNT_TIERS.find((tier) => safeCount >= tier.minCount);
  return tierConfig?.className || "ownership-exposure--tier-1";
}

function getDataHubOwnershipKtcSummaryChipMarkup(summary, extraClassName = "") {
  const extraClass = extraClassName ? ` ${extraClassName}` : "";
  return `
    <div class="gamelogs-summary-chip ownership-summary-chip${extraClass}">
      <h4><span class="chip-header-value" style="color:${getDataHubKtcColor(summary.ktc)}">${Number.isFinite(summary.ktc) ? Math.round(summary.ktc) : "—"}</span><span class="chip-unit"> KTC</span></h4>
      <div class="chip-values">
        <span class="pos-rank-container"><span class="chip-pos-rank-label pos-color-${dataHubEscapeHtml(summary.pos)}">${dataHubEscapeHtml(summary.pos)}·</span><span style="color:${getDataHubConditionalColorByRank(summary.ktcPosRank, summary.pos)}">${summary.ktcPosRank || "—"}</span></span>
        <span class="chip-separator">•</span>
        <span style="color:${getDataHubRankColor(summary.ktcOverallRank)}">${Number.isFinite(summary.ktcOverallRank) ? `#${summary.ktcOverallRank}` : "—"}</span>
      </div>
    </div>
  `;
}

function renderDataHubOwnershipPane(playerId) {
  const nameEl = document.querySelector("#glOwnershipPlayerName");
  const leftEl = document.querySelector("#glOwnershipLeft");
  const vitalsEl = document.querySelector("#glOwnershipPlayerVitals");
  const chipsEl = document.querySelector("#glOwnershipSummaryChips");
  const bodyEl = document.querySelector("#glOwnershipBody");
  const summary = getDataHubOwnershipSummary(playerId);
  const isRookieOwnership = isDataHubOwnershipOnlyModal();
  if (!summary) {
    if (bodyEl) {
      bodyEl.innerHTML = '<div class="ownership-modal-empty">Player data unavailable.</div>';
    }
    return;
  }
  if (nameEl) nameEl.textContent = summary.fullName;
  if (leftEl) {
    leftEl.innerHTML = `
      <div class="player-tag modal-pos-tag ${dataHubEscapeHtml(summary.pos)}">${dataHubEscapeHtml(summary.pos)}</div>
      ${getDataHubTeamLogoMarkup(summary.team)}
    `;
  }
  if (vitalsEl) {
    vitalsEl.innerHTML = "";
    vitalsEl.appendChild(createDataHubPlayerVitalsElement(getDataHubPlayerVitals(playerId, summary), { variant: "modal", pos: summary.pos }));
  }
  if (chipsEl) {
    // Rookie Ownership summary placement:
    // remove the header summary row's contents only for direct rookie opens;
    // veterans retain their existing FPTS, PPG, and KTC header structure.
    chipsEl.innerHTML = isRookieOwnership ? "" : `
      <div class="gamelogs-summary-chip ownership-summary-chip">
        <h4><span class="chip-header-value" style="color:${getDataHubConditionalColorByRank(summary.posRank, summary.pos)}">${Number.isFinite(summary.fpts) ? summary.fpts.toFixed(1) : "—"}</span><span class="chip-unit"> FPTS</span></h4>
        <div class="chip-values">
          <span class="pos-rank-container"><span class="chip-pos-rank-label pos-color-${dataHubEscapeHtml(summary.pos)}">${dataHubEscapeHtml(summary.pos)}·</span><span style="color:${getDataHubConditionalColorByRank(summary.posRank, summary.pos)}">${summary.posRank || "—"}</span></span>
          <span class="chip-separator">•</span>
          <span style="color:${getDataHubRankColor(summary.overallRank)}">${Number.isFinite(summary.overallRank) ? `#${summary.overallRank}` : "—"}</span>
        </div>
      </div>
      <div class="gamelogs-summary-chip ownership-summary-chip">
        <h4><span class="chip-header-value" style="color:${getDataHubConditionalColorByRank(summary.ppgPosRank, summary.pos)}">${Number.isFinite(summary.ppg) ? summary.ppg.toFixed(1) : "—"}</span><span class="chip-unit"> PPG</span></h4>
        <div class="chip-values">
          <span class="pos-rank-container"><span class="chip-pos-rank-label pos-color-${dataHubEscapeHtml(summary.pos)}">${dataHubEscapeHtml(summary.pos)}·</span><span style="color:${getDataHubConditionalColorByRank(summary.ppgPosRank, summary.pos)}">${summary.ppgPosRank || "—"}</span></span>
          <span class="chip-separator">•</span>
          <span style="color:${getDataHubRankColor(summary.ppgOverallRank)}">${Number.isFinite(summary.ppgOverallRank) ? `#${summary.ppgOverallRank}` : "—"}</span>
        </div>
      </div>
      ${getDataHubOwnershipKtcSummaryChipMarkup(summary)}
    `;
    // DataHub Ownership modal header:
    // targets the inline Ownership tab's vitals capsule and matches the regular
    // Game Logs header by sizing vitals to the rendered summary-chip row width.
    const ownershipVitalsElement = vitalsEl?.querySelector(".player-vitals--modal");
    const ownershipSummaryChipsWidth = chipsEl.offsetWidth;
    if (!isRookieOwnership && ownershipVitalsElement && ownershipSummaryChipsWidth > 0) {
      ownershipVitalsElement.style.width = `${ownershipSummaryChipsWidth}px`;
    }
  }
  if (bodyEl) {
    if (!state.userId) {
      const promptUsername = String(
        document.querySelector("[data-datahub-ownership-input]")?.value
        || state.username
        || readStoredUsername()
        || "",
      ).trim();
      renderDataHubOwnershipUsernamePrompt({
        bodyEl,
        usernameValue: promptUsername,
      });
      return;
    }

    if (!hasDataHubOwnershipContextLoaded()) {
      bodyEl.innerHTML = '<div class="ownership-modal-empty">Ownership data is loading…</div>';
      return;
    }
    const rows = findDataHubOwnershipLeagueOwnerRows(playerId);
    const failures = Array.isArray(state.ownershipContext?.failures) ? state.ownershipContext.failures : [];
    const requestedLeagueCount = Number.isFinite(state.ownershipContext?.requestedLeagueCount)
      ? state.ownershipContext.requestedLeagueCount
      : 0;
    const emptyMessage = typeof state.ownershipContext?.emptyMessage === "string"
      ? state.ownershipContext.emptyMessage.trim()
      : "";

    if (!rows.length) {
      const fallbackMessage = requestedLeagueCount > 0
        ? "Unable to load dynasty league ownership data right now."
        : "No dynasty leagues found for this user right now.";
      bodyEl.innerHTML = `
        <div class="ownership-modal-empty">${dataHubEscapeHtml(emptyMessage || fallbackMessage)}</div>
        ${failures.length ? `<p class="ownership-modal-warning">Some leagues could not be loaded: ${failures.map((item) => dataHubEscapeHtml(item)).join(", ")}</p>` : ""}
      `;
      return;
    }

    // DataHub Game Logs Ownership exposure summary:
    // counts leagues where the current user owns this player and calculates the
    // percent with the same all-leagues denominator used by the Rosters modal.
    const ownedCount = rows.filter((row) => row.isUser).length;
    const ownershipPct = rows.length > 0 ? Math.round((ownedCount / rows.length) * 100) : 0;
    const exposureClass = ownedCount === 0
      ? "ownership-exposure--tier-0"
      : getDataHubOwnershipExposureTierClassByCount(ownedCount);
    const exposureCardMarkup = `
      <div class="gl-ownership-exposure-card">
        <span class="gl-exposure-label">Exposure</span>
        <div class="gl-exposure-values ownership-list-exposure ${exposureClass}">
          <span class="ownership-exposure-count">${ownedCount}</span>
          <span class="ownership-exposure-sep" aria-hidden="true">⏐</span>
          <span class="ownership-exposure-pct">${ownershipPct}%</span>
        </div>
        <span class="gl-exposure-context">owned in ${ownedCount} of ${rows.length} leagues</span>
      </div>
    `;
    // Rookie Ownership overview row:
    // move the sole remaining KTC summary chip beside Exposure in the scroll
    // body. Veteran Ownership keeps the original standalone Exposure card.
    const ownershipOverviewMarkup = isRookieOwnership
      ? `
        <div class="datahub-rookie-ownership-overview">
          ${exposureCardMarkup}
          ${getDataHubOwnershipKtcSummaryChipMarkup(summary, "datahub-rookie-ownership-ktc-chip")}
        </div>
      `
      : exposureCardMarkup;
    bodyEl.innerHTML = `
      ${ownershipOverviewMarkup}
      <div class="ownership-modal-section-title">
        League Ownership
        <span class="ownership-modal-section-subtitle">${rows.length} league${rows.length === 1 ? "" : "s"}</span>
      </div>
      <div class="ownership-modal-league-list">
        ${rows.map((row) => {
          const ownerText = row.missing ? "Unrostered" : (row.isUser && !row.ownerDisplay.startsWith("Roster ") ? row.ownerDisplay : (row.isUser ? (state.username || "You") : row.ownerDisplay));
          const ownerClass = row.missing ? "owner-none" : (row.isUser ? "owner-you" : "owner-other");
          return `
            <article class="ownership-league-row ${ownerClass}">
              <div class="ownership-league-meta">
                <span class="ownership-league-abbr" style="color:${getDataHubLeagueColor(row.leagueAbbr)}">${dataHubEscapeHtml(row.leagueAbbr)}</span>
                <span class="ownership-league-name">${dataHubEscapeHtml(row.leagueName)}</span>
              </div>
              <div class="ownership-league-owner">${dataHubEscapeHtml(ownerText)}</div>
            </article>
          `;
        }).join("")}
      </div>
      ${failures.length ? `<p class="ownership-modal-warning">Some leagues could not be loaded: ${failures.map((item) => dataHubEscapeHtml(item)).join(", ")}</p>` : ""}
    `;
  }
}

function getDataHubOwnershipSummary(playerId) {
  const player = state.sleeperPlayers?.[playerId];
  const seasonStats = state.playerSeasonStats?.[playerId] || {};
  const rowMeta = state.statsRowsByPlayerId?.[playerId]?.__meta || null;
  const activeModalPlayer = state.currentGameLogsPlayer?.id === playerId
    ? state.currentGameLogsPlayer
    : null;
  if (!player && !rowMeta && !activeModalPlayer) {
    return null;
  }
  const currentLookup = getActiveKtcLookup()?.[playerId] || null;
  const fallbackLookup = state.primaryTab === "SFLX"
    ? state.ktcLookups["1-QB"]?.[playerId]
    : state.ktcLookups.SFLX?.[playerId];
  const valueData = currentLookup || fallbackLookup || {};
  const rankCache = state.modalRankCache?.[playerId] || {};
  const firstName = String(player?.first_name || "").trim();
  const lastName = String(player?.last_name || "").trim();
  return {
    // Rookie Ownership fallback:
    // direct rookie opens can render from their row metadata before the shared
    // Sleeper player directory finishes hydrating; veteran summary precedence
    // remains unchanged because player/season data still wins when present.
    fullName: `${firstName} ${lastName}`.trim() || rowMeta?.fullName || rowMeta?.name || activeModalPlayer?.fullName || activeModalPlayer?.name || playerId,
    pos: String(player?.position || rowMeta?.pos || activeModalPlayer?.pos || "").trim().toUpperCase() || "—",
    team: String(player?.team || rowMeta?.team || activeModalPlayer?.team || "FA").trim().toUpperCase() || "FA",
    fpts: Number.isFinite(seasonStats.fpts_ppr) ? seasonStats.fpts_ppr : rowMeta?.fpts,
    ppg: Number.isFinite(seasonStats.ppg) ? seasonStats.ppg : rowMeta?.ppg,
    posRank: rankCache.posRank || null,
    overallRank: rankCache.overallRank || null,
    ppgPosRank: rankCache.ppgPosRank || null,
    ppgOverallRank: rankCache.ppgOverallRank || null,
    ktc: Number.isFinite(valueData?.ktc) ? valueData.ktc : (rowMeta?.ktc ?? activeModalPlayer?.ktc),
    ktcPosRank: parseDataHubPosRankNumber(valueData?.posRank || rowMeta?.posRankText || activeModalPlayer?.posRank),
    ktcOverallRank: Number.isFinite(valueData?.overallRank)
      ? valueData.overallRank
      : (rowMeta?.overallKtcRank ?? activeModalPlayer?.overallRank),
  };
}

function findDataHubOwnershipLeagueOwnerRows(playerId) {
  return (state.ownershipContext?.leagues || []).map(({ league, rosters, users }) => {
    const usersById = new Map((users || []).map((user) => [user.user_id, user]));
    const roster = (rosters || []).find((entry) => (entry.players || []).includes(playerId));
    if (!roster) {
      return {
        leagueName: league?.name || "League",
        leagueAbbr: getDataHubLeagueAbbr(league?.name || "League"),
        ownerDisplay: "Free Agent / Not rostered",
        missing: true,
      };
    }
    const isUserOwner = roster.owner_id === state.userId || (Array.isArray(roster.co_owners) && roster.co_owners.includes(state.userId));
    const realOwnerId = isUserOwner ? state.userId : roster.owner_id;
    const owner = usersById.get(realOwnerId) || null;
    const ownerDisplay = owner?.display_name || owner?.username || (isUserOwner ? (state.username || "You") : `Roster ${roster.roster_id}`);

    return {
      leagueName: league?.name || "League",
      leagueAbbr: getDataHubLeagueAbbr(league?.name || "League"),
      ownerDisplay,
      isUser: isUserOwner,
      missing: false,
    };
  });
}

function getDataHubPlayerVitals(playerId, fallbackPlayer) {
  const fallback = { age: "—", height: "—", weight: "—", exp: "—", ry: "—" };
  const player = state.sleeperPlayers?.[playerId] || fallbackPlayer || null;
  if (!player) return fallback;

  const collect = (...values) => values
    .map((value) => (typeof value === "string" ? value.trim() : value))
    .filter((value) => value !== undefined && value !== null && value !== "");

  const parseAge = () => {
    const valueData = getActiveKtcLookup()?.[playerId];
    const ageFromSheet = valueData?.age;
    if (typeof ageFromSheet === "number") {
      return ageFromSheet.toFixed(1);
    }
    const candidates = collect(
      player.age,
      player.metadata?.age,
      player.metadata?.player_age,
    );
    for (const candidate of candidates) {
      const numeric = Number.parseInt(candidate, 10);
      if (Number.isFinite(numeric) && numeric > 0) {
        return Number(numeric).toFixed(1);
      }
    }
    if (player.birthdate) {
      const birth = new Date(player.birthdate);
      if (!Number.isNaN(birth.getTime())) {
        const today = new Date();
        let age = today.getFullYear() - birth.getFullYear();
        const hasHadBirthdayThisYear =
          today.getMonth() > birth.getMonth()
          || (today.getMonth() === birth.getMonth() && today.getDate() >= birth.getDate());
        if (!hasHadBirthdayThisYear) age -= 1;
        if (Number.isFinite(age) && age > 0 && age < 80) {
          return Number(age).toFixed(1);
        }
      }
    }
    return null;
  };

  const formatHeightFromParts = (feet, inches) => {
    const f = Number.parseInt(feet, 10);
    const i = Number.parseInt(inches, 10);
    if (!Number.isFinite(f) && !Number.isFinite(i)) return null;
    const safeFeet = Number.isFinite(f) ? f : Math.floor(i / 12);
    const safeInches = Number.isFinite(i) ? i % 12 : 0;
    if (!Number.isFinite(safeFeet) || safeFeet <= 0) return null;
    const boundedInches = Math.max(0, Math.min(11, safeInches));
    return `${safeFeet}'${boundedInches}"`;
  };

  const parseHeightString = (value) => {
    if (value === undefined || value === null) return null;
    const str = String(value).trim();
    if (!str) return null;
    const digits = str.match(/\d+/g);
    if (!digits || digits.length === 0) return null;
    if (digits.length >= 2) {
      return formatHeightFromParts(digits[0], digits[1]);
    }
    const only = Number.parseInt(digits[0], 10);
    if (!Number.isFinite(only) || only <= 0) return null;
    const raw = digits[0];
    if (raw.length >= 3) {
      const feetPart = raw.slice(0, raw.length - 2);
      const inchPart = raw.slice(-2);
      const formattedFromRaw = formatHeightFromParts(feetPart, inchPart);
      if (formattedFromRaw) return formattedFromRaw;
    }
    if (only > 12) {
      const feet = Math.floor(only / 12);
      const inches = only % 12;
      return `${feet}'${inches}"`;
    }
    return `${only}'0"`;
  };

  const parseHeight = () => {
    const pairCandidates = [
      [player.height_feet, player.height_inches],
      [player.metadata?.height_feet, player.metadata?.height_inches],
      [player.height_ft, player.height_in],
      [player.metadata?.height_ft, player.metadata?.height_in],
    ];
    for (const [feet, inches] of pairCandidates) {
      const formatted = formatHeightFromParts(feet, inches);
      if (formatted) return formatted;
    }
    const heightCandidates = collect(
      player.height,
      player.metadata?.height,
      player.metadata?.player_height,
      player.height_inches,
      player.height_in,
      player.metadata?.height_inches,
      player.metadata?.height_in,
    );
    for (const candidate of heightCandidates) {
      const formatted = parseHeightString(candidate);
      if (formatted) return formatted;
    }
    return null;
  };

  const parseWeight = () => {
    const weightCandidates = collect(
      player.weight,
      player.metadata?.weight,
      player.metadata?.player_weight,
      player.weight_lbs,
      player.metadata?.weight_lbs,
    );
    for (const candidate of weightCandidates) {
      const numeric = Number.parseInt(candidate, 10);
      if (Number.isFinite(numeric) && numeric > 0) {
        return `${numeric} lbs`;
      }
    }
    return null;
  };

  const parseYearsExperience = () => {
    const exp = player.years_exp;
    if (exp === null || exp === undefined || exp === "") return "—";
    return String(exp);
  };

  const parseRookieYear = () => {
    const rookieYear = player.rookie_year;
    if (rookieYear && rookieYear !== "0") {
      return String(rookieYear);
    }
    const exp = player.years_exp;
    if (exp !== null && exp !== undefined && exp !== "") {
      return String(2025 - Number(exp));
    }
    return "—";
  };

  return {
    age: parseAge() ?? "—",
    height: parseHeight() ?? "—",
    weight: parseWeight() ?? "—",
    exp: parseYearsExperience(),
    ry: parseRookieYear(),
  };
}

function createDataHubPlayerVitalsElement(vitals, { variant = "modal", pos = "" } = {}) {
  const container = document.createElement("div");
  container.className = `player-vitals player-vitals--${variant}`;
  [
    { label: "AGE", value: vitals.age },
    { label: "HEIGHT", value: vitals.height },
    { label: "WEIGHT", value: vitals.weight },
    { label: "EXP", value: vitals.exp },
    { label: "RY", value: vitals.ry },
  ].forEach(({ label, value }) => {
    const item = document.createElement("div");
    item.className = "player-vitals__item";
    const labelEl = document.createElement("span");
    labelEl.className = "player-vitals__label";
    labelEl.textContent = label;
    const valueEl = document.createElement("span");
    valueEl.className = "player-vitals__value";
    valueEl.textContent = value;
    if (["AGE", "HEIGHT", "WEIGHT"].includes(label)) {
      valueEl.style.color = getDataHubVitalsColor(label, pos, value) || "";
    }
    item.append(labelEl, valueEl);
    container.appendChild(item);
  });
  return container;
}

function getDataHubVitalsColor(label, pos, rawValue) {
  const position = String(pos || "").trim().toUpperCase();
  if (!rawValue || rawValue === "—") return null;
  if (label === "AGE") {
    const age = Number.parseFloat(rawValue);
    if (!Number.isFinite(age)) return null;
    if (position === "RB") return age <= 24 ? "#96f2ceb9" : (age < 28 ? "#84b8fbff" : "#f7a3ebdf");
    if (position === "WR" || position === "TE") return age < 26 ? "#96f2ceb9" : (age < 30 ? "#84b8fbff" : "#f7a3ebdf");
    if (position === "QB") return age < 29 ? "#96f2ceb9" : (age < 36 ? "#84b8fbff" : "#f7a3ebdf");
  }
  if (label === "HEIGHT") {
    const inchesMatch = String(rawValue).match(/(\d+)'(\d+)/);
    if (!inchesMatch) return null;
    const totalInches = (Number(inchesMatch[1]) * 12) + Number(inchesMatch[2]);
    return totalInches >= 72 ? "#96f2ceb9" : "#84b8fbff";
  }
  if (label === "WEIGHT") {
    const weight = Number.parseInt(rawValue, 10);
    if (!Number.isFinite(weight)) return null;
    return weight >= 210 ? "#96f2ceb9" : "#84b8fbff";
  }
  return null;
}

function getDataHubConditionalColorByRank(rank, position) {
  if (!Number.isFinite(Number(rank)) || Number(rank) <= 0) {
    return "inherit";
  }
  const normalizedRank = Number(rank);
  const pos = String(position || "").trim().toUpperCase();
  const thresholds = pos === "WR"
    ? [
      { v: 12, c: "#51cba5" },
      { v: 24, c: "#34aabf" },
      { v: 36, c: "#4798fc" },
      { v: 48, c: "#957cff" },
      { v: 60, c: "#ff6fe1" },
      { v: 72, c: "#ff2eb9" },
    ]
    : [
      { v: 8, c: "#51cba5" },
      { v: 16, c: "#34aabf" },
      { v: 24, c: "#4798fc" },
      { v: 32, c: "#957cff" },
      { v: 44, c: "#ff6fe1" },
      { v: 60, c: "#ff2eb2" },
    ];
  const match = thresholds.find((entry) => normalizedRank <= entry.v);
  return match ? match.c : "#767693";
}

function getDataHubRankColor(rank) {
  const numericRank = Number(rank);
  if (!Number.isFinite(numericRank)) return "var(--color-text-primary, #e7ecff)";
  const match = DATAHUB_RANK_COLOR_THRESHOLDS.find((entry) => numericRank <= entry.v);
  if (match) return match.c;
  if (numericRank >= 300) return "#656565";
  return "#ff0080";
}

function getDataHubKtcColor(value) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue) || numericValue <= 0) return "#e0e6ed";
  const scales = [
    { v: 9000, c: "#72edd0b3" },
    { v: 8000, c: "#58d5ceb3" },
    { v: 7000, c: "#5bdae8b3" },
    { v: 6000, c: "#6eb4ebb3" },
    { v: 5500, c: "#62a5f9b3" },
    { v: 5000, c: "#848bffb3" },
    { v: 4500, c: "#7b63ffb3" },
    { v: 4000, c: "#964effb3" },
    { v: 3500, c: "#c449f9b3" },
    { v: 3000, c: "#ee42ffb3" },
    { v: 2500, c: "#d13eb8b3" },
    { v: 2000, c: "#d032aab3" },
    { v: 0, c: "#f94ea4b3" },
  ];
  return scales.find((entry) => numericValue >= entry.v)?.c || scales[scales.length - 1].c;
}

function getDataHubConditionalHudColor(value, lowThreshold, highThreshold) {
  if (!Number.isFinite(value)) return "inherit";
  if (value >= highThreshold) return "#51cba5";
  if (value >= lowThreshold) return "#4798fc";
  return "#ff6fe1";
}

function getDataHubLeagueAbbr(name) {
  const trimmedName = String(name || "").trim();
  const normalizedName = trimmedName.toLowerCase().replace(/[.,()]/g, "");
  if (DATAHUB_LEAGUE_ABBR_OVERRIDES[normalizedName]) {
    return DATAHUB_LEAGUE_ABBR_OVERRIDES[normalizedName];
  }
  if (trimmedName.length <= 4 && !trimmedName.includes(" ") && !trimmedName.includes("-")) {
    return trimmedName.toUpperCase();
  }
  return trimmedName.split(/[\s-]+/).map((part) => part[0] || "").join("").toUpperCase() || "LG";
}

function getDataHubLeagueColor(abbr) {
  if (!dataHubAssignedLeagueColors.has(abbr)) {
    dataHubAssignedLeagueColors.set(
      abbr,
      DATAHUB_LEAGUE_COLOR_PALETTE[dataHubNextLeagueColorIndex % DATAHUB_LEAGUE_COLOR_PALETTE.length],
    );
    dataHubNextLeagueColorIndex += 1;
  }
  return dataHubAssignedLeagueColors.get(abbr);
}

function getDataHubTeamLogoMarkup(team, { interactive = false } = {}) {
  const teamKey = String(team || "FA").trim().toUpperCase() || "FA";
  const validTeam = Boolean(dataHubTeamNames[dataHubTeamKey(teamKey)]);
  const tag = interactive ? "button" : "div";
  // Only the Game Logs header is interactive; Ownership chips remain local to
  // their existing pane. Free agents have no NFL team directory to open.
  const controls = interactive
    ? ` type="button" data-team-modal-open="${dataHubEscapeHtml(teamKey)}" aria-controls="gamelogs-team-pane" aria-label="View ${dataHubEscapeHtml(teamKey)} team players" title="View ${dataHubEscapeHtml(teamKey)} team players"${validTeam ? "" : " disabled"}`
    : "";
  const content = validTeam
    ? `<img class="team-logo glow" src="${getDataHubTeamLogoSrc(teamKey)}" alt="${dataHubEscapeHtml(teamKey)}" width="24" height="24" loading="eager" />`
    : `<span>${dataHubEscapeHtml(teamKey)}</span>`;
  return `<${tag} class="player-tag modal-team-logo-chip" data-team="${dataHubEscapeHtml(teamKey)}"${controls}>${content}</${tag}>`;
}

function getDataHubNormalizedTeamLogoKey(team) {
  const teamKey = String(team || "FA").trim().toUpperCase() || "FA";
  return DATAHUB_TEAM_LOGO_KEY_MAP[teamKey] || teamKey.toLowerCase();
}

function getDataHubTeamLogoSrc(team) {
  const normalizedTeam = getDataHubNormalizedTeamLogoKey(team);
  return `../assets/NFL_logos_svg/${normalizedTeam}.svg`;
}

function showDataHubTemporaryTooltip(element, message) {
  document.querySelectorAll(".custom-tooltip").forEach((node) => node.remove());
  const tooltip = document.createElement("div");
  tooltip.className = "custom-tooltip";
  tooltip.textContent = message;
  document.body.appendChild(tooltip);
  const anchor = element || document.body;
  const rect = anchor.getBoundingClientRect();
  const tooltipRect = tooltip.getBoundingClientRect();
  const left = Math.max(8, rect.left + window.scrollX + ((rect.width - tooltipRect.width) / 2));
  const top = rect.bottom + window.scrollY + 12;
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
  requestAnimationFrame(() => tooltip.classList.add("is-visible"));
  window.setTimeout(() => tooltip.classList.add("is-hiding"), 2000);
  window.setTimeout(() => tooltip.remove(), 2400);
}

function dataHubEscapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getDataHubOrdinalSuffix(value) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return "";
  const abs = Math.abs(numericValue);
  const tens = abs % 100;
  if (tens >= 11 && tens <= 13) return "th";
  const ones = abs % 10;
  if (ones === 1) return "st";
  if (ones === 2) return "nd";
  if (ones === 3) return "rd";
  return "th";
}
