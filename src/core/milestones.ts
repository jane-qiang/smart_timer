import { preAlertLeadMs, type TimerConfig } from './config';
import type { Milestone } from './types';

/**
 * 计算一个计时段内的全部提前提醒时刻（绝对 ms）。
 * 默认：结束时点前 2 分钟开始，每 30 秒一个点 → 2:00 / 1:30 / 1:00 / 0:30。
 * 规则：只保留落在 (startAt, endsAt) 之间的点；阶段时长不足时自动减少点位。
 */
export function milestoneTimes(cfg: TimerConfig, startAt: number, endsAt: number): number[] {
  const lead = preAlertLeadMs(cfg);
  if (lead <= 0) return [];

  const first = endsAt - lead;
  const step = cfg.preAlertIntervalSec > 0 ? cfg.preAlertIntervalSec * 1000 : 0;
  const times: number[] = [];

  if (step <= 0) {
    if (first > startAt && first < endsAt) times.push(first);
    return times;
  }

  for (let at = first; at < endsAt; at += step) {
    if (at > startAt) times.push(at);
  }
  return times;
}

export function buildMilestones(cfg: TimerConfig, startAt: number, endsAt: number): Milestone[] {
  return milestoneTimes(cfg, startAt, endsAt).map((atMs, index) => ({
    id: `m${index}`,
    atMs,
    done: false,
  }));
}

/**
 * 结算到期的提醒点：返回已到期的数量 + 更新后的列表（到期点标记 done）。
 * 挂起恢复时可能有多个点同时到期，调度层只播一组"嘀嘀嘀"，不叠加。
 */
export function settleMilestones(
  milestones: Milestone[],
  now: number,
): { milestones: Milestone[]; due: number } {
  let due = 0;
  let changed = false;
  const next = milestones.map((m) => {
    if (!m.done && m.atMs <= now) {
      due += 1;
      changed = true;
      return { ...m, done: true };
    }
    return m;
  });
  return { milestones: changed ? next : milestones, due };
}

/** 把已经错过的点静默标记为完成（恢复对齐后使用，避免一次性补响） */
export function skipPast(milestones: Milestone[], now: number): Milestone[] {
  return milestones.map((m) => (!m.done && m.atMs <= now ? { ...m, done: true } : m));
}
