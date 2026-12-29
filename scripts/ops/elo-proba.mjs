// docs/specs/2026-12-20-deploy-eles-revizio.md — public, read-only WebSuli checks.
import { randomUUID } from 'node:crypto';

const PUBLIC = 'https://websuli.vip';
const PDF = '/pdfjs/pdf.worker.min.mjs';
const HEALTH = '/api/health';
const RT = '/api/rt/status';
const LESSONS = '/api/lessons';
const validSha = (s) => typeof s === 'string' && /^[a-f0-9]{40}$/i.test(s) && !/^0+$/.test(s);
class ProbeError extends Error {
  constructor(code, line) {
    super(line);
    this.code = code;
  }
}
const verdict = (code, line) => ({ code, line });
const uncertain = (line) => verdict(3, line);
const infra = (line) => verdict(2, line);

export function healthOk(status, json, sha) {
  return status === 200 && json?.status === 'ok' && validSha(sha) && validSha(json.revision)
    && json.revision.toLowerCase() === sha.toLowerCase();
}

// No request inherits credentials or follows redirects. Even a dry health read must reach a fresh URL.
async function get(path, fetchImpl, range = false) {
  const url = new URL(path, PUBLIC);
  if (url.origin !== PUBLIC || url.username || url.password) throw new ProbeError(3, 'Tiltott próbacím');
  url.searchParams.set('_ws_probe', randomUUID());
  const headers = { 'Cache-Control': 'no-cache, no-store, max-age=0', Pragma: 'no-cache' };
  if (range) headers.Range = 'bytes=0-1023';
  const response = await fetchImpl(url.href, {
    method: 'GET', cache: 'no-store', credentials: 'omit', redirect: 'manual', headers,
    signal: AbortSignal.timeout(12_000),
  });
  if (response.redirected || (response.status >= 300 && response.status < 400)) {
    await response.body?.cancel();
    throw new ProbeError(3, 'Átirányítás a nyilvános próbában');
  }
  return response;
}

async function textBody(response, name, limit = 2_000_000) {
  if (response.status !== 200) {
    await response.body?.cancel();
    throw new ProbeError(1, name + ' HTTP ' + response.status);
  }
  const bytes = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > limit) throw new ProbeError(3, name + ' méretkorlát');
    bytes.push(chunk);
  }
  return Buffer.concat(bytes).toString('utf8');
}

async function jsonBody(response, name, limit, probes) {
  const text = await textBody(response, name, limit);
  if (probes) checkText(probes, name, text);
  try { return JSON.parse(text); } catch { throw new ProbeError(1, name + ' érvénytelen JSON'); }
}

async function healthSnapshot(fetchImpl, probes) {
  const response = await get(HEALTH, fetchImpl);
  const data = await jsonBody(response, HEALTH, 8192, probes);
  if (!healthOk(response.status, data, data?.revision)) throw new ProbeError(1, 'HTTP 200, hibás állapot vagy revízió');
  return data.revision.toLowerCase();
}

export async function readHealth({ sha, origin = PUBLIC, fetchImpl = fetch }) {
  if (origin !== PUBLIC) return { ok: false, detail: 'Ismeretlen éles cím', revision: null };
  try {
    const revision = await healthSnapshot(fetchImpl);
    return { ok: validSha(sha) && revision === sha.toLowerCase(), revision, detail: 'HTTP 200, revision ' + revision };
  } catch (e) {
    return { ok: false, revision: null, detail: e instanceof ProbeError ? e.message : 'Az éles állapot nem olvasható' };
  }
}

// Treat PR files as untrusted data. Only known public resources can be requested.
function parseProbes(probeText) {
  if (typeof probeText !== 'string' || probeText.length > 32_768) throw new ProbeError(3, 'Hibás próbafájl');
  const probes = new Map();
  for (const raw of probeText.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [url, expected, extra] = line.split('|');
    const path = url.startsWith(PUBLIC + '/') ? url.slice(PUBLIC.length) : url;
    if (extra !== undefined || !expected?.trim() || ![HEALTH, RT, LESSONS, PDF].includes(path)) {
      throw new ProbeError(3, 'Ismeretlen vagy nem támogatott PR-próba');
    }
    const checks = probes.get(path) ?? [];
    if (!checks.includes(expected)) checks.push(expected);
    probes.set(path, checks);
  }
  return probes;
}

