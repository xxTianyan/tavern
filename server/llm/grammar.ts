// GBNF grammars for structured model output.
//
// House rule: framework text (card fields, condensed versions, chapter names, state, memory) is
// Chinese, so these grammars forbid Latin letters. Card placeholders are the only exception.
// Story prose is not constrained here; it follows the story's own style.

const PLACEHOLDERS = '"{{char}}" | "{{user}}" | "<START>"';

// A JSON string with no Latin letters.
const CHINESE_STRING = `"\\"" ([^"\\\\\\nA-Za-z] | "\\\\" ["\\\\/nt] | ${PLACEHOLDERS})* "\\""`;

// Free text with no Latin letters.
export const CHINESE_TEXT = `root ::= ([^A-Za-z] | ${PLACEHOLDERS})+`;

export type FieldRule = 'str' | 'age' | 'gender' | 'list' | 'bool';

const RULES: Record<FieldRule, string> = {
  str: `str ::= ${CHINESE_STRING}`,
  // 20-99, so generated characters are always adults.
  age: 'age ::= [2-9] [0-9]',
  // Free-form, written in Chinese characters: 女、男、不详……
  gender: 'gender ::= "\\"" [一-鿿]{1,6} "\\""',
  // An array of Chinese strings.
  list: 'list ::= "[" ws ( str ( ws "," ws str )* )? ws "]"',
  bool: 'bool ::= "true" | "false"',
};

// A JSON object with exactly these keys, in this order.
export function objectGrammar(fields: [string, FieldRule][]): string {
  const members = fields.map(([name, rule]) => `"\\"${name}\\":" ws ${rule}`).join(' "," ws ');
  const used = new Set<FieldRule>(['str', ...fields.map(([, r]) => r)]);
  return [`root ::= "{" ws ${members} ws "}"`, ...[...used].map((r) => RULES[r]), 'ws ::= [ \\t\\n]*'].join('\n');
}
