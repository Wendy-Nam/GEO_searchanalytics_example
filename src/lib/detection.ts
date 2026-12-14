import {
  DEFAULT_GEMINI_MODEL,
  type Answer,
  type Citation,
  type Client,
  type Entity,
  type EntityResult,
  type Question,
} from '../types/portal';

/** ASCII alphanumeric + space + . & - only -> word-boundary regex */
const LATIN_BOUNDARY_ONLY_REGEX = /^[a-zA-Z0-9\s.&-]+$/;

export function getCurrentMonth(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getPreviousMonth(month: string): string {
  const [yStr, mStr] = month.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m) return month;
  if (m === 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, '0')}`;
}

export function formatDateYmd(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDateTimeYmd(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const ymd = formatDateYmd(iso);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${ymd} ${hh}:${mm}`;
}

export function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function makeAnswerId(
  clientId: string,
  questionId: string,
  month: string,
  trial: number
): string {
  return `${clientId}::${questionId}::${month}::${trial}`;
}

export function makeReportId(clientId: string, month: string): string {
  return `${clientId}::${month}`;
}

/**
 * Pure function: Extract lowercase hostname without leading "www.".
 */
export function domainOf(url: string): string {
  const raw = (url || '').trim().toLowerCase();
  if (!raw) return '';
  try {
    const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const parsed = new URL(candidate);
    return parsed.hostname.replace(/^www\./, '').replace(/\.$/, '');
  } catch {
    return raw
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .split('/')[0]
      .split('?')[0]
      .split('#')[0]
      .replace(/\.$/, '')
      .trim();
  }
}

/**
 * Pure function: Resolve grounding citation domain.
 * If URI host contains "vertexaisearch", use title as domain.
 */
