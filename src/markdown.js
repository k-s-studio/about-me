// 自訂 Markdown 解析器：文字 → 節點樹（parse）→ HTML（render）。
//
// 區塊規則的形狀：{ name, test(lines, i), parse(lines, i, ctx) → { node, next } }
//   lines 是 { s: 該行文字, n: 原始檔行號 } 的陣列，next 是下一個要處理的索引。
// 行內規則的形狀：{ pattern: 帶 y 旗標的正規式, render(match, ctx) → HTML }
// 兩者都能從 site.config.js 的 markdown.blocks / markdown.inlines 擴充。

export class SourceError extends Error {
  constructor(message, line) {
    super(message);
    this.line = line;
  }
}

export const escapeHtml = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const plainText = (html) =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"' })[e]);

// ── 縮排工具（tab 對齊到 4 的倍數）────────────────────────

function indentOf(s) {
  let col = 0;
  for (const c of s) {
    if (c === ' ') col++;
    else if (c === '\t') col += 4 - (col % 4);
    else break;
  }
  return col;
}

function stripIndent(s, max) {
  let col = 0;
  let i = 0;
  while (i < s.length && col < max && (s[i] === ' ' || s[i] === '\t')) {
    col += s[i] === '\t' ? 4 - (col % 4) : 1;
    i++;
  }
  return ' '.repeat(Math.max(0, col - max)) + s.slice(i);
}

const isBlank = (s) => !s.trim();

// ── 區塊規則 ─────────────────────────────────────────────

const FENCE = /^( {0,3})(`{3,}|~{3,})\s*([^`]*)$/;
const fence = {
  name: 'code',
  test: (lines, i) => FENCE.test(lines[i].s),
  parse(lines, i) {
    const [, pad, mark, info] = lines[i].s.match(FENCE);
    const close = new RegExp(`^ {0,3}${mark[0]}{${mark.length},}\\s*$`);
    const body = [];
    let j = i + 1;
    while (j < lines.length && !close.test(lines[j].s)) body.push(stripIndent(lines[j++].s, pad.length));
    return { node: { type: 'code', lang: info.trim().split(/\s+/)[0], text: body.join('\n') }, next: j + 1 };
  },
};

// ::name{props}            單行元件
// :::name{props} … :::     帶內文的元件（內文原封不動交給元件，不當 Markdown 解析）
const COMPONENT = /^ {0,3}(:{2,3})([a-z][a-z0-9-]*)(?:\{(.*)\})?\s*$/;
const component = {
  name: 'component',
  test: (lines, i) => /^ {0,3}:{2,3}[a-z]/.test(lines[i].s),
  parse(lines, i) {
    const { s, n } = lines[i];
    const m = s.match(COMPONENT);
    if (!m) throw new SourceError(`元件標記格式錯誤：${s.trim()}（正確寫法：::name{key="value"}）`, n);
    const node = { type: 'component', name: m[2], props: parseProps(m[3] ?? '', n), body: '' };
    if (m[1] === '::') return { node, next: i + 1 };
    let j = i + 1;
    while (j < lines.length && !/^ {0,3}:::\s*$/.test(lines[j].s)) j++;
    if (j === lines.length) throw new SourceError(`元件 :::${m[2]} 沒有用 ::: 結尾`, n);
    node.body = lines.slice(i + 1, j).map((l) => l.s).join('\n');
    return { node, next: j + 1 };
  },
};

// 有引號一律是字串；沒引號的 true / false / 數字會轉型；只有名稱等於 true。
export function parseProps(src, line) {
  const props = {};
  const re = /\s*([A-Za-z_][\w-]*)(?:=(?:"([^"]*)"|'([^']*)'|([^\s"'{}]+)))?(?=\s|$)/y;
  while (src.slice(re.lastIndex).trim()) {
    const at = re.lastIndex;
    const m = re.exec(src);
    if (!m) throw new SourceError(`看不懂的元件參數：${src.slice(at).trim()}`, line);
    const [, key, dq, sq, bare] = m;
    if (dq !== undefined || sq !== undefined) props[key] = dq ?? sq;
    else if (bare === undefined || bare === 'true') props[key] = true;
    else if (bare === 'false') props[key] = false;
    else props[key] = Number.isNaN(Number(bare)) ? bare : Number(bare);
  }
  return props;
}

