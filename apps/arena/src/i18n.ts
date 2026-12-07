import { english } from './english';

export type Language = 'zh' | 'en';
type Preference = Language | 'auto';
const KEY = 'arena.language';

function languageOf(tag: string | null | undefined): Language | undefined {
  const base = tag?.toLowerCase().split('-')[0];
  return base === 'zh' || base === 'en' ? base : undefined;
}

export function resolveLanguage(url: string | null, saved: string | null, languages: readonly string[]): Language {
  return languageOf(url)
    ?? (url === 'auto' ? undefined : languageOf(saved))
    ?? languages.map(languageOf).find(Boolean)
    ?? 'en';
}

function savedLanguage(): string | null {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

const query = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search);
const explicit = query?.get('lang') ?? null;
export const language = query
  ? resolveLanguage(explicit, savedLanguage(), navigator.languages.length ? navigator.languages : [navigator.language])
  : 'zh';
export const languagePreference: Preference =
  explicit === 'auto' ? 'auto' : (languageOf(explicit) ?? languageOf(savedLanguage()) ?? 'auto');

/**
 * Pure formatter behind `t`: picks the catalogue entry for `lang`, then fills `{n}` placeholders.
 * Values are inserted after selecting the message. Callers escape any values used in HTML.
 */
export function formatMessage(lang: Language, message: string, values: readonly unknown[]): string {
  const format = lang === 'en' && Object.hasOwn(english, message) ? english[message]! : message;
  return format.replace(/\{(\d+)\}/g, (original, index: string) =>
    Number(index) < values.length ? String(values[Number(index)]) : original);
}

export function t(message: string, ...values: unknown[]): string {
  return formatMessage(language, message, values);
}

/** Joins list items with the separator of the current language (Chinese 、 / English comma). */
export function list(items: readonly unknown[], lang: Language = language): string {
  return items.map(String).join(lang === 'en' ? ', ' : '、');
}

/** Joins independent clauses (Chinese ； / English semicolon). */
export function clauses(items: readonly unknown[], lang: Language = language): string {
  return items.map(String).join(lang === 'en' ? '; ' : '；');
}

/** Adds the `lang` override to an in-site query string; `lang` comes from the current URL only. */
export function searchWithLanguage(search: string, urlLang: string | null): string {
  const lang = urlLang === 'auto' ? urlLang : languageOf(urlLang);
  if (!lang) return search;
  const [params = '', hash] = search.split('#', 2);
  const q = new URLSearchParams(params);
  q.set('lang', lang);
  return `?${q}${hash === undefined ? '' : `#${hash}`}`;
}

export function withLanguage(search: string): string {
  return searchWithLanguage(search, explicit);
}

export function changeLanguage(preference: Preference): void {
  try {
    if (preference === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, preference);
  } catch { /* URL still works when storage is blocked. */ }
  const next = new URL(window.location.href);
  next.searchParams.set('lang', preference);
  window.location.assign(next);
}

/**
 * Translates static HTML text marked with `data-i18n`: the catalogue key is the trimmed text,
 * and the original leading / trailing whitespace is kept so formatting the HTML cannot break lookups.
 */
export function translateText(text: string, lang: Language = language): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  return m[2] ? `${m[1]}${formatMessage(lang, m[2], [])}${m[3]}` : text;
}

export function groupLabel(group: string): string {
  const season = /^S(\d+) 正式参赛$/.exec(group);
  if (season) return t('S{0} 正式参赛', season[1]);
  const prefix = '参考 · ';
  if (group.startsWith(prefix)) return t('参考 · {0}', groupLabel(group.slice(prefix.length)));
  return t(group);
}
