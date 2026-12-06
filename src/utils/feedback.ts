import type {ClientGameView} from '../engine/types.ts';

export type FeedbackCategory = 'bug' | 'suggestion' | 'gameplay';

export interface FeedbackDiagnostics {
  phase?: string;
  round?: number;
  mode?: string;
  playersCount?: number;
  viewport: string;
  standalonePwa: boolean;
}

export interface FeedbackSubmissionInput {
  category: FeedbackCategory;
  title: string;
  message: string;
  nickname: string;
  includeDiagnostics: boolean;
  diagnostics?: FeedbackDiagnostics;
}

export interface FeedbackRecord {
  id: string;
  category: FeedbackCategory;
  title: string;
  message: string;
  nickname: string;
  createdAt: number;
  deliveredVia: 'server' | 'endpoint' | 'local';
  diagnostics?: FeedbackDiagnostics;
}

export const GITHUB_REPO_ISSUES_URL =
  'https://github.com/emilianofeletti-design/tradimento_o_lealta/issues/new';

export const FEEDBACK_CATEGORIES: Record<
  FeedbackCategory,
  {label: string; shortLabel: string; githubLabel: string; placeholder: string}
> = {
  bug: {
    label: 'Segnala un Bug',
    shortLabel: 'Bug',
    githubLabel: 'bug',
    placeholder:
      'Descrivi cosa è successo, in quale fase della partita eri e cosa ti aspettavi accadesse...',
  },
  suggestion: {
    label: 'Consiglio o Idea',
    shortLabel: 'Consiglio',
    githubLabel: 'enhancement',
    placeholder:
      'Raccontaci una nuova funzione, un miglioramento grafico o una modifica che renderebbe il gioco migliore...',
  },
  gameplay: {
    label: 'PNG e Bilanciamento',
    shortLabel: 'Gameplay / PNG',
    githubLabel: 'gameplay',
    placeholder:
      'Segnala una frase strana di un PNG, una regola da bilanciare o un comportamento del Game Master...',
  },
};

const STORAGE_KEY = 'traditori_feedback_history_v1';
const MAX_LOCAL_HISTORY = 15;

export function buildDiagnostics(view?: ClientGameView | null): FeedbackDiagnostics {
  const viewport =
    typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'unknown';
  const standalonePwa =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as Navigator & {standalone?: boolean}).standalone));

  return {
    phase: view?.phase,
    round: view?.round,
    mode: view?.mode,
    playersCount: view?.players.length,
    viewport,
    standalonePwa,
  };
}

export function formatFeedbackMarkdown(input: {
  category: FeedbackCategory;
  title: string;
  message: string;
  nickname: string;
  diagnostics?: FeedbackDiagnostics;
}): string {
  const meta = FEEDBACK_CATEGORIES[input.category];
  const lines: string[] = [
    `### ${meta.label}`,
    '',
    input.title.trim() ? `**Oggetto:** ${input.title.trim()}` : '',
    input.nickname.trim() ? `**Giocatore:** ${input.nickname.trim()}` : '',
    '',
    '#### Descrizione',
    input.message.trim(),
  ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''));

  if (input.diagnostics) {
    const d = input.diagnostics;
    const contextParts: string[] = [];
    if (d.mode) contextParts.push(`Modalità: ${d.mode}`);
    if (d.phase) contextParts.push(`Fase: ${d.phase}`);
    if (typeof d.round === 'number') contextParts.push(`Giorno: ${d.round}`);
    if (typeof d.playersCount === 'number') contextParts.push(`Giocatori: ${d.playersCount}`);
    contextParts.push(`Schermo: ${d.viewport}`);
    contextParts.push(`PWA: ${d.standalonePwa ? 'Sì' : 'Browser'}`);

    lines.push('', '#### Contesto tecnico', `- ${contextParts.join('\n- ')}`);
  }

  return lines.join('\n').trim();
}

