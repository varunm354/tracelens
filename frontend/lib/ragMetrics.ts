/**
 * Pure helpers for RAG observation metric display (Phase 9.4).
 *
 * All functions are free of side-effects so they can be used in components,
 * tests, or any server-side utility without importing the React runtime.
 */

import type { RagEvaluationResult, RagObservation } from '@/lib/types'

// ---------------------------------------------------------------------------
// Metric ordering + display labels
// ---------------------------------------------------------------------------

/** Canonical display order for the four generated RAG metrics. */
export const RAG_METRIC_ORDER = [
  'context_relevance',
  'faithfulness',
  'answer_quality',
  'overall',
] as const

export type RagMetricName = (typeof RAG_METRIC_ORDER)[number]

export const RAG_METRIC_LABELS: Record<string, string> = {
  context_relevance: 'Context relevance',
  faithfulness: 'Faithfulness',
  answer_quality: 'Answer quality',
  overall: 'Overall',
}

// ---------------------------------------------------------------------------
// Lookup helpers
// ---------------------------------------------------------------------------

/** Return the EvaluationResult row for a specific metric, or undefined. */
export function findRagMetric(
  obs: RagObservation,
  metric: string,
): RagEvaluationResult | undefined {
  return obs.evaluations.find((e) => e.metric === metric)
}

/**
 * The observation's overall score, or null unless both the observation and its
 * `overall` metric row are complete with a finite score. 0 is a valid score.
 */
export function getRagOverallScore(obs: RagObservation): number | null {
  if (obs.evaluation_status !== 'complete') return null
  const row = findRagMetric(obs, 'overall')
  if (!row || row.status !== 'complete') return null
  return typeof row.score === 'number' && Number.isFinite(row.score) ? row.score : null
}

// ---------------------------------------------------------------------------
// Latest-observation policy
// ---------------------------------------------------------------------------

function createdAtMs(obs: RagObservation): number {
  const ms = Date.parse(obs.created_at)
  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms
}

/** Newest first by created_at; ties broken by rag_observation_id (descending). */
export function compareObservationsNewestFirst(a: RagObservation, b: RagObservation): number {
  const diff = createdAtMs(b) - createdAtMs(a)
  if (diff !== 0) return diff
  if (a.rag_observation_id === b.rag_observation_id) return 0
  return a.rag_observation_id < b.rag_observation_id ? 1 : -1
}

export function sortObservationsNewestFirst(observations: RagObservation[]): RagObservation[] {
  return [...observations].sort(compareObservationsNewestFirst)
}

/**
 * The single observation that represents a trace's RAG result: the newest one,
 * regardless of status. A newer failed or skipped observation is not hidden
 * behind an older completed one.
 */
export function selectLatestObservation(observations: RagObservation[]): RagObservation | null {
  return observations.length === 0 ? null : sortObservationsNewestFirst(observations)[0]
}

/**
 * - scored:   complete, with a complete numeric overall score
 * - unscored: complete, but the overall metric is missing, failed, or null
 * - running / failed / skipped: the observation's evaluation_status
 * - none:     the trace has no RAG observations
 */
export type RagSummaryState = 'scored' | 'unscored' | 'running' | 'failed' | 'skipped' | 'none'

export interface RagSummary {
  state: RagSummaryState
  /** The latest observation, which drives this summary. */
  observation: RagObservation | null
  /** Non-null only when state === 'scored'. */
  score: number | null
  /** Judge label for the latest observation, or null when it has no results. */
  evaluatorLabel: string | null
  fallback: boolean
  fallbackReason: string | null
  observationCount: number
}

function summaryState(obs: RagObservation): RagSummaryState {
  switch (obs.evaluation_status) {
    case 'complete':
      return getRagOverallScore(obs) === null ? 'unscored' : 'scored'
    case 'running':
    case 'failed':
    case 'skipped':
      return obs.evaluation_status
    default:
      return 'unscored'
  }
}

/** Query-level state for a trace's RAG data; loading and fetch errors stay distinct from 'none'. */
export type RagLoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; summary: RagSummary }

/** The subset of a TanStack Query result needed to derive a RagLoadState. */
export interface RagQuerySnapshot {
  data?: { items: RagObservation[] }
  isError: boolean
  error: unknown
}

/**
 * Error wins over data: TanStack Query keeps the last successful `data` after a
 * failed refetch, and that must not be shown as current. While a refetch is
 * merely in flight (no error yet), the cached result stays visible.
 */
