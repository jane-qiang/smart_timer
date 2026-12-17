import { useEffect, useState } from 'preact/hooks';
import {
  CONFIG_LIMITS,
  DEFAULT_CONFIG,
  PRESET_BREAK_MINUTES,
  PRESET_CLASS_MINUTES,
  type TimerConfig,
} from '../core/config';
import type { PlatformCaps } from '../platform/types';

interface Props {
  open: boolean;
  config: TimerConfig;
  caps: PlatformCaps;
  onChange: (patch: Partial<TimerConfig>) => void;
  onClose: () => void;
  onTestSound: (kind: 'beep' | 'down' | 'up') => void;
  onTestAnnounce: () => void;
}

interface NumberFieldProps {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  suffix: string;
  onCommit: (value: number) => void;
}

function NumberField({ label, hint, value, min, max, suffix, onCommit }: NumberFieldProps) {
  const [text, setText] = useState(String(value));

  useEffect(() => {
    setText(String(value));
  }, [value]);

  const commit = () => {
    const parsed = Number(text);
    if (!Number.isFinite(parsed) || text.trim() === '') {
      setText(String(value));
      return;
    }
    const clamped = Math.min(max, Math.max(min, Math.round(parsed)));
    setText(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };

  return (
    <div class="field">
      <div>
        <div class="field-label">{label}</div>
        {hint && <div class="field-hint">{hint}</div>}
      </div>
      <div class="chips">
        <input
          class="number-input"
          inputMode="numeric"
          value={text}
          onInput={(e) => setText(e.currentTarget.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        <span class="field-hint" style={{ alignSelf: 'center' }}>
          {suffix}
        </span>
      </div>
    </div>
  );
}

interface ToggleProps {
  label: string;
  hint?: string;
  on: boolean;
  onToggle: () => void;
}

function Toggle({ label, hint, on, onToggle }: ToggleProps) {
  return (
    <div class="field">
      <div>
        <div class="field-label">{label}</div>
        {hint && <div class="field-hint">{hint}</div>}
      </div>
      <button
        type="button"
        class="switch"
        data-on={on ? 'true' : 'false'}
        aria-pressed={on}
        aria-label={label}
        onClick={onToggle}
      />
    </div>
  );
}

export function SettingsSheet(props: Props) {
  const { config, onChange } = props;
  if (!props.open) return null;

  return (
    <div class="sheet-backdrop" onClick={props.onClose}>
      <div class="sheet" onClick={(e) => e.stopPropagation()}>
        <div class="sheet-head">
          <div class="sheet-title">设置</div>
          <button type="button" class="icon-button" aria-label="关闭设置" onClick={props.onClose}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <path d="M6 6l12 12M18 6L6 18" stroke-linecap="round" />
            </svg>
          </button>
        </div>

        <section class="group">
          <div class="group-title">时长</div>

          <div class="field">
            <div class="field-label">上课时长</div>
            <div class="chips">
              {PRESET_CLASS_MINUTES.map((m) => (
                <button
                  type="button"
                  key={m}
                  class="chip"
                  data-active={config.classMinutes === m ? 'true' : 'false'}
                  onClick={() => onChange({ classMinutes: m })}
                >
                  {m} 分钟
                </button>
              ))}
            </div>
          </div>
          <NumberField
            label="自定义上课时长"
            value={config.classMinutes}
            min={CONFIG_LIMITS.classMinutes.min}
            max={CONFIG_LIMITS.classMinutes.max}
            suffix="分钟"
            onCommit={(v) => onChange({ classMinutes: v })}
          />

          <div class="field">
            <div class="field-label">休息时长</div>
            <div class="chips">
              {PRESET_BREAK_MINUTES.map((m) => (
                <button
                  type="button"
                  key={m}
                  class="chip"
                  data-active={config.breakMinutes === m ? 'true' : 'false'}
                  onClick={() => onChange({ breakMinutes: m })}
                >
                  {m} 分钟
                </button>
              ))}
            </div>
          </div>
          <NumberField
            label="自定义休息时长"
            value={config.breakMinutes}
            min={CONFIG_LIMITS.breakMinutes.min}
            max={CONFIG_LIMITS.breakMinutes.max}
            suffix="分钟"
            onCommit={(v) => onChange({ breakMinutes: v })}
          />
          <div class="field-hint">修改后从下一个阶段开始生效。</div>
        </section>

        <section class="group">
          <div class="group-title">提醒</div>
          <NumberField
            label="提前提醒"
            hint="倒计时剩这么多时开始提醒，0 表示关闭"
            value={config.preAlertMinutes}
            min={CONFIG_LIMITS.preAlertMinutes.min}
            max={CONFIG_LIMITS.preAlertMinutes.max}
            suffix="分钟"
            onCommit={(v) => onChange({ preAlertMinutes: v })}
          />
          <NumberField
            label="提醒间隔"
            hint="每多少秒响一组，0 表示只响一组"
            value={config.preAlertIntervalSec}
            min={CONFIG_LIMITS.preAlertIntervalSec.min}
            max={CONFIG_LIMITS.preAlertIntervalSec.max}
            suffix="秒"
            onCommit={(v) => onChange({ preAlertIntervalSec: v })}
          />
          <NumberField
            label="每组嘀声次数"
            value={config.preAlertBeeps}
            min={CONFIG_LIMITS.preAlertBeeps.min}
            max={CONFIG_LIMITS.preAlertBeeps.max}
            suffix="声"
            onCommit={(v) => onChange({ preAlertBeeps: v })}
          />
          <div class="chips">
            <button type="button" class="chip" onClick={() => props.onTestSound('beep')}>
              试听嘀嘀声
            </button>
          </div>
        </section>

        <section class="group">
          <div class="group-title">铃声与播报</div>
          <div class="field">
            <div class="field-label">响铃时长</div>
            <div class="chips">
              {[15, 30, 60].map((s) => (
                <button
                  type="button"
                  key={s}
                  class="chip"
                  data-active={config.ringSeconds === s ? 'true' : 'false'}
                  onClick={() => onChange({ ringSeconds: s })}
                >
                  {s} 秒
                </button>
              ))}
            </div>
          </div>
          <div class="field">
            <div class="field-label">试听铃声</div>
            <div class="chips">
              <button type="button" class="chip" onClick={() => props.onTestSound('down')}>
                下课铃
              </button>
              <button type="button" class="chip" onClick={() => props.onTestSound('up')}>
                上课铃
              </button>
            </div>
          </div>
          <div class="field">
            <div class="field-label">音量</div>
            <input
              class="slider"
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={config.volume}
              onInput={(e) => onChange({ volume: Number(e.currentTarget.value) })}
            />
          </div>
          <Toggle
            label="语音播报"
            hint="响铃时播报「上课时间到 / 下课时间到」"
            on={config.announceEnabled}
            onToggle={() => onChange({ announceEnabled: !config.announceEnabled })}
          />
          {config.announceEnabled && (
            <>
              <div class="field">
                <div class="field-label">下课播报文案</div>
                <input
                  class="text-input"
                  value={config.announceText.down}
                  onInput={(e) => onChange({ announceText: { ...config.announceText, down: e.currentTarget.value } })}
                />
              </div>
              <div class="field">
                <div class="field-label">上课播报文案</div>
                <input
                  class="text-input"
                  value={config.announceText.up}
                  onInput={(e) => onChange({ announceText: { ...config.announceText, up: e.currentTarget.value } })}
                />
              </div>
              <div class="chips">
                <button type="button" class="chip" onClick={props.onTestAnnounce}>
                  试听播报
                </button>
              </div>
            </>
          )}
        </section>

        <section class="group">
          <div class="group-title">设备</div>
          <Toggle
            label="屏幕常亮"
            hint={props.caps.wakeLock ? '使用 Wake Lock 防止自动熄屏' : '当前环境不支持，请关闭系统自动锁定'}
            on={config.keepScreenAwake}
            onToggle={() => onChange({ keepScreenAwake: !config.keepScreenAwake })}
          />
          <Toggle
            label="后台音频保活"
            hint={props.caps.nativeAudio ? '原生壳内生效，锁屏后仍可靠响铃' : '网页版无效，锁屏后可能无法发声'}
            on={config.keepAudioAlive}
            onToggle={() => onChange({ keepAudioAlive: !config.keepAudioAlive })}
          />
          {props.caps.notifications && (
            <Toggle
              label="本地通知兜底"
              hint="预排未来时间点，App 被挂起或杀掉也能响铃"
              on={config.notificationsEnabled}
              onToggle={() => onChange({ notificationsEnabled: !config.notificationsEnabled })}
            />
          )}
          <Toggle
            label="结束需长按"
            hint="防止误触中断计时"
            on={config.preventAccidentalStop}
            onToggle={() => onChange({ preventAccidentalStop: !config.preventAccidentalStop })}
          />
          <Toggle
            label="测试模式（秒级）"
            hint="时长与提前提醒量都按秒计算，便于快速验证整条流程"
            on={config.secondsPrecision}
            onToggle={() => onChange({ secondsPrecision: !config.secondsPrecision })}
          />
        </section>

        <section class="group">
          <div class="group-title">外观</div>
          <div class="field">
            <div class="field-label">主题</div>
            <div class="chips">
              {(['auto', 'light', 'dark'] as const).map((t) => (
                <button
                  type="button"
                  key={t}
                  class="chip"
                  data-active={config.theme === t ? 'true' : 'false'}
                  onClick={() => onChange({ theme: t })}
                >
                  {t === 'auto' ? '跟随系统' : t === 'light' ? '浅色' : '深色'}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section class="group">
          <div class="group-title">关于</div>
          <div class="field-hint">
            运行环境：{props.caps.nativeAudio ? '原生壳（iOS/iPadOS）' : '浏览器 / PWA'} · 音频：
            {props.caps.speech ? '支持语音播报' : '不支持语音播报'}
          </div>
          <button
            type="button"
            class="link-button"
            onClick={() =>
              onChange({
                ...DEFAULT_CONFIG,
                theme: config.theme,
              })
            }
          >
            恢复默认设置
          </button>
        </section>
      </div>
    </div>
  );
}
