import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'TraceDrop',
    description:
      'Record the current tab with microphone audio, collect console and network evidence locally, and download one zip bundle.',
    action: {
      default_title: 'Open TraceDrop',
    },
    permissions: ['activeTab', 'debugger', 'downloads', 'offscreen', 'tabCapture', 'tabs'],
    host_permissions: ['http://*/*', 'https://*/*'],
    minimum_chrome_version: '116',
  },
});
