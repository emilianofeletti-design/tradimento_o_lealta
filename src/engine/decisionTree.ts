import {ARCHETYPES} from './personalities.ts';
import {
  composeBotOpeningStatement,
  composeNpcUtterance,
  composeSpontaneousWhisper,
} from './nlgCorpus.ts';
import type {
  FireChoice,
  MissionStance,
  Player,
  RelationalDatabase,
  Role,
  RoomGameState,
  TacticalIntent,
} from './types.ts';

/**
 * Deterministic PRNG (Mulberry32) — zero AI, fully reproducible state progression.
 */
export function nextRandom(state: RoomGameState): number {
  state.rngStep += 1;
  let t = (state.seed + state.rngStep * 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function createRelationalDb(players: Player[], state: RoomGameState): RelationalDatabase {
  const trust: Record<string, Record<string, number>> = {};
  const suspicion: Record<string, Record<string, number>> = {};
  const credibility: Record<string, number> = {};
  const heat: Record<string, number> = {};

  for (const actor of players) {
    trust[actor.id] = {};
    suspicion[actor.id] = {};
    credibility[actor.id] = 0;
    heat[actor.id] = 0;

    const archetype = actor.archetype ? ARCHETYPES[actor.archetype] : null;
    const baseParanoia = archetype ? archetype.paranoia : 45;

    for (const target of players) {
      if (actor.id === target.id) continue;
      // Deterministic mild initial variance so every match unfolds uniquely
      const jitter = Math.round((nextRandom(state) - 0.5) * 16);
      const isFellowTraitor = actor.role === 'TRAITOR' && target.role === 'TRAITOR';
      trust[actor.id][target.id] = isFellowTraitor ? 42 + Math.abs(jitter) : jitter;
      suspicion[actor.id][target.id] = isFellowTraitor
        ? 8
        : clamp(22 + Math.round((baseParanoia - 50) * 0.25) + jitter, 8, 52);
    }
  }

  return {
    trust,
    suspicion,
    credibility,
    heat,
    alliances: [],
    voteHistory: [],
    statements: [],
  };
}

export function adjustPair(
  db: RelationalDatabase,
  actorId: string,
  targetId: string,
  trustDelta: number,
  suspicionDelta: number
) {
  if (actorId === targetId) return;
  if (!db.trust[actorId]) db.trust[actorId] = {};
  if (!db.suspicion[actorId]) db.suspicion[actorId] = {};

  const prevTrust = db.trust[actorId][targetId] ?? 0;
  const prevSusp = db.suspicion[actorId][targetId] ?? 25;

  db.trust[actorId][targetId] = clamp(prevTrust + trustDelta, -100, 100);
  db.suspicion[actorId][targetId] = clamp(prevSusp + suspicionDelta, 0, 100);
}

function refreshAlliances(db: RelationalDatabase, players: Player[], round: number) {
  const aliveIds = new Set(players.filter((p) => p.alive).map((p) => p.id));
  const nextAlliances = db.alliances.filter((link) => aliveIds.has(link.a) && aliveIds.has(link.b));

  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i];
      const b = players[j];
      if (!a.alive || !b.alive) continue;
      const tAB = db.trust[a.id]?.[b.id] ?? 0;
      const tBA = db.trust[b.id]?.[a.id] ?? 0;
      const mutual = Math.round((tAB + tBA) / 2);

      const existingIdx = nextAlliances.findIndex(
        (l) => (l.a === a.id && l.b === b.id) || (l.a === b.id && l.b === a.id)
      );

      if (mutual >= 38) {
        if (existingIdx >= 0) {
          nextAlliances[existingIdx].strength = clamp(mutual, 38, 100);
        } else {
          nextAlliances.push({a: a.id, b: b.id, strength: mutual, formedRound: round});
        }
      } else if (existingIdx >= 0 && mutual < 15) {
        nextAlliances.splice(existingIdx, 1);
      }
    }
  }
  db.alliances = nextAlliances;
}

/**
 * Updates the relational database when any player makes a tactical statement (Accuse, Defend, Ally).
 */