export function ragLoadStateFromQuery(q: RagQuerySnapshot | undefined): RagLoadState {
  if (q?.isError) {
    const message = q.error instanceof Error ? q.error.message : 'Request failed'
    return { status: 'error', message }
  }
  if (q?.data) return { status: 'ready', summary: summarizeRag(q.data.items) }
  return { status: 'loading' }
}

/** RAG coverage across the traces loaded on a page (not the database total). */
export interface RagPageStats {
  loaded: number
  /** Traces whose latest observation is complete with a numeric overall score. */
  scored: number
  /** Traces whose RAG request failed. */
  unavailable: number
  /** True while any RAG request on this page is still pending. */
  loading: boolean
}

export function computeRagPageStats(states: RagLoadState[]): RagPageStats {
  return {
    loaded: states.length,
    scored: states.filter((s) => s.status === 'ready' && s.summary.state === 'scored').length,
    unavailable: states.filter((s) => s.status === 'error').length,
    loading: states.some((s) => s.status === 'loading'),
  }
}

/** Summarize a trace's RAG result from its latest observation only (never averaged). */
export function summarizeRag(observations: RagObservation[]): RagSummary {
  const observation = selectLatestObservation(observations)
  if (!observation) {
    return {
      state: 'none',
      observation: null,
      score: null,
      evaluatorLabel: null,
      fallback: false,
      fallbackReason: null,
      observationCount: 0,
    }
  }
  return {
    state: summaryState(observation),
    observation,
    score: getRagOverallScore(observation),
    evaluatorLabel: formatJudgeLabel(observation),
    fallback: hasFallback(observation),
    fallbackReason: getFallbackReason(observation),
    observationCount: observations.length,
  }
}

// ---------------------------------------------------------------------------
// Judge provenance helpers
// ---------------------------------------------------------------------------

/**
 * Short judge label for the evaluator that actually produced the results,
 * taken from the `overall` row when present. Returns null when the observation
 * has no evaluation results (e.g. skipped).
 * Examples: "Heuristic", "Heuristic (LLM fallback)", "LLM · gpt-4.1-mini"
 */
export function formatJudgeLabel(obs: RagObservation): string | null {
  const row = findRagMetric(obs, 'overall') ?? obs.evaluations[0]
  if (!row) return null

  const evaluator = row.evaluator ?? 'unknown'

  if (evaluator === 'heuristic') {
    return hasFallback(obs) ? 'Heuristic (LLM fallback)' : 'Heuristic'
  }

  if (evaluator === 'llm') {
    const model = typeof row.metadata?.model === 'string' ? row.metadata.model : null
    return model ? `LLM · ${model}` : 'LLM'
  }

  return evaluator.charAt(0).toUpperCase() + evaluator.slice(1)
}

/** True if any evaluation result has fallback_used=true in its metadata. */
export function hasFallback(obs: RagObservation): boolean {
  return obs.evaluations.some((e) => e.metadata?.fallback_used === true)
}

/** Return the fallback_reason from the first evaluation result that has one. */
export function getFallbackReason(obs: RagObservation): string | null {
  for (const e of obs.evaluations) {
    const reason = e.metadata?.fallback_reason
    if (typeof reason === 'string' && reason.length > 0) return reason
  }
  return null
}

// ---------------------------------------------------------------------------
// Evaluation status helpers
// ---------------------------------------------------------------------------

export type EvalStatusMeta = {
  label: string
  /** Design token name — e.g. 'score-pass', 'score-fail', 'kind-function' */
  token: string
  pulse?: boolean
}

export const EVAL_STATUS_META: Record<string, EvalStatusMeta> = {
  complete: { label: 'Evaluated', token: 'score-pass' },
  skipped: { label: 'Not evaluated', token: 'kind-function' },
  running: { label: 'Running…', token: 'score-warn', pulse: true },
  failed: { label: 'Failed', token: 'score-fail' },
}

/** Display metadata for a RagSummaryState (used where no score is shown). */
export const RAG_SUMMARY_META: Record<RagSummaryState, EvalStatusMeta> = {
  scored: EVAL_STATUS_META.complete,
  unscored: { label: 'No overall score', token: 'score-warn' },
  running: EVAL_STATUS_META.running,
  failed: EVAL_STATUS_META.failed,
  skipped: EVAL_STATUS_META.skipped,
  none: { label: 'No RAG data', token: 'kind-function' },
}

export function getEvalStatusMeta(status: string): EvalStatusMeta {
  return EVAL_STATUS_META[status] ?? { label: status, token: 'kind-function' }
}
