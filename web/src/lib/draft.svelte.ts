import type { Character, CharacterInput } from '../../../shared/types.ts';

export const draft = $state<{
  // A character waiting to be reviewed in the editor (from an import or a generated candidate).
  value: CharacterInput | null;
  // Where the editor goes after saving, when it was opened from another flow.
  returnTo: string | null;
  // The character just saved on behalf of that flow.
  created: Character | null;
}>({ value: null, returnTo: null, created: null });
