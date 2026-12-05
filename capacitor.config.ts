import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.sikka.inventory",
  appName: "Sikka Inventory",
  webDir: "www",
  server: {
    url: "https://inventory.sikkaind.com",
    cleartext: false,
    androidScheme: "https",
    errorPath: "offline.html",
    allowNavigation: ["inventory.sikkaind.com", "sikka-inventory-eight.vercel.app"]
  },
  zoomEnabled: false,
  plugins: {
    SplashScreen: {
      launchShowDuration: 900,
      backgroundColor: "#ffffff",
      androidScaleType: "CENTER_INSIDE",
      showSpinner: false
    }
  }
};

export default config;
