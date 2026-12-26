import { ERROR_CODES } from "./protocol";

// Even a short alphanumeric string may be a name, room identifier or IP address.
const known = new Set<string>([
  ...ERROR_CODES, "SLOW_CLIENT", "NO_ROOM_TIMEOUT", "INTERNAL", "ACK_TIMEOUT", "STALE_STATE",
  "transport_close", "transport_error", "ping_timeout", "io_server_disconnect", "parse_error",
  "xhr_poll_error", "websocket_error", "timeout", "forced_close", "forced_server_close",
  "MATCH_ABORTED_OPPONENT_LEFT", "MATCH_ABORTED_SERVER_RESTART", "MATCH_ABORTED_NO_QUESTIONS",
  "MATCH_ABORTED_UNKNOWN", "ROOM_timer", "ROOM_close-effects", "ROOM_reduce", "ROOM_effects",
]);

export function sanitizeMpCode(value: unknown): string {
  if (typeof value !== "string" || value.length > 40) return "OTHER";
  const code = value.trim().replace(/\s+/g, "_");
  return known.has(code) ? code : "OTHER";
}
