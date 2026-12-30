/**
 * =============================================================================
 * SERVICE WORKER — Dynasty Hub (DH_P2.53)
 * =============================================================================
 *
 * MANUAL CACHE RESET WORKFLOW
 * ---------------------------
 * To force all users onto fresh content:
 *   1. Change CACHE_NAME below
 *   2. Deploy to Netlify
 *   3. Users get fresh content on next normal refresh
 *
 * KEY DESIGN DECISIONS
 * --------------------
 * - ONLY cache same-origin files (HTML/JS/CSS/assets/data)
 * - NEVER cache third-party requests (Sleeper, Google, CDNs, fonts)
 * - ALL fetches for same-origin files use {cache: 'no-store'} to bypass HTTP cache
 * - Absolute URLs as cache keys (avoid ./ vs / mismatches)
 * - Force client reload on activate
 *
 * =============================================================================
 */

// ============================================================================
// CACHE VERSION — CHANGE THIS TO FORCE A FULL CACHE RESET
// ============================================================================
// Refresh compact, source-only Game Logs team dialogs and their positional stat colors.
// Also refresh LeagueHub's refined Power Rankings gradients and label spacing.
// Team dialogs retain five-stat rows and ranked TM_STAT summaries on both pages.
// Restore stacked position sections on both pages while retaining team-summary rank colors.
// Refresh team-card FPTS name ranks and centered position-heading dividers on both pages.
// Refresh every navigation entry and the integrated, live-Sheets Matchups page.
// Refresh Rosters Start/Sit previews and their independently owned defense-panel modal.
// Refresh positional SOS context and five-card defense summaries on both owned surfaces.
// Refresh dimmed hyphens for zero-valued team-card stats on DataHub and Rosters.
// Refresh compact mobile summaries, page-owned Matchups navigation and roster injury indicators.
// Refresh current WK4-WK7 mappings and Rosters' weekly/historical failure isolation.
// Refresh both renamed matchup stylesheets and vertically stacked weekly chips.
// Refresh inline week labels and the Rosters-owned Start/Sit matchup-info chips.
// Refresh Start/Sit's opponent/position headings, per-game chips and FPA footer.
// Refresh Start/Sit's internal chip dividers, per-game rank colors and Allowed footer.
// Refresh renamed TDS%/YS% labels, source mappings and the Overview touchdown-share column.
// Refresh DataHub's source-backed W/T RECS% column and its stat-key definition.
// Refresh DataHub's TD(t) totals and TDS% additions in the positional groups.
// Refresh DataHub/Rosters Career formatting so tiers follow positional ranks.
// Refresh local 2026 weekly CSV loaders and the renamed weekly/schedule paths.
// Refresh Rosters Trade Preview injury badges beside the player's age.
// Refresh the Rosters-only Game Logs ring/glow sizing so the loader stays centered.
// Refresh future-week background projections and desktop Start/Sit typography.
// Refresh DataHub's shared FOCUS/SORTED BY menu and column-group visibility.
// Refresh DataHub's custom season/week menu and CSV-backed weekly Stats views.
// Refresh Focus/Sort's frozen headings, Ranks-style indicators and Toggle All.
// Refresh DataHub's proportional mobile meta pills and deduplicated sort options.
// Refresh both team-modal injury badges and Rosters Start/Sit logos/desktop widths.
// Refresh DataHub Compare's active-format KTC values and descending picker order.
// Refresh Rosters Start/Sit's opponent-logo order and inline player-team logos.
// Refresh DataHub Compare's responsive gradient areas beneath weekly lines.
// Refresh Matchups' live FPA parser so unused VS_TM formula rows do not block weekly updates.
// Refresh Matchups' FPFA parser to accept BYE markers without counting them as games.
// Refresh Rosters' spaced DRK rank headers and its own BYE/unused-formula-row parser.
// Refresh abbreviated conference menus on Matchups at every width and Rosters desktop.
// Refresh Rosters' new Start/Sit workspace, comparison dashboard and exact
// mixed-position Overview fields together with their page-local assets.
// Refresh Matchups' mobile controls, editable active states, per-game dumbbells,
// desktop gridline controls and desktop-only Game Spokes chart lifecycle.
// Refresh Matchups' main filters, defense badges and weekly/scatter position
// gradients together; their mobile/desktop styles remain independently owned.
// Refresh the Matchups defense heading's ordinal rank and positional scoring title.
// Refresh roster BYE/injury badges, labeled five-game previews and comparison
// value/bar signals together with the schedule exposed by the roster loader.
// Refresh Start/Sit's Game Logs navigation, matching published matchup ranks,
// trajectory point labels and dashboard-shaped comparison loading surface.
// Refresh selectable Start/Sit cards so their BYE/injury badges match regular rosters.
// Refresh the Matchups week axis and its aligned, number-free opponent chips.
// Refresh the side-by-side Trade Preview's combined BYE/injury badges beside age.
// Refresh Trade Preview's shared inline name, age and BYE/injury badge layout.
// Refresh DataHub's connected Game Log views, Liquid Glass dock and stat picker.
// Refresh DataHub's full-width Weekly body, flat chart connections, production baseline and padding.
// Refresh DataHub's metric-aware Consistency HUD, average reference and chip spacing.
// Refresh Consistency summary precision to match DataHub Season/Weekly totals.
// Refresh production-average tenths, restored status markers and AVG label placement.
// Refresh Rosters card PPG, its Game Logs rank colors and current-league scoring readiness.
// Refresh roster PPG hyphens for zero scores and players without games.
// Refresh taller Rosters draft-pick chips with original-owner usernames and centered KTC.
// Restore the pick label/KTC row and center original-owner usernames beneath it.
// Refresh Trade Preview's inline pick owners and the verified WK8-WK10 projection exports.
// Refresh Rosters owner headers with standings and records below the username.
// Restore the original owner-chip heights with tighter two-row spacing.
// Restore single-row owner headers with placement before the record.
// Refresh selected Rosters gradients without duplicated checkmark text clipping.
// Refresh Matchups' FPA vs Expected tick-label spacing on mobile and desktop.
// Refresh the smaller Matchups scatter markers and bounded overlap spacing.
// Refresh Matchups' per-game scatter and consistent best-defense-first rank labels.
// Refresh the scatter's total/game averages, one-decimal readouts and padded axes.
// Refresh Rosters' defense-strength ranks/colors and its independently owned
// breakdown heading, position gradients and aligned chart/opponent-chip track.
// Restore compact two-row owner headers while retaining selected-team gradients.
// Refresh aligned stat menus and Rosters' independent complete Game Log revamp.
// Refresh side-by-side Rosters preview headers, metric type and watermark offsets.
// Refresh the shared text baseline throughout the side-by-side preview metadata.
// Refresh Weekly opponent links, nested-panel focus and team-metric feedback.
// Refresh independently scoped modal styles and wider, fixed-height mobile charts.
// Refresh matching defense-rank colors and position-first subtitles.
// Remove the quality badge while retaining the colored rank and player subtitle order.
// Refresh Rosters' independent player profile, headshot and positional SOS assets.
// Refresh Rosters' grouped SOS periods, rank-based averages and portrait watermark.
// Refresh portrait overflow boundaries, hidden loading artwork and colored SOS ordinals.
// Refresh identity-aligned vitals, proportionally extended portraits and desktop header layout.
// Refresh Rosters/DataHub PPG's three-game rank pool and reduced 2026 volume gates.
// Refresh matchup week/projection headers, ordered SOS summaries and mobile picker/chart fixes.
// Refresh Matchups' repaired desktop Defense label CSS and remove its empty mobile rule.
// Refresh precise matchup averages, conditional FPA chip colors and defense-rank labels.
// Refresh neutral Actual/Expected FPA footers while retaining colored main values.
// Refresh per-game summary values, muted total footers and OPP AVG weekly legends.
// Refresh Rosters Weekly chip spacing while preserving its existing height.
// Refresh Rosters' shared player profile and body-only Ownership tab.
// Refresh Rosters' uncropped team watermark behind the shared player headshot.
// Refresh single-line Rosters Ownership rows and truncated long names.
// Refresh Rosters' stacked desktop player profile and viewport-sized modal.
// Refresh always-visible matchup team columns and Rosters' upcoming-game/record profile.
// Refresh Players Faced location labels with each player's team abbreviation.
// Keep the Rosters profile team chevron visible after its record on phones.
// Refresh Rosters' narrower desktop Game Logs card and larger content scale.
// Refresh continuous comparison trajectories and always-visible scoring/status labels.
// Refresh unplayed-week designations as plain text without label backgrounds.
// Refresh the Scoring Comparison title and faded, desaturated unplayed labels.
// Refresh player two's blue SVG ring and Scoring Comparison chart palette.
// Refresh the home dashboard's live DH adapter, removed card legend and fitted scatter.
// Restore its rounded scatter bounds and apply DataHub qualification to every summary card.
// Refresh the home orbital boot screen, measured label layout and tighter scatter gutter.
// Refresh the home scatter's small, opposite label nudges and removed connectors.
// Refresh Rosters/DataHub team-pane passing/rushing yards per game and ranks.
// Refresh neighbor-aware home scatter nudges while preserving the small movement caps.
// Refresh the reversed research gradients and matching, independently owned Consistency HUDs.
// Refresh DataHub's independently owned Game Logs profile, shared Ownership header and desktop density.
// Refresh Rosters' rank-focused Consistency chips, weekly-rank AVG and rate HUD values.
// Refresh Players Faced: away locations identify the opponent with @.
// Refresh Rosters Game Logs matchup navigation, profile shortcut and week picker.
// Refresh mobile Game Logs matchup spacing and shorter summary chips.
// Refresh Rosters/DataHub Game Logs SOS labels with the completed-week range.
// Refresh 2026 QB AY/A mappings, Passing Efficiency order and both owned Game Logs.
// Refresh AY/A's dedicated Material flight-path icon and air-yard help text.
// Refresh the owned Game Logs SOS profiles with YTD/ROS/Weeks 15–17 playoffs.
// Refresh profile injury badges, WK11–13 projections and both Players Faced stat tables.
// Refresh PPR-first Players Faced columns and RB targets/receiving yards.
// Refresh plain Site labels and the 2px mobile Player-column trim.
// Refresh Players Faced PPR value colors using positional Consistency zones.
// Refresh Matchups Players Faced spacing above/below the data rows.
// Refresh Rosters matchup PPR gradient tags and current 2px table-edge gaps.
// Refresh Rosters Game Logs header/weekly opponent ranks from the published FPFA summary.
// Refresh Rosters' bounded Ownership scroll pane and its mobile-only height allowance.
// Refresh all local 2026 season loaders together. Season CSV data remains
// network-first at runtime, without an extra install-time dataset download.
// Refresh Rosters Start/Sit's undistorted preview charts, shaded matchups,
// compact comparison chart gutters and suffix-aware season panel headings.
// Refresh the local CSV matchup calculator and every Game Logs/modal consumer.
// Refresh Start/Sit's V2/DM comparison skins, rounded scoring chart and radar
// together so a cached page cannot pair the new renderer with older styles.
// Keep corrected DM controls, the shared plain ceiling row and its distinct
// four-stop player spectra synchronized with the comparison stylesheet.
// Refresh reference-based stat bars/endpoint labels and DM's turquoise/blue
// versus gold/magenta player spectra together with their responsive sizing.
// Refresh Default/off theme behavior, denser stat rows and the fully labeled
// per-player radars together; keep the comparison renderer and CSS in sync.
// Refresh both Game Logs loaders and their shared URL configuration together:
// future projection cells now use the single PROJ sheet's 10–18 columns.
// Refresh rank-sized comparison bars, shared radars and the corrected DM
// palette with their CSS-editable scoring labels as one presentation update.
// Refresh player-colored position-prefix ranks and tighter radar label stacks
// with their comparison-only styles so cached clients receive both together.
// Refresh signed stat differences and each section's positional-rank win
// margin together with the compact, prefix-free player-name header styles.
// Refresh DM-only comparisons, directed rounded arrows, initialed names and
// real CSS-styled scoring chips together with their renderer and stylesheet.
// Refresh Compare's table groups, rank gradients and permanent dark theme together.
// Refresh the Matchups range controls, chart styles and rank trend renderer together.
// Refresh the League Movement table markup, controls and dialog together.
// Refresh the Home dropdown with the new page. Lineup Audit assets load on visit.
// Refresh Lineup Audit's injury-aware projection rules and severity styling together.
// Refresh the LeagueHub-style audit shell, controls and username/avatar renderer.
// Refresh the compact audit rows, mobile summary and projection flag rules together.
// Refresh the restored audit cards and six-column mobile summary together.
// Refresh the Rosters weekly opponent marks, BYE chips and mobile chart fit together.
// Refresh the mobile Consistency panel with the x-axis against the bottom border.
// Refresh the Rosters Consistency line and its aligned weekly markers.
// Refresh DataHub's Consistency chart and responsive styles together.
// Refresh the Matchups weekly bar widths and defense subtitle together.
// Refresh the Rosters matchup breakdown with wider weekly bars.
// Refresh the mobile Matchups toolbar and expanded player filters together.
// Refresh the compact Show All option in the mobile Matchups FPTS menu.
// Refresh the independent expanded toolbar and defense picker labels on Matchups.
// Refresh the mobile expanded Matchups header and defense summary together.
// Refresh the mobile expanded Matchups title and close button layout.
// Refresh the mobile expanded FPTS filter labels.
// Refresh the Matchups weekly FPA axis with its tighter upper bounds.
// Refresh the Rosters Start/Sit preview height controls and responsive tray.
// Refresh the Rosters Start/Sit preview header icon styling.
// Refresh the expanded Rosters Start/Sit preview collapse icon.
// Refresh the size of the expanded Start/Sit preview chevron.
// Refresh Lineup Audit's QB eligibility and chained swap labels.
// Refresh the Lineup Audit move instructions and one finding per starter.
// Keep Lineup Audit findings available after kickoff through the current week.
const CACHE_NAME = 'DH4.34-lineup-audit-week_dataupdate215v4';

