// Pure helpers used by generate.ts. Kept here so tests can import without
// triggering the sqlite/db side effects of the server modules.

// Errors that are clearly not retryable — no point burning attempts.
export function isPermanentError(message: string): boolean {
	const m = message.toLowerCase();
	return (
		m.includes("exhausted balance") ||
		m.includes("invalid api key") ||
		m.includes("unauthorized") ||
		m.includes("not found")
	);
}

export function sleep(ms: number): Promise<void> {
	return new Promise((r) => setTimeout(r, ms));
}

// Bounded-concurrency worker pool. Each worker pulls indices off a shared
// counter; errors thrown by `fn` propagate via Promise.all and abort siblings.
export async function mapPool<T>(
	items: T[],
	concurrency: number,
	fn: (item: T) => Promise<void>,
): Promise<void> {
	let next = 0;
	const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
		while (true) {
			const i = next++;
			if (i >= items.length) return;
			await fn(items[i] as T);
		}
	});
	await Promise.all(workers);
}
