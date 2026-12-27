// 建置時執行的元件：列出某個資料夾底下的文章，新的在前。
// ::page-list{dir="/blog" limit=5 tag="圖表"}
export default ({ props, page, pages, escape }) => {
  const dir = `/${String(props.dir ?? page.route).replace(/^\/|\/$/g, '')}/`.replace('//', '/');
  const items = pages
    .filter((p) => p !== page && p.route !== dir && p.route.startsWith(dir) && p.route !== '/404.html')
    .filter((p) => !props.tag || p.tags.includes(String(props.tag)))
    .sort((a, b) => b.date.localeCompare(a.date) || a.order - b.order)
    .slice(0, props.limit ?? Infinity);
  if (!items.length) return '<p>目前沒有文章。</p>';
  return `<ul>${items
    .map((p) => `<li><a href="${p.url}">${escape(p.title)}</a>${p.date ? `<time datetime="${escape(p.date)}">${escape(p.date)}</time>` : ''}${p.description ? `<p>${escape(p.description)}</p>` : ''}</li>`)
    .join('')}</ul>`;
};
