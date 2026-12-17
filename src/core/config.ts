import type { Phase } from './types';

/** 用户可配置参数（持久化到 localStorage） */
export interface TimerConfig {
  /** 上课时长（分钟） */
  classMinutes: number;
  /** 休息时长（分钟） */
  breakMinutes: number;
  /** 结束响铃时长（秒） */
  ringSeconds: number;
  /** 提前提醒起始点（分钟），0 = 关闭 */
  preAlertMinutes: number;
  /** 提前提醒间隔（秒），0 = 只提醒一组 */
  preAlertIntervalSec: number;
  /** 每组提醒的"嘀"声次数 */
  preAlertBeeps: number;
  /** 是否语音播报 */
  announceEnabled: boolean;
  /** 语音播报文案 */
  announceText: { down: string; up: string };
  /** 主音量 0..1 */
  volume: number;
  /** 后台音频保活（原生壳有效） */
  keepAudioAlive: boolean;
  /** 屏幕常亮 */
  keepScreenAwake: boolean;
  /** 预排本地通知（原生壳有效） */
  notificationsEnabled: boolean;
  /** 结束按钮需长按 1.5s */
  preventAccidentalStop: boolean;
  /** 测试模式：允许秒级时长 */
  secondsPrecision: boolean;
  theme: 'auto' | 'light' | 'dark';
}

export const CONFIG_LIMITS = {
  classMinutes: { min: 1, max: 180 },
  breakMinutes: { min: 1, max: 120 },
  ringSeconds: { min: 10, max: 90 },
  preAlertMinutes: { min: 0, max: 10 },
  preAlertIntervalSec: { min: 0, max: 300 },
  preAlertBeeps: { min: 1, max: 9 },
  volume: { min: 0, max: 1 },
} as const;

export const DEFAULT_CONFIG: TimerConfig = {
  classMinutes: 40,
  breakMinutes: 10,
  ringSeconds: 30,
  preAlertMinutes: 2,
  preAlertIntervalSec: 30,
  preAlertBeeps: 6,
  announceEnabled: true,
  announceText: { down: '下课时间到', up: '上课时间到' },
  volume: 0.8,
  keepAudioAlive: true,
  keepScreenAwake: true,
  notificationsEnabled: true,
  preventAccidentalStop: true,
  secondsPrecision: false,
  theme: 'auto',
};

export const PRESET_CLASS_MINUTES = [40, 45];
export const PRESET_BREAK_MINUTES = [10, 15];

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function clampFloat(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** 容错清洗：外部输入（localStorage / 设置面板）都可能非法 */
export function sanitizeConfig(input: Partial<TimerConfig> | null | undefined): TimerConfig {
  const raw = input ?? {};
  const text = raw.announceText ?? DEFAULT_CONFIG.announceText;
  return {
    classMinutes: clampInt(raw.classMinutes, DEFAULT_CONFIG.classMinutes, 1, 180),
    breakMinutes: clampInt(raw.breakMinutes, DEFAULT_CONFIG.breakMinutes, 1, 120),
    ringSeconds: clampInt(raw.ringSeconds, DEFAULT_CONFIG.ringSeconds, 10, 90),
    preAlertMinutes: clampInt(raw.preAlertMinutes, DEFAULT_CONFIG.preAlertMinutes, 0, 10),
    preAlertIntervalSec: clampInt(raw.preAlertIntervalSec, DEFAULT_CONFIG.preAlertIntervalSec, 0, 300),
    preAlertBeeps: clampInt(raw.preAlertBeeps, DEFAULT_CONFIG.preAlertBeeps, 1, 9),
    announceEnabled: raw.announceEnabled !== false,
    announceText: {
      down: typeof text.down === 'string' && text.down.trim() ? text.down : DEFAULT_CONFIG.announceText.down,
      up: typeof text.up === 'string' && text.up.trim() ? text.up : DEFAULT_CONFIG.announceText.up,
    },
    volume: clampFloat(raw.volume, DEFAULT_CONFIG.volume, 0, 1),
    keepAudioAlive: raw.keepAudioAlive !== false,
    keepScreenAwake: raw.keepScreenAwake !== false,
    notificationsEnabled: raw.notificationsEnabled !== false,
    preventAccidentalStop: raw.preventAccidentalStop !== false,
    secondsPrecision: raw.secondsPrecision === true,
    theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : 'auto',
  };
}

/** 某阶段的时长（毫秒）。测试模式下按秒解释，便于快速验证 */
export function phaseDurationMs(cfg: TimerConfig, phase: Phase): number {
  const minutes = phase === 'class' ? cfg.classMinutes : cfg.breakMinutes;
  return minutes * (cfg.secondsPrecision ? 1000 : 60_000);
}

/** 结束响铃时长（毫秒） */
export function ringDurationMs(cfg: TimerConfig): number {
  return cfg.ringSeconds * 1000;
}

/** 提前提醒起始量（毫秒）。测试模式下与时长一起按秒解释 */
export function preAlertLeadMs(cfg: TimerConfig): number {
  return cfg.preAlertMinutes * (cfg.secondsPrecision ? 1000 : 60_000);
}

export function phaseLabel(phase: Phase): string {
  return phase === 'class' ? '上课' : '休息';
}

export function newIdleConfigHint(cfg: TimerConfig): string {
  return `上课 ${cfg.classMinutes} 分钟 · 休息 ${cfg.breakMinutes} 分钟 · 响铃 ${cfg.ringSeconds} 秒`;
}
