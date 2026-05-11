import { fal } from "@fal-ai/client";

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
	const result = await fal.subscribe(model, { input, logs: false });
	const data = result.data as { images?: { url: string; content_type?: string }[] };
	const first = data.images?.[0];
	if (!first?.url) throw new Error(`fal ${model}: no image url in response`);
	return { url: first.url, mime: first.content_type ?? "image/png" };
}
