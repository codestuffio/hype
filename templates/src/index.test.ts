import { describe, expect, it } from "vitest";
import { getTemplate, pickTemplate, TEMPLATES } from "./index.ts";

describe("template catalogue", () => {
	it("has unique ids and filenames", () => {
		const ids = TEMPLATES.map((t) => t.id);
		const files = TEMPLATES.map((t) => t.file);
		expect(new Set(ids).size).toBe(ids.length);
		expect(new Set(files).size).toBe(files.length);
	});

	it("gives every template a name, description and keywords", () => {
		for (const template of TEMPLATES) {
			expect(template.name.length).toBeGreaterThan(0);
			expect(template.description.length).toBeGreaterThan(0);
			expect(template.keywords.length).toBeGreaterThan(0);
		}
	});

	it("looks up by id", () => {
		expect(getTemplate("scoreboard")?.name).toBe("Scoreboard");
		expect(getTemplate("nope")).toBeUndefined();
	});
});

describe("pickTemplate", () => {
	const cases: Array<[string, string]> = [
		["a live scoreboard for the race", "scoreboard"],
		["who is winning the tournament", "scoreboard"],
		["let chat vote on what to play", "poll"],
		["a quiz question for chat", "poll"],
		["countdown to the stream starting soon", "countdown"],
		["a stopwatch for the challenge", "countdown"],
		["roll a d20 for my turn", "dice"],
		["pick a random option for me", "dice"],
		["spin the wheel of names", "wheel"],
		["who wins the raffle", "wheel"],
		["show the tournament bracket", "bracket"],
		["how hyped is chat right now", "chatmeter"],
		["track the stream marathon splits", "marathon"],
	];

	for (const [request, expected] of cases) {
		it(`maps "${request}" to ${expected}`, () => {
			expect(pickTemplate(request).id).toBe(expected);
		});
	}

	it("falls back to the first template for an unrelated request", () => {
		expect(pickTemplate("something entirely unrelated to streaming").id).toBe(
			TEMPLATES[0].id,
		);
	});

	it("is case insensitive", () => {
		expect(pickTemplate("SCOREBOARD please").id).toBe("scoreboard");
	});
});
