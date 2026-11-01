/**
 * HYPE panel.
 *
 * The streamer's control surface. Also serves as the local development UI in
 * demo mode, where requests can be opened and voted on without Twitch.
 */

(function initPanel() {
	const client = window.HypeClient.connect();

	const dot = document.getElementById("dot");
	const statusText = document.getElementById("status-text");
	const requestText = document.getElementById("request-text");
	const submit = document.getElementById("submit");
	const toggleEnabled = document.getElementById("toggle-enabled");
	const clear = document.getElementById("clear");
	const swatches = document.getElementById("swatches");
	const requestsEl = document.getElementById("requests");
	const logEl = document.getElementById("log");

	const ACCENTS = [
		"#7c5cff",
		"#ff6b9d",
		"#4ecdc4",
		"#ffd93d",
		"#ff8f5e",
		"#5ec8ff",
	];

	let logLines = [];

	/** Appends a line to the build log. */
	function log(message) {
		logLines.push(message);
		if (logLines.length > 60) logLines = logLines.slice(-60);
		logEl.textContent = logLines.join("\n");
		logEl.scrollTop = logEl.scrollHeight;
	}

	/** Renders the accent swatches. */
	function renderSwatches(current) {
		swatches.innerHTML = "";
		for (const color of ACCENTS) {
			const swatch = document.createElement("div");
			swatch.className = "swatch" + (color === current ? " active" : "");
			swatch.style.background = color;
			swatch.title = color;
			swatch.addEventListener("click", () => {
				client.configure({ theme: { accent: color } });
			});
			swatches.appendChild(swatch);
		}
	}

	/** Renders the open requests. */
	function renderRequests(requests) {
		requestsEl.innerHTML = "";
		for (const request of requests) {
			const row = document.createElement("div");
			row.className = "req";

			const text = document.createElement("span");
			text.className = "text";
			text.textContent = request.text;

			const votes = document.createElement("span");
			votes.className = "votes";
			votes.textContent = request.votes + "★";

			const build = document.createElement("button");
			build.textContent = "Build";
			build.addEventListener("click", async () => {
				// Give it the votes it needs so the orchestrator promotes it.
				for (let i = 0; i < 10; i++) {
					await client.vote(request.id, "panel-" + i);
				}
			});

			row.appendChild(text);
			row.appendChild(votes);
			row.appendChild(build);
			requestsEl.appendChild(row);
		}
	}

	/** Applies the full state. */
	function applyState(state) {
		if (!state) return;
		dot.classList.add("live");
		statusText.textContent = "connected";
		toggleEnabled.classList.toggle("on", state.enabled);
		toggleEnabled.textContent = state.enabled ? "On" : "Off";
		renderRequests(state.requests || []);
		renderSwatches(state.theme?.accent);
	}

	client.bus.on("state", applyState);

	client.bus.on("request_added", (event) => {
		log(`request "${event.request.text}" from ${event.request.author}`);
	});
	client.bus.on("request_updated", (event) => {
		const request = event.request;
		if (request.status === "building") log(`building "${request.text}"`);
		if (request.status === "failed") log(`build failed: ${request.error}`);
	});
	client.bus.on("progress", (event) => {
		const progress = event.progress;
		const last = logLines[logLines.length - 1];
		const line = `  ${progress.phase} ${Math.round((progress.progress || 0) * 100)}% ${progress.detail || ""}`;
		if (line !== last) log(line);
	});
	client.bus.on("widget_deployed", (event) => {
		log(`live: ${event.widget.title} (thread ${event.widget.codexThreadId})`);
	});
	client.bus.on("build_failed", (event) => {
		log(`build failed: ${event.error}`);
	});

	submit.addEventListener("click", async () => {
		const text = requestText.value.trim();
		if (!text) return;
		await client.request(text, "panel");
		requestText.value = "";
	});

	requestText.addEventListener("keydown", (event) => {
		if (event.key === "Enter") submit.click();
	});

	toggleEnabled.addEventListener("click", async () => {
		const enabled = !client.state?.enabled;
		await client.configure({ enabled });
	});

	clear.addEventListener("click", async () => {
		await fetch("/api/config", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ clearWidget: true }),
		}).catch(() => {});
	});

	// If the server is not reachable, say so instead of looking broken.
	setTimeout(() => {
		if (!client.state) {
			dot.classList.remove("live");
			statusText.textContent = "no server — is HYPE running?";
		}
	}, 2500);
})();
