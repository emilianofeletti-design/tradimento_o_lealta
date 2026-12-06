import React, {useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  Ear,
  Handshake,
  MessageCircle,
  Moon,
  Send,
  ShieldCheck,
  Target,
  Users,
} from 'lucide-react';
import type {ClientGameView, TacticalIntent} from '../engine/types.ts';

interface ChatPanelProps {
  view: ClientGameView;
  onSendChat: (
    text: string,
    channel: 'PUBLIC' | 'TRAITORS',
    tactical?: {intent: TacticalIntent; targetId: string}
  ) => void;
  onSendWhisper?: (receiverId: string, text: string) => void;
}

type ChatChannel = 'PUBLIC' | 'WHISPERS' | 'TRAITORS';

export const ChatPanel: React.FC<ChatPanelProps> = ({view, onSendChat, onSendWhisper}) => {
  const isTraitor = view.myRole === 'TRAITOR';
  const me = view.players.find((p) => p.id === view.meId);
  const isAlive = Boolean(me?.alive);

  const [channel, setChannel] = useState<ChatChannel>('PUBLIC');
  const [draft, setDraft] = useState('');
  const [tacticalIntent, setTacticalIntent] = useState<TacticalIntent | null>(null);
  const [tacticalTargetId, setTacticalTargetId] = useState<string>('');
  const endRef = useRef<HTMLDivElement | null>(null);

  const aliveOthers = view.players.filter((p) => p.alive && p.id !== view.meId);
  const [whisperPartnerId, setWhisperPartnerId] = useState<string>(() => aliveOthers[0]?.id || '');

  // Keep selected whisper partner valid if someone is eliminated
  useEffect(() => {
    if (aliveOthers.length > 0 && !aliveOthers.some((p) => p.id === whisperPartnerId)) {
      setWhisperPartnerId(aliveOthers[0].id);
    }
  }, [aliveOthers, whisperPartnerId]);

  // Fallback if non-traitor tries to view traitor channel
  useEffect(() => {
    if (!isTraitor && channel === 'TRAITORS') {
      setChannel('PUBLIC');
    }
  }, [isTraitor, channel]);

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAlive) return;
    const text = draft.trim();
    if (!text) return;

    if (channel === 'WHISPERS') {
      if (onSendWhisper && whisperPartnerId) {
        onSendWhisper(whisperPartnerId, text);
      }
    } else {
      onSendChat(
        text,
        channel,
        channel === 'PUBLIC' && tacticalIntent && tacticalTargetId
          ? {intent: tacticalIntent, targetId: tacticalTargetId}
          : undefined
      );
    }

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
    <div className="rounded-2xl border border-white/10 bg-[#15181C]/88 backdrop-blur-sm flex flex-col h-[calc(100vh-13.5rem)] lg:h-[calc(100vh-7.5rem)] min-h-[440px]">
      {/* Channel Switcher Header */}
      <div className="px-4 py-3 border-b border-white/8 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold text-[#F4F3EE] truncate">
            {channel === 'TRAITORS'
              ? 'Covo dei Traditori'
              : channel === 'WHISPERS'
                ? `Sussurro con ${partnerName}`
                : 'Tavola Rotonda'}
          </h2>
          <p className="text-xs text-[#8E949E] truncate">
            {channel === 'TRAITORS'
              ? 'Visibile solo ai Traditori nella Torre'
              : channel === 'WHISPERS'
                ? 'Dialogo 1-a-1 nei corridoi · Rischio origliamento'
                : 'Chat pubblica · Influenza sospetti e alleanze'}
          </p>
        </div>

        {/* Channel Navigation Segment */}
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0E1012] border border-white/8 shrink-0">
          <button
            type="button"
            onClick={() => setChannel('PUBLIC')}
            className={`min-h-[34px] px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
              channel === 'PUBLIC'
                ? 'bg-[#22262D] text-white shadow-sm'
                : 'text-[#8E949E] hover:text-white'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-[#C9A45C]" />
            <span>Tavola</span>
          </button>

          <button
            type="button"
            onClick={() => setChannel('WHISPERS')}
            className={`min-h-[34px] px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
              channel === 'WHISPERS'
                ? 'bg-[#2E2435] text-[#E0CEF0] border border-[#A874D4]/40 shadow-sm'
                : 'text-[#8E949E] hover:text-white'
            }`}
          >
            <Ear className="w-3.5 h-3.5 text-[#C397EB]" />
            <span>Sussurri</span>
            {(view.whispers?.length ?? 0) > 0 && (
              <span className="font-mono text-[10px] bg-[#A874D4]/30 text-[#E0CEF0] px-1 rounded-full tabular-nums">
                {view.whispers.length}
              </span>
            )}
          </button>

          {isTraitor && (
            <button
              type="button"
              onClick={() => setChannel('TRAITORS')}
              className={`min-h-[34px] px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                channel === 'TRAITORS'
                  ? 'bg-[#C94A4A]/30 text-[#FAD4D4] border border-[#C94A4A]/40'
                  : 'text-[#8E949E] hover:text-white'
              }`}
            >
              <Moon className="w-3.5 h-3.5 text-[#F09A9A]" />
              <span>Traditori</span>
            </button>
          )}
        </div>
      </div>

      {/* WHISPERS: Partner Selector Bar */}
      {channel === 'WHISPERS' && (
        <div className="px-3 py-2 border-b border-white/8 bg-[#111317] flex items-center gap-2 overflow-x-auto shrink-0">
          <span className="text-[11px] text-[#8E949E] whitespace-nowrap shrink-0 flex items-center gap-1">
            <MessageCircle className="w-3 h-3 text-[#C397EB]" />
            Parla con:
          </span>
          {aliveOthers.map((p) => {
            const isSelected = p.id === whisperPartnerId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setWhisperPartnerId(p.id)}
                className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                  isSelected
                    ? 'border-[#C397EB] bg-[#2E2435] text-white shadow-sm'
                    : 'border-white/10 bg-[#171A20] text-[#9CA3AF] hover:text-white hover:border-white/20'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{backgroundColor: p.accentHex}}
                />
                <span>{p.name}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* WHISPERS: Corridor Overhearing Warning */}
      {channel === 'WHISPERS' && (
        <div className="px-3.5 py-1.5 bg-[#251A2E]/50 border-b border-[#A874D4]/20 flex items-center gap-2 text-[11px] text-[#D8C4EC] shrink-0">
          <AlertCircle className="w-3.5 h-3.5 text-[#C397EB] shrink-0" />
          <span>I passanti nel corridoio potrebbero origliare frammenti delle vostre parole.</span>
        </div>
      )}

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {channel === 'WHISPERS' ? (
          activeWhisperThread.length === 0 ? (
            <div className="text-center py-10 space-y-2">
              <Ear className="w-8 h-8 text-[#A874D4]/50 mx-auto" />
              <p className="text-xs text-[#8E949E]">
                Nessun sussurro nei corridoi con <strong className="text-white">{partnerName}</strong>.
              </p>
              <p className="text-[11px] text-[#69707C]">
                Avvicinati e bisbiglia una proposta privata o chiedi se si fida di te.
              </p>
            </div>
          ) : (
            activeWhisperThread.map((w) => {
              const isMine = w.senderId === view.meId;
              return (
                <div
                  key={w.id}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-baseline gap-2 mb-1 px-1">
                    <span className="text-xs font-medium text-[#D8C4EC]">
                      {isMine ? 'Tu (a voce bassa)' : `${w.senderName} (ti bisbiglia)`}
                    </span>
                    <span className="text-[10px] font-mono text-[#8E949E]">
                      G{w.round}
                    </span>
                  </div>
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed border ${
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

            return (
              <div
                key={m.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-baseline gap-2 mb-1 px-1">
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
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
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

      {/* Tactical Statement Quick Bar (Public channel, alive only) */}
      {isAlive && channel === 'PUBLIC' && view.phase !== 'GAME_OVER' && (
        <div className="px-3.5 pt-2.5 pb-2 border-t border-white/8 bg-[#121519] shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {(
              [
                {id: 'ACCUSE', label: 'Accusa', icon: Target, active: 'border-[#C94A4A]/60 text-[#F09A9A] bg-[#C94A4A]/12'},
                {id: 'DEFEND', label: 'Difendi', icon: ShieldCheck, active: 'border-[#4DA37A]/60 text-[#8FD1AE] bg-[#4DA37A]/12'},
                {id: 'ALLY', label: 'Alleanza', icon: Handshake, active: 'border-[#C9A45C]/60 text-[#E9D39D] bg-[#C9A45C]/12'},
              ] as const
            ).map((btn) => {
              const Icon = btn.icon;
              const isActive = tacticalIntent === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() =>
                    setTacticalIntent((prev) => (prev === btn.id ? null : btn.id))
                  }
                  className={`min-h-[36px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? btn.active
                      : 'border-white/10 bg-[#191D23] text-[#A2A7B0] hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{btn.label}</span>
                </button>
              );
            })}
          </div>

          {tacticalIntent && (
            <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-1">
              <span className="text-[11px] text-[#8E949E] whitespace-nowrap shrink-0">
                Su chi:
              </span>
              {aliveOthers.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => fireQuickTactical(tacticalIntent, p.id)}
                  className="min-h-[34px] px-2.5 rounded-lg border border-white/12 bg-[#1D2128] text-xs font-medium text-[#F4F3EE] hover:border-[#C9A45C] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {p.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-white/8 bg-[#121519] flex items-center gap-2 shrink-0 rounded-b-2xl"
      >
        <input
          type="text"
          disabled={!isAlive || view.phase === 'GAME_OVER'}
          maxLength={280}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            !isAlive
              ? 'I giocatori eliminati non possono scrivere'
              : channel === 'WHISPERS'
                ? `Bisbiglia in segreto a ${partnerName}...`
                : channel === 'TRAITORS'
                  ? 'Messaggio segreto ai Traditori...'
                  : 'Scrivi alla Tavola Rotonda...'
          }
          className="flex-1 min-h-[44px] rounded-xl border border-white/12 bg-[#0E1012] px-3.5 text-sm text-white placeholder-[#5D636E] focus:outline-none focus:border-[#C9A45C] disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!isAlive || !draft.trim() || view.phase === 'GAME_OVER'}
          aria-label="Invia messaggio"
          className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center disabled:opacity-40 transition-colors shrink-0 cursor-pointer ${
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
