// 把 content/ + layouts/ + components/ + public/ 組成一份「輸出路徑 → 內容」的 Map。
// 這裡不寫檔：正式建置把 Map 寫進 dist/，開發伺服器直接從記憶體提供。
import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createMarkdown, escapeHtml } from './markdown.js';
import { parseFrontMatter } from './frontmatter.js';
import { collectIds, expandIncludes, fillSlots, fillVars } from './layout.js';

const RUNTIME = new URL('./runtime.js', import.meta.url);

/** 一個建置問題。file 相對於專案根目錄；印成文字時是「檔名:行號  訊息」。 */
class Problem {
  constructor(message, file, line) {
    Object.assign(this, { message, file, line });
  }
  toString() {
    return `${this.file ? `${this.file}${this.line ? `:${this.line}` : ''}  ` : ''}${this.message}`;
  }
}

export class BuildError extends Error {
  constructor(problems) {
    super(problems.join('\n'));
    this.problems = problems;
  }
}

async function walk(dir) {
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).replaceAll('\\', '/'))
    .sort();
}

// 帶上修改時間當查詢字串，開發時改了設定或元件才不會拿到 Node 的模組快取。
const importFresh = async (file) =>
  (await import(`${pathToFileURL(file)}?v=${(await stat(file)).mtimeMs}`)).default;

/** blog/index.md → /blog/，blog/hello.md → /blog/hello/，404.md → /404.html */
export function routeOf(source) {
  if (source === '404.md') return '/404.html';
  const parts = source.replace(/\.md$/, '').split('/');
  if (parts.at(-1) === 'index') parts.pop();
  return parts.length ? `/${parts.join('/')}/` : '/';
}

export function normalizeBase(base = '') {
  const trimmed = base.replace(/^\/+|\/+$/g, '');
  return trimmed ? `/${trimmed}` : '';
}

const byOrder = (a, b) => a.order - b.order || a.title.localeCompare(b.title, 'zh-Hant');

