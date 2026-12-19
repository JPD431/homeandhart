import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "es.homeandheart.app",
  appName: "Home&Heart",
  webDir: "capacitor-www",
  server: {
    url: "https://www.homeandheart.es",
    cleartext: false,
    allowNavigation: ["homeandheart.es", "www.homeandheart.es"],
  },
};

export default config;
