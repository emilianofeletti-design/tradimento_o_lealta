import React, {useEffect, useState} from 'react';
import {
  Activity,
  ArrowLeft,
  Bell,
  BellOff,
  BookOpen,
  LayoutGrid,
  MessageSquare,
  MessageSquarePlus,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  ClientGameView,
  FireChoice,
  MissionStance,
  TacticalIntent,
} from '../engine/types.ts';
import {ChatPanel} from './ChatPanel.tsx';
import {DossierPanel} from './DossierPanel.tsx';
import {FeedbackModal} from './FeedbackSection.tsx';
import {TacticalActionPanel} from './TacticalActionPanel.tsx';

interface GameBoardProps {
  view: ClientGameView;
  wsStatus: 'IDLE' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING';
  pushPermission: NotificationPermission;
  soundEnabled: boolean;
  onRequestPush: () => void;
  onToggleSound: () => void;
  onLeave: () => void;
  onRestartToLobby: () => void;
  onAction: (
    action:
      | {type: 'CONFIRM_READY'}
      | {type: 'MISSION_STANCE'; stance: MissionStance}
      | {type: 'MINI_GAME_SUBMIT'; won: boolean; answer?: string}
      | {type: 'BANISHMENT_VOTE'; targetId: string}
      | {type: 'NIGHT_ACTION'; targetId: string; mode?: 'MURDER' | 'RECRUIT'}
      | {type: 'FIRE_CHOICE'; choice: FireChoice}
      | {type: 'FORCE_ADVANCE'}
  ) => void;
  onSendChat: (
    text: string,
    channel: 'PUBLIC' | 'TRAITORS',
    tactical?: {intent: TacticalIntent; targetId: string}
  ) => void;
  onSendWhisper: (receiverId: string, text: string) => void;
}

type MobileTab = 'TABLE' | 'CHAT' | 'DOSSIER' | 'CHRONICLE';

