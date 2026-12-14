import React, { useState } from 'react';
import { X } from 'lucide-react';
import { domainOf } from '../lib/detection';

interface ChipInputProps {
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  isDomain?: boolean;
  ariaLabel?: string;
}

export const ChipInput: React.FC<ChipInputProps> = ({
  values,
  onChange,
  placeholder = '입력 후 Enter 또는 쉼표',
  isDomain = false,
  ariaLabel,
}) => {
  const [draft, setDraft] = useState('');

  const addTokens = (raw: string) => {
    const pieces = raw
      .split(/[,\n]/)
      .map((s) => (isDomain ? domainOf(s) : s.trim()))
      .filter(Boolean);
    if (pieces.length === 0) return;

    const existingLower = new Set(values.map((v) => v.toLowerCase()));
    const next = [...values];
    for (const p of pieces) {
      if (!existingLower.has(p.toLowerCase())) {
        existingLower.add(p.toLowerCase());
        next.push(p);
      }
    }
    onChange(next);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (draft.trim()) {
        addTokens(draft);
        setDraft('');
      }
    } else if (e.key === 'Backspace' && !draft && values.length > 0) {
      onChange(values.slice(0, -1));
    }
  };

  const handleBlur = () => {
    if (draft.trim()) {
      addTokens(draft);
      setDraft('');
    }
  };

  const handleRemove = (index: number) => {
    onChange(values.filter((_, i) => i !== index));
  };

  return (
    <div className="flex min-h-[40px] flex-wrap items-center gap-1.5 rounded-[10px] border border-[#dfdcd2] bg-white px-2.5 py-1.5 focus-within:border-[#1f3a8a]">
      {values.map((val, idx) => (
        <span
          key={`${val}-${idx}`}
          className={`inline-flex items-center gap-1 rounded-md border border-[#e2dfd5] bg-[#f7f5ef] px-2 py-0.5 text-xs text-[#1c1b18] ${
            isDomain ? 'font-mono' : ''
          }`}
        >
          <span>{val}</span>
          <button
            type="button"
            onClick={() => handleRemove(idx)}
            className="text-[#848075] hover:text-[#1c1b18]"
            aria-label={`${val} 삭제`}
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        placeholder={values.length === 0 ? placeholder : ''}
        aria-label={ariaLabel}
        className={`min-w-[110px] flex-1 bg-transparent py-0.5 text-sm text-[#1c1b18] outline-none placeholder:text-[#a8a295] ${
          isDomain ? 'font-mono text-xs' : ''
        }`}
      />
    </div>
  );
};
