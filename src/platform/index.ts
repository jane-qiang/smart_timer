import { Capacitor } from '@capacitor/core';
import { NativePlatform } from './native-platform';
import type { Platform } from './types';
import { WebPlatform } from './web-platform';

/** 运行时选择平台实现：Capacitor 原生壳内走原生，否则走浏览器实现 */
export function createPlatform(): Platform {
  if (Capacitor.isNativePlatform()) return new NativePlatform();
  return new WebPlatform();
}

export { WebPlatform } from './web-platform';
export { NativePlatform } from './native-platform';
export type { Platform, PlatformCaps } from './types';
