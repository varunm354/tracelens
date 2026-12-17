import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  computeRagPageStats,
  formatJudgeLabel,
  ragLoadStateFromQuery,
  type RagQuerySnapshot,
  getRagOverallScore,
  selectLatestObservation,
  sortObservationsNewestFirst,
  summarizeRag,
} from './ragMetrics'
import type { RagEvaluationResult, RagObservation } from './types'

const METRICS = ['context_relevance', 'faithfulness', 'answer_quality', 'overall']

function result(
  metric: string,
  score: number | null,
  overrides: Partial<RagEvaluationResult> = {},
): RagEvaluationResult {
  return {
    evaluation_result_id: `er-${metric}`,
    trace_id: 't1',
    rag_observation_id: 'o1',
    span_id: null,
    metric,
    score,
    reason: 'r',
    source: 'generated',
    evaluator: 'heuristic',
    judge_version: 'heuristic_v0',
    status: 'complete',
    error: null,
    metadata: null,
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

function observation(
  id: string,
  createdAt: string,
  overrides: Partial<RagObservation> = {},
): RagObservation {
  return {
    rag_observation_id: id,
    trace_id: 't1',
    question: 'q',
    answer: 'a',
    model: null,
    contexts: [],
    latency_ms: null,
    usage: null,
    reference_answer: null,
    metadata: null,
    evaluation_status: 'complete',
    created_at: createdAt,
    evaluations: METRICS.map((m) => result(m, 0.5)),
    ...overrides,
  }
}

test('latest observation is newest by created_at, regardless of input order', () => {
  const a = observation('a', '2026-01-01T00:00:00Z')
  const b = observation('b', '2026-01-03T00:00:00Z')
  const c = observation('c', '2026-01-02T00:00:00Z')
  assert.equal(selectLatestObservation([a, b, c])?.rag_observation_id, 'b')
  assert.deepEqual(
    sortObservationsNewestFirst([a, b, c]).map((o) => o.rag_observation_id),
    ['b', 'c', 'a'],
  )
})

test('equal created_at is broken deterministically by id', () => {
  const x = observation('aaa', '2026-01-01T00:00:00Z')
  const y = observation('bbb', '2026-01-01T00:00:00Z')
  assert.equal(selectLatestObservation([x, y])?.rag_observation_id, 'bbb')
  assert.equal(selectLatestObservation([y, x])?.rag_observation_id, 'bbb')
})

test('newer failed observation is not hidden behind an older success', () => {
  const ok = observation('old', '2026-01-01T00:00:00Z')
  const failed = observation('new', '2026-01-02T00:00:00Z', {
    evaluation_status: 'failed',
    evaluations: [result('overall', null, { status: 'failed', error: 'boom', evaluator: 'llm' })],
  })
  const summary = summarizeRag([ok, failed])
  assert.equal(summary.state, 'failed')
  assert.equal(summary.score, null)
  assert.equal(summary.observation?.rag_observation_id, 'new')
  assert.equal(summary.observationCount, 2)
})

test('newer skipped observation is reported as skipped with no evaluator', () => {
  const ok = observation('old', '2026-01-01T00:00:00Z')
  const skipped = observation('new', '2026-01-02T00:00:00Z', {
    evaluation_status: 'skipped',
    evaluations: [],
  })
  const summary = summarizeRag([ok, skipped])
  assert.equal(summary.state, 'skipped')
  assert.equal(summary.score, null)
  assert.equal(summary.evaluatorLabel, null)
})

test('multiple observations are not averaged: latest score is used as-is', () => {
  const high = observation('old', '2026-01-01T00:00:00Z', {
    evaluations: METRICS.map((m) => result(m, 0.9)),
  })
  const low = observation('new', '2026-01-02T00:00:00Z', {
    evaluations: METRICS.map((m) => result(m, 0.1)),
  })
  assert.equal(summarizeRag([high, low]).score, 0.1)
})

test('zero is a valid scored result', () => {
  const zero = observation('z', '2026-01-01T00:00:00Z', {
    evaluations: METRICS.map((m) => result(m, 0)),
  })
  const summary = summarizeRag([zero])
  assert.equal(summary.state, 'scored')
  assert.equal(summary.score, 0)
})

test('complete observation without a usable overall score is unscored, not zero', () => {
  const missing = observation('m', '2026-01-01T00:00:00Z', {
    evaluations: METRICS.filter((m) => m !== 'overall').map((m) => result(m, 0.7)),
  })
  const nullScore = observation('n', '2026-01-01T00:00:00Z', {
    evaluations: [result('overall', null)],
  })
  const failedRow = observation('f', '2026-01-01T00:00:00Z', {
    evaluations: [result('overall', 0.8, { status: 'failed' })],
  })
  for (const obs of [missing, nullScore, failedRow]) {
    assert.equal(getRagOverallScore(obs), null)
    const summary = summarizeRag([obs])
    assert.equal(summary.state, 'unscored')
    assert.equal(summary.score, null)
  }
})

test('score is withheld unless the observation itself is complete', () => {
  const running = observation('r', '2026-01-01T00:00:00Z', { evaluation_status: 'running' })
  assert.equal(getRagOverallScore(running), null)
  assert.equal(summarizeRag([running]).state, 'running')
})

test('no observations yields the none state', () => {
  const summary = summarizeRag([])
  assert.equal(summary.state, 'none')
  assert.equal(summary.observation, null)
  assert.equal(summary.score, null)
})

test('evaluator provenance distinguishes heuristic, LLM, and heuristic fallback', () => {
  const heuristic = observation('h', '2026-01-01T00:00:00Z')
  const llm = observation('l', '2026-01-01T00:00:00Z', {
    evaluations: METRICS.map((m) =>
      result(m, 0.9, {
        evaluator: 'llm',
        judge_version: 'openai_v1',
        metadata: { model: 'gpt-4.1-mini', fallback_used: false },
      }),
    ),
  })
  const fallback = observation('f', '2026-01-01T00:00:00Z', {
    evaluations: METRICS.map((m) =>
      result(m, 0.4, { metadata: { fallback_used: true, fallback_reason: 'timeout' } }),
    ),
  })

  assert.equal(formatJudgeLabel(heuristic), 'Heuristic')
  assert.equal(formatJudgeLabel(llm), 'LLM · gpt-4.1-mini')
  assert.equal(formatJudgeLabel(fallback), 'Heuristic (LLM fallback)')

  const fb = summarizeRag([fallback])
  assert.equal(fb.fallback, true)
  assert.equal(fb.fallbackReason, 'timeout')
  assert.doesNotMatch(fb.evaluatorLabel ?? '', /^LLM/)
  assert.equal(summarizeRag([llm]).fallback, false)
})

test('failed refresh with retained data is unavailable; successful retry restores the result', () => {
  const v1 = { items: [observation('o1', '2026-01-01T00:00:00Z', {
    evaluations: METRICS.map((m) => result(m, 0.9)),
  })] }
  const v2 = { items: [observation('o2', '2026-01-02T00:00:00Z', {
    evaluations: METRICS.map((m) =>
      result(m, 0.6, { evaluator: 'llm', metadata: { model: 'gpt-4.1-mini' } }),
    ),
  })] }
  const other: RagQuerySnapshot = { data: v1, isError: false, error: null }

  // Initial success.
  let q: RagQuerySnapshot = { data: v1, isError: false, error: null }
  let state = ragLoadStateFromQuery(q)
  assert.equal(state.status, 'ready')
  assert.equal(state.status === 'ready' && state.summary.score, 0.9)

  // A refresh in flight keeps the cached result visible.
  const refreshing = { ...q, isFetching: true, status: 'success' }
  state = ragLoadStateFromQuery(refreshing)
  assert.equal(state.status === 'ready' && state.summary.score, 0.9)

  // Refresh fails; TanStack Query keeps the earlier data alongside the error.
  q = { data: v1, isError: true, error: new Error('HTTP 500') }
  state = ragLoadStateFromQuery(q)
  assert.deepEqual(state, { status: 'error', message: 'HTTP 500' })
  assert.deepEqual(computeRagPageStats([state, ragLoadStateFromQuery(other)]), {
    loaded: 2,
    scored: 1,
    unavailable: 1,
    loading: false,
  })

  // Retry succeeds with new data: current score and evaluator return.
  q = { data: v2, isError: false, error: null }
  state = ragLoadStateFromQuery(q)
  assert.equal(state.status, 'ready')
  if (state.status === 'ready') {
    assert.equal(state.summary.score, 0.6)
    assert.equal(state.summary.evaluatorLabel, 'LLM · gpt-4.1-mini')
  }
  assert.deepEqual(computeRagPageStats([state, ragLoadStateFromQuery(other)]), {
    loaded: 2,
    scored: 2,
    unavailable: 0,
    loading: false,
  })
})

test('no data and no error is loading; non-Error failures get a generic message', () => {
  assert.deepEqual(ragLoadStateFromQuery(undefined), { status: 'loading' })
  assert.deepEqual(ragLoadStateFromQuery({ isError: false, error: null }), { status: 'loading' })
  assert.deepEqual(ragLoadStateFromQuery({ isError: true, error: 'x' }), {
    status: 'error',
    message: 'Request failed',
  })
  assert.equal(computeRagPageStats([{ status: 'loading' }]).loading, true)
})
