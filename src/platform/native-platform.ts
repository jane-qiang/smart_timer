import { registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { PlannedNotification } from '../core/notifications';
import type { RingKind } from '../core/types';
import type { AudioState, Platform, PlatformCaps } from './types';
import { WakeLockManager } from './wakeLock';
import { WebPlatform } from './web-platform';

/**
 * 自研原生插件（ios/App/App/NativeAudioPlugin.swift）：
 * 负责 AVAudioSession(.playback) + AVAudioPlayer + AVSpeechSynthesizer，
 * 是"锁屏也能出声"的关键。插件不可用时整体降级回 Web 实现。
 */
interface NativeAudioPlugin {
  unlock(): Promise<{ ready: boolean }>;
  setVolume(options: { volume: number }): Promise<void>;
  playBeeps(options: { times: number }): Promise<void>;
  stopBeeps(): Promise<void>;
  startRing(options: { kind: RingKind }): Promise<void>;
  stopRing(): Promise<void>;
  speak(options: { text: string }): Promise<void>;
  setKeepAlive(options: { enabled: boolean }): Promise<void>;
  getStatus(): Promise<{ ready: boolean; sessionActive: boolean }>;
}

const NativeAudio = registerPlugin<NativeAudioPlugin>('NativeAudio');

/** Capacitor（iOS/iPadOS）实现：原生音频 + 预排本地通知 + Wake Lock */
export class NativePlatform implements Platform {
  readonly kind = 'native' as const;
  readonly caps: PlatformCaps = {
    nativeAudio: true,
    notifications: true,
    wakeLock: true,
    speech: true,
  };

  private readonly wakeLock = new WakeLockManager();
  private readonly fallback = new WebPlatform();
  private usingFallback = false;
  private audioState: AudioState = 'unknown';
  private volume = 0.8;
  private readonly resumeHandlers = new Set<() => void>();
  private readonly detachers: Array<() => void> = [];

  async init(): Promise<void> {
    try {
      await NativeAudio.getStatus();
    } catch {
      this.usingFallback = true;
      await this.fallback.init();
    }
    this.attachLifecycle();
  }

  getAudioState(): AudioState {
    return this.usingFallback ? this.fallback.getAudioState() : this.audioState;
  }

  async unlock(): Promise<boolean> {
    if (this.usingFallback) return this.fallback.unlock();
    try {
      const result = await NativeAudio.unlock();
      await NativeAudio.setVolume({ volume: this.volume });
      this.audioState = result.ready ? 'ready' : 'blocked';
      return result.ready;
    } catch {
      this.usingFallback = true;
      await this.fallback.init();
      return this.fallback.unlock();
    }
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    if (this.usingFallback) {
      this.fallback.setVolume(this.volume);
      return;
    }
    void NativeAudio.setVolume({ volume: this.volume }).catch(() => undefined);
  }

  beeps(times: number): void {
    if (this.usingFallback) {
      this.fallback.beeps(times);
      return;
    }
    void NativeAudio.playBeeps({ times }).catch(() => undefined);
  }

  stopBeeps(): void {
    if (this.usingFallback) {
      this.fallback.stopBeeps();
      return;
    }
    void NativeAudio.stopBeeps().catch(() => undefined);
  }

  ringStart(kind: RingKind): void {
    if (this.usingFallback) {
      this.fallback.ringStart(kind);
      return;
    }
    void NativeAudio.startRing({ kind }).catch(() => undefined);
  }

  ringStop(): void {
    if (this.usingFallback) {
      this.fallback.ringStop();
      return;
    }
    void NativeAudio.stopRing().catch(() => undefined);
  }

  announce(text: string): void {
    if (!text) return;
    if (this.usingFallback) {
      this.fallback.announce(text);
      return;
    }
    void NativeAudio.speak({ text }).catch(() => undefined);
  }

  async setKeepAlive(enabled: boolean): Promise<void> {
    if (this.usingFallback) {
      await this.fallback.setKeepAlive(enabled);
      return;
    }
    try {
      await NativeAudio.setKeepAlive({ enabled });
    } catch {
      /* 保活失败不影响主流程，通知层仍可兜底 */
    }
  }

  async requestWakeLock(): Promise<boolean> {
    return this.wakeLock.enable();
  }

  async releaseWakeLock(): Promise<void> {
    await this.wakeLock.release();
  }

  async scheduleNotifications(plan: PlannedNotification[]): Promise<void> {
    try {
      const granted = await this.ensureNotificationPermission();
      if (!granted) return;

      const pending = await LocalNotifications.getPending();
      if (pending.notifications.length > 0) {
        await LocalNotifications.cancel({
          notifications: pending.notifications.map((n) => ({ id: n.id })),
        });
      }
      if (plan.length === 0) return;

      await LocalNotifications.schedule({
        notifications: plan.map((item) => ({
          id: item.id,
          title: item.title,
          body: item.body,
          sound: item.sound,
          schedule: { at: new Date(item.atMs), allowWhileIdle: true },
          extra: { kind: item.kind, phase: item.phase },
        })),
      });
    } catch {
      /* 通知不可用（未授权/被关闭）时静默降级 */
    }
  }

  async clearNotifications(): Promise<void> {
    try {
      const pending = await LocalNotifications.getPending();
      if (pending.notifications.length > 0) {
        await LocalNotifications.cancel({
          notifications: pending.notifications.map((n) => ({ id: n.id })),
        });
      }
    } catch {
      /* no-op */
    }
  }

  onResume(callback: () => void): () => void {
    this.resumeHandlers.add(callback);
    return () => this.resumeHandlers.delete(callback);
  }

  dispose(): void {
    void this.clearNotifications();
    void this.wakeLock.release();
    for (const detach of this.detachers) detach();
    this.detachers.length = 0;
    this.resumeHandlers.clear();
    this.fallback.dispose();
  }

  private async ensureNotificationPermission(): Promise<boolean> {
    try {
      const current = await LocalNotifications.checkPermissions();
      if (current.display === 'granted') return true;
      const requested = await LocalNotifications.requestPermissions();
      return requested.display === 'granted';
    } catch {
      return false;
    }
  }

  private attachLifecycle(): void {
    const fire = () => {
      for (const handler of this.resumeHandlers) handler();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') fire();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', fire);
    document.addEventListener('resume', fire);
    this.detachers.push(
      () => document.removeEventListener('visibilitychange', onVisibility),
      () => window.removeEventListener('focus', fire),
      () => document.removeEventListener('resume', fire),
    );
  }
}