export function extractCitationDomain(url: string, title: string): string {
  const host = domainOf(url);
  if (host.includes('vertexaisearch')) {
    const cleanedTitle = (title || '').trim();
    if (!cleanedTitle) return '';
    if (cleanedTitle.includes('.') && !cleanedTitle.includes(' ')) {
      return domainOf(cleanedTitle);
    }
    const match = cleanedTitle.match(/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/i);
    if (match) return domainOf(match[1]);
    return cleanedTitle.toLowerCase();
  }
  return host || domainOf(title);
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Pure function: Find earliest character index of a single alias in text.
 * - If alias consists only of ASCII letters, digits, space, '.', '&', '-':
 *   word-boundary regex (not preceded or followed by ASCII letter/digit), case-insensitive.
 * - Otherwise (includes Hangul etc.): case-insensitive substring match.
 */
export function findTermFirstIndex(text: string, term: string): number | null {
  const cleaned = term.trim();
  if (!cleaned || !text) return null;

  if (LATIN_BOUNDARY_ONLY_REGEX.test(cleaned)) {
    const escaped = escapeRegExp(cleaned);
    const regex = new RegExp(`(?<![a-zA-Z0-9])${escaped}(?![a-zA-Z0-9])`, 'i');
    const match = regex.exec(text);
    return match ? match.index : null;
  }

  const idx = text.toLowerCase().indexOf(cleaned.toLowerCase());
  return idx >= 0 ? idx : null;
}

/**
 * Find all match spans [start, end) of an entity's terms in text for highlighting.
 */
export function findAllTermMatches(
  text: string,
  terms: string[]
): Array<{ start: number; end: number }> {
  const spans: Array<{ start: number; end: number }> = [];
  if (!text) return spans;

  for (const rawTerm of terms) {
    const cleaned = rawTerm.trim();
    if (!cleaned) continue;

    if (LATIN_BOUNDARY_ONLY_REGEX.test(cleaned)) {
      const escaped = escapeRegExp(cleaned);
      const regex = new RegExp(`(?<![a-zA-Z0-9])${escaped}(?![a-zA-Z0-9])`, 'gi');
      let m: RegExpExecArray | null;
      while ((m = regex.exec(text)) !== null) {
        spans.push({ start: m.index, end: m.index + m[0].length });
      }
    } else {
      const lowerText = text.toLowerCase();
      const lowerTerm = cleaned.toLowerCase();
      let pos = 0;
      while (pos < lowerText.length) {
        const idx = lowerText.indexOf(lowerTerm, pos);
        if (idx === -1) break;
        spans.push({ start: idx, end: idx + lowerTerm.length });
        pos = idx + lowerTerm.length;
      }
    }
  }
  return spans;
}

/**
 * Pure function: Determine whether any citation matches an entity domain (exact or subdomain).
 */
export function isEntityCited(citations: Citation[], entityDomains: string[]): boolean {
  const targets = entityDomains.map(domainOf).filter(Boolean);
  if (targets.length === 0 || citations.length === 0) return false;

  return citations.some((c) => {
    const cDom = domainOf(c.domain || extractCitationDomain(c.url, c.title));
    if (!cDom) return false;
    return targets.some((t) => cDom === t || cDom.endsWith(`.${t}`));
  });
}

/**
 * Pure function: Evaluate mention, citation, firstIndex, and rank across all entities (brand + competitors).
 * Preserves existing sentiment values if passed in existingResults.
 */
export function evaluateEntities(
  text: string,
  citations: Citation[],
  entities: Entity[],
  existingResults?: Record<string, EntityResult>
): Record<string, EntityResult> {
  const results: Record<string, EntityResult> = {};
  const mentionedList: Array<{ id: string; firstIndex: number }> = [];

  for (const entity of entities) {
    const terms = Array.from(
      new Set([entity.name, ...entity.aliases].map((t) => t.trim()).filter(Boolean))
    );

    let earliest: number | null = null;
    for (const term of terms) {
      const idx = findTermFirstIndex(text, term);
      if (idx !== null && (earliest === null || idx < earliest)) {
        earliest = idx;
      }
    }

    const mentioned = earliest !== null;
    const cited = isEntityCited(citations, entity.domains);
    if (mentioned && earliest !== null) {
      mentionedList.push({ id: entity.id, firstIndex: earliest });
    }

    results[entity.id] = {
      mentioned,
      cited,
      firstIndex: earliest,
      rank: null,
      sentiment: mentioned ? (existingResults?.[entity.id]?.sentiment ?? null) : null,
    };
  }

  // Assign 1-based rank ordered by ascending firstIndex
  mentionedList.sort((a, b) => a.firstIndex - b.firstIndex);
  mentionedList.forEach((item, index) => {
    results[item.id].rank = index + 1;
  });

  return results;
}

export function evaluateClientEntities(
  text: string,
  citations: Citation[],
  client: Client,
  existingResults?: Record<string, EntityResult>
): Record<string, EntityResult> {
  return evaluateEntities(
    text,
    citations,
    [client.brand, ...client.competitors],
    existingResults
  );
}

/**
 * Parse bulk question lines.
 * Supports "[카테고리] 질문 문구" format; ignores empty lines and duplicates.
 */
export function parseBulkQuestions(
  rawText: string,
  existingTexts: string[],
  fallbackCategory = ''
): {
  parsed: Array<{ text: string; category: string }>;
  duplicateCount: number;
} {
  const seen = new Set(existingTexts.map((t) => t.trim().toLowerCase()));
  const parsed: Array<{ text: string; category: string }> = [];
  let duplicateCount = 0;

  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    let category = fallbackCategory.trim();
    let text = trimmed;

    const catMatch = trimmed.match(/^\[([^\]]+)\]\s*(.+)$/);
    if (catMatch) {
      category = catMatch[1].trim();
      text = catMatch[2].trim();
    }

    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) {
      duplicateCount++;
      continue;
    }
    seen.add(key);
    parsed.push({ text, category });
  }

  return { parsed, duplicateCount };
}

/* ============================================================================
 * Metrics Engine (Single Source of Truth across Home, Dashboard, Report, DevCheck)
 * ========================================================================== */

export interface EntityMonthMetric {
  entityId: string;
  name: string;
  isBrand: boolean;
  /** Integer % (0..100), or null when no answers */
  mentionRate: number | null;
  /** Integer % (0..100), or null when no answers */
  citationRate: number | null;
  /** Average rank (1 decimal), or null when never mentioned */
  avgRank: number | null;
  /** Share of Voice integer % (0..100), or null when total mentions = 0 */
  sov: number | null;
  /** Raw counts for audit / developer check */
  rawMentionAnswers: number;
  rawCitationAnswers: number;
  questionMentionAvgSum: number;
  questionCitationAvgSum: number;
  answeredQuestionCount: number;
}