// ============================================================================
// CORE ASSETS — Pre-cached during install
// ============================================================================
const CORE_ASSET_PATHS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/rosters/rosters.html',
  '/stats/stats.html',
  '/datahub/datahub.html',
  '/ownership/ownership.html',
  '/leaguehub/leaguehub.html',
  '/research/research.html',
  // Matchups owns its runtime assets; chart bundles load only on page visits.
  '/matchups/index.html',
  '/adp/index.html',
  '/adp/nfl-draft/index.html',
  '/contact/contact.html',
  '/styles/styles.css',
  '/styles/stats.css',
  '/styles/DataHub.css',
  '/styles/datahub-gamelogs-profile.css',
  '/styles/datahub-gamelogs-desktop.css',
  '/styles/dashboard.css',
  '/styles/rosters.css',
  // Rosters Game Logs owns its modal styling without loading DataHub.css.
  '/styles/rosters-gamelogs.css',
  '/styles/rosters-gamelogs-profile.css',
  '/styles/rosters-gamelogs-desktop.css',
  // Scoped Google Sans Flex assets keep the rest of the modal typography intact.
  '/assets/fonts/google-sans-flex/latin.woff2',
  '/assets/fonts/google-sans-flex/latin-ext.woff2',
  '/styles/rosters-start-sit.css',
  '/styles/rosters-start-sit-themes.css',
  '/styles/leaguehub.css',
  '/styles/research.css',
  '/styles/ownership.css',
  '/styles/contact.css',
  '/scripts/app.js',
  '/scripts/rosters-gamelogs.js',
  // Rosters' upper profile and schedule math are independent of other pages.
  '/scripts/rosters-gamelogs-profile.js',
  '/scripts/rosters-gamelogs-sos.js',
  '/scripts/rosters-start-sit.js',
  '/scripts/stats.js',
  '/scripts/DataHub.js',
  // DataHub's modal navigation/rank helpers ship with its standalone shell.
  '/scripts/datahub-gamelogs-controls.js',
  '/scripts/datahub-gamelogs-profile.js',
  '/scripts/datahub-gamelogs-sos.js',
  '/scripts/datahub-stats-positional-ranks.js',
  // DataHub imports its page key and table header glossary during startup.
  '/scripts/datahub-stats-help.js',
  '/scripts/datahub-stats-season.js',
  // The period menu and weekly schema adapter belong only to DataHub Stats.
  '/scripts/datahub-stats-period.js',
  '/scripts/datahub-2026-data.js',
  '/scripts/datahub-stat-source.js',
  '/scripts/generated-2026-data.js',
  '/scripts/rosters-2026-stats.js',
  // The DataHub team pane owns its lazy TM_STAT reader; the CSV stays uncached.
  '/scripts/datahub-team-stats.js',
  // Rosters retains its own lazy team-summary loader and league-wide rank model.
  '/scripts/rosters-team-stats.js',
  '/scripts/nfl-2026-sheets.js',
  '/data/NFL-2026_Stats/NFL-Schedule/Schedule2026.csv',
  '/scripts/leaguehub.js',
  // League Analysis shares a local projection model and a pinned ECharts renderer.
  '/scripts/leaguehub-analysis.js',
  '/scripts/vendor/echarts-6.0.0.min.js',
  '/styles/leaguehub-analysis.css',
  '/scripts/dashboard.js',
  // Home's season adapter remains page-owned, including static CSV previews.
  '/scripts/dashboard-data.js',
  '/scripts/dashboard-scatter-layout.js',
  '/scripts/syop.js',
  '/scripts/dh-scramble.js',
  '/scripts/contact.js'
];

