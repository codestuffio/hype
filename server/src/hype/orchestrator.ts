/**
 * The HYPE orchestrator.
 *
 * Owns the lifecycle of a build request: collection, voting, promotion to the
 * build queue, and the currently deployed widget. It is deliberately free of
 * Twitch and Codex specifics so it can be tested in isolation — the transport
 * and the build service are injected.
 */

import { EventEmitter } from "node:events";
import type {
	BuildProgress,
	HypeRequest,
	HypeState,
	HypeTheme,
	HypeWidget,
} from "@hype/core";
import { DEFAULT_THEME, MAX_OPEN_REQUESTS, VOTES_TO_BUILD } from "@hype/core";

/** Emitted by the orchestrator so the transport can push to viewers. */
export interface OrchestratorEvents {
	state: (state: HypeState) => void;
	progress: (progress: BuildProgress) => void;
	requestAdded: (request: HypeRequest) => void;
	requestUpdated: (request: HypeRequest) => void;
	widgetDeployed: (widget: HypeWidget) => void;
	widgetCleared: () => void;
	buildFailed: (requestId: string, error: string) => void;
}

/** A request that is ready to be built. */
export interface BuildJob {
	request: HypeRequest;
	/** Which template the build service should use as a base. */
	templateId: string;
}

/**
 * The interface the orchestrator needs from the build service.
 * Implemented by the Codex build runner; faked in tests and demo mode.
 */
export interface Builder {
	/**
	 * Builds a widget for the request. Should report progress via the
	 * supplied callback and resolve with the generated widget.
	 */
	build(
		request: HypeRequest,
		templateId: string,
		onProgress: (progress: BuildProgress) => void,
	): Promise<HypeWidget>;
}

/** Options for the orchestrator. */
export interface OrchestratorOptions {
	builder: Builder;
	/** Template chooser; defaults to the built-in keyword picker. */
	pickTemplate?: (request: string) => { id: string };
	/** How many votes a request needs before it can be built. */
	votesToBuild?: number;
	/** Maximum number of requests collecting votes at once. */
	maxOpenRequests?: number;
	/** Whether builds run automatically when a request qualifies. */
	autoBuild?: boolean;
}

/** Generates a short, stable, human-friendly id. */
function makeId(): string {
	return Math.random().toString(36).slice(2, 8);
}

export class Orchestrator extends EventEmitter {
	private readonly builder: Builder;
	private readonly pickTemplate: (request: string) => { id: string };
	private readonly votesToBuild: number;
	private readonly maxOpenRequests: number;
	private readonly autoBuild: boolean;

	private requests: HypeRequest[] = [];
	private widget: HypeWidget | null = null;
	private progress: BuildProgress | null = null;
	private buildingRequest: HypeRequest | null = null;
	private enabled = true;
	private theme: HypeTheme = { ...DEFAULT_THEME };

	/** Guards against two builds running at once. */
	private buildInFlight = false;

	constructor(options: OrchestratorOptions) {
		super();
		this.builder = options.builder;
		this.pickTemplate = options.pickTemplate ?? (() => ({ id: "scoreboard" }));
		this.votesToBuild = options.votesToBuild ?? VOTES_TO_BUILD;
		this.maxOpenRequests = options.maxOpenRequests ?? MAX_OPEN_REQUESTS;
		this.autoBuild = options.autoBuild ?? true;
	}

	/** The current full state, as rendered by the overlay. */
	getState(): HypeState {
		return {
			enabled: this.enabled,
			requests: this.requests.filter((request) => request.status === "voting"),
			building: this.buildingRequest,
			progress: this.progress,
			widget: this.widget,
			theme: this.theme,
		};
	}

	/** Enables or disables build mode. */
	setEnabled(enabled: boolean): void {
		this.enabled = enabled;
		this.emitState();
	}

	/** Updates the theme. */
	setTheme(theme: Partial<HypeTheme>): void {
		this.theme = { ...this.theme, ...theme };
		this.emitState();
	}

