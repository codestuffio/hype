/**
 * Chat command parsing for HYPE.
 *
 * Kept dependency-free and pure so it can be unit tested directly and reused
 * by the server without pulling in the rest of the runtime.
 */

import type { ParsedCommand } from "./types.ts";

/** Prefix that opens a build request. */
export const HYPE_PREFIX = "!hype";

/** Prefix that votes for a request. */
export const VOTE_PREFIX = "!vote";

/** Maximum length of a request body. Longer input is truncated. */
export const MAX_REQUEST_LENGTH = 200;

/**
 * Whether `text` starts with `prefix` at a word boundary.
 *
 * A prefix match requires the next character to be whitespace or end of
 * string, so `!hype` matches `!hype foo` but not `!hypequest`.
 */
function startsWithCommand(text: string, prefix: string): boolean {
	if (!text.startsWith(prefix)) return false;
	const next = text[prefix.length];
	return next === undefined || /\s/.test(next);
}

/**
 * Parses a raw chat message into a Hype command.
 *
 * Rules:
 * - `!hype <text>` opens a request. Text is trimmed and length-capped.
 * - `!vote <id>` votes for a request. The id may be a short numeric id or a
 *   full request id.
 * - `!vote` with no argument votes for the currently-leading request.
 * - Anything else is `none`.
 *
 * Matching is case-insensitive on the prefix and tolerant of extra whitespace
 * and of a leading `@bot` mention, since viewers naturally write both.
 */
export function parseCommand(raw: string): ParsedCommand {
	const text = raw.trim();
	if (!text) return { kind: "none" };

	// Tolerate an `@name` mention before the command.
	const withoutMention = text.replace(/^@\S+\s+/, "");
	const lowered = withoutMention.toLowerCase();

	// The prefix must end at a word boundary, so `!hypequest` is not a request.
	if (startsWithCommand(lowered, VOTE_PREFIX)) {
		const argument = withoutMention.slice(VOTE_PREFIX.length).trim();
		if (!argument) return { kind: "vote" };
		return { kind: "vote", requestId: argument };
	}

	if (startsWithCommand(lowered, HYPE_PREFIX)) {
		const body = withoutMention.slice(HYPE_PREFIX.length).trim();
		if (!body) return { kind: "none" };
		return { kind: "hype", text: body.slice(0, MAX_REQUEST_LENGTH) };
	}

	return { kind: "none" };
}

/**
 * Whether a message should be treated as a plain vote for the leading request,
 * e.g. the viewer typed `!vote` with no id.
 */
export function isBareVote(raw: string): boolean {
	return parseCommand(raw).kind === "vote" && !parseCommand(raw).requestId;
}
