// Minimal, dependency-free YAML reader for GitHub Actions workflow files (GH-COST-GUARD R6, docs/specs/2026-12-02-gh-cost-guard-ci.md).
// Supported subset: block mappings, block sequences (also at the parent key's indent), `- key: value` items, flow sequences /
// mappings (`[a, b]`, `{ a: b }`), quoted and plain scalars, block scalars (`|`, `>`, with chomping indicators) and comments.
// Anchors, aliases, tags and multi-document streams are not supported — workflow files in this repo do not use them; an
// unsupported construct throws, so the audit fails closed instead of reading a wrong structure.

const indentOf = (line) => /^ */.exec(line)[0].length;
const isBlankOrComment = (line) => /^\s*(#.*)?$/.test(line);

/** Strips a trailing ` # comment` outside quotes. */
export function stripComment(text) {
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) {
        if (quote === "'" && text[i + 1] === "'") { i += 1; continue; }
        quote = null;
      } else if (ch === '\\' && quote === '"') i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") { if (i === 0 || /[\s[{,:]/.test(text[i - 1])) quote = ch; continue; }
    if (ch === '#' && (i === 0 || /\s/.test(text[i - 1]))) return text.slice(0, i).trimEnd();
  }
  return text.trimEnd();
}

function plainScalar(raw) {
  const s = raw.trim();
  if (s === '' || s === '~' || s === 'null') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) return s.slice(1, -1).replace(/''/g, "'");
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) return JSON.parse(s);
  if (/^[&*!]/.test(s)) throw new Error(`workflow-yaml: unsupported construct (anchor/alias/tag): ${s}`);
  return s;
}

/** Splits a flow collection body on top-level commas (quotes, nested brackets and `${{ }}` respected). */
function splitFlow(body) {
  const out = [];
  let depth = 0; let quote = null; let cur = '';
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (quote) { cur += ch; if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === '[' || ch === '{') depth += 1;
    if (ch === ']' || ch === '}') depth -= 1;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim() !== '') out.push(cur);
  return out.map((s) => s.trim());
}

/** Index of the `key: ` separator outside quotes / brackets, or -1. */
function keySep(text) {
  let quote = null; let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) { if (ch === quote) quote = null; continue; }
    if ((ch === '"' || ch === "'") && i === 0) { quote = ch; continue; }
    if (ch === '[' || ch === '{') depth += 1;
    if (ch === ']' || ch === '}') depth -= 1;
    if (ch === ':' && depth === 0 && (i === text.length - 1 || text[i + 1] === ' ')) return i;
  }
  return -1;
}

export function parseFlowOrScalar(raw) {
  const s = raw.trim();
  if (s.startsWith('[')) {
    if (!s.endsWith(']')) throw new Error(`workflow-yaml: unterminated flow sequence: ${s}`);
    return splitFlow(s.slice(1, -1)).map(parseFlowOrScalar);
  }
  if (s.startsWith('{')) {
    if (!s.endsWith('}')) throw new Error(`workflow-yaml: unterminated flow mapping: ${s}`);
    const obj = {};
    for (const part of splitFlow(s.slice(1, -1))) {
      const at = keySep(part);
      if (at < 0) throw new Error(`workflow-yaml: flow mapping entry without key: ${part}`);
      obj[plainScalar(part.slice(0, at))] = parseFlowOrScalar(part.slice(at + 1));
    }
    return obj;
  }
  return plainScalar(s);
}

/**
 * Parses a workflow file into plain objects. Throws on unsupported / malformed structure.
 * @param {string} text
 */
export function parseWorkflowYaml(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let i = 0;

  const skip = () => { while (i < lines.length && isBlankOrComment(lines[i])) i += 1; };

  function blockScalar(parentIndent, header) {
    const out = [];
    while (i < lines.length && (lines[i].trim() === '' || indentOf(lines[i]) > parentIndent)) { out.push(lines[i]); i += 1; }
    while (out.length && out[out.length - 1].trim() === '') out.pop();
    const ind = Math.min(...out.filter((l) => l.trim() !== '').map(indentOf));
    const body = out.map((l) => l.slice(Number.isFinite(ind) ? ind : 0));
    const text = header.startsWith('>') ? body.join(' ').replace(/\s+/g, ' ').trim() : body.join('\n');
    return header.includes('-') ? text : `${text}\n`;
  }

  function value(rest, ownIndent) {
    const r = stripComment(rest).trim();
    if (/^[|>][+-]?\d*$/.test(r)) { i += 1; return blockScalar(ownIndent, r); }
    if (r !== '') {
      i += 1;
      // Folded plain / flow continuation lines (indented deeper, not a new key or item).
      let acc = r;
      while (i < lines.length && !isBlankOrComment(lines[i]) && indentOf(lines[i]) > ownIndent
        && (/^[[{]/.test(r) && !/[\]}]$/.test(acc))) { acc += ` ${stripComment(lines[i]).trim()}`; i += 1; }
      return parseFlowOrScalar(acc);
    }
    i += 1; skip();
    if (i >= lines.length) return null;
    const ni = indentOf(lines[i]);
    if (ni > ownIndent) return block(ni);
    if (ni === ownIndent && /^ *-( |$)/.test(lines[i])) return block(ni);
    return null;
  }

  function block(indent) {
    skip();
    if (i >= lines.length) return null;
    if (/^ *-( |$)/.test(lines[i]) && indentOf(lines[i]) === indent) {
      const arr = [];
      while (i < lines.length) {
        skip();
        if (i >= lines.length || indentOf(lines[i]) !== indent || !/^ *-( |$)/.test(lines[i])) break;
        const rest = lines[i].slice(indent + 1).replace(/^ /, '');
        const stripped = stripComment(rest).trim();
        if (stripped === '') { i += 1; skip(); arr.push(i < lines.length && indentOf(lines[i]) > indent ? block(indentOf(lines[i])) : null); continue; }
        if (keySep(stripped) > 0 && !/^[[{'"]/.test(stripped)) {
          // `- key: value` → a mapping whose keys sit at indent + 2.
          lines[i] = `${' '.repeat(indent + 2)}${rest}`;
          arr.push(block(indent + 2));
          continue;
        }
        arr.push(value(rest, indent));
      }
      return arr;
    }
    const obj = {};
    while (i < lines.length) {
      skip();
      if (i >= lines.length) break;
      const ind = indentOf(lines[i]);
      if (ind < indent) break;
      if (ind > indent) throw new Error(`workflow-yaml: unexpected indentation at line ${i + 1}: ${lines[i].trim()}`);
      if (/^ *-( |$)/.test(lines[i])) break;
      const t = lines[i].slice(indent);
      const at = keySep(stripComment(t));
      if (at < 0) throw new Error(`workflow-yaml: expected "key:" at line ${i + 1}: ${t}`);
      const key = plainScalar(t.slice(0, at));
      obj[key === true ? 'true' : key] = value(t.slice(at + 1), indent);
    }
    return obj;
  }

  const root = block(0);
  skip();
  if (i < lines.length) throw new Error(`workflow-yaml: trailing content at line ${i + 1}: ${lines[i].trim()}`);
  return root ?? {};
}

/** The leading comment block (before the first non-comment line), without `#` markers. */
export function headerComment(text) {
  const out = [];
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*#/.test(line)) { out.push(line.replace(/^\s*#\s?/, '')); continue; }
    if (line.trim() === '') continue;
    break;
  }
  return out.join('\n');
}
