import React, {useState} from 'react';
import {Download, WifiOff, X} from 'lucide-react';
import type {TacticalToast} from '../hooks/useNotifications.ts';
import {useOnlineStatus, usePWAInstall} from '../hooks/usePWAInstall.ts';

export const PWAInstallButton: React.FC<{compact?: boolean}> = ({compact = false}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg border border-[#C9A45C]/40 bg-[#C9A45C]/12 text-[#E9D39D] hover:bg-[#C9A45C]/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'min-h-[40px] px-2.5 sm:px-3 py-1.5 text-xs font-medium' : 'min-h-[44px] px-4 py-2 text-sm font-medium'
        }`}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>
          Installa<span className="hidden sm:inline"> App</span>
        </span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg border border-white/15 bg-white/5 text-[#ECECE8] hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            compact ? 'min-h-[40px] px-2.5 sm:px-3 py-1.5 text-xs font-medium' : 'min-h-[44px] px-4 py-2 text-sm font-medium'
          }`}
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>
            Installa<span className="hidden sm:inline"> su iOS</span>
          </span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl border border-white/12 bg-[#171A1E] p-6 shadow-2xl">
              <div className="flex items-center justify-between gap-4">
                <h3 className="font-display text-lg font-semibold text-[#ECECE8]">
                  Installa su iPhone o iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Chiudi guida"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm text-[#C4C7CE] leading-relaxed list-decimal list-inside">
                <li>
                  Tocca il pulsante <strong className="text-white">Condividi</strong> nella barra di
                  Safari.
                </li>
                <li>
                  Scorri e seleziona <strong className="text-white">Aggiungi alla schermata Home</strong>.
                </li>
                <li>Avvia Tradimento o Lealtà a schermo intero, anche in modalità offline.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full min-h-[44px] rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm hover:bg-[#D6B46E] transition-colors cursor-pointer"
              >
                Ho capito
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed top-[calc(3.5rem+env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-1.5rem)] flex items-center gap-2 rounded-lg border border-[#C9A45C]/40 bg-[#1B1E23]/95 backdrop-blur-md px-3 py-2 text-xs font-medium text-[#E9D39D] shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span className="truncate">Modalità Offline · Gioco singolo pronto</span>
    </div>
  );
};

export const NotificationToastStack: React.FC<{
  toasts: TacticalToast[];
  onDismiss: (id: string) => void;
}> = ({toasts, onDismiss}) => {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-[calc(3.5rem+env(safe-area-inset-top))] left-3 right-3 sm:left-auto sm:right-5 sm:top-5 sm:w-96 z-50 flex flex-col gap-2 pointer-events-none"
    >
      {toasts.map((toast) => {
        const borderClass =
          toast.tone === 'danger'
            ? 'border-[#C94A4A]/50'
            : toast.tone === 'emerald'
              ? 'border-[#4DA37A]/50'
              : 'border-[#C9A45C]/45';
        const titleClass =
          toast.tone === 'danger'
            ? 'text-[#F09A9A]'
            : toast.tone === 'emerald'
              ? 'text-[#8FD1AE]'
              : 'text-[#E9D39D]';

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto rounded-xl border ${borderClass} bg-[#15181C]/95 backdrop-blur-md px-4 py-3 shadow-2xl flex items-start justify-between gap-3 transition-all`}
          >
            <div className="min-w-0">
              <p className={`text-xs font-semibold tracking-wide ${titleClass}`}>{toast.title}</p>
              <p className="mt-0.5 text-sm text-[#ECECE8] leading-snug">{toast.body}</p>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Chiudi notifica"
              className="min-h-[32px] min-w-[32px] -mr-1 -mt-1 flex items-center justify-center rounded-md text-[#8A8F99] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
