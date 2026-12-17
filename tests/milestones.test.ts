import { describe, expect, it } from 'vitest';
import { sanitizeConfig } from '../src/core/config';
import { buildMilestones, milestoneTimes, settleMilestones, skipPast } from '../src/core/milestones';

const cfg = sanitizeConfig({
  classMinutes: 40,
  breakMinutes: 10,
  preAlertMinutes: 2,
  preAlertIntervalSec: 30,
  preAlertBeeps: 6,
});

const START = 1_700_000_000_000;

describe('提前提醒点（2 分钟起、每 30 秒一组）', () => {
  it('40 分钟阶段生成 4 个点：2:00 / 1:30 / 1:00 / 0:30', () => {
    const end = START + 40 * 60_000;
    const times = milestoneTimes(cfg, START, end);
    expect(times).toEqual([
      end - 120_000,
      end - 90_000,
      end - 60_000,
      end - 30_000,
    ]);
  });

  it('阶段时长不足提前量时只保留落在阶段内的点（不会出现负剩余）', () => {
    const end = START + 60_000; // 只有 1 分钟
    expect(milestoneTimes(cfg, START, end)).toEqual([end - 30_000]);
  });

  it('阶段时长极短（小于一个提醒间隔）时不生成任何点', () => {
    const end = START + 10_000; // 10 秒
    expect(milestoneTimes(cfg, START, end)).toEqual([]);
  });

  it('3 分钟阶段生成 4 个点（1:00 起每 30 秒）', () => {
    const end = START + 180_000;
    const times = milestoneTimes(cfg, START, end);
    expect(times).toHaveLength(4);
    expect(times[0]).toBe(end - 120_000);
  });

  it('间隔为 0 时只提醒一组', () => {
    const only = sanitizeConfig({ ...cfg, preAlertIntervalSec: 0 });
    const end = START + 40 * 60_000;
    expect(milestoneTimes(only, START, end)).toEqual([end - 120_000]);
  });

  it('提前量为 0 时关闭提醒', () => {
    const off = sanitizeConfig({ ...cfg, preAlertMinutes: 0 });
    const end = START + 40 * 60_000;
    expect(buildMilestones(off, START, end)).toEqual([]);
  });
});

describe('提醒点结算', () => {
  it('多个点同时到期只算一组（用于挂起后合并补发）', () => {
    const end = START + 40 * 60_000;
    const list = buildMilestones(cfg, START, end);
    const { milestones, due } = settleMilestones(list, end - 55_000);
    expect(due).toBe(3); // 2:00 / 1:30 / 1:00 都已到期
    expect(milestones.filter((m) => m.done)).toHaveLength(3);
  });

  it('同一批点不会被重复结算', () => {
    const end = START + 40 * 60_000;
    const first = settleMilestones(buildMilestones(cfg, START, end), end - 120_000);
    expect(first.due).toBe(1);
    const second = settleMilestones(first.milestones, end - 119_000);
    expect(second.due).toBe(0);
  });

  it('skipPast 静默跳过已错过的点', () => {
    const end = START + 40 * 60_000;
    const list = skipPast(buildMilestones(cfg, START, end), end - 60_000);
    expect(list.filter((m) => m.done)).toHaveLength(3);
  });
});