const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*?))??(?:\s+#+)?\s*$/;
const heading = {
  name: 'heading',
  test: (lines, i) => HEADING.test(lines[i].s),
  parse(lines, i, ctx) {
    const [, marks, raw = ''] = lines[i].s.match(HEADING);
    const custom = raw.match(/^(.*?)\s*\{#([\w-]+)\}$/);
    const text = custom ? custom[1] : raw;
    const label = plainText(ctx.inline(text));
    const node = { type: 'heading', level: marks.length, text, label, id: ctx.uniqueId(custom?.[2] ?? slugify(label)) };
    ctx.headings.push(node);
    return { node, next: i + 1 };
  },
};

const slugify = (s) =>
  s.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s+/g, '-') || 'section';

const HR = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const hr = {
  name: 'hr',
  test: (lines, i) => HR.test(lines[i].s),
  parse: (lines, i) => ({ node: { type: 'hr' }, next: i + 1 }),
};

// 原始 HTML：pre/script/style/svg/註解讀到結尾標籤為止，其餘讀到空行為止。
const HTML_RAW = /^ {0,3}<(?:(pre|script|style|svg|textarea)\b|(!--))/i;
const HTML_BLOCK =
  /^ {0,3}<\/?(?:address|article|aside|audio|blockquote|canvas|center|dd|details|dialog|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|iframe|li|main|nav|ol|p|section|summary|table|tbody|td|tfoot|th|thead|tr|ul|video)\b/i;
const html = {
  name: 'html',
  test: (lines, i) => HTML_RAW.test(lines[i].s) || HTML_BLOCK.test(lines[i].s),
  parse(lines, i) {
    const raw = lines[i].s.match(HTML_RAW);
    let j = i;
    if (raw) {
      const end = raw[2] ? '-->' : `</${raw[1].toLowerCase()}>`;
      while (j < lines.length - 1 && !lines[j].s.toLowerCase().includes(end)) j++;
      j++;
    } else {
      while (j < lines.length && !isBlank(lines[j].s)) j++;
    }
    return { node: { type: 'html', html: lines.slice(i, j).map((l) => l.s).join('\n') }, next: j };
  },
};

const QUOTE = /^ {0,3}> ?/;
const quote = {
  name: 'quote',
  test: (lines, i) => QUOTE.test(lines[i].s),
  parse(lines, i, ctx) {
    const inner = [];
    let j = i;
    for (; j < lines.length; j++) {
      const { s, n } = lines[j];
      if (QUOTE.test(s)) inner.push({ s: s.replace(QUOTE, ''), n });
      else if (!isBlank(s) && !isBlank(inner.at(-1).s) && !ctx.startsBlock(lines, j)) inner.push({ s, n });
      else break;
    }
    const alert = inner[0].s.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i);
    if (alert) inner.shift();
    return {
      node: { type: 'quote', alert: alert?.[1].toLowerCase(), children: ctx.parseBlocks(inner) },
      next: j,
    };
  },
};

const ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])(?:([ \t]+)(.*))?$/;
const list = {
  name: 'list',
  test: (lines, i) => ITEM.test(lines[i].s),
  // 段落中間只有「- 文字」或「1. 文字」能開新清單，避免「2026. 」這類句子被誤判。
  interrupts(lines, i) {
    const m = lines[i].s.match(ITEM);
    return Boolean(m && m[4]?.trim() && (!/\d/.test(m[2]) || parseInt(m[2]) === 1));
  },
  parse(lines, i, ctx) {
    const kind = (marker) => marker.at(-1);
    const first = lines[i].s.match(ITEM)[2];
    const items = [];
    let loose = false;
    let blank = false;
    let j = i;
    while (j < lines.length) {
      const m = lines[j].s.match(ITEM);
      if (!m || kind(m[2]) !== kind(first) || HR.test(lines[j].s)) break;
      if (items.length && blank) loose = true;

      const [, pad, marker, gap = ' ', rest = ''] = m;
      const gapWidth = gap.length > 4 ? 1 : gap.length;
      const contentCol = pad.length + marker.length + gapWidth;
      // 縮排 2 格就算巢狀（CommonMark 對「1. 」要求 3 格，太容易踩雷）。
      const minCol = Math.min(contentCol, pad.length + 2);
      const task = rest.match(/^\[([ xX])\]\s+(.*)$/);
      const inner = [{ s: gap.slice(gapWidth) + (task ? task[2] : rest), n: lines[j].n }];
      blank = false;
      let strip = null; // 以第一個續行的縮排為準，才不會破壞更深層的相對縮排
      for (j++; j < lines.length; j++) {
        const { s, n } = lines[j];
        if (isBlank(s)) {
          blank = true;
          inner.push({ s: '', n });
          continue;
        }
        const lazy = !blank && !isBlank(inner.at(-1).s) && !ctx.startsBlock(lines, j);
        const indent = indentOf(s);
        if (indent < minCol && !lazy) break;
        if (indent >= minCol) strip ??= Math.min(contentCol, indent);
        inner.push({ s: stripIndent(s, strip ?? contentCol), n });
        blank = false;
      }
      const children = ctx.parseBlocks(inner);
      if (children.filter((c) => c.type === 'paragraph').length > 1) loose = true;
      items.push({ checked: task ? task[1] !== ' ' : null, children });
    }
    const ordered = /\d/.test(first);
    return { node: { type: 'list', ordered, start: ordered ? parseInt(first) : 1, loose, items }, next: j };
  },
};

