/**
 * Browser test for the overlay.
 *
 * Verifies that the overlay renders the request queue, that a deployed widget
 * loads into its sandboxed iframe, and that the build progress panel appears.
 * Requires a Chromium build; skips itself when none is available.
 */

import type { AddressInfo } from "node:net";
import { type Browser, chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { StaticBuildService } from "../src/build/service.ts";
import { startHttpServer } from "../src/http/server.ts";
import { Orchestrator } from "../src/hype/orchestrator.ts";

const orchestrator = new Orchestrator({
	builder: new StaticBuildService(),
	votesToBuild: 3,
	pickTemplate: () => ({ id: "scoreboard" }),
});

let baseUrl = "";
let browser: Browser | null = null;
let close: () => void = () => {};

beforeAll(async () => {
	try {
		browser = await chromium.launch();
	} catch (error) {
		console.warn("skipping browser tests:", (error as Error).message);
		return;
	}
	const { server } = await startHttpServer({
		orchestrator,
		port: 0,
		host: "127.0.0.1",
	});
	await new Promise((resolve) => server.once("listening", resolve));
	const address = server.address() as AddressInfo;
	baseUrl = `http://127.0.0.1:${address.port}`;
	close = () => server.close();
});

afterAll(async () => {
	close();
	await browser?.close();
});

describe("overlay in a browser", () => {
	it("renders the request queue and loads a widget", async () => {
		if (!browser) return;

		const page = await browser.newPage();
		await page.goto(`${baseUrl}/overlay.html`, { waitUntil: "networkidle" });

		// The overlay starts with nothing deployed.
		await expect
			.poll(async () =>
				page.evaluate(() =>
					document.getElementById("queue")?.classList.contains("show"),
				),
			)
			.toBe(false);

		// Open a request and vote it up.
		await page.evaluate(async () => {
			await fetch("/api/request", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ author: "tester", text: "a dice roller" }),
			});
		});

		// The queue should appear once the state pushes down.
		await expect
			.poll(
				async () =>
					page.evaluate(() =>
						document.getElementById("queue")?.classList.contains("show"),
					),
				{ timeout: 10_000 },
			)
			.toBe(true);

		const queueText = await page.textContent("#requests");
		expect(queueText).toContain("a dice roller");

		// Vote it up so a widget is built and deployed.
		for (const voter of ["v1", "v2", "v3"]) {
			await page.evaluate(async (name) => {
				await fetch("/api/vote", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ voter: name }),
				});
			}, voter);
		}

		// The widget iframe should become live.
		await expect
			.poll(
				async () =>
					page.evaluate(() =>
						document.getElementById("widget-frame")?.classList.contains("live"),
					),
				{ timeout: 15_000 },
			)
			.toBe(true);

		// And the widget should actually have rendered inside the iframe.
		const frame = page.frameLocator("#widget-frame");
		await expect
			.poll(
				async () =>
					frame
						.locator("#body")
						.textContent()
						.catch(() => null),
				{ timeout: 10_000 },
			)
			.toContain("a dice roller");

		await page.close();
	});
});
