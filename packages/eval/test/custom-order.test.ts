import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseOrder, stripComments } from '../src/custom/order';
import { newOrder } from '../src/custom/new-order';

const fm = (lines: string) => `---\n${lines}\n---\n`;
const ok = fm('id: thunder-monk\nhost: claude\nmodel: claude-opus-5-5') + '## 招式\n- 掌心雷\n';

describe('parseOrder', () => {
  it('合法单：缺省值与分节', () => {
    const o = parseOrder(ok);
    expect(o).toMatchObject({ id: 'thunder-monk', host: 'claude', model: 'claude-opus-5-5', hours: 3, maxTurns: 300, spar: 50 });
    expect(o.effort).toBeUndefined();
    expect(o.sections).toEqual([{ title: '招式', body: '- 掌心雷' }]);
  });
  it('frontmatter 行尾注释、整行注释被忽略；数字字段转成数字', () => {
    const o = parseOrder(fm('id: a1   # 作品 id\nhost: opencode\nmodel: opencode-go/deepseek-v4.1-flash\n# practice: fighter-pool-1\nhours: 1.5\nspar: 20') + '## 其他\n随意\n');
    expect(o).toMatchObject({ id: 'a1', host: 'opencode', hours: 1.5, spar: 20 });
    expect(o.practice).toBeUndefined();
  });
  it('CRLF', () => {
    expect(parseOrder(ok.replace(/\n/g, '\r\n')).sections[0]!.body).toBe('- 掌心雷');
  });
  it('UTF-8 BOM（记事本 / PowerShell 保存）', () => {
    expect(parseOrder('\uFEFF' + ok).id).toBe('thunder-monk');
  });
  it('值两边成对的引号去掉（像 YAML 那样写也行）', () => {
    const o = parseOrder(fm('id: "a"\nhost: \'claude\'\nmodel: "claude-opus-5-5"  # 注释\neffort: "xhigh"') + '## 招式\n- a\n');
    expect(o).toMatchObject({ id: 'a', host: 'claude', model: 'claude-opus-5-5', effort: 'xhigh' });
  });
  it('正文 # 不受影响', () => {
    const o = parseOrder(fm('id: a\nhost: claude\nmodel: m') + '## 招式\n- #1 号技：上勾拳  # 要能浮空\n');
    expect(o.sections[0]!.body).toBe('- #1 号技：上勾拳  # 要能浮空');
  });
  it('去掉 HTML 注释；空节不保留；标题前的文字作为无标题一节', () => {
    const o = parseOrder(fm('id: a\nhost: claude\nmodel: m') + '先说一句\n## 外形\n<!-- 提示 -->\n## 招式\n<!-- 提示 -->\n- 上勾拳\n');
    expect(o.sections).toEqual([{ title: '', body: '先说一句' }, { title: '招式', body: '- 上勾拳' }]);
  });
  it.each([
    ['没有 frontmatter', '## 招式\n- a\n', /frontmatter/],
    ['缺 model', fm('id: a\nhost: claude') + '## 招式\n- a\n', /model/],
    ['多余字段', fm('id: a\nhost: claude\nmodel: m\ncolor: red') + '## 招式\n- a\n', /color/],
    ['宿主不在枚举里', fm('id: a\nhost: cursor\nmodel: m') + '## 招式\n- a\n', /host/],
    ['hours 越界', fm('id: a\nhost: claude\nmodel: m\nhours: 5') + '## 招式\n- a\n', /hours/],
    ['id 不合法', fm('id: Thunder Monk\nhost: claude\nmodel: m') + '## 招式\n- a\n', /id/],
    ['id 未改', fm('id: my-fighter\nhost: claude\nmodel: m') + '## 招式\n- a\n', /my-fighter/],
    ['所有节都为空', fm('id: a\nhost: claude\nmodel: m') + '## 招式\n<!-- x -->\n', /没有写任何要求/],
  ])('%s → 报错', (_n, text, re) => {
    expect(() => parseOrder(text)).toThrow(re);
  });
  it('stripComments 支持跨行注释', () => {
    expect(stripComments('a<!-- x\ny -->b')).toBe('ab');
  });
});

describe('newOrder', () => {
  it('复制模板、填 id / 宿主 / 模型；填上要求后能直接解析', () => {
    const dir = mkdtempSync(join(tmpdir(), 'orders-'));
    const p = newOrder('thunder-monk', { host: 'opencode', model: 'opencode-go/deepseek-v4.1-flash', ordersDir: dir });
    expect(p).toBe(join(dir, 'thunder-monk.md'));
    const text = readFileSync(p, 'utf8');
    expect(() => parseOrder(text)).toThrow(/没有写任何要求/);
    writeFileSync(p, text + '\n- 掌心雷\n');
    expect(parseOrder(readFileSync(p, 'utf8'))).toMatchObject({ id: 'thunder-monk', host: 'opencode', model: 'opencode-go/deepseek-v4.1-flash' });
  });
  it('目标已存在时拒绝；id 不合法时拒绝', () => {
    const dir = mkdtempSync(join(tmpdir(), 'orders-'));
    newOrder('a', { ordersDir: dir });
    expect(() => newOrder('a', { ordersDir: dir })).toThrow(/已存在/);
    expect(() => newOrder('A B', { ordersDir: dir })).toThrow(/id/);
    expect(existsSync(join(dir, 'A B.md'))).toBe(false);
  });
});
