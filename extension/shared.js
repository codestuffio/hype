/**
 * Shared client helpers for the HYPE extension.
 *
 * Loaded by both the overlay and the panel. Provides:
 *   - connection to the HYPE server (SSE for state, with a polling fallback)
 *   - theme application
 *   - a small pub/sub bus
 */

(function initHypeClient(global) {
	/**
	 * Where the HYPE server lives.
	 *
	 * In development this is the same origin that served the extension. When
	 * the extension is hosted on Twitch, the server URL is baked in at build
	 * time via `window.HYPE_SERVER_URL`, or configured in the panel.
	 */
	function serverUrl() {
		if (global.HYPE_SERVER_URL) return global.HYPE_SERVER_URL;
		if (global.location?.origin) return global.location.origin;
		return "http://127.0.0.1:8787";
	}

	/** A tiny event bus. */
	function createBus() {
		const listeners = new Map();
		return {
			on(event, handler) {
				if (!listeners.has(event)) listeners.set(event, new Set());
				listeners.get(event).add(handler);
				return () => listeners.get(event).delete(handler);
			},
			emit(event, payload) {
				const set = listeners.get(event);
				if (!set) return;
				for (const handler of set) {
					try {
						handler(payload);
					} catch (error) {
						console.error("HYPE listener failed", error);
					}
				}
			},
		};
	}

	/**
	 * Connects to the HYPE server and keeps the state up to date.
	 *
	 * Prefers Server-Sent Events. Falls back to polling if SSE is not
	 * available, which is the common case when the extension is loaded from
	 * `localhost` during development.
	 */
	function connect(_options) {
		const bus = createBus();
		const base = serverUrl();
		let state = null;
		let source = null;
		let pollTimer = null;

		function setState(next) {
			state = next;
			bus.emit("state", next);
		}

		function handleEvent(event) {
			if (!event || !event.type) return;
			if (event.type === "state") {
				setState(event.state);
				return;
			}
			bus.emit(event.type, event);
		}

		function startPolling() {
			if (pollTimer) return;
			pollTimer = setInterval(async () => {
				try {
					const response = await fetch(base + "/api/state", {
						cache: "no-store",
					});
					if (!response.ok) return;
					setState(await response.json());
				} catch (_error) {
					// The server may be starting up; the next tick retries.
				}
			}, 1000);
		}

		function start() {
			if (typeof EventSource === "undefined") {
				startPolling();
				return;
			}
			try {
				source = new EventSource(base + "/api/events");
				source.onmessage = (message) => {
					try {
						handleEvent(JSON.parse(message.data));
					} catch (error) {
						console.error("HYPE could not parse an event", error);
					}
				};
				source.onerror = () => {
					// EventSource reconnects on its own; start polling as a
					// safety net so the overlay still updates.
					startPolling();
				};
			} catch (_error) {
				startPolling();
			}
		}

		start();

		return {
			bus,
			get state() {
				return state;
			},
			async request(text, author) {
				const response = await fetch(base + "/api/request", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ text, author: author || "viewer" }),
				});
				return response.json();
			},
			async vote(requestId, voter) {
				const response = await fetch(base + "/api/vote", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ requestId, voter: voter || "viewer" }),
				});
				return response.json();
			},
			async configure(body) {
				const response = await fetch(base + "/api/config", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(body),
				});
				return response.json();
			},
			widgetUrl() {
				return base + "/api/widget";
			},
		};
	}

	/** Applies a theme to the document's CSS custom properties. */
	function applyTheme(theme) {
		if (!theme) return;
		const root = document.documentElement;
		if (theme.accent) root.style.setProperty("--accent", theme.accent);
		if (theme.text) root.style.setProperty("--text", theme.text);
		if (theme.background) root.style.setProperty("--bg", theme.background);
		if (theme.headline) {
			const element = document.getElementById("headline-text");
			if (element) element.textContent = theme.headline;
		}
	}

	global.HypeClient = { connect, applyTheme, createBus, serverUrl };
})(window);
