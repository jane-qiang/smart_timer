import { useEffect, useRef, useState } from 'preact/hooks';

interface Props {
  label: string;
  /** 需要的按住时长；0 表示单击即触发 */
  holdMs: number;
  disabled?: boolean;
  onComplete: () => void;
}

/** 防误触按钮：按住时进度条填充，松手过早则取消 */
export function HoldButton({ label, holdMs, disabled, onComplete }: Props) {
  const [progress, setProgress] = useState(0);
  const timerRef = useRef<number | null>(null);
  const startRef = useRef(0);

  const stop = (reset = true) => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (reset) setProgress(0);
  };

  useEffect(() => stop, []);

  const begin = () => {
    if (disabled) return;
    if (holdMs <= 0) {
      onComplete();
      return;
    }
    startRef.current = performance.now();
    stop(false);
    timerRef.current = window.setInterval(() => {
      const p = Math.min(1, (performance.now() - startRef.current) / holdMs);
      setProgress(p);
      if (p >= 1) {
        stop();
        onComplete();
      }
    }, 40);
  };

  return (
    <button
      type="button"
      className="btn btn-ghost"
      disabled={disabled}
      onPointerDown={begin}
      onPointerUp={() => stop()}
      onPointerLeave={() => stop()}
      onPointerCancel={() => stop()}
    >
      <span className="hold-fill" style={{ transform: `scaleX(${progress})` }} />
      <span className="hold-label">{label}</span>
    </button>
  );
}