// ============================================================================
// HELPER: Check if URL is same-origin
// ============================================================================
function isSameOrigin(url) {
  try {
    return new URL(url, self.location.origin).origin === self.location.origin;
  } catch {
    return false;
  }
}

// ============================================================================
// HELPER: Check if URL is a cacheable static asset
// ============================================================================
function isCacheableAsset(url) {
  if (!isSameOrigin(url)) return false;

  const pathname = new URL(url, self.location.origin).pathname;

  // Cache: HTML, CSS, JS, manifest, /assets/*, /data/*
  const patterns = [
    /^\/$/,
    /\.html$/,
    /\.css$/,
    /\.js$/,
    /\.webmanifest$/,
    /^\/assets\//,
    /^\/data\//,
    // Include Matchups' clean directory URL and its page-owned image assets.
    /^\/matchups\/(?:index\.html)?$/,
    /^\/matchups\/assets\//,
    /^\/lineup-audit\/(?:index\.html)?$/,
    // The copied Start/Sit panel owns its image assets under Rosters.
    /^\/rosters\/matchup-breakdown\/assets\//
  ];

  return patterns.some(p => p.test(pathname));
}

// Isolated hit-rate export: Next.js content-hashes every file in this directory,
// so both dashboard routes can use cache-first delivery safely.
function isVersionedAdpBuildAsset(url) {
  if (!isSameOrigin(url)) return false;

  const pathname = new URL(url, self.location.origin).pathname;
  return pathname.startsWith('/adp/_next/static/');
}

