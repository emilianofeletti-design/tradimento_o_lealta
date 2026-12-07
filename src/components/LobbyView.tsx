import React, {useState} from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  Copy,
  Link2,
  MessageSquarePlus,
  Play,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import {getAvatarById} from '../engine/avatars.ts';
import {ARCHETYPES} from '../engine/personalities.ts';
import type {ClientGameView, MatchTactics, Role, TacticsPreset} from '../engine/types.ts';
import {TACTICS_PRESETS} from '../engine/types.ts';
import {FeedbackModal} from './FeedbackSection.tsx';
import {AvatarPickerSelector, PlayerAvatar} from './PlayerAvatar.tsx';

interface LobbyViewProps {
  view: ClientGameView;
  error: string | null;
  onLeave: () => void;
  onUpdateTactics: (patch: Partial<MatchTactics>) => void;
  onChangeAvatar: (avatarId: string) => void;
  onReshuffleBotAvatars: () => void;
  onLaunch: (forcedRole?: Role) => void;
}

export const LobbyView: React.FC<LobbyViewProps> = ({
  view,
  error,
  onLeave,
  onUpdateTactics,
  onChangeAvatar,
  onReshuffleBotAvatars,
  onLaunch,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [soloRoleChoice, setSoloRoleChoice] = useState<'RANDOM' | Role>('RANDOM');
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  const me = view.players.find((p) => p.id === view.meId);
  const isHost = Boolean(me?.isHost);
  const isSolo = view.mode === 'SOLO_OFFLINE';
  const humanCount = view.players.filter((p) => !p.isBot).length;
  const botCount = view.players.filter((p) => p.isBot).length;
  const canStart = view.players.length >= 4;
  const otherHumanAvatarIds = view.players
    .filter((p) => !p.isBot && p.id !== view.meId && p.avatarId)
    .map((p) => p.avatarId as string);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(view.roomCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Clipboard API fallback not needed
    }
  };

  const copyInviteUrl = async () => {
    try {
      const url = `${window.location.origin}${window.location.pathname}?room=${view.roomCode}`;
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore
    }
  };

  const applyPreset = (preset: Exclude<TacticsPreset, 'CUSTOM'>) => {
    const base = TACTICS_PRESETS[preset];
    onUpdateTactics({
      ...base,
      totalBotFill: isSolo ? base.totalBotFill : view.tactics.totalBotFill,
    });
  };

  return (
    <div className="min-h-[100dvh] bg-transparent text-[#ECECE8] pb-[calc(6.75rem+env(safe-area-inset-bottom))] lg:pb-10">
      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 border-b border-white/8 bg-[#0E1012]/90 backdrop-blur-md pt-safe">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-4">
          <button
            type="button"
            onClick={onLeave}
            className="min-h-[44px] pr-2 inline-flex items-center gap-1.5 text-sm text-[#A2A7B0] hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Esci</span>
          </button>

          <div className="text-center truncate min-w-0">
            <span className="font-display text-sm sm:text-base font-semibold text-[#E9D39D]">
              {isSolo ? 'Lobby Offline' : `Stanza ${view.roomCode}`}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span className="font-mono text-xs text-[#A2A7B0] tabular-nums whitespace-nowrap">
              {view.players.length}/12
            </span>
            <button
              type="button"
              onClick={() => setFeedbackOpen(true)}
              aria-label="Invia consiglio o segnala bug"
              title="Invia consiglio o segnala bug"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-[#E9D39D] transition-colors cursor-pointer"
            >
              <MessageSquarePlus className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-3 sm:px-6 pt-4 sm:pt-6">
        {/* Room Share Bar (Multiplayer only) */}
        {!isSolo && (
          <section className="rounded-2xl border border-[#C9A45C]/30 bg-[#15181C]/86 backdrop-blur-sm p-5 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs text-[#C9A45C] font-medium">
                Codice univoco della stanza · Condividi con il gruppo
              </p>
              <div className="mt-1 flex items-baseline gap-3">
                <span className="font-mono text-3xl sm:text-4xl font-semibold tracking-[0.2em] text-[#F4F3EE] tabular-nums">
                  {view.roomCode}
                </span>
                <span className="text-xs text-[#8E949E]">
                  {humanCount} {humanCount === 1 ? 'giocatore' : 'giocatori'} connessi
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={copyCode}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-white/12 bg-[#1D2128] text-sm font-medium text-white hover:bg-[#252A33] inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                {copiedCode ? <Check className="w-4 h-4 text-[#4DA37A]" /> : <Copy className="w-4 h-4" />}
                <span>{copiedCode ? 'Codice copiato' : 'Copia codice'}</span>
              </button>
              <button
                type="button"
                onClick={copyInviteUrl}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#C9A45C] text-[#0E1012] text-sm font-semibold hover:bg-[#D6B46E] inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                {copiedLink ? <Check className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
                <span>{copiedLink ? 'Link copiato' : 'Copia link invito'}</span>
              </button>
            </div>
          </section>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Players & Bot Roster */}
          <section className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#15181C]/86 backdrop-blur-sm p-5">
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-white/8">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#C9A45C]" />
                <h2 className="font-display text-lg font-semibold text-[#F4F3EE]">
                  Giocatori al Tavolo
                </h2>
              </div>
              <span className="text-xs text-[#8E949E] tabular-nums">
                {humanCount} umani · {botCount} PNG
              </span>
            </div>

            {/* In-Lobby Avatar Picker so player can switch portrait anytime and see bots draw from residual */}
            {me && (
              <div className="mt-3 mb-2">
                <AvatarPickerSelector
                  selectedAvatarId={me.avatarId || 'av_01'}
                  onSelectAvatar={onChangeAvatar}
                  playerName={me.name}
                  accentHex={me.accentHex}
                  takenByOthersIds={otherHumanAvatarIds}
                  compact
                  onReshuffleBots={isHost && botCount > 0 ? onReshuffleBotAvatars : undefined}
                />
              </div>
            )}

            <ul className="divide-y divide-white/6 mt-2">
              {view.players.map((p) => {
                const arch = p.archetype ? ARCHETYPES[p.archetype] : null;
                const avatarDef = getAvatarById(p.avatarId);
                return (
                  <li
                    key={p.id}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <PlayerAvatar
                        avatarId={p.avatarId}
                        initials={p.initials}
                        accentHex={p.accentHex}
                        name={p.name}
                        size="md"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#F4F3EE] truncate">
                          {p.name}
                          {p.id === view.meId ? ' (Tu)' : ''}
                        </p>
                        <p className="text-xs text-[#8E949E] truncate">
                          {p.isBot && arch
                            ? `PNG · ${arch.label}${avatarDef ? ` · ${avatarDef.label}` : ''}`
                            : p.isHost
                              ? `Creatore stanza${avatarDef ? ` · ${avatarDef.label}` : ''}`
                              : p.connected
                                ? `Connesso${avatarDef ? ` · ${avatarDef.label}` : ''}`
                                : 'Riconnessione...'}
                        </p>
                      </div>
                    </div>
                    {p.isBot && <Bot className="w-4 h-4 text-[#7B818C] shrink-0" />}
                  </li>
                );
              })}
            </ul>

            {isHost && (
              <div className="mt-5 pt-4 border-t border-white/8">
                <div className="flex items-center justify-between text-xs text-[#A2A7B0] mb-2">
                  <span>Giocatori PNG deterministici</span>
                  <span className="font-mono text-[#E9D39D] tabular-nums">{botCount} PNG</span>
                </div>
                <input
                  type="range"
                  min={isSolo ? 3 : 0}
                  max={Math.max(0, 12 - humanCount)}
                  value={botCount}
                  onChange={(e) => onUpdateTactics({totalBotFill: Number(e.target.value)})}
                  aria-label="Numero di giocatori PNG"
                  className="w-full accent-[#C9A45C] cursor-pointer"
                />
                <p className="mt-1.5 text-xs text-[#7B818C]">
                  {isSolo
                    ? 'Consigliati 6–8 PNG per bilanciare alleanze, sospetti e doppio traditore.'
                    : 'Puoi aggiungere PNG anche in multiplayer per riempire la Tavola Rotonda.'}
                </p>
              </div>
            )}
          </section>

          {/* Right: Customizable Group Tactics per Match */}
          <section className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#15181C]/86 backdrop-blur-sm p-5">
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-white/8">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-[#C9A45C]" />
                <h2 className="font-display text-lg font-semibold text-[#F4F3EE]">
                  Tattiche del Match
                </h2>
              </div>
              <span className="text-xs text-[#8E949E]">
                {isHost ? 'Personalizzabili' : 'Configurate dall’host'}
              </span>
            </div>

            {/* Preset Selector */}
            <div className="mt-4">
              <p className="text-xs font-medium text-[#A2A7B0] mb-2">Preset tattico rapido</p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    {id: 'CLASSIC_CASTLE', label: 'Classico'},
                    {id: 'HIGH_PARANOIA', label: 'Alta Paranoia'},
                    {id: 'BLITZ', label: 'Blitz Veloce'},
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={!isHost}
                    onClick={() => applyPreset(preset.id)}
                    className={`min-h-[44px] px-2 sm:px-3 py-2 rounded-xl border text-xs sm:text-sm font-medium transition-colors whitespace-nowrap truncate cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                      view.tactics.preset === preset.id
                        ? 'border-[#C9A45C] bg-[#C9A45C]/14 text-[#E9D39D]'
                        : 'border-white/10 bg-[#0E1012] text-[#A2A7B0] hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Granular Tactical Controls */}
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Traitors count */}
              <div className="rounded-xl border border-white/8 bg-[#101316] p-3.5">
                <p className="text-xs font-medium text-[#A2A7B0]">Numero Traditori</p>
                <div className="mt-2 grid grid-cols-4 gap-1.5">
                  {(['AUTO', 1, 2, 3] as const).map((val) => (
                    <button
                      key={String(val)}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onUpdateTactics({preset: 'CUSTOM', traitorCount: val})}
                      className={`min-h-[42px] rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed ${
                        view.tactics.traitorCount === val
                          ? 'bg-[#C9A45C] text-[#0E1012] font-semibold'
                          : 'bg-[#191D23] text-[#A2A7B0] hover:text-white'
                      }`}
                    >
                      {val === 'AUTO' ? 'Auto' : val}
                    </button>
                  ))}
                </div>
              </div>

              {/* Shield mode */}
              <div className="rounded-xl border border-white/8 bg-[#101316] p-3.5">
                <p className="text-xs font-medium text-[#A2A7B0]">Scudo Protettivo</p>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {(
                    [
                      {v: 'SECRET', l: 'Segreto'},
                      {v: 'PUBLIC', l: 'Pubblico'},
                      {v: 'DISABLED', l: 'Off'},
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.v}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onUpdateTactics({preset: 'CUSTOM', shieldMode: opt.v})}
                      className={`min-h-[42px] rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed ${
                        view.tactics.shieldMode === opt.v
                          ? 'bg-[#C9A45C] text-[#0E1012] font-semibold'
                          : 'bg-[#191D23] text-[#A2A7B0] hover:text-white'
                      }`}
                    >
                      {opt.l}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tie breaker */}
              <div className="rounded-xl border border-white/8 bg-[#101316] p-3.5">
                <p className="text-xs font-medium text-[#A2A7B0]">Parità alla Tavola Rotonda</p>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {(
                    [
                      {v: 'RUNOFF', l: 'Ballottaggio'},
                      {v: 'NO_BANISHMENT', l: 'Nessuno'},
                      {v: 'HIGHEST_SUSPICION', l: 'Sospetto'},
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.v}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onUpdateTactics({preset: 'CUSTOM', tieBreaker: opt.v})}
                      className={`min-h-[42px] px-1 rounded-lg text-xs font-medium transition-colors truncate cursor-pointer disabled:cursor-not-allowed ${
                        view.tactics.tieBreaker === opt.v
                          ? 'bg-[#C9A45C] text-[#0E1012] font-semibold'
                          : 'bg-[#191D23] text-[#A2A7B0] hover:text-white'
                      }`}
                    >
                      {opt.l}
                    </button>
                  ))}
                </div>
              </div>

              {/* Turn Timer */}
              <div className="rounded-xl border border-white/8 bg-[#101316] p-3.5">
                <p className="text-xs font-medium text-[#A2A7B0]">Timer per Turno</p>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {(
                    [
                      {v: 45, l: '45s'},
                      {v: 90, l: '90s'},
                      {v: 0, l: 'Manuale'},
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.v}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onUpdateTactics({preset: 'CUSTOM', turnDurationSec: opt.v})}
                      className={`min-h-[42px] rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed ${
                        view.tactics.turnDurationSec === opt.v
                          ? 'bg-[#C9A45C] text-[#0E1012] font-semibold'
                          : 'bg-[#191D23] text-[#A2A7B0] hover:text-white'
                      }`}
                    >
                      {opt.l}
                    </button>
                  ))}
                </div>
              </div>

              {/* GM Intensity */}
              <div className="rounded-xl border border-white/8 bg-[#101316] p-3.5">
                <p className="text-xs font-medium text-[#A2A7B0]">Eventi Game Master</p>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {(
                    [
                      {v: 'CLASSIC', l: 'Essenziali'},
                      {v: 'STANDARD', l: 'Standard'},
                      {v: 'HIGH_TENSION', l: 'Alta Tens.'},
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.v}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onUpdateTactics({preset: 'CUSTOM', gmIntensity: opt.v})}
                      className={`min-h-[42px] px-1 rounded-lg text-xs font-medium transition-colors truncate cursor-pointer disabled:cursor-not-allowed ${
                        view.tactics.gmIntensity === opt.v
                          ? 'bg-[#C9A45C] text-[#0E1012] font-semibold'
                          : 'bg-[#191D23] text-[#A2A7B0] hover:text-white'
                      }`}
                    >
                      {opt.l}
                    </button>
                  ))}
                </div>
              </div>

              {/* Boolean Toggles */}
              <div className="rounded-xl border border-white/8 bg-[#101316] p-3.5 flex flex-col justify-between gap-1">
                <label className="min-h-[40px] flex items-center justify-between gap-2 text-xs text-[#C4C7CE] cursor-pointer">
                  <span>Reclutamento (se resta 1 Traditore)</span>
                  <input
                    type="checkbox"
                    disabled={!isHost}
                    checked={view.tactics.recruitmentEnabled}
                    onChange={(e) =>
                      onUpdateTactics({preset: 'CUSTOM', recruitmentEnabled: e.target.checked})
                    }
                    className="w-5 h-5 accent-[#C9A45C] shrink-0"
                  />
                </label>
                <label className="min-h-[40px] flex items-center justify-between gap-2 text-xs text-[#C4C7CE] cursor-pointer">
                  <span>Nascondi identità nel Finale</span>
                  <input
                    type="checkbox"
                    disabled={!isHost}
                    checked={view.tactics.hideFinalRoles}
                    onChange={(e) =>
                      onUpdateTactics({preset: 'CUSTOM', hideFinalRoles: e.target.checked})
                    }
                    className="w-5 h-5 accent-[#C9A45C] shrink-0"
                  />
                </label>
              </div>
            </div>

            {/* Solo Test Role Option */}
            {isSolo && (
              <div className="mt-4 rounded-xl border border-white/8 bg-[#101316] p-3.5">
                <p className="text-xs font-medium text-[#A2A7B0] mb-2">
                  Ruolo desiderato (solo per Modalità Singola)
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      {v: 'RANDOM', l: 'Casuale'},
                      {v: 'FAITHFUL', l: 'Da Leale'},
                      {v: 'TRAITOR', l: 'Da Traditore'},
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.v}
                      type="button"
                      onClick={() => setSoloRoleChoice(opt.v)}
                      className={`min-h-[44px] px-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                        soloRoleChoice === opt.v
                          ? 'bg-[#C9A45C] text-[#0E1012] font-semibold'
                          : 'bg-[#191D23] text-[#A2A7B0] hover:text-white'
                      }`}
                    >
                      {opt.l}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {error && (
              <div className="mt-4 rounded-xl border border-[#C94A4A]/40 bg-[#C94A4A]/10 px-4 py-2.5 text-xs text-[#F2A7A7]">
                {error}
              </div>
            )}

            {/* Desktop Launch CTA */}
            <div className="hidden lg:block mt-6">
              {isHost ? (
                <button
                  type="button"
                  disabled={!canStart}
                  onClick={() => onLaunch(soloRoleChoice === 'RANDOM' ? undefined : soloRoleChoice)}
                  className="w-full min-h-[48px] rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#D6B46E] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Play className="w-4 h-4" />
                  <span>
                    {canStart
                      ? `Avvia Partita (${view.players.length} giocatori)`
                      : 'Servono almeno 4 giocatori per iniziare'}
                  </span>
                </button>
              ) : (
                <p className="text-center text-sm text-[#A2A7B0] py-3">
                  In attesa che il creatore della stanza avvii la partita...
                </p>
              )}
            </div>
          </section>
        </div>
      </main>

      {/* Mobile Sticky Bottom Launch CTA (Thumb Zone) */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 p-3 pb-safe bg-gradient-to-t from-[#0E1012] via-[#0E1012]/95 to-transparent">
        {isHost ? (
          <button
            type="button"
            disabled={!canStart}
            onClick={() => onLaunch(soloRoleChoice === 'RANDOM' ? undefined : soloRoleChoice)}
            className="w-full min-h-[48px] rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm flex items-center justify-center gap-2 shadow-xl disabled:opacity-45 transition-transform active:scale-[0.98] cursor-pointer"
          >
            <Play className="w-4 h-4" />
            <span>
              {canStart
                ? `Avvia Partita (${view.players.length} giocatori)`
                : 'Aggiungi almeno 4 giocatori'}
            </span>
          </button>
        ) : (
          <div className="w-full min-h-[48px] rounded-xl border border-white/10 bg-[#15181C]/86 backdrop-blur-sm text-[#A2A7B0] text-sm flex items-center justify-center">
            In attesa dell’host per l’avvio...
          </div>
        )}
      </div>
      <FeedbackModal
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        defaultNickname={me?.name}
        gameView={view}
      />
    </div>
  );
};
