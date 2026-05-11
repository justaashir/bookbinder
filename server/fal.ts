import { fal } from "@fal-ai/client";
import { makeLogger } from "./log";

const logger = makeLogger("fal");

let configured = false;
function ensureConfigured() {
	if (configured) return;
	const key = Bun.env.FAL_KEY;
	if (!key) throw new Error("FAL_KEY is not set");
	fal.config({ credentials: key });
	configured = true;
}

// `fal.subscribe` submits, polls, and returns the final result. No webhooks.
export async function runImage(
	model: string,
	input: Record<string, unknown>,
): Promise<{ url: string; mime: string }> {
	ensureConfigured();
	const tStart = Date.now();
	logger.info("submit", { model });
	try {
		const result = await fal.subscribe(model, { input, logs: false });
		const data = result.data as {
			images?: { url: string; content_type?: string }[];
		};
		const first = data.images?.[0];
		if (!first?.url) throw new Error(`fal ${model}: no image url in response`);
		logger.ok("image ready", { model, elapsedMs: Date.now() - tStart });
		return { url: first.url, mime: first.content_type ?? "image/png" };
	} catch (err) {
		const message = extractFalError(err);
		logger.error("image failed", {
			model,
			elapsedMs: Date.now() - tStart,
			error: message,
		});
		throw new Error(`fal ${model}: ${message}`);
	}
}

// fal client wraps HTTP errors; the useful `detail` lives on `.body` (or
// nested under `.response.body`). Pull it out so users see "Exhausted balance"
// instead of a bare "Forbidden".
function extractFalError(err: unknown): string {
	if (!err || typeof err !== "object") return String(err);
	const e = err as {
		message?: string;
		status?: number;
		body?: unknown;
		response?: { body?: unknown; status?: number };
	};
	const body = e.body ?? e.response?.body;
	if (body && typeof body === "object") {
		const detail = (body as { detail?: unknown }).detail;
		if (typeof detail === "string") return detail;
		if (detail) return JSON.stringify(detail);
	}
	const status = e.status ?? e.response?.status;
	if (status && e.message) return `${status} ${e.message}`;
	return e.message ?? String(err);
}
