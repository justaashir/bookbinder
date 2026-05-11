import { db } from "./db";
import {
	DEFAULT_PROMPTS,
	PROMPT_KEYS,
	type PromptKey,
} from "./prompt-defaults";

db.exec(`
	CREATE TABLE IF NOT EXISTS prompt_template (
		key TEXT PRIMARY KEY,
		content TEXT NOT NULL,
		updated_at INTEGER NOT NULL
	);
`);

const seed = db.prepare<
	null,
	{ $key: string; $content: string; $now: number }
>(
	"INSERT OR IGNORE INTO prompt_template (key, content, updated_at) VALUES ($key, $content, $now)",
);
const now = Date.now();
for (const key of PROMPT_KEYS) {
	seed.run({ $key: key, $content: DEFAULT_PROMPTS[key], $now: now });
}

const selectOne = db.prepare<{ content: string }, { $key: string }>(
	"SELECT content FROM prompt_template WHERE key = $key",
);
const selectAll = db.prepare<{ key: string; content: string; updated_at: number }, []>(
	"SELECT key, content, updated_at FROM prompt_template",
);
const upsert = db.prepare<
	null,
	{ $key: string; $content: string; $now: number }
>(
	"INSERT INTO prompt_template (key, content, updated_at) VALUES ($key, $content, $now) ON CONFLICT(key) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at",
);

export function getPrompt(key: PromptKey): string {
	const row = selectOne.get({ $key: key });
	return row?.content ?? DEFAULT_PROMPTS[key];
}

export function listPrompts() {
	return selectAll.all();
}

export function setPrompt(key: PromptKey, content: string) {
	upsert.run({ $key: key, $content: content, $now: Date.now() });
}

export function resetPrompt(key: PromptKey) {
	upsert.run({
		$key: key,
		$content: DEFAULT_PROMPTS[key],
		$now: Date.now(),
	});
}

function render(template: string, vars: Record<string, string | number>) {
	return template.replace(/\{\{(\w+)\}\}/g, (_, name) =>
		name in vars ? String(vars[name]) : `{{${name}}}`,
	);
}

export type ChatMessage = {
	role: "system" | "user";
	content: string;
};

export function analyzeStoryMessages(args: {
	title: string;
	storyText: string;
	pageCount: number;
}): ChatMessage[] {
	const story = args.storyText.trim();
	const hasStory = story.length > 0;
	const systemKey: PromptKey = hasStory
		? "analyze_system_with_story"
		: "analyze_system_no_story";
	const userKey: PromptKey = hasStory
		? "analyze_user_with_story"
		: "analyze_user_no_story";
	return [
		{ role: "system", content: getPrompt(systemKey) },
		{
			role: "user",
			content: render(getPrompt(userKey), {
				title: args.title,
				pageCount: args.pageCount,
				storyText: story,
			}),
		},
	];
}

export function anchorPrompt(styleGuide: string, protagonist: string): string {
	return render(getPrompt("anchor"), { styleGuide, protagonist });
}
