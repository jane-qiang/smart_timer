import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.smarttimer.app',
  appName: '课堂计时器',
  webDir: 'dist',
  ios: {
    contentInset: 'never',
    backgroundColor: '#0d1420',
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_icon',
      iconColor: '#1f7a8c',
    },
  },
};

export default config;
