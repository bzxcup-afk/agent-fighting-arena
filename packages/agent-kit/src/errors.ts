export type KitCode = 'bad_input' | 'not_found' | 'quota' | 'not_built' | 'build_failed' | 'submitted' | 'env';
export class KitError extends Error {
  constructor(readonly code: KitCode, message: string) { super(message); this.name = 'KitError'; }
}
