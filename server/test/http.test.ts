import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { StaticBuildService } from "../src/build/service.ts";
import { startHttpServer } from "../src/http/server.ts";
import { Orchestrator } from "../src/hype/orchestrator.ts";

/** Starts the server on an ephemeral port and returns its base URL. */
const orchestrator = new Orchestrator({
	builder: new StaticBuildService(),
	votesToBuild: 3,
	pickTemplate: () => ({ id: "scoreboard" }),
});

let baseUrl = "";
let close: () => void = () => {};

beforeAll(async () => {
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

afterAll(() => close());

describe("HYPE HTTP API", () => {
	it("serves health", async () => {
		const response = await fetch(`${baseUrl}/api/health`);
		expect(response.status).toBe(200);
		const body = (await response.json()) as { ok: boolean };
		expect(body.ok).toBe(true);
	});

	it("serves state", async () => {
		const response = await fetch(`${baseUrl}/api/state`);
		const body = (await response.json()) as { enabled: boolean };
		expect(body.enabled).toBe(true);
	});

	it("rejects a request with no text", async () => {
		const response = await fetch(`${baseUrl}/api/request`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ author: "a", text: "   " }),
		});
		expect(response.status).toBe(400);
	});

	it("creates a request", async () => {
		const response = await fetch(`${baseUrl}/api/request`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ author: "adam", text: "a countdown timer" }),
		});
		expect(response.status).toBe(201);
		const body = (await response.json()) as { request: { text: string } };
		expect(body.request.text).toBe("a countdown timer");
	});

	it("builds and deploys a widget after enough votes", async () => {
		const created = await fetch(`${baseUrl}/api/request`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ author: "adam", text: "a dice roller" }),
		}).then(
			(response) => response.json() as Promise<{ request: { id: string } }>,
		);
		const id = created.request.id;

		for (const voter of ["v1", "v2", "v3"]) {
			await fetch(`${baseUrl}/api/vote`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ voter, requestId: id }),
			});
		}

		// The build runs asynchronously; wait for the widget to appear.
		let widget: { title: string } | null = null;
		for (let attempt = 0; attempt < 40; attempt++) {
			await new Promise((resolve) => setTimeout(resolve, 100));
			const state = (await fetch(`${baseUrl}/api/state`).then((response) =>
				response.json(),
			)) as { widget: { title: string } | null };
			if (state.widget?.title === "a dice roller") {
				widget = state.widget;
				break;
			}
		}

		expect(widget).not.toBeNull();

		const widgetResponse = await fetch(`${baseUrl}/api/widget`);
		expect(widgetResponse.status).toBe(200);
		expect(widgetResponse.headers.get("content-type")).toContain("text/html");
		const html = await widgetResponse.text();
		expect(html).toContain("HYPE_WIDGET");
	});

	it("404s for an unknown widget", async () => {
		const response = await fetch(`${baseUrl}/api/nope`);
		expect(response.status).toBe(404);
	});

	it("updates the theme", async () => {
		await fetch(`${baseUrl}/api/config`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ theme: { accent: "#ff0000" } }),
		});
		const state = (await fetch(`${baseUrl}/api/state`).then((response) =>
			response.json(),
		)) as { theme: { accent: string } };
		expect(state.theme.accent).toBe("#ff0000");
	});
});
