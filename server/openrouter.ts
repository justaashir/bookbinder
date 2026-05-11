import { OpenRouter } from "@openrouter/sdk";
import { makeLogger } from "./log";
import type { ChatMessage } from "./prompts";

const MODEL = "google/gemini-2.5-flash";
const logger = makeLogger("openrouter");

// Loose JSON schema — downstream code re-validates page count and uniqueness.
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

let client: OpenRouter | null = null;
function getClient(): OpenRouter {
	if (client) return client;
	const apiKey = Bun.env.OPENROUTER_API_KEY;
	if (!apiKey) throw new Error("OPENROUTER_API_KEY is not set");
	client = new OpenRouter({
		apiKey,
		appTitle: "bookbinder",
		httpReferer: "http://localhost",
	});
	return client;
}

export async function analyzeStory(
	messages: ChatMessage[],
): Promise<AnalysisResult> {
	const tStart = Date.now();
	logger.info("chat completion request", {
		model: MODEL,
		messages: messages.length,
	});

	const result = await getClient().chat.send({
		chatRequest: {
			model: MODEL,
			messages: messages.map((m) => ({ role: m.role, content: m.content })),
			responseFormat: {
				type: "json_schema",
				jsonSchema: {
					name: "analysis",
					schema: ANALYSIS_SCHEMA,
					strict: true,
				},
			},
		},
	});

	const content = result.choices?.[0]?.message?.content;
	if (!content || typeof content !== "string") {
		throw new Error("openrouter returned empty content");
	}
	logger.ok("chat completion ok", {
		elapsedMs: Date.now() - tStart,
		promptTokens: result.usage?.promptTokens ?? 0,
		completionTokens: result.usage?.completionTokens ?? 0,
	});
	return JSON.parse(content) as AnalysisResult;
}
