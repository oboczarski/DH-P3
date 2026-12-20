import { MAX_COMPARISON_PLAYERS, formatComparisonValue, getPlayerName, normalizePlayerSearchText, toFiniteNumber } from "./comparisonStats.js?v=DH3.87-compare-groups";
import { getWeeklyPlayerAccentColor } from "./comparisonChartOptions.js?v=DH3.89-compare-weekly-alignment";

const POSITION_FILTERS = Object.freeze([
  { key: "all", label: "All" },
  { key: "QB", label: "QB" },
  { key: "RB", label: "RB" },
  { key: "WR", label: "WR" },
  { key: "TE", label: "TE" },
  { key: "FLX", label: "FLX" },
]);

function cx(...classes) {
  return classes.filter(Boolean).join(" ");
}

function getInitialSelectedIds(payload) {
  return Array.isArray(payload?.defaults?.selectedPlayerIds)
    ? payload.defaults.selectedPlayerIds.slice(0, MAX_COMPARISON_PLAYERS)
    : [];
}

function getSelectedPlayers(playersById, selectedIds) {
  return selectedIds
    .map((id) => playersById.get(id))
    .filter(Boolean);
}

function playerMatchesQuery(player, query) {
  if (!query) {
    return true;
  }
  return (player.searchText || normalizePlayerSearchText(player)).includes(query);
}

function playerMatchesPositionFilter(player, positionFilter) {
  const pos = String(player?.pos || "").trim().toUpperCase();
  if (!positionFilter || positionFilter === "all") {
    return true;
  }
  if (positionFilter === "FLX") {
    return pos === "RB" || pos === "WR" || pos === "TE";
  }
  return pos === positionFilter;
}

function sortSearchResults(left, right) {
  // Compare picker browsing: list the active format's highest KTC values first,
  // put missing values last, and keep equal values in name order on selection.
  const leftKtc = toFiniteNumber(left.ktc) ?? -Infinity;
  const rightKtc = toFiniteNumber(right.ktc) ?? -Infinity;
  if (leftKtc !== rightKtc) {
    return rightKtc - leftKtc;
  }
  return getPlayerName(left).localeCompare(getPlayerName(right));
}

function getSearchResults(players, query, positionFilter) {
  const normalizedQuery = query.trim().toLowerCase();
  return players
    .filter((player) => playerMatchesPositionFilter(player, positionFilter))
    .filter((player) => playerMatchesQuery(player, normalizedQuery))
    .sort(sortSearchResults);
}