export interface MonthMetricsSummary {
  month: string;
  validAnswerCount: number;
  failedAnswerCount: number;
  answeredQuestionCount: number;
  activeQuestionCount: number;
  expectedAnswerCount: number;
  totalEntityMentions: number;
  brand: EntityMonthMetric;
  competitors: EntityMonthMetric[];
  allEntities: EntityMonthMetric[];
  byQuestion: Array<{
    questionId: string;
    questionText: string;
    category: string;
    trials: Answer[];
    brandMentionTrials: number;
    brandCiteTrials: number;
    brandBestRank: number | null;
    anyCompetitorMentioned: boolean;
    competitorNamesMentioned: string[];
  }>;
}

export function computeMonthMetrics(
  client: Client,
  questions: Question[],
  answers: Answer[],
  month: string
): MonthMetricsSummary {
  const allEntitiesList = [client.brand, ...client.competitors];
  const clientQuestions = questions.filter((q) => q.clientId === client.id);
  const qMap = new Map(clientQuestions.map((q) => [q.id, q]));
  const activeQuestions = clientQuestions.filter((q) => q.active);

  const monthAnswersAll = answers.filter((a) => a.clientId === client.id && a.month === month);
  const validAnswers = monthAnswersAll.filter((a) => !a.error);
  const failedAnswerCount = monthAnswersAll.length - validAnswers.length;

  // Group valid answers by questionId
  const byQMap = new Map<string, Answer[]>();
  for (const ans of validAnswers) {
    const arr = byQMap.get(ans.questionId) || [];
    arr.push(ans);
    byQMap.set(ans.questionId, arr);
  }

  const answeredQuestionCount = byQMap.size;

  // Total raw mentions across all entities (for SOV denominator)
  let totalEntityMentions = 0;
  const rawMentionsByEntity = new Map<string, number>();
  const rawCitationsByEntity = new Map<string, number>();
  const rankSumByEntity = new Map<string, number>();
  const rankCountByEntity = new Map<string, number>();

  for (const ent of allEntitiesList) {
    rawMentionsByEntity.set(ent.id, 0);
    rawCitationsByEntity.set(ent.id, 0);
    rankSumByEntity.set(ent.id, 0);
    rankCountByEntity.set(ent.id, 0);
  }

  for (const ans of validAnswers) {
    for (const ent of allEntitiesList) {
      const r = ans.results[ent.id];
      if (!r) continue;
      if (r.mentioned) {
        rawMentionsByEntity.set(ent.id, (rawMentionsByEntity.get(ent.id) || 0) + 1);
        totalEntityMentions++;
      }
      if (r.cited) {
        rawCitationsByEntity.set(ent.id, (rawCitationsByEntity.get(ent.id) || 0) + 1);
      }
      if (r.rank !== null && r.rank > 0) {
        rankSumByEntity.set(ent.id, (rankSumByEntity.get(ent.id) || 0) + r.rank);
        rankCountByEntity.set(ent.id, (rankCountByEntity.get(ent.id) || 0) + 1);
      }
    }
  }

  // Per-question trial averages -> average across answered questions
  const qMentionSumByEntity = new Map<string, number>();
  const qCiteSumByEntity = new Map<string, number>();
  for (const ent of allEntitiesList) {
    qMentionSumByEntity.set(ent.id, 0);
    qCiteSumByEntity.set(ent.id, 0);
  }

  const byQuestion: MonthMetricsSummary['byQuestion'] = [];

  for (const [qId, qAnswers] of byQMap.entries()) {
    const sortedTrials = [...qAnswers].sort((a, b) => a.trial - b.trial);
    const n = sortedTrials.length;

    for (const ent of allEntitiesList) {
      const mCount = sortedTrials.filter((a) => a.results[ent.id]?.mentioned).length;
      const cCount = sortedTrials.filter((a) => a.results[ent.id]?.cited).length;
      qMentionSumByEntity.set(ent.id, (qMentionSumByEntity.get(ent.id) || 0) + mCount / n);
      qCiteSumByEntity.set(ent.id, (qCiteSumByEntity.get(ent.id) || 0) + cCount / n);
    }

    const brandMentionTrials = sortedTrials.filter(
      (a) => a.results[client.brand.id]?.mentioned
    ).length;
    const brandCiteTrials = sortedTrials.filter(
      (a) => a.results[client.brand.id]?.cited
    ).length;
    const brandRanks = sortedTrials
      .map((a) => a.results[client.brand.id]?.rank)
      .filter((r): r is number => r !== null && r !== undefined);
    const brandBestRank = brandRanks.length > 0 ? Math.min(...brandRanks) : null;

    const compMentionedNames = client.competitors
      .filter((c) => sortedTrials.some((a) => a.results[c.id]?.mentioned))
      .map((c) => c.name);

    const qObj = qMap.get(qId);
    byQuestion.push({
      questionId: qId,
      questionText: qObj?.text || sortedTrials[0].questionText,
      category: qObj?.category || '',
      trials: sortedTrials,
      brandMentionTrials,
      brandCiteTrials,
      brandBestRank,
      anyCompetitorMentioned: compMentionedNames.length > 0,
      competitorNamesMentioned: compMentionedNames,
    });
  }

  const buildEntityMetric = (ent: Entity, isBrand: boolean): EntityMonthMetric => {
    const qMSum = qMentionSumByEntity.get(ent.id) || 0;
    const qCSum = qCiteSumByEntity.get(ent.id) || 0;
    const rawM = rawMentionsByEntity.get(ent.id) || 0;
    const rawC = rawCitationsByEntity.get(ent.id) || 0;
    const rSum = rankSumByEntity.get(ent.id) || 0;
    const rCnt = rankCountByEntity.get(ent.id) || 0;

    return {
      entityId: ent.id,
      name: ent.name,
      isBrand,
      mentionRate:
        answeredQuestionCount > 0
          ? Math.round((qMSum / answeredQuestionCount) * 100)
          : null,
      citationRate:
        answeredQuestionCount > 0
          ? Math.round((qCSum / answeredQuestionCount) * 100)
          : null,
      avgRank: rCnt > 0 ? Math.round((rSum / rCnt) * 10) / 10 : null,
      sov: totalEntityMentions > 0 ? Math.round((rawM / totalEntityMentions) * 100) : null,
      rawMentionAnswers: rawM,
      rawCitationAnswers: rawC,
      questionMentionAvgSum: qMSum,
      questionCitationAvgSum: qCSum,
      answeredQuestionCount,
    };
  };

  const brandMetric = buildEntityMetric(client.brand, true);
  const competitorMetrics = client.competitors.map((c) => buildEntityMetric(c, false));

  // Progress counts active questions * repeats
  const activeIdSet = new Set(activeQuestions.map((q) => q.id));
  const completedActiveAnswers = validAnswers.filter(
    (a) => activeIdSet.has(a.questionId) && a.trial <= client.repeats
  ).length;

  return {
    month,
    validAnswerCount: completedActiveAnswers > 0 ? validAnswers.length : validAnswers.length,
    failedAnswerCount,
    answeredQuestionCount,
    activeQuestionCount: activeQuestions.length,
    expectedAnswerCount: activeQuestions.length * client.repeats,
    totalEntityMentions,
    brand: brandMetric,
    competitors: competitorMetrics,
    allEntities: [brandMetric, ...competitorMetrics],
    byQuestion,
  };
}

