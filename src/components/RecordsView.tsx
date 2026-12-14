import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  BRAND_COLOR,
  COMPETITOR_COLORS,
  type Answer,
  type Client,
  type Question,
  type Sentiment,
} from '../types/portal';
import {
  formatDateTimeYmd,
  generateFilteredClientCsv,
  getPreviousMonth,
} from '../lib/detection';
import { SafeMarkdown, type HighlightRule } from './SafeMarkdown';

interface RecordsViewProps {
  client: Client;
  questions: Question[];
  answers: Answer[];
  selectedMonth: string;
  initialFocus?: { questionId: string; month: string } | null;
  onClearInitialFocus?: () => void;
  runningSingleKey: string | null;
  onRunSingleTrial: (
    question: Question,
    month: string,
    trial: number,
    existing: Answer | null
  ) => void;
  onNotify: (type: 'ok' | 'err', msg: string) => void;
}

function normalizeSearchStr(s: string): string {
  return (s || '').toLowerCase().replace(/\s+/g, '');
}

function sentimentLabel(s: Sentiment): string {
  if (s === 'positive') return '긍정';
  if (s === 'neutral') return '중립';
  if (s === 'negative') return '부정';
  return '-';
}

export const RecordsView: React.FC<RecordsViewProps> = ({
  client,
  questions,
  answers,
  selectedMonth,
  initialFocus,
  onClearInitialFocus,
  runningSingleKey,
  onRunSingleTrial,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [startMonth, setStartMonth] = useState('');
  const [endMonth, setEndMonth] = useState('');
  const [monthPageOffset, setMonthPageOffset] = useState(0);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [domainFilter, setDomainFilter] = useState('ALL');
  const [filterUnmentioned, setFilterUnmentioned] = useState(false);
  const [filterCompetitorOnly, setFilterCompetitorOnly] = useState(false);
  const [filterCitedOnly, setFilterCitedOnly] = useState(false);

  const [selectedCell, setSelectedCell] = useState<{
    questionId: string;
    month: string;
  } | null>(initialFocus ?? null);
  const [selectedTrial, setSelectedTrial] = useState<number>(1);
  const [comparePrev, setComparePrev] = useState(false);

  const cellBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  useEffect(() => {
    if (initialFocus) {
      setSelectedCell(initialFocus);
      setSelectedTrial(1);
      onClearInitialFocus?.();
    }
  }, [initialFocus, onClearInitialFocus]);

  const clientQuestions = useMemo(
    () => questions.filter((q) => q.clientId === client.id),
    [questions, client.id]
  );

  const clientAnswers = useMemo(
    () => answers.filter((a) => a.clientId === client.id),
    [answers, client.id]
  );

  // Group answers by `${questionId}::${month}` -> Answer[] sorted by trial
  const cellAnswersMap = useMemo(() => {
    const map = new Map<string, Answer[]>();
    for (const a of clientAnswers) {
      const key = `${a.questionId}::${a.month}`;
      const arr = map.get(key) || [];
      arr.push(a);
      map.set(key, arr);
    }
    for (const [k, arr] of map.entries()) {
      map.set(k, arr.sort((a, b) => a.trial - b.trial));
    }
    return map;
  }, [clientAnswers]);

  // All months sorted newest first
  const allMonths = useMemo(() => {
    const set = new Set<string>([selectedMonth]);
    for (const a of clientAnswers) set.add(a.month);
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [clientAnswers, selectedMonth]);

  // Month range filter
  const rangeFilteredMonths = useMemo(() => {
    return allMonths.filter((m) => {
      if (startMonth && m < startMonth) return false;
      if (endMonth && m > endMonth) return false;
      return true;
    });
  }, [allMonths, startMonth, endMonth]);

  // Recent 6 months window with left/right paging
  const PAGE_SIZE = 6;
  const maxOffset = Math.max(0, rangeFilteredMonths.length - PAGE_SIZE);
  const safeOffset = Math.min(monthPageOffset, maxOffset);
  const visibleMonths = useMemo(
    () => rangeFilteredMonths.slice(safeOffset, safeOffset + PAGE_SIZE),
    [rangeFilteredMonths, safeOffset]
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const q of clientQuestions) {
      if (q.category.trim()) set.add(q.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ko'));
  }, [clientQuestions]);

  const citedDomainsList = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of clientAnswers) {
      for (const c of a.citations) {
        if (c.domain) counts.set(c.domain, (counts.get(c.domain) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([d]) => d);
  }, [clientAnswers]);

  // Include historical question rows even if deleted
  const allRowQuestions = useMemo(() => {
    const map = new Map<string, Question>();
    for (const q of clientQuestions) map.set(q.id, q);
    for (const a of clientAnswers) {
      if (!map.has(a.questionId)) {
        map.set(a.questionId, {
          id: a.questionId,
          clientId: client.id,
          text: a.questionText,
          category: '',
          active: false,
          createdAt: a.createdAt,
        });
      }
    }
    return Array.from(map.values());
  }, [clientQuestions, clientAnswers, client.id]);

  const searchNorm = normalizeSearchStr(searchQuery);

  // Check if a specific cell matches the search string
  const cellMatchesSearch = (q: Question, month: string): boolean => {
    if (!searchNorm) return false;
    const cellAns = cellAnswersMap.get(`${q.id}::${month}`) || [];
    if (normalizeSearchStr(q.text).includes(searchNorm)) return cellAns.length > 0;
    return cellAns.some(
      (a) =>
        normalizeSearchStr(a.text).includes(searchNorm) ||
        normalizeSearchStr(a.questionText).includes(searchNorm) ||
        a.citations.some(
          (c) =>
            normalizeSearchStr(c.domain).includes(searchNorm) ||
            normalizeSearchStr(c.title).includes(searchNorm)
        )
    );
  };

  // Evaluate whether a cell passes active boolean/domain filters
  const cellPassesStatusFilters = (cellAns: Answer[]): boolean => {
    const valid = cellAns.filter((a) => !a.error);
    if (filterUnmentioned || filterCompetitorOnly || filterCitedOnly || domainFilter !== 'ALL') {
      if (valid.length === 0) return false;
    }
    const brandMentioned = valid.some((a) => a.results[client.brand.id]?.mentioned);
    const brandCited = valid.some((a) => a.results[client.brand.id]?.cited);
    const anyCompMentioned = valid.some((a) =>
      client.competitors.some((c) => a.results[c.id]?.mentioned)
    );

    if (filterUnmentioned && brandMentioned) return false;
    if (filterCompetitorOnly && (brandMentioned || !anyCompMentioned)) return false;
    if (filterCitedOnly && !brandCited) return false;
    if (
      domainFilter !== 'ALL' &&
      !valid.some((a) => a.citations.some((c) => c.domain === domainFilter))
    ) {
      return false;
    }
    return true;
  };

  const filteredQuestions = useMemo(() => {
    const hasCellFilter =
      filterUnmentioned || filterCompetitorOnly || filterCitedOnly || domainFilter !== 'ALL';

    return allRowQuestions.filter((q) => {
      if (categoryFilter !== 'ALL' && q.category.trim() !== categoryFilter) {
        return false;
      }

      if (hasCellFilter) {
        const anyMonthPasses = visibleMonths.some((m) =>
          cellPassesStatusFilters(cellAnswersMap.get(`${q.id}::${m}`) || [])
        );
        if (!anyMonthPasses) return false;
      }

      if (searchNorm) {
        if (normalizeSearchStr(q.text).includes(searchNorm)) return true;
        return visibleMonths.some((m) => cellMatchesSearch(q, m));
      }

      return true;
    });
  }, [
    allRowQuestions,
    categoryFilter,
    filterUnmentioned,
    filterCompetitorOnly,
    filterCitedOnly,
    domainFilter,
    visibleMonths,
    cellAnswersMap,
    searchNorm,
  ]);

  // Group filtered questions by category
  const groupedQuestions = useMemo(() => {
    const map = new Map<string, Question[]>();
    for (const q of filteredQuestions) {
      const cat = q.category.trim() || '미분류';
      const arr = map.get(cat) || [];
      arr.push(q);
      map.set(cat, arr);
    }
    return Array.from(map.entries()).sort((a, b) => {
      if (a[0] === '미분류') return 1;
      if (b[0] === '미분류') return -1;
      return a[0].localeCompare(b[0], 'ko');
    });
  }, [filteredQuestions]);

  // Flat list of visible rows in display order for keyboard arrow navigation
  const flatRowList = useMemo(
    () => groupedQuestions.flatMap(([, qs]) => qs),
    [groupedQuestions]
  );

  // Highlight rules for SafeMarkdown
  const highlightRules: HighlightRule[] = useMemo(() => {
    return [
      {
        id: client.brand.id,
        label: `${client.brand.name} (브랜드)`,
        terms: Array.from(new Set([client.brand.name, ...client.brand.aliases])),
        color: BRAND_COLOR,
      },
      ...client.competitors.map((c, idx) => ({
        id: c.id,
        label: c.name,
        terms: Array.from(new Set([c.name, ...c.aliases])),
        color: COMPETITOR_COLORS[idx % COMPETITOR_COLORS.length],
      })),
    ];
  }, [client]);

  // Export CSV strictly based on current visible filters
  const handleExportFilteredCsv = () => {
    const visibleQIds = new Set(flatRowList.map((q) => q.id));
    const visibleMSet = new Set(visibleMonths);
    const matchingAnswers = clientAnswers.filter((a) => {
      if (!visibleQIds.has(a.questionId) || !visibleMSet.has(a.month)) return false;
      const cellAns = cellAnswersMap.get(`${a.questionId}::${a.month}`) || [];
      if (!cellPassesStatusFilters(cellAns)) return false;
      if (searchNorm) {
        const q = allRowQuestions.find((x) => x.id === a.questionId);
        const matchQ = q ? normalizeSearchStr(q.text).includes(searchNorm) : false;
        const matchA =
          normalizeSearchStr(a.text).includes(searchNorm) ||
          a.citations.some((c) => normalizeSearchStr(c.domain).includes(searchNorm));
        if (!matchQ && !matchA) return false;
      }
      return true;
    });

    const csv = generateFilteredClientCsv(client, clientQuestions, matchingAnswers);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${client.name.replace(/\s+/g, '_')}_records_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify('ok', `현재 필터 기준 ${matchingAnswers.length}건의 기록을 CSV로 내보냈습니다.`);
  };

  // Keyboard navigation inside matrix
  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    rowIndex: number,
    colIndex: number
  ) => {
    let nextRow = rowIndex;
    let nextCol = colIndex;
    if (e.key === 'ArrowDown') nextRow = Math.min(flatRowList.length - 1, rowIndex + 1);
    else if (e.key === 'ArrowUp') nextRow = Math.max(0, rowIndex - 1);
    else if (e.key === 'ArrowRight') nextCol = Math.min(visibleMonths.length - 1, colIndex + 1);
    else if (e.key === 'ArrowLeft') nextCol = Math.max(0, colIndex - 1);
    else return;

    e.preventDefault();
    const targetQ = flatRowList[nextRow];
    const targetM = visibleMonths[nextCol];
    if (targetQ && targetM) {
      const btn = cellBtnRefs.current.get(`${targetQ.id}::${targetM}`);
      btn?.focus();
    }
  };

  // Selected detail panel data
  const activeQuestion = selectedCell
    ? allRowQuestions.find((q) => q.id === selectedCell.questionId) || null
    : null;
  const activeCellAnswers = selectedCell
    ? cellAnswersMap.get(`${selectedCell.questionId}::${selectedCell.month}`) || []
    : [];

  const trialTabs = useMemo(() => {
    const maxT = Math.max(
      client.repeats,
      ...activeCellAnswers.map((a) => a.trial),
      1
    );
    return Array.from({ length: maxT }, (_, i) => i + 1);
  }, [client.repeats, activeCellAnswers]);

  const activeTrialAnswer =
    activeCellAnswers.find((a) => a.trial === selectedTrial) || activeCellAnswers[0] || null;

  const prevMonthForCompare = selectedCell ? getPreviousMonth(selectedCell.month) : '';
  const prevMonthAnswers = selectedCell
    ? cellAnswersMap.get(`${selectedCell.questionId}::${prevMonthForCompare}`) || []
    : [];
  const prevTrialAnswer =
    prevMonthAnswers.find((a) => a.trial === (activeTrialAnswer?.trial ?? selectedTrial)) ||
    prevMonthAnswers[0] ||
    null;

  return (
    <div className="mx-auto max-w-[1260px] space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-[#e6e2d8] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1c1b18]">기록 조회</h1>
          <p className="mt-1 text-sm text-[#57544c]">
            질문 × 월 표에서 칸을 누르거나 방향키로 이동해 답변 전문, 별칭 강조, 인용 출처 및 전월 비교를 확인하세요.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportFilteredCsv}
          className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#dfdcd2] bg-white px-3.5 py-2 text-sm font-medium text-[#1c1b18] hover:bg-[#f6f4ee] whitespace-nowrap shrink-0"
        >
          <Download className="h-4 w-4 text-[#57544c]" />
          CSV 내보내기 (현재 필터)
        </button>
      </div>

      {/* Search & Filter Panel */}
      <div className="rounded-[12px] border border-[#e6e2d8] bg-white p-4 space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#848075]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="질문, 답변 본문, 인용 도메인 전체 검색 (대소문자·공백 무시)..."
              aria-label="기록 전체 검색"
              className="w-full rounded-[10px] border border-[#dfdcd2] bg-[#fbfaf6] py-2 pl-10 pr-8 text-sm text-[#1c1b18] outline-none focus:border-[#1f3a8a] focus:bg-white"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#848075] hover:text-[#1c1b18]"
                aria-label="검색어 지우기"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="카테고리 필터"
              className="rounded-[9px] border border-[#dfdcd2] bg-white px-2.5 py-2 text-xs text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
            >
              <option value="ALL">전체 카테고리</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value)}
              aria-label="인용 도메인 필터"
              className="max-w-[200px] rounded-[9px] border border-[#dfdcd2] bg-white px-2.5 py-2 font-mono text-xs text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
            >
              <option value="ALL">모든 인용 도메인</option>
              {citedDomainsList.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            <input
              type="month"
              value={startMonth}
              onChange={(e) => {
                setStartMonth(e.target.value);
                setMonthPageOffset(0);
              }}
              aria-label="시작 월"
              title="시작 월"
              className="rounded-[9px] border border-[#dfdcd2] bg-white px-2 py-1.5 font-mono text-xs text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
            />
            <span className="text-xs text-[#848075]">~</span>
            <input
              type="month"
              value={endMonth}
              onChange={(e) => {
                setEndMonth(e.target.value);
                setMonthPageOffset(0);
              }}
              aria-label="종료 월"
              title="종료 월"
              className="rounded-[9px] border border-[#dfdcd2] bg-white px-2 py-1.5 font-mono text-xs text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
            />
          </div>
        </div>

        {/* Toggle Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFilterUnmentioned((v) => !v)}
              className={`rounded-[9px] border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                filterUnmentioned
                  ? 'border-[#1f3a8a] bg-[#1f3a8a] text-white'
                  : 'border-[#dfdcd2] bg-white text-[#57544c] hover:bg-[#f6f4ee]'
              }`}
            >
              우리 언급 없음만
            </button>
            <button
              type="button"
              onClick={() => setFilterCompetitorOnly((v) => !v)}
              className={`rounded-[9px] border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                filterCompetitorOnly
                  ? 'border-[#d97706] bg-[#d97706] text-white'
                  : 'border-[#dfdcd2] bg-white text-[#57544c] hover:bg-[#f6f4ee]'
              }`}
            >
              경쟁사만 언급
            </button>
            <button
              type="button"
              onClick={() => setFilterCitedOnly((v) => !v)}
              className={`rounded-[9px] border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                filterCitedOnly
                  ? 'border-[#1f3a8a] bg-[#1f3a8a] text-white'
                  : 'border-[#dfdcd2] bg-white text-[#57544c] hover:bg-[#f6f4ee]'
              }`}
            >
              인용된 것만
            </button>
          </div>

          {/* 6-month horizontal pager */}
          {rangeFilteredMonths.length > PAGE_SIZE && (
            <div className="flex items-center gap-1.5 text-xs text-[#57544c]">
              <button
                type="button"
                disabled={safeOffset === 0}
                onClick={() => setMonthPageOffset((o) => Math.max(0, o - PAGE_SIZE))}
                className="inline-flex items-center gap-1 rounded-[8px] border border-[#dfdcd2] bg-white px-2.5 py-1 hover:bg-[#f6f4ee] disabled:opacity-40"
                aria-label="최신 월 보기"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                최신 월
              </button>
              <button
                type="button"
                disabled={safeOffset >= maxOffset}
                onClick={() => setMonthPageOffset((o) => Math.min(maxOffset, o + PAGE_SIZE))}
                className="inline-flex items-center gap-1 rounded-[8px] border border-[#dfdcd2] bg-white px-2.5 py-1 hover:bg-[#f6f4ee] disabled:opacity-40"
                aria-label="이전 월 더 보기"
              >
                이전 월
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Split: Matrix Table + Detail Drawer (Right on Desktop, Bottom Sheet on Mobile) */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        {/* Matrix Card */}
        <div className="min-w-0 flex-1 overflow-hidden rounded-[12px] border border-[#e6e2d8] bg-white">
          {flatRowList.length === 0 ? (
            <div className="px-6 py-14 text-center text-sm text-[#848075]">
              {allRowQuestions.length === 0
                ? '등록된 질문이 없습니다. 고객사 설정에서 질문을 추가하세요.'
                : '현재 검색어 또는 필터 조건에 일치하는 기록이 없습니다.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#e6e2d8] bg-[#fbfaf6] text-xs font-medium text-[#57544c]">
                    <th className="sticky left-0 z-10 min-w-[230px] max-w-[340px] border-r border-[#ece9e0] bg-[#fbfaf6] px-4 py-3 font-semibold text-[#1c1b18]">
                      질문 ({flatRowList.length})
                    </th>
                    {visibleMonths.map((m) => (
                      <th
                        key={m}
                        className="min-w-[104px] px-2 py-3 text-center font-mono font-medium tabular-nums whitespace-nowrap"
                      >
                        {m}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0ede6] text-sm">
                  {groupedQuestions.map(([categoryName, qs]) => (
                    <React.Fragment key={categoryName}>
                      <tr className="bg-[#f7f5ef]">
                        <td
                          colSpan={visibleMonths.length + 1}
                          className="px-4 py-1.5 text-xs font-semibold text-[#57544c]"
                        >
                          {categoryName} ({qs.length})
                        </td>
                      </tr>

                      {qs.map((q) => {
                        const rowIndex = flatRowList.findIndex((item) => item.id === q.id);
                        return (
                          <tr key={q.id} className="group hover:bg-[#fcfbf8]">
                            <td className="sticky left-0 z-10 min-w-[230px] max-w-[340px] border-r border-[#f0ede6] bg-white px-4 py-2.5 align-top group-hover:bg-[#fcfbf8]">
                              <div className="line-clamp-2 text-[13px] font-medium leading-5 text-[#1c1b18]">
                                {q.text}
                              </div>
                              {!q.active && (
                                <div className="mt-0.5 text-[11px] text-[#848075]">비활성 질문</div>
                              )}
                            </td>

                            {visibleMonths.map((m, colIndex) => {
                              const cellAns = cellAnswersMap.get(`${q.id}::${m}`) || [];
                              const validAns = cellAns.filter((a) => !a.error);
                              const isSelected =
                                selectedCell?.questionId === q.id && selectedCell?.month === m;
                              const isSearchHit = searchNorm ? cellMatchesSearch(q, m) : false;

                              const brandMentionCount = validAns.filter(
                                (a) => a.results[client.brand.id]?.mentioned
                              ).length;
                              const brandCited = validAns.some(
                                (a) => a.results[client.brand.id]?.cited
                              );
                              const brandRanks = validAns
                                .map((a) => a.results[client.brand.id]?.rank)
                                .filter((r): r is number => r !== null && r !== undefined);
                              const bestRank =
                                brandRanks.length > 0 ? Math.min(...brandRanks) : null;
                              const anyCompMentioned = validAns.some((a) =>
                                client.competitors.some((c) => a.results[c.id]?.mentioned)
                              );

                              const showStability = client.repeats > 1 || validAns.length > 1;
                              const stabilityStr =
                                showStability && validAns.length > 0
                                  ? `${brandMentionCount}/${validAns.length}`
                                  : '';

                              let label = '—';
                              let cellStyle =
                                'border border-transparent bg-transparent text-[#a8a295] hover:bg-[#f5f3ec]';

                              if (validAns.length === 0 && cellAns.length > 0) {
                                label = '오류';
                                cellStyle =
                                  'border border-[#f5c2c2] bg-[#fef2f2] text-[#b91c1c]';
                              } else if (validAns.length > 0) {
                                if (brandCited) {
                                  label = '인용';
                                  cellStyle =
                                    'border border-[#1f3a8a] bg-[#1f3a8a] text-white font-semibold';
                                } else if (brandMentionCount > 0) {
                                  label = bestRank ? `언급 ${bestRank}위` : '언급';
                                  cellStyle =
                                    'border border-[#1f3a8a] bg-[#f5f7fc] text-[#1f3a8a] font-medium';
                                } else if (anyCompMentioned) {
                                  label = '경쟁사만';
                                  cellStyle =
                                    'border border-[#d97706]/50 bg-[#fef3c7]/70 text-[#b45309] font-medium';
                                } else {
                                  label = '—';
                                  cellStyle =
                                    'border border-[#ece9e0] bg-[#fbfaf6] text-[#848075]';
                                }
                              }

                              return (
                                <td key={m} className="p-1.5 text-center align-middle">
                                  <button
                                    ref={(el) => {
                                      const k = `${q.id}::${m}`;
                                      if (el) cellBtnRefs.current.set(k, el);
                                      else cellBtnRefs.current.delete(k);
                                    }}
                                    type="button"
                                    onClick={() => {
                                      setSelectedCell({ questionId: q.id, month: m });
                                      setSelectedTrial(1);
                                    }}
                                    onKeyDown={(e) => handleCellKeyDown(e, rowIndex, colIndex)}
                                    aria-label={`${q.text} ${m} ${label}`}
                                    className={`flex min-h-[40px] w-full flex-col items-center justify-center rounded-[8px] px-1.5 py-1 text-[11px] leading-tight transition-all whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#1f3a8a] ${cellStyle} ${
                                      isSelected
                                        ? 'ring-2 ring-[#1f3a8a] ring-offset-1'
                                        : isSearchHit
                                          ? 'ring-2 ring-[#d97706] ring-offset-1'
                                          : ''
                                    }`}
                                  >
                                    <span>{label}</span>
                                    {stabilityStr && (
                                      <span
                                        className={`mt-0.5 font-mono text-[10px] tabular-nums ${
                                          brandCited ? 'text-white/80' : 'opacity-75'
                                        }`}
                                      >
                                        {stabilityStr}
                                      </span>
                                    )}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-[#ece9e0] bg-[#fbfaf6] px-4 py-2.5 text-xs text-[#57544c]">
            <span className="inline-flex items-center gap-1.5">
              <span className="rounded bg-[#1f3a8a] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                인용
              </span>
              브랜드 도메인 인용
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="rounded border border-[#1f3a8a] bg-[#f5f7fc] px-1.5 py-0.5 text-[10px] font-medium text-[#1f3a8a]">
                언급 1위
              </span>
              브랜드 언급 및 순위
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="rounded border border-[#d97706]/50 bg-[#fef3c7]/70 px-1.5 py-0.5 text-[10px] font-medium text-[#b45309]">
                경쟁사만
              </span>
              우리 미언급·경쟁사 언급
            </span>
            <span className="text-[#848075]">— 미언급 또는 미실행</span>
          </div>
        </div>

        {/* Detail Panel: Desktop Right Panel / Mobile Bottom Sheet */}
        {selectedCell && activeQuestion && (
          <>
            <div
              className="fixed inset-0 z-40 bg-black/25 lg:hidden"
              onClick={() => setSelectedCell(null)}
            />
            <aside
              aria-label="답변 상세 패널"
              className={`fixed inset-x-0 bottom-0 z-50 flex max-h-[84vh] flex-col rounded-t-[16px] border border-[#e6e2d8] bg-white shadow-lg lg:sticky lg:top-6 lg:z-auto lg:max-h-[calc(100vh-100px)] lg:rounded-[12px] lg:shadow-none ${
                comparePrev ? 'lg:w-[640px]' : 'lg:w-[460px]'
              } shrink-0`}
            >
              {/* Mobile drag handle */}
              <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-[#dedad0] lg:hidden" />

              {/* Header */}
              <div className="flex items-start justify-between gap-3 border-b border-[#ebe8df] px-5 py-4">
                <div className="min-w-0">
                  <div className="font-mono text-xs text-[#848075] tabular-nums">
                    {selectedCell.month}
                    {activeTrialAnswer?.model ? ` · ${activeTrialAnswer.model}` : ''}
                  </div>
                  <h2 className="mt-1 text-sm font-semibold leading-5 text-[#1c1b18]">
                    {activeTrialAnswer?.questionText || activeQuestion.text}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedCell(null)}
                  className="rounded-lg p-1 text-[#848075] hover:bg-[#f4f2ec] hover:text-[#1c1b18]"
                  aria-label="상세 패널 닫기"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Trial Tabs + Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0ede6] bg-[#fbfaf6] px-5 py-2.5">
                <div className="flex items-center gap-1">
                  {trialTabs.map((t) => {
                    const hasT = activeCellAnswers.some((a) => a.trial === t);
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setSelectedTrial(t)}
                        className={`rounded-[7px] px-2.5 py-1 font-mono text-xs font-medium transition-colors ${
                          selectedTrial === t
                            ? 'bg-[#1f3a8a] text-white'
                            : hasT
                              ? 'bg-white text-[#1c1b18] border border-[#dfdcd2] hover:bg-[#f4f2ec]'
                              : 'text-[#848075] hover:bg-[#efece4]'
                        }`}
                      >
                        {t}회차
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setComparePrev((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-[8px] border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                      comparePrev
                        ? 'border-[#1f3a8a] bg-[#f5f7fc] text-[#1f3a8a]'
                        : 'border-[#dfdcd2] bg-white text-[#57544c] hover:bg-[#f6f4ee]'
                    }`}
                  >
                    <Columns2 className="h-3.5 w-3.5" />
                    이전 달 비교
                  </button>

                  <button
                    type="button"
                    disabled={
                      runningSingleKey ===
                      `${activeQuestion.id}::${selectedCell.month}::${selectedTrial}`
                    }
                    onClick={() =>
                      onRunSingleTrial(
                        activeQuestion,
                        selectedCell.month,
                        selectedTrial,
                        activeCellAnswers.find((a) => a.trial === selectedTrial) || null
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-[8px] border border-[#dfdcd2] bg-white px-2.5 py-1 text-xs font-medium text-[#1c1b18] hover:border-[#1f3a8a] hover:text-[#1f3a8a] disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${
                        runningSingleKey ===
                        `${activeQuestion.id}::${selectedCell.month}::${selectedTrial}`
                          ? 'animate-spin'
                          : ''
                      }`}
                    />
                    단건 다시 묻기
                  </button>
                </div>
              </div>

              {/* Scrollable Content */}
              <div className="overflow-y-auto px-5 py-4 space-y-5">
                {!activeTrialAnswer ? (
                  <div className="py-10 text-center text-sm text-[#848075]">
                    {selectedCell.month} ({selectedTrial}회차) 답변이 아직 없습니다. 상단의 &lsquo;단건 다시 묻기&rsquo;로 실행할 수 있습니다.
                  </div>
                ) : activeTrialAnswer.error ? (
                  <div className="rounded-[10px] border border-[#f5c2c2] bg-[#fef2f2] p-4 text-sm text-[#991b1b]">
                    수집 오류: {activeTrialAnswer.error}
                  </div>
                ) : (
                  <>
                    {/* Entity Results Table */}
                    <div>
                      <div className="flex items-center justify-between text-xs text-[#848075]">
                        <span className="font-semibold text-[#57544c]">엔티티 판정 결과</span>
                        <span className="font-mono tabular-nums">
                          {formatDateTimeYmd(activeTrialAnswer.createdAt)}
                        </span>
                      </div>
                      <div className="mt-2 overflow-x-auto">
                        <table className="w-full border-collapse text-left text-xs tabular-nums">
                          <thead>
                            <tr className="border-y border-[#ebe8df] bg-[#fbfaf6] text-[#848075]">
                              <th className="py-1.5 pr-2 font-medium">엔티티</th>
                              <th className="px-2 py-1.5 text-center font-medium">언급</th>
                              <th className="px-2 py-1.5 text-center font-medium">순위</th>
                              <th className="px-2 py-1.5 text-center font-medium">인용</th>
                              <th className="pl-2 py-1.5 text-center font-medium">감성</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#f3f0e8]">
                            {[
                              { entity: client.brand, color: BRAND_COLOR, isBrand: true },
                              ...client.competitors.map((c, idx) => ({
                                entity: c,
                                color: COMPETITOR_COLORS[idx % COMPETITOR_COLORS.length],
                                isBrand: false,
                              })),
                            ].map(({ entity, color, isBrand }) => {
                              const r = activeTrialAnswer.results[entity.id];
                              return (
                                <tr key={entity.id}>
                                  <td className="py-2 pr-2">
                                    <span
                                      className="font-medium"
                                      style={{ color: isBrand ? color : '#1c1b18' }}
                                    >
                                      {entity.name}
                                    </span>
                                  </td>
                                  <td className="px-2 py-2 text-center font-mono">
                                    {r?.mentioned ? 'O' : '-'}
                                  </td>
                                  <td className="px-2 py-2 text-center font-mono">
                                    {r?.rank ? `${r.rank}위` : '-'}
                                  </td>
                                  <td
                                    className="px-2 py-2 text-center font-mono"
                                    style={{ color: r?.cited ? color : '#848075' }}
                                  >
                                    {r?.cited ? 'O' : '-'}
                                  </td>
                                  <td className="pl-2 py-2 text-center text-[#57544c]">
                                    {sentimentLabel(r?.sentiment ?? null)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Answer Text (or Side-by-Side Comparison with Previous Month) */}
                    <div>
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-semibold text-[#57544c]">
                          {comparePrev
                            ? `답변 비교 (${prevMonthForCompare} vs ${selectedCell.month})`
                            : '답변 전문 (별칭 강조)'}
                        </h3>
                      </div>

                      {comparePrev ? (
                        <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-2">
                          <div className="rounded-[10px] border border-[#ebe8df] bg-[#fbfaf6] p-3.5">
                            <div className="mb-2 border-b border-[#e6e2d8] pb-1 font-mono text-[11px] font-semibold text-[#57544c]">
                              이전 달 · {prevMonthForCompare}
                            </div>
                            {prevTrialAnswer && !prevTrialAnswer.error ? (
                              <SafeMarkdown
                                text={prevTrialAnswer.text}
                                highlights={highlightRules}
                              />
                            ) : (
                              <p className="text-xs text-[#848075]">이전 달 답변 없음</p>
                            )}
                          </div>
                          <div className="rounded-[10px] border border-[#1f3a8a]/30 bg-white p-3.5">
                            <div className="mb-2 border-b border-[#ebe8df] pb-1 font-mono text-[11px] font-semibold text-[#1f3a8a]">
                              선택 월 · {selectedCell.month}
                            </div>
                            <SafeMarkdown
                              text={activeTrialAnswer.text}
                              highlights={highlightRules}
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="mt-2 rounded-[10px] border border-[#ebe8df] bg-[#fbfaf6] px-4 py-3.5">
                          <SafeMarkdown
                            text={activeTrialAnswer.text}
                            highlights={highlightRules}
                          />
                        </div>
                      )}
                    </div>

                    {/* Citations List */}
                    <div>
                      <h3 className="text-xs font-semibold text-[#57544c]">
                        인용 목록 ({activeTrialAnswer.citations.length})
                      </h3>
                      {activeTrialAnswer.citations.length === 0 ? (
                        <p className="mt-1.5 text-xs text-[#848075]">반환된 인용 출처가 없습니다.</p>
                      ) : (
                        <ul className="mt-2 divide-y divide-[#f0ede6] border-t border-[#f0ede6]">
                          {activeTrialAnswer.citations.map((cit, idx) => (
                            <li key={`${cit.url}-${idx}`} className="py-2">
                              <a
                                href={cit.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="group flex items-start justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="truncate font-medium text-[#1c1b18] group-hover:text-[#1f3a8a]">
                                    {cit.title || cit.domain}
                                  </div>
                                  <div className="mt-0.5 truncate font-mono text-[11px] text-[#848075]">
                                    {cit.domain}
                                  </div>
                                </div>
                                <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#a8a295] group-hover:text-[#1f3a8a]" />
                              </a>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {/* Search Queries (webSearchQueries) */}
                    <div>
                      <h3 className="text-xs font-semibold text-[#57544c]">
                        실행된 검색어 ({activeTrialAnswer.searchQueries?.length || 0})
                      </h3>
                      {!activeTrialAnswer.searchQueries ||
                      activeTrialAnswer.searchQueries.length === 0 ? (
                        <p className="mt-1.5 text-xs text-[#848075]">기록된 검색어가 없습니다.</p>
                      ) : (
                        <ul className="mt-1.5 space-y-1 text-xs text-[#57544c]">
                          {activeTrialAnswer.searchQueries.map((sq, idx) => (
                            <li key={idx} className="font-mono text-[11px] text-[#2f2d28]">
                              · {sq}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </>
                )}
              </div>
            </aside>
          </>
        )}
      </div>
    </div>
  );
};
