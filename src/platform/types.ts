import type { PlannedNotification } from '../core/notifications';
import type { RingKind } from '../core/types';

export type AudioState = 'ready' | 'blocked' | 'unknown';

export interface PlatformCaps {
  /** 是否使用原生播放器（后台/锁屏可靠） */
  nativeAudio: boolean;
  /** 是否支持预排本地通知 */
  notifications: boolean;
  /** Screen Wake Lock 是否可用 */
  wakeLock: boolean;
  /** 是否支持语音播报 */
  speech: boolean;
}

/** 平台能力出口：所有"不稳定能力"（音频/通知/常亮）都收敛在这里 */
export interface Platform {
  readonly kind: 'web' | 'native';
  readonly caps: PlatformCaps;

  init(): Promise<void>;
  /** 必须在用户手势内调用（iOS 音频解锁） */
  unlock(): Promise<boolean>;
  getAudioState(): AudioState;

  setVolume(volume: number): void;
  beeps(times: number): void;
  stopBeeps(): void;
  ringStart(kind: RingKind): void;
  ringStop(): void;
  announce(text: string): void;
  setKeepAlive(enabled: boolean): Promise<void>;

  requestWakeLock(): Promise<boolean>;
  releaseWakeLock(): Promise<void>;

  scheduleNotifications(plan: PlannedNotification[]): Promise<void>;
  clearNotifications(): Promise<void>;

  /** 回到前台（切 App / 解锁 / 页面可见）时回调 */
  onResume(callback: () => void): () => void;
  dispose(): void;
}

export const SOUND_FILES = {
  beep: '/sounds/beep.wav',
  bellDown: '/sounds/bell-down.wav',
  bellUp: '/sounds/bell-up.wav',
  keepAlive: '/sounds/keepalive.wav',
} as const;
