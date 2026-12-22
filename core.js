// Pure logic, no VS Code access. Offsets are into text with \n line endings.
const KINDS = {
  fix: ["Fix", "Fix the mistake here."],
  rewrite: ["Rewrite", "Rewrite this so it is clearer. Keep the meaning."],
  shorten: ["Shorten", "Make this shorter. Keep the key facts."],
  expand: ["Expand", "Add more detail here."],
  update: ["Update", "This is out of date. Update it, and ask me if you don't know the current facts."],
  remove: ["Remove", "Delete this."],
  add: ["Add after", ""],
  ask: ["Question", ""],
  comment: ["Comment", ""]
};
const NEEDS_NOTE = { add: "Say what to add", ask: "Write your question", comment: "Write your comment" };
const clean = s => String(s).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
function starts(text) { const a = [0]; for (let i = 0; i < text.length; i++) if (text[i] === "\n") a.push(i + 1); return a; }
function lineAt(st, off) { let lo = 0, hi = st.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (st[m] <= off) lo = m; else hi = m - 1; } return lo; }

// What each line is: heading level, code, quote.
function shape(lines) {
  let fence = null, front = lines[0] === "---" && lines.indexOf("---", 1) > 0;
  const out = [];
  lines.forEach((l, i) => {
    if (front) { out.push({ code: true, front: true }); if (i && l === "---") front = false; return; }
    const f = l.match(/^\s*(?:>\s?|[-*+]\s+|\d+[.)]\s+)*(`{3,}|~{3,})(.*)$/);
    if (fence) {
      out.push({ code: true });
      if (f && f[1][0] === fence.c && f[1].length >= fence.n && !f[2].trim()) fence = null;
      return;
    }
    if (f && !(f[1][0] === "`" && f[2].includes("`"))) { fence = { c: f[1][0], n: f[1].length, i }; out.push({ code: true }); return; }
    const h = l.match(/^ {0,3}(#{1,6})(?=\s|$)/); let title = h ? l.slice(h[0].length).trim() : "";
    if (title.endsWith("#")) { let k = title.length; while (k && title[k - 1] === "#") k--; if (k && /\s/.test(title[k - 1])) title = title.slice(0, k).trimEnd(); }
    out.push(h ? { h: h[1].length, title } : /^\s*>/.test(l) ? { quote: true } : {});
  });
  out.open = fence ? fence.i : -1;
  return out;
}
const slug = s => s.toLowerCase().trim().replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/(^|[^\p{L}\p{N}_])_+([^_]+)_+(?![\p{L}\p{N}_])/gu, "$1$2").replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
// A table's |---|---| line. (Kept simple on purpose: one pass, so long lines stay fast.)
const divider = l => /^[\s>|:-]+$/.test(l) && l.includes("-");
// The text with comments and code blanked out (same length, same lines), so the checks skip them.
function plain(text, lines, sh, comments) {
  const blank = m => m.replace(/[^\n]/g, "\0"), out = lines.slice();
  let list = false;
  for (let i = 0; i < lines.length; i++) {
    if (sh[i].code) { out[i] = blank(out[i]); continue; }
    if (/^\s*([-*+]|\d+[.)])\s/.test(lines[i])) list = true; else if (/^\S/.test(lines[i])) list = false;
    if (!list && /^( {4}|\t)/.test(lines[i]) && (!i || !lines[i - 1].trim() || out[i - 1].startsWith("\0"))) out[i] = blank(out[i]);
  }
  // comments, and code spans within one paragraph: whichever opens first wins
  return out.join("\n").replace(/<!--[^]*?-->|(?<!`)(`+)(?!`)(?:(?!\n[ \t\0]*\n)[^])*?(?<!`)\1(?!`)/g, m => comments && m[0] === "<" ? m : blank(m)).split("\n");
}

// Automatic checks. Each result: {a, b, kind, note}
function check(text) {
  const lines = text.split("\n"), st = starts(text), sh = shape(lines), out = [], masked = plain(text, lines, sh);
  const hit = (i, c, len, kind, note) => out.push({ a: st[i] + c, b: st[i] + c + len, kind, note });
  if (sh.open >= 0) hit(sh.open, 0, lines[sh.open].length, "fix", "This code block is never closed. Add the closing fence.");
  const heads = [], ids = new Set(["top"]), used = {};
  lines.forEach((l, i) => {
    const under = i + 1 < lines.length && !sh[i].code && !sh[i + 1].code && l.trim() && /^ {0,3}(=+|-+)\s*$/.test(lines[i + 1]);
    if (sh[i].h && masked[i][0] !== "\0" || under) {
      const own = (sh[i].h ? sh[i].title : l).match(/\{#([^\s}]+)[^}]*\}\s*$/); if (own) ids.add(own[1]);
      const s = slug(sh[i].h ? sh[i].title : l), n = used[s] || 0; used[s] = n + 1; ids.add(n ? s + "-" + n : s); if (sh[i].h) heads.push({ i, ...sh[i] });
    }
    for (const m of l.matchAll(/<[^>]*\b(?:id|name)=["']([^"']+)["']/g)) ids.add(m[1]);
  });
  let h1 = 0; const seen = {};
  heads.forEach((h, k) => {
    const len = lines[h.i].length, next = heads[k + 1], prev = heads[k - 1];
    if (h.h === 1 && ++h1 === 2) hit(h.i, 0, len, "fix", "The file has more than one top-level (#) heading. Check the heading levels.");
    if (prev && h.h > prev.h + 1) hit(h.i, 0, len, "fix", `Heading level jumps from ${prev.h} to ${h.h}. Use level ${prev.h + 1}.`);
    if (!h.title) hit(h.i, 0, len, "fix", "This heading has no text.");
    let path = "", lvl = h.h; for (let j = k - 1; j >= 0; j--) if (heads[j].h < lvl) { path = heads[j].title + "/" + path; lvl = heads[j].h; }
    const key = h.h + path + h.title.toLowerCase();
    if (h.title && seen[key]) hit(h.i, 0, len, "fix", "The same heading appears twice in this section. Rename or merge them.");
    seen[key] = 1;
    const end = next ? next.i : lines.length;
    if ((!next || next.h <= h.h) && h.title && !lines.slice(h.i + 1, end).some(x => x.trim())) hit(h.i, 0, len, "expand", "This section is empty. Fill it in or remove the heading.");
  });
  masked.forEach((l, i) => {
    if (sh[i].code) return;
    for (const m of l.matchAll(/\b(TODO|FIXME|TBD|TBC|XXX)\b|\blorem ipsum\b/g)) hit(i, m.index, m[0].length, "update", `"${m[0]}" is still here. Finish this part or remove it.`);
    for (const m of l.matchAll(/(!?)\[((?:[^\[\]]|\[[^\]]*\])*)\]\(([^)]*)\)/g)) {
      const to = m[3].trim();
      if (!to || to === "#") hit(i, m.index, m[0].length, "fix", "This link goes nowhere. Add the address.");
      else if (!m[1] && to[0] === "#") { let id = to.slice(1).split(/\s/)[0]; try { id = decodeURIComponent(id); } catch (e) {} if (!ids.has(id) && !ids.has(id.toLowerCase())) hit(i, m.index, m[0].length, "fix", `No heading in this file matches "${to}".`); }
      if (m[1] && !m[2].trim()) hit(i, m.index, m[0].length, "fix", "This image has no description. Add alt text.");
      else if (!m[1] && !m[2].trim()) hit(i, m.index, m[0].length, "fix", "This link has no text.");
    }
    for (const m of l.matchAll(/(?<![\p{L}\p{N}_'’-])(\p{L}{2,}) +\1(?![\p{L}\p{M}\p{N}_'’-])/giu)) if (!/^(that|had|bye|very|so|no)$/i.test(m[1]) && !/\s\p{Lu}/u.test(m[0]) && /^[\x00-\x7f]+$/.test(m[1])) hit(i, m.index, m[0].length, "fix", `"${m[1]}" is repeated.`);
  });
  // tables: rows whose cell count differs from the header
  const cells = l => l.trim().replace(/`[^`]*`/g, "").replace(/\\\|/g, "").replace(/^\||\|$/g, "").split("|").length;
  for (let i = 1; i < lines.length; i++) {
    if (sh[i].code || !/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i]) || !lines[i].includes("|") || !lines[i - 1].includes("|")) continue;
    const n = cells(lines[i - 1]);
    for (let j = i; j < lines.length && lines[j].includes("|") && !sh[j].code; j++) if (cells(lines[j]) !== n) hit(j, 0, lines[j].length, "fix", `This table row has ${cells(lines[j])} cells but the header has ${n}.`);
  }
  return out.sort((x, y) => x.a - y.a || x.b - y.b);
}

// Open questions and TBD items. Each result: {a, b, kind: "question" | "tbd"}
// Found by: a placeholder (TBD, TODO, ???...), a sentence ending in "?", or being listed under a heading like "Open questions".
const HOLD = /(?<![\p{L}\p{N}_-])(?:TODO|FIXME|XXX|T\.B\.D\.?|[Tt][Bb][DdCcAa]|TDB|tdb|[Tt]odo(?=:))(?![\p{L}\p{N}_-]|\.\w)|\b[Tt]o be (?:decided|determined|confirmed|defined|finali[sz]ed|announced|discussed|agreed)\b|(?<!\?)\?\?+/u;
const THING = "(?:questions?|items?|points?|issues?|decisions?|topics?)";
const OPEN = new RegExp(`^(?:\\d[\\d.)]*\\s*)?(?:.*\\b(?:open|outstanding|unresolved|unanswered|undecided|pending)\\s+${THING}\\b.*|questions|questions (?:for|to)\\b.*|decisions (?:needed|to make|pending)|unresolved|undecided|(?:tb[dca]s?|tdb|to[ -]?dos?)(?:\\s+(?:items?|list|points?))?|${THING} (?:tb[dca]|tdb|to be \\w+)|to be (?:decided|determined|confirmed|defined|discussed))$`, "i");
const SHUT = /^(?:\d[\d.)]*\s*)?(?:resolved|closed|answered|settled|decided|past|previous|former|no|how|why|when|what)\b/i, INLINE = new RegExp(`^[*_]*open\\s+${THING}[*_]*\\s?:[*_]*\\s*[^\\s*_]`, "i");
const LABEL = /^[\s>]*[*_]{0,3}\p{Lu}[^:.?!\n]{0,40}:/u, CLOSERS = ")\"'*_”’]";
const bare = s => { if (s.length > 200) return ""; const t = s.replace(/[*_`~]/g, "").replace(/\{#[^{}]*\}$/, "").trim(); return t.endsWith(":") ? t.slice(0, -1).trim() : t; };
const isOpen = s => { const t = bare(s); return t.length < 60 && OPEN.test(t) && !SHUT.test(t); };
const asking = s => { let k = s.length; while (k && /\s/.test(s[k - 1])) k--; while (k && CLOSERS.includes(s[k - 1])) k--; return !!k && "?？".includes(s[k - 1]) && /[\p{L}\p{N}]/u.test(s); };
const LIST = /^([\s>]*)(?:[-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, UNDERLINE = /^ {0,3}(=+|-+)\s*$/;
function openItems(text) {
  const rows = text.split("\n"), st = starts(text), sh = shape(rows), out = [];
  const links = s => s.replace(/\]\((?:[^()\n]|\([^()\n]*\))*\)/g, m => "]" + "\0".repeat(m.length - 1));
  const q = links(plain(text, rows, sh).join("\n")), h = links(plain(text, rows, sh, true).join("\n")); // questions: no comments or code; placeholders: comments count
  const blank = i => i >= rows.length || !rows[i].trim(), stop = i => blank(i) || sh[i].code || sh[i].h || LIST.test(rows[i]);
  // 1. cut the file into blocks: headings, list items, table rows, paragraphs
  const blocks = [];
  for (let i = 0; i < rows.length; i++) {
    if (blank(i) || sh[i].code && !sh[i].front) continue;
    const m = rows[i].match(LIST), from = i, add = (type, x) => { let a = st[from] + (m && type !== "table" ? m[0].length : rows[from].match(/^[\s>]*/)[0].length), b = st[i] + rows[i].length; while (b > a && /\s/.test(text[b - 1])) b--; while (a < b && /\s/.test(text[a])) a++; if (b > a) blocks.push({ type, a, b, ...x }); };
    if (sh[i].front) { if (rows[i] !== "---") add("front"); continue; }
    if (sh[i].h) { if (h[st[i]] !== "\0") add("head", { h: sh[i].h, title: sh[i].title }); continue; }
    if (rows[i].includes("|") && !blank(i + 1) && rows[i + 1].includes("|") && divider(rows[i + 1])) { // table: skip its header
      for (i += 2; !blank(i) && rows[i].includes("|") && !sh[i].code; i++) { const a = st[i] + rows[i].search(/\S/); blocks.push({ type: "table", a, b: st[i] + rows[i].trimEnd().length }); }
      i--; continue;
    }
    while (!stop(i + 1) && !(UNDERLINE.test(rows[i + 1]))) i++;
    if (!m && !blank(i + 1) && UNDERLINE.test(rows[i + 1])) { add("head", { h: rows[i + 1].includes("=") ? 1 : 2, title: text.slice(st[from], st[i] + rows[i].length) }); i++; continue; }
    if (!UNDERLINE.test(rows[from])) add(m ? "list" : "para", m ? { deep: m[1].replace(/>\s?/g, "").length > 1, done: /x/i.test(m[2] || "") } : {});
  }
  // 2. mark what sits under an "Open questions" heading, or a line that works as one
  let sec = null; const secs = [];
  for (const x of blocks) {
    const words = text.slice(x.a, x.b), as = x.type === "head" ? x.title : x.type === "para" && words.length < 200 && (/^[*_]{2}.*[*_]{2}:?$|:$/.test(words)) && !words.includes("\n") ? words : null;
    if (sec && (x.type === "head" ? x.h <= sec.h : sec.h === 7 && x.type === "para" && sec.in.length)) sec = null;
    if (as !== null && isOpen(as)) { if (!sec || x.type === "head") { sec = { h: x.type === "head" ? x.h : 7, in: [], ask: /question/i.test(as), top: x }; secs.push(sec); } x.title2 = true; continue; }
    if (sec && x.type !== "head" && x.type !== "front") sec.in.push(x);
  }
  for (const s of secs) {
    const listed = s.in.filter(x => x.type !== "para");
    for (const x of listed.length ? listed : s.in) if (!x.deep && !(x.type === "table" && /\|\s*(closed|done|resolved|answered|decided)\s*(\||$)/i.test(text.slice(x.a, x.b))) && !/^(none|nothing|n\/a|no open .*|-+)[\s.!]*$/i.test(bare(text.slice(x.a, x.b))) && /[\p{L}\p{N}?]/u.test(h.slice(x.a, x.b))) { x.open = s.ask ? "question" : "tbd"; s.top.used = true; }
  }
  // 3. pick the open ones, narrowed to the sentence where possible
  blocks.forEach((x, n) => {
    if (x.done || /^~~[^~]+~~[.\s]*$/.test(text.slice(x.a, x.b)) || x.title2 && x.used) return;
    const asks = (a, b) => x.type === "table" ? q.slice(a, b).split("|").some(asking) : asking(q.slice(a, b));
    if (x.open) return out.push({ a: x.a, b: x.b, kind: asks(x.a, x.b) ? "question" : x.open });
    if (x.type === "front") { if (HOLD.test(text.slice(x.a, x.b))) out.push({ a: x.a, b: x.b, kind: "tbd" }); return; }
    if (x.type === "head") { // a question as a heading is open only while nothing answers it
      const next = blocks[n + 1], empty = !next || next.type === "head" && next.h <= x.h;
      if (HOLD.test(h.slice(x.a, x.b))) out.push({ a: x.a, b: x.b, kind: "tbd" }); else if (empty && asks(x.a, x.b)) out.push({ a: x.a, b: x.b, kind: "question" });
      return;
    }
    if (INLINE.test(text.slice(x.a, x.a + 200))) return out.push({ a: x.a, b: x.b, kind: /^[*_]*open\s+question/i.test(text.slice(x.a, x.a + 40)) ? "question" : "tbd" });
    if (x.type === "table" && h.slice(x.a, x.b).split("|").some(c => c.trim() === "?")) return out.push({ a: x.a, b: x.b, kind: "tbd" });
    let cuts = [x.a]; if (x.type !== "table") for (const m of h.slice(x.a, x.b).matchAll(/(?<![.!?？।])[.!?？।]+[)"'\]*_”’]*\s+(?=[^\s\p{Ll}])/gu)) cuts.push(x.a + m.index + m[0].length);
    // "Owner: TBD" and "Date: TBD" on neighbouring lines are separate items, and so are lines with a hard break
    if (x.type !== "table") for (let p = text.indexOf("\n", x.a); p >= 0 && p < x.b; p = text.indexOf("\n", p + 1)) if (text.slice(p - 2, p) === "  " || text[p - 1] === "\\" || LABEL.test(text.slice(p + 1, p + 60))) { let k = p + 1; while (k < x.b && /[\s>]/.test(text[k])) k++; cuts.push(k); }
    cuts = [...new Set(cuts)].sort((m, n) => m - n); cuts.push(x.b);
    for (let k = 0; k + 1 < cuts.length; k++) {
      let a = cuts[k], b = cuts[k + 1]; while (b > a && /\s/.test(text[b - 1])) b--;
      const ask = asks(a, b); if (!ask && !HOLD.test(h.slice(a, b))) continue;
      if (!ask && k && b - a < 20 && !/\p{L}/u.test(text.slice(a, b).replace(HOLD, ""))) { a = cuts[k - 1]; while (out.length && out[out.length - 1].b > a) a = Math.min(a, out.pop().a); } // "TBD." alone says nothing: take the sentence before it too
      if (text.startsWith("<!--", a) && b - a > 4) { a += 4; while (a < b && /\s/.test(text[a])) a++; }
      if (b - a > 3 && text.slice(b - 3, b) === "-->") { b -= 3; while (b > a && /\s/.test(text[b - 1])) b--; }
      let e = b; while (e > a && /[\s>]/.test(text[e - 1])) e--; const nl = text.indexOf("\n", e); if (nl >= 0 && nl < b) b = nl; // the next line's quote mark
      while (b > a && /\s/.test(text[b - 1])) b--; while (a < b && /\s/.test(text[a])) a++;
      if (b <= a) continue;
      out.push({ a, b, kind: ask ? "question" : "tbd" });
    }
  });
  return out;
}

// Follow one edit: characters s..e of the old text became len new characters.
// covered = the whole tagged text was replaced; touched = the edit reached inside it.
function shift(t, s, e, len) {
  const d = len - (e - s);
  if (t.a === t.b ? e <= t.a && !(s === t.a) : e <= t.a) return { ...t, a: t.a + d, b: t.b + d };
  if (s >= t.b) return t;
  if (s <= t.a && e >= t.b) return { ...t, a: s, b: s + len, covered: true };
  return { ...t, a: s < t.a ? s + len : t.a, b: e > t.b ? s : t.b + d, touched: true };
}
// Find each tag's words again in text that changed while we weren't watching.
const BEFORE = 24;
const before = (text, a) => text.slice(Math.max(0, a - BEFORE), a);
function findAgain(text, t, lo = 0, hi = text.length) {
  const q = t.quote, hits = [];
  if (!q) return null;
  for (let p = text.indexOf(q, lo); p >= 0 && p + q.length <= hi; p = text.indexOf(q, p + 1)) hits.push(p);
  const near = l => l.length ? l.reduce((x, y) => Math.abs(y - t.a) < Math.abs(x - t.a) ? y : x) : null;
  const same = t.before ? near(hits.filter(p => before(text, p) === t.before)) : null;
  // a short quote with different words before it is probably another place, not this one
  return same !== null ? same : q.length >= 12 ? near(hits) : null;
}
// A note on a blank line has no words to look for, so it remembers the written lines around it.
function around(text, a) {
  const rows = text.split("\n"), i = lineAt(starts(text), a); let p = i - 1, n = i;
  while (p >= 0 && !rows[p].trim()) p--; while (n < rows.length && !rows[n].trim()) n++;
  return { prev: p >= 0 ? rows[p].trim() : "", next: n < rows.length ? rows[n].trim() : "", rows: rows.length, line: i };
}
// Its new place, or null when that can't be told or something has been written there (so the note is done).
function blankAgain(text, t, guess) {
  const st = starts(text), rows = text.split("\n").map(r => r.trim()), g = Math.min(guess === undefined ? t.line || 0 : guess, st.length - 1), here = around(text, st[g]);
  if (here.prev === t.prev && here.next === t.next) return st[g];
  if (!t.prev && !t.next) return here.prev || here.next ? null : st[g];
  const near = l => l.length ? l.reduce((x, y) => Math.abs(y - g) < Math.abs(x - g) ? y : x) : -1, all = w => w ? rows.flatMap((r, i) => r === w ? [i] : []) : [];
  const after = i => { let j = i + 1; while (j < rows.length && !rows[j]) j++; return j; }; // next written line
  const P = all(t.prev), N = all(t.next), spot = (p, n) => st[Math.min(p + 1 < n ? p + 1 : n, rows.length - 1)];
  const pair = near(P.filter(p => (t.next ? rows[after(p)] === t.next : after(p) >= rows.length)));
  if (pair >= 0) return spot(pair, after(pair));
  if (!t.prev && after(-1) < rows.length && rows[after(-1)] === t.next) return st[0];
  if (P.length && N.length && N.some(n => n > near(P))) return null; // both lines are there with new text between them
  if (N.length) { const n = near(N); let p = n - 1; while (p >= 0 && !rows[p]) p--; return spot(p, n); }
  if (P.length) { const p = near(P); return spot(p, after(p)); }
  return rows.length === t.rows && !rows[g] ? st[g] : null; // both reworded, but the layout is the same
}
// A ticked-off note stays that way; only undo (revive) brings it back.
function reanchor(text, tags, revive) {
  return tags.map(t => {
    if (t.gone && !revive) return t;
    if (!t.quote) { const a = blankAgain(text, t); return a === null ? { ...t, gone: true } : { ...t, a, b: a, ...around(text, a), gone: false }; }
    if (text.slice(t.a, t.b) === t.quote && (!t.before || before(text, t.a) === t.before)) return { ...t, gone: false };
    const p = findAgain(text, t);
    if (p !== null) return { ...t, a: p, b: p + t.quote.length, before: before(text, p), gone: false };
    return text.slice(t.a, t.b) === t.quote ? { ...t, before: before(text, t.a), gone: false } : { ...t, gone: true };
  });
}
const fenceFor = s => "`".repeat(Math.max(3, ...[...s.matchAll(/`+/g)].map(m => m[0].length + 1)));
function where(doc, t, st, sh) {
  const i = lineAt(st, t.a), j = lineAt(st, Math.max(t.a, t.b - 1));
  let head = ""; for (let k = i; k >= 0; k--) if (sh[k].h) { if (k !== i) head = sh[k].title; break; }
  return { i, j, label: i === j ? `Line ${i + 1}` : `Lines ${i + 1}-${j + 1}`, head };
}
// Only the lines Claude needs: each tag's own paragraph, the written line on either side, and a table's header.
// Returns runs of lines: [{from, to, rows}], line numbers from 0.
// Shorten without splitting an emoji in half.
const first = (s, n) => s.slice(0, n).replace(/[\uD800-\uDBFF]$/, ""), last = (s, n) => s.slice(-n).replace(/^[\uDC00-\uDFFF]/, "");
// Line numbers of all headings, every line of an underlined one. Skips comments, code, lists, quotes, tables and rules.
function headings(text, rows, sh) {
  const masked = plain(text, rows, sh), out = [], UNDER = /^ {0,3}(=+|-+)\s*$/;
  const hidden = i => sh[i].code || masked[i].includes("\0") && !masked[i].replace(/[\0\s]/g, "") && !/^ {0,3}`/.test(rows[i]);
  let para = -1; // first line of the paragraph we are in
  rows.forEach((l, i) => {
    if (sh[i].h || hidden(i) || !l.trim()) { if (sh[i].h && masked[i][0] !== "\0") out.push(i); para = -1; return; }
    if (para >= 0 && UNDER.test(l)) {
      const top = rows[para], table = divider(rows[para + 1]) && rows[para + 1].includes("|");
      if (!table && !/^\s*([-*+>]|\d+[.)])(\s|$)/.test(top)) for (let k = para; k <= i; k++) out.push(k);
      para = -1; return;
    }
    if (/^ {0,3}([-*_])\s*(\1\s*){2,}$/.test(l)) { para = -1; return; }
    if (para < 0) para = i;
  });
  return out;
}
const REACH = 12, ROOM = 400, SIDE = 200; // lines and characters either way, length of a neighbouring line
function parts(text, tags) {
  const rows = text.split("\n"), st = starts(text), sh = shape(rows), keep = new Map(), full = i => keep.set(i, rows[i]);
  const solid = i => i >= 0 && i < rows.length && !!(rows[i].trim() || sh[i].code);
  const side = (i, cut) => { if (i >= 0 && i < rows.length && !keep.has(i)) keep.set(i, rows[i].length > SIDE ? cut(rows[i]) : rows[i]); };
  const spans = tags.map(t => {
    let i = lineAt(st, t.a), j = lineAt(st, Math.max(t.a, t.b - 1)); const i0 = i, j0 = j;
    let room = ROOM; if (solid(i)) while (i0 - i < REACH && solid(i - 1) && (room -= rows[i - 1].length) >= 0) i--;
    room = ROOM; if (solid(j)) while (j - j0 < REACH && solid(j + 1) && (room -= rows[j + 1].length) >= 0) j++;
    for (let k = i; k <= j; k++) full(k);
    if (!sh[i0].code && rows[i0].includes("|")) { let k = i0; while (solid(k - 1) && !sh[k - 1].code && rows[k - 1].includes("|")) k--; if (divider(rows[k + 1] || "")) { full(k); full(k + 1); } }
    return [i, j];
  });
  for (const [i, j] of spans) {
    let p = i - 1, n = j + 1; while (p >= 0 && !rows[p].trim()) p--; while (n < rows.length && !rows[n].trim()) n++;
    side(p, l => "[...] " + last(l, SIDE)); side(n, l => first(l, SIDE) + " [...]");
  }
  const out = [];
  for (const i of [...keep.keys()].sort((x, y) => x - y)) {
    const run = out[out.length - 1];
    if (run && rows.slice(run.to + 1, i).every(l => !l.trim())) { for (let k = run.to + 1; k < i; k++) run.rows.push(rows[k]); run.rows.push(keep.get(i)); run.to = i; }
    else out.push({ from: i, to: i, rows: [keep.get(i)] });
  }
  return out;
}
// opt.file: "around" (the parts around each tag), "whole" or "none"
function prompt4(docs, opt) {
  const file = opt.file || "around";
  const list = docs.map(d => ({ d, tags: d.tags.filter(t => !t.gone).sort((x, y) => x.a - y.a) })).filter(x => x.tags.length);
  if (!list.length) return "";
  const all = list.flatMap(x => x.tags), many = list.length > 1, ask = all.some(t => t.kind === "ask"), edits = all.some(t => t.kind !== "ask");
  const name = d => d.name || "untitled.md", o = [];
  o.push(edits ? `Please make the changes below to ${many ? "these " + list.length + " Markdown files" : "`" + name(list[0].d) + "`"}.` : `Please answer my questions about ${many ? "these Markdown files" : "`" + name(list[0].d) + "`"}.`, "");
  if (opt.overall && opt.overall.trim()) o.push("Overall: " + opt.overall.trim(), "");
  o.push("Rules:");
  if (edits) o.push("- Change only what is listed. Leave all other wording, headings, links and formatting exactly as they are.");
  o.push("- Line numbers are from my copy. If they don't match, go by the quoted text.");
  if (ask) o.push("- For items marked Question, answer me and don't edit the file.");
  if (all.some(t => t.kind === "comment")) o.push("- For items marked Comment, use my comment to settle that point and update the text to match. If it doesn't settle it, ask me.");
  if (edits) o.push("- If a note is unclear, ask me before changing that part.");
  if (file === "around") o.push(`- To keep this short, only the parts around each note are included. If you need more, open the file if you can, or ask me for it.`);
  let n = 0;
  for (const { d, tags } of list) {
    const st = starts(d.text), sh = shape(d.text.split("\n"));
    o.push("", many ? `## ${name(d)}` : "## Notes");
    for (const t of tags) {
      const w = where(d, t, st, sh);
      o.push("", `${++n}. **${KINDS[t.kind][0]}** (${w.label}${w.head ? `, under "${w.head}"` : ""})`);
      if (t.quote.trim()) {
        const [max, end] = file === "around" ? [240, 90] : [700, 330]; // the parts below hold the full text
        const q = t.quote.length > max ? first(t.quote, end) + "\n[... middle left out here ...]\n" + last(t.quote, end) : t.quote, f = fenceFor(q);
        o.push("   Text:", "   " + f + "text", ...q.split("\n").map(x => "   " + x), "   " + f);
      } else o.push(d.text.split("\n")[w.i].trim() ? `   Place: right before "${d.text.split("\n")[w.i].trim().slice(0, 80)}"` : "   Text: (blank line)");
      o.push("   Note: " + (t.note.trim() || KINDS[t.kind][1]).split("\n").join("\n   "));
    }
  }
  if (file === "around") for (const { d, tags } of list) {
    const rows = d.text.split("\n"), sh = shape(rows), st = starts(d.text);
    o.push("", `## Parts of ${name(d)}`);
    for (const p of parts(d.text, tags)) { const s = p.rows.join("\n"), f = fenceFor(s); o.push("", p.from === p.to ? `Line ${p.from + 1}:` : `Lines ${p.from + 1}-${p.to + 1}:`, f + "markdown", s, f); }
    // heading and link-to-heading notes need the file's headings
    const heads = headings(d.text, rows, sh);
    if (tags.some(t => t.quote.includes("](#") || t.quote.trim() && heads.some(i => i >= lineAt(st, t.a) && i <= lineAt(st, t.b - 1)))) { const s = heads.map(i => rows[i]).join("\n"); if (s) { const f = fenceFor(s); o.push("", "All headings in this file:", f + "markdown", s, f); } }
  }
  if (file === "whole") for (const { d } of list) { const f = fenceFor(d.text); o.push("", `## Current text of ${name(d)}`, "", f + "markdown", d.text.replace(/\n$/, ""), f); }
  if (edits) o.push("", file === "around"
    ? `If you can edit ${many ? "these files" : "this file"} on my computer, edit ${many ? "them" : "it"} directly and finish with a short list of what you changed, by note number. Otherwise give me only the new text for each note, by note number, each in its own Markdown code block. Don't write out the whole file.`
    : file === "whole"
    ? `If you can edit ${many ? "these files" : "this file"} on my computer, edit ${many ? "them" : "it"} directly. Otherwise give me the complete updated ${many ? "files, each in its own" : "file in one"} Markdown code block. Finish with a short list of what you changed, by note number.`
    : `Edit the ${many ? "files" : "file"} directly, then give me a short list of what you changed, by note number.`);
  return o.join("\n") + "\n";
}
module.exports = { KINDS, NEEDS_NOTE, clean, starts, lineAt, shape, check, openItems, shift, before, findAgain, blankAgain, around, reanchor, parts, prompt4 };
