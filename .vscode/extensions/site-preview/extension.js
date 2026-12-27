// 在 VS Code 的 extension host（VS Code 內建的 Node）裡執行這個 repo 的建置器與預覽。
// 建置邏輯全部來自工作區的 src/，這裡只負責面板、跟隨目前檔案，以及把錯誤放進「問題」面板。
const vscode = require('vscode');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const isSite = (root) => existsSync(path.join(root, 'site.config.js')) && existsSync(path.join(root, 'src/serve.js'));
const load = (root, file) => import(pathToFileURL(path.join(root, 'src', file)).href);
const setContext = (key, value) => vscode.commands.executeCommand('setContext', `sitePreview.${key}`, value);

let diagnostics;
let session = null; // { root, preview, panel, routeOf, url }

function siteRoots() {
  return (vscode.workspace.workspaceFolders ?? [])
    .filter((f) => f.uri.scheme === 'file')
    .map((f) => f.uri.fsPath)
    .filter(isSite);
}

/** 檔案在 content/ 底下且是 .md 時，回傳相對路徑（blog/hello.md）。 */
function sourceOf(root, uri) {
  if (uri?.scheme !== 'file' || !uri.fsPath.endsWith('.md')) return null;
  const relative = path.relative(path.join(root, 'content'), uri.fsPath);
  return relative.startsWith('..') || path.isAbsolute(relative) ? null : relative.replaceAll('\\', '/');
}

function showProblems(root, error) {
  diagnostics.clear();
  if (!error) return;
  // 沒有 problems 的是程式本身的例外（例如 site.config.js 語法錯誤）。
  const problems = error.problems ?? [{ message: error.message, file: 'site.config.js' }];
  const byFile = new Map();
  for (const { message, file = 'site.config.js', line = 1 } of problems) {
    const range = new vscode.Range((line ?? 1) - 1, 0, (line ?? 1) - 1, 1000);
    const item = new vscode.Diagnostic(range, message, vscode.DiagnosticSeverity.Error);
    item.source = '網站預覽';
    byFile.set(file, [...(byFile.get(file) ?? []), item]);
  }
  for (const [file, items] of byFile) diagnostics.set(vscode.Uri.file(path.join(root, file)), items);
}

const panelHtml = (url) => {
  const { origin } = new URL(url);
  const nonce = require('node:crypto').randomUUID();
  return `<!doctype html>
<html><head>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${origin}; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<style>html,body,iframe{margin:0;padding:0;border:0;width:100%;height:100%;display:block;overflow:hidden}</style>
</head><body>
<iframe src="${url}" title="網站預覽"></iframe>
<script nonce="${nonce}">addEventListener('message', (e) => { document.querySelector('iframe').src = e.data.url; });</script>
</body></html>`;
};

/** 該文件在預覽中的網址；不是文章時回傳 null。 */
function urlFor(current, uri) {
  const source = sourceOf(current.root, uri);
  return source && new URL(encodeURI(current.routeOf(source).slice(1)), current.base).href;
}

function follow(uri) {
  const url = session && urlFor(session, uri);
  if (!url || url === session.url) return;
  session.url = url;
  session.panel.webview.postMessage({ url });
}

async function start(root, uri) {
  const [{ serve }, { routeOf }] = await Promise.all([load(root, 'serve.js'), load(root, 'build.js')]);
  const preview = await serve({ root, onBuild: (error) => showProblems(root, error) });
  // 遠端開發（SSH、WSL、容器）時，把連接埠轉送到本機。
  const base = (await vscode.env.asExternalUri(vscode.Uri.parse(preview.url))).toString(true);
  const panel = vscode.window.createWebviewPanel(
    'sitePreview',
    '網站預覽',
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
    { enableScripts: true, retainContextWhenHidden: true },
  );
  const current = { root, preview, panel, routeOf, base };
  current.url = urlFor(current, uri) ?? base;
  current.closed = new Promise((resolve) => {
    panel.onDidDispose(async () => {
      if (session === current) {
        session = null;
        setContext('running', false);
      }
      diagnostics.clear();
      await preview.close();
      resolve();
    });
  });
  panel.webview.html = panelHtml(current.url);
  session = current;
  setContext('running', true);
}

async function open(uri) {
  uri ??= vscode.window.activeTextEditor?.document.uri;
  const roots = siteRoots();
  const root = roots.find((r) => sourceOf(r, uri)) ?? session?.root ?? roots[0];
  if (!root) return vscode.window.showWarningMessage('這個工作區裡沒有 site.config.js 與 src/serve.js，無法預覽。');
  if (session && session.root !== root) {
    const { panel, closed } = session;
    panel.dispose();
    await closed;
  }
  if (!session) return start(root, uri);
  follow(uri);
  session.panel.reveal(undefined, true);
}

// 連按兩次按鈕時，第二次要等第一次開好，才不會開出兩個面板。
let opening = Promise.resolve();
function openInOrder(uri) {
  opening = opening.then(() => open(uri)).catch((e) => {
    vscode.window.showErrorMessage(`無法開啟網站預覽：${e.message}`);
  });
  return opening;
}

exports.activate = (context) => {
  diagnostics = vscode.languages.createDiagnosticCollection('site-preview');
  const refresh = () => setContext('available', siteRoots().length > 0);
  refresh();
  context.subscriptions.push(
    diagnostics,
    vscode.workspace.onDidChangeWorkspaceFolders(refresh),
    vscode.commands.registerCommand('sitePreview.open', openInOrder),
    vscode.commands.registerCommand('sitePreview.openExternal', () => session && vscode.env.openExternal(vscode.Uri.parse(session.url))),
    vscode.window.onDidChangeActiveTextEditor((editor) => editor && follow(editor.document.uri)),
  );
  return { get session() { return session; } }; // 給測試使用
};

exports.deactivate = async () => {
  if (!session) return;
  const { panel, closed } = session;
  panel.dispose();
  await closed;
};
