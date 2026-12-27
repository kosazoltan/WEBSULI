/** Előfizetés F8 a kliensen (docs/specs/2026-12-27-elofizetes-f8-sajat-tananyag.md): a család saját tananyagai. A keretről mindig a szerver dönt. */
import { useQuery } from "@tanstack/react-query";
import { FAMILY_KEY, freshCsrfToken, playerWrite, type WriteResult } from "@/hooks/usePlayer";
import { OWN_MATERIAL_MAX_BYTES, OWN_MATERIAL_MAX_FILES, type OwnMaterialsState } from "@shared/own-materials";

export const OWN_MATERIALS_KEY = FAMILY_KEY.replace(/\/family$/, "/own-materials");
export const ownMaterialsKey = (playerId: string | null) => [OWN_MATERIALS_KEY, playerId ?? "vendeg"] as const;

export const useOwnMaterials = (playerId: string | null) => useQuery<OwnMaterialsState>({
  queryKey: ownMaterialsKey(playerId), retry: 1,
  queryFn: async () => {
    const res = await fetch(OWN_MATERIALS_KEY, { credentials: "include", headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as OwnMaterialsState;
  },
});

const MESSAGES: Record<string, string> = {
  NO_CREDIT: "Most nincs felhasználható kérésed. A következő a csomagod következő hónapjában érkezik.",
  NO_FAMILY: "Előbb nyisd meg a családi fiókot!",
  NO_FILES: "Legalább egy lapot tölts fel!",
  TOO_MANY: `Egy kéréshez legfeljebb ${OWN_MATERIAL_MAX_FILES} lapot tölthetsz fel.`,
  TOO_LARGE: "Ez a fájl túl nagy, legfeljebb 4 MB lehet. Fotózd le külön a lapokat!",
  BAD_FILE: "Ezt a fájlt nem tudjuk megnyitni. JPG, PNG vagy WebP képet, vagy PDF-et tölts fel!",
  NOT_FOUND: "Ez a kérés már nem módosítható. Frissítsd az oldalt!",
};
const problem = ({ status, data }: WriteResult): string => MESSAGES[String(data?.code)]
  ?? (status === 0 ? "Nem sikerült elérni a szervert. Nézd meg, van-e internet, és próbáld újra!" : status === 401 ? "Lejárt a belépésed. Lépj be újra!"
    : status === 429 ? "Túl sok kérés. Próbáld újra egy kicsit később!" : "Valami elromlott. Próbáld újra egy kicsit később!");

/** A telefonos fotó kicsinyítve megy (gyorsabb, és a helyadat sem kerül bele). Ha a böngésző nem tudja, az eredeti fájl megy. */
async function shrink(file: File): Promise<Blob> {
  if (file.type === "application/pdf") return file;
  try {
    const image = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 2400 / Math.max(image.width, image.height)), canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale);
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    return await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob ?? file), "image/jpeg", 0.85));
  } catch { return file; }
}

async function sendFile(requestId: string, file: File): Promise<WriteResult> {
  const body = await shrink(file);
  if (body.size > OWN_MATERIAL_MAX_BYTES) return { status: 413, data: { code: "TOO_LARGE" } };
  try {
    const res = await fetch(`${OWN_MATERIALS_KEY}/${encodeURIComponent(requestId)}/files`, {
      method: "POST", credentials: "include", body, signal: AbortSignal.timeout(90_000), headers: { accept: "application/json", "content-type": body.type, "x-csrf-token": await freshCsrfToken() },
    });
    return { status: res.status, data: (await res.json().catch(() => null)) as Record<string, unknown> | null };
  } catch { return { status: 0, data: null }; }
}

export type OwnMaterialForm = { grade: number; subject: string; topic: string; note: string };
/** Piszkozat, lapok egyesével, beküldés. Hiba esetén semmi nem fogy; az újrapróbálás új piszkozattal kezdi. null: sikerült. */
export async function requestOwnMaterial(form: OwnMaterialForm, files: File[], onProgress: (done: number) => void): Promise<string | null> {
  const draft = await playerWrite(OWN_MATERIALS_KEY, form), id = draft.data?.id;
  if (draft.status !== 201 || typeof id !== "string") return problem(draft);
  for (const [i, file] of files.entries()) {
    onProgress(i);
    const sent = await sendFile(id, file);
    if (sent.status !== 201) return files.length > 1 ? `${i + 1}. lap: ${problem(sent)}` : problem(sent);
  }
  onProgress(files.length);
  const submitted = await playerWrite(`${OWN_MATERIALS_KEY}/${encodeURIComponent(id)}/submit`, {});
  return submitted.status === 200 ? null : problem(submitted);
}

export async function withdrawOwnMaterial(id: string): Promise<string | null> {
  const result = await playerWrite(`${OWN_MATERIALS_KEY}/${encodeURIComponent(id)}`, {}, {}, "DELETE");
  return result.status === 200 ? null : problem(result);
}
