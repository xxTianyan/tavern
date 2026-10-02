import {
  bytesToBase64,
  cardToFields,
  isPng,
  normalizeCard,
  readCardFromPng,
} from '../../../shared/stcard.ts';
import type { CharacterInput, CharacterKind, WorldEntryInput } from '../../../shared/types.ts';
import { parseWorldBook } from '../../../shared/worldbook.ts';

// Reads a SillyTavern card (PNG or JSON) into an unsaved character.
export async function readCardFile(file: File, kind: CharacterKind): Promise<CharacterInput> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isPng(bytes)) {
    const card = readCardFromPng(bytes);
    return { ...cardToFields(card), kind, adult: false, source: 'import', card, avatar: bytesToBase64(bytes) };
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error('只支持图片角色卡（.png）或文本角色卡（.json）');
  }
  const card = normalizeCard(json);
  return { ...cardToFields(card), kind, adult: false, source: 'import', card };
}

// Reads a SillyTavern world book (.json), or the one inside a character card (.png or .json).
export async function readWorldBookFile(file: File): Promise<{ name: string; entries: WorldEntryInput[] }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const fallback = file.name.replace(/\.[^.]+$/, '');
  if (isPng(bytes)) return parseWorldBook(readCardFromPng(bytes), fallback);
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error('只支持世界书文件（.json）或带世界书的角色卡（.png、.json）');
  }
  const book = parseWorldBook(json, fallback);
  return { ...book, entries: book.entries.map((e) => ({ ...e, source: e.source || book.name })) };
}

// Whether an entry still has foreign text (regular-expression keywords aside).
export function hasForeignText(e: WorldEntryInput): boolean {
  const plain = [...e.keys, ...e.secondaryKeys].filter((k) => !/^\/.+\/[a-z]*$/s.test(k));
  return [e.title, e.content, ...plain].some((t) => /[A-Za-z]/.test(t.replace(/\{\{(char|user)\}\}/gi, '')));
}

// Turns any picture into a square-ish PNG (max 768 px) for use as an avatar.
export async function imageToPng(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('图片处理失败'))), 'image/png'),
  );
  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
}

// Saves a file from the server: the share sheet on iPhone, a download elsewhere.
export async function saveFromUrl(url: string, filename: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('导出失败');
  const blob = await res.blob();
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
