import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, RefreshCw, XCircle } from 'lucide-react';
import type {
  Answer,
  Client,
  MonthlyReportRecord,
  Question,
  Run,
} from '../types/portal';
import {
  computeMonthMetrics,
  getCurrentMonth,
  runDetectionUnitTests,
  verifyReportNumbersAgainstJson,
} from '../lib/detection';
import { runDataIntegrityCheck, type DataIntegrityReport } from '../lib/db';

interface DevCheckViewProps {
  clients: Client[];
  questions: Question[];
  answers: Answer[];
  runs: Run[];
  reports: MonthlyReportRecord[];
}

function formatBytes(bytes: number | null): string {
  if (bytes === null) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const DevCheckView: React.FC<DevCheckViewProps> = ({
  clients,
  questions,
  answers,
  runs,
  reports,
}) => {
  const [selectedClientId, setSelectedClientId] = useState<string>(clients[0]?.id || '');
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonth());
  const [integrity, setIntegrity] = useState<DataIntegrityReport | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!selectedClientId && clients.length > 0) {
      setSelectedClientId(clients[0].id);
    }
  }, [clients, selectedClientId]);

  const unitTests = useMemo(() => {
    void tick;
    return runDetectionUnitTests();
  }, [tick]);

  const allTestsPassed = unitTests.every((t) => t.passed);

  useEffect(() => {
    void runDataIntegrityCheck(clients, questions, answers, runs, reports).then(setIntegrity);
  }, [clients, questions, answers, runs, reports, tick]);

  const selectedClient = clients.find((c) => c.id === selectedClientId) || null;

  const availableMonths = useMemo(() => {
    const set = new Set<string>([getCurrentMonth()]);
    for (const a of answers) {
      if (!selectedClient || a.clientId === selectedClient.id) set.add(a.month);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [answers, selectedClient]);

  useEffect(() => {
    if (availableMonths.length > 0 && !availableMonths.includes(selectedMonth)) {
      setSelectedMonth(availableMonths[0]);
    }
  }, [availableMonths, selectedMonth]);

  const metricsSummary = useMemo(() => {
    if (!selectedClient) return null;
    return computeMonthMetrics(selectedClient, questions, answers, selectedMonth);
  }, [selectedClient, questions, answers, selectedMonth]);

  const reportAudits = useMemo(() => {
    return reports.map((r) => {
      const client = clients.find((c) => c.id === r.clientId);
      const check = verifyReportNumbersAgainstJson(r.text, r.metricsJson);
      return {
        report: r,
        clientName: client?.name || r.clientId,
        check,
      };
    });
  }, [reports, clients]);

  return (
    <div className="mx-auto max-w-[1100px] space-y-6 pb-10">
      <div className="flex flex-col gap-3 border-b border-[#e6e2d8] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1c1b18]">개발자 점검</h1>
          <p className="mt-1 text-sm text-[#57544c]">
            판정 함수 단위 시험, 지표 계산 근거 표, 리포트 숫자 대조, 저장소 크기 및 데이터 무결성을 검증합니다.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setTick((t) => t + 1)}
          className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#dfdcd2] bg-white px-3.5 py-2 text-xs font-medium text-[#1c1b18] hover:bg-[#f6f4ee] whitespace-nowrap shrink-0"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          전체 다시 점검
        </button>
      </div>

      {/* 1. Pure Detection Unit Tests */}
      <section className="rounded-[12px] border border-[#e6e2d8] bg-white p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#1c1b18]">1. 판정 함수 단위 시험</h2>
            <p className="mt-0.5 text-xs text-[#848075]">
              공통 명세의 단어 경계, 한글 부분 일치, 하위 도메인 인용, vertexaisearch 리다이렉트, 카테고리 파싱 검증
            </p>
          </div>
          <span
            className={`font-mono text-xs font-semibold tabular-nums ${
              allTestsPassed ? 'text-[#15803d]' : 'text-[#b91c1c]'
            }`}
          >
            {allTestsPassed
              ? `모두 통과 (${unitTests.length}/${unitTests.length})`
              : `실패 있음 (${unitTests.filter((t) => t.passed).length}/${unitTests.length})`}
          </span>
        </div>

        <div className="divide-y divide-[#f0ede6] border-t border-[#f0ede6]">
          {unitTests.map((t) => (
            <div key={t.id} className="flex items-start justify-between gap-4 py-3 text-sm">
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-medium text-[#1c1b18]">
                  {t.passed ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803d]" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 text-[#b91c1c]" />
                  )}
                  <span>{t.name}</span>
                </div>
                <p className="mt-1 pl-6 font-mono text-xs text-[#57544c]">{t.detail}</p>
              </div>
              <span
                className={`shrink-0 font-mono text-xs font-semibold ${
                  t.passed ? 'text-[#15803d]' : 'text-[#b91c1c]'
                }`}
              >
                {t.passed ? 'PASS' : 'FAIL'}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Metric Calculation Evidence Table */}
      <section className="rounded-[12px] border border-[#e6e2d8] bg-white p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#1c1b18]">2. 지표 계산 근거 표</h2>
            <p className="mt-0.5 text-xs text-[#848075]">
              질문별 회차 평균 합계와 분모를 직접 대조해 대시보드 숫자를 검산합니다.
            </p>
          </div>
          {clients.length > 0 && (
            <div className="flex items-center gap-2">
              <select
                value={selectedClientId}
                onChange={(e) => setSelectedClientId(e.target.value)}
                aria-label="검산 고객사"
                className="rounded-[9px] border border-[#dfdcd2] bg-white px-2.5 py-1.5 text-xs text-[#1c1b18]"
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                aria-label="검산 월"
                className="rounded-[9px] border border-[#dfdcd2] bg-white px-2.5 py-1.5 font-mono text-xs text-[#1c1b18]"
              >
                {availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {!metricsSummary || metricsSummary.validAnswerCount === 0 ? (
          <p className="py-4 text-sm text-[#848075]">
            선택한 고객사·월에 집계 가능한 답변이 없습니다.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-y border-[#e6e2d8] bg-[#fbfaf6] text-[#57544c]">
                    <th className="px-3 py-2 font-semibold">엔티티</th>
                    <th className="px-3 py-2 text-right font-semibold">질문평균 합 / 응답질문</th>
                    <th className="px-3 py-2 text-right font-semibold">언급률</th>
                    <th className="px-3 py-2 text-right font-semibold">인용률</th>
                    <th className="px-3 py-2 text-right font-semibold">평균 순위</th>
                    <th className="px-3 py-2 text-right font-semibold">SOV (언급/전체)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0ede6]">
                  {metricsSummary.allEntities.map((ent) => (
                    <tr key={ent.entityId}>
                      <td className="px-3 py-2 font-medium text-[#1c1b18]">
                        {ent.name} {ent.isBrand ? '(브랜드)' : ''}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[#57544c]">
                        {ent.questionMentionAvgSum.toFixed(2)} / {ent.answeredQuestionCount}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-[#1f3a8a]">
                        {ent.mentionRate !== null ? `${ent.mentionRate}%` : '-'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {ent.citationRate !== null ? `${ent.citationRate}%` : '-'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {ent.avgRank !== null ? `${ent.avgRank}위` : '-'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {ent.sov !== null
                          ? `${ent.sov}% (${ent.rawMentionAnswers}/${metricsSummary.totalEntityMentions})`
                          : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* 3. Report Number Verification */}
      <section className="rounded-[12px] border border-[#e6e2d8] bg-white p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-[#1c1b18]">
            3. 월간 리포트 시사점 숫자 대조
          </h2>
          <p className="mt-0.5 text-xs text-[#848075]">
            저장된 리포트 시사문에 등장한 모든 숫자가 근거 JSON에 존재하는지 확인합니다.
          </p>
        </div>

        {reportAudits.length === 0 ? (
          <p className="text-sm text-[#848075]">저장된 월간 리포트 시사점이 아직 없습니다.</p>
        ) : (
          <div className="divide-y divide-[#f0ede6] border-t border-[#f0ede6]">
            {reportAudits.map(({ report, clientName, check }) => (
              <div
                key={report.id}
                className="flex flex-col gap-1 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <span className="font-semibold text-[#1c1b18]">{clientName}</span>
                  <span className="mx-1.5 text-[#b5b0a3]">·</span>
                  <span className="font-mono text-[#57544c]">{report.month}</span>
                  <span className="ml-2 text-[#848075]">
                    추출 숫자 {check.extractedNumbers.length}개
                    {!check.passed && ` (미일치: ${check.unmatchedNumbers.join(', ')})`}
                  </span>
                </div>
                <span
                  className={`font-mono font-semibold ${
                    check.passed ? 'text-[#15803d]' : 'text-[#b91c1c]'
                  }`}
                >
                  {check.passed ? 'PASS' : 'CHECK'}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 4. Storage Size & Data Integrity */}
      <section className="rounded-[12px] border border-[#e6e2d8] bg-white p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#1c1b18]">
              4. 저장소 크기 및 데이터 무결성 검사
            </h2>
            <p className="mt-0.5 text-xs text-[#848075]">
              IndexedDB 레코드 수, 추정 크기, 고아(orphan) 레코드 여부를 확인합니다.
            </p>
          </div>
          {integrity && (
            <span
              className={`font-mono text-xs font-semibold ${
                integrity.healthy ? 'text-[#15803d]' : 'text-[#b45309]'
              }`}
            >
              {integrity.healthy ? '정상 (PASS)' : '주의 항목 있음'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4 border-t border-[#f0ede6] pt-4 text-xs sm:grid-cols-4 tabular-nums">
          <div>
            <div className="text-[#848075]">레코드 수</div>
            <div className="mt-1 font-mono text-sm font-medium text-[#1c1b18]">
              고객사 {clients.length} · 질문 {questions.length}
            </div>
            <div className="font-mono text-xs text-[#57544c]">
              답변 {answers.length} · 실행 {runs.length} · 리포트 {reports.length}
            </div>
          </div>

          <div>
            <div className="text-[#848075]">포탈 데이터 크기</div>
            <div className="mt-1 font-mono text-sm font-medium text-[#1c1b18]">
              {integrity ? formatBytes(integrity.estimatedBytes) : '-'}
            </div>
            <div className="font-mono text-xs text-[#57544c]">
              브라우저 사용 {integrity ? formatBytes(integrity.browserUsageBytes) : '-'}
            </div>
          </div>

          <div>
            <div className="text-[#848075]">고아 레코드 검사</div>
            <div className="mt-1 font-mono text-xs text-[#1c1b18]">
              고아 질문: {integrity?.orphanQuestions ?? 0}
            </div>
            <div className="font-mono text-xs text-[#1c1b18]">
              고객사 없는 답변: {integrity?.orphanAnswersNoClient ?? 0}
            </div>
          </div>

          <div>
            <div className="text-[#848075]">질문 참조 · 형식</div>
            <div className="mt-1 font-mono text-xs text-[#1c1b18]">
              질문 없는 답변: {integrity?.orphanAnswersNoQuestion ?? 0}
            </div>
            <div className="font-mono text-xs text-[#1c1b18]">
              잘못된 월 형식: {integrity?.invalidMonthAnswers ?? 0}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
