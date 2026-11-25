export const NORMAL_SLOTS = ['5L', '5H', '2L', 'j.H'] as const;
export const SPECIAL_SLOTS = ['5SP', '6SP', '2SP'] as const;
export type NormalSlot = (typeof NORMAL_SLOTS)[number];
export type SpecialSlot = (typeof SPECIAL_SLOTS)[number];
export type Slot = NormalSlot | SpecialSlot | 'super';
export const ALL_SLOTS: readonly Slot[] = [...NORMAL_SLOTS, ...SPECIAL_SLOTS, 'super'];

export const isNormal = (s: Slot): s is NormalSlot => (NORMAL_SLOTS as readonly string[]).includes(s);
export const isSpecial = (s: Slot): s is SpecialSlot => (SPECIAL_SLOTS as readonly string[]).includes(s);
