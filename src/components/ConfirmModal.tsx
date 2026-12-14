import React from 'react';
import { X } from 'lucide-react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description,
  confirmLabel = '확인',
  cancelLabel = '취소',
  danger = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="w-full max-w-md rounded-[12px] border border-[#e6e3da] bg-white p-6 shadow-sm">
        <div className="flex items-start justify-between gap-4">
          <h2 id="confirm-modal-title" className="text-base font-semibold text-[#1c1b18]">
            {title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1 text-[#848075] transition-colors hover:bg-[#f4f2ec] hover:text-[#1c1b18]"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2.5 text-sm leading-6 text-[#57544c] whitespace-pre-line">{description}</p>
        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-[10px] border border-[#e6e3da] bg-white px-4 py-2 text-sm font-medium text-[#57544c] transition-colors hover:bg-[#f6f4ee] whitespace-nowrap shrink-0"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`rounded-[10px] px-4 py-2 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0 ${
              danger
                ? 'bg-[#b91c1c] hover:bg-[#991b1b]'
                : 'bg-[#1f3a8a] hover:bg-[#172c6b]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
