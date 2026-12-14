import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Building2,
  Database,
  FileText,
  Menu,
  Plus,
  Settings,
  ShieldCheck,
  Table2,
  X,
} from 'lucide-react';
import {
  DEFAULT_GEMINI_MODEL,
  MAX_QUESTIONS_PER_CLIENT,
  type Answer,
  type AppSettings,
  type Client,
  type ClientTab,
  type MonthlyReportRecord,
  type Question,
  type Run,
} from './types/portal';
import {
  deleteClientCascade,
  deleteQuestion,
  getAllAnswers,
  getAllClients,
  getAllQuestions,
  getAllReports,
  getAllRuns,
  getSettings,
  saveAnswer,
  saveAnswersBatch,
  saveClient,
  saveQuestion,
  saveQuestionsBatch,
  saveReport,
  saveRun,
  saveSettings,
} from './lib/db';
import {
  buildSampleEduClient,
  createId,
  evaluateClientEntities,
  getCurrentMonth,
  makeAnswerId,
} from './lib/detection';
import {
  askGeminiWithSearch,
  GeminiApiClientError,
  judgeEntitySentiment,
} from './lib/geminiClient';
import { HomeView } from './components/HomeView';
import { ClientDashboardView } from './components/ClientDashboardView';
import { RecordsView } from './components/RecordsView';
import { ClientSettingsView } from './components/ClientSettingsView';
import { MonthlyReportView } from './components/MonthlyReportView';
import { DevCheckView } from './components/DevCheckView';
import { RunProgressPanel } from './components/RunProgressPanel';
import { ClientFormModal } from './components/ClientFormModal';
import { GlobalSettingsModal } from './components/GlobalSettingsModal';
import { ConfirmModal } from './components/ConfirmModal';

type ParsedRoute =
  | { view: 'home' }
  | { view: 'dev-check' }
  | { view: 'client'; clientId: string; tab: ClientTab };

