import React, {useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  ArrowRight,
  Ear,
  Handshake,
  LayoutGrid,
  MessageCircle,
  Moon,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
} from 'lucide-react';
import type {ClientGameView, TacticalIntent} from '../engine/types.ts';
import {PlayerAvatar} from './PlayerAvatar.tsx';

export type ChatChannel = 'PUBLIC' | 'WHISPERS' | 'TRAITORS';

interface ChatPanelProps {
  view: ClientGameView;
  channel: ChatChannel;
  onChangeChannel: (channel: ChatChannel) => void;
  whisperPartnerId: string;
  onChangeWhisperPartnerId: (partnerId: string) => void;
  onSendChat: (
    text: string,
    channel: 'PUBLIC' | 'TRAITORS',
    tactical?: {intent: TacticalIntent; targetId: string}
  ) => void;
  onSendWhisper?: (receiverId: string, text: string) => void;
  onReturnToTable?: () => void;
  onQuickAdvancePhase?: () => void;
}

const QUICK_PHRASES: Record<ChatChannel, string[]> = {
  PUBLIC: [
    'Chi votiamo oggi?',
    'Perché lo sospetti?',
    'Chi ha lo scudo?',
    'Facciamo fronte comune',
  ],
  WHISPERS: [
    'Ti fidi di me?',
    'Chi votiamo oggi?',
    'Facciamo un patto segreto',
    'Chi sospetti davvero?',
  ],
  TRAITORS: [
    'Chi eliminiamo stanotte?',
    'Chi è più pericoloso?',
    'Chi potrebbe avere lo scudo?',
    'Copriamoci domani al tavolo',
  ],
};

