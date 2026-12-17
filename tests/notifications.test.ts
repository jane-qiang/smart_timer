import { describe, expect, it } from 'vitest';
import { sanitizeConfig } from '../src/core/config';
import { initialTimerState, reduce } from '../src/core/machine';
import { buildNotificationPlan } from '../src/core/notifications';

const cfg = sanitizeConfig({
  classMinutes: 40,
  breakMinutes: 10,
  ringSeconds: 30,
  preAlertMinutes: 2,
  preAlertIntervalSec: 30,
  notificationsEnabled: true,
});

const T0 = 1_700_000_000_000;
const CLASS_MS = 40 * 60_000;
const RING_MS = 30_000;

function running(): ReturnType<typeof initialTimerState> {
  return reduce(initialTimerState(), { type: 'START', now: T0 }, cfg).state;
}

describe('本地通知预排', () => {
  it('上课段：预排 4 个提醒点 + 1 个下课铃', () => {
    const plan = buildNotificationPlan(running(), cfg, T0 + 10_000, { phases: 1 });
    const preAlerts = plan.filter((p) => p.kind === 'preAlert');
    const rings = plan.filter((p) => p.kind === 'ring');
    expect(preAlerts).toHaveLength(4);
    expect(rings).toHaveLength(1);
    expect(rings[0].atMs).toBe(T0 + CLASS_MS);
    expect(rings[0].sound).toBe('bell-down.wav');
    expect(rings[0].title).toBe('下课时间到');
  });

  it('预排时间升序、id 从 1 连续递增', () => {
    const plan = buildNotificationPlan(running(), cfg, T0);
    const times = plan.map((p) => p.atMs);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(plan.map((p) => p.id)).toEqual(plan.map((_, i) => i + 1));
  });

  it('会预排到后续阶段（覆盖 App 被杀的场景）', () => {
    const plan = buildNotificationPlan(running(), cfg, T0);
    expect(plan.length).toBeGreaterThan(5);
    expect(plan.some((p) => p.phase === 'break' && p.kind === 'ring')).toBe(true);
    expect(plan.some((p) => p.sound === 'bell-up.wav')).toBe(true);
  });

  it('数量有上限，避免超出系统通知条数限制', () => {
    const plan = buildNotificationPlan(running(), cfg, T0, { maxItems: 8 });
    expect(plan.length).toBeLessThanOrEqual(8);
  });

  it('正在响铃时从铃结束后的阶段开始预排', () => {
    const ring = reduce(running(), { type: 'TICK', now: T0 + CLASS_MS }, cfg).state;
    const plan = buildNotificationPlan(ring, cfg, T0 + CLASS_MS + 5_000);
    const first = plan[0];
    expect(first.phase).toBe('break');
    expect(first.atMs).toBeGreaterThan(T0 + CLASS_MS + RING_MS);
  });

  it('暂停 / 空闲 / 关闭通知时不预排', () => {
    const paused = reduce(running(), { type: 'PAUSE', now: T0 + 1000 }, cfg).state;
    expect(buildNotificationPlan(paused, cfg, T0 + 2000)).toEqual([]);
    expect(buildNotificationPlan(initialTimerState(), cfg, T0)).toEqual([]);
    const off = sanitizeConfig({ ...cfg, notificationsEnabled: false });
    expect(buildNotificationPlan(running(), off, T0)).toEqual([]);
  });

  it('已过去的提醒点不会再次预排', () => {
    const plan = buildNotificationPlan(running(), cfg, T0 + CLASS_MS - 60_000);
    expect(plan.every((p) => p.atMs > T0 + CLASS_MS - 60_000)).toBe(true);
  });
});
