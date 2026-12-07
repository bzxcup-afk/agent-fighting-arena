import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { english } from '../src/english';
import { clauses, formatMessage, list, resolveLanguage, searchWithLanguage, translateText } from '../src/i18n';

describe('arena language', () => {
  it('uses the first supported browser preference and recognizes regional variants', () => {
    expect(resolveLanguage(null, null, ['fr-FR', 'zh-Hant-TW', 'en-US'])).toBe('zh');
    expect(resolveLanguage(null, null, ['en-GB', 'zh-CN'])).toBe('en');
    expect(resolveLanguage(null, null, ['ja-JP'])).toBe('en');
  });

  it('prioritizes a supported URL override and then the saved manual selection', () => {
    expect(resolveLanguage('en-GB', 'zh', ['zh-TW'])).toBe('en');
    expect(resolveLanguage('fr', 'zh', ['en-US'])).toBe('zh');
    expect(resolveLanguage('auto', 'zh', ['en-US'])).toBe('en');
  });
});

describe('in-site links keep an explicit language', () => {
  it('adds the normalized URL language and keeps other parameters and the hash', () => {
    expect(searchWithLanguage('?mode=fight&p1=a%3Ab#x', 'en-GB')).toBe('?mode=fight&p1=a%3Ab&lang=en#x');
    expect(searchWithLanguage('?mode=board', 'auto')).toBe('?mode=board&lang=auto');
    expect(searchWithLanguage('?mode=board&lang=zh', 'en')).toBe('?mode=board&lang=en');
  });

  it('leaves links alone when the URL has no supported language', () => {
    expect(searchWithLanguage('?mode=roster', null)).toBe('?mode=roster');
    expect(searchWithLanguage('?mode=roster', 'fr')).toBe('?mode=roster');
  });
});

describe('message formatting', () => {
  it('picks the English entry and fills placeholders in any order', () => {
    expect(formatMessage('en', '第 {0} 局', [2])).toBe('Round 2');
    expect(formatMessage('zh', '第 {0} 局', [2])).toBe('第 2 局');
    expect(formatMessage('en', '{0} 获胜', ['A'])).toBe('A wins');
  });

  it('falls back to the source text for unknown messages and keeps missing placeholders', () => {
    expect(formatMessage('en', '未登记的文案 {0} {1}', ['x'])).toBe('未登记的文案 x {1}');
  });

  it('uses language-appropriate separators and punctuation', () => {
    expect(list(['a', 'b'], 'zh')).toBe('a、b');
    expect(list(['a', 'b'], 'en')).toBe('a, b');
    expect(clauses(['a', 'b'], 'en')).toBe('a; b');
    expect(formatMessage('en', '（{0}）', ['xhigh'])).toBe(' (xhigh)');
  });

  it('translates static HTML text by its trimmed content and keeps surrounding whitespace', () => {
    expect(translateText('\n  把对局记录（.json）拖到这里，或 ', 'en')).toBe('\n  Drop a match record (.json) here or ');
    expect(translateText('   ', 'en')).toBe('   ');
  });
});

describe('English catalogue', () => {
  const root = resolve(import.meta.dirname, '../../..');
  const sources = [
    ...['apps/arena/src', 'packages/render/src'].flatMap(dir =>
      readdirSync(join(root, dir)).filter(f => f.endsWith('.ts') && f !== 'english.ts').map(f => join(root, dir, f))),
  ];
  const placeholders = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort().join();
  const unescape = (s: string) => s.replace(/\\(["'`\\])/g, '$1').replace(/\\n/g, '\n');

  it('has an entry for every Chinese t("…") literal in the web app and render package', () => {
    const missing: string[] = [];
    for (const file of sources) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/\bt\(\s*(["'])((?:\\.|(?!\1)[^\\])*)\1/g)) {
        const key = unescape(m[2]!);
        if (/[一-鿿　-〿＀-￯]/.test(key) && !Object.hasOwn(english, key)) missing.push(`${file}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('has an entry for every data-i18n text and title in index.html', () => {
    const html = readFileSync(join(root, 'apps/arena/index.html'), 'utf8');
    const keys = [
      ...[...html.matchAll(/<[^>]*\bdata-i18n\b[^>]*>([^<]*)</g)].map(m => m[1]!.trim()),
      ...[...html.matchAll(/<[^>]*\bdata-i18n-title\b[^>]*>/g)].map(m => /\btitle="([^"]*)"/.exec(m[0])![1]!.trim()),
    ].filter(Boolean);
    expect(keys.length).toBeGreaterThan(5);
    expect(keys.filter(k => !Object.hasOwn(english, k))).toEqual([]);
  });

  it('keeps the same placeholders in every translation', () => {
    const bad = Object.entries(english).filter(([k, v]) => placeholders(k) !== placeholders(v));
    expect(bad).toEqual([]);
  });

  it('has no keys that depend on leading or trailing whitespace', () => {
    expect(Object.keys(english).filter(k => k.trim() !== k && k.trim() !== '')).toEqual([]);
  });
});
