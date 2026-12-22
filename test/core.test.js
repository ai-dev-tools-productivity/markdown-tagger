// Tests for core.js. Run: node test/core.test.js
const assert = require("assert");
const { check, shift, before, reanchor, prompt4, clean, starts, lineAt, around } = require("../core");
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
  "prompt text"() {
    const text = "# T\n\n## S\n\nbad words\n\n````\n```\n````\n", a = text.indexOf("bad"), d = { name: "x.md", text, tags: [{ a, b: a + 9, quote: "bad words", kind: "rewrite", note: "" }] };
    const p = prompt4([d], { full: true, overall: "Be kind" });
    assert(/\*\*Rewrite\*\* \(Line 5, under "S"\)/.test(p)); assert(p.includes("Overall: Be kind")); assert(p.includes("`````markdown\n# T")); assert(p.includes("Rewrite this so it is clearer"));
    const q = prompt4([d], { full: false }); assert(!q.includes("Current text")); assert(q.includes("Edit the file directly"));
    d.tags[0].gone = true; assert.strictEqual(prompt4([d], {}), "");
    const ask = prompt4([{ ...d, tags: [{ a, b: a + 9, quote: "bad words", kind: "ask", note: "Why?" }] }], { full: false }); assert(ask.startsWith("Please answer")); assert(!/Edit the file/.test(ask));
  }
};
let bad = 0;
for (const [n, f] of Object.entries(T)) try { f(); console.log("ok   " + n); } catch (e) { bad++; console.log("FAIL " + n + "\n" + e.message); }
process.exit(bad ? 1 : 0);
