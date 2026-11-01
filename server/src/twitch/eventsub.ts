/**
 * Twitch EventSub WebSocket client.
 *
 * Listens for chat messages on a channel so HYPE can react to `!hype` and
 * `!vote` commands. Uses the WebSocket transport because it needs no public
 * callback URL, which matters for a weekend project.
 */

import { WebSocket } from "ws";

/** A chat message as delivered by the channel.chat.message event. */
export interface ChatMessage {
	id: string;
	userId: string;
	userLogin: string;
	userName: string;
	text: string;
	color?: string;
}

/** EventSub subscription types HYPE uses. */
const SUBSCRIPTION_TYPES = {
	chatMessage: "channel.chat.message",
	channelPointsReward: "channel.channel_points.custom_reward.redemption",
} as const;

/** Options for the EventSub client. */
export interface EventSubOptions {
	/** Client ID of the Twitch application. */
	clientId: string;
	/** Client secret of the Twitch application. */
	clientSecret: string;
	/** The channel to subscribe to. */
	broadcasterId: string;
	/** Called for every chat message. */
	onChatMessage: (message: ChatMessage) => void | Promise<void>;
	/** Called when a viewer redeems the "hype" channel point reward. */
	onRewardRedemption?: (info: {
		userId: string;
		userName: string;
		userInput: string;
	}) => void | Promise<void>;
	/** Log lines. */
	onLog?: (message: string) => void;
}

/** Thrown when EventSub setup fails. */
export class EventSubError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "EventSubError";
	}
}

/**
 * Fetches an app access token, used for the WebSocket session.
 */
export async function getAppAccessToken(
	clientId: string,
	clientSecret: string,
): Promise<string> {
	const response = await fetch("https://id.twitch.tv/oauth2/token", {
		method: "POST",
		body: new URLSearchParams({
			client_id: clientId,
			client_secret: clientSecret,
			grant_type: "client_credentials",
		}),
	});
	if (!response.ok) {
		throw new EventSubError(
			`failed to get an app access token (${response.status}: ${await response.text()})`,
		);
	}
	const json = (await response.json()) as { access_token?: string };
	if (!json.access_token) {
		throw new EventSubError(
			"the token response did not contain an access token",
		);
	}
	return json.access_token;
}

/**
 * Opens an EventSub WebSocket session and keeps it alive.
 *
 * The returned object has a `close` method; call it to shut down.
 */
export async function connectEventSub(
	options: EventSubOptions,
): Promise<{ close: () => void }> {
	const {
		clientId,
		clientSecret,
		broadcasterId,
		onChatMessage,
		onRewardRedemption,
		onLog,
	} = options;

	const token = await getAppAccessToken(clientId, clientSecret);
	onLog?.("obtained an app access token");

	const sessionResponse = await fetch("https://eventsub.wss.twitch.tv/ws", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			type: "websocket",
			version: "1",
			auth_token: token,
		}),
	});
	if (!sessionResponse.ok) {
		throw new EventSubError(
			`failed to open an EventSub session (${sessionResponse.status})`,
		);
	}
	const session = (await sessionResponse.json()) as {
		session_id?: string;
		status?: string;
	};
	if (!session.session_id) {
		throw new EventSubError("EventSub did not return a session id");
	}
	onLog?.(`EventSub session ${session.session_id} (${session.status})`);

	const socket = new WebSocket("wss://eventsub.wss.twitch.tv/ws");
	let closed = false;

	const send = (payload: unknown) => {
		if (socket.readyState === WebSocket.OPEN) {
			socket.send(JSON.stringify(payload));
		}
	};

	const subscribe = (type: string, version: string, condition: unknown) => {
		send({
			type: "subscribe",
			id: `${type}-${Date.now()}`,
			type_: type,
			version,
			condition,
			transport: {
				method: "websocket",
				session_id: session.session_id,
			},
		});
	};

	socket.on("open", () => {
		onLog?.("EventSub websocket open");
		subscribe(SUBSCRIPTION_TYPES.chatMessage, "1", {
			broadcaster_user_id: broadcasterId,
			user_id: broadcasterId,
		});
		subscribe(SUBSCRIPTION_TYPES.channelPointsReward, "1", {
			broadcaster_user_id: broadcasterId,
		});
	});

	socket.on("message", (raw: Buffer) => {
		let payload: {
			type?: string;
			event?: Record<string, unknown>;
			error?: string;
		};
		try {
			payload = JSON.parse(raw.toString());
		} catch {
			return;
		}

		if (
			payload.type === "session_keepalive" ||
			payload.type === "session_reconnect"
		) {
			return;
		}
		if (payload.type === "revocation") {
			onLog?.("EventSub subscription was revoked");
			return;
		}
		if (payload.type === "notification" && payload.event) {
			const event = payload.event;
			const type = event.subscription_type as string | undefined;

			if (type === SUBSCRIPTION_TYPES.chatMessage) {
				const message: ChatMessage = {
					id: String(event.message_id ?? ""),
					userId: String(event.user_id ?? ""),
					userLogin: String(event.chatter_user_login ?? ""),
					userName: String(event.chatter_user_name ?? ""),
					text: String(event.message_text ?? ""),
					color: event.color ? String(event.color) : undefined,
				};
				void onChatMessage(message);
				return;
			}

			if (
				type === SUBSCRIPTION_TYPES.channelPointsReward &&
				onRewardRedemption
			) {
				void onRewardRedemption({
					userId: String(event.user_id ?? ""),
					userName: String(event.user_name ?? ""),
					userInput: String(event.user_input ?? ""),
				});
			}
		}
	});

	socket.on("close", () => {
		onLog?.("EventSub websocket closed");
	});

	socket.on("error", (error: Error) => {
		onLog?.(`EventSub websocket error: ${error.message}`);
	});

	return {
		close: () => {
			if (closed) return;
			closed = true;
			socket.close();
		},
	};
}
