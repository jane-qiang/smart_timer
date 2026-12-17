import type { AudioState, PlatformCaps } from '../platform/types';

interface Props {
  caps: PlatformCaps;
  audioState: AudioState;
  wakeLockActive: boolean | null;
  onEnableAudio: () => void;
}

/** 能力自检徽标：常亮 / 声音 / 通知。声音异常时可直接点击补救 */
export function CapabilityBadges({ caps, audioState, wakeLockActive, onEnableAudio }: Props) {
  const audioOk = audioState === 'ready';
  const wakelockOk = wakeLockActive === true;

  return (
    <div className="topbar-right">
      <button
        type="button"
        className="badge"
        data-state={wakelockOk ? 'ok' : 'bad'}
        title={caps.wakeLock ? '屏幕常亮状态' : '当前浏览器不支持屏幕常亮，请在系统设置中关闭自动锁定'}
        onClick={() => {
          if (!wakelockOk) onEnableAudio();
        }}
      >
        常亮 {wakelockOk ? '✓' : '✗'}
      </button>

      <button
        type="button"
        className="badge"
        data-state={audioOk ? 'ok' : 'bad'}
        title={audioOk ? '声音已就绪' : '点击启用声音（iOS 需用户手势）'}
        onClick={onEnableAudio}
      >
        声音 {audioOk ? '✓' : '✗'}
      </button>

      {caps.notifications && (
        <span className="badge" data-state="ok" title="已启用本地通知兜底">
          通知 ✓
        </span>
      )}
    </div>
  );
}