const TABLE_RULE = /^ {0,3}\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const splitRow = (s) =>
  s
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replace(/\\\|/g, '|'));
const table = {
  name: 'table',
  test(lines, i) {
    const next = lines[i + 1]?.s;
    return Boolean(
      lines[i].s.includes('|') && next?.includes('|') && TABLE_RULE.test(next) &&
        splitRow(lines[i].s).length === splitRow(next).length,
    );
  },
  parse(lines, i) {
    const head = splitRow(lines[i].s);
    const align = splitRow(lines[i + 1].s).map((c) =>
      c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : c.startsWith(':') ? 'left' : null,
    );
    const rows = [];
    let j = i + 2;
    while (j < lines.length && lines[j].s.includes('|')) {
      const cells = splitRow(lines[j++].s);
      rows.push(head.map((_, c) => cells[c] ?? ''));
    }
    return { node: { type: 'table', head, align, rows }, next: j };
  },
};

const paragraph = {
  name: 'paragraph',
  test: () => true,
  parse(lines, i, ctx) {
    let j = i + 1;
    while (j < lines.length && !isBlank(lines[j].s) && !ctx.interrupts(lines, j)) j++;
    const text = lines.slice(i, j).map((l) => l.s.trimStart()).join('\n').trimEnd();
    return { node: { type: 'paragraph', text }, next: j };
  },
};

const BLOCKS = [fence, component, heading, hr, html, quote, list, table];

// ── 行內解析 ─────────────────────────────────────────────

const runLength = (s, i) => {
  let j = i;
  while (s[j] === s[i]) j++;
  return j - i;
};

function codeSpan(s, i) {
  const n = runLength(s, i);
  for (let j = i + n; j < s.length; ) {
    if (s[j] !== '`') { j++; continue; }
    const m = runLength(s, j);
    if (m === n) return { text: s.slice(i + n, j), next: j + m };
    j += m;
  }
  return null;
}

const isWord = (c) => c !== undefined && /[A-Za-z0-9]/.test(c);

