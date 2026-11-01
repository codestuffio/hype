import { describe, expect, it } from "vitest";
import { MAX_REQUEST_LENGTH, parseCommand } from "./commands.ts";

describe("parseCommand", () => {
	it("parses a hype request", () => {
		expect(parseCommand("!hype a scoreboard")).toEqual({
			kind: "hype",
			text: "a scoreboard",
		});
	});

	it("is case insensitive on the prefix", () => {
		expect(parseCommand("!HYPE a timer").kind).toBe("hype");
	});

	it("tolerates leading whitespace", () => {
		expect(parseCommand("   !hype dice roller")).toEqual({
			kind: "hype",
			text: "dice roller",
		});
	});

	it("tolerates an @mention before the command", () => {
		expect(parseCommand("@hypebot !hype countdown")).toEqual({
			kind: "hype",
			text: "countdown",
		});
	});

	it("collapses whitespace inside the request text", () => {
		expect(parseCommand("!hype   a   scoreboard  ")).toEqual({
			kind: "hype",
			text: "a   scoreboard",
		});
	});

	it("ignores a bare !hype with no body", () => {
		expect(parseCommand("!hype").kind).toBe("none");
		expect(parseCommand("!hype    ").kind).toBe("none");
	});

	it("truncates very long requests", () => {
		const parsed = parseCommand(`!hype ${"x".repeat(500)}`);
		expect(parsed.kind).toBe("hype");
		expect(parsed.text).toHaveLength(MAX_REQUEST_LENGTH);
	});

	it("parses a vote with an id", () => {
		expect(parseCommand("!vote 12")).toEqual({ kind: "vote", requestId: "12" });
	});

	it("parses a bare vote", () => {
		expect(parseCommand("!vote")).toEqual({ kind: "vote" });
	});

	it("ignores ordinary chat", () => {
		expect(parseCommand("hello chat").kind).toBe("none");
		expect(parseCommand("").kind).toBe("none");
		expect(parseCommand("hype without bang").kind).toBe("none");
	});

	it("does not treat !hypequest as a hype command", () => {
		expect(parseCommand("!hypequest").kind).toBe("none");
	});
});
