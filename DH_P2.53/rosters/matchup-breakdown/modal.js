// Rosters-owned defense panel: isolate its renderer, responsive chart geometry,
// tooltips, filters and player expansion in an isolated modal, with no Matchups imports.
import Data from './model.js?v=DH3.72-local-matchups';
import { createMatchupStore, resolveMatchupSelection } from './data.js?v=DH3.72-local-matchups';
import { defenseMetric, rankColor as heatColor, ordinalRank } from './rank-view.js?v=DH3.53f-rosters-matchup-header';

export function createMatchupBreakdown({ onDataChange = () => {}, getPlayerContext = selection => selection,
  getPlayerWeeks = () => [] } = {}) {
  if (document.body?.dataset.page !== 'rosters') throw new Error('Matchup Breakdown belongs to Rosters.');
  const store = createMatchupStore();
  const host = document.createElement('div');
  host.id = 'rosters-matchup-breakdown';
  const root = host.attachShadow({ mode: 'open' });
  document.body.append(host);
  const $ = id => root.getElementById(id);
  const assetUrl = team => new URL(`./assets/NFL-Tags_webp/${team.toLowerCase()}.webp`, import.meta.url).href;
  const POSITIONS = ["QB", "RB", "WR", "TE", "ALL"];
  const COLORS = { QB: "#ffb2d8", RB: "#75e0b7", WR: "#63b0de", TE: "#ab9bff", ALL: "#aabaff" };
  const LABELS = { QB: "quarterbacks", RB: "running backs", WR: "wide receivers", TE: "tight ends", ALL: "all positions" };
  // Both modal defense menus match Matchups' alphabetical AFC/NFC columns at
  // every width; division membership remains local to this independent copy.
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
  const VENUES = { all: "All games", home: "At home", away: "On the road" };
  let pickerRoots = [];
  const state = { team: 'BAL', pos: 'QB', venue: 'all', query: '', hideZero: true,
    playerSort: { key: 'week', direction: 'desc', activeKey: null, step: 0 } };
  let model = null, summary = null, offenses = null, analysis = null, openPicker = null;
  const tooltips = new Map();
  let mountPromise = null, preparationPromise = null, launch = 0, scrollState = null, triggerPlayerId = null;
  let playerSelection = null, playerWeeks = [], navigateBack = null, pendingNavigation = null;
  const images = [];

  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const fmt = (value, digits = 2) => {
    if (!Number.isFinite(value)) return "—";
    // Round to tenths only at display time. Correct binary half-tenth drift
    // (such as 90.1 / 2) consistently for positive and negative averages.
    const rounded = digits === 1 ? Math.sign(value) * Math.round((Math.abs(value) + 1e-9) * 10) / 10 : value;
    return rounded.toFixed(digits);
  };
  const signed = (value, digits = 1) => value === null ? "—" : `${value > 0 ? "+" : ""}${fmt(Math.abs(value) < 1e-9 ? 0 : value, digits)}`;
  const logo = team => team ? `<img src="${assetUrl(team)}" alt="" width="24" height="24">` : "";
  const venueLabel = () => state.venue === "home" ? "Defense at home" : state.venue === "away" ? "Defense away" : "All games";
  const weekLabel = () => model.minWeek === model.maxWeek ? `Week ${model.maxWeek}` : `Weeks ${model.minWeek}–${model.maxWeek}`;
  const comparison = team => analysis.byTeam.get(team || state.team).metrics[state.pos];
  const direction = value => value > 0 ? "is-easy" : value < 0 ? "is-tough" : "";
  const empty = (title, detail) => `<div class="emptyState"><strong>${esc(title)}</strong>${esc(detail)}</div>`;
  // Rosters owns this SOS copy independently. Label the supplied season vRK
  // directly, including venue filters; unavailable ranks have no difficulty.
  const sosLabel = rank => !Number.isInteger(rank) || rank < 1 || rank > 32 ? '—'
    : rank <= 6 ? 'Very Easy' : rank <= 12 ? 'Easy' : rank <= 16 ? 'Average'
    : rank <= 20 ? 'Average' : rank <= 26 ? 'Hard' : 'Very Hard';

  function pickerLogo(team) {
    const image = `${assetUrl(team)}`;
    return `<span class="teamLogoStack" aria-hidden="true" style="--team-glow:${TEAM_GLOWS[team] || "transparent"}"><img class="teamLogo teamLogoStack__glow" src="${image}" alt=""><img class="teamLogo teamLogoStack__img" src="${image}" alt=""></span>`;
  }
  function buildPickers() {
    for (const root of pickerRoots) {
      const isTeam = root.dataset.pickerKind === "team", label = isTeam ? "Opponent defense" : "Defense venue";
      const conferenceTeams = ["AFC", "NFC"].map(conference => {
        const teams = DIVISIONS.filter(division => division.conf === conference).flatMap(division => division.teams)
          .filter(team => model.defenses.includes(team)).sort();
        return `<div class="teamPickerConference" role="group" aria-label="${conference}">
          <div class="teamPickerConference__title"><img src="${assetUrl(conference)}" alt="">${conference}</div>
          ${teams.map(team => `<button type="button" class="teamOption" role="option" aria-selected="false" tabindex="-1" data-picker-value="${team}" aria-label="${esc(Data.TEAM_NAMES[team])}" title="${esc(Data.TEAM_NAMES[team])}">${pickerLogo(team)}<span class="teamOption__code">${team}</span></button>`).join("")}</div>`;
      }).join("");
      const options = isTeam ? `<div class="teamPickerConferences">${conferenceTeams}</div>` :
        Object.entries(VENUES).map(([value, text]) => `<button type="button" class="teamOption venueOption" role="option" aria-selected="false" tabindex="-1" data-picker-value="${value}">${text}</button>`).join("");
      root.innerHTML = `<button type="button" class="teamPicker__btn" id="${root.id}Btn" data-picker-toggle="${root.id}" aria-haspopup="listbox" aria-expanded="false" aria-controls="${root.id}Panel" aria-label="${label}"><span class="teamPicker__left"></span><span class="teamPicker__chev" aria-hidden="true">▾</span></button><div class="teamPicker__panel" id="${root.id}Panel" popover="manual" role="listbox" aria-label="${label} options">${options}</div>`;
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
    const panel = option.closest(".teamPicker__panel"), box = option.getBoundingClientRect(), bounds = panel.getBoundingClientRect();
    if (box.top < bounds.top + 10) panel.scrollTop -= bounds.top + 10 - box.top;
    else if (box.bottom > bounds.bottom - 10) panel.scrollTop += box.bottom - bounds.bottom + 10;
  }
  function showPicker(root, last = false) {
    closePicker();
    const panel = $(`${root.id}Panel`), button = $(`${root.id}Btn`);
    panel.showPopover(); root.classList.add("is-open"); button.setAttribute("aria-expanded", "true"); openPicker = root;
    const anchor = button.getBoundingClientRect(), padding = 8, gap = 6;
    const viewportWidth = document.documentElement.clientWidth, viewportHeight = innerHeight;
    // The week list stays compact even on tall screens; team pickers retain
    // their existing viewport-based height and placement behavior.
    const heightLimit = root.dataset.pickerKind === 'week' ? 300 : viewportHeight;
    panel.style.maxHeight = `${Math.max(36, Math.min(heightLimit, viewportHeight - padding * 2))}px`;
    const box = panel.getBoundingClientRect();
    panel.style.left = `${Math.max(padding, Math.min(anchor.left, viewportWidth - box.width - padding))}px`;
    const below = viewportHeight - anchor.bottom - gap - padding, above = anchor.top - gap - padding;
    const placeAbove = box.height > below && above > below;
    panel.style.maxHeight = `${Math.max(36, Math.min(heightLimit, placeAbove ? above : below))}px`;
    panel.style.top = `${placeAbove ? Math.max(padding, anchor.top - gap - Math.min(box.height, above)) : anchor.bottom + gap}px`;
    const options = [...panel.querySelectorAll("[data-picker-value]")].filter(option => !option.disabled && option.getClientRects().length);
    const selected = options.find(option => option.getAttribute("aria-selected") === "true");
    focusPickerOption(last ? options.at(-1) : selected || options[0]);
  }
  function pickerKeys(event) {
    const root = event.target.closest("[data-picker-kind]");
    if (!root || (!model && root.dataset.pickerKind !== 'week')) return;
    if (!openPicker && ["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault(); showPicker(root, event.key === "ArrowUp"); return;
    }
    if (openPicker !== root) return;
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closePicker(true); return; }
    if (event.key === "Tab") { closePicker(true); return; }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const options = [...$(`${root.id}Panel`).querySelectorAll("[data-picker-value]")].filter(option => !option.disabled && option.getClientRects().length);
    const index = options.indexOf(host.shadowRoot.activeElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : (index + (event.key === "ArrowUp" ? -1 : 1) + options.length) % options.length;
    focusPickerOption(options[next]);
  }

  // This compact, keyboard-accessible menu changes the launched player's game,
  // independently of the season-to-date defense filters and the source data.
  // Keep BYEs/missing opponents visible but disabled, and preserve a clicked
  // historical game even when no full-season schedule is available.
  function renderPlayerContext(trigger = null) {
    const context = getPlayerContext(playerSelection, trigger);
    const week = Number(context.week), hasWeek = Number.isInteger(week) && week >= 1 && week <= 18;
    const picker = $('breakdownWeek');
    picker.hidden = !hasWeek;
    picker.innerHTML = hasWeek ? `<button type="button" id="breakdownWeekBtn" data-picker-toggle="breakdownWeek" aria-haspopup="listbox" aria-expanded="false" aria-controls="breakdownWeekPanel" aria-label="Matchup week: Week ${week}">(Week ${week})<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button><span class="teamPicker__panel" id="breakdownWeekPanel" popover="manual" role="listbox" aria-label="Choose matchup week">${playerWeeks.map(entry => {
      const available = Boolean(resolveMatchupSelection({ ...playerSelection, ...entry }));
      const selected = entry.week === week;
      return `<button type="button" class="weekOption${selected ? ' is-selected' : ''}" role="option" aria-selected="${selected}" tabindex="-1" data-picker-value="${entry.week}" ${available ? '' : 'disabled'}><span>Week ${entry.week}</span><small>${esc(entry.matchup.opponent || 'Unavailable')}</small></button>`;
    }).join('')}</span>` : '';
    const projection = context.projection;
    const numericProjection = typeof projection === 'number' && Number.isFinite(projection);
    const projectionDisplay = numericProjection ? fmt(projection, 1)
      : /^(?:NA|N\/A)?$/i.test(String(context.projectionDisplay ?? '').trim()) ? '—' : context.projectionDisplay;
    $('breakdownPlayer').innerHTML = `${esc(playerSelection.basePos || playerSelection.pos)} · ${esc(playerSelection.label)} · <span class="breakdownProjectionMatchup">Proj. <strong id="breakdownProjection">${esc(projectionDisplay)}</strong> ${esc(playerSelection.matchup.opponent)}</span>`;
    if (numericProjection && context.projectionColor) $('breakdownProjection').style.color = context.projectionColor;
  }
  function choosePlayerWeek(value) {
    const entry = playerWeeks.find(entry => entry.week === Number(value));
    const selection = entry && { ...playerSelection, ...entry };
    const resolved = selection && resolveMatchupSelection(selection);
    if (!resolved || (model && !model.defenses.includes(resolved.team))) return;
    playerSelection = selection;
    state.team = resolved.team; state.pos = resolved.pos; state.venue = 'all'; state.query = '';
    renderPlayerContext();
    $('breakdownWeekBtn')?.focus({ preventScroll: true });
    render();
  }

  function syncControls() {
    for (const root of pickerRoots) {
      const isTeam = root.dataset.pickerKind === "team", value = isTeam ? state.team : state.venue;
      const button = $(`${root.id}Btn`);
      button.querySelector(".teamPicker__left").innerHTML = isTeam ? `${pickerLogo(value)}<span class="teamPicker__code">${value}</span>` : `<span class="venueMenuLabel">${VENUES[value]}</span>`;
      button.setAttribute("aria-label", isTeam ? `Opponent defense: ${Data.TEAM_NAMES[value]}` : `Defense venue: ${venueLabel()}`);
      root.querySelectorAll("[data-picker-value]").forEach(option => {
        const selected = option.dataset.pickerValue === value;
        option.classList.toggle("is-selected", selected); option.setAttribute("aria-selected", String(selected));
      });
    }
    root.querySelectorAll("[data-position]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.position === state.pos)));
    host.style.setProperty("--position", COLORS[state.pos]);
  }
  function render() {
    if (!model) return;
    analysis = store.analysis(state.venue);
    syncControls(); tooltips.clear(); hideTooltip();
    $('scopeNote').textContent = `Season to date · ${weekLabel()}`;
    renderProfile(); renderWeekly(); renderPlayers();
    $('analysis').setAttribute('aria-busy', 'false');
  }
  // These labels describe the displayed defense-strength rank (1 toughest,
  // 32 easiest), independently of the season SOS labels and source rank order.
  function rankLabel(rank) {
    if (!Number.isInteger(rank) || rank < 1 || rank > 32) return '—';
    return rank <= 6 ? 'Brutal' : rank <= 12 ? 'Tough' : rank <= 16 ? 'Moderate'
      : rank <= 20 ? 'Favorable' : rank <= 26 ? 'Great' : 'Prime';
  }

  function renderProfile() {
    const c = comparison(), stat = defenseMetric(c.actual);
    $("defenseLogo").innerHTML = logo(state.team);
    $("defenseTitle").textContent = Data.TEAM_NAMES[state.team];
    $("defenseSubtitle").textContent = `vs. ${LABELS[state.pos]} · ${venueLabel()}`;
    $("selectedPosition").textContent = state.pos; $("selectedPosition").dataset.pos = state.pos;
    // The heading and RANK card use the same displayed defense rank under
    // every position/venue filter. The shared calculator supplies direct strength ranks.
    $("defenseRank").textContent = `${ordinalRank(stat.rank)} vs.`;
    $("defenseRank").title = `Defense rank vs. ${LABELS[state.pos]} · ${venueLabel()} · Rank 1 = best defense / fewest FPA per game`;
    // Keep the defense heading's conditional color identical to the RANK
    // metric as position/venue filters change, including unavailable ranks.
    $("defenseRank").style.color = heatColor(stat);
    // Summary copy controls its own case; the percent unit is sized separately.
    const deltaValue = c.deltaPct !== null ? `${signed(c.deltaPct)}<span class="metricPercent">%</span>` : signed(c.delta, 2);
    // SOS retains the positional season vRK and its low-rank/easy colors.
    // Defense-strength display conversion never reverses this schedule rank.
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
    // Stable card IDs let each metric's labels, values and notes be styled
    // independently in the stylesheet's mobile and desktop sections.
    // Defense rank leads the summary in reading order at every breakpoint.
    $("metrics").innerHTML = `
      <div class="metric" id="rankMetric"><div class="metricLabel" title="Defense rank: 1 = best defense / fewest FPA per game">RANK</div><div class="metricValue" style="color:${heatColor(stat)}">${stat.rank ?? "—"}${stat.rank === null ? "" : `<small>/ ${stat.pool}</small>`}</div><div class="metricSub">${rankLabel(stat.rank)}</div></div>
      <div class="metric" id="actualMetric"><div class="metricLabel">FPA / G</div><div class="metricValue" style="color:${actualColor}">${fmt(stat.avg, 1)}</div><div class="metricSub"><span class="metricDesktop">${fmt(stat.total)} total</span><span class="metricMobile">${fmt(stat.total, 1)} total</span></div></div>
      <div class="metric" id="expectedMetric"><div class="metricLabel">OPP AVG PPG</div><div class="metricValue" style="color:${expectedColor}">${fmt(c.expectedAvg, 1)}</div><div class="metricSub">${fmt(c.expectedTotal, 1)} total</div></div>
      <div class="metric" id="deltaMetric"><div class="metricLabel">vs OPP AVG</div><div class="metricValue ${direction(c.delta)}">${deltaValue}</div><div class="metricSub">${c.delta === null ? "Comparison unavailable" : `${signed(c.delta, 2)} points`}</div></div>
      <div class="metric metric--sos" id="sosMetric" title="Season-to-date strength of opponents already faced vs. ${LABELS[state.pos]}. Opponent offense scoring: 1 = easiest schedule, 32 = toughest. Applies to all games."><div class="metricLabel">SOS RK</div><div class="metricValue" style="color:${sosColor}">${c.sosRank ?? "—"}${c.sosRank === null ? "" : `<small>/ ${Data.TEAMS.length}</small>`}</div><div class="metricSub">${sosLabel(c.sosRank)}</div></div>`;
  }
  function width(id) {
    const element = $(id), style = getComputedStyle(element);
    return Math.max(260, Math.round((element.clientWidth || 500) - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)));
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
  const frame = (W, H, label, content) => `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="group" aria-label="${esc(label)}">${content}</svg>`;

  // Each opponent's positional scoring average supplies its weekly expected line.
  function renderWeekly() {
    const entries = comparison().entries;
    // Rosters' mobile and desktop CSS independently control the horizontal
    // gutters. Both pin the original 196px SVG height: widening the mobile
    // track must never scale it taller. Chips keep the chart's exact x slots.
    const timeline = $("weeklyTimelineContent");
    timeline.style.setProperty("--weekly-week-count", Math.max(1, entries.length));
    const chartStyle = getComputedStyle($("weeklyChart"));
    const setting = (name, fallback) => {
      const value = Number.parseFloat(chartStyle.getPropertyValue(name));
      return Number.isFinite(value) ? value : fallback;
    };
    const bounds = scale(entries.flatMap(entry => [entry.actual, entry.expected]));
    const axisLabelGap = setting('--weekly-label-gap', 6);
    // Measure the current tick text so tight mobile gutters also fit negative
    // or three-digit scores. Only width changes; vertical plot bounds stay put.
    const measure = document.createElement('canvas').getContext('2d');
    measure.font = `9px ${chartStyle.fontFamily}`;
    const widestTick = Math.max(...bounds.ticks.map(value => measure.measureText(tick(value, bounds)).width));
    const left = Math.max(setting('--weekly-axis-inset', 31), Math.ceil(widestTick) + axisLabelGap + setting('--weekly-label-edge', 1));
    const W = width("weeklyChart"), H = setting('--weekly-chart-height', 196), right = W - setting('--weekly-right-inset', 9), top = 22, bottom = H - 19;
    timeline.style.setProperty("--weekly-plot-left", `${left / W * 100}%`);
    timeline.style.setProperty("--weekly-plot-right", `${(W - right) / W * 100}%`);
    $("weeklyMatchups").innerHTML = entries.map(entry => {
      const opponent = entry.offense ? `${entry.venue === "home" ? "vs" : "@"} ${entry.offense}` : "Offense unknown";
      const label = esc(`Week ${entry.week}: ${opponent}`);
      return `<div class="weekMatchup" role="group" aria-label="${label}" title="${label}"><span class="weekOpponentStack"><span class="weekOpponent">${esc(opponent)}</span>${logo(entry.offense)}</span></div>`;
    }).join("");
    if (!entries.some(entry => entry.actual !== null)) { $("weeklyChart").innerHTML = empty("No recorded games", "Choose another defense venue or position."); return; }
    const y = value => bottom - (value - bounds.low) / (bounds.high - bounds.low) * (bottom - top);
    const slot = (right - left) / entries.length, x = index => left + slot * (index + .5);
    // Widen the modal's weekly FPA bars by one-third within the existing slots and width cap.
    const barWidth = Math.min(49, slot * .4 * (4 / 3));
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
      tooltips.set(key, `<strong>${state.team} vs. ${state.pos} · Week ${entry.week}</strong><br>Actual: ${fmt(entry.actual)} PPR points<br>Expected: ${fmt(entry.expected, 1)} · ${entry.offense || "Opponent"} season average<br>Offense rank: ${entry.offenseRank === null ? "—" : `#${entry.offenseRank}`}<br><span class="tooltipMuted">${entry.venue === "home" ? "Defense at home" : "Defense away"}</span>`);
      if (entry.actual !== null) {
        const labelY = entry.actual >= 0 ? Math.max(0, y(entry.actual) - 7) : Math.min(bottom - 6, y(entry.actual) + 13);
        content += `<g class="chartPoint" role="img" tabindex="0" data-tooltip="${key}" aria-label="Week ${entry.week}: ${fmt(entry.actual)} actual, ${fmt(entry.expected, 1)} expected ${state.pos} points"><rect x="${x(i) - barWidth / 2}" y="${Math.min(y(0), y(entry.actual))}" width="${barWidth}" height="${Math.max(2, Math.abs(y(entry.actual) - y(0)))}" rx="4" fill="url(#weekly-bar)"/></g>`;
        labels += `<text class="chartValue" x="${x(i)}" y="${labelY}" text-anchor="middle">${fmt(entry.actual, 1)}</text>`;
      }
      const delta = entry.actual !== null && entry.expected !== null ? entry.actual - entry.expected : 0;
      const expectedFill = delta > 1e-9 ? "#8af7ffb5" : delta < -1e-9 ? "#e3b3ffa8" : "#aabaff";
      if (entry.expected !== null) content += `<circle class="chartPoint" cx="${x(i)}" cy="${y(entry.expected)}" r="3" style="fill:${expectedFill}" tabindex="0" role="img" data-tooltip="${key}" aria-label="${entry.offense || "Opponent"} expected Week ${entry.week} ${state.pos}: ${fmt(entry.expected, 1)} points"/>`;
      // Minimum slot widths keep every tick legible, even after ten weeks.
      content += `<text x="${x(i)}" y="${bottom + 14}" text-anchor="middle">W${entry.week}</text>`;
    });
    // SVG paint order puts this unfiltered label layer above bars, lines and dots.
    content += `<g class="weeklyDataLabels" aria-hidden="true" pointer-events="none">${labels}</g>`;
    $("weeklyChart").innerHTML = frame(W, H, `${state.team} ${state.pos}: actual weekly totals versus opposing offense averages`, content);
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
  function selectedPlayers() {
    const getters = { week: row => row.week, player: row => row.player, team: row => row.playerTeam || "", vs: playerLocation, pts: row => row.cents };
    const sort = state.playerSort;
    const getter = getters[sort.key] || (row => row.stats?.[sort.key] ?? null);
    return Data.selectResults(model, { team: state.team, pos: state.pos, venue: state.venue, query: state.query, hideZero: state.hideZero, minPoints: state.hideZero ? 1 : null }).sort((a, b) => {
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
    return `<caption class="srOnly">${state.pos} recorded player scores and weekly stats against ${state.team}, ${weekLabel()}, ${venueLabel()}</caption><thead><tr>${head}</tr></thead><tbody>${body}</tbody>`;
  }
  function renderPlayers() {
    const rows = selectedPlayers(), total = rows.reduce((sum, row) => sum + row.cents, 0) / 100;
    $("playerScope").textContent = `${state.pos} · vs ${state.team}`;
    for (const id of ["playerSearch", "expandedSearch"]) if ($(id).value !== state.query) $(id).value = state.query;
    for (const id of ["hideZero", "expandedHideZero"]) $(id).checked = state.hideZero;
    $("playerTable").innerHTML = playersTable(rows);
    $("expandedSubtitle").textContent = `${Data.TEAM_NAMES[state.team]} defense vs. ${LABELS[state.pos]} · ${venueLabel()}`;
    if ($("playersDialog").open) $("expandedTable").innerHTML = playersTable(rows);
    const label = `${rows.length} player record${rows.length === 1 ? "" : "s"}${state.hideZero ? " · scores below 1 hidden" : ""}${model.playerStatsError ? " · weekly stats unavailable" : ""}`;
    $("playerCount").textContent = label; $("expandedCount").textContent = label;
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
  }

  function closeOnBackdrop(event, dialog) {
    const box = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)) dialog.close();
  }
  function bindEvents() {
    for (const id of ['playerSearch', 'expandedSearch']) $(id).addEventListener('input', event => {
      if (model) { state.query = event.target.value; renderPlayers(); }
    });
    for (const id of ['hideZero', 'expandedHideZero']) $(id).addEventListener('change', event => {
      if (model) { state.hideZero = event.target.checked; renderPlayers(); }
    });
    $('expandPlayers').addEventListener('click', () => {
      if (!model) return;
      closePicker(); hideTooltip(); $('playersDialog').showModal(); renderPlayers();
    });
    $('playersDialog').addEventListener('close', () => { closePicker(); hideTooltip(); });
    for (const id of ['playersDialog', 'breakdownDialog']) {
      const dialog = $(id);
      dialog.addEventListener('cancel', event => {
        hideTooltip();
        if (openPicker) { event.preventDefault(); closePicker(true); }
      });
      dialog.addEventListener('click', event => closeOnBackdrop(event, dialog));
    }
    $('breakdownDialog').addEventListener('close', () => {
      launch++; closePicker(); hideTooltip();
      if ($('playersDialog').open) $('playersDialog').close();
      // Native dialog traps focus. Restore the prior scroll locks, including
      // any lock held by another Rosters modal, rather than resetting blindly.
      if (scrollState) {
        document.documentElement.style.overflow = scrollState.html;
        document.body.style.overflow = scrollState.body;
        scrollState = null;
      }
      // Weekly Game Logs keeps its clicked tag; Start/Sit may rebuild its
      // preview during loading, so retain the player-ID fallback for that entry.
      const trigger = returnTrigger?.isConnected ? returnTrigger : [...document.querySelectorAll('[data-start-sit-matchup-id]')]
        .find(button => button.dataset.startSitMatchupId === triggerPlayerId);
      trigger?.focus({ preventScroll: true });
      returnTrigger = null;
      // Navigate only after native close restores focus/scroll locks. This
      // keeps Team/Performance/Consistency actions in their original owner.
      const panel = pendingNavigation, navigate = navigateBack;
      pendingNavigation = null; navigateBack = null;
      if (panel) navigate?.(panel);
    });
    // Listen only inside this panel's shadow root. Its original data-position,
    // picker and sorting attributes cannot trigger another Rosters feature.
    root.addEventListener('click', event => {
      if (openPicker && !openPicker.contains(event.target)) closePicker();
      const target = event.target.closest('button');
      if (!target) return;
      if (target.hasAttribute('data-close-breakdown')) { close(); return; }
      if (target.hasAttribute('data-close-dialog')) { $('playersDialog').close(); return; }
      if (target.hasAttribute('data-retry-load')) { prepare().catch(() => {}); return; }
      if (target.dataset.gamelogsPanel) {
        if (target.dataset.gamelogsPanel !== 'matchups') { pendingNavigation = target.dataset.gamelogsPanel; close(); }
        return;
      }
      if (!model && target.closest('[data-picker-kind]')?.dataset.pickerKind !== 'week') return;
      if (target.dataset.pickerToggle) {
        const picker = $(target.dataset.pickerToggle);
        if (openPicker === picker) closePicker(true); else showPicker(picker);
      } else if (target.dataset.pickerValue) {
        const picker = target.closest('[data-picker-kind]'), value = target.dataset.pickerValue;
        closePicker(true);
        if (picker.dataset.pickerKind === 'week') choosePlayerWeek(value);
        else if (picker.dataset.pickerKind === 'team') choose(value);
        else { state.venue = value; render(); }
      } else if (target.dataset.position) choose(state.team, target.dataset.position);
      else if (target.dataset.playerSort) {
        const key = target.dataset.playerSort;
        cyclePlayerSort(key); renderPlayers();
      } else if (target.hasAttribute('data-clear-search')) { state.query = ''; state.hideZero = false; renderPlayers(); }
    });
    root.addEventListener('keydown', event => {
      pickerKeys(event);
      if (event.key === 'Escape') hideTooltip();
      // Escape belongs to the top native dialog; existing player/comparison
      // modal handlers must not also close an underlying Rosters surface.
      if ($('breakdownDialog').open) event.stopPropagation();
    });
    root.addEventListener('pointerover', event => { const target = event.target.closest('[data-tooltip]'); if (target) showTooltip(target, event); });
    root.addEventListener('pointerout', event => {
      if (event.target.closest('[data-tooltip]') && !event.relatedTarget?.closest?.('[data-tooltip]')) hideTooltip();
    });
    root.addEventListener('focusin', event => { const target = event.target.closest('[data-tooltip]'); if (target) showTooltip(target); else hideTooltip(); });
    root.addEventListener('scroll', event => {
      hideTooltip();
      if (openPicker && !$(`${openPicker.id}Panel`).contains(event.target)) closePicker();
    }, true);
    let resizeTimer;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer); closePicker(); hideTooltip();
      resizeTimer = setTimeout(() => { if (model && $('breakdownDialog').open) renderWeekly(); }, 120);
    });
    if (document.fonts?.ready) document.fonts.ready.then(() => {
      if (model && $('breakdownDialog').open) renderWeekly();
    });
  }

  function mount() {
    if (mountPromise) return mountPromise;
    mountPromise = (async () => {
      const response = await fetch(new URL('./panel.html?v=DH3.63-gamelogs-matchups', import.meta.url));
      if (!response.ok) throw new Error(`Matchup panel could not load (${response.status}).`);
      root.innerHTML = await response.text();
      // One Rosters-owned stylesheet contains independent MOBILE and DESKTOP
      // sections, with separate selectors for each modal area in both sections.
      const stylesheet = document.createElement('link');
      stylesheet.rel = 'stylesheet';
      stylesheet.href = new URL('./matchup-brkdwn.css?v=DH3.81-mobile-week-spacing', import.meta.url).href;
      const styled = new Promise((resolve, reject) => {
        stylesheet.onload = resolve;
        stylesheet.onerror = () => reject(new Error('Matchup panel styling could not load.'));
      });
      root.prepend(stylesheet);
      // Match the original panel's Google Sans Flex without changing Rosters'
      // existing font variable or importing the Matchups document stylesheet.
      if (!document.getElementById('rosters-matchup-font')) {
        const font = document.createElement('link');
        font.id = 'rosters-matchup-font'; font.rel = 'stylesheet';
        font.href = 'https://fonts.googleapis.com/css2?family=Google+Sans+Flex:opsz,slnt,wdth,wght,GRAD,ROND@6..144,-10..0,25..151,1..1000,0..100,0..100&display=swap';
        document.head.append(font);
      }
      await styled;
      pickerRoots = [...root.querySelectorAll('[data-picker-kind]')].filter(picker => picker.dataset.pickerKind !== 'week');
      bindEvents();
    })().catch(error => { mountPromise = null; throw error; });
    return mountPromise;
  }

  function showLoading() {
    if (!$('loadStatus')) return;
    $('loadStatus').hidden = false;
    $('loadError').hidden = true;
    root.querySelector('[data-retry-load]').hidden = true;
    $('analysis').setAttribute('aria-busy', 'true');
  }
  function prepare() {
    if (preparationPromise) return preparationPromise;
    // The Start/Sit handler calls this before awaiting projections. Mounting,
    // fresh sheet reads, parsing and all three venue analyses run in advance.
    showLoading();
    preparationPromise = Promise.all([mount(), store.prepare()]).then(([, snapshot]) => {
      const firstLoad = !model;
      ({ model, summary, offenses } = snapshot);
      if (firstLoad) {
        buildPickers();
        // Picker markup starts loading every copied team logo in the background.
        // Preload any images needed by the weekly/result rows as well.
        for (const team of model.defenses) {
          const image = new Image(); image.src = assetUrl(team); images.push(image);
        }
      }
      $('loadStatus').hidden = true; $('loadError').hidden = true;
      root.querySelector('[data-retry-load]').hidden = true;
      $('analysis').hidden = false;
      if ($('breakdownDialog').open) render();
      onDataChange();
      return snapshot;
    }).catch(error => {
      if ($('loadError')) {
        $('loadStatus').hidden = true;
        $('loadError').textContent = `Matchup data could not load: ${error.message}`;
        $('loadError').hidden = false;
        root.querySelector('[data-retry-load]').hidden = false;
        $('analysis').hidden = true;
        $('analysis').setAttribute('aria-busy', 'false');
      }
      onDataChange();
      throw error;
    }).finally(() => { preparationPromise = null; });
    onDataChange();
    return preparationPromise;
  }

  let returnTrigger = null;
  async function open(selection, trigger, { navigation = null, onNavigate = null, isCurrent = () => true } = {}) {
    const resolved = resolveMatchupSelection(selection);
    if (!resolved) throw new Error('No opponent defense is available for this player.');
    const request = ++launch;
    await mount();
    if (request !== launch || !isCurrent()) return;
    // The panel can now launch from either a Start/Sit preview or a weekly
    // opponent tag. Do not reopen over an entry removed while mounting assets.
    if (navigation && (!trigger?.isConnected
      || trigger.closest('#game-logs-modal')?.classList.contains('hidden'))) return;
    returnTrigger = trigger;
    closePicker(); hideTooltip();
    // Every entry starts with that player's defense/position. Table search and
    // venue changes remain modal-local and never alter projections or selection.
    state.team = resolved.team; state.pos = resolved.pos; state.venue = 'all';
    state.query = ''; state.hideZero = true; state.playerSort = { key: 'week', direction: 'desc', activeKey: null, step: 0 };
    triggerPlayerId = trigger?.hasAttribute('data-start-sit-matchup-id') ? String(selection.id) : null;
    playerSelection = { ...selection, basePos: resolved.pos, week: getPlayerContext(selection, trigger).week };
    playerWeeks = getPlayerWeeks(playerSelection).map(entry => entry.week === playerSelection.week
      ? { ...entry, matchup: selection.matchup } : entry);
    if (!playerWeeks.some(entry => entry.week === playerSelection.week)) playerWeeks.push({ week: playerSelection.week, matchup: selection.matchup });
    playerWeeks.sort((a, b) => a.week - b.week);
    renderPlayerContext(trigger);
    const dialog = $('breakdownDialog');
    // Copy only the six dock buttons into this native dialog's focus scope.
    // The independent Start/Sit launch explicitly clears all Game Logs chrome.
    const dock = $('breakdownNavigation');
    dock.replaceChildren(); dock.hidden = !navigation;
    dialog.toggleAttribute('data-gamelogs', Boolean(navigation));
    navigateBack = onNavigate; pendingNavigation = null;
    if (navigation) {
      const copy = navigation.cloneNode(true);
      copy.querySelectorAll('[data-gamelogs-panel]').forEach(button => {
        const active = button.dataset.gamelogsPanel === 'matchups';
        button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active));
        button.removeAttribute('aria-controls');
      });
      dock.append(copy);
    }
    if (!dialog.open) {
      scrollState = { html: document.documentElement.style.overflow, body: document.body.style.overflow };
      dialog.showModal();
      document.documentElement.style.overflow = 'hidden'; document.body.style.overflow = 'hidden';
    }
    if (model) render();
    else {
      showLoading();
      // A user can open while background loading is still in flight. Reuse that
      // promise and keep the dialog responsive; no duplicate requests or stale data.
      prepare().catch(() => {});
    }
    trigger?.blur();
  }
  function close() {
    launch++;
    if ($('playersDialog')?.open) $('playersDialog').close();
    if ($('breakdownDialog')?.open) $('breakdownDialog').close();
  }
  return { prepare, open, close, canOpen: selection => Boolean(resolveMatchupSelection(selection)),
    preview: selection => store.preview(selection),
    get status() { return store.status; } };
}