export function applyStatementToDb(
  state: RoomGameState,
  speakerId: string,
  targetId: string,
  intent: TacticalIntent
) {
  const db = state.relationalDb;
  db.statements.push({round: state.round, speakerId, targetId, intent});

  const speaker = state.players.find((p) => p.id === speakerId);
  const target = state.players.find((p) => p.id === targetId);
  if (!speaker || !target) return;

  const speakerCred = db.credibility[speakerId] ?? 0;
  const influenceFactor = 1 + speakerCred / 140; // High credibility swings the room more

  if (intent === 'ACCUSE') {
    db.heat[targetId] = (db.heat[targetId] ?? 0) + 14;
    // Target reacts based on archetype
    const targetTraits = target.archetype ? ARCHETYPES[target.archetype] : null;
    const retaliation = targetTraits ? Math.round(targetTraits.aggressiveness * 0.35 + targetTraits.paranoia * 0.2) : 28;
    adjustPair(db, targetId, speakerId, -retaliation, Math.round(retaliation * 0.85));
    adjustPair(db, speakerId, targetId, -18, 16);

    // Spectators evaluate the accusation through their own archetype weights
    for (const observer of state.players) {
      if (!observer.alive || observer.id === speakerId || observer.id === targetId) continue;
      const traits = observer.archetype ? ARCHETYPES[observer.archetype] : null;
      const trustSpeaker = db.trust[observer.id]?.[speakerId] ?? 0;
      const trustTarget = db.trust[observer.id]?.[targetId] ?? 0;

      if (traits?.id === 'PROTECTOR' && trustTarget >= 20) {
        // Protectors distrust anyone attacking their allies
        adjustPair(db, observer.id, speakerId, -14, 15);
      } else if (trustSpeaker >= 15 || (traits && traits.conformity > 65)) {
        const swing = Math.round((10 + (traits?.conformity ?? 40) * 0.12) * influenceFactor);
        adjustPair(db, observer.id, targetId, -Math.round(swing * 0.6), swing);
      } else {
        // Mild general suspicion shift
        adjustPair(db, observer.id, targetId, -4, Math.round(6 * influenceFactor));
      }
    }
  } else if (intent === 'DEFEND') {
    adjustPair(db, targetId, speakerId, 24, -18);
    adjustPair(db, speakerId, targetId, 14, -12);
    db.heat[targetId] = Math.max(0, (db.heat[targetId] ?? 0) - 6);

    for (const observer of state.players) {
      if (!observer.alive || observer.id === speakerId || observer.id === targetId) continue;
      const suspOnTarget = db.suspicion[observer.id]?.[targetId] ?? 25;
      const traits = observer.archetype ? ARCHETYPES[observer.archetype] : null;
      // Analysts & Observers note guilt-by-association if defending someone highly suspected
      if (suspOnTarget >= 58 && traits && traits.analytical >= 70) {
        adjustPair(db, observer.id, speakerId, -8, 12);
      } else {
        adjustPair(db, observer.id, targetId, 4, -5);
      }
    }
  } else if (intent === 'ALLY') {
    const targetTraits = target.archetype ? ARCHETYPES[target.archetype] : null;
    const loyaltyBonus = targetTraits ? Math.round(targetTraits.loyalty * 0.35) : 22;
    adjustPair(db, speakerId, targetId, 22, -14);
    adjustPair(db, targetId, speakerId, loyaltyBonus, -Math.round(loyaltyBonus * 0.6));
  }

  refreshAlliances(db, state.players, state.round);
}

/**
 * Updates relational DB after a Mission finishes.
 */
export function applyMissionToDb(
  state: RoomGameState,
  actions: Record<string, MissionStance>,
  sabotagedCount: number
) {
  const db = state.relationalDb;
  const alive = state.players.filter((p) => p.alive);

  for (const actor of alive) {
    const stance = actions[actor.id];
    if (stance === 'CONTRIBUTE') {
      db.credibility[actor.id] = clamp((db.credibility[actor.id] ?? 0) + 7, -100, 100);
    }
    // If sabotage occurred, observant Faithfuls pick up behavioral cues on actual saboteurs (probabilistic archetype deduction)
    if (sabotagedCount > 0 && stance === 'SABOTAGE') {
      db.heat[actor.id] = (db.heat[actor.id] ?? 0) + 10;
      db.credibility[actor.id] = clamp((db.credibility[actor.id] ?? 0) - 7, -100, 100);
      for (const observer of alive) {
        if (observer.id === actor.id || observer.role === 'TRAITOR') continue;
        const traits = observer.archetype ? ARCHETYPES[observer.archetype] : null;
        if (!traits) continue;
        if (traits.analytical >= 70 && nextRandom(state) < 0.68) {
          adjustPair(db, observer.id, actor.id, -11, 16);
        } else if ((traits.analytical >= 50 || traits.paranoia >= 55) && nextRandom(state) < 0.36) {
          adjustPair(db, observer.id, actor.id, -7, 10);
        }
      }
    }
  }
}

/**
 * Updates relational DB after a Night Murder using purely public behavioral signals:
 * smart Faithfuls review who the murdered Faithful had been accusing or defending.
 */
