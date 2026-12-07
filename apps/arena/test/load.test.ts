import { afterEach, describe, it, expect, vi } from 'vitest';
import { campaignBase, customIndex, displayName, fighterBase, normalizeBase, pickVersion, resolveDataUrl } from '../src/load';

describe('fighterBase', () => {
  it('普通角色在 /fighters/<id>/；战役作品用条目里的 base', () => {
    expect(fighterBase({ id: 'paper-crane', files: [] })).toBe('/fighters/paper-crane/');
    expect(fighterBase({ id: 'anchor-silk-fox', files: [], base: '/campaigns/p2-first/v1/fighters/anchor-silk-fox/' })).toBe('/campaigns/p2-first/v1/fighters/anchor-silk-fox/');
  });
});

describe('战役版本', () => {
  const vs = [1, 3, 2].map(v => ({ v, id: `id${v}`, publishedAt: '2026-11-29T00:00:00.000Z', publisher: null }));
  it('campaignBase：/campaigns/<名>/v<N>/', () => {
    expect(campaignBase({ name: 'p2-first', v: 3 })).toBe('/campaigns/p2-first/v3/');
  });
  it('pickVersion：不指定取最新；接受 "2" 和 "v2"', () => {
    expect(pickVersion(vs, null)).toBe(3);
    expect(pickVersion(vs, '')).toBe(3);
    expect(pickVersion(vs, '2')).toBe(2);
    expect(pickVersion(vs, 'v2')).toBe(2);
  });
  it('pickVersion：版本不存在时报错并列出现有版本；一个版本都没有时也报错', () => {
    expect(() => pickVersion(vs, '9')).toThrow(/没有版本 9（现有 v1、v2、v3）/);
    expect(() => pickVersion([], null)).toThrow(/还没有发布/);
  });
});

describe('顶栏显示名', () => {
  it('有作者模型时带上模型名（镜像战靠它分清两边），没有就只显示角色名', () => {
    const m = (model: string) => ({ author: { model, host: 'x' } }) as never;
    expect(displayName({ name: '纸鹤', manifest: m('deepseek-v4.1-flash') })).toBe('纸鹤 · deepseek-v4.1-flash');
    expect(displayName({ name: '纸鹤', manifest: null })).toBe('纸鹤');
    expect(displayName({ name: '纸鹤', manifest: { name: 'x' } as never })).toBe('纸鹤');
  });
});

describe('customIndex', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stub = (r: Response | Error) => vi.stubGlobal('fetch', async () => { if (r instanceof Error) throw r; return r; });
  it('404：没下过单，返回空', async () => {
    stub(new Response('', { status: 404 }));
    expect(await customIndex()).toEqual([]);
  });
  it('开发服务器回退成 index.html（200 但不是 JSON）：返回空', async () => {
    stub(new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    expect(await customIndex()).toEqual([]);
  });
  it('网络错误：返回空', async () => {
    stub(new Error('offline'));
    expect(await customIndex()).toEqual([]);
  });
  it('正常列表原样返回', async () => {
    const list = [{ id: 'a', files: [], name: 'A', host: 'claude', model: 'm' }];
    stub(new Response(JSON.stringify(list), { status: 200 }));
    expect(await customIndex()).toEqual(list);
  });
});

describe('外部数据基址 resolveDataUrl', () => {
  it('normalizeBase 去掉首尾空白与末尾斜杠', () => {
    expect(normalizeBase(undefined)).toBe('');
    expect(normalizeBase('   ')).toBe('');
    expect(normalizeBase('https://data.example.com/')).toBe('https://data.example.com');
    expect(normalizeBase(' https://data.example.com/// ')).toBe('https://data.example.com');
  });

  it('未配置 dataBase 时所有路径原样返回', () => {
    expect(resolveDataUrl('/campaigns/s2-champion/art.json', '')).toBe('/campaigns/s2-champion/art.json');
    expect(resolveDataUrl('/fighters/paper-crane/', '')).toBe('/fighters/paper-crane/');
  });

  it('配置 dataBase 后只重写 /campaigns/*，保留同源与绝对 URL', () => {
    const base = 'https://data.example.com/';
    expect(resolveDataUrl('/campaigns/index.json', base)).toBe('https://data.example.com/campaigns/index.json');
    expect(resolveDataUrl('/campaigns/s2-champion/v15/fighters/a/', base)).toBe('https://data.example.com/campaigns/s2-champion/v15/fighters/a/');
    expect(resolveDataUrl('/fighters/paper-crane/', base)).toBe('/fighters/paper-crane/');
    expect(resolveDataUrl('/custom/cloud-falcon/', base)).toBe('/custom/cloud-falcon/');
    expect(resolveDataUrl('https://other.example.com/campaigns/x.json', base)).toBe('https://other.example.com/campaigns/x.json');
  });
});
