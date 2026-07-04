import type { Match, MatchStatus } from "./types.ts";

/**
 * Merge live provider data onto the static schedule spine.
 *
 * This is the most fragile code in the project, so the rules are explicit:
 *
 *  - The static schedule is the source of truth for fixtures, venue, stage,
 *    group, and kickoff. Live data only DECORATES it (status, score, scorers).
 *  - Join on FIFA `matchNumber`, which both openfootball and football-data.org
 *    expose. Do NOT join on team names — knockout matches read as TBD until
 *    teams resolve, so name joins break for the round of 32 and beyond.
 *  - Backstop join: same canonical `stadiumId` + same UTC date + closest
 *    kickoff slot, used only when a match number is missing on one side.
 *  - Venue is NEVER taken from the live provider. A silent venue mismatch would
 *    drop BC Place matches from the default view — the one failure we forbid.
 *  - Team names are only overwritten when the static value is a placeholder
 *    (e.g. "Winner Group A", "1A", "TBD") and the live provider has resolved
 *    the real team.
 */

const SLOT_TOLERANCE_MS = 3 * 60 * 60 * 1000; // 3h window for the backstop join

function utcDateKey(iso: string): string {
  return iso.slice(0, 10); // ISO is already UTC (…Z); first 10 chars = YYYY-MM-DD
}

/** True if a static team string is an unresolved placeholder, not a real team. */
export function isPlaceholderTeam(name: string | undefined): boolean {
  if (!name) return true;
  const n = name.trim();
  if (!n) return true;
  if (/^(winner|runner|loser|tbd|tba)/i.test(n)) return true;
  if (/\b(group|match)\b/i.test(n)) return true;
  // Slot codes like "1A", "2B", "W73", "RU-C".
  if (/^[wlru]*-?\d*[a-l]$/i.test(n)) return true;
  if (/^[wl]\d{1,3}$/i.test(n)) return true;
  // Best-third-place codes like "3A/B/C/D/F", "3C/E/F/H/I" — a digit followed
  // by a slash-separated list of group letters.
  if (/^\d[a-l](\/[a-l])+$/i.test(n)) return true;
  return false;
}

type Indexed = { match: Match; index: number };

const TEAM_ALIASES: ReadonlyMap<string, string> = new Map([
  ["bosnia and herzegovina", "bosnia & herzegovina"],
  ["bosnia-herzegovina", "bosnia & herzegovina"],
  ["cabo verde", "cape verde"],
  ["cape verde islands", "cape verde"],
  ["congo dr", "dr congo"],
  ["cote d ivoire", "ivory coast"],
  ["cote d'ivoire", "ivory coast"],
  ["côte d'ivoire", "ivory coast"],
  ["united states", "usa"],
  ["united states of america", "usa"],
]);

/**
 * Canonical key for a team name: lowercased, de-accented, alias-folded. Lets the
 * app treat provider spelling variants ("Congo DR" vs "DR Congo") as one team.
 */
