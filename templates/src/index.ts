/**
 * The HYPE template library.
 *
 * Each template is a self-contained HTML file. Codex is given one of these as a
 * base and asked to write a purpose-built *variant* of it for a viewer's
 * request. The variant is what gets deployed to the overlay.
 *
 * Contract for every template:
 * - It is a single HTML file with inline `<style>` and `<script>`.
 * - It exposes a global `window.HYPE_WIDGET` object with:
 *     - `props`      the props the widget was generated with
 *     - `setProps(p)` merge new props in and re-render
 *     - `onChat(cb)` optional; called with chat messages when the widget is
 *                    mounted inside the extension (the extension injects a
 *                    `window.HYPE_CHAT` bridge).
 * - It reads `window.HYPE_THEME` for colors, falling back to defaults.
 * - It renders inside a sandboxed iframe; no network calls, no `eval`.
 *
 * Templates must remain visually consistent with each other so that a
 * Codex-generated variant still looks like it belongs on the same stream.
 */

export interface TemplateMeta {
	id: string;
	name: string;
	description: string;
	keywords: string[];
	/** Filename inside the templates package. */
	file: string;
}

/**
 * The catalogue. `keywords` are matched against the viewer's request to pick
 * a base template; the agent then adapts it.
 */
export const TEMPLATES: TemplateMeta[] = [
	{
		id: "scoreboard",
		name: "Scoreboard",
		description:
			"A live leaderboard for two or more teams or players, with ranks and scores.",
		keywords: [
			"scoreboard",
			"score",
			"leaderboard",
			"standings",
			"rank",
			"points",
			"race",
			"match",
			"versus",
			"vs",
			"who is winning",
		],
		file: "scoreboard.html",
	},
	{
		id: "poll",
		name: "Poll",
		description:
			"A multiple-choice poll with animated bars and live vote percentages.",
		keywords: [
			"poll",
			"vote",
			"question",
			"quiz",
			"survey",
			"choose",
			"pick",
			"which",
			"options",
		],
		file: "poll.html",
	},
	{
		id: "countdown",
		name: "Countdown",
		description:
			"A big countdown timer to an event, with an optional stopwatch mode.",
		keywords: [
			"countdown",
			"timer",
			"stopwatch",
			"clock",
			"time",
			"race",
			"break",
			"intermission",
			"stream starting",
			"soon",
		],
		file: "countdown.html",
	},
	{
		id: "dice",
		name: "Dice & Randomizer",
		description:
			"Rolls dice or picks a random option from a list, with a rolling animation.",
		keywords: [
			"dice",
			"die",
			"roll",
			"d20",
			"d6",
			"random",
			"randomizer",
			"picker",
			"choose",
			"luck",
			"random",
			"outcome",
		],
		file: "dice.html",
	},
	{
		id: "wheel",
		name: "Wheel of Names",
		description:
			"A spinning wheel that picks a winner from a list of names or options.",
		keywords: [
			"wheel",
			"spin",
			"winner",
			"name",
			"raffle",
			"giveaway",
			"tombola",
			"lucky",
		],
		file: "wheel.html",
	},
	{
		id: "bracket",
		name: "Bracket",
		description:
			"A single-elimination tournament bracket that advances winners automatically.",
		keywords: [
			"bracket",
			"tournament",
			"elimination",
			"knockout",
			"semi final",
			"semifinal",
			"grand final",
			"quarter final",
			"round of",
		],
		file: "bracket.html",
	},
	{
		id: "chatmeter",
		name: "Chat Mood Meter",
		description:
			"A live gauge showing the energy and sentiment of chat over time.",
		keywords: [
			"mood",
			"energy",
			"sentiment",
			"hype",
			"meter",
			"gauge",
			"vibe",
			"chat",
			"reactions",
			"emotes",
			"emote",
		],
		file: "chatmeter.html",
	},
	{
		id: "marathon",
		name: "Marathon Timer",
		description:
			"A stream marathon tracker with an elapsed timer, splits, and a goal pace.",
		keywords: [
			"marathon",
			"subathon",
			"endurance",
			"relay",
			"splits",
			"pace",
			"goal",
			"total",
			"stream length",
		],
		file: "marathon.html",
	},
];

/** Finds a template by id. */
export function getTemplate(id: string): TemplateMeta | undefined {
	return TEMPLATES.find((template) => template.id === id);
}

/**
 * Picks the best base template for a request by keyword overlap.
 *
 * Scoring favours templates that match *several* precise keywords over
 * templates that match one long but ambiguous keyword. A match contributes
 * `keyword.length` points, and each additional match in the same template
 * is worth a diminishing bonus, so `scoreboard` beats `bracket` for
 * "who is winning the tournament".
 *
 * Ties are broken by the order of `TEMPLATES`, so the catalogue order encodes
 * the preference (the most general-purpose templates come first).
 */
export function pickTemplate(request: string): TemplateMeta {
	const haystack = request.toLowerCase();
	let best: TemplateMeta | undefined;
	let bestScore = -1;

	for (const template of TEMPLATES) {
		const matches = template.keywords.filter((keyword) =>
			haystack.includes(keyword),
		);
		if (!matches.length) continue;

		// Base score from keyword specificity, with a diminishing bonus per
		// extra match so corroboration wins.
		const base = matches.reduce((sum, keyword) => sum + keyword.length, 0);
		const bonus = matches.length > 1 ? (matches.length - 1) * 6 : 0;
		const score = base + bonus;

		if (score > bestScore) {
			best = template;
			bestScore = score;
		}
	}
	// Fall back to the first template when nothing matches.
	// Fall back to the first template when nothing matches.
	const fallback = TEMPLATES[0];
	if (!fallback) {
		throw new Error("the template catalogue is empty");
	}
	return best ?? fallback;
}
