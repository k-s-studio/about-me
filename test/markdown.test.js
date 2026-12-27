import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarkdown, parseProps } from '../src/markdown.js';

const md = createMarkdown();
const html = (s, env) => md.render(md.parse(s).nodes, env);
const inline = (s) => html(s).replace(/^<p>|<\/p>$/g, '');

const INLINE = {
  '**粗**和*斜*': '<strong>粗</strong>和<em>斜</em>',
  '這是**「重點」**很重要': '這是<strong>「重點」</strong>很重要',
  '***both***': '<em><strong>both</strong></em>',
  '***a** b*': '<em><strong>a</strong> b</em>',
  '***a* b**': '<strong><em>a</em> b</strong>',
  '**a *b***': '<strong>a <em>b</em></strong>',
  '*a **b***': '<em>a <strong>b</strong></em>',
  '2 * 3 * 4': '2 * 3 * 4',
  'snake_case_name': 'snake_case_name',
  '**沒關': '**沒關',
  '~~刪~~ ==標==': '<del>刪</del> <mark>標</mark>',
  '`a < b` `` ` ``': '<code>a &lt; b</code> <code>`</code>',
  '\\*不是斜體\\*': '*不是斜體*',
  'a < b & c &copy;': 'a &lt; b &amp; c &copy;',
  '[文字](https://a.b/c_(d) "標題")': '<a href="https://a.b/c_(d)" title="標題">文字</a>',
  '[**粗** `]`](/x)': '<a href="/x"><strong>粗</strong> <code>]</code></a>',
  '![圖](a.png)': '<img src="a.png" alt="圖" loading="lazy">',
  '看https://a.b/c。好': '看<a href="https://a.b/c">https://a.b/c</a>。好',
  '（https://a.b/c）': '（<a href="https://a.b/c">https://a.b/c</a>）',
  '中文\n換行': '中文換行',
  'two\nwords': 'two\nwords',
  '上  \n下': '上<br>\n下',
  '<kbd>A</kbd> x': '<kbd>A</kbd> x',
};
for (const [source, expected] of Object.entries(INLINE)) {
  test(`行內：${JSON.stringify(source)}`, () => assert.equal(inline(source), expected));
}

test('標題 id 保留中文、避開重複與保留字', () => {
  const { headings } = md.parse('## 標題 A！\n## 標題 A\n## Content\n## 自訂 {#my-id}\n## C#', { reservedIds: ['content'] });
  assert.deepEqual(headings.map((h) => h.id), ['標題-a', '標題-a-1', 'content-1', 'my-id', 'c']);
  assert.equal(headings[4].label, 'C#');
});

test('#標籤 不是標題', () => assert.equal(html('#tag'), '<p>#tag</p>'));

test('巢狀清單、起始編號與待辦', () => {
  const [list] = md.parse('3. a\n  - b\n    - c\n4. d').nodes;
  assert.equal(list.start, 3);
  assert.equal(list.items.length, 2);
  assert.equal(list.items[0].children[1].items[0].children[1].type, 'list');
  assert.match(html('- [x] 完成\n- [ ] 未完'), /checked> 完成<\/li>\n<li class="task"><input type="checkbox" disabled> 未完/);
});

test('清單項目之間有空行時使用段落', () => {
  assert.match(html('- a\n\n- b'), /<li><p>a<\/p><\/li>/);
  assert.match(html('- a\n- b'), /<li>a<\/li>/);
});

test('清單內的程式碼區塊', () => {
  assert.match(html('1. a\n\n   ```js\n   x\n     y\n   ```\n2. b'), /<pre data-lang="js"><code class="language-js">x\n {2}y\n<\/code><\/pre>/);
});

test('句中以數字開頭的行不會變成清單', () => assert.equal(html('發表於\n2026. 之後'), '<p>發表於\n2026. 之後</p>'));

test('表格對齊與跳脫的直線', () => {
  const out = html('| a | b |\n|:-:|--:|\n| 1 \\| 2 | `x` |');
  assert.match(out, /<th style="text-align:center">a<\/th>/);
  assert.match(out, /<td style="text-align:center">1 \| 2<\/td><td style="text-align:right"><code>x<\/code><\/td>/);
});

test('引用與提示框', () => {
  assert.equal(html('> a\n> > b'), '<blockquote>\n<p>a</p>\n<blockquote>\n<p>b</p>\n</blockquote>\n</blockquote>');
  assert.match(html('> [!WARNING]\n> 小心'), /alert-warning/);
});

test('原始 HTML 區塊原樣輸出，中間空行可夾 Markdown', () => {
  assert.equal(html('<details>\n\n**a**\n\n</details>'), '<details>\n<p><strong>a</strong></p>\n</details>');
  assert.equal(html('<script>\n\nlet a = "*b*"\n</script>'), '<script>\n\nlet a = "*b*"\n</script>');
});

test('元件標記帶入參數、內文與行號', () => {
  const { nodes } = md.parse('文字\n::foo{a=1 b="2" c d=false}\n:::bar\nx,**y**\n\n:::', { firstLine: 5 });
  assert.deepEqual(nodes[1], { type: 'component', name: 'foo', props: { a: 1, b: '2', c: true, d: false }, body: '', line: 6 });
  assert.equal(nodes[2].body, 'x,**y**\n');
});

test('程式碼區塊裡的元件標記不會被執行', () => {
  assert.deepEqual(md.parse('```\n::foo\n```').nodes.map((n) => n.type), ['code']);
});

test('元件標記寫錯時回報行號', () => {
  assert.throws(() => md.parse('a\n\n:::foo\nx'), (e) => e.line === 3 && /結尾/.test(e.message));
  assert.throws(() => md.parse('::foo{a="1'), /格式錯誤/);
  assert.throws(() => parseProps('a="1'), /看不懂/);
});

test('可以從外部擴充區塊、行內與輸出', () => {
  const custom = createMarkdown({
    blocks: [{ name: 'shout', test: (l, i) => l[i].s.startsWith('!!! '), parse: (l, i) => ({ node: { type: 'shout', text: l[i].s.slice(4) }, next: i + 1 }) }],
    inlines: [{ pattern: /:smile:/y, render: () => '😄' }],
    renderers: { shout: (n, ctx) => `<b>${ctx.inline(n.text)}</b>`, hr: () => '<hr class="x">' },
  });
  assert.equal(custom.render(custom.parse('a\n!!! hi :smile:\n\n---').nodes), '<p>a</p>\n<b>hi 😄</b>\n<hr class="x">');
});
