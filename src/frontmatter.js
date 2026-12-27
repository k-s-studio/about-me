// 檔頭設定（front matter）：只支援 key: value 與清單，刻意不做完整 YAML。
import { SourceError } from './markdown.js';

function scalar(raw) {
  const s = raw.trim();
  const quoted = s.match(/^"(.*)"$|^'(.*)'$/);
  if (quoted) return quoted[1] ?? quoted[2];
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^\[.*\]$/.test(s)) return s.slice(1, -1).split(',').map((v) => v.trim()).filter(Boolean).map(scalar);
  return s;
}

export function parseFrontMatter(source) {
  const text = source.replace(/^\uFEFF/, '');
  const lines = text.split(/\r\n?|\n/);
  if (lines[0].trimEnd() !== '---') return { data: {}, body: text, firstLine: 1 };
  const end = lines.findIndex((l, i) => i > 0 && l.trimEnd() === '---');
  if (end < 0) throw new SourceError('檔頭設定沒有用 --- 結尾', 1);

  const data = {};
  let key = null;
  for (let i = 1; i < end; i++) {
    const line = lines[i];
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const item = line.match(/^\s*-\s+(.*)$/);
    const pair = line.match(/^([\w-]+):(?:\s+(.*))?$/);
    if (item && key && (data[key] === '' || Array.isArray(data[key]))) {
      data[key] = [...(data[key] || []), scalar(item[1])];
    } else if (pair) {
      key = pair[1];
      data[key] = scalar(pair[2] ?? '');
    } else {
      throw new SourceError(`檔頭設定格式錯誤：${line.trim()}（正確寫法：key: value）`, i + 1);
    }
  }
  return { data, body: lines.slice(end + 1).join('\n'), firstLine: end + 2 };
}
