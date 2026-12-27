// Layout 的三個步驟：展開 <include> → 代入 {{變數}} → 把內容填進指定 id 的元素。
import { escapeHtml } from './markdown.js';

const INCLUDE = /<include\s+src="([^"]+)"\s*(?:\/>|>\s*<\/include>)/g;

/** load(path) 回傳檔案內容；路徑相對於 layouts/。 */
export function expandIncludes(html, load, stack = []) {
  return html.replace(INCLUDE, (_, src) => {
    if (stack.includes(src)) throw new Error(`layout 循環引用：${[...stack, src].join(' → ')}`);
    return expandIncludes(load(src), load, [...stack, src]);
  });
}

/** {{name}} 會做 HTML 跳脫；沒有值的變數變成空字串。 */
export const fillVars = (html, vars) =>
  html.replace(/\{\{\s*([\w-]+)\s*\}\}/g, (_, name) => escapeHtml(vars[name] ?? ''));

const TAG =
  /<!--[\s\S]*?-->|<(script|style|textarea|title)\b[^>]*>[\s\S]*?<\/\1\s*>|<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
const idOf = (attrs = '') => attrs.match(/(?:^|\s)id\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/)?.slice(1).find(Boolean);

export const collectIds = (html) => [...html.matchAll(TAG)].map((m) => idOf(m[4])).filter(Boolean);

/** 用 slots[id] 取代該 id 元素的內部 HTML。值為 undefined 時保留 layout 原本寫的預設內容。 */
export function fillSlots(html, slots) {
  const filled = new Set();
  const re = new RegExp(TAG);
  let out = '';
  let last = 0;
  for (let m; (m = re.exec(html)); ) {
    const [, , closing, tag, attrs] = m;
    const id = !closing && tag ? idOf(attrs) : undefined;
    if (!id || !Object.hasOwn(slots, id) || slots[id] === undefined) continue;

    const start = re.lastIndex;
    let depth = 1;
    let end;
    while (depth && (end = re.exec(html))) {
      if (end[3]?.toLowerCase() === tag.toLowerCase()) depth += end[2] ? -1 : 1;
    }
    if (!end) throw new Error(`layout 中 <${tag} id="${id}"> 沒有結尾標籤`);
    out += html.slice(last, start) + slots[id];
    last = end.index;
    filled.add(id);
  }
  return { html: out + html.slice(last), filled };
}
