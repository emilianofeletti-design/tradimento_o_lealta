export type Role = 'FAITHFUL' | 'TRAITOR';

export type GamePhase =
  | 'LOBBY'
  | 'ROLE_REVEAL'
  | 'MISSION'
  | 'MINI_GAME'
  | 'ROUND_TABLE'
  | 'BANISHMENT_VOTE'
  | 'BANISHMENT_REVEAL'
  | 'NIGHT_CONCLAVE'
  | 'BREAKFAST_REVEAL'
  | 'FIRE_OF_TRUTH'
  | 'GAME_OVER';

export type NpcArchetypeId =
  | 'ANALYST'
  | 'MANIPULATOR'
  | 'INSTINCTIVE'
  | 'FOLLOWER'
  | 'OBSERVER'
  | 'PROTECTOR';

export type MissionStance = 'CONTRIBUTE' | 'SEEK_SHIELD' | 'SABOTAGE';
export type FireChoice = 'END_GAME' | 'BANISH_AGAIN';
export type TacticalIntent = 'ACCUSE' | 'DEFEND' | 'ALLY';
export type ShieldMode = 'SECRET' | 'PUBLIC' | 'DISABLED';
export type TieBreakerMode = 'RUNOFF' | 'NO_BANISHMENT' | 'HIGHEST_SUSPICION';
export type GmIntensity = 'CLASSIC' | 'STANDARD' | 'HIGH_TENSION';
export type TacticsPreset = 'CLASSIC_CASTLE' | 'HIGH_PARANOIA' | 'BLITZ' | 'CUSTOM';

export type MiniGameType =
  | 'CIPHER'
  | 'GOBLET_MEMORY'
  | 'GOLD_SCALE'
  | 'VAULT_LOCK'
  | 'LIAR_RIDDLE'
  | 'CHRONICLE_QUIZ';
export type ChallengeReward = 'SHIELD' | 'BONUS_POT' | 'SECRET_DOSSIER' | 'SPY_PERK';
export type ChallengeMalus = 'HEAT_SPIKE' | 'POT_LOSS' | 'PUBLIC_ACCUSATION';

export interface StoryArcInfo {
  id: string;
  title: string;
  subtitle: string;
  locationLabel: string;
  openingHook: string;
}

export interface MiniGameChallenge {
  id: string;
  round: number;
  type: MiniGameType;
  title: string;
  description: string;
  rewardType: ChallengeReward;
  rewardLabel: string;
  malusType: ChallengeMalus;
  malusLabel: string;
  timeLimitSec: number;
  // CIPHER
  scrambledWord?: string;
  cipherHint?: string;
  cipherSolution?: string;
  // GOBLET_MEMORY
  gobletSequence?: number[];
  gobletNames?: string[];
  // GOLD_SCALE
  scaleQuestion?: string;
  scaleOptions?: {id: string; label: string; clue: string; isCorrect: boolean}[];
  // VAULT_LOCK (3-digit combination lock with deductive clues)
  lockClues?: string[];
  lockSolution?: [number, number, number];
  // LIAR_RIDDLE (Knights & Knaves / Alibi deduction)
  riddleRule?: string;
  riddleStatements?: {id: string; speaker: string; quote: string; isCorrect: boolean}[];
  // CHRONICLE_QUIZ (Match-aware / deductive multiple choice)
  quizQuestion?: string;
  quizOptions?: {id: string; label: string; isCorrect: boolean}[];
  // Optional post-answer explanation shown after submission
  explanation?: string;
}

export interface MiniGameResult {
  playerId: string;
  won: boolean;
  rewardOrMalusLabel: string;
  privateClue?: string;
}

export interface WhisperMessage {
  id: string;
  threadId: string;
  round: number;
  senderId: string;
  senderName: string;
  receiverId: string;
  receiverName: string;
  text: string;
  timestamp: number;
}

export interface EavesdroppedFragment {
  id: string;
  round: number;
  interceptedBy: string;
  speakerName: string;
  listenerName: string;
  garbledText: string;
  clarity: 'LOW' | 'MEDIUM' | 'HIGH';
  timestamp: number;
}

