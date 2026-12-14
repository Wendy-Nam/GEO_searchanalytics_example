import {
  DEFAULT_GEMINI_MODEL,
  MAX_QUESTIONS_PER_CLIENT,
  type Answer,
  type AppSettings,
  type Client,
  type MonthlyReportRecord,
  type PortalExportPayload,
  type Question,
  type Run,
} from '../types/portal';

const DB_NAME = 'ai-exposure-portal-v2';
const DB_VERSION = 1;

const STORE_CLIENTS = 'clients';
const STORE_QUESTIONS = 'questions';
const STORE_ANSWERS = 'answers';
const STORE_RUNS = 'runs';
const STORE_REPORTS = 'reports';
const STORE_SETTINGS = 'settings';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;

      if (!db.objectStoreNames.contains(STORE_CLIENTS)) {
        db.createObjectStore(STORE_CLIENTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_QUESTIONS)) {
        const s = db.createObjectStore(STORE_QUESTIONS, { keyPath: 'id' });
        s.createIndex('by_client', 'clientId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_ANSWERS)) {
        const s = db.createObjectStore(STORE_ANSWERS, { keyPath: 'id' });
        s.createIndex('by_client', 'clientId', { unique: false });
        s.createIndex('by_client_month', ['clientId', 'month'], { unique: false });
        s.createIndex('by_unique_quad', ['clientId', 'questionId', 'month', 'trial'], {
          unique: true,
        });
      }
      if (!db.objectStoreNames.contains(STORE_RUNS)) {
        const s = db.createObjectStore(STORE_RUNS, { keyPath: 'id' });
        s.createIndex('by_client', 'clientId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_REPORTS)) {
        const s = db.createObjectStore(STORE_REPORTS, { keyPath: 'id' });
        s.createIndex('by_client', 'clientId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'id' });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('IndexedDB를 열 수 없습니다.'));
    };
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('트랜잭션이 중단되었습니다.'));
  });
}

export async function getAllClients(): Promise<Client[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_CLIENTS, 'readonly');
  const items = await reqToPromise<Client[]>(tx.objectStore(STORE_CLIENTS).getAll());
  return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function saveClient(client: Client): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_CLIENTS, 'readwrite');
  tx.objectStore(STORE_CLIENTS).put(client);
  await txDone(tx);
}

export async function deleteClientCascade(clientId: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(
    [STORE_CLIENTS, STORE_QUESTIONS, STORE_ANSWERS, STORE_RUNS, STORE_REPORTS],
    'readwrite'
  );
  tx.objectStore(STORE_CLIENTS).delete(clientId);

  const removeByClient = async (storeName: string) => {
    const store = tx.objectStore(storeName);
    const keys = await reqToPromise<IDBValidKey[]>(store.index('by_client').getAllKeys(clientId));
    for (const k of keys) store.delete(k);
  };

  await removeByClient(STORE_QUESTIONS);
  await removeByClient(STORE_ANSWERS);
  await removeByClient(STORE_RUNS);
  await removeByClient(STORE_REPORTS);
  await txDone(tx);
}

export async function getAllQuestions(): Promise<Question[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_QUESTIONS, 'readonly');
  const items = await reqToPromise<Question[]>(tx.objectStore(STORE_QUESTIONS).getAll());
  return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function saveQuestion(question: Question): Promise<void> {
  const db = await openDB();
  const existing = await getAllQuestions();
  const isNew = !existing.some((q) => q.id === question.id);
  const clientActiveCount = existing.filter(
    (q) => q.clientId === question.clientId && q.active
  ).length;
  if (isNew && question.active && clientActiveCount >= MAX_QUESTIONS_PER_CLIENT) {
    throw new Error(`고객사당 활성 질문은 최대 ${MAX_QUESTIONS_PER_CLIENT}개까지 등록할 수 있습니다.`);
  }
  const tx = db.transaction(STORE_QUESTIONS, 'readwrite');
  tx.objectStore(STORE_QUESTIONS).put(question);
  await txDone(tx);
}

export async function saveQuestionsBatch(questions: Question[]): Promise<void> {
  if (questions.length === 0) return;
  const db = await openDB();
  const tx = db.transaction(STORE_QUESTIONS, 'readwrite');
  const store = tx.objectStore(STORE_QUESTIONS);
  for (const q of questions) store.put(q);
  await txDone(tx);
}

