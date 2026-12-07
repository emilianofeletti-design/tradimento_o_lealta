import React, {useEffect, useState} from 'react';
import {Activity, BookOpen, Ear, Link2, Sparkles, Vote} from 'lucide-react';
import type {ClientGameView} from '../engine/types.ts';
import {PlayerAvatar} from './PlayerAvatar.tsx';

interface DossierPanelProps {
  view: ClientGameView;
  initialSection?: 'MATRIX' | 'CHRONICLE' | 'EAVESDROPS';
  mobileCompactMode?: 'DOSSIER' | 'CHRONICLE';
  onWhisperPlayer?: (playerId: string) => void;
}

export const DossierPanel: React.FC<DossierPanelProps> = ({
  view,
  initialSection = 'MATRIX',
  mobileCompactMode,
  onWhisperPlayer,
}) => {
  const [section, setSection] = useState<'MATRIX' | 'CHRONICLE' | 'EAVESDROPS'>(initialSection);
  const nameOf = (id: string) => view.players.find((p) => p.id === id)?.name ?? 'Giocatore';
  const me = view.players.find((p) => p.id === view.meId);
  const isAlive = Boolean(me?.alive);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const rankedSuspects = view.players
    .filter((p) => p.alive)
    .map((p) => ({
      player: p,
      groupSusp: view.dossier.groupSuspicionIndex[p.id] ?? 0,
      mySusp: view.dossier.mySuspicionMap[p.id] ?? 0,
    }))
    .sort((a, b) => b.groupSusp - a.groupSusp);

  const eavesdropCount = view.dossier.eavesdrops?.length ?? 0;

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Mobile-aware Segmented Tab Switch: avoids duplicating Cronaca when mobile bottom nav already separates it */}
      {mobileCompactMode === 'DOSSIER' ? (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-1 p-1 rounded-xl bg-[#15181C]/90 backdrop-blur-sm border border-white/10">
          <button
            type="button"
            onClick={() => setSection('MATRIX')}
            className={`min-h-[44px] lg:min-h-[40px] px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              section === 'MATRIX'
                ? 'bg-[#22262D] text-[#F4F3EE] shadow-sm'
                : 'text-[#8E949E] hover:text-white'
            }`}
          >
            <Activity className="w-3.5 h-3.5 text-[#C9A45C]" />
            <span>Matrice</span>
          </button>

          <button
            type="button"
            onClick={() => setSection('EAVESDROPS')}
            className={`min-h-[44px] lg:min-h-[40px] px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer relative ${
              section === 'EAVESDROPS'
                ? 'bg-[#2E2435] text-[#E0CEF0] border border-[#A874D4]/40 shadow-sm'
                : 'text-[#8E949E] hover:text-white'
            }`}
          >
            <Ear className="w-3.5 h-3.5 text-[#C397EB]" />
            <span>Origliati</span>
            {eavesdropCount > 0 && (
              <span className="font-mono text-[10px] px-1.5 rounded-full bg-[#A874D4]/40 text-white tabular-nums">
                {eavesdropCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSection('CHRONICLE')}
            className={`hidden lg:inline-flex min-h-[40px] px-2 rounded-lg text-xs font-medium items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
              section === 'CHRONICLE'
                ? 'bg-[#22262D] text-[#F4F3EE] shadow-sm'
                : 'text-[#8E949E] hover:text-white'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 text-[#C9A45C]" />
            <span>Cronaca</span>
          </button>
        </div>
      ) : mobileCompactMode === 'CHRONICLE' ? null : (
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#15181C]/90 backdrop-blur-sm border border-white/10">
          <button
            type="button"
            onClick={() => setSection('MATRIX')}
            className={`min-h-[40px] px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
              section === 'MATRIX'
                ? 'bg-[#22262D] text-[#F4F3EE] shadow-sm'
                : 'text-[#8E949E] hover:text-white'
            }`}
          >
            <Activity className="w-3.5 h-3.5 text-[#C9A45C]" />
            <span>Matrice</span>
          </button>

          <button
            type="button"
            onClick={() => setSection('EAVESDROPS')}
            className={`min-h-[40px] px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer relative ${
              section === 'EAVESDROPS'
                ? 'bg-[#2E2435] text-[#E0CEF0] border border-[#A874D4]/40 shadow-sm'
                : 'text-[#8E949E] hover:text-white'
            }`}
          >
            <Ear className="w-3.5 h-3.5 text-[#C397EB]" />
            <span>Origliati</span>
            {eavesdropCount > 0 && (
              <span className="font-mono text-[10px] px-1 rounded-full bg-[#A874D4]/40 text-white tabular-nums">
                {eavesdropCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSection('CHRONICLE')}
            className={`min-h-[40px] px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
              section === 'CHRONICLE'
                ? 'bg-[#22262D] text-[#F4F3EE] shadow-sm'
                : 'text-[#8E949E] hover:text-white'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 text-[#C9A45C]" />
            <span>Cronaca</span>
          </button>
        </div>
      )}

      {/* 1. MATRIX TAB */}
      {section === 'MATRIX' && (
        <div className="space-y-3 sm:space-y-4">
          {/* Group Suspicion Index */}
          <div className="rounded-2xl border border-white/10 bg-[#15181C]/90 backdrop-blur-sm p-3.5 sm:p-4">
            <div className="flex items-baseline justify-between gap-2 pb-3 border-b border-white/8">
              <h3 className="text-sm font-semibold text-[#F4F3EE]">Indice di Sospetto</h3>
              <span className="text-xs text-[#8E949E]">Media gruppo</span>
            </div>

            <div className="mt-3 space-y-3">
              {rankedSuspects.map(({player, groupSusp}) => {
                const barColor =
                  groupSusp >= 55
                    ? 'bg-[#C94A4A]'
                    : groupSusp >= 35
                      ? 'bg-[#C9A45C]'
                      : 'bg-[#4DA37A]';
                const canWhisper =
                  onWhisperPlayer &&
                  isAlive &&
                  player.id !== view.meId &&
                  view.phase !== 'GAME_OVER';

                return (
                  <div key={player.id} className="flex items-center gap-2.5">
                    <PlayerAvatar
                      avatarId={player.avatarId}
                      initials={player.initials}
                      accentHex={player.accentHex}
                      name={player.name}
                      size="sm"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline justify-between gap-2 text-xs mb-1">
                        <span className="font-medium text-[#ECECE8] truncate">
                          {player.name}
                          {player.id === view.meId ? ' (Tu)' : ''}
                        </span>
                        <span className="font-mono text-[#A2A7B0] tabular-nums shrink-0">
                          {groupSusp}% · Cred.{' '}
                          {player.credibility >= 0 ? `+${player.credibility}` : player.credibility}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#0E1012] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-200 ${barColor}`}
                          style={{width: `${Math.min(100, Math.max(4, groupSusp))}%`}}
                        />
                      </div>
                    </div>

                    {canWhisper && (
                      <button
                        type="button"
                        onClick={() => onWhisperPlayer(player.id)}
                        aria-label={`Sussurra a ${player.name}`}
                        title={`Sussurra a ${player.name}`}
                        className="min-h-[36px] min-w-[36px] rounded-lg border border-[#A874D4]/25 bg-[#241B2D]/70 text-[#C397EB] hover:bg-[#2E223A] flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <Ear className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Observed Alliances */}
          <div className="rounded-2xl border border-white/10 bg-[#15181C]/90 backdrop-blur-sm p-3.5 sm:p-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/8">
              <div className="flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-[#C9A45C]" />
                <h3 className="text-sm font-semibold text-[#F4F3EE]">Alleanze Rilevate</h3>
              </div>
              <span className="font-mono text-xs text-[#8E949E] tabular-nums">
                {view.dossier.observedAlliances.length}
              </span>
            </div>

            {view.dossier.observedAlliances.length === 0 ? (
              <p className="mt-3 text-xs text-[#7B818C]">
                Nessuna alleanza consolidata. Le difese reciproche e i voti allineati formano patti
                nel database relazionale.
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-white/6">
                {view.dossier.observedAlliances.map((link) => (
                  <li
                    key={`${link.a}_${link.b}`}
                    className="py-2 flex items-center justify-between text-xs"
                  >
                    <span className="text-[#DCE0E6]">
                      {nameOf(link.a)} · {nameOf(link.b)}
                    </span>
                    <span className="font-mono text-[#8FD1AE] tabular-nums">
                      Intesa {link.strength}%
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Voting History */}
          <div className="rounded-2xl border border-white/10 bg-[#15181C]/90 backdrop-blur-sm p-3.5 sm:p-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/8">
              <div className="flex items-center gap-1.5">
                <Vote className="w-3.5 h-3.5 text-[#C9A45C]" />
                <h3 className="text-sm font-semibold text-[#F4F3EE]">Storico Voti</h3>
              </div>
              <span className="font-mono text-xs text-[#8E949E] tabular-nums">
                {view.dossier.voteHistory.length}
              </span>
            </div>

            {view.dossier.voteHistory.length === 0 ? (
              <p className="mt-3 text-xs text-[#7B818C]">
                I voti di ogni Tavola Rotonda compariranno qui dopo lo spoglio.
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-white/6 lg:max-h-48 lg:overflow-y-auto">
                {[...view.dossier.voteHistory].reverse().map((v, idx) => (
                  <li
                    key={`${v.round}_${v.voterId}_${idx}`}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-[#DCE0E6] truncate">
                      {nameOf(v.voterId)} → {nameOf(v.targetId)}
                    </span>
                    <span className="font-mono text-[#7B818C] tabular-nums shrink-0">
                      G{v.round}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* 2. EAVESDROPS TAB (Origliamenti) */}
      {section === 'EAVESDROPS' && (
        <div className="rounded-2xl border border-white/10 bg-[#15181C]/90 backdrop-blur-sm p-3.5 sm:p-4 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-white/8">
            <div className="flex items-center gap-1.5">
              <Ear className="w-4 h-4 text-[#C397EB]" />
              <h3 className="text-sm font-semibold text-[#F4F3EE]">Origliamenti nei Corridoi</h3>
            </div>
            <span className="font-mono text-xs text-[#8E949E] tabular-nums">
              {eavesdropCount} intercettati
            </span>
          </div>

          {view.myHasSpyPerk && (
            <div className="rounded-xl border border-[#C397EB]/40 bg-[#251A2E]/60 p-3 flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 text-[#C397EB] shrink-0 mt-0.5" />
              <div className="text-xs">
                <span className="font-semibold text-[#E0CEF0]">Orecchio della Spia Attivo</span>
                <p className="text-[#C4B2D8] mt-0.5 leading-relaxed">
                  Hai vinto il perk d’indagine: la tua probabilità di origliare le conversazioni segrete è raddoppiata e le parole sono meno distorte.
                </p>
              </div>
            </div>
          )}

          {eavesdropCount === 0 ? (
            <div className="py-8 text-center space-y-2">
              <Ear className="w-8 h-8 text-[#A874D4]/40 mx-auto" />
              <p className="text-xs text-[#8E949E]">
                Nessun sussurro intercettato nei corridoi.
              </p>
              <p className="text-[11px] text-[#69707C] max-w-xs mx-auto">
                Quando altri ospiti scambiano segreti 1-a-1 nella sezione Sussurri, frammenti parziali e offuscati verranno registrati qui.
              </p>
            </div>
          ) : (
            <div className="space-y-3 lg:max-h-[60vh] lg:overflow-y-auto">
              {[...view.dossier.eavesdrops].reverse().map((f) => {
                const clarityBadge =
                  f.clarity === 'HIGH'
                    ? {label: 'Alta', color: 'border-[#4DA37A]/50 bg-[#4DA37A]/15 text-[#8FD1AE]'}
                    : f.clarity === 'MEDIUM'
                      ? {label: 'Media', color: 'border-[#C9A45C]/50 bg-[#C9A45C]/15 text-[#E9D39D]'}
                      : {label: 'Bassa', color: 'border-white/10 bg-[#1D2128] text-[#8E949E]'};

                return (
                  <div
                    key={f.id}
                    className="p-3.5 rounded-xl border border-[#A874D4]/25 bg-[#1A1622] space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#D8C4EC] truncate">
                        {f.speakerName} → {f.listenerName}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full border ${clarityBadge.color}`}
                        >
                          {clarityBadge.label}
                        </span>
                        <span className="font-mono text-[10px] text-[#8E949E]">
                          G{f.round}
                        </span>
                      </div>
                    </div>

                    <p className="text-xs font-mono text-[#F4EDFA] italic bg-[#0E0C12] p-2.5 rounded-lg border border-white/6 leading-relaxed">
                      "{f.garbledText}"
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. CHRONICLE TAB */}
      {section === 'CHRONICLE' && (
        <div className="rounded-2xl border border-white/10 bg-[#15181C]/90 backdrop-blur-sm p-3.5 sm:p-4">
          <div className="flex items-center justify-between pb-3 border-b border-white/8">
            <h3 className="text-sm font-semibold text-[#F4F3EE]">Cronaca Procedurale</h3>
            <span className="font-mono text-xs text-[#8E949E] tabular-nums">
              {view.chronicle.length} eventi
            </span>
          </div>

          <ol className="mt-3 space-y-3 lg:max-h-[60vh] lg:overflow-y-auto">
            {view.chronicle.map((entry) => {
              const titleColor =
                entry.tone === 'danger'
                  ? 'text-[#F09A9A]'
                  : entry.tone === 'emerald'
                    ? 'text-[#8FD1AE]'
                    : entry.tone === 'gold'
                      ? 'text-[#E9D39D]'
                      : 'text-[#F4F3EE]';
              return (
                <li
                  key={entry.id}
                  className="pb-3 border-b border-white/6 last:border-b-0 last:pb-0"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <p className={`text-xs font-semibold ${titleColor}`}>{entry.title}</p>
                    <span className="font-mono text-[11px] text-[#7B818C] tabular-nums shrink-0">
                      G{entry.round}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#A2A7B0] leading-relaxed">{entry.body}</p>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
};
