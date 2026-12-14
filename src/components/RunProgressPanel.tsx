import React from 'react';
import { AlertTriangle, CheckCircle2, Pause, Play, X } from 'lucide-react';
import type { Client, Run } from '../types/portal';

interface RunProgressPanelProps {
  run: Run | null;
  client: Client | null;
  currentQuestionText: string;
  currentTrial: number | null;
  onPause: () => void;
  onResume: (run: Run) => void;
  onDismiss: () => void;
}

export const RunProgressPanel: React.FC<RunProgressPanelProps> = ({
  run,
  client,
  currentQuestionText,
  currentTrial,
  onPause,
  onResume,
  onDismiss,
}) => {
  if (!run) return null;

  const processed = run.done + run.failed;
  const remaining = Math.max(0, run.total - processed);
  const pct = run.total > 0 ? Math.min(100, Math.round((processed / run.total) * 100)) : 0;

  return (
    <div className="no-print rounded-[12px] border border-[#e6e2d8] bg-white px-5 py-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#1c1b18]">
            {run.status === 'running' && (
              <span>
                {client?.name || '고객사'} · {run.month} 실행 중
              </span>
            )}
            {run.status === 'paused' && (
              <>
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#d97706]" />
                <span className="text-[#92400e]">
                  {client?.name || '고객사'} · {run.month} 일시정지됨
                </span>
              </>
            )}
            {run.status === 'done' && (
              <>
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803d]" />
                <span className="text-[#14532d]">
                  {client?.name || '고객사'} · {run.month} 실행 완료
                </span>
              </>
            )}
            <span className="font-mono text-xs font-normal text-[#57544c] tabular-nums">
              완료 {run.done} · 실패 {run.failed} · 남음 {remaining} (전체 {run.total})
            </span>
          </div>

          {run.status === 'running' && currentQuestionText && (
            <p className="truncate text-xs text-[#57544c]">
              현재 질문{currentTrial && client && client.repeats > 1 ? ` (${currentTrial}/${client.repeats}회차)` : ''}: {currentQuestionText}
            </p>
          )}
          {run.note && (
            <p className="text-xs font-medium text-[#92400e]">{run.note}</p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {run.status === 'running' && (
            <button
              type="button"
              onClick={onPause}
              className="inline-flex items-center gap-1.5 rounded-[9px] border border-[#dfdcd2] bg-white px-3 py-1.5 text-xs font-medium text-[#1c1b18] hover:bg-[#f6f4ee] whitespace-nowrap shrink-0"
              aria-label="실행 일시정지"
            >
              <Pause className="h-3.5 w-3.5" />
              일시정지
            </button>
          )}
          {run.status === 'paused' && remaining > 0 && (
            <button
              type="button"
              onClick={() => onResume(run)}
              className="inline-flex items-center gap-1.5 rounded-[9px] bg-[#1f3a8a] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#172c6b] whitespace-nowrap shrink-0"
              aria-label="남은 질문 이어하기"
            >
              <Play className="h-3.5 w-3.5" />
              이어하기 ({remaining}개 남음)
            </button>
          )}
          {run.status !== 'running' && (
            <button
              type="button"
              onClick={onDismiss}
              className="rounded-lg p-1.5 text-[#848075] hover:bg-[#f4f2ec] hover:text-[#1c1b18]"
              aria-label="진행 패널 닫기"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 flex items-center gap-3">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#efeae0]">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              run.status === 'paused'
                ? 'bg-[#d97706]'
                : run.status === 'done'
                  ? 'bg-[#15803d]'
                  : 'bg-[#1f3a8a]'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <span className="font-mono text-xs text-[#57544c] tabular-nums">{pct}%</span>
      </div>
    </div>
  );
};