export function computeCompletedActiveTrials(
  client: Client,
  questions: Question[],
  answers: Answer[],
  month: string
): { done: number; expected: number } {
  const activeIds = new Set(
    questions.filter((q) => q.clientId === client.id && q.active).map((q) => q.id)
  );
  const done = answers.filter(
    (a) =>
      a.clientId === client.id &&
      a.month === month &&
      !a.error &&
      activeIds.has(a.questionId) &&
      a.trial >= 1 &&
      a.trial <= client.repeats
  ).length;
  return { done, expected: activeIds.size * client.repeats };
}

export function buildMonthlyTrendSeries(
  client: Client,
  questions: Question[],
  answers: Answer[]
): Array<Record<string, string | number | null>> {
  const clientAnswers = answers.filter((a) => a.clientId === client.id && !a.error);
  const months = Array.from(new Set(clientAnswers.map((a) => a.month))).sort();

  return months.map((m) => {
    const summary = computeMonthMetrics(client, questions, answers, m);
    const point: Record<string, string | number | null> = {
      month: m,
      answerCount: summary.validAnswerCount,
    };
    point[client.brand.id] = summary.brand.mentionRate;
    for (const c of summary.competitors) {
      point[c.entityId] = c.mentionRate;
    }
    return point;
  });
}

export interface TopDomainItem {
  domain: string;
  count: number;
  ownerType: 'brand' | 'competitor' | 'external';
  ownerName: string;
  color: string;
}

