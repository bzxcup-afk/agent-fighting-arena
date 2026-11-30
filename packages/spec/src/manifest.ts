import { bodyInputSchema } from './body';
import { z } from 'zod';
import type { ValidationError } from './validate';

export const MAX_KNOBS = 16;

export const knobSchema = z.object({
  value: z.number().finite(),
  min: z.number().finite(),
  max: z.number().finite(),
  description: z.string().max(200),
}).strict().refine(k => k.min <= k.value && k.value <= k.max, { message: '需要 min ≤ value ≤ max' });

export const manifestSchema = z.object({
  body: bodyInputSchema.optional(),
  specVersion: z.literal('0.3'),
  name: z.string().min(1).max(40),
  author: z.object({ model: z.string().max(80), host: z.string().max(80) }).strict().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  strategy: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,31}$/), knobSchema)
    .refine(r => Object.keys(r).length <= MAX_KNOBS, { message: `策略旋钮最多 ${MAX_KNOBS} 个` })
    .optional(),
}).strict();

export type Knob = z.infer<typeof knobSchema>;
export type Manifest = z.infer<typeof manifestSchema>;

export function validateManifest(raw: unknown): { ok: boolean; errors: ValidationError[]; manifest: Manifest | null } {
  const r = manifestSchema.safeParse(raw);
  if (r.success) return { ok: true, errors: [], manifest: r.data };
  const errors = r.error.issues.map(i => ({
    path: `manifest.json#${i.path.join('.')}`,
    actual: i.path.reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string | number, unknown>)[k] : undefined), raw),
    allowed: i.message,
  }));
  return { ok: false, errors, manifest: null };
}

export const strategyDefaults = (m: Manifest | null): Record<string, number> =>
  Object.fromEntries(Object.entries(m?.strategy ?? {}).map(([k, v]) => [k, v.value]));
