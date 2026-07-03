/**
 * FIFA Men's World Ranking, official pre-tournament snapshot (11 June 2026).
 * Source: https://inside.fifa.com/fifa-world-ranking/men
 *
 * Static by design — rankings update monthly and the small in-tournament
 * shuffle isn't worth re-seeding for. Covers exactly the 48 World Cup 2026
 * qualifiers, keyed by the same team-name strings used throughout the app
 * (see teamMarks.ts for the equivalent flag map).
 */
import type { RankingRow } from "./types.ts";

const FIFA_RANKING: Record<string, number> = {
  Argentina: 1,
  Spain: 2,
  France: 3,
  England: 4,
  Portugal: 5,
  Brazil: 6,
  Morocco: 7,
  Netherlands: 8,
  Belgium: 9,
  Germany: 10,
  Croatia: 11,
  Colombia: 13,
  Mexico: 14,
  Senegal: 15,
  Uruguay: 16,
  USA: 17,
  Japan: 18,
  Switzerland: 19,
  Iran: 20,
  Turkey: 22,
  Ecuador: 23,
  Austria: 24,
  "South Korea": 25,
  Australia: 27,
  Algeria: 28,
  Egypt: 29,
  Canada: 30,
  Norway: 31,
  "Ivory Coast": 33,
  Panama: 34,
  Sweden: 38,
  "Czech Republic": 40,
  Paraguay: 41,
  Scotland: 42,
  Tunisia: 45,
  "DR Congo": 46,
  Uzbekistan: 50,
  Qatar: 56,
  Iraq: 57,
  "South Africa": 60,
  "Saudi Arabia": 61,
  Jordan: 63,
  "Bosnia & Herzegovina": 64,
  "Cape Verde": 67,
  Ghana: 73,
  Curaçao: 82,
  Haiti: 83,
  "New Zealand": 85,
};

export function fifaRank(team: string): number | undefined {
  return FIFA_RANKING[team];
}

/** Date the static ranking snapshot reflects (ISO date, no time). */
export const FIFA_RANKING_AS_OF = "2026-06-11";

/** The full ranking as a list, sorted best-first. */
export function rankingTable(): RankingRow[] {
  return Object.entries(FIFA_RANKING)
    .map(([team, rank]) => ({ team, rank }))
    .sort((a, b) => a.rank - b.rank);
}
