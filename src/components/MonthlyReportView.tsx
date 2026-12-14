import React, { useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from 'recharts';
import { Code2, Printer, Save, Sparkles } from 'lucide-react';
import {
  BRAND_COLOR,
  COMPETITOR_COLORS,
  type Answer,
  type Client,
  type MonthlyReportRecord,
  type Question,
} from '../types/portal';
import {
  buildMonthlyTrendSeries,
  buildReportMetricsPayload,
  buildTopCitedDomains,
  computeCompletedActiveTrials,
  computeMonthChanges,
  computeMonthMetrics,
  formatDateYmd,
  getPreviousMonth,
  makeReportId,
  verifyReportNumbersAgainstJson,
} from '../lib/detection';
import { generateMonthlyReportInsights } from '../lib/geminiClient';

interface MonthlyReportViewProps {
  clients: Client[];
  activeClient: Client;
  questions: Question[];
  answers: Answer[];
  reports: MonthlyReportRecord[];
  selectedMonth: string;
  onChangeClient: (clientId: string) => void;
  onChangeMonth: (month: string) => void;
  onSaveReport: (report: MonthlyReportRecord) => Promise<void>;
}

export const MonthlyReportView: React.FC<MonthlyReportViewProps> = ({
  clients,
  activeClient,
  questions,
  answers,
  reports,
  selectedMonth,
  onChangeClient,
  onChangeMonth,
  onSaveReport,
}) => {
  const reportId = makeReportId(activeClient.id, selectedMonth);
  const savedReport = reports.find((r) => r.id === reportId) || null;

  const [draftText, setDraftText] = useState(savedReport?.text || '');
  const [showJson, setShowJson] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraftText(savedReport?.text || '');
    setError(null);
    setSavedNotice(null);
  }, [reportId, savedReport?.text]);

  const compareMonth = getPreviousMonth(selectedMonth);

  const availableMonths = useMemo(() => {
    const set = new Set<string>([selectedMonth]);
    for (const a of answers) {
      if (a.clientId === activeClient.id) set.add(a.month);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [answers, activeClient.id, selectedMonth]);

  const curr = useMemo(
    () => computeMonthMetrics(activeClient, questions, answers, selectedMonth),
    [activeClient, questions, answers, selectedMonth]
  );
  const prev = useMemo(
    () => computeMonthMetrics(activeClient, questions, answers, compareMonth),
    [activeClient, questions, answers, compareMonth]
  );
  const progress = useMemo(
    () => computeCompletedActiveTrials(activeClient, questions, answers, selectedMonth),
    [activeClient, questions, answers, selectedMonth]
  );
  const trendData = useMemo(
    () => buildMonthlyTrendSeries(activeClient, questions, answers),
    [activeClient, questions, answers]
  );
  const topDomains = useMemo(
    () =>
      buildTopCitedDomains(
        activeClient,
        answers,
        selectedMonth,
        COMPETITOR_COLORS,
        BRAND_COLOR,
        10
      ),
    [activeClient, answers, selectedMonth]
  );
  const changes = useMemo(
    () => computeMonthChanges(activeClient, questions, answers, selectedMonth, compareMonth),
    [activeClient, questions, answers, selectedMonth, compareMonth]
  );

  const liveMetricsPayload = useMemo(
    () =>
      buildReportMetricsPayload(
        activeClient,
        questions,
        answers,
        selectedMonth,
        COMPETITOR_COLORS,
        BRAND_COLOR
      ),
    [activeClient, questions, answers, selectedMonth]
  );
  const liveMetricsJsonStr = useMemo(
    () => JSON.stringify(liveMetricsPayload, null, 2),
    [liveMetricsPayload]
  );

  const referenceJsonStr = savedReport?.metricsJson || liveMetricsJsonStr;
  const numCheck = useMemo(
    () => verifyReportNumbersAgainstJson(draftText, referenceJsonStr),
    [draftText, referenceJsonStr]
  );

  const mentionDelta =
    curr.brand.mentionRate !== null && prev.brand.mentionRate !== null
      ? curr.brand.mentionRate - prev.brand.mentionRate
      : null;
  const citationDelta =
    curr.brand.citationRate !== null && prev.brand.citationRate !== null
      ? curr.brand.citationRate - prev.brand.citationRate
      : null;

  const handleGenerate = async () => {
    setError(null);
    setSavedNotice(null);
    if (curr.validAnswerCount === 0) {
      setError(`${selectedMonth}에 수집된 답변이 없어 시사점을 생성할 수 없습니다.`);
      return;
    }
    setGenerating(true);
    try {
      const res = await generateMonthlyReportInsights(
        liveMetricsPayload,
        activeClient.model
      );
      const now = new Date().toISOString();
      const rec: MonthlyReportRecord = {
        id: reportId,
        clientId: activeClient.id,
        month: selectedMonth,
        model: res.model,
        text: res.text,
        metricsJson: liveMetricsJsonStr,
        generatedAt: now,
        updatedAt: now,
      };
      await onSaveReport(rec);
      setDraftText(res.text);
      setSavedNotice('시사점을 생성하고 브라우저에 저장했습니다.');
    } catch (err) {
      setError(err instanceof Error ? err.message : '시사점 생성에 실패했습니다.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveManualEdit = async () => {
    const now = new Date().toISOString();
    const rec: MonthlyReportRecord = {
      id: reportId,
      clientId: activeClient.id,
      month: selectedMonth,
      model: savedReport?.model || activeClient.model,
      text: draftText,
      metricsJson: savedReport?.metricsJson || liveMetricsJsonStr,
      generatedAt: savedReport?.generatedAt || now,
      updatedAt: now,
    };
    await onSaveReport(rec);
    setSavedNotice('편집한 시사점을 저장했습니다.');
  };

  const combinedChanges = useMemo(() => {
    const list: Array<{ type: '신규' | '이탈'; text: string }> = [
      ...changes.newlyMentioned.map((x) => ({ type: '신규' as const, text: x.questionText })),
      ...changes.droppedMention.map((x) => ({ type: '이탈' as const, text: x.questionText })),
    ];
    return list.slice(0, 10);
  }, [changes]);

  const competitorOnlyTop5 = changes.competitorOnly.slice(0, 5);

  return (
    <div className="mx-auto max-w-[960px] space-y-6">
      {/* Toolbar (hidden on print) */}
      <div className="no-print flex flex-col gap-4 border-b border-[#e6e2d8] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1c1b18]">월간 리포트</h1>
          <p className="mt-1 text-sm text-[#57544c]">
            고객 보고용 A4 인쇄 레이아웃 · 시사점은 수치 JSON만 근거로 생성하며 직접 수정·저장할 수 있습니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeClient.id}
            onChange={(e) => onChangeClient(e.target.value)}
            aria-label="리포트 고객사 선택"
            className="rounded-[9px] border border-[#dfdcd2] bg-white px-3 py-2 text-sm text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
          >
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={selectedMonth}
            onChange={(e) => onChangeMonth(e.target.value)}
            aria-label="리포트 기준 월 선택"
            className="rounded-[9px] border border-[#dfdcd2] bg-white px-3 py-2 font-mono text-sm text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
          >
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={generating || curr.validAnswerCount === 0}
            onClick={handleGenerate}
            className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#1f3a8a] px-4 py-2 text-sm font-medium text-white hover:bg-[#172c6b] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-4 w-4" />
            {generating ? '생성 중...' : savedReport ? '시사점 다시 생성' : 'AI 시사점 생성'}
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#dfdcd2] bg-white px-3.5 py-2 text-sm font-medium text-[#1c1b18] hover:bg-[#f6f4ee] whitespace-nowrap shrink-0"
          >
            <Printer className="h-4 w-4 text-[#57544c]" />
            인쇄
          </button>
        </div>
      </div>

      {error && (
        <div className="no-print rounded-[10px] border border-[#f5c2c2] bg-[#fef2f2] px-4 py-3 text-sm text-[#991b1b]">
          {error}
        </div>
      )}
      {savedNotice && (
        <div className="no-print rounded-[10px] border border-[#c6dfd0] bg-[#f3faf6] px-4 py-2.5 text-sm text-[#14532d]">
          {savedNotice}
        </div>
      )}

      {/* A4 Printable Report Document */}
      <article className="print-container rounded-[12px] border border-[#e6e2d8] bg-white p-7 sm:p-9 space-y-6">
        {/* 1. Cover Row */}
        <header className="flex flex-col gap-2 border-b border-[#1c1b18] pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="text-xs font-medium text-[#57544c]">
              AI 답변 노출 월간 리포트
            </div>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#1c1b18]">
              {activeClient.name} · {selectedMonth}
            </h2>
            <p className="mt-1 text-xs text-[#57544c]">
              대상 브랜드 {activeClient.brand.name}
              {activeClient.competitors.length > 0 && (
                <> · 비교 경쟁사 {activeClient.competitors.map((c) => c.name).join(', ')}</>
              )}
            </p>
          </div>
          <div className="font-mono text-xs text-[#57544c] tabular-nums sm:text-right">
            <div>기준 월 {selectedMonth}</div>
            <div>생성일 {formatDateYmd(new Date().toISOString())}</div>
          </div>
        </header>

        {/* 2. 5 KPIs + Deltas */}
        <section className="print-break-avoid grid grid-cols-2 gap-4 border-b border-[#ebe8df] pb-5 sm:grid-cols-5">
          <div>
            <div className="text-xs text-[#848075]">브랜드 언급률</div>
            <div className="mt-1 font-mono text-2xl font-semibold text-[#1f3a8a] tabular-nums">
              {curr.brand.mentionRate !== null ? `${curr.brand.mentionRate}%` : '-'}
            </div>
            <div className="mt-0.5 text-xs text-[#57544c] tabular-nums">
              {mentionDelta === null
                ? '전월 비교 없음'
                : `${mentionDelta > 0 ? '+' : ''}${mentionDelta}%p`}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#848075]">인용률</div>
            <div className="mt-1 font-mono text-2xl font-semibold text-[#1c1b18] tabular-nums">
              {curr.brand.citationRate !== null ? `${curr.brand.citationRate}%` : '-'}
            </div>
            <div className="mt-0.5 text-xs text-[#57544c] tabular-nums">
              {citationDelta === null
                ? `인용 ${curr.brand.rawCitationAnswers}건`
                : `${citationDelta > 0 ? '+' : ''}${citationDelta}%p`}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#848075]">평균 순위</div>
            <div className="mt-1 font-mono text-2xl font-semibold text-[#1c1b18] tabular-nums">
              {curr.brand.avgRank !== null ? `${curr.brand.avgRank}위` : '-'}
            </div>
            <div className="mt-0.5 text-xs text-[#848075]">등장 순서 평균</div>
          </div>
          <div>
            <div className="text-xs text-[#848075]">목소리 점유율</div>
            <div className="mt-1 font-mono text-2xl font-semibold text-[#1c1b18] tabular-nums">
              {curr.brand.sov !== null ? `${curr.brand.sov}%` : '-'}
            </div>
            <div className="mt-0.5 text-xs text-[#848075] tabular-nums">
              전체 언급 {curr.totalEntityMentions}회
            </div>
          </div>
          <div>
            <div className="text-xs text-[#848075]">진행도</div>
            <div className="mt-1 font-mono text-2xl font-semibold text-[#1c1b18] tabular-nums">
              {progress.done}/{progress.expected}
            </div>
            <div className="mt-0.5 text-xs text-[#848075]">완료 답변/전체</div>
          </div>
        </section>

        {/* 3. Editable Insights + Evidence JSON Toggle */}
        <section className="print-break-avoid space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#1c1b18]">변화 및 시사점 (5줄 이내)</h3>
            <div className="no-print flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowJson((v) => !v)}
                className="inline-flex items-center gap-1 rounded-[8px] border border-[#dfdcd2] bg-white px-2.5 py-1 text-xs font-medium text-[#57544c] hover:bg-[#f6f4ee]"
              >
                <Code2 className="h-3.5 w-3.5" />
                {showJson ? '근거 수치 숨기기' : '근거 수치 보기'}
              </button>
              <button
                type="button"
                onClick={handleSaveManualEdit}
                className="inline-flex items-center gap-1 rounded-[8px] border border-[#1f3a8a] bg-white px-2.5 py-1 text-xs font-medium text-[#1f3a8a] hover:bg-[#f5f7fc]"
              >
                <Save className="h-3.5 w-3.5" />
                시사점 저장
              </button>
            </div>
          </div>

          {/* Screen: Editable Textarea */}
          <div className="no-print space-y-2">
            <textarea
              rows={6}
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              onBlur={() => {
                if (draftText !== (savedReport?.text || '')) {
                  void handleSaveManualEdit();
                }
              }}
              placeholder="상단의 'AI 시사점 생성' 버튼을 누르거나, 직접 고객 보고용 시사점을 작성하세요. 수정 내용은 자동 저장됩니다."
              aria-label="월간 리포트 시사점 편집"
              className="w-full rounded-[10px] border border-[#dfdcd2] bg-[#fbfaf6] px-4 py-3 text-sm leading-6 text-[#1c1b18] outline-none focus:border-[#1f3a8a] focus:bg-white"
            />
            {draftText.trim() && (
              <div className="flex flex-wrap items-center justify-between text-xs">
                <span
                  className={
                    numCheck.passed ? 'text-[#15803d]' : 'text-[#b45309]'
                  }
                >
                  {numCheck.passed
                    ? `수치 대조 통과: 시사점의 모든 숫자(${numCheck.extractedNumbers.length}개)가 근거 JSON에 존재합니다.`
                    : `근거 JSON에 없는 숫자 감지: ${numCheck.unmatchedNumbers.join(', ')}`}
                </span>
                {savedReport && (
                  <span className="font-mono text-[11px] text-[#848075] tabular-nums">
                    저장일 {formatDateYmd(savedReport.updatedAt)}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Print: Clean Prose Block */}
          <div className="hidden print-only rounded-[8px] border border-[#e6e2d8] bg-[#fbfaf6] px-4 py-3 text-sm leading-6 whitespace-pre-line text-[#1c1b18]">
            {draftText.trim() || '작성된 시사점이 없습니다.'}
          </div>

          {/* Evidence JSON Viewer */}
          {showJson && (
            <pre className="no-print max-h-64 overflow-auto rounded-[10px] border border-[#e6e2d8] bg-[#1c1b18] p-4 font-mono text-xs leading-5 text-[#f7f5ef]">
              {referenceJsonStr}
            </pre>
          )}
        </section>

        {/* 4. Trend Chart + SOV Bar */}
        <section className="print-break-avoid grid grid-cols-1 gap-6 border-t border-[#ebe8df] pt-5 md:grid-cols-12">
          <div className="md:col-span-7 space-y-2">
            <h3 className="text-sm font-semibold text-[#1c1b18]">월별 언급률 추이</h3>
            {trendData.length === 0 ? (
              <p className="text-xs text-[#848075]">추이 데이터 없음</p>
            ) : (
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trendData} margin={{ top: 6, right: 12, left: -16, bottom: 2 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#ece9e0" vertical={false} />
                    <XAxis
                      dataKey="month"
                      tick={{ fontSize: 11, fill: '#57544c', fontFamily: 'IBM Plex Mono' }}
                      axisLine={{ stroke: '#e6e2d8' }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tickFormatter={(v) => `${v}%`}
                      tick={{ fontSize: 11, fill: '#848075', fontFamily: 'IBM Plex Mono' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} iconType="plainline" />
                    <Line
                      type="monotone"
                      dataKey={activeClient.brand.id}
                      name={activeClient.brand.name}
                      stroke={BRAND_COLOR}
                      strokeWidth={3}
                      isAnimationActive={false}
                      dot={{ r: 3, fill: BRAND_COLOR, strokeWidth: 0 }}
                    />
                    {activeClient.competitors.map((c, idx) => (
                      <Line
                        key={c.id}
                        type="monotone"
                        dataKey={c.id}
                        name={c.name}
                        stroke={COMPETITOR_COLORS[idx % COMPETITOR_COLORS.length]}
                        strokeWidth={1.6}
                        isAnimationActive={false}
                        dot={{ r: 2.5, strokeWidth: 0 }}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="md:col-span-5 space-y-2.5">
            <h3 className="text-sm font-semibold text-[#1c1b18]">목소리 점유율 (SOV)</h3>
            {curr.totalEntityMentions === 0 ? (
              <p className="text-xs text-[#848075]">언급 데이터 없음</p>
            ) : (
              <div className="space-y-2.5 pt-1">
                {curr.allEntities.map((ent, idx) => {
                  const pct = ent.sov ?? 0;
                  const color = ent.isBrand
                    ? BRAND_COLOR
                    : COMPETITOR_COLORS[(idx - 1) % COMPETITOR_COLORS.length];
                  return (
                    <div key={ent.entityId} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span
                          className={
                            ent.isBrand ? 'font-semibold text-[#1f3a8a]' : 'text-[#1c1b18]'
                          }
                        >
                          {ent.name}
                        </span>
                        <span className="font-mono text-[#1c1b18] tabular-nums">
                          {pct}% ({ent.rawMentionAnswers})
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#f3f0e8]">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${Math.max(pct > 0 ? 3 : 0, pct)}%`, backgroundColor: color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* 5. Top 10 Cited Domains + Changes (max 10) + Competitor-Only Top 5 */}
        <section className="print-break-avoid grid grid-cols-1 gap-6 border-t border-[#ebe8df] pt-5 md:grid-cols-2">
          <div>
            <h3 className="text-sm font-semibold text-[#1c1b18]">인용 상위 도메인 Top 10</h3>
            {topDomains.length === 0 ? (
              <p className="mt-2 text-xs text-[#848075]">인용된 도메인 없음</p>
            ) : (
              <ol className="mt-2 divide-y divide-[#f3f0e8] text-xs">
                {topDomains.map((d, idx) => (
                  <li key={d.domain} className="flex items-center justify-between py-1.5">
                    <span className="truncate font-mono">
                      <span className="mr-2 text-[#848075]">{String(idx + 1).padStart(2, '0')}</span>
                      <span
                        style={{
                          color: d.ownerType === 'external' ? '#1c1b18' : d.color,
                          fontWeight: d.ownerType === 'external' ? 400 : 600,
                        }}
                      >
                        {d.domain}
                      </span>
                    </span>
                    <span className="ml-3 shrink-0 font-mono text-[#57544c] tabular-nums">
                      {d.count}회
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-[#1c1b18]">
                변화 목록 ({compareMonth} 대비 · 최대 10건)
              </h3>
              {!changes.hasCompareData ? (
                <p className="mt-1.5 text-xs text-[#848075]">비교 월 데이터 없음</p>
              ) : combinedChanges.length === 0 ? (
                <p className="mt-1.5 text-xs text-[#848075]">변동 질문 없음</p>
              ) : (
                <ul className="mt-1.5 space-y-1 text-xs leading-5 text-[#2f2d28]">
                  {combinedChanges.map((item, idx) => (
                    <li key={idx}>
                      <span
                        className={`mr-1.5 font-semibold ${
                          item.type === '신규' ? 'text-[#15803d]' : 'text-[#b91c1c]'
                        }`}
                      >
                        [{item.type}]
                      </span>
                      {item.text}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="border-t border-[#f0ede6] pt-3">
              <h3 className="text-sm font-semibold text-[#1c1b18]">
                경쟁사만 언급된 질문 Top 5
              </h3>
              {competitorOnlyTop5.length === 0 ? (
                <p className="mt-1.5 text-xs text-[#848075]">해당 질문 없음</p>
              ) : (
                <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-xs leading-5 text-[#2f2d28]">
                  {competitorOnlyTop5.map((item) => (
                    <li key={item.questionId}>
                      {item.questionText}
                      {item.competitorNames && item.competitorNames.length > 0 && (
                        <span className="ml-1 text-[#848075]">
                          ({item.competitorNames.join(', ')})
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </section>

        <footer className="border-t border-[#e6e2d8] pt-3 text-[11px] leading-5 text-[#848075]">
          API 답변 기준 근사치입니다. 실제 ChatGPT·Gemini 앱이나 구글 AI 개요 화면과 다를 수 있습니다.
        </footer>
      </article>
    </div>
  );
};
