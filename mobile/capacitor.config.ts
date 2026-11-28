import type { CapacitorConfig } from "@capacitor/cli";

// Change APP_URL to your live domain before building the app.
const APP_URL = process.env.APP_URL ?? "https://your-domain.in";

const config: CapacitorConfig = {
  appId: "in.sscrankerpro.app",
  appName: "SSC Ranker Pro",
  webDir: "www",
  server: {
    url: APP_URL,
    cleartext: false,
    allowNavigation: [new URL(APP_URL).host],
  },
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
