import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build, BuildError } from './build.js';
import { serve } from './serve.js';

const describe = (e) =>
  e instanceof BuildError ? `建置失敗，共 ${e.problems.length} 個問題：\n  ${e.problems.join('\n  ')}` : e;

const command = process.argv[2] ?? 'build';
const base = process.env.BASE_PATH ?? '';

try {
  if (command === 'dev') {
    const onBuild = (error) => (error ? console.error(describe(error)) : console.log('已建置'));
    const { url } = await serve({ base, port: Number(process.env.PORT) || 4321, onBuild });
    console.log(`預覽網址：${url}`);
  } else if (command === 'build') {
    const { files, pages } = await build({ base });
    const dist = path.resolve('dist');
    await rm(dist, { recursive: true, force: true, maxRetries: 5 });
    for (const [file, data] of files) {
      const out = path.join(dist, file);
      await mkdir(path.dirname(out), { recursive: true });
      await writeFile(out, data);
    }
    console.log(`完成：${pages.length} 個頁面、${files.size} 個檔案 → dist/`);
  } else {
    throw new Error(`未知的指令：${command}（可用：build、dev）`);
  }
} catch (e) {
  console.error(describe(e));
  process.exitCode = 1;
}
