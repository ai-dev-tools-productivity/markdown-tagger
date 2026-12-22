// Markdown Tagger: tag text in .md files and copy the notes as one prompt for Claude.
// Nothing is sent anywhere; the only output is the clipboard. The .md files are never edited.
const vscode = require("vscode"), os = require("os");
const C = require("./core");
const SCHEMES = ["file", "untitled", "vscode-remote", "vscode-vfs"];
const PREVIEW = "md-tagger-preview";
const isMd = d => !!d && SCHEMES.includes(d.uri.scheme) && (["markdown", "mdx"].includes(d.languageId) || /\.(md|markdown|mdx)$/i.test(d.uri.path));

const OLD = "puzzle-games-studio.markdown-tagger";
let finish = async () => {};
function activate(ctx) {
  // This extension had another publisher before 1.2.0. VS Code sees that as a separate extension, and the two can't run together.
  if (vscode.extensions.getExtension(OLD)) {
    vscode.window.showWarningMessage("An older Markdown Tagger is still installed. Remove it to use this one.", "Remove and Reload").then(async a => {
      if (!a) return; await vscode.commands.executeCommand("workbench.extensions.uninstallExtension", OLD); vscode.commands.executeCommand("workbench.action.reloadWindow");
    });
    return;
  }
  const store = ctx.globalState, texts = new Map(), spots = new Map(), opens = new Map(), why = new Map(), temp = new Map();
  const changed = new vscode.EventEmitter(), previewChanged = new vscode.EventEmitter();
  const diags = vscode.languages.createDiagnosticCollection("mdTagger");
  const cfg = k => vscode.workspace.getConfiguration("mdTagger").get(k);
  const color = id => new vscode.ThemeColor(id);
  const deco = vscode.window.createTextEditorDecorationType({
    backgroundColor: color("mdTagger.highlight"), borderColor: color("mdTagger.border"), borderStyle: "solid", borderWidth: "0 0 2px 0",
    overviewRulerColor: color("mdTagger.border"), overviewRulerLane: vscode.OverviewRulerLane.Center, rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed
  });
  const openDeco = vscode.window.createTextEditorDecorationType({ textDecoration: "underline dotted", overviewRulerColor: color("editorInfo.foreground"), overviewRulerLane: vscode.OverviewRulerLane.Left });
  const status = vscode.window.createStatusBarItem("mdTagger.status", vscode.StatusBarAlignment.Right, 90);
  status.name = "Markdown Tagger"; status.command = "mdTagger.copy";
  let lastUri = null;

  // ---- saved tags: one entry per file. Unsaved (untitled) files are kept in memory only.
  const K = "file:";
  // VS Code echoes saved state back late, so a read right after a write can be old: the live copy is kept here.
  const cache = new Map(), dirty = new Set(), sent = new Map(); let timer = null, recheck = null, savedAt = 0;
  function get(u) {
    if (u.startsWith("untitled:")) return temp.get(u) || { tags: [], skip: [] };
    if (!cache.has(u)) cache.set(u, store.get(K + u) || { tags: [], skip: [] });
    return cache.get(u);
  }
  async function flush() {
    clearTimeout(timer); timer = null; const list = [...new Set([...dirty, ...[...sent.keys()].filter(stale)])]; dirty.clear(); savedAt = Date.now();
    for (const u of list) { if (!sent.has(u)) sent.set(u, new Set([was(u)])); sent.get(u).add(JSON.stringify(kept(u))); } clearTimeout(recheck); if (sent.size) recheck = setTimeout(settle, 1000);
    await Promise.all(list.map(u => store.update(K + u, kept(u))));
  }
  // A late echo can also put an older version back, so look again a moment later and save once more if it did.
  // Only once, and only over something this window wrote or replaced itself: another window's newer tags are left alone.
  const kept = u => { const s = cache.get(u); return s && (s.tags.length || s.skip.length) ? s : undefined; };
  const was = u => JSON.stringify(store.get(K + u)), stale = u => cache.has(u) && was(u) !== JSON.stringify(kept(u)) && sent.get(u).has(was(u));
  function settle() { recheck = null; for (const u of sent.keys()) if (!dirty.has(u) && stale(u)) store.update(K + u, kept(u)); sent.clear(); }
  finish = flush;
  function put(u, s) {
    const empty = !s.tags.length && !s.skip.length;
    if (u.startsWith("untitled:")) { if (empty) temp.delete(u); else temp.set(u, s); return; }
    cache.set(u, s); dirty.add(u); if (!timer) timer = setTimeout(flush, 250);
  }
  const keyOf = d => d.uri.toString();
  const textOf = d => C.clean(d.getText());
  const openDoc = u => vscode.workspace.textDocuments.find(d => keyOf(d) === u);
  const newId = () => Math.random().toString(36).slice(2, 10);
  const saved = () => [...new Set([...store.keys().filter(k => k.startsWith(K)).map(k => k.slice(K.length)), ...cache.keys(), ...temp.keys()])];
  // files of this window: open ones and those inside its folders
  const mine = () => saved().filter(u => get(u).tags.length && (openDoc(u) || vscode.workspace.getWorkspaceFolder(vscode.Uri.parse(u))));
  function range(text, t) {
    const st = C.starts(text), p = o => { const l = C.lineAt(st, o); return new vscode.Position(l, o - st[l]); };
    return new vscode.Range(p(Math.min(t.a, text.length)), p(Math.min(t.b, text.length)));
  }
  function offset(st, text, pos) { return Math.min(text.length, (pos.line < st.length ? st[pos.line] : text.length) + pos.character); }
  function nameOf(uri) {
    if (uri.scheme === "untitled") return uri.path.split("/").pop();
    if (vscode.workspace.getWorkspaceFolder(uri)) return vscode.workspace.asRelativePath(uri).replace(/\\/g, "/");
    const p = uri.fsPath, home = os.homedir(); // keep the user name out of the prompt
    return (p.toLowerCase().startsWith(home.toLowerCase()) ? "~" + p.slice(home.length) : p).replace(/\\/g, "/");
  }

  // ---- keeping up with edits
  function load(d) {
    if (!isMd(d)) return;
    const u = keyOf(d), text = textOf(d);
    if (!get(u).tags.length) { // an untitled file that was just saved under a name brings its tags along
      const from = [...temp.keys()].find(k => d.uri.scheme !== "untitled" && texts.get(k) === text && text);
      if (from) { put(u, get(from)); temp.delete(from); }
    }
    texts.set(u, text);
    const s = get(u); if (s.tags.length) put(u, { ...s, tags: C.reanchor(text, s.tags) });
    spot(d);
  }
  const timers = new Map();
  const first = new Map(); // edits that arrived while the file still counted as saved
  function edited(e) {
    const d = e.document; if (!isMd(d)) return;
    const u = keyOf(d);
    if (!e.contentChanges.length) { // VS Code reports the first keystroke in a saved file before calling the file edited
      const f = first.get(u); first.delete(u);
      if (f && d.isDirty && f.text === texts.get(u)) { put(u, { ...get(u), tags: follow(f.tags, f, true) }); refresh(); }
      return;
    }
    const old = texts.get(u), text = textOf(d), s = get(u); texts.set(u, text); first.delete(u);
    if (s.tags.length) {
      if (old === undefined) put(u, { ...s, tags: C.reanchor(text, s.tags) });
      else {
        const st = C.starts(old), edits = e.contentChanges.map(c => ({ s: offset(st, old, c.range.start), e: offset(st, old, c.range.end), n: C.clean(c.text).length })).sort((x, y) => y.s - x.s);
        const f = { tags: s.tags, old, text, edits, undo: e.reason !== undefined };
        if (!d.isDirty) first.set(u, f);
        put(u, { ...s, tags: follow(s.tags, f, d.isDirty) });
      }
    }
    refresh();
    clearTimeout(timers.get(u)); timers.set(u, setTimeout(() => { timers.delete(u); spot(d); refresh(); }, 350));
  }
  // typed = changed here in the editor. Otherwise it changed on disk (by Claude, git...), and reworded text counts as done.
  function follow(tags, { old, text, edits, undo }, typed) {
    const st = C.starts(old), sn = C.starts(text);
    return tags.map(t0 => {
      let t = { ...t0 }; for (const c of edits) t = C.shift(t, c.s, c.e, c.n);
      const { covered, touched, ...r } = t;
      if (t0.gone) { // only an undo that reaches this tag's own place can bring it back, and only there
        const c = undo && edits.find(c => c.s <= t0.b && c.e >= t0.a); if (!c) return r;
        if (!r.quote) return C.reanchor(text, [r], true)[0];
        const from = c.s + edits.reduce((n, x) => x.s < c.s ? n + x.n - (x.e - x.s) : n, 0), to = from + c.n, len = r.quote.length;
        let p = -1; for (let i = text.indexOf(r.quote, Math.max(0, from - len)); i >= 0 && i <= to; i = text.indexOf(r.quote, i + 1)) if (p < 0 || Math.abs(i - r.a) < Math.abs(p - r.a)) p = i;
        return p < 0 ? r : { ...r, a: p, b: p + len, before: C.before(text, p), gone: false };
      }
      if (!r.quote) { // a note on a blank line
        const at = C.lineAt(sn, r.a), put = l => ({ ...r, a: sn[l], b: sn[l], ...C.around(text, sn[l]) });
        if (typed && !covered) { // joined to the end of the line above (Backspace): the note still belongs after that line
          if (!text.slice(sn[at], r.a).trim()) return put(at);
          return at + 1 < sn.length ? put(at + 1) : { ...r, gone: true };
        }
        const c = covered && edits.find(c => c.s <= t0.a && c.e >= t0.a), p = C.blankAgain(text, r, at + (c ? C.lineAt(st, t0.a) - C.lineAt(st, c.s) : 0));
        return p === null ? { ...r, gone: true } : put(C.lineAt(sn, p));
      }
      if (covered) { const p = C.findAgain(text, r, r.a, r.b); return p === null ? { ...r, gone: true } : { ...r, a: p, b: p + r.quote.length, before: C.before(text, p) }; }
      if (!touched) return { ...r, before: C.before(text, r.a) };
      const now = text.slice(r.a, r.b);
      if (now === r.quote) return r;
      return typed && now.trim() ? { ...r, quote: now, before: C.before(text, r.a) } : { ...r, gone: true };
    });
  }

  // ---- automatic checks, shown as blue squiggles with a quick fix
  const spotKey = (text, s) => s.note + "|" + text.slice(s.a, s.b);
  // What an ignored item is remembered by: its words, plus its surroundings when the same words appear more than once.
  const openKeys = (text, list) => keyed(text, list, x => "open|" + text.slice(x.a, x.b));
  function keyed(text, list, base) {
    const count = new Map(), nth = new Map(); list.forEach(x => count.set(base(x), (count.get(base(x)) || 0) + 1));
    return list.map(x => {
      let key = base(x);
      if (count.get(key) > 1) { key += "|" + text.slice(Math.max(0, x.a - 60), x.a) + "|" + text.slice(x.b, x.b + 60); const n = (nth.get(key) || 0) + 1; nth.set(key, n); key += "|" + n; }
      return { ...x, key, words: text.slice(x.a, x.b) };
    });
  }
  const within = (x, y) => x.a >= y.a && x.b <= y.b;
  // the comment on an open item, if there is one
  const commentOn = (u, x) => live(u).find(t => t.kind === "comment" && t.a < x.b && t.b > x.a);
  function spot(d) {
    if (d.isClosed || !isMd(d)) return;
    const u = keyOf(d), text = textOf(d), s = get(u);
    const all = !cfg("openItems") || text.length > 3e5 ? [] : openKeys(text, C.openItems(text)), hidden = all.filter(x => s.skip.includes(x.key) && !commentOn(u, x));
    opens.set(u, all.filter(x => !hidden.includes(x)));
    why.set(u, !cfg("openItems") ? "off" : text.length > 3e5 ? "big" : hidden.length);
    const settled = x => x.kind === "update" && (hidden.some(o => within(x, o)) || s.tags.some(t => !t.gone && t.kind === "comment" && within(x, t)));
    const list = !cfg("spotProblems") || text.length > 3e5 ? [] : keyed(text, C.check(text), x => spotKey(text, x)).map(x => ({ ...x, row: x.key, key: spotKey(text, x) }))
      .filter(x => !s.skip.includes(x.key) && !s.tags.some(t => !t.gone && t.a === x.a && t.b === x.b && t.auto === x.note) && !settled(x));
    spots.set(u, list);
    diags.set(d.uri, list.map(x => { const g = new vscode.Diagnostic(range(text, x), x.note, vscode.DiagnosticSeverity.Information); g.source = "Markdown Tagger"; return g; }));
  }

  // problems for the panel: leftover TODOs and TBDs are already in the open items there
  const spotted = u => (spots.get(u) || []).filter(x => !(x.kind === "update" && (opens.get(u) || []).some(o => within(x, o))));

  // ---- drawing
  const current = () => { const e = vscode.window.activeTextEditor; return e && isMd(e.document) ? e.document : null; };
  // the panel and preview buttons keep working on the last Markdown file while focus is elsewhere
  const target = () => current() || (lastUri && vscode.window.visibleTextEditors.some(e => keyOf(e.document) === lastUri) ? openDoc(lastUri) : null);
  const live = u => get(u).tags.filter(t => !t.gone);
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  function hover(u, t) {
    const m = new vscode.MarkdownString(); m.isTrusted = { enabledCommands: ["mdTagger.edit", "mdTagger.delete"] };
    m.appendMarkdown(`**${C.KINDS[t.kind][0]}** `); m.appendText(t.note || C.KINDS[t.kind][1]);
    const a = encodeURIComponent(JSON.stringify([{ u, id: t.id }]));
    m.appendMarkdown(`\n\n[Edit](command:mdTagger.edit?${a}) | [Delete](command:mdTagger.delete?${a})`); return m;
  }
  function refresh() {
    for (const e of vscode.window.visibleTextEditors) if (isMd(e.document)) {
      const u = keyOf(e.document), text = textOf(e.document);
      e.setDecorations(deco, live(u).map(t => {
        const r = range(text, t);
        return { range: r, hoverMessage: hover(u, t), renderOptions: r.isEmpty ? { after: { contentText: `  ${C.KINDS[t.kind][0]}: ${t.note}`.slice(0, 80), color: color("editorCodeLens.foreground"), fontStyle: "italic" } } : undefined };
      }));
      e.setDecorations(openDeco, (opens.get(u) || []).filter(x => x.b <= text.length && text.slice(x.a, x.b) === x.words && !commentOn(u, x)).map(x => range(text, x)));
    }
    const d = current(); if (d) lastUri = keyOf(d);
    vscode.commands.executeCommand("setContext", "mdTagger.active", !!d);
    if (d) {
      const n = live(keyOf(d)).length;
      status.text = `$(tag) ${plural(n, "tag")}`; status.tooltip = n ? "Copy notes for Claude" : "No tags yet. Select text and choose Tag for Claude."; status.show();
    } else status.hide();
    const o = store.get("overall"), t = target(); vscode.commands.executeCommand("setContext", "mdTagger.hasFile", !!t);
    const m = [o && `Overall: ${o}`, reason(t)].filter(Boolean).join(" | ") || undefined; if (view.message !== m) view.message = m;
    // A refresh makes VS Code drop every row for a moment, and a click in that moment is lost. So only refresh when a row really changed.
    const now = view.visible ? rows() : null; if (now === null || now !== shown) changed.fire();
    shown = now; previewChanged.fire(previewUri);
  }
  let shown = null;
  const rows = () => { const out = [], walk = n => { const i = tree.getTreeItem(n); out.push([i.id, i.label, i.description, i.tooltip, i.contextValue, i.iconPath && i.iconPath.id, i.command && i.command.arguments]); tree.getChildren(n).forEach(walk); }; tree.getChildren().forEach(walk); return JSON.stringify(out); };
  // Says in the panel why no open items are listed.
  function reason(d) {
    if (!d) return mine().length ? "Open a Markdown file to see its open questions and TBDs." : "";
    const u = keyOf(d), w = why.get(u), name = nameOf(d.uri).split("/").pop(); if ((opens.get(u) || []).length) return "";
    if (w === "off") return "The list of open questions and TBDs is turned off in Settings (Markdown Tagger: Open Items).";
    if (w === "big") return `${name} is too big to check for open questions and TBDs.`;
    if (w) return `Every open question and TBD in ${name} is ignored (${w}). To see them again, open the ... menu above and choose Show Ignored Items and Problems Again.`;
    return `No open questions or TBDs found in ${name}.`;
  }
  const redo = u => { const d = openDoc(u); if (d) spot(d); flush(); refresh(); }; // after a command: save at once

  // ---- side panel
  let lines = { text: null }; const startsOf = text => (lines.text === text ? lines : lines = { text, st: C.starts(text) }).st;
  const lineText = (text, t) => { const st = startsOf(text), i = C.lineAt(st, t.a), j = C.lineAt(st, Math.max(t.a, t.b - 1)); return i === j ? `line ${i + 1}` : `lines ${i + 1}-${j + 1}`; };
  const short = s => { const x = s.replace(/\s+/g, " ").trim(); return x.length > 70 ? x.slice(0, 69) + "…" : x; };
  const tree = {
    onDidChangeTreeData: changed.event,
    getChildren(n) {
      if (!n) {
        const d = target(), cur = d && keyOf(d), files = mine().sort((x, y) => (y === cur) - (x === cur) || x.localeCompare(y)), out = files.map(u => ({ type: "file", u, open: u === cur }));
        if (cur) out.splice(files.includes(cur) ? 1 : 0, 0, ...((opens.get(cur) || []).length ? [{ type: "openGroup", u: cur }] : []), ...(spotted(cur).length ? [{ type: "spottedGroup", u: cur }] : []));
        return out;
      }
      if (n.type === "file") return [...get(n.u).tags].sort((x, y) => x.a - y.a).map(t => ({ type: t.gone ? "changed" : "tag", u: n.u, id: t.id, t }));
      if (n.type === "spottedGroup") return spotted(n.u).map(s => ({ type: "spotted", u: n.u, s }));
      if (n.type === "openGroup") return (opens.get(n.u) || []).map(s => ({ type: commentOn(n.u, s) ? "commented" : "openItem", u: n.u, s }));
      return [];
    },
    getTreeItem(n) {
      const S = vscode.TreeItemCollapsibleState, icon = (i, c) => new vscode.ThemeIcon(i, c && color(c));
      let i;
      if (n.type === "file") { const uri = vscode.Uri.parse(n.u); i = new vscode.TreeItem(nameOf(uri), n.open ? S.Expanded : S.Collapsed); i.description = plural(live(n.u).length, "tag"); i.iconPath = icon("markdown"); }
      else if (n.type === "spottedGroup") { i = new vscode.TreeItem("Spotted for you", S.Expanded); i.description = String(spotted(n.u).length); i.iconPath = icon("lightbulb"); }
      else if (n.type === "openGroup") { const l = opens.get(n.u), c = l.filter(x => commentOn(n.u, x)).length; i = new vscode.TreeItem("Open questions and TBDs", S.Expanded); i.description = l.length + (c ? `, ${c} commented` : ""); i.iconPath = icon("question"); }
      else if (n.type === "openItem" || n.type === "commented") {
        const text = texts.get(n.u) || "", t = commentOn(n.u, n.s), words = n.s.words; i = new vscode.TreeItem(short(words.replace(/[*`]|^#+\s+|^\||\|$/g, "")) || short(words));
        i.description = lineText(text, n.s) + (t ? `: ${short(t.note)}` : ""); i.tooltip = words + (t ? `\n\nYour comment: ${t.note}` : "");
        i.iconPath = t ? icon("comment", "mdTagger.border") : icon(n.s.kind === "question" ? "question" : "circle-large-outline", "editorInfo.foreground");
        i.command = { command: "mdTagger.reveal", title: "Show", arguments: [{ u: n.u, a: n.s.a, b: n.s.b }] };
      }
      else if (n.type === "spotted") {
        const text = texts.get(n.u) || ""; i = new vscode.TreeItem(n.s.note); i.description = lineText(text, n.s); i.iconPath = icon("info", "editorInfo.foreground"); i.tooltip = `${n.s.note}\n\n${n.s.words}`;
        i.command = { command: "mdTagger.reveal", title: "Show", arguments: [{ u: n.u, a: n.s.a, b: n.s.b }] };
      } else {
        i = new vscode.TreeItem(`${C.KINDS[n.t.kind][0]}: ${short(n.t.note || n.t.quote) || "blank line"}`);
        const text = texts.get(n.u); i.description = n.t.gone ? "text changed, won't be copied" : text !== undefined ? lineText(text, n.t) : "";
        i.iconPath = n.t.gone ? icon("check", "disabledForeground") : icon("tag", "mdTagger.border"); i.tooltip = `${n.t.quote}\n\n${n.t.note || C.KINDS[n.t.kind][1]}`;
        if (!n.t.gone) i.command = { command: "mdTagger.reveal", title: "Show", arguments: [{ u: n.u, id: n.id }] };
      }
      if (n.id) i.id = n.u + "#" + n.id;
      if (n.type === "file") i.id = n.u + (n.open ? "#open" : ""); // so the file you switch to opens up
      if (n.type === "openGroup" || n.type === "spottedGroup") i.id = n.u + "#" + n.type;
      if (n.s) i.id = n.u + (n.type === "spotted" ? "#spotted|" + n.s.row : "#" + n.s.key); // the same row keeps its id, so a click still finds it after a refresh
      i.contextValue = n.type; return i;
    }
  };
  const view = vscode.window.createTreeView("mdTagger.tags", { treeDataProvider: tree, showCollapseAll: false });

  // ---- commands
  async function askKind(now) {
    const items = Object.entries(C.KINDS).map(([k, v]) => ({ label: v[0], description: v[1] || C.NEEDS_NOTE[k], k }));
    if (now) items.sort((x, y) => (y.k === now) - (x.k === now));
    const p = await vscode.window.showQuickPick(items, { title: "What should change?", placeHolder: "Pick one, then add a note" }); return p && p.k;
  }
  const askNote = (kind, value, about) => vscode.window.showInputBox({
    title: C.KINDS[kind][0] + (about ? `: ${about}` : ""), value, ignoreFocusOut: true, prompt: C.NEEDS_NOTE[kind] || `Note for Claude (optional). Left empty: "${C.KINDS[kind][1]}"`,
    validateInput: v => C.NEEDS_NOTE[kind] && !v.trim() ? C.NEEDS_NOTE[kind] : undefined
  });
  async function tag(arg) { // tests pass {kind, note} to skip the prompts
    const e = vscode.window.activeTextEditor; if (!e || !isMd(e.document)) return vscode.window.showInformationMessage("Open a Markdown file first.");
    const d = e.document, u = keyOf(d), text = textOf(d), st = C.starts(text), picks = [];
    for (const sel of e.selections) {
      const r = sel.isEmpty ? d.lineAt(sel.active.line).range : sel;
      let a = offset(st, text, r.start), b = offset(st, text, r.end); const at = a;
      while (a < b && /\s/.test(text[a])) a++; while (b > a && /\s/.test(text[b - 1])) b--;
      if (a >= b) a = b = st[C.lineAt(st, at)];
      picks.push({ id: newId(), a, b, quote: text.slice(a, b), before: C.before(text, a), ...(a === b ? C.around(text, a) : {}) });
    }
    return addNotes(d, picks, arg);
  }
  async function addNotes(d, picks, arg) {
    const u = keyOf(d), text = textOf(d), preset = arg && arg.kind && C.KINDS[arg.kind], kind = preset ? arg.kind : await askKind(); if (!kind) return;
    const note = preset && arg.note !== undefined ? arg.note : preset && !arg.ask ? "" : await askNote(kind, "", arg && arg.about); if (note === undefined) return;
    if (C.NEEDS_NOTE[kind] && !note.trim()) return;
    // the file may have changed while the boxes were open
    const now = textOf(d), fresh = (now === text ? picks : C.reanchor(now, picks)).filter(t => !t.gone).map(t => ({ ...t, kind, note: note.trim() }));
    if (!fresh.length) return vscode.window.showWarningMessage("That text changed while you were writing the note. Select it again.");
    texts.set(u, now); const s = get(u); put(u, { ...s, tags: [...s.tags, ...fresh] }); redo(u);
  }
  // Comment on an open item: from the panel, or in the editor on the item under the cursor. {note} skips the box (tests).
  async function comment(n) {
    const node = n && n.s && n.u ? n : null, e = vscode.window.activeTextEditor, d = node ? openDoc(node.u) : e && isMd(e.document) ? e.document : null, note = n && typeof n.note === "string" ? n.note : undefined;
    if (!d) return vscode.window.showInformationMessage("Open a Markdown file first.");
    const u = keyOf(d); spot(d); const text = textOf(d), list = opens.get(u) || []; let x;
    if (node) { x = list.filter(o => o.words === node.s.words).sort((p, q) => Math.abs(p.a - node.s.a) - Math.abs(q.a - node.s.a))[0]; if (!x) { refresh(); return vscode.window.showWarningMessage("That item changed. Pick it again from the list."); } }
    else {
      const st = C.starts(text), sel = e.selection, a = offset(st, text, sel.start), b = offset(st, text, sel.end), line = C.lineAt(st, a);
      if (sel.isEmpty) x = list.find(o => o.a <= a && o.b >= a) || list.find(o => C.lineAt(st, o.a) <= line && C.lineAt(st, Math.max(o.a, o.b - 1)) >= line);
      else x = list.find(o => o.a === a && o.b === b);
      if (!x) return tag({ kind: "comment", note, ask: true });
    }
    const had = commentOn(u, x);
    if (had) {
      const v = note !== undefined ? note : await askNote("comment", had.note, short(text.slice(x.a, x.b))); if (v === undefined || !v.trim()) return;
      const s = get(u); put(u, { ...s, tags: s.tags.map(t => t.id === had.id ? { ...t, note: v.trim() } : t) }); return redo(u);
    }
    return addNotes(d, [{ id: newId(), a: x.a, b: x.b, quote: text.slice(x.a, x.b), before: C.before(text, x.a) }], { kind: "comment", note, ask: true, about: short(text.slice(x.a, x.b)) });
  }
  async function openPreview() {
    const d = target(); if (!d) return vscode.window.showInformationMessage("Open a Markdown file first.");
    try { await vscode.commands.executeCommand("markdown.showPreviewToSide", d.uri); } catch (x) { vscode.window.showWarningMessage("VS Code's Markdown preview isn't available. Check that its built-in Markdown extension is on."); }
  }
  async function edit(n) {
    if (!n) return; const t = get(n.u).tags.find(x => x.id === n.id); if (!t) return;
    const kind = await askKind(t.kind); if (!kind) return; const note = await askNote(kind, t.note); if (note === undefined) return;
    const s = get(n.u); put(n.u, { ...s, tags: s.tags.map(x => x.id === n.id ? { ...x, kind, note: note.trim() } : x) }); redo(n.u);
  }
  // removing never asks first; it offers Undo instead
  async function remove(u, ids, msg) {
    const s = get(u), out = s.tags.filter(t => ids.includes(t.id)); if (!out.length) return;
    put(u, { ...s, tags: s.tags.filter(t => !ids.includes(t.id)) }); redo(u);
    vscode.window.showInformationMessage(msg, "Undo").then(async a => {
      if (a !== "Undo") return; const d = openDoc(u), now = get(u);
      put(u, { ...now, tags: [...now.tags, ...(d ? C.reanchor(textOf(d), out) : out)] }); redo(u);
    });
  }
  async function addSpotted(u, list) {
    const d = openDoc(u); if (!d || !list.length) return; const text = textOf(d), s = get(u);
    put(u, { ...s, tags: [...s.tags, ...list.map(x => ({ id: newId(), a: x.a, b: x.b, quote: text.slice(x.a, x.b), before: C.before(text, x.a), kind: x.kind, note: x.note, auto: x.note }))] }); redo(u);
  }
  const resolve = n => { const list = spots.get(n.u) || []; return n.s ? list.filter(x => x.key === n.s.key && x.a === n.s.a) : []; };
  async function build(uris) {
    const docs = [], missing = [];
    for (const u of uris) {
      let d; try { d = openDoc(u) || await vscode.workspace.openTextDocument(vscode.Uri.parse(u)); } catch (e) { missing.push(nameOf(vscode.Uri.parse(u))); continue; }
      const text = textOf(d); docs.push({ name: nameOf(d.uri), text, tags: C.reanchor(text, get(u).tags) });
    }
    return { missing, n: docs.reduce((a, d) => a + d.tags.filter(t => !t.gone).length, 0), text: C.prompt4(docs, { overall: store.get("overall"), file: cfg("fileText") }) };
  }
  async function copy(uris) {
    const r = await build(uris);
    if (r.missing.length) vscode.window.showWarningMessage(`Skipped, file not found: ${r.missing.join(", ")}`);
    if (!r.text) return vscode.window.showInformationMessage("Nothing to copy yet. Select some text and choose Tag for Claude.");
    await vscode.env.clipboard.writeText(r.text);
    vscode.window.showInformationMessage(`Copied ${plural(r.n, "note")}. Paste into Claude.`);
  }
  const previewUri = vscode.Uri.parse(PREVIEW + ":Notes for Claude.txt"); let previewFor = null;
  const cmds = {
    tag, edit, comment, openPreview,
    uncomment: n => { const t = n && commentOn(n.u, n.s); if (t) return remove(n.u, [t.id], "Comment deleted."); },
    ignoreOpen: n => { if (!n || !n.s) return; const s = get(n.u); put(n.u, { ...s, skip: [...new Set([...s.skip, n.s.key])] }); redo(n.u); },
    delete: n => n && remove(n.u, [n.id], "Tag deleted."),
    clear: () => { const d = target(); if (d) return remove(keyOf(d), get(keyOf(d)).tags.map(t => t.id), "All tags in this file cleared."); },
    copy: () => { const d = target(); return copy(d ? [keyOf(d)] : []); },
    copyAll: () => copy(mine()),
    preview: async () => { const d = target(); previewFor = d ? keyOf(d) : null; previewChanged.fire(previewUri); await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(previewUri), { viewColumn: vscode.ViewColumn.Beside, preview: true, preserveFocus: true }); },
    overall: async () => {
      const v = await vscode.window.showInputBox({ title: "Overall instruction", value: store.get("overall") || "", prompt: "Added to the top of every copy. Leave empty for none.", placeHolder: "Keep it friendly and under one page", ignoreFocusOut: true });
      if (v !== undefined) { await store.update("overall", v.trim() || undefined); refresh(); }
    },
    tagSpotted: n => n && addSpotted(n.u, resolve(n)),
    tagAllSpotted: n => { const d = target(), u = n && n.u || d && keyOf(d); if (u) return addSpotted(u, spotted(u)); },
    ignoreSpotted: async n => { if (!n || !n.s) return; const s = get(n.u), o = n.s.kind === "update" && (opens.get(n.u) || []).find(x => within(n.s, x)); put(n.u, { ...s, skip: [...new Set([...s.skip, n.s.key, ...(o ? [o.key] : [])])] }); redo(n.u); },
    resetIgnored: async () => { const d = target(); if (!d) return; const u = keyOf(d); put(u, { ...get(u), skip: [] }); redo(u); },
    reveal: async n => {
      const d = await vscode.workspace.openTextDocument(vscode.Uri.parse(n.u)), t = n.id ? get(n.u).tags.find(x => x.id === n.id) : n; if (!t || t.gone) return;
      const r = range(textOf(d), t), seen = vscode.window.visibleTextEditors.find(x => keyOf(x.document) === n.u), e = await vscode.window.showTextDocument(d, seen && seen.viewColumn ? { viewColumn: seen.viewColumn } : {}); e.selection = new vscode.Selection(r.start, r.end); e.revealRange(r, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    }
  };
  for (const [k, f] of Object.entries(cmds)) ctx.subscriptions.push(vscode.commands.registerCommand("mdTagger." + k, f));

  const relocate = async (from, to) => { for (const u of saved()) if (u === from || u.startsWith(from + "/")) { const s = get(u); put(u, { tags: [], skip: [] }); put(to + u.slice(from.length), s); } };
  ctx.subscriptions.push(deco, openDeco, diags, status, view, changed, previewChanged,
    vscode.workspace.registerTextDocumentContentProvider(PREVIEW, { onDidChange: previewChanged.event, provideTextDocumentContent: async () => previewFor && (await build([previewFor])).text || "Nothing tagged yet." }),
    vscode.languages.registerCodeActionsProvider([{ language: "markdown" }, { language: "mdx" }, { pattern: "**/*.{md,mdx,markdown}" }], {
      provideCodeActions(d, r, c) {
        const u = keyOf(d), text = textOf(d);
        return c.diagnostics.filter(g => g.source === "Markdown Tagger").flatMap(g => {
          const s = (spots.get(u) || []).find(x => x.note === g.message && range(text, x).isEqual(g.range)); if (!s) return [];
          return [["Tag this for Claude", "tagSpotted"], ["Ignore this problem", "ignoreSpotted"]].map(([title, k]) => { const a = new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix); a.command = { command: "mdTagger." + k, title, arguments: [{ u, s }] }; a.diagnostics = [g]; return a; });
        });
      }
    }, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
    vscode.workspace.onDidOpenTextDocument(d => { if (isMd(d)) { load(d); refresh(); } }),
    vscode.workspace.onDidCloseTextDocument(d => { const u = keyOf(d); diags.delete(d.uri); spots.delete(u); opens.delete(u); why.delete(u); setTimeout(() => { if (!openDoc(u)) { texts.delete(u); temp.delete(u); refresh(); } }, 500); }),
    vscode.workspace.onDidChangeTextDocument(edited),
    vscode.workspace.onDidRenameFiles(async e => { for (const f of e.files) await relocate(f.oldUri.toString(), f.newUri.toString()); refresh(); }),
    vscode.window.onDidChangeActiveTextEditor(refresh), vscode.window.onDidChangeVisibleTextEditors(refresh),
    vscode.window.onDidChangeWindowState(w => { // another window may have changed tags: read them again
      if (!w.focused || dirty.size || sent.size || Date.now() - savedAt < 2000) return; cache.clear(); vscode.workspace.textDocuments.forEach(load); refresh();
    }),
    vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration("mdTagger")) { vscode.workspace.textDocuments.forEach(spot); refresh(); } }));
  vscode.workspace.textDocuments.forEach(load); refresh();
  return { get, put, spots, opens, tree, view, refresh, build, mine, stored: async u => { await flush(); return store.get(K + u); } }; // for the tests
}
module.exports = { activate, deactivate: () => finish() };
