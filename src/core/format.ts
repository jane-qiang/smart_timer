/** 时间格式化：倒计时用 ceil，避免 39:59.6 显示成 39:59 的"跳秒"错觉 */
export function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** 语音/通知用的口语时长，如 "2 分钟" */
export function humanMinutes(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return `${minutes} 分钟`;
}
