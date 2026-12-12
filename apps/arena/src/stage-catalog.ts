import { parseAmbient, type AmbientConfig } from '@arena/render';
import { t } from './i18n';
export const DEFAULT_STAGE = 'sakura-peak';
const labels: Record<string, string> = {
  'sakura-peak': t("樱雪峰"), 'meridian-court': t("子午台"), 'lantern-quay': t("照水灯市"), practice: t("练习台"),
};

const assets = import.meta.glob<string>('../../../stages/*/stage.glb', {
  eager: true, import: 'default', query: '?url',
});
export const stageUrls = new Map(Object.entries(assets).map(([path, url]) => [path.split('/').at(-2)!, url]));
const stages = [DEFAULT_STAGE, ...[...stageUrls.keys()].filter(id => id !== DEFAULT_STAGE).sort(), 'practice'];

export function resolveStage(id: string | null): string {
  if (!id) return DEFAULT_STAGE;
  return stageUrls.has(id) ? id : 'practice';
}

const ambientFiles = import.meta.glob<string>('../../../stages/*/ambient.json', {
  eager: true, import: 'default', query: '?raw',
});
const ambients = new Map<string, AmbientConfig>();
for (const [path, source] of Object.entries(ambientFiles)) {
  const id = path.split('/').at(-2)!;
  // 读原文再解析，坏的 JSON 不会让 Vite 构建或页面入口失败。
  try {
    const parsed = parseAmbient(JSON.parse(source));
    if (parsed.ok) ambients.set(id, parsed.value);
    else console.warn(t("场景 {0} 的 ambient.json 无效：{1}", id, parsed.error));
  } catch (error) {
    console.warn(t("场景 {0} 的 ambient.json 无效：{1}", id, (error as Error).message));
  }
}

export function stageAmbient(id: string | null, opts: { reducedMotion?: boolean } = {}): AmbientConfig | null {
  if (opts.reducedMotion) return null;
  const resolved = resolveStage(id);
  return resolved === 'practice' ? null : ambients.get(resolved) ?? null;
}

export const prefersReducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export type FxQuality = 'full' | 'low';
export const fxQuality = (q: URLSearchParams): FxQuality => (q.get('fx') === 'low' ? 'low' : 'full');

export function populateStageSelect(select: HTMLSelectElement, requested: string | null): void {
  select.replaceChildren(...stages.map(id => new Option(labels[id] ?? id, id)));
  select.value = resolveStage(requested);
}
