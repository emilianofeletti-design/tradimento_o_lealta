import {useCallback, useEffect, useState} from 'react';

export interface TacticalToast {
  id: string;
  title: string;
  body: string;
  tone?: 'gold' | 'danger' | 'emerald' | 'neutral';
}

function playTacticalChime(tone: TacticalToast['tone'] = 'gold') {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const baseFreq = tone === 'danger' ? 293.66 : tone === 'emerald' ? 523.25 : 440;
    osc.frequency.setValueAtTime(baseFreq, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.12, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch {
    // Ignore audio context autoplay restrictions silently
  }
}

export function useNotifications() {
  const [permission, setPermission] = useState<NotificationPermission>(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return Notification.permission;
    }
    return 'denied';
  });
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return localStorage.getItem('traditori_sound') !== 'off';
  });
  const [toasts, setToasts] = useState<TacticalToast[]>([]);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      localStorage.setItem('traditori_sound', next ? 'on' : 'off');
      return next;
    });
  }, []);

  const requestPushPermission = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'denied';
    try {
      const res = await Notification.requestPermission();
      setPermission(res);
      return res;
    } catch {
      return 'denied';
    }
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notifyTurn = useCallback(
    (title: string, body: string, tone: TacticalToast['tone'] = 'gold') => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-2), {id, title, body, tone}]);

      if (soundEnabled) {
        playTacticalChime(tone);
      }

      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(tone === 'danger' ? [45, 35, 45] : 30);
        } catch {
          // Vibration optional
        }
      }

      // Native OS / Push notification when granted
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        document.visibilityState !== 'visible'
      ) {
        const iconUrl = typeof window !== 'undefined' ? new URL('pwa-192x192.png', window.location.href).href : './pwa-192x192.png';
        try {
          new Notification(`Tradimento o Lealtà — ${title}`, {
            body,
            icon: iconUrl,
            badge: iconUrl,
            tag: 'tradimento-turn',
          });
        } catch {
          // Some mobile browsers require ServiceWorkerRegistration.showNotification
          if ('serviceWorker' in navigator) {
            navigator.serviceWorker.ready
              .then((reg) =>
                reg.showNotification(`Tradimento o Lealtà — ${title}`, {
                  body,
                  icon: iconUrl,
                  tag: 'tradimento-turn',
                })
              )
              .catch(() => {});
          }
        }
      }

      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4800);
    },
    [soundEnabled]
  );

  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPermission(Notification.permission);
    }
  }, []);

  return {
    permission,
    soundEnabled,
    toasts,
    toggleSound,
    requestPushPermission,
    notifyTurn,
    dismissToast,
  };
}