export function applyNightMurderToDb(state: RoomGameState, murderedId: string) {
  const db = state.relationalDb;
  const alive = state.players.filter((p) => p.alive);

  const accusedByVictim = new Set(
    db.statements
      .filter((s) => s.speakerId === murderedId && s.intent === 'ACCUSE')
      .map((s) => s.targetId)
  );
  const defendedByVictim = new Set(
    db.statements
      .filter((s) => s.speakerId === murderedId && s.intent === 'DEFEND')
      .map((s) => s.targetId)
  );

  for (const target of alive) {
    if (accusedByVictim.has(target.id)) {
      db.heat[target.id] = (db.heat[target.id] ?? 0) + 8;
      for (const obs of alive) {
        if (obs.id === target.id || obs.role === 'TRAITOR') continue;
        const traits = obs.archetype ? ARCHETYPES[obs.archetype] : null;
        if (traits && (traits.analytical >= 60 || traits.paranoia >= 60)) {
          adjustPair(db, obs.id, target.id, -8, 13);
        }
      }
    }
    if (defendedByVictim.has(target.id)) {
      for (const obs of alive) {
        if (obs.id === target.id || obs.role === 'TRAITOR') continue;
        adjustPair(db, obs.id, target.id, 6, -7);
      }
    }
  }

  refreshAlliances(db, state.players, state.round);
}

/**
 * Updates relational DB after Banishment voting & role reveal.
 */
export function applyBanishmentToDb(
  state: RoomGameState,
  votes: Record<string, string>,
  banishedId: string | null,
  revealedRole: Role | 'HIDDEN' | null
) {
  const db = state.relationalDb;
  const alive = state.players.filter((p) => p.alive);

  for (const [voterId, targetId] of Object.entries(votes)) {
    db.voteHistory.push({round: state.round, voterId, targetId});

    // Betrayal check: voting against an ally shatters trust
    const isAlly = db.alliances.some(
      (l) => (l.a === voterId && l.b === targetId) || (l.a === targetId && l.b === voterId)
    );
    if (isAlly) {
      adjustPair(db, targetId, voterId, -48, 38);
    } else {
      adjustPair(db, targetId, voterId, -22, 20);
    }
  }

  if (banishedId && (revealedRole === 'TRAITOR' || revealedRole === 'FAITHFUL')) {
    const defendersOfBanished = new Set(
      db.statements
        .filter((s) => s.targetId === banishedId && s.intent === 'DEFEND')
        .map((s) => s.speakerId)
    );
    const accusersOfBanished = new Set(
      db.statements
        .filter((s) => s.targetId === banishedId && s.intent === 'ACCUSE')
        .map((s) => s.speakerId)
    );

    for (const voter of alive) {
      const votedForBanished = votes[voter.id] === banishedId;
      if (revealedRole === 'TRAITOR') {
        if (votedForBanished) {
          db.credibility[voter.id] = clamp((db.credibility[voter.id] ?? 0) + 24, -100, 100);
          for (const obs of alive) {
            if (obs.id !== voter.id) adjustPair(db, obs.id, voter.id, 16, -18);
          }
        } else {
          // Refusing to vote for a revealed Traitor draws analytical scrutiny
          for (const obs of alive) {
            if (obs.id === voter.id || obs.role === 'TRAITOR') continue;
            const traits = obs.archetype ? ARCHETYPES[obs.archetype] : null;
            if (traits && traits.analytical >= 65) {
              adjustPair(db, obs.id, voter.id, -5, 7);
            }
          }
        }
        if (defendersOfBanished.has(voter.id)) {
          // Massive suspicion spike for defending a proven Traitor!
          db.credibility[voter.id] = clamp((db.credibility[voter.id] ?? 0) - 22, -100, 100);
          db.heat[voter.id] = (db.heat[voter.id] ?? 0) + 22;
          for (const obs of alive) {
            if (obs.id !== voter.id) adjustPair(db, obs.id, voter.id, -24, 28);
          }
        }
        if (accusersOfBanished.has(voter.id)) {
          db.credibility[voter.id] = clamp((db.credibility[voter.id] ?? 0) + 16, -100, 100);
        }
      } else {
        // Banished was FAITHFUL: punish reckless accusers/voters and reward defenders of the innocent!
        if (accusersOfBanished.has(voter.id)) {
          db.credibility[voter.id] = clamp((db.credibility[voter.id] ?? 0) - 14, -100, 100);
          db.heat[voter.id] = (db.heat[voter.id] ?? 0) + 14;
          for (const obs of alive) {
            if (obs.id !== voter.id && obs.role !== 'TRAITOR') {
              adjustPair(db, obs.id, voter.id, -12, 16);
            }
          }
        } else if (votedForBanished) {
          db.credibility[voter.id] = clamp((db.credibility[voter.id] ?? 0) - 6, -100, 100);
          for (const obs of alive) {
            if (obs.id !== voter.id && obs.role !== 'TRAITOR') {
              const traits = obs.archetype ? ARCHETYPES[obs.archetype] : null;
              if (traits && traits.analytical >= 60) {
                adjustPair(db, obs.id, voter.id, -5, 8);
              }
            }
          }
        }
        if (defendersOfBanished.has(voter.id) && !votedForBanished) {
          db.credibility[voter.id] = clamp((db.credibility[voter.id] ?? 0) + 14, -100, 100);
          for (const obs of alive) {
            if (obs.id !== voter.id && obs.role !== 'TRAITOR') {
              adjustPair(db, obs.id, voter.id, 12, -14);
            }
          }
        }
      }
    }
  }

  // Decay old heat gradually each round
  for (const p of state.players) {
    db.heat[p.id] = Math.max(0, Math.round((db.heat[p.id] ?? 0) * 0.65));
  }

  refreshAlliances(db, state.players, state.round);
}