export function buildTopCitedDomains(
  client: Client,
  answers: Answer[],
  month: string,
  competitorColors: string[],
  brandColor: string,
  limit = 15
): TopDomainItem[] {
  const valid = answers.filter((a) => a.clientId === client.id && a.month === month && !a.error);
  const counts = new Map<string, number>();

  for (const ans of valid) {
    for (const cit of ans.citations) {
      const dom = domainOf(cit.domain || extractCitationDomain(cit.url, cit.title));
      if (!dom) continue;
      counts.set(dom, (counts.get(dom) || 0) + 1);
    }
  }

  const brandDoms = client.brand.domains.map(domainOf).filter(Boolean);
  const compDoms = client.competitors.map((c, idx) => ({
    name: c.name,
    color: competitorColors[idx % competitorColors.length],
    domains: c.domains.map(domainOf).filter(Boolean),
  }));

  const classify = (dom: string) => {
    if (brandDoms.some((d) => dom === d || dom.endsWith(`.${d}`))) {
      return { ownerType: 'brand' as const, ownerName: client.brand.name, color: brandColor };
    }
    for (const comp of compDoms) {
      if (comp.domains.some((d) => dom === d || dom.endsWith(`.${d}`))) {
        return { ownerType: 'competitor' as const, ownerName: comp.name, color: comp.color };
      }
    }
    return { ownerType: 'external' as const, ownerName: '외부 사이트', color: '#9ca3af' };
  };

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([domain, count]) => ({
      domain,
      count,
      ...classify(domain),
    }));
}

export interface CategoryRateItem {
  category: string;
  questionCount: number;
  mentionRate: number;
}

export function buildCategoryBrandRates(
  metrics: MonthMetricsSummary
): CategoryRateItem[] {
  const byCat = new Map<string, { sum: number; count: number }>();
  for (const row of metrics.byQuestion) {
    const cat = row.category.trim();
    if (!cat) continue;
    const rate = row.trials.length > 0 ? row.brandMentionTrials / row.trials.length : 0;
    const prev = byCat.get(cat) || { sum: 0, count: 0 };
    byCat.set(cat, { sum: prev.sum + rate, count: prev.count + 1 });
  }

  return Array.from(byCat.entries())
    .map(([category, v]) => ({
      category,
      questionCount: v.count,
      mentionRate: Math.round((v.sum / v.count) * 100),
    }))
    .sort((a, b) => b.mentionRate - a.mentionRate || a.category.localeCompare(b.category));
}

export interface QuestionChangeItem {
  questionId: string;
  questionText: string;
  category: string;
  competitorNames?: string[];
}

export interface MonthChangesResult {
  hasCompareData: boolean;
  newlyMentioned: QuestionChangeItem[];
  droppedMention: QuestionChangeItem[];
  competitorOnly: QuestionChangeItem[];
}

export function computeMonthChanges(
  client: Client,
  questions: Question[],
  answers: Answer[],
  month: string,
  compareMonth: string
): MonthChangesResult {
  const curr = computeMonthMetrics(client, questions, answers, month);
  const comp = computeMonthMetrics(client, questions, answers, compareMonth);

  const compMap = new Map(comp.byQuestion.map((q) => [q.questionId, q]));
  const hasCompareData = comp.byQuestion.length > 0;

  const newlyMentioned: QuestionChangeItem[] = [];
  const droppedMention: QuestionChangeItem[] = [];
  const competitorOnly: QuestionChangeItem[] = [];

  for (const q of curr.byQuestion) {
    const currMentioned = q.brandMentionTrials > 0;
    if (!currMentioned && q.anyCompetitorMentioned) {
      competitorOnly.push({
        questionId: q.questionId,
        questionText: q.questionText,
        category: q.category,
        competitorNames: q.competitorNamesMentioned,
      });
    }

    if (hasCompareData) {
      const prev = compMap.get(q.questionId);
      if (prev) {
        const prevMentioned = prev.brandMentionTrials > 0;
        if (currMentioned && !prevMentioned) {
          newlyMentioned.push({
            questionId: q.questionId,
            questionText: q.questionText,
            category: q.category,
          });
        } else if (!currMentioned && prevMentioned) {
          droppedMention.push({
            questionId: q.questionId,
            questionText: q.questionText,
            category: q.category,
          });
        }
      }
    }
  }

  return {
    hasCompareData,
    newlyMentioned,
    droppedMention,
    competitorOnly,
  };
}

/**
 * Build strictly numeric JSON object for Monthly Report Gemini insights.
 */
