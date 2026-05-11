import type { ChatMessage } from "./prompts";

const ENDPOINT = "https://api.openai.com/v1/chat/completions";

// JSON schema accepted by OpenAI's `response_format: json_schema`. Kept loose
// (no min/max, no nested required-everywhere) since downstream code does its
// own sanity checks.
const ANALYSIS_SCHEMA = {
	type: "object",
	additionalProperties: false,
	required: ["subtitle", "styleGuide", "protagonist", "pages"],
	properties: {
		subtitle: { type: ["string", "null"] },
		styleGuide: { type: "string" },
		protagonist: { type: "string" },
		pages: {
			type: "array",
			items: {
				type: "object",
				additionalProperties: false,
				required: ["pageNumber", "bodyText", "imagePrompt"],
				properties: {
					pageNumber: { type: "integer" },
					bodyText: { type: "string" },
					imagePrompt: { type: "string" },
				},
			},
		},
	},
} as const;

export type AnalysisResult = {
	subtitle: string | null;
	styleGuide: string;
	protagonist: string;
	pages: {
		pageNumber: number;
		bodyText: string;
		imagePrompt: string;
	}[];
};

export async function analyzeStory(
	messages: ChatMessage[],
): Promise<AnalysisResult> {
	const key = Bun.env.OPENAI_API_KEY;
	if (!key) throw new Error("OPENAI_API_KEY is not set");

	const res = await fetch(ENDPOINT, {
		method: "POST",
		headers: {
			authorization: `Bearer ${key}`,
			"content-type": "application/json",
		},
		body: JSON.stringify({
			model: "gpt-5-mini",
			messages,
			response_format: {
				type: "json_schema",
				json_schema: {
					name: "analysis",
					schema: ANALYSIS_SCHEMA,
					strict: true,
				},
			},
		}),
	});
	if (!res.ok) {
		throw new Error(`openai ${res.status}: ${await res.text()}`);
	}
	const data = (await res.json()) as {
		choices: { message: { content: string } }[];
	};
	const content = data.choices[0]?.message.content;
	if (!content) throw new Error("openai returned empty content");
	return JSON.parse(content) as AnalysisResult;
}
