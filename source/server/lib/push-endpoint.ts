/**
 * SECURITY: Validation for Web Push subscription endpoints.
 *
 * /api/push/subscribe is a public endpoint and the stored `endpoint` URL is later
 * requested by the server (web-push POSTs to it on every notification). Without
 * validation anyone could register an arbitrary URL — including internal addresses —
 * and turn the notification job into an SSRF / request-amplification primitive.
 *
 * Only HTTPS endpoints on the browser vendors' real push services are accepted.
 */

import { ECDH } from "node:crypto";
import { isE2eMode } from "./e2e-mode";

/** Hostname suffixes operated by the browser push services. */
const ALLOWED_PUSH_HOST_SUFFIXES = [
  "push.services.mozilla.com", // Firefox
  "fcm.googleapis.com", // Chrome / Chromium (FCM)
  "android.googleapis.com", // legacy GCM endpoint
  "notify.windows.com", // Edge / Windows (WNS)
  "push.apple.com", // Safari / Apple
];

/** Max characters accepted for a subscription endpoint URL. */
export const MAX_PUSH_ENDPOINT_LENGTH = 1000;

/**
 * P-054 J8b: extra exact push hosts for the browser e2e only (the headless test Chromium subscribes at `jmt17.google.com`).
 * Read ONLY in e2e mode (WEBSULI_E2E=1, loopback DB); a production process ignores PUSH_E2E_EXTRA_HOSTS.
 */
function e2eExtraPushHosts(): string[] {
  if (!isE2eMode()) return [];
  return (process.env.PUSH_E2E_EXTRA_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
}

function isAllowedHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return ALLOWED_PUSH_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`),
  ) || e2eExtraPushHosts().includes(host);
}

/**
 * Returns the normalised endpoint when it is a valid, allowlisted push service URL,
 * or null when it must be rejected.
 */
export function validatePushEndpoint(endpoint: unknown): string | null {
  if (typeof endpoint !== "string") return null;
  const trimmed = endpoint.trim();
  if (!trimmed || trimmed.length > MAX_PUSH_ENDPOINT_LENGTH) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (url.protocol !== "https:") return null;
  if (!isAllowedHost(url.hostname)) return null;

  return url.toString();
}

/** RFC 8291: the auth secret is 16 bytes; p256dh is an uncompressed P-256 public key (65 bytes, 0x04 prefix). */
const AUTH_SECRET_BYTES = 16;
const P256_UNCOMPRESSED_BYTES = 65;

/**
 * Web Push requires the `p256dh` and `auth` keys; both are base64url strings.
 * Rejects anything else so malformed rows can never reach web-push. P-054 J8 review #791: the decoded lengths and the
 * curve point are checked too — a non-empty but unusable pair (e.g. `{ p256dh: "AA", auth: "AA" }`) would otherwise pass,
 * fail at encryption time on every notification and never be cleaned up.
 */
export function validatePushKeys(keys: unknown): { p256dh: string; auth: string } | null {
  if (!keys || typeof keys !== "object") return null;
  const { p256dh, auth } = keys as Record<string, unknown>;
  const isBase64Url = (v: unknown, max: number): v is string =>
    typeof v === "string" && v.length > 0 && v.length <= max && /^[A-Za-z0-9_-]+=*$/.test(v);

  if (!isBase64Url(p256dh, 200) || !isBase64Url(auth, 100)) return null;
  if (Buffer.from(auth, "base64url").length !== AUTH_SECRET_BYTES) return null;
  const point = Buffer.from(p256dh, "base64url");
  if (point.length !== P256_UNCOMPRESSED_BYTES || point[0] !== 0x04) return null;
  try {
    ECDH.convertKey(point, "prime256v1"); // throws when the bytes are not a point on the curve
  } catch {
    return null;
  }
  return { p256dh, auth };
}