export async function build({ root = process.cwd(), base = '', drafts = false } = {}) {
  base = normalizeBase(base);
  const dir = (name) => path.join(root, name);
  const problems = [];
  const report = (source, line, message) => problems.push(new Problem(message, `content/${source}`, line));
  const files = new Map();
  const add = (out, data, from) => {
    if (files.has(out)) problems.push(new Problem(`輸出路徑重複：/${out}`, from));
    files.set(out, data);
  };

  const configFile = dir('site.config.js');
  const config = {
    title: 'My site',
    lang: 'zh-Hant',
    defaultLayout: 'default',
    ...(existsSync(configFile) ? await importFresh(configFile) : {}),
  };
  const markdown = createMarkdown(config.markdown);

  // ── 元件 ──
  const componentFiles = await walk(dir('components'));
  const components = new Map();
  for (const file of componentFiles) {
    const m = file.match(/^([a-z][a-z0-9-]*)(\.build)?\.(js|css)$/);
    if (!m) continue;
    const entry = components.get(m[1]) ?? {};
    entry[m[2] ? 'build' : m[3]] = file;
    components.set(m[1], entry);
  }
  for (const entry of components.values()) {
    if (entry.build) entry.render = await importFresh(path.join(dir('components'), entry.build));
  }

  // ── layout ──
  const layouts = new Map();
  const loadPart = (file) => {
    const full = path.join(dir('layouts'), file);
    if (!existsSync(full)) throw new Error(`找不到 layouts/${file}`);
    return readFileSync(full, 'utf8');
  };
  const getLayout = (name) => {
    if (!layouts.has(name)) {
      const html = expandIncludes(loadPart(`${name}.html`), loadPart);
      layouts.set(name, { html, ids: collectIds(html) });
    }
    return layouts.get(name);
  };

  // ── 第一輪：解析所有文件，先知道全站有哪些頁面 ──
  const pages = [];
  for (const file of await walk(dir('content'))) {
    const full = path.join(dir('content'), file);
    if (!file.endsWith('.md')) {
      add(file, await readFile(full), `content/${file}`);
      continue;
    }
    try {
      const { data, body, firstLine } = parseFrontMatter(await readFile(full, 'utf8'));
      if (data.draft === true && !drafts) continue;
      const layout = getLayout(data.layout || config.defaultLayout);
      const { nodes, headings } = markdown.parse(body, { firstLine, reservedIds: layout.ids });

      // 開頭的「# 標題」當作頁面標題；layout 有 id="title" 時就不在內文重複一次。
      const h1 = nodes[0]?.type === 'heading' && nodes[0].level === 1 ? nodes[0] : null;
      const title = String(data.title || h1?.label || path.posix.basename(file, '.md'));
      if (h1 && h1.label === title && layout.ids.includes('title')) nodes.shift();

      const route = routeOf(file);
      pages.push({
        source: file, route, url: encodeURI(base + route), title, data, layout, nodes, headings,
        date: data.date ? String(data.date) : '',
        description: data.description ? String(data.description) : '',
        tags: [data.tags ?? []].flat().filter(Boolean).map(String),
        order: data.order === undefined ? Infinity : Number(data.order),
      });
    } catch (e) {
      report(file, e.line, e.message);
    }
  }
  // Infinity - Infinity 是 NaN，所以改用大數字當作「沒指定順序」。
  for (const p of pages) if (!Number.isFinite(p.order)) p.order = 1e9;
  pages.sort(byOrder);
  const bySource = new Map(pages.map((p) => [p.source, p]));

  // ── 連結：相對路徑以 .md 檔案的位置為準，並補上 base ──
  const links = [];
  const resolveUrl = (page) => (href, kind, line) => {
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#|$)/i.test(href)) return href;
    const [, rawPath, tail] = href.match(/^([^?#]*)(.*)$/);
    if (!rawPath) return href;
    let target;
    try { target = decodeURIComponent(rawPath); } catch { target = rawPath; }
    target = path.posix.join('/', target.startsWith('/') ? '' : path.posix.dirname(page.source), target);
    if (target.endsWith('.md')) {
      const linked = bySource.get(target.slice(1));
      if (linked) return linked.url + tail;
      report(page.source, line, `連結的文件不存在：${href}`);
      return href;
    }
    links.push({ page, line, href, target });
    return encodeURI(base + target) + tail;
  };

  // ── 第二輪：輸出 HTML ──
  const site = { ...config, base, pages };
  for (const page of pages) {
    const used = new Set();
    const url = resolveUrl(page);
    const renderComponent = (node) => {
      const entry = components.get(node.name);
      if (!entry || !(entry.js || entry.build)) {
        const known = [...components.keys()].join('、') || '（無）';
        report(page.source, node.line, `沒有名為 ${node.name} 的元件。可用的元件：${known}`);
        return '';
      }
      used.add(node.name);
      const { data: dataFile, ...props } = node.props;
      let body = node.body;
      if (typeof dataFile === 'string') {
        const rel = dataFile.startsWith('/') ? dataFile : path.posix.join('/', path.posix.dirname(page.source), dataFile);
        const full = path.join(dir('content'), rel);
        if (existsSync(full)) body = readFileSync(full, 'utf8');
        else report(page.source, node.line, `資料檔不存在：${dataFile}`);
      }
      let inner = '';
      try {
        if (entry.render) inner = entry.render({ props, body, page, pages, site, escape: escapeHtml }) ?? '';
      } catch (e) {
        report(page.source, node.line, `元件 ${node.name} 執行失敗：${e.message}`);
      }
      if (!entry.js) return `<div class="component component-${node.name}">${inner}</div>`;
      const payload = JSON.stringify({ props, body }).replaceAll('<', '\\u003c');
      return `<div class="component component-${node.name}" data-component="${node.name}"><script type="application/json">${payload}</script>${inner}</div>`;
    };

    try {
      const content = markdown.render(page.nodes, { url, component: renderComponent });
      const custom = Object.fromEntries(
        Object.entries(config.slots ?? {}).map(([id, render]) => [id, render({ page, pages, site, escape: escapeHtml })]),
      );
      const text = (v) => (v === undefined || v === '' ? undefined : escapeHtml([v].flat().join('、')));
      const { layout: _l, draft: _d, order: _o, ...data } = page.data;
      const slots = {
        ...Object.fromEntries(Object.entries(data).map(([k, v]) => [k, text(v)])),
        date: page.date ? `<time datetime="${escapeHtml(page.date)}">${escapeHtml(page.date)}</time>` : undefined,
        tags: page.tags.length ? `<ul>${page.tags.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>` : undefined,
        toc: renderToc(page.headings),
        nav: renderNav(pages, page),
        ...custom,
        title: escapeHtml(page.title),
        content,
      };
      const vars = {
        ...data,
        title: page.title,
        pageTitle: page.route === '/' ? config.title : `${page.title} · ${config.title}`,
        siteTitle: config.title,
        description: page.description || config.description,
        lang: config.lang,
        layout: page.data.layout || config.defaultLayout,
        url: page.url,
        base,
      };
      const css = [...used].filter((n) => components.get(n).css)
        .map((n) => `<link rel="stylesheet" href="${base}/components/${n}.css">\n`).join('');
      const js = [...used].some((n) => components.get(n).js)
        ? `<script type="module" src="${base}/assets/runtime.js"></script>\n` : '';
      const shell = fillVars(page.layout.html, vars)
        .replace(/<\/head>/i, (m) => css + m)
        .replace(/<\/body>(?![\s\S]*<\/body>)/i, (m) => js + m);
      const { html, filled } = fillSlots(shell, slots);
      if (!filled.has('content')) throw new Error(`layout「${vars.layout}」缺少 id="content" 的元素`);
      add(page.route.endsWith('/') ? `${page.route.slice(1)}index.html` : page.route.slice(1), html, `content/${page.source}`);
    } catch (e) {
      report(page.source, e.line, e.message);
    }
  }

  // ── 靜態檔 ──
  for (const file of await walk(dir('public'))) add(file, await readFile(path.join(dir('public'), file)), `public/${file}`);
  for (const file of componentFiles) {
    if (!file.endsWith('.build.js')) add(`components/${file}`, await readFile(path.join(dir('components'), file)), `components/${file}`);
  }
  add('assets/runtime.js', await readFile(RUNTIME), 'src/runtime.js');

  // 所有輸出都確定之後，才能判斷站內連結是否有效。
  for (const { page, line, href, target } of links) {
    const key = target.slice(1);
    const index = key && !key.endsWith('/') ? `${key}/index.html` : `${key}index.html`;
    if (!files.has(key) && !files.has(index)) report(page.source, line, `站內連結失效：${href}`);
  }

  if (problems.length) throw new BuildError(problems);
  return { files, pages, base };
}

function renderToc(headings) {
  const items = headings.filter((h) => h.level === 2 || h.level === 3);
  if (!items.length) return '';
  return `<ul>${items
    .map((h) => `<li class="toc-${h.level}"><a href="#${encodeURIComponent(h.id)}">${escapeHtml(h.label)}</a></li>`)
    .join('')}</ul>`;
}

// 導覽列：第一層的頁面（about.md、blog/index.md …）。檔頭寫 nav: false 可排除。
function renderNav(pages, current) {
  const items = pages.filter((p) => /^\/[^/]+\/$/.test(p.route) && p.data.nav !== false);
  return `<ul>${items
    .map((p) => {
      const here = p === current ? ' aria-current="page"' : current.route.startsWith(p.route) ? ' aria-current="true"' : '';
      return `<li><a href="${p.url}"${here}>${escapeHtml(p.title)}</a></li>`;
    })
    .join('')}</ul>`;
}
