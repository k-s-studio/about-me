// 兩個正弦波相加。示範「不是資料圖」的互動元件：滑桿改參數，曲線即時重畫。
import { h, s, caption } from './_lib/chart.js';

const HEIGHT = 200;

export default function waveLab(el, { props }) {
  const state = { a: props.a ?? 5, b: props.b ?? 6 };
  const axis = s('line', { class: 'axis', x1: 0, y1: HEIGHT / 2, y2: HEIGHT / 2 });
  const path = s('path');
  const svg = s('svg', { height: HEIGHT, role: 'img', 'aria-label': '兩個正弦波相加的波形' }, axis, path);

  const slider = (key, name) => {
    const output = h('output', {}, `${state[key]} Hz`);
    const input = h('input', { type: 'range', min: 1, max: 20, step: 0.5, value: state[key], oninput: (e) => {
      state[key] = Number(e.target.value);
      output.value = `${state[key]} Hz`;
      draw();
    } });
    return h('label', {}, h('span', {}, `${name}：`, output), input);
  };

  function draw() {
    const width = svg.clientWidth;
    axis.setAttribute('x2', width);
    let d = '';
    for (let x = 0; x <= width; x += 1.5) {
      const t = (x / width) * 2 * Math.PI;
      const y = (Math.sin(state.a * t) + Math.sin(state.b * t)) / 2;
      d += `${d ? 'L' : 'M'}${x} ${(HEIGHT / 2 - y * (HEIGHT / 2 - 6)).toFixed(2)}`;
    }
    path.setAttribute('d', d);
  }

  el.replaceChildren(h('figure', { class: 'chart' }, caption({ title: props.title }),
    h('div', { class: 'sliders' }, slider('a', '頻率 A'), slider('b', '頻率 B')), svg));
  new ResizeObserver(draw).observe(svg);
}
