import { readFileSync } from 'node:fs';

/** 通用陪练 AI 的源码（Node 专用；浏览器用 `@arena/ai-runtime/brains/generic.js?raw`） */
export const readGenericBrain = (): string => readFileSync(new URL('../brains/generic.js', import.meta.url), 'utf8');
