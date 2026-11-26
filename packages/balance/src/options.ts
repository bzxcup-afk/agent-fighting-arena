/** 校验命令行的枚举选项：未给出时用缺省值，拼错直接报错，避免悄悄换成别的口径 */
export function pickOption<T extends string>(value: string | undefined, allowed: readonly T[], fallback: T, name: string): T {
  if (value === undefined) return fallback;
  if ((allowed as readonly string[]).includes(value)) return value as T;
  throw new Error(`--${name} 的值 "${value}" 不合法，只能是：${allowed.join('、')}`);
}
