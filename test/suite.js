const vscode = require("vscode"), fs = require("fs"), path = require("path"), assert = require("assert");
const wait = ms => new Promise(r => setTimeout(r, ms)), cmd = (c, ...a) => vscode.commands.executeCommand("mdTagger." + c, ...a);
const report = s => fs.appendFileSync(process.env.MDT_OUT || path.join(require("os").tmpdir(), "mdt-out.txt"), s + "\n");
report("suite loaded");
const limit = (p, name, ms = 25000) => Promise.race([p, wait(ms).then(() => { throw new Error("stalled: " + name); })]);
exports.run = async () => { try { await main(); } catch (e) { report(String(e.stack || e)); report("finished: 1 failed"); throw e; } };
async function main() {
  const ws = vscode.workspace.workspaceFolders[0].uri.fsPath, out = report;
  const api = await limit(vscode.extensions.getExtension("ai-dev-tools-productivity.markdown-tagger").activate(), "activate");
  const make = async (n, t) => { fs.mkdirSync(path.dirname(path.join(ws, n)), { recursive: true }); fs.writeFileSync(path.join(ws, n), t); const d = await limit(vscode.workspace.openTextDocument(path.join(ws, n)), "open " + n, 5000); const e = await limit(vscode.window.showTextDocument(d), "show " + n, 5000); for (let i = 0; i < 40 && vscode.window.activeTextEditor !== e; i++) await wait(50); await wait(150); assert.strictEqual(vscode.window.activeTextEditor, e, "editor is active"); return { d, e, u: d.uri.toString() }; };
  const pick = (e, s, from = 0) => { const t = e.document.getText(), i = t.indexOf(s, from); e.selection = new vscode.Selection(e.document.positionAt(i), e.document.positionAt(i + s.length)); };
  const until = async f => { for (let i = 0; i < 60; i++) { if (f()) return; await wait(100); } throw new Error("timed out: " + f); };
  const disk = async (d, t) => { for (let i = 0; ; i++) try { return fs.writeFileSync(d.uri.fsPath, t); } catch (e) { if (i > 20) throw e; await wait(100); } }; // VS Code may still hold the file
  let bad = 0; const T = {
    async "tag a selection and copy it (CRLF file)"() {
      const { e, u, d } = await make("docs/a.md", "# Trip\r\n\r\nWe leave at at six.\r\n\r\n## Bags\r\n\r\nPack very light bags.\r\n");
      pick(e, "Pack very light bags."); await cmd("tag", { kind: "rewrite", note: "Say how light" });
      assert.strictEqual(api.get(u).tags[0].quote, "Pack very light bags."); await cmd("copy"); const c = await vscode.env.clipboard.readText();
      for (const x of ["`docs/a.md`", '(Line 7, under "Bags")', "Note: Say how light", "Pack very light bags."]) assert(c.includes(x), x);
      assert(c.includes("## Parts of docs/a.md") && !c.includes("at at six"), "only the parts");
      const conf = () => vscode.workspace.getConfiguration("mdTagger"); for (const [v, yes] of [["whole", "## Current text of docs/a.md"], ["none", "Edit the file directly"]]) { await conf().update("fileText", v, true); const t = (await api.build([u])).text; assert(t.includes(yes) && !t.includes("## Parts of"), v); } await conf().update("fileText", undefined, true); assert.strictEqual(d.isDirty, false); assert.strictEqual(fs.readFileSync(d.uri.fsPath, "utf8").includes("Say how light"), false);
    },
    async "spotted problems show, can be tagged and ignored"() {
      const { d, u } = await make("docs/b.md", "# A\n\nTODO: write\n\nthe the end\n"); const diag = () => vscode.languages.getDiagnostics(d.uri).filter(x => x.source === "Markdown Tagger"); await until(() => diag().length === 2); const g = diag(); assert.strictEqual(g.length, 2);
      let acts = []; for (let i = 0; i < 20 && !acts.length; i++) { acts = await vscode.commands.executeCommand("vscode.executeCodeActionProvider", d.uri, g[0].range); if (!acts.length) await wait(150); } assert(acts.some(a => a.title === "Tag this for Claude"), JSON.stringify([acts, g, api.spots.get(u)]));
      const [a, b] = api.spots.get(u); await cmd("tagSpotted", { u, s: a }); await cmd("ignoreSpotted", { u, s: b }); assert.strictEqual(api.get(u).tags.length, 1); assert.strictEqual(api.spots.get(u).length, 0);
      await cmd("resetIgnored"); assert.strictEqual(api.spots.get(u).length, 1);
    },
    async "tags follow typing, undo restores them"() {
      const { e, d, u } = await make("c.md", "one\r\n\r\ntwo words\r\n"); pick(e, "two words"); await cmd("tag", { kind: "fix" });
      await e.edit(b => b.insert(new vscode.Position(0, 0), "zero\n")); let t = api.get(u).tags[0]; assert.strictEqual(t.quote, "two words"); assert.strictEqual(t.a, 10);
      await e.edit(b => b.insert(new vscode.Position(3, 3), " big")); t = api.get(u).tags[0]; assert.strictEqual(t.quote, "two big words"); assert(!t.gone);
      await e.edit(b => b.delete(d.lineAt(3).range)); assert(api.get(u).tags[0].gone);
      await vscode.commands.executeCommand("undo"); await wait(100); assert(!api.get(u).tags[0].gone, "undo " + JSON.stringify([d.getText(), api.get(u).tags])); await d.save();
    },
    async "the first keystroke in a saved file counts as typing"() {
      const { e, u, d } = await make("i.md", "# A\n\nsome taged words\n"); pick(e, "some taged words"); await cmd("tag", { kind: "fix" }); assert.strictEqual(d.isDirty, false);
      await e.edit(b => b.insert(new vscode.Position(2, 8), "g")); await wait(100); const t = api.get(u).tags[0]; assert(!t.gone); assert.strictEqual(t.quote, "some tagged words"); await d.save();
    },
    async "fast typing never loses or shifts a tag, and tags are saved"() {
      const { e, d, u } = await make("g.md", "# A\n\nkeep this phrase\n"); pick(e, "keep this phrase"); await cmd("tag", { kind: "fix", note: "n" });
      for (let i = 0; i < 60; i++) await e.edit(b => b.insert(new vscode.Position(1, 0), i % 9 ? "x" : "y\n"));
      const t = api.get(u).tags[0]; assert.strictEqual(d.getText().slice(t.a, t.b), "keep this phrase"); assert.strictEqual(t.quote, "keep this phrase");
      let s; for (let i = 0; i < 30; i++) { s = await api.stored(u); if (s && s.tags[0].a === t.a) break; await wait(100); } assert.strictEqual(s.tags[0].a, t.a); await wait(500); assert.strictEqual((await api.stored(u)).tags[0].a, t.a, "stays saved"); /* VS Code reports saves back late */ await d.save();
    },
    async "text changed on disk is marked as changed, the rest stays"() {
      const { e, d, u } = await make("e.md", "# A\n\nfirst bad line\n\nsecond line here\n"); pick(e, "first bad line"); await cmd("tag", { kind: "fix" }); pick(e, "second line here"); await cmd("tag", { kind: "ask", note: "Why?" });
      await disk(d, "# A\n\nnew intro\n\nfirst good line\n\nsecond line here\n"); await until(() => d.getText().includes("good"));
      const t = api.get(u).tags; assert.strictEqual(!!t[0].gone, true); assert.strictEqual(!!t[1].gone, false); assert(d.getText().slice(t[1].a, t[1].b) === "second line here");
    },
    async "blank line, add after"() { const { e, u } = await make("f.md", "# A\n\ntext\n"); e.selection = new vscode.Selection(1, 0, 1, 0); await cmd("tag", { kind: "add", note: "An intro" }); assert.strictEqual(api.get(u).tags.length, 1); assert((await api.build([u])).text.includes("(blank line)")); },
    async "blank-line note survives edits on both sides"() {
      const { e, d, u } = await make("h.md", "# Top\n\nfirst\n\nmiddle text here\n\nlast line\n"); e.selection = new vscode.Selection(3, 0, 3, 0); await cmd("tag", { kind: "add", note: "tip" });
      await disk(d, "# Top\n\nfirst changed\n\nmiddle text here\n\nlast line changed\n"); await until(() => d.getText().includes("last line changed"));
      const t = api.get(u).tags[0]; assert(!t.gone); assert.strictEqual(d.positionAt(t.a).line, 3);
      await e.edit(b => b.insert(new vscode.Position(3, 0), "typed words")); assert((await api.build([u])).text.includes('(Line 4, under "Top")')); await d.save();
      await disk(d, "# Top\n\nfirst changed\n\nnew tip\n\ntyped words\nmiddle text here\n\nlast\n"); await until(() => d.getText().includes("new tip")); assert(api.get(u).tags[0].gone, "done");
    },
    async "Backspace and Delete on a tagged blank line keep the note between the same paragraphs"() {
      for (const [n, key] of [["j.md", "deleteLeft"], ["k.md", "deleteRight"]]) {
        const { e, d, u } = await make(n, "# Top\n\nfirst\n\nmiddle text here\n\nlast line\n"), say = async w => { const t = (await api.build([u])).text; assert(/right before "middle text here"|Line 4, under "Top"\)\n   Text: \(blank line\)/.test(t), n + " " + w + "\n" + t); };
        e.selection = new vscode.Selection(3, 0, 3, 0); await cmd("tag", { kind: "add", note: "tip" });
        await vscode.commands.executeCommand(key); await until(() => d.lineCount === 7); await wait(100); await say("pressed");
        await vscode.commands.executeCommand("undo"); await until(() => d.lineCount === 8); await wait(100); await say("undone"); await d.save();
      }
    },
    async "a ticked-off note is not copied until undo brings it back"() {
      const { e, d, u } = await make("l.md", "# Top\n\nfirst\n\nlast line\n"); e.selection = new vscode.Selection(5, 0, 5, 0); await cmd("tag", { kind: "add", note: "tip" });
      await vscode.commands.executeCommand("deleteLeft"); await until(() => d.lineCount === 5); await wait(100); assert(api.get(u).tags[0].gone); assert.strictEqual((await api.build([u])).text, "");
      await vscode.commands.executeCommand("undo"); await until(() => d.lineCount === 6); await wait(100); assert(!api.get(u).tags[0].gone); assert((await api.build([u])).n === 1); await d.save();
    },
    async "undo elsewhere does not revive a finished tag, undoing its own change does"() {
      const { e, d, u } = await make("m.md", "# Top\n\nuse the long phrase here\n\nother\n\nalso the long phrase here\n"); pick(e, "the long phrase here"); await cmd("tag", { kind: "fix" });
      await disk(d, "# Top\n\nuse new words\n\nother\n\nalso the long phrase here\n"); await until(() => d.getText().includes("new words")); assert(api.get(u).tags[0].gone);
      await e.edit(b => b.insert(new vscode.Position(4, 0), "q")); await vscode.commands.executeCommand("undo"); await until(() => !d.getText().includes("qother")); await wait(100); assert(api.get(u).tags[0].gone, "stays done");
      await vscode.commands.executeCommand("undo"); await until(() => d.getText().includes("use the long")); await wait(100); const t = api.get(u).tags[0]; assert(!t.gone, "own undo"); assert.strictEqual(d.getText().slice(0, t.a).split("\n").length, 3); await d.save();
    },
    async "open items are listed, commented on, ignored and copied"() {
      const { e, d, u } = await make("n.md", "# Plan\n\nBudget: TBD\n\nWho signs off?\n\nTODO: logo\n"); const group = () => api.tree.getChildren().find(x => x.type === "openGroup"), kids = () => api.tree.getChildren(group()), item = n => api.tree.getTreeItem(n);
      await until(() => group() && kids().length === 3); assert.deepStrictEqual(kids().map(k => item(k).label), ["Budget: TBD", "Who signs off?", "TODO: logo"]); assert(!api.tree.getChildren().some(x => x.type === "spottedGroup"), "not listed twice");
      await cmd("comment", { ...kids()[0], note: "5k" }); assert.strictEqual(kids()[0].type, "commented"); assert(item(kids()[0]).description.includes("5k")); assert.strictEqual(item(group()).description, "3, 1 commented");
      await cmd("comment", { ...kids()[0], note: "6k" }); assert.strictEqual(api.get(u).tags.length, 1); assert.strictEqual(api.get(u).tags[0].note, "6k");
      e.selection = new vscode.Selection(4, 3, 4, 3); await cmd("comment", { note: "Sam" }); assert.strictEqual(api.get(u).tags[1].quote, "Who signs off?"); const t = (await api.build([u])).text; assert(t.includes("Note: 6k") && t.includes("Note: Sam") && t.includes("**Comment**"));
      await cmd("ignoreOpen", kids()[2]); assert.strictEqual(kids().length, 2); assert.strictEqual(vscode.languages.getDiagnostics(d.uri).length, 0); await cmd("resetIgnored"); assert.strictEqual(kids().length, 3);
      const dup = await make("q.md", "# Q\n\n- TBD\n- TBD\n- TBD\n"); await until(() => group() && kids().length === 3); await cmd("comment", { ...kids()[1], note: "second" }); await cmd("ignoreOpen", kids()[0]);
      assert.deepStrictEqual(kids().map(k => k.type), ["commented", "openItem"], "ignoring one leaves the others"); assert.strictEqual(api.get(dup.u).tags[0].a, dup.d.getText().indexOf("TBD", 10));
      await vscode.window.showTextDocument(d); await until(() => kids().length === 3 && kids()[0].u === u);
      await cmd("uncomment", kids()[0]); assert.strictEqual(kids()[0].type, "openItem"); assert.strictEqual(d.isDirty, false);
      const other = vscode.workspace.getConfiguration("mdTagger"); await other.update("openItems", false, true); await until(() => !group()); await other.update("openItems", undefined, true); await until(group);
    },
    async "the panel says why no open items are listed"() {
      const says = x => until(() => (api.view.message || "").includes(x)), conf = vscode.workspace.getConfiguration("mdTagger");
      const { d } = await make("r.md", "# Plan\n\nAll settled.\n"); await says("No open questions or TBDs found in r.md");
      await make("s.md", "# Plan\n\nBudget: TBD\n"); await until(() => !api.view.message); const g = api.tree.getChildren().find(x => x.type === "openGroup"); await cmd("ignoreOpen", api.tree.getChildren(g)[0]); await says("in s.md is ignored (1)");
      await cmd("resetIgnored"); assert.strictEqual(api.view.message, undefined); await conf.update("openItems", false, true); await says("turned off"); await conf.update("openItems", undefined, true); await until(() => !api.view.message);
      await make("t.md", "TBD " + "x".repeat(3e5)); await says("too big"); await vscode.window.showTextDocument(d); await says("r.md");
    },
    async "rows keep their id, and the panel only refreshes when a row changed"() {
      await vscode.commands.executeCommand("workbench.view.extension.mdTagger"); await until(() => api.view.visible);
      const { e, d, u } = await make("v.md", "# Q\n\nBudget: TBD\n\n- TBD\n- TBD\n\nthe the end\n\nthe the end\n"), all = () => { const out = []; for (const g of api.tree.getChildren()) { out.push(api.tree.getTreeItem(g).id); for (const k of api.tree.getChildren(g)) out.push(api.tree.getTreeItem(k).id); } return out; };
      await until(() => all().length >= 7); await wait(500); const ids = all(); assert(ids.every(Boolean)); assert.strictEqual(new Set(ids).size, ids.length, "unique " + ids);
      let fired = 0; const l = api.tree.onDidChangeTreeData(() => fired++); api.refresh(); api.refresh(); assert.strictEqual(fired, 0, "nothing changed");
      await cmd("reveal", { u, a: 5, b: 16 }); await wait(500); assert.strictEqual(fired, 0, "clicking a row");
      await e.edit(b => b.insert(new vscode.Position(0, 0), "Intro line here\n\n")); await wait(600); assert(fired > 0, "lines moved"); assert.strictEqual(all()[1], ids[1]);
      const kids = () => api.tree.getChildren(api.tree.getChildren().find(x => x.type === "openGroup")), id = () => api.tree.getTreeItem(kids()[0]).id, was = id(); fired = 0; await cmd("comment", { ...kids()[0], note: "5k" }); assert(fired > 0, "comment shows"); assert.strictEqual(id(), was); l.dispose(); await d.save();
    },
    async "document preview opens beside, and the list still jumps in the file"() {
      const { d, u } = await make("p.md", "# Plan\n\nBudget: TBD\n"); await cmd("openPreview"); const tabs = () => vscode.window.tabGroups.all.flatMap(g => g.tabs), pre = () => tabs().find(t => t.input instanceof vscode.TabInputWebview && /markdown/.test(t.input.viewType)); await until(pre); assert.notStrictEqual(pre().group.viewColumn, 1);
      await vscode.commands.executeCommand("workbench.action.focusSecondEditorGroup"); await wait(200); const g = api.tree.getChildren().find(x => x.type === "openGroup"); assert(g, "list stays"); await cmd("reveal", { u, a: 8, b: 19 });
      assert.strictEqual(vscode.window.activeTextEditor.viewColumn, 1); assert.strictEqual(tabs().filter(t => t.input instanceof vscode.TabInputText && t.input.uri.toString() === u).length, 1); await vscode.window.tabGroups.close(pre());
    },
    async "all files together, rename keeps tags"() {
      await cmd("copyAll"); const c = await vscode.env.clipboard.readText(); assert(c.includes("## docs/a.md") && c.includes("## docs/b.md"));
      const w = new vscode.WorkspaceEdit(), to = vscode.Uri.file(path.join(ws, "notes")); w.renameFile(vscode.Uri.file(path.join(ws, "docs")), to); await vscode.workspace.applyEdit(w); await wait(500);
      const u = vscode.Uri.file(path.join(ws, "notes/a.md")).toString(); assert.strictEqual(api.get(u).tags.length, 1); assert(!api.mine().some(x => x.includes("/docs/")));
    },
    async "untitled file and side panel"() {
      const d = await vscode.workspace.openTextDocument({ language: "markdown", content: "# X\n\nhello there" }), e = await vscode.window.showTextDocument(d); await wait(100); pick(e, "hello there"); await cmd("tag", { kind: "shorten" });
      const kids = api.tree.getChildren(); assert.strictEqual(kids[0].u, d.uri.toString()); const k = api.tree.getChildren(kids[0])[0]; assert.strictEqual(api.tree.getTreeItem(k).label, "Shorten: hello there");
      await cmd("delete", k); assert.strictEqual(api.get(d.uri.toString()).tags.length, 0); await cmd("preview"); await wait(300); assert(vscode.workspace.textDocuments.some(x => x.uri.scheme === "md-tagger-preview"));
    }
  };
  for (const [n, f] of Object.entries(T)) try { await limit(f(), n); out("ok   " + n); } catch (x) { bad++; out("FAIL " + n + "\n" + x.stack); }
  out(`finished: ${bad} failed`);
}