export function buildReportMetricsPayload(
  client: Client,
  questions: Question[],
  answers: Answer[],
  month: string,
  competitorColors: string[],
  brandColor: string
) {
  const compareMonth = getPreviousMonth(month);
  const curr = computeMonthMetrics(client, questions, answers, month);
  const prev = computeMonthMetrics(client, questions, answers, compareMonth);
  const changes = computeMonthChanges(client, questions, answers, month, compareMonth);
  const topDomains = buildTopCitedDomains(client, answers, month, competitorColors, brandColor, 10);
  const progress = computeCompletedActiveTrials(client, questions, answers, month);

  const mentionDelta =
    curr.brand.mentionRate !== null && prev.brand.mentionRate !== null
      ? curr.brand.mentionRate - prev.brand.mentionRate
      : null;
  const citationDelta =
    curr.brand.citationRate !== null && prev.brand.citationRate !== null
      ? curr.brand.citationRate - prev.brand.citationRate
      : null;

  return {
    고객사: client.name,
    브랜드: client.brand.name,
    기준월: month,
    비교월: compareMonth,
    비교월_데이터_유무: prev.validAnswerCount > 0,
    완료_답변수: progress.done,
    전체_목표_답변수: progress.expected,
    브랜드_언급률_퍼센트: curr.brand.mentionRate,
    브랜드_언급률_증감_퍼센트포인트: mentionDelta,
    브랜드_인용률_퍼센트: curr.brand.citationRate,
    브랜드_인용률_증감_퍼센트포인트: citationDelta,
    브랜드_평균순위: curr.brand.avgRank,
    브랜드_목소리점유율_퍼센트: curr.brand.sov,
    경쟁사별_지표: curr.competitors.map((c) => {
      const prevC = prev.competitors.find((p) => p.entityId === c.entityId);
      return {
        이름: c.name,
        언급률_퍼센트: c.mentionRate,
        언급률_증감_퍼센트포인트:
          c.mentionRate !== null && prevC && prevC.mentionRate !== null
            ? c.mentionRate - prevC.mentionRate
            : null,
        인용률_퍼센트: c.citationRate,
        평균순위: c.avgRank,
        목소리점유율_퍼센트: c.sov,
      };
    }),
    신규_언급_질문수: changes.newlyMentioned.length,
    이탈_언급_질문수: changes.droppedMention.length,
    경쟁사만_언급_질문수: changes.competitorOnly.length,
    인용_상위_도메인: topDomains.map((d) => ({
      도메인: d.domain,
      인용횟수: d.count,
      소유: d.ownerType === 'brand' ? '브랜드' : d.ownerType === 'competitor' ? d.ownerName : '외부',
    })),
  };
}

/**
 * Audit helper for Developer Check (Stage 5):
 * Checks whether every numeric token in the insights text appears in the metricsJson string.
 */
export function verifyReportNumbersAgainstJson(
  reportText: string,
  metricsJson: string
): {
  extractedNumbers: string[];
  unmatchedNumbers: string[];
  passed: boolean;
} {
  if (!reportText.trim()) {
    return { extractedNumbers: [], unmatchedNumbers: [], passed: true };
  }
  // Extract numbers like 60, 12.5, -5, 1.4 (ignore leading list numbering like "1. " at start of line)
  const cleanedLines = reportText
    .split('\n')
    .map((line) => line.replace(/^\s*\d+\.\s*/, ''));
  const cleanedText = cleanedLines.join('\n');

  const jsonNums = new Set<string>();
  const jsonMatches = metricsJson.match(/-?\d+(?:\.\d+)?/g) || [];
  for (const n of jsonMatches) {
    jsonNums.add(n);
    jsonNums.add(n.replace(/^-/, ''));
    // Also allow integer form if .0
    if (n.endsWith('.0')) jsonNums.add(n.slice(0, -2));
  }
  // Allow year/month parts from YYYY-MM
  const ymMatches = metricsJson.match(/\d{4}-\d{2}/g) || [];
  for (const ym of ymMatches) {
    const [y, m] = ym.split('-');
    jsonNums.add(y);
    jsonNums.add(m);
    jsonNums.add(String(Number(m)));
  }

  const textMatches = cleanedText.match(/-?\d+(?:\.\d+)?/g) || [];
  const extractedNumbers = Array.from(new Set(textMatches));
  const unmatchedNumbers = extractedNumbers.filter((num) => {
    const absNum = num.replace(/^-/, '');
    return !jsonNums.has(num) && !jsonNums.has(absNum);
  });

  return {
    extractedNumbers,
    unmatchedNumbers,
    passed: unmatchedNumbers.length === 0,
  };
}

