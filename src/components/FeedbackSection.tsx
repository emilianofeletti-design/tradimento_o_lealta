import React, {useEffect, useMemo, useState} from 'react';
import {
  Bug,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Lightbulb,
  Mail,
  MessageSquarePlus,
  Send,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {ClientGameView} from '../engine/types.ts';
import {
  buildDiagnostics,
  buildGitHubIssueUrl,
  buildMailtoUrl,
  FEEDBACK_CATEGORIES,
  formatFeedbackMarkdown,
  loadFeedbackHistory,
  submitFeedback,
  type FeedbackCategory,
  type FeedbackRecord,
} from '../utils/feedback.ts';

interface FeedbackFormProps {
  defaultNickname?: string;
  gameView?: ClientGameView | null;
  compact?: boolean;
  onClose?: () => void;
}

const CATEGORY_ICONS: Record<FeedbackCategory, React.ComponentType<{className?: string}>> = {
  bug: Bug,
  suggestion: Lightbulb,
  gameplay: SlidersHorizontal,
};

export const FeedbackForm: React.FC<FeedbackFormProps> = ({
  defaultNickname = '',
  gameView = null,
  compact = false,
  onClose,
}) => {
  const [category, setCategory] = useState<FeedbackCategory>('bug');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [nickname, setNickname] = useState(defaultNickname);
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [lastSubmitted, setLastSubmitted] = useState<{
    record: FeedbackRecord;
    remoteSaved: boolean;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [history, setHistory] = useState<FeedbackRecord[]>(() => loadFeedbackHistory());
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    if (defaultNickname && !nickname) {
      setNickname(defaultNickname);
    }
  }, [defaultNickname, nickname]);

  const diagnostics = useMemo(() => buildDiagnostics(gameView), [gameView]);

  const diagnosticsSummary = useMemo(() => {
    const parts: string[] = [];
    if (diagnostics.mode) {
      parts.push(
        diagnostics.mode === 'SOLO_OFFLINE'
          ? 'Singolo Offline'
          : diagnostics.mode === 'PASS_AND_PLAY'
            ? 'Passa il Telefono'
            : 'Multiplayer'
      );
    }
    if (diagnostics.phase) parts.push(`Fase ${diagnostics.phase}`);
    if (typeof diagnostics.round === 'number' && diagnostics.round > 0) {
      parts.push(`Giorno ${diagnostics.round}`);
    }
    parts.push(`Schermo ${diagnostics.viewport}`);
    return parts.join(' · ');
  }, [diagnostics]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (trimmed.length < 5) {
      setValidationError('Scrivi almeno una breve frase (minimo 5 caratteri) per aiutarci a capire.');
      return;
    }

    setValidationError(null);
    setSubmitting(true);
    try {
      const result = await submitFeedback({
        category,
        title,
        message: trimmed,
        nickname,
        includeDiagnostics,
        diagnostics,
      });
      setLastSubmitted({record: result.record, remoteSaved: result.remoteSaved});
      setHistory(result.history);
      setTitle('');
      setMessage('');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyMarkdown = async (record: FeedbackRecord) => {
    try {
      const md = formatFeedbackMarkdown({
        category: record.category,
        title: record.title,
        message: record.message,
        nickname: record.nickname,
        diagnostics: record.diagnostics,
      });
      await navigator.clipboard.writeText(md);
      setCopiedId(record.id);
      window.setTimeout(() => setCopiedId((curr) => (curr === record.id ? null : curr)), 2200);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  const currentMeta = FEEDBACK_CATEGORIES[category];
  const submittedIssueUrl = lastSubmitted
    ? buildGitHubIssueUrl({
        category: lastSubmitted.record.category,
        title: lastSubmitted.record.title,
        message: lastSubmitted.record.message,
        nickname: lastSubmitted.record.nickname,
        diagnostics: lastSubmitted.record.diagnostics,
      })
    : null;
  const submittedMailtoUrl = lastSubmitted
    ? buildMailtoUrl({
        category: lastSubmitted.record.category,
        title: lastSubmitted.record.title,
        message: lastSubmitted.record.message,
        nickname: lastSubmitted.record.nickname,
        diagnostics: lastSubmitted.record.diagnostics,
      })
    : null;

  return (
    <div className="space-y-5">
      {lastSubmitted ? (
        <div className="rounded-xl border border-[#4DA37A]/35 bg-[#121916] p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-[#AEE5C8]">
                {lastSubmitted.remoteSaved
                  ? 'Segnalazione inviata con successo'
                  : 'Segnalazione salvata — pronta per l’invio allo sviluppatore'}
              </p>
              <p className="mt-1 text-xs text-[#C4C7CE] leading-relaxed">
                {lastSubmitted.remoteSaved
                  ? 'Grazie per il contributo! Il tuo messaggio è stato registrato. Se vuoi seguirne gli aggiornamenti pubblici, puoi aprirlo anche su GitHub Issues.'
                  : 'Questa versione gira in modalità statica o offline: il report è stato salvato sul dispositivo e già formattato. Inviacelo in un clic su GitHub Issues oppure copialo.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {submittedIssueUrl && (
              <a
                href={submittedIssueUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#C9A45C] text-[#0E1012] text-xs sm:text-sm font-semibold hover:bg-[#D6B46E] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Invia su GitHub Issues</span>
              </a>
            )}

            {submittedMailtoUrl && (
              <a
                href={submittedMailtoUrl}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-white/12 bg-[#1B2026] text-xs sm:text-sm font-medium text-[#ECECE8] hover:bg-[#232931] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Mail className="w-4 h-4" />
                <span>Invia via Email</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => handleCopyMarkdown(lastSubmitted.record)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-white/12 bg-[#1B2026] text-xs sm:text-sm font-medium text-[#ECECE8] hover:bg-[#232931] inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
            >
              {copiedId === lastSubmitted.record.id ? (
                <>
                  <Check className="w-4 h-4 text-[#4DA37A]" />
                  <span>Report copiato</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>Copia report</span>
                </>
              )}
            </button>
          </div>

          <div className="pt-3 border-t border-white/8 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setLastSubmitted(null)}
              className="min-h-[38px] text-xs font-medium text-[#E9D39D] hover:text-white transition-colors cursor-pointer"
            >
              Scrivi un’altra segnalazione
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] text-xs text-[#A2A7B0] hover:text-white transition-colors cursor-pointer"
              >
                Torna alla partita
              </button>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Interactive Category Selector */}
          <div>
            <span className="block text-xs font-medium text-[#A2A7B0] mb-1.5">
              Tipo di messaggio
            </span>
            <div
              role="radiogroup"
              aria-label="Tipo di segnalazione"
              className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#0E1012] border border-white/8"
            >
              {(Object.keys(FEEDBACK_CATEGORIES) as FeedbackCategory[]).map((catKey) => {
                const Icon = CATEGORY_ICONS[catKey];
                const active = category === catKey;
                return (
                  <button
                    key={catKey}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setCategory(catKey)}
                    className={`min-h-[44px] px-2 py-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap truncate cursor-pointer ${
                      active
                        ? 'bg-[#22262D] text-[#F4F3EE]'
                        : 'text-[#8E949E] hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{FEEDBACK_CATEGORIES[catKey].shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className={`grid grid-cols-1 ${compact ? '' : 'sm:grid-cols-2'} gap-3.5`}>
            <div>
              <label
                htmlFor="feedback-title"
                className="block text-xs font-medium text-[#A2A7B0] mb-1.5"
              >
                Titolo breve (opzionale)
              </label>
              <input
                id="feedback-title"
                type="text"
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  category === 'bug'
                    ? 'Es. Schermata voto non scorre su mobile'
                    : category === 'gameplay'
                      ? 'Es. Il PNG Analista accusa troppo presto'
                      : 'Es. Aggiungere timer personalizzato'
                }
                className="w-full min-h-[46px] rounded-xl border border-white/12 bg-[#0E1012] px-3.5 text-base sm:text-sm text-white placeholder-[#5D636E] focus:outline-none focus:border-[#C9A45C] transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="feedback-nickname"
                className="block text-xs font-medium text-[#A2A7B0] mb-1.5"
              >
                Il tuo nome (opzionale)
              </label>
              <input
                id="feedback-nickname"
                type="text"
                maxLength={40}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="Anonimo"
                className="w-full min-h-[46px] rounded-xl border border-white/12 bg-[#0E1012] px-3.5 text-base sm:text-sm text-white placeholder-[#5D636E] focus:outline-none focus:border-[#C9A45C] transition-colors"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="feedback-message"
                className="block text-xs font-medium text-[#A2A7B0]"
              >
                Consiglio o descrizione del bug
              </label>
              <span className="font-mono text-[11px] text-[#7B818C] tabular-nums">
                {message.length}/1500
              </span>
            </div>
            <textarea
              id="feedback-message"
              required
              rows={compact ? 4 : 4}
              maxLength={1500}
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder={currentMeta.placeholder}
              className="w-full rounded-xl border border-white/12 bg-[#0E1012] px-3.5 py-3 text-base sm:text-sm text-white placeholder-[#5D636E] focus:outline-none focus:border-[#C9A45C] transition-colors resize-y leading-relaxed"
            />
          </div>

          {/* Transparent opt-in technical context */}
          <label className="flex items-start gap-2.5 text-xs text-[#A2A7B0] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeDiagnostics}
              onChange={(e) => setIncludeDiagnostics(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#C9A45C] shrink-0 cursor-pointer"
            />
            <span className="leading-relaxed">
              Allega contesto tecnico utile al debug{' '}
              <span className="text-[#7B818C]">({diagnosticsSummary})</span>
            </span>
          </label>

          {validationError && (
            <div
              role="alert"
              className="rounded-xl border border-[#C94A4A]/40 bg-[#C94A4A]/10 px-3.5 py-2.5 text-xs text-[#F2A7A7]"
            >
              {validationError}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-[#D6B46E] active:scale-[0.99] disabled:opacity-55 transition-all whitespace-nowrap cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? 'Invio in corso...' : 'Invia segnalazione'}</span>
            </button>

            <p className="text-xs text-[#7B818C]">
              100% gratuito · Nessun dato personale salvato
            </p>
          </div>
        </form>
      )}

      {/* Local submitted feedback history */}
      {history.length > 0 && (
        <div className="pt-4 border-t border-white/8">
          <button
            type="button"
            onClick={() => setShowHistory((prev) => !prev)}
            className="min-h-[38px] w-full flex items-center justify-between text-xs text-[#A2A7B0] hover:text-white transition-colors cursor-pointer"
          >
            <span>Le tue segnalazioni recenti ({history.length})</span>
            {showHistory ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showHistory && (
            <ul className="mt-3 divide-y divide-white/6">
              {history.slice(0, 5).map((item) => {
                const dateLabel = new Date(item.createdAt).toLocaleDateString('it-IT', {
                  day: '2-digit',
                  month: 'short',
                });
                const issueHref = buildGitHubIssueUrl({
                  category: item.category,
                  title: item.title,
                  message: item.message,
                  nickname: item.nickname,
                  diagnostics: item.diagnostics,
                });
                return (
                  <li key={item.id} className="py-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs text-[#8E949E]">
                      <span>
                        {FEEDBACK_CATEGORIES[item.category].shortLabel} · {dateLabel} ·{' '}
                        {item.deliveredVia === 'local' ? 'Salvato sul dispositivo' : 'Inviato'}
                      </span>
                      <div className="flex items-center gap-3 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyMarkdown(item)}
                          className="text-[#C4C7CE] hover:text-white transition-colors cursor-pointer"
                        >
                          {copiedId === item.id ? 'Copiato' : 'Copia'}
                        </button>
                        <a
                          href={issueHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#E9D39D] hover:text-white transition-colors"
                        >
                          GitHub
                        </a>
                      </div>
                    </div>
                    {item.title && (
                      <p className="text-xs font-medium text-[#ECECE8]">{item.title}</p>
                    )}
                    <p className="text-xs text-[#A2A7B0] line-clamp-2 leading-relaxed">
                      {item.message}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

interface FeedbackModalProps {
  open: boolean;
  onClose: () => void;
  defaultNickname?: string;
  gameView?: ClientGameView | null;
}

export const FeedbackModal: React.FC<FeedbackModalProps> = ({
  open,
  onClose,
  defaultNickname,
  gameView,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-xl max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-white/12 bg-[#15181C] text-[#ECECE8] shadow-2xl pb-safe">
        {/* Mobile bottom-sheet grab handle */}
        <div className="sm:hidden flex justify-center pt-3 pb-1">
          <div className="w-10 h-1.5 rounded-full bg-white/15" />
        </div>

        <div className="px-5 sm:px-6 pt-3 sm:pt-5 pb-4 border-b border-white/8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <MessageSquarePlus className="w-5 h-5 text-[#C9A45C] shrink-0" />
            <div className="min-w-0">
              <h2
                id="feedback-modal-title"
                className="font-display text-lg font-semibold text-[#F4F3EE] truncate"
              >
                Consigli e Segnalazione Bug
              </h2>
              <p className="text-xs text-[#8E949E]">
                Aiutaci a migliorare Tradimento o Lealtà senza lasciare la partita
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi finestra feedback"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/6 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6">
          <FeedbackForm
            defaultNickname={defaultNickname}
            gameView={gameView}
            compact
            onClose={onClose}
          />
        </div>
      </div>
    </div>
  );
};
