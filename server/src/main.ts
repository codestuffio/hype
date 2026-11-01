/**
 * HYPE server entry point.
 *
 * Wires the orchestrator, the build service, the Twitch integration and the
 * HTTP server together.
 *
 * Two modes:
 *   demo  (default when Twitch credentials are missing) — everything works
 *         except the Twitch connection; requests come from the local web UI.
 *   live  — connects to Twitch chat over EventSub and posts replies back.
 */

import { parseCommand } from "@hype/core";
import { pickTemplate } from "@hype/templates";
import { CodexBuildService, StaticBuildService } from "./build/service.ts";
import { startHttpServer } from "./http/server.ts";
import { loadExtensionFiles, templatesDir } from "./http/static.ts";
import { Orchestrator } from "./hype/orchestrator.ts";
import { TwitchChat } from "./twitch/api.ts";
import { connectEventSub } from "./twitch/eventsub.ts";

/** Reads configuration from the environment. */
function env(name: string): string | undefined {
	const value = process.env[name];
	return value?.trim() ? value.trim() : undefined;
}

const config = {
	port: Number(env("PORT") ?? 8787),
	host: env("HOST") ?? "127.0.0.1",
	clientId: env("TWITCH_CLIENT_ID"),
	clientSecret: env("TWITCH_CLIENT_SECRET"),
	broadcasterId: env("TWITCH_BROADCASTER_ID"),
	senderId: env("TWITCH_SENDER_ID"),
	userAccessToken: env("TWITCH_USER_ACCESS_TOKEN"),
	/** Force demo mode even when credentials are present. */
	forceDemo: process.argv.includes("--demo"),
	/** Disable real Codex builds (used by demo mode). */
	noCodex: process.argv.includes("--no-codex"),
};

const log = (message: string) => console.log(`[hype] ${message}`);

/** Whether we can talk to Twitch. */
const hasTwitch = Boolean(
	config.clientId &&
		config.clientSecret &&
		config.broadcasterId &&
		config.senderId &&
		!config.forceDemo,
);

const useCodex = !config.noCodex && !config.forceDemo;

log(
	`mode: ${hasTwitch ? "live" : "demo"}${
		useCodex ? " (codex builds enabled)" : " (static builds)"
	}`,
);

const builder = useCodex
	? new CodexBuildService({
			templatesDir,
			onLog: log,
			timeoutMs: Number(env("CODEX_TIMEOUT_MS") ?? 180_000),
		})
	: new StaticBuildService();

const orchestrator = new Orchestrator({
	builder,
	pickTemplate: (request: string) => pickTemplate(request),
	votesToBuild: Number(env("VOTES_TO_BUILD") ?? 3),
});

/** The Twitch chat client, when connected. */
let chat: TwitchChat | null = null;

/** Formats the widget source for a chat message. */
function codeExcerpt(html: string, maxLength = 700): string {
	const body = html
		.replace(/<!doctype html>/i, "")
		.replace(/<head>[\s\S]*?<\/head>/i, "")
		.replace(/<body[^>]*>/i, "")
		.replace(/<\/body>/i, "")
		.trim();
	return body.length > maxLength ? `${body.slice(0, maxLength)}\n…` : body;
}

orchestrator.on("widgetDeployed", (widget) => {
	log(`widget live: ${widget.title} (codex thread ${widget.codexThreadId})`);
	void chat?.send(
		`HYPE built "${widget.title}" ✅ Codex thread ${widget.codexThreadId} — here is the code:`,
	);
	void chat?.send(codeExcerpt(widget.html));
});

orchestrator.on("buildFailed", (requestId, error) => {
	log(`build failed for ${requestId}: ${error}`);
	void chat?.send(`HYPE could not build that one (${error}). Next up!`);
});

orchestrator.on("requestAdded", (request) => {
	void chat?.send(
		`HYPE request from ${request.author}: "${request.text}" — vote with !vote`,
	);
});

// Serve the extension's static files so the whole thing runs from one origin
// during development.
const staticFiles = await loadExtensionFiles();

const { server } = await startHttpServer({
	orchestrator,
	port: config.port,
	host: config.host,
	staticFiles,
	onLog: log,
});

/** Handles a chat message: parses commands and updates the orchestrator. */
async function handleChatMessage(message: {
	userId: string;
	userLogin: string;
	userName: string;
	text: string;
}): Promise<void> {
	const command = parseCommand(message.text);

	if (command.kind === "hype" && command.text) {
		orchestrator.addRequest(
			message.userName || message.userLogin,
			command.text,
		);
		return;
	}

	if (command.kind === "vote") {
		if (command.requestId) {
			orchestrator.addVote(command.requestId, message.userLogin);
		} else {
			orchestrator.voteLeading(message.userLogin);
		}
	}
}

if (hasTwitch) {
	chat = new TwitchChat({
		clientId: config.clientId!,
		clientSecret: config.clientSecret!,
		broadcasterId: config.broadcasterId!,
		senderId: config.senderId!,
		userAccessToken: config.userAccessToken,
		onLog: log,
	});

	try {
		await connectEventSub({
			clientId: config.clientId!,
			clientSecret: config.clientSecret!,
			broadcasterId: config.broadcasterId!,
			onChatMessage: handleChatMessage,
			onLog: log,
		});
	} catch (error) {
		log(`failed to connect to Twitch chat: ${(error as Error).message}`);
	}
} else {
	log(
		"running without Twitch credentials — use the local web UI to open requests and vote",
	);
}

const shutdown = () => {
	log("shutting down");
	server.close();
	process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
