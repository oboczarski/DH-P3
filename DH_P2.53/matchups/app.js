/* Current-season matchups: local weekly CSV results and calculated summaries. */
(() => {
  "use strict";
  // This copied dashboard owns only the integrated Matchups document.
  if (document.body?.dataset.page !== "matchups") return;
  const Data = window.FPAData, Charts = window.FPACharts, View = window.FPAChartLabData, $ = id => document.getElementById(id);
  const POSITIONS = ["QB", "RB", "WR", "TE", "ALL"];
  const COLORS = { QB: "#ffb2d8", RB: "#75e0b7", WR: "#63b0de", TE: "#ab9bff", ALL: "#aabaff" };
  const LABELS = { QB: "quarterbacks", RB: "running backs", WR: "wide receivers", TE: "tight ends", ALL: "all positions" };
  // Defense pickers alphabetize team abbreviations within each conference.
  const DIVISIONS = [
    { conf: "AFC", name: "East", teams: ["BUF", "MIA", "NE", "NYJ"] },
    { conf: "AFC", name: "North", teams: ["BAL", "CIN", "CLE", "PIT"] },
    { conf: "AFC", name: "South", teams: ["HOU", "IND", "JAX", "TEN"] },
    { conf: "AFC", name: "West", teams: ["DEN", "KC", "LV", "LAC"] },
    { conf: "NFC", name: "East", teams: ["DAL", "NYG", "PHI", "WAS"] },
    { conf: "NFC", name: "North", teams: ["CHI", "DET", "GB", "MIN"] },
    { conf: "NFC", name: "South", teams: ["ATL", "CAR", "NO", "TB"] },
    { conf: "NFC", name: "West", teams: ["ARI", "LAR", "SF", "SEA"] },
  ];
  const TEAM_GLOWS = {
    ARI: "rgba(151,35,63,.95)", ATL: "rgba(255,56,95,.93)", BAL: "rgba(158,43,246,.95)", BUF: "rgba(198,12,48,.93)",
    CAR: "rgba(0,133,202,.95)", CHI: "rgba(120,90,240,.93)", CIN: "rgba(251,79,20,.95)", CLE: "rgba(225,135,0,.68)",
    DAL: "rgba(134,147,151,.86)", DEN: "rgba(251,79,20,.93)", DET: "rgba(0,183,235,.86)", GB: "rgba(0,235,150,.68)",
    HOU: "rgba(167,25,48,.95)", IND: "rgba(0,183,235,.93)", JAX: "rgba(0,103,120,.95)", KC: "rgba(255,0,64,.84)",
    LAC: "rgba(0,191,255,.74)", LAR: "rgba(0,91,200,.93)", LV: "rgba(165,172,175,.86)", MIA: "rgba(0,142,151,.93)",
    MIN: "rgba(115,0,255,.95)", NE: "rgba(255,56,95,.93)", NO: "rgba(160,148,101,.86)", NYG: "rgba(55,56,200,.95)",
    NYJ: "rgba(64,160,120,.95)", PHI: "rgba(43,140,78,.95)", PIT: "rgba(255,182,18,.61)", SEA: "rgba(105,190,40,.86)",
    SF: "rgba(179,153,93,.74)", TB: "rgba(247,122,97,.74)", TEN: "rgba(75,146,219,.95)", WAS: "rgba(180,36,36,.95)",
  };
  const rangeLabels = { season: "Regular Season" };
  const pointsCutoffs = [null, 1, 3, 5, 7, 10];
  // The mobile FPTS menu labels the scores each minimum keeps visible.
  const cutoffLabel = points => points === null ? "Show All" : `>${points}`;
  const state = { team: "BAL", pos: "QB", range: "season", mode: "points", query: "", minPoints: 1,
    heatSort: { pos: "QB", direction: "desc" }, playerSort: { key: "week", direction: "desc", activeKey: null, step: 0 } };
  const periods = {};
  let model = null, analysis = null, openPicker = null, trend = null;
  const tooltips = new Map();

  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const fmt = (value, digits = 2) => {
    if (!Number.isFinite(value)) return "—";
    // Round to tenths only at display time. Correct binary half-tenth drift
    // (such as 90.1 / 2) consistently for positive and negative averages.
    const rounded = digits === 1 ? Math.sign(value) * Math.round((Math.abs(value) + 1e-9) * 10) / 10 : value;
    return rounded.toFixed(digits);
  };
  const signed = (value, digits = 1) => value === null ? "—" : `${value > 0 ? "+" : ""}${fmt(Math.abs(value) < 1e-9 ? 0 : value, digits)}`;
  const logo = team => team ? `<img src="assets/NFL-Tags_webp/${team.toLowerCase()}.webp" alt="" width="24" height="24">` : "";
  const rangeLabel = () => rangeLabels[state.range];
  const weekLabel = () => model.minWeek === model.maxWeek ? `Week ${model.maxWeek}` : `Weeks ${model.minWeek}–${model.maxWeek}`;
  const comparison = team => analysis.byTeam.get(team || state.team).metrics[state.pos];
  const direction = value => value > 0 ? "is-easy" : value < 0 ? "is-tough" : "";
  const empty = (title, detail) => `<div class="emptyState"><strong>${esc(title)}</strong>${esc(detail)}</div>`;

  // The defense heading displays the defense-strength rank as an ordinal. Missing
  // ranks stay unavailable; 11th/12th/13th retain "th" despite their last digit.
  function ordinalRank(rank) {
    if (!Number.isInteger(rank) || rank < 1) return "—";
    const lastTwo = rank % 100;
    const suffix = lastTwo >= 11 && lastTwo <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[rank % 10] || "th");
    return `${rank}${suffix}`;
  }

  const pickerLogoPath = team => `assets/NFL-Tags_webp/${team.toLowerCase()}.webp`;
  function pickerLogo(team) {
    const image = pickerLogoPath(team);
    return `<span class="teamLogoStack" aria-hidden="true" style="--team-glow:${TEAM_GLOWS[team] || "transparent"}"><img class="teamLogo teamLogoStack__glow" src="${image}" alt=""><img class="teamLogo teamLogoStack__img" src="${image}" alt=""></span>`;
  }
  function buildPickers() {
    $("expandedPointsPanel").innerHTML = pointsCutoffs.map(points =>
      `<button type="button" role="option" tabindex="-1" data-picker-value="${points ?? "all"}">${esc(cutoffLabel(points))}</button>`
    ).join("");
    // Each Defense picker uses the same conference options, with full names in
    // accessible labels. The range picker has its own markup and style hooks.
    const conferenceTeams = ["AFC", "NFC"].map(conference => {
      const teams = DIVISIONS.filter(division => division.conf === conference).flatMap(division => division.teams)
        .filter(team => model.defenses.includes(team)).sort();
      return `<div class="teamPickerConference" role="group" aria-label="${conference}">
          <div class="teamPickerConference__title"><img src="assets/NFL-Tags_webp/${conference.toLowerCase()}.webp" alt="">${conference}</div>
          ${teams.map(team => `<button type="button" class="teamOption" role="option" aria-selected="false" tabindex="-1" data-picker-value="${team}" aria-label="${esc(Data.TEAM_NAMES[team])}" title="${esc(Data.TEAM_NAMES[team])}">${pickerLogo(team)}<span class="teamOption__code">${team}</span></button>`).join("")}</div>`;
    }).join("");
    for (const root of document.querySelectorAll('[data-picker-kind="team"], [data-picker-kind="range"]')) {
      const isTeam = root.dataset.pickerKind === "team", label = isTeam ? "Opponent defense" : "Game range";
      const pickerClass = isTeam ? "teamPicker" : "rangePicker";
      const options = isTeam ? `<div class="teamPickerConferences">${conferenceTeams}</div>` :
        Object.entries(rangeLabels).map(([value, text]) => `<button type="button" class="venueOption" role="option" aria-selected="false" tabindex="-1" data-picker-value="${value}">${text}</button>`).join("");
      const triggerContent = isTeam
        ? `${pickerLogo(state.team)}<span class="teamPicker__code">${state.team}</span>`
        : '<span class="venueMenuLabel"></span>';
      root.innerHTML = `<button type="button" class="${pickerClass}__btn" id="${root.id}Btn" data-picker-toggle="${root.id}" aria-haspopup="listbox" aria-expanded="false" aria-controls="${root.id}Panel" aria-label="${label}"><span class="${pickerClass}__left">${triggerContent}</span><span class="${pickerClass}__chev" aria-hidden="true">▾</span></button><div class="${pickerClass}__panel" id="${root.id}Panel" popover="manual" role="listbox" aria-label="${label} options">${options}</div>`;
    }
  }
  function closePicker(restoreFocus = false) {
    if (!openPicker) return;
    const root = openPicker, panel = $(`${root.id}Panel`), button = $(`${root.id}Btn`);
    openPicker = null; panel.hidePopover(); root.classList.remove("is-open");
    button.setAttribute("aria-expanded", "false");
    if (restoreFocus) button.focus({ preventScroll: true });
  }
  function focusPickerOption(option) {
    if (!option) return;
    option.focus({ preventScroll: true });
    const panel = option.closest('[role="listbox"]'), box = option.getBoundingClientRect(), bounds = panel.getBoundingClientRect();
    if (box.top < bounds.top + 10) panel.scrollTop -= bounds.top + 10 - box.top;
    else if (box.bottom > bounds.bottom - 10) panel.scrollTop += box.bottom - bounds.bottom + 10;
  }
  function showPicker(root, last = false) {
    closePicker();
    const panel = $(`${root.id}Panel`), button = $(`${root.id}Btn`);
    panel.showPopover(); root.classList.add("is-open"); button.setAttribute("aria-expanded", "true"); openPicker = root;
    const anchor = button.getBoundingClientRect(), padding = 8, gap = 6;
    const viewportWidth = document.documentElement.clientWidth, viewportHeight = innerHeight;
    // The range menu tracks the trigger width at open time, before placement.
    if (root.dataset.pickerKind !== "team") panel.style.setProperty("--picker-button-width", `${anchor.width}px`);
    panel.style.maxHeight = `${Math.max(36, viewportHeight - padding * 2)}px`;
    const box = panel.getBoundingClientRect();
    panel.style.left = `${Math.max(padding, Math.min(anchor.left, viewportWidth - box.width - padding))}px`;
    const below = viewportHeight - anchor.bottom - gap - padding, above = anchor.top - gap - padding;
    const placeAbove = box.height > below && above > below;
    panel.style.maxHeight = `${Math.max(36, placeAbove ? above : below)}px`;
    panel.style.top = `${placeAbove ? Math.max(padding, anchor.top - gap - Math.min(box.height, above)) : anchor.bottom + gap}px`;
    const options = [...panel.querySelectorAll("[data-picker-value]")].filter(option => option.getClientRects().length);
    const selected = options.find(option => option.getAttribute("aria-selected") === "true");
    focusPickerOption(last ? options.at(-1) : selected || options[0]);
  }
  function pickerKeys(event) {
    const root = event.target.closest("[data-picker-kind]");
    if (!root || !model) return;
    if (!openPicker && ["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault(); showPicker(root, event.key === "ArrowUp"); return;
    }
    if (openPicker !== root) return;
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closePicker(true); return; }
    if (event.key === "Tab") { closePicker(true); return; }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const options = [...$(`${root.id}Panel`).querySelectorAll("[data-picker-value]")].filter(option => option.getClientRects().length);
    const index = options.indexOf(document.activeElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : (index + (event.key === "ArrowUp" ? -1 : 1) + options.length) % options.length;
    focusPickerOption(options[next]);
  }

  // Defense and SOS displays share the tested color scale but retain their own
  // rank direction; reversing a defense's displayed number preserves its color.
  const heatColor = View.rankColor;

  // Restore supported ranges only. Old venue links open the regular season.
  function readURL() {
    const params = new URLSearchParams(location.search);
    if (model.defenses.includes(params.get("team"))) state.team = params.get("team");
    else if (!model.defenses.includes(state.team)) state.team = model.defenses[0];
    if (POSITIONS.includes(params.get("pos"))) state.pos = params.get("pos");
    if (params.get("range") === "recent" && periods.recent) state.range = "recent";
    state.heatSort.pos = state.pos;
  }
  function saveURL() {
    const url = new URL(location.href);
    for (const key of ["team", "pos", "range"]) url.searchParams.set(key, state[key]);
    for (const key of ["venue", "recent", "from", "to"]) url.searchParams.delete(key);
    try { history.replaceState(null, "", url); } catch { /* Some direct-file browsers restrict history. */ }
  }
  function syncControls() {
    for (const root of document.querySelectorAll('[data-picker-kind="team"], [data-picker-kind="range"]')) {
      const isTeam = root.dataset.pickerKind === "team", value = isTeam ? state.team : state.range;
      const button = $(`${root.id}Btn`);
      // Update the existing trigger text and logo together, so refocusing a
      // picker after selection cannot leave an old label painted over its logo.
      if (isTeam) {
        const code = button.querySelector(".teamPicker__code");
        if (code.textContent !== value) {
          code.textContent = value;
          const logoStack = button.querySelector(".teamLogoStack");
          logoStack.style.setProperty("--team-glow", TEAM_GLOWS[value] || "transparent");
          for (const image of logoStack.querySelectorAll("img")) image.src = pickerLogoPath(value);
        }
      } else {
        button.querySelector(".venueMenuLabel").textContent = rangeLabels[value];
      }
      button.setAttribute("aria-label", isTeam ? `Opponent defense: ${Data.TEAM_NAMES[value]}` : `Game range: ${rangeLabel()}`);
      root.querySelectorAll("[data-picker-value]").forEach(option => {
        const selected = option.dataset.pickerValue === value;
        option.classList.toggle("is-selected", selected); option.setAttribute("aria-selected", String(selected));
      });
    }
    document.querySelectorAll("[data-position]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.position === state.pos)));
    document.documentElement.style.setProperty("--position", COLORS[state.pos]);
  }
  function render() {
    if (!model) return;
    // Switch the entire analysis and its player rows together, including the
    // expanded dialog, chart readouts and offensive baselines.
    ({ model, analysis } = periods[state.range]);
    document.querySelectorAll("[data-range-indicator]").forEach(indicator => {
      indicator.hidden = state.range !== "recent";
      indicator.textContent = rangeLabel();
    });
    syncControls(); tooltips.clear(); hideTooltip();
    $("coverage").innerHTML = `<strong>${weekLabel()}</strong> · ${model.defenses.length} defenses · ${model.audit.usedRows.toLocaleString("en-US")} player records`;
    $("scopeNote").textContent = weekLabel();
    $("footerCoverage").textContent = `2026 · ${weekLabel()} · PPR`;
    renderProfile(); renderWeekly(); renderPlayers(); renderScatter(); renderOpponents(); renderHeatmap();
    trend.update(state.pos);
    $("analysis").setAttribute("aria-busy", "false"); saveURL();
    // Additive chart views consume the current analysis and share its selection.
    // Their deferred library/bootstrap never blocks the existing dashboard render.
    window.FPAChartContext = { analysis, team: state.team, pos: state.pos, rangeLabel: rangeLabel(),
      divisions: DIVISIONS, positionColor: COLORS[state.pos], select: choose, heatColor };
    window.FPAChartLab?.update(window.FPAChartContext);
  }
  // These labels describe the displayed defense-strength rank (1 toughest,
  // 32 easiest), independently of the season SOS labels and source rank order.
  function rankLabel(rank) {
    if (!Number.isInteger(rank) || rank < 1 || rank > 32) return '—';
    return rank <= 6 ? 'Brutal' : rank <= 12 ? 'Tough' : rank <= 16 ? 'Moderate'
      : rank <= 20 ? 'Favorable' : rank <= 26 ? 'Great' : 'Prime';
  }

  function renderProfile() {
    const c = comparison(), stat = View.defenseMetric(c.actual);
    const teamLogo = logo(state.team);
    const teamName = Data.TEAM_NAMES[state.team];
    const subtitle = `vs. ${esc(LABELS[state.pos])} · <strong>${esc(rangeLabel())}</strong>`;
    const rank = `${ordinalRank(stat.rank)} vs.`;
    const rankTitle = `Defense rank vs. ${LABELS[state.pos]} · ${rangeLabel()} · Rank 1 = best defense / fewest FPA per game`;
    // Summary copy controls its own case; the percent unit is sized separately.
    const deltaValue = c.deltaPct !== null ? `${signed(c.deltaPct)}<span class="metricPercent">%</span>` : signed(c.delta, 2);
    // The SOS card keeps the period's opposing-offense rank and its low-rank/easy color
    // direction. Defense-rank reversal never applies to schedule or offense ranks.
    // Per-game averages lead these two chips, with labeled totals in their
    // muted footers. Preserve the total's existing mobile/desktop precision;
    // the labels already supply the per-game unit, so do not repeat it.
    const sosColor = heatColor({ rank: c.sosRank, pool: Data.TEAMS.length, rankOrder: "descending" });
    // Actual scoring follows the defense's difficulty color; expected scoring
    // follows the calculated SOS scale, matching the existing Start/Sit chips.
    // Color only the per-game main values; total footers keep their muted CSS color.
    // Missing values/ranks stay neutral, while a recorded zero stays colored.
    const actualColor = Number.isFinite(stat.avg) ? heatColor(stat) : '#7b81a5';
    const expectedColor = Number.isFinite(c.expectedAvg) ? sosColor : '#7b81a5';
    // Defense rank leads the summary in reading order at every breakpoint.
    const metrics = `
      <div class="metric"><div class="metricLabel" title="Defense rank: 1 = best defense / fewest FPA per game">RANK</div><div class="metricValue" style="color:${heatColor(stat)}">${stat.rank ?? "—"}${stat.rank === null ? "" : `<small>/ ${stat.pool}</small>`}</div><div class="metricSub">${rankLabel(stat.rank)}</div></div>
      <div class="metric"><div class="metricLabel">FPA / G</div><div class="metricValue" style="color:${actualColor}">${fmt(stat.avg, 1)}</div><div class="metricSub"><span class="metricDesktop">${fmt(stat.total)} total</span><span class="metricMobile">${fmt(stat.total, 1)} total</span></div></div>
      <div class="metric"><div class="metricLabel">OPP AVG PPG</div><div class="metricValue" style="color:${expectedColor}">${fmt(c.expectedAvg, 1)}</div><div class="metricSub">${fmt(c.expectedTotal, 1)} total</div></div>
      <div class="metric metric--delta"><div class="metricLabel">vs OPP AVG</div><div class="metricValue ${direction(c.delta)}">${deltaValue}</div><div class="metricSub">${c.delta === null ? "Comparison unavailable" : `${signed(c.delta, 2)} points`}</div></div>
      <div class="metric metric--sos" title="${rangeLabel()} strength of opponents faced vs. ${LABELS[state.pos]}. Opponent offense scoring: 1 = easiest schedule, 32 = toughest."><div class="metricLabel">SOS RK</div><div class="metricValue" style="color:${sosColor}">${c.sosRank ?? "—"}${c.sosRank === null ? "" : `<small>/ ${Data.TEAMS.length}</small>`}</div><div class="metricSub">${sosLabel(c.sosRank)}</div></div>`;
    // Both defense summaries use the same scores and labels. Each view owns
    // its markup and styling so the expanded layout can be edited separately.
    const summaries = [
      ["defenseLogo", "defenseTitle", "defenseSubtitle", "defenseRank", "selectedPosition", "metrics"],
      ["expandedDefenseLogo", "expandedDefenseTitle", "expandedDefenseSubtitle", "expandedDefenseRank", "expandedSelectedPosition", "expandedMetrics"],
    ];
    for (const [logoId, titleId, subtitleId, rankId, positionId, metricsId] of summaries) {
      $(logoId).innerHTML = teamLogo;
      $(titleId).textContent = teamName;
      $(subtitleId).innerHTML = subtitle;
      $(rankId).textContent = rank;
      $(rankId).title = rankTitle;
      $(positionId).textContent = state.pos;
      $(positionId).dataset.pos = state.pos;
      $(metricsId).innerHTML = metrics;
    }
  }
  // Describe the opposing-offense SOS rank within the selected period.
  function sosLabel(rank) {
    if (!Number.isInteger(rank) || rank < 1 || rank > 32) return '—';
    return rank <= 6 ? 'Very Easy' : rank <= 12 ? 'Easy' : rank <= 16 ? 'Average'
      : rank <= 20 ? 'Average' : rank <= 26 ? 'Hard' : 'Very Hard';
  }
  function width(id) {
    const element = $(id), style = getComputedStyle(element);
    return Charts.plotWidth(element.clientWidth, style);
  }
  function scale(values) {
    const finite = values.filter(value => value !== null && Number.isFinite(value));
    let low = Math.min(0, ...finite), high = Math.max(0, ...finite);
    if (high - low < 1) high = low + 1;
    const rough = (high - low) / 4, magnitude = 10 ** Math.floor(Math.log10(rough));
    const step = ([1, 2, 5, 10].find(value => value * magnitude >= rough) || 10) * magnitude;
    low = Math.floor(low / step) * step; high = Math.ceil(high / step) * step;
    const ticks = [];
    for (let n = low; n <= high + step / 100; n += step) ticks.push(Math.abs(n) < 1e-9 ? 0 : n);
    return { low, high, ticks, step };
  }
  const tick = (value, bounds) => fmt(value, bounds.step ? Math.max(0, -Math.floor(Math.log10(bounds.step))) : 0);
  const frame = (W, H, label, content) => `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc(label)}">${content}</svg>`;

  // Each opponent's positional scoring average supplies its weekly expected line.
  function renderWeekly() {
    const entries = comparison().entries;
    // Matchups owns a single week track for its plot and opponent chips. The
    // same filtered entry order drives both; weeks remain in accessible chip
    // labels/tooltips while the visible W# is shown only on the chart axis.
    const timeline = $("weeklyTimelineContent");
    timeline.style.setProperty("--weekly-week-count", Math.max(1, entries.length));
    // Fit the weekly y-axis gutter to its actual tick text. The page's own
    // responsive CSS sets minimum insets; chips reuse these exact plot bounds.
    const chartStyle = getComputedStyle($("weeklyChart"));
    const setting = (name, fallback) => Number.parseFloat(chartStyle.getPropertyValue(name)) || fallback;
    const bounds = scale(entries.flatMap(entry => [entry.actual, entry.expected]));
    const axisLabelGap = setting('--weekly-label-gap', 4);
    const measure = document.createElement('canvas').getContext('2d');
    measure.font = `9px ${chartStyle.fontFamily}`;
    const widestTick = Math.max(...bounds.ticks.map(value => measure.measureText(tick(value, bounds)).width));
    const left = Math.max(setting('--weekly-axis-inset', 18), Math.ceil(widestTick) + axisLabelGap + 1);
    const W = width("weeklyChart"), H = 196, right = W - 9, top = 22, bottom = H - 19;
    // Percentage insets mirror the SVG viewBox even at fractional CSS widths.
    // Zero grid gap keeps each chip center at the bar/week slot's exact center.
    timeline.style.setProperty("--weekly-plot-left", `${left / W * 100}%`);
    timeline.style.setProperty("--weekly-plot-right", `${(W - right) / W * 100}%`);
    $("weeklyMatchups").innerHTML = entries.map(entry => {
      const opponent = entry.offense ? `${entry.venue === "home" ? "vs" : "@"} ${entry.offense}` : "Offense unknown";
      const label = esc(`Week ${entry.week}: ${opponent}`);
      return `<div class="weekMatchup" role="group" aria-label="${label}" title="${label}"><span class="weekOpponentStack"><span class="weekOpponent">${esc(opponent)}</span>${logo(entry.offense)}</span></div>`;
    }).join("");
    if (!entries.some(entry => entry.actual !== null)) { $("weeklyChart").innerHTML = empty("No recorded games", "Choose another game range or position."); return; }
    const y = value => bottom - (value - bounds.low) / (bounds.high - bounds.low) * (bottom - top);
    const slot = (right - left) / entries.length, x = index => left + slot * (index + .5);
    // Widen regular-season FPA bars within their existing week slots and width cap.
    const barWidth = Math.min(49, slot * .4 * (state.range === "season" ? 4 / 3 : 1));
    let content = `<defs><linearGradient id="weekly-bar" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${COLORS[state.pos]}" stop-opacity=".83"/><stop offset="1" stop-color="${COLORS[state.pos]}" stop-opacity=".24"/></linearGradient><linearGradient id="weekly-expected-line" gradientUnits="userSpaceOnUse" x1="${left}" y1="0" x2="${right}" y2="0"><stop stop-color="#8af7ff" stop-opacity=".71"/><stop offset="1" stop-color="#e3b3ff" stop-opacity=".66"/></linearGradient></defs>`;
    content += bounds.ticks.map(n => `<line class="${n === 0 ? "zeroLine" : "gridLine"}" x1="${left}" x2="${right}" y1="${y(n)}" y2="${y(n)}"/><text x="${left - axisLabelGap}" y="${y(n) + 3}" text-anchor="end">${tick(n, bounds)}</text>`).join("");
    let segment = [];
    const finish = () => {
      if (segment.length > 1) content += `<polyline class="expectedLine" points="${segment.join(" ")}"/>`;
      segment = [];
    };
    entries.forEach((entry, i) => {
      if (entry.expected === null) finish(); else segment.push(`${x(i)},${y(entry.expected)}`);
    }); finish();
    let labels = "";
    entries.forEach((entry, i) => {
      const key = `week:${entry.week}`;
      tooltips.set(key, `<strong>${state.team} vs. ${state.pos} · Week ${entry.week}</strong><br>Actual: ${fmt(entry.actual)} PPR points<br>Expected: ${fmt(entry.expected, 1)} · ${entry.offense || "Opponent"} average in this range<br>Offense rank: ${entry.offenseRank === null ? "—" : `#${entry.offenseRank}`}<br><span class="tooltipMuted">${entry.venue === "home" ? "Defense at home" : "Defense away"}</span>`);
      if (entry.actual !== null) {
        const labelY = entry.actual >= 0 ? y(entry.actual) - 7 : Math.min(bottom - 6, y(entry.actual) + 13);
        content += `<g class="chartPoint" role="img" tabindex="0" data-tooltip="${key}" aria-label="Week ${entry.week}: ${fmt(entry.actual)} actual, ${fmt(entry.expected, 1)} expected ${state.pos} points"><rect x="${x(i) - barWidth / 2}" y="${Math.min(y(0), y(entry.actual))}" width="${barWidth}" height="${Math.max(2, Math.abs(y(entry.actual) - y(0)))}" rx="4" fill="url(#weekly-bar)"/></g>`;
        labels += `<text class="chartValue" x="${x(i)}" y="${labelY}" text-anchor="middle">${fmt(entry.actual, 1)}</text>`;
      }
      const delta = entry.actual !== null && entry.expected !== null ? entry.actual - entry.expected : 0;
      const expectedFill = delta > 1e-9 ? "#8af7ffb5" : delta < -1e-9 ? "#e3b3ffa8" : "#aabaff";
      if (entry.expected !== null) content += `<circle class="chartPoint" cx="${x(i)}" cy="${y(entry.expected)}" r="3" style="fill:${expectedFill}" tabindex="0" role="img" data-tooltip="${key}" aria-label="${entry.offense || "Opponent"} expected Week ${entry.week} ${state.pos}: ${fmt(entry.expected, 1)} points"/>`;
      // The shared track provides room for every week label, including long
      // seasons; skipping alternate ticks would leave chips without a label.
      content += `<text x="${x(i)}" y="${bottom + 14}" text-anchor="middle">W${entry.week}</text>`;
    });
    // SVG paint order puts this unfiltered label layer above bars, lines and dots.
    content += `<g class="weeklyDataLabels" aria-hidden="true" pointer-events="none">${labels}</g>`;
    $("weeklyChart").innerHTML = frame(W, H, `${state.team} ${state.pos}: actual weekly totals versus opposing offense averages`, content);
  }

  // Both scatter modes describe per-game defense quality. Points divide the
  // original totals by games played; defense ranks reverse only the displayed matchup
  // number, while season SOS stays intact. Venue expected ranks use averages.
  function renderScatter() {
    document.querySelectorAll("[data-scatter-mode]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.scatterMode === state.mode)));
    const ranked = state.mode === "rank";
    const seasonRanks = ranked && analysis.summaryAvailable;
    const points = View.scatterRows(analysis, state.pos).map(point => ({ ...point,
      x: ranked ? point.expectedRank : point.expectedAvg, y: ranked ? point.actual.rank : point.actual.avg,
    })).filter(point => Number.isFinite(point.x) && Number.isFinite(point.y));
    renderScatterDetail(state.team);
    $("comparisonNote").textContent = ranked ? `${seasonRanks ? "Defense rank: 1 = best · SOS: 1 = easiest schedule" : "Defense rank: 1 = fewest FPA/game · Expected rank: 1 = lowest opponent average"}. ${points.length} comparable defenses. Select a logo.` : `Per-game averages · Above the line = more FPA/game than expected. ${points.length} comparable defenses. Select a logo.`;
    if (!points.length) { $("comparisonChart").innerHTML = empty("No complete comparisons", analysis.unavailableReason); return; }
    const W = width("comparisonChart");
    const plot = Charts.scatterPlot(points, { width: W, mobile: innerWidth <= 620, ranked, pool: Data.TEAMS.length, tick,
      xTitle: ranked ? (seasonRanks ? "SOS Rank · 1 = Easiest" : "Expected FPA/Game · Rank") : "Expected FPA · Points | [Opponent Weekly Avg.]",
      yTitle: ranked ? "Defense Rank · 1 = Best" : "Actual FPA · Points/Game",
      aboveLabel: ranked ? "Weaker Defense vs. Baseline" : "Above Expected FPA/Game",
      belowLabel: ranked ? "Stronger Defense vs. Baseline" : "Below Expected FPA/Game" });
    const { height: H, left, right, top, bottom, x, y } = plot;
    let content = plot.content;
    // This scatter alone uses smaller logos and bounded collision spacing at
    // both widths. Lay out before selection sorting so picking a team never
    // reshuffles the cluster; connectors retain each team's exact data anchor.
    // Point domains provide anchor padding; also keep collision-adjusted logos
    // fully inside the plot. Rank-mode spacing retains its existing bounds.
    const markerBounds = ranked ? { left, right, top, bottom } : { left: left + 11, right: right - 11, top: top + 11, bottom: bottom - 11 };
    const markers = Charts.spreadScatterPoints(points.map(point => ({ team: point.team, x: x(point.x), y: y(point.y) })), markerBounds);
    const markerByTeam = new Map(markers.map(marker => [marker.team, marker]));
    const leaders = Charts.scatterLeaders(markers);
    if (leaders) {
      content += leaders;
      $("comparisonNote").textContent += " Crowded logos are nudged slightly; connectors mark exact values.";
    }
    points.sort((a, b) => Number(a.team === state.team) - Number(b.team === state.team)).forEach(point => {
      const c = point.c, selected = point.team === state.team, key = `scatter:${point.team}`;
      const marker = markerByTeam.get(point.team);
      // Scatter readouts round only for display, to one decimal. Plot coordinates
      // and axis domains continue using the precise total/game calculations.
      tooltips.set(key, `<strong>${esc(Data.TEAM_NAMES[point.team])} · ${state.pos}</strong><br>Expected: ${fmt(point.expectedAvg, 1)} PPR points/game<br>Actual: ${fmt(point.actual.avg, 1)} PPR points/game<br><span class="${direction(point.deltaAvg)}">${signed(point.deltaAvg, 1)} points/game versus expected</span><br><span class="tooltipMuted">${c.games} games · Defense rank ${point.actual.rank ?? "—"} (1 = best)${ranked ? ` · ${seasonRanks ? "SOS" : "Expected FPA/game"} rank ${point.expectedRank}` : ""}</span>`);
      content += `<g class="chartPoint" role="button" tabindex="0" aria-pressed="${selected}" data-chart-team="${point.team}" data-tooltip="${key}" aria-label="Explore ${point.team}: ${ranked && seasonRanks ? "SOS" : "expected"} ${fmt(point.x, ranked ? 0 : 1)}, ${ranked ? "defense rank" : "actual"} ${fmt(point.y, ranked ? 0 : 1)} ${ranked ? "" : "points/game"}"><circle cx="${marker.displayX}" cy="${marker.displayY}" r="${selected ? 10.5 : 8.5}" fill="#10182b" stroke="${selected ? COLORS[state.pos] : heatColor(point.actual)}" stroke-width="${selected ? 2 : .9}"/><image href="assets/NFL-Tags_webp/${point.team.toLowerCase()}.webp" x="${marker.displayX - 7}" y="${marker.displayY - 7}" width="14" height="14"/></g>`;
    });
    $("comparisonChart").innerHTML = frame(W, H, `${state.pos} ${ranked ? seasonRanks ? "SOS versus defense ranks" : "expected FPA/game versus defense ranks" : "expected versus actual FPA per game"}, ${rangeLabel()}`, content);
  }
  function renderScatterDetail(team) {
    const point = View.scatterRows(analysis, state.pos).find(row => row.team === team), ranked = state.mode === "rank";
    const expected = ranked ? point.expectedRank === null ? "—" : `#${point.expectedRank}` : fmt(point.expectedAvg, 1);
    const actual = ranked ? point.actual.rank === null ? "—" : `#${point.actual.rank}` : fmt(point.actual.avg, 1);
    const delta = ranked ? point.actual.rank === null || point.expectedRank === null ? null : point.actual.rank - point.expectedRank : point.deltaAvg;
    const seasonRanks = ranked && analysis.summaryAvailable;
    $("comparisonDetail").innerHTML = `<span class="comparisonTeam">${logo(team)}<strong>${team}</strong></span><span>${ranked ? seasonRanks ? "SOS" : "Expected" : "Expected/game"} <strong>${expected}</strong></span><span>${ranked ? "Defense" : "Actual/game"} <strong>${actual}</strong></span><span class="${direction(delta)}">${signed(delta, ranked ? 0 : 1)} ${ranked ? "ranks" : "pts/game"}</span>`;
  }
  function renderOpponents() {
    const c = comparison();
    $("opponentsScope").textContent = `${state.team} · ${state.pos}`;
    $("opponentsTable").innerHTML = `<caption class="srOnly">${state.team} opposing offenses, supplied ${state.pos} scoring averages and actual FPA</caption><thead><tr><th>Wk</th><th>Offense</th><th title="Offense position rank; 1 is the most points scored">Off. rank</th><th title="Offense average, counted once for this game">Expected</th><th>Actual</th><th>Δ FPA</th></tr></thead><tbody>${c.entries.length ? c.entries.map(entry => {
      const delta = entry.actual !== null && entry.expected !== null ? entry.actual - entry.expected : null;
      return `<tr><td>W${entry.week}</td><td><span class="offenseCell" title="${esc(Data.TEAM_NAMES[entry.offense] || "Offense unavailable")}">${logo(entry.offense)}${entry.offense || "—"}</span></td><td>${entry.offenseRank === null ? "—" : `#${entry.offenseRank}`}</td><td>${fmt(entry.expected, 1)}</td><td>${fmt(entry.actual)}</td><td class="${direction(delta)}">${signed(delta)}</td></tr>`;
    }).join("") : '<tr><td colspan="6">No recorded games in this range.</td></tr>'}</tbody>`;
  }
  function renderHeatmap() {
    $("heatRankNote").textContent = "Rank 1 = best defense / fewest FPA per game";
    document.querySelectorAll("[data-heat-order]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.heatOrder === state.heatSort.pos)));
    const sorted = [...analysis.actual.rows].sort((a, b) => {
      const first = a.metrics[state.heatSort.pos].avg, second = b.metrics[state.heatSort.pos].avg;
      if (first === null || second === null) return first === second ? a.team.localeCompare(b.team) : first === null ? 1 : -1;
      return (state.heatSort.direction === "desc" ? second - first : first - second) || a.team.localeCompare(b.team);
    });
    const head = POSITIONS.map(pos => `<th scope="col" data-pos="${pos}" aria-sort="${state.heatSort.pos === pos ? state.heatSort.direction === "desc" ? "descending" : "ascending" : "none"}"><button type="button" data-heat-sort="${pos}" aria-label="Sort defenses by ${pos} FPA per game">${pos}${state.heatSort.pos === pos ? `<span class="sortArrow">${state.heatSort.direction === "desc" ? "↓" : "↑"}</span>` : ""}</button></th>`).join("");
    const body = sorted.map(row => `<tr class="${row.team === state.team ? "selectedTeam" : ""}"><td><button type="button" class="heatTeamButton" data-team="${row.team}" aria-label="Explore ${esc(Data.TEAM_NAMES[row.team])}">${logo(row.team)}${row.team}</button></td>${POSITIONS.map(pos => {
      const stat = View.defenseMetric(row.metrics[pos]);
      return `<td><button type="button" class="heatCell" data-team="${row.team}" data-cell-position="${pos}" style="--heat-color:${heatColor(stat)}" aria-pressed="${row.team === state.team && state.pos === pos}" aria-label="${row.team} ${pos}: ${fmt(stat.avg, 1)} FPA per game, defense rank ${stat.rank ?? "unavailable"} of ${stat.pool} (1 = best), ${stat.games} games"${stat.avg === null ? " disabled" : ""}>${fmt(stat.avg, 1)}${stat.rank === null ? "" : `<sup>#${stat.rank}</sup>`}</button></td>`;
    }).join("")}</tr>`).join("");
    $("heatTable").innerHTML = `<caption class="srOnly">2026 FPA per game and defense ranks, ${rangeLabel()}</caption><thead><tr><th scope="col">DEF</th>${head}</tr></thead><tbody>${body}</tbody>`;
  }

  // The player list is directly below the bars and shares their matchup scope.
  // Search/hide-zero/sort only change records displayed, never FPA aggregates.
  // Players faced and its expanded table share a three-click cycle. The third
  // click restores latest week, highest exact score, then player-name order;
  // display rounding never changes the score used to sort or total records.
  function cyclePlayerSort(key) {
    const step = state.playerSort.activeKey === key ? state.playerSort.step + 1 : 1;
    const firstDirection = ["week", "player", "team", "vs"].includes(key) ? "asc" : "desc";
    state.playerSort = step === 3 ? { key: "week", direction: "desc", activeKey: null, step: 0 } :
      { key, direction: step === 1 ? firstDirection : firstDirection === "desc" ? "asc" : "desc", activeKey: key, step };
  }
  function selectedPlayers(minPoints) {
    const getters = { week: row => row.week, player: row => row.player, team: row => row.playerTeam || "", vs: playerLocation, pts: row => row.cents };
    const sort = state.playerSort;
    const getter = getters[sort.key] || (row => row.stats?.[sort.key] ?? null);
    return Data.selectResults(model, { team: state.team, pos: state.pos, query: state.query, minPoints }).sort((a, b) => {
      const first = getter(a), second = getter(b);
      // Unavailable stats sort last in either direction; zero is a real value.
      if (first === null || second === null) return first === second ? b.week - a.week || a.player.localeCompare(b.player) : first === null ? 1 : -1;
      const difference = typeof first === "string" ? first.localeCompare(second) : first - second;
      return (sort.direction === "asc" ? difference : -difference) || b.week - a.week || b.cents - a.cents || a.player.localeCompare(b.player);
    });
  }
  // Site shows only the former location contents, without parentheses:
  // the player's team at home, or @ plus the defense away. Venue filters stay independent.
  function playerLocation(row) {
    if (row.playerVenue === "home") return row.playerTeam || "—";
    if (row.playerVenue === "away") return row.def ? `@ ${row.def}` : "—";
    return "—";
  }
  // Both player tables select columns from the active VIEW, never row.pos.
  // ALL deliberately uses only its four totals for QB/RB/WR/TE alike. Values
  // come from the same recorded CSV row; no season averages substitute for missing stats.
  function playerStatColumns() {
    const receiving = [["TGT", "TGT"], ["REC", "REC"], ["RECYDS", "recYDS"], ["RECTD", "recTD"], ["YAC", "YAC"]];
    return ({
      QB: [["PAATT", "paATT/CMP"], ["CMP%", "CMP%", 1, "%"], ["PAYDS", "paYDS"], ["PATD", "paTD"], ["PARTG", "paRTG", 1]],
      RB: [["CAR", "CAR"], ["RUYDS", "ruYDS"], ["YPC", "YPC", 2], ["TD(T)", "TD(t)"], ["REC", "REC"], ["TGT", "TGT"], ["RECYDS", "recYDS"]],
      WR: receiving, TE: receiving,
      ALL: [["YDS(T)", "YDS(t)"], ["TD(T)", "TD(t)"], ["OPP", "OPP"], ["REC", "REC"]],
    })[state.pos] || [];
  }
  function playerStatCell(row, [key, , digits = 0, suffix = ""]) {
    const value = row.stats?.[key];
    if (key === "PAATT") return `${fmt(value, 0)}/${fmt(row.stats?.CMP, 0)}`;
    return Number.isFinite(value) ? `${fmt(value, digits)}${suffix}` : "—";
  }
  // Players Faced PPR values mirror Consistency's FPTS zones, using each
  // row's base position even in ALL. These are local copies so neither owned
  // matchup surface loads another page's chart controller. Compare raw scores
  // before display rounding; recorded zero/negative values remain low-tier.
  function playerPprTier(row) {
    const thresholds = { QB: [16, 22], RB: [12, 18], WR: [12, 18], TE: [11, 17] }[row.pos];
    if (!thresholds || !Number.isFinite(row.pts)) return "";
    return row.pts >= thresholds[1] ? "high" : row.pts >= thresholds[0] ? "solid" : "low";
  }
  function playersTable(rows) {
    // Regular and expanded Players Faced put PPR before every per-view stat;
    // RB receiving details end with REC, TGT, recYDS in that exact order.
    const stats = playerStatColumns();
    const columns = [["week", "Wk", "weekColumn"], ["player", "Player", "nameColumn"], ["team", "TM", "offenseColumn"], ["vs", "Site", "siteColumn"], ["pts", "PPR", "scoreColumn"], ...stats.map(([key, label]) => [key, label, "statColumn"])];
    const head = columns.map(([key, label, className]) => `<th class="${className}" scope="col" aria-sort="${state.playerSort.key === key ? state.playerSort.direction === "desc" ? "descending" : "ascending" : "none"}"><button type="button" data-player-sort="${key}" aria-label="Sort players by ${label}">${label}${state.playerSort.key === key ? `<span class="sortArrow">${state.playerSort.direction === "desc" ? "↓" : "↑"}</span>` : ""}</button></th>`).join("");
    const body = rows.length ? rows.map(row => `<tr><td class="weekColumn">W${row.week}</td><td class="nameColumn">${state.pos === "ALL" ? `<span class="playerPosition" data-pos="${row.pos}">${row.pos}</span>` : ""}<span class="playerName" title="${esc(row.player)}">${esc(row.player)}</span></td><td class="offenseColumn"><span class="offenseCell" title="${esc(Data.TEAM_NAMES[row.playerTeam] || "Offense not supplied")}">${logo(row.playerTeam)}${row.playerTeam || "—"}</span></td><td class="siteColumn"><span class="playerOpponent">${esc(playerLocation(row))}</span></td><td class="scoreColumn" data-ppr-tier="${playerPprTier(row)}">${fmt(row.pts, 1)}</td>${stats.map(column => `<td class="statColumn">${playerStatCell(row, column)}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${columns.length}">${empty("No matching player results", "Change the matchup or clear the player filters.")}<div class="emptyState"><button type="button" data-clear-search>Clear player filters</button></div></td></tr>`;
    return `<caption class="srOnly">${state.pos} recorded player scores and weekly stats against ${state.team}, ${weekLabel()}, ${rangeLabel()}</caption><thead><tr>${head}</tr></thead><tbody>${body}</tbody>`;
  }
  function renderPlayers() {
    // Inline and desktop checkboxes offer the original one-point cutoff. Higher
    // cutoffs apply only to the mobile expanded table and its record count.
    const checkboxMin = state.minPoints === null ? null : 1;
    const rows = selectedPlayers(checkboxMin), total = rows.reduce((sum, row) => sum + row.cents, 0) / 100;
    $("playerScope").textContent = `${state.team} · ${state.pos}`;
    for (const id of ["playerSearch", "expandedSearch"]) if ($(id).value !== state.query) $(id).value = state.query;
    for (const id of ["hideZero", "expandedHideZero"]) $(id).checked = checkboxMin !== null;
    const pointsButton = $("expandedPointsBtn");
    pointsButton.textContent = cutoffLabel(state.minPoints);
    pointsButton.setAttribute("aria-label", `FPTS Filter: ${pointsButton.textContent}`);
    pointsButton.classList.toggle("is-filtering", state.minPoints !== null);
    for (const option of $("expandedPointsPanel").children) {
      option.setAttribute("aria-selected", String(option.dataset.pickerValue === String(state.minPoints ?? "all")));
    }
    $("playerTable").innerHTML = playersTable(rows);
    $("expandedSubtitle").textContent = `${Data.TEAM_NAMES[state.team]} defense vs. ${LABELS[state.pos]} · ${rangeLabel()}`;
    const countLabel = (count, min) => `${count} player record${count === 1 ? "" : "s"}${min === null ? "" : ` · scores below ${min} hidden`}${model.playerStatsError ? " · weekly stats unavailable" : ""}`;
    $("playerCount").textContent = countLabel(rows.length, checkboxMin);
    if ($("playersDialog").open) {
      const min = window.matchMedia("(max-width:620px)").matches ? state.minPoints : checkboxMin;
      const expandedRows = min === checkboxMin ? rows : selectedPlayers(min);
      $("expandedTable").innerHTML = playersTable(expandedRows);
      $("expandedCount").textContent = countLabel(expandedRows.length, min);
    }
    $("playerTotal").textContent = `${fmt(total, 1)} displayed PPR points`;
  }
  function choose(team, pos = state.pos) {
    if (!model.defenses.includes(team) || !POSITIONS.includes(pos)) return;
    if (state.team !== team || state.pos !== pos) state.query = "";
    // A stat absent from the newly selected view cannot remain its sort key.
    if (state.pos !== pos) state.playerSort = { key: "week", direction: "desc", activeKey: null, step: 0 };
    state.team = team; state.pos = pos; render();
  }
  function hideTooltip() { $("chartTooltip").hidden = true; }
  function showTooltip(target, event) {
    const text = tooltips.get(target.dataset.tooltip);
    if (!text) return;
    const tip = $("chartTooltip"); tip.innerHTML = text; tip.hidden = false;
    const box = target.getBoundingClientRect(), x = event?.clientX ?? box.left + box.width / 2, y = event?.clientY ?? box.top + box.height / 2;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, x + 10))}px`;
    tip.style.top = `${Math.max(8, Math.min(innerHeight - tip.offsetHeight - 8, y + 13))}px`;
    renderScatterDetail(target.dataset.chartTeam || state.team);
  }
  // Matchups keeps its LeagueHub-style navigation independent of matchup loads
  // and shared DH handlers. Native popover supplies light dismissal; keyboard
  // movement and viewport placement keep the More links accessible on phones.
  function bindNavigation() {
    const button = $("matchupsMoreButton"), menu = $("matchupsMoreMenu");
    if (!button || !menu) return;
    const links = [...menu.querySelectorAll("a")];
    menu.addEventListener("beforetoggle", event => {
      if (event.newState !== "open") return;
      closePicker(); hideTooltip();
      const bounds = button.getBoundingClientRect(), viewport = document.documentElement.clientWidth;
      const menuWidth = Math.min(168, viewport - 24), top = bounds.bottom + 6;
      menu.style.left = `${Math.max(8, Math.min(bounds.right - menuWidth, viewport - menuWidth - 8))}px`;
      menu.style.top = `${top}px`;
      menu.style.maxHeight = `${Math.max(38, innerHeight - top - 8)}px`;
    });
    menu.addEventListener("toggle", () => button.setAttribute("aria-expanded", String(menu.matches(":popover-open"))));
    button.addEventListener("keydown", event => {
      if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
      event.preventDefault();
      if (!menu.matches(":popover-open")) button.click();
      (event.key === "ArrowUp" ? links.at(-1) : links[0]).focus({ preventScroll:true });
    });
    menu.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault(); menu.hidePopover(); button.focus({ preventScroll:true }); return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const index = links.indexOf(document.activeElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? links.length - 1 : (index + (event.key === "ArrowUp" ? -1 : 1) + links.length) % links.length;
      links[next].focus({ preventScroll:true });
    });
    window.addEventListener("resize", () => { if (menu.matches(":popover-open")) menu.hidePopover(); });
    document.addEventListener("scroll", event => { if (menu.matches(":popover-open") && !menu.contains(event.target)) menu.hidePopover(); }, true);
  }
  function bindEvents() {
    bindNavigation();
    for (const id of ["playerSearch", "expandedSearch"]) $(id).addEventListener("input", event => { if (model) { state.query = event.target.value; renderPlayers(); } });
    for (const id of ["hideZero", "expandedHideZero"]) $(id).addEventListener("change", event => { if (model) { state.minPoints = event.target.checked ? 1 : null; renderPlayers(); } });
    $("expandPlayers").addEventListener("click", () => {
      if (!model) return;
      closePicker(); hideTooltip(); $("playersDialog").showModal(); document.documentElement.style.overflow = "hidden"; renderPlayers();
    });
    $("playersDialog").addEventListener("close", () => { closePicker(); document.documentElement.style.overflow = ""; });
    $("playersDialog").addEventListener("cancel", event => { if (openPicker) { event.preventDefault(); closePicker(true); } });
    $("playersDialog").addEventListener("click", event => {
      const dialog = $("playersDialog"), box = dialog.getBoundingClientRect();
      if (event.target === dialog && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)) dialog.close();
    });
    document.addEventListener("click", event => {
      if (openPicker && !openPicker.contains(event.target)) closePicker();
      const target = event.target.closest("button,[data-chart-team]");
      if (!target) return;
      if (target.hasAttribute("data-close-dialog")) { $("playersDialog").close(); return; }
      if (!model) return;
      if (target.dataset.pickerToggle) {
        const root = $(target.dataset.pickerToggle);
        if (openPicker === root) closePicker(true); else showPicker(root);
      } else if (target.dataset.pickerValue) {
        const root = target.closest("[data-picker-kind]"), value = target.dataset.pickerValue;
        closePicker();
        if (root.dataset.pickerKind === "team") choose(value);
        else if (root.dataset.pickerKind === "points") {
          state.minPoints = value === "all" ? null : Number(value);
          renderPlayers();
        } else { state.range = value; render(); }
        $(`${root.id}Btn`).focus({ preventScroll: true });
      } else if (target.dataset.position) choose(state.team, target.dataset.position);
      else if (target.dataset.team || target.dataset.chartTeam) choose(target.dataset.team || target.dataset.chartTeam, target.dataset.cellPosition || state.pos);
      else if (target.dataset.scatterMode) { state.mode = target.dataset.scatterMode; hideTooltip(); renderScatter(); }
      else if (target.dataset.heatOrder && POSITIONS.includes(target.dataset.heatOrder)) {
        state.heatSort = { pos: target.dataset.heatOrder, direction: "desc" }; renderHeatmap();
      }
      else if (target.dataset.heatSort) {
        state.heatSort.direction = state.heatSort.pos === target.dataset.heatSort && state.heatSort.direction === "desc" ? "asc" : "desc";
        state.heatSort.pos = target.dataset.heatSort; renderHeatmap();
      } else if (target.dataset.playerSort) {
        const key = target.dataset.playerSort;
        cyclePlayerSort(key); renderPlayers();
      } else if (target.hasAttribute("data-clear-search")) { state.query = ""; state.minPoints = null; renderPlayers(); }
    });
    document.addEventListener("keydown", event => {
      pickerKeys(event);
      if (event.key === "Escape") hideTooltip();
      const target = event.target.closest("[data-chart-team]");
      if (model && target && ["Enter", " "].includes(event.key)) { event.preventDefault(); choose(target.dataset.chartTeam); }
    });
    document.addEventListener("pointerover", event => { const target = event.target.closest("[data-tooltip]"); if (target) showTooltip(target, event); });
    document.addEventListener("pointerout", event => { if (event.target.closest("[data-tooltip]") && !event.relatedTarget?.closest?.("[data-tooltip]")) { hideTooltip(); if (model) renderScatterDetail(state.team); } });
    document.addEventListener("focusin", event => { const target = event.target.closest("[data-tooltip]"); if (target) showTooltip(target); else { hideTooltip(); if (model) renderScatterDetail(state.team); } });
    document.addEventListener("scroll", event => { hideTooltip(); if (openPicker && !$(`${openPicker.id}Panel`).contains(event.target)) closePicker(); }, true);
    window.matchMedia("(max-width:620px)").addEventListener("change", () => {
      if (model && $("playersDialog").open) renderPlayers();
    });
    let resizeTimer;
    window.addEventListener("resize", () => { clearTimeout(resizeTimer); closePicker(); hideTooltip(); resizeTimer = setTimeout(() => { if (model) { renderWeekly(); renderScatter(); } }, 120); });
    if (document.fonts?.ready) document.fonts.ready.then(() => { if (model) { renderWeekly(); renderScatter(); } });
  }
  async function init() {
    bindEvents();
    try {
      // One local snapshot supplies all charts, Players Faced box scores and
      // offense/defense summaries. Future projections cannot advance coverage.
      const { loadMatchupsPageData, recentMatchupsPeriod, RECENT_START_WEEK } = await import("./data/2026-csv.js?v=DH3.90-matchup-ranges");
      const sources = await loadMatchupsPageData();
      if (!Data || sources?.season !== 2026 || !sources.model || !sources.summary || !sources.offenses) throw new Error("The 2026 local matchup data is unavailable.");
      // Build both periods once. The trend renderer keeps the original pair
      // while every other view follows the active period.
      const prepare = ({ model, summary, offenses }) => ({ model,
        analysis: Data.matchupAnalysis(model, summary, {}, offenses) });
      periods.season = prepare(sources);
      const recent = recentMatchupsPeriod(sources);
      if (recent) {
        periods.recent = prepare(recent);
        rangeLabels.recent = `WK${RECENT_START_WEEK}-WK${recent.model.maxWeek}`;
      }
      model = sources.model;
      trend = window.FPARankTrend.create(sources.summary, recent?.summary, rangeLabels.recent, fmt, tick);
      readURL();
      buildPickers();
      $("sourceNotes").textContent = `2026 recorded weekly results and player stats through Week ${model.maxWeek}. ` +
        "Actual scoring, offense averages and schedule difficulty update together when weekly results are updated. BYEs and future projections do not count as games. Tied scores share a rank; averages retain full precision until display.";
      render();
    } catch (error) {
      $("loadError").textContent = `Matchup data could not load: ${error.message}`; $("loadError").hidden = false;
      $("coverage").textContent = "2026 matchup data unavailable"; $("analysis").setAttribute("aria-busy", "false");
    }
  }
  init();
})();
