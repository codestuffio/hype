/**
 * Layout check for the overlay.
 *
 * Verifies that the overlay's panels do not overlap each other once a widget
 * is live, and that everything stays inside the frame.
 */

import type { AddressInfo } from "node:net";
import { type Browser, chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { StaticBuildService } from "../src/build/service.ts";
import { startHttpServer } from "../src/http/server.ts";
import { Orchestrator } from "../src/hype/orchestrator.ts";

const orchestrator = new Orchestrator({
	builder: new StaticBuildService(),
	votesToBuild: 1,
	pickTemplate: () => ({ id: "scoreboard" }),
});

let baseUrl = "";
let browser: Browser | null = null;
let close: () => void = () => {};

beforeAll(async () => {
	try {
		browser = await chromium.launch();
	} catch {
		return;
	}
	const { server } = await startHttpServer({
		orchestrator,
		port: 0,
		host: "127.0.0.1",
	});
	await new Promise((resolve) => server.once("listening", resolve));
	const { port } = server.address() as AddressInfo;
	baseUrl = `http://127.0.0.1:${port}`;
	close = () => server.close();
});

afterAll(async () => {
	close();
	await browser?.close();
});

/** A rectangle measured in the browser. */
interface MeasuredRect {
	id: string;
	left: number;
	right: number;
	top: number;
	bottom: number;
	width: number;
	height: number;
}

/** Whether two rects overlap. */
function overlaps(a: MeasuredRect, b: MeasuredRect): boolean {
	return (
		a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
	);
}

describe("overlay layout", () => {
	it("does not overlap the queue, toast and widget", async () => {
		if (!browser) return;

		const page = await browser.newPage({
			viewport: { width: 1280, height: 720 },
		});
		await page.goto(`${baseUrl}/overlay.html`, { waitUntil: "networkidle" });

		// Create a request and a live widget.
		await page.evaluate(async () => {
			await fetch("/api/request", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ author: "tester", text: "a dice roller" }),
			});
			await fetch("/api/vote", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ voter: "v1" }),
			});
		});

		await expect
			.poll(
				async () =>
					page.evaluate(() =>
						document.getElementById("widget-frame")?.classList.contains("live"),
					),
				{ timeout: 15_000 },
			)
			.toBe(true);

		// Show the toast so all three panels are on screen at once.
		await page.evaluate(() => {
			document.getElementById("toast")?.classList.add("show");
		});

		const rects = await page.evaluate(() => {
			const get = (id: string) => {
				const element = document.getElementById(id);
				if (!element) return null;
				const rect = element.getBoundingClientRect();
				return {
					id,
					left: rect.left,
					right: rect.right,
					top: rect.top,
					bottom: rect.bottom,
					width: rect.width,
					height: rect.height,
				};
			};
			return {
				queue: get("queue"),
				toast: get("toast"),
				widget: get("widget-frame"),
				viewport: { width: window.innerWidth, height: window.innerHeight },
			};
		});

		expect(rects.queue).not.toBeNull();
		expect(rects.toast).not.toBeNull();
		expect(rects.widget).not.toBeNull();

		const queue = rects.queue!;
		const toast = rects.toast!;
		const widget = rects.widget!;

		// The toast must not cover the widget.
		expect(overlaps(toast, widget)).toBe(false);
		// The queue must not cover the widget.
		expect(overlaps(queue, widget)).toBe(false);
		// Everything stays inside the viewport.
		for (const rect of [queue, toast, widget]) {
			expect(rect.left).toBeGreaterThanOrEqual(-1);
			expect(rect.top).toBeGreaterThanOrEqual(-1);
			expect(rect.right).toBeLessThanOrEqual(rects.viewport.width + 1);
			expect(rect.bottom).toBeLessThanOrEqual(rects.viewport.height + 1);
		}

		await page.close();
	});
});
