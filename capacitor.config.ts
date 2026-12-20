import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "es.homeandheart.app",
  appName: "Home&Heart",
  webDir: "capacitor-www",
  backgroundColor: "#ffffff",
  server: {
    url: "https://www.homeandheart.es",
    cleartext: false,
    allowNavigation: ["homeandheart.es", "www.homeandheart.es"],
  },
  ios: {
    // La zona segura la gestiona la web (html.native-app + env(safe-area-inset-*)).
    contentInset: "never",
  },
  plugins: {
    SplashScreen: {
      backgroundColor: "#ffffff",
      launchAutoHide: true,
      launchShowDuration: 3000,
      launchFadeOutDuration: 200,
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
    },
  },
};

export default config;
