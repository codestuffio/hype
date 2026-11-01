/**
 * Local demo page.
 *
 * Simulates Twitch chat so the whole flow can be exercised — and recorded —
 * without a Twitch account. The overlay itself is the real overlay code,
 * moved into the mock stream area.
 */

(function initDemo() {
	const client = window.HypeClient.connect();

	const chatEl = document.getElementById("chat");
	const input = document.getElementById("chat-input");
	const sendButton = document.getElementById("chat-send");
	const buildLog = document.getElementById("buildlog");
	const dot = document.getElementById("dot");
	const status = document.getElementById("status");

	/** Counters for the simulated chat. */
	let viewerNumber = 1;

	/** Moves the overlay markup into the mock stream. */
	function mountOverlay() {
		// The overlay markup is already in the page (inside #overlay-root), so
		// there is nothing to move. This check keeps the script honest if the
		// markup is ever changed.
		const root = document.getElementById("root");
		return Boolean(root);
	}

	/** Adds a chat line. */
	function addMessage(who, body, kind) {
		const row = document.createElement("div");
		row.className = "msg" + (kind ? " " + kind : "");
		if (kind === "code") {
			row.textContent = body;
		} else {
			const name = document.createElement("span");
			name.className = "who";
			name.textContent = who;
			const text = document.createElement("span");
			text.className = "body";
			text.textContent = body;
			row.appendChild(name);
			row.appendChild(text);
		}
		chatEl.appendChild(row);
		chatEl.scrollTop = chatEl.scrollHeight;
		return row;
	}

	/** Appends to the build log. */
	function log(message, kind) {
		if (buildLog.textContent === "waiting for a request…")
			buildLog.textContent = "";
		const line = document.createElement("div");
		if (kind) line.className = kind;
		line.textContent = message;
		buildLog.appendChild(line);
		buildLog.scrollTop = buildLog.scrollHeight;
	}

	/** Sends the chat input to the server and echoes it into the chat. */
	async function send() {
		const text = input.value.trim();
		if (!text) return;
		input.value = "";

		const viewer = "viewer" + viewerNumber++;
		addMessage(viewer, text);

		if (text.startsWith("!hype")) {
			await client.request(text.replace(/^!hype\s*/i, ""), viewer);
		} else if (text.startsWith("!vote")) {
			const argument = text.replace(/^!vote\s*/i, "");
			await client.vote(argument || undefined, viewer);
		}
	}

	sendButton.addEventListener("click", send);
	input.addEventListener("keydown", (event) => {
		if (event.key === "Enter") send();
	});

	client.bus.on("state", (state) => {
		dot.classList.add("live");
		status.textContent = "connected";
		if (state && state.enabled === false) {
			status.textContent = "build mode off";
		}
	});

	client.bus.on("request_added", (event) => {
		const request = event.request;
		addMessage("HYPE", `request opened: "${request.text}" — vote with !vote`);
		log(`request "${request.text}" from ${request.author}`);
	});

	client.bus.on("request_updated", (event) => {
		const request = event.request;
		if (request.status === "building") {
			log(`building "${request.text}"`, "phase");
		}
		if (request.status === "failed") {
			log(`build failed: ${request.error}`, "ok");
		}
	});

	client.bus.on("progress", (event) => {
		const progress = event.progress;
		const percent = Math.round((progress.progress || 0) * 100);
		log(`  ${progress.phase} ${percent}% ${progress.detail || ""}`);
	});

	client.bus.on("widget_deployed", (event) => {
		const widget = event.widget;
		log(`live: ${widget.title}`, "ok");
		log(`codex thread ${widget.codexThreadId}`, "ok");
		addMessage(
			"HYPE",
			`built "${widget.title}" ✅ Codex thread ${widget.codexThreadId}`,
		);
		const code = extractCode(widget.html);
		if (code) addMessage("", code, "code");
	});

	client.bus.on("build_failed", (event) => {
		log(`build failed: ${event.error}`);
	});

	/** Pulls the interesting part out of a generated widget for display. */
	function extractCode(html) {
		const body = html
			.replace(/<!doctype html>/i, "")
			.replace(/<head>[\s\S]*?<\/head>/i, "")
			.replace(/<body[^>]*>/i, "")
			.replace(/<\/body>/i, "")
			.trim();
		return body.length > 900 ? `${body.slice(0, 900)}\n…` : body;
	}

	mountOverlay();

	// A scripted opening so the demo page is never empty.
	setTimeout(() => {
		addMessage("pixelpriest", "what if chat could just ask for stuff??");
		addMessage("nightowl", "!hype a live scoreboard for the mario kart race");
	}, 600);
})();