export function normalizedTeamKey(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/&/g, "and")
    .replace(/[^\p{Letter}\p{Number}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return TEAM_ALIASES.get(base) ?? base;
}

/**
 * Canonical display spelling, keyed by `normalizedTeamKey`. Live providers spell
 * some teams differently from the app's own vocabulary (football-data.org resolves
 * a knockout slot as "United States"; the schedule and every name-keyed table use
 * "USA"). Folding a resolved name to its canonical spelling is what keeps flags,
 * FIFA seeds, and standings working no matter which source filled the slot.
 *
 * Values must match the TEAM_ALIASES fold targets above and the keys in
 * teamMarks.ts / fifaRanking.ts.
 */
const CANONICAL_TEAM_NAMES: ReadonlyMap<string, string> = new Map([
  ["usa", "USA"],
  ["bosnia & herzegovina", "Bosnia & Herzegovina"],
  ["cape verde", "Cape Verde"],
  ["dr congo", "DR Congo"],
  ["ivory coast", "Ivory Coast"],
]);

/**
 * Preferred display spelling for a real team name. Placeholders (slot codes like
 * "W81") and teams with no known variant pass through unchanged.
 */
function canonicalTeamName(name: string): string {
  if (isPlaceholderTeam(name)) return name;
  return CANONICAL_TEAM_NAMES.get(normalizedTeamKey(name)) ?? name;
}

/** Fold every match's home/away name to its canonical display spelling. */
function canonicalizeTeams(matches: Match[]): Match[] {
  return matches.map((m) => {
    const homeTeam = canonicalTeamName(m.homeTeam);
    const awayTeam = canonicalTeamName(m.awayTeam);
    if (homeTeam === m.homeTeam && awayTeam === m.awayTeam) return m;
    return { ...m, homeTeam, awayTeam };
  });
}

function teamSlotKey(m: Match): string | undefined {
  if (isPlaceholderTeam(m.homeTeam) || isPlaceholderTeam(m.awayTeam)) return undefined;
  const kickoff = new Date(m.kickoffUtc).toISOString();
  return [
    kickoff,
    normalizedTeamKey(m.homeTeam),
    normalizedTeamKey(m.awayTeam),
  ].join("|");
}

function buildLiveIndex(live: Match[]) {
  const byNumber = new Map<number, Match>();
  const byVenueDate = new Map<string, Indexed[]>();
  const byTeamSlot = new Map<string, Match>();
  // Exact UTC kickoff → live match. Used as a last resort for knockout matches
  // whose static spine still has placeholder team names (e.g. "1A", "Winner Group A")
  // when the live provider has no match number and no venue. World Cup knockout
  // matches are never co-scheduled at the exact same UTC time, so this key is safe.
  const byKickoffUtc = new Map<string, Match>();
  live.forEach((m, index) => {
    if (typeof m.matchNumber === "number") byNumber.set(m.matchNumber, m);
    if (m.stadiumId && m.stadiumId !== "unknown") {
      const key = `${m.stadiumId}|${utcDateKey(m.kickoffUtc)}`;
      const arr = byVenueDate.get(key);
      if (arr) arr.push({ match: m, index });
      else byVenueDate.set(key, [{ match: m, index }]);
    }
    const teamKey = teamSlotKey(m);
    if (teamKey && (!m.stadiumId || m.stadiumId === "unknown")) byTeamSlot.set(teamKey, m);
    if (m.kickoffUtc) {
      try {
        byKickoffUtc.set(new Date(m.kickoffUtc).toISOString(), m);
      } catch { /* ignore unparseable dates */ }
    }
  });
  return { byNumber, byVenueDate, byTeamSlot, byKickoffUtc };
}

function findLiveMatch(
  staticMatch: Match,
  index: ReturnType<typeof buildLiveIndex>,
): Match | undefined {
  // 1. Primary join: FIFA match number.
  if (typeof staticMatch.matchNumber === "number") {
    const hit = index.byNumber.get(staticMatch.matchNumber);
    if (hit) return hit;
  }

  // 2. Backstop: same stadium + same UTC date + closest kickoff within tolerance.
  const key = `${staticMatch.stadiumId}|${utcDateKey(staticMatch.kickoffUtc)}`;
  const candidates = index.byVenueDate.get(key);
  if (candidates && candidates.length > 0) {
    const target = new Date(staticMatch.kickoffUtc).getTime();
    let best: Match | undefined;
    let bestDelta = Infinity;
    for (const { match } of candidates) {
      const delta = Math.abs(new Date(match.kickoffUtc).getTime() - target);
      if (delta < bestDelta && delta <= SLOT_TOLERANCE_MS) {
        best = match;
        bestDelta = delta;
      }
    }
    if (best) return best;
  }

  // 3. Last-resort group-stage fallback: some providers publish current scores
  // without a venue or FIFA match number. Only join when kickoff and both real
  // team names match after provider-name normalization.
  const teamKey = teamSlotKey(staticMatch);
  if (teamKey) return index.byTeamSlot.get(teamKey);

  // 4. Exact-kickoff fallback for unresolved placeholder-team knockout matches.
  // Triggered when football-data.org returns neither a FIFA match number nor a
  // venue (both are absent on the free tier for WC knockout rounds), and the
  // static spine still has placeholder team names so step 3 cannot apply.
  // Safe because WC knockout matches are never co-scheduled at the same UTC time.
  if (isPlaceholderTeam(staticMatch.homeTeam) || isPlaceholderTeam(staticMatch.awayTeam)) {
    try {
      const kickoffKey = new Date(staticMatch.kickoffUtc).toISOString();
      const hit = index.byKickoffUtc.get(kickoffKey);
      if (hit) return hit;
    } catch { /* ignore */ }
  }

  return undefined;
}

const REAL_STATUSES: ReadonlySet<MatchStatus> = new Set<MatchStatus>([
  "scheduled",
  "live",
  "halftime",
  "finished",
  "postponed",
  "cancelled",
]);

/** Merge one live match's live-only fields onto a static match. */
function decorate(staticMatch: Match, live: Match): Match {
  const merged: Match = { ...staticMatch };

  if (live.status && REAL_STATUSES.has(live.status)) {
    merged.status = live.status;
  }
  if (typeof live.homeScore === "number") merged.homeScore = live.homeScore;
  if (typeof live.awayScore === "number") merged.awayScore = live.awayScore;
  if (typeof live.homePens === "number") merged.homePens = live.homePens;
  if (typeof live.awayPens === "number") merged.awayPens = live.awayPens;
  if (live.winner) merged.winner = live.winner;
  if (live.scorers && live.scorers.length) merged.scorers = live.scorers;
  if (live.providerId) merged.providerId = live.providerId;
  if (live.lastUpdated) merged.lastUpdated = live.lastUpdated;

  // Resolve placeholder team names from the live provider, but never replace a
  // real static name with a live placeholder.
  if (isPlaceholderTeam(staticMatch.homeTeam) && !isPlaceholderTeam(live.homeTeam)) {
    if (!merged.homeSlot) merged.homeSlot = staticMatch.homeTeam;
    merged.homeTeam = live.homeTeam;
  }
  if (isPlaceholderTeam(staticMatch.awayTeam) && !isPlaceholderTeam(live.awayTeam)) {
    if (!merged.awaySlot) merged.awaySlot = staticMatch.awayTeam;
    merged.awayTeam = live.awayTeam;
  }

  return merged;
}

export function mergeMatches(staticMatches: Match[], liveMatches: Match[]): Match[] {
  if (!liveMatches.length) return canonicalizeTeams(staticMatches.map((m) => ({ ...m })));
  const index = buildLiveIndex(liveMatches);
  const merged = staticMatches.map((m) => {
    const live = findLiveMatch(m, index);
    return live ? decorate(m, live) : { ...m };
  });
  return resolveKnockoutTeams(merged);
}

/**
 * Resolve W{N} / L{N} placeholder team names from finished matches in the
 * merged list. The live provider does not always back-fill team names into
 * future knockout fixtures, so we derive them locally once the source match
 * is finished and its own teams are real (non-placeholder).
 */
export function resolveKnockoutTeams(matches: Match[]): Match[] {
  const byNumber = new Map<number, Match>();
  for (const m of matches) {
    if (typeof m.matchNumber === "number") byNumber.set(m.matchNumber, m);
  }

  function derive(placeholder: string): string | undefined {
    const m = /^([wWlL])(\d{1,3})$/.exec(placeholder);
    if (!m) return undefined;
    const wantWinner = m[1].toLowerCase() === "w";
    const src = byNumber.get(Number(m[2]));
    if (!src || src.status !== "finished") return undefined;
    if (isPlaceholderTeam(src.homeTeam) || isPlaceholderTeam(src.awayTeam)) return undefined;
    // Prefer the provider's explicit winner — it is correct for penalty/ET
    // outcomes even when the scoreline is level or pen goals didn't parse.
    if (src.winner === "home" || src.winner === "away") {
      const homeWon = src.winner === "home";
      return wantWinner === homeWon ? src.homeTeam : src.awayTeam;
    }
    // Fallback: penalties first, then the full-time score.
    const homeScore = src.homePens ?? src.homeScore;
    const awayScore = src.awayPens ?? src.awayScore;
    if (typeof homeScore !== "number" || typeof awayScore !== "number" || homeScore === awayScore) return undefined;
    const homeWon = homeScore > awayScore;
    return wantWinner === homeWon ? src.homeTeam : src.awayTeam;
  }

  const resolved = matches.map((m) => {
    const needsHome = isPlaceholderTeam(m.homeTeam);
    const needsAway = isPlaceholderTeam(m.awayTeam);
    if (!needsHome && !needsAway) return m;
    const resolvedHome = needsHome ? (derive(m.homeTeam) ?? m.homeTeam) : m.homeTeam;
    const resolvedAway = needsAway ? (derive(m.awayTeam) ?? m.awayTeam) : m.awayTeam;
    if (resolvedHome === m.homeTeam && resolvedAway === m.awayTeam) return m;
    return {
      ...m,
      homeTeam: resolvedHome,
      awayTeam: resolvedAway,
      homeSlot: needsHome && resolvedHome !== m.homeTeam && !m.homeSlot ? m.homeTeam : m.homeSlot,
      awaySlot: needsAway && resolvedAway !== m.awayTeam && !m.awaySlot ? m.awayTeam : m.awaySlot,
    };
  });
  // Fold provider spelling variants (e.g. "United States" -> "USA") to the app's
  // canonical name so flags, seeds, and standings resolve regardless of source.
  return canonicalizeTeams(resolved);
}
