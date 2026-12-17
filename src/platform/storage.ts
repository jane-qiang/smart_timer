import { DEFAULT_CONFIG, sanitizeConfig, type TimerConfig } from '../core/config';
import type { RuntimeSnapshot } from '../core/engine';
import type { Stage } from '../core/types';

const CONFIG_KEY = 'smart_timer.config.v1';
const RUNTIME_KEY = 'smart_timer.runtime.v1';
const INTRO_KEY = 'smart_timer.intro.v1';

const VALID_STAGES: Stage[] = ['idle', 'class', 'ring', 'break', 'paused'];

function readRaw(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // 隐私模式等场景 localStorage 可能不可用
  }
}

function writeRaw(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 写入失败不影响计时本身 */
  }
}

function removeRaw(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* no-op */
  }
}

export function loadConfig(): TimerConfig {
  const raw = readRaw(CONFIG_KEY);
  if (!raw) return { ...DEFAULT_CONFIG };
  try {
    return sanitizeConfig(JSON.parse(raw) as Partial<TimerConfig>);
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(config: TimerConfig): void {
  writeRaw(CONFIG_KEY, JSON.stringify(config));
}

export function loadRuntime(): RuntimeSnapshot | null {
  const raw = readRaw(RUNTIME_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as RuntimeSnapshot;
    if (!parsed || parsed.v !== 1 || !parsed.state) return null;
    if (!VALID_STAGES.includes(parsed.state.stage)) return null;
    if (!Number.isFinite(parsed.state.anchorEndAt)) return null;
    return {
      v: 1,
      config: sanitizeConfig(parsed.config),
      state: parsed.state,
      savedAt: Number.isFinite(parsed.savedAt) ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveRuntimeSnapshot(snapshot: RuntimeSnapshot): void {
  writeRaw(RUNTIME_KEY, JSON.stringify(snapshot));
}

export function clearRuntimeSnapshot(): void {
  removeRaw(RUNTIME_KEY);
}

export function hasSeenIntro(): boolean {
  return readRaw(INTRO_KEY) === '1';
}

export function markIntroSeen(): void {
  writeRaw(INTRO_KEY, '1');
}
