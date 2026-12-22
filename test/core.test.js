// Tests for core.js. Run: node test/core.test.js
const assert = require("assert");
const { check, openItems, shift, before, reanchor, parts, prompt4, clean, starts, lineAt, around } = require("../core");
const notes = t => check(t).map(x => t.slice(x.a, x.b) + " => " + x.note);
const has = (t, re) => assert(notes(t).some(n => re.test(n)), re + " not in " + JSON.stringify(notes(t)));
const none = t => assert.deepStrictEqual(notes(t), []);
const T = {
  "line endings and lookup"() {
    assert.strictEqual(clean("\uFEFFa\r\nb\rc"), "a\nb\nc");
    const s = starts("ab\n\ncd"); assert.deepStrictEqual(s, [0, 3, 4]); assert.deepStrictEqual([0, 2, 3, 4, 6].map(o => lineAt(s, o)), [0, 0, 1, 2, 2]);
  },
  "finds problems"() {
    has("# A\n\nTODO: x", /"TODO"/); has("# A\n\n### B\n\nx", /jumps from 1 to 3/); has("# A\n\nx\n\n## B\n", /empty/);
    has("# A\n\n```js\nlet x", /never closed/); has("the the cat", /repeated/); has("[a]()", /nowhere/); has("[a](#zip)", /No heading/);
    has("![](x.png)", /alt text/); has("|a|b|\n|-|-|\n|1|", /1 cells but the header has 2/); has("# A\n\nx\n\n# B\n\ny", /more than one/);
    has("# A\n\n## B\n\nx\n\n## B\n\ny", /twice/);
  },
  "leaves good text alone"() {
    none("# A b\n\n[x](#a-b) and `TODO` and `the the`\n\n```\nTODO\n# not a heading\n```\n\n|a|b|\n|-|-|\n|`x|y`|2|\n");
    none("---\ntitle: TODO\n---\n\n# A\n\ntext"); none("# A\n\n## B\n\n### Notes\n\nx\n\n## C\n\n### Notes\n\ny"); none("");
    none("# A\n\n- ```\n  the the\n  ```\n\n![a [b]](x.png)\n");
  },
  "no false alarms on links, comments and code"() {
    none("Setup Guide\n-----\n\n[a](#setup-guide) [t](#top) [c](#mine) [r](#-launch) [f](#fast-mode)\n\n## X {#mine}\n\nx\n\n## 🚀 Launch\n\nx\n\n## _Fast_ mode\n\nx\n");
    none("# A\n\n<!-- TODO\n# old\n-->\n\ntext\n\n    TODO code\n    TODO more\n\n`a\nTODO b` and Duran Duran\n");
    has("# A\n\nWrite `<!--` first.\n\nTODO real\n\nThen `-->` last.\n", /"TODO"/); has("# A\n\n```\n<!--\n```\n\nTODO real\n\n```\n-->\n```\n", /"TODO"/);
    has("# A\n\n- item\n\n    TODO in a list\n", /"TODO"/); has("# A\n\n`a` TODO `b`\n", /"TODO"/);
  },
  "open questions and TBD items"() {
    const got = t => openItems(t).map(x => x.kind[0] + ":" + t.slice(x.a, x.b)), is = (t, ...l) => assert.deepStrictEqual(got(t), l, t);
    is("We ship. Who signs off? Fine.", "q:Who signs off?"); is("Budget: TBD\n\n- Host is **to be decided**.\n- plain\n", "t:Budget: TBD", "t:Host is **to be decided**.");
    is("- [ ] Is SSO needed?\n- [x] Done?\n- [ ] plain task\n- ~~Old?~~\n", "q:Is SSO needed?"); is("- A long one that\n  wraps here?\n", "q:A long one that\n  wraps here?");
    is("| Item | Known? |\n|---|---|\n| Cost | TBD |\n| Name | yes |\n| Who? | |\n", "t:| Cost | TBD |", "q:| Who? | |");
    is("`TBD` and TODO.md, [a](http://x/?a) see http://x/?q=1 now\n\n```\nTODO why?\n```\n"); is("<!-- TODO: chart -->\n\n<!-- why? -->\n", "t:TODO: chart"); is("---\nowner: TBD\n---\n\n# A\n", "t:owner: TBD");
    is("# A\n\n## Install how?\n\nRun it.\n\n## And Mac?\n\n## B\n\nx\n", "q:## And Mac?");
    is("## Open questions\n\nPlease answer:\n\n1. Pick a database\n   - Postgres\n2. ~~Old~~\n3. Region\n\n## Done\n\n- no\n", "q:Pick a database", "q:Region");
    is("**Open items:**\n\n- Logo\n\nAfter.\n\n- no\n", "t:Logo"); is("## TBD\n\nThe price\n\n## B\n\nx\n", "t:The price"); is("## Open questions\n\nNone.\n"); is("## TBD\n", "t:## TBD"); is("Cost. TBD.", "t:Cost. TBD."); is("");
    is("Owner: TBD\nLaunch date: TBD\nStatus: Draft\nBudget: TBD\n", "t:Owner: TBD", "t:Launch date: TBD", "t:Budget: TBD"); is("**Owner:** TBD  \n**Date:** TBD\n", "t:**Owner:** TBD", "t:**Date:** TBD"); is("Owner: TBD. Date: TBD.", "t:Owner: TBD.", "t:Date: TBD.");
    for (const t of ["Resolved open questions", "No open questions", "How to open items"]) is("## " + t + "\n\n- x\n"); for (const t of ["TODO list", "To-do list", "TBD items", "Items TBD", "Questions for Sam", "Decisions needed", "Unresolved"]) assert.deepStrictEqual(got("## " + t + "\n\n- x\n").map(x => x.slice(2)), ["x"], t);
    is("**Open question:** region\n", "q:**Open question:** region"); is("|a|b|\n|-|-|\n|x|?|\n", "t:|x|?|"); is("1. \nTBD\n", "t:TBD"); is("Cost is open. TBD. TBC.", "t:Cost is open. TBD. TBC."); is("ok  \nTBD  \nTBD", "t:ok  \nTBD  \nTBD"); is("> Owner: TBD\n> Date: TBD\n", "t:Owner: TBD", "t:Date: TBD"); is("## Open issues\n\n|a|b|\n|-|-|\n|x|Closed|\n|y|Open|\n", "t:|y|Open|");
  },
  "long odd lines stay fast"() {
    const n = 100000, sp = " ".repeat(n), rep = s => s.repeat(n / s.length | 0);
    for (const s of ["# a" + sp + "b", "a" + rep("!?") + "x", rep(".") + "x", "|a|\n|-|\n|" + rep("a?") + "x|", "**a" + sp + "b**", "## Open questions\n\n- a" + sp + "b", sp + "x", rep(">") + "x", rep("]("), "|a|\n|-|\n|" + rep("ab ") + "|", "a" + sp + "TBD x", "a|b\n" + rep("-|") + "x", rep("TBD "), rep("a: TBD\n"), rep("?)"), rep("- TBD\n")]) { const t0 = Date.now(); openItems(s); const ms = Date.now() - t0; assert(ms < 1500, ms + " ms: " + JSON.stringify(s.slice(0, 30))); }
  },
  "comments in the prompt"() {
    const text = "# A\n\nBudget: TBD\n", p = prompt4([{ name: "x.md", text, tags: [{ a: 5, b: 16, quote: "Budget: TBD", kind: "comment", note: "It is 5k" }] }], {});
    assert(/\*\*Comment\*\* \(Line 3, under "A"\)/.test(p) && p.includes("Note: It is 5k") && p.includes("use my comment to settle"));
  },
  "tags follow edits"() {
    const t = { a: 4, b: 7, quote: "two" };
    assert.strictEqual(shift(t, 0, 0, 5).a, 9); assert.strictEqual(shift(t, 7, 7, 3), t); assert.strictEqual(shift(t, 4, 4, 1).a, 5);
    const i = shift(t, 5, 5, 2); assert.deepStrictEqual([i.a, i.b, i.touched], [4, 9, true]);
    assert(shift(t, 3, 8, 1).covered); const l = shift(t, 2, 5, 0); assert.deepStrictEqual([l.a, l.b], [2, 4]);
  },
  "tags found again after outside edits"() {
    const old = "one\nuse at at noon\nend", a = old.indexOf("at at"), t = { a, b: a + 5, quote: "at at", before: before(old, a) };
    assert.strictEqual(reanchor(old, [t])[0].gone, false);
    assert(reanchor("one\nuse at noon\nend and at at two", [t])[0].gone);
    const long = { a: 0, b: 14, quote: "a longer quote", before: "" }, m = reanchor("new line\na longer quote", [long])[0];
    assert.strictEqual(m.a, 9); assert(!m.gone);
  },
  "blank-line notes go by their neighbours"() {
    const base = "# Top\n\nfirst\n\nmiddle text here\n\nlast line\n", a = starts(base)[3], t = { a, b: a, quote: "", ...around(base, a) };
    const line = s => { const r = reanchor(s, [t])[0]; return r.gone ? "gone" : lineAt(starts(s), r.a) + 1; };
    assert.strictEqual(line(base), 4);
    assert.strictEqual(line("# Top\n\nfirst X\n\nmiddle text here\n\nlast X\n"), 4);
    assert.strictEqual(line("new\n\n# Top\n\nfirst X\n\nmiddle text here\n"), 6);
    assert.strictEqual(line("# Top\n\nfirst X\nmiddle text here\n\nlast X\n"), 4); // blank line deleted: right before "middle"
    assert.strictEqual(line("# Top\n\nfirst\n\nmiddle X\n"), 4);
    assert.strictEqual(line("# Top\n\nfirst X\n\nmiddle X\n\nlast line\n"), 4); // both reworded, same layout
    assert.strictEqual(line("# Top\n\nfirst\n\nthe new tip\n\nmiddle text here\n"), "gone"); // done
    assert.strictEqual(line("all\n\nnew\n"), "gone");
    const typed = "# Top\n\nfirst\ntyped words\nmiddle text here\n", b = starts(typed)[3], u = { a: b, b, quote: "", kind: "add", note: "n", ...around(typed, b) };
    const r = reanchor(typed, [u]); assert.strictEqual(r[0].a, b); assert(prompt4([{ name: "x.md", text: typed, tags: r }], {}).includes('Line 4, under "Top")\n   Place: right before "typed words"'));
  },
  "only the parts around each tag"() {
    const far = "filler line\n\n".repeat(200), long = "word ".repeat(100).trim(), text = "# T\n\n" + far + "before\n\n" + long + "\n\nafter\n\n" + far + "|a|b|\n|-|-|\n" + "|1|2|\n".repeat(30) + "|9|\n";
    const tag = (q, o) => ({ a: text.indexOf(q), b: text.indexOf(q) + q.length, quote: q, kind: "fix", note: "", ...o }), a = tag(long), p = prompt4([{ name: "x.md", text, tags: [a] }], {});
    assert(p.length < 2500 && p.includes("before\n\n" + long + "\n\nafter\n")); assert(p.includes("Don't write out the whole file")); assert(!p.includes("All headings")); assert(p.length < prompt4([{ name: "x.md", text, tags: [a] }], { file: "whole" }).length / 2);
    const row = parts(text, [tag("|9|")]); assert.deepStrictEqual(row[0].rows, ["|a|b|", "|-|-|"], "table header"); assert.strictEqual(row[1].rows.length, 14);
    assert.strictEqual(parts(text, [a, tag("after")]).length, 1, "close tags share one part");
    const n = "x".repeat(500) + "\n\nmid\n\n" + "y".repeat(500), m = parts(n, [{ a: 502, b: 505, quote: "mid" }])[0]; assert.deepStrictEqual([m.from, m.to, m.rows[0].length, m.rows[4].length], [0, 4, 206, 206]);
    assert.strictEqual(parts(n, [{ a: 502, b: 505 }, { a: 0, b: 3 }])[0].rows[0].length, 500, "tagged text is never cut");
    const li = ("- " + "z".repeat(300) + "\n").repeat(20), k = 303 * 10, lp = parts(li, [{ a: k, b: k + 5 }])[0]; assert.deepStrictEqual([lp.rows.length, lp.rows[2].length], [5, 302], "long list lines");
    const h = "# A\n\n[x](#zip)\n\nq\n\nq\n\n## Far\n\nz\n"; assert(prompt4([{ name: "h.md", text: h, tags: [{ a: 5, b: 14, quote: "[x](#zip)", kind: "fix", note: "" }] }], {}).includes("All headings in this file:\n```markdown\n# A\n## Far\n```"));
    const show = (x, q) => prompt4([{ name: "h.md", text: x, tags: [{ a: x.indexOf(q), b: x.indexOf(q) + q.length, quote: q, kind: "fix", note: "" }] }], {}), un = "# Top\n\nintro\n\nSetup guide\n===========\n\nbody [x](#setup) here\n\n- item\n---\n\n## Tail\n\nend\n", all = "file:\n```markdown\n# Top\nSetup guide\n===========\n## Tail\n```";
    assert(show(un, "[x](#setup)").includes(all)); assert(show(un, "Setup guide").includes(all)); assert(show(un, "here\n\n- item\n---\n\n## Tail").includes(all)); assert(!show(un, "intro").includes("All headings"));
    const list = x => show("# A\n\n" + x, "# A").split("All headings in this file:\n```markdown\n")[1].split("\n```")[0];
    for (const x of ["|a|b|\n|-|-|\n|1|2|\n---", "- item one\n  wrapped text\n---", "> q\nmore\n---", "<!--\n# hidden\n-->", "<!-- c -->\n---", "p\n\n    code\n---", "***\n---", "___\n---", "text\n***\n---", "```\n# no\n```\n---"]) assert.strictEqual(list(x), "# A", x);
    for (const x of ["Line one\nline two\n---", "`code`\n===", "a | b\n---", "**Bold**\n---"]) assert.strictEqual(list(x), "# A\n" + x);
    const qt = "> | a | b |\n> |---|---|\n" + "> | 1 | 2 |\n".repeat(30) + "> | 9 | 9 |\n"; assert(show(qt, "9 | 9").includes("Lines 1-2:\n```markdown\n> | a | b |"));
    const em = show("a" + "😀".repeat(200) + "\n\nmid" + "😀".repeat(200) + "\n\nb" + "😀".repeat(200), "mid" + "😀".repeat(200)); assert.strictEqual(Buffer.from(em).toString(), em, "no split emoji");
    assert.strictEqual(parts("a\n\n\n\nb", [{ a: 3, b: 3, quote: "" }])[0].rows.length, 5); assert(parts("", [{ a: 0, b: 0, quote: "" }]).length);
  },
  "prompt text"() {
    const text = "# T\n\n## S\n\nbad words\n\n````\n```\n````\n", a = text.indexOf("bad"), d = { name: "x.md", text, tags: [{ a, b: a + 9, quote: "bad words", kind: "rewrite", note: "" }] };
    const p = prompt4([d], { file: "whole", overall: "Be kind" });
    assert(/\*\*Rewrite\*\* \(Line 5, under "S"\)/.test(p)); assert(p.includes("Overall: Be kind")); assert(p.includes("`````markdown\n# T")); assert(p.includes("Rewrite this so it is clearer"));
    const q = prompt4([d], { file: "none" }); assert(!q.includes("Current text")); assert(q.includes("Edit the file directly"));
    d.tags[0].gone = true; assert.strictEqual(prompt4([d], {}), "");
    const ask = prompt4([{ ...d, tags: [{ a, b: a + 9, quote: "bad words", kind: "ask", note: "Why?" }] }], { file: "none" }); assert(ask.startsWith("Please answer")); assert(!/Edit the file/.test(ask));
  }
};
let bad = 0;
for (const [n, f] of Object.entries(T)) try { f(); console.log("ok   " + n); } catch (e) { bad++; console.log("FAIL " + n + "\n" + e.message); }
process.exit(bad ? 1 : 0);
