import { z } from 'zod';
import { HOST_IDS, ID_RE } from '../campaign-config';

/** 需求单的一节：`## 标题` 下的正文（标题前的文字是无标题的一节） */
export interface OrderSection { title: string; body: string }
/** 定制角色需求单（custom/orders/<id>.md），设计见 docs/specs/2026-12-06-custom-fighters-design.md */
export interface Order {
  id: string; host: typeof HOST_IDS[number]; model: string; effort?: string;
  hours: number; maxTurns: number; spar: number; practice?: string; sections: OrderSection[];
}
/** 模板里的占位 id：没改就报错 */
export const TEMPLATE_ID = 'my-fighter';

const num = z.coerce.number();
const schema = z.object({
  id: z.string().regex(ID_RE, 'id 只能用小写字母、数字和 . @ _ -，且以字母或数字开头')
    .refine(v => v !== TEMPLATE_ID, `id 还是模板里的 ${TEMPLATE_ID}：改成这个作品的 id`),
  host: z.enum(HOST_IDS),
  model: z.string().min(1),
  effort: z.string().min(1).optional(),
  hours: num.pipe(z.number().min(0.1).max(3)).default(3),
  maxTurns: num.pipe(z.number().int().min(1)).default(300),
  spar: num.pipe(z.number().int().min(1).max(200)).default(50),
  practice: z.string().regex(ID_RE).optional(),
}).strict();

export const stripComments = (md: string) => md.replace(/<!--[\s\S]*?-->/g, '');

export function parseOrder(text: string): Order {
  const t = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(t);
  if (!m) throw new Error('需求单开头要有 frontmatter（--- 包起来的 id / host / model 等）');
  const raw: Record<string, string> = {};
  for (const line of m[1]!.split('\n')) {
    const l = line.trim();
    if (!l || l.startsWith('#')) continue;
    const kv = /^([A-Za-z]+)\s*:\s*(.*?)\s*(?:\s#.*)?$/.exec(l);
    if (!kv) throw new Error(`frontmatter 这一行看不懂：${l}`);
    raw[kv[1]!] = kv[2]!.replace(/^(["'])(.*)\1$/, '$2'); // 像 YAML 那样加了引号也行
  }
  const p = schema.safeParse(raw);
  if (!p.success) throw new Error(`需求单不合法：${p.error.issues.map(i => `${i.path.join('.') || '需求单'}: ${i.message}`).join('；')}`);
  const sections: OrderSection[] = [];
  const parts = stripComments(m[2]!).split(/^## +/m);
  const pre = parts.shift()!.trim();
  if (pre) sections.push({ title: '', body: pre });
  for (const part of parts) {
    const nl = part.indexOf('\n');
    const title = (nl < 0 ? part : part.slice(0, nl)).trim();
    const body = nl < 0 ? '' : part.slice(nl + 1).trim();
    if (body) sections.push({ title, body });
  }
  if (!sections.length) throw new Error('需求单没有写任何要求：至少在一节标题下面写点内容');
  const { effort, practice, ...rest } = p.data;
  return { ...rest, ...(effort ? { effort } : {}), ...(practice ? { practice } : {}), sections };
}
