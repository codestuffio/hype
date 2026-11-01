/**
 * Shared type contract for HYPE.
 *
 * This module is the single source of truth for the shapes that cross
 * boundaries: the server's orchestrator, the Twitch extension, the build
 * service, and the generated widgets. Everything here is plain JSON so it can
 * cross the wire, be persisted, and be validated with a schema.
 */

/** Lifecycle of a single build request. */
export type RequestStatus =
	/** Collected in chat, waiting for votes. */
	| "voting"
	/** Won the vote, queued for the build service. */
	| "queued"
	/** Codex is running right now. */
	| "building"
	/** Codex finished and the widget was validated and deployed. */
	| "live"
	/** Build failed; the request is skipped and the queue continues. */
	| "failed"
	/** Withdrawn by the streamer or superseded. */
	| "retired";

/** A request made by a viewer in chat. */
export interface HypeRequest {
	id: string;
	/** Display name of the viewer who asked. */
	author: string;
	/** The raw request text, trimmed of the `!hype` prefix. */
	text: string;
	/** Unix ms when the request was made. */
	createdAt: number;
	/** Number of votes this request has. */
	votes: number;
	/** Usernames who voted. Used to keep votes idempotent. */
	voters: string[];
	status: RequestStatus;
	/** Template the build service selected as the base for this request. */
	templateId?: string;
	/** Codex thread id for the build that produced (or attempted) this widget. */
	codexThreadId?: string;
	/** Deployed widget id, once the build succeeds. */
	widgetId?: string;
	/** Human-readable failure reason, when status is "failed". */
	error?: string;
}

/** Progress of the in-flight Codex build, streamed to the overlay. */
export interface BuildProgress {
	requestId: string;
	/** Short label describing the current agent phase. */
	phase:
		| "starting"
		| "planning"
		| "writing"
		| "validating"
		| "deploying"
		| "done"
		| "failed";
	/** One-line human-readable detail, e.g. the command Codex ran. */
	detail?: string;
	/** Fraction complete in 0..1. Best-effort; may be estimated. */
	progress: number;
	/** Codex thread id for this build. */
	codexThreadId?: string;
}

/** A widget that has been built and deployed. */
export interface HypeWidget {
	id: string;
	/** Template this widget was generated from. */
	templateId: string;
	/** Human title, e.g. "Mario Kart Scoreboard". */
	title: string;
	/** The generated HTML. Rendered inside a sandboxed iframe. */
	html: string;
	/** Props the widget was generated with, for display/debugging. */
	props: Record<string, unknown>;
	/** Codex thread id that generated it. */
	codexThreadId: string;
	/** Unix ms when it was deployed. */
	deployedAt: number;
}

/** The full state the overlay needs to render. */
export interface HypeState {
	/** Whether the streamer has build mode enabled. */
	enabled: boolean;
	/** Requests currently in the voting phase. */
	requests: HypeRequest[];
	/** The request currently being built, if any. */
	building: HypeRequest | null;
	/** Live progress of the in-flight build. */
	progress: BuildProgress | null;
	/** The widget currently displayed on the overlay. */
	widget: HypeWidget | null;
	/** Theme colors, configurable by the streamer in the panel. */
	theme: HypeTheme;
}

/** Streamer-configurable colors and labels. */
export interface HypeTheme {
	accent: string;
	background: string;
	text: string;
	/** Label shown above the request list. */
	headline: string;
}

/** Messages pushed from the server to the overlay. */
export type HypeEvent =
	| { type: "state"; state: HypeState }
	| { type: "progress"; progress: BuildProgress }
	| { type: "request_added"; request: HypeRequest }
	| { type: "request_updated"; request: HypeRequest }
	| { type: "widget_deployed"; widget: HypeWidget }
	| { type: "widget_cleared" }
	| { type: "build_failed"; requestId: string; error: string };

/** The template library metadata. */
export interface TemplateMeta {
	id: string;
	name: string;
	/** One-line description used in the panel and in the agent's prompt. */
	description: string;
	/** Keywords that help the agent match a request to this template. */
	keywords: string[];
	/** Filename of the template inside the templates package. */
	file: string;
}

/** Result of parsing a chat message for a Hype request. */
export interface ParsedCommand {
	kind: "hype" | "vote" | "none";
	/** The request text, for `hype`. */
	text?: string;
	/** The request id being voted for, for `vote`. */
	requestId?: string;
}

/** Default theme used when the streamer has not configured one. */
export const DEFAULT_THEME: HypeTheme = {
	accent: "#7c5cff",
	background: "rgba(18, 14, 34, 0.82)",
	text: "#f3f1ff",
	headline: "HYPE",
};

/** Number of requests that can be voting at once before the oldest is retired. */
export const MAX_OPEN_REQUESTS = 8;

/** How many votes a request needs to be eligible to win. */
export const VOTES_TO_BUILD = 3;