export async function deleteQuestion(questionId: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_QUESTIONS, 'readwrite');
  tx.objectStore(STORE_QUESTIONS).delete(questionId);
  await txDone(tx);
}

export async function getAllAnswers(): Promise<Answer[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_ANSWERS, 'readonly');
  return reqToPromise<Answer[]>(tx.objectStore(STORE_ANSWERS).getAll());
}

export async function saveAnswer(answer: Answer): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_ANSWERS, 'readwrite');
  tx.objectStore(STORE_ANSWERS).put(answer);
  await txDone(tx);
}

export async function saveAnswersBatch(answers: Answer[]): Promise<void> {
  if (answers.length === 0) return;
  const db = await openDB();
  const tx = db.transaction(STORE_ANSWERS, 'readwrite');
  const store = tx.objectStore(STORE_ANSWERS);
  for (const a of answers) store.put(a);
  await txDone(tx);
}

export async function getAllRuns(): Promise<Run[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_RUNS, 'readonly');
  const items = await reqToPromise<Run[]>(tx.objectStore(STORE_RUNS).getAll());
  return items.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export async function saveRun(run: Run): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_RUNS, 'readwrite');
  tx.objectStore(STORE_RUNS).put(run);
  await txDone(tx);
}

export async function getAllReports(): Promise<MonthlyReportRecord[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_REPORTS, 'readonly');
  return reqToPromise<MonthlyReportRecord[]>(tx.objectStore(STORE_REPORTS).getAll());
}

export async function saveReport(report: MonthlyReportRecord): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_REPORTS, 'readwrite');
  tx.objectStore(STORE_REPORTS).put(report);
  await txDone(tx);
}

export async function getSettings(): Promise<AppSettings> {
  const db = await openDB();
  const tx = db.transaction(STORE_SETTINGS, 'readonly');
  const item = await reqToPromise<AppSettings | undefined>(
    tx.objectStore(STORE_SETTINGS).get('global')
  );
  return (
    item || {
      id: 'global',
      defaultModel: DEFAULT_GEMINI_MODEL,
      lastExportAt: null,
    }
  );
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_SETTINGS, 'readwrite');
  tx.objectStore(STORE_SETTINGS).put(settings);
  await txDone(tx);
}

export async function clearAllDatabase(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(
    [STORE_CLIENTS, STORE_QUESTIONS, STORE_ANSWERS, STORE_RUNS, STORE_REPORTS],
    'readwrite'
  );
  tx.objectStore(STORE_CLIENTS).clear();
  tx.objectStore(STORE_QUESTIONS).clear();
  tx.objectStore(STORE_ANSWERS).clear();
  tx.objectStore(STORE_RUNS).clear();
  tx.objectStore(STORE_REPORTS).clear();
  await txDone(tx);
}

export async function exportFullDatabase(): Promise<PortalExportPayload> {
  const [settings, clients, questions, answers, runs, reports] = await Promise.all([
    getSettings(),
    getAllClients(),
    getAllQuestions(),
    getAllAnswers(),
    getAllRuns(),
    getAllReports(),
  ]);
  const exportedAt = new Date().toISOString();
  const nextSettings: AppSettings = { ...settings, lastExportAt: exportedAt };
  await saveSettings(nextSettings);

  return {
    version: 2,
    exportedAt,
    settings: nextSettings,
    clients,
    questions,
    answers,
    runs,
    reports,
  };
}

export interface ImportPreviewInfo {
  exportedAt: string | null;
  clients: Client[];
  questionsCount: number;
  answersCount: number;
  runsCount: number;
  reportsCount: number;
  rawPayload: PortalExportPayload;
}