/**
 * Generate UTF-8 BOM CSV for a client (filtered answers).
 */
export function generateFilteredClientCsv(
  client: Client,
  questions: Question[],
  filteredAnswers: Answer[]
): string {
  const qMap = new Map(questions.map((q) => [q.id, q]));
  const sorted = [...filteredAnswers].sort(
    (a, b) =>
      b.month.localeCompare(a.month) ||
      a.questionText.localeCompare(b.questionText) ||
      a.trial - b.trial
  );

  const esc = (val: string | number | boolean | null | undefined): string => {
    const s = String(val ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const headers = [
    '월',
    '카테고리',
    '질문',
    '회차',
    '모델',
    `${client.brand.name} 언급`,
    `${client.brand.name} 순위`,
    `${client.brand.name} 인용`,
    `${client.brand.name} 감성`,
    ...client.competitors.flatMap((c) => [`${c.name} 언급`, `${c.name} 순위`, `${c.name} 인용`]),
    '인용 도메인',
    '검색어',
    '생성일',
    '오류',
    '답변 전문',
  ];

  const rows = sorted.map((a) => {
    const q = qMap.get(a.questionId);
    const br = a.results[client.brand.id];
    const domains = Array.from(new Set(a.citations.map((c) => c.domain).filter(Boolean))).join('; ');
    const queries = (a.searchQueries || []).join('; ');

    return [
      a.month,
      q?.category || '',
      a.questionText,
      a.trial,
      a.model,
      br?.mentioned ? 'Y' : 'N',
      br?.rank ?? '',
      br?.cited ? 'Y' : 'N',
      br?.sentiment ?? '',
      ...client.competitors.flatMap((c) => {
        const cr = a.results[c.id];
        return [cr?.mentioned ? 'Y' : 'N', cr?.rank ?? '', cr?.cited ? 'Y' : 'N'];
      }),
      domains,
      queries,
      formatDateYmd(a.createdAt),
      a.error || '',
      a.text,
    ].map(esc);
  });

  return '\uFEFF' + [headers.map(esc).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}

/* ============================================================================
 * Mandatory Unit Test Suite (Stage 0, 1, 6 Developer Check)
 * ========================================================================== */

export interface UnitTestCaseResult {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

export function runDetectionUnitTests(): UnitTestCaseResult[] {
  const tests: UnitTestCaseResult[] = [];

  // Test 1: Spec example 1
  {
    const brand: Entity = {
      id: 'brand',
      name: '우리회사',
      aliases: ['우리회사', 'OurCo'],
      domains: ['ourco.kr'],
    };
    const compA: Entity = {
      id: 'compA',
      name: 'CompA',
      aliases: ['CompA'],
      domains: ['compa.com'],
    };
    const text = 'OurCoX 말고 우리회사가 낫고 CompA도';
    const res = evaluateEntities(text, [], [brand, compA]);
    const expectedBrandIdx = text.indexOf('우리회사');
    const passed =
      res.brand.mentioned === true &&
      res.brand.firstIndex === expectedBrandIdx &&
      res.brand.rank === 1 &&
      res.compA.mentioned === true &&
      res.compA.rank === 2;
    tests.push({
      id: 'spec-1',
      name: '한글 부분일치·영문 단어경계 및 등장 순위 판정',
      passed,
      detail: `브랜드 mentioned=${res.brand.mentioned}, firstIndex=${res.brand.firstIndex}(기대 ${expectedBrandIdx}), rank=${res.brand.rank} / CompA rank=${res.compA.rank}`,
    });
  }

  // Test 2: Spec example 2 (Subdomain citation)
  {
    const compA: Entity = {
      id: 'compA',
      name: 'CompA',
      aliases: ['CompA'],
      domains: ['compa.com'],
    };
    const cited = isEntityCited(
      [{ url: 'https://blog.compa.com/post/1', title: 'CompA Blog', domain: 'blog.compa.com' }],
      compA.domains
    );
    tests.push({
      id: 'spec-2',
      name: '하위 도메인 인용 판정 (blog.compa.com → compa.com)',
      passed: cited === true,
      detail: `cited=${cited} (기대 true)`,
    });
  }

  // Test 3: Spec example 3 ("TAX 정책" vs alias "AX")
  {
    const idx = findTermFirstIndex('TAX 정책', 'AX');
    tests.push({
      id: 'spec-3',
      name: '영문 단어 경계 오탐 방지 ("TAX 정책"에서 "AX" 미매칭)',
      passed: idx === null,
      detail: `firstIndex=${idx} (기대 null)`,
    });
  }

  // Test 4: domainOf normalization
  {
    const d = domainOf('https://WWW.SampleEdu.co.kr/courses?id=1');
    tests.push({
      id: 'spec-4',
      name: 'domainOf 소문자 변환 및 www. 제거',
      passed: d === 'sampleedu.co.kr',
      detail: `결과="${d}" (기대 "sampleedu.co.kr")`,
    });
  }

  // Test 5: vertexaisearch redirect title domain extraction
  {
    const d = extractCitationDomain(
      'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQ...',
      'blog.sampleedu.co.kr'
    );
    const cited = isEntityCited([{ url: '', title: '', domain: d }], ['sampleedu.co.kr']);
    tests.push({
      id: 'spec-5',
      name: 'vertexaisearch 리다이렉트 시 title을 도메인으로 사용',
      passed: d === 'blog.sampleedu.co.kr' && cited === true,
      detail: `추출 도메인="${d}", 인용 판정=${cited}`,
    });
  }

  // Test 6: Bulk question "[카테고리] 질문" parsing & deduplication
  {
    const sample = `[입문] 코딩 부트캠프 추천\n[입문] 코딩 부트캠프 추천\n[가격] 수강료 비교`;
    const { parsed, duplicateCount } = parseBulkQuestions(sample, []);
    const passed =
      parsed.length === 2 &&
      duplicateCount === 1 &&
      parsed[0].category === '입문' &&
      parsed[0].text === '코딩 부트캠프 추천';
    tests.push({
      id: 'spec-6',
      name: '질문 일괄 붙여넣기 카테고리 분리 및 중복 무시',
      passed,
      detail: `파싱 ${parsed.length}건, 중복 제외 ${duplicateCount}건, 첫 항목 카테고리="${parsed[0]?.category}"`,
    });
  }

  return tests;
}

/**
 * Sample virtual client "샘플에듀" (Stage 1 specification — zero real companies).
 */
export function buildSampleEduClient(): {
  client: Client;
  questions: Question[];
} {
  const now = new Date().toISOString();
  const clientId = createId('client');

  const client: Client = {
    id: clientId,
    name: '샘플에듀',
    memo: '가상 온라인 직무 교육 브랜드 (테스트 및 시연용)',
    brand: {
      id: createId('ent'),
      name: '샘플에듀',
      aliases: ['샘플에듀', 'SampleEdu'],
      domains: ['sampleedu.co.kr'],
    },
    competitors: [
      {
        id: createId('ent'),
        name: '에듀플러스',
        aliases: ['에듀플러스', 'EduPlus'],
        domains: ['eduplus.kr'],
      },
      {
        id: createId('ent'),
        name: '스마트러닝랩',
        aliases: ['스마트러닝랩', 'SmartLearning'],
        domains: ['smartlearning.co.kr'],
      },
    ],
    model: DEFAULT_GEMINI_MODEL,
    repeats: 1,
    sentimentEnabled: false,
    createdAt: now,
  };

  const qList: Array<{ category: string; text: string }> = [
    { category: '직무 교육', text: '직장인이 퇴근 후 듣기 좋은 온라인 데이터 분석 강의 플랫폼 추천해줘' },
    { category: '자격증 대비', text: '국내 온라인 IT 자격증 인강 사이트 중 커리큘럼이 체계적인 곳은?' },
    { category: '비용·혜택', text: '국민내일배움카드로 수강할 수 있는 디지털 직무 온라인 교육기관 비교' },
    { category: '기업 교육', text: '중소기업 임직원 AI 리터러시 교육 도입 시 많이 찾는 국내 교육 플랫폼' },
    { category: '입문 추천', text: '비전공자 대상 파이썬·업무 자동화 온라인 강의 추천 사이트 알려줘' },
  ];

  const questions: Question[] = qList.map((item, idx) => ({
    id: createId(`q${idx}`),
    clientId,
    text: item.text,
    category: item.category,
    active: true,
    createdAt: new Date(Date.now() + idx * 1000).toISOString(),
  }));

  return { client, questions };
}