// 找強調的結尾。規則比 CommonMark 寬：只要求內側不是空白，
// 所以 **「重點」**很 這種緊鄰中文標點的寫法也能正確變粗體。
function findClose(s, from, ch, size) {
  for (let i = from; i < s.length; ) {
    if (s[i] === '\\') { i += 2; continue; }
    if (s[i] === '`') { i = codeSpan(s, i)?.next ?? i + runLength(s, i); continue; }
    if (s[i] !== ch) { i++; continue; }
    const n = runLength(s, i);
    let at = -1;
    if (ch === '~' || ch === '=') at = n === 2 ? i : -1;
    else if (n >= size && !(size === 1 && n === 2)) at = i + n - size;
    if (at >= 0 && i > from && !/\s/.test(s[i - 1]) && !(ch === '_' && isWord(s[i + n]))) return at;
    i += n;
  }
  return -1;
}

function findBracket(s, i) {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === '\\') j++;
    else if (s[j] === '`') j = (codeSpan(s, j)?.next ?? j + runLength(s, j)) - 1;
    else if (s[j] === '[') depth++;
    else if (s[j] === ']' && --depth === 0) return j;
  }
  return -1;
}

// 解析 [文字](網址 "標題")，網址可含成對括號；有空白時用 <…> 包起來。
const LINK_TAIL = /\(\s*(?:<([^<>\n]*)>|((?:\\.|[^\s()\\]|\((?:\\.|[^\s()\\])*\))*))(?:\s+(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'))?\s*\)/y;
function linkAt(s, i) {
  const end = findBracket(s, i);
  if (end < 0) return null;
  LINK_TAIL.lastIndex = end + 1;
  const m = LINK_TAIL.exec(s);
  if (!m) return null;
  const unescape = (t) => t?.replace(/\\([!-/:-@[-`{-~])/g, '$1');
  return {
    label: s.slice(i + 1, end),
    href: unescape(m[1] ?? m[2]),
    title: unescape(m[3] ?? m[4]),
    next: LINK_TAIL.lastIndex,
  };
}

const CJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const INLINE_HTML = /<(?:!--[\s\S]*?--|\/?[A-Za-z][\w-]*(?:"[^"]*"|'[^']*'|[^'"<>])*)>/y;
const AUTOLINK = /<((?:https?:\/\/|mailto:)[^\s<>]+)>/y;
const BARE_URL = /https?:\/\/[!#-;=?-_a-z~]+/y;
const ENTITY = /&(?:#\d+|#x[\da-f]+|[a-z][\da-z]*);/iy;
const matchAt = (re, s, i) => ((re.lastIndex = i), re.exec(s));

const TAGS = { '~': 'del', '=': 'mark' };

function renderInline(s, env, custom) {
  const again = (t, extra) => renderInline(t, extra ? { ...env, ...extra } : env, custom);
  const url = (href, kind) => escapeHtml(env.url ? env.url(href, kind) : href);
  let out = '';
  let i = 0;

  scan: while (i < s.length) {
    for (const rule of custom) {
      const m = matchAt(rule.pattern, s, i);
      if (m && m[0]) {
        out += rule.render(m, { inline: again, escape: escapeHtml });
        i += m[0].length;
        continue scan;
      }
    }

    const c = s[i];
    let m;

    if (c === '\\' && s[i + 1] === '\n') {
      out += '<br>\n';
      i += 2;
    } else if (c === '\\' && /[!-/:-@[-`{-~]/.test(s[i + 1] ?? '')) {
      out += escapeHtml(s[i + 1]);
      i += 2;
    } else if (c === '\n') {
      if (/ {2,}$/.test(s.slice(0, i))) out = out.trimEnd() + '<br>\n';
      else {
        // 中文與中文之間的換行不留空格。
        const before = s.slice(0, i).replace(/[\s*_~=`]+$/, '').at(-1) ?? '';
        const after = s.slice(i).replace(/^[\s*_~=`]+/, '')[0] ?? '';
        out = out.trimEnd() + (CJK.test(before) && CJK.test(after) ? '' : '\n');
      }
      i++;
    } else if (c === '`') {
      const code = codeSpan(s, i);
      if (code) {
        const text = code.text.replace(/\n/g, ' ');
        const trimmed = /^ .*[^ ].* $/.test(text) ? text.slice(1, -1) : text;
        out += `<code>${escapeHtml(trimmed)}</code>`;
        i = code.next;
      } else {
        const n = runLength(s, i);
        out += '`'.repeat(n);
        i += n;
      }
    } else if (c === '!' && s[i + 1] === '[' && (m = linkAt(s, i + 1))) {
      const title = m.title ? ` title="${escapeHtml(m.title)}"` : '';
      out += `<img src="${url(m.href, 'image')}" alt="${escapeHtml(plainText(again(m.label)))}"${title} loading="lazy">`;
      i = m.next;
    } else if (c === '[' && !env.inLink && (m = linkAt(s, i))) {
      const title = m.title ? ` title="${escapeHtml(m.title)}"` : '';
      out += `<a href="${url(m.href, 'link')}"${title}>${again(m.label, { inLink: true })}</a>`;
      i = m.next;
    } else if (c === '<' && (m = matchAt(AUTOLINK, s, i))) {
      out += `<a href="${escapeHtml(m[1])}">${escapeHtml(m[1].replace(/^mailto:/, ''))}</a>`;
      i += m[0].length;
    } else if (c === '<' && (m = matchAt(INLINE_HTML, s, i))) {
      out += m[0];
      i += m[0].length;
    } else if (c === 'h' && !env.inLink && !isWord(s[i - 1]) && (m = matchAt(BARE_URL, s, i))) {
      let href = m[0].replace(/[.,;:!?'*_]+$/, '');
      while (href.endsWith(')') && href.split(')').length > href.split('(').length) href = href.slice(0, -1);
      out += `<a href="${escapeHtml(href)}">${escapeHtml(href)}</a>`;
      i += href.length;
    } else if (c === '&' && (m = matchAt(ENTITY, s, i))) {
      out += m[0];
      i += m[0].length;
    } else if (c === '*' || c === '_' || c === '~' || c === '=') {
      const n = runLength(s, i);
      const opens = i + n < s.length && !/\s/.test(s[i + n]) && !(c === '_' && isWord(s[i - 1]));
      const size = opens ? emphasisSize(s, i, c, n) : 0;
      const end = size ? findClose(s, i + size, c, size) : -1;
      if (end < 0) {
        out += c.repeat(n);
        i += n;
      } else {
        const inner = again(s.slice(i + size, end));
        if (TAGS[c]) out += `<${TAGS[c]}>${inner}</${TAGS[c]}>`;
        else out += size === 3 ? `<em><strong>${inner}</strong></em>` : size === 2 ? `<strong>${inner}</strong>` : `<em>${inner}</em>`;
        i = end + size;
      }
    } else {
      out += escapeHtml(c);
      i++;
    }
  }
  return out;
}

// 開頭有幾個符號屬於最外層。*** 可能是「粗斜體」，也可能是粗體與斜體疊在同一個起點。
function emphasisSize(s, i, ch, n) {
  if (TAGS[ch]) return n === 2 ? 2 : 0;
  if (n < 3) return n;
  if (n > 3) return 0;
  const closeAt = (size) => {
    const at = findClose(s, i + 3, ch, size);
    return at < 0 ? Infinity : at;
  };
  const [em, strong, both] = [closeAt(1), closeAt(2), closeAt(3)];
  if (both < Infinity && both <= Math.min(em, strong)) return 3;
  return strong < em ? 1 : 2; // 先收尾的在內層，外層是另一種
}

// ── HTML 輸出 ────────────────────────────────────────────

const ALERTS = { note: '註記', tip: '提示', important: '重要', warning: '警告', caution: '小心' };

const RENDERERS = {
  code: (n) =>
    `<pre${n.lang ? ` data-lang="${escapeHtml(n.lang)}"` : ''}><code${n.lang ? ` class="language-${escapeHtml(n.lang)}"` : ''}>${escapeHtml(n.text)}\n</code></pre>`,
  component: (n, ctx) => (ctx.env.component ? ctx.env.component(n) : ''),
  heading: (n, ctx) =>
    `<h${n.level} id="${escapeHtml(n.id)}">${ctx.inline(n.text)} <a class="anchor" href="#${escapeHtml(encodeURIComponent(n.id))}" aria-label="此段連結">#</a></h${n.level}>`,
  hr: () => '<hr>',
  html: (n) => n.html,
  paragraph: (n, ctx) => `<p>${ctx.inline(n.text)}</p>`,
  quote: (n, ctx) =>
    n.alert
      ? `<aside class="alert alert-${n.alert}">\n<p class="alert-title">${ALERTS[n.alert]}</p>\n${ctx.render(n.children)}\n</aside>`
      : `<blockquote>\n${ctx.render(n.children)}\n</blockquote>`,
  list(n, ctx) {
    const items = n.items.map((item) => {
      const box = item.checked === null ? '' : `<input type="checkbox" disabled${item.checked ? ' checked' : ''}> `;
      const body = item.children
        .map((c) => (c.type === 'paragraph' && !n.loose ? ctx.inline(c.text, c.line) : ctx.render([c])))
        .join('\n');
      return `<li${box ? ' class="task"' : ''}>${box}${body}</li>`;
    });
    const tag = n.ordered ? 'ol' : 'ul';
    return `<${tag}${n.ordered && n.start !== 1 ? ` start="${n.start}"` : ''}>\n${items.join('\n')}\n</${tag}>`;
  },
  table(n, ctx) {
    const row = (cells, tag) =>
      `<tr>${cells.map((c, i) => `<${tag}${n.align[i] ? ` style="text-align:${n.align[i]}"` : ''}>${ctx.inline(c)}</${tag}>`).join('')}</tr>`;
    return `<div class="table-wrap"><table>\n<thead>${row(n.head, 'th')}</thead>\n<tbody>\n${n.rows.map((r) => row(r, 'td')).join('\n')}\n</tbody>\n</table></div>`;
  },
};

// ── 對外介面 ─────────────────────────────────────────────

export function createMarkdown({ blocks = [], inlines = [], renderers = {} } = {}) {
  const rules = [...blocks, ...BLOCKS];
  const output = { ...RENDERERS, ...renderers };

  return {
    /** firstLine：內文第一行在原始檔的行號；reservedIds：標題不能使用的 id。 */
    parse(source, { firstLine = 1, reservedIds = [] } = {}) {
      const used = new Set(reservedIds);
      const ctx = {
        headings: [],
        inline: (text) => renderInline(text, {}, inlines),
        startsBlock: (lines, i) => rules.some((r) => r.test(lines, i)),
        interrupts: (lines, i) => rules.some((r) => (r.interrupts ?? r.test)(lines, i)),
        uniqueId(base) {
          let id = base;
          for (let n = 1; used.has(id); n++) id = `${base}-${n}`;
          used.add(id);
          return id;
        },
        parseBlocks(lines) {
          const nodes = [];
          for (let i = 0; i < lines.length; ) {
            if (isBlank(lines[i].s)) { i++; continue; }
            const rule = rules.find((r) => r.test(lines, i)) ?? paragraph;
            const { node, next } = rule.parse(lines, i, ctx);
            nodes.push({ ...node, line: lines[i].n });
            i = next;
          }
          return nodes;
        },
      };
      const lines = source.split(/\r\n?|\n/).map((s, k) => ({ s, n: firstLine + k }));
      return { nodes: ctx.parseBlocks(lines), headings: ctx.headings };
    },

    /** env.url(href, kind, line) 改寫連結；env.component(node) 輸出元件。 */
    render(nodes, env = {}) {
      const render = (list) =>
        list
          .map((node) => {
            const inline = (text, line = node.line) =>
              renderInline(text, { url: env.url && ((href, kind) => env.url(href, kind, line)) }, inlines);
            if (!output[node.type]) throw new SourceError(`節點 ${node.type} 沒有對應的 renderer`, node.line);
            return output[node.type](node, { env, inline, render, escape: escapeHtml });
          })
          .join('\n');
      return render(nodes);
    },
  };
}
