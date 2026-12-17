import { AlertTriangle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { scoreColor, scoreLevel } from '@/lib/metrics'
import { RAG_SUMMARY_META, type EvalStatusMeta, type RagLoadState } from '@/lib/ragMetrics'

type Size = 'sm' | 'md'

export function RagStatusChip({ meta, size = 'sm', title }: { meta: EvalStatusMeta; size?: Size; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center rounded-full font-mono font-semibold',
        size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs',
        meta.pulse && 'animate-pulse',
      )}
      style={{
        backgroundColor: `hsl(var(--${meta.token}) / 0.15)`,
        color: `hsl(var(--${meta.token}))`,
      }}
    >
      {meta.label}
    </span>
  )
}

export function RagScorePill({ score, size = 'sm', prefix }: { score: number; size?: Size; prefix?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full font-mono font-semibold tabular-nums',
        size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs',
      )}
      style={{
        backgroundColor: `hsl(var(--score-${scoreLevel(score)}) / 0.15)`,
        color: scoreColor(score),
      }}
    >
      {prefix}
      {Math.round(score * 100)}%
    </span>
  )
}

export function RagJudgeBadge({ label }: { label: string }) {
  return (
    <span
      className="inline-flex items-center rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold"
      style={{ backgroundColor: 'hsl(var(--brand) / 0.12)', color: 'hsl(var(--brand))' }}
    >
      {label}
    </span>
  )
}

export function RagFallbackBadge({ reason }: { reason: string | null }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold"
      style={{ backgroundColor: 'hsl(var(--score-warn) / 0.12)', color: 'hsl(var(--score-warn))' }}
      title={reason ? `LLM judge failed (${reason}); heuristic scores shown` : 'LLM judge failed; heuristic scores shown'}
    >
      <AlertTriangle className="h-3 w-3" />
      Fallback
    </span>
  )
}

/**
 * Status / latest overall score / evaluator for one trace's RAG result.
 * Score appears only for the 'scored' state; every other state is a labelled chip.
 */
export function RagResultSummary({ rag, size = 'sm' }: { rag: RagLoadState; size?: Size }) {
  if (rag.status === 'loading') {
    return <span className="inline-block h-5 w-24 animate-pulse rounded bg-muted align-middle" />
  }
  if (rag.status === 'error') {
    return (
      <RagStatusChip
        size={size}
        meta={{ label: 'Unavailable', token: 'score-fail' }}
        title={`Could not load RAG results: ${rag.message}`}
      />
    )
  }

  const { summary } = rag
  if (summary.state === 'none') {
    return (
      <span className="text-xs text-muted-foreground/60" title="No RAG observations on this trace">
        —
      </span>
    )
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {summary.state === 'scored' && summary.score !== null ? (
        <RagScorePill score={summary.score} size={size} />
      ) : (
        <RagStatusChip meta={RAG_SUMMARY_META[summary.state]} size={size} />
      )}
      {summary.evaluatorLabel && <RagJudgeBadge label={summary.evaluatorLabel} />}
      {summary.fallback && <RagFallbackBadge reason={summary.fallbackReason} />}
    </span>
  )
}
