import { describe, expect, it } from 'vitest';
import { sanitizeConfig } from '../src/core/config';
import { deriveView, initialTimerState, reduce } from '../src/core/machine';
import type { Effect, TimerState } from '../src/core/types';

const cfg = sanitizeConfig({
  classMinutes: 40,
  breakMinutes: 10,
  ringSeconds: 30,
  preAlertMinutes: 2,
  preAlertIntervalSec: 30,
  preAlertBeeps: 6,
});

const T0 = 1_700_000_000_000;
const CLASS_MS = 40 * 60_000;
const BREAK_MS = 10 * 60_000;
const RING_MS = 30_000;

function start(at = T0): TimerState {
  return reduce(initialTimerState(), { type: 'START', now: at }, cfg).state;
}

function hasEffect(effects: Effect[], type: Effect['type']): boolean {
  return effects.some((e) => e.type === type);
}

describe('启动与上课倒计时', () => {
  it('START 进入上课段，结束时点 = now + 40 分钟', () => {
    const state = start();
    expect(state.stage).toBe('class');
    expect(state.anchorEndAt).toBe(T0 + CLASS_MS);
    expect(state.milestones).toHaveLength(4);
  });

  it('空闲状态下重复 START 无效', () => {
    const state = start();
    const again = reduce(state, { type: 'START', now: T0 + 1000 }, cfg);
    expect(again.state).toBe(state);
  });

  it('测试模式下时长按秒解释（便于跑完整流程验证）', () => {
    const fast = sanitizeConfig({ ...cfg, secondsPrecision: true, preAlertMinutes: 1 });
    const state = reduce(initialTimerState(), { type: 'START', now: T0 }, fast).state;
    expect(state.anchorEndAt).toBe(T0 + 40_000);
    expect(state.milestones[0].atMs).toBe(T0 + 39_000);
  });

  it('剩余 2 分钟时触发一组 6 声提醒', () => {
    const r = reduce(start(), { type: 'TICK', now: T0 + CLASS_MS - 120_000 }, cfg);
    expect(r.state.stage).toBe('class');
    expect(r.effects).toContainEqual({ type: 'beeps', times: 6 });
  });

  it('挂起后一次性到期多个提醒点，只播一组', () => {
    const r = reduce(start(), { type: 'TICK', now: T0 + CLASS_MS - 55_000 }, cfg);
    const beeps = r.effects.filter((e) => e.type === 'beeps');
    expect(beeps).toHaveLength(1);
    expect(beeps[0]).toEqual({ type: 'beeps', times: 6 });
  });
});

