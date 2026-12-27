// Lineup Audit compares the current Sleeper matchup with playable bench options.
// Compare in descending order so exact boundary values use the higher flag.
export const PROJECTION_TIERS = {
  severe: { minimum: 10, label: 'Severe Lineup Oversight' },
  major: { minimum: 7.5, label: 'Major Lineup Error' },
  error: { minimum: 5, label: 'Lineup Error' },
  warning: { minimum: 3, label: 'Lineup Warning' },
};
const projectionTiers = Object.entries(PROJECTION_TIERS);
const SCORE_EPSILON = 1e-9;

const NON_STARTING_SLOTS = new Set(['BN', 'BENCH', 'IR', 'RES', 'RESERVE', 'TAXI']);
const FLEX_POSITIONS = {
  FLEX: ['RB', 'WR', 'TE'],
  SUPER_FLEX: ['QB', 'RB', 'WR', 'TE'],
  REC_FLEX: ['WR', 'TE'],
  WRRB_FLEX: ['WR', 'RB'],
  IDP_FLEX: ['DL', 'LB', 'DB', 'DE', 'DT', 'CB', 'S', 'EDGE', 'LEO'],
};
const SLOT_LABELS = { FLEX: 'FLX', SUPER_FLEX: 'SFLX', REC_FLEX: 'WR/TE', WRRB_FLEX: 'WR/RB', IDP_FLEX: 'IDP FLX' };
const TEAM_ALIASES = { JAC: 'JAX', WSH: 'WAS', LA: 'LAR', OAK: 'LV', SD: 'LAC' };
const INJURED_RESERVE = 'Injured reserve';
const STATUS_LABELS = {
  Questionable: 'Q.', Doubtful: 'D.', [INJURED_RESERVE]: 'IR', 'Non-football injury': 'NFI',
  'Practice squad': 'PS', 'COVID list': 'COVID', Suspended: 'Susp.', 'Game canceled': 'Canceled',
  'Availability unverified': 'Unverified', 'IR · projected to play': 'IR · expected',
};
const UNAVAILABLE = new Map(Object.entries({
  o: 'Out', out: 'Out', ir: INJURED_RESERVE, injuredreserve: INJURED_RESERVE,
  pup: 'PUP', physicallyunabletoperform: 'PUP', sus: 'Suspended', suspended: 'Suspended',
  cov: 'COVID list', nfi: 'Non-football injury', nonfootballinjury: 'Non-football injury',
  inactive: 'Inactive', na: 'Inactive', practicesquad: 'Practice squad',
}));
const STARTED = new Set(['in_game', 'in_progress', 'complete', 'final', 'closed', 'post_game', 'suspended']);
const TEAM_PRIORITY = { severe: 0, fix: 1, major: 2, error: 3, warning: 4, review: 5, clear: 6, idle: 7 };

const normalizeTeam = value => TEAM_ALIASES[value] || value;
const normalizeStatus = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const playerId = value => value == null || value === '' || String(value) === '0' ? null : String(value);
const isGap = player => !player || player.availability === 'bye' || player.availability === 'out';
const byProjection = (a, b) => (b.projection ?? -Infinity) - (a.projection ?? -Infinity) || a.name.localeCompare(b.name);
const byGain = (a, b) => b.gain - a.gain;

// The cards, summary and review notes share display labels. Slot eligibility
// and availability still use Sleeper's underlying codes.
export const displaySlot = slot => SLOT_LABELS[slot] || slot;
export const displayStatus = status => STATUS_LABELS[status] || status;

export function displayUsername(username, ...displayNames) {
  const handle = username?.trim() || '';
  const normalized = handle.toLowerCase();
  // Sleeper can lowercase username and keep its casing in display_name. Only
  // adopt a display name when it spells the same handle.
  return displayNames.map(name => name?.trim()).find(name => name && name !== normalized && name.toLowerCase() === normalized) || handle;
}

export function projectionSeverity(gain) {
  // Tolerate floating-point noise at an exact inclusive scoring boundary.
  return projectionTiers.find(([, tier]) => gain >= tier.minimum - SCORE_EPSILON)?.[0] ?? null;
}

