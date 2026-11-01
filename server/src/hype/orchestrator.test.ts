import type { BuildProgress, HypeRequest, HypeWidget } from "@hype/core";
import { describe, expect, it, vi } from "vitest";
import { type Builder, Orchestrator } from "./orchestrator.ts";

/** A builder that resolves immediately with a fixed widget. */
function stubBuilder(overrides: Partial<Builder> = {}): Builder & {
	calls: Array<{ request: HypeRequest; templateId: string }>;
} {
	const calls: Array<{ request: HypeRequest; templateId: string }> = [];
	return {
		calls,
		async build(request, templateId, onProgress) {
			calls.push({ request, templateId });
			const progress: BuildProgress = {
				requestId: request.id,
				phase: "writing",
				progress: 0.5,
				codexThreadId: "thread-abc",
			};
			onProgress(progress);
			const widget: HypeWidget = {
				id: "widget-1",
				templateId,
				title: request.text,
				html: "<div>hi</div>",
				props: {},
				codexThreadId: "thread-abc",
				deployedAt: Date.now(),
			};
			return widget;
		},
		...overrides,
	};
}

describe("Orchestrator requests", () => {
	it("adds a request and reports it", () => {
		const orchestrator = new Orchestrator({ builder: stubBuilder() });
		const added = vi.fn();
		orchestrator.on("requestAdded", added);

		const request = orchestrator.addRequest("viewer1", "a scoreboard");

		expect(request).not.toBeNull();
		expect(request?.author).toBe("viewer1");
		expect(request?.text).toBe("a scoreboard");
		expect(request?.votes).toBe(0);
		expect(request?.status).toBe("voting");
		expect(added).toHaveBeenCalledOnce();
	});

	it("refuses requests when build mode is off", () => {
		const orchestrator = new Orchestrator({ builder: stubBuilder() });
		orchestrator.setEnabled(false);
		expect(orchestrator.addRequest("viewer1", "a scoreboard")).toBeNull();
	});

	it("retires the oldest request when the open limit is exceeded", () => {
		const orchestrator = new Orchestrator({
			builder: stubBuilder(),
			maxOpenRequests: 2,
		});
		const first = orchestrator.addRequest("a", "first");
		orchestrator.addRequest("b", "second");
		orchestrator.addRequest("c", "third");

		const open = orchestrator.getState().requests;
		expect(open).toHaveLength(2);
		expect(open.map((r) => r.text)).toEqual(["third", "second"]);
		expect(first?.status).toBe("retired");
	});

	it("finds a request by id prefix", () => {
		const orchestrator = new Orchestrator({ builder: stubBuilder() });
		const request = orchestrator.addRequest("a", "hello");
		expect(orchestrator.findRequest(request!.id.slice(0, 4))?.id).toBe(
			request!.id,
		);
	});
});

describe("Orchestrator voting", () => {
	it("counts a vote", () => {
		const orchestrator = new Orchestrator({ builder: stubBuilder() });
		const request = orchestrator.addRequest("a", "scoreboard")!;

		const updated = orchestrator.addVote(request.id, "voter1");

		expect(updated?.votes).toBe(1);
		expect(updated?.voters).toEqual(["voter1"]);
	});

	it("is idempotent for the same viewer", () => {
		const orchestrator = new Orchestrator({ builder: stubBuilder() });
		const request = orchestrator.addRequest("a", "scoreboard")!;

		orchestrator.addVote(request.id, "voter1");
		const second = orchestrator.addVote(request.id, "voter1");

		expect(second?.votes).toBe(1);
	});

	it("votes for the leader with a bare vote", () => {
		const orchestrator = new Orchestrator({ builder: stubBuilder() });
		const first = orchestrator.addRequest("a", "one")!;
		const second = orchestrator.addRequest("b", "two")!;
		orchestrator.addVote(second.id, "v1");
		orchestrator.addVote(second.id, "v2");

		const voted = orchestrator.voteLeading("v3");

		expect(voted?.id).toBe(second.id);
		expect(voted?.votes).toBe(3);
		expect(first.votes).toBe(0);
	});

	it("returns null for a bare vote when nothing is open", () => {
		const orchestrator = new Orchestrator({ builder: stubBuilder() });
		expect(orchestrator.voteLeading("v1")).toBeNull();
	});
});

