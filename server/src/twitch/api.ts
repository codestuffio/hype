/**
 * Minimal Twitch API client: app access tokens and sending chat messages.
 */

import { getAppAccessToken } from "./eventsub.ts";

/** Options for the chat client. */
export interface ChatClientOptions {
	clientId: string;
	clientSecret: string;
	/** The channel to post in. */
	broadcasterId: string;
	/** The user the bot posts as. */
	senderId: string;
	/** Optional user access token for a bot that acts on the broadcaster's behalf. */
	userAccessToken?: string;
	/** Log lines. */
	onLog?: (message: string) => void;
}

/**
 * Sends chat messages to a Twitch channel.
 *
 * Uses the Send Chat Message API. When a user access token with the
 * `channel:bot` scope is available the messages carry the Chat Bot badge;
 * without one the messages still post, just as a normal account.
 */
export class TwitchChat {
	private readonly clientId: string;
	private readonly clientSecret: string;
	private readonly broadcasterId: string;
	private readonly senderId: string;
	private readonly userAccessToken: string | undefined;
	private readonly onLog: ((message: string) => void) | undefined;

	private appToken: string | null = null;
	private appTokenExpiry = 0;
	private lastSentAt = 0;

	constructor(options: ChatClientOptions) {
		this.clientId = options.clientId;
		this.clientSecret = options.clientSecret;
		this.broadcasterId = options.broadcasterId;
		this.senderId = options.senderId;
		this.userAccessToken = options.userAccessToken;
		this.onLog = options.onLog;
	}

	/** Returns a valid app access token, refreshing it when needed. */
	private async token(): Promise<string> {
		if (this.appToken && Date.now() < this.appTokenExpiry) {
			return this.appToken;
		}
		const token = await getAppAccessToken(this.clientId, this.clientSecret);
		this.appToken = token;
		// Refresh a little before the usual one-hour expiry.
		this.appTokenExpiry = Date.now() + 50 * 60 * 1000;
		return token;
	}

	/**
	 * Sends a message to the channel.
	 *
	 * Twitch allows one message per second per channel, so sends are spaced
	 * out and short failures are swallowed rather than crashing the server.
	 */
	async send(message: string): Promise<boolean> {
		const text = message.replace(/\s+/g, " ").trim().slice(0, 500);
		if (!text) return false;

		// Respect the one message per second per channel limit.
		const sinceLast = Date.now() - this.lastSentAt;
		if (sinceLast < 1100) {
			await new Promise((resolve) => setTimeout(resolve, 1100 - sinceLast));
		}
		this.lastSentAt = Date.now();

		try {
			const response = await fetch(
				"https://api.twitch.tv/helix/chat/messages",
				{
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						"Client-Id": this.clientId,
						Authorization: `Bearer ${this.userAccessToken ?? (await this.token())}`,
					},
					body: JSON.stringify({
						broadcaster_id: this.broadcasterId,
						sender_id: this.senderId,
						message: text,
					}),
				},
			);

			if (!response.ok) {
				this.onLog?.(
					`failed to send a chat message (${response.status}: ${await response.text()})`,
				);
				return false;
			}
			return true;
		} catch (error) {
			this.onLog?.(
				`failed to send a chat message (${(error as Error).message})`,
			);
			return false;
		}
	}
}