export function getStartingSlots(rosterPositions = []) {
  return Array.isArray(rosterPositions) ? rosterPositions.filter(slot => !NON_STARTING_SLOTS.has(slot)) : [];
}

function canFill(player, slot) {
  // Restrict quarterbacks to QB and SFLX in every audit swap, even when
  // Sleeper supplies an extra fantasy position. Other players can use theirs.
  if (player.position === 'QB') return slot === 'QB' || slot === 'SUPER_FLEX';
  const eligible = FLEX_POSITIONS[slot] || (slot === 'K/P' ? ['K/P', 'K', 'P'] : [slot]);
  return eligible.some(position => player.positions.includes(position));
}

function gameLock(game, score, now, easternDate) {
  const meta = score?.metadata;
  const statuses = [game.status, score?.status, meta?.status];
  if (meta?.has_started || meta?.is_in_progress || meta?.is_over || statuses.some(status => STARTED.has(status))) return 'locked';
  const kickoff = Number(score?.start_time) || Date.parse(meta?.date_time);
  if (kickoff > 0 && meta?.status !== 'flex-schedule') return kickoff <= now ? 'locked' : 'open';
  // The schedule's date is enough ahead of game day. On game day, require a
  // kickoff timestamp or a started signal to verify the slot's lock status.
  const date = game.date || score?.date;
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date > easternDate ? 'open' : 'unknown';
}

function buildWeekSchedule(schedule, scores, week, now) {
  const easternParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const parts = Object.fromEntries(easternParts.map(({ type, value }) => [type, value]));
  const easternDate = `${parts.year}-${parts.month}-${parts.day}`;
  const teamWeeks = new Map();
  const games = new Map();
  const scoreById = new Map(scores.map(score => [String(score.game_id), score]));

  // A missing game proves a bye only when that team has its full regular-season
  // slate. A partial schedule can still verify teams with an actual game.
  for (const game of schedule) {
    const gameWeek = Number(game.week);
    if (gameWeek < 1 || gameWeek > 18 || !Number.isInteger(gameWeek)) continue;
    for (const team of [normalizeTeam(game.home), normalizeTeam(game.away)]) {
      if (!team) continue;
      if (!teamWeeks.has(team)) teamWeeks.set(team, new Set());
      teamWeeks.get(team).add(gameWeek);
    }
    if (gameWeek === week) games.set(String(game.game_id), game);
  }
  for (const [id, score] of scoreById) {
    if (!games.has(id)) games.set(id, {
      status: score.status, date: score.date, home: score.metadata?.home_team, away: score.metadata?.away_team,
    });
  }

  const byTeam = new Map();
  for (const [id, game] of games) {
    const score = scoreById.get(id);
    const statuses = [game.status, score?.status, score?.metadata?.status];
    const canceled = score?.metadata?.canceled || statuses.some(status => status === 'canceled' || status === 'cancelled');
    const postponed = statuses.includes('postponed');
    const entry = { canceled, postponed, lock: canceled ? 'open' : postponed ? 'unknown' : gameLock(game, score, now, easternDate) };
    for (const team of [normalizeTeam(game.home), normalizeTeam(game.away)]) {
      if (!team) continue;
      const previous = byTeam.get(team);
      // A canceled listing can coexist with a replacement game for the same team.
      if (!previous || previous.canceled || previous.postponed) byTeam.set(team, entry);
    }
  }
  return { byTeam, fullSchedules: new Set([...teamWeeks].filter(([, weeks]) => weeks.size === 17).map(([team]) => team)) };
}

const NAME_SUFFIX = /\s(Jr\.?|Sr\.?|II|III|IV|V)$/i;

function playerNames(player, name, team) {
  if (player?.position === 'DEF') return { lastName: team || name, shortName: team || name };
  if (!player?.full_name && !player?.first_name && !player?.last_name) return { lastName: name, shortName: name };

  // Use the same surname in move instructions and the initial-based summary.
  // Prefer Sleeper's surname field and preserve suffixes supplied in full_name.
  const [first, ...rest] = name.trim().split(/\s+/);
  const given = player.first_name?.trim() || first;
  const family = player.last_name?.trim() || rest.join(' ');
  if (!family) return { lastName: name, shortName: name };
  const suffix = name.match(NAME_SUFFIX)?.[1];
  const lastName = suffix && !NAME_SUFFIX.test(family) ? `${family} ${suffix}` : family;
  return { lastName, shortName: `${[...given][0]}. ${lastName}` };
}

