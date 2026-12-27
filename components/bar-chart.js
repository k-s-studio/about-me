// 橫條圖：可切換原始順序或依數值排序；多個數列時會並排。
import { h, color, readTable, format, caption, tooltip, dataTable } from './_lib/chart.js';

export default function barChart(el, { props, body }) {
  const table = readTable(body);
  const { series, rows } = table;
  const single = series.length === 1;
  const values = rows.flatMap((r) => r.values).filter((v) => v !== null);
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const at = (v) => ((v - lo) / (hi - lo || 1)) * 100;

  const list = h('div', { class: `rows${single ? '' : ' multi'}` });
  const nodes = rows.map((row) => {
    const node = h('div', { class: 'row', tabindex: 0 },
      h('div', { class: 'label' }, row.label),
      h('div', { class: 'track' }, row.values.map((v, i) => h('div', { class: 'slot' },
        h('i', { class: 'zero', style: `left:${at(0)}%` }),
        v !== null && h('i', {
          class: `bar${v < 0 ? ' negative' : ''}`,
          style: `--c:${color(i)};left:${at(Math.min(0, v))}%;width:${Math.abs(at(v) - at(0))}%`,
        }),
        single && h('span', { class: 'value', style: `left:${at(Math.max(0, v ?? 0))}%` }, format(v))))));
    const show = (x) => tip.show(x, node.offsetTop + node.offsetHeight + 4, row.label,
      row.values.map((value, i) => ({ i, name: series[i], value })));
    node.addEventListener('pointermove', (e) => show(e.clientX - list.getBoundingClientRect().left));
    node.addEventListener('pointerleave', () => tip.hide());
    node.addEventListener('focus', () => node.matches(':focus-visible') && show(node.offsetWidth / 3));
    node.addEventListener('blur', () => tip.hide());
    return node;
  });
  list.append(...nodes);
  const tip = tooltip(list);

  const arrange = (sorted) => {
    const order = rows.map((_, i) => i);
    if (sorted) order.sort((a, b) => (rows[b].values[0] ?? -Infinity) - (rows[a].values[0] ?? -Infinity));
    list.prepend(...order.map((i) => nodes[i]));
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', Boolean(i) === sorted));
  };
  const buttons = ['原始順序', single ? '由大到小' : `依${series[0]}排序`].map((text, i) =>
    h('button', { type: 'button', onclick: () => arrange(Boolean(i)) }, text));
  arrange(props.sort === true);

  const legend = !single && h('div', { class: 'legend' }, series.map((name, i) =>
    h('span', {}, h('i', { class: 'swatch box', style: `--c:${color(i)}` }), name)));
  el.replaceChildren(h('figure', { class: 'chart' }, caption(props), h('div', { class: 'controls' }, buttons), legend, list, dataTable(table)));
}
