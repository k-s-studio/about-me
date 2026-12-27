// 折線圖：滑過或用左右鍵看數值，點圖例切換數列。
import { h, s, color, readTable, format, ticks, caption, tooltip, dataTable } from './_lib/chart.js';

const HEIGHT = 300;
const TOP = 12;
const BOTTOM = 30;

export default function lineChart(el, { props, body }) {
  const table = readTable(body);
  const { series, rows } = table;
  const visible = series.map(() => true);
  let active = null;

  // 標籤全是遞增數字（例如年份）時，依實際間距排列；否則平均分布。
  const numbers = rows.map((r) => (r.label === '' ? NaN : Number(r.label)));
  const numeric = rows.length > 1 && numbers.every((n, i) => !Number.isNaN(n) && (i === 0 || n > numbers[i - 1]));
  const ratio = (i) =>
    rows.length === 1 ? 0.5 : numeric ? (numbers[i] - numbers[0]) / (numbers.at(-1) - numbers[0]) : i / (rows.length - 1);

  const svg = s('svg', { tabindex: 0, role: 'img', height: HEIGHT, 'aria-label': `${props.title ?? '折線圖'}，用左右鍵瀏覽數值` });
  const plot = h('div', { style: 'position:relative' }, svg);
  const legend = series.length > 1 && h('div', { class: 'controls' }, series.map((name, i) =>
    h('button', { type: 'button', class: 'key', 'aria-pressed': 'true', onclick: (e) => {
      if (visible[i] && visible.filter(Boolean).length === 1) return; // 至少留一條
      visible[i] = !visible[i];
      e.currentTarget.setAttribute('aria-pressed', visible[i]);
      draw();
    } }, h('i', { class: 'swatch', style: `--c:${color(i)}` }), name)));
  el.replaceChildren(h('figure', { class: 'chart' }, caption(props), legend, plot, dataTable(table)));
  const tip = tooltip(plot);
  let geometry;

  function draw() {
    const width = plot.clientWidth;
    if (!width) return;
    const shown = series.map((_, i) => i).filter((i) => visible[i]);
    const values = rows.flatMap((r) => shown.map((i) => r.values[i])).filter((v) => v !== null);
    const marks = ticks(Math.min(...values), Math.max(...values));
    const [lo, hi] = [marks[0], marks.at(-1)];
    const left = Math.max(...marks.map((m) => format(m).length)) * 8 + 12;
    const y = (v) => TOP + ((hi - v) / (hi - lo)) * (HEIGHT - TOP - BOTTOM);

    // 線尾夠分散時直接標名稱，太擠就只靠圖例。
    const ends = shown.map((i) => ({ i, v: rows.at(-1).values[i] })).filter((e) => e.v !== null).sort((a, b) => y(a.v) - y(b.v));
    const named = series.length > 1 && width > 480 && ends.every((e, k) => !k || y(e.v) - y(ends[k - 1].v) >= 18);
    const textWidth = (t) => [...t].reduce((w, c) => w + (c > '\u2e7f' ? 13 : 7.5), 0);
    const right = named ? Math.max(...ends.map((e) => textWidth(series[e.i]))) + 16 : 14;
    const x = (i) => left + ratio(i) * (width - left - right);
    geometry = { x, y, shown };

    const every = Math.ceil((rows.length * (Math.max(...rows.map((r) => textWidth(r.label))) + 18)) / (width - left - right));
    const path = (i) => rows.map((r, k) => {
      if (r.values[i] === null) return '';
      return `${k && rows[k - 1].values[i] !== null ? 'L' : 'M'}${x(k)} ${y(r.values[i])}`;
    }).join('');

    svg.replaceChildren(
      ...marks.map((m) => s('g', {},
        s('line', { class: m === 0 ? 'axis' : 'grid', x1: left, x2: width - right, y1: y(m), y2: y(m) }),
        s('text', { x: left - 10, y: y(m) + 4, 'text-anchor': 'end' }, format(m)))),
      ...rows.map((r, k) => k % every === 0 && s('text', { x: x(k), y: HEIGHT - 6, 'text-anchor': 'middle' }, r.label)).filter(Boolean),
      s('g', { class: 'hover' }),
      ...shown.map((i) => s('path', { class: 'line', d: path(i), style: `stroke:${color(i)}` })),
      ...(named ? ends.map((e) => s('text', { class: 'name', x: width - right + 10, y: y(e.v) + 4 }, series[e.i])) : []),
      s('g', { class: 'dots' }),
    );
    if (active !== null) select(active);
  }

  function select(k) {
    active = k;
    const cross = svg.querySelector('.hover');
    const dots = svg.querySelector('.dots');
    if (k === null) {
      cross.replaceChildren();
      dots.replaceChildren();
      return tip.hide();
    }
    const { x, y, shown } = geometry;
    const row = rows[k];
    cross.replaceChildren(s('line', { class: 'cross', x1: x(k), x2: x(k), y1: TOP, y2: HEIGHT - BOTTOM }));
    dots.replaceChildren(...shown.filter((i) => row.values[i] !== null).map((i) =>
      s('circle', { class: 'dot', cx: x(k), cy: y(row.values[i]), r: 5, style: `fill:${color(i)}` })));
    tip.show(x(k), TOP, row.label, shown.map((i) => ({ i, name: series[i], value: row.values[i] })));
  }

  svg.addEventListener('pointermove', (e) => {
    const at = e.clientX - svg.getBoundingClientRect().left;
    const distance = rows.map((_, k) => Math.abs(geometry.x(k) - at));
    select(distance.indexOf(Math.min(...distance)));
  });
  svg.addEventListener('pointerleave', () => select(null));
  svg.addEventListener('blur', () => select(null));
  svg.addEventListener('keydown', (e) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (e.key === 'Escape') return select(null);
    if (!move) return;
    e.preventDefault();
    select(active === null ? (move > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, active + move)));
  });
  new ResizeObserver(draw).observe(plot);
}
