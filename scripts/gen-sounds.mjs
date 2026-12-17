/**
 * 生成提示音 / 铃声（直接写 PCM WAV，零外部依赖、零版权风险）
 * 运行：npm run sounds
 *
 * 产物（public/sounds/）：
 *   beep.wav       单声"嘀"（0.12s）—— 由播放器连播 6 次组成一组提醒
 *   bell-down.wav  下课铃（30s，与"响铃 30 秒"及 iOS 通知音上限正好对齐）
 *   bell-up.wav    上课铃（30s，音高上行，与下课铃明显区分）
 *   keepalive.wav  后台保活音轨（极低音量，可循环）
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'sounds');
const SR = 22050; // 铃声频率都在 2kHz 以下，22.05kHz 足够且体积减半

function writeWav(file, samples, sampleRate = SR) {
  const dataSize = samples.length * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i += 1) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  writeFileSync(file, buf);
  return buf.length;
}

function createBuffer(seconds) {
  return new Float32Array(Math.round(seconds * SR));
}

/** 把一个音（含泛音与指数衰减）混入缓冲区 */
function addTone(buffer, startSec, { freq, decaySec, amp = 0.5, partials = [1], attackSec = 0.004 }) {
  const start = Math.round(startSec * SR);
  const length = Math.min(buffer.length - start, Math.round(decaySec * 3 * SR));
  for (let i = 0; i < length; i += 1) {
    const t = i / SR;
    const env = Math.min(1, t / attackSec) * Math.exp(-t / decaySec);
    if (env < 0.0005) break;
    let sample = 0;
    partials.forEach((p, index) => {
      sample += p * Math.sin(2 * Math.PI * freq * (index + 1) * t);
    });
    buffer[start + i] += sample * env * amp;
  }
}

function normalize(buffer, peak = 0.85) {
  let max = 0;
  for (const v of buffer) max = Math.max(max, Math.abs(v));
  if (max === 0) return buffer;
  const scale = peak / max;
  for (let i = 0; i < buffer.length; i += 1) buffer[i] *= scale;
  return buffer;
}

function fadeEdges(buffer, fadeSec = 0.01) {
  const n = Math.round(fadeSec * SR);
  for (let i = 0; i < n && i < buffer.length; i += 1) {
    const g = i / n;
    buffer[i] *= g;
    buffer[buffer.length - 1 - i] *= g;
  }
  return buffer;
}

mkdirSync(OUT_DIR, { recursive: true });

// 1) 单声"嘀"：880Hz，短促、干净
{
  const buf = createBuffer(0.12);
  addTone(buf, 0, { freq: 880, decaySec: 0.06, amp: 0.7, partials: [1, 0.25] });
  normalize(buf, 0.8);
  fadeEdges(buf, 0.005);
  const size = writeWav(resolve(OUT_DIR, 'beep.wav'), buf);
  console.log('beep.wav        ', (size / 1024).toFixed(1), 'KB');
}

// 2) 下课铃：叮(784Hz) - 咚(659Hz)，每 2 秒一组，共 15 组 = 30.0s
{
  const buf = createBuffer(30);
  const partials = [1, 0.5, 0.28, 0.14]; // 泛音堆叠，接近金属铃
  for (let i = 0; i < 15; i += 1) {
    const base = i * 2;
    addTone(buf, base, { freq: 784, decaySec: 0.5, amp: 0.5, partials });
    addTone(buf, base + 0.55, { freq: 659.25, decaySec: 0.65, amp: 0.45, partials });
  }
  normalize(buf, 0.8);
  fadeEdges(buf, 0.02);
  const size = writeWav(resolve(OUT_DIR, 'bell-down.wav'), buf);
  console.log('bell-down.wav   ', (size / 1024).toFixed(1), 'KB');
}

// 3) 上课铃：C5(523) - E5(659) - G5(784) 上行，每 2.5 秒一组，共 12 组 = 30.0s
{
  const buf = createBuffer(30);
  const partials = [1, 0.45, 0.2];
  for (let i = 0; i < 12; i += 1) {
    const base = i * 2.5;
    addTone(buf, base, { freq: 523.25, decaySec: 0.32, amp: 0.45, partials });
    addTone(buf, base + 0.28, { freq: 659.25, decaySec: 0.32, amp: 0.45, partials });
    addTone(buf, base + 0.56, { freq: 783.99, decaySec: 0.6, amp: 0.5, partials });
  }
  normalize(buf, 0.8);
  fadeEdges(buf, 0.02);
  const size = writeWav(resolve(OUT_DIR, 'bell-up.wav'), buf);
  console.log('bell-up.wav     ', (size / 1024).toFixed(1), 'KB');
}

// 4) 保活音轨：极低音量 20Hz，用于维持 iOS 音频会话（几乎不可闻）
{
  const buf = createBuffer(5);
  for (let i = 0; i < buf.length; i += 1) {
    buf[i] = Math.sin((2 * Math.PI * 20 * i) / SR) * 0.0008;
  }
  fadeEdges(buf, 0.05);
  const size = writeWav(resolve(OUT_DIR, 'keepalive.wav'), buf);
  console.log('keepalive.wav   ', (size / 1024).toFixed(1), 'KB');
}

console.log('音频资源已生成 →', OUT_DIR);