export function validateImportPayload(raw: unknown): ImportPreviewInfo {
  if (!raw || typeof raw !== 'object') {
    throw new Error('올바른 JSON 백업 파일이 아닙니다.');
  }
  const p = raw as Partial<PortalExportPayload>;
  if (!Array.isArray(p.clients) || !Array.isArray(p.questions) || !Array.isArray(p.answers)) {
    throw new Error('백업 파일에 clients, questions, answers 배열이 필요합니다.');
  }
  const normalized: PortalExportPayload = {
    version: 2,
    exportedAt: typeof p.exportedAt === 'string' ? p.exportedAt : new Date().toISOString(),
    settings:
      p.settings && p.settings.id === 'global'
        ? {
            id: 'global',
            defaultModel: p.settings.defaultModel || DEFAULT_GEMINI_MODEL,
            lastExportAt: p.settings.lastExportAt ?? null,
          }
        : { id: 'global', defaultModel: DEFAULT_GEMINI_MODEL, lastExportAt: null },
    clients: p.clients,
    questions: p.questions,
    answers: p.answers,
    runs: Array.isArray(p.runs) ? p.runs : [],
    reports: Array.isArray(p.reports) ? p.reports : [],
  };
  return {
    exportedAt: p.exportedAt || null,
    clients: normalized.clients,
    questionsCount: normalized.questions.length,
    answersCount: normalized.answers.length,
    runsCount: normalized.runs.length,
    reportsCount: normalized.reports.length,
    rawPayload: normalized,
  };
}

export async function commitImportDatabase(
  payload: PortalExportPayload,
  mode: 'replace' | 'merge'
): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(
    [STORE_CLIENTS, STORE_QUESTIONS, STORE_ANSWERS, STORE_RUNS, STORE_REPORTS, STORE_SETTINGS],
    'readwrite'
  );

  if (mode === 'replace') {
    tx.objectStore(STORE_CLIENTS).clear();
    tx.objectStore(STORE_QUESTIONS).clear();
    tx.objectStore(STORE_ANSWERS).clear();
    tx.objectStore(STORE_RUNS).clear();
    tx.objectStore(STORE_REPORTS).clear();
  }

  for (const c of payload.clients) tx.objectStore(STORE_CLIENTS).put(c);
  for (const q of payload.questions) tx.objectStore(STORE_QUESTIONS).put(q);
  for (const a of payload.answers) tx.objectStore(STORE_ANSWERS).put(a);
  for (const r of payload.runs) tx.objectStore(STORE_RUNS).put(r);
  for (const rep of payload.reports) tx.objectStore(STORE_REPORTS).put(rep);
  if (payload.settings) tx.objectStore(STORE_SETTINGS).put(payload.settings);

  await txDone(tx);
}

export interface DataIntegrityReport {
  orphanQuestions: number;
  orphanAnswersNoClient: number;
  orphanAnswersNoQuestion: number;
  orphanRuns: number;
  invalidMonthAnswers: number;
  estimatedBytes: number;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
  healthy: boolean;
}

export async function runDataIntegrityCheck(
  clients: Client[],
  questions: Question[],
  answers: Answer[],
  runs: Run[],
  reports: MonthlyReportRecord[]
): Promise<DataIntegrityReport> {
  const clientIds = new Set(clients.map((c) => c.id));
  const questionIds = new Set(questions.map((q) => q.id));

  const orphanQuestions = questions.filter((q) => !clientIds.has(q.clientId)).length;
  const orphanAnswersNoClient = answers.filter((a) => !clientIds.has(a.clientId)).length;
  const orphanAnswersNoQuestion = answers.filter((a) => !questionIds.has(a.questionId)).length;
  const orphanRuns = runs.filter((r) => !clientIds.has(r.clientId)).length;
  const invalidMonthAnswers = answers.filter((a) => !/^\d{4}-\d{2}$/.test(a.month)).length;

  const estimatedBytes = new Blob([
    JSON.stringify({ clients, questions, answers, runs, reports }),
  ]).size;

  let browserUsageBytes: number | null = null;
  let browserQuotaBytes: number | null = null;
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      browserUsageBytes = est.usage ?? null;
      browserQuotaBytes = est.quota ?? null;
    }
  } catch {
    // ignore
  }

  const healthy =
    orphanQuestions === 0 &&
    orphanAnswersNoClient === 0 &&
    orphanAnswersNoQuestion === 0 &&
    orphanRuns === 0 &&
    invalidMonthAnswers === 0;

  return {
    orphanQuestions,
    orphanAnswersNoClient,
    orphanAnswersNoQuestion,
    orphanRuns,
    invalidMonthAnswers,
    estimatedBytes,
    browserUsageBytes,
    browserQuotaBytes,
    healthy,
  };
}
