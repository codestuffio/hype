/**
 * Loads the extension's static files so they can be served from the same
 * origin as the API. Used in development, in the demo page, and by tests.
 */

import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** The repository root, resolved from this file's location. */
export const repoRoot = join(here, "../../..");

/** Where the extension files live. */
export const extensionDir = join(repoRoot, "extension");

/** Where the template files live. */
export const templatesDir = join(repoRoot, "templates/public");

/** The extension files that are served, with their content types. */
export const EXTENSION_FILES: Array<[string, string]> = [
	["/index.html", "text/html; charset=utf-8"],
	["/demo.html", "text/html; charset=utf-8"],
	["/overlay.html", "text/html; charset=utf-8"],
	["/panel.html", "text/html; charset=utf-8"],
	["/demo.js", "text/javascript; charset=utf-8"],
	["/overlay.js", "text/javascript; charset=utf-8"],
	["/panel.js", "text/javascript; charset=utf-8"],
	["/shared.js", "text/javascript; charset=utf-8"],
	["/overlay.css", "text/css; charset=utf-8"],
];

/** A static file ready to be served. */
export interface StaticFile {
	body: string | Buffer;
	contentType: string;
}

/**
 * Reads the extension files from disk.
 *
 * Missing files are skipped rather than throwing, so a partially copied
 * checkout still starts.
 */
export async function loadExtensionFiles(): Promise<
	Record<string, StaticFile>
> {
	const files: Record<string, StaticFile> = {};
	for (const [path, contentType] of EXTENSION_FILES) {
		try {
			const body = await readFile(join(extensionDir, path.slice(1)));
			files[path] = { body, contentType };
		} catch {
			// Not fatal.
		}
	}
	return files;
}