export interface MatchTactics {
  preset: TacticsPreset;
  traitorCount: 'AUTO' | 1 | 2 | 3;
  shieldMode: ShieldMode;
  recruitmentEnabled: boolean;
  hideFinalRoles: boolean;
  tieBreaker: TieBreakerMode;
  turnDurationSec: 0 | 45 | 90;
  gmIntensity: GmIntensity;
  totalBotFill: number;
  endgameThreshold: 3 | 4;
}

export interface ArchetypeTraits {
  id: NpcArchetypeId;
  label: string;
  summary: string;
  analytical: number;
  aggressiveness: number;
  loyalty: number;
  deception: number;
  paranoia: number;
  conformity: number;
}

export interface Player {
  id: string;
  name: string;
  initials: string;
  accentHex: string;
  avatarId?: string;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  hasLeft?: boolean;
  alive: boolean;
  eliminatedBy: 'BANISHED' | 'MURDERED' | null;
  eliminatedRound: number | null;
  role: Role;
  roleRevealedPublicly: boolean;
  archetype?: NpcArchetypeId;
  hasShield: boolean;
  hasSpyPerk?: boolean;
  wasRecruited?: boolean;
}

export interface VoteRecord {
  round: number;
  voterId: string;
  targetId: string;
}

export interface StatementRecord {
  round: number;
  speakerId: string;
  targetId: string;
  intent: TacticalIntent;
}

export interface AllianceLink {
  a: string;
  b: string;
  strength: number;
  formedRound: number;
}

export interface RelationalDatabase {
  trust: Record<string, Record<string, number>>;
  suspicion: Record<string, Record<string, number>>;
  credibility: Record<string, number>;
  heat: Record<string, number>;
  alliances: AllianceLink[];
  voteHistory: VoteRecord[];
  statements: StatementRecord[];
}

export interface ChatMessage {
  id: string;
  round: number;
  phase: GamePhase;
  channel: 'PUBLIC' | 'TRAITORS' | 'SYSTEM';
  senderId: string | null;
  senderName: string;
  text: string;
  intent?: TacticalIntent;
  targetId?: string;
  timestamp: number;
}

export interface GmEvent {
  id: string;
  round: number;
  title: string;
  description: string;
  effectLabel: string;
  effectType:
    | 'DOUBLE_PRIZE'
    | 'ANONYMOUS_DOSSIER'
    | 'SHIELD_SURGE'
    | 'PARANOIA_SPIKE'
    | 'SILENT_NIGHT'
    | 'OATH_OF_TRUST';
  revealedClueText?: string;
}

export interface ChronicleEntry {
  id: string;
  round: number;
  phase: GamePhase;
  title: string;
  body: string;
  tone: 'neutral' | 'gold' | 'danger' | 'emerald';
  timestamp: number;
}

export interface RoundResolution {
  round: number;
  missionPotDelta?: number;
  missionSabotagedCount?: number;
  shieldAwardedPubliclyTo?: string | null;
  banishedPlayerId?: string | null;
  banishedRole?: Role | 'HIDDEN' | null;
  voteTally?: Record<string, string[]>;
  tieRunoffCandidates?: string[];
  murderedPlayerId?: string | null;
  shieldBlockedMurder?: boolean;
  recruitmentOccurred?: boolean;
  challengeSummary?: string;
}

export interface RoomGameState {
  roomCode: string;
  mode: 'MULTIPLAYER' | 'SOLO_OFFLINE' | 'PASS_AND_PLAY';
  seed: number;
  rngStep: number;
  phase: GamePhase;
  round: number;
  prizePot: number;
  maxPrizePot: number;
  phaseEndsAt: number | null;
  tactics: MatchTactics;
  players: Player[];
  relationalDb: RelationalDatabase;
  chat: ChatMessage[];
  chronicle: ChronicleEntry[];
  storyArc?: StoryArcInfo;
  usedEventTitles?: string[];
  usedMiniGameKeys?: string[];
  activeEvent: GmEvent | null;
  // Mini-game challenge active this round
  activeChallenge: MiniGameChallenge | null;
  challengeSubmissions: Record<string, {won: boolean; answer: string; privateClue?: string}>;
  // Whispers & Eavesdropping
  whispers: WhisperMessage[];
  eavesdrops: EavesdroppedFragment[];
  // Secret per-phase action maps
  readyConfirmations: Record<string, boolean>;
  missionActions: Record<string, MissionStance>;
  banishmentVotes: Record<string, string>;
  runoffCandidates: string[] | null;
  nightTraitorTargets: Record<string, string>;
  nightTraitorMode: 'MURDER' | 'RECRUIT';
  nightFaithfulNotes: Record<string, string>;
  fireChoices: Record<string, FireChoice>;
  lastResolution: RoundResolution | null;
  winner: Role | null;
  winReason: string | null;
  updatedAt: number;
}

