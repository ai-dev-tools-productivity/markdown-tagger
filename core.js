// Pure logic, no VS Code access. Offsets are into text with \n line endings.
const KINDS = {
  fix: ["Fix", "Fix the mistake here."],
  rewrite: ["Rewrite", "Rewrite this so it is clearer. Keep the meaning."],
  shorten: ["Shorten", "Make this shorter. Keep the key facts."],
  expand: ["Expand", "Add more detail here."],
  update: ["Update", "This is out of date. Update it, and ask me if you don't know the current facts."],
  remove: ["Remove", "Delete this."],
  add: ["Add after", ""],
  ask: ["Question", ""]
};
const NEEDS_NOTE = { add: "Say what to add", ask: "Write your question" };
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
    const h = l.match(/^ {0,3}(#{1,6})(?:\s+(.*?))?(?:\s+#+)?\s*$/);
    out.push(h ? { h: h[1].length, title: h[2] || "" } : /^\s*>/.test(l) ? { quote: true } : {});
  });
  out.open = fence ? fence.i : -1;
  return out;
}
const slug = s => s.toLowerCase().trim().replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/(^|[^\p{L}\p{N}_])_+([^_]+)_+(?![\p{L}\p{N}_])/gu, "$1$2").replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
// The text with comments and code blanked out (same length, same lines), so the checks skip them.
function plain(text, lines, sh) {
  const blank = m => m.replace(/[^\n]/g, "\0"), out = lines.slice();
  let list = false;
  for (let i = 0; i < lines.length; i++) {
    if (sh[i].code) { out[i] = blank(out[i]); continue; }
    if (/^\s*([-*+]|\d+[.)])\s/.test(lines[i])) list = true; else if (/^\S/.test(lines[i])) list = false;
    if (!list && /^( {4}|\t)/.test(lines[i]) && (!i || !lines[i - 1].trim() || out[i - 1].startsWith("\0"))) out[i] = blank(out[i]);
  }
  // comments, and code spans within one paragraph: whichever opens first wins
  return out.join("\n").replace(/<!--[^]*?-->|(?<!`)(`+)(?!`)(?:(?!\n[ \t\0]*\n)[^])*?(?<!`)\1(?!`)/g, blank).split("\n");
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
      const top = rows[para], table = /^[\s|:-]*-[\s|:-]*$/.test(rows[para + 1]) && rows[para + 1].includes("|");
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
    if (!sh[i0].code && rows[i0].includes("|")) { let k = i0; while (solid(k - 1) && !sh[k - 1].code && rows[k - 1].includes("|")) k--; if (/^[\s>|:-]*-[\s|:-]*$/.test(rows[k + 1] || "")) { full(k); full(k + 1); } }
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
module.exports = { KINDS, NEEDS_NOTE, clean, starts, lineAt, shape, check, shift, before, findAgain, blankAgain, around, reanchor, parts, prompt4 };
