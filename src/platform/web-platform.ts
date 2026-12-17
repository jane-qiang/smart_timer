import type { PlannedNotification } from '../core/notifications';
import type { RingKind } from '../core/types';
import { SOUND_FILES, type AudioState, type Platform, type PlatformCaps } from './types';
import { WakeLockManager } from './wakeLock';

type AudioContextCtor = new () => AudioContext;

/** 浏览器实现：Web Audio 播放 + SpeechSynthesis 播报 + Screen Wake Lock */
export class WebPlatform implements Platform {
  readonly kind = 'web' as const;
  readonly caps: PlatformCaps;

  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private loading: Promise<void> | null = null;
  private beepNodes: AudioBufferSourceNode[] = [];
  private ringNode: AudioBufferSourceNode | null = null;
  private ringGain: GainNode | null = null;
  private keepAliveNode: AudioBufferSourceNode | null = null;
  private keepAliveWanted = false;
  private volume = 0.8;
  private audioState: AudioState = 'unknown';
  private readonly wakeLock = new WakeLockManager();
  private readonly resumeHandlers = new Set<() => void>();
  private readonly detachers: Array<() => void> = [];

  constructor() {
    this.caps = {
      nativeAudio: false,
      notifications: false,
      wakeLock: this.wakeLock.supported,
      speech: typeof window !== 'undefined' && 'speechSynthesis' in window,
    };
  }

  async init(): Promise<void> {
    this.attachLifecycle();
    try {
      this.ensureContext();
      await this.loadSounds();
    } catch {
      this.audioState = 'blocked';
    }
  }

  getAudioState(): AudioState {
    return this.audioState;
  }

  /** 必须在用户手势（点击）内调用，否则 iOS 不会允许出声 */
  async unlock(): Promise<boolean> {
    try {
      const ctx = this.ensureContext();
      if (ctx.state === 'suspended') await ctx.resume();
      const probe = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = probe;
      src.connect(ctx.destination);
      src.start();
      await this.loadSounds();
      this.audioState = ctx.state === 'running' ? 'ready' : 'blocked';
      if (this.keepAliveWanted) this.startKeepAlive();
      return this.audioState === 'ready';
    } catch {
      this.audioState = 'blocked';
      return false;
    }
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    if (this.master) this.master.gain.value = this.volume;
  }

  beeps(times: number): void {
    const ctx = this.ctx;
    const buffer = this.buffers.get('beep');
    if (!ctx || !buffer || ctx.state !== 'running' || !this.master) return;

    this.stopBeeps();
    const startAt = ctx.currentTime + 0.02;
    for (let i = 0; i < times; i += 1) {
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.connect(this.master);
      node.start(startAt + i * 0.26);
      node.onended = () => {
        this.beepNodes = this.beepNodes.filter((n) => n !== node);
      };
      this.beepNodes.push(node);
    }
  }

  stopBeeps(): void {
    for (const node of this.beepNodes) {
      try {
        node.stop();
      } catch {
        /* 已停止 */
      }
    }
    this.beepNodes = [];
  }

  ringStart(kind: RingKind): void {
    const ctx = this.ctx;
    const buffer = this.buffers.get(kind === 'down' ? 'bellDown' : 'bellUp');
    if (!ctx || !buffer || ctx.state !== 'running' || !this.master) return;

    this.ringStop();
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 1;
    node.connect(gain).connect(this.master);
    node.start();
    this.ringNode = node;
    this.ringGain = gain;
  }

  ringStop(): void {
    const ctx = this.ctx;
    const node = this.ringNode;
    const gain = this.ringGain;
    this.ringNode = null;
    this.ringGain = null;
    if (!ctx || !node) return;
    try {
      gain?.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      node.stop(ctx.currentTime + 0.15);
    } catch {
      /* 已停止 */
    }
  }

  announce(text: string): void {
    if (!this.caps.speech || !text) return;
    try {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-CN';
      utter.rate = 0.95;
      utter.volume = this.volume;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utter);
    } catch {
      /* 播报失败不影响主流程 */
    }
  }

  async setKeepAlive(enabled: boolean): Promise<void> {
    this.keepAliveWanted = enabled;
    if (enabled) {
      this.startKeepAlive();
    } else {
      this.stopKeepAlive();
    }
  }

  async requestWakeLock(): Promise<boolean> {
    return this.wakeLock.enable();
  }

  async releaseWakeLock(): Promise<void> {
    await this.wakeLock.release();
  }

  /** Web 端不预排通知（前台音频已足够）；保留接口以便原生实现复用 */
  async scheduleNotifications(_plan: PlannedNotification[]): Promise<void> {
    void _plan;
  }

  async clearNotifications(): Promise<void> {
    /* no-op */
  }

  onResume(callback: () => void): () => void {
    this.resumeHandlers.add(callback);
    return () => this.resumeHandlers.delete(callback);
  }

  dispose(): void {
    this.stopBeeps();
    this.ringStop();
    this.stopKeepAlive();
    void this.wakeLock.release();
    for (const detach of this.detachers) detach();
    this.detachers.length = 0;
    this.resumeHandlers.clear();
    void this.ctx?.close();
    this.ctx = null;
  }

  private ensureContext(): AudioContext {
    if (this.ctx) return this.ctx;
    const ctor =
      (window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor })
        .AudioContext ??
      (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
    if (!ctor) throw new Error('当前浏览器不支持 Web Audio');

    const ctx = new ctor();
    const master = ctx.createGain();
    master.gain.value = this.volume;
    master.connect(ctx.destination);
    ctx.addEventListener('statechange', () => {
      this.audioState = ctx.state === 'running' ? 'ready' : 'blocked';
    });
    this.ctx = ctx;
    this.master = master;
    return ctx;
  }

  private async loadSounds(): Promise<void> {
    if (this.buffers.size >= 4) return;
    if (this.loading) return this.loading;

    this.loading = (async () => {
      const ctx = this.ensureContext();
      const entries: Array<[string, string]> = [
        ['beep', SOUND_FILES.beep],
        ['bellDown', SOUND_FILES.bellDown],
        ['bellUp', SOUND_FILES.bellUp],
        ['keepAlive', SOUND_FILES.keepAlive],
      ];
      await Promise.all(
        entries.map(async ([key, url]) => {
          try {
            const res = await fetch(url);
            if (!res.ok) return;
            this.buffers.set(key, await ctx.decodeAudioData(await res.arrayBuffer()));
          } catch {
            /* 单个资源失败不影响其它声音 */
          }
        }),
      );
    })();

    return this.loading;
  }

  private startKeepAlive(): void {
    const ctx = this.ctx;
    const buffer = this.buffers.get('keepAlive');
    if (!ctx || !buffer || ctx.state !== 'running' || this.keepAliveNode) return;
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0.02;
    node.connect(gain).connect(this.master ?? ctx.destination);
    node.start();
    this.keepAliveNode = node;
  }

  private stopKeepAlive(): void {
    if (!this.keepAliveNode) return;
    try {
      this.keepAliveNode.stop();
    } catch {
      /* 已停止 */
    }
    this.keepAliveNode = null;
  }

  private attachLifecycle(): void {
    const fire = () => {
      for (const handler of this.resumeHandlers) handler();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') fire();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', fire);
    window.addEventListener('focus', fire);
    this.detachers.push(
      () => document.removeEventListener('visibilitychange', onVisibility),
      () => window.removeEventListener('pageshow', fire),
      () => window.removeEventListener('focus', fire),
    );
  }
}
