import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.sikka.inventory",
  appName: "Sikka Inventory",
  webDir: "public",
  server: {
    url: "https://inventory.sikkaind.com",
    cleartext: false
  },
  android: {
    allowMixedContent: false
  }
};

export default config;