export const GameBoard: React.FC<GameBoardProps> = ({
  view,
  wsStatus,
  pushPermission,
  soundEnabled,
  onRequestPush,
  onToggleSound,
  onLeave,
  onRestartToLobby,
  onAction,
  onSendChat,
  onSendWhisper,
}) => {
  const [mobileTab, setMobileTab] = useState<MobileTab>('TABLE');
  const [unreadChat, setUnreadChat] = useState(0);
  const [lastSeenChatCount, setLastSeenChatCount] = useState(view.chat.length + (view.whispers?.length ?? 0));
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const me = view.players.find((p) => p.id === view.meId);

  useEffect(() => {
    const totalMsgs = view.chat.length + (view.whispers?.length ?? 0);
    if (mobileTab === 'CHAT') {
      setUnreadChat(0);
      setLastSeenChatCount(totalMsgs);
    } else if (totalMsgs > lastSeenChatCount) {
      setUnreadChat(totalMsgs - lastSeenChatCount);
    }
  }, [view.chat.length, view.whispers?.length, mobileTab, lastSeenChatCount]);

  // Bring user back to TABLE on critical secret action phases on mobile
  useEffect(() => {
    if (
      view.phase === 'MISSION' ||
      view.phase === 'MINI_GAME' ||
      view.phase === 'BANISHMENT_VOTE' ||
      view.phase === 'NIGHT_CONCLAVE' ||
      view.phase === 'FIRE_OF_TRUTH' ||
      view.phase === 'GAME_OVER'
    ) {
      setMobileTab('TABLE');
    }
  }, [view.phase, view.round]);

  return (
    <div className="min-h-screen bg-transparent text-[#ECECE8] pb-20 lg:pb-6">
      {/* Compact 48px Sticky Top Bar (leaves >85% viewport height on mobile) */}
      <header className="sticky top-0 z-30 h-12 border-b border-white/8 bg-[#0E1012]/82 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-full flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onLeave}
              aria-label="Esci dalla partita"
              className="min-h-[40px] min-w-[40px] -ml-1.5 flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#F4F3EE] truncate">
                {view.mode === 'SOLO_OFFLINE' ? 'Singolo Offline' : `Stanza ${view.roomCode}`}
                <span className="text-[#7B818C] font-normal"> · G{view.round}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="text-right">
              <span className="font-mono text-xs sm:text-sm font-semibold text-[#E9D39D] tabular-nums">
                €{view.prizePot.toLocaleString('it-IT')}
              </span>
              {view.mode === 'MULTIPLAYER' && wsStatus === 'RECONNECTING' && (
                <span className="ml-2 text-[11px] text-[#F09A9A]">Riconnessione...</span>
              )}
            </div>

            <button
              type="button"
              onClick={onRequestPush}
              aria-label="Notifiche push"
              title={pushPermission === 'granted' ? 'Notifiche attive' : 'Attiva notifiche turno'}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white cursor-pointer"
            >
              {pushPermission === 'granted' ? (
                <Bell className="w-4 h-4 text-[#4DA37A]" />
              ) : (
                <BellOff className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={onToggleSound}
              aria-label="Audio tattico"
              title={soundEnabled ? 'Disattiva audio' : 'Attiva audio'}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white cursor-pointer"
            >
              {soundEnabled ? (
                <Volume2 className="w-4 h-4 text-[#C9A45C]" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setFeedbackOpen(true)}
              aria-label="Invia consiglio o segnala bug"
              title="Invia consiglio o segnala bug"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-[#E9D39D] transition-colors cursor-pointer"
            >
              <MessageSquarePlus className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content: Single active tab on Mobile, 3-column tactical command on Desktop */}
      <main className="max-w-7xl mx-auto px-3 sm:px-6 pt-4 lg:pt-5">
        {/* Mobile Viewport (< lg) */}
        <div className="lg:hidden">
          {mobileTab === 'TABLE' && (
            <TacticalActionPanel
              view={view}
              onAction={onAction}
              onRestartToLobby={onRestartToLobby}
              onSwitchToChat={() => setMobileTab('CHAT')}
            />
          )}
          {mobileTab === 'CHAT' && (
            <ChatPanel view={view} onSendChat={onSendChat} onSendWhisper={onSendWhisper} />
          )}
          {mobileTab === 'DOSSIER' && <DossierPanel view={view} initialSection="MATRIX" />}
          {mobileTab === 'CHRONICLE' && <DossierPanel view={view} initialSection="CHRONICLE" />}
        </div>

        {/* Desktop 3-Column Tactical Layout (>= lg) */}
        <div className="hidden lg:grid lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-4">
            <TacticalActionPanel
              view={view}
              onAction={onAction}
              onRestartToLobby={onRestartToLobby}
            />
          </section>

          <section className="lg:col-span-5">
            <ChatPanel view={view} onSendChat={onSendChat} onSendWhisper={onSendWhisper} />
          </section>

          <aside className="lg:col-span-3">
            <DossierPanel view={view} initialSection="MATRIX" />
          </aside>
        </div>
      </main>

      {/* Mobile Fixed Thumb-Zone Bottom Tab Bar (56px height) */}
      <nav
        aria-label="Navigazione partita"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-white/10 bg-[#0E1012]/94 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-4 h-14">
          {(
            [
              {id: 'TABLE', label: 'Tavolo', icon: LayoutGrid},
              {id: 'CHAT', label: 'Chat', icon: MessageSquare, badge: unreadChat},
              {id: 'DOSSIER', label: 'Dossier', icon: Activity},
              {id: 'CHRONICLE', label: 'Cronaca', icon: BookOpen},
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = mobileTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setMobileTab(item.id)}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors relative cursor-pointer ${
                  active ? 'text-[#E9D39D]' : 'text-[#848A95]'
                }`}
              >
                <div className="relative">
                  <Icon className="w-5 h-5" />
                  {'badge' in item && item.badge > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#C94A4A] text-[10px] font-mono font-semibold text-white flex items-center justify-center tabular-nums">
                      {item.badge > 9 ? '9+' : item.badge}
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-medium tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
      <FeedbackModal
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        defaultNickname={me?.name}
        gameView={view}
      />
    </div>
  );
};
