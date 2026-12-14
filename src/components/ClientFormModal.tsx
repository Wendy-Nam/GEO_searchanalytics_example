import React, { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import {
  DEFAULT_GEMINI_MODEL,
  MAX_COMPETITORS_PER_CLIENT,
  MODEL_OPTIONS,
  type Client,
  type Entity,
} from '../types/portal';
import { createId, domainOf } from '../lib/detection';
import { ChipInput } from './ChipInput';

interface ClientFormModalProps {
  open: boolean;
  defaultModel: string;
  onClose: () => void;
  onCreate: (client: Client) => Promise<void>;
}

export const ClientFormModal: React.FC<ClientFormModalProps> = ({
  open,
  defaultModel,
  onClose,
  onCreate,
}) => {
  const [name, setName] = useState('');
  const [memo, setMemo] = useState('');
  const [brandName, setBrandName] = useState('');
  const [brandAliases, setBrandAliases] = useState<string[]>([]);
  const [brandDomains, setBrandDomains] = useState<string[]>([]);
  const [competitors, setCompetitors] = useState<Entity[]>([
    { id: createId('ent'), name: '', aliases: [], domains: [] },
  ]);
  const [model, setModel] = useState(defaultModel || DEFAULT_GEMINI_MODEL);
  const [repeats, setRepeats] = useState<1 | 3>(1);
  const [sentimentEnabled, setSentimentEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const resetForm = () => {
    setName('');
    setMemo('');
    setBrandName('');
    setBrandAliases([]);
    setBrandDomains([]);
    setCompetitors([{ id: createId('ent'), name: '', aliases: [], domains: [] }]);
    setModel(defaultModel || DEFAULT_GEMINI_MODEL);
    setRepeats(1);
    setSentimentEnabled(false);
    setError(null);
  };

  const handleAddCompetitor = () => {
    if (competitors.length >= MAX_COMPETITORS_PER_CLIENT) return;
    setCompetitors((prev) => [
      ...prev,
      { id: createId('ent'), name: '', aliases: [], domains: [] },
    ]);
  };

  const handleUpdateCompetitor = (id: string, patch: Partial<Entity>) => {
    setCompetitors((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('고객사 이름을 입력해 주세요.');
      return;
    }

    const bName = brandName.trim() || trimmedName;
    const validCompetitors = competitors
      .filter((c) => c.name.trim().length > 0)
      .slice(0, MAX_COMPETITORS_PER_CLIENT)
      .map((c) => ({
        id: c.id,
        name: c.name.trim(),
        aliases: c.aliases.length > 0 ? c.aliases : [c.name.trim()],
        domains: c.domains.map(domainOf).filter(Boolean),
      }));

    const newClient: Client = {
      id: createId('client'),
      name: trimmedName,
      memo: memo.trim(),
      brand: {
        id: createId('ent'),
        name: bName,
        aliases: brandAliases.length > 0 ? brandAliases : [bName],
        domains: brandDomains.map(domainOf).filter(Boolean),
      },
      competitors: validCompetitors,
      model: model.trim() || DEFAULT_GEMINI_MODEL,
      repeats,
      sentimentEnabled,
      createdAt: new Date().toISOString(),
    };

    try {
      setSaving(true);
      await onCreate(newClient);
      resetForm();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '고객사 등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-client-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-[12px] border border-[#e6e2d8] bg-white">
        <div className="flex items-center justify-between border-b border-[#e6e2d8] px-6 py-4">
          <h2 id="create-client-title" className="text-base font-semibold text-[#1c1b18]">
            새 고객사 추가
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#848075] hover:bg-[#f4f2ec] hover:text-[#1c1b18]"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 space-y-6">
          {error && (
            <div className="rounded-[10px] border border-[#f5c2c2] bg-[#fef2f2] px-4 py-2.5 text-sm text-[#991b1b]">
              {error}
            </div>
          )}

          {/* Basics */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-[#1c1b18]">기본 정보 및 측정 옵션</h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[#57544c]">
                  고객사 이름 <span className="text-[#b91c1c]">*</span>
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="예: 샘플에듀"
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
                  placeholder="업종, 담당자, 리포트 주기 등"
                  className="mt-1.5 w-full rounded-[10px] border border-[#dfdcd2] bg-white px-3.5 py-2 text-sm text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-[#57544c]">사용 모델</label>
                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="mt-1.5 w-full rounded-[10px] border border-[#dfdcd2] bg-white px-3 py-2 text-sm text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
                >
                  {MODEL_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#57544c]">반복 측정 횟수</label>
                <select
                  value={repeats}
                  onChange={(e) => setRepeats(Number(e.target.value) === 3 ? 3 : 1)}
                  className="mt-1.5 w-full rounded-[10px] border border-[#dfdcd2] bg-white px-3 py-2 text-sm text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
                >
                  <option value={1}>1회 (기본)</option>
                  <option value={3}>3회 (안정도 측정 · 호출 3배)</option>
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
                  언급 감성 판정 켜기 (선택)
                </label>
              </div>
            </div>
          </div>

          <hr className="border-[#ebe8df]" />

          {/* Brand */}
          <div className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-[#1c1b18]">추적 대상 브랜드</h3>
              <p className="mt-0.5 text-xs text-[#848075]">
                별칭과 도메인은 입력 후 Enter 또는 쉼표(,)로 칩을 추가하세요. 도메인은 자동으로 소문자 변환 및 www. 제거됩니다.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-[#57544c]">대표 브랜드명</label>
                <input
                  type="text"
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder="비우면 고객사 이름 사용"
                  className="mt-1.5 w-full rounded-[10px] border border-[#dfdcd2] bg-white px-3 py-2 text-sm text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#57544c]">별칭 칩</label>
                <div className="mt-1.5">
                  <ChipInput
                    values={brandAliases}
                    onChange={setBrandAliases}
                    placeholder="예: SampleEdu"
                    ariaLabel="브랜드 별칭 입력"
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
                    ariaLabel="브랜드 도메인 입력"
                  />
                </div>
              </div>
            </div>
          </div>

          <hr className="border-[#ebe8df]" />

          {/* Competitors */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-[#1c1b18]">
                  경쟁사 ({competitors.length} / {MAX_COMPETITORS_PER_CLIENT})
                </h3>
                <p className="mt-0.5 text-xs text-[#848075]">최대 {MAX_COMPETITORS_PER_CLIENT}개까지 등록할 수 있습니다.</p>
              </div>
              <button
                type="button"
                disabled={competitors.length >= MAX_COMPETITORS_PER_CLIENT}
                onClick={handleAddCompetitor}
                className="inline-flex items-center gap-1.5 rounded-[9px] border border-[#dfdcd2] bg-white px-3 py-1.5 text-xs font-medium text-[#1c1b18] hover:bg-[#f6f4ee] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                경쟁사 추가
              </button>
            </div>

            <div className="space-y-3">
              {competitors.map((comp, idx) => (
                <div
                  key={comp.id}
                  className="grid grid-cols-1 gap-2.5 border-b border-[#f0ede6] pb-3 last:border-b-0 sm:grid-cols-[140px_1fr_1fr_auto]"
                >
                  <input
                    type="text"
                    value={comp.name}
                    onChange={(e) => handleUpdateCompetitor(comp.id, { name: e.target.value })}
                    placeholder={`경쟁사 ${idx + 1} 이름`}
                    className="h-[40px] rounded-[10px] border border-[#dfdcd2] bg-white px-3 text-sm text-[#1c1b18] outline-none focus:border-[#1f3a8a]"
                  />
                  <ChipInput
                    values={comp.aliases}
                    onChange={(aliases) => handleUpdateCompetitor(comp.id, { aliases })}
                    placeholder="별칭 입력 후 Enter"
                    ariaLabel={`경쟁사 ${idx + 1} 별칭`}
                  />
                  <ChipInput
                    values={comp.domains}
                    onChange={(domains) => handleUpdateCompetitor(comp.id, { domains })}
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
                    aria-label="경쟁사 제거"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-[#ebe8df] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-[10px] border border-[#e6e2d8] bg-white px-4 py-2 text-sm font-medium text-[#57544c] hover:bg-[#f6f4ee] whitespace-nowrap shrink-0"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-[10px] bg-[#1f3a8a] px-5 py-2 text-sm font-medium text-white hover:bg-[#172c6b] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {saving ? '저장 중...' : '고객사 등록'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
