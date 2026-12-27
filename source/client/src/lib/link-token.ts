/** A levélben kapott link tokenje a címsor `#t=` részéből; a címsorból azonnal eltűnik. */
export function takeLinkToken(): string | null {
  const token = /^#t=([\w.-]{1,1000})$/.exec(window.location.hash)?.[1] ?? null;
  if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname);
  return token;
}
