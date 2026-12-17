import type { TimerConfig } from '../core/config';
import { formatClock } from '../core/format';
import type { Phase, TimerView } from '../core/types';
import type { AudioState } from '../platform/types';
import type { PlatformCaps } from '../platform/types';
import { CapabilityBadges } from './CapabilityBadges';
import { HoldButton } from './HoldButton';
import { RingOverlay } from './RingOverlay';
import { Toast } from './Toast';

interface Props {
  view: TimerView;
  config: TimerConfig;
  caps: PlatformCaps;
  audioState: AudioState;
  wakeLockActive: boolean | null;
  toast: string | null;
  introVisible: boolean;
  onToggle: () => void;
  onStop: () => void;
  onStopRing: () => void;
  onOpenSettings: () => void;
  onEnableAudio: () => void;
  onDismissIntro: () => void;
}

const RADIUS = 45;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function TimerScreen(props: Props) {
  const { view, config } = props;
  const { stage, ringKind, phase } = view;

  const chipText =
    stage === 'idle'
      ? '未开始'
      : stage === 'ring'
        ? '响铃中'
        : stage === 'paused'
          ? '已暂停'
          : phase === 'break'
            ? '休息'
            : '上课';

  const caption =
    stage === 'idle'
      ? '准备开始'
      : stage === 'paused'
        ? '已暂停'
        : stage === 'ring'
          ? '铃声播放中'
          : `剩余约 ${Math.max(1, Math.ceil(view.remainingMs / 60_000))} 分钟`;

  const primaryLabel =
    stage === 'idle'
      ? '计时开始'
      : stage === 'paused'
        ? '继续计时'
        : stage === 'ring'
          ? '响铃中'
          : '暂停计时';

  const upcomingPhase: Phase =
    stage === 'idle'
      ? 'class'
      : stage === 'ring'
        ? (view.nextPhase ?? 'class')
        : view.phase === 'class'
          ? 'break'
          : 'class';
  const upcomingMinutes = upcomingPhase === 'class' ? config.classMinutes : config.breakMinutes;
  const nextText = `下一阶段：${upcomingPhase === 'class' ? '上课' : '休息'} ${formatClock(
    upcomingMinutes * 60_000,
  )}`;

  const rounds = Math.floor(view.completedPhases / 2) + 1;
  const dashOffset = CIRCUMFERENCE * (1 - Math.min(1, Math.max(0, view.progress)));
  const alertAttr = view.preAlertActive ? 'true' : 'false';

  return (
    <div class="app">
      <header class="topbar">
        <div class="brand">
          <span class="brand-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="13" r="8" />
              <path d="M12 9v4l2.5 2M9 2h6" stroke-linecap="round" />
            </svg>
          </span>
          课堂计时器
        </div>
        <CapabilityBadges
          caps={props.caps}
          audioState={props.audioState}
          wakeLockActive={props.wakeLockActive}
          onEnableAudio={props.onEnableAudio}
        />
        <button type="button" class="icon-button" aria-label="设置" onClick={props.onOpenSettings}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="3.2" />
            <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.56V21a2 2 0 1 1-4 0v-.11a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1H3a2 2 0 1 1 0-4h.11a1.7 1.7 0 0 0 1.56-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.56V3a2 2 0 1 1 4 0v.11a1.7 1.7 0 0 0 1 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1H21a2 2 0 1 1 0 4h-.11a1.7 1.7 0 0 0-1.49 1z" />
          </svg>
        </button>
      </header>

      {props.introVisible && (
        <div class="intro">
          <span>
            点击「计时开始」即会启用声音与屏幕常亮；iOS 上请用 Safari 打开并把 App 保持在屏幕上，锁屏后网页无法保证发声（详见说明）。
          </span>
          <button type="button" onClick={props.onDismissIntro}>
            知道了
          </button>
        </div>
      )}

      <main class={stage === 'paused' ? 'main paused' : 'main'}>
        <div class="phase-chip" data-phase={phase ?? 'class'} data-state={stage}>
          <span class="phase-dot" />
          {chipText}
        </div>

        <div class="dial" data-phase={phase ?? 'class'} data-alert={alertAttr} data-state={stage}>
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle class="dial-track" cx="50" cy="50" r={RADIUS} stroke-width="3.2" />
            <circle
              class="dial-value"
              cx="50"
              cy="50"
              r={RADIUS}
              stroke-width="3.2"
              stroke-dasharray={CIRCUMFERENCE}
              stroke-dashoffset={dashOffset}
            />
          </svg>
          <div class="dial-content">
            <div class="clock">{formatClock(view.remainingMs)}</div>
            <div class="clock-caption">{caption}</div>
          </div>
        </div>

        <div class="summary">
          上课 {config.classMinutes} 分钟 · 休息 {config.breakMinutes} 分钟 · 响铃 {config.ringSeconds} 秒
          {config.preAlertMinutes > 0 ? ` · 提前 ${config.preAlertMinutes} 分钟提醒` : ' · 已关闭提前提醒'}
        </div>

        <div class="controls">
          <button
            type="button"
            class="btn btn-primary"
            data-phase={phase ?? 'class'}
            data-stage={stage}
            onClick={props.onToggle}
            disabled={stage === 'ring'}
          >
            {primaryLabel}
          </button>
          <HoldButton
            label={config.preventAccidentalStop ? '结束（长按）' : '结束'}
            holdMs={config.preventAccidentalStop ? 1500 : 0}
            disabled={stage === 'idle'}
            onComplete={props.onStop}
          />
        </div>
      </main>

      <footer class="footer">
        <span>{nextText}</span>
        <span>
          {stage === 'idle' ? '点击开始后进入循环' : `第 ${rounds} 轮 · 已完成 ${view.completedPhases} 个阶段`}
        </span>
      </footer>

      {stage === 'ring' && ringKind && (
        <RingOverlay
          kind={ringKind}
          remainingMs={view.ringRemainingMs}
          totalMs={view.ringTotalMs}
          nextPhase={view.nextPhase ?? 'class'}
          config={config}
          onStop={props.onStopRing}
        />
      )}

      <Toast message={props.toast} />
    </div>
  );
}
