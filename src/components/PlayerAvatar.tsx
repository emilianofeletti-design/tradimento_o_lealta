import React, {useEffect, useState} from 'react';
import {Check, Shuffle, Sparkles, X} from 'lucide-react';
import {AVATAR_CATALOG, getAvatarById, getRandomAvatarId} from '../engine/avatars.ts';

interface PlayerAvatarProps {
  avatarId?: string;
  initials: string;
  accentHex: string;
  name?: string;
  alive?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<PlayerAvatarProps['size']>, string> = {
  xs: 'w-5 h-5 text-[9px]',
  sm: 'w-7 h-7 text-[10px]',
  md: 'w-9 h-9 text-xs',
  lg: 'w-11 h-11 text-sm',
  xl: 'w-14 h-14 text-base',
};

export const PlayerAvatar: React.FC<PlayerAvatarProps> = ({
  avatarId,
  initials,
  accentHex,
  name,
  alive = true,
  size = 'md',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const avatar = getAvatarById(avatarId);
  const sizeClass = SIZE_CLASSES[size];
  const ringColor = alive ? accentHex : '#4B5058';

  if (!avatar || imgFailed) {
    return (
      <div
        className={`${sizeClass} rounded-full flex items-center justify-center font-semibold text-[#0E1012] shrink-0 select-none ${
          !alive ? 'grayscale opacity-60' : ''
        } ${className}`}
        style={{backgroundColor: ringColor}}
        title={name}
      >
        {initials}
      </div>
    );
  }

  const scale = avatar.zoom;
  const cx = (avatar.col + 0.5) / 3 + (avatar.xBias ?? 0);
  const cy = (avatar.row + 0.5) / 3 + (avatar.yBias ?? 0);
  const leftPct = 50 - cx * scale * 100;
  const topPct = 50 - cy * scale * 100;

  return (
    <div
      className={`${sizeClass} relative rounded-full overflow-hidden shrink-0 select-none bg-[#15181C] border-[1.5px] shadow-sm ${
        !alive ? 'grayscale opacity-60' : ''
      } ${className}`}
      style={{borderColor: ringColor}}
      title={name ? `${name} · ${avatar.label}` : avatar.label}
    >
      <img
        key={avatar.sheetUrl}
        src={avatar.sheetUrl}
        alt={name || avatar.label}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="absolute pointer-events-none max-w-none object-cover"
        style={{
          width: `${scale * 100}%`,
          height: `${scale * 100}%`,
          left: `${leftPct}%`,
          top: `${topPct}%`,
        }}
      />
    </div>
  );
};

interface AvatarPickerSelectorProps {
  selectedAvatarId: string;
  onSelectAvatar: (avatarId: string) => void;
  playerName?: string;
  accentHex?: string;
  takenByOthersIds?: string[];
  compact?: boolean;
  onReshuffleBots?: () => void;
}

export const AvatarPickerSelector: React.FC<AvatarPickerSelectorProps> = ({
  selectedAvatarId,
  onSelectAvatar,
  playerName = 'Tu',
  accentHex = '#C9A45C',
  takenByOthersIds = [],
  compact = false,
  onReshuffleBots,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [genderFilter, setGenderFilter] = useState<'ALL' | 'M' | 'F'>('ALL');
  const currentAvatar = getAvatarById(selectedAvatarId) ?? AVATAR_CATALOG[0];
  const takenSet = new Set(takenByOthersIds);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  const filteredCatalog = AVATAR_CATALOG.filter((a) =>
    genderFilter === 'ALL' ? true : a.gender === genderFilter
  );

  const handleRandomPick = () => {
    const nextId = getRandomAvatarId([selectedAvatarId, ...takenByOthersIds]);
    onSelectAvatar(nextId);
  };

  return (
    <div className="rounded-xl border border-white/10 bg-[#0E1012]/90 p-3">
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            aria-label="Cambia ritratto personaggio"
            className="relative group cursor-pointer shrink-0"
          >
            <PlayerAvatar
              avatarId={currentAvatar.id}
              initials={(playerName || 'TU').slice(0, 2).toUpperCase()}
              accentHex={accentHex}
              name={playerName}
              size={compact ? 'md' : 'lg'}
              className="ring-2 ring-[#C9A45C]/40 group-hover:ring-[#C9A45C] transition-all"
            />
          </button>
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#A2A7B0]">
              La tua icona (40 ritratti disponibili)
            </p>
            <p className="text-xs sm:text-sm font-semibold text-[#F4F3EE] truncate">
              {currentAvatar.label}
            </p>
            <p className="text-[11px] text-[#7B818C] truncate">
              I PNG pescano a caso tra le icone residue
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleRandomPick}
            title="Scegli un ritratto casuale"
            aria-label="Ritratto casuale"
            className="min-h-[38px] px-2.5 rounded-lg border border-white/10 bg-[#171A20] text-xs text-[#C4C7CE] hover:text-white hover:border-white/25 inline-flex items-center gap-1 transition-colors cursor-pointer"
          >
            <Shuffle className="w-3.5 h-3.5 text-[#C9A45C]" />
            <span className="hidden sm:inline">Casuale</span>
          </button>

          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="min-h-[38px] px-3 rounded-lg bg-[#C9A45C]/16 border border-[#C9A45C]/40 text-xs font-semibold text-[#E9D39D] hover:bg-[#C9A45C]/25 transition-colors whitespace-nowrap cursor-pointer"
          >
            Scegli (40)
          </button>
        </div>
      </div>

      {/* Quick horizontal preview strip of 8 portraits + button to open all 40 */}
      {!compact && (
        <div className="mt-3 pt-2.5 border-t border-white/6 flex items-center justify-between gap-1.5 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1.5">
            {AVATAR_CATALOG.slice(0, 8).map((av) => {
              const isSelected = av.id === currentAvatar.id;
              return (
                <button
                  key={av.id}
                  type="button"
                  onClick={() => onSelectAvatar(av.id)}
                  title={av.label}
                  className={`relative rounded-full p-0.5 transition-transform cursor-pointer ${
                    isSelected
                      ? 'ring-2 ring-[#C9A45C] scale-105'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  <PlayerAvatar
                    avatarId={av.id}
                    initials={av.label.slice(0, 2)}
                    accentHex={isSelected ? '#C9A45C' : '#3A3F47'}
                    size="sm"
                  />
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="text-[11px] font-medium text-[#C9A45C] hover:text-[#E9D39D] whitespace-nowrap px-1.5 py-1 cursor-pointer shrink-0"
          >
            Vedi tutti i 40 →
          </button>
        </div>
      )}

      {/* Full 40-Portrait Gallery Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Seleziona il tuo ritratto tra 40 personaggi"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm"
        >
          <div className="w-full max-w-2xl max-h-[88dvh] rounded-2xl border border-white/12 bg-[#14171C] shadow-2xl flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-4 sm:px-5 py-3.5 border-b border-white/8 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base sm:text-lg font-semibold text-[#F4F3EE]">
                  Galleria Ritratti del Castello (40 Personaggi)
                </h3>
                <p className="text-xs text-[#8E949E]">
                  Scegli la tua icona fotografica. I PNG pescheranno a caso tra le icone non scelte.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Chiudi galleria ritratti"
                className="min-h-[38px] min-w-[38px] rounded-lg border border-white/10 bg-[#1C2026] text-[#A2A7B0] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Filter & Random Controls */}
            <div className="px-4 sm:px-5 py-2.5 border-b border-white/8 bg-[#101216] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    {id: 'ALL', label: 'Tutti (40)'},
                    {id: 'M', label: 'Uomini (20)'},
                    {id: 'F', label: 'Donne (20)'},
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setGenderFilter(tab.id)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      genderFilter === tab.id
                        ? 'bg-[#C9A45C] text-[#0E1012] font-semibold'
                        : 'bg-[#1A1E24] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                {onReshuffleBots && (
                  <button
                    type="button"
                    onClick={onReshuffleBots}
                    className="min-h-[34px] px-2.5 rounded-lg border border-white/10 bg-[#1A1E24] text-xs text-[#C4C7CE] hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#C9A45C]" />
                    <span>Rimescola icone PNG</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRandomPick}
                  className="min-h-[34px] px-2.5 rounded-lg border border-[#C9A45C]/35 bg-[#C9A45C]/12 text-xs font-medium text-[#E9D39D] hover:bg-[#C9A45C]/20 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>Scelta casuale</span>
                </button>
              </div>
            </div>

            {/* Grid of 40 Character Portraits */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-5 grid grid-cols-4 sm:grid-cols-5 gap-2.5 sm:gap-3">
              {filteredCatalog.map((av, idx) => {
                const isSelected = av.id === currentAvatar.id;
                const isTakenByHuman = takenSet.has(av.id) && !isSelected;
                return (
                  <button
                    key={av.id}
                    type="button"
                    onClick={() => {
                      onSelectAvatar(av.id);
                      setModalOpen(false);
                    }}
                    className={`group relative rounded-xl border p-2 flex flex-col items-center text-center transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[#C9A45C] bg-[#C9A45C]/16 shadow-md'
                        : isTakenByHuman
                          ? 'border-white/8 bg-[#101317] opacity-60 hover:opacity-90'
                          : 'border-white/8 bg-[#181C22] hover:border-[#C9A45C]/50 hover:bg-[#1E232B]'
                    }`}
                  >
                    <div className="relative">
                      <PlayerAvatar
                        avatarId={av.id}
                        initials={String(idx + 1)}
                        accentHex={isSelected ? '#C9A45C' : '#4A505A'}
                        size="xl"
                        className="group-hover:scale-105 transition-transform"
                      />
                      {isSelected && (
                        <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#C9A45C] text-[#0E1012] flex items-center justify-center shadow">
                          <Check className="w-3 h-3 stroke-[2.5]" />
                        </span>
                      )}
                    </div>
                    <span className="mt-1.5 text-[11px] font-medium text-[#ECECE8] line-clamp-1 w-full">
                      {av.label}
                    </span>
                    {isTakenByHuman && (
                      <span className="text-[9px] text-[#C9A45C] font-mono">In uso</span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Modal Footer */}
            <div className="px-4 sm:px-5 py-3 border-t border-white/8 bg-[#101216] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <PlayerAvatar
                  avatarId={currentAvatar.id}
                  initials="TU"
                  accentHex="#C9A45C"
                  size="sm"
                />
                <span className="text-xs text-[#C4C7CE] truncate">
                  Selezionato: <strong className="text-[#E9D39D]">{currentAvatar.label}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[38px] px-4 rounded-xl bg-[#C9A45C] text-[#0E1012] text-xs font-semibold hover:bg-[#D6B46E] transition-colors cursor-pointer shrink-0"
              >
                Conferma Icona
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
