import React, {useState} from 'react';
import {
  ArrowRight,
  Bell,
  BellOff,
  Bot,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Loader2,
  RotateCcw,
  Server,
  Shield,
  Smartphone,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {ARCHETYPES} from '../engine/personalities.ts';
import {FeedbackForm} from './FeedbackSection.tsx';
import {PWAInstallButton} from './PWAInstallButton.tsx';
import {AvatarPickerSelector} from './PlayerAvatar.tsx';

interface HomeScreenProps {
  initialRoomCode: string;
  playerName: string;
  onChangeName: (name: string) => void;
  playerAvatarId: string;
  onChangeAvatar: (avatarId: string) => void;
  hasSavedSolo: boolean;
  isConnecting?: boolean;
  hasLocalBackend: boolean | null;
  customServerUrl: string;
  onChangeServerUrl: (url: string) => void;
  error: string | null;
  onClearError: () => void;
  onCreateMultiplayer: (name: string) => void;
  onJoinMultiplayer: (code: string, name: string) => void;
  onStartSolo: (name: string) => void;
  onStartPassAndPlay: (name: string) => void;
  onResumeSolo: () => void;
  pushPermission: NotificationPermission;
  soundEnabled: boolean;
  onRequestPush: () => void;
  onToggleSound: () => void;
}

const MANOR_HERO_IMG = './src/assets/images/manor_round_table_1796587808607.jpg';
const CREST_IMG = './src/assets/images/traditori_crest_1796587808303.jpg';

export const HomeScreen: React.FC<HomeScreenProps> = ({
  initialRoomCode,
  playerName,
  onChangeName,
  playerAvatarId,
  onChangeAvatar,
  hasSavedSolo,
  isConnecting = false,
  hasLocalBackend,
  customServerUrl,
  onChangeServerUrl,
  error,
  onClearError,
  onCreateMultiplayer,
  onJoinMultiplayer,
  onStartSolo,
  onStartPassAndPlay,
  onResumeSolo,
  pushPermission,
  soundEnabled,
  onRequestPush,
  onToggleSound,
}) => {
  const [joinCode, setJoinCode] = useState(initialRoomCode);
  const [activeMode, setActiveMode] = useState<'PASS_AND_PLAY' | 'SOLO' | 'CREATE' | 'JOIN'>(
    initialRoomCode ? 'JOIN' : 'PASS_AND_PLAY'
  );
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onClearError();
    if (activeMode === 'PASS_AND_PLAY') {
      onStartPassAndPlay(playerName);
    } else if (activeMode === 'CREATE') {
      onCreateMultiplayer(playerName);
    } else if (activeMode === 'JOIN') {
      onJoinMultiplayer(joinCode, playerName);
    } else {
      onStartSolo(playerName);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-transparent text-[#ECECE8] flex flex-col">
      {/* Strict 3-zone top bar contract */}
      <header className="sticky top-0 z-30 border-b border-white/8 bg-[#0E1012]/90 backdrop-blur-md pt-safe">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-6 md:gap-8">
          <a
            href="#top"
            className="font-display text-sm sm:text-lg font-semibold tracking-wide sm:tracking-wider text-[#E9D39D] truncate min-w-0"
          >
            Tradimento o Lealtà
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm text-[#A2A7B0]">
            <a
              href="#accesso"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Partita
            </a>
            <a
              href="#fasi"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Meccaniche
            </a>
            <a
              href="#archetipi"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Personalità PNG
            </a>
            <a
              href="#feedback"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Feedback
            </a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={onStartSolo.bind(null, playerName || 'Stratega')}
              className="min-h-[40px] sm:min-h-[42px] px-2.5 sm:px-4 py-2 rounded-lg bg-[#C9A45C] text-[#0E1012] text-xs font-semibold hover:bg-[#D6B46E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Gioca<span className="hidden min-[380px]:inline"> Offline</span>
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Split — balanced 2-column stretch on desktop, thumb-ready stack on mobile */}
        <section
          id="accesso"
          className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-12 lg:pt-12 lg:pb-16"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-stretch">
            {/* Left Column: Tactical Entry Console */}
            <div className="lg:col-span-6 flex flex-col justify-between">
              <div>
                <p className="text-xs font-medium text-[#C9A45C] tracking-wide">
                  Deduzione sociale · Ispirato a The Traitors · Multiplayer live & Offline
                </p>
                <h1 className="mt-3 font-display text-3xl sm:text-4xl lg:text-5xl font-semibold text-[#F4F3EE] leading-[1.12]">
                  Fidati di pochi. Dubita di tutti.
                </h1>
                <p className="mt-4 text-sm sm:text-base text-[#A2A7B0] leading-relaxed max-w-xl">
                  Ogni giocatore usa il proprio telefono per scelte segrete, votazioni e la notte dei Traditori.
                  Crea una stanza con codice univoco per il tuo gruppo oppure sfida 6 archetipi PNG
                  gestiti da alberi decisionali deterministici senza AI, anche offline.
                </p>
              </div>

              {/* Entry Form Card */}
              <div className="mt-6 rounded-2xl border border-white/10 bg-[#15181C]/86 backdrop-blur-sm p-5 sm:p-6">
                {/* Interactive 4-Mode Control — zero keys, zero login */}
                <div
                  role="tablist"
                  aria-label="Modalità di gioco"
                  className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl bg-[#0E1012] border border-white/8"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeMode === 'PASS_AND_PLAY'}
                    onClick={() => {
                      setActiveMode('PASS_AND_PLAY');
                      onClearError();
                    }}
                    className={`min-h-[44px] px-2 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                      activeMode === 'PASS_AND_PLAY'
                        ? 'bg-[#22262D] text-[#E9D39D]'
                        : 'text-[#8E949E] hover:text-white'
                    }`}
                  >
                    Passa Telefono
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeMode === 'SOLO'}
                    onClick={() => {
                      setActiveMode('SOLO');
                      onClearError();
                    }}
                    className={`min-h-[44px] px-2 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                      activeMode === 'SOLO'
                        ? 'bg-[#22262D] text-[#F4F3EE]'
                        : 'text-[#8E949E] hover:text-white'
                    }`}
                  >
                    Singolo Offline
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeMode === 'CREATE'}
                    onClick={() => {
                      setActiveMode('CREATE');
                      onClearError();
                    }}
                    className={`min-h-[44px] px-2 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                      activeMode === 'CREATE'
                        ? 'bg-[#22262D] text-[#F4F3EE]'
                        : 'text-[#8E949E] hover:text-white'
                    }`}
                  >
                    Crea Online
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeMode === 'JOIN'}
                    onClick={() => {
                      setActiveMode('JOIN');
                      onClearError();
                    }}
                    className={`min-h-[44px] px-2 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                      activeMode === 'JOIN'
                        ? 'bg-[#22262D] text-[#F4F3EE]'
                        : 'text-[#8E949E] hover:text-white'
                    }`}
                  >
                    Unisciti
                  </button>
                </div>

                <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                  <div>
                    <label
                      htmlFor="player-name-input"
                      className="block text-xs font-medium text-[#A2A7B0] mb-1.5"
                    >
                      Il tuo nome al tavolo
                    </label>
                    <input
                      id="player-name-input"
                      type="text"
                      maxLength={20}
                      required
                      value={playerName}
                      onChange={(e) => onChangeName(e.target.value)}
                      placeholder="Es. Marco, Chiara, Emiliano..."
                      className="w-full min-h-[46px] rounded-xl border border-white/12 bg-[#0E1012] px-4 text-base sm:text-sm text-white placeholder-[#5D636E] focus:outline-none focus:border-[#C9A45C] transition-colors"
                    />
                  </div>

                  <AvatarPickerSelector
                    selectedAvatarId={playerAvatarId}
                    onSelectAvatar={onChangeAvatar}
                    playerName={playerName || 'Tu'}
                  />

                  {activeMode === 'JOIN' && (
                    <div>
                      <label
                        htmlFor="room-code-input"
                        className="block text-xs font-medium text-[#A2A7B0] mb-1.5"
                      >
                        Codice stanza (6 caratteri)
                      </label>
                      <input
                        id="room-code-input"
                        type="text"
                        maxLength={6}
                        required
                        value={joinCode}
                        onChange={(e) =>
                          setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                        }
                        placeholder="ES. K7M49P"
                        className="w-full min-h-[46px] rounded-xl border border-white/12 bg-[#0E1012] px-4 font-mono text-base tracking-[0.22em] text-[#E9D39D] placeholder-[#5D636E] focus:outline-none focus:border-[#C9A45C] transition-colors"
                      />
                    </div>
                  )}

                  {(activeMode === 'CREATE' || activeMode === 'JOIN') && (
                    <div className="rounded-xl border border-white/8 bg-[#0E1012]/80 p-3 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Server
                            className={`w-3.5 h-3.5 shrink-0 ${
                              hasLocalBackend === true
                                ? 'text-[#4DA37A]'
                                : hasLocalBackend === false
                                  ? 'text-[#C9A45C]'
                                  : 'text-[#8E949E]'
                            }`}
                          />
                          <span className="text-[#C4C7CE] truncate">
                            {hasLocalBackend === true
                              ? 'Server stanze online pronto (0 chiavi richieste)'
                              : hasLocalBackend === false
                                ? 'Sito statico: nessun server attivo qui'
                                : 'Verifica server stanze...'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowServerConfig((s) => !s)}
                          className="text-[#E9D39D] hover:text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <span>URL Server</span>
                          {showServerConfig ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      {hasLocalBackend === false && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/6">
                          <span className="text-[#A2A7B0] leading-relaxed">
                            Per giocare gratis tra amici senza server usa Passa il Telefono.
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveMode('PASS_AND_PLAY');
                              onClearError();
                            }}
                            className="text-[#E9D39D] font-medium hover:underline whitespace-nowrap cursor-pointer"
                          >
                            Passa a Tavolo Locale →
                          </button>
                        </div>
                      )}

                      {showServerConfig && (
                        <div className="pt-2 border-t border-white/6 space-y-1.5">
                          <label
                            htmlFor="custom-server-input"
                            className="block text-[11px] text-[#8E949E]"
                          >
                            Indirizzo server Node opzionale (es. http://192.168.1.50:3000)
                          </label>
                          <input
                            id="custom-server-input"
                            type="url"
                            value={customServerUrl}
                            onChange={(e) => onChangeServerUrl(e.target.value)}
                            placeholder="Vuoto = server corrente"
                            className="w-full min-h-[38px] rounded-lg border border-white/12 bg-[#14171B] px-3 text-xs text-white placeholder-[#5D636E] focus:outline-none focus:border-[#C9A45C]"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="rounded-xl border border-[#C94A4A]/40 bg-[#C94A4A]/10 px-3.5 py-2.5 text-xs text-[#F2A7A7]"
                    >
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isConnecting && (activeMode === 'CREATE' || activeMode === 'JOIN')}
                    className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#D6B46E] active:scale-[0.99] transition-all cursor-pointer disabled:opacity-70 disabled:cursor-wait"
                  >
                    {isConnecting && (activeMode === 'CREATE' || activeMode === 'JOIN') ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Connessione al server...</span>
                      </>
                    ) : (
                      <>
                        {activeMode === 'PASS_AND_PLAY' && (
                          <>
                            <Smartphone className="w-4 h-4" />
                            <span>Prepara Tavolo (Passa il Telefono)</span>
                            <ArrowRight className="w-4 h-4" />
                          </>
                        )}
                        {activeMode === 'CREATE' && (
                          <>
                            <Users className="w-4 h-4" />
                            <span>Crea Stanza Online</span>
                            <ArrowRight className="w-4 h-4" />
                          </>
                        )}
                        {activeMode === 'JOIN' && (
                          <>
                            <KeyRound className="w-4 h-4" />
                            <span>Entra nella Stanza</span>
                            <ArrowRight className="w-4 h-4" />
                          </>
                        )}
                        {activeMode === 'SOLO' && (
                          <>
                            <Bot className="w-4 h-4" />
                            <span>Avvia Lobby Offline con PNG</span>
                            <ArrowRight className="w-4 h-4" />
                          </>
                        )}
                      </>
                    )}
                  </button>
                </form>

                {hasSavedSolo && (
                  <div className="mt-4 pt-4 border-t border-white/8 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="text-xs text-[#A2A7B0]">
                      Partita offline salvata in locale
                    </div>
                    <button
                      type="button"
                      onClick={onResumeSolo}
                      className="min-h-[42px] px-3.5 py-1.5 rounded-lg border border-[#C9A45C]/35 text-xs font-medium text-[#E9D39D] hover:bg-[#C9A45C]/12 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Riprendi Partita</span>
                    </button>
                  </div>
                )}

                {/* Real notification & sound preferences */}
                <div className="mt-4 pt-4 border-t border-white/8 flex flex-wrap items-center justify-between gap-3 text-xs text-[#8E949E]">
                  <button
                    type="button"
                    onClick={onRequestPush}
                    className="min-h-[38px] inline-flex items-center gap-1.5 text-[#C4C7CE] hover:text-white transition-colors cursor-pointer"
                  >
                    {pushPermission === 'granted' ? (
                      <Bell className="w-4 h-4 text-[#4DA37A]" />
                    ) : (
                      <BellOff className="w-4 h-4 text-[#8E949E]" />
                    )}
                    <span>
                      {pushPermission === 'granted'
                        ? 'Notifiche turno attive'
                        : 'Attiva notifiche push'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleSound}
                    className="min-h-[38px] inline-flex items-center gap-1.5 text-[#C4C7CE] hover:text-white transition-colors cursor-pointer"
                  >
                    {soundEnabled ? (
                      <Volume2 className="w-4 h-4 text-[#C9A45C]" />
                    ) : (
                      <VolumeX className="w-4 h-4 text-[#8E949E]" />
                    )}
                    <span>{soundEnabled ? 'Audio tattico attivo' : 'Audio silenziato'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Right Column: Editorial Atmospheric Manor Frame */}
            <div className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-white/10 bg-[#15181C] min-h-[280px] lg:min-h-full flex flex-col justify-end">
              {!imgFailed ? (
                <img
                  src={MANOR_HERO_IMG}
                  alt="Sala della Tavola Rotonda del Castello al tramonto"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="absolute inset-0 w-full h-full object-cover"
                />
              ) : (
                <div className="absolute inset-0 bg-gradient-to-br from-[#1B1F26] via-[#13161A] to-[#0E1012] flex items-center justify-center">
                  <Shield className="w-16 h-16 text-[#C9A45C]/30" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#0E1012] via-[#0E1012]/55 to-transparent" />

              <div className="relative z-10 p-6 sm:p-8 flex items-end justify-between gap-6">
                <div className="max-w-md">
                  <p className="text-xs font-medium text-[#E9D39D]">
                    Torre dei Traditori · Regia Automatica
                  </p>
                  <h2 className="mt-1.5 font-display text-2xl sm:text-3xl font-semibold text-white">
                    Ogni scelta resta privata sul tuo dispositivo
                  </h2>
                  <p className="mt-2 text-xs sm:text-sm text-[#C4C7CE] leading-relaxed">
                    Lo schermo resta velato fino al tuo tocco. Anche seduti allo stesso tavolo,
                    nessuno può leggere il tuo ruolo, il tuo voto o i messaggi segreti.
                  </p>
                </div>

                <img
                  src={CREST_IMG}
                  alt="Emblema Traditori"
                  referrerPolicy="no-referrer"
                  className="hidden sm:block w-16 h-16 rounded-xl border border-[#C9A45C]/35 object-cover shrink-0 shadow-xl"
                />
              </div>
            </div>
          </div>

          {/* 4-column tactical overview strip below hero */}
          <div className="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-4 border-t border-white/8 pt-8">
            <div>
              <p className="font-mono text-lg font-semibold text-[#E9D39D] tabular-nums">4 – 12</p>
              <p className="mt-1 text-xs text-[#A2A7B0]">
                Giocatori simultanei su dispositivi indipendenti o misti con PNG
              </p>
            </div>
            <div>
              <p className="font-mono text-lg font-semibold text-[#E9D39D] tabular-nums">0 AI</p>
              <p className="mt-1 text-xs text-[#A2A7B0]">
                Motore 100% deterministico basato su alberi decisionali e matrice relazionale
              </p>
            </div>
            <div>
              <p className="font-mono text-lg font-semibold text-[#E9D39D] tabular-nums">6 Archetipi</p>
              <p className="mt-1 text-xs text-[#A2A7B0]">
                Personalità PNG che memorizzano accuse, alleanze, tradimenti e voti
              </p>
            </div>
            <div>
              <p className="font-mono text-lg font-semibold text-[#E9D39D] tabular-nums">Offline</p>
              <p className="mt-1 text-xs text-[#A2A7B0]">
                Installabile come PWA mobile con salvataggio locale istantaneo
              </p>
            </div>
          </div>
        </section>

        {/* How a Turn Unfolds */}
        <section id="fasi" className="border-t border-white/8 py-12 lg:py-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#F4F3EE]">
              Flusso di una giornata al Castello
            </h2>
            <p className="mt-2 text-sm text-[#A2A7B0] max-w-2xl">
              Il Game Master automatico gestisce fasi, eventi procedurali, scudi segreti, ballottaggi
              e Fuoco della Verità senza bisogno di un moderatore esterno.
            </p>

            <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              {[
                {
                  num: '01.',
                  title: 'Prova del Tesoro',
                  desc: 'Scegli in segreto se contribuire al montepremi, cercare lo Scudo protettivo o sabotare il bottino.',
                },
                {
                  num: '02.',
                  title: 'Tavola Rotonda',
                  desc: 'Discuti nella chat integrata, lancia accuse o difese formali e osserva come cambia la matrice di sospetto.',
                },
                {
                  num: '03.',
                  title: 'Esilio Segreto',
                  desc: 'Ogni giocatore vota sul proprio telefono. Il verdetto svela l’identità e aggiorna la credibilità del gruppo.',
                },
                {
                  num: '04.',
                  title: 'Notte dei Traditori',
                  desc: 'I Traditori colpiscono o reclutano nella loro chat segreta; i Leali aggiornano il dossier privato per mantenere tutti attivi.',
                },
              ].map((step) => (
                <div
                  key={step.num}
                  className="rounded-xl border border-white/8 bg-[#14171B]/82 backdrop-blur-sm p-5"
                >
                  <p className="font-mono text-xs text-[#C9A45C]">{step.num}</p>
                  <h3 className="mt-2 text-base font-semibold text-[#F4F3EE]">{step.title}</h3>
                  <p className="mt-2 text-sm text-[#A2A7B0] leading-relaxed">{step.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Deterministic NPC Archetypes */}
        <section id="archetipi" className="border-t border-white/8 py-12 lg:py-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#F4F3EE]">
              Personalità PNG deterministiche
            </h2>
            <p className="mt-2 text-sm text-[#A2A7B0] max-w-2xl">
              Ogni bot possiede sei parametri quantitativi che guidano le sue decisioni di voto,
              alleanza, difesa e vendetta in base alle tue scelte reali.
            </p>

            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {Object.values(ARCHETYPES).map((arch) => (
                <div
                  key={arch.id}
                  className="rounded-xl border border-white/8 bg-[#14171B]/82 backdrop-blur-sm p-5 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-base font-semibold text-[#F4F3EE]">{arch.label}</h3>
                      <span className="font-mono text-xs text-[#8E949E] tabular-nums">
                        Analisi {arch.analytical} · Inganno {arch.deception}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-[#A2A7B0] leading-relaxed">{arch.summary}</p>
                  </div>
                  <div className="mt-4 pt-3 border-t border-white/6 flex items-center justify-between text-xs text-[#8E949E] font-mono tabular-nums">
                    <span>Aggressività {arch.aggressiveness}</span>
                    <span>Lealtà {arch.loyalty}</span>
                    <span>Paranoia {arch.paranoia}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
        {/* Player Feedback & Bug Reports */}
        <section id="feedback" className="border-t border-white/8 py-12 lg:py-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-5">
                <p className="text-xs font-medium text-[#C9A45C] tracking-wide">
                  Sviluppo aperto · Feedback giocatori
                </p>
                <h2 className="mt-2 font-display text-2xl sm:text-3xl font-semibold text-[#F4F3EE]">
                  Lascia un consiglio o segnala un bug
                </h2>
                <p className="mt-3 text-sm text-[#A2A7B0] leading-relaxed">
                  Tradimento o Lealtà evolve grazie alle partite reali dei giocatori. Segnalaci
                  eventuali errori tecnici, dialoghi dei PNG da affinare o idee per nuove regole e
                  minigiochi.
                </p>
                <div className="mt-6 space-y-3 text-xs text-[#8E949E] border-t border-white/8 pt-5">
                  <p>
                    <span className="text-[#ECECE8] font-medium">Bug tecnici:</span> indica la fase
                    di gioco e il dispositivo utilizzato per aiutarci a riprodurlo subito.
                  </p>
                  <p>
                    <span className="text-[#ECECE8] font-medium">Dialoghi PNG e Game Master:</span>{' '}
                    segnala risposte fuori contesto o suggerisci nuove battute per gli archetipi.
                  </p>
                  <p>
                    <span className="text-[#ECECE8] font-medium">Sempre raggiungibile:</span> puoi
                    inviare una segnalazione anche durante la partita dall’icona in alto senza
                    perdere il turno.
                  </p>
                </div>
              </div>

              <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#15181C]/86 backdrop-blur-sm p-5 sm:p-6">
                <FeedbackForm defaultNickname={playerName} />
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/8 py-6">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#7B818C]">
          <span>Tradimento o Lealtà — Gioco tattico open-source mobile-first · Ispirato a The Traitors</span>
          <div className="flex items-center gap-4">
            <a href="#feedback" className="text-[#C4C7CE] hover:text-[#E9D39D] transition-colors">
              Consigli e Bug
            </a>
            <span aria-hidden="true">·</span>
            <span>Motore deterministico locale & stanze WebSocket</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
