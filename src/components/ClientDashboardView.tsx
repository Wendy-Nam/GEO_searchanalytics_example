import React, { useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDownRight, ArrowUpRight, Play, Plus, Users } from 'lucide-react';
import {
  BRAND_COLOR,
  COMPETITOR_COLORS,
  type Answer,
  type Client,
  type Question,
} from '../types/portal';
import {
  buildCategoryBrandRates,
  buildMonthlyTrendSeries,
  buildTopCitedDomains,
  computeCompletedActiveTrials,
  computeMonthChanges,
  computeMonthMetrics,
  getPreviousMonth,
} from '../lib/detection';

interface ClientDashboardViewProps {
  client: Client;
  questions: Question[];
  answers: Answer[];
  selectedMonth: string;
  isAnyRunActive: boolean;
  onChangeMonth: (month: string) => void;
  onRunMonth: (month: string) => void;
  onGoToSettings: () => void;
  onInspectQuestionCell: (questionId: string, month: string) => void;
}

export const ClientDashboardView: React.FC<ClientDashboardViewProps> = ({
  client,
  questions,
  answers,
  selectedMonth,
  isAnyRunActive,
  onChangeMonth,
  onRunMonth,
  onGoToSettings,
  onInspectQuestionCell,
}) => {
  const [compareMonth, setCompareMonth] = useState<string>(getPreviousMonth(selectedMonth));
  const [hiddenSeries, setHiddenSeries] = useState<Set<string>>(new Set());

  // Reset compareMonth when selectedMonth changes
  useEffect(() => {
    setCompareMonth(getPreviousMonth(selectedMonth));
  }, [selectedMonth]);

  // All available months (answers + selected + previous)
  const monthOptions = useMemo(() => {
    const set = new Set<string>([selectedMonth, getPreviousMonth(selectedMonth)]);
    for (const a of answers) {
      if (a.clientId === client.id) set.add(a.month);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [answers, client.id, selectedMonth]);

  const curr = useMemo(
    () => computeMonthMetrics(client, questions, answers, selectedMonth),
    [client, questions, answers, selectedMonth]
  );
  const comp = useMemo(
    () => computeMonthMetrics(client, questions, answers, compareMonth),
    [client, questions, answers, compareMonth]
  );
  const progress = useMemo(
    () => computeCompletedActiveTrials(client, questions, answers, selectedMonth),
    [client, questions, answers, selectedMonth]
  );
  const trendData = useMemo(
    () => buildMonthlyTrendSeries(client, questions, answers),
    [client, questions, answers]
  );
  const topDomains = useMemo(
    () =>
      buildTopCitedDomains(client, answers, selectedMonth, COMPETITOR_COLORS, BRAND_COLOR, 15),
    [client, answers, selectedMonth]
  );
  const categoryRates = useMemo(() => buildCategoryBrandRates(curr), [curr]);
  const changes = useMemo(
    () => computeMonthChanges(client, questions, answers, selectedMonth, compareMonth),
    [client, questions, answers, selectedMonth, compareMonth]
  );

  const mentionDelta =
    curr.brand.mentionRate !== null && comp.brand.mentionRate !== null
      ? curr.brand.mentionRate - comp.brand.mentionRate
      : null;
  const citationDelta =
    curr.brand.citationRate !== null && comp.brand.citationRate !== null
      ? curr.brand.citationRate - comp.brand.citationRate
      : null;

  const missingCount = Math.max(0, progress.expected - progress.done);
  const maxDomainCount = topDomains.length > 0 ? topDomains[0].count : 1;

  const toggleSeries = (id: string) => {
    setHiddenSeries((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const sovSorted = useMemo(() => {
    return curr.allEntities.map((ent, idx) => ({
      ...ent,
      color: ent.isBrand
        ? BRAND_COLOR
        : COMPETITOR_COLORS[(idx - 1) % COMPETITOR_COLORS.length],
    }));
  }, [curr.allEntities]);

  const hasData = curr.validAnswerCount > 0;

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      {/* Header & Month / Compare Month Selectors */}
      <div className="flex flex-col gap-4 border-b border-[#e6e2d8] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-bold tracking-tight text-[#1c1b18]">
            {client.name}
          </h1>
          <p className="mt-1 text-sm text-[#57544c]">
            브랜드 {client.brand.name} · 경쟁사 {client.competitors.length}곳 · 반복 {client.repeats}회
            {client.memo ? ` · ${client.memo}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <label className="flex items-center gap-1.5 text-xs text-[#57544c]">
            <span>기준 월</span>
            <select
              value={selectedMonth}
              onChange={(e) => onChangeMonth(e.target.value)}
              aria-label="대시보드 기준 월"
              className="rounded-[9px] border border-[#dfdcd2] bg-white px-2.5 py-2 font-mono text-xs text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
            >
              {monthOptions.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-xs text-[#57544c]">
            <span>비교 월</span>
            <select
              value={compareMonth}
              onChange={(e) => setCompareMonth(e.target.value)}
              aria-label="대시보드 비교 월"
              className="rounded-[9px] border border-[#dfdcd2] bg-white px-2.5 py-2 font-mono text-xs text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
            >
              {monthOptions.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>

          {curr.activeQuestionCount === 0 ? (
            <button
              type="button"
              onClick={onGoToSettings}
              className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#1f3a8a] px-4 py-2 text-sm font-medium text-white hover:bg-[#172c6b] whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              질문 등록하기
            </button>
          ) : (
            <button
              type="button"
              disabled={isAnyRunActive || missingCount === 0}
              onClick={() => onRunMonth(selectedMonth)}
              className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#1f3a8a] px-4 py-2 text-sm font-medium text-white hover:bg-[#172c6b] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-4 w-4" />
              {isAnyRunActive
                ? '실행 중...'
                : missingCount === 0
                  ? '이번 달 완료'
                  : `이번 달 실행 (${missingCount}건)`}
            </button>
          )}
        </div>
      </div>

      {/* Empty guidance when no answers in selectedMonth */}
      {!hasData && (
        <div className="rounded-[12px] border border-[#e6e2d8] bg-white px-5 py-4 text-sm text-[#57544c]">
          {selectedMonth} 데이터가 아직 없습니다. 상단의 <strong className="font-semibold text-[#1f3a8a]">이번 달 실행</strong>을 눌러 시작하세요.
        </div>
      )}

      {/* 5 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {/* KPI 1: Brand Mention Rate */}
        <div className="rounded-[12px] border border-[#e6e2d8] bg-white p-5">
          <div className="text-xs font-medium text-[#848075]">브랜드 언급률</div>
          <div className="mt-2 font-mono text-3xl font-semibold text-[#1f3a8a] tabular-nums">
            {curr.brand.mentionRate !== null ? `${curr.brand.mentionRate}%` : '-'}
          </div>
          <div className="mt-2 text-xs tabular-nums">
            {mentionDelta === null ? (
              <span className="text-[#848075]">비교 월({compareMonth}) 데이터 없음</span>
            ) : mentionDelta > 0 ? (
              <span className="font-medium text-[#15803d]">
                ▲ +{mentionDelta}%p ({compareMonth} 대비)
              </span>
            ) : mentionDelta < 0 ? (
              <span className="font-medium text-[#b91c1c]">
                ▼ {mentionDelta}%p ({compareMonth} 대비)
              </span>
            ) : (
              <span className="text-[#57544c]">0%p ({compareMonth} 대비)</span>
            )}
          </div>
        </div>

        {/* KPI 2: Citation Rate */}
        <div className="rounded-[12px] border border-[#e6e2d8] bg-white p-5">
          <div className="text-xs font-medium text-[#848075]">인용률</div>
          <div className="mt-2 font-mono text-3xl font-semibold text-[#1c1b18] tabular-nums">
            {curr.brand.citationRate !== null ? `${curr.brand.citationRate}%` : '-'}
          </div>
          <div className="mt-2 text-xs tabular-nums">
            {citationDelta === null ? (
              <span className="text-[#848075]">
                {hasData ? `인용 답변 ${curr.brand.rawCitationAnswers}건` : '이번 달 실행을 눌러 시작하세요'}
              </span>
            ) : citationDelta > 0 ? (
              <span className="font-medium text-[#15803d]">▲ +{citationDelta}%p</span>
            ) : citationDelta < 0 ? (
              <span className="font-medium text-[#b91c1c]">▼ {citationDelta}%p</span>
            ) : (
              <span className="text-[#57544c]">0%p</span>
            )}
          </div>
        </div>

        {/* KPI 3: Average Rank */}
        <div className="rounded-[12px] border border-[#e6e2d8] bg-white p-5">
          <div className="text-xs font-medium text-[#848075]">평균 순위</div>
          <div className="mt-2 font-mono text-3xl font-semibold text-[#1c1b18] tabular-nums">
            {curr.brand.avgRank !== null ? `${curr.brand.avgRank}위` : '-'}
          </div>
          <div className="mt-2 text-xs text-[#848075]">
            {curr.brand.avgRank !== null ? '언급된 답변 내 등장 순서 (낮을수록 우수)' : '언급된 답변 없음'}
          </div>
        </div>

        {/* KPI 4: Share of Voice */}
        <div className="rounded-[12px] border border-[#e6e2d8] bg-white p-5">
          <div className="text-xs font-medium text-[#848075]">목소리 점유율 (SOV)</div>
          <div className="mt-2 font-mono text-3xl font-semibold text-[#1c1b18] tabular-nums">
            {curr.brand.sov !== null ? `${curr.brand.sov}%` : '-'}
          </div>
          <div className="mt-2 text-xs text-[#848075] tabular-nums">
            {curr.totalEntityMentions > 0
              ? `우리 ${curr.brand.rawMentionAnswers} / 전체 언급 ${curr.totalEntityMentions}`
              : '전체 엔티티 언급 없음'}
          </div>
        </div>

        {/* KPI 5: Progress */}
        <div className="rounded-[12px] border border-[#e6e2d8] bg-white p-5">
          <div className="text-xs font-medium text-[#848075]">진행도</div>
          <div className="mt-2 font-mono text-3xl font-semibold text-[#1c1b18] tabular-nums">
            {progress.done}
            <span className="ml-1 text-base font-normal text-[#848075]">
              / {progress.expected}
            </span>
          </div>
          <div className="mt-2 text-xs text-[#57544c] tabular-nums">
            {progress.expected === 0
              ? '활성 질문 없음'
              : missingCount === 0
                ? '모든 질문·회차 완료'
                : `미실행 ${missingCount}건 남음`}
          </div>
        </div>
      </div>

      {/* Chart 1: Monthly Mention Rate Line Chart with Clickable Legend Toggle */}
      <section className="rounded-[12px] border border-[#e6e2d8] bg-white p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#1c1b18]">월별 언급률 추이</h2>
            <p className="mt-0.5 text-xs text-[#848075]">
              범례를 클릭하면 해당 브랜드·경쟁사 선을 숨기거나 다시 표시할 수 있습니다.
            </p>
          </div>
          <span className="font-mono text-xs text-[#848075] tabular-nums">
            누적 {trendData.length}개월
          </span>
        </div>

        {/* Interactive Legend */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {[
            { id: client.brand.id, name: `${client.brand.name} (브랜드)`, color: BRAND_COLOR, thick: true },
            ...client.competitors.map((c, idx) => ({
              id: c.id,
              name: c.name,
              color: COMPETITOR_COLORS[idx % COMPETITOR_COLORS.length],
              thick: false,
            })),
          ].map((item) => {
            const hidden = hiddenSeries.has(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => toggleSeries(item.id)}
                className={`inline-flex items-center gap-2 rounded-[8px] border px-2.5 py-1 text-xs font-medium transition-opacity whitespace-nowrap ${
                  hidden
                    ? 'border-[#e6e2d8] bg-[#fbfaf6] text-[#a8a295] opacity-60 line-through'
                    : 'border-[#e6e2d8] bg-white text-[#1c1b18] hover:bg-[#fbfaf6]'
                }`}
              >
                <span
                  className="inline-block w-3.5 rounded-full"
                  style={{
                    height: item.thick ? '3px' : '2px',
                    backgroundColor: item.color,
                  }}
                />
                {item.name}
              </button>
            );
          })}
        </div>

        {trendData.length === 0 ? (
          <div className="mt-5 flex h-56 items-center justify-center rounded-[10px] bg-[#fbfaf6] text-sm text-[#848075]">
            이번 달 실행을 눌러 데이터를 수집하면 월별 추이 그래프가 표시됩니다.
          </div>
        ) : (
          <div className="mt-4 h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trendData} margin={{ top: 8, right: 16, left: -14, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#ece9e0" vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fontSize: 12, fill: '#57544c', fontFamily: 'IBM Plex Mono' }}
                  axisLine={{ stroke: '#e6e2d8' }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fontSize: 12, fill: '#848075', fontFamily: 'IBM Plex Mono' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => [
                    value !== null && value !== undefined ? `${value}%` : '-',
                    String(name),
                  ]}
                  labelFormatter={(label) => `${label} 언급률`}
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    borderColor: '#e6e2d8',
                    borderRadius: '10px',
                    fontSize: '12px',
                  }}
                />
                {!hiddenSeries.has(client.brand.id) && (
                  <Line
                    type="monotone"
                    dataKey={client.brand.id}
                    name={client.brand.name}
                    stroke={BRAND_COLOR}
                    strokeWidth={3}
                    dot={{ r: 4, fill: BRAND_COLOR, strokeWidth: 0 }}
                    activeDot={{ r: 6 }}
                  />
                )}
                {client.competitors.map((compItem, idx) =>
                  hiddenSeries.has(compItem.id) ? null : (
                    <Line
                      key={compItem.id}
                      type="monotone"
                      dataKey={compItem.id}
                      name={compItem.name}
                      stroke={COMPETITOR_COLORS[idx % COMPETITOR_COLORS.length]}
                      strokeWidth={1.75}
                      dot={{ r: 3, strokeWidth: 0 }}
                      activeDot={{ r: 5 }}
                    />
                  )
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Chart 2 (SOV Horizontal Bar) + Chart 4 (Category Mention Rate) */}
      <div
        className={`grid grid-cols-1 gap-6 ${
          categoryRates.length > 0 ? 'lg:grid-cols-2' : ''
        }`}
      >
        {/* SOV Horizontal Bar */}
        <section className="rounded-[12px] border border-[#e6e2d8] bg-white p-6">
          <div className="flex items-baseline justify-between">
            <div>
              <h2 className="text-base font-semibold text-[#1c1b18]">
                {selectedMonth} 목소리 점유율 (SOV)
              </h2>
              <p className="mt-0.5 text-xs text-[#848075]">
                전체 엔티티 언급 합계({curr.totalEntityMentions}회) 중 각 브랜드 비중
              </p>
            </div>
          </div>

          {curr.totalEntityMentions === 0 ? (
            <div className="mt-5 flex h-40 items-center justify-center rounded-[10px] bg-[#fbfaf6] text-sm text-[#848075]">
              표시할 언급 데이터가 없습니다.
            </div>
          ) : (
            <div className="mt-5 space-y-3">
              {sovSorted.map((ent) => {
                const pct = ent.sov ?? 0;
                return (
                  <div key={ent.entityId} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span
                        className={
                          ent.isBrand ? 'font-semibold text-[#1f3a8a]' : 'text-[#1c1b18]'
                        }
                      >
                        {ent.name}
                        {ent.isBrand && (
                          <span className="ml-1.5 font-normal text-[#848075]">우리 브랜드</span>
                        )}
                      </span>
                      <span className="font-mono text-[#1c1b18] tabular-nums">
                        {pct}% ({ent.rawMentionAnswers}회)
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#f3f0e8]">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(pct > 0 ? 3 : 0, pct)}%`,
                          backgroundColor: ent.color,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Category Brand Mention Rate Bar (only when categories exist) */}
        {categoryRates.length > 0 && (
          <section className="rounded-[12px] border border-[#e6e2d8] bg-white p-6">
            <div>
              <h2 className="text-base font-semibold text-[#1c1b18]">
                카테고리별 브랜드 언급률
              </h2>
              <p className="mt-0.5 text-xs text-[#848075]">
                {selectedMonth} 기준 카테고리별 {client.brand.name} 언급률(%)
              </p>
            </div>
            <div className="mt-5 space-y-3">
              {categoryRates.map((cat) => (
                <div key={cat.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#1c1b18]">
                      {cat.category}{' '}
                      <span className="font-normal text-[#848075]">({cat.questionCount}문항)</span>
                    </span>
                    <span className="font-mono font-medium text-[#1f3a8a] tabular-nums">
                      {cat.mentionRate}%
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#f3f0e8]">
                    <div
                      className="h-full rounded-full bg-[#1f3a8a] transition-all duration-300"
                      style={{ width: `${Math.max(cat.mentionRate > 0 ? 3 : 0, cat.mentionRate)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Chart 3 (Top 15 Cited Domains) + Change Lists */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Top 15 Cited Domains */}
        <section className="rounded-[12px] border border-[#e6e2d8] bg-white p-6 lg:col-span-6">
          <div className="flex items-baseline justify-between">
            <div>
              <h2 className="text-base font-semibold text-[#1c1b18]">
                인용 상위 도메인 Top 15
              </h2>
              <p className="mt-0.5 text-xs text-[#848075]">
                브랜드·경쟁사 도메인은 각 지정 색상으로 구분됩니다.
              </p>
            </div>
            <span className="font-mono text-xs text-[#848075] tabular-nums">
              {topDomains.length}개
            </span>
          </div>

          {topDomains.length === 0 ? (
            <div className="mt-5 flex h-44 items-center justify-center rounded-[10px] bg-[#fbfaf6] text-sm text-[#848075]">
              {selectedMonth}에 인용된 도메인이 없습니다.
            </div>
          ) : (
            <div className="mt-5 space-y-2.5">
              {topDomains.map((row, idx) => {
                const widthPct = Math.max(4, Math.round((row.count / maxDomainCount) * 100));
                return (
                  <div key={row.domain} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="w-5 shrink-0 font-mono text-[#848075] tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span
                          className="truncate font-mono"
                          style={{
                            color: row.ownerType === 'external' ? '#1c1b18' : row.color,
                            fontWeight: row.ownerType === 'external' ? 400 : 600,
                          }}
                        >
                          {row.domain}
                        </span>
                        {row.ownerType !== 'external' && (
                          <span className="shrink-0 text-[11px] text-[#848075]">
                            · {row.ownerName}
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 font-mono font-medium text-[#1c1b18] tabular-nums">
                        {row.count}회
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#f3f0e8]">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{ width: `${widthPct}%`, backgroundColor: row.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Change Lists: Newly Mentioned, Dropped, Competitor-Only */}
        <section className="rounded-[12px] border border-[#e6e2d8] bg-white p-6 lg:col-span-6 space-y-6">
          <div>
            <h2 className="text-base font-semibold text-[#1c1b18]">변화 및 기회 질문 목록</h2>
            <p className="mt-0.5 text-xs text-[#848075]">
              항목을 클릭하면 기록 조회 화면에서 해당 답변이 바로 열립니다.
            </p>
          </div>

          {/* 1. Newly Mentioned */}
          <div>
            <div className="flex items-center justify-between border-b border-[#f0ede6] pb-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803d]">
                <ArrowUpRight className="h-3.5 w-3.5" />
                {compareMonth} 대비 새로 언급된 질문
              </span>
              <span className="font-mono text-xs text-[#57544c] tabular-nums">
                {changes.hasCompareData ? `${changes.newlyMentioned.length}건` : '-'}
              </span>
            </div>
            {!changes.hasCompareData ? (
              <p className="py-2.5 text-xs text-[#848075]">
                비교 월({compareMonth}) 기록이 없습니다.
              </p>
            ) : changes.newlyMentioned.length === 0 ? (
              <p className="py-2.5 text-xs text-[#848075]">해당 질문이 없습니다.</p>
            ) : (
              <ul className="divide-y divide-[#f3f0e8]">
                {changes.newlyMentioned.map((item) => (
                  <li key={item.questionId}>
                    <button
                      type="button"
                      onClick={() => onInspectQuestionCell(item.questionId, selectedMonth)}
                      className="w-full py-2 text-left text-sm leading-5 text-[#1c1b18] hover:text-[#1f3a8a]"
                    >
                      {item.questionText}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* 2. Dropped */}
          <div>
            <div className="flex items-center justify-between border-b border-[#f0ede6] pb-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#b91c1c]">
                <ArrowDownRight className="h-3.5 w-3.5" />
                {compareMonth} 대비 언급이 빠진 질문
              </span>
              <span className="font-mono text-xs text-[#57544c] tabular-nums">
                {changes.hasCompareData ? `${changes.droppedMention.length}건` : '-'}
              </span>
            </div>
            {!changes.hasCompareData ? (
              <p className="py-2.5 text-xs text-[#848075]">
                비교 월({compareMonth}) 기록이 없습니다.
              </p>
            ) : changes.droppedMention.length === 0 ? (
              <p className="py-2.5 text-xs text-[#848075]">해당 질문이 없습니다.</p>
            ) : (
              <ul className="divide-y divide-[#f3f0e8]">
                {changes.droppedMention.map((item) => (
                  <li key={item.questionId}>
                    <button
                      type="button"
                      onClick={() => onInspectQuestionCell(item.questionId, selectedMonth)}
                      className="w-full py-2 text-left text-sm leading-5 text-[#1c1b18] hover:text-[#1f3a8a]"
                    >
                      {item.questionText}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* 3. Competitor Only */}
          <div>
            <div className="flex items-center justify-between border-b border-[#f0ede6] pb-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#b45309]">
                <Users className="h-3.5 w-3.5" />
                이번 달 경쟁사만 언급된 질문
              </span>
              <span className="font-mono text-xs text-[#57544c] tabular-nums">
                {changes.competitorOnly.length}건
              </span>
            </div>
            {changes.competitorOnly.length === 0 ? (
              <p className="py-2.5 text-xs text-[#848075]">해당 질문이 없습니다.</p>
            ) : (
              <ul className="divide-y divide-[#f3f0e8]">
                {changes.competitorOnly.map((item) => (
                  <li key={item.questionId}>
                    <button
                      type="button"
                      onClick={() => onInspectQuestionCell(item.questionId, selectedMonth)}
                      className="w-full py-2 text-left hover:text-[#1f3a8a]"
                    >
                      <div className="text-sm leading-5 text-[#1c1b18]">{item.questionText}</div>
                      {item.competitorNames && item.competitorNames.length > 0 && (
                        <div className="mt-0.5 text-xs text-[#848075]">
                          언급 경쟁사: {item.competitorNames.join(', ')}
                        </div>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* Mandatory Fixed Disclaimer */}
      <footer className="border-t border-[#e6e2d8] pt-4 text-xs leading-5 text-[#848075]">
        API 답변 기준 근사치입니다. 실제 ChatGPT·Gemini 앱이나 구글 AI 개요 화면과 다를 수 있습니다.
      </footer>
    </div>
  );
};
