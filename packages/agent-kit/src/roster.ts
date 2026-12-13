import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KitError } from './errors';
import { practiceEntries, type LoadedPool } from './practice';

export const ROSTER = [
  { id: 'spar-pressure', role: 'sparring', style: '压制型' },
  { id: 'spar-zoner', role: 'sparring', style: '控距型' },
  { id: 'spar-counter', role: 'sparring', style: '防反型' },
  { id: 'paper-crane', role: 'example', style: '均衡型（飞行道具 + 升龙）' },
  { id: 'brass-ram', role: 'example', style: '突进压制型' },
] as const satisfies readonly { id: string; role: 'sparring' | 'example'; style: string }[];

/** fighters/ 下的陪练与示例角色按 bal-3 构建；rules-0.7 起按旧角色补飞行道具帧、rules-0.8 起压弹速、rules-0.9 起按 bal-6 补正，不当新版本作品计价 */
export const ROSTER_BALANCE = 'bal-3';

export interface RosterEntry { id: string; role: 'sparring' | 'example' | 'practice'; style: string; name: string; summary: string; built: boolean; cost: { total: number; budget: number } | null; body?: string | null }

export function rosterDir(fightersRoot: string, id: string): string {
  if (!ROSTER.some(r => r.id === id)) throw new KitError('not_found', `没有陪练或示例角色 ${id}；可选：${ROSTER.map(r => r.id).join('、')}`);
  return join(fightersRoot, id);
}

const readJson = (p: string): any => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);

export function listRoster(fightersRoot: string, pool?: LoadedPool | null): RosterEntry[] {
  const base: RosterEntry[] = ROSTER.map(r => {
    const d = join(fightersRoot, r.id);
    const design = existsSync(join(d, 'DESIGN.md')) ? readFileSync(join(d, 'DESIGN.md'), 'utf8') : '';
    const lines = design.split(/\r?\n/).map(l => l.trim());
    const heading = lines.find(l => l.startsWith('# '))?.slice(2) ?? r.id;
    const para = lines.find(l => l && !l.startsWith('#')) ?? r.style;
    const manifest = readJson(join(d, 'manifest.json'));
    const report = readJson(join(d, 'out', 'report.json'));
    return {
      ...r, name: manifest?.name ?? heading, summary: para.slice(0, 200),
      built: existsSync(join(d, 'out', 'frames.json')),
      cost: report?.validation ? { total: report.validation.total, budget: report.validation.budget } : null,
    };
  });
  return pool ? [...base, ...practiceEntries(pool)] : base;
}