function describePlayer(id, player, stats, scoring, scoreProjection, weekSchedule, injuryKey) {
  const position = player?.position;
  const positions = player?.fantasy_positions?.length ? player.fantasy_positions : position ? [position] : [];
  const team = normalizeTeam(player?.team || player?.team_abbr || (position === 'DEF' ? id : null));
  const game = weekSchedule.byTeam.get(team);
  const projection = scoreProjection(stats, scoring, position);
  const name = player?.full_name?.trim() || [player?.first_name, player?.last_name].filter(Boolean).join(' ') || `Player ${id}`;
  const base = {
    id, position, positions, team, projection: Number.isFinite(projection) ? projection : null,
    name, ...playerNames(player, name, team),
  };

  if (!game && weekSchedule.fullSchedules.has(team)) {
    return { ...base, availability: 'bye', status: 'Bye', lock: 'open', projection: null };
  }
  if (game?.canceled) return { ...base, availability: 'out', status: 'Game canceled', lock: 'open', projection: null };

  const injury = normalizeStatus(player?.metadata?.[injuryKey] || player?.injury_status);
  const injuryStatus = UNAVAILABLE.get(injury);
  const rosterStatus = UNAVAILABLE.get(normalizeStatus(player?.status));
  // A nonzero weekly projection can precede activation from NFL injured reserve.
  // Ignore that IR designation and its stale inactive roster status, while keeping a confirmed Out.
  const projectedReturn = (injuryStatus === INJURED_RESERVE || rosterStatus === INJURED_RESERVE)
    && base.projection !== null && base.projection !== 0;
  const injuryOut = projectedReturn && injuryStatus === INJURED_RESERVE ? null : injuryStatus;
  const rosterOut = projectedReturn && (rosterStatus === INJURED_RESERVE || rosterStatus === 'Inactive') ? null : rosterStatus;
  const unavailable = injuryOut || rosterOut;
  const lock = game?.lock || (unavailable && !team ? 'open' : 'unknown');
  if (unavailable) {
    // A pregame out designation overrides any stale forecast. Keep the forecast
    // for locked players, who may have played before their status was updated.
    return { ...base, availability: 'out', status: unavailable, lock, projection: lock === 'locked' ? base.projection : 0 };
  }
  if (['q', 'questionable', 'd', 'doubtful'].includes(injury)) {
    return { ...base, availability: 'watch', status: ['d', 'doubtful'].includes(injury) ? 'Doubtful' : 'Questionable', lock };
  }
  if (!game || game.postponed || (player?.active === false && !projectedReturn)) {
    return { ...base, availability: 'unknown', status: 'Availability unverified', lock };
  }
  return { ...base, availability: 'available', status: projectedReturn ? 'IR · projected to play' : '', lock, projectedReturn };
}

// Review the full week's lineup, including moves that are now locked. An
// incoming RB can fill FLEX and move the current FLEX RB to an RB slot.
function findSwapPaths(lineup, slots, benchPlayer) {
  const paths = [];
  const queue = [{ player: benchPlayer, moves: [] }];
  const visited = new Set();
  for (const { player, moves } of queue) {
    for (const [index, slot] of slots.entries()) {
      const outgoing = lineup[index];
      if (visited.has(index) || !canFill(player, slot) || outgoing?.lock === 'unknown') continue;
      visited.add(index);
      const next = [...moves, { index, player }];
      paths.push({ index, outgoing, moves: next });
      if (!isGap(outgoing) && outgoing.availability !== 'unknown') queue.push({ player: outgoing, moves: next });
    }
  }
  return paths;
}

