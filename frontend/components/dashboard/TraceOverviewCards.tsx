'use client'

import { Layers, Timer, BrainCircuit, GitBranch } from 'lucide-react'
import { MetricCard } from '@/components/dashboard/MetricCard'
import { formatDuration } from '@/lib/utils'
import type { AggregateMetrics } from '@/lib/metrics'
import type { RagPageStats } from '@/components/dashboard/useTracesWithMetrics'

interface TraceOverviewCardsProps {
  aggregate: AggregateMetrics | null
  ragStats: RagPageStats
  /** Trace list still loading. */
  loading: boolean
  /** Per-trace span/eval enrichment still resolving (derived stats firming up). */
  enriching: boolean
}

/**
 * Top-of-page summary band for /traces. Four derived metrics give an at-a-glance
 * sense of the pipeline before the user scans the table:
 *   - Total traces      (from the list endpoint)
 *   - Average latency   (mean of per-trace span durations)
 *   - RAG evaluated     (traces on this page whose latest RAG observation is scored)
 *   - Spans / trace     (mean span count across enriched traces)
 *
 * Everything except the total is derived client-side from the per-trace
 * requests, so it covers only the traces loaded on this page.
 */
export function TraceOverviewCards({ aggregate, ragStats, loading, enriching }: TraceOverviewCardsProps) {
  const enriched = aggregate?.enrichedCount ?? 0
  const enrichedLabel = `across ${enriched} ${enriched === 1 ? 'trace' : 'traces'}`
  const pending = loading || (enriching && enriched === 0)

  const ragSublabel =
    ragStats.loaded === 0
      ? 'no traces loaded'
      : `scored · of ${ragStats.loaded} loaded on this page` +
        (ragStats.unavailable > 0 ? ` · ${ragStats.unavailable} unavailable` : '')

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <MetricCard
        label="Total traces"
        icon={Layers}
        accent="brand"
        countTo={aggregate?.totalTraces ?? 0}
        loading={loading}
        sublabel={
          aggregate && aggregate.totalTraces > 0 ? 'ingested all-time' : 'none yet'
        }
      />

      <MetricCard
        label="Avg latency"
        icon={Timer}
        accent="kind-retrieval"
        value={
          aggregate?.avgLatencyMs != null ? formatDuration(Math.round(aggregate.avgLatencyMs)) : '—'
        }
        loading={pending}
        sublabel={aggregate?.avgLatencyMs != null ? enrichedLabel : 'no timing data'}
      />

      <MetricCard
        label="RAG evaluated"
        icon={BrainCircuit}
        accent="kind-evaluation"
        value={ragStats.loaded === 0 ? '—' : `${ragStats.scored}/${ragStats.loaded}`}
        loading={loading || ragStats.loading}
        sublabel={ragSublabel}
      />

      <MetricCard
        label="Spans / trace"
        icon={GitBranch}
        accent="kind-llm"
        value={
          aggregate?.avgSpansPerTrace != null
            ? aggregate.avgSpansPerTrace.toFixed(1)
            : '—'
        }
        loading={pending}
        sublabel={aggregate?.avgSpansPerTrace != null ? enrichedLabel : 'no spans'}
      />
    </div>
  )
}
