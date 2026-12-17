'use client'

import { useMemo } from 'react'
import { useQuery, useQueries, useQueryClient } from '@tanstack/react-query'
import { getTraces, getSpans, getEvaluations, getRagObservations } from '@/lib/api'
import type { Trace } from '@/lib/types'
import {
  computeTraceMetrics,
  computeAggregate,
  computeSlowThresholdMs,
  deriveHealth,
  type TraceMetrics,
  type TraceHealth,
  type AggregateMetrics,
} from '@/lib/metrics'
import {
  computeRagPageStats,
  ragLoadStateFromQuery,
  type RagLoadState,
  type RagPageStats,
} from '@/lib/ragMetrics'

export type { RagPageStats }

/** A trace plus its derived metrics + health, ready for table display. */
export interface EnrichedTrace {
  trace: Trace
  metrics: TraceMetrics | null
  health: TraceHealth
  /** True while this row's spans/evaluations are still loading. */
  loading: boolean
  /** Latest RAG observation summary, or its loading/error state. */
  rag: RagLoadState
}

export interface TracesWithMetrics {
  rows: EnrichedTrace[]
  aggregate: AggregateMetrics | null
  ragStats: RagPageStats
  total: number
  isPending: boolean
  isError: boolean
  error: Error | null
  isFetching: boolean
  refetch: () => void
  /** True until every per-trace enrichment query has resolved. */
  enriching: boolean
}

// Spans/evaluations/RAG rarely change once ingested; cache generously so revisiting
// the page or opening a detail view doesn't refetch.
const STALE_TIME = 60_000

/**
 * Fetches the trace list and enriches each trace by fanning out to the existing
 * per-trace endpoints via `useQueries`: spans, manual evaluations, and RAG
 * observations (1 + 3N requests for N listed traces).
 *
 * The per-trace queries reuse the same query keys as the trace detail page
 * (`['spans', id]`, `['evaluations', id]`, `['rag', id]`), so TanStack Query
 * deduplicates and caches them — opening a trace after viewing the list is instant.
 */
export function useTracesWithMetrics(): TracesWithMetrics {
  const queryClient = useQueryClient()
  const list = useQuery({
    queryKey: ['traces'],
    queryFn: () => getTraces(),
  })

  const traces = useMemo<Trace[]>(() => list.data?.items ?? [], [list.data])

  const spanQueries = useQueries({
    queries: traces.map((t) => ({
      queryKey: ['spans', t.trace_id],
      queryFn: () => getSpans(t.trace_id),
      staleTime: STALE_TIME,
    })),
  })

  const evalQueries = useQueries({
    queries: traces.map((t) => ({
      queryKey: ['evaluations', t.trace_id],
      queryFn: () => getEvaluations(t.trace_id),
      staleTime: STALE_TIME,
    })),
  })

  const ragQueries = useQueries({
    queries: traces.map((t) => ({
      queryKey: ['rag', t.trace_id],
      queryFn: () => getRagObservations(t.trace_id),
      staleTime: STALE_TIME,
    })),
  })

  // Recompute derived data whenever any underlying query result changes.
  // We depend on the queries' data arrays rather than the array identities.
  const spanData = spanQueries.map((q) => q.data)
  const evalData = evalQueries.map((q) => q.data)
  const spanPending = spanQueries.map((q) => q.isPending)
  const evalPending = evalQueries.map((q) => q.isPending)
  const ragSignal = ragQueries.map((q) => `${q.status}:${q.dataUpdatedAt}:${q.errorUpdatedAt}`)
  const perTraceFetching = [...spanQueries, ...evalQueries, ...ragQueries].some((q) => q.isFetching)

  const derived = useMemo(() => {
    const perTraceMetrics: TraceMetrics[] = []

    const partialRows = traces.map((trace, i) => {
      const spans = spanData[i]?.items ?? []
      const evals = evalData[i]?.items ?? []
      const loading = spanPending[i] || evalPending[i]
      const metrics =
        loading && !spanData[i] && !evalData[i]
          ? null
          : computeTraceMetrics(spans, evals, trace.metadata)
      if (metrics) perTraceMetrics.push(metrics)

      const rag = ragLoadStateFromQuery(ragQueries[i])

      return { trace, metrics, loading, rag }
    })

    const slowThresholdMs = computeSlowThresholdMs(
      perTraceMetrics.map((m) => m.durationMs),
    )

    const rows: EnrichedTrace[] = partialRows.map((r) => ({
      ...r,
      health: r.metrics
        ? deriveHealth(r.metrics, slowThresholdMs)
        : ('unknown' as TraceHealth),
    }))

    const ragStats = computeRagPageStats(rows.map((r) => r.rag))

    const aggregate = list.data
      ? computeAggregate(list.data.total, perTraceMetrics)
      : null

    const enriching =
      traces.length > 0 &&
      (spanPending.some(Boolean) || evalPending.some(Boolean) || ragStats.loading)

    return { rows, aggregate, ragStats, enriching }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    traces,
    list.data,
    // stringify the per-row loading/data signals so memo updates as they resolve
    spanData.map((d) => (d ? d.total : -1)).join(','),
    evalData.map((d) => (d ? d.total : -1)).join(','),
    spanPending.join(','),
    evalPending.join(','),
    ragSignal.join(','),
  ])

  const refetch = () => {
    void queryClient.invalidateQueries({ queryKey: ['traces'] })
    for (const t of traces) {
      void queryClient.invalidateQueries({ queryKey: ['spans', t.trace_id] })
      void queryClient.invalidateQueries({ queryKey: ['evaluations', t.trace_id] })
      void queryClient.invalidateQueries({ queryKey: ['rag', t.trace_id] })
    }
  }

  return {
    ...derived,
    total: list.data?.total ?? 0,
    isPending: list.isPending,
    isError: list.isError,
    error: (list.error as Error) ?? null,
    isFetching: list.isFetching || perTraceFetching,
    refetch,
  }
}
