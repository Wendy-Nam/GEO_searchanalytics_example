export interface Entity {
  id: string;
  name: string;
  aliases: string[];
  /** Lowercase domains without leading www. */
  domains: string[];
}

export interface Client {
  id: string;
  name: string;
  memo: string;
  brand: Entity;
  competitors: Entity[];
  model: string;
  repeats: 1 | 3;
  sentimentEnabled?: boolean;
  createdAt: string;
}

export interface Question {
  id: string;
  clientId: string;
  text: string;
  category: string;
  active: boolean;
  createdAt: string;
}

export interface Citation {
  url: string;
  title: string;
  domain: string;
}

export type Sentiment = 'positive' | 'neutral' | 'negative' | null;

export interface EntityResult {
  mentioned: boolean;
  cited: boolean;
  firstIndex: number | null;
  rank: number | null;
  sentiment: Sentiment;
}

export interface Answer {
  /** Composite key: `${clientId}::${questionId}::${month}::${trial}` */
  id: string;
  clientId: string;
  questionId: string;
  questionText: string;
  /** YYYY-MM */
  month: string;
  /** Repeat trial index 1..3 */
  trial: number;
  model: string;
  text: string;
  citations: Citation[];
  results: Record<string, EntityResult>;
  searchQueries: string[];
  createdAt: string;
  error?: string;
}

export interface Run {
  id: string;
  clientId: string;
  month: string;
  total: number;
  done: number;
  failed: number;
  status: 'running' | 'paused' | 'done';
  startedAt: string;
  finishedAt?: string;
  note?: string;
}

export interface MonthlyReportRecord {
  /** Composite key: `${clientId}::${month}` */
  id: string;
  clientId: string;
  month: string;
  model: string;
  /** Editable Korean insights text (<=5 lines) */
  text: string;
  metricsJson: string;
  generatedAt: string;
  updatedAt: string;
}

export interface AppSettings {
  id: 'global';
  defaultModel: string;
  lastExportAt: string | null;
}

export interface PortalExportPayload {
  version: 2;
  exportedAt: string;
  settings: AppSettings;
  clients: Client[];
  questions: Question[];
  answers: Answer[];
  runs: Run[];
  reports: MonthlyReportRecord[];
}

export interface ModelOption {
  id: string;
  label: string;
  description: string;
}

export const MODEL_OPTIONS: ModelOption[] = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Flash (기본값)',
    description: '최신 Flash 모델 · Google 검색 그라운딩 지원',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    description: '경량 Flash 모델 · 빠른 반복 측정에 적합',
  },
];

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
export const MAX_QUESTIONS_PER_CLIENT = 50;
export const MAX_COMPETITORS_PER_CLIENT = 8;

export const BRAND_COLOR = '#1f3a8a';

/** Exact competitor palette per specification */
export const COMPETITOR_COLORS = [
  '#d97706',
  '#0f766e',
  '#9333ea',
  '#be123c',
  '#4b5563',
  '#0284c7',
  '#4d7c0f',
  '#9a3412',
];

export type ClientTab = 'dashboard' | 'records' | 'report' | 'settings';