export const ChatPanel: React.FC<ChatPanelProps> = ({
  view,
  channel,
  onChangeChannel,
  whisperPartnerId,
  onChangeWhisperPartnerId,
  onSendChat,
  onSendWhisper,
  onReturnToTable,
  onQuickAdvancePhase,
}) => {
  const isTraitor = view.myRole === 'TRAITOR';
  const me = view.players.find((p) => p.id === view.meId);
  const isAlive = Boolean(me?.alive);

  const [draft, setDraft] = useState('');
  const [tacticalIntent, setTacticalIntent] = useState<TacticalIntent | null>(null);
  const [showQuickPhrases, setShowQuickPhrases] = useState(false);
  const [tacticalTargetId, setTacticalTargetId] = useState<string>('');
  const endRef = useRef<HTMLDivElement | null>(null);

  const aliveOthers = view.players.filter((p) => p.alive && p.id !== view.meId);

  // Close transient menus when switching channel or whisper partner
  useEffect(() => {
    setTacticalIntent(null);
    setShowQuickPhrases(false);
  }, [channel, whisperPartnerId]);

  const publicMessages = view.chat.filter((m) => m.channel !== 'TRAITORS');
  const traitorMessages = view.chat.filter((m) => m.channel === 'TRAITORS');
  const activeWhisperThread = (view.whispers || []).filter(
    (w) =>
      (w.senderId === view.meId && w.receiverId === whisperPartnerId) ||
      (w.senderId === whisperPartnerId && w.receiverId === view.meId)
  );

  const currentCount =
    channel === 'PUBLIC'
      ? publicMessages.length
      : channel === 'TRAITORS'
        ? traitorMessages.length
        : activeWhisperThread.length;

  useEffect(() => {
    endRef.current?.scrollIntoView({behavior: 'smooth', block: 'end'});
  }, [currentCount, channel, whisperPartnerId]);

  const nameOf = (id?: string) => view.players.find((p) => p.id === id)?.name ?? 'Giocatore';
  const partnerName = nameOf(whisperPartnerId);

  const needsUrgentTableAction =
    isAlive &&
    !view.myCurrentAction &&
    (view.phase === 'MISSION' ||
      view.phase === 'MINI_GAME' ||
      view.phase === 'BANISHMENT_VOTE' ||
      view.phase === 'NIGHT_CONCLAVE' ||
      view.phase === 'FIRE_OF_TRUTH');

  const sendMessageText = (text: string) => {
    if (!isAlive || view.phase === 'GAME_OVER') return;
    const clean = text.trim();
    if (!clean) return;

    if (channel === 'WHISPERS') {
      if (onSendWhisper && whisperPartnerId) {
        onSendWhisper(whisperPartnerId, clean);
      }
    } else {
      onSendChat(
        clean,
        channel,
        channel === 'PUBLIC' && tacticalIntent && tacticalTargetId
          ? {intent: tacticalIntent, targetId: tacticalTargetId}
          : undefined
      );
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    sendMessageText(draft);
    setDraft('');
    setTacticalIntent(null);
    setTacticalTargetId('');
  };

  const fireQuickTactical = (intent: TacticalIntent, targetId: string) => {
    if (!isAlive) return;
    const targetName = nameOf(targetId);
    const defaultText =
      intent === 'ACCUSE'
        ? `Ho forti dubbi su ${targetName}: le sue mosse finora non mi convincono.`
        : intent === 'DEFEND'
          ? `Io mi fido di ${targetName}, secondo me stiamo sbagliando bersaglio.`
          : `${targetName}, propongo un'alleanza tattica per coordinare i sospetti.`;
    onSendChat(defaultText, 'PUBLIC', {intent, targetId});
    setTacticalIntent(null);
    setTacticalTargetId('');
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-[#15181C]/90 backdrop-blur-sm flex flex-col flex-1 min-h-0 lg:flex-none lg:h-[calc(100vh-7.5rem)] lg:min-h-[440px]">
      {/* Channel Switcher Header — stacks cleanly on small phones so titles & channel tabs never clip */}
      <div className="px-3 sm:px-4 py-2.5 sm:py-3 border-b border-white/8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 shrink-0">
        <div className="min-w-0 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-semibold text-[#F4F3EE] truncate">
              {channel === 'TRAITORS'
                ? 'Covo dei Traditori'
                : channel === 'WHISPERS'
                  ? `Sussurro con ${partnerName}`
                  : 'Tavola Rotonda'}
            </h2>
            <p className="text-[11px] sm:text-xs text-[#8E949E] truncate">
              {channel === 'TRAITORS'
                ? 'Visibile solo ai Traditori nella Torre'
                : channel === 'WHISPERS'
                  ? 'Dialogo 1-a-1 nei corridoi · Rischio origliamento'
                  : 'Chat pubblica · Influenza sospetti e alleanze'}
            </p>
          </div>

          {/* Mobile inline quick phase jump so players can go straight from chat to vote */}
          {onQuickAdvancePhase && (
            <button
              type="button"
              onClick={onQuickAdvancePhase}
              className="lg:hidden min-h-[36px] px-2.5 rounded-lg bg-[#C9A45C] text-[#0E1012] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Al Voto</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          {!onQuickAdvancePhase && needsUrgentTableAction && onReturnToTable && (
            <button
              type="button"
              onClick={onReturnToTable}
              className="lg:hidden min-h-[36px] px-2.5 rounded-lg border border-[#C9A45C]/50 bg-[#C9A45C]/15 text-[#E9D39D] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Azione</span>
            </button>
          )}
        </div>

        {/* Channel Navigation Segment — compact padding so 3 tabs + badge always fit even on 320px screens */}
        <div
          className={`grid ${isTraitor ? 'grid-cols-3' : 'grid-cols-2'} sm:flex items-center gap-1 p-1 rounded-xl bg-[#0E1012] border border-white/8 shrink-0`}
        >
          <button
            type="button"
            onClick={() => onChangeChannel('PUBLIC')}
            className={`min-h-[38px] sm:min-h-[34px] px-1.5 sm:px-2.5 rounded-lg text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap min-w-0 cursor-pointer flex items-center justify-center gap-1 ${
              channel === 'PUBLIC'
                ? 'bg-[#22262D] text-white shadow-sm'
                : 'text-[#8E949E] hover:text-white'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-[#C9A45C] shrink-0" />
            <span className="truncate">Tavola</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeChannel('WHISPERS')}
            className={`min-h-[38px] sm:min-h-[34px] px-1.5 sm:px-2.5 rounded-lg text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap min-w-0 cursor-pointer flex items-center justify-center gap-1 ${
              channel === 'WHISPERS'
                ? 'bg-[#2E2435] text-[#E0CEF0] border border-[#A874D4]/40 shadow-sm'
                : 'text-[#8E949E] hover:text-white'
            }`}
          >
            <Ear className="w-3.5 h-3.5 text-[#C397EB] shrink-0" />
            <span className="truncate">Sussurri</span>
            {(view.whispers?.length ?? 0) > 0 && (
              <span className="font-mono text-[10px] bg-[#A874D4]/30 text-[#E0CEF0] px-1 rounded-full tabular-nums shrink-0">
                {view.whispers.length}
              </span>
            )}
          </button>

          {isTraitor && (
            <button
              type="button"
              onClick={() => onChangeChannel('TRAITORS')}
              className={`min-h-[38px] sm:min-h-[34px] px-1.5 sm:px-2.5 rounded-lg text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap min-w-0 cursor-pointer flex items-center justify-center gap-1 ${
                channel === 'TRAITORS'
                  ? 'bg-[#C94A4A]/30 text-[#FAD4D4] border border-[#C94A4A]/40'
                  : 'text-[#8E949E] hover:text-white'
              }`}
            >
              <Moon className="w-3.5 h-3.5 text-[#F09A9A] shrink-0" />
              <span className="truncate">Traditori</span>
            </button>
          )}
        </div>
      </div>

      {/* WHISPERS: Partner Selector — wrapped so ALL players stay visible without hidden horizontal overflow */}
      {channel === 'WHISPERS' && (
        <div className="px-3 py-2 border-b border-white/8 bg-[#111317] flex flex-wrap items-center gap-1.5 max-h-24 overflow-y-auto shrink-0">
          <span className="text-[11px] text-[#8E949E] whitespace-nowrap shrink-0 flex items-center gap-1 mr-0.5">
            <MessageCircle className="w-3 h-3 text-[#C397EB]" />
            Con:
          </span>
          {aliveOthers.map((p) => {
            const isSelected = p.id === whisperPartnerId;
            const threadCount = (view.whispers || []).filter(
              (w) =>
                (w.senderId === view.meId && w.receiverId === p.id) ||
                (w.senderId === p.id && w.receiverId === view.meId)
            ).length;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onChangeWhisperPartnerId(p.id)}
                className={`min-h-[34px] px-2 rounded-lg border text-xs font-medium transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                  isSelected
                    ? 'border-[#C397EB] bg-[#2E2435] text-white shadow-sm'
                    : 'border-white/10 bg-[#171A20] text-[#9CA3AF] hover:text-white hover:border-white/20'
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
                {threadCount > 0 && (
                  <span
                    className={`font-mono text-[10px] px-1 rounded-full tabular-nums ${
                      isSelected
                        ? 'bg-[#A874D4]/40 text-[#F3E9FC]'
                        : 'bg-white/8 text-[#9CA3AF]'
                    }`}
                  >
                    {threadCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* WHISPERS: Corridor Overhearing Warning */}
      {channel === 'WHISPERS' && (
        <div className="px-3 py-1.5 bg-[#251A2E]/50 border-b border-[#A874D4]/20 flex items-center gap-2 text-[11px] text-[#D8C4EC] shrink-0">
          <AlertCircle className="w-3.5 h-3.5 text-[#C397EB] shrink-0" />
          <span className="leading-tight">
            I passanti nel corridoio potrebbero origliare frammenti.
          </span>
        </div>
      )}

      {/* Messages Feed */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 py-3 sm:py-4 space-y-3">
        {channel === 'WHISPERS' ? (
          activeWhisperThread.length === 0 ? (
            <div className="text-center py-6 sm:py-10 space-y-2">
              <Ear className="w-8 h-8 text-[#A874D4]/50 mx-auto" />
              <p className="text-xs text-[#8E949E]">
                Nessun sussurro nei corridoi con <strong className="text-white">{partnerName}</strong>.
              </p>
              <p className="text-[11px] text-[#69707C]">
                Tocca una frase rapida qui sotto o scrivi una proposta segreta.
              </p>
            </div>
          ) : (
            activeWhisperThread.map((w) => {
              const isMine = w.senderId === view.meId;
              const sender = view.players.find((pl) => pl.id === w.senderId);
              return (
                <div
                  key={w.id}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-1.5 mb-1 px-1">
                    {sender && (
                      <PlayerAvatar
                        avatarId={sender.avatarId}
                        initials={sender.initials}
                        accentHex={sender.accentHex}
                        name={sender.name}
                        size="xs"
                      />
                    )}
                    <span className="text-xs font-medium text-[#D8C4EC]">
                      {isMine ? 'Tu (a voce bassa)' : `${w.senderName} (ti bisbiglia)`}
                    </span>
                    <span className="text-[10px] font-mono text-[#8E949E]">
                      G{w.round}
                    </span>
                  </div>
                  <div
                    className={`max-w-[90%] sm:max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed border ${
                      isMine
                        ? 'bg-[#2E2038] border-[#A874D4]/40 text-[#F5EEFB]'
                        : 'bg-[#1F1924] border-[#A874D4]/25 text-[#E6DCED]'
                    }`}
                  >
                    {w.text}
                  </div>
                </div>
              );
            })
          )
        ) : (
          (channel === 'TRAITORS' ? traitorMessages : publicMessages).map((m) => {
            if (m.channel === 'SYSTEM') {
              return (
                <div
                  key={m.id}
                  className="py-2 px-3 rounded-xl bg-[#101316] border border-white/6 text-xs text-[#C9A45C] leading-relaxed"
                >
                  <span className="font-semibold text-[#E9D39D]">Game Master · </span>
                  <span className="text-[#C4C7CE]">{m.text}</span>
                </div>
              );
            }

            const isMine = m.senderId === view.meId;
            const intentLabel =
              m.intent === 'ACCUSE'
                ? `Accusa ${nameOf(m.targetId)}`
                : m.intent === 'DEFEND'
                  ? `Difende ${nameOf(m.targetId)}`
                  : m.intent === 'ALLY'
                    ? `Alleanza con ${nameOf(m.targetId)}`
                    : null;

            const sender = view.players.find((pl) => pl.id === m.senderId);
            return (
              <div
                key={m.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-1.5 mb-1 px-1">
                  {sender && (
                    <PlayerAvatar
                      avatarId={sender.avatarId}
                      initials={sender.initials}
                      accentHex={sender.accentHex}
                      name={sender.name}
                      size="xs"
                    />
                  )}
                  <span className="text-xs font-medium text-[#D2D6DC]">{m.senderName}</span>
                  {intentLabel && (
                    <span
                      className={`text-[11px] font-medium ${
                        m.intent === 'ACCUSE'
                          ? 'text-[#F09A9A]'
                          : m.intent === 'DEFEND'
                            ? 'text-[#8FD1AE]'
                            : 'text-[#E9D39D]'
                      }`}
                    >
                      · {intentLabel}
                    </span>
                  )}
                </div>
                <div
                  className={`max-w-[90%] sm:max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    m.channel === 'TRAITORS'
                      ? 'bg-[#2A181A] border border-[#C94A4A]/35 text-[#F6E2E2]'
                      : isMine
                        ? 'bg-[#242830] border border-[#C9A45C]/30 text-[#F4F3EE]'
                        : 'bg-[#101316] border border-white/8 text-[#DCE0E6]'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Quick Tactical Actions & 1-Tap Phrases — every button visible in wrapped grids, ZERO hidden horizontal overflow */}
      {isAlive && view.phase !== 'GAME_OVER' && (
        <div className="px-2.5 sm:px-3 pt-2 pb-1.5 border-t border-white/8 bg-[#121519] shrink-0 space-y-2">
          {channel === 'PUBLIC' && (
            <>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    {
                      id: 'ACCUSE',
                      label: 'Accusa',
                      icon: Target,
                      active: 'border-[#C94A4A]/60 text-[#F09A9A] bg-[#C94A4A]/15',
                    },
                    {
                      id: 'DEFEND',
                      label: 'Difendi',
                      icon: ShieldCheck,
                      active: 'border-[#4DA37A]/60 text-[#8FD1AE] bg-[#4DA37A]/15',
                    },
                    {
                      id: 'ALLY',
                      label: 'Alleanza',
                      icon: Handshake,
                      active: 'border-[#C9A45C]/60 text-[#E9D39D] bg-[#C9A45C]/15',
                    },
                  ] as const
                ).map((btn) => {
                  const Icon = btn.icon;
                  const isActive = tacticalIntent === btn.id;
                  return (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => {
                        setShowQuickPhrases(false);
                        setTacticalIntent((prev) => (prev === btn.id ? null : btn.id));
                      }}
                      className={`min-h-[38px] px-1.5 sm:px-2.5 rounded-lg border text-[11px] sm:text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors min-w-0 cursor-pointer ${
                        isActive
                          ? btn.active
                          : 'border-white/10 bg-[#191D23] text-[#A2A7B0] hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{btn.label}</span>
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => {
                    setTacticalIntent(null);
                    setShowQuickPhrases((prev) => !prev);
                  }}
                  className={`min-h-[38px] px-1.5 sm:px-2.5 rounded-lg border text-[11px] sm:text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors min-w-0 cursor-pointer ${
                    showQuickPhrases
                      ? 'border-[#C9A45C]/60 text-[#E9D39D] bg-[#C9A45C]/15'
                      : 'border-white/10 bg-[#191D23] text-[#A2A7B0] hover:text-white'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Frasi</span>
                </button>
              </div>

              {tacticalIntent && (
                <div className="flex flex-wrap items-center gap-1.5 max-h-28 overflow-y-auto pt-0.5">
                  <span className="text-[11px] text-[#8E949E] shrink-0">Su chi:</span>
                  {aliveOthers.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => fireQuickTactical(tacticalIntent, p.id)}
                      className="min-h-[36px] px-2.5 rounded-lg border border-white/15 bg-[#1D2128] text-xs font-medium text-[#F4F3EE] hover:border-[#C9A45C] cursor-pointer"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              )}

              {showQuickPhrases && (
                <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                  {QUICK_PHRASES.PUBLIC.map((phrase) => (
                    <button
                      key={phrase}
                      type="button"
                      onClick={() => {
                        sendMessageText(phrase);
                        setShowQuickPhrases(false);
                      }}
                      className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-white/10 bg-[#171B21] text-xs text-[#DCDFE6] hover:text-white hover:border-[#C9A45C]/50 text-left leading-tight cursor-pointer"
                    >
                      {phrase}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {channel !== 'PUBLIC' && (
            <div className="grid grid-cols-2 gap-1.5">
              {QUICK_PHRASES[channel].map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  onClick={() => sendMessageText(phrase)}
                  className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-[11px] sm:text-xs text-left leading-tight cursor-pointer ${
                    channel === 'WHISPERS'
                      ? 'border-[#A874D4]/25 bg-[#1E1726] text-[#DFCFEF] hover:border-[#C397EB]'
                      : 'border-[#C94A4A]/25 bg-[#221416] text-[#F0C8C8] hover:border-[#C94A4A]'
                  }`}
                >
                  {phrase}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Composer — min-w-0 ensures input shrinks cleanly so Send button NEVER gets pushed off-screen */}
      <form
        onSubmit={handleSubmit}
        className="p-2.5 sm:p-3 border-t border-white/8 bg-[#121519] flex items-center gap-2 shrink-0 rounded-b-2xl"
      >
        <input
          type="text"
          disabled={!isAlive || view.phase === 'GAME_OVER'}
          maxLength={280}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            view.mode === 'PASS_AND_PLAY' && !me
              ? 'Tocca il tuo nome nella barra in alto per parlare o sussurrare'
              : !isAlive
                ? 'I giocatori eliminati non possono scrivere'
                : channel === 'WHISPERS'
                  ? `Bisbiglia a ${partnerName}...`
                  : channel === 'TRAITORS'
                    ? 'Messaggio ai Traditori...'
                    : 'Scrivi alla Tavola Rotonda...'
          }
          className="flex-1 min-w-0 w-full min-h-[46px] rounded-xl border border-white/12 bg-[#0E1012] px-3.5 text-base sm:text-sm text-white placeholder-[#5D636E] focus:outline-none focus:border-[#C9A45C] disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!isAlive || !draft.trim() || view.phase === 'GAME_OVER'}
          aria-label="Invia messaggio"
          className={`min-h-[46px] min-w-[46px] rounded-xl flex items-center justify-center disabled:opacity-40 transition-colors shrink-0 cursor-pointer ${
            channel === 'WHISPERS'
              ? 'bg-[#A874D4] text-[#0E1012] hover:bg-[#B989E2]'
              : 'bg-[#C9A45C] text-[#0E1012] hover:bg-[#D6B46E]'
          }`}
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
