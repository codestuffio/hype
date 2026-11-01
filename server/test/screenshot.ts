/**
 * Takes screenshots of the overlay and the demo page.
 *
 *   node --experimental-strip-types server/test/screenshot.ts [outDir]
 */

import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { chromium } from "playwright";
import { StaticBuildService } from "../src/build/service.ts";
import { startHttpServer } from "../src/http/server.ts";
import { Orchestrator } from "../src/hype/orchestrator.ts";

const outDir = process.argv[2] ?? "/tmp/hype-shots";

const orchestrator = new Orchestrator({
	builder: new StaticBuildService(),
	votesToBuild: 3,
	pickTemplate: () => ({ id: "scoreboard" }),
});
const { server } = await startHttpServer({
	orchestrator,
	port: 0,
	host: "127.0.0.1",
});
await new Promise((resolve) => server.once("listening", resolve));
const { port } = server.address() as AddressInfo;
const base = `http://127.0.0.1:${port}`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

await page.goto(`${base}/demo.html`, { waitUntil: "networkidle" });
await new Promise((r) => setTimeout(r, 1200));
await page.screenshot({ path: join(outDir, "demo-idle.png") });

// Open a request and vote it up.
await page.fill(
	"#chat-input",
	"!hype a live scoreboard for the mario kart race",
);
await page.click("#chat-send");
await new Promise((r) => setTimeout(r, 600));
await page.screenshot({ path: join(outDir, "demo-request.png") });

for (let i = 0; i < 3; i++) {
	await page.fill("#chat-input", "!vote");
	await page.click("#chat-send");
	await new Promise((r) => setTimeout(r, 250));
}
await new Promise((r) => setTimeout(r, 1500));
await page.screenshot({ path: join(outDir, "demo-built.png") });

// The overlay on its own.
const overlay = await browser.newPage({
	viewport: { width: 1280, height: 720 },
});
await overlay.goto(`${base}/overlay.html`, { waitUntil: "networkidle" });
await new Promise((r) => setTimeout(r, 1200));
await overlay.screenshot({ path: join(outDir, "overlay.png") });

const panel = await browser.newPage({ viewport: { width: 360, height: 800 } });
await panel.goto(`${base}/panel.html`, { waitUntil: "networkidle" });
await new Promise((r) => setTimeout(r, 1200));
await panel.screenshot({ path: join(outDir, "panel.png") });

console.log("screenshots written to", outDir);
await browser.close();
server.close();
