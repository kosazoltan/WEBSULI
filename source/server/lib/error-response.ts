/**
 * SEC-08 (docs/specs/2026-12-02-sec-08-hibauzenet.md): ~56 handlers answer `{ message: err.message }` on 500. In production
 * the `res.json` filter (index.ts) replaces internal error texts (database, network, JS internals, paths / stack traces) with
 * a generic message; intentional Hungarian user messages pass unchanged.
 */
export const GENERIC_SERVER_ERROR = "Szerver hiba történt";

const INTERNAL_PATTERNS: readonly RegExp[] = [
  // database
  /Failed query:/i, /does not exist/i, /violates/i, /duplicate key/i, /syntax error at/i, /\bcolumn "/i, /\brelation "/i,
  /password authentication failed/i, /terminating connection/i, /\bneon(db)?\b/i, /\bpostgres/i, /\bdeadlock\b/i,
  /statement timeout|canceling statement/i,
  // review #774: ambiguous column reference, pg_hba (host / user / database names)
  /\bcolumn reference\b/i, /\bpg_hba\.conf\b/i,
  // network / system
  /\bE(CONNREFUSED|CONNRESET|TIMEDOUT|NOTFOUND|AI_AGAIN|HOSTUNREACH|NETUNREACH|PIPE|NOENT|ACCES|PERM)\b/, /\bgetaddrinfo\b/i,
  /\bconnect\s+\S+\s+\d{1,3}(\.\d{1,3}){3}/i, /\b\d{1,3}(\.\d{1,3}){3}:\d{2,5}\b/,
  // JS internals
  /Cannot (read|set) propert(y|ies) of/i, /Cannot destructure property/i, /Cannot convert undefined or null to object/i,
  /is not a function/i, /is not defined/i, /Unexpected token/i, /Maximum call stack/i,
  // paths / stack traces
  /\n\s+at\s/, /[A-Za-z]:\\/, /\/(opt|home|usr|var|tmp|app)\//, /node_modules/,
];

/** The message to send in a production 5xx body. */
export function sanitizeServerErrorMessage(message: string): string {
  return INTERNAL_PATTERNS.some((re) => re.test(message)) ? GENERIC_SERVER_ERROR : message;
}