export function createDataHubComparisonModal(React, comparisonReport) {
  const { createElement: h, useEffect, useLayoutEffect, useMemo, useRef, useState } = React;

  function ChevronDownIcon({ className }) {
    return h(
      "svg",
      {
        className,
        viewBox: "0 0 20 20",
        fill: "none",
        "aria-hidden": "true",
        focusable: "false",
      },
      h("path", {
        d: "M5.5 7.5 10 12l4.5-4.5",
        stroke: "currentColor",
        strokeWidth: "2",
        strokeLinecap: "round",
        strokeLinejoin: "round",
      }),
    );
  }

  function SearchIcon({ className }) {
    return h(
      "svg",
      {
        className,
        viewBox: "0 0 20 20",
        fill: "none",
        "aria-hidden": "true",
        focusable: "false",
      },
      h("path", {
        d: "m14.25 14.25 2.25 2.25M8.75 15.25a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13Z",
        stroke: "currentColor",
        strokeWidth: "1.9",
        strokeLinecap: "round",
        strokeLinejoin: "round",
      }),
    );
  }

  function EmptyCompareArtwork() {
    return h(
      "svg",
      {
        className: "dh-compare-empty__artwork",
        viewBox: "0 0 760 360",
        fill: "none",
        "aria-hidden": "true",
        focusable: "false",
      },
      h("g", { className: "dh-compare-empty__orbits" },
        h("circle", { cx: 380, cy: 180, r: 158 }),
        h("circle", { cx: 380, cy: 180, r: 126, strokeDasharray: "2 10" }),
        h("path", { d: "M222 180a158 158 0 0 1 158-158M538 180a158 158 0 0 1-158 158", className: "dh-compare-empty__orbit-arc" }),
      ),
      h("path", { className: "dh-compare-empty__connector", d: "M68 180H692M380 12V348", strokeDasharray: "3 8" }),
      [
        { x: 214, label: "PLAYER ONE", side: "one" },
        { x: 546, label: "PLAYER TWO", side: "two" },
      ].map(({ x, label, side }) => h(
        "g",
        { key: side, className: `dh-compare-empty__contender dh-compare-empty__contender--${side}`, transform: `translate(${x} 180)` },
        h("circle", { className: "dh-compare-empty__radar-halo", r: 120 }),
        [1, 0.72, 0.44].map((scale) => h("path", {
          key: scale,
          className: "dh-compare-empty__radar-ring",
          d: "M0-105 91-52.5 91 52.5 0 105-91 52.5-91-52.5Z",
          transform: `scale(${scale})`,
        })),
        h("path", { className: "dh-compare-empty__radar-axis", d: "M0-105V105M-91-52.5 91 52.5M-91 52.5 91-52.5" }),
        h("path", { className: "dh-compare-empty__radar-edge", d: "M0-105 91-52.5V52.5" }),
        h("circle", { className: "dh-compare-empty__radar-node", cy: -105, r: 4 }),
        h("circle", { className: "dh-compare-empty__radar-node", cx: 91, cy: 52.5, r: 4 }),
        h("circle", { className: "dh-compare-empty__slot-core", r: 25 }),
        h("path", { className: "dh-compare-empty__plus", d: "M-9 0H9M0-9V9" }),
        h("text", { className: "dh-compare-empty__player-label", x: 0, y: 146, textAnchor: "middle" }, label),
      )),
      h("circle", { className: "dh-compare-empty__versus-ring", cx: 380, cy: 180, r: 48 }),
      h("circle", { className: "dh-compare-empty__versus-core", cx: 380, cy: 180, r: 37 }),
      h("text", { className: "dh-compare-empty__versus", x: 380, y: 189, textAnchor: "middle" }, "VS"),
    );
  }

  function PlayerChip({ player, color, onRemove }) {
    return h(
      "span",
      {
        className: "dh-compare-player-chip",
        style: { "--compare-player-color": color },
      },
      h("span", { className: "dh-compare-player-chip__dot", "aria-hidden": "true" }),
      player.teamLogoSrc
        ? h("img", {
          className: "dh-compare-player-chip__logo",
          src: player.teamLogoSrc,
          alt: "",
          loading: "eager",
        })
        : null,
      h("span", { className: "dh-compare-player-chip__name", title: getPlayerName(player) }, getPlayerName(player)),
      h("span", { className: "dh-compare-player-chip__pos" }, player.pos || "FA"),
      h(
        "button",
        {
          type: "button",
          className: "dh-compare-player-chip__remove",
          "aria-label": `Remove ${getPlayerName(player)}`,
          onClick: () => onRemove(player.id),
        },
        "×",
      ),
    );
  }

  function PlayerSearchOption({ player, selected, disabled, active, onToggle }) {
    return h(
      "button",
      {
        type: "button",
        role: "option",
        "aria-selected": String(selected),
        "aria-disabled": String(disabled),
        className: cx(
          "dh-compare-search-option",
          selected && "is-selected",
          disabled && "is-disabled",
        ),
        // Player selector state:
        // keyboard focus is kept for Enter selection, but it no longer borrows
        // selected-row styling when filters reorder the visible option list.
        "data-keyboard-active": active ? "true" : undefined,
        disabled,
        onClick: () => onToggle(player.id),
      },
      h(
        "span",
        { className: "dh-compare-search-option__main" },
        h(
          "span",
          { className: "dh-compare-search-option__logo-wrap", "aria-hidden": "true" },
          player.teamLogoSrc
            ? h("img", {
              className: "dh-compare-search-option__logo",
              src: player.teamLogoSrc,
              alt: "",
              loading: "lazy",
            })
            : h("span", { className: "dh-compare-search-option__logo-fallback" }, player.team || "FA"),
        ),
        h(
          "span",
          { className: "dh-compare-search-option__copy" },
          h("span", { className: "dh-compare-search-option__name" }, player.fullName || player.name),
          h("span", { className: "dh-compare-search-option__meta" }, `${player.pos || "FA"} · ${player.team || "FA"}`),
        ),
      ),
      h(
        "span",
        { className: "dh-compare-search-option__stats" },
        h("span", { className: "dh-compare-search-option__fpts" }, formatComparisonValue("fpts", player.fpts, { compact: true })),
        h("span", { className: "dh-compare-search-option__status" }, selected ? "Selected" : (disabled ? `Max ${MAX_COMPARISON_PLAYERS}` : "Add")),
      ),
    );
  }

  function PositionFilters({ activeFilter, onFilterChange, selectedCount, onClearAll, onClose }) {
    return h(
      "div",
      { className: "dh-compare-search-tools" },
      h(
        "div",
        { className: "dh-compare-position-filters", role: "group", "aria-label": "Filter players by position" },
        POSITION_FILTERS.map((filter) => h(
          "button",
          {
            key: filter.key,
            type: "button",
            className: cx("dh-compare-position-filter", filter.key === activeFilter && "is-active"),
            "aria-pressed": String(filter.key === activeFilter),
            onClick: () => onFilterChange(filter.key),
          },
          filter.label,
        )),
      ),
      h(
        "button",
        {
          type: "button",
          className: "dh-compare-search-close",
          "aria-label": "Close player selector",
          onClick: onClose,
        },
        "×",
      ),
      h(
        "button",
        {
          type: "button",
          className: "dh-compare-clear-all",
          disabled: selectedCount === 0,
          onClick: onClearAll,
        },
        "Clear All",
      ),
    );
  }

  function EmptyComparison() {
    return h("section", { className: "dh-compare-chart-shell dh-compare-chart-shell--empty" },
      h("div", { className: "dh-compare-empty" },
        h("div", { className: "dh-compare-empty__panel" },
          h("div", { className: "dh-compare-empty__stage", "aria-hidden": "true" }, h(EmptyCompareArtwork)),
          h("div", { className: "dh-compare-empty__copy" },
            h("strong", { className: "dh-compare-empty__title" }, "Select a player to get started"),
            h("span", { className: "dh-compare-empty__subtitle" },
              h("span", { className: "dh-compare-empty__signal", "aria-hidden": "true" }),
              "Select 2 players to compare",
            ),
          ),
        ),
      ),
    );
  }

  function HeaderIcon({ paths }) {
    return h("svg", { className: "ss-icon", viewBox: "0 0 24 24", fill: "none",
      stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round",
      strokeLinejoin: "round", "aria-hidden": "true" },
    paths.map(path => h("path", { key: path, d: path })));
  }

  function DataHubComparisonModal({ payload, onClose, onViewChange, onGameLogs }) {
    const { players, defaults, season, week } = payload;
    const playersById = useMemo(() => new Map(players.map(player => [player.id, player])), [players]);
    const [selectedIds, setSelectedIds] = useState(() => getInitialSelectedIds(payload));
    const [query, setQuery] = useState(defaults.query || "");
    const [isSearchOpen, setIsSearchOpen] = useState(defaults.isSearchOpen ?? true);
    const [positionFilter, setPositionFilter] = useState(defaults.positionFilter || "all");
    const [activeOptionIndex, setActiveOptionIndex] = useState(0);
    const dialogRef = useRef(null);
    const scrollRef = useRef(null);
    const reportRef = useRef(null);
    const reportViewRef = useRef(defaults.report);
    const searchShellRef = useRef(null);
    const searchMenuRef = useRef(null);
    const pendingMenuScrollRef = useRef(null);
    const selectedPlayers = useMemo(() => getSelectedPlayers(playersById, selectedIds), [playersById, selectedIds]);
    const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
    const isAtMax = selectedIds.length >= MAX_COMPARISON_PLAYERS;
    const searchResults = useMemo(() => getSearchResults(players, query, positionFilter), [players, query, positionFilter]);
    const focusDialogWithoutKeyboard = () => requestAnimationFrame(() => dialogRef.current?.focus({ preventScroll: true }));

    useLayoutEffect(() => {
      // React controls player selection; the shared report owns only the DOM
      // and chart within its mount. Remember the chart and section on swaps.
      const mount = reportRef.current;
      if (!mount) return;
      comparisonReport.renderComparison({
        mount, scroller: scrollRef.current, players: selectedPlayers.map(payload.getReportPlayer),
        week, season, embedded: true, onGameLogs, resumeView: reportViewRef.current,
      });
      return () => {
        reportViewRef.current = comparisonReport.getComparisonView() || reportViewRef.current;
        comparisonReport.disposeComparison();
      };
    }, [selectedPlayers, payload, week, season, onGameLogs]);

    useLayoutEffect(() => {
      scrollRef.current?.scrollTo(0, defaults.scroll || 0);
    }, [defaults.scroll]);

    useLayoutEffect(() => {
      onViewChange?.({ selectedPlayerIds: selectedIds, query, positionFilter, isSearchOpen });
    }, [onViewChange, selectedIds, query, positionFilter, isSearchOpen]);

    useLayoutEffect(() => {
      // While no one is selected, leave the empty-state prompts visible below
      // the dropdown. The same headroom adapts to mobile landscape heights.
      const dialog = dialogRef.current;
      const header = searchShellRef.current?.closest("header");
      const copy = dialog?.querySelector(".dh-compare-empty__copy");
      if (!isSearchOpen || !header || !copy) return;
      const fitMenu = () => {
        const available = copy.getBoundingClientRect().top - header.getBoundingClientRect().bottom - 12;
        dialog.style.setProperty("--compare-empty-menu-space", `${Math.max(90, available)}px`);
      };
      fitMenu();
      const observer = new ResizeObserver(fitMenu);
      [dialog, header, copy].forEach(element => observer.observe(element));
      return () => {
        observer.disconnect();
        dialog.style.removeProperty("--compare-empty-menu-space");
      };
    }, [selectedPlayers.length, isSearchOpen]);

    useLayoutEffect(() => {
      if (isSearchOpen && pendingMenuScrollRef.current !== null && searchMenuRef.current) {
        searchMenuRef.current.scrollTop = pendingMenuScrollRef.current;
      }
      pendingMenuScrollRef.current = null;
    }, [selectedIds, isSearchOpen, query]);

    useEffect(() => {
      // Focus the dialog on open without summoning the mobile keyboard.
      const frame = focusDialogWithoutKeyboard();
      return () => cancelAnimationFrame(frame);
    }, []);

    useEffect(() => {
      const handleKeydown = (event) => {
        const dialog = dialogRef.current;
        if (!dialog || event.defaultPrevented || dialog.closest("[inert]")) return;
        if (event.key === "Tab") {
          const controls = [...dialog.querySelectorAll("button, input, summary, [tabindex='0']")]
            .filter(element => !element.disabled && element.tabIndex >= 0 && element.getClientRects().length);
          const first = controls[0];
          const last = controls.at(-1);
          if (event.shiftKey && [first, dialog].includes(document.activeElement) && last) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last && first) {
            event.preventDefault();
            first.focus();
          }
        } else if (event.key === "Escape") {
          if (isSearchOpen) {
            setIsSearchOpen(false);
            requestAnimationFrame(() => searchShellRef.current?.querySelector(".dh-compare-search__launcher")?.focus());
          } else {
            onClose();
          }
        }
      };
      const handlePointerDown = (event) => {
        if (isSearchOpen && !searchShellRef.current?.contains(event.target)) setIsSearchOpen(false);
      };
      document.addEventListener("keydown", handleKeydown);
      document.addEventListener("pointerdown", handlePointerDown, true);
      return () => {
        document.removeEventListener("keydown", handleKeydown);
        document.removeEventListener("pointerdown", handlePointerDown, true);
      };
    }, [isSearchOpen, onClose]);

    useEffect(() => setActiveOptionIndex(0), [positionFilter, query]);

    const removePlayer = playerId => setSelectedIds(current => current.filter(id => id !== playerId));
    const clearAllPlayers = () => {
      setSelectedIds([]);
      setQuery("");
      setIsSearchOpen(true);
    };
    const togglePlayer = (playerId) => {
      pendingMenuScrollRef.current = searchMenuRef.current?.scrollTop ?? null;
      if (selectedSet.has(playerId)) {
        removePlayer(playerId);
      } else if (!isAtMax) {
        const nextIds = [...selectedIds, playerId];
        setSelectedIds(nextIds);
        if (nextIds.length === MAX_COMPARISON_PLAYERS) {
          setIsSearchOpen(false);
          focusDialogWithoutKeyboard();
        }
      }
      setQuery("");
      setActiveOptionIndex(0);
    };
    const handleInputKeydown = (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActiveOptionIndex(index => Math.max(0, Math.min(searchResults.length - 1, index + step)));
      } else if (event.key === "Enter") {
        event.preventDefault();
        const player = searchResults[activeOptionIndex];
        if (player && (!isAtMax || selectedSet.has(player.id))) togglePlayer(player.id);
      } else if (event.key === "Backspace" && !query && selectedIds.length) {
        removePlayer(selectedIds.at(-1));
      }
    };

    const search = h(
      "div",
      { className: "dh-compare-search", ref: searchShellRef },
      h("div", { className: "dh-compare-search__control" },
        isSearchOpen
          ? [
            h(SearchIcon, { key: "search-icon", className: "dh-compare-search__icon" }),
            h("input", {
              key: "search-input",
              className: "dh-compare-search__input",
              type: "search",
              placeholder: "Search players...",
              value: query,
              "aria-label": "Search players to compare",
              "aria-expanded": "true",
              "aria-controls": "dh-compare-search-results",
              autoComplete: "off",
              onFocus: () => setIsSearchOpen(true),
              onChange: (event) => {
                setQuery(event.target.value);
                setIsSearchOpen(true);
              },
              onKeyDown: handleInputKeydown,
            }),
            h(
              "button",
              {
                key: "search-toggle",
                type: "button",
                className: "dh-compare-search__toggle is-open",
                "aria-label": "Close player search results",
                "aria-controls": "dh-compare-search-results",
                "aria-expanded": "true",
                // Player-search close control:
                // pointer-down stays on the button and never transfers
                // focus to the input, avoiding an accidental keyboard.
                onPointerDown: (event) => event.preventDefault(),
                onClick: () => {
                  setIsSearchOpen(false);
                  focusDialogWithoutKeyboard();
                },
              },
              h(ChevronDownIcon, { className: "dh-compare-search__chevron" }),
            ),
          ]
          : h(
            "button",
            {
              type: "button",
              className: "dh-compare-search__launcher",
              "aria-haspopup": "listbox",
              "aria-expanded": "false",
              "aria-controls": "dh-compare-search-results",
              onClick: () => {
                // Closed player-selector launcher:
                // reveal the current search/toggle UI but preserve
                // button focus until the user explicitly taps search.
                setIsSearchOpen(true);
                focusDialogWithoutKeyboard();
              },
            },
            h(SearchIcon, { className: "dh-compare-search__launcher-icon" }),
            h("span", { className: "dh-compare-search__launcher-label" }, "Player Select / Search"),
            h(ChevronDownIcon, { className: "dh-compare-search__launcher-chevron" }),
          ),
      ),
      isSearchOpen
        ? h(
          "div",
          {
            id: "dh-compare-search-results",
            className: "dh-compare-search__menu",
            ref: searchMenuRef,
            role: "listbox",
            "aria-label": "Player search results",
          },
          h(PositionFilters, {
            activeFilter: positionFilter,
            onFilterChange: setPositionFilter,
            selectedCount: selectedIds.length,
            onClearAll: clearAllPlayers,
            onClose: () => {
              setIsSearchOpen(false);
              focusDialogWithoutKeyboard();
            },
          }),
          searchResults.length
            ? h(
              "div",
              { className: "dh-compare-search__results" },
              searchResults.map((player, index) => {
                const selected = selectedSet.has(player.id);
                const disabled = !selected && isAtMax;
                return h(PlayerSearchOption, {
                  key: player.id,
                  player,
                  selected,
                  disabled,
                  active: index === activeOptionIndex,
                  onToggle: togglePlayer,
                });
              }),
            )
            : h("div", { className: "dh-compare-search__empty" }, "No matching players"),
          isAtMax
            ? h("div", { className: "dh-compare-search__limit" }, `Max ${MAX_COMPARISON_PLAYERS} active players`)
            : null,
        )
        : null,
    );

    const chips = selectedPlayers.map((player, index) => h(PlayerChip, {
      key: player.id, player, color: getWeeklyPlayerAccentColor(selectedPlayers, index), onRemove: removePlayer,
    }));
    return h(
      "div", { className: "dh-compare-modal dh-compare-modal--report" },
      h("div", { className: "dh-compare-modal__overlay", "aria-hidden": "true", onClick: onClose }),
      h("section", {
        className: cx("dh-compare-modal__dialog", !selectedPlayers.length && "dh-compare-modal__dialog--empty"),
        ref: dialogRef, role: "dialog", "aria-modal": "true", "aria-labelledby": "dh-compare-title", tabIndex: -1,
      }, h("div", { className: "ss-dashboard dh-compare-shell", "data-ss-theme": "dm" },
        h("header", { className: "ss-dashboard-header" },
          h("span", { className: "ss-app-mark" },
            h(HeaderIcon, { paths: ["m12 3 9 5-9 5-9-5 9-5Z", "m3 12 9 5 9-5M3 16l9 5 9-5"] }),
          ),
          h("div", { className: "dh-compare-heading" },
            h("div", { className: "dh-compare-kicker" },
              h("span", { className: "ss-eyebrow" }, "PLAYER COMPARISON"),
              h("span", { className: "ss-season-pill" }, season),
            ),
            h("h1", { id: "dh-compare-title" }, "Head to Head"),
          ),
          search,
          h("button", { className: "ss-dashboard-close ss-icon-button", type: "button",
            "aria-label": "Close comparison", onClick: onClose },
          h(HeaderIcon, { paths: ["m6 6 12 12M6 18 18 6"] })),
        ),
        h("div", { className: "dh-compare-body ss-dashboard-scroll", ref: scrollRef, tabIndex: 0,
          role: "region", "aria-label": "Comparison results" },
        selectedPlayers.length ? [
          h("div", { key: "players", className: cx("dh-compare-selected", isAtMax && "dh-compare-selected--pair"),
            "aria-label": "Selected players" },
          chips[0],
          isAtMax && h("button", { className: "ss-swap ss-icon-button", type: "button",
            "aria-label": "Swap compared players", onClick: () => setSelectedIds(ids => [...ids].reverse()) },
          h(HeaderIcon, { paths: ["M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4"] })),
          chips[1]),
          h("div", { key: "report", className: "dh-compare-report", ref: reportRef }),
        ] : h(EmptyComparison)),
      )),
    );
  }

  return DataHubComparisonModal;
}
