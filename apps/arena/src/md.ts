/**
 * 设计说明用的 Markdown 子集：标题、段落、无序 / 有序列表、代码块、表格、粗体、行内代码。
 * DESIGN.md 来自被评测的模型，视为不可信输入：整段先转义，再只生成固定的几种标签；不支持链接和图片（按原文显示）。
 */
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`).replace(/&#60;/g, '&lt;').replace(/&#62;/g, '&gt;');

function inline(s: string): string {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
const isSep = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

export function mdToHtml(src: string): string {
  // U+2028 / U+2029 也是行结束符：不先换成 \n，标题正则的 . 匹配不到它们，段落循环会原地打转
  const lines = src.replace(/\r\n?|[\u2028\u2029]/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (/^```/.test(line)) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i]!)) body.push(lines[i++]!);
      i++;
      out.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`);
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const level = Math.min(6, h[1]!.length + 2);
      out.push(`<h${level}>${inline(h[2]!)}</h${level}>`);
      i++;
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const rows: string[][] = [];
      let head = true;
      const html: string[] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i]!)) {
        if (!isSep(lines[i]!)) rows.push(cells(lines[i]!));
        i++;
      }
      for (const r of rows) {
        const tag = head ? 'th' : 'td';
        html.push(`<tr>${r.map(c => `<${tag}>${inline(c)}</${tag}>`).join('')}</tr>`);
        head = false;
      }
      out.push(`<table>${html.join('')}</table>`);
      continue;
    }
    if (/^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const re = ordered ? /^\s*\d+\.\s+/ : /^\s*[-*]\s+/;
      const items: string[] = [];
      while (i < lines.length && re.test(lines[i]!)) items.push(`<li>${inline(lines[i++]!.replace(re, ''))}</li>`);
      out.push(ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(```|#{1,6}\s|\s*\||\s*[-*]\s+|\s*\d+\.\s+)/.test(lines[i]!)) para.push(lines[i++]!);
    if (!para.length) para.push(lines[i++]!); // 兜底：每轮至少消费一行，任何输入都不会卡死
    out.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return out.join('');
}
