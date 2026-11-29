import { describe, it, expect } from 'vitest';
import { mdToHtml } from '../src/md';

describe('mdToHtml', () => {
  it('标题、段落、列表、粗体、行内代码', () => {
    const h = mdToHtml('# 标题\n\n一段**重点**和 `code`。\n\n- 甲\n- 乙\n\n1. 一\n2. 二');
    expect(h).toContain('<h3>标题</h3>');
    expect(h).toContain('<p>一段<b>重点</b>和 <code>code</code>。</p>');
    expect(h).toContain('<ul><li>甲</li><li>乙</li></ul>');
    expect(h).toContain('<ol><li>一</li><li>二</li></ol>');
  });
  it('代码块原样保留（转义后），不解析其中的 Markdown', () => {
    const h = mdToHtml('```\na **b** <c>\n```');
    expect(h).toBe('<pre><code>a **b** &lt;c&gt;</code></pre>');
  });
  it('未闭合的代码块：吃到文末，不报错', () => {
    expect(mdToHtml('```js\nx = 1')).toBe('<pre><code>x = 1</code></pre>');
  });
  it('表格：跳过分隔行，表头用 th', () => {
    const h = mdToHtml('| 招式 | 用途 |\n|---|---|\n| 5L | 试探 |');
    expect(h).toBe('<table><tr><th>招式</th><th>用途</th></tr><tr><td>5L</td><td>试探</td></tr></table>');
  });
  it('HTML 一律转义：script、事件属性、javascript: 链接都按文本显示', () => {
    const h = mdToHtml('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[点我](javascript:alert(1))');
    expect(h).not.toMatch(/<script|<img|<a /);
    expect(h).toContain('&lt;script&gt;');
    expect(h).toContain('[点我](javascript:alert(1))');
  });
  it('粗体标记里的转义字符不会拼出标签', () => {
    expect(mdToHtml('**<b>**')).toBe('<p><b>&lt;b&gt;</b></p>');
  });
  it('行分隔符 U+2028 / U+2029 当作换行处理，不会卡死', () => {
    expect(mdToHtml('# title\u2029rest')).toBe('<h3>title</h3><p>rest</p>');
    expect(mdToHtml('a\u2028# b')).toBe('<p>a</p><h3>b</h3>');
  });
});
