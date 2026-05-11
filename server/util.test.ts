import { describe, expect, test } from "bun:test";
import { isPermanentError, mapPool } from "./util";

describe("isPermanentError", () => {
	test.each([
		"Exhausted balance — top up your account",
		"401 Unauthorized",
		"Invalid API key",
		"model not found",
	])("permanent: %s", (msg) => {
		expect(isPermanentError(msg)).toBe(true);
	});

	test.each([
		"503 service unavailable",
		"timeout",
		"rate limited, retry later",
		"",
	])("transient: %s", (msg) => {
		expect(isPermanentError(msg)).toBe(false);
	});
});

describe("mapPool", () => {
	test("runs all items", async () => {
		const seen: number[] = [];
		await mapPool([1, 2, 3, 4, 5], 2, async (n) => {
			seen.push(n);
		});
		expect(seen.sort()).toEqual([1, 2, 3, 4, 5]);
	});

	test("respects concurrency cap", async () => {
		let inFlight = 0;
		let peak = 0;
		await mapPool(
			Array.from({ length: 20 }, (_, i) => i),
			3,
			async () => {
				inFlight++;
				peak = Math.max(peak, inFlight);
				await new Promise((r) => setTimeout(r, 5));
				inFlight--;
			},
		);
		expect(peak).toBeLessThanOrEqual(3);
		expect(peak).toBeGreaterThan(1);
	});

	test("no-ops on empty input", async () => {
		await mapPool<number>([], 4, async () => {
			throw new Error("should not be called");
		});
	});

	test("propagates errors", async () => {
		const promise = mapPool([1, 2, 3], 2, async (n) => {
			if (n === 2) throw new Error("boom");
		});
		await expect(promise).rejects.toThrow("boom");
	});
});