/**
 * Decision Tree 1: Bot Mission Stance
 */
export function decideBotMissionStance(bot: Player, state: RoomGameState): MissionStance {
  const traits = ARCHETYPES[bot.archetype ?? 'ANALYST'];
  const heat = state.relationalDb.heat[bot.id] ?? 0;

  if (state.tactics.shieldMode !== 'DISABLED') {
    // High paranoia, high heat, or Protector/Observer seeks Shield
    if (bot.role === 'FAITHFUL' && (heat >= 18 || traits.paranoia >= 70 || nextRandom(state) < 0.28)) {
      return 'SEEK_SHIELD';
    }
    // Traitors occasionally go for Shield to deny it to Faithful
    if (bot.role === 'TRAITOR' && traits.deception >= 75 && nextRandom(state) < 0.25) {
      return 'SEEK_SHIELD';
    }
  }

  // Traitors sabotage opportunistically, but lay low when already under room heat!
  if (bot.role === 'TRAITOR' && heat < 14) {
    const sabotageChance =
      state.tactics.gmIntensity === 'HIGH_TENSION'
        ? 0.36
        : traits.deception >= 80
          ? 0.30
          : 0.20;
    if (nextRandom(state) < sabotageChance) {
      return 'SABOTAGE';
    }
  }

  return 'CONTRIBUTE';
}

/**
 * Decision Tree 2: Bot Banishment Vote (Complex multi-branch tactical tree)
 */
