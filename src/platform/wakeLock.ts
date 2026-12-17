/** Screen Wake Lock 封装：申请失败（不支持 / 低电量模式）时返回 false，由 UI 提示用户 */
interface WakeLockSentinelLike {
  released: boolean;
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
}

interface WakeLockCapableNavigator {
  wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> };
}

export class WakeLockManager {
  private sentinel: WakeLockSentinelLike | null = null;
  private wanted = false;
  private listening = false;

  get supported(): boolean {
    return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  }

  get active(): boolean {
    return this.sentinel !== null && !this.sentinel.released;
  }

  async enable(): Promise<boolean> {
    this.wanted = true;
    if (!this.supported) return false;
    if (this.active) return true;

    try {
      const api = (navigator as unknown as WakeLockCapableNavigator).wakeLock;
      if (!api) return false;
      const sentinel = await api.request('screen');
      this.sentinel = sentinel;
      sentinel.addEventListener('release', () => {
        this.sentinel = null;
      });
      this.listenVisibility();
      return true;
    } catch {
      // iOS 低电量模式、非用户手势发起等场景会直接 reject
      return false;
    }
  }

  async release(): Promise<void> {
    this.wanted = false;
    const sentinel = this.sentinel;
    this.sentinel = null;
    if (sentinel && !sentinel.released) {
      try {
        await sentinel.release();
      } catch {
        /* 忽略：系统可能已自行释放 */
      }
    }
  }

  private listenVisibility(): void {
    if (this.listening || typeof document === 'undefined') return;
    this.listening = true;
    document.addEventListener('visibilitychange', () => {
      // 切回前台时 Wake Lock 会被系统收回，需要重新申请
      if (document.visibilityState === 'visible' && this.wanted && !this.active) {
        void this.enable();
      }
    });
  }
}