function planAvailabilityFixes(starters, slots, bench) {
  const lineup = [...starters];
  const candidates = bench.filter(player => player.availability === 'available' && player.lock !== 'unknown').sort(byProjection);
  const originalSlots = new Map(starters.flatMap((player, index) => player ? [[player.id, index]] : []));
  const fixes = [];

  // Each availability move adds a distinct playable bench player. Earlier fills
  // can move to make room for later ones. Reconstruct the resulting moves for display.
  for (const player of candidates) {
    const path = findSwapPaths(lineup, slots, player).find(({ outgoing }) => isGap(outgoing));
    if (!path) continue;
    path.moves.forEach(move => { lineup[move.index] = move.player; });
  }
  for (const [index, outgoing] of starters.entries()) {
    if (!isGap(outgoing) || lineup[index] === outgoing) continue;
    const moves = [];
    let target = index;
    while (target !== undefined) {
      const player = lineup[target];
      moves.push({ slot: slots[target], player });
      target = originalSlots.get(player.id);
    }
    const incoming = moves.at(-1).player;
    // An unavailable or empty slot contributes zero. In a chain, the net new
    // points come from the bench player because the other starters stay in.
    fixes.push({ index, slot: slots[index], outgoing, incoming, gain: incoming.projection, moves });
  }
  return fixes;
}

function findProjectionFlags(starters, slots, bench) {
  const bestByStarter = new Map();
  // Keep the strongest legal upgrade per outgoing starter across all bench
  // players, including swaps that require moving another starter first.
  for (const incoming of bench) {
    const canPlay = incoming.availability === 'available' || (incoming.availability === 'watch' && incoming.projection > 0);
    if (incoming.lock === 'unknown' || incoming.projection === null || !canPlay) continue;

    for (const { index, outgoing, moves } of findSwapPaths(starters, slots, incoming)) {
      if (isGap(outgoing) || outgoing.availability === 'unknown' || outgoing.projection === null) continue;
      const gain = incoming.projection - outgoing.projection;
      const severity = projectionSeverity(gain);
      if (!severity || gain <= (bestByStarter.get(outgoing.id)?.gain ?? 0)) continue;
      bestByStarter.set(outgoing.id, {
        slot: slots[index], outgoing, incoming, gain, severity,
        moves: moves.slice().reverse().map(move => ({ slot: slots[move.index], player: move.player })),
      });
    }
  }

  // The largest gain for each bench player heads their card. Comparisons with
  // other starters stay expandable, with each outgoing starter appearing once.
  const flagsByBenchPlayer = new Map();
  for (const swap of [...bestByStarter.values()].sort(byGain)) {
    const primary = flagsByBenchPlayer.get(swap.incoming.id);
    if (primary) primary.alternatives.push(swap);
    else flagsByBenchPlayer.set(swap.incoming.id, { ...swap, alternatives: [] });
  }
  return [...flagsByBenchPlayer.values()];
}