export function buildGitHubIssueUrl(input: {
  category: FeedbackCategory;
  title: string;
  message: string;
  nickname: string;
  diagnostics?: FeedbackDiagnostics;
}): string {
  const meta = FEEDBACK_CATEGORIES[input.category];
  const prefix =
    input.category === 'bug'
      ? '[Bug]'
      : input.category === 'gameplay'
        ? '[Gameplay]'
        : '[Consiglio]';
  const rawTitle = input.title.trim() || input.message.trim().slice(0, 64);
  const fullTitle = `${prefix} ${rawTitle}`.slice(0, 110);
  const body = formatFeedbackMarkdown(input).slice(0, 2600);

  const params = new URLSearchParams({
    title: fullTitle,
    body,
    labels: meta.githubLabel,
  });

  return `${GITHUB_REPO_ISSUES_URL}?${params.toString()}`;
}

export function buildMailtoUrl(input: {
  category: FeedbackCategory;
  title: string;
  message: string;
  nickname: string;
  diagnostics?: FeedbackDiagnostics;
}): string | null {
  const rawEmail = String(import.meta.env.VITE_FEEDBACK_EMAIL || '').trim();
  if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    return null;
  }
  const meta = FEEDBACK_CATEGORIES[input.category];
  const subject = `[Tradimento o Lealtà - ${meta.shortLabel}] ${input.title.trim() || 'Segnalazione'}`;
  const body = formatFeedbackMarkdown(input);
  const params = new URLSearchParams({subject, body});
  return `mailto:${rawEmail}?${params.toString()}`;
}

export function loadFeedbackHistory(): FeedbackRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is FeedbackRecord =>
          item &&
          typeof item.id === 'string' &&
          typeof item.message === 'string' &&
          typeof item.createdAt === 'number'
      )
      .slice(0, MAX_LOCAL_HISTORY);
  } catch {
    return [];
  }
}

function saveFeedbackHistory(record: FeedbackRecord): FeedbackRecord[] {
  const next = [record, ...loadFeedbackHistory().filter((r) => r.id !== record.id)].slice(
    0,
    MAX_LOCAL_HISTORY
  );
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

function getSafeCustomEndpoint(): string | null {
  const raw = String(import.meta.env.VITE_FEEDBACK_ENDPOINT || '').trim();
  if (!raw) return null;
  try {
    if (raw.startsWith('/')) return raw;
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export async function submitFeedback(input: FeedbackSubmissionInput): Promise<{
  record: FeedbackRecord;
  history: FeedbackRecord[];
  remoteSaved: boolean;
}> {
  const cleanTitle = input.title.trim().slice(0, 120);
  const cleanMessage = input.message.trim().slice(0, 2000);
  const cleanNickname = input.nickname.trim().slice(0, 40);
  const diagnostics = input.includeDiagnostics ? input.diagnostics : undefined;

  const payload = {
    category: input.category,
    title: cleanTitle,
    message: cleanMessage,
    nickname: cleanNickname || 'Anonimo',
    diagnostics,
  };

  let deliveredVia: FeedbackRecord['deliveredVia'] = 'local';
  const customEndpoint = getSafeCustomEndpoint();
  const targetUrl = customEndpoint || './api/feedback';

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (response.ok) {
        deliveredVia = customEndpoint ? 'endpoint' : 'server';
      }
    } catch {
      // Static hosting (GitHub Pages) or offline mode — fallback cleanly to local + GitHub Issue link
    } finally {
      window.clearTimeout(timer);
    }
  }

  const record: FeedbackRecord = {
    id: `fb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    category: input.category,
    title: cleanTitle,
    message: cleanMessage,
    nickname: cleanNickname,
    createdAt: Date.now(),
    deliveredVia,
    diagnostics,
  };

  const history = saveFeedbackHistory(record);
  return {
    record,
    history,
    remoteSaved: deliveredVia !== 'local',
  };
}
