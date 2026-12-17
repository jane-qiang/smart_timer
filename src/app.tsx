import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { systemClock } from './core/clock';
import { sanitizeConfig, type TimerConfig } from './core/config';
import { TimerEngine, isSnapshotFresh, type TimerPorts } from './core/engine';
import { formatClock } from './core/format';
import { initialTimerState } from './core/machine';
import { buildNotificationPlan } from './core/notifications';
import type { TimerView } from './core/types';
import { createPlatform } from './platform';
import {
  hasSeenIntro,
  loadConfig,
  loadRuntime,
  markIntroSeen,
  saveConfig,
  saveRuntimeSnapshot,
} from './platform/storage';
import type { AudioState, Platform, PlatformCaps } from './platform/types';
import { SettingsSheet } from './ui/SettingsSheet';
import { TimerScreen } from './ui/TimerScreen';

function stageText(view: TimerView): string {
  if (view.stage === 'ring') return view.ringKind === 'down' ? '下课铃响铃中' : '上课铃响铃中';
  if (view.stage === 'paused') return `已暂停，剩余 ${formatClock(view.remainingMs)}`;
  const label = view.phase === 'break' ? '休息' : '上课';
  return `${label} ${formatClock(view.remainingMs)}`;
}

export function App() {
  const [config, setConfig] = useState<TimerConfig>(() => loadConfig());
  const [view, setView] = useState<TimerView | null>(null);
  const [caps, setCaps] = useState<PlatformCaps | null>(null);
  const [audioState, setAudioState] = useState<AudioState>('unknown');
  const [wakeLockActive, setWakeLockActive] = useState<boolean | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [introVisible, setIntroVisible] = useState(() => !hasSeenIntro());

  const configRef = useRef(config);
  const engineRef = useRef<TimerEngine | null>(null);
  const platformRef = useRef<Platform | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3800);
  }, []);

  useEffect(() => {
    let disposed = false;
    const platform = createPlatform();
    platformRef.current = platform;

    const boot = async () => {
      await platform.init();
      if (disposed) return;
      setCaps(platform.caps);

      const snapshot = loadRuntime();
      const restored = isSnapshotFresh(snapshot, systemClock.now());

      const ports: TimerPorts = {
        beeps: (times) => platform.beeps(times),
        stopBeeps: () => platform.stopBeeps(),
        ringStart: (kind) => platform.ringStart(kind),
        ringStop: () => platform.ringStop(),
        announce: (kind) => {
          const cfg = configRef.current;
          if (cfg.announceEnabled) platform.announce(cfg.announceText[kind]);
        },
        phaseStart: () => undefined,
        rescheduleNotifications: (state, cfg) => {
          void platform.scheduleNotifications(buildNotificationPlan(state, cfg, systemClock.now()));
        },
        persist: (snap) => {
          saveConfig(snap.config);
          saveRuntimeSnapshot(snap);
        },
        onAlign: (missed) =>
          showToast(`检测到中断，已对齐到当前阶段（跨过 ${missed} 个时间点）`),
      };

      const engine = new TimerEngine(
        restored && snapshot ? snapshot.state : initialTimerState(),
        configRef.current,
        ports,
        systemClock,
      );
      engineRef.current = engine;
      engine.subscribe((next) => setView(next));

      if (restored && snapshot) {
        engine.sync();
        showToast(`已恢复：${stageText(engine.getView())}`);
      }
      engine.startLoop();

      platform.onResume(() => {
        engine.sync();
        setAudioState(platform.getAudioState());
      });

      platform.setVolume(configRef.current.volume);
      if (configRef.current.keepScreenAwake) {
        const active = await platform.requestWakeLock();
        setWakeLockActive(active);
      }
      void platform.setKeepAlive(configRef.current.keepAudioAlive);
    };

    void boot();

    return () => {
      disposed = true;
      engineRef.current?.stopLoop();
      platform.dispose();
    };
  }, [showToast]);

  useEffect(() => {
    const root = document.documentElement;
    if (config.theme === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', config.theme);
  }, [config.theme]);

  const enableAudio = useCallback(async () => {
    const platform = platformRef.current;
    if (!platform) return;
    const ok = await platform.unlock();
    setAudioState(platform.getAudioState());
    if (!ok) showToast('声音还未启用，请再点一次页面任意位置');
  }, [showToast]);

  const toggle = useCallback(async () => {
    const engine = engineRef.current;
    const platform = platformRef.current;
    if (!engine || !platform) return;

    const stage = engine.currentState.stage;
    if (stage === 'idle') {
      await platform.unlock();
      setAudioState(platform.getAudioState());
      if (configRef.current.keepScreenAwake) {
        setWakeLockActive(await platform.requestWakeLock());
      }
      void platform.setKeepAlive(configRef.current.keepAudioAlive);
      engine.startTimer();
      return;
    }
    if (stage === 'paused') {
      engine.resume();
      return;
    }
    if (stage === 'class' || stage === 'break') {
      engine.pause();
    }
  }, []);

  const stop = useCallback(() => {
    const engine = engineRef.current;
    const platform = platformRef.current;
    if (!engine) return;
    engine.stop();
    void platform?.releaseWakeLock();
    setWakeLockActive(false);
    void platform?.clearNotifications();
  }, []);

  const stopRing = useCallback(() => {
    engineRef.current?.stopRing();
  }, []);

  const testSound = useCallback(async (kind: 'beep' | 'down' | 'up') => {
    const platform = platformRef.current;
    if (!platform) return;
    await platform.unlock();
    setAudioState(platform.getAudioState());
    if (kind === 'beep') {
      platform.beeps(configRef.current.preAlertBeeps);
      return;
    }
    platform.ringStart(kind);
    window.setTimeout(() => platform.ringStop(), 2500);
  }, []);

  const testAnnounce = useCallback(async () => {
    const platform = platformRef.current;
    if (!platform) return;
    await platform.unlock();
    setAudioState(platform.getAudioState());
    platform.announce(configRef.current.announceText.down);
  }, []);

  const applyConfig = useCallback((patch: Partial<TimerConfig>) => {
    const next = sanitizeConfig({ ...configRef.current, ...patch });
    configRef.current = next;
    setConfig(next);
    saveConfig(next);

    const platform = platformRef.current;
    engineRef.current?.updateConfig(next);
    platform?.setVolume(next.volume);
    void platform?.setKeepAlive(next.keepAudioAlive);

    if (!next.keepScreenAwake) {
      void platform?.releaseWakeLock();
      setWakeLockActive(false);
    } else if (platform && wakeLockActive === false) {
      void platform.requestWakeLock().then((active) => setWakeLockActive(active));
    }
  }, [wakeLockActive]);

  const dismissIntro = useCallback(() => {
    setIntroVisible(false);
    markIntroSeen();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (event.code === 'Space') {
        event.preventDefault();
        void toggle();
        return;
      }
      switch (event.key) {
        case 's':
        case 'S':
          setSettingsOpen(true);
          break;
        case 'Escape':
          setSettingsOpen(false);
          break;
        case 't':
        case 'T':
          void testSound('beep');
          break;
        case 'r':
        case 'R':
          stopRing();
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggle, testSound, stopRing]);

  if (!view || !caps) {
    return (
      <div class="app">
        <main class="main">
          <div class="clock-caption">正在初始化…</div>
        </main>
      </div>
    );
  }

  return (
    <>
      <TimerScreen
        view={view}
        config={config}
        caps={caps}
        audioState={audioState}
        wakeLockActive={wakeLockActive}
        toast={toast}
        introVisible={introVisible}
        onToggle={() => void toggle()}
        onStop={stop}
        onStopRing={stopRing}
        onOpenSettings={() => setSettingsOpen(true)}
        onEnableAudio={() => void enableAudio()}
        onDismissIntro={dismissIntro}
      />
      <SettingsSheet
        open={settingsOpen}
        config={config}
        caps={caps}
        onChange={applyConfig}
        onClose={() => setSettingsOpen(false)}
        onTestSound={(kind) => void testSound(kind)}
        onTestAnnounce={() => void testAnnounce()}
      />
    </>
  );
}
