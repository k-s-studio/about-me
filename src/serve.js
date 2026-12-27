// 本機預覽：從記憶體提供網站，存檔後自動重建並重新整理瀏覽器。
import { createServer } from 'node:http';
import { existsSync, watch } from 'node:fs';
import path from 'node:path';
import { build, BuildError, normalizeBase } from './build.js';
import { escapeHtml } from './markdown.js';

const TYPES = {
  html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json',
  csv: 'text/csv', txt: 'text/plain', xml: 'application/xml', svg: 'image/svg+xml', png: 'image/png',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  ico: 'image/x-icon', woff2: 'font/woff2', pdf: 'application/pdf', mp4: 'video/mp4',
};

const RELOAD = `<script>{
  const events = new EventSource('/__events');
  events.addEventListener('reload', () => location.reload());
  events.addEventListener('problem', (e) => {
    const box = document.getElementById('__problem') ?? document.body.appendChild(document.createElement('pre'));
    box.id = '__problem';
    box.style.cssText = 'position:fixed;inset:auto 0 0;margin:0;padding:16px 20px;background:#7a1022;color:#fff;font:14px/1.6 monospace;white-space:pre-wrap;z-index:9999;max-height:50vh;overflow:auto';
    box.textContent = JSON.parse(e.data);
  });
}</script>`;

export async function serve({ root = process.cwd(), base = '', port }) {
  base = normalizeBase(base);
  let files = new Map();
  let problem = null;
  const clients = new Set();
  const send = (res, event, data = '') => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  async function rebuild() {
    const start = performance.now();
    try {
      files = (await build({ root, base, drafts: true })).files;
      problem = null;
      console.log(`已建置（${Math.round(performance.now() - start)} ms）`);
      clients.forEach((c) => send(c, 'reload'));
    } catch (e) {
      problem = e instanceof BuildError ? e.message : e.stack;
      console.error(`建置失敗：\n${problem}`);
      clients.forEach((c) => send(c, 'problem', problem));
    }
  }

  // 連續存檔時只重建一次；重建途中又有變更就再跑一輪。
  let timer;
  let queue = Promise.resolve();
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => (queue = queue.then(rebuild)), 80);
  };

  await rebuild();
  for (const name of ['content', 'layouts', 'components', 'public']) {
    const dir = path.join(root, name);
    if (existsSync(dir)) watch(dir, { recursive: true }, schedule);
  }
  watch(root, (_, file) => file === 'site.config.js' && schedule());

  const server = createServer((req, res) => {
    const reply = (status, type, body) => {
      res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' });
      res.end(type === 'text/html' ? String(body).replace(/(?=<\/body>(?![\s\S]*<\/body>))|$/, () => RELOAD) : body);
    };
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { return reply(400, 'text/plain', 'Bad request'); }

    if (pathname === '/__events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      res.write('retry: 500\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      if (problem) send(res, 'problem', problem);
      return;
    }
    if (!files.size) return reply(500, 'text/html', `<!doctype html><meta charset="utf-8"><body><pre>${escapeHtml(problem ?? '')}</pre></body>`);
    if (base && !pathname.startsWith(`${base}/`)) {
      res.writeHead(302, { location: `${base}/` });
      return res.end();
    }

    const key = pathname.slice(base.length + 1);
    const file = !key || key.endsWith('/') ? `${key}index.html` : key;
    if (files.has(file)) return reply(200, TYPES[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream', files.get(file));
    if (files.has(`${key}/index.html`)) {
      res.writeHead(301, { location: encodeURI(`${pathname}/`) }); // 與 GitHub Pages 的行為一致
      return res.end();
    }
    reply(404, 'text/html', files.get('404.html') ?? '<!doctype html><body>404</body>');
  });

  await new Promise((resolve, reject) => {
    server.once('error', (e) => reject(e.code === 'EADDRINUSE' ? new Error(`連接埠 ${port} 已被占用，請改用環境變數 PORT 指定其他連接埠`) : e));
    server.listen(port, 'localhost', resolve);
  });
  console.log(`預覽網址：http://localhost:${port}${base}/`);
}