export interface ProjectedPlayer {
  id: string;
  name: string;
  initials: string;
  accentHex: string;
  avatarId?: string;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  alive: boolean;
  eliminatedBy: 'BANISHED' | 'MURDERED' | null;
  eliminatedRound: number | null;
  visibleRole: Role | null;
  archetype?: NpcArchetypeId;
  hasActedThisPhase: boolean;
  publicShieldVisible: boolean;
  credibility: number;
  heat: number;
  hasSpyPerk: boolean;
}

export interface ClientGameView {
  roomCode: string;
  mode: 'MULTIPLAYER' | 'SOLO_OFFLINE' | 'PASS_AND_PLAY';
  phase: GamePhase;
  round: number;
  prizePot: number;
  maxPrizePot: number;
  phaseEndsAt: number | null;
  tactics: MatchTactics;
  meId: string;
  myRole: Role | null;
  myHasShield: boolean;
  myHasSpyPerk: boolean;
  myCurrentAction: string | null;
  myFellowTraitors: string[];
  players: ProjectedPlayer[];
  dossier: {
    mySuspicionMap: Record<string, number>;
    groupSuspicionIndex: Record<string, number>;
    observedAlliances: AllianceLink[];
    voteHistory: VoteRecord[];
    recentStatements: StatementRecord[];
    eavesdrops: EavesdroppedFragment[];
  };
  activeChallenge: MiniGameChallenge | null;
  myChallengeResult: MiniGameResult | null;
  chat: ChatMessage[];
  whispers: WhisperMessage[];
  chronicle: ChronicleEntry[];
  storyArc?: StoryArcInfo;
  activeEvent: GmEvent | null;
  runoffCandidates: string[] | null;
  canRecruitTonight: boolean;
  nightTraitorMode: 'MURDER' | 'RECRUIT';
  lastResolution: RoundResolution | null;
  winner: Role | null;
  winReason: string | null;
  updatedAt: number;
}

export const TACTICS_PRESETS: Record<Exclude<TacticsPreset, 'CUSTOM'>, MatchTactics> = {
  CLASSIC_CASTLE: {
    preset: 'CLASSIC_CASTLE',
    traitorCount: 'AUTO',
    shieldMode: 'SECRET',
    recruitmentEnabled: true,
    hideFinalRoles: true,
    tieBreaker: 'RUNOFF',
    turnDurationSec: 90,
    gmIntensity: 'STANDARD',
    totalBotFill: 7,
    endgameThreshold: 4,
  },
  HIGH_PARANOIA: {
    preset: 'HIGH_PARANOIA',
    traitorCount: 2,
    shieldMode: 'SECRET',
    recruitmentEnabled: true,
    hideFinalRoles: true,
    tieBreaker: 'HIGHEST_SUSPICION',
    turnDurationSec: 90,
    gmIntensity: 'HIGH_TENSION',
    totalBotFill: 8,
    endgameThreshold: 3,
  },
  BLITZ: {
    preset: 'BLITZ',
    traitorCount: 1,
    shieldMode: 'PUBLIC',
    recruitmentEnabled: false,
    hideFinalRoles: false,
    tieBreaker: 'NO_BANISHMENT',
    turnDurationSec: 45,
    gmIntensity: 'CLASSIC',
    totalBotFill: 5,
    endgameThreshold: 3,
  },
};
