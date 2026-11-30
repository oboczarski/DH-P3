// Matchup Trends compares two fixed CSV-derived summaries across the league.
// The position and metric select one set of values for the scatter and list.
(() => {
  "use strict";
  if (document.body?.dataset.page !== "matchups") return;
  const { TEAM_NAMES, TEAMS } = window.FPAData;
  const { plotWidth, scatterPlot, scatterLeaders, spreadScatterPoints } = window.FPACharts;
  const logoUrl = team => `assets/NFL-Tags_webp/${team.toLowerCase()}.webp`;
  const logoSize = 22;

  function create(season, recent, rangeLabel, fmt, tick) {
    const chart = document.getElementById("trendChart");
    const heading = chart.closest(".trendPanel").querySelector(".panelHeader > :first-child");
    const referenceHeading = document.querySelector('[data-matchups-area="comparison"] .panelHeader > :first-child');
    const note = document.getElementById("trendNote");
    const table = document.getElementById("trendTable");
    const counts = document.getElementById("trendCounts");
    const expand = document.getElementById("expandTrend");
    const dialog = document.getElementById("trendDialog");
    const dialogScope = document.getElementById("trendDialogScope");
    const dialogTables = document.getElementById("trendDialogTables");
    const expandedTables = [...dialogTables.querySelectorAll("table")];
    const dialogCounts = document.getElementById("trendDialogCounts");
    const modeButtons = [...document.querySelectorAll("[data-trend-mode]")];
    let position, mode = "rank", rows = [], tableRows = [], sort = null;
    expand.disabled = !recent;

    const displayValue = value => {
      if (!Number.isFinite(value)) return "—";
      return mode === "rank" ? `#${value}` : fmt(value, 1);
    };

    function renderChart() {
      if (!position) return;
      const points = rows.filter(row => row.change !== null).map(row => ({ ...row, x: row.season, y: row.recent }));
      if (!points.length) {
        chart.innerHTML = `<p class="emptyState">${recent ? "No comparable results for this position." : "Recent trends begin after Week 7 is complete."}</p>`;
        note.textContent = "";
        return;
      }
      if (!chart.clientWidth) return;
      const width = plotWidth(chart.clientWidth, getComputedStyle(chart));
      const ranked = mode === "rank", metric = ranked ? "FPA rank" : "FPA · Points/Game";
      const plot = scatterPlot(points, { width, mobile: innerWidth <= 620, ranked, pool: TEAMS.length, tick,
        xTitle: `Regular Season ${metric}`, yTitle: `${rangeLabel} ${metric}`,
        aboveLabel: "Declined", belowLabel: "Improved" });

      // The logo is the only marker layer. Keep it clear of the edges and
      // retain the reference chart's exact-value leaders in crowded areas.
      const radius = logoSize / 2, inset = ranked ? 0 : radius;
      const markers = spreadScatterPoints(points.map(row => ({ ...row, x: plot.x(row.x), y: plot.y(row.y) })),
        { left: plot.left + inset, right: plot.right - inset, top: plot.top + inset, bottom: plot.bottom - inset },
        { radius, gap: 2, maxOffset: 20 });
      const logos = markers.map(marker => `<g class="trendLogo" transform="translate(${marker.displayX} ${marker.displayY})">
        <title>${TEAM_NAMES[marker.team]} · ${displayValue(marker.season)} → ${displayValue(marker.recent)}</title>
        <image href="${logoUrl(marker.team)}" x="${-radius}" y="${-radius}" width="${logoSize}" height="${logoSize}"/></g>`).join("");
      chart.innerHTML = `<svg viewBox="0 0 ${width} ${plot.height}" role="img" aria-label="${position} ${metric}, Regular Season versus ${rangeLabel}">
        ${plot.content}${scatterLeaders(markers)}${logos}</svg>`;
      note.textContent = ranked ? "Rank 1 allows the fewest points per game · Dashed line shows equal ranks"
        : "PPR points allowed per game · Dashed line shows equal averages";
    }

    function renderTable() {
      if (!recent) return;
      const ranked = mode === "rank";
      const magnitude = Math.max(1, ...rows.map(row => Math.abs(row.change ?? 0)));
      const totals = { improved: 0, steady: 0, declined: 0 };
      tableRows = sortedRows().map(row => {
        // Negative change represents a lower rank or fewer points allowed.
        // The centered track puts improvements on the left in both modes.
        const change = row.change;
        const tone = change === null ? "unavailable" : change < 0 ? "improved" : change > 0 ? "declined" : "steady";
        if (change !== null) totals[tone]++;
        const amount = change === null ? "—" : (ranked ? Math.abs(change) : fmt(Math.abs(change), 1));
        const sign = change < 0 ? (ranked ? "↑ " : "−") : change > 0 ? (ranked ? "↓ " : "+") : "";
        const bar = change ? `<i style="--trend-bar-width:${Math.abs(change) / magnitude * 50}%"></i>` : "";
        return `<tr class="${tone}" role="row">
          <th scope="row" role="rowheader"><span class="trendRowTeam" title="${TEAM_NAMES[row.team]}"><img src="${logoUrl(row.team)}" alt=""><span aria-label="${TEAM_NAMES[row.team]}">${row.team}</span></span></th>
          <td role="cell">${displayValue(row.season)}</td><td class="trendRecentValue" role="cell">${displayValue(row.recent)}</td>
          <td role="cell"><span class="trendRowChange"><span class="trendMeter" aria-hidden="true">${bar}</span><strong>${sign}${amount}</strong></span></td>
        </tr>`;
      });
      counts.innerHTML = Object.entries(totals).map(([tone, count]) =>
        `<span class="${tone}"><strong>${count}</strong> ${tone}</span>`).join("");
      fillTable(table, tableRows);
      table.tBodies[0].scrollTop = 0;
      if (dialog.open) renderExpanded();
    }

    // The default list already follows the underlying FPA change (negative
    // is improvement). Keep unavailable values below all real results.
    function sortedRows() {
      if (!sort) return rows;
      const { key, step } = sort;
      const direction = step === 1 ? 1 : -1;
      return [...rows].sort((a, b) => {
        if (key === "team") return direction * a.team.localeCompare(b.team);
        const first = a[key], second = b[key];
        if (!Number.isFinite(first)) return Number.isFinite(second) ? 1 : 0;
        if (!Number.isFinite(second)) return -1;
        return direction * (first - second);
      });
    }

    function fillTable(target, lines, compact = false) {
      const changeLabel = mode === "rank" ? "Δ Rank" : compact ? "Δ Pts" : "Δ FPA/G";
      // Use the same completed-week range with one WK prefix in the popup.
      const recentLabel = compact ? rangeLabel.replace("-WK", "-") : rangeLabel;
      const columns = [["team", compact ? "DEF" : "Defense", "Defense"],
        ["season", compact ? "SZN" : "Season", compact ? "SZN (regular season)" : "Season"],
        ["recent", recentLabel, compact ? `${recentLabel} (recent)` : "Recent"], ["change", changeLabel, changeLabel]];
      const order = sort ?? { key: "change", step: 1 };
      const headers = columns.map(([key, label, name]) => {
        const isSorted = order.key === key;
        // Rank gains are displayed as positive places gained. Points show the
        // signed change in FPA, where negative values represent improvement.
        const ascending = (order.step === 1) !== (key === "change" && mode === "rank");
        const ariaSort = isSorted ? ` aria-sort="${ascending ? "ascending" : "descending"}"` : "";
        const arrow = isSorted ? `<span class="trendSortArrow" aria-hidden="true">${ascending ? "▴" : "▾"}</span>` : "";
        return `<th scope="col" role="columnheader"${ariaSort}><button type="button" data-trend-sort="${key}" aria-label="Sort by ${name}">${label}${arrow}</button></th>`;
      });
      target.tHead.innerHTML = `<tr role="row">${headers.join("")}</tr>`;
      target.tBodies[0].innerHTML = lines.join("");
    }

    // Two balanced tables show the entire league in one dialog, in the same
    // order and with the same values as the condensed panel.
    function renderExpanded() {
      const split = Math.ceil(tableRows.length / 2);
      dialogScope.textContent = `${position} · ${mode === "rank" ? "FPA ranks" : "FPA/game"} · ${rangeLabel}`;
      dialogCounts.innerHTML = counts.innerHTML;
      fillTable(expandedTables[0], tableRows.slice(0, split), true);
      fillTable(expandedTables[1], tableRows.slice(split), true);
    }

    // Start a new column at best-first. Since the default is already best
    // change first, its header skips straight to the reverse on the first tap.
    function sortFromHeader(event) {
      const button = event.target.closest("th")?.querySelector("[data-trend-sort]");
      if (!button) return;
      const key = button.dataset.trendSort, target = button.closest("table");
      const step = sort?.key === key ? sort.step + 1 : !sort && key === "change" ? 2 : 1;
      sort = step === 3 ? null : { key, step };
      renderTable();
      target.querySelector(`[data-trend-sort="${key}"]`).focus({ preventScroll: true });
    }

    function render() {
      const metric = mode === "rank" ? "defenseRank" : "avg";
      rows = season.rows.map(row => {
        const fullValue = row.metrics[position][metric];
        const recentValue = recent?.byTeam.get(row.team)?.metrics[position][metric];
        const difference = Number.isFinite(fullValue) && Number.isFinite(recentValue) ? recentValue - fullValue : null;
        // Movement describes the displayed precision, while the plot keeps
        // the unrounded values and exact league ranks.
        const change = difference !== null && mode === "points" ? Number(fmt(difference, 1)) : difference;
        return { team: row.team, season: fullValue, recent: recentValue, change };
      }).sort((a, b) => (a.change ?? Infinity) - (b.change ?? Infinity) || a.team.localeCompare(b.team));
      renderChart();
      renderTable();
    }

    for (const button of modeButtons) button.addEventListener("click", () => {
      if (!position || mode === button.dataset.trendMode) return;
      mode = button.dataset.trendMode;
      modeButtons.forEach(toggle => toggle.setAttribute("aria-pressed", String(toggle === button)));
      render();
    });
    expand.addEventListener("click", () => {
      if (!tableRows.length) return;
      renderExpanded();
      dialog.showModal();
    });
    table.addEventListener("click", sortFromHeader);
    dialogTables.addEventListener("click", sortFromHeader);
    // The different eyebrow text must reserve the same space as the
    // reference so both control groups wrap at the same viewport width.
    const syncHeadingWidth = () => {
      heading.style.minInlineSize = `${referenceHeading.getBoundingClientRect().width}px`;
    };
    syncHeadingWidth();
    new ResizeObserver(syncHeadingWidth).observe(referenceHeading);
    new ResizeObserver(renderChart).observe(chart);
    return { update(selectedPosition) {
      if (position === selectedPosition) return;
      position = selectedPosition;
      render();
    } };
  }
  window.FPARankTrend = { create };
})();
