import React from 'react';
import { findAllTermMatches } from '../lib/detection';

export interface HighlightRule {
  id: string;
  label: string;
  terms: string[];
  color: string;
}

interface SafeMarkdownProps {
  text: string;
  highlights?: HighlightRule[];
  className?: string;
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Safely highlight entity aliases inside a plain string segment without using HTML injection.
 */
function renderHighlightedText(
  segment: string,
  highlights: HighlightRule[] | undefined,
  keyPrefix: string
): React.ReactNode {
  if (!segment || !highlights || highlights.length === 0) return segment;

  interface ColoredSpan {
    start: number;
    end: number;
    color: string;
    label: string;
    priority: number;
  }

  const allSpans: ColoredSpan[] = [];
  highlights.forEach((rule, priority) => {
    const matches = findAllTermMatches(segment, rule.terms);
    for (const m of matches) {
      allSpans.push({
        start: m.start,
        end: m.end,
        color: rule.color,
        label: rule.label,
        priority,
      });
    }
  });

  if (allSpans.length === 0) return segment;

  // Sort by earliest start, then longest match, then highest priority (brand first)
  allSpans.sort(
    (a, b) => a.start - b.start || b.end - b.start - (a.end - a.start) || a.priority - b.priority
  );

  // Filter overlapping spans greedily
  const accepted: ColoredSpan[] = [];
  let cursor = 0;
  for (const span of allSpans) {
    if (span.start < cursor) continue;
    accepted.push(span);
    cursor = span.end;
  }

  const out: React.ReactNode[] = [];
  let pos = 0;
  accepted.forEach((span, idx) => {
    if (span.start > pos) {
      out.push(segment.slice(pos, span.start));
    }
    out.push(
      <mark
        key={`${keyPrefix}-hl-${idx}`}
        title={span.label}
        className="rounded px-0.5 font-medium"
        style={{
          backgroundColor: `${span.color}1f`,
          color: span.color,
        }}
      >
        {segment.slice(span.start, span.end)}
      </mark>
    );
    pos = span.end;
  });
  if (pos < segment.length) {
    out.push(segment.slice(pos));
  }
  return out;
}

function renderInline(
  line: string,
  highlights: HighlightRule[] | undefined,
  keyPrefix: string
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex =
    /(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\*([^*]+)\*)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <React.Fragment key={`${keyPrefix}-t-${idx++}`}>
          {renderHighlightedText(line.slice(lastIndex, match.index), highlights, `${keyPrefix}-t-${idx}`)}
        </React.Fragment>
      );
    }

    if (match[2] && match[3] && isSafeHttpUrl(match[3])) {
      nodes.push(
        <a
          key={`${keyPrefix}-a-${idx++}`}
          href={match[3]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#1f3a8a] underline decoration-[#1f3a8a]/35 underline-offset-2 hover:decoration-[#1f3a8a]"
        >
          {renderHighlightedText(match[2], highlights, `${keyPrefix}-a-${idx}`)}
        </a>
      );
    } else if (match[4]) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className="font-semibold text-[#1c1b18]">
          {renderHighlightedText(match[4], highlights, `${keyPrefix}-b-${idx}`)}
        </strong>
      );
    } else if (match[5]) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="rounded bg-[#f2efe8] px-1.5 py-0.5 font-mono text-[0.85em] text-[#1c1b18]"
        >
          {match[5]}
        </code>
      );
    } else if (match[6]) {
      nodes.push(
        <em key={`${keyPrefix}-i-${idx++}`} className="italic">
          {renderHighlightedText(match[6], highlights, `${keyPrefix}-i-${idx}`)}
        </em>
      );
    } else {
      nodes.push(match[0]);
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < line.length) {
    nodes.push(
      <React.Fragment key={`${keyPrefix}-end`}>
        {renderHighlightedText(line.slice(lastIndex), highlights, `${keyPrefix}-end`)}
      </React.Fragment>
    );
  }

  return nodes;
}

/**
 * Pure-React safe Markdown renderer with optional entity alias highlighting.
 * Never executes raw HTML tags.
 */
export const SafeMarkdown: React.FC<SafeMarkdownProps> = ({
  text,
  highlights,
  className = '',
}) => {
  if (!text.trim()) {
    return <p className="text-sm text-[#848075]">답변 본문이 비어 있습니다.</p>;
  }

  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockIdx = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i++;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const cls =
        level === 1
          ? 'text-base font-bold text-[#1c1b18] mt-4 mb-1.5'
          : level === 2
            ? 'text-[15px] font-semibold text-[#1c1b18] mt-3.5 mb-1'
            : 'text-sm font-semibold text-[#1c1b18] mt-3 mb-1';
      blocks.push(
        <p key={`h-${blockIdx++}`} className={cls}>
          {renderInline(headingMatch[2], highlights, `h-${blockIdx}`)}
        </p>
      );
      i++;
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul
          key={`ul-${blockIdx++}`}
          className="my-2 list-disc space-y-1.5 pl-5 text-sm leading-6 text-[#2f2d28]"
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, highlights, `ul-${blockIdx}-${idx}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol
          key={`ol-${blockIdx++}`}
          className="my-2 list-decimal space-y-1.5 pl-5 text-sm leading-6 text-[#2f2d28]"
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, highlights, `ol-${blockIdx}-${idx}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    if (trimmed.startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('> ')) {
        quoteLines.push(lines[i].trim().slice(2));
        i++;
      }
      blocks.push(
        <blockquote
          key={`bq-${blockIdx++}`}
          className="my-2 rounded-lg border border-[#e6e2d8] bg-[#fbfaf6] px-3.5 py-2.5 text-sm leading-6 text-[#57544c]"
        >
          {quoteLines.map((ql, idx) => (
            <p key={idx}>{renderInline(ql, highlights, `bq-${blockIdx}-${idx}`)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4})\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('> ')
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push(
      <p
        key={`p-${blockIdx++}`}
        className="my-2 whitespace-pre-wrap break-words text-sm leading-6 text-[#2f2d28]"
      >
        {renderInline(paraLines.join('\n'), highlights, `p-${blockIdx}`)}
      </p>
    );
  }

  return <div className={`space-y-1 ${className}`}>{blocks}</div>;
};
