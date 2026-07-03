import { rankingTable, FIFA_RANKING_AS_OF } from "../../src/lib/fifaRanking.ts";
import type { RankingsResponse } from "../../src/lib/types.ts";

const APP_NAME = "4dl World Cup 2026";

/**
 * Serve the FIFA World Ranking so the Rankings tab can refresh it without a
 * client redeploy. Today the source is the maintained snapshot in fifaRanking.ts
 * (single source of truth, also used by the bracket/match seeds). To make Refresh
 * pull a live feed, replace the body of this handler with the upstream fetch and
 * keep the same RankingsResponse shape — the client needs no change.
 */
export default async function handler(): Promise<Response> {
  const body: RankingsResponse = {
    app: APP_NAME,
    source: "FIFA World Ranking (snapshot)",
    asOf: FIFA_RANKING_AS_OF,
    lastUpdated: new Date().toISOString(),
    rankings: rankingTable(),
  };
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, no-cache",
      "netlify-cdn-cache-control": "public, durable, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
