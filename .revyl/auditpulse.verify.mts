import { open } from "@revyl/verify";

const targetUrl =
  process.env.AUDITPULSE_URL || "https://auditpulse-buildbreak.sicimzuhal.workers.dev";

const session = await open({
  platform: "web",
  app: {
    url: targetUrl,
    name: "AuditPulse",
  },
  viewport: {
    width: 1440,
    height: 900,
  },
});

try {
  await session.validation(
    "The AuditPulse page loads with the heading AuditPulse, shows a FAILED gate verdict for Lindblad QEC & Divergence, and displays the Realtime Convex Audit Ledger table with at least one persisted run.",
  );

  await session.instruction(
    'Click the "Verify in Live Daytona Sandbox" button and wait for the Live Daytona Sandbox Verification card to finish running.',
  );

  await session.validation(
    "The Live Daytona Sandbox Verification card displays a Daytona sandbox verdict mentioning Python, SQLite, traceDrift, and NOT IN vs NOT EXISTS.",
  );

  await session.screenshot({ path: ".verify/auditpulse-revyl-pass.png" });
} finally {
  await session.close();
}
