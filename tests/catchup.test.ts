import { describe, expect, it } from 'vitest';
import { MonotonicClock } from '../src/core/clock';
import { sanitizeConfig } from '../src/core/config';
import {
  isSnapshotFresh,
  stateFromSnapshot,
  SNAPSHOT_TTL_MS,
  TimerEngine,
  type RuntimeSnapshot,
  type TimerPorts,
} from '../src/core/engine';
import { initialTimerState, reduce } from '../src/core/machine';
import type { TimerState } from '../src/core/types';

const cfg = sanitizeConfig({
  classMinutes: 40,
  breakMinutes: 10,
  ringSeconds: 30,
  preAlertMinutes: 2,
});

const T0 = 1_700_000_000_000;
const CLASS_MS = 40 * 60_000;
const BREAK_MS = 10 * 60_000;
const RING_MS = 30_000;
const CYCLE = CLASS_MS + RING_MS + BREAK_MS + RING_MS;

function start(): TimerState {
  return reduce(initialTimerState(), { type: 'START', now: T0 }, cfg).state;
}

describe('中断恢复（追赶）', () => {
  it('刚过上课结束点：恢复为响铃态而不是直接进入休息', () => {
    const r = reduce(start(), { type: 'SYNC', now: T0 + CLASS_MS + 5_000 }, cfg);
    expect(r.state.stage).toBe('ring');
    expect(r.state.ringKind).toBe('down');
    const ringStarts = r.effects.filter((e) => e.type === 'ring-start');
    expect(ringStarts).toHaveLength(1);
  });

  it('已过完整响铃窗口：直接进入休息，且不补响铃声', () => {
    const r = reduce(start(), { type: 'SYNC', now: T0 + CLASS_MS + RING_MS + 1_000 }, cfg);
    expect(r.state.stage).toBe('break');
    expect(r.state.anchorEndAt).toBe(T0 + CLASS_MS + RING_MS + BREAK_MS);
    expect(r.effects.some((e) => e.type === 'ring-start')).toBe(false);
  });

  it('中断两个周期：对齐到当前真实阶段，最多只响一次铃并给出提示', () => {
    const r = reduce(start(), { type: 'SYNC', now: T0 + 2 * CYCLE + 1_000 }, cfg);
    expect(r.state.stage).toBe('class');
    expect(r.state.anchorEndAt).toBe(T0 + 2 * CYCLE + CLASS_MS);
    expect(r.effects.filter((e) => e.type === 'ring-start').length).toBeLessThanOrEqual(1);
    expect(r.effects.some((e) => e.type === 'align')).toBe(true);
  });

  it('中断过久（超过最大追赶步数）：以当前时刻重新对齐', () => {
    const now = T0 + 6 * CYCLE + 12_345;
    const r = reduce(start(), { type: 'SYNC', now }, cfg);
    expect(r.state.stage).toBe('class');
    expect(r.state.anchorEndAt).toBe(now + CLASS_MS);
    expect(r.effects.some((e) => e.type === 'align')).toBe(true);
  });

  it('挂起期间跨过提醒点：恢复时补发一组提醒', () => {
    const r = reduce(start(), { type: 'SYNC', now: T0 + CLASS_MS - 50_000 }, cfg);
    const beeps = r.effects.filter((e) => e.type === 'beeps');
    expect(beeps).toHaveLength(1);
  });
});

describe('快照恢复', () => {
  const snapshot = (stage: TimerState['stage'], savedAt: number): RuntimeSnapshot => ({
    v: 1,
    config: cfg,
    state: { ...initialTimerState(), stage, anchorEndAt: T0 + 1000 },
    savedAt,
  });

  it('12 小时内的运行快照可恢复', () => {
    expect(isSnapshotFresh(snapshot('class', T0), T0 + 60_000)).toBe(true);
  });

  it('过期快照视为无效（如隔天回到教室）', () => {
    expect(isSnapshotFresh(snapshot('break', T0), T0 + SNAPSHOT_TTL_MS + 1)).toBe(false);
  });

  it('空闲快照不做恢复', () => {
    expect(isSnapshotFresh(snapshot('idle', T0), T0 + 1000)).toBe(false);
    expect(stateFromSnapshot(null).stage).toBe('idle');
  });
});

const silentPorts: TimerPorts = {
  beeps: () => undefined,
  stopBeeps: () => undefined,
  ringStart: () => undefined,
  ringStop: () => undefined,
  announce: () => undefined,
  phaseStart: () => undefined,
  rescheduleNotifications: () => undefined,
  persist: () => undefined,
  onAlign: () => undefined,
};

describe('引擎推送', () => {
  it('时间流逝但状态对象未变时，仍把新的剩余时间推给 UI', () => {
    let now = T0;
    const clock = { now: () => now };
    const engine = new TimerEngine(initialTimerState(), cfg, silentPorts, clock);
    const remaining: number[] = [];
    engine.subscribe((view) => remaining.push(view.remainingMs));

    engine.startTimer();
    now += 1_000;
    engine.dispatch({ type: 'TICK', now });

    expect(remaining[remaining.length - 1]).toBe(CLASS_MS - 1_000);
    expect(remaining.length).toBeGreaterThanOrEqual(2);
  });

  it('同一秒内多次 tick 不重复推送', () => {
    let now = T0;
    const clock = { now: () => now };
    const engine = new TimerEngine(initialTimerState(), cfg, silentPorts, clock);
    let count = 0;
    engine.subscribe(() => {
      count += 1;
    });

    engine.startTimer();
    const baseline = count;
    now += 100;
    engine.dispatch({ type: 'TICK', now });
    now += 100;
    engine.dispatch({ type: 'TICK', now });

    expect(count).toBe(baseline);
  });
});

describe('单调时钟', () => {
  it('正常情况按单调推进换算绝对时间', () => {
    let epoch = 1_000_000;
    let mono = 0;
    const clock = new MonotonicClock(() => epoch, () => mono);
    mono += 5_000;
    epoch += 5_000;
    expect(clock.now()).toBe(1_005_000);
  });

  it('系统时钟被大幅调整时以系统时间为准重新锚定', () => {
    let epoch = 1_000_000;
    let mono = 0;
    const clock = new MonotonicClock(() => epoch, () => mono);
    mono += 100;
    epoch += 60_000; // 用户手动改时间 / NTP 校时
    expect(clock.now()).toBe(1_060_000);
    expect(clock.jumps).toBe(1);
  });

  it('设备休眠导致单调时钟落后时同样重新锚定', () => {
    let epoch = 1_000_000;
    let mono = 0;
    const clock = new MonotonicClock(() => epoch, () => mono);
    epoch += 3_600_000; // 睡了一小时，单调时钟只走了 100ms
    mono += 100;
    expect(clock.now()).toBe(4_600_000);
  });
});
