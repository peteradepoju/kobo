// Receipt photos. The bytes go straight into this device's storage and are uploaded to the
// Kobo folder in your Drive by the next sync, so a receipt is readable offline and isn't
// stuck on one phone.

import { idb } from "./idb";
import { newId, type FileRec } from "./model";
import { all, put, remove } from "./store";
import { fileBlob } from "./sync";

export const MAX_FILE_BYTES = 8 * 1024 * 1024;

export class FileTooBig extends Error {
  constructor() { super("That file is over 8MB. Photograph the receipt rather than scanning it, or crop it first."); }
}

/**
 * Keeps a file and returns its record along with the bytes actually stored. Photos are shrunk
 * first, so a receipt costs little to keep, to sync — and to send to Gemini, which is why the
 * stored blob comes back rather than the caller reaching for the original again.
 */
export async function saveFile(file: File | Blob, name = "receipt.jpg"): Promise<{ rec: FileRec; blob: Blob }> {
  const smaller = file.type.startsWith("image/") ? await shrinkImage(file) : file;
  if (smaller.size > MAX_FILE_BYTES) throw new FileTooBig();
  const id = newId();
  await idb.setBlob(`file:${id}`, smaller);
  const rec: FileRec = {
    id,
    name: (file instanceof File ? file.name : name) || name,
    type: smaller.type || "application/octet-stream",
    size: smaller.size,
    driveId: null,
    at: new Date().toISOString(),
  };
  const { id: _id, ...rest } = rec;
  put("files", id, rest);
  return { rec, blob: smaller };
}

export async function deleteFile(id: string) {
  await idb.delBlob(`file:${id}`).catch(() => {});
  for (const t of all("transactions")) {
    if (t.files.includes(id)) put("transactions", t.id, { files: t.files.filter(f => f !== id) });
  }
  remove("files", id);
}

/** A URL for showing the receipt. Revoke it when the view goes away. */
export async function fileUrl(id: string): Promise<string | null> {
  const blob = await fileBlob(id);
  return blob ? URL.createObjectURL(blob) : null;
}

export const fileRec = (id: string) => all("files").find(f => f.id === id);

/**
 * A photo of a receipt only has to be readable, so it is scaled to fit 1600px and saved as
 * JPEG. A 4MB camera picture comes out around 200KB, which keeps your Drive folder small and
 * the sync quick. If anything about the conversion fails, the original is kept as it is.
 */
export async function shrinkImage(file: Blob, max = 1600, quality = 0.82): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 1_000_000) { bitmap.close?.(); return file; }
    const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) { bitmap.close?.(); return file; }
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    const out = await new Promise<Blob | null>(res => canvas.toBlob(res, "image/jpeg", quality));
    return out && out.size < file.size ? out : file;
  } catch {
    return file;
  }
}
