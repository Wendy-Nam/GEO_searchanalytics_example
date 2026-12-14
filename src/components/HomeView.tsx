import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Download,
  Play,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { Answer, AppSettings, Client, Question, Run } from '../types/portal';
import {
  computeCompletedActiveTrials,
  computeMonthMetrics,
  formatDateYmd,
  getPreviousMonth,
} from '../lib/detection';

type SortKey = 'unrun_first' | 'name_asc' | 'delta_desc' | 'delta_asc';

interface HomeViewProps {
  clients: Client[];
  questions: Question[];
  answers: Answer[];
  runs: Run[];
  settings: AppSettings;
  selectedMonth: string;
  activeRunId: string | null;
  onSelectClient: (clientId: string) => void;
  onOpenCreateClient: () => void;
  onCreateSampleClient: () => Promise<void>;
  onResumeRun: (run: Run) => void;
  onOpenBackupSettings: () => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  clients,
  questions,
  answers,
  runs,
  settings,
  selectedMonth,
  activeRunId,
  onSelectClient,
  onOpenCreateClient,
  onCreateSampleClient,
  onResumeRun,
  onOpenBackupSettings,
}) => {
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('unrun_first');

  const prevMonth = getPreviousMonth(selectedMonth);

  // 14-day backup reminder check
  const backupOverdueDays = useMemo(() => {
    if (clients.length === 0) return null;
    if (!settings.lastExportAt) {
      return answers.length > 0 ? 15 : null;
    }
    const diffMs = Date.now() - Date.parse(settings.lastExportAt);
    const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    return days >= 14 ? days : null;
  }, [clients.length, answers.length, settings.lastExportAt]);

  // Paused runs (deduplicated to latest paused run per client+month)
  const pausedRuns = useMemo(() => {
    const seen = new Set<string>();
    const list: Run[] = [];
    for (const r of runs) {
      if (r.status !== 'paused') continue;
      if (r.id === activeRunId) continue;
      const key = `${r.clientId}::${r.month}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const client = clients.find((c) => c.id === r.clientId);
      if (!client) continue;
      const prog = computeCompletedActiveTrials(client, questions, answers, r.month);
      if (prog.expected > prog.done) {
        list.push(r);
      }
    }
    return list;
  }, [runs, activeRunId, clients, questions, answers]);

  // Compute summary rows for all clients
  const clientRows = useMemo(() => {
    return clients.map((client) => {
      const curr = computeMonthMetrics(client, questions, answers, selectedMonth);
      const prev = computeMonthMetrics(client, questions, answers, prevMonth);
      const progress = computeCompletedActiveTrials(client, questions, answers, selectedMonth);
      const delta =
        curr.brand.mentionRate !== null && prev.brand.mentionRate !== null
          ? curr.brand.mentionRate - prev.brand.mentionRate
          : null;

      const clientAnswers = answers.filter((a) => a.clientId === client.id && !a.error);
      const lastRunAt =
        clientAnswers.length > 0
          ? clientAnswers.reduce(
              (latest, a) => (a.createdAt > latest ? a.createdAt : latest),
              clientAnswers[0].createdAt
            )
          : null;

      const isCompletedThisMonth = progress.expected > 0 && progress.done >= progress.expected;
      const isUnrunThisMonth = progress.done === 0;

      return {
        client,
        curr,
        delta,
        progress,
        lastRunAt,
        isCompletedThisMonth,
        isUnrunThisMonth,
      };
    });
  }, [clients, questions, answers, selectedMonth, prevMonth]);

  const completedClientCount = clientRows.filter((r) => r.isCompletedThisMonth).length;

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? clientRows.filter(
          (r) =>
            r.client.name.toLowerCase().includes(q) ||
            r.client.brand.name.toLowerCase().includes(q) ||
            r.client.memo.toLowerCase().includes(q)
        )
      : clientRows;

    return [...filtered].sort((a, b) => {
      if (sortBy === 'name_asc') {
        return a.client.name.localeCompare(b.client.name, 'ko');
      }
      if (sortBy === 'delta_desc') {
        const av = a.delta ?? -9999;
        const bv = b.delta ?? -9999;
        return bv - av || a.client.name.localeCompare(b.client.name, 'ko');
      }
      if (sortBy === 'delta_asc') {
        const av = a.delta ?? 9999;
        const bv = b.delta ?? 9999;
        return av - bv || a.client.name.localeCompare(b.client.name, 'ko');
      }
      // unrun_first
      const aScore = a.isUnrunThisMonth ? 0 : a.isCompletedThisMonth ? 2 : 1;
      const bScore = b.isUnrunThisMonth ? 0 : b.isCompletedThisMonth ? 2 : 1;
      return aScore - bScore || a.client.name.localeCompare(b.client.name, 'ko');
    });
  }, [clientRows, search, sortBy]);

  return (
    <div className="mx-auto max-w-[1160px] space-y-6">
      {/* 14-Day Backup Reminder */}
      {backupOverdueDays !== null && (
        <div className="flex flex-col gap-3 rounded-[12px] border border-[#e6d5b8] bg-[#fdfaf2] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 text-sm text-[#78350f]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#d97706]" />
            <span>
              {settings.lastExportAt
                ? `마지막 JSON 백업 이후 ${backupOverdueDays}일이 지났습니다. 데이터 유실 방지를 위해 정기 백업을 권장합니다.`
                : '아직 전체 JSON 백업을 내보낸 기록이 없습니다. 브라우저 데이터 보호를 위해 주기적으로 백업하세요.'}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenBackupSettings}
            className="inline-flex items-center gap-1.5 rounded-[9px] border border-[#d97706]/40 bg-white px-3.5 py-1.5 text-xs font-medium text-[#92400e] hover:bg-[#fef3c7]/40 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            지금 백업하기
          </button>
        </div>
      )}

      {/* Header + Top Summary */}
      <div className="flex flex-col gap-4 border-b border-[#e6e2d8] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1c1b18]">고객사 목록</h1>
          <p className="mt-1.5 text-sm text-[#57544c] tabular-nums">
            기준 월 {selectedMonth} · 이번 달 실행 완료{' '}
            <strong className="font-mono font-semibold text-[#1c1b18]">
              {completedClientCount} / {clients.length}
            </strong>
            개 고객사
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenCreateClient}
          className="inline-flex items-center gap-2 rounded-[10px] bg-[#1f3a8a] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#172c6b] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          고객사 추가
        </button>
      </div>

      {/* Paused Runs Resume Strip */}
      {pausedRuns.length > 0 && (
        <section className="rounded-[12px] border border-[#e6d5b8] bg-white px-5 py-4 space-y-2.5">
          <div className="text-xs font-semibold text-[#92400e]">
            일시정지된 실행 ({pausedRuns.length}건) — 홈에서 바로 이어하기
          </div>
          <div className="divide-y divide-[#f0ede6]">
            {pausedRuns.map((run) => {
              const client = clients.find((c) => c.id === run.clientId);
              if (!client) return null;
              const prog = computeCompletedActiveTrials(client, questions, answers, run.month);
              const remaining = Math.max(0, prog.expected - prog.done);
              return (
                <div
                  key={run.id}
                  className="flex flex-col gap-2 py-2.5 first:pt-1 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="text-sm text-[#1c1b18]">
                    <span className="font-semibold">{client.name}</span>
                    <span className="mx-2 text-[#b5b0a3]">·</span>
                    <span className="font-mono text-xs text-[#57544c] tabular-nums">
                      {run.month} (완료 {prog.done} / {prog.expected})
                    </span>
                    {run.note && (
                      <span className="ml-2 text-xs text-[#92400e]">— {run.note}</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onResumeRun(run)}
                    className="inline-flex items-center gap-1.5 rounded-[9px] bg-[#1f3a8a] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#172c6b] whitespace-nowrap shrink-0"
                  >
                    <Play className="h-3.5 w-3.5" />
                    이어하기 ({remaining}개 남음)
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Search & Sort Controls (when clients exist) */}
      {clients.length > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#848075]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="고객사명, 브랜드명, 메모 검색..."
              aria-label="고객사 검색"
              className="w-full rounded-[10px] border border-[#dfdcd2] bg-white py-2 pl-10 pr-8 text-sm text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#848075] hover:text-[#1c1b18]"
                aria-label="검색어 지우기"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="home-sort-select" className="text-xs text-[#57544c] whitespace-nowrap">
              정렬
            </label>
            <select
              id="home-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="rounded-[10px] border border-[#dfdcd2] bg-white px-3 py-2 text-sm text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
            >
              <option value="unrun_first">미실행 우선</option>
              <option value="name_asc">이름순</option>
              <option value="delta_desc">증감 높은 순</option>
              <option value="delta_asc">증감 낮은 순</option>
            </select>
          </div>
        </div>
      )}

      {/* Empty State or Cards Grid */}
      {clients.length === 0 ? (
        <div className="rounded-[12px] border border-[#e6e2d8] bg-white px-8 py-14 text-center">
          <div className="mx-auto max-w-md space-y-4">
            <h2 className="text-lg font-semibold text-[#1c1b18]">
              등록된 고객사가 아직 없습니다
            </h2>
            <p className="text-sm leading-6 text-[#57544c]">
              담당 기업 고객의 브랜드·별칭·도메인과 경쟁사를 등록하고, 매달 고정 질문을 실행해 AI 답변 노출 추이를 추적하세요. 모든 데이터는 브라우저 IndexedDB에만 저장됩니다.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={onOpenCreateClient}
                className="inline-flex items-center gap-2 rounded-[10px] bg-[#1f3a8a] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#172c6b] whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                첫 고객사 추가
              </button>
              <button
                type="button"
                onClick={onCreateSampleClient}
                className="inline-flex items-center gap-2 rounded-[10px] border border-[#dfdcd2] bg-white px-4 py-2.5 text-sm font-medium text-[#1c1b18] hover:bg-[#f6f4ee] whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-4 w-4 text-[#1f3a8a]" />
                샘플 고객사 만들기 (샘플에듀)
              </button>
            </div>
          </div>
        </div>
      ) : filteredAndSorted.length === 0 ? (
        <div className="rounded-[12px] border border-[#e6e2d8] bg-white px-6 py-12 text-center text-sm text-[#848075]">
          검색 조건과 일치하는 고객사가 없습니다.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {filteredAndSorted.map(
            ({ client, curr, delta, progress, lastRunAt, isUnrunThisMonth }) => {
              const pct =
                progress.expected > 0
                  ? Math.min(100, Math.round((progress.done / progress.expected) * 100))
                  : 0;

              return (
                <div
                  key={client.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectClient(client.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectClient(client.id);
                    }
                  }}
                  className="group flex cursor-pointer flex-col justify-between rounded-[12px] border border-[#e6e2d8] bg-white p-5 text-left transition-colors hover:border-[#c8c3b6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1f3a8a]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="truncate text-base font-semibold text-[#1c1b18] group-hover:text-[#1f3a8a]">
                          {client.name}
                        </h2>
                        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-[#848075]">
                          <span>{client.brand.name}</span>
                          <span>·</span>
                          <span>경쟁사 {client.competitors.length}</span>
                          {client.repeats === 3 && (
                            <>
                              <span>·</span>
                              <span>3회 반복</span>
                            </>
                          )}
                          {isUnrunThisMonth && (
                            <>
                              <span>·</span>
                              <span className="font-medium text-[#b45309]">이번 달 미실행</span>
                            </>
                          )}
                        </div>
                      </div>
                      <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-[#b5b0a3] transition-transform group-hover:translate-x-0.5 group-hover:text-[#1f3a8a]" />
                    </div>

                    {client.memo && (
                      <p className="mt-2 line-clamp-1 text-xs text-[#57544c]">{client.memo}</p>
                    )}

                    <div className="mt-5 grid grid-cols-2 gap-4 border-t border-[#f0ede6] pt-4">
                      <div>
                        <div className="text-xs text-[#848075]">언급률</div>
                        <div className="mt-1 font-mono text-2xl font-semibold text-[#1f3a8a] tabular-nums">
                          {curr.brand.mentionRate !== null ? `${curr.brand.mentionRate}%` : '-'}
                        </div>
                        <div className="mt-1 text-xs tabular-nums">
                          {delta === null ? (
                            <span className="text-[#848075]">전월 비교 없음</span>
                          ) : delta > 0 ? (
                            <span className="font-medium text-[#15803d]">▲ +{delta}%p</span>
                          ) : delta < 0 ? (
                            <span className="font-medium text-[#b91c1c]">▼ {delta}%p</span>
                          ) : (
                            <span className="text-[#57544c]">변동 없음 (0%p)</span>
                          )}
                        </div>
                      </div>

                      <div>
                        <div className="text-xs text-[#848075]">인용률</div>
                        <div className="mt-1 font-mono text-2xl font-semibold text-[#1c1b18] tabular-nums">
                          {curr.brand.citationRate !== null ? `${curr.brand.citationRate}%` : '-'}
                        </div>
                        <div className="mt-1 text-xs text-[#848075] tabular-nums">
                          평균 순위 {curr.brand.avgRank !== null ? `${curr.brand.avgRank}위` : '-'}
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#57544c]">진행도</span>
                        <span className="font-mono font-medium text-[#1c1b18] tabular-nums">
                          {progress.done} / {progress.expected}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#efeae0]">
                        <div
                          className="h-full rounded-full bg-[#1f3a8a] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-[#f0ede6] pt-3 text-xs text-[#848075] tabular-nums">
                    <span>마지막 실행일 {formatDateYmd(lastRunAt)}</span>
                    <span className="font-mono">{client.model}</span>
                  </div>
                </div>
              );
            }
          )}
        </div>
      )}
    </div>
  );
};
