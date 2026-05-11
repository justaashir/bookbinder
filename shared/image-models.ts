// Catalog of fal models the user can pick for per-page illustrations. Each
// entry pairs the edit (image-to-image) model used for every page with the
// text-to-image variant used to produce the anchor reference.

export type ImageModelDef = {
	id: string;
	label: string;
	description: string;
	costMicroUsdPerImage: number;
	anchorModel: string;
	referenceParam: "image_urls" | "image_url";
	pageParams: Record<string, unknown>;
	anchorParams: Record<string, unknown>;
};

const SQUARE_PAGE_PARAMS = { aspect_ratio: "1:1", output_format: "png" } as const;
const SQUARE_ANCHOR_PARAMS = { aspect_ratio: "1:1", output_format: "png" } as const;

export const IMAGE_MODELS: ImageModelDef[] = [
	{
		id: "fal-ai/nano-banana-pro/edit",
		label: "Nano Banana Pro",
		description: "Best character consistency. Recommended for picture books.",
		costMicroUsdPerImage: 150_000,
		anchorModel: "fal-ai/nano-banana-pro",
		referenceParam: "image_urls",
		pageParams: { ...SQUARE_PAGE_PARAMS, resolution: "2K" },
		anchorParams: { ...SQUARE_ANCHOR_PARAMS, resolution: "1K" },
	},
	{
		id: "fal-ai/nano-banana/edit",
		label: "Nano Banana",
		description: "Faster and cheaper than Pro, slightly looser consistency.",
		costMicroUsdPerImage: 39_000,
		anchorModel: "fal-ai/nano-banana",
		referenceParam: "image_urls",
		pageParams: { ...SQUARE_PAGE_PARAMS },
		anchorParams: { ...SQUARE_ANCHOR_PARAMS },
	},
	{
		id: "fal-ai/bytedance/seedream/v4/edit",
		label: "Seedream v4",
		description: "Bytedance — vibrant color, painterly feel.",
		costMicroUsdPerImage: 30_000,
		anchorModel: "fal-ai/bytedance/seedream/v4/text-to-image",
		referenceParam: "image_urls",
		pageParams: { image_size: "square_hd" },
		anchorParams: { image_size: "square_hd" },
	},
	{
		id: "fal-ai/gemini-25-flash-image/edit",
		label: "Gemini 2.5 Flash Image",
		description: "Cheapest option. Looser style adherence.",
		costMicroUsdPerImage: 39_000,
		anchorModel: "fal-ai/gemini-25-flash-image",
		referenceParam: "image_urls",
		pageParams: { ...SQUARE_PAGE_PARAMS },
		anchorParams: { ...SQUARE_ANCHOR_PARAMS },
	},
	{
		id: "fal-ai/flux-pro/kontext/max/multi",
		label: "FLUX Pro Kontext (Max)",
		description: "Black Forest Labs. Sharp linework, strong prompt adherence.",
		costMicroUsdPerImage: 80_000,
		anchorModel: "fal-ai/flux-pro/v1.1-ultra",
		referenceParam: "image_urls",
		pageParams: { aspect_ratio: "1:1", output_format: "png" },
		anchorParams: { aspect_ratio: "1:1", output_format: "png" },
	},
	{
		id: "fal-ai/qwen-image-edit",
		label: "Qwen Image Edit",
		description: "Strong text-in-image handling; good for label-heavy scenes.",
		costMicroUsdPerImage: 50_000,
		anchorModel: "fal-ai/qwen-image",
		referenceParam: "image_url",
		pageParams: { image_size: "square_hd" },
		anchorParams: { image_size: "square_hd" },
	},
];

export const DEFAULT_IMAGE_MODEL_ID = "fal-ai/nano-banana-pro/edit";

export function findImageModel(id: string): ImageModelDef | undefined {
	return IMAGE_MODELS.find((m) => m.id === id);
}
