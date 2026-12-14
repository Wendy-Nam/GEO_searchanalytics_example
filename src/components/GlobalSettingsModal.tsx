import React, { useRef, useState } from 'react';
import { Download, Plus, Trash2, Upload, X } from 'lucide-react';
import {
  DEFAULT_GEMINI_MODEL,
  MODEL_OPTIONS,
  type AppSettings,
} from '../types/portal';
import {
  clearAllDatabase,
  commitImportDatabase,
  exportFullDatabase,
  validateImportPayload,
  type ImportPreviewInfo,
} from '../lib/db';
import { formatDateYmd } from '../lib/detection';
import { ConfirmModal } from './ConfirmModal';

interface GlobalSettingsModalProps {
  open: boolean;
  settings: AppSettings;
  onClose: () => void;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onCreateSampleClient: () => Promise<void>;
  onReloadAll: () => Promise<void>;
}

export const GlobalSettingsModal: React.FC<GlobalSettingsModalProps> = ({
  open,
  settings,
  onClose,
  onSaveSettings,
  onCreateSampleClient,
  onReloadAll,
}) => {
  const [selectedModel, setSelectedModel] = useState(
    settings.defaultModel || DEFAULT_GEMINI_MODEL
  );
  const [importPreview, setImportPreview] = useState<ImportPreviewInfo | null>(null);
  const [importMode, setImportMode] = useState<'replace' | 'merge'>('replace');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleSaveModel = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      await onSaveSettings({ ...settings, defaultModel: selectedModel });
      setMessage({ type: 'ok', text: '기본 모델 설정을 저장했습니다.' });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '설정 저장 실패',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSample = async () => {
    setMessage(null);
    setBusy(true);
    try {
      await onCreateSampleClient();
      onClose();
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '샘플 고객사 생성 실패',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExportJson = async () => {
    setMessage(null);
    try {
      const payload = await exportFullDatabase();
      await onReloadAll();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `ai-exposure-portal-backup-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setMessage({
        type: 'ok',
        text: `전체 JSON 내보내기 완료 (고객사 ${payload.clients.length} · 질문 ${payload.questions.length} · 답변 ${payload.answers.length} · 실행 ${payload.runs.length}).`,
      });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'JSON 내보내기 실패',
      });
    }
  };

  const handleSelectImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMessage(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const preview = validateImportPayload(parsed);
      setImportPreview(preview);
    } catch (err) {
      setImportPreview(null);
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'JSON 파일을 읽지 못했습니다.',
      });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview) return;
    setBusy(true);
    setMessage(null);
    try {
      await commitImportDatabase(importPreview.rawPayload, importMode);
      await onReloadAll();
      setMessage({
        type: 'ok',
        text: `JSON 가져오기 완료 (${importMode === 'replace' ? '전체 덮어쓰기' : '병합'}): 고객사 ${importPreview.clients.length}개, 질문 ${importPreview.questionsCount}개, 답변 ${importPreview.answersCount}건.`,
      });
      setImportPreview(null);
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '가져오기에 실패했습니다.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleClearAll = async () => {
    setConfirmClearAll(false);
    setBusy(true);
    setMessage(null);
    try {
      await clearAllDatabase();
      await onReloadAll();
      setMessage({ type: 'ok', text: '브라우저의 모든 고객사·질문·답변·리포트 데이터를 삭제했습니다.' });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '전체 삭제에 실패했습니다.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="global-settings-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-[12px] border border-[#e6e2d8] bg-white">
        <div className="flex items-center justify-between border-b border-[#e6e2d8] px-6 py-4">
          <h2 id="global-settings-title" className="text-base font-semibold text-[#1c1b18]">
            설정 · 백업 및 샘플 데이터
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

        <div className="overflow-y-auto px-6 py-5 space-y-6">
          {message && (
            <div
              className={`rounded-[10px] border px-4 py-2.5 text-sm ${
                message.type === 'ok'
                  ? 'border-[#c6dfd0] bg-[#f3faf6] text-[#14532d]'
                  : 'border-[#f5c2c2] bg-[#fef2f2] text-[#991b1b]'
              }`}
            >
              {message.text}
            </div>
          )}

          {/* Sample Client Creation */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[#1c1b18]">샘플 고객사 만들기</h3>
              <p className="mt-0.5 text-xs text-[#57544c]">
                가상 회사 &lsquo;샘플에듀&rsquo;(sampleedu.co.kr), 경쟁사 2개, 질문 5개를 즉시 생성합니다.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleCreateSample}
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#1f3a8a] bg-white px-3.5 py-2 text-xs font-medium text-[#1f3a8a] hover:bg-[#f5f7fc] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              샘플 고객사 만들기
            </button>
          </div>

          <hr className="border-[#ebe8df]" />

          {/* Default Model */}
          <form onSubmit={handleSaveModel} className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-[#1c1b18]">새 고객사 기본 Gemini 모델</h3>
              <p className="mt-0.5 text-xs text-[#848075]">
                고객사별 모델은 각 고객사의 설정 화면에서도 개별 변경할 수 있습니다.
              </p>
            </div>
            <div className="space-y-2">
              {MODEL_OPTIONS.map((opt) => (
                <label
                  key={opt.id}
                  className={`flex cursor-pointer items-start gap-3 rounded-[10px] border px-4 py-2.5 ${
                    selectedModel === opt.id
                      ? 'border-[#1f3a8a] bg-[#f5f7fc]'
                      : 'border-[#e6e2d8] bg-white hover:bg-[#fbfaf6]'
                  }`}
                >
                  <input
                    type="radio"
                    name="default-model"
                    checked={selectedModel === opt.id}
                    onChange={() => setSelectedModel(opt.id)}
                    className="mt-1 accent-[#1f3a8a]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-[#1c1b18]">{opt.label}</span>
                      <span className="font-mono text-xs text-[#848075]">{opt.id}</span>
                    </div>
                    <p className="text-xs text-[#57544c]">{opt.description}</p>
                  </div>
                </label>
              ))}
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="rounded-[10px] bg-[#1f3a8a] px-4 py-2 text-xs font-medium text-white hover:bg-[#172c6b] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                기본 모델 저장
              </button>
            </div>
          </form>

          <hr className="border-[#ebe8df]" />

          {/* JSON Backup & Restore with Preview */}
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-[#1c1b18]">전체 데이터 백업 및 복원 (JSON)</h3>
              <p className="mt-0.5 text-xs text-[#57544c]">
                마지막 내보내기: {settings.lastExportAt ? formatDateYmd(settings.lastExportAt) : '기록 없음'} · 모든 데이터는 브라우저 IndexedDB에만 저장됩니다.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#dfdcd2] bg-white px-3.5 py-2 text-xs font-medium text-[#1c1b18] hover:bg-[#f6f4ee] whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5 text-[#57544c]" />
                전체 JSON 내보내기
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleSelectImportFile}
                className="hidden"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#dfdcd2] bg-white px-3.5 py-2 text-xs font-medium text-[#1c1b18] hover:bg-[#f6f4ee] whitespace-nowrap shrink-0"
              >
                <Upload className="h-3.5 w-3.5 text-[#57544c]" />
                JSON 파일 선택 (미리보기)
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmClearAll(true)}
                className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#e6b3b3] bg-white px-3.5 py-2 text-xs font-medium text-[#b91c1c] hover:bg-[#fef2f2] whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                전체 데이터 삭제
              </button>
            </div>

            {/* Import Preview Panel */}
            {importPreview && (
              <div className="rounded-[10px] border border-[#1f3a8a]/30 bg-[#f5f7fc] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#1f3a8a]">
                    가져오기 미리보기
                  </span>
                  <span className="font-mono text-[11px] text-[#57544c] tabular-nums">
                    내보낸 날짜: {formatDateYmd(importPreview.exportedAt)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs text-[#1c1b18] sm:grid-cols-4 tabular-nums">
                  <div>고객사 {importPreview.clients.length}개</div>
                  <div>질문 {importPreview.questionsCount}개</div>
                  <div>답변 {importPreview.answersCount}건</div>
                  <div>실행/리포트 {importPreview.runsCount + importPreview.reportsCount}건</div>
                </div>

                {importPreview.clients.length > 0 && (
                  <div className="text-xs text-[#57544c]">
                    포함 고객사: {importPreview.clients.map((c) => c.name).join(', ')}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-[#1c1b18]">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="radio"
                      name="import-mode"
                      checked={importMode === 'replace'}
                      onChange={() => setImportMode('replace')}
                      className="accent-[#1f3a8a]"
                    />
                    기존 데이터 덮어쓰기 (완전 복원)
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="radio"
                      name="import-mode"
                      checked={importMode === 'merge'}
                      onChange={() => setImportMode('merge')}
                      className="accent-[#1f3a8a]"
                    />
                    기존 데이터와 병합
                  </label>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setImportPreview(null)}
                    className="rounded-[8px] border border-[#dfdcd2] bg-white px-3 py-1.5 text-xs font-medium text-[#57544c] hover:bg-[#f6f4ee]"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleConfirmImport}
                    className="rounded-[8px] bg-[#1f3a8a] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#172c6b] disabled:opacity-50"
                  >
                    {importMode === 'replace' ? '덮어쓰기 확인 및 복원' : '병합 가져오기 실행'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmModal
        open={confirmClearAll}
        title="모든 데이터를 삭제할까요?"
        description="브라우저에 저장된 모든 고객사, 질문, 답변, 실행 기록, 월간 리포트가 영구 삭제됩니다. 복원하려면 미리 JSON 내보내기를 해두세요."
        confirmLabel="전체 삭제"
        danger
        onConfirm={handleClearAll}
        onCancel={() => setConfirmClearAll(false)}
      />
    </div>
  );
};