// Only content-addressed data may bypass the normal freshness check. The
// manifest itself is network-first so a deploy switches clients to new data.
function isVersionedStatsData(url) {
  return isSameOrigin(url) && /^\/data\/generated-2026\/[a-z]+-[0-9a-f]{16}\.json$/.test(new URL(url).pathname);
}

// ============================================================================
// HELPER: Fetch with HTTP cache bypass
// ============================================================================
// This is the critical function that ensures fresh responses from the network,
// ignoring whatever the browser has in its HTTP cache.
async function fetchFresh(url) {
  return fetch(url, {
    cache: 'no-store',  // Bypass HTTP cache completely
    headers: {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache'
    }
  });
}

// Hit-rate install warmup: discover each route's hashed scripts, styles, and
// self-hosted fonts directly from both generated entry documents.
async function cacheAdpBuildAssets(cache, indexResponse) {
  const html = await indexResponse.text();
  const assetPaths = Array.from(
    html.matchAll(/(?:src|href)="(\/adp\/_next\/static\/[^"]+)"/g),
    match => match[1]
  );
  const assetUrls = Array.from(new Set(assetPaths))
    .map(path => new URL(path, self.location.origin).href)
    .filter(isVersionedAdpBuildAsset);

  await Promise.all(assetUrls.map(async url => {
    try {
      const response = await fetchFresh(url);
      if (response.ok) {
        await cache.put(url, response);
      }
    } catch (err) {
      console.warn('[SW] ADP build cache failed:', url, err);
    }
  }));
}

