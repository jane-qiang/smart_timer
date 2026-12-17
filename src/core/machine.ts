import { phaseDurationMs, preAlertLeadMs, ringDurationMs, type TimerConfig } from './config';
import { buildMilestones, settleMilestones } from './milestones';
import type { Effect, Phase, TimerEvent, TimerState, TimerView } from './types';

/** 单次推进最多追赶的边界数；超过则视为"中断过久"，直接重新对齐 */
const MAX_CATCHUP_STEPS = 8;

export function initialTimerState(): TimerState {
  return {
    stage: 'idle',
    ringKind: null,
    stageStartedAt: 0,
    anchorEndAt: 0,
    pausedRemainingMs: 0,
    pausedStage: null,
    milestones: [],
    completedPhases: 0,
  };
}

function enterPhase(state: TimerState, phase: Phase, startAt: number, cfg: TimerConfig): TimerState {
  const endAt = startAt + phaseDurationMs(cfg, phase);
  return {
    ...state,
    stage: phase,
    ringKind: null,
    stageStartedAt: startAt,
    anchorEndAt: endAt,
    pausedStage: null,
    pausedRemainingMs: 0,
    milestones: buildMilestones(cfg, startAt, endAt),
  };
}

function enterRing(state: TimerState, kind: 'down' | 'up', startAt: number, cfg: TimerConfig): TimerState {
  return {
    ...state,
    stage: 'ring',
    ringKind: kind,
    stageStartedAt: startAt,
    anchorEndAt: startAt + ringDurationMs(cfg),
    milestones: [],
    completedPhases: state.completedPhases + 1,
  };
}

/**
 * 按"链式时间轴"推进到 now：
 * 上课 [start, end) → 下课铃 [end, end+30s) → 休息 [.., +B) → 上课铃 [.., +30s) → 上课 ...
 * 每一段都从上一段的计划结束时刻起算，因此不会因 tick 迟到而累积漂移。
 */
function advance(
  state: TimerState,
  cfg: TimerConfig,
  now: number,
): { state: TimerState; crossed: number } {
  let current = state;
  let crossed = 0;

  while (now >= current.anchorEndAt && crossed < MAX_CATCHUP_STEPS) {
    if (current.stage === 'class') {
      current = enterRing(current, 'down', current.anchorEndAt, cfg);
    } else if (current.stage === 'break') {
      current = enterRing(current, 'up', current.anchorEndAt, cfg);
    } else if (current.stage === 'ring') {
      const nextPhase: Phase = current.ringKind === 'down' ? 'break' : 'class';
      current = enterPhase(current, nextPhase, current.anchorEndAt, cfg);
    } else {
      break;
    }
    crossed += 1;
  }

  // 中断时间超过 MAX 个边界（如设备关机数小时）：直接以 now 为锚点重新开始当前应处阶段
  if (crossed >= MAX_CATCHUP_STEPS && now >= current.anchorEndAt) {
    const phase: Phase =
      current.stage === 'ring'
        ? current.ringKind === 'down'
          ? 'break'
          : 'class'
        : current.stage === 'break'
          ? 'break'
          : 'class';
    current = enterPhase(current, phase, now, cfg);
  }

  return { state: current, crossed };
}

/** 边界跨越后应有的声音/播报副作用；跨多个边界时只保证"最终状态"的声音正确，不连续补响 */
function boundaryEffects(prevStage: TimerState['stage'], next: TimerState): Effect[] {
  const effects: Effect[] = [];

  if (prevStage === 'ring' && next.stage !== 'ring') {
    effects.push({ type: 'ring-stop' });
  }

  if (next.stage === 'ring' && next.ringKind) {
    if (prevStage === 'ring') effects.push({ type: 'ring-stop' });
    effects.push({ type: 'beeps-stop' });
    effects.push({ type: 'ring-start', kind: next.ringKind });
    effects.push({ type: 'announce', kind: next.ringKind });
  } else if (next.stage === 'class' || next.stage === 'break') {
    effects.push({ type: 'phase-start', phase: next.stage });
  }

  return effects;
}

function progress(state: TimerState, cfg: TimerConfig, now: number): ReduceResult {
  const advanced = advance(state, cfg, now);
  let next = advanced.state;
  const effects = boundaryEffects(state.stage, next);

  if (next.stage === 'class' || next.stage === 'break') {
    const settled = settleMilestones(next.milestones, now);
    if (settled.due > 0) {
      next = { ...next, milestones: settled.milestones };
      // 挂起后可能有多个点同时到期，只播一组，绝不叠加
      effects.push({ type: 'beeps', times: cfg.preAlertBeeps });
    } else if (settled.milestones !== next.milestones) {
      next = { ...next, milestones: settled.milestones };
    }
  }

  if (advanced.crossed > 1) {
    effects.push({ type: 'align', missedPhases: advanced.crossed });
  }

  if (next !== state) {
    effects.push({ type: 'notify-reschedule' }, { type: 'persist' });
  }

  return { state: next, effects };
}

export interface ReduceResult {
  state: TimerState;
  effects: Effect[];
}

