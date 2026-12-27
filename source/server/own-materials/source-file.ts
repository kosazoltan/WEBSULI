/** Előfizetés F8 — a feltöltött lap ellenőrzése. A kép újrakódolva, legfeljebb 2400 képpontos JPEG-ként tárolódik: hely- és egyéb rejtett adat nem marad benne. */
import { loadSharp } from "../design-assets";

const MAX_SIDE = 2400, MAX_PIXELS = 60_000_000;

/** null: nem elfogadott vagy sérült fájl. A bejelentett típust nem vesszük figyelembe, a tartalom dönt. */
export async function normalizeSourceFile(bytes: Buffer): Promise<{ mime: "image/jpeg" | "application/pdf"; bytes: Buffer } | null> {
  if (bytes.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", bytes };
  try {
    const image = (await loadSharp())(bytes, { failOn: "error", limitInputPixels: MAX_PIXELS });
    if (!["jpeg", "png", "webp"].includes((await image.metadata()).format ?? "")) return null;
    return { mime: "image/jpeg", bytes: await image.rotate().resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer() };
  } catch { return null; }
}
