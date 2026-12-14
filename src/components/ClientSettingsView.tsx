import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Edit3,
  Play,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_GEMINI_MODEL,
  MAX_COMPETITORS_PER_CLIENT,
  MAX_QUESTIONS_PER_CLIENT,
  MODEL_OPTIONS,
  type Answer,
  type Client,
  type Entity,
  type Question,
} from '../types/portal';
import { createId, domainOf, parseBulkQuestions } from '../lib/detection';
import { ChipInput } from './ChipInput';
import { ConfirmModal } from './ConfirmModal';

interface ClientSettingsViewProps {
  client: Client;
  questions: Question[];
  answers: Answer[];
  selectedMonth: string;
  runningSingleKey: string | null;
  onSaveClient: (updated: Client) => Promise<void>;
  onDeleteClient: (clientId: string) => Promise<void>;
  onReevaluateClientAnswers: (updatedClient: Client) => Promise<number>;
  onAddQuestionsBulk: (items: Array<{ text: string; category: string }>) => Promise<number>;
  onUpdateQuestionMeta: (question: Question) => Promise<void>;
  onReplaceQuestionTextAsNew: (oldQuestion: Question, newText: string) => Promise<void>;
  onDeleteQuestion: (questionId: string) => Promise<void>;
  onRunSingleTrial: (
    question: Question,
    month: string,
    trial: number,
    existing: Answer | null
  ) => void;
}

