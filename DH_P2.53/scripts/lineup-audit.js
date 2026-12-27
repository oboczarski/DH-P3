import {
  auditLeague, biggestProjectionGap, displaySlot, displayStatus, displayUsername,
  getStartingSlots, needsAttention, projectionSeverity, PROJECTION_TIERS,
} from './lineup-audit-analysis.js?v=DH4.34-lineup-audit-week';

const SLEEPER = 'https://api.sleeper.app';
const USERNAME_KEY = 'sleeper_username';
const LEAGUE_KEY = 'dh_lineup_audit_league:';
const ROSTERS_LEAGUE_KEY = 'dh_rosters_last_league:';
const LOCKED_SWAP_NOTE = 'Locked after kickoff · Review only';
const byId = id => document.getElementById(`audit-${id}`);
const connectForm = byId('connect');
const handleInput = byId('handle');
const accountButton = byId('account');
const controls = byId('controls');
const leagueButton = byId('league');
const leagueMenu = byId('league-menu');
const moreButton = byId('more-toggle');
const moreMenu = byId('more-menu');
const refreshButton = byId('refresh');
const filters = byId('filters');
const filterButtons = [...filters.querySelectorAll('button')];
const summaryToggle = byId('summary-toggle');
const flagSummary = byId('flag-summary');
const points = new Intl.NumberFormat(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const teamStatuses = { fix: 'Fix lineup', review: 'Review', clear: 'No flags', idle: 'No matchup' };
const summaryFlags = { warning: 'Lineup Warning', error: 'Lineup Error', major: 'Major Error', severe: 'Severe Oversight' };
const recentRequests = new Map();
let session;
let report;
let requestVersion = 0;
let filter = 'flagged';
let activeLeagueIndex = 0;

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

async function fetchLeagueOwners(leaguePath, rosterRequest, connectedUser) {
  const [rosters, leagueUsers] = await Promise.all([
    rosterRequest,
    requestJson(`${leaguePath}/users`).catch(() => []),
  ]);
  if (!Array.isArray(rosters)) return [];
  const members = new Map((Array.isArray(leagueUsers) ? leagueUsers : []).map(member => [member.user_id, member]));
  const ownerIds = [...new Set(rosters.map(roster => roster.owner_id).filter(Boolean))];

  // League member records carry custom avatars but may omit the handle. Resolve
  // handles by user ID and reuse profiles across leagues, while keeping league art local.
  return Promise.all(ownerIds.map(async id => {
    const member = members.get(id);
    let profile = id === connectedUser.user_id ? connectedUser : null;
    if (!profile && (!member?.username || !member?.avatar)) {
      profile = await sharedJson(`/v1/user/${encodeURIComponent(id)}`, 900_000, false);
    }
    return {
      user_id: id,
      username: displayUsername(member?.username || profile?.username, profile?.display_name, member?.display_name),
      avatar: member?.avatar || profile?.avatar,
      metadata: member?.metadata,
    };
  }));
}

function showMessage(message = '', busy = false) {
  const node = byId('message');
  node.hidden = !message;
  node.textContent = message;
  node.toggleAttribute('data-busy', busy);
  refreshButton.disabled = busy;
}

function showAccountForm(show, username = session?.usernameLabel || '') {
  connectForm.hidden = !show;
  handleInput.value = username;
  accountButton.setAttribute('aria-expanded', String(show));
  byId('cancel').hidden = !session;
}

function resetReport() {
  byId('results').hidden = true;
  report = null;
  for (const button of filterButtons) {
    button.disabled = true;
    button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
    button.querySelector('.audit-filter-count').textContent = '';
  }
}

function syncNavigation() {
  // Keep the same account and league routing conventions as LeagueHub while the
  // page owns its simpler link-based navigation.
  const username = session?.username || readStorage(USERNAME_KEY);
  for (const link of document.querySelectorAll('.audit-nav [data-nav-session]')) {
    const url = new URL(link.href);
    const type = link.dataset.navSession;
    if (type === 'trophy') {
      url.pathname = username ? `/user/${encodeURIComponent(username)}` : '/';
    } else {
      if (username) url.searchParams.set('username', username);
      else url.searchParams.delete('username');
      if (type === 'rosters' || type === 'leaguehub') {
        const previous = type === 'rosters' ? readStorage(ROSTERS_LEAGUE_KEY + username) : '';
        const leagueId = previous || session?.leagueId;
        if (leagueId) url.searchParams.set('leagueId', leagueId);
        else url.searchParams.delete('leagueId');
      }
    }
    link.href = url.href;
  }
}

function setMoreMenu(open) {
  if (open) setLeagueMenu(false);
  moreButton.setAttribute('aria-expanded', String(open));
  moreMenu.hidden = !open;
}

// The LeagueHub-style picker keeps keyboard focus on the combobox. The active
// option changes with the arrow keys and becomes the selected league on commit.
function focusLeagueOption(index) {
  const options = [...leagueMenu.children];
  if (!options.length) return;
  activeLeagueIndex = Math.min(options.length - 1, Math.max(0, index));
  for (const [optionIndex, option] of options.entries()) {
    option.classList.toggle('is-focused', activeLeagueIndex === optionIndex);
  }
  const active = options[activeLeagueIndex];
  leagueButton.setAttribute('aria-activedescendant', active.id);
  active.scrollIntoView({ block: 'nearest' });
}

function setLeagueMenu(open) {
  if (open && leagueButton.disabled) return;
  leagueButton.setAttribute('aria-expanded', String(open));
  leagueMenu.hidden = !open;
  if (open) {
    setMoreMenu(false);
    focusLeagueOption([...leagueMenu.children].findIndex(option => option.dataset.leagueId === session?.leagueId));
  } else {
    leagueButton.removeAttribute('aria-activedescendant');
  }
}

function populateLeagueMenu(leagues) {
  leagueMenu.replaceChildren(...leagues.map((league, index) => {
    const option = element('div', 'audit-league-option', league.name || 'Sleeper league');
    option.id = `audit-league-option-${index}`;
    option.dataset.leagueId = league.league_id;
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');
    return option;
  }));
}

function chooseLeague(leagueId) {
  setLeagueMenu(false);
  leagueButton.focus({ preventScroll: true });
  if (!leagueId || session?.leagueId === leagueId) return;
  filter = 'flagged';
  inspectLeague(leagueId);
}

const bestBall = league => Number(league.settings?.best_ball) > 0;
const currentWeek = nfl => {
  const week = Number(nfl.week || nfl.display_week);
  return nfl.season_type === 'regular' && Number.isInteger(week) && week >= 1 && week <= 18 ? week : null;
};

async function connect(rawUsername, refresh = false) {
  const enteredUsername = rawUsername.trim();
  const username = enteredUsername.toLowerCase();
  if (!username) {
    showAccountForm(true);
    return;
  }
  const request = ++requestVersion;
  showAccountForm(false);
  setLeagueMenu(false);
  controls.hidden = !refresh;
  resetReport();
  leagueButton.disabled = true;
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
      showAccountForm(true, enteredUsername);
      return;
    }
    const season = String(currentWeek(nfl) ? nfl.season : nfl.league_season || nfl.season);
    if (!/^\d{4}$/.test(season)) throw new Error('Invalid NFL season.');
    const leagues = await requestJson(`/v1/user/${encodeURIComponent(user.user_id)}/leagues/nfl/${season}`);
    if (request !== requestVersion) return;
    if (!Array.isArray(leagues)) throw new Error('Invalid Sleeper league list.');

    const previousLeague = session?.username === username ? session.leagueId : '';
    // Keep existing case-insensitive storage and lookup keys while rendering
    // the account handle with the casing supplied by Sleeper.
    const usernameLabel = displayUsername(user.username || enteredUsername, user.display_name);
    session = { user, nfl, season, username, usernameLabel, leagues: leagues.filter(league => league.league_id), leagueId: '' };
    writeStorage(USERNAME_KEY, username);
    const url = new URL(location.href);
    url.searchParams.set('username', username);
    history.replaceState(history.state, '', url);
    byId('username').textContent = usernameLabel;
    accountButton.setAttribute('aria-label', `Change user. Connected as @${usernameLabel}`);
    byId('context').hidden = false;
    byId('week').hidden = false;
    const week = currentWeek(nfl);
    byId('week').textContent = week ? `${season} NFL · Week ${week}` : `${season} NFL · Offseason`;
    syncNavigation();

    const activeFirst = [...session.leagues].sort((a, b) => Number(b.status === 'in_season' && !bestBall(b))
      - Number(a.status === 'in_season' && !bestBall(a)));
    const preferred = [previousLeague, readStorage(LEAGUE_KEY + username), readStorage(ROSTERS_LEAGUE_KEY + username)]
      .find(id => session.leagues.some(league => league.league_id === id));
    populateLeagueMenu(activeFirst);
    if (!activeFirst.length) {
      controls.hidden = true;
      showMessage(`Sleeper found no ${season} NFL leagues for this account.`);
      return;
    }
    controls.hidden = false;
    leagueButton.disabled = false;
    if (!refresh) filter = 'flagged';
    await inspectLeague(preferred || activeFirst[0].league_id, refresh);
  } catch (error) {
    if (request !== requestVersion) return;
    console.warn('Could not load Lineup Audit leagues', error);
    showMessage('Sleeper leagues couldn’t load. Try again in a moment.');
    leagueButton.disabled = !session?.leagues.length;
    if (!refresh) showAccountForm(true, enteredUsername);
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
  byId('league-value').textContent = league.name || 'Sleeper league';
  leagueButton.title = byId('league-value').textContent;
  for (const option of leagueMenu.children) option.setAttribute('aria-selected', String(option.dataset.leagueId === leagueId));
  syncNavigation();
  resetReport();

  if (bestBall(league)) {
    showMessage('This Best Ball league sets its lineups automatically. Choose a league with manual lineups to run the audit.');
    return;
  }
  if (!week || String(league.season) !== String(nfl.season)) {
    showMessage('The weekly audit opens when Sleeper’s NFL regular season begins.');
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
    const rosterRequest = requestJson(`${leaguePath}/rosters`);
    const [rosters, users, matchups, players, schedule, scores, projections] = await Promise.all([
      rosterRequest,
      fetchLeagueOwners(leaguePath, rosterRequest, user),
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
    // A fantasy season can finish while its final matchup is still in the
    // current Sleeper week. Keep that audit until the week advances.
    if (league.status === 'complete' && !matchups.some(matchup => matchup?.matchup_id)) {
      showMessage('This league’s season is complete. Choose an active league to run the audit.');
      return;
    }
    if (!rosters.length || !matchups.length) {
      showMessage(`Sleeper hasn’t published Week ${week} lineups for this league yet.`);
      return;
    }

    // Reuse LeagueHub's pure Sleeper scoring function with the selected league's
    // settings. The resolved feed and lineup state belong only to Lineup Audit.
    const now = Date.now();
    report = auditLeague({
      league, rosters, matchups, users,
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

function gapText(gain, severity) {
  // Projection flags use the raw gap for tier cutoffs. Preserve that tier
  // when formatting the score, and show availability gaps with their own sign.
  let display = Number(gain.toFixed(2));
  if (severity && projectionSeverity(display) !== severity) display -= 0.01;
  return `${display > 0 ? '+' : ''}${points.format(display || 0)}`;
}

function findingTone(swap) {
  return swap.severity || swap.outgoing?.availability || 'empty';
}

function findingName(swap) {
  return swap.severity ? PROJECTION_TIERS[swap.severity].label : displayStatus(swap.outgoing?.status) || 'Empty slot';
}

// The finding's slot chip shows where the bench player enters the lineup.
const findingSlot = swap => displaySlot(swap.moves.at(-1).slot);

// A chained swap locks when a game starts for any player in the chain.
const isLockedSwap = swap => swap.outgoing?.lock === 'locked' || swap.moves.some(({ player }) => player.lock === 'locked');

function swapInstruction(swap) {
  // Moves are ordered from the outgoing starter's slot to the bench player's
  // destination. Each intermediate starter vacates the slot filled next.
  return swap.moves.map(({ slot, player }, index) => {
    const next = swap.moves[index + 1];
    if (!next) return `Start ${player.lastName} at ${displaySlot(slot)}`;
    const outgoing = index === 0 && swap.outgoing ? ` for ${swap.outgoing.lastName}` : '';
    return `Move ${player.lastName} from ${displaySlot(next.slot)} to ${displaySlot(slot)}${outgoing}`;
  }).join(' → ');
}

function renderComparisonPlayer(player, role, showProjection) {
  const side = element('div', 'audit-comparison-player');
  side.append(element('span', 'audit-player-role', role), element('strong', '', player?.name || 'Empty'));
  const score = showProjection && Number.isFinite(player?.projection) ? `${points.format(player.projection)} proj` : '';
  const context = element('small', '', [playerMeta(player), score].filter(Boolean).join(' · '));
  const marker = player?.availability === 'watch' ? displayStatus(player.status) : player?.projectedReturn ? 'IR' : '';
  if (marker) {
    const injury = element('abbr', 'audit-player-injury', marker);
    injury.title = player.status;
    injury.setAttribute('aria-label', player.status);
    if (context.textContent) context.append(' · ');
    context.append(injury);
  }
  if (context.textContent) side.append(context);
  return side;
}

function renderSwap(swap) {
  // Each finding is its own comparison card, with its slot, roles and player
  // context visible even when several findings belong to the same manager.
  const row = element('li', 'audit-finding');
  row.dataset.flagTone = findingTone(swap);
  const head = element('div', 'audit-finding-head');
  const type = element('span', 'audit-finding-type', findingName(swap));
  if (!swap.severity && swap.outgoing?.status) type.title = swap.outgoing.status;
  head.append(element('span', 'audit-slot', findingSlot(swap)), type);
  if (swap.severity) head.append(element('strong', 'audit-finding-gain', `${gapText(swap.gain, swap.severity)} pts`));

  const comparison = element('div', 'audit-comparison');
  const chained = swap.moves.length > 1;
  const incomingRole = swap.severity || chained ? 'Bench option' : 'Start';
  const arrow = element('span', 'audit-swap-arrow', '→');
  arrow.setAttribute('aria-hidden', 'true');
  comparison.append(renderComparisonPlayer(swap.outgoing, 'Current [Needs Replacement]', Boolean(swap.severity)), arrow,
    renderComparisonPlayer(swap.incoming, incomingRole, true));
  // Show prerequisite moves immediately below the slot chip, before the players.
  row.append(head);
  if (chained) row.append(element('p', 'audit-moves', swapInstruction(swap)));
  row.append(comparison);
  if (isLockedSwap(swap)) row.append(element('p', 'audit-lock-note', LOCKED_SWAP_NOTE));
  return row;
}

function renderProjectionFlag(swap, gapPlayers) {
  // Show the largest gap for this bench player and let the commissioner
  // inspect any other starters they could replace in the current lineup.
  const row = renderSwap(swap);
  if (gapPlayers.has(swap.incoming.id)) {
    row.append(element('p', 'audit-gap-overlap', 'This bench player also fills a flagged lineup gap.'));
  }
  if (swap.alternatives.length) {
    const details = element('details', 'audit-alternatives');
    const count = swap.alternatives.length;
    details.append(element('summary', '', `Compare ${count} other ${count === 1 ? 'starter' : 'starters'}`));
    const list = element('ul', 'audit-alternative-swaps');
    list.append(...swap.alternatives.map(renderSwap));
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
    const labels = [playerMeta(player), displayStatus(player?.status), player?.lock === 'locked' ? 'Locked' : ''].filter(Boolean);
    const identity = element('span', 'audit-player-identity');
    identity.append(element('strong', '', player?.name || 'Empty slot'));
    if (labels.length) identity.append(element('small', '', labels.join(' · ')));
    const projection = Number.isFinite(player?.projection) ? points.format(player.projection) : '—';
    row.append(element('span', 'audit-slot', displaySlot(slot)), identity, element('span', 'audit-player-points', projection));
    list.append(row);
  });
  return list;
}

function avatarUrl(avatar) {
  if (typeof avatar !== 'string' || !avatar) return '';
  if (/^[\w-]+$/.test(avatar)) return `https://sleepercdn.com/avatars/thumbs/${avatar}`;
  try {
    const url = new URL(avatar);
    return url.origin === 'https://sleepercdn.com' && /^\/(avatars|uploads|images)\//.test(url.pathname) ? url.href : '';
  } catch {
    return '';
  }
}

function renderTeamTile(team) {
  const initial = [...team.username][0]?.toUpperCase() || '–';
  const tile = element('span', 'audit-team-tile', initial);
  tile.setAttribute('aria-hidden', 'true');
  const sources = [...new Set([avatarUrl(team.leagueAvatar), avatarUrl(team.avatar)].filter(Boolean))];
  if (!sources.length) return tile;

  // Use the league avatar first, then the account avatar. Leave the initial in
  // place when neither image loads or the roster has no manager.
  const image = element('img');
  image.alt = '';
  image.loading = 'lazy';
  image.decoding = 'async';
  image.addEventListener('error', () => {
    if (sources.length) image.src = sources.shift();
    else image.remove();
  });
  image.src = sources.shift();
  tile.append(image);
  return tile;
}

const teamLabel = team => team.username || `Roster ${team.id}`;
const teamCardId = team => `audit-team-${team.id}`;

function teamFindings(team) {
  const flags = team.projectionFlags || [];
  return [...flags.filter(swap => swap.severity === 'severe'), ...(team.fixes || []), ...flags.filter(swap => swap.severity !== 'severe')];
}

function renderTeam(team) {
  const card = element('article', 'audit-team');
  card.id = teamCardId(team);
  card.tabIndex = -1;
  const findings = teamFindings(team);
  card.dataset.flagTone = findings.length ? findingTone(findings[0]) : team.status;
  const head = element('header', 'audit-team-head');
  const identity = element('h3', 'audit-team-title', teamLabel(team));
  const status = team.status === 'projection' ? findingName(findings[0])
    : team.status === 'fix' && team.fixes.every(isLockedSwap) ? 'Lineup gap' : teamStatuses[team.status];
  head.append(renderTeamTile(team), identity, element('span', 'audit-team-status', status));
  card.append(head);

  if (findings.length) {
    const gapPlayers = new Set((team.fixes || []).map(fix => fix.incoming.id));
    const list = element('ul', 'audit-findings');
    list.append(...findings.map(swap => swap.severity ? renderProjectionFlag(swap, gapPlayers) : renderSwap(swap)));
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
const teamFilters = { flagged: needsAttention, review: hasReview, all: () => true };

function fitSummaryFlagChips() {
  if (!flagSummary.clientWidth) return;
  // Let two-word labels wrap at the available width first. A wrapping chip
  // then hugs its longest word, while a one-line chip keeps both words together.
  const tags = [...flagSummary.querySelectorAll('.audit-flag-tag')];
  tags.forEach(tag => tag.classList.remove('is-wrapped'));
  const text = document.createRange();
  const wrapped = tags.filter(tag => {
    text.selectNodeContents(tag);
    return text.getClientRects().length > 1;
  });
  wrapped.forEach(tag => tag.classList.add('is-wrapped'));
}

function renderFlagSummary(teams) {
  // The mobile table groups actionable findings by manager and links to the
  // corresponding card. Review notes have no player swap or point gap.
  const groups = [];
  for (const team of teams) {
    const findings = teamFindings(team);
    if (!findings.length) continue;
    const group = element('tbody');
    const manager = element('th', 'audit-summary-team');
    manager.scope = 'rowgroup';
    manager.rowSpan = findings.length;
    const link = element('a', '', teamLabel(team));
    link.title = link.textContent;
    link.href = `#${teamCardId(team)}`;
    manager.append(link);
    for (const [index, swap] of findings.entries()) {
      const row = element('tr');
      if (index === 0) row.append(manager);
      const tone = findingTone(swap);
      const label = findingName(swap);
      const slot = element('td', 'audit-summary-slot');
      slot.title = findingSlot(swap);
      slot.append(element('span', 'audit-slot', slot.title));
      const flag = element('td', 'audit-summary-flag');
      const tag = element('span', 'audit-flag-tag', swap.severity ? summaryFlags[swap.severity] : label);
      tag.title = swap.severity ? label : swap.outgoing?.status || label;
      tag.dataset.flagTone = tone;
      flag.append(tag);
      const starting = element('td', 'audit-summary-player', swap.outgoing?.shortName || 'Empty');
      if (swap.outgoing) starting.title = swap.outgoing.name;
      const benched = element('td', 'audit-summary-player', swap.incoming.shortName);
      benched.title = swap.incoming.name;
      if (swap.moves.length > 1) {
        const moves = element('span', 'audit-summary-moves', '⇄');
        moves.setAttribute('aria-hidden', 'true');
        const instruction = swapInstruction(swap);
        benched.title = `${benched.title} · ${instruction}`;
        benched.append(moves, element('span', 'audit-sr-only', `. ${instruction}`));
      }
      if (isLockedSwap(swap)) {
        benched.title += ` · ${LOCKED_SWAP_NOTE}`;
        benched.append(element('span', 'audit-sr-only', `. ${LOCKED_SWAP_NOTE}`));
      }
      const gap = element('td', 'audit-summary-gap', Number.isFinite(swap.gain) ? gapText(swap.gain, swap.severity) : '—');
      if (swap.gain !== null) gap.title = `${gap.textContent} projected points`;
      gap.dataset.flagTone = tone;
      row.append(slot, flag, starting, benched, gap);
      group.append(row);
    }
    groups.push(group);
  }
  if (!groups.length) {
    const group = element('tbody');
    const row = element('tr');
    const message = element('td', 'audit-summary-empty', 'No flags in this view.');
    message.colSpan = 6;
    row.append(message);
    group.append(row);
    groups.push(group);
  }
  const table = byId('summary-table');
  for (const group of [...table.tBodies]) group.remove();
  table.append(...groups);
  fitSummaryFlagChips();
}

function renderTeams() {
  const groups = Object.fromEntries(Object.entries(teamFilters).map(([key, matches]) => [key, report.teams.filter(matches)]));
  for (const button of filterButtons) {
    const key = button.dataset.filter;
    button.disabled = false;
    button.setAttribute('aria-pressed', String(key === filter));
    button.querySelector('.audit-filter-count').textContent = groups[key].length;
  }
  const visible = groups[filter];
  const host = byId('teams');
  if (visible.length) {
    host.replaceChildren(...visible.map(renderTeam));
  } else {
    const empty = element('p', 'audit-empty', filter === 'flagged'
      ? 'No lineup gaps or projection flags found.' : 'No lineups need additional review.');
    host.replaceChildren(empty);
  }
  if (!flagSummary.hidden) renderFlagSummary(visible);
}

function renderReport(now, playersAvailable) {
  const checked = report.teams.filter(team => team.starters).length;
  const flagged = report.teams.filter(needsAttention).length;
  const fixes = report.teams.reduce((total, team) => total + (team.fixes?.length || 0), 0);
  // Bench comparisons can compete for the same slot. Highlight the largest
  // single projection gap so the league summary reflects a real option.
  const gain = Math.max(0, ...report.teams.map(biggestProjectionGap));
  const severity = projectionSeverity(gain);
  byId('flagged').textContent = flagged;
  byId('checked').textContent = `/ ${checked} checked`;
  byId('gaps').textContent = fixes;
  byId('projection-metric').dataset.flagTone = severity || '';
  byId('biggest-gap').textContent = report.projectionsAvailable ? (severity ? gapText(gain, severity) : points.format(0)) : '—';
  byId('projection-tier').textContent = severity ? PROJECTION_TIERS[severity].label : report.projectionsAvailable ? 'No projection flags' : 'Forecasts unavailable';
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
  byId('announcement').textContent = `${checked} teams checked. ${flagged} flagged. ${fixes} lineup gaps.`;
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
leagueButton.addEventListener('click', () => setLeagueMenu(leagueMenu.hidden));
leagueButton.addEventListener('keydown', event => {
  const key = event.key;
  if (key === 'Tab') setLeagueMenu(false);
  if (key === 'Escape' && !leagueMenu.hidden) {
    event.preventDefault();
    setLeagueMenu(false);
  }
  if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) {
    event.preventDefault();
    const wasOpen = !leagueMenu.hidden;
    if (!wasOpen) setLeagueMenu(true);
    if (key === 'Home') focusLeagueOption(0);
    else if (key === 'End') focusLeagueOption(leagueMenu.children.length - 1);
    else if (wasOpen) focusLeagueOption(activeLeagueIndex + (key === 'ArrowDown' ? 1 : -1));
  }
  if ((key === 'Enter' || key === ' ') && !leagueMenu.hidden) {
    event.preventDefault();
    chooseLeague(leagueMenu.children[activeLeagueIndex]?.dataset.leagueId);
  }
});
leagueMenu.addEventListener('click', event => chooseLeague(event.target.closest('[role="option"]')?.dataset.leagueId));
moreButton.addEventListener('click', () => setMoreMenu(moreMenu.hidden));
document.addEventListener('click', event => {
  if (!moreMenu.hidden && !byId('more').contains(event.target)) setMoreMenu(false);
  if (!leagueMenu.hidden && !byId('league-control').contains(event.target)) setLeagueMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || moreMenu.hidden) return;
  setMoreMenu(false);
  moreButton.focus();
});
byId('more').addEventListener('focusout', event => {
  if (!event.currentTarget.contains(event.relatedTarget)) setMoreMenu(false);
});
refreshButton.addEventListener('click', () => connect(session.username, true));
filters.addEventListener('click', event => {
  const button = event.target.closest('[data-filter]');
  if (!button || !report) return;
  filter = button.dataset.filter;
  renderTeams();
});
summaryToggle.addEventListener('click', () => {
  if (!report) return;
  const open = flagSummary.hidden;
  flagSummary.hidden = !open;
  summaryToggle.setAttribute('aria-expanded', String(open));
  if (open) renderFlagSummary(report.teams.filter(teamFilters[filter]));
});

// Refit the visible table when its width or font changes. Ignore height-only
// observations caused by the table itself as flags and rows change.
let summaryWidth = 0;
new ResizeObserver(([{ contentRect }]) => {
  if (contentRect.width === summaryWidth) return;
  summaryWidth = contentRect.width;
  fitSummaryFlagChips();
}).observe(flagSummary);
document.fonts.ready.then(fitSummaryFlagChips);

const params = new URLSearchParams(location.search);
syncNavigation();
connect(params.get('username')?.trim() || readStorage(USERNAME_KEY));
