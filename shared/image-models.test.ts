import { describe, expect, test } from "bun:test";
import { DEFAULT_IMAGE_MODEL_ID, findImageModel, IMAGE_MODELS } from "./image-models";

describe("image models catalog", () => {
	test("has the default", () => {
		expect(findImageModel(DEFAULT_IMAGE_MODEL_ID)).toBeDefined();
	});

	test("returns undefined for unknown id", () => {
		expect(findImageModel("nope/nope")).toBeUndefined();
	});

	test("ids are unique", () => {
		const ids = IMAGE_MODELS.map((m) => m.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	test("every model has a positive cost and both params blocks", () => {
		for (const m of IMAGE_MODELS) {
			expect(m.costMicroUsdPerImage).toBeGreaterThan(0);
			expect(m.anchorModel.length).toBeGreaterThan(0);
			expect(["image_url", "image_urls"]).toContain(m.referenceParam);
			expect(Object.keys(m.pageParams).length).toBeGreaterThan(0);
			expect(Object.keys(m.anchorParams).length).toBeGreaterThan(0);
		}
	});
});
