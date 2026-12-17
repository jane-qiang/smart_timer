/** 内核类型定义：不依赖 DOM / Capacitor，可在 Node 中单测 */

/** 计时段类型：上课 / 休息 */
export type Phase = 'class' | 'break';

/** 铃声类型：down=下课铃（上课段结束），up=上课铃（休息段结束） */
export type RingKind = 'down' | 'up';

/** 状态机主状态。ring 是"响铃中"，此时下一阶段的倒计时尚未开始（严格串行） */
export type Stage = 'idle' | 'class' | 'ring' | 'break' | 'paused';

/** 提前提醒点（绝对时刻） */
export interface Milestone {
  id: string;
  atMs: number;
  done: boolean;
}

/** 状态机内部状态（可整体序列化，用于断点恢复） */
export interface TimerState {
  stage: Stage;
  /** stage === 'ring' 时有效 */
  ringKind: RingKind | null;
  /** 当前段开始时刻（绝对 ms） */
  stageStartedAt: number;
  /** 当前段结束时刻（绝对 ms） */
  anchorEndAt: number;
  /** 暂停时冻结的剩余毫秒 */
  pausedRemainingMs: number;
  /** 暂停前的阶段，用于 RESUME 回到正确位置 */
  pausedStage: Phase | null;
  /** 当前段的提前提醒点 */
  milestones: Milestone[];
  /** 已完成的阶段数（用于"第 N 轮"展示） */
  completedPhases: number;
}

export type TimerEvent =
  | { type: 'START'; now: number }
  | { type: 'TICK'; now: number }
  | { type: 'SYNC'; now: number }
  | { type: 'PAUSE'; now: number }
  | { type: 'RESUME'; now: number }
  | { type: 'STOP_RING'; now: number }
  | { type: 'STOP'; now: number }
  | { type: 'CONFIG_CHANGED'; now: number };

/** 状态机向外抛出的副作用，由 Engine 转交给平台层 */
export type Effect =
  | { type: 'beeps'; times: number }
  | { type: 'beeps-stop' }
  | { type: 'ring-start'; kind: RingKind }
  | { type: 'ring-stop' }
  | { type: 'announce'; kind: RingKind }
  | { type: 'phase-start'; phase: Phase }
  | { type: 'notify-reschedule' }
  | { type: 'persist' }
  | { type: 'align'; missedPhases: number };

/** 供 UI 渲染的派生视图（UI 不参与任何时间计算） */
export interface TimerView {
  stage: Stage;
  ringKind: RingKind | null;
  /** 当前计时段；ring/paused/idle 时为 null 或暂停前阶段 */
  phase: Phase | null;
  remainingMs: number;
  totalMs: number;
  /** 0..1，已流逝占比 */
  progress: number;
  ringRemainingMs: number;
  ringTotalMs: number;
  /** 是否处于"最后 N 分钟"警戒区间（仅 class/break） */
  preAlertActive: boolean;
  /** 响铃结束后将进入的阶段 */
  nextPhase: Phase | null;
  completedPhases: number;
}
