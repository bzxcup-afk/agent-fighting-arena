import type { ImageProcessingConfiguration } from '@babylonjs/core';

/** 全屏色调：用曝光做闪白（线性回落）和暗屏（保持到结束）。只影响画面 */
export class ScreenTone {
  private flashLeft = 0;
  private flashFrames = 1;
  private flashAmt = 0;
  private dimLeft = 0;
  private dimAmt = 0;

  constructor(private readonly ipc: ImageProcessingConfiguration, private readonly base = 1) { this.apply(); }

  get exposure(): number {
    const f = this.flashLeft > 0 ? this.flashAmt * (this.flashLeft / this.flashFrames) : 0;
    const d = this.dimLeft > 0 ? this.dimAmt : 0;
    return this.base + f - d;
  }

  flash(frames: number, amount: number): void {
    const now = this.flashLeft > 0 ? this.flashAmt * (this.flashLeft / this.flashFrames) : 0;
    if (amount <= now) return;
    this.flashLeft = this.flashFrames = Math.max(1, frames);
    this.flashAmt = amount;
    this.apply();
  }

  dim(frames: number, amount: number): void {
    const active = this.dimLeft > 0;
    this.dimLeft = Math.max(this.dimLeft, frames);
    this.dimAmt = active ? Math.max(this.dimAmt, amount) : amount;
    this.apply();
  }

  tick(): void {
    if (this.flashLeft > 0) this.flashLeft--;
    if (this.dimLeft > 0) this.dimLeft--;
    this.apply();
  }

  reset(): void { this.flashLeft = 0; this.dimLeft = 0; this.flashAmt = 0; this.dimAmt = 0; this.apply(); }

  private apply(): void { this.ipc.exposure = this.exposure; }
}