	/**
	 * Records a new request from a viewer.
	 *
	 * Returns the created request, or null if build mode is off.
	 */
	addRequest(author: string, text: string): HypeRequest | null {
		if (!this.enabled) return null;

		const request: HypeRequest = {
			id: makeId(),
			author,
			text,
			createdAt: Date.now(),
			votes: 0,
			voters: [],
			status: "voting",
		};

		this.requests.unshift(request);

		// Retire the oldest request when too many are collecting votes.
		while (
			this.requests.filter((r) => r.status === "voting").length >
			this.maxOpenRequests
		) {
			const oldest = this.requests.filter((r) => r.status === "voting").pop();
			if (!oldest) break;
			oldest.status = "retired";
		}

		this.emit("requestAdded", request);
		this.emitState();
		return request;
	}

	/**
	 * Records a vote for a request.
	 *
	 * Voting is idempotent per viewer: the same viewer voting twice for the
	 * same request does not increase the count. Returns the updated request,
	 * or null if the request was not found.
	 */
	addVote(requestId: string, voter: string): HypeRequest | null {
		const request = this.findRequest(requestId);
		if (!request) return null;
		if (request.status !== "voting") return request;
		if (request.voters.includes(voter)) return request;

		request.voters.push(voter);
		request.votes = request.voters.length;

		this.emit("requestUpdated", request);
		this.emitState();

		if (this.autoBuild && request.votes >= this.votesToBuild) {
			void this.promote(request.id);
		}
		return request;
	}

	/**
	 * Votes for whichever request is currently leading. Used by a bare
	 * `!vote` with no argument.
	 */
	voteLeading(voter: string): HypeRequest | null {
		const leader = this.getLeader();
		if (!leader) return null;
		return this.addVote(leader.id, voter);
	}

	/** The request with the most votes, oldest first on a tie. */
	getLeader(): HypeRequest | null {
		const voting = this.requests.filter(
			(request) => request.status === "voting",
		);
		if (!voting.length) return null;
		return voting.reduce((best, request) =>
			request.votes > best.votes ? request : best,
		);
	}

	/** Finds a request by id or by unique id prefix. */
	findRequest(idOrPrefix: string): HypeRequest | null {
		const exact = this.requests.find((request) => request.id === idOrPrefix);
		if (exact) return exact;
		const matches = this.requests.filter((request) =>
			request.id.startsWith(idOrPrefix),
		);
		return matches.length === 1 ? (matches[0] ?? null) : null;
	}

	/**
	 * Moves a request into the build queue and starts the build.
	 *
	 * Returns false if the request was not found or a build is already
	 * running or the request is not eligible.
	 */
	async promote(requestId: string): Promise<boolean> {
		if (this.buildInFlight) return false;

		const request = this.findRequest(requestId);
		if (!request) return false;
		if (request.status !== "voting") return false;
		if (request.votes < this.votesToBuild) return false;

		request.status = "queued";
		request.templateId = this.pickTemplate(request.text).id;
		this.emit("requestUpdated", request);
		this.emitState();

		this.buildInFlight = true;
		this.buildingRequest = request;
		request.status = "building";
		this.progress = {
			requestId: request.id,
			phase: "starting",
			progress: 0,
			codexThreadId: request.codexThreadId,
		};
		this.emit("requestUpdated", request);
		this.emitProgress(this.progress);

		try {
			const widget = await this.builder.build(
				request,
				request.templateId,
				(progress) => {
					this.progress = progress;
					this.emitProgress(progress);
				},
			);

			request.status = "live";
			request.widgetId = widget.id;
			request.codexThreadId = widget.codexThreadId;
			this.widget = widget;
			this.progress = null;

			this.emit("requestUpdated", request);
			this.emit("widgetDeployed", widget);
			this.emitState();
			return true;
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			request.status = "failed";
			request.error = message;
			this.progress = null;
			this.buildingRequest = null;

			this.emit("requestUpdated", request);
			this.emit("buildFailed", request.id, message);
			this.emitState();
			return false;
		} finally {
			this.buildInFlight = false;
			this.buildingRequest = null;
		}
	}

	/** Clears the deployed widget from the overlay. */
	clearWidget(): void {
		this.widget = null;
		this.emit("widgetCleared");
		this.emitState();
	}

	/** Removes a request, e.g. when a moderator deletes the chat message. */
	removeRequest(requestId: string): void {
		const request = this.findRequest(requestId);
		if (!request) return;
		request.status = "retired";
		this.emit("requestUpdated", request);
		this.emitState();
	}

	private emitState(): void {
		this.emit("state", this.getState());
	}

	private emitProgress(progress: BuildProgress): void {
		this.emit("progress", progress);
	}
}