describe("Orchestrator building", () => {
	it("promotes a request once it reaches the vote threshold", async () => {
		const builder = stubBuilder();
		const orchestrator = new Orchestrator({ builder, votesToBuild: 2 });
		const request = orchestrator.addRequest("a", "a scoreboard")!;

		orchestrator.addVote(request.id, "v1");
		orchestrator.addVote(request.id, "v2");
		// Let the async promotion settle.
		await vi.waitFor(() => expect(builder.calls).toHaveLength(1));

		const widget = orchestrator.getState().widget;
		expect(widget?.title).toBe("a scoreboard");
		expect(widget?.codexThreadId).toBe("thread-abc");
		expect(request.status).toBe("live");
	});

	it("does not build below the vote threshold", async () => {
		const builder = stubBuilder();
		const orchestrator = new Orchestrator({ builder, votesToBuild: 3 });
		const request = orchestrator.addRequest("a", "a scoreboard")!;

		orchestrator.addVote(request.id, "v1");
		orchestrator.addVote(request.id, "v2");
		await new Promise((resolve) => setTimeout(resolve, 10));

		expect(builder.calls).toHaveLength(0);
	});

	it("passes the chosen template to the builder", async () => {
		const builder = stubBuilder();
		const orchestrator = new Orchestrator({
			builder,
			votesToBuild: 1,
			pickTemplate: () => ({ id: "dice" }),
		});
		const request = orchestrator.addRequest("a", "roll a d20")!;

		orchestrator.addVote(request.id, "v1");
		await vi.waitFor(() => expect(builder.calls).toHaveLength(1));

		expect(builder.calls[0]?.templateId).toBe("dice");
	});

	it("marks the request failed when the builder throws", async () => {
		const builder = stubBuilder({
			build: async () => {
				throw new Error("codex exploded");
			},
		});
		const orchestrator = new Orchestrator({ builder, votesToBuild: 1 });
		const failed = vi.fn();
		orchestrator.on("buildFailed", failed);

		const request = orchestrator.addRequest("a", "a scoreboard")!;
		orchestrator.addVote(request.id, "v1");

		await vi.waitFor(() => expect(failed).toHaveBeenCalledOnce());
		expect(request.status).toBe("failed");
		expect(request.error).toBe("codex exploded");
		expect(orchestrator.getState().widget).toBeNull();
	});

	it("does not start a second build while one is running", async () => {
		let resolveBuild: (() => void) | undefined;
		const builder: Builder = {
			async build() {
				await new Promise<void>((resolve) => {
					resolveBuild = resolve;
				});
				return {
					id: "w",
					templateId: "scoreboard",
					title: "t",
					html: "<div></div>",
					props: {},
					codexThreadId: "thread",
					deployedAt: Date.now(),
				};
			},
		};
		const orchestrator = new Orchestrator({ builder, votesToBuild: 1 });
		const first = orchestrator.addRequest("a", "one")!;
		const second = orchestrator.addRequest("b", "two")!;

		orchestrator.addVote(first.id, "v1");
		await vi.waitFor(() => expect(resolveBuild).toBeDefined());
		const secondResult = await orchestrator.promote(second.id);
		expect(secondResult).toBe(false);

		resolveBuild?.();
	});

	it("streams build progress", async () => {
		const orchestrator = new Orchestrator({
			builder: stubBuilder(),
			votesToBuild: 1,
		});
		const progress = vi.fn();
		orchestrator.on("progress", progress);

		const request = orchestrator.addRequest("a", "a scoreboard")!;
		orchestrator.addVote(request.id, "v1");

		await vi.waitFor(() => expect(progress).toHaveBeenCalled());
		expect(progress.mock.calls.at(-1)?.[0]).toMatchObject({ phase: "writing" });
	});
});

describe("Orchestrator state", () => {
	it("clears the widget", () => {
		const orchestrator = new Orchestrator({
			builder: stubBuilder(),
			votesToBuild: 1,
		});
		const request = orchestrator.addRequest("a", "a scoreboard")!;
		orchestrator.addVote(request.id, "v1");

		orchestrator.clearWidget();

		expect(orchestrator.getState().widget).toBeNull();
	});

	it("exposes theme updates", () => {
		const orchestrator = new Orchestrator({ builder: stubBuilder() });
		orchestrator.setTheme({ accent: "#ff0000" });
		expect(orchestrator.getState().theme.accent).toBe("#ff0000");
	});
});
