'use client'

import { BrainCircuit } from 'lucide-react'
import { Panel } from '@/components/dashboard/Panel'
import { RAGObservationCard } from '@/components/dashboard/RAGObservationCard'
import { sortObservationsNewestFirst } from '@/lib/ragMetrics'
import type { RagObservation } from '@/lib/types'

interface RAGEvaluationPanelProps {
  observations: RagObservation[]
}

/**
 * Every RAG observation on the trace, newest first. Scores are never averaged
 * across observations; the newest one is marked as the source of the summary.
 */
export function RAGEvaluationPanel({ observations }: RAGEvaluationPanelProps) {
  const sorted = sortObservationsNewestFirst(observations)

  return (
    <Panel
      title="RAG Evaluations"
      count={observations.length}
      actions={
        observations.length > 1 ? (
          <span className="text-[11px] text-muted-foreground">Newest first</span>
        ) : undefined
      }
    >
      {sorted.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <BrainCircuit className="h-6 w-6 text-muted-foreground/50" />
          <p className="text-xs text-muted-foreground">
            No RAG observations recorded for this trace.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {sorted.map((obs, i) => (
            <RAGObservationCard
              key={obs.rag_observation_id}
              obs={obs}
              isLatest={i === 0}
            />
          ))}
        </div>
      )}
    </Panel>
  )
}