// Hashed ADP and stats assets can be reused across visits. Download and store
// the exact version on a cache miss.
async function fetchVersionedAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetchFresh(request.url);
  if (response.ok) {
    await cache.put(request, response.clone());
  }
  return response;
}

// ============================================================================
// INSTALL — Pre-cache core assets with HTTP cache bypass
// ============================================================================
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      const urls = CORE_ASSET_PATHS.map(p => new URL(p, self.location.origin).href);

      await Promise.all(urls.map(async url => {
        try {
          const response = await fetchFresh(url);
          if (response.ok) {
            const adpIndexResponse = /^\/adp\/(?:nfl-draft\/)?index\.html$/.test(new URL(url).pathname)
              ? response.clone()
              : null;
            await cache.put(url, response);
            if (adpIndexResponse) {
              await cacheAdpBuildAssets(cache, adpIndexResponse);
            }
          }
        } catch (err) {
          console.warn('[SW] Install cache failed:', url, err);
        }
      }));

      return self.skipWaiting();
    })
  );
});

// ============================================================================
// ACTIVATE — Purge old caches and force all clients to reload
// ============================================================================
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(
        names.filter(n => n !== CACHE_NAME).map(n => {
          console.log('[SW] Deleting old cache:', n);
          return caches.delete(n);
        })
      ))
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then(clients => {
        // Force reload all open windows to get fresh content immediately
        clients.forEach(client => {
          if (client.url && 'navigate' in client) {
            client.navigate(client.url);
          }
        });
      })
  );
});

