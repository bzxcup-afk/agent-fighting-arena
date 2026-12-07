export const DEFAULT_STAGE = 'meridian-court';
const labels: Record<string, string> = {
  'meridian-court': '子午台', 'lantern-quay': '照水灯市', practice: '练习台',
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

export function populateStageSelect(select: HTMLSelectElement, requested: string | null): void {
  select.replaceChildren(...stages.map(id => new Option(labels[id] ?? id, id)));
  select.value = resolveStage(requested);
}
