# about-me

用 Markdown 寫的個人網站。推到 `main` 之後，GitHub Actions 會建置並發布到
<https://k-s-studio.github.io/about-me/>。

需要 Node.js 22 以上，沒有任何 npm 相依套件，不用 `npm install`。

```sh
npm run dev     # 本機預覽 http://localhost:4321，存檔自動更新，也會顯示草稿
npm run build   # 輸出到 dist/
npm test
```

### 在 VS Code 裡預覽

repo 附有 VS Code 插件，直接用 VS Code 內建的 Node 執行，不需要另外安裝 Node 或開終端機。需要 VS Code 1.100 以上。

1. 打開擴充功能面板，搜尋 `@recommended:workspace`，在「網站預覽」按安裝。只會裝在這個工作區。
2. 打開 `content/` 裡的任何 .md，按編輯器右上角的地球圖示，或從命令面板執行「網站預覽: 開啟網站預覽」。

預覽會跟著目前編輯的文章切換，存檔後自動更新。元件名稱打錯、連結失效等錯誤會列在「問題」面板，點一下就跳到那一行。關閉預覽面板就會停止。

修改 `src/` 或插件本身之後，要執行「Developer: Reload Window」才會生效；其他檔案不用。

## 目錄

| 路徑 | 用途 |
| --- | --- |
| `content/` | 文章。檔案路徑就是網址，圖片和資料檔可以放在文章旁邊 |
| `layouts/` | 頁面外框，`partials/` 是共用片段 |
| `components/` | 可在文章中引用的元件 |
| `public/` | 原樣複製到網站根目錄的檔案，例如 `style.css` |
| `site.config.js` | 網站名稱、自訂區塊、解析器擴充 |
| `src/` | 解析器與建置工具 |
| `.vscode/extensions/site-preview/` | VS Code 預覽插件 |

## 寫文章

新增 `content/blog/hello.md`，網址就是 `/blog/hello/`。資料夾裡的 `index.md` 對應資料夾本身。

```md
---
title: 標題
date: 2026-12-28
layout: post
---

內文
```

檔頭的欄位都是選填：

| 欄位 | 作用 |
| --- | --- |
| `title` | 頁面標題。省略時用開頭的 `# 標題`，再來是檔名 |
| `layout` | 使用 `layouts/<名稱>.html`，預設 `default` |
| `date`、`description`、`tags` | 顯示在 layout 對應的區塊和文章列表 |
| `draft: true` | 不發布，只在 `npm run dev` 看得到 |
| `order` | 導覽列順序，數字小的在前 |
| `nav: false` | 第一層頁面不要出現在導覽列 |

站內連結寫 .md 相對路徑（`[文字](./other.md)`），或以 `/` 開頭的網址。連結、圖片、元件或資料檔不存在時，建置會失敗並指出檔名和行號，網站維持上一版。

解析器不支援的 Markdown 語法：縮排式程式碼區塊、參考式連結（`[文字][id]`）、註腳、用 `===` 底線表示的標題。

## 自訂 layout

Layout 是一般的 HTML。建置時會依 `id` 填入內容，`id="content"` 必須有：

```html
<h1 id="title"></h1>
<main id="content"></main>
```

| id | 內容 |
| --- | --- |
| `content` | 文件內容 |
| `title`、`description`、`date`、`tags` | 檔頭的值 |
| `toc` | 本文目錄（h2、h3） |
| `nav` | 導覽列 |
| 檔頭的任何欄位名稱 | 該欄位的值，例如 `author: 小明` 填入 `id="author"` |
| `site.config.js` 的 `slots` | 自訂函式回傳的 HTML |

沒有值的區塊會保留 layout 裡原本寫的內容。

另外可以用 `<include src="partials/head.html"></include>` 引入片段，用 `{{title}}`、`{{pageTitle}}`、`{{siteTitle}}`、`{{description}}`、`{{lang}}`、`{{layout}}`、`{{url}}`、`{{base}}` 或檔頭欄位代入文字。網站掛在 `/about-me/` 底下，所以 layout 裡的站內路徑要加 `{{base}}`，例如 `{{base}}/style.css`；文章裡的連結會自動處理。

## 元件

文章裡的兩種寫法，標記要自成一行：

```md
::wave-lab{title="兩個波相加" a=9 b=10}

:::line-chart{title="標題" unit="人次"}
月份,電腦,手機
1月,820,610
2月,790,680
:::
```

沒加引號的數字和 `true` / `false` 會轉型，加引號的是字串。`data="./檔案.csv"` 會把檔案內容當作內文傳入。

內建元件：

| 名稱 | 參數 |
| --- | --- |
| `line-chart` | `title`、`unit`、`data`；內文是 CSV 或 JSON 陣列，最多 4 個數列 |
| `bar-chart` | 同上，另有 `sort` 預設依數值排序 |
| `wave-lab` | `title`、`a`、`b` |
| `page-list` | `dir`、`limit`、`tag`；列出文章 |

寫新元件時，檔名就是標記名稱（小寫英文、數字、連字號）：

| 檔案 | 用途 |
| --- | --- |
| `components/foo.js` | 在瀏覽器執行：`export default (el, { props, body, base }) => { … }` |
| `components/foo.css` | 有用到元件的頁面才會載入 |
| `components/foo.build.js` | 建置時執行並回傳 HTML：`export default ({ props, body, page, pages, site, escape }) => '…'` |

`foo.js` 和 `foo.build.js` 可以只寫其中一個，也可以並用。共用程式碼放在 `components/_lib/`。

## 擴充解析器

`site.config.js` 的 `markdown` 接受 `inlines`、`blocks` 和 `renderers`。`[[Ctrl+S]]` 鍵盤按鍵就是用 `inlines` 加的，可以照著改；規則格式寫在 `src/markdown.js` 開頭。

## 關於 SHA-256

這個 repo 使用 SHA-256 物件格式，需要 Git 2.30 以上。GitHub 對它的支援仍是公開預覽，部分圖形化 Git 工具可能還不相容。
