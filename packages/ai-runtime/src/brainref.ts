import { GENERIC_STYLES, isGenericStyle } from './styles';

export interface BrainChoice { name: string; source: string; strategy: Record<string, number> }

/** 浏览器与 harness 共用的 AI 选择规则（文件路径由 harness 在调用前处理） */
export function chooseBrain(
  spec: string | undefined,
  own: { source: string | null; strategy: Record<string, number> },
  genericSource: string,
): BrainChoice {
  if (spec === undefined || spec === 'self') {
    if (own.source !== null) return { name: 'brain.js', source: own.source, strategy: { ...own.strategy } };
    const custom = Object.keys(own.strategy).length > 0;
    return {
      name: custom ? 'generic:manifest' : 'generic:balanced',
      source: genericSource,
      strategy: { ...GENERIC_STYLES.balanced, ...own.strategy },
    };
  }
  if (spec === 'generic' || spec.startsWith('generic:')) {
    const style = spec.split(':')[1] ?? 'balanced';
    if (!isGenericStyle(style)) throw new Error(`未知的通用 AI 风格 "${style}"，可选：${Object.keys(GENERIC_STYLES).join('、')}`);
    return { name: `generic:${style}`, source: genericSource, strategy: { ...GENERIC_STYLES[style] } };
  }
  throw new Error(`无法识别的 AI 写法 "${spec}"：可用 self、generic 或 generic:<风格>`);
}
