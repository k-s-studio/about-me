import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, routeOf } from '../src/build.js';
import { fillSlots } from '../src/layout.js';

const LAYOUT = '<html><head></head><body><h1 id="title">x</h1><p id="author">佚名</p><main id="content"><p>預設</p></main></body></html>';

async function site(t, files, options) {
  const root = await mkdtemp(path.join(tmpdir(), 'site-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [name, data] of Object.entries({ 'layouts/default.html': LAYOUT, ...files })) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await writeFile(path.join(root, name), data);
  }
  return build({ root, ...options });
}
const problems = (pattern) => (e) => {
  assert.match(e.message, pattern);
  return true;
};

test('檔案路徑對應網址', () => {
  assert.equal(routeOf('index.md'), '/');
  assert.equal(routeOf('about.md'), '/about/');
  assert.equal(routeOf('blog/index.md'), '/blog/');
  assert.equal(routeOf('blog/2026/文章.md'), '/blog/2026/文章/');
  assert.equal(routeOf('404.md'), '/404.html');
});

test('依 id 填入內容，巢狀同名標籤也能找到正確結尾', () => {
  const { html } = fillSlots('<div id="content" class="a"><div>舊</div></div><div id="x">留</div><!-- <p id="content"> -->', { content: '新$&', x: undefined });
  assert.equal(html, '<div id="content" class="a">新$&</div><div id="x">留</div><!-- <p id="content"> -->');
});

test('連結、圖片與元件都套用 base', async (t) => {
  const { files } = await site(t, {
    'content/index.md': '# 首頁\n\n[a](./blog/文章.md#段落) [b](/blog/文章/) [c](https://x.y) ![p](blog/p.png)\n\n::foo{x="</script>"}',
    'content/blog/文章.md': '[回](../index.md)',
    'content/blog/p.png': 'png',
    'components/foo.js': 'export default () => {}',
    'components/foo.css': '',
  }, { base: '/repo/' });
  const html = files.get('index.html');
  const url = `/repo/blog/${encodeURIComponent('文章')}/`;
  assert.ok(html.includes(`href="${url}#段落"`));
  assert.ok(html.includes(`href="${url}"`));
  assert.ok(html.includes('src="/repo/blog/p.png"'));
  assert.ok(html.includes('href="https://x.y"'));
  assert.ok(html.includes('<h1 id="title">首頁</h1>'));
  assert.ok(html.includes('<p id="author">佚名</p>'));
  assert.ok(html.includes('/repo/components/foo.css') && html.includes('/repo/assets/runtime.js'));
  assert.ok(html.includes('{"x":"\\u003c/script>"}'));
  const other = files.get('blog/文章/index.html');
  assert.ok(other.includes('href="/repo/"') && !other.includes('runtime.js'));
});

test('檔頭欄位填入同名 id，草稿只在預覽時出現', async (t) => {
  const files = { 'content/a.md': '---\ntitle: A\nauthor: 小明 <x>\n---\n內文', 'content/b.md': '---\ndraft: true\n---\n草稿' };
  const live = await site(t, files);
  assert.ok(live.files.get('a/index.html').includes('<p id="author">小明 &lt;x&gt;</p>'));
  assert.ok(!live.files.has('b/index.html'));
  assert.ok((await site(t, files, { drafts: true })).files.has('b/index.html'));
});

test('建置時元件與 data 檔', async (t) => {
  const { files } = await site(t, {
    'content/a.md': '::up{data="./d.txt"}',
    'content/d.txt': 'hi',
    'components/up.build.js': 'export default ({ body, pages }) => body.toUpperCase() + pages.length',
  });
  assert.ok(files.get('a/index.html').includes('<div class="component component-up">HI1</div>'));
  assert.ok(!files.has('components/up.build.js'));
});

test('一次回報所有問題，附檔名與行號', async (t) => {
  await assert.rejects(site(t, {
    'content/a.md': '---\ntitle: A\n---\n\n[x](./no.md)\n\n::nope\n\n[y](/gone/)',
  }), (e) => {
    assert.equal(e.problems.length, 3);
    assert.match(e.message, /content\/a\.md:5 .*no\.md/);
    assert.match(e.message, /content\/a\.md:7 .*nope/);
    assert.match(e.message, /content\/a\.md:9 .*\/gone\//);
    return true;
  });
});

test('缺少 content 區塊、網址重複、layout 不存在都會失敗', async (t) => {
  await assert.rejects(site(t, { 'content/a.md': 'x', 'layouts/default.html': '<body></body>' }), problems(/缺少 id="content"/));
  await assert.rejects(site(t, { 'content/a.md': 'x', 'content/a/index.md': 'y' }), problems(/輸出路徑重複/));
  await assert.rejects(site(t, { 'content/a.md': '---\nlayout: zz\n---\nx' }), problems(/找不到 layouts\/zz\.html/));
});

test('這個 repo 的內容可以建置', async () => {
  const { files } = await build({ root: fileURLToPath(new URL('..', import.meta.url)), base: '/about-me' });
  assert.ok(files.has('index.html') && files.has('404.html'));
});
