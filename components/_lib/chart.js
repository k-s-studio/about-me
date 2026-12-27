// 圖表元件共用的小工具：建立元素、讀資料、刻度、提示框、資料表。
const SVG = 'http://www.w3.org/2000/svg';

function build(node, attrs, children) {
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'style') node.style.cssText = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
export const h = (tag, attrs = {}, ...children) => build(document.createElement(tag), attrs, children);
export const s = (tag, attrs = {}, ...children) => build(document.createElementNS(SVG, tag), attrs, children);

export const color = (i) => `var(--series-${i + 1})`;
export const MAX_SERIES = 4;

const splitCsv = (line) =>
  [...`,${line}`.matchAll(/,(?:\s*"((?:[^"]|"")*)"\s*|([^,]*))/g)].map((m) => (m[1]?.replaceAll('""', '"') ?? m[2]).trim());

/** CSV 或 JSON 陣列 → { labelName, series: [名稱], rows: [{ label, values }] }；第一欄是標籤，空格代表沒有資料。 */
export function readTable(body) {
  const text = body.trim();
  if (!text) throw new Error('沒有資料，請在 ::: 之間寫 CSV，或用 data="./檔案.csv" 指定');
  let header;
  let records;
  if (text.startsWith('[')) {
    const list = JSON.parse(text);
    header = Object.keys(list[0] ?? {});
    records = list.map((r) => header.map((k) => r[k] ?? ''));
  } else {
    [header, ...records] = text.split(/\r?\n/).filter((l) => l.trim()).map(splitCsv);
  }
  if (header.length < 2 || !records.length) throw new Error('資料至少要有兩欄與一列');
  if (header.length - 1 > MAX_SERIES) throw new Error(`最多 ${MAX_SERIES} 個數列，目前有 ${header.length - 1} 個`);
  const rows = records.map((r) => ({
    label: String(r[0]),
    values: header.slice(1).map((name, i) => {
      const raw = r[i + 1] ?? '';
      if (raw === '') return null;
      const value = Number(raw);
      if (Number.isNaN(value)) throw new Error(`「${r[0]}」的「${name}」不是數字：${raw}`);
      return value;
    }),
  }));
  return { labelName: header[0], series: header.slice(1), rows };
}

export const format = (v) => (v === null ? '無資料' : v.toLocaleString('zh-TW', { maximumFractionDigits: 2 }));

/** 包含 0 的整齊刻度。 */
export function ticks(min, max, count = 5) {
  min = Math.min(0, min);
  max = Math.max(0, max);
  if (min === max) max = 1;
  const rough = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((x) => x >= rough);
  const first = Math.floor(min / step);
  const last = Math.ceil(max / step);
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)));
}

export const caption = ({ title, unit }) =>
  (title || unit) && h('figcaption', {}, title ?? '', unit && h('span', { class: 'unit' }, `單位：${unit}`));

export function tooltip(host) {
  const box = h('div', { class: 'tip', hidden: true });
  host.append(box);
  return {
    show(x, y, title, items) {
      box.replaceChildren(
        h('span', {}, title),
        ...items.map(({ name, value, i }) =>
          h('div', {}, h('i', { class: 'swatch', style: `--c:${color(i)}` }), h('strong', {}, format(value)), h('span', {}, name))),
      );
      box.hidden = false;
      const left = x + 14 + box.offsetWidth > host.clientWidth ? x - 14 - box.offsetWidth : x + 14;
      box.style.transform = `translate(${Math.max(0, left)}px, ${Math.max(0, y)}px)`;
    },
    hide: () => (box.hidden = true),
  };
}

export const dataTable = ({ labelName, series, rows }) =>
  h('details', {},
    h('summary', {}, '查看資料表'),
    h('div', {}, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, labelName), series.map((n) => h('th', {}, n)))),
      h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, r.label), r.values.map((v) => h('td', {}, format(v)))))))));
