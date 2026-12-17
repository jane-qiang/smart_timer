import type { TimerConfig } from '../core/config';
import { formatClock } from '../core/format';
import type { Phase, RingKind } from '../core/types';

interface Props {
  kind: RingKind;
  remainingMs: number;
  totalMs: number;
  nextPhase: Phase;
  config: TimerConfig;
  onStop: () => void;
}

/** 响铃覆盖层：全屏高亮 + 停止铃声按钮 + 下一阶段预告 */
export function RingOverlay({ kind, remainingMs, totalMs, nextPhase, config, onStop }: Props) {
  const title = kind === 'down' ? '下课时间到' : '上课时间到';
  const progress = totalMs > 0 ? Math.min(1, Math.max(0, 1 - remainingMs / totalMs)) : 0;
  const nextMinutes = nextPhase === 'break' ? config.breakMinutes : config.classMinutes;

  return (
    <div class="ring-overlay" role="alertdialog" aria-label={title}>
      <div class="ring-title">🔔 {title}</div>
      <div class="ring-sub">铃声播放中</div>
      <div class="ring-count">{formatClock(remainingMs)}</div>
      <div class="ring-bar">
        <div class="ring-bar-fill" style={{ width: `${(progress * 100).toFixed(1)}%` }} />
      </div>
      <button type="button" class="btn" onClick={onStop}>
        停止铃声
      </button>
      <div class="ring-next">
        铃停后自动开始：{nextPhase === 'break' ? '休息' : '上课'} {nextMinutes}:00
      </div>
    </div>
  );
}
