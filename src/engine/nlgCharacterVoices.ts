import {CHARACTER_VOICES_A, type CharacterVoicePack} from './nlgCharacterVoicesA.ts';
import {CHARACTER_VOICES_B} from './nlgCharacterVoicesB.ts';

export type {CharacterVoicePack};

export const CHARACTER_VOICES: Record<string, CharacterVoicePack> = {
  ...CHARACTER_VOICES_A,
  ...CHARACTER_VOICES_B,
};

/**
 * Returns the bespoke character voice pack (unique idioms, speech tics, metaphors,
 * and native grammatical gender) for any of the 12 named NPCs in the roster.
 */
export function getCharacterVoice(botName: string): CharacterVoicePack | undefined {
  const key = botName.trim().toLowerCase().split(/\s+/)[0] ?? '';
  return CHARACTER_VOICES[key];
}
