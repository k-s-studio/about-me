import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { serve } from '../src/serve.js';

test('預覽：存檔重建、回報問題位置、可以完整關閉', { timeout: 15000 }, async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'serve-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
  await mkdir(path.join(root, 'content'));
  await mkdir(path.join(root, 'layouts'));
  await writeFile(path.join(root, 'layouts/default.html'), '<body><main id="content"></main></body>');
  const write = (text) => writeFile(path.join(root, 'content/a.md'), text);
  await write('第一版');

  let notify = () => {};
  const until = (check) => new Promise((resolve) => (notify = (e) => check(e) && resolve(e)));
  const preview = await serve({ root, onBuild: (e) => notify(e) });
  const page = async () => (await fetch(`${preview.url}a/`)).text();
  assert.match(await page(), /第一版/);

  const events = await fetch(new URL('/__events', preview.url)); // 模擬開著的預覽頁

  let next = until((e) => e);
  await write('文字\n\n::nope');
  const [problem] = (await next).problems;
  assert.deepEqual([problem.file, problem.line], ['content/a.md', 3]);
  assert.match(await page(), /第一版/, '建置失敗時保留上一版');

  next = until((e) => !e);
  await write('第二版');
  await next;
  assert.match(await page(), /第二版/);

  await preview.close();
  await assert.rejects(events.text());
  await assert.rejects(page());
});
