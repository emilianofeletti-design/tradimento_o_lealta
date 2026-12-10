import React, {useCallback, useEffect, useState} from 'react';
import {
  Activity,
  ArrowLeft,
  Bell,
  BellOff,
  BookOpen,
  Eye,
  LayoutGrid,
  Lock,
  MessageSquare,
  MessageSquarePlus,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  ClientGameView,
  FireChoice,
  MissionStance,
  TacticalIntent,
} from '../engine/types.ts';
import type {HandoffTarget} from '../hooks/useGameSession.ts';
import {ChatPanel, type ChatChannel} from './ChatPanel.tsx';
import {DossierPanel} from './DossierPanel.tsx';
import {FeedbackModal} from './FeedbackSection.tsx';
import {PlayerAvatar} from './PlayerAvatar.tsx';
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
  handoffLocked?: boolean;
  handoffTarget?: HandoffTarget | null;
  onUnlockHandoff?: () => void;
  onSwitchLocalViewer?: (targetId: string, lockPrivacy?: boolean) => void;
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
  handoffLocked = false,
  handoffTarget = null,
  onUnlockHandoff,
  onSwitchLocalViewer,
}) => {
  const [mobileTab, setMobileTab] = useState<MobileTab>('TABLE');
  const [chatChannel, setChatChannel] = useState<ChatChannel>('PUBLIC');
  const [whisperPartnerId, setWhisperPartnerId] = useState<string>(
    () => view.players.find((p) => p.alive && p.id !== view.meId)?.id ?? ''
  );
  const [unreadChat, setUnreadChat] = useState(0);
  const [lastSeenChatCount, setLastSeenChatCount] = useState(
    view.chat.length + (view.whispers?.length ?? 0)
  );
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const me = view.players.find((p) => p.id === view.meId);
  const isAlive = Boolean(me?.alive);
  const isTraitor = view.myRole === 'TRAITOR';
  const isPassAndPlay = view.mode === 'PASS_AND_PLAY';
  const isSharedTablePhase =
    view.phase === 'ROUND_TABLE' ||
    view.phase === 'BANISHMENT_REVEAL' ||
    view.phase === 'BREAKFAST_REVEAL';
  const aliveHumans = view.players.filter((p) => !p.isBot && p.alive);

  // Keep selected whisper partner valid only if currently selected player is missing or eliminated
  useEffect(() => {
    const stillValid = view.players.some(
      (p) => p.id === whisperPartnerId && p.alive && p.id !== view.meId
    );
    if (!stillValid) {
      const firstAlive = view.players.find((p) => p.alive && p.id !== view.meId);
      setWhisperPartnerId(firstAlive?.id ?? '');
    }
  }, [view.players, view.meId, whisperPartnerId]);

  // Keep channel valid if player is not a Traitor
  useEffect(() => {
    if (!isTraitor && chatChannel === 'TRAITORS') {
      setChatChannel('PUBLIC');
    }
  }, [isTraitor, chatChannel]);

  // Whether the player currently has an urgent secret/phase action waiting on the Table tab
  const needsTableAction =
    isAlive &&
    !view.myCurrentAction &&
    (view.phase === 'ROLE_REVEAL' ||
      view.phase === 'MISSION' ||
      view.phase === 'MINI_GAME' ||
      view.phase === 'BANISHMENT_VOTE' ||
      view.phase === 'NIGHT_CONCLAVE' ||
      view.phase === 'FIRE_OF_TRUTH');

  const eavesdropCount = view.dossier.eavesdrops?.length ?? 0;

  useEffect(() => {
    const totalMsgs = view.chat.length + (view.whispers?.length ?? 0);
    if (mobileTab === 'CHAT' || totalMsgs < lastSeenChatCount) {
      setUnreadChat(0);
      setLastSeenChatCount(totalMsgs);
    } else if (totalMsgs > lastSeenChatCount) {
      setUnreadChat(totalMsgs - lastSeenChatCount);
    }
  }, [view.chat.length, view.whispers?.length, mobileTab, lastSeenChatCount]);

  // Bring user back to TABLE on critical secret action phases on mobile and reset channel on fresh match
  useEffect(() => {
    if (view.phase === 'ROLE_REVEAL' && view.round <= 1) {
      setChatChannel('PUBLIC');
    }
    if (
      view.phase === 'ROLE_REVEAL' ||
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

  const handleSelectChannel = useCallback(
    (nextChannel: ChatChannel) => {
      if (nextChannel === 'TRAITORS' && !isTraitor) {
        setChatChannel('PUBLIC');
        return;
      }
      setChatChannel(nextChannel);
    },
    [isTraitor]
  );

  const openChatChannel = useCallback(
    (channel: ChatChannel, partnerId?: string) => {
      handleSelectChannel(channel);
      if (partnerId) {
        setWhisperPartnerId(partnerId);
      }
      setMobileTab('CHAT');
    },
    [handleSelectChannel]
  );

  return (
    <div className="h-[100dvh] lg:h-auto lg:min-h-screen flex flex-col lg:block overflow-hidden lg:overflow-visible bg-transparent text-[#ECECE8]">
      {/* Compact Sticky/Docked Top Bar — pt-safe on outer header, fixed h-12 on inner row so safe-area never squishes buttons */}
      <header className="shrink-0 lg:sticky lg:top-0 z-30 border-b border-white/8 bg-[#0E1012]/90 backdrop-blur-md pt-safe">
        <div className="max-w-7xl mx-auto px-2 sm:px-6 h-12 flex items-center justify-between gap-1.5 sm:gap-2">
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={onLeave}
              aria-label="Esci dalla partita"
              className="min-h-[44px] min-w-[42px] -ml-1 flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-[#F4F3EE] truncate">
                {view.storyArc
                  ? view.storyArc.title
                  : view.mode === 'SOLO_OFFLINE'
                    ? 'Singolo Offline'
                    : view.mode === 'PASS_AND_PLAY'
                      ? 'Tavolo Locale'
                      : `Stanza ${view.roomCode}`}
                <span className="text-[#8E949E] font-normal"> · G{view.round}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-0.5 sm:gap-2 shrink-0">
            <div className="text-right pr-1 sm:pr-2">
              <span className="font-mono text-xs sm:text-sm font-semibold text-[#E9D39D] tabular-nums whitespace-nowrap">
                €{view.prizePot.toLocaleString('it-IT')}
              </span>
              {view.mode === 'MULTIPLAYER' && wsStatus === 'RECONNECTING' && (
                <span className="ml-1 text-[10px] text-[#F09A9A]">Riconn...</span>
              )}
            </div>

            <button
              type="button"
              onClick={onRequestPush}
              aria-label="Notifiche push"
              title={pushPermission === 'granted' ? 'Notifiche attive' : 'Attiva notifiche turno'}
              className="min-h-[44px] min-w-[38px] sm:min-w-[44px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white cursor-pointer"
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
              className="min-h-[44px] min-w-[38px] sm:min-w-[44px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white cursor-pointer"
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
              className="min-h-[44px] min-w-[38px] sm:min-w-[44px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-[#E9D39D] transition-colors cursor-pointer"
            >
              <MessageSquarePlus className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Pass-and-Play Local Viewer Bar on Shared Table Phases */}
      {isPassAndPlay && view.phase !== 'GAME_OVER' && onSwitchLocalViewer && isSharedTablePhase && (
        <div className="shrink-0 border-b border-white/8 bg-[#121519]/95 px-2 sm:px-6 py-2">
          <div className="max-w-7xl mx-auto flex items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={() => onSwitchLocalViewer('__PUBLIC_TABLE__', false)}
              className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                !me
                  ? 'border-[#C9A45C] bg-[#C9A45C]/18 text-[#E9D39D]'
                  : 'border-white/10 bg-[#181B21] text-[#A2A7B0] hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Tavolo Pubblico</span>
            </button>
            <span className="text-[11px] text-[#69707C] px-1 shrink-0">Privato:</span>
            {aliveHumans.map((p) => {
              const active = view.meId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSwitchLocalViewer(p.id, true)}
                  className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-[#C9A45C] bg-[#242830] text-white'
                      : 'border-white/10 bg-[#181B21] text-[#A2A7B0] hover:text-white'
                  }`}
                >
                  <PlayerAvatar
                    avatarId={p.avatarId}
                    initials={p.initials}
                    accentHex={p.accentHex}
                    name={p.name}
                    size="xs"
                  />
                  <span>{p.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Content: Flex-1 scroll container on Mobile (never overlapped by top or bottom bar), 3-column grid on Desktop */}
      <main
        className={`flex-1 min-h-0 w-full max-w-7xl mx-auto lg:flex-none lg:overflow-visible ${
          mobileTab === 'CHAT'
            ? 'flex flex-col overflow-hidden p-2 sm:px-6 lg:block lg:pt-5 lg:pb-6'
            : 'overflow-y-auto px-3 pt-3 pb-6 sm:px-6 lg:pt-5 lg:pb-6'
        }`}
      >
        {/* Mobile Viewport (< lg) */}
        <div
          className={`lg:hidden ${
            mobileTab === 'CHAT' ? 'flex-1 min-h-0 flex flex-col' : 'block'
          }`}
        >
          {mobileTab === 'TABLE' && (
            <TacticalActionPanel
              view={view}
              onAction={onAction}
              onRestartToLobby={onRestartToLobby}
              onSwitchToChat={(ch, partnerId) => openChatChannel(ch ?? 'PUBLIC', partnerId)}
            />
          )}
          {mobileTab === 'CHAT' && (
            <ChatPanel
              view={view}
              channel={chatChannel}
              onChangeChannel={handleSelectChannel}
              whisperPartnerId={whisperPartnerId}
              onChangeWhisperPartnerId={setWhisperPartnerId}
              onSendChat={onSendChat}
              onSendWhisper={onSendWhisper}
              onReturnToTable={() => setMobileTab('TABLE')}
              onQuickAdvancePhase={
                (isAlive || isPassAndPlay) && view.phase === 'ROUND_TABLE' && !view.myCurrentAction
                  ? () => onAction({type: 'CONFIRM_READY'})
                  : undefined
              }
            />
          )}
          {mobileTab === 'DOSSIER' && (
            <DossierPanel
              view={view}
              initialSection="MATRIX"
              mobileCompactMode="DOSSIER"
              onWhisperPlayer={(playerId) => openChatChannel('WHISPERS', playerId)}
            />
          )}
          {mobileTab === 'CHRONICLE' && (
            <DossierPanel view={view} initialSection="CHRONICLE" mobileCompactMode="CHRONICLE" />
          )}
        </div>

        {/* Desktop 3-Column Tactical Layout (>= lg) */}
        <div className="hidden lg:grid lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-4">
            <TacticalActionPanel
              view={view}
              onAction={onAction}
              onRestartToLobby={onRestartToLobby}
              onSwitchToChat={(ch, partnerId) => openChatChannel(ch ?? 'PUBLIC', partnerId)}
            />
          </section>

          <section className="lg:col-span-5">
            <ChatPanel
              view={view}
              channel={chatChannel}
              onChangeChannel={handleSelectChannel}
              whisperPartnerId={whisperPartnerId}
              onChangeWhisperPartnerId={setWhisperPartnerId}
              onSendChat={onSendChat}
              onSendWhisper={onSendWhisper}
            />
          </section>

          <aside className="lg:col-span-3">
            <DossierPanel
              view={view}
              initialSection="MATRIX"
              onWhisperPlayer={(playerId) => openChatChannel('WHISPERS', playerId)}
            />
          </aside>
        </div>
      </main>

      {/* Mobile Docked Thumb-Zone Bottom Tab Bar — flex shrink-0 so it NEVER covers buttons above it */}
      <nav
        aria-label="Navigazione partita"
        className="lg:hidden shrink-0 z-40 border-t border-white/10 bg-[#0E1012]/95 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-4 h-14">
          {(
            [
              {
                id: 'TABLE',
                label: 'Tavolo',
                icon: LayoutGrid,
                urgent: needsTableAction && mobileTab !== 'TABLE',
              },
              {id: 'CHAT', label: 'Chat', icon: MessageSquare, badge: unreadChat},
              {
                id: 'DOSSIER',
                label: 'Dossier',
                icon: Activity,
                subtleBadge: eavesdropCount,
              },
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
                  active ? 'text-[#E9D39D]' : 'text-[#848A95] active:text-white'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-4 right-4 h-[2px] rounded-b bg-[#C9A45C]"
                  />
                )}
                <div className="relative">
                  <Icon className="w-5 h-5" />
                  {'badge' in item && item.badge > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#C94A4A] text-[10px] font-mono font-semibold text-white flex items-center justify-center tabular-nums">
                      {item.badge > 9 ? '9+' : item.badge}
                    </span>
                  )}
                  {'subtleBadge' in item && item.subtleBadge > 0 && mobileTab !== 'DOSSIER' && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#A874D4] text-[10px] font-mono font-semibold text-white flex items-center justify-center tabular-nums">
                      {item.subtleBadge > 9 ? '9+' : item.subtleBadge}
                    </span>
                  )}
                  {'urgent' in item && item.urgent && (
                    <span
                      aria-label="Azione richiesta"
                      className="absolute -top-1 -right-2 px-1 h-3.5 rounded-full bg-[#C9A45C] text-[9px] font-bold text-[#0E1012] flex items-center justify-center"
                    >
                      !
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

      {/* Full-Screen Pass-and-Play Privacy Handoff Curtain */}
      {isPassAndPlay && handoffLocked && handoffTarget && view.phase !== 'GAME_OVER' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Passa il telefono a ${handoffTarget.playerName}`}
          className="fixed inset-0 z-50 bg-[#0E1012] flex items-center justify-center p-5"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#C9A45C]/35 bg-[#15181C] p-6 sm:p-8 text-center space-y-5 shadow-2xl">
            <div className="flex justify-center">
              <PlayerAvatar
                avatarId={handoffTarget.avatarId}
                initials={handoffTarget.initials}
                accentHex={handoffTarget.accentHex}
                name={handoffTarget.playerName}
                size="lg"
              />
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-[#C9A45C] uppercase tracking-wider flex items-center justify-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                <span>Passa il Telefono</span>
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white">
                {handoffTarget.playerName}
              </h2>
              <p className="text-sm text-[#A2A7B0] leading-relaxed">
                Assicurati che nessun altro stia guardando lo schermo prima di scoprire le tue scelte segrete.
              </p>
            </div>

            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                onClick={onUnlockHandoff}
                className="w-full min-h-[52px] px-5 rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm hover:bg-[#D6B46E] active:scale-[0.99] inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <Eye className="w-4 h-4" />
                <span>Sono {handoffTarget.playerName} · Mostra Schermo</span>
              </button>

              {isSharedTablePhase && onSwitchLocalViewer && (
                <button
                  type="button"
                  onClick={() => onSwitchLocalViewer('__PUBLIC_TABLE__', false)}
                  className="w-full min-h-[44px] px-4 rounded-xl border border-white/12 bg-[#1D2128] text-xs font-medium text-[#C4C7CE] hover:text-white cursor-pointer"
                >
                  Torna al Tavolo Pubblico
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