export function decideBotBanishmentVote(
  bot: Player,
  state: RoomGameState,
  candidateIds: string[]
): {targetId: string; reason: string} {
  const db = state.relationalDb;
  const traits = ARCHETYPES[bot.archetype ?? 'ANALYST'];
  const validTargets = candidateIds.filter((id) => id !== bot.id);
  if (validTargets.length === 0) return {targetId: bot.id, reason: 'default'};

  // Compute current room momentum (who received most accusations/heat this round)
  const roundAccusations: Record<string, number> = {};
  for (const s of db.statements) {
    if (s.round === state.round && s.intent === 'ACCUSE') {
      roundAccusations[s.targetId] = (roundAccusations[s.targetId] ?? 0) + 1;
    }
  }

  let bestTarget = validTargets[0];
  let bestScore = -9999;
  let bestReason = 'suspicion';

  for (const targetId of validTargets) {
    const target = state.players.find((p) => p.id === targetId);
    if (!target) continue;

    const mySusp = db.suspicion[bot.id]?.[targetId] ?? 25;
    const myTrust = db.trust[bot.id]?.[targetId] ?? 0;
    const targetHeat = (db.heat[targetId] ?? 0) + (roundAccusations[targetId] ?? 0) * 14;
    const targetCred = db.credibility[targetId] ?? 0;
    const attackedMe = db.statements.some(
      (s) => s.round === state.round && s.speakerId === targetId && s.targetId === bot.id && s.intent === 'ACCUSE'
    );

    let score = 0;
    let reason = 'suspicion';

    if (bot.role === 'TRAITOR') {
      if (target.role === 'TRAITOR') {
        // Branch: Bus-throwing! Only betray fellow Traitor if they are already doomed by room heat
        const isDoomed = targetHeat >= 36 && traits.loyalty < 60;
        score = isDoomed ? 75 + targetHeat * 0.5 : -120;
        reason = isDoomed ? 'bus_throw' : 'protect_fellow';
      } else {
        // Branch: Traitor targeting a Faithful — blend with majority or eliminate high-credibility threats
        score =
          targetHeat * (0.65 + traits.conformity / 150) +
          Math.max(0, targetCred) * 0.55 +
          (attackedMe ? 28 : 0) -
          myTrust * 0.2 +
          nextRandom(state) * 12;
        reason = targetHeat >= 22 ? 'bandwagon' : 'threat_removal';
      }
    } else {
      // Faithful Branch: multi-signal deterministic deduction
      // Accomplice deduction: did this target defend someone who was banished and revealed as a Traitor?
      const defendedTraitorCount = db.statements.filter(
        (s) =>
          s.speakerId === targetId &&
          s.intent === 'DEFEND' &&
          state.players.some(
            (p) => p.id === s.targetId && p.roleRevealedPublicly && p.role === 'TRAITOR' && !p.alive
          )
      ).length;

      // GM clue synergy: ANONYMOUS_DOSSIER implicates suspect (+32), OATH_OF_TRUST clears honest Faithful (-26)!
      const clueMentionsTarget = Boolean(
        state.activeEvent?.revealedClueText &&
        state.activeEvent.revealedClueText.includes(target.name)
      );
      const isNegativeClue =
        clueMentionsTarget && state.activeEvent?.effectType !== 'OATH_OF_TRUST';
      const isPositiveAlibi =
        clueMentionsTarget && state.activeEvent?.effectType === 'OATH_OF_TRUST';

      score =
        mySusp * (1.1 + traits.analytical / 110) -
        myTrust * (0.6 + traits.loyalty / 150) +
        targetHeat * (0.65 + traits.conformity / 110) -
        targetCred * 0.45 +
        defendedTraitorCount * 36 +
        (isNegativeClue ? 34 : 0) -
        (isPositiveAlibi ? 28 : 0) +
        (attackedMe ? traits.aggressiveness * 0.45 : 0) +
        nextRandom(state) * 7;

      if (defendedTraitorCount > 0) {
        reason = 'accomplice_deduction';
      } else if (isNegativeClue) {
        reason = 'gm_clue_followup';
      } else if (attackedMe && traits.aggressiveness >= 65) {
        reason = 'retaliation';
      } else if (targetHeat >= 28 && traits.conformity >= 60) {
        reason = 'consensus';
      } else if (mySusp >= 50) {
        reason = 'analytical_deduction';
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestTarget = targetId;
      bestReason = reason;
    }
  }

  return {targetId: bestTarget, reason: bestReason};
}

/**
 * Decision Tree 3: Traitor Night Conclave Murder / Recruit Target
 */
export function decideBotNightTarget(bot: Player, state: RoomGameState): string {
  const db = state.relationalDb;
  const faithfulAlive = state.players.filter((p) => p.alive && p.role === 'FAITHFUL');
  if (faithfulAlive.length === 0) return bot.id;

  let bestId = faithfulAlive[0].id;
  let bestScore = -9999;

  for (const target of faithfulAlive) {
    const suspOnMe = db.suspicion[target.id]?.[bot.id] ?? 25;
    const targetCred = db.credibility[target.id] ?? 0;
    const targetHeat = db.heat[target.id] ?? 0;

    // Avoid murdering a player with confirmed PUBLIC Shield
    const publicShieldPenalty =
      state.tactics.shieldMode === 'PUBLIC' && target.hasShield ? -250 : 0;
    // When shield is SECRET, Traitors can only guess based on observable mission stance (no cheating!)
    const suspectedShieldPenalty =
      state.tactics.shieldMode === 'SECRET' &&
      state.missionActions[target.id] === 'SEEK_SHIELD' &&
      nextRandom(state) < 0.35
        ? -35
        : 0;

    // Eliminate players with the Spy Perk (they can eavesdrop on hallway whispers!)
    const spyPerkPriority = target.hasSpyPerk ? 55 : 0;

    let score = 0;
    if (state.nightTraitorMode === 'RECRUIT') {
      // Best recruit: high credibility, low heat, influential
      score = targetCred * 1.2 - targetHeat * 0.9 + nextRandom(state) * 15;
    } else {
      // Best murder target: suspects Traitors strongly, holds Spy Perk, high credibility, NOT already under heavy heat (keep scapegoats alive!)
      score =
        suspOnMe * 0.95 +
        targetCred * 0.75 +
        spyPerkPriority -
        targetHeat * 0.7 +
        publicShieldPenalty +
        suspectedShieldPenalty +
        nextRandom(state) * 12;
    }

    if (score > bestScore) {
      bestScore = score;
      bestId = target.id;
    }
  }

  return bestId;
}

/**
 * Decision Tree 4: Fire of Truth Endgame Decision
 */
export function decideBotFireChoice(bot: Player, state: RoomGameState): FireChoice {
  const db = state.relationalDb;
  const aliveOthers = state.players.filter((p) => p.alive && p.id !== bot.id);

  if (bot.role === 'TRAITOR') {
    // Traitors ALWAYS want to end the game at Fire of Truth to steal the pot!
    return 'END_GAME';
  }

  const traits = ARCHETYPES[bot.archetype ?? 'ANALYST'];
  const maxSusp = aliveOthers.reduce(
    (max, p) => Math.max(max, db.suspicion[bot.id]?.[p.id] ?? 0),
    0
  );

  // Publicly known Traitors eliminated so far vs expected starting count for room size
  const revealedTraitors = state.players.filter(
    (p) => !p.alive && p.roleRevealedPublicly && p.role === 'TRAITOR'
  ).length;
  const totalPlayers = state.players.length;
  const expectedMinTraitors =
    state.tactics.traitorCount === 'AUTO'
      ? totalPlayers >= 11
        ? 3
        : totalPlayers >= 7
          ? 2
          : 1
      : Math.min(Math.max(1, Math.floor(totalPlayers / 3)), state.tactics.traitorCount);

  // If mathematically fewer Traitors have been revealed than expected and >2 players remain, Faithfuls keep banishing!
  if (aliveOthers.length >= 2 && revealedTraitors < expectedMinTraitors) {
    if (traits.analytical >= 55 || traits.paranoia >= 55 || maxSusp >= 36) {
      return 'BANISH_AGAIN';
    }
  }

  // Otherwise banish again if paranoid or still suspects someone strongly
  const threshold = 52 - Math.round((traits.paranoia - 50) * 0.35);
  return maxSusp >= threshold ? 'BANISH_AGAIN' : 'END_GAME';
}

/**
 * Deterministic Italian Speech Generator driven strictly by relational DB + archetype trees (ZERO AI).
 */
export interface BotSpeechEvent {
  botId: string;
  text: string;
  intent?: TacticalIntent;
  targetId?: string;
}

export function generateDeterministicBotStatements(
  state: RoomGameState,
  trigger:
    | {type: 'PHASE_OPEN'}
    | {type: 'PLAYER_STATEMENT'; speakerId: string; targetId: string; intent: TacticalIntent}
    | {type: 'PLAYER_CHAT'; speakerId: string; text: string},
  maxSpeakers: number
): BotSpeechEvent[] {
  const db = state.relationalDb;
  const aliveBots = state.players.filter((p) => p.alive && p.isBot);
  if (aliveBots.length === 0) return [];

  const events: BotSpeechEvent[] = [];
  const chosenIds = new Set<string>();

  const nameOf = (id: string) => state.players.find((p) => p.id === id)?.name ?? 'qualcuno';

  // Priority 1: Direct reaction if a bot was accused or defended or offered an alliance
  if (trigger.type === 'PLAYER_STATEMENT') {
    const targetBot = aliveBots.find((b) => b.id === trigger.targetId);
    if (targetBot) {
      chosenIds.add(targetBot.id);
      const traits = ARCHETYPES[targetBot.archetype ?? 'ANALYST'];
      const speakerName = nameOf(trigger.speakerId);

      if (trigger.intent === 'ACCUSE') {
        events.push({
          botId: targetBot.id,
          intent: traits.aggressiveness >= 65 ? 'ACCUSE' : undefined,
          targetId: traits.aggressiveness >= 65 ? trigger.speakerId : undefined,
          text: composeNpcUtterance({
            state,
            bot: targetBot,
            speakerName,
            scenario: 'COUNTER_ACCUSED_SELF',
            evidencePolarity: 'NEUTRAL',
            closingTone: traits.aggressiveness >= 65 ? 'CONFRONT' : 'DEFEND_CALM',
          }),
        });
      } else if (trigger.intent === 'DEFEND') {
        events.push({
          botId: targetBot.id,
          intent: 'DEFEND',
          targetId: trigger.speakerId,
          text: composeNpcUtterance({
            state,
            bot: targetBot,
            speakerName,
            scenario: 'THANK_DEFENDED_SELF',
            evidencePolarity: 'NEUTRAL',
            closingTone: 'ALLY_BOND',
          }),
        });
      } else if (trigger.intent === 'ALLY') {
        const trustsSpeaker = (db.trust[targetBot.id]?.[trigger.speakerId] ?? 0) >= 5;
        const accept = trustsSpeaker || traits.deception >= 75;
        events.push({
          botId: targetBot.id,
          intent: accept ? 'ALLY' : undefined,
          targetId: accept ? trigger.speakerId : undefined,
          text: composeNpcUtterance({
            state,
            bot: targetBot,
            speakerName,
            scenario: accept ? 'ALLIANCE_ACCEPT' : 'ALLIANCE_CONDITIONAL',
            evidencePolarity: 'NEUTRAL',
            closingTone: accept ? 'ALLY_BOND' : 'ASK_PLAYER',
          }),
        });
      }
    }

    // Priority 2: If a Protector's ally was accused, Protector steps in
    if (trigger.intent === 'ACCUSE' && events.length < maxSpeakers) {
      const protector = aliveBots.find(
        (b) =>
          !chosenIds.has(b.id) &&
          b.archetype === 'PROTECTOR' &&
          (db.trust[b.id]?.[trigger.targetId] ?? 0) >= 18
      );
      const accusedPlayer = state.players.find((p) => p.id === trigger.targetId);
      if (protector && accusedPlayer) {
        chosenIds.add(protector.id);
        events.push({
          botId: protector.id,
          intent: 'DEFEND',
          targetId: trigger.targetId,
          text: composeNpcUtterance({
            state,
            bot: protector,
            speakerName: nameOf(trigger.speakerId),
            scenario: 'DEFEND_TARGET',
            target: accusedPlayer,
            evidencePolarity: 'TRUSTWORTHY',
            closingTone: 'DEFEND_CALM',
          }),
        });
      }
    }
  }

  // Priority 3: Mention detection fallback in free text chat
  if (trigger.type === 'PLAYER_CHAT') {
    const lower = trigger.text.toLowerCase();
    const mentionedBot = aliveBots.find(
      (b) => !chosenIds.has(b.id) && lower.includes(b.name.toLowerCase())
    );
    if (mentionedBot) {
      chosenIds.add(mentionedBot.id);
      const isAccusatory =
        lower.includes('tradit') ||
        lower.includes('sospett') ||
        lower.includes('voto') ||
        lower.includes('ment') ||
        lower.includes('sabot');
      if (isAccusatory) {
        applyStatementToDb(state, trigger.speakerId, mentionedBot.id, 'ACCUSE');
        events.push({
          botId: mentionedBot.id,
          intent: 'ACCUSE',
          targetId: trigger.speakerId,
          text: composeNpcUtterance({
            state,
            bot: mentionedBot,
            speakerName: nameOf(trigger.speakerId),
            scenario: 'COUNTER_ACCUSED_SELF',
            evidencePolarity: 'NEUTRAL',
            closingTone: 'CONFRONT',
          }),
        });
      } else {
        events.push({
          botId: mentionedBot.id,
          text: composeNpcUtterance({
            state,
            bot: mentionedBot,
            speakerName: nameOf(trigger.speakerId),
            scenario: 'GENERAL_ENGAGE',
            evidencePolarity: 'NEUTRAL',
            closingTone: 'ASK_PLAYER',
          }),
        });
      }
    }
  }

  // Fill remaining speaker slots based on archetype outspokenness
  const remainingBots = aliveBots
    .filter((b) => !chosenIds.has(b.id))
    .sort((a, b) => {
      const ta = ARCHETYPES[a.archetype ?? 'ANALYST'];
      const tb = ARCHETYPES[b.archetype ?? 'ANALYST'];
      return tb.aggressiveness + tb.analytical * 0.4 - (ta.aggressiveness + ta.analytical * 0.4);
    });

  for (const bot of remainingBots) {
    if (events.length >= maxSpeakers) break;
    if (nextRandom(state) > 0.72 && events.length > 0) continue;

    const traits = ARCHETYPES[bot.archetype ?? 'ANALYST'];
    const aliveOthers = state.players.filter((p) => p.alive && p.id !== bot.id);
    if (aliveOthers.length === 0) break;

    // Pick bot's top suspect (or scapegoat if Traitor)
    const voteDecision = decideBotBanishmentVote(
      bot,
      state,
      aliveOthers.map((p) => p.id)
    );
    const targetPlayer = state.players.find((p) => p.id === voteDecision.targetId) ?? aliveOthers[0];

    // Check if bot wants to defend an ally instead
    const bestAlly = aliveOthers
      .filter((p) => (db.trust[bot.id]?.[p.id] ?? 0) >= 34 && (db.heat[p.id] ?? 0) >= 14)
      .sort((a, b) => (db.trust[bot.id]?.[b.id] ?? 0) - (db.trust[bot.id]?.[a.id] ?? 0))[0];

    if (bestAlly && traits.loyalty >= 65 && nextRandom(state) < 0.5) {
      events.push({
        botId: bot.id,
        intent: 'DEFEND',
        targetId: bestAlly.id,
        text: composeBotOpeningStatement(state, bot, bestAlly, 'DEFEND'),
      });
      continue;
    }

    events.push({
      botId: bot.id,
      intent: 'ACCUSE',
      targetId: targetPlayer.id,
      text: composeBotOpeningStatement(state, bot, targetPlayer, 'ACCUSE'),
    });
  }

  return events;
}

/**
 * Deterministic Bot Whisper Generator (Sussurri Segreti nei Corridoi)
 */
export function generateDeterministicBotWhisper(
  bot: Player,
  sender: Player,
  incomingText: string,
  state: RoomGameState
): string {
  const db = state.relationalDb;
  const traits = ARCHETYPES[bot.archetype ?? 'ANALYST'];
  const nameOf = (id: string) => state.players.find((p) => p.id === id)?.name ?? 'qualcuno';
  const aliveOthers = state.players.filter((p) => p.alive && p.id !== bot.id && p.id !== sender.id);
  const topSuspectId = aliveOthers
    .sort((a, b) => (db.suspicion[bot.id]?.[b.id] ?? 25) - (db.suspicion[bot.id]?.[a.id] ?? 25))[0]?.id;
  const topSuspectName = topSuspectId ? nameOf(topSuspectId) : 'qualcuno';

  // Private whisper strengthens bond slightly
  adjustPair(db, bot.id, sender.id, 14, -10);

  // Traitor deceit branch
  if (bot.role === 'TRAITOR') {
    // If sender is also a Traitor
    if (sender.role === 'TRAITOR') {
      return `Patto tra noi: alla Tavola Rotonda non guardiamoci troppo. Io lancerò un dubbio leggero su ${topSuspectName} per deviare il voto.`;
    }
    // Traitor whispering to a Faithful: pretend to be loyal ally and frame a Faithful scapegoat!
    const faithfulScapegoat = aliveOthers.find((p) => p.role === 'FAITHFUL') ?? aliveOthers[0];
    const scapeName = faithfulScapegoat ? faithfulScapegoat.name : topSuspectName;
    return `Parliamo piano: secondo me ${scapeName} sta fingendo tranquillità ma svia l'attenzione. Se votiamo insieme possiamo metterci al riparo.`;
  }

  // Faithful archetype branches
  switch (traits.id) {
    case 'ANALYST':
      return `Ho incrociato i dati del dossier: ${topSuspectName} ha troppe anomalie nei voti precedenti. Se hai notato indizi simili, possiamo coordinarci.`;
    case 'MANIPULATOR':
      return `Ottimo che mi scrivi in privato. Facciamo così: tu accenna il nome di ${topSuspectName} alla Tavola e io intervengo subito a supporto per trascinare i voti.`;
    case 'INSTINCTIVE':
      return `Meno male che la pensi come me! A pelle sento che ${topSuspectName} è un Traditore. Non cambierò idea al voto.`;
    case 'FOLLOWER':
      return `Grazie per avermi contattato, ho paura di sbagliare da solo. Se mi confermi che votiamo ${topSuspectName}, ti seguo.`;
    case 'PROTECTOR':
      return `Teniamoci in contatto. Se non fai mosse azzardate, ti proteggerò alla Tavola Rotonda contro accuse ingiuste.`;
    case 'OBSERVER':
    default:
      return `Ho notato qualcosa di sospetto nei corridoi. Non facciamo trapelare nulla, ma al momento ${topSuspectName} è la mia priorità.`;
  }
}

export interface BotInitiatedWhisper {
  senderBotId: string;
  receiverPlayerId: string;
  text: string;
}

/**
 * Deterministic Bot Spontaneous Whisper Trigger:
 * Allows bots with high conviction or deceit to initiate private 1-on-1 hallway whispers with the human or an ally.
 */
export function decideBotSpontaneousWhisper(state: RoomGameState): BotInitiatedWhisper | null {
  const aliveBots = state.players.filter((p) => p.alive && p.isBot);
  if (aliveBots.length === 0) return null;

  const db = state.relationalDb;
  // Pick active, high-engagement archetypes
  const candidates = aliveBots.filter((b) => {
    const traits = ARCHETYPES[b.archetype ?? 'ANALYST'];
    return traits.analytical >= 60 || traits.deception >= 70 || traits.loyalty >= 65 || traits.paranoia >= 65;
  });

  if (candidates.length === 0) return null;
  const botIdx = Math.floor(nextRandom(state) * candidates.length);
  const bot = candidates[botIdx];
  const traits = ARCHETYPES[bot.archetype ?? 'ANALYST'];

  const aliveOthers = state.players.filter((p) => p.alive && p.id !== bot.id);
  if (aliveOthers.length === 0) return null;

  const humanPlayer = aliveOthers.find((p) => !p.isBot);
  let receiver: Player;

  // Strongly prefer whispering to the human player (70% chance if alive) to make gameplay rich & interactive
  if (humanPlayer && nextRandom(state) < 0.7) {
    receiver = humanPlayer;
  } else {
    // Pick highest mutual trust
    receiver = aliveOthers.sort(
      (a, b) => (db.trust[bot.id]?.[b.id] ?? 0) - (db.trust[bot.id]?.[a.id] ?? 0)
    )[0];
  }

  const thirdParties = aliveOthers.filter((p) => p.id !== receiver.id);
  const topSuspect = thirdParties.sort(
    (a, b) => (db.suspicion[bot.id]?.[b.id] ?? 25) - (db.suspicion[bot.id]?.[a.id] ?? 25)
  )[0];

  const text = composeSpontaneousWhisper(state, bot, receiver, topSuspect);
  return {senderBotId: bot.id, receiverPlayerId: receiver.id, text};
}

