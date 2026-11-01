/**
 * The HYPE HTTP server.
 *
 * Serves:
 *   GET  /api/state       the current overlay state
 *   GET  /api/events      a Server-Sent Events stream of state changes
 *   GET  /api/widget      the deployed widget's HTML (for the widget iframe)
 *   POST /api/request     open a request (used by the demo and by tests)
 *   POST /api/vote        vote for a request
 *   GET  /api/health      liveness probe
 *   POST /api/config      streamer settings (theme, build mode)
 *   GET  /                the overlay preview, for local development
 */

import {
	createServer,
	type IncomingMessage,
	type ServerResponse,
} from "node:http";
import type { HypeEvent, HypeState } from "@hype/core";
import type { Orchestrator } from "../hype/orchestrator.ts";
import { loadExtensionFiles } from "./static.ts";

/** Options for the HTTP server. */
export interface HttpServerOptions {
	orchestrator: Orchestrator;
	port: number;
	host?: string;
	/** Static files to serve, keyed by path. Loaded from disk when omitted. */
	staticFiles?: Record<string, { body: string | Buffer; contentType: string }>;
	onLog?: (message: string) => void;
}

/** A connected SSE client. */
interface SseClient {
	id: number;
	response: ServerResponse;
}

/** Reads a request body as JSON. */
async function readJson(
	request: IncomingMessage,
): Promise<Record<string, unknown>> {
	const chunks: Buffer[] = [];
	for await (const chunk of request) {
		chunks.push(chunk as Buffer);
	}
	if (!chunks.length) return {};
	try {
		return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<
			string,
			unknown
		>;
	} catch {
		return {};
	}
}

/** Sends a JSON response. */
function sendJson(
	response: ServerResponse,
	status: number,
	body: unknown,
): void {
	const payload = JSON.stringify(body);
	response.writeHead(status, {
		"Content-Type": "application/json; charset=utf-8",
		"Access-Control-Allow-Origin": "*",
		"Cache-Control": "no-store",
	});
	response.end(payload);
}

