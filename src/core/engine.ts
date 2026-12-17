import type { Clock } from './clock';
import type { TimerConfig } from './config';
import { deriveView, initialTimerState, reduce } from './machine';
import type { Phase, RingKind, Stage, TimerEvent, TimerState, TimerView } from './types';

export interface RuntimeSnapshot {
  v: 1;
  config: TimerConfig;
  state: TimerState;
  savedAt: number;
}

/** 平台能力出口：核心只声明"要发生什么"，不关心怎么实现 */
export interface TimerPorts {
  beeps(times: number): void;
  stopBeeps(): void;
  ringStart(kind: RingKind): void;
  ringStop(): void;
  announce(kind: RingKind): void;
  phaseStart(phase: Phase): void;
  rescheduleNotifications(state: TimerState, cfg: TimerConfig): void;
  persist(snapshot: RuntimeSnapshot): void;
  onAlign(missedPhases: number): void;
}

const TICK_INTERVAL_MS = 250;
const PERSIST_INTERVAL_MS = 1000;

/**
 * 引擎：唯一的时间推进入口（每 250ms tick 一次 + 每次回到前台 sync 一次）。
 * tick 是幂等的——同一时刻多调用几次不会改变结果。
 */
export class TimerEngine {
  private state: TimerState;
  private config: TimerConfig;
  private timerId: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<(view: TimerView, state: TimerState) => void>();
  private lastPersistAt = 0;
  private lastPersistedStage: Stage = 'idle';
  private lastEmitKey = '';

  constructor(
    initialState: TimerState,
    config: TimerConfig,
    private readonly ports: TimerPorts,
    private readonly clock: Clock,
  ) {
    this.state = initialState;
    this.config = config;
    this.lastPersistedStage = initialState.stage;
  }

  get currentState(): TimerState {
    return this.state;
  }

  get currentConfig(): TimerConfig {
    return this.config;
  }

  getView(): TimerView {
    return deriveView(this.state, this.config, this.clock.now());
  }

  subscribe(listener: (view: TimerView, state: TimerState) => void): () => void {
    this.listeners.add(listener);
    const view = this.getView();
    this.lastEmitKey = this.viewKey(view);
    listener(view, this.state);
    return () => this.listeners.delete(listener);
  }

  /** 只在"看得见的内容"变化时通知 UI（每秒一次级别），避免 250ms tick 造成无谓重渲染 */
  private emit(): void {
    const view = this.getView();
    const key = this.viewKey(view);
    if (key === this.lastEmitKey) return;
    this.lastEmitKey = key;
    for (const listener of this.listeners) listener(view, this.state);
  }

  private viewKey(view: TimerView): string {
    return [
      view.stage,
      view.ringKind ?? '',
      Math.ceil(view.remainingMs / 1000),
      view.preAlertActive ? 1 : 0,
      view.completedPhases,
    ].join(':');
  }

  dispatch(event: TimerEvent): void {
    const { state, effects } = reduce(this.state, event, this.config);
    this.state = state;
    for (const effect of effects) this.applyEffect(effect);
    this.emit();
  }

  private applyEffect(effect: ReturnType<typeof reduce>['effects'][number]): void {
    switch (effect.type) {
      case 'beeps':
        this.ports.beeps(effect.times);
        break;
      case 'beeps-stop':
        this.ports.stopBeeps();
        break;
      case 'ring-start':
        this.ports.ringStart(effect.kind);
        break;
      case 'ring-stop':
        this.ports.ringStop();
        break;
      case 'announce':
        this.ports.announce(effect.kind);
        break;
      case 'phase-start':
        this.ports.phaseStart(effect.phase);
        break;
      case 'notify-reschedule':
        this.ports.rescheduleNotifications(this.state, this.config);
        break;
      case 'persist':
        this.persist(false);
        break;
      case 'align':
        this.ports.onAlign(effect.missedPhases);
        break;
    }
  }

  snapshot(): RuntimeSnapshot {
    return {
      v: 1,
      config: this.config,
      state: this.state,
      savedAt: this.clock.now(),
    };
  }

  persist(force: boolean): void {
    const now = this.clock.now();
    const stageChanged = this.state.stage !== this.lastPersistedStage;
    if (!force && !stageChanged && now - this.lastPersistAt < PERSIST_INTERVAL_MS) return;
    this.lastPersistAt = now;
    this.lastPersistedStage = this.state.stage;
    this.ports.persist(this.snapshot());
  }

  /** 开始 tick 循环（幂等调用） */
  startLoop(): void {
    if (this.timerId !== null) return;
    this.timerId = setInterval(() => {
      this.dispatch({ type: 'TICK', now: this.clock.now() });
    }, TICK_INTERVAL_MS);
  }

  stopLoop(): void {
    if (this.timerId !== null) clearInterval(this.timerId);
    this.timerId = null;
  }

  /** 回到前台 / 解锁 / 页面可见时调用：重算并追赶 */
  sync(): void {
    this.clock.reset?.();
    this.dispatch({ type: 'SYNC', now: this.clock.now() });
    this.emit();
  }

  startTimer(): void {
    this.dispatch({ type: 'START', now: this.clock.now() });
  }

  pause(): void {
    this.dispatch({ type: 'PAUSE', now: this.clock.now() });
  }

  resume(): void {
    this.dispatch({ type: 'RESUME', now: this.clock.now() });
  }

  stopRing(): void {
    this.dispatch({ type: 'STOP_RING', now: this.clock.now() });
  }

  stop(): void {
    this.dispatch({ type: 'STOP', now: this.clock.now() });
    this.persist(true);
  }

  updateConfig(next: TimerConfig): void {
    this.config = next;
    this.dispatch({ type: 'CONFIG_CHANGED', now: this.clock.now() });
    this.persist(true);
    this.emit();
  }
}

/** 快照有效性：超过 12 小时视为过期，避免隔天回到教室"恢复"上一次的残局 */
export const SNAPSHOT_TTL_MS = 12 * 60 * 60 * 1000;

export function isSnapshotFresh(snapshot: RuntimeSnapshot | null, now: number): boolean {
  if (!snapshot) return false;
  if (snapshot.state.stage === 'idle') return false;
  return now - snapshot.savedAt <= SNAPSHOT_TTL_MS;
}

export function stateFromSnapshot(snapshot: RuntimeSnapshot | null): TimerState {
  return snapshot?.state ?? initialTimerState();
}
