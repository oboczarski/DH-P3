import { auditLeague, biggestUpgrade, getStartingSlots, needsAttention, projectionSeverity } from './lineup-audit-analysis.js?v=DH3.97-lineup-audit-severity';

const SLEEPER = 'https://api.sleeper.app';
const USERNAME_KEY = 'sleeper_username';
const LEAGUE_KEY = 'dh_lineup_audit_league:';
const ROSTERS_LEAGUE_KEY = 'dh_rosters_last_league:';
const byId = id => document.getElementById(`audit-${id}`);
const connectForm = byId('connect');
const handleInput = byId('handle');
const accountButton = byId('account');
const controls = byId('controls');
const leagueSelect = byId('league');
const refreshButton = byId('refresh');
const filters = byId('filters');
const points = new Intl.NumberFormat(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const slotNames = { SUPER_FLEX: 'SUPERFLEX', REC_FLEX: 'WR/TE', WRRB_FLEX: 'WR/RB', IDP_FLEX: 'IDP FLEX' };
const teamStatuses = { fix: 'Fix lineup', upgrade: 'Upgrade available', review: 'Review', clear: 'No flags', idle: 'No matchup' };
const upgradeLabels = { upgrade: 'Projection upgrade', major: 'Major upgrade', severe: 'Severe upgrade' };
const recentRequests = new Map();
let session;
let report;
let requestVersion = 0;
let filter = 'flagged';

function readStorage(key) {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}

function writeStorage(key, value) {
  try { localStorage.setItem(key, value); } catch { /* The audit still works with storage disabled. */ }
}

async function requestJson(path) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${SLEEPER}${path}`, { cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error(`Sleeper returned ${response.status}.`);
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

// The NFL feeds are shared across leagues during a session. Refresh bypasses
// the short-lived cache so it can pick up injury, projection and kickoff changes.
function sharedJson(path, maxAge, refresh) {
  const recent = recentRequests.get(path);
  if (!refresh && recent?.expires > Date.now()) return recent.promise;
  const promise = requestJson(path).catch(() => {
    if (recentRequests.get(path)?.promise === promise) recentRequests.delete(path);
    return null;
  });
  recentRequests.set(path, { promise, expires: Date.now() + maxAge });
  return promise;
}

function showMessage(message = '', busy = false) {
  const node = byId('message');
  node.hidden = !message;
  node.textContent = message;
  node.toggleAttribute('data-busy', busy);
  refreshButton.disabled = busy;
}

function showAccountForm(show, username = session?.username || '') {
  connectForm.hidden = !show;
  handleInput.value = username;
  accountButton.setAttribute('aria-expanded', String(show));
  byId('cancel').hidden = !session;
}

const bestBall = league => Number(league.settings?.best_ball) > 0;
const currentWeek = nfl => {
  const week = Number(nfl.week || nfl.display_week);
  return nfl.season_type === 'regular' && Number.isInteger(week) && week >= 1 && week <= 18 ? week : null;
};

async function connect(rawUsername, refresh = false) {
  const username = rawUsername.trim().toLowerCase();
  if (!username) {
    showAccountForm(true);
    return;
  }
  const request = ++requestVersion;
  showAccountForm(false);
  controls.hidden = !refresh;
  byId('results').hidden = true;
  leagueSelect.disabled = true;
  showMessage(refresh ? 'Refreshing Sleeper data…' : 'Loading your Sleeper leagues…', true);

  try {
    const existingUser = session?.username === username ? session.user : null;
    const [user, nfl] = await Promise.all([
      existingUser || requestJson(`/v1/user/${encodeURIComponent(username)}`),
      requestJson('/v1/state/nfl'),
    ]);
    if (request !== requestVersion) return;
    if (!user?.user_id) {
      showMessage('Sleeper couldn’t find that username. Check the spelling and try again.');
      showAccountForm(true, username);
      return;
    }
    const season = String(currentWeek(nfl) ? nfl.season : nfl.league_season || nfl.season);
    if (!/^\d{4}$/.test(season)) throw new Error('Invalid NFL season.');
    const leagues = await requestJson(`/v1/user/${encodeURIComponent(user.user_id)}/leagues/nfl/${season}`);
    if (request !== requestVersion) return;
    if (!Array.isArray(leagues)) throw new Error('Invalid Sleeper league list.');

    const previousLeague = session?.username === username ? session.leagueId : '';
    session = { user, nfl, season, username, leagues: leagues.filter(league => league.league_id), leagueId: '' };
    writeStorage(USERNAME_KEY, username);
    const url = new URL(location.href);
    url.searchParams.set('username', username);
    history.replaceState(history.state, '', url);
    byId('username').textContent = `@${user.username || username}`;
    accountButton.setAttribute('aria-label', `Switch Sleeper username. Connected as @${user.username || username}`);
    accountButton.hidden = false;
    byId('week').hidden = false;
    byId('week-season').textContent = currentWeek(nfl) ? `${season} NFL` : `${season} SEASON`;
    byId('week-label').textContent = currentWeek(nfl) ? `Week ${currentWeek(nfl)}` : 'Offseason';

    const activeFirst = [...session.leagues].sort((a, b) => Number(b.status === 'in_season' && !bestBall(b))
      - Number(a.status === 'in_season' && !bestBall(a)));
    const preferred = [previousLeague, readStorage(LEAGUE_KEY + username), readStorage(ROSTERS_LEAGUE_KEY + username)]
      .find(id => session.leagues.some(league => league.league_id === id));
    leagueSelect.replaceChildren(...activeFirst.map(league => new Option(league.name || 'Sleeper league', league.league_id)));
    if (!activeFirst.length) {
      showMessage(`Sleeper found no ${season} NFL leagues for this account.`);
      return;
    }
    controls.hidden = false;
    leagueSelect.disabled = false;
    leagueSelect.value = preferred || activeFirst[0].league_id;
    if (!refresh) filter = 'flagged';
    await inspectLeague(leagueSelect.value, refresh);
  } catch (error) {
    if (request !== requestVersion) return;
    console.warn('Could not load Lineup Audit leagues', error);
    showMessage('Sleeper leagues couldn’t load. Try again in a moment.');
    leagueSelect.disabled = !session?.leagues.length;
    if (!refresh) showAccountForm(true, username);
  }
}

async function inspectLeague(leagueId, refresh = false) {
  const league = session.leagues.find(option => option.league_id === leagueId);
  if (!league) return;
  const request = ++requestVersion;
  const { user, nfl } = session;
  const week = currentWeek(nfl);
  session.leagueId = leagueId;
  writeStorage(LEAGUE_KEY + session.username, leagueId);
  byId('results').hidden = true;
  report = null;

  if (bestBall(league)) {
    showMessage('This Best Ball league sets its lineups automatically. Choose a league with manual lineups to run the audit.');
    return;
  }
  if (!week || String(league.season) !== String(nfl.season)) {
    showMessage('The weekly audit opens when Sleeper’s NFL regular season begins.');
    return;
  }
  if (league.status === 'complete') {
    showMessage('This league’s season is complete. Choose an active league to run the audit.');
    return;
  }
  if (['pre_draft', 'drafting'].includes(league.status) || Number(league.settings?.start_week) > week) {
    showMessage('This league is still setting up its season. Check back once weekly matchups begin.');
    return;
  }
  if (!getStartingSlots(league.roster_positions || []).length) {
    showMessage('Sleeper has no starting slots configured for this league.');
    return;
  }

  showMessage(`Checking every lineup for Week ${week}…`, true);
  const leaguePath = `/v1/league/${encodeURIComponent(leagueId)}`;
  const slatePath = `/nfl/regular/${league.season}`;
  try {
    const [rosters, users, matchups, players, schedule, scores, projections] = await Promise.all([
      requestJson(`${leaguePath}/rosters`),
      requestJson(`${leaguePath}/users`).catch(() => []),
      requestJson(`${leaguePath}/matchups/${week}`),
      sharedJson('/v1/players/nfl', 300_000, refresh),
      sharedJson(`/schedule${slatePath}`, 120_000, refresh),
      sharedJson(`/scores${slatePath}/${week}`, 60_000, refresh),
      sharedJson(`/v1/projections${slatePath}/${week}`, 60_000, refresh),
    ]);
    // The picker stays available while loading. A late response belongs to the
    // league that requested it, so it must never replace a newer selection.
    if (request !== requestVersion) return;
    if (!Array.isArray(rosters) || !Array.isArray(matchups)) throw new Error('Invalid Sleeper matchup or roster data.');
    if (!rosters.length || !matchups.length) {
      showMessage(`Sleeper hasn’t published Week ${week} lineups for this league yet.`);
      return;
    }

    // Reuse LeagueHub's pure Sleeper scoring function with the selected league's
    // settings. The resolved feed and lineup state belong only to Lineup Audit.
    const now = Date.now();
    report = auditLeague({
      league, rosters, matchups, users: Array.isArray(users) ? users : [], userId: user.user_id,
      players: players || {}, schedule: Array.isArray(schedule) ? schedule : [], scores: Array.isArray(scores) ? scores : [],
      projections: projections || {}, scoreProjection: window.LeagueHubAnalysis.scoreProjection, week, now,
    });
    showMessage();
    renderReport(now, Boolean(players));
  } catch (error) {
    if (request !== requestVersion) return;
    console.warn('Could not load the Sleeper lineup audit', error);
    showMessage('Sleeper lineups couldn’t load. Refresh to try again.');
  }
}

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function playerMeta(player) {
  return [player?.position, player?.team].filter(Boolean).join(' · ');
}

function renderSwap(swap, fix) {
  const row = element('li', 'audit-finding');
  row.dataset.kind = fix ? 'fix' : 'upgrade';
  if (!fix) row.dataset.severity = swap.severity;
  const head = element('div', 'audit-finding-head');
  const detail = fix ? swap.outgoing?.status || 'Empty slot' : upgradeLabels[swap.severity];
  const gain = fix ? null : element('strong', 'audit-finding-gain', `+${points.format(swap.gain)} pts`);
  head.append(element('span', 'audit-slot', slotNames[swap.slot] || swap.slot), element('span', 'audit-finding-type', detail));
  if (gain) head.append(gain);

  const comparison = element('div', 'audit-comparison');
  const chained = swap.moves.length > 1;
  const benchRole = fix && !chained ? 'Start' : 'Bench option';
  for (const [role, player] of [['Current', swap.outgoing], [benchRole, swap.incoming]]) {
    const side = element('div', 'audit-comparison-player');
    const projection = player?.projection;
    const description = [playerMeta(player), Number.isFinite(projection) && (!fix || role !== 'Current')
      ? `${points.format(projection)} proj` : ''].filter(Boolean).join(' · ');
    side.append(element('span', 'audit-player-role', role), element('strong', '', player?.name || 'Empty'));
    if (description) side.append(element('small', '', description));
    if (player?.availability === 'watch') side.append(element('small', 'audit-player-injury', player.status));
    comparison.append(side);
    if (role === 'Current') {
      const arrow = element('span', 'audit-swap-arrow', '→');
      arrow.setAttribute('aria-hidden', 'true');
      comparison.append(arrow);
    }
  }
  row.append(head, comparison);
  if (chained) {
    const moves = swap.moves.map(({ slot, player }, index) => `${index === swap.moves.length - 1 ? 'Start' : 'Move'} ${player.name} at ${slotNames[slot] || slot}`);
    row.append(element('p', 'audit-moves', moves.join(' → ')));
  }
  return row;
}

function renderUpgrade(swap, gapPlayers) {
  // Highlight the largest upgrade for this bench player and let the commissioner
  // inspect any other starters they could replace in the current lineup.
  const row = renderSwap(swap, false);
  if (gapPlayers.has(swap.incoming.id)) {
    row.append(element('p', 'audit-gap-overlap', 'This bench player also fills a flagged lineup gap.'));
  }
  if (swap.alternatives.length) {
    const details = element('details', 'audit-alternatives');
    const count = swap.alternatives.length;
    details.append(element('summary', '', `Compare ${count} other ${count === 1 ? 'starter' : 'starters'}`));
    const list = element('ul', 'audit-alternative-swaps');
    list.append(...swap.alternatives.map(alternative => renderSwap(alternative, false)));
    details.append(list);
    row.append(details);
  }
  return row;
}

function renderPlayerList(players, slots) {
  const list = element('ul', 'audit-player-list');
  players.forEach((player, index) => {
    const row = element('li', 'audit-player-line');
    const slot = slots?.[index] || player?.position || '—';
    const labels = [player?.status, player?.lock === 'locked' ? 'Locked' : ''].filter(Boolean);
    const identity = element('span', 'audit-player-identity');
    identity.append(element('strong', '', player?.name || 'Empty slot'));
    if (labels.length) identity.append(element('small', '', labels.join(' · ')));
    const projection = Number.isFinite(player?.projection) ? points.format(player.projection) : '—';
    row.append(element('span', 'audit-slot', slotNames[slot] || slot), identity, element('span', 'audit-player-points', projection));
    list.append(row);
  });
  return list;
}

function renderTeam(team) {
  const card = element('article', 'audit-team');
  card.dataset.status = team.status;
  const fixes = team.fixes || [];
  const upgrades = team.upgrades || [];
  const severity = upgrades[0]?.severity;
  if (severity) card.dataset.severity = severity;
  const head = element('header', 'audit-team-head');
  const initials = team.name.trim().split(/\s+/).slice(0, 2).map(word => [...word][0]).join('').toUpperCase();
  const tile = element('span', 'audit-team-tile', initials || '#');
  tile.setAttribute('aria-hidden', 'true');
  const identity = element('div', 'audit-team-title');
  identity.append(element('h3', '', team.name));
  const subtitle = [team.manager === team.name ? '' : team.manager, team.isMine ? 'Your team' : ''].filter(Boolean).join(' · ');
  if (subtitle) identity.append(element('p', '', subtitle));
  const teamLabel = team.status === 'upgrade' && severity !== 'upgrade' ? upgradeLabels[severity] : teamStatuses[team.status];
  head.append(tile, identity, element('span', 'audit-team-status', teamLabel));
  card.append(head);

  const gapPlayers = new Set(fixes.map(fix => fix.incoming.id));
  const findings = [
    ...upgrades.filter(swap => swap.severity === 'severe').map(swap => renderUpgrade(swap, gapPlayers)),
    ...fixes.map(swap => renderSwap(swap, true)),
    ...upgrades.filter(swap => swap.severity !== 'severe').map(swap => renderUpgrade(swap, gapPlayers)),
  ];
  if (findings.length) {
    const list = element('ul', 'audit-findings');
    list.append(...findings);
    card.append(list);
  }

  const notes = [...(team.notes || [])];
  if (team.missingProjection) notes.push('One or more starters are missing a Sleeper projection.');
  if (notes.length) {
    const list = element('ul', 'audit-team-notes');
    list.append(...notes.map(note => element('li', '', note)));
    card.append(list);
  } else if (team.message) {
    card.append(element('p', 'audit-team-message', team.message));
  }

  if (team.starters) {
    const details = element('details', 'audit-team-details');
    details.append(element('summary', '', 'View lineup'));
    const lists = element('div', 'audit-lineups');
    const starters = element('div', 'audit-lineup-list');
    const bench = element('div', 'audit-lineup-list');
    starters.append(element('h4', '', 'Current starters'), renderPlayerList(team.starters, report.slots));
    bench.append(element('h4', '', 'Bench'));
    bench.append(team.bench.length ? renderPlayerList(team.bench) : element('p', '', 'No bench players.'));
    if (team.reserved) bench.append(element('p', '', `${team.reserved} on IR or taxi`));
    lists.append(starters, bench);
    details.append(lists);
    card.append(details);
  }
  return card;
}

const hasReview = team => team.status === 'review' || team.notes?.length || team.missingProjection;

function renderTeams() {
  const groups = { flagged: report.teams.filter(needsAttention), review: report.teams.filter(hasReview), all: report.teams };
  for (const button of filters.querySelectorAll('button')) {
    const key = button.dataset.filter;
    button.setAttribute('aria-pressed', String(key === filter));
    button.querySelector('span').textContent = groups[key].length;
  }
  const visible = groups[filter];
  const host = byId('teams');
  if (visible.length) {
    host.replaceChildren(...visible.map(renderTeam));
  } else {
    const empty = element('p', 'audit-empty', filter === 'flagged'
      ? 'No fixable gaps or 3.5+ point swaps found.' : 'No lineups need additional review.');
    host.replaceChildren(empty);
  }
}

function renderReport(now, playersAvailable) {
  const checked = report.teams.filter(team => team.starters).length;
  const flagged = report.teams.filter(needsAttention).length;
  const fixes = report.teams.reduce((total, team) => total + (team.fixes?.length || 0), 0);
  // Bench comparisons can compete for the same slot. Highlight the largest
  // single upgrade so the league summary reflects a real option.
  const gain = Math.max(0, ...report.teams.map(biggestUpgrade));
  const severity = projectionSeverity(gain);
  byId('flagged').textContent = flagged;
  byId('checked').textContent = `/ ${checked} checked`;
  byId('meter-fill').style.width = `${checked ? flagged / checked * 100 : 0}%`;
  byId('gaps').textContent = fixes;
  byId('projection-metric').dataset.severity = severity || '';
  byId('biggest-upgrade').textContent = report.projectionsAvailable ? `${gain ? '+' : ''}${points.format(gain)}` : '—';
  byId('projection-tier').textContent = severity ? upgradeLabels[severity] : report.projectionsAvailable ? 'No qualifying swaps' : 'Forecasts unavailable';
  byId('points-unit').hidden = !report.projectionsAvailable;
  const coverage = [];
  if (!playersAvailable) coverage.push('Sleeper player availability is unavailable. Refresh to retry the audit.');
  else if (!report.byesVerified) coverage.push('Sleeper’s schedule is incomplete. Only confirmed games and byes are used.');
  if (!report.projectionsAvailable && checked) coverage.push('Usable Sleeper projections are unavailable for this league.');
  if (Number(session.leagues.find(league => league.league_id === session.leagueId)?.settings?.max_subs) > 0) {
    coverage.push('AutoSubs are enabled in this league. Check any assigned substitutes in Sleeper.');
  }
  byId('coverage').textContent = coverage.join(' ');
  byId('coverage').hidden = !coverage.length;
  byId('updated').dateTime = new Date(now).toISOString();
  byId('updated').textContent = `Updated ${clock.format(now)}`;
  renderTeams();
  byId('results').hidden = false;
  byId('announcement').textContent = `${checked} teams checked. ${flagged} flagged. ${fixes} fixable slots.`;
}

connectForm.addEventListener('submit', event => {
  event.preventDefault();
  connect(handleInput.value);
});
accountButton.addEventListener('click', () => {
  const show = connectForm.hidden;
  showAccountForm(show);
  if (show) handleInput.focus();
  else if (controls.hidden && session?.leagueId) connect(session.username, true);
});
byId('cancel').addEventListener('click', () => {
  showAccountForm(false);
  accountButton.focus();
  if (controls.hidden) connect(session.username, true);
});
leagueSelect.addEventListener('change', () => {
  filter = 'flagged';
  inspectLeague(leagueSelect.value);
});
refreshButton.addEventListener('click', () => connect(session.username, true));
filters.addEventListener('click', event => {
  const button = event.target.closest('[data-filter]');
  if (!button || !report) return;
  filter = button.dataset.filter;
  renderTeams();
});

const params = new URLSearchParams(location.search);
connect(params.get('username')?.trim() || readStorage(USERNAME_KEY));
