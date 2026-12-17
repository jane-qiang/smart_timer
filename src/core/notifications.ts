import {
  phaseDurationMs,
  ringDurationMs,
  type TimerConfig,
} from './config';
import { milestoneTimes } from './milestones';
import type { Phase, TimerState } from './types';

export interface PlannedNotification {
  /** 本地通知 id（正整数） */
  id: number;
  atMs: number;
  kind: 'preAlert' | 'ring';
  /** 即将结束的阶段 */
  phase: Phase;
  title: string;
  body: string;
  /** bundle / public 下的音效文件名 */
  sound: string;
}

export interface PlanOptions {
  /** 预排多少个完整阶段（默认 4 个阶段 ≈ 2 个周期） */
  phases?: number;
  /** 最多预排多少条（iOS 侧上限 64，留余量） */
  maxItems?: number;
}

/**
 * 预排未来的本地通知：App 被系统冻结/杀掉时，这是"一定能响"的最后一道保险。
 * 只排"未来的"事件；已过去的点不会重复推送。
 */
export function buildNotificationPlan(
  state: TimerState,
  cfg: TimerConfig,
  now: number,
  options: PlanOptions = {},
): PlannedNotification[] {
  const { phases = 4, maxItems = 16 } = options;
  if (!cfg.notificationsEnabled) return [];
  if (state.stage === 'idle' || state.stage === 'paused') return [];

  const items: Omit<PlannedNotification, 'id'>[] = [];

  // 确定起点：若正在响铃，则从铃结束后的阶段起算
  let phase: Phase;
  let startAt: number;
  let endAt: number;
  const inRing = state.stage === 'ring';

  if (inRing) {
    phase = state.ringKind === 'down' ? 'break' : 'class';
    startAt = state.anchorEndAt;
    endAt = startAt + phaseDurationMs(cfg, phase);
  } else {
    phase = state.stage === 'break' ? 'break' : 'class';
    startAt = state.stageStartedAt;
    endAt = state.anchorEndAt;
  }

  const pushPreAlert = (atMs: number, endingPhase: Phase, phaseEndAt: number) => {
    if (atMs <= now) return;
    const minutes = Math.max(1, Math.round((phaseEndAt - atMs) / 60_000));
    items.push({
      atMs,
      kind: 'preAlert',
      phase: endingPhase,
      title: `还剩 ${minutes} 分钟`,
      body: endingPhase === 'class' ? '马上要下课了' : '马上要上课了',
      sound: 'beep.wav',
    });
  };

  const pushRing = (atMs: number, endingPhase: Phase) => {
    if (atMs <= now) return;
    items.push({
      atMs,
      kind: 'ring',
      phase: endingPhase,
      title: endingPhase === 'class' ? '下课时间到' : '上课时间到',
      body: endingPhase === 'class' ? `休息 ${cfg.breakMinutes} 分钟开始` : `上课 ${cfg.classMinutes} 分钟开始`,
      sound: endingPhase === 'class' ? 'bell-down.wav' : 'bell-up.wav',
    });
  };

  for (let i = 0; i < phases && items.length < maxItems; i += 1) {
    if (i === 0 && !inRing) {
      // 当前段：只补尚未触发的提醒点
      for (const m of state.milestones) {
        if (!m.done) pushPreAlert(m.atMs, phase, endAt);
      }
    } else {
      for (const at of milestoneTimes(cfg, startAt, endAt)) pushPreAlert(at, phase, endAt);
    }
    pushRing(endAt, phase);
    if (items.length >= maxItems) break;

    const nextPhase: Phase = phase === 'class' ? 'break' : 'class';
    startAt = endAt + ringDurationMs(cfg);
    endAt = startAt + phaseDurationMs(cfg, nextPhase);
    phase = nextPhase;
  }

  return items
    .sort((a, b) => a.atMs - b.atMs)
    .slice(0, maxItems)
    .map((item, index) => ({ ...item, id: index + 1 }));
}
