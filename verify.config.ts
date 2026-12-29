import { defineConfig } from "@revyl/verify";

export default defineConfig({
  targets: {
    web: {
      platform: "web",
      app: {
        appId: "bc639103-0c1f-47e5-80be-723dd5d895d0",
        url: process.env.AUDITPULSE_URL || "https://auditpulse-buildbreak.sicimzuhal.workers.dev",
        name: "AuditPulse",
      },
      viewport: {
        width: 1440,
        height: 900,
      },
    },
  },
});