describe('结束响铃与严格串行', () => {
  it('上课到点：进入响铃态，下一阶段未开始', () => {
    const r = reduce(start(), { type: 'TICK', now: T0 + CLASS_MS }, cfg);
    expect(r.state.stage).toBe('ring');
    expect(r.state.ringKind).toBe('down');
    expect(r.state.anchorEndAt).toBe(T0 + CLASS_MS + RING_MS);
    expect(hasEffect(r.effects, 'ring-start')).toBe(true);
    expect(hasEffect(r.effects, 'announce')).toBe(true);
    expect(hasEffect(r.effects, 'phase-start')).toBe(false);
  });

  it('响铃 10 秒后仍在响铃，休息倒计时没有开始', () => {
    const ring = reduce(start(), { type: 'TICK', now: T0 + CLASS_MS }, cfg).state;
    const mid = reduce(ring, { type: 'TICK', now: T0 + CLASS_MS + 10_000 }, cfg);
    expect(mid.state.stage).toBe('ring');
    const view = deriveView(mid.state, cfg, T0 + CLASS_MS + 10_000);
    expect(view.remainingMs).toBe(20_000);
    expect(view.phase).toBeNull();
    expect(view.nextPhase).toBe('break');
  });

  it('铃响满 30 秒后才进入休息，且从完整 10:00 起算', () => {
    const ring = reduce(start(), { type: 'TICK', now: T0 + CLASS_MS }, cfg).state;
    const r = reduce(ring, { type: 'TICK', now: T0 + CLASS_MS + RING_MS }, cfg);
    expect(r.state.stage).toBe('break');
    expect(r.state.anchorEndAt).toBe(T0 + CLASS_MS + RING_MS + BREAK_MS);
    expect(r.state.milestones).toHaveLength(4);
    expect(r.effects).toContainEqual({ type: 'ring-stop' });
    expect(r.effects).toContainEqual({ type: 'phase-start', phase: 'break' });
  });

  it('休息到点响上课铃，铃停后才开始上课', () => {
    const ringDown = reduce(start(), { type: 'TICK', now: T0 + CLASS_MS }, cfg).state;
    const breakState = reduce(ringDown, { type: 'TICK', now: T0 + CLASS_MS + RING_MS }, cfg).state;
    const breakEnd = breakState.anchorEndAt;

    const ringUp = reduce(breakState, { type: 'TICK', now: breakEnd }, cfg);
    expect(ringUp.state.stage).toBe('ring');
    expect(ringUp.state.ringKind).toBe('up');
    expect(ringUp.state.anchorEndAt).toBe(breakEnd + RING_MS);

    const classAgain = reduce(ringUp.state, { type: 'TICK', now: breakEnd + RING_MS }, cfg);
    expect(classAgain.state.stage).toBe('class');
    expect(classAgain.state.anchorEndAt).toBe(breakEnd + RING_MS + CLASS_MS);
    expect(classAgain.state.completedPhases).toBe(2);
  });

  it('提前点停铃声：立即开始下一阶段并从完整时长起算', () => {
    const ring = reduce(start(), { type: 'TICK', now: T0 + CLASS_MS }, cfg).state;
    const stopAt = T0 + CLASS_MS + 8_000;
    const r = reduce(ring, { type: 'STOP_RING', now: stopAt }, cfg);
    expect(r.state.stage).toBe('break');
    expect(r.state.anchorEndAt).toBe(stopAt + BREAK_MS);
    expect(r.effects).toContainEqual({ type: 'ring-stop' });
  });

  it('链式推进不累积漂移：3 轮后仍与计划时刻一致', () => {
    let state = start();
    let t = T0;
    const cycle = CLASS_MS + RING_MS + BREAK_MS + RING_MS;
    const events = [CLASS_MS, RING_MS, BREAK_MS, RING_MS];
    for (let i = 0; i < 3 * 4; i += 1) {
      t += events[i % 4];
      state = reduce(state, { type: 'TICK', now: t }, cfg).state;
    }
    expect(state.stage).toBe('class');
    expect(state.anchorEndAt).toBe(T0 + 3 * cycle + CLASS_MS);
    expect(state.completedPhases).toBe(6);
  });
});

describe('暂停与继续', () => {
  it('暂停冻结剩余时间，继续后按剩余时间重新起算', () => {
    const paused = reduce(start(), { type: 'PAUSE', now: T0 + 600_000 }, cfg);
    expect(paused.state.stage).toBe('paused');
    expect(paused.state.pausedRemainingMs).toBe(CLASS_MS - 600_000);

    const resumed = reduce(paused.state, { type: 'RESUME', now: T0 + 900_000 }, cfg);
    expect(resumed.state.stage).toBe('class');
    expect(resumed.state.anchorEndAt).toBe(T0 + 900_000 + (CLASS_MS - 600_000));
  });

  it('响铃态不允许暂停', () => {
    const ring = reduce(start(), { type: 'TICK', now: T0 + CLASS_MS }, cfg).state;
    const paused = reduce(ring, { type: 'PAUSE', now: T0 + CLASS_MS + 1000 }, cfg);
    expect(paused.state.stage).toBe('ring');
  });

  it('暂停期间 tick 不推进时间', () => {
    const paused = reduce(start(), { type: 'PAUSE', now: T0 + 600_000 }, cfg).state;
    const ticked = reduce(paused, { type: 'TICK', now: T0 + 100_000_000 }, cfg);
    expect(ticked.state).toBe(paused);
  });
});

describe('结束', () => {
  it('STOP 回到空闲并停止所有声音', () => {
    const r = reduce(start(), { type: 'STOP', now: T0 + 5000 }, cfg);
    expect(r.state.stage).toBe('idle');
    expect(r.effects).toContainEqual({ type: 'ring-stop' });
    expect(r.effects).toContainEqual({ type: 'beeps-stop' });
  });
});

describe('派生视图', () => {
  it('上课中展示剩余与进度', () => {
    const state = start();
    const view = deriveView(state, cfg, T0 + 600_000);
    expect(view.phase).toBe('class');
    expect(view.remainingMs).toBe(CLASS_MS - 600_000);
    expect(view.totalMs).toBe(CLASS_MS);
    expect(view.progress).toBeCloseTo(0.25, 3);
    expect(view.preAlertActive).toBe(false);
  });

  it('最后 2 分钟进入警戒态', () => {
    const state = start();
    const view = deriveView(state, cfg, T0 + CLASS_MS - 60_000);
    expect(view.preAlertActive).toBe(true);
  });
});
