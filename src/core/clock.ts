/**
 * 单调时钟：以 performance.now（单调、不受系统改时间影响）为基准，用 epoch 锚点换算成绝对时间。
 * 当两者出现大偏差（如设备休眠、系统校时）时重新锚定，保证"绝对时刻"可信。
 */
const JUMP_THRESHOLD_MS = 1500;

export interface Clock {
  now(): number;
  /** 可选：从系统挂起恢复后主动重新锚定 */
  reset?(): void;
}

export class MonotonicClock implements Clock {
  private epochAnchor: number;
  private monoAnchor: number;
  private jumpCount = 0;

  constructor(
    private readonly readEpoch: () => number = () => Date.now(),
    private readonly readMono: () => number =
      typeof performance !== 'undefined' ? () => performance.now() : () => Date.now(),
  ) {
    this.epochAnchor = this.readEpoch();
    this.monoAnchor = this.readMono();
  }

  now(): number {
    const mono = this.readMono();
    const projected = this.epochAnchor + (mono - this.monoAnchor);
    const real = this.readEpoch();
    if (Math.abs(real - projected) > JUMP_THRESHOLD_MS) {
      // 休眠/校时导致两套时钟脱节：以系统时间为准重新锚定
      this.jumpCount += 1;
      this.epochAnchor = real;
      this.monoAnchor = mono;
      return real;
    }
    return projected;
  }

  /** 观测到的时钟跳变次数（调试用） */
  get jumps(): number {
    return this.jumpCount;
  }

  /** 重新锚定（从系统挂起恢复后主动调用，避免一次抖动判定） */
  reset(): void {
    this.epochAnchor = this.readEpoch();
    this.monoAnchor = this.readMono();
  }
}

export const systemClock = new MonotonicClock();
