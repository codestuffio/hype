/**
 * HYPE overlay.
 *
 * Renders the request queue, the live build progress and the deployed widget.
 * Connects to the HYPE server over SSE.
 */

(function initOverlay() {
	const client = window.HypeClient.connect();

	const queue = document.getElementById("queue");
	const requestsEl = document.getElementById("requests");
	const building = document.getElementById("building");
	const buildWhat = document.getElementById("build-what");
	const buildDetail = document.getElementById("build-detail");
	const buildBar = document.getElementById("build-bar");
	const phaseLabel = document.getElementById("phase-label");
	const widgetFrame = document.getElementById("widget-frame");
	const toast = document.getElementById("toast");

	let toastTimer = null;

	/** Shows a short message at the bottom of the overlay. */
	function showToast(message) {
		toast.textContent = message;
		toast.classList.add("show");
		if (toastTimer) clearTimeout(toastTimer);
		toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
	}

	/** Renders the list of requests collecting votes. */
	function renderRequests(requests) {
		requestsEl.innerHTML = "";
		for (const request of requests) {
			const row = document.createElement("div");
			row.className = "req";

			const id = document.createElement("span");
			id.className = "id";
			id.textContent = request.id.slice(0, 4);

			const text = document.createElement("span");
			text.className = "text";
			text.textContent = request.text;

			const by = document.createElement("span");
			by.className = "by";
			by.textContent = request.author;

			const votes = document.createElement("span");
			votes.className = "votes";
			votes.textContent = request.votes;

			row.appendChild(id);
			row.appendChild(text);
			row.appendChild(by);
			row.appendChild(votes);
			requestsEl.appendChild(row);
		}
		queue.classList.toggle("show", requests.length > 0);
	}

	/** Renders the build-in-progress panel. */
	function renderBuilding(progress, request) {
		if (!progress) {
			building.classList.remove("show");
			return;
		}
		building.classList.add("show");
		phaseLabel.textContent = progress.phase;
		buildWhat.textContent = request ? request.text : "";
		buildDetail.textContent = progress.detail || "";
		buildBar.style.width = Math.round((progress.progress || 0) * 100) + "%";
	}

	/** Loads the deployed widget into the sandboxed iframe. */
	function renderWidget(widget) {
		if (!widget) {
			widgetFrame.classList.remove("live");
			return;
		}
		// Cache-bust so a new build always reloads.
		widgetFrame.src = client.widgetUrl() + "?v=" + Date.now();
		widgetFrame.classList.add("live");
	}

	/** Applies a full state snapshot. */
	function applyState(state) {
		if (!state) return;
		window.HypeClient.applyTheme(state.theme);
		renderRequests(state.requests || []);
		renderBuilding(state.progress, state.building);
		if (state.widget) {
			renderWidget(state.widget);
		}
	}

	client.bus.on("state", applyState);
	client.bus.on("request_added", (event) => {
		showToast("New request: " + event.request.text);
	});
	client.bus.on("request_updated", (event) => {
		if (event.request.status === "failed") {
			showToast("That build did not work — trying another");
		}
	});
	client.bus.on("progress", (event) => {
		renderBuilding(event.progress, client.state?.building);
	});
	client.bus.on("widget_deployed", (event) => {
		building.classList.remove("show");
		renderWidget(event.widget);
		showToast("Codex built: " + event.widget.title);
	});
	client.bus.on("widget_cleared", () => {
		renderWidget(null);
	});
	client.bus.on("build_failed", (event) => {
		building.classList.remove("show");
		showToast("Build failed: " + event.error);
	});

	// Keep the overlay in step with the streamer context when the extension is
	// running inside Twitch: if the channel goes offline, hide everything.
	if (window.Twitch && Twitch.ext && Twitch.ext.onContext) {
		Twitch.ext.onContext((context, changed) => {
			if (
				changed &&
				(changed.includes("isPreviewMode") || changed.includes("theme"))
			) {
				const theme = context?.theme;
				if (theme === "light") {
					document.documentElement.style.setProperty(
						"--bg",
						"rgba(255,255,255,0.88)",
					);
					document.documentElement.style.setProperty("--text", "#232127");
				} else {
					document.documentElement.style.removeProperty("--bg");
					document.documentElement.style.removeProperty("--text");
				}
			}
		});
	}
})();
