// SillyTavern character cards: read/write the JSON (V1/V2/V3) and the PNG text chunk that carries it.
// Pure functions, used by both the browser (import) and the server (export).
import type { CharacterFields } from './types.ts';

export interface StCardData {
  name?: string;
  description?: string;
  personality?: string;
  scenario?: string;
  first_mes?: string;
  mes_example?: string;
  creator_notes?: string;
  system_prompt?: string;
  post_history_instructions?: string;
  alternate_greetings?: string[];
  tags?: string[];
  creator?: string;
  character_version?: string;
  character_book?: unknown;
  extensions?: Record<string, unknown> & { tavern?: { fields?: CharacterFields } };
  [key: string]: unknown;
}

export interface StCard {
  spec?: string;
  spec_version?: string;
  data: StCardData;
}

// ---------- base64 <-> UTF-8 ----------

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function base64ToUtf8(b64: string): string {
  const bin = atob(b64.trim());
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// ---------- PNG chunks ----------

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

export function isPng(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((b, i) => bytes[i] === b);
}

interface Chunk {
  type: string;
  data: Uint8Array;
}

function readChunks(bytes: Uint8Array): Chunk[] {
  if (!isPng(bytes)) throw new Error('这不是一张角色卡图片');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: Chunk[] = [];
  let pos = 8;
  while (pos + 8 <= bytes.length) {
    const length = view.getUint32(pos);
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    chunks.push({ type, data: bytes.subarray(pos + 8, pos + 8 + length) });
    pos += 12 + length;
    if (type === 'IEND') break;
  }
  return chunks;
}

// In slices: cards with big world books carry several MB of text, too many arguments for one call.
function latin1(b: Uint8Array): string {
  let out = '';
  for (let i = 0; i < b.length; i += 0x8000) out += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return out;
}

// Returns tEXt/iTXt entries by keyword.
function readText(bytes: Uint8Array): Map<string, string> {
  const out = new Map<string, string>();
  for (const { type, data } of readChunks(bytes)) {
    if (type === 'tEXt') {
      const zero = data.indexOf(0);
      out.set(latin1(data.subarray(0, zero)), latin1(data.subarray(zero + 1)));
    } else if (type === 'iTXt') {
      const zero = data.indexOf(0);
      const keyword = latin1(data.subarray(0, zero));
      if (data[zero + 1] !== 0) continue; // compressed iTXt is not used by card tools
      let p = zero + 3;
      p = data.indexOf(0, p) + 1; // language tag
      p = data.indexOf(0, p) + 1; // translated keyword
      out.set(keyword, new TextDecoder().decode(data.subarray(p)));
    }
  }
  return out;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(parts: Uint8Array[]): number {
  let c = 0xffffffff;
  for (const part of parts) for (const b of part) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function encodeChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  const typeBytes = new Uint8Array([...type].map((ch) => ch.charCodeAt(0)));
  view.setUint32(0, data.length);
  out.set(typeBytes, 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32([typeBytes, data]));
  return out;
}

// Returns the PNG with its card text replaced by `card`.
export function writeCardToPng(png: Uint8Array, card: StCard): Uint8Array {
  const text = (keyword: string, value: string) =>
    encodeChunk('tEXt', new Uint8Array([...keyword, '\0', ...value].map((ch) => ch.charCodeAt(0))));
  const json = JSON.stringify(card);
  const parts: Uint8Array[] = [new Uint8Array(PNG_SIGNATURE)];
  for (const chunk of readChunks(png)) {
    if (chunk.type === 'tEXt' || chunk.type === 'iTXt') {
      const zero = chunk.data.indexOf(0);
      const keyword = latin1(chunk.data.subarray(0, zero));
      if (keyword === 'chara' || keyword === 'ccv3') continue;
    }
    if (chunk.type === 'IEND') parts.push(text('chara', utf8ToBase64(json)));
    parts.push(encodeChunk(chunk.type, chunk.data));
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

// ---------- card JSON ----------

export function normalizeCard(json: unknown): StCard {
  const obj = json as Record<string, unknown>;
  if (obj && typeof obj === 'object' && obj.data && typeof obj.data === 'object') {
    return { spec: obj.spec as string, spec_version: obj.spec_version as string, data: obj.data as StCardData };
  }
  if (obj && typeof obj === 'object' && typeof obj.name === 'string') return { data: obj as StCardData };
  throw new Error('这个文件里没有找到角色卡');
}

export function readCardFromPng(bytes: Uint8Array): StCard {
  const text = readText(bytes);
  const raw = text.get('ccv3') ?? text.get('chara');
  if (!raw) throw new Error('这张图片里没有角色卡数据');
  return normalizeCard(JSON.parse(base64ToUtf8(raw)));
}

export function emptyFields(): CharacterFields {
  return {
    name: '',
    age: '',
    summary: '',
    appearance: '',
    personality: '',
    speech: '',
    background: '',
    scenario: '',
    firstMessage: '',
    example: '',
    notes: '',
  };
}

export function cardToFields(card: StCard): CharacterFields {
  const d = card.data;
  const saved = d.extensions?.tavern?.fields;
  if (saved) return { ...emptyFields(), ...saved };
  const firstLine = (d.creator_notes ?? '').split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  return {
    ...emptyFields(),
    name: d.name ?? '',
    summary: firstLine.length <= 60 ? firstLine : '',
    personality: d.personality ?? '',
    scenario: d.scenario ?? '',
    firstMessage: d.first_mes ?? '',
    example: d.mes_example ?? '',
    notes: d.description ?? '',
  };
}

const SECTIONS: [keyof CharacterFields, string][] = [
  ['age', '年龄'],
  ['appearance', '外貌'],
  ['speech', '说话方式'],
  ['background', '背景'],
  ['notes', '其他设定'],
];

// Plain-text description used for ST export and for the model.
export function describe(f: CharacterFields): string {
  return SECTIONS.filter(([k]) => f[k].trim())
    .map(([k, label]) => `${label}：${f[k].trim()}`)
    .join('\n');
}

export function fieldsToCard(f: CharacterFields, base?: StCard | null): StCard {
  const prev = base?.data ?? {};
  return {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      ...prev,
      name: f.name,
      description: describe(f),
      personality: f.personality,
      scenario: f.scenario,
      first_mes: f.firstMessage,
      mes_example: f.example,
      creator_notes: f.summary,
      tags: prev.tags ?? [],
      alternate_greetings: prev.alternate_greetings ?? [],
      extensions: { ...(prev.extensions ?? {}), tavern: { fields: f } },
    },
  };
}

// A card greeting as story text: macros filled in, roleplay *action* markers dropped, one blank line
// between paragraphs. Returns '' for a greeting still in a foreign language.
export function greetingText(text: string, char: string, user: string): string {
  const filled = text.replace(/\{\{char\}\}/gi, char).replace(/\{\{user\}\}/gi, user).replace(/\*/g, '');
  if (/[A-Za-z]/.test(filled)) return '';
  return filled
    .replace(/\r/g, '')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .join('\n\n');
}