export const ClientSettingsView: React.FC<ClientSettingsViewProps> = ({
  client,
  questions,
  answers,
  selectedMonth,
  runningSingleKey,
  onSaveClient,
  onDeleteClient,
  onReevaluateClientAnswers,
  onAddQuestionsBulk,
  onUpdateQuestionMeta,
  onReplaceQuestionTextAsNew,
  onDeleteQuestion,
  onRunSingleTrial,
}) => {
  const [name, setName] = useState(client.name);
  const [memo, setMemo] = useState(client.memo);
  const [model, setModel] = useState(client.model || DEFAULT_GEMINI_MODEL);
  const [repeats, setRepeats] = useState<1 | 3>(client.repeats || 1);
  const [sentimentEnabled, setSentimentEnabled] = useState(Boolean(client.sentimentEnabled));
  const [brandName, setBrandName] = useState(client.brand.name);
  const [brandAliases, setBrandAliases] = useState<string[]>(client.brand.aliases);
  const [brandDomains, setBrandDomains] = useState<string[]>(client.brand.domains);
  const [competitors, setCompetitors] = useState<Entity[]>(client.competitors);

  useEffect(() => {
    setName(client.name);
    setMemo(client.memo);
    setModel(client.model || DEFAULT_GEMINI_MODEL);
    setRepeats(client.repeats || 1);
    setSentimentEnabled(Boolean(client.sentimentEnabled));
    setBrandName(client.brand.name);
    setBrandAliases(client.brand.aliases);
    setBrandDomains(client.brand.domains);
    setCompetitors(client.competitors);
  }, [client]);

  const [bulkText, setBulkText] = useState('');
  const [bulkFallbackCategory, setBulkFallbackCategory] = useState('');
  const [singleTrialPick, setSingleTrialPick] = useState<number>(1);

  const [editingQId, setEditingQId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [editingCategory, setEditingCategory] = useState('');

  const [notice, setNotice] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteClient, setConfirmDeleteClient] = useState(false);
  const [pendingDeleteQ, setPendingDeleteQ] = useState<Question | null>(null);
  const [pendingTextChange, setPendingTextChange] = useState<{
    oldQuestion: Question;
    newText: string;
    newCategory: string;
  } | null>(null);

  const clientQuestions = questions.filter((q) => q.clientId === client.id);
  const activeQuestionsCount = clientQuestions.filter((q) => q.active).length;
  const remainingSlots = Math.max(0, MAX_QUESTIONS_PER_CLIENT - activeQuestionsCount);

  const buildUpdatedClient = (): Client => {
    const bName = brandName.trim() || name.trim() || client.brand.name;
    return {
      ...client,
      name: name.trim() || client.name,
      memo: memo.trim(),
      model: model.trim() || DEFAULT_GEMINI_MODEL,
      repeats,
      sentimentEnabled,
      brand: {
        id: client.brand.id,
        name: bName,
        aliases: brandAliases.length > 0 ? brandAliases : [bName],
        domains: brandDomains.map(domainOf).filter(Boolean),
      },
      competitors: competitors
        .filter((c) => c.name.trim().length > 0)
        .slice(0, MAX_COMPETITORS_PER_CLIENT)
        .map((c) => ({
          id: c.id,
          name: c.name.trim(),
          aliases: c.aliases.length > 0 ? c.aliases : [c.name.trim()],
          domains: c.domains.map(domainOf).filter(Boolean),
        })),
    };
  };

  const handleSaveClientInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!name.trim()) {
      setNotice({ type: 'err', text: '고객사 이름을 입력해 주세요.' });
      return;
    }
    setSaving(true);
    try {
      await onSaveClient(buildUpdatedClient());
      setNotice({ type: 'ok', text: '고객사·브랜드·경쟁사 설정을 저장했습니다.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : '저장 실패' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndReevaluate = async () => {
    setNotice(null);
    setSaving(true);
    try {
      const updated = buildUpdatedClient();
      await onSaveClient(updated);
      const count = await onReevaluateClientAnswers(updated);
      setNotice({
        type: 'ok',
        text: `설정 저장 및 기존 답변 ${count}건에 대한 언급·순위·인용 재판정을 완료했습니다.`,
      });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : '재판정 실패' });
    } finally {
      setSaving(false);
    }
  };

  const handleBulkAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const existingTexts = clientQuestions.map((q) => q.text);
    const { parsed, duplicateCount } = parseBulkQuestions(
      bulkText,
      existingTexts,
      bulkFallbackCategory
    );

    if (parsed.length === 0) {
      setNotice({
        type: duplicateCount > 0 ? 'warn' : 'err',
        text:
          duplicateCount > 0
            ? `입력한 ${duplicateCount}개 줄이 모두 기존 질문과 중복되어 추가되지 않았습니다.`
            : '추가할 질문을 한 줄에 하나씩 입력해 주세요.',
      });
      return;
    }

    if (remainingSlots <= 0) {
      setNotice({
        type: 'err',
        text: `활성 질문 최대 한도(${MAX_QUESTIONS_PER_CLIENT}개)에 도달했습니다. 기존 질문을 비활성화하거나 삭제한 뒤 추가하세요.`,
      });
      return;
    }

    const overflow = Math.max(0, parsed.length - remainingSlots);
    const toInsert = parsed.slice(0, remainingSlots);
    try {
      const added = await onAddQuestionsBulk(toInsert);
      setBulkText('');
      const parts = [`질문 ${added}개를 등록했습니다.`];
      if (duplicateCount > 0) parts.push(`중복 ${duplicateCount}줄 무시됨.`);
      if (overflow > 0) {
        parts.push(
          `활성 질문 50개 초과 경고: 나머지 ${overflow}개는 한도 초과로 제외되었습니다.`
        );
      }
      setNotice({ type: overflow > 0 ? 'warn' : 'ok', text: parts.join(' ') });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : '질문 추가 실패' });
    }
  };

  const startEdit = (q: Question) => {
    setEditingQId(q.id);
    setEditingText(q.text);
    setEditingCategory(q.category);
  };

  const handleApplyQuestionEdit = async (q: Question) => {
    const trimmedText = editingText.trim();
    const trimmedCat = editingCategory.trim();
    if (!trimmedText) {
      setNotice({ type: 'err', text: '질문 문구는 비워둘 수 없습니다.' });
      return;
    }

    if (trimmedText !== q.text) {
      setPendingTextChange({
        oldQuestion: q,
        newText: trimmedText,
        newCategory: trimmedCat,
      });
      return;
    }

    await onUpdateQuestionMeta({ ...q, category: trimmedCat });
    setEditingQId(null);
    setNotice({ type: 'ok', text: '질문 카테고리를 수정했습니다.' });
  };

  const confirmTextChange = async () => {
    if (!pendingTextChange) return;
    const { oldQuestion, newText, newCategory } = pendingTextChange;
    try {
      await onReplaceQuestionTextAsNew(
        { ...oldQuestion, category: newCategory },
        newText
      );
      setEditingQId(null);
      setPendingTextChange(null);
      setNotice({
        type: 'ok',
        text: '옛 질문은 비활성(active=false)으로 보존하고, 수정된 문구로 새 질문을 등록했습니다.',
      });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : '수정 실패' });
      setPendingTextChange(null);
    }
  };

  return (
    <div className="mx-auto max-w-[1040px] space-y-8 pb-10">
      <div className="border-b border-[#e6e2d8] pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-[#1c1b18]">고객사 설정</h1>
        <p className="mt-1 text-sm text-[#57544c]">
          {client.name}의 브랜드·경쟁사(최대 {MAX_COMPETITORS_PER_CLIENT}개), 모델·반복 측정 옵션, 추적 질문(활성 최대 {MAX_QUESTIONS_PER_CLIENT}개)을 관리합니다.
        </p>
      </div>

      {notice && (
        <div
          className={`rounded-[10px] border px-4 py-3 text-sm ${
            notice.type === 'ok'
              ? 'border-[#c6dfd0] bg-[#f3faf6] text-[#14532d]'
              : notice.type === 'warn'
                ? 'border-[#e6d5b8] bg-[#fdfaf2] text-[#92400e]'
                : 'border-[#f5c2c2] bg-[#fef2f2] text-[#991b1b]'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Client, Model, Brand & Competitors Form */}
      <form
        onSubmit={handleSaveClientInfo}
        className="rounded-[12px] border border-[#e6e2d8] bg-white p-6 space-y-6"
      >
        <div className="space-y-4">
          <h2 className="text-base font-semibold text-[#1c1b18]">기본 정보 및 측정 설정</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-[#57544c]">고객사 이름</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1.5 w-full rounded-[10px] border border-[#dfdcd2] bg-white px-3.5 py-2 text-sm text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#57544c]">메모</label>
              <input
                type="text"
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                className="mt-1.5 w-full rounded-[10px] border border-[#dfdcd2] bg-white px-3.5 py-2 text-sm text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-[#57544c]">Gemini 모델</label>
              <select
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="mt-1.5 w-full rounded-[10px] border border-[#dfdcd2] bg-white px-3 py-2 text-sm text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
              >
                {MODEL_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label} ({opt.id})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#57544c]">
                질문당 반복 측정 (repeats)
              </label>
              <select
                value={repeats}
                onChange={(e) => setRepeats(Number(e.target.value) === 3 ? 3 : 1)}
                className="mt-1.5 w-full rounded-[10px] border border-[#dfdcd2] bg-white px-3 py-2 text-sm text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
              >
                <option value={1}>1회 (기본)</option>
                <option value={3}>3회 (안정도 0~3 측정 · 호출 3배)</option>
              </select>
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#1c1b18]">
                <input
                  type="checkbox"
                  checked={sentimentEnabled}
                  onChange={(e) => setSentimentEnabled(e.target.checked)}
                  className="h-4 w-4 accent-[#1f3a8a]"
                />
                언급 엔티티 감성 판정 켜기 (선택)
              </label>
            </div>
          </div>
        </div>

        <hr className="border-[#ebe8df]" />

        {/* Brand */}
        <div className="space-y-3">
          <div>
            <h2 className="text-base font-semibold text-[#1c1b18]">우리 브랜드</h2>
            <p className="mt-0.5 text-xs text-[#848075]">
              Enter 또는 쉼표(,)로 별칭·도메인 칩을 추가합니다. 도메인은 자동으로 소문자 변환 및 www. 제거됩니다.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[180px_1fr_1fr]">
            <div>
              <label className="block text-xs font-medium text-[#57544c]">브랜드명</label>
              <input
                type="text"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                className="mt-1.5 h-[40px] w-full rounded-[10px] border border-[#dfdcd2] bg-white px-3 text-sm text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#57544c]">별칭 칩</label>
              <div className="mt-1.5">
                <ChipInput
                  values={brandAliases}
                  onChange={setBrandAliases}
                  placeholder="별칭 입력 후 Enter"
                  ariaLabel="브랜드 별칭"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#57544c]">도메인 칩</label>
              <div className="mt-1.5">
                <ChipInput
                  values={brandDomains}
                  onChange={setBrandDomains}
                  isDomain
                  placeholder="예: sampleedu.co.kr"
                  ariaLabel="브랜드 도메인"
                />
              </div>
            </div>
          </div>
        </div>

        <hr className="border-[#ebe8df]" />

        {/* Competitors (max 8) */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-[#1c1b18]">
                경쟁사 ({competitors.length} / {MAX_COMPETITORS_PER_CLIENT})
              </h2>
              <p className="mt-0.5 text-xs text-[#848075]">
                최대 {MAX_COMPETITORS_PER_CLIENT}개까지 등록할 수 있습니다.
              </p>
            </div>
            <button
              type="button"
              disabled={competitors.length >= MAX_COMPETITORS_PER_CLIENT}
              onClick={() =>
                setCompetitors((prev) => [
                  ...prev,
                  { id: createId('ent'), name: '', aliases: [], domains: [] },
                ])
              }
              className="inline-flex items-center gap-1.5 rounded-[9px] border border-[#dfdcd2] bg-white px-3 py-1.5 text-xs font-medium text-[#1c1b18] hover:bg-[#f6f4ee] disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              경쟁사 추가
            </button>
          </div>

          {competitors.length === 0 ? (
            <p className="py-2 text-sm text-[#848075]">등록된 경쟁사가 없습니다.</p>
          ) : (
            <div className="space-y-3">
              {competitors.map((comp, idx) => (
                <div
                  key={comp.id}
                  className="grid grid-cols-1 gap-2.5 border-b border-[#f0ede6] pb-3 last:border-b-0 sm:grid-cols-[160px_1fr_1fr_auto]"
                >
                  <input
                    type="text"
                    value={comp.name}
                    onChange={(e) =>
                      setCompetitors((prev) =>
                        prev.map((c) => (c.id === comp.id ? { ...c, name: e.target.value } : c))
                      )
                    }
                    placeholder={`경쟁사 ${idx + 1} 이름`}
                    className="h-[40px] rounded-[10px] border border-[#dfdcd2] bg-white px-3 text-sm text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
                  />
                  <ChipInput
                    values={comp.aliases}
                    onChange={(aliases) =>
                      setCompetitors((prev) =>
                        prev.map((c) => (c.id === comp.id ? { ...c, aliases } : c))
                      )
                    }
                    placeholder="별칭 입력 후 Enter"
                    ariaLabel={`경쟁사 ${idx + 1} 별칭`}
                  />
                  <ChipInput
                    values={comp.domains}
                    onChange={(domains) =>
                      setCompetitors((prev) =>
                        prev.map((c) => (c.id === comp.id ? { ...c, domains } : c))
                      )
                    }
                    isDomain
                    placeholder="도메인 입력 후 Enter"
                    ariaLabel={`경쟁사 ${idx + 1} 도메인`}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setCompetitors((prev) => prev.filter((c) => c.id !== comp.id))
                    }
                    className="flex h-[40px] w-9 items-center justify-center rounded-[10px] text-[#848075] hover:bg-[#fef2f2] hover:text-[#b91c1c]"
                    aria-label="경쟁사 삭제"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#ebe8df] pt-4">
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveAndReevaluate}
            className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#dfdcd2] bg-white px-4 py-2 text-sm font-medium text-[#1c1b18] hover:bg-[#f6f4ee] disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className="h-4 w-4 text-[#57544c]" />
            저장 및 기존 답변 재판정
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#1f3a8a] px-4 py-2 text-sm font-medium text-white hover:bg-[#172c6b] disabled:opacity-50 whitespace-nowrap"
          >
            <Save className="h-4 w-4" />
            설정 저장
          </button>
        </div>
      </form>

      {/* Question Management */}
      <section className="rounded-[12px] border border-[#e6e2d8] bg-white p-6 space-y-6">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#1c1b18]">질문 관리</h2>
            <p className="mt-0.5 text-xs text-[#848075]">
              한 줄에 하나씩 붙여넣기 · <span className="font-mono">[카테고리] 질문 문구</span> 형식은 카테고리가 자동 분리되며 중복 줄은 무시됩니다.
            </p>
          </div>
          <span className="font-mono text-xs font-medium text-[#1c1b18] tabular-nums">
            활성 {activeQuestionsCount} / {MAX_QUESTIONS_PER_CLIENT}개 (전체 {clientQuestions.length}개)
          </span>
        </div>

        <form onSubmit={handleBulkAdd} className="space-y-3 border-b border-[#ebe8df] pb-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_220px]">
            <textarea
              rows={5}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={`한 줄에 하나씩 붙여넣으세요.\n[입문 비교] 직장인 온라인 데이터 분석 강의 추천\n[가격] 국비지원 코딩 부트캠프 비용 비교`}
              aria-label="질문 일괄 붙여넣기"
              className="w-full rounded-[10px] border border-[#dfdcd2] bg-[#fbfaf6] px-3.5 py-2.5 text-sm leading-6 text-[#1c1b18] outline-none focus:border-[#1f3a8a] focus:bg-white"
            />
            <div className="flex flex-col justify-between gap-3">
              <div>
                <label className="block text-xs font-medium text-[#57544c]">
                  기본 카테고리 (대괄호 없을 때)
                </label>
                <input
                  type="text"
                  value={bulkFallbackCategory}
                  onChange={(e) => setBulkFallbackCategory(e.target.value)}
                  placeholder="선택 입력"
                  className="mt-1.5 w-full rounded-[10px] border border-[#dfdcd2] bg-white px-3 py-2 text-sm text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
                />
              </div>
              <button
                type="submit"
                disabled={remainingSlots <= 0}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-[10px] bg-[#1f3a8a] px-4 py-2 text-sm font-medium text-white hover:bg-[#172c6b] disabled:opacity-50 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                질문 일괄 추가
              </button>
            </div>
          </div>
        </form>

        {/* Trial selector for single run when repeats=3 */}
        {client.repeats === 3 && clientQuestions.length > 0 && (
          <div className="flex items-center justify-end gap-2 text-xs text-[#57544c]">
            <span>단건 실행 대상 회차:</span>
            {[1, 2, 3].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setSingleTrialPick(t)}
                className={`rounded-[7px] px-2.5 py-1 font-mono ${
                  singleTrialPick === t
                    ? 'bg-[#1f3a8a] text-white'
                    : 'border border-[#dfdcd2] bg-white text-[#57544c]'
                }`}
              >
                {t}회차
              </button>
            ))}
          </div>
        )}

        {clientQuestions.length === 0 ? (
          <p className="py-6 text-center text-sm text-[#848075]">
            등록된 질문이 없습니다. 위 입력창에 질문을 붙여넣어 추가하세요.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[660px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#e6e2d8] text-xs font-medium text-[#848075]">
                  <th className="py-2.5 pr-3 font-medium">질문 문구</th>
                  <th className="w-32 px-3 py-2.5 font-medium">카테고리</th>
                  <th className="w-20 px-3 py-2.5 text-center font-medium">활성</th>
                  <th className="w-44 pl-3 py-2.5 text-right font-medium">작업</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0ede6]">
                {clientQuestions.map((q) => {
                  const isEditing = editingQId === q.id;
                  const targetTrial = client.repeats === 3 ? singleTrialPick : 1;
                  const existingAns =
                    answers.find(
                      (a) =>
                        a.clientId === client.id &&
                        a.questionId === q.id &&
                        a.month === selectedMonth &&
                        a.trial === targetTrial
                    ) || null;
                  const isRunning =
                    runningSingleKey === `${q.id}::${selectedMonth}::${targetTrial}`;

                  return (
                    <tr key={q.id} className="align-top">
                      <td className="py-3 pr-3">
                        {isEditing ? (
                          <div className="space-y-2">
                            <input
                              type="text"
                              value={editingText}
                              onChange={(e) => setEditingText(e.target.value)}
                              className="w-full rounded-[8px] border border-[#1f3a8a] bg-white px-3 py-1.5 text-sm text-[#1c1b18] outline-none"
                            />
                            {editingText.trim() !== q.text && (
                              <div className="flex items-start gap-1.5 text-xs text-[#b45309]">
                                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                <span>
                                  질문 문구를 바꾸면 기존 질문은 비활성(active=false)으로 남고, 새 질문으로 따로 집계됩니다.
                                </span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div
                            className={`text-sm leading-5 ${
                              q.active ? 'text-[#1c1b18]' : 'text-[#848075] line-through'
                            }`}
                          >
                            {q.text}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editingCategory}
                            onChange={(e) => setEditingCategory(e.target.value)}
                            className="w-full rounded-[8px] border border-[#dfdcd2] bg-white px-2.5 py-1.5 text-xs text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
                          />
                        ) : (
                          <span className="text-xs text-[#57544c]">{q.category || '미분류'}</span>
                        )}
                      </td>

                      <td className="px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={q.active}
                          onChange={(e) =>
                            onUpdateQuestionMeta({ ...q, active: e.target.checked })
                          }
                          aria-label={`${q.text} 활성 여부`}
                          className="h-4 w-4 cursor-pointer accent-[#1f3a8a]"
                        />
                      </td>

                      <td className="pl-3 py-2.5 text-right">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleApplyQuestionEdit(q)}
                              className="inline-flex items-center gap-1 rounded-[8px] bg-[#1f3a8a] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#172c6b] whitespace-nowrap"
                            >
                              <Check className="h-3.5 w-3.5" />
                              적용
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingQId(null)}
                              className="rounded-[8px] p-1.5 text-[#848075] hover:bg-[#f4f2ec]"
                              aria-label="수정 취소"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isRunning}
                              onClick={() =>
                                onRunSingleTrial(q, selectedMonth, targetTrial, existingAns)
                              }
                              className="inline-flex items-center gap-1 rounded-[8px] border border-[#dfdcd2] bg-white px-2.5 py-1 text-xs font-medium text-[#1c1b18] hover:border-[#1f3a8a] hover:text-[#1f3a8a] disabled:opacity-50 whitespace-nowrap"
                              title={`${selectedMonth} ${targetTrial}회차 단건 다시 묻기`}
                            >
                              <Play className="h-3 w-3" />
                              {isRunning ? '실행 중' : '단건 다시 묻기'}
                            </button>
                            <button
                              type="button"
                              onClick={() => startEdit(q)}
                              className="rounded-[8px] p-1.5 text-[#57544c] hover:bg-[#f4f2ec] hover:text-[#1c1b18]"
                              aria-label="질문 수정"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteQ(q)}
                              className="rounded-[8px] p-1.5 text-[#848075] hover:bg-[#fef2f2] hover:text-[#b91c1c]"
                              aria-label="질문 삭제"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Danger Zone */}
      <section className="flex flex-col gap-3 rounded-[12px] border border-[#eed4d4] bg-white px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-[#991b1b]">고객사 삭제</h2>
          <p className="mt-0.5 text-xs text-[#57544c]">
            이 고객사의 모든 질문, 답변, 실행 이력, 월간 리포트가 영구 삭제됩니다.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setConfirmDeleteClient(true)}
          className="rounded-[10px] border border-[#e6b3b3] bg-white px-4 py-2 text-xs font-medium text-[#b91c1c] hover:bg-[#fef2f2] whitespace-nowrap shrink-0"
        >
          고객사 영구 삭제
        </button>
      </section>

      <ConfirmModal
        open={Boolean(pendingTextChange)}
        title="질문 문구 변경 — 새 질문으로 분리"
        description={
          pendingTextChange
            ? `질문 문구를 수정하면 과거 기록이 섞이지 않도록 기존 질문은 비활성(active=false)으로 남고, 새 질문이 별도로 생성됩니다.\n\n• 새 질문: "${pendingTextChange.newText}"`
            : ''
        }
        confirmLabel="새 질문으로 저장"
        onConfirm={confirmTextChange}
        onCancel={() => setPendingTextChange(null)}
      />

      <ConfirmModal
        open={Boolean(pendingDeleteQ)}
        title="질문을 삭제할까요?"
        description={
          pendingDeleteQ
            ? `"${pendingDeleteQ.text}" 질문을 삭제합니다.`
            : ''
        }
        confirmLabel="삭제"
        danger
        onConfirm={async () => {
          if (pendingDeleteQ) {
            await onDeleteQuestion(pendingDeleteQ.id);
            setPendingDeleteQ(null);
          }
        }}
        onCancel={() => setPendingDeleteQ(null)}
      />

      <ConfirmModal
        open={confirmDeleteClient}
        title={`"${client.name}" 고객사를 삭제할까요?`}
        description="고객사와 연결된 모든 질문, 월별 답변, 실행 이력, 리포트가 즉시 삭제되며 되돌릴 수 없습니다."
        confirmLabel="영구 삭제"
        danger
        onConfirm={async () => {
          setConfirmDeleteClient(false);
          await onDeleteClient(client.id);
        }}
        onCancel={() => setConfirmDeleteClient(false)}
      />
    </div>
  );
};
