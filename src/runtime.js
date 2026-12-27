// 在瀏覽器執行：找出頁面上的元件佔位，載入 components/<name>.js 並掛載。
const root = new URL('../', import.meta.url);

async function mount(el) {
  const name = el.dataset.component;
  const payload = el.querySelector(':scope > script[type="application/json"]');
  try {
    const { props, body } = JSON.parse(payload.textContent);
    payload.remove();
    const { default: component } = await import(new URL(`components/${name}.js`, root));
    await component(el, { props, body, base: root.pathname });
  } catch (error) {
    console.error(`[${name}]`, error);
    const p = document.createElement('p');
    p.className = 'component-error';
    p.textContent = `元件 ${name} 無法顯示：${error.message}`;
    el.replaceChildren(p);
  }
}

document.querySelectorAll('[data-component]').forEach(mount);
