/**
 * End-to-end check of the Codex build path.
 *
 * Runs a real `codex exec` and verifies that a valid widget comes out.
 * Skipped automatically when the Codex CLI is unavailable or no credentials
 * are configured, so it never breaks CI or a fresh clone.
 *
 *   node --experimental-strip-types server/test/build.integration.ts
 */

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HypeRequest } from "@hype/core";
import { CodexBuildService } from "../src/build/service.ts";
import { validateWidget } from "../src/build/validate.ts";

const templatesDir = join(import.meta.dirname, "../../templates/public");

const request: HypeRequest = {
	id: "req_test",
	author: "tester",
	text: "a live scoreboard for the mario kart race with Mario, Luigi and Peach",
	createdAt: Date.now(),
	votes: 5,
	voters: [],
	status: "building",
};

async function main() {
	// Probe that codex is usable before doing real work.
	const probeDir = await mkdtemp(join(tmpdir(), "hype-probe-"));
	try {
		await writeFile(join(probeDir, "a.txt"), "hello");
		const { runCodex } = await import("../src/build/codex.ts");
		const probe = await runCodex({
			prompt: "Reply with the single word OK",
			cwd: probeDir,
			timeoutMs: 90_000,
		});
		console.log("probe ok, thread:", probe.threadId);
	} catch (error) {
		console.log("SKIP: codex unavailable —", (error as Error).message);
		await rm(probeDir, { recursive: true, force: true });
		return;
	}
	await rm(probeDir, { recursive: true, force: true });

	const service = new CodexBuildService({
		templatesDir,
		timeoutMs: 240_000,
		onLog: (message) => console.log("[build]", message),
	});

	const started = Date.now();
	try {
		const widget = await service.build(request, "scoreboard", (progress) => {
			console.log(
				`[progress] ${progress.phase} ${progress.progress} ${progress.detail ?? ""}`,
			);
		});
		const seconds = ((Date.now() - started) / 1000).toFixed(1);

		console.log("\n=== RESULT ===");
		console.log("thread id :", widget.codexThreadId);
		console.log("template  :", widget.templateId);
		console.log("duration  :", seconds, "s");
		console.log("bytes     :", Buffer.byteLength(widget.html, "utf8"));

		const validation = validateWidget(widget.html);
		console.log(
			"validation:",
			validation.ok ? "OK" : JSON.stringify(validation),
		);
		console.log("has widget api:", /HYPE_WIDGET/.test(widget.html));
		console.log("mentions mario:", /mario/i.test(widget.html));
		console.log("--- html head ---");
		console.log(widget.html.slice(0, 600));

		if (!validation.ok) {
			process.exitCode = 1;
		}
	} catch (error) {
		console.error("BUILD FAILED:", (error as Error).message);
		process.exitCode = 1;
	}
}

await main();
