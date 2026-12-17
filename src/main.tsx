import { Capacitor } from '@capacitor/core';
import { render } from 'preact';
import { App } from './app';
import './styles/tokens.css';
import './styles/app.css';

const root = document.getElementById('app');
if (root) render(<App />, root);

// PWA：仅在生产构建 + 浏览器环境注册 Service Worker（原生壳内不需要）
if (import.meta.env.PROD && 'serviceWorker' in navigator && !Capacitor.isNativePlatform()) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
