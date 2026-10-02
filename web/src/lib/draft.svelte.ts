import type { CharacterInput } from '../../../shared/types.ts';

// A character waiting to be reviewed in the editor (from an import or a generated candidate).
export const draft = $state<{ value: CharacterInput | null }>({ value: null });