function auditTeam(team, roster, matchup, slots, getPlayer) {
  if (!matchup || !matchup.matchup_id) return { ...team, status: 'idle', message: 'No matchup this week.' };
  if (!Array.isArray(matchup.starters) || matchup.starters.length !== slots.length) {
    return { ...team, status: 'review', notes: ['Sleeper has not published a complete starting lineup.'] };
  }

  const getMatchupPlayer = (id, starterPoints) => {
    const player = getPlayer(id);
    // A nonzero matchup score confirms participation if Sleeper marked the
    // player out after kickoff. Keep their forecast for like-for-like review.
    const points = starterPoints ?? matchup.players_points?.[id];
    if (player.lock === 'locked' && player.availability === 'out' && Number.isFinite(points) && points !== 0) {
      return { ...player, availability: 'available', status: '' };
    }
    return player;
  };

  // Sleeper orders starters by the league's starting slots, with zero as the
  // empty slot placeholder. Use scores and roster membership from this matchup.
  const starters = matchup.starters.map((value, index) => {
    const id = playerId(value);
    return id ? getMatchupPlayer(id, matchup.starters_points?.[index]) : null;
  });
  const starterIds = starters.filter(Boolean).map(player => player.id);
  if (starterIds.length !== new Set(starterIds).size) {
    return { ...team, status: 'review', notes: ['Sleeper returned a duplicate starter. Refresh to check again.'] };
  }
  const reserved = new Set([...(roster.reserve || []), ...(roster.taxi || [])].map(String));
  const excluded = new Set([...starterIds, ...reserved]);
  const rosterIds = Array.isArray(roster.players) ? new Set(roster.players.map(playerId)) : null;
  const benchIds = (matchup.players || roster.players || []).map(playerId);
  const bench = [...new Set(benchIds)].filter(id => id && !excluded.has(id) && (!rosterIds || rosterIds.has(id)))
    .map(id => getMatchupPlayer(id)).sort(byProjection);

  const fixes = planAvailabilityFixes(starters, slots, bench);
  const projectionFlags = findProjectionFlags(starters, slots, bench);
  const filled = new Set(fixes.map(fix => fix.index));
  const notes = [];
  if (!starterIds.length && !bench.length) {
    notes.push('No players are available on this roster.');
  } else {
    starters.forEach((player, index) => {
      const where = `${displaySlot(slots[index])} · ${player?.name || 'Empty slot'}`;
      if (isGap(player) && !filled.has(index)) {
        const reason = player?.lock === 'unknown' ? 'Kickoff could not be verified.' : 'No eligible bench replacement.';
        notes.push(`${where}${player ? ` (${displayStatus(player.status)})` : ''} · ${reason}`);
      } else if (player?.availability === 'watch') {
        notes.push(`${where} (${displayStatus(player.status)})`);
      }
    });
  }
  if (starters.some(player => !isGap(player)
      && (player.lock === 'unknown' || player.availability === 'unknown'))) {
    notes.push('Availability or kickoff is unverified for one or more starters.');
  }
  const missingProjection = starters.some(player => !isGap(player)
    && player.lock !== 'unknown' && player.projection === null);
  const status = fixes.length ? 'fix' : projectionFlags.length ? 'projection' : notes.length || missingProjection ? 'review' : 'clear';
  return { ...team, status, fixes, projectionFlags, notes, missingProjection, starters, bench, reserved: reserved.size };
}

export function auditLeague({ league, rosters, users, matchups, players, schedule, scores, projections, scoreProjection, week, now = Date.now() }) {
  const slots = getStartingSlots(league.roster_positions);
  const weekSchedule = buildWeekSchedule(schedule, scores, week, now);
  const matchupByRoster = new Map(matchups.map(matchup => [matchup.roster_id, matchup]));
  const userById = new Map(users.map(user => [user.user_id, user]));
  const injuryKey = `injury_override_regular_${league.season}_${week}`;
  const playerCache = new Map();
  const getPlayer = id => {
    if (!playerCache.has(id)) playerCache.set(id, describePlayer(id, players[id], projections[id],
      league.scoring_settings, scoreProjection, weekSchedule, injuryKey));
    return playerCache.get(id);
  };

  const teams = rosters.map(roster => {
    const owner = userById.get(roster.owner_id);
    // Use the manager's Sleeper identity for audit cards. League-specific avatars
    // come from the member entry for the league being audited.
    const team = {
      id: roster.roster_id,
      username: owner?.username?.trim() || '',
      leagueAvatar: owner?.metadata?.avatar,
      avatar: owner?.avatar,
    };
    return auditTeam(team, roster, matchupByRoster.get(roster.roster_id), slots, getPlayer);
  });
  // Bring the largest Severe flags to the top of the board. Lineup gaps stay
  // ahead of the smaller projection tiers.
  teams.sort((a, b) => teamPriority(a) - teamPriority(b) || biggestProjectionGap(b) - biggestProjectionGap(a)
    || (b.fixes?.length || 0) - (a.fixes?.length || 0) || a.username.localeCompare(b.username) || a.id - b.id);
  // Check matchup-adjusted players so forecasts for players who participated
  // still count when their current roster status is Out.
  const hasProjection = player => !isGap(player) && player.projection !== null;
  const projectionsAvailable = teams.some(team => team.starters?.some(hasProjection) || team.bench?.some(hasProjection));
  return { teams, slots, byesVerified: weekSchedule.fullSchedules.size >= 32, projectionsAvailable };
}

function teamPriority(team) {
  const severity = team.projectionFlags?.[0]?.severity;
  if (severity === 'severe' || team.status === 'projection') return TEAM_PRIORITY[severity];
  return TEAM_PRIORITY[team.status];
}

export const biggestProjectionGap = team => team.projectionFlags?.[0]?.gain ?? 0;
export const needsAttention = team => team.status === 'fix' || team.status === 'projection';
