import type { RankingsResponse } from "../lib/types.ts";
import { teamMark } from "../lib/teamMarks.ts";
import { EmptyState } from "./EmptyState.tsx";

type Props = {
  data: RankingsResponse | null;
  loading: boolean;
  onRefresh: () => void;
};

function formatAsOf(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(d);
}

export function RankingsView({ data, loading, onRefresh }: Props) {
  if (!data) {
    return <EmptyState title="Loading rankings…" />;
  }
  return (
    <section class="rankings" aria-label="FIFA World Ranking">
      <div class="rankings__head">
        <span class="rankings__meta">
          {data.source} · as of {formatAsOf(data.asOf)}
        </span>
        <button
          type="button"
          class="rankings__refresh"
          onClick={onRefresh}
          disabled={loading}
          aria-busy={loading}
        >
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      <ol class="rankings__list">
        {data.rankings.map((r) => {
          const mark = teamMark(r.team);
          return (
            <li key={r.team} class="rankings__row">
              <span class="rankings__rank">#{r.rank}</span>
              <span class={`rankings__mark${mark.flag ? " rankings__mark--flag" : ""}`}>
                {mark.text}
              </span>
              <span class="rankings__name">{r.team}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
