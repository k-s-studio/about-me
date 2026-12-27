---
title: 寫作語法
description: 自訂解析器支援的 Markdown 語法，以及幾個針對中文的調整。
date: 2026-12-27
tags: [說明]
layout: post
---

## 檔案與網址

檔案路徑就是網址。

| 檔案 | 網址 |
| --- | --- |
| `content/index.md` | `/` |
| `content/about.md` | `/about/` |
| `content/blog/index.md` | `/blog/` |
| `content/blog/writing-guide.md` | `/blog/writing-guide/` |

連到其他文章時寫 .md 的相對路徑，例如 `[圖表](./interactive-charts.md)`，會變成[正確的網址](./interactive-charts.md)。文件不存在時建置會失敗，不會發布壞掉的連結。

## 文字

**粗體**、*斜體*、***粗斜體***、~~刪除線~~、==螢光標記==、`程式碼`，還有鍵盤按鍵 [[Ctrl+S]]。

針對中文有兩個調整：

1. 強調符號可以緊貼標點，**「像這樣」**不需要另外加空格。
2. 原始檔在中文之間換行，
   輸出時不會多出空格。

> 引用文字。
> 可以跨行。

> [!TIP]
> 提示框支援 NOTE、TIP、IMPORTANT、WARNING 和 CAUTION。

## 清單

- 縮排兩格就是下一層
  - 像這樣
  - 可以繼續往下
- 也有待辦清單
  - [x] 寫文章
  - [ ] 推上去

## 程式碼

```js
const routes = files.map((file) => file.replace(/\.md$/, '/'));
```

## 元件

在 `components/hello.js` 寫：

```js
export default function hello(el, { props, body }) {
  const button = document.createElement('button');
  let count = props.start ?? 0;
  button.textContent = `按了 ${count} 次`;
  button.onclick = () => (button.textContent = `按了 ${++count} 次`);
  el.append(button);
}
```

文章裡用 `::hello{start=3}` 引用。需要樣式時，加一個同名的 `components/hello.css`。