// ============================================================================
// FETCH — Network-First with HTTP cache bypass for same-origin assets
// ============================================================================
// CRITICAL: All same-origin fetches use {cache: 'no-store'} to ensure the
// browser fetches from the network, not from its stale HTTP cache.
// This is what makes CACHE_NAME bumps work reliably.
self.addEventListener('fetch', event => {
  const { request } = event;

  // Only handle GET
  if (request.method !== 'GET') return;

  // Serve hashed build files cache-first to avoid repeat mobile downloads.
  if (isVersionedAdpBuildAsset(request.url) || isVersionedStatsData(request.url)) {
    event.respondWith(fetchVersionedAsset(request));
    return;
  }

  // Skip third-party — let browser handle normally (no SW caching)
  if (!isCacheableAsset(request.url)) return;

  event.respondWith(
    // CRITICAL: fetchFresh bypasses HTTP cache, ensuring we get the latest from server
    fetchFresh(request.url)
      .then(networkResponse => {
        if (networkResponse.ok) {
          // Cache the fresh response for offline use
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then(c => c.put(request, clone));
        }
        return networkResponse;
      })
      .catch(() => {
        // Network failed — serve from SW cache (offline mode)
        return caches.match(request).then(cached => {
          if (cached) return cached;
          // For navigation, fall back to cached index
          if (request.mode === 'navigate') {
            return caches.match(new URL('/', self.location.origin).href);
          }
          return undefined;
        });
      })
  );
});
