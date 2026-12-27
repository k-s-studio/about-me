export default {
  title: 'k-s-studio',
  description: '用 Markdown 寫的個人網站',
  lang: 'zh-Hant',

  // 檔頭沒有指定 layout 時使用 layouts/default.html
  defaultLayout: 'default',

  // 自訂 id 區塊：layout 裡 id 相同的元素會被填入這裡回傳的 HTML
  slots: {
    'reading-time': ({ page }) => {
      const chars = JSON.stringify(page.nodes).match(/[\u4e00-\u9fff]|[A-Za-z]{2,}/g)?.length ?? 0;
      return `約 ${Math.max(1, Math.round(chars / 400))} 分鐘`;
    },
  },

  // 擴充解析器，格式說明在 src/markdown.js 開頭
  markdown: {
    inlines: [
      // [[Ctrl+S]] → 鍵盤按鍵
      {
        pattern: /\[\[([^\[\]\n]+)\]\]/y,
        render: (m, { escape }) => m[1].split('+').map((k) => `<kbd>${escape(k.trim())}</kbd>`).join(' + '),
      },
    ],
  },
};
