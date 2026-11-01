/**
 * Runs the whole stack with the real Codex build service and captures
 * screenshots of a real build, including the progress state.
 *
 *   node --experimental-strip-types server/test/demo-capture.ts [outDir]
 */

import type { AddressInfo } from "node:net";
import { chromium } from "playwright";
import { CodexBuildService } from "../src/build/service.ts";
import { startHttpServer } from "../src/http/server.ts";
import { templatesDir } from "../src/http/static.ts";
import { Orchestrator } from "../src/hype/orchestrator.ts";

const outDir = process.argv[2] ?? "/tmp/hype-shots";

const orchestrator = new Orchestrator({
	builder: new CodexBuildService({
		templatesDir,
		onLog: (message) => console.log("[build]", message),
	}),
	votesToBuild: 3,
	pickTemplate: (request) => {
		const haystack = request.toLowerCase();
		if (haystack.includes("score") || haystack.includes("mario")) {
			return { id: "scoreboard" };
		}
		return { id: "scoreboard" };
	},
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
page.on("pageerror", (e) => console.log("[pageerror]", e.message));

await page.goto(`${base}/demo.html`, { waitUntil: "networkidle" });
await new Promise((r) => setTimeout(r, 800));

await page.fill(
	"#chat-input",
	"!hype a live scoreboard for the mario kart race",
);
await page.click("#chat-send");
await new Promise((r) => setTimeout(r, 500));

for (let i = 0; i < 3; i++) {
	await page.fill("#chat-input", "!vote");
	await page.click("#chat-send");
	await new Promise((r) => setTimeout(r, 200));
}

// Catch the build-in-progress state.
await new Promise((r) => setTimeout(r, 4000));
await page.screenshot({ path: `${outDir}/real-building.png` });

// Wait for the widget to go live.
for (let attempt = 0; attempt < 60; attempt++) {
	await new Promise((r) => setTimeout(r, 2000));
	const live = await page.evaluate(() =>
		document.getElementById("widget-frame")?.classList.contains("live"),
	);
	if (live) break;
}
await new Promise((r) => setTimeout(r, 1200));
await page.screenshot({ path: `${outDir}/real-built.png` });

const state = (await page.evaluate(async () => {
	const response = await fetch("/api/state");
	return response.json();
})) as {
	widget: { title: string; codexThreadId: string; html: string } | null;
};

console.log("=== REAL BUILD RESULT ===");
console.log("title  :", state.widget?.title);
console.log("thread :", state.widget?.codexThreadId);
console.log("bytes  :", state.widget?.html.length);
console.log("mentions mario:", /mario/i.test(state.widget?.html ?? ""));

await browser.close();
server.close();
