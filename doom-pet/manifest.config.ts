import { defineManifest } from '@crxjs/vite-plugin'
import pkg from './package.json'

export default defineManifest({
  manifest_version: 3,
  name: pkg.name,
  version: pkg.version,
  description: 'Gamified digital wellbeing pet that interrupts doomscrolling.',
  icons: {
    48: 'public/logo.png',
  },
  action: {
    default_icon: {
      48: 'public/logo.png',
    },
    default_popup: 'src/popup/index.html',
  },
  background: {
    service_worker: 'src/background/index.ts',
    type: 'module',
  },
  permissions: ['storage', 'alarms', 'scripting', 'tabs'],
  content_scripts: [{
    js: ['src/content/main.tsx'],
    matches: [
      '*://youtube.com/*',
      '*://*.youtube.com/*',
      '*://tiktok.com/*',
      '*://*.tiktok.com/*',
      '*://twitter.com/*',
      '*://*.twitter.com/*',
      '*://x.com/*',
      '*://*.x.com/*',
    ],
  }],
  host_permissions: [
    '*://youtube.com/*',
    '*://*.youtube.com/*',
    '*://tiktok.com/*',
    '*://*.tiktok.com/*',
    '*://twitter.com/*',
    '*://*.twitter.com/*',
    '*://x.com/*',
    '*://*.x.com/*',
  ],
  web_accessible_resources: [{
    resources: ['assets/pet/*.gif', 'public/assets/pet/*.gif'],
    matches: ['<all_urls>'],
  }],
})