/** Starts the HYPE HTTP server. */
export async function startHttpServer(options: HttpServerOptions) {
	const {
		orchestrator,
		port,
		host = "127.0.0.1",
		staticFiles = await loadExtensionFiles(),
		onLog,
	} = options;

	const clients = new Set<SseClient>();
	let nextClientId = 1;

	/** Pushes an event to every connected viewer. */
	const broadcast = (event: HypeEvent) => {
		const payload = `data: ${JSON.stringify(event)}\n\n`;
		for (const client of clients) {
			try {
				client.response.write(payload);
			} catch {
				clients.delete(client);
			}
		}
	};

	orchestrator.on("state", (state: HypeState) =>
		broadcast({ type: "state", state }),
	);
	orchestrator.on("progress", (progress) =>
		broadcast({ type: "progress", progress }),
	);
	orchestrator.on("requestAdded", (request) =>
		broadcast({ type: "request_added", request }),
	);
	orchestrator.on("requestUpdated", (request) =>
		broadcast({ type: "request_updated", request }),
	);
	orchestrator.on("widgetDeployed", (widget) =>
		broadcast({ type: "widget_deployed", widget }),
	);
	orchestrator.on("widgetCleared", () => broadcast({ type: "widget_cleared" }));
	orchestrator.on("buildFailed", (requestId, error) =>
		broadcast({ type: "build_failed", requestId, error }),
	);

	const server = createServer(async (request, response) => {
		const url = new URL(
			request.url ?? "/",
			`http://${request.headers.host ?? "localhost"}`,
		);
		const path = url.pathname;

		if (request.method === "OPTIONS") {
			response.writeHead(204, {
				"Access-Control-Allow-Origin": "*",
				"Access-Control-Allow-Methods": "GET,POST,OPTIONS",
				"Access-Control-Allow-Headers": "Content-Type",
			});
			response.end();
			return;
		}

		// Server-Sent Events: the hot-reload bus.
		if (path === "/api/events" && request.method === "GET") {
			response.writeHead(200, {
				"Content-Type": "text/event-stream; charset=utf-8",
				"Cache-Control": "no-cache, no-transform",
				Connection: "keep-alive",
				"Access-Control-Allow-Origin": "*",
				"X-Accel-Buffering": "no",
			});
			response.write(`retry: 2000\n\n`);
			response.write(
				`data: ${JSON.stringify({ type: "state", state: orchestrator.getState() })}\n\n`,
			);

			const client: SseClient = { id: nextClientId++, response };
			clients.add(client);

			const heartbeat = setInterval(() => {
				try {
					response.write(": ping\n\n");
				} catch {
					clearInterval(heartbeat);
					clients.delete(client);
				}
			}, 20_000);

			request.on("close", () => {
				clearInterval(heartbeat);
				clients.delete(client);
			});
			return;
		}

		if (path === "/api/state" && request.method === "GET") {
			sendJson(response, 200, orchestrator.getState());
			return;
		}

		if (path === "/api/health" && request.method === "GET") {
			sendJson(response, 200, {
				ok: true,
				clients: clients.size,
				uptimeSeconds: Math.round(process.uptime()),
			});
			return;
		}

		if (path === "/api/request" && request.method === "POST") {
			const body = await readJson(request);
			const author = typeof body.author === "string" ? body.author : "viewer";
			const text = typeof body.text === "string" ? body.text : "";
			if (!text.trim()) {
				sendJson(response, 400, { error: "text is required" });
				return;
			}
			const created = orchestrator.addRequest(author, text.trim());
			sendJson(response, created ? 201 : 403, { request: created });
			return;
		}

		if (path === "/api/vote" && request.method === "POST") {
			const body = await readJson(request);
			const voter = typeof body.voter === "string" ? body.voter : "viewer";
			const requestId =
				typeof body.requestId === "string" ? body.requestId : "";
			const updated = requestId
				? orchestrator.addVote(requestId, voter)
				: orchestrator.voteLeading(voter);
			if (!updated) {
				sendJson(response, 404, { error: "no open request to vote for" });
				return;
			}
			sendJson(response, 200, { request: updated });
			return;
		}

		if (path === "/api/config" && request.method === "POST") {
			const body = await readJson(request);
			if (typeof body.enabled === "boolean") {
				orchestrator.setEnabled(body.enabled);
			}
			if (body.theme && typeof body.theme === "object") {
				orchestrator.setTheme(body.theme as never);
			}
			if (body.clearWidget === true) {
				orchestrator.clearWidget();
			}
			sendJson(response, 200, orchestrator.getState());
			return;
		}

		if (path === "/api/widget" && request.method === "GET") {
			const widget = orchestrator.getState().widget;
			if (!widget) {
				sendJson(response, 404, { error: "no widget is live" });
				return;
			}
			response.writeHead(200, {
				"Content-Type": "text/html; charset=utf-8",
				"Cache-Control": "no-store",
				"Access-Control-Allow-Origin": "*",
				// The widget is agent-generated; keep it sandboxed.
				"Content-Security-Policy":
					"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:;",
			});
			// Let the widget scroll inside its frame rather than clipping.
			const html = widget.html.replace(
				/(<body[^>]*>)/i,
				"$1<style>html,body{overflow:auto;height:auto;min-height:0}</style>",
			);
			response.end(html);
			return;
		}

		// Static files.
		const resolvedPath = path === "/" ? "/demo.html" : path;
		const file = staticFiles[resolvedPath];
		if (file) {
			response.writeHead(200, {
				"Content-Type": file.contentType,
				"Cache-Control": "no-store",
				"Access-Control-Allow-Origin": "*",
			});
			response.end(file.body);
			return;
		}

		sendJson(response, 404, { error: "not found" });
	});

	server.listen(port, host, () => {
		onLog?.(`HYPE server listening on http://${host}:${port}`);
	});

	return { server, broadcast, clients };
}
