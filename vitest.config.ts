import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: {
		alias: {
			"@hype/core": fileURLToPath(
				new URL("./packages/core/src/index.ts", import.meta.url),
			),
			"@hype/templates": fileURLToPath(
				new URL("./templates/src/index.ts", import.meta.url),
			),
		},
	},
	test: {
		include: [
			"packages/**/*.test.ts",
			"server/**/*.test.ts",
			"templates/**/*.test.ts",
		],
		environment: "node",
		// Browser tests need time to launch Chromium and wait for SSE.
		testTimeout: 30_000,
		hookTimeout: 30_000,
	},
});