function parseHashRoute(hash: string): ParsedRoute {
  const cleaned = (hash || '#/').replace(/^#/, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts[0] === 'dev-check') return { view: 'dev-check' };
  if (parts[0] === 'clients' && parts[1]) {
    const rawTab = parts[2] as ClientTab | undefined;
    const validTabs: ClientTab[] = ['dashboard', 'records', 'report', 'settings'];
    const tab: ClientTab = rawTab && validTabs.includes(rawTab) ? rawTab : 'dashboard';
    return { view: 'client', clientId: decodeURIComponent(parts[1]), tab };
  }
  return { view: 'home' };
}

function buildHashRoute(route: ParsedRoute): string {
  if (route.view === 'dev-check') return '#/dev-check';
  if (route.view === 'client') {
    return `#/clients/${encodeURIComponent(route.clientId)}/${route.tab}`;
  }
  return '#/';
}

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export default function App() {
  const [loading, setLoading] = useState(true);
  const [clients, setClients] = useState<Client[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [reports, setReports] = useState<MonthlyReportRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>({
    id: 'global',
    defaultModel: DEFAULT_GEMINI_MODEL,
    lastExportAt: null,
  });

  // Hash Router State
  const [route, setRoute] = useState<ParsedRoute>(() => parseHashRoute(window.location.hash));
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonth());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Modals
  const [createClientOpen, setCreateClientOpen] = useState(false);
  const [globalSettingsOpen, setGlobalSettingsOpen] = useState(false);

  // Deep-link cell focus when clicking dashboard change items
  const [recordsFocus, setRecordsFocus] = useState<{
    questionId: string;
    month: string;
  } | null>(null);

  // Single trial execution overwrite modal
  const [pendingOverwrite, setPendingOverwrite] = useState<{
    client: Client;
    question: Question;
    month: string;
    trial: number;
  } | null>(null);
  const [runningSingleKey, setRunningSingleKey] = useState<string | null>(null);

  // Persistent Run Execution state (survives route changes!)
  const [bannerRunId, setBannerRunId] = useState<string | null>(null);
  const [currentRunQText, setCurrentRunQText] = useState('');
  const [currentRunTrial, setCurrentRunTrial] = useState<number | null>(null);
  const runAbortRef = useRef<AbortController | null>(null);
  const isRunningRef = useRef(false);

  // Toast
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Hash Router listener
  const navigate = useCallback((next: ParsedRoute) => {
    const targetHash = buildHashRoute(next);
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    setRoute(next);
    setMobileMenuOpen(false);
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashRoute(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    if (!window.location.hash) {
      window.location.hash = '#/';
    }
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Load IndexedDB and recover any interrupted "running" Runs as "paused"
  const loadAllData = useCallback(async () => {
    const [cList, qList, aList, rList, repList, appSet] = await Promise.all([
      getAllClients(),
      getAllQuestions(),
      getAllAnswers(),
      getAllRuns(),
      getAllReports(),
      getSettings(),
    ]);

    // Any run left in 'running' state after reload becomes 'paused'
    const normalizedRuns: Run[] = [];
    let recoveredPausedId: string | null = null;
    for (const r of rList) {
      if (r.status === 'running' && !isRunningRef.current) {
        const pausedRun: Run = {
          ...r,
          status: 'paused',
          note: r.note || '이전 세션에서 중단됨 · 이어하기로 남은 질문을 계속 실행하세요.',
        };
        await saveRun(pausedRun);
        normalizedRuns.push(pausedRun);
        if (!recoveredPausedId) recoveredPausedId = pausedRun.id;
      } else {
        normalizedRuns.push(r);
      }
    }

    setClients(cList);
    setQuestions(qList);
    setAnswers(aList);
    setRuns(normalizedRuns);
    setReports(repList);
    setSettings(appSet);

    if (recoveredPausedId) {
      setBannerRunId(recoveredPausedId);
    }
  }, []);

  useEffect(() => {
    loadAllData()
      .catch((err) => {
        showToast('err', err instanceof Error ? err.message : '로컬 데이터를 불러오지 못했습니다.');
      })
      .finally(() => setLoading(false));
  }, [loadAllData, showToast]);

  const activeClient = useMemo(() => {
    if (route.view !== 'client') return null;
    return clients.find((c) => c.id === route.clientId) || null;
  }, [route, clients]);

  // If URL points to a deleted client, fall back to home once loaded
  useEffect(() => {
    if (!loading && route.view === 'client' && !activeClient) {
      navigate({ view: 'home' });
    }
  }, [loading, route, activeClient, navigate]);

  // Default selected month to latest month with answers when switching clients
  useEffect(() => {
    if (!activeClient) return;
    const clientMonths = answers
      .filter((a) => a.clientId === activeClient.id)
      .map((a) => a.month)
      .sort((a, b) => b.localeCompare(a));
    if (clientMonths.length > 0) {
      setSelectedMonth(clientMonths[0]);
    } else {
      setSelectedMonth(getCurrentMonth());
    }
  }, [activeClient?.id]); // only when switching client

  const bannerRun = useMemo(
    () => (bannerRunId ? runs.find((r) => r.id === bannerRunId) || null : null),
    [bannerRunId, runs]
  );
  const bannerClient = useMemo(
    () => (bannerRun ? clients.find((c) => c.id === bannerRun.clientId) || null : null),
    [bannerRun, clients]
  );
  const isAnyRunActive = bannerRun?.status === 'running';

  // Helper to run optional sentiment on mentioned entities
  const applyOptionalSentiment = async (
    client: Client,
    answerText: string,
    results: Answer['results'],
    signal?: AbortSignal
  ): Promise<Answer['results']> => {
    if (!client.sentimentEnabled) return results;
    const allEnts = [client.brand, ...client.competitors];
    const next = { ...results };
    for (const ent of allEnts) {
      if (!next[ent.id]?.mentioned) continue;
      if (signal?.aborted) break;
      const sentiment = await judgeEntitySentiment(
        answerText,
        ent.name,
        ent.aliases,
        client.model,
        signal
      );
      next[ent.id] = { ...next[ent.id], sentiment };
    }
    return next;
  };

  // Client CRUD
  const handleCreateClient = async (client: Client) => {
    await saveClient(client);
    setClients((prev) => [...prev, client]);
    navigate({ view: 'client', clientId: client.id, tab: 'settings' });
    showToast('ok', `"${client.name}" 고객사를 등록했습니다. 질문을 추가해 보세요.`);
  };

  const handleSaveClient = async (updated: Client) => {
    await saveClient(updated);
    setClients((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const handleDeleteClient = async (clientId: string) => {
    await deleteClientCascade(clientId);
    setClients((prev) => prev.filter((c) => c.id !== clientId));
    setQuestions((prev) => prev.filter((q) => q.clientId !== clientId));
    setAnswers((prev) => prev.filter((a) => a.clientId !== clientId));
    setRuns((prev) => prev.filter((r) => r.clientId !== clientId));
    setReports((prev) => prev.filter((r) => r.clientId !== clientId));
    if (route.view === 'client' && route.clientId === clientId) {
      navigate({ view: 'home' });
    }
    showToast('ok', '고객사와 관련 데이터를 모두 삭제했습니다.');
  };

  const handleCreateSampleClient = async () => {
    const sample = buildSampleEduClient();
    await saveClient(sample.client);
    await saveQuestionsBatch(sample.questions);
    setClients((prev) => [...prev, sample.client]);
    setQuestions((prev) => [...prev, ...sample.questions]);
    navigate({ view: 'client', clientId: sample.client.id, tab: 'dashboard' });
    showToast('ok', '가상 샘플 고객사 "샘플에듀"(질문 5개)를 생성했습니다.');
  };

  const handleReevaluateClientAnswers = async (updatedClient: Client): Promise<number> => {
    const targets = answers.filter((a) => a.clientId === updatedClient.id && !a.error);
    if (targets.length === 0) return 0;
    const recomputed = targets.map((ans) => ({
      ...ans,
      results: evaluateClientEntities(ans.text, ans.citations, updatedClient, ans.results),
    }));
    await saveAnswersBatch(recomputed);
    const map = new Map(recomputed.map((a) => [a.id, a]));
    setAnswers((prev) => prev.map((a) => map.get(a.id) || a));
    return recomputed.length;
  };

  // Questions CRUD
  const handleAddQuestionsBulk = async (
    items: Array<{ text: string; category: string }>
  ): Promise<number> => {
    if (!activeClient) return 0;
    const activeCount = questions.filter(
      (q) => q.clientId === activeClient.id && q.active
    ).length;
    const allowed = Math.max(0, MAX_QUESTIONS_PER_CLIENT - activeCount);
    const slice = items.slice(0, allowed);
    const baseTime = Date.now();
    const created: Question[] = slice.map((item, idx) => ({
      id: createId(`q${idx}`),
      clientId: activeClient.id,
      text: item.text,
      category: item.category,
      active: true,
      createdAt: new Date(baseTime + idx).toISOString(),
    }));
    await saveQuestionsBatch(created);
    setQuestions((prev) => [...prev, ...created]);
    return created.length;
  };

  const handleUpdateQuestionMeta = async (updated: Question) => {
    await saveQuestion(updated);
    setQuestions((prev) => prev.map((q) => (q.id === updated.id ? updated : q)));
  };

  const handleReplaceQuestionTextAsNew = async (oldQuestion: Question, newText: string) => {
    const deactivated: Question = { ...oldQuestion, active: false };
    const created: Question = {
      id: createId('q'),
      clientId: oldQuestion.clientId,
      text: newText,
      category: oldQuestion.category,
      active: true,
      createdAt: new Date().toISOString(),
    };
    await saveQuestionsBatch([deactivated, created]);
    setQuestions((prev) => [
      ...prev.map((q) => (q.id === oldQuestion.id ? deactivated : q)),
      created,
    ]);
  };

  const handleDeleteQuestion = async (questionId: string) => {
    await deleteQuestion(questionId);
    setQuestions((prev) => prev.filter((q) => q.id !== questionId));
    showToast('ok', '질문을 삭제했습니다.');
  };

  // Single Trial Execution
  const executeSingleTrial = async (
    client: Client,
    question: Question,
    month: string,
    trial: number
  ) => {
    const key = `${question.id}::${month}::${trial}`;
    setRunningSingleKey(key);
    try {
      const res = await askGeminiWithSearch(question.text, client.model);
      let results = evaluateClientEntities(res.text, res.citations, client);
      results = await applyOptionalSentiment(client, res.text, results);

      const ans: Answer = {
        id: makeAnswerId(client.id, question.id, month, trial),
        clientId: client.id,
        questionId: question.id,
        questionText: question.text,
        month,
        trial,
        model: res.model,
        text: res.text,
        citations: res.citations,
        results,
        searchQueries: res.searchQueries,
        createdAt: new Date().toISOString(),
      };
      await saveAnswer(ans);
      setAnswers((prev) => {
        const exists = prev.some((a) => a.id === ans.id);
        return exists ? prev.map((a) => (a.id === ans.id ? ans : a)) : [...prev, ans];
      });
      showToast('ok', `단건 실행 완료 (${month} · ${trial}회차)`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '단건 실행에 실패했습니다.');
    } finally {
      setRunningSingleKey(null);
    }
  };

  const handleRequestSingleTrial = (
    question: Question,
    month: string,
    trial: number,
    existing: Answer | null
  ) => {
    if (!activeClient) return;
    if (existing) {
      setPendingOverwrite({ client: activeClient, question, month, trial });
      return;
    }
    void executeSingleTrial(activeClient, question, month, trial);
  };

  // Persistent Batch Run Engine (Concurrency = 1, 2s wait, 429 pause, 3x consecutive error pause)
  const startOrResumeRun = async (client: Client, month: string, existingRun?: Run) => {
    if (isRunningRef.current) {
      showToast('err', '이미 다른 실행이 진행 중입니다. 완료되거나 일시정지 후 시도하세요.');
      return;
    }

    // Read fresh answers directly from IndexedDB so we never re-ask already saved answers
    const freshAnswers = await getAllAnswers();
    const freshQuestions = await getAllQuestions();

    const activeQs = freshQuestions.filter((q) => q.clientId === client.id && q.active);
    if (activeQs.length === 0) {
      showToast('err', '활성 질문이 없습니다. 고객사 설정에서 질문을 등록하세요.');
      return;
    }

    const validKeySet = new Set(
      freshAnswers
        .filter((a) => a.clientId === client.id && a.month === month && !a.error)
        .map((a) => `${a.questionId}::${a.trial}`)
    );

    const queue: Array<{ question: Question; trial: number }> = [];
    for (const q of activeQs) {
      for (let t = 1; t <= client.repeats; t++) {
        if (!validKeySet.has(`${q.id}::${t}`)) {
          queue.push({ question: q, trial: t });
        }
      }
    }

    if (queue.length === 0) {
      if (existingRun) {
        const doneRun: Run = {
          ...existingRun,
          status: 'done',
          finishedAt: new Date().toISOString(),
          note: undefined,
        };
        await saveRun(doneRun);
        setRuns((prev) => prev.map((r) => (r.id === doneRun.id ? doneRun : r)));
      }
      showToast('ok', `${month} 모든 활성 질문·회차가 이미 수집되어 있습니다.`);
      return;
    }

    const totalExpected = activeQs.length * client.repeats;
    const alreadyDone = totalExpected - queue.length;

    let runRecord: Run = existingRun
      ? {
          ...existingRun,
          total: totalExpected,
          done: alreadyDone,
          failed: 0,
          status: 'running',
          note: undefined,
        }
      : {
          id: createId('run'),
          clientId: client.id,
          month,
          total: totalExpected,
          done: alreadyDone,
          failed: 0,
          status: 'running',
          startedAt: new Date().toISOString(),
        };

    const persistRun = async (next: Run) => {
      runRecord = next;
      await saveRun(next);
      setRuns((prev) => {
        const exists = prev.some((r) => r.id === next.id);
        return exists ? prev.map((r) => (r.id === next.id ? next : r)) : [next, ...prev];
      });
    };

    const controller = new AbortController();
    runAbortRef.current = controller;
    isRunningRef.current = true;
    setBannerRunId(runRecord.id);
    await persistRun(runRecord);

    let consecutiveFailures = 0;

    try {
      for (let i = 0; i < queue.length; i++) {
        const { question, trial } = queue[i];
        if (controller.signal.aborted) {
          await persistRun({
            ...runRecord,
            status: 'paused',
            note: '일시정지됨 · 이어하기로 남은 질문을 계속 실행할 수 있습니다.',
          });
          return;
        }

        setCurrentRunQText(question.text);
        setCurrentRunTrial(trial);

        try {
          const res = await askGeminiWithSearch(
            question.text,
            client.model,
            controller.signal
          );
          let results = evaluateClientEntities(res.text, res.citations, client);
          results = await applyOptionalSentiment(client, res.text, results, controller.signal);

          const ans: Answer = {
            id: makeAnswerId(client.id, question.id, month, trial),
            clientId: client.id,
            questionId: question.id,
            questionText: question.text,
            month,
            trial,
            model: res.model,
            text: res.text,
            citations: res.citations,
            results,
            searchQueries: res.searchQueries,
            createdAt: new Date().toISOString(),
          };
          await saveAnswer(ans);
          setAnswers((prev) => {
            const exists = prev.some((a) => a.id === ans.id);
            return exists ? prev.map((a) => (a.id === ans.id ? ans : a)) : [...prev, ans];
          });

          consecutiveFailures = 0;
          await persistRun({
            ...runRecord,
            done: runRecord.done + 1,
          });
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            await persistRun({
              ...runRecord,
              status: 'paused',
              note: '일시정지됨 · 이어하기로 남은 질문을 계속 실행할 수 있습니다.',
            });
            return;
          }

          const is429 = err instanceof GeminiApiClientError && err.isRateLimit;
          if (is429) {
            const detailHint = err.detail ? ` — 원본 응답: ${err.detail}` : '';
            await persistRun({
              ...runRecord,
              status: 'paused',
              note: `${err.message} (무료 API 키는 Google 검색 그라운딩 분당/일일 한도가 낮습니다. 잠시 후 이어하기하거나, 고객사 설정에서 Gemini 3.5 Flash Lite로 변경하거나, Settings > Secrets에서 결제 연동 API 키를 선택해 주세요.)${detailHint}`,
            });
            return;
          }

          // Non-429 error: save error answer, increment failed, pause after 3 consecutive errors
          const errMsg = err instanceof Error ? err.message : '알 수 없는 오류';
          const errAns: Answer = {
            id: makeAnswerId(client.id, question.id, month, trial),
            clientId: client.id,
            questionId: question.id,
            questionText: question.text,
            month,
            trial,
            model: client.model,
            text: '',
            citations: [],
            results: {},
            searchQueries: [],
            createdAt: new Date().toISOString(),
            error: errMsg,
          };
          await saveAnswer(errAns);
          setAnswers((prev) => {
            const exists = prev.some((a) => a.id === errAns.id);
            return exists ? prev.map((a) => (a.id === errAns.id ? errAns : a)) : [...prev, errAns];
          });

          consecutiveFailures++;
          const nextFailed = runRecord.failed + 1;
          if (consecutiveFailures >= 3) {
            await persistRun({
              ...runRecord,
              failed: nextFailed,
              status: 'paused',
              note: `3회 연속 실패로 자동 일시정지됨 (${errMsg})`,
            });
            return;
          }
          await persistRun({
            ...runRecord,
            failed: nextFailed,
          });
        }

        // Wait 2 seconds between calls (except after last item)
        if (i < queue.length - 1) {
          try {
            await sleepWithAbort(2000, controller.signal);
          } catch {
            await persistRun({
              ...runRecord,
              status: 'paused',
              note: '일시정지됨 · 이어하기로 남은 질문을 계속 실행할 수 있습니다.',
            });
            return;
          }
        }
      }

      await persistRun({
        ...runRecord,
        status: 'done',
        finishedAt: new Date().toISOString(),
        note: undefined,
      });
    } finally {
      isRunningRef.current = false;
      runAbortRef.current = null;
      setCurrentRunQText('');
      setCurrentRunTrial(null);
    }
  };

  const handlePauseRun = () => {
    runAbortRef.current?.abort();
  };

  const handleResumeRun = (run: Run) => {
    const client = clients.find((c) => c.id === run.clientId);
    if (!client) {
      showToast('err', '해당 고객사를 찾을 수 없습니다.');
      return;
    }
    void startOrResumeRun(client, run.month, run);
  };

  const handleSaveGlobalSettings = async (next: AppSettings) => {
    await saveSettings(next);
    setSettings(next);
  };

  const handleSaveReport = async (rep: MonthlyReportRecord) => {
    await saveReport(rep);
    setReports((prev) => {
      const exists = prev.some((r) => r.id === rep.id);
      return exists ? prev.map((r) => (r.id === rep.id ? rep : r)) : [...prev, rep];
    });
  };

  const tabMeta: Array<{ id: ClientTab; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: '대시보드', icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'records', label: '기록 조회', icon: <Table2 className="h-4 w-4" /> },
    { id: 'report', label: '월간 리포트', icon: <FileText className="h-4 w-4" /> },
    { id: 'settings', label: '설정', icon: <Settings className="h-4 w-4" /> },
  ];

  const activeTabLabel =
    route.view === 'client' ? tabMeta.find((t) => t.id === route.tab)?.label || '' : '';

  return (
    <div className="min-h-screen bg-[#fbfaf6] text-[#1c1b18] lg:flex">
      {mobileMenuOpen && (
        <div
          className="no-print fixed inset-0 z-40 bg-black/25 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-50 flex w-[252px] flex-col border-r border-[#e6e2d8] bg-[#f7f5ef] transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-[#e6e2d8] px-5">
          <button
            type="button"
            onClick={() => navigate({ view: 'home' })}
            className="text-[15px] font-bold tracking-tight text-[#1c1b18] whitespace-nowrap shrink-0"
          >
            AI 노출 추적 포탈
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-1 text-[#848075] lg:hidden"
            aria-label="사이드바 닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6" aria-label="주 메뉴">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => navigate({ view: 'home' })}
              className={`flex w-full items-center gap-2.5 rounded-[9px] px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                route.view === 'home'
                  ? 'bg-white text-[#1f3a8a] ring-1 ring-[#e6e2d8]'
                  : 'text-[#57544c] hover:bg-[#efece4] hover:text-[#1c1b18]'
              }`}
            >
              <Building2 className="h-4 w-4 shrink-0" />
              고객사 목록
            </button>

            {clients.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const targetId =
                    route.view === 'client' ? route.clientId : clients[0].id;
                  navigate({ view: 'client', clientId: targetId, tab: 'report' });
                }}
                className={`flex w-full items-center gap-2.5 rounded-[9px] px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  route.view === 'client' && route.tab === 'report'
                    ? 'bg-white text-[#1f3a8a] ring-1 ring-[#e6e2d8]'
                    : 'text-[#57544c] hover:bg-[#efece4] hover:text-[#1c1b18]'
                }`}
              >
                <FileText className="h-4 w-4 shrink-0" />
                월간 리포트
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-3">
              <span className="text-xs font-medium text-[#848075]">담당 고객사</span>
              <button
                type="button"
                onClick={() => {
                  setCreateClientOpen(true);
                  setMobileMenuOpen(false);
                }}
                className="rounded p-0.5 text-[#848075] hover:bg-[#efece4] hover:text-[#1c1b18]"
                aria-label="새 고객사 추가"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {clients.length === 0 ? (
              <p className="px-3 py-1.5 text-xs text-[#848075]">등록된 고객사 없음</p>
            ) : (
              <div className="space-y-1">
                {clients.map((c) => {
                  const isCurrent = route.view === 'client' && route.clientId === c.id;
                  return (
                    <div key={c.id}>
                      <button
                        type="button"
                        onClick={() =>
                          navigate({ view: 'client', clientId: c.id, tab: 'dashboard' })
                        }
                        className={`flex w-full items-center justify-between rounded-[9px] px-3 py-2 text-left text-sm transition-colors ${
                          isCurrent
                            ? 'bg-[#eef2fb]/80 font-semibold text-[#1f3a8a]'
                            : 'text-[#2f2d28] hover:bg-[#efece4]'
                        }`}
                      >
                        <span className="truncate">{c.name}</span>
                      </button>

                      {isCurrent && (
                        <div className="mt-1 ml-3 space-y-0.5 border-l border-[#dedad0] pl-2.5">
                          {tabMeta.map((tab) => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() =>
                                navigate({ view: 'client', clientId: c.id, tab: tab.id })
                              }
                              className={`flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                                route.tab === tab.id
                                  ? 'bg-white text-[#1f3a8a] ring-1 ring-[#e6e2d8]'
                                  : 'text-[#57544c] hover:bg-[#efece4] hover:text-[#1c1b18]'
                              }`}
                            >
                              {tab.icon}
                              {tab.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </nav>

        {/* Bottom Utility Menu */}
        <div className="border-t border-[#e6e2d8] p-3 space-y-1">
          <button
            type="button"
            onClick={() => {
              setGlobalSettingsOpen(true);
              setMobileMenuOpen(false);
            }}
            className="flex w-full items-center gap-2 rounded-[9px] px-3 py-2 text-xs font-medium text-[#57544c] hover:bg-[#efece4] hover:text-[#1c1b18]"
          >
            <Database className="h-3.5 w-3.5 shrink-0" />
            설정 · JSON 백업 · 샘플
          </button>
          <button
            type="button"
            onClick={() => navigate({ view: 'dev-check' })}
            className={`flex w-full items-center gap-2 rounded-[9px] px-3 py-2 text-xs font-medium transition-colors ${
              route.view === 'dev-check'
                ? 'bg-white text-[#1f3a8a] ring-1 ring-[#e6e2d8]'
                : 'text-[#57544c] hover:bg-[#efece4] hover:text-[#1c1b18]'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            개발자 점검
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[#e6e2d8] bg-[#fbfaf6]/95 px-4 backdrop-blur-sm sm:px-8">
          <div className="flex min-w-0 items-center gap-2.5 text-sm">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-[#57544c] hover:bg-[#efece4] lg:hidden"
              aria-label="메뉴 열기"
            >
              <Menu className="h-5 w-5" />
            </button>

            <nav aria-label="경로" className="flex min-w-0 items-center gap-1.5 text-xs sm:text-sm">
              <button
                type="button"
                onClick={() => navigate({ view: 'home' })}
                className={`whitespace-nowrap ${
                  route.view === 'home'
                    ? 'font-semibold text-[#1c1b18]'
                    : 'text-[#848075] hover:text-[#1c1b18]'
                }`}
              >
                홈
              </button>
              {route.view === 'dev-check' && (
                <>
                  <span className="text-[#b5b0a3]">/</span>
                  <span className="font-semibold text-[#1c1b18] whitespace-nowrap">
                    개발자 점검
                  </span>
                </>
              )}
              {route.view === 'client' && activeClient && (
                <>
                  <span className="text-[#b5b0a3]">/</span>
                  <button
                    type="button"
                    onClick={() =>
                      navigate({ view: 'client', clientId: activeClient.id, tab: 'dashboard' })
                    }
                    className="max-w-[140px] truncate text-[#57544c] hover:text-[#1c1b18] sm:max-w-[220px]"
                  >
                    {activeClient.name}
                  </button>
                  <span className="text-[#b5b0a3]">/</span>
                  <span className="font-semibold text-[#1c1b18] whitespace-nowrap">
                    {activeTabLabel}
                  </span>
                </>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <label className="flex items-center gap-1.5 text-xs text-[#57544c]">
              <span className="hidden sm:inline whitespace-nowrap">기준 월</span>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => {
                  if (e.target.value) setSelectedMonth(e.target.value);
                }}
                aria-label="기준 월 선택"
                className="rounded-[9px] border border-[#dfdcd2] bg-white px-2.5 py-1.5 font-mono text-xs text-[#1c1b18] outline-none focus:border-[#1f3a8a] tabular-nums"
              />
            </label>
          </div>
        </header>

        {/* Mobile Client Sub-nav */}
        {route.view === 'client' && activeClient && (
          <div className="no-print flex items-center gap-1 overflow-x-auto border-b border-[#e6e2d8] bg-white px-4 py-2 lg:hidden">
            {tabMeta.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() =>
                  navigate({ view: 'client', clientId: activeClient.id, tab: tab.id })
                }
                className={`inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  route.tab === tab.id
                    ? 'bg-[#eef2fb] text-[#1f3a8a]'
                    : 'text-[#57544c] hover:bg-[#f6f4ee]'
                }`}
              >
                {tab.icon}
                {tab.label}
              </button>
            ))}
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 px-4 py-6 sm:px-8 sm:py-8 space-y-5">
          {/* Persistent Run Progress Panel (visible across all routes) */}
          {bannerRun && (
            <div className="mx-auto max-w-[1180px]">
              <RunProgressPanel
                run={bannerRun}
                client={bannerClient}
                currentQuestionText={currentRunQText}
                currentTrial={currentRunTrial}
                onPause={handlePauseRun}
                onResume={handleResumeRun}
                onDismiss={() => setBannerRunId(null)}
              />
            </div>
          )}

          {loading ? (
            <div className="mx-auto max-w-[1160px] space-y-4">
              <div className="h-8 w-44 animate-pulse rounded-lg bg-[#ece9e0]" />
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-44 animate-pulse rounded-[12px] border border-[#e6e2d8] bg-white"
                  />
                ))}
              </div>
            </div>
          ) : route.view === 'dev-check' ? (
            <DevCheckView
              clients={clients}
              questions={questions}
              answers={answers}
              runs={runs}
              reports={reports}
            />
          ) : route.view === 'home' || !activeClient ? (
            <HomeView
              clients={clients}
              questions={questions}
              answers={answers}
              runs={runs}
              settings={settings}
              selectedMonth={selectedMonth}
              activeRunId={isAnyRunActive ? bannerRunId : null}
              onSelectClient={(id) =>
                navigate({ view: 'client', clientId: id, tab: 'dashboard' })
              }
              onOpenCreateClient={() => setCreateClientOpen(true)}
              onCreateSampleClient={handleCreateSampleClient}
              onResumeRun={handleResumeRun}
              onOpenBackupSettings={() => setGlobalSettingsOpen(true)}
            />
          ) : route.tab === 'dashboard' ? (
            <ClientDashboardView
              client={activeClient}
              questions={questions}
              answers={answers}
              selectedMonth={selectedMonth}
              isAnyRunActive={isAnyRunActive}
              onChangeMonth={setSelectedMonth}
              onRunMonth={(m) => void startOrResumeRun(activeClient, m)}
              onGoToSettings={() =>
                navigate({ view: 'client', clientId: activeClient.id, tab: 'settings' })
              }
              onInspectQuestionCell={(questionId, month) => {
                setRecordsFocus({ questionId, month });
                navigate({ view: 'client', clientId: activeClient.id, tab: 'records' });
              }}
            />
          ) : route.tab === 'records' ? (
            <RecordsView
              client={activeClient}
              questions={questions}
              answers={answers}
              selectedMonth={selectedMonth}
              initialFocus={recordsFocus}
              onClearInitialFocus={() => setRecordsFocus(null)}
              runningSingleKey={runningSingleKey}
              onRunSingleTrial={handleRequestSingleTrial}
              onNotify={showToast}
            />
          ) : route.tab === 'report' ? (
            <MonthlyReportView
              clients={clients}
              activeClient={activeClient}
              questions={questions}
              answers={answers}
              reports={reports}
              selectedMonth={selectedMonth}
              onChangeClient={(id) =>
                navigate({ view: 'client', clientId: id, tab: 'report' })
              }
              onChangeMonth={setSelectedMonth}
              onSaveReport={handleSaveReport}
            />
          ) : (
            <ClientSettingsView
              client={activeClient}
              questions={questions}
              answers={answers}
              selectedMonth={selectedMonth}
              runningSingleKey={runningSingleKey}
              onSaveClient={handleSaveClient}
              onDeleteClient={handleDeleteClient}
              onReevaluateClientAnswers={handleReevaluateClientAnswers}
              onAddQuestionsBulk={handleAddQuestionsBulk}
              onUpdateQuestionMeta={handleUpdateQuestionMeta}
              onReplaceQuestionTextAsNew={handleReplaceQuestionTextAsNew}
              onDeleteQuestion={handleDeleteQuestion}
              onRunSingleTrial={handleRequestSingleTrial}
            />
          )}
        </main>

        {/* Quiet Bottom Footer with Developer Check Shortcut */}
        <footer className="no-print border-t border-[#e6e2d8] bg-[#fbfaf6] px-4 py-3 text-xs text-[#848075] sm:px-8">
          <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-2">
            <span>로컬 브라우저(IndexedDB) 전용 저장 · 외부 공유 없음</span>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => setGlobalSettingsOpen(true)}
                className="hover:text-[#1c1b18] underline-offset-2 hover:underline"
              >
                백업 · 샘플 설정
              </button>
              <button
                type="button"
                onClick={() => navigate({ view: 'dev-check' })}
                className="font-medium text-[#57544c] hover:text-[#1f3a8a] underline-offset-2 hover:underline"
              >
                개발자 점검
              </button>
            </div>
          </div>
        </footer>
      </div>

      {/* Modals */}
      <ClientFormModal
        open={createClientOpen}
        defaultModel={settings.defaultModel}
        onClose={() => setCreateClientOpen(false)}
        onCreate={handleCreateClient}
      />

      <GlobalSettingsModal
        open={globalSettingsOpen}
        settings={settings}
        onClose={() => setGlobalSettingsOpen(false)}
        onSaveSettings={handleSaveGlobalSettings}
        onCreateSampleClient={handleCreateSampleClient}
        onReloadAll={loadAllData}
      />

      <ConfirmModal
        open={Boolean(pendingOverwrite)}
        title="기존 답변을 덮어쓸까요?"
        description={
          pendingOverwrite
            ? `${pendingOverwrite.month} (${pendingOverwrite.trial}회차)에 이미 저장된 답변이 있습니다.\n\n"${pendingOverwrite.question.text}"\n\n다시 물으면 기존 답변과 인용 목록이 새 응답으로 덮어씌워집니다.`
            : ''
        }
        confirmLabel="덮어쓰기 실행"
        onConfirm={() => {
          if (pendingOverwrite) {
            const { client, question, month, trial } = pendingOverwrite;
            setPendingOverwrite(null);
            void executeSingleTrial(client, question, month, trial);
          }
        }}
        onCancel={() => setPendingOverwrite(null)}
      />

      {toast && (
        <div
          role="status"
          className={`no-print fixed bottom-5 right-5 z-50 max-w-sm rounded-[10px] border px-4 py-3 text-sm shadow-sm ${
            toast.type === 'ok'
              ? 'border-[#d6d3c9] bg-white text-[#1c1b18]'
              : 'border-[#f5c2c2] bg-[#fef2f2] text-[#991b1b]'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <span className="leading-5">{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="mt-0.5 text-[#848075] hover:text-[#1c1b18]"
              aria-label="알림 닫기"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
