export type Translate = (message: string, ...values: unknown[]) => string;

/** Default formatter for render package callers that have no language catalogue. */
export function formatText(message: string, ...values: unknown[]): string {
  return message.replace(/\{(\d+)\}/g, (original, index: string) =>
    Number(index) < values.length ? String(values[Number(index)]) : original);
}
