import React, {useEffect, useState} from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  HelpCircle,
  RotateCcw,
  Scale,
  Shield,
  Sparkles,
  Trophy,
  XCircle,
} from 'lucide-react';
import type {ClientGameView, MiniGameChallenge} from '../engine/types.ts';

interface MiniGameChallengeViewProps {
  challenge: MiniGameChallenge;
  view: ClientGameView;
  onSubmitResult: (won: boolean, answer: string) => void;
  onAdvance: () => void;
}

export const MiniGameChallengeView: React.FC<MiniGameChallengeViewProps> = ({
  challenge,
  view,
  onSubmitResult,
  onAdvance,
}) => {
  const me = view.players.find((p) => p.id === view.meId);
  const isAlive = Boolean(me?.alive);
  const myResult = view.myChallengeResult;
  const hasSubmitted = Boolean(myResult || view.myCurrentAction);

  const [timeLeft, setTimeLeft] = useState(challenge.timeLimitSec);
  const [cipherInput, setCipherInput] = useState('');
  const [selectedChest, setSelectedChest] = useState<string>('');

  // Goblet memory state
  const [gobletPlaybackIndex, setGobletPlaybackIndex] = useState<number>(-1);
  const [isPlaybackActive, setIsPlaybackActive] = useState<boolean>(true);
  const [playerGobletInput, setPlayerGobletInput] = useState<number[]>([]);

  // Sound chime
  const playBeep = (freq: number) => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.17);
    } catch {
      // Audio optional
    }
  };

  // Timer countdown
  useEffect(() => {
    if (hasSubmitted) return;
    const interval = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          if (!hasSubmitted && isAlive) {
            onSubmitResult(false, 'TEMPO_SCADUTO');
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [hasSubmitted, isAlive, onSubmitResult]);

  // Goblet playback sequence sequence
  useEffect(() => {
    if (challenge.type !== 'GOBLET_MEMORY' || !challenge.gobletSequence || hasSubmitted) return;
    setIsPlaybackActive(true);
    setPlayerGobletInput([]);
    setGobletPlaybackIndex(-1);

    const seq = challenge.gobletSequence;
    let step = 0;
    const timer = window.setInterval(() => {
      if (step < seq.length) {
        setGobletPlaybackIndex(seq[step]);
        playBeep(320 + seq[step] * 90);
        step += 1;
      } else {
        window.clearInterval(timer);
        setGobletPlaybackIndex(-1);
        setIsPlaybackActive(false);
      }
    }, 650);

    return () => window.clearInterval(timer);
  }, [challenge.id, challenge.type, hasSubmitted]);

  // Cipher check
  const handleCipherSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (hasSubmitted || !isAlive) return;
    const clean = cipherInput.trim().toUpperCase();
    const isCorrect = clean === (challenge.cipherSolution || '').toUpperCase();
    onSubmitResult(isCorrect, clean);
  };

  // Goblet click
  const handleGobletClick = (idx: number) => {
    if (hasSubmitted || !isAlive || isPlaybackActive) return;
    playBeep(320 + idx * 90);
    const nextInput = [...playerGobletInput, idx];
    setPlayerGobletInput(nextInput);

    const targetSeq = challenge.gobletSequence || [];
    // Verify latest tap
    const currentStep = nextInput.length - 1;
    if (nextInput[currentStep] !== targetSeq[currentStep]) {
      // Wrong tap
      onSubmitResult(false, 'SEQUENZA_ERRATA');
      return;
    }

    if (nextInput.length === targetSeq.length) {
      // Completed successfully!
      onSubmitResult(true, 'SEQUENZA_PERFETTA');
    }
  };

  // Scale submit
  const handleScaleSubmit = () => {
    if (hasSubmitted || !isAlive || !selectedChest) return;
    const opt = (challenge.scaleOptions || []).find((o) => o.id === selectedChest);
    onSubmitResult(Boolean(opt?.isCorrect), selectedChest);
  };

  return (
    <div className="rounded-2xl border border-[#C9A45C]/35 bg-[#15181C]/88 backdrop-blur-sm p-5 sm:p-6 space-y-6">
      {/* Header with Title and Timer */}
      <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/8">
        <div>
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-[#C9A45C]" />
            <span className="text-xs font-semibold uppercase tracking-wider text-[#C9A45C]">
              Sfida del Castello · Giorno {challenge.round}
            </span>
          </div>
          <h2 className="mt-1 font-display text-xl sm:text-2xl font-semibold text-[#F4F3EE]">
            {challenge.title}
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-[#A2A7B0] leading-relaxed">
            {challenge.description}
          </p>
        </div>

        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/10 bg-[#0E1012] font-mono text-sm font-semibold tabular-nums shrink-0">
          <Clock className="w-3.5 h-3.5 text-[#C9A45C]" />
          <span className={timeLeft <= 8 ? 'text-[#F09A9A]' : 'text-[#E9D39D]'}>
            0:{String(timeLeft).padStart(2, '0')}
          </span>
        </div>
      </div>

      {/* Stakes Badges: Reward vs Malus */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-[#4DA37A]/35 bg-[#4DA37A]/10 p-3 flex items-start gap-2.5">
          <Award className="w-4 h-4 text-[#8FD1AE] mt-0.5 shrink-0" />
          <div className="text-xs">
            <span className="font-semibold text-[#8FD1AE]">Premio per la vittoria:</span>
            <p className="mt-0.5 text-[#D6EFE2]">{challenge.rewardLabel}</p>
          </div>
        </div>

        <div className="rounded-xl border border-[#C94A4A]/35 bg-[#C94A4A]/10 p-3 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-[#F09A9A] mt-0.5 shrink-0" />
          <div className="text-xs">
            <span className="font-semibold text-[#F09A9A]">Malus per il fallimento:</span>
            <p className="mt-0.5 text-[#FAD4D4]">{challenge.malusLabel}</p>
          </div>
        </div>
      </div>

      {/* Interactive Challenge Body */}
      {!hasSubmitted ? (
        <div className="space-y-5">
          {/* 1. CIPHER WORD CHALLENGE */}
          {challenge.type === 'CIPHER' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-white/10 bg-[#0E1012] p-5 text-center space-y-3">
                <span className="text-xs text-[#8E949E]">Lettere disordinate:</span>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {(challenge.scrambledWord || '').split('').map((letter, idx) => (
                    <button
                      key={`${letter}_${idx}`}
                      type="button"
                      onClick={() => setCipherInput((prev) => prev + letter)}
                      className="min-h-[44px] min-w-[44px] px-3 rounded-lg border border-[#C9A45C]/40 bg-[#1D2128] font-mono text-lg font-bold text-[#E9D39D] hover:bg-[#C9A45C]/20 transition-colors cursor-pointer"
                    >
                      {letter}
                    </button>
                  ))}
                </div>
                {challenge.cipherHint && (
                  <p className="text-xs text-[#C4C7CE] italic mt-2">
                    Indizio: {challenge.cipherHint}
                  </p>
                )}
              </div>

              <form onSubmit={handleCipherSubmit} className="space-y-3">
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    maxLength={15}
                    value={cipherInput}
                    onChange={(e) => setCipherInput(e.target.value.toUpperCase())}
                    placeholder="Componi la parola decifrata..."
                    className="flex-1 min-h-[46px] rounded-xl border border-white/12 bg-[#0E1012] px-4 font-mono text-base tracking-widest text-[#F4F3EE] placeholder-[#5D636E] focus:outline-none focus:border-[#C9A45C]"
                  />
                  <button
                    type="button"
                    onClick={() => setCipherInput('')}
                    title="Cancella lettere"
                    className="min-h-[46px] px-3 rounded-xl border border-white/12 text-xs text-[#8E949E] hover:text-white"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={!cipherInput.trim()}
                  className="w-full min-h-[48px] rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm hover:bg-[#D6B46E] disabled:opacity-40 transition-colors cursor-pointer"
                >
                  Conferma Soluzione
                </button>
              </form>
            </div>
          )}

          {/* 2. GOBLET MEMORY CHALLENGE */}
          {challenge.type === 'GOBLET_MEMORY' && (
            <div className="space-y-4">
              <div className="text-center">
                <p className="text-xs text-[#8E949E]">
                  {isPlaybackActive
                    ? 'Osserva con attenzione la sequenza di luce...'
                    : `Tocca i calici nell'ordine esatto (${playerGobletInput.length}/${challenge.gobletSequence?.length})`}
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {(challenge.gobletNames || []).map((name, idx) => {
                  const isFlashing = gobletPlaybackIndex === idx;
                  const colors = [
                    'border-[#C9A45C] text-[#E9D39D]',
                    'border-[#C94A4A] text-[#F09A9A]',
                    'border-[#4DA37A] text-[#8FD1AE]',
                    'border-[#7A93AC] text-[#BDD3E8]',
                  ];
                  return (
                    <button
                      key={name}
                      type="button"
                      disabled={isPlaybackActive}
                      onClick={() => handleGobletClick(idx)}
                      className={`min-h-[96px] p-4 rounded-xl border flex flex-col items-center justify-center gap-2 transition-all cursor-pointer ${
                        isFlashing
                          ? 'bg-white/20 scale-105 border-white shadow-xl'
                          : 'bg-[#101316] border-white/10 hover:border-white/30'
                      } ${colors[idx % colors.length]}`}
                    >
                      <Sparkles
                        className={`w-6 h-6 ${isFlashing ? 'animate-pulse text-white' : ''}`}
                      />
                      <span className="text-xs font-semibold text-center">{name}</span>
                    </button>
                  );
                })}
              </div>

              {isPlaybackActive && (
                <div className="text-center text-xs text-[#C9A45C] animate-pulse">
                  Riproduzione in corso...
                </div>
              )}
            </div>
          )}

          {/* 3. GOLD SCALE DEDUCTION CHALLENGE */}
          {challenge.type === 'GOLD_SCALE' && (
            <div className="space-y-4">
              <p className="text-xs text-[#8E949E] text-center">
                {challenge.scaleQuestion}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {(challenge.scaleOptions || []).map((opt) => {
                  const selected = selectedChest === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSelectedChest(opt.id)}
                      className={`min-h-[100px] p-4 rounded-xl border text-left flex flex-col justify-between transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#C9A45C] bg-[#C9A45C]/14 text-white'
                          : 'border-white/10 bg-[#101316] text-[#A2A7B0] hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-display text-sm font-semibold text-[#F4F3EE]">
                          {opt.label}
                        </span>
                        <Scale className="w-4 h-4 text-[#C9A45C]" />
                      </div>
                      <p className="text-xs text-[#8E949E] mt-2 leading-relaxed">{opt.clue}</p>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={!selectedChest}
                onClick={handleScaleSubmit}
                className="w-full min-h-[48px] rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm hover:bg-[#D6B46E] disabled:opacity-40 transition-colors cursor-pointer"
              >
                Suggella la Scelta del Forziere
              </button>
            </div>
          )}
        </div>
      ) : (
        /* Result State */
        <div className="rounded-xl border border-white/10 bg-[#0E1012] p-5 text-center space-y-4">
          <div className="flex justify-center">
            {myResult?.won ? (
              <CheckCircle2 className="w-12 h-12 text-[#4DA37A]" />
            ) : (
              <XCircle className="w-12 h-12 text-[#C94A4A]" />
            )}
          </div>
          <div>
            <h3 className="font-display text-lg font-semibold text-white">
              {myResult?.won ? 'Sfida Superata!' : 'Sfida Fallita!'}
            </h3>
            <p className="mt-1 text-sm text-[#A2A7B0]">
              {myResult?.won
                ? `Hai conquistato: ${challenge.rewardLabel}`
                : `Hai subito il malus: ${challenge.malusLabel}`}
            </p>
          </div>

          <button
            type="button"
            onClick={onAdvance}
            className="w-full min-h-[46px] rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm hover:bg-[#D6B46E] transition-colors cursor-pointer"
          >
            Avanza alla Tavola Rotonda
          </button>
        </div>
      )}
    </div>
  );
};
