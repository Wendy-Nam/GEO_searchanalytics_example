import type { Citation, Sentiment } from '../types/portal';

export class GeminiApiClientError extends Error {
  status: number;
  isRateLimit: boolean;
  detail?: string;

  constructor(message: string, status: number, isRateLimit = false, detail?: string) {
    super(message);
    this.name = 'GeminiApiClientError';
    this.status = status;
    this.isRateLimit = isRateLimit;
    this.detail = detail;
  }
}

export interface AskGeminiResponse {
  model: string;
  text: string;
  citations: Citation[];
  searchQueries: string[];
}

export async function askGeminiWithSearch(
  question: string,
  model: string,
  signal?: AbortSignal
): Promise<AskGeminiResponse> {
  const response = await fetch('/api/gemini/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, model }),
    signal,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new GeminiApiClientError(
      data.error || `요청 실패 (HTTP ${response.status})`,
      response.status,
      Boolean(data.isRateLimit) || response.status === 429,
      typeof data.detail === 'string' ? data.detail : undefined
    );
  }

  return {
    model: String(data.model || model),
    text: String(data.text || ''),
    citations: Array.isArray(data.citations) ? data.citations : [],
    searchQueries: Array.isArray(data.searchQueries) ? data.searchQueries : [],
  };
}

export async function judgeEntitySentiment(
  answerText: string,
  entityName: string,
  aliases: string[],
  model: string,
  signal?: AbortSignal
): Promise<Sentiment> {
  try {
    const response = await fetch('/api/gemini/sentiment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answerText, entityName, aliases, model }),
      signal,
    });
    if (!response.ok) return null;
    const data = await response.json().catch(() => ({}));
    if (
      data.sentiment === 'positive' ||
      data.sentiment === 'neutral' ||
      data.sentiment === 'negative'
    ) {
      return data.sentiment;
    }
    return null;
  } catch {
    return null;
  }
}

export async function generateMonthlyReportInsights(
  metricsJson: Record<string, unknown>,
  model: string
): Promise<{ model: string; text: string }> {
  const response = await fetch('/api/gemini/report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ metricsJson, model }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new GeminiApiClientError(
      data.error || `시사점 생성 실패 (HTTP ${response.status})`,
      response.status,
      Boolean(data.isRateLimit) || response.status === 429
    );
  }

  return {
    model: String(data.model || model),
    text: String(data.text || ''),
  };
}
