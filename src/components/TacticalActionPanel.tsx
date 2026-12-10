import React, {useEffect, useState} from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coins,
  Ear,
  Eye,
  EyeOff,
  FastForward,
  Flame,
  Lock,
  MessageSquare,
  Moon,
  RotateCcw,
  Shield,
  Skull,
  Swords,
  UserPlus,
} from 'lucide-react';
import {ARCHETYPES} from '../engine/personalities.ts';
import type {ClientGameView, FireChoice, MissionStance} from '../engine/types.ts';
import type {ChatChannel} from './ChatPanel.tsx';
import {MiniGameChallengeView} from './MiniGameChallengeView.tsx';
import {PlayerAvatar} from './PlayerAvatar.tsx';

interface TacticalActionPanelProps {
  view: ClientGameView;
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
  onRestartToLobby: () => void;
  onSwitchToChat?: (channel?: ChatChannel, partnerId?: string) => void;
}

const COMPACT_ROSTER_PHASES = new Set<ClientGameView['phase']>([
  'MISSION',
  'MINI_GAME',
  'BANISHMENT_VOTE',
  'NIGHT_CONCLAVE',
  'FIRE_OF_TRUTH',
]);

export const TacticalActionPanel: React.FC<TacticalActionPanelProps> = ({
  view,
  onAction,
  onRestartToLobby,
  onSwitchToChat,
}) => {
  const [roleRevealed, setRoleRevealed] = useState(false);
  const [showLockedChoice, setShowLockedChoice] = useState(false);
  const [selectedTarget, setSelectedTarget] = useState<string>('');
  const [nightMode, setNightMode] = useState<'MURDER' | 'RECRUIT'>('MURDER');
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [mobileRosterOpen, setMobileRosterOpen] = useState<boolean>(
    !COMPACT_ROSTER_PHASES.has(view.phase)
  );

  const me = view.players.find((p) => p.id === view.meId);
  const isPassAndPlay = view.mode === 'PASS_AND_PLAY';
  const isPublicTableView = isPassAndPlay && !me;
  const isHost = Boolean(me?.isHost);
  const isAlive = Boolean(me?.alive);
  const isTraitor = view.myRole === 'TRAITOR';
  const canAdvanceStage = view.mode === 'SOLO_OFFLINE' || isPassAndPlay || isHost;

  // Reset local selection, role reveal & smart-collapse roster on phase/player transitions
  useEffect(() => {
    setSelectedTarget('');
    setShowLockedChoice(false);
    setNightMode('MURDER');
    setMobileRosterOpen(!COMPACT_ROSTER_PHASES.has(view.phase));
    setRoleRevealed(false);
  }, [view.phase, view.round, view.runoffCandidates?.length, view.meId]);

  // Countdown timer
  useEffect(() => {
    if (!view.phaseEndsAt) {
      setSecondsLeft(null);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((view.phaseEndsAt! - Date.now()) / 1000));
      setSecondsLeft(rem);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [view.phaseEndsAt]);

  const alivePlayers = view.players.filter((p) => p.alive);
  const aliveHumans = alivePlayers.filter((p) => !p.isBot);
  const actedHumans = aliveHumans.filter((p) => p.hasActedThisPhase).length;
  const nameOf = (id?: string | null) =>
    view.players.find((p) => p.id === id)?.name ?? 'Giocatore';

  const fellowNames = view.myFellowTraitors.map((id) => nameOf(id));

  // Vote candidates (supports tie-breaker runoff)
  const voteCandidates =
    view.runoffCandidates && view.runoffCandidates.length > 0
      ? alivePlayers.filter((p) => view.runoffCandidates!.includes(p.id) && p.id !== view.meId)
      : alivePlayers.filter((p) => p.id !== view.meId);

  const nightTargets = isTraitor
    ? alivePlayers.filter((p) => p.id !== view.meId && p.visibleRole !== 'TRAITOR')
    : alivePlayers.filter((p) => p.id !== view.meId);

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Privacy Role Veil Strip or Shared Table Banner */}
      {isPublicTableView ? (
        <div className="rounded-2xl border border-[#C9A45C]/30 bg-[#15181C]/90 backdrop-blur-sm p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs text-[#C9A45C] font-medium">
                Tavolo Condiviso · Passa il Telefono
              </p>
              <p className="mt-0.5 text-xs sm:text-sm text-[#DCE0E6]">
                Nessun segreto visibile: tocca il tuo nome nella barra in alto per aprire chat privata o dossier.
              </p>
            </div>
            <Lock className="w-4 h-4 text-[#C9A45C] shrink-0" />
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-white/10 bg-[#15181C]/90 backdrop-blur-sm p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2.5 sm:gap-3">
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs text-[#8E949E] truncate">
                {isPassAndPlay && me ? `${me.name} · ` : 'Identità privata · '}
                {isAlive ? 'In gioco' : 'Eliminato'}
                {view.myHasShield ? ' · Scudo attivo' : ''}
              </p>
              {roleRevealed ? (
                <div className="mt-0.5 sm:mt-1">
                  <p
                    className={`font-display text-base sm:text-lg font-semibold ${
                      isTraitor ? 'text-[#F09A9A]' : 'text-[#8FD1AE]'
                    }`}
                  >
                    {isTraitor ? 'Sei un Traditore' : 'Sei un Leale'}
                  </p>
                  {isTraitor && fellowNames.length > 0 && (
                    <p className="text-xs text-[#C4C7CE] mt-0.5">
                      Complici: <strong className="text-white">{fellowNames.join(', ')}</strong>
                    </p>
                  )}
                </div>
              ) : (
                <p className="mt-0.5 sm:mt-1 text-xs sm:text-sm text-[#C4C7CE] flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#C9A45C] shrink-0" />
                  <span className="truncate">Schermo velato per la privacy</span>
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => setRoleRevealed((r) => !r)}
              className="min-h-[44px] px-3 sm:px-3.5 py-2 rounded-xl border border-white/12 bg-[#1D2128] text-xs font-medium text-[#F4F3EE] hover:bg-[#262B34] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {roleRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4 text-[#C9A45C]" />}
              <span>{roleRevealed ? 'Nascondi' : 'Rivela'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Active GM Procedural Event Banner */}
      {view.activeEvent && view.phase !== 'GAME_OVER' && (
        <div className="rounded-2xl border border-[#C9A45C]/30 bg-[#17191D] p-3 sm:p-4">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-[11px] sm:text-xs font-medium text-[#C9A45C]">Evento Game Master</p>
            <span className="text-[11px] sm:text-xs font-mono text-[#E9D39D] shrink-0">
              {view.activeEvent.effectLabel}
            </span>
          </div>
          <h3 className="mt-0.5 sm:mt-1 text-sm font-semibold text-[#F4F3EE]">
            {view.activeEvent.title}
          </h3>
          <p className="mt-1 text-xs text-[#A2A7B0] leading-relaxed">
            {view.activeEvent.description}
          </p>
          {view.activeEvent.revealedClueText && (
            <p className="mt-2 pt-2 border-t border-white/8 text-xs font-medium text-[#E9D39D]">
              {view.activeEvent.revealedClueText}
            </p>
          )}
        </div>
      )}

      {/* Main Phase Tactical Card */}
      <div className="rounded-2xl border border-white/10 bg-[#15181C]/90 backdrop-blur-sm p-3.5 sm:p-5">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/8">
          <div className="min-w-0">
            <p className="text-xs text-[#C9A45C] font-medium">
              Giorno {view.round}
              {view.mode === 'MULTIPLAYER'
                ? ` · ${actedHumans}/${aliveHumans.length} pronti`
                : isPassAndPlay && me && view.phase !== 'GAME_OVER'
                  ? ` · Turno di ${me.name}`
                  : ''}
            </p>
            <h2 className="mt-0.5 font-display text-lg font-semibold text-[#F4F3EE] truncate">
              {phaseTitle(view.phase)}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {secondsLeft !== null && (
              <span className="font-mono text-sm font-semibold text-[#E9D39D] tabular-nums">
                {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
              </span>
            )}
            {isHost && view.phase !== 'GAME_OVER' && view.mode === 'MULTIPLAYER' && (
              <button
                type="button"
                onClick={() => onAction({type: 'FORCE_ADVANCE'})}
                title="Forza passaggio fase (Host)"
                className="min-h-[40px] px-2.5 rounded-lg border border-white/12 text-xs text-[#A2A7B0] hover:text-white hover:bg-white/5 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5" />
                <span>Avanza</span>
              </button>
            )}
          </div>
        </div>

        {/* PHASE 1: ROLE_REVEAL */}
        {view.phase === 'ROLE_REVEAL' && (
          <div className="mt-3.5 sm:mt-4 space-y-3.5 sm:space-y-4">
            <p className="text-sm text-[#C4C7CE] leading-relaxed">
              Assicurati che nessuno stia guardando il tuo telefono, poi tocca{' '}
              <strong className="text-white">Rivela</strong> qui sopra. Quando sei pronto,
              conferma per iniziare la prima Prova del Tesoro.
            </p>
            {view.myCurrentAction ? (
              <LockedConfirmation label="Ruolo confermato — in attesa del resto del gruppo." />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setRoleRevealed(false);
                  onAction({type: 'CONFIRM_READY'});
                }}
                className="w-full min-h-[50px] rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm hover:bg-[#D6B46E] active:scale-[0.99] transition-all cursor-pointer"
              >
                Ho memorizzato il mio ruolo
              </button>
            )}
          </div>
        )}

        {/* PHASE 2: MISSION */}
        {view.phase === 'MISSION' && (
          <div className="mt-3.5 sm:mt-4 space-y-3">
            {!isAlive ? (
              <SpectatorNotice
                canAdvance={canAdvanceStage}
                onAdvance={() => onAction({type: 'FORCE_ADVANCE'})}
              />
            ) : view.myCurrentAction ? (
              <LockedConfirmation
                label="Mossa della Prova inviata in segreto."
                detail={
                  showLockedChoice
                    ? `Scelta registrata: ${missionLabel(view.myCurrentAction as MissionStance)}`
                    : undefined
                }
                onToggleDetail={() => setShowLockedChoice((s) => !s)}
                detailVisible={showLockedChoice}
              />
            ) : (
              <>
                <p className="text-xs sm:text-sm text-[#A2A7B0]">
                  Scegli la tua condotta segreta nella prova di oggi. Nessuno vedrà la tua scelta.
                </p>
                <div className="grid grid-cols-1 gap-2.5">
                  <button
                    type="button"
                    onClick={() => onAction({type: 'MISSION_STANCE', stance: 'CONTRIBUTE'})}
                    className="min-h-[60px] p-3.5 sm:p-4 rounded-xl border border-white/10 bg-[#101316] hover:border-[#4DA37A]/60 hover:bg-[#161B1F] active:scale-[0.99] text-left transition-all flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#F4F3EE]">Contribuisci al Tesoro</p>
                      <p className="text-xs text-[#8E949E] mt-0.5">
                        Aumenta il montepremi (+€1.250) e consolida la tua credibilità al tavolo.
                      </p>
                    </div>
                    <Coins className="w-5 h-5 text-[#C9A45C] shrink-0" />
                  </button>

                  {view.tactics.shieldMode !== 'DISABLED' && (
                    <button
                      type="button"
                      onClick={() => onAction({type: 'MISSION_STANCE', stance: 'SEEK_SHIELD'})}
                      className="min-h-[60px] p-3.5 sm:p-4 rounded-xl border border-white/10 bg-[#101316] hover:border-[#C9A45C]/60 hover:bg-[#161B1F] active:scale-[0.99] text-left transition-all flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div>
                        <p className="text-sm font-semibold text-[#F4F3EE]">Cerca lo Scudo</p>
                        <p className="text-xs text-[#8E949E] mt-0.5">
                          Concorri per ottenere l’immunità dall’eliminazione notturna dei Traditori.
                        </p>
                      </div>
                      <Shield className="w-5 h-5 text-[#4DA37A] shrink-0" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onAction({type: 'MISSION_STANCE', stance: 'SABOTAGE'})}
                    className="min-h-[60px] p-3.5 sm:p-4 rounded-xl border border-white/10 bg-[#101316] hover:border-[#C94A4A]/60 hover:bg-[#161B1F] active:scale-[0.99] text-left transition-all flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#F4F3EE]">Sabota e Depista</p>
                      <p className="text-xs text-[#8E949E] mt-0.5">
                        Riduce il bottino per creare caos e paranoia. Rischioso sotto lo sguardo degli Analisti.
                      </p>
                    </div>
                    <Swords className="w-5 h-5 text-[#C94A4A] shrink-0" />
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* PHASE 2B: MINI_GAME CHALLENGE */}
        {view.phase === 'MINI_GAME' && (
          <div className="mt-3 sm:mt-4">
            {!isAlive ? (
              <div className="space-y-3">
                <SpectatorNotice
                  canAdvance={canAdvanceStage}
                  onAdvance={() => onAction({type: 'FORCE_ADVANCE'})}
                />
                <button
                  type="button"
                  onClick={() => onAction({type: 'CONFIRM_READY'})}
                  className="w-full min-h-[48px] rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm hover:bg-[#D6B46E] cursor-pointer"
                >
                  Avanza alla Tavola Rotonda (Spettatore)
                </button>
              </div>
            ) : view.activeChallenge ? (
              <MiniGameChallengeView
                challenge={view.activeChallenge}
                view={view}
                onSubmitResult={(won, answer) =>
                  onAction({type: 'MINI_GAME_SUBMIT', won, answer})
                }
                onAdvance={() => onAction({type: 'CONFIRM_READY'})}
              />
            ) : (
              <LockedConfirmation label="Sfida conclusa — in attesa del passaggio alla Tavola Rotonda." />
            )}
          </div>
        )}

        {/* PHASE 3: ROUND_TABLE */}
        {view.phase === 'ROUND_TABLE' && (
          <div className="mt-3.5 sm:mt-4 space-y-3.5 sm:space-y-4">
            <p className="text-sm text-[#C4C7CE] leading-relaxed">
              È il momento del confronto. Usa la chat per discutere gli esiti della prova, lanciare{' '}
              <strong className="text-white">Accuse</strong>, <strong className="text-white">Difese</strong> o{' '}
              <strong className="text-white">Alleanze</strong> e osservare le reazioni dei PNG.
            </p>
            <div className="space-y-2.5">
              {onSwitchToChat && (
                <div className="lg:hidden grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onSwitchToChat('PUBLIC')}
                    className="min-h-[48px] px-3 rounded-xl border border-white/15 bg-[#1D2128] text-xs sm:text-sm font-medium text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4 text-[#C9A45C] shrink-0" />
                    <span>Chat Tavola</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSwitchToChat('WHISPERS')}
                    className="min-h-[48px] px-3 rounded-xl border border-[#A874D4]/35 bg-[#251A2E]/60 text-xs sm:text-sm font-medium text-[#E6D4F4] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Ear className="w-4 h-4 text-[#C397EB] shrink-0" />
                    <span>Sussurri 1-a-1</span>
                  </button>
                </div>
              )}

              {isPassAndPlay ? (
                <button
                  type="button"
                  onClick={() => onAction({type: 'CONFIRM_READY'})}
                  className="w-full min-h-[50px] px-5 rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm hover:bg-[#D6B46E] active:scale-[0.99] transition-all cursor-pointer"
                >
                  Passa alla Votazione di Esilio
                </button>
              ) : !isAlive ? (
                <SpectatorNotice
                  canAdvance={canAdvanceStage}
                  onAdvance={() => onAction({type: 'FORCE_ADVANCE'})}
                />
              ) : view.myCurrentAction ? (
                <LockedConfirmation label="Pronto al voto — in attesa degli altri giocatori." />
              ) : (
                <button
                  type="button"
                  onClick={() => onAction({type: 'CONFIRM_READY'})}
                  className="w-full min-h-[50px] px-5 rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm hover:bg-[#D6B46E] active:scale-[0.99] transition-all cursor-pointer"
                >
                  Passa alla Votazione di Esilio
                </button>
              )}
            </div>
          </div>
        )}

        {/* PHASE 4: BANISHMENT_VOTE — compact 2-col thumb grid on phones */}
        {view.phase === 'BANISHMENT_VOTE' && (
          <div className="mt-3.5 sm:mt-4 space-y-3.5 sm:space-y-4">
            {!isAlive ? (
              <SpectatorNotice
                canAdvance={canAdvanceStage}
                onAdvance={() => onAction({type: 'FORCE_ADVANCE'})}
              />
            ) : view.myCurrentAction ? (
              <LockedConfirmation
                label="Voto segreto depositato sulla lavagna."
                detail={
                  showLockedChoice ? `Hai votato: ${nameOf(view.myCurrentAction)}` : undefined
                }
                onToggleDetail={() => setShowLockedChoice((s) => !s)}
                detailVisible={showLockedChoice}
              />
            ) : (
              <>
                <p className="text-xs sm:text-sm text-[#A2A7B0]">
                  {view.runoffCandidates
                    ? 'Ballottaggio decisivo: seleziona chi mandare in esilio tra i giocatori in parità.'
                    : 'Seleziona in segreto il giocatore che sospetti sia un Traditore.'}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {voteCandidates.map((p) => {
                    const selected = selectedTarget === p.id;
                    const susp = view.dossier.groupSuspicionIndex[p.id] ?? 0;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedTarget(p.id)}
                        className={`min-h-[54px] px-2 sm:px-3.5 py-2 rounded-xl border text-left transition-colors flex items-center justify-between gap-1.5 sm:gap-2 cursor-pointer ${
                          selected
                            ? 'border-[#C94A4A] bg-[#C94A4A]/18 text-white'
                            : 'border-white/10 bg-[#101316] text-[#ECECE8] hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                          <PlayerAvatar
                            avatarId={p.avatarId}
                            initials={p.initials}
                            accentHex={p.accentHex}
                            name={p.name}
                            size="sm"
                          />
                          <span className="text-xs sm:text-sm font-medium truncate">{p.name}</span>
                        </div>
                        <span className="font-mono text-[11px] sm:text-xs text-[#8E949E] tabular-nums shrink-0">
                          {susp}%
                        </span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={!selectedTarget}
                  onClick={() => {
                    if (selectedTarget) {
                      onAction({type: 'BANISHMENT_VOTE', targetId: selectedTarget});
                    }
                  }}
                  className="w-full min-h-[50px] rounded-xl bg-[#C94A4A] text-white font-semibold text-sm hover:bg-[#D65858] active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer"
                >
                  {selectedTarget
                    ? `Conferma voto segreto su ${nameOf(selectedTarget)}`
                    : 'Seleziona un nome da esiliare'}
                </button>
              </>
            )}
          </div>
        )}

        {/* PHASE 5: BANISHMENT_REVEAL */}
        {view.phase === 'BANISHMENT_REVEAL' && (
          <div className="mt-3.5 sm:mt-4 space-y-4">
            {view.lastResolution?.banishedPlayerId ? (
              <div className="rounded-xl border border-white/10 bg-[#101316] p-4">
                <p className="text-xs text-[#8E949E]">Giocatore esiliato</p>
                <p className="mt-1 font-display text-xl font-semibold text-white">
                  {nameOf(view.lastResolution.banishedPlayerId)}
                </p>
                <p
                  className={`mt-1 text-sm font-medium ${
                    view.lastResolution.banishedRole === 'TRAITOR'
                      ? 'text-[#8FD1AE]'
                      : view.lastResolution.banishedRole === 'FAITHFUL'
                        ? 'text-[#F09A9A]'
                        : 'text-[#E9D39D]'
                  }`}
                >
                  {view.lastResolution.banishedRole === 'TRAITOR'
                    ? 'Identità rivelata: era un Traditore'
                    : view.lastResolution.banishedRole === 'FAITHFUL'
                      ? 'Identità rivelata: era un Leale'
                      : 'Identità sigillata fino al Fuoco della Verità'}
                </p>
              </div>
            ) : (
              <p className="text-sm text-[#C4C7CE]">
                Nessun giocatore è stato esiliato in questo turno.
              </p>
            )}

            {/* Vote Breakdown */}
            {view.lastResolution?.voteTally && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#A2A7B0]">Riepilogo voti svelati</p>
                <div className="divide-y divide-white/6 rounded-xl border border-white/8 bg-[#101316] px-3.5">
                  {Object.entries(view.lastResolution.voteTally)
                    .sort((a, b) => b[1].length - a[1].length)
                    .map(([targetId, voters]) => (
                      <div
                        key={targetId}
                        className="py-2.5 flex items-baseline justify-between gap-3 text-xs"
                      >
                        <span className="font-medium text-[#F4F3EE] shrink-0">
                          {nameOf(targetId)}{' '}
                          <span className="font-mono text-[#E9D39D] tabular-nums">
                            ({voters.length})
                          </span>
                        </span>
                        <span className="text-[#8E949E] text-right">
                          {voters.map((v) => nameOf(v)).join(', ')}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {isPassAndPlay ? (
              <button
                type="button"
                onClick={() => onAction({type: 'CONFIRM_READY'})}
                className="w-full min-h-[50px] rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm hover:bg-[#D6B46E] transition-colors cursor-pointer"
              >
                Prosegui verso la Notte
              </button>
            ) : !isAlive ? (
              <SpectatorNotice
                canAdvance={canAdvanceStage}
                onAdvance={() => onAction({type: 'FORCE_ADVANCE'})}
              />
            ) : !view.myCurrentAction ? (
              <button
                type="button"
                onClick={() => onAction({type: 'CONFIRM_READY'})}
                className="w-full min-h-[50px] rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm hover:bg-[#D6B46E] transition-colors cursor-pointer"
              >
                Prosegui verso la Notte
              </button>
            ) : (
              <LockedConfirmation label="Pronto per la notte — in attesa degli altri giocatori." />
            )}
          </div>
        )}

        {/* PHASE 6: NIGHT_CONCLAVE — 2-col thumb grid + 1-tap Traitor Tower chat button */}
        {view.phase === 'NIGHT_CONCLAVE' && (
          <div className="mt-3.5 sm:mt-4 space-y-3.5 sm:space-y-4">
            {!isAlive ? (
              <SpectatorNotice
                canAdvance={canAdvanceStage}
                onAdvance={() => onAction({type: 'FORCE_ADVANCE'})}
              />
            ) : view.myCurrentAction ? (
              <LockedConfirmation
                label={
                  isTraitor
                    ? 'Ordine dei Traditori registrato in segreto.'
                    : 'Dossier notturno aggiornato in segreto.'
                }
              />
            ) : isTraitor ? (
              <>
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2 text-xs sm:text-sm text-[#C4C7CE]">
                    <Moon className="w-4 h-4 text-[#C94A4A] mt-0.5 shrink-0" />
                    <p>
                      Torre dei Traditori: scegli il Leale da eliminare questa notte.
                    </p>
                  </div>
                  {onSwitchToChat && (
                    <button
                      type="button"
                      onClick={() => onSwitchToChat('TRAITORS')}
                      className="min-h-[40px] px-2.5 rounded-xl border border-[#C94A4A]/45 bg-[#C94A4A]/15 text-[#FAD4D4] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Moon className="w-3.5 h-3.5" />
                      <span>Chat Torre</span>
                    </button>
                  )}
                </div>

                {view.canRecruitTonight && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setNightMode('MURDER')}
                      className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                        nightMode === 'MURDER'
                          ? 'border-[#C94A4A] bg-[#C94A4A]/16 text-white'
                          : 'border-white/10 bg-[#101316] text-[#A2A7B0]'
                      }`}
                    >
                      <Skull className="w-4 h-4 shrink-0" />
                      <span>Elimina Leale</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNightMode('RECRUIT')}
                      className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                        nightMode === 'RECRUIT'
                          ? 'border-[#C9A45C] bg-[#C9A45C]/16 text-[#E9D39D]'
                          : 'border-white/10 bg-[#101316] text-[#A2A7B0]'
                      }`}
                    >
                      <UserPlus className="w-4 h-4 shrink-0" />
                      <span>Recluta</span>
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  {nightTargets.map((p) => {
                    const selected = selectedTarget === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedTarget(p.id)}
                        className={`min-h-[52px] px-2.5 sm:px-3.5 py-2 rounded-xl border text-left transition-colors flex items-center justify-between gap-1.5 cursor-pointer ${
                          selected
                            ? 'border-[#C94A4A] bg-[#C94A4A]/18 text-white'
                            : 'border-white/10 bg-[#101316] text-[#ECECE8] hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <PlayerAvatar
                            avatarId={p.avatarId}
                            initials={p.initials}
                            accentHex={p.accentHex}
                            name={p.name}
                            size="sm"
                          />
                          <span className="text-xs sm:text-sm font-medium truncate">{p.name}</span>
                        </div>
                        {p.publicShieldVisible && (
                          <Shield className="w-3.5 h-3.5 text-[#4DA37A] shrink-0" aria-label="Scudo" />
                        )}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={!selectedTarget}
                  onClick={() => {
                    if (selectedTarget) {
                      onAction({
                        type: 'NIGHT_ACTION',
                        targetId: selectedTarget,
                        mode: nightMode,
                      });
                    }
                  }}
                  className="w-full min-h-[50px] rounded-xl bg-[#C94A4A] text-white font-semibold text-sm hover:bg-[#D65858] active:scale-[0.99] disabled:opacity-40 transition-all cursor-pointer"
                >
                  {selectedTarget
                    ? nightMode === 'RECRUIT'
                      ? `Recluta ${nameOf(selectedTarget)} tra i Traditori`
                      : `Conferma bersaglio: ${nameOf(selectedTarget)}`
                    : 'Scegli un bersaglio'}
                </button>
              </>
            ) : (
              <>
                <div className="flex items-start gap-2.5 text-xs sm:text-sm text-[#C4C7CE]">
                  <Moon className="w-4 h-4 text-[#C9A45C] mt-0.5 shrink-0" />
                  <p>
                    Valutazione Notturna privata: annota nel dossier chi sospetti di più mentre tutti
                    usano il telefono.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {nightTargets.map((p) => {
                    const selected = selectedTarget === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedTarget(p.id)}
                        className={`min-h-[52px] px-2.5 sm:px-3.5 py-2 rounded-xl border text-left transition-colors flex items-center justify-between gap-1.5 cursor-pointer ${
                          selected
                            ? 'border-[#C9A45C] bg-[#C9A45C]/15 text-white'
                            : 'border-white/10 bg-[#101316] text-[#ECECE8] hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <PlayerAvatar
                            avatarId={p.avatarId}
                            initials={p.initials}
                            accentHex={p.accentHex}
                            name={p.name}
                            size="sm"
                          />
                          <span className="text-xs sm:text-sm font-medium truncate">{p.name}</span>
                        </div>
                        <span className="font-mono text-[11px] sm:text-xs text-[#8E949E] tabular-nums shrink-0">
                          {view.dossier.mySuspicionMap[p.id] ?? 25}%
                        </span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={!selectedTarget}
                  onClick={() => {
                    if (selectedTarget) {
                      onAction({type: 'NIGHT_ACTION', targetId: selectedTarget});
                    }
                  }}
                  className="w-full min-h-[50px] rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm hover:bg-[#D6B46E] active:scale-[0.99] disabled:opacity-40 transition-all cursor-pointer"
                >
                  {selectedTarget
                    ? `Segna ${nameOf(selectedTarget)} nel Dossier`
                    : 'Seleziona il tuo sospettato'}
                </button>
              </>
            )}
          </div>
        )}

        {/* PHASE 7: BREAKFAST_REVEAL */}
        {view.phase === 'BREAKFAST_REVEAL' && (
          <div className="mt-3.5 sm:mt-4 space-y-4">
            <div className="rounded-xl border border-white/10 bg-[#101316] p-4">
              {view.lastResolution?.murderedPlayerId ? (
                <>
                  <p className="text-xs text-[#F09A9A] font-medium">Eliminazione notturna</p>
                  <p className="mt-1 font-display text-xl font-semibold text-white">
                    {nameOf(view.lastResolution.murderedPlayerId)} non è arrivato a colazione
                  </p>
                  <p className="mt-1 text-xs text-[#A2A7B0]">
                    La sua sedia resta vuota: era un Leale, eliminato dai Traditori durante la notte.
                  </p>
                </>
              ) : view.lastResolution?.shieldBlockedMurder ? (
                <>
                  <p className="text-xs text-[#8FD1AE] font-medium">Attacco respinto</p>
                  <p className="mt-1 font-display text-xl font-semibold text-white">
                    Tutti gli ospiti sono presenti a colazione
                  </p>
                  <p className="mt-1 text-xs text-[#A2A7B0]">
                    Uno Scudo segreto ha bloccato il tentativo dei Traditori nella notte.
                  </p>
                </>
              ) : (
                <>
                  <p className="text-xs text-[#E9D39D] font-medium">Alba silenziosa</p>
                  <p className="mt-1 font-display text-xl font-semibold text-white">
                    Nessuna vittima stanotte
                  </p>
                  <p className="mt-1 text-xs text-[#A2A7B0]">
                    Tutti entrano in sala, ma nell’aria aleggia il sospetto di un reclutamento nella Torre.
                  </p>
                </>
              )}
            </div>

            {isPassAndPlay ? (
              <button
                type="button"
                onClick={() => onAction({type: 'CONFIRM_READY'})}
                className="w-full min-h-[50px] rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm hover:bg-[#D6B46E] transition-colors cursor-pointer"
              >
                Inizia il Giorno {view.round + 1}
              </button>
            ) : !isAlive ? (
              <SpectatorNotice
                canAdvance={canAdvanceStage}
                onAdvance={() => onAction({type: 'FORCE_ADVANCE'})}
              />
            ) : !view.myCurrentAction ? (
              <button
                type="button"
                onClick={() => onAction({type: 'CONFIRM_READY'})}
                className="w-full min-h-[50px] rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm hover:bg-[#D6B46E] transition-colors cursor-pointer"
              >
                Inizia il Giorno {view.round + 1}
              </button>
            ) : (
              <LockedConfirmation label="In attesa che il gruppo inizi la nuova giornata." />
            )}
          </div>
        )}

        {/* PHASE 8: FIRE_OF_TRUTH */}
        {view.phase === 'FIRE_OF_TRUTH' && (
          <div className="mt-3.5 sm:mt-4 space-y-4">
            {!isAlive ? (
              <SpectatorNotice
                canAdvance={canAdvanceStage}
                onAdvance={() => onAction({type: 'FORCE_ADVANCE'})}
              />
            ) : view.myCurrentAction ? (
              <LockedConfirmation label="Sacchetto lanciato nel Fuoco della Verità. In attesa dei finalisti." />
            ) : (
              <>
                <div className="flex items-start gap-2.5 text-sm text-[#C4C7CE]">
                  <Flame className="w-4 h-4 text-[#C9A45C] mt-0.5 shrink-0" />
                  <p>
                    Restano solo {alivePlayers.length} finalisti. Se tutti votano{' '}
                    <strong className="text-white">Termina Partita</strong>, i ruoli vengono svelati
                    (se resta un Traditore, ruba tutto il montepremi). Basta un solo voto per
                    esiliare ancora.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => onAction({type: 'FIRE_CHOICE', choice: 'END_GAME'})}
                    className="min-h-[54px] px-4 py-3 rounded-xl border border-[#4DA37A]/50 bg-[#4DA37A]/12 text-[#E6F4EC] text-sm font-semibold hover:bg-[#4DA37A]/20 transition-colors cursor-pointer"
                  >
                    Termina Partita
                  </button>
                  <button
                    type="button"
                    onClick={() => onAction({type: 'FIRE_CHOICE', choice: 'BANISH_AGAIN'})}
                    className="min-h-[54px] px-4 py-3 rounded-xl border border-[#C94A4A]/55 bg-[#C94A4A]/14 text-[#FAD4D4] text-sm font-semibold hover:bg-[#C94A4A]/22 transition-colors cursor-pointer"
                  >
                    Esilia Ancora
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* PHASE 9: GAME_OVER */}
        {view.phase === 'GAME_OVER' && (
          <div className="mt-3.5 sm:mt-4 space-y-4">
            <div
              className={`rounded-xl border p-4 ${
                view.winner === 'FAITHFUL'
                  ? 'border-[#4DA37A]/45 bg-[#4DA37A]/10'
                  : 'border-[#C94A4A]/45 bg-[#C94A4A]/10'
              }`}
            >
              <p className="text-xs font-medium text-[#E9D39D]">Verdetto Finale</p>
              <h3 className="mt-1 font-display text-2xl font-semibold text-white">
                {view.winner === 'FAITHFUL' ? 'Vincono i Leali' : 'Vincono i Traditori'}
              </h3>
              <p className="mt-2 text-sm text-[#DCE0E6] leading-relaxed">{view.winReason}</p>
            </div>

            {(isHost || isPassAndPlay) && (
              <button
                type="button"
                onClick={onRestartToLobby}
                className="w-full min-h-[50px] rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#D6B46E] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Nuova Partita in Lobby</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Players Table Status Roster — collapsible on mobile during secret phases, always open on desktop */}
      <div className="rounded-2xl border border-white/10 bg-[#15181C]/90 backdrop-blur-sm p-3.5 sm:p-4">
        <button
          type="button"
          onClick={() => setMobileRosterOpen((o) => !o)}
          aria-expanded={mobileRosterOpen}
          className="lg:pointer-events-none w-full min-h-[36px] flex items-center justify-between gap-2 text-left cursor-pointer lg:cursor-default"
        >
          <h3 className="text-sm font-semibold text-[#F4F3EE]">Tavolo Giocatori</h3>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-[#8E949E] tabular-nums">
              {alivePlayers.length} attivi / {view.players.length}
            </span>
            <span className="lg:hidden text-[#8E949E]">
              {mobileRosterOpen ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </span>
          </div>
        </button>

        <ul
          className={`${
            mobileRosterOpen ? 'block' : 'hidden'
          } lg:block divide-y divide-white/6 mt-2.5 pt-2 border-t border-white/8`}
        >
          {view.players.map((p) => {
            const arch = p.archetype ? ARCHETYPES[p.archetype] : null;
            const roleText =
              p.visibleRole === 'TRAITOR'
                ? 'Traditore'
                : p.visibleRole === 'FAITHFUL'
                  ? 'Leale'
                  : null;
            const canWhisperRow =
              isAlive && p.alive && p.id !== view.meId && view.phase !== 'GAME_OVER' && onSwitchToChat;

            return (
              <li
                key={p.id}
                className={`py-2 flex items-center justify-between gap-2.5 ${
                  !p.alive ? 'opacity-50' : ''
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <PlayerAvatar
                    avatarId={p.avatarId}
                    initials={p.initials}
                    accentHex={p.accentHex}
                    name={p.name}
                    alive={p.alive}
                    size="md"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#F4F3EE] truncate">
                      {p.name}
                      {p.id === view.meId ? ' (Tu)' : ''}
                    </p>
                    <p className="text-xs text-[#8E949E] truncate">
                      {!p.alive
                        ? p.eliminatedBy === 'BANISHED'
                          ? `Esiliato G${p.eliminatedRound}`
                          : `Eliminato N${p.eliminatedRound}`
                        : arch
                          ? arch.label
                          : p.connected
                            ? 'Online'
                            : 'Disconnesso'}
                      {roleText && (
                        <>
                          {' · '}
                          <span
                            className={
                              roleText === 'Traditore' ? 'text-[#F09A9A]' : 'text-[#8FD1AE]'
                            }
                          >
                            {roleText}
                          </span>
                        </>
                      )}
                      {p.publicShieldVisible && (
                        <>
                          {' · '}
                          <span className="text-[#8FD1AE]">Scudo</span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                {p.alive && view.phase !== 'GAME_OVER' && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {p.hasActedThisPhase ? (
                      <CheckCircle2 className="w-4 h-4 text-[#4DA37A]" aria-label="Scelta pronta" />
                    ) : (
                      <span className="font-mono text-[11px] text-[#7B818C] tabular-nums">
                        {view.dossier.groupSuspicionIndex[p.id] ?? 0}%
                      </span>
                    )}
                    {canWhisperRow && (
                      <button
                        type="button"
                        onClick={() => onSwitchToChat('WHISPERS', p.id)}
                        aria-label={`Sussurra a ${p.name}`}
                        title={`Sussurra a ${p.name}`}
                        className="min-h-[38px] min-w-[38px] rounded-lg border border-[#A874D4]/25 bg-[#241B2D]/70 text-[#C397EB] hover:bg-[#2E223A] flex items-center justify-center cursor-pointer"
                      >
                        <Ear className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
};

const LockedConfirmation: React.FC<{
  label: string;
  detail?: string;
  detailVisible?: boolean;
  onToggleDetail?: () => void;
}> = ({label, detail, detailVisible, onToggleDetail}) => (
  <div className="rounded-xl border border-[#4DA37A]/35 bg-[#4DA37A]/10 p-4 space-y-2">
    <div className="flex items-center gap-2 text-sm text-[#D6EFE2]">
      <CheckCircle2 className="w-4 h-4 text-[#4DA37A] shrink-0" />
      <span>{label}</span>
    </div>
    {onToggleDetail && (
      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="text-xs text-[#9ABAA9]">
          {detailVisible && detail ? detail : 'Scelta protetta sullo schermo'}
        </span>
        <button
          type="button"
          onClick={onToggleDetail}
          className="min-h-[36px] px-2 text-xs font-medium text-[#E9D39D] hover:underline cursor-pointer"
        >
          {detailVisible ? 'Nascondi' : 'Mostra'}
        </button>
      </div>
    )}
  </div>
);

const SpectatorNotice: React.FC<{canAdvance?: boolean; onAdvance?: () => void}> = ({
  canAdvance,
  onAdvance,
}) => (
  <div className="rounded-xl border border-white/10 bg-[#101316] p-4 space-y-3 text-sm text-[#A2A7B0]">
    <p>
      Sei stato eliminato dal Castello. Puoi seguire la partita e leggere la cronaca fino al
      verdetto finale.
    </p>
    {canAdvance && onAdvance && (
      <button
        type="button"
        onClick={onAdvance}
        className="w-full min-h-[46px] rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm hover:bg-[#D6B46E] transition-colors cursor-pointer"
      >
        Osserva fase successiva
      </button>
    )}
  </div>
);

function phaseTitle(phase: ClientGameView['phase']): string {
  switch (phase) {
    case 'ROLE_REVEAL':
      return 'Assegnazione dei Ruoli';
    case 'MISSION':
      return 'Prova del Tesoro';
    case 'MINI_GAME':
      return "Sfida d'Abilità del Castello";
    case 'ROUND_TABLE':
      return 'Tavola Rotonda';
    case 'BANISHMENT_VOTE':
      return 'Votazione di Esilio';
    case 'BANISHMENT_REVEAL':
      return 'Verdetto dell’Esilio';
    case 'NIGHT_CONCLAVE':
      return 'Torre dei Traditori';
    case 'BREAKFAST_REVEAL':
      return 'Colazione al Castello';
    case 'FIRE_OF_TRUTH':
      return 'Fuoco della Verità';
    case 'GAME_OVER':
      return 'Chiusura del Castello';
    default:
      return 'Sala d’Attesa';
  }
}

function missionLabel(stance: MissionStance): string {
  if (stance === 'CONTRIBUTE') return 'Contribuisci al Tesoro';
  if (stance === 'SEEK_SHIELD') return 'Cerca lo Scudo';
  return 'Sabota e Depista';
}