/** 纯函数状态机：reduce(state, event, config) → 新状态 + 副作用列表 */
export function reduce(state: TimerState, event: TimerEvent, cfg: TimerConfig): ReduceResult {
  switch (event.type) {
    case 'START': {
      if (state.stage !== 'idle') return { state, effects: [] };
      const next = enterPhase(initialTimerState(), 'class', event.now, cfg);
      return {
        state: next,
        effects: [
          { type: 'phase-start', phase: 'class' },
          { type: 'notify-reschedule' },
          { type: 'persist' },
        ],
      };
    }

    case 'TICK':
    case 'SYNC': {
      if (state.stage === 'idle' || state.stage === 'paused') return { state, effects: [] };
      return progress(state, cfg, event.now);
    }

    case 'PAUSE': {
      if (state.stage !== 'class' && state.stage !== 'break') return { state, effects: [] };
      const remaining = Math.max(0, state.anchorEndAt - event.now);
      return {
        state: { ...state, stage: 'paused', pausedStage: state.stage, pausedRemainingMs: remaining },
        effects: [{ type: 'beeps-stop' }, { type: 'notify-reschedule' }, { type: 'persist' }],
      };
    }

    case 'RESUME': {
      if (state.stage !== 'paused' || !state.pausedStage) return { state, effects: [] };
      const phase = state.pausedStage;
      const startAt = event.now;
      const endAt = startAt + state.pausedRemainingMs;
      return {
        state: {
          ...state,
          stage: phase,
          ringKind: null,
          stageStartedAt: startAt,
          anchorEndAt: endAt,
          pausedStage: null,
          pausedRemainingMs: 0,
          milestones: buildMilestones(cfg, startAt, endAt),
        },
        effects: [{ type: 'notify-reschedule' }, { type: 'persist' }],
      };
    }

    case 'STOP_RING': {
      if (state.stage !== 'ring' || !state.ringKind) return { state, effects: [] };
      const nextPhase: Phase = state.ringKind === 'down' ? 'break' : 'class';
      return {
        state: enterPhase(state, nextPhase, event.now, cfg),
        effects: [
          { type: 'ring-stop' },
          { type: 'phase-start', phase: nextPhase },
          { type: 'notify-reschedule' },
          { type: 'persist' },
        ],
      };
    }

    case 'STOP': {
      return {
        state: initialTimerState(),
        effects: [
          { type: 'ring-stop' },
          { type: 'beeps-stop' },
          { type: 'notify-reschedule' },
          { type: 'persist' },
        ],
      };
    }

    case 'CONFIG_CHANGED': {
      return { state, effects: [{ type: 'notify-reschedule' }, { type: 'persist' }] };
    }

    default:
      return { state, effects: [] };
  }
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

export function deriveView(state: TimerState, cfg: TimerConfig, now: number): TimerView {
  const common = {
    ringKind: state.ringKind,
    completedPhases: state.completedPhases,
  };

  if (state.stage === 'idle') {
    const totalMs = phaseDurationMs(cfg, 'class');
    return {
      ...common,
      stage: 'idle',
      phase: null,
      remainingMs: totalMs,
      totalMs,
      progress: 0,
      ringRemainingMs: 0,
      ringTotalMs: ringDurationMs(cfg),
      preAlertActive: false,
      nextPhase: null,
    };
  }

  if (state.stage === 'paused') {
    const phase = state.pausedStage;
    const totalMs = phase ? phaseDurationMs(cfg, phase) : state.pausedRemainingMs;
    const remainingMs = state.pausedRemainingMs;
    return {
      ...common,
      stage: 'paused',
      phase,
      remainingMs,
      totalMs,
      progress: totalMs > 0 ? clamp01(1 - remainingMs / totalMs) : 0,
      ringRemainingMs: 0,
      ringTotalMs: ringDurationMs(cfg),
      preAlertActive: cfg.preAlertMinutes > 0 && remainingMs <= preAlertLeadMs(cfg),
      nextPhase: null,
    };
  }

  if (state.stage === 'ring') {
    const totalMs = ringDurationMs(cfg);
    const remainingMs = Math.max(0, state.anchorEndAt - now);
    return {
      ...common,
      stage: 'ring',
      phase: null,
      remainingMs,
      totalMs,
      progress: totalMs > 0 ? clamp01(1 - remainingMs / totalMs) : 0,
      ringRemainingMs: remainingMs,
      ringTotalMs: totalMs,
      preAlertActive: false,
      nextPhase: state.ringKind === 'down' ? 'break' : 'class',
    };
  }

  const phase: Phase = state.stage === 'break' ? 'break' : 'class';
  const totalMs = phaseDurationMs(cfg, phase);
  const remainingMs = Math.max(0, state.anchorEndAt - now);
  return {
    ...common,
    stage: state.stage,
    phase,
    remainingMs,
    totalMs,
    progress: totalMs > 0 ? clamp01(1 - remainingMs / totalMs) : 0,
    ringRemainingMs: 0,
    ringTotalMs: ringDurationMs(cfg),
    preAlertActive: cfg.preAlertMinutes > 0 && remainingMs <= preAlertLeadMs(cfg),
    nextPhase: phase === 'class' ? 'break' : 'class',
  };
}