function checkText(probes, path, text) {
  for (const expected of probes.get(path) ?? []) {
    if (!text.includes(expected)) throw new ProbeError(1, 'Eltérő PR-próba ' + path);
  }
}

async function checkMedia(lessons, fetchImpl) {
  // A fresh lesson may still be waiting for its first clip. Never enqueue work.
  for (const lesson of lessons.slice(0, 5)) {
    if (typeof lesson?.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(lesson.id)) throw new ProbeError(1, 'Hibás leckeazonosító');
    const data = await jsonBody(await get(LESSONS + '/' + lesson.id + '/clips', fetchImpl), 'Fejezetek', 8_000_000);
    if (!Array.isArray(data?.clips) || typeof data.pending !== 'boolean') throw new ProbeError(1, 'Hibás fejezetlista');
    for (const entry of data.clips) {
      const clip = entry?.clip;
      const scenes = clip?.v === 3 || clip?.v === 5 ? clip.steps : clip?.v === 2 ? clip.scenes : null;
      if (!Array.isArray(scenes) || !scenes.length) throw new ProbeError(1, 'Hibás kisfilm');
      const scene = scenes.find((s) => s?.video || s?.audio);
      if (!scene) continue;
      const id = scene.video || scene.audio;
      if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) throw new ProbeError(1, 'Hibás médiaazonosító');
      const media = await get('/api/lesson-clips/media/' + id, fetchImpl, true);
      try {
        const mime = media.headers.get('content-type')?.toLowerCase() ?? '';
        if (![200, 206].includes(media.status) || !mime.startsWith(scene.video ? 'video/' : 'audio/')) {
          throw new ProbeError(1, 'Hibás médiaválasz');
        }
        // A server can ignore Range. Only read the first chunk, even in that case.
        for await (const chunk of media.body ?? []) if (chunk.length > 0) return data.clips.length;
        throw new ProbeError(1, 'Üres média');
      } finally {
        if (!media.bodyUsed) await media.body?.cancel();
      }
    }
  }
  throw new ProbeError(3, 'Nincs ellenőrizhető hang vagy videó a vizsgált leckékben');
}

export async function runEloProba({ sha, probeText = '', origin = PUBLIC, fetchImpl = fetch }) {
  if (!validSha(sha) || origin !== PUBLIC) return infra('Hibás éles verzió vagy cím');
  try {
    const probes = parseProbes(probeText);
    const before = await healthSnapshot(fetchImpl, probes);
    if (before !== sha.toLowerCase()) return uncertain('Másik éles verzió');
    const readJSON = async (path) => jsonBody(await get(path, fetchImpl), path, 2_000_000, probes);
    const rt = await readJSON(RT);
    if (!['on', 'admin', 'off'].includes(rt?.mode) || typeof rt.enabled !== 'boolean'
      || rt.enabled !== (rt.mode !== 'off') || !Number.isSafeInteger(rt.activeMatches) || rt.activeMatches < 0) throw new ProbeError(1, 'Hibás meccsállapot');
    const list = await readJSON(LESSONS);
    if (!Array.isArray(list?.lessons) || !list.lessons.length) throw new ProbeError(1, 'Hiányzó publikált lecke');
    const chapters = await checkMedia(list.lessons, fetchImpl);
    const worker = await textBody(await get(PDF, fetchImpl), 'PDF-munkás', 4_000_000);
    if (!worker.includes('@licstart')) throw new ProbeError(1, 'Hibás PDF-munkás');
    checkText(probes, PDF, worker);
    const final = await healthSnapshot(fetchImpl, probes);
    if (final !== before) return uncertain('A záró állapot nem igazolja a vizsgált változatot');
    return verdict(0, 'WebSuli nyilvános próba OK ' + sha + ' – leckék ' + list.lessons.length
      + ', vizsgált lecke kisfilmjei ' + chapters + ', média és PDF rendben');
  } catch (e) {
    if (e instanceof ProbeError) return verdict(e.code, e.message);
    return infra('A nyilvános próba megszakadt');
  }
}
