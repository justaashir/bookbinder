import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { findImageModel } from "../shared/image-models";
import { ASSETS_DIR, db, type PageRow } from "./db";
import { runImage } from "./fal";
import { analyzeStory } from "./openai";
import { analyzeStoryMessages, anchorPrompt } from "./prompts";

const PAGE_CONCURRENCY = 4;

export async function runBookGeneration(bookId: string): Promise<void> {
	try {
		await runInner(bookId);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error(`[book ${bookId}] failed:`, message);
		db.run(
			"UPDATE book SET status = 'failed', error_message = ? WHERE id = ?",
			[message, bookId],
		);
	}
}

async function runInner(bookId: string) {
	const book = db
		.query(
			"SELECT id, title, story_text, page_count, image_model, anchor_path, style_guide, protagonist FROM book WHERE id = ?",
		)
		.get(bookId) as
		| {
				id: string;
				title: string;
				story_text: string;
				page_count: number;
				image_model: string;
				anchor_path: string | null;
				style_guide: string | null;
				protagonist: string | null;
			}
		| undefined;
	if (!book) throw new Error(`book ${bookId} not found`);

	const modelDef = findImageModel(book.image_model);
	if (!modelDef) throw new Error(`unknown image model: ${book.image_model}`);

	const bookDir = join(ASSETS_DIR, bookId);
	mkdirSync(bookDir, { recursive: true });

	// 1. Analyze (skip if pages already exist — resume case).
	const existingPages = db
		.query("SELECT COUNT(*) as n FROM page WHERE book_id = ?")
		.get(bookId) as { n: number };

	let styleGuide = book.style_guide;
	let protagonist = book.protagonist;

	if (existingPages.n === 0 || !styleGuide || !protagonist) {
		db.run("UPDATE book SET status = 'analyzing' WHERE id = ?", [bookId]);
		const analysis = await analyzeStory(
			analyzeStoryMessages({
				title: book.title,
				storyText: book.story_text,
				pageCount: book.page_count,
			}),
		);
		styleGuide = analysis.styleGuide;
		protagonist = analysis.protagonist;
		const tx = db.transaction(() => {
			db.run(
				"UPDATE book SET subtitle = ?, style_guide = ?, protagonist = ? WHERE id = ?",
				[analysis.subtitle, analysis.styleGuide, analysis.protagonist, bookId],
			);
			const insertPage = db.prepare(
				"INSERT INTO page (id, book_id, page_number, body_text, image_prompt) VALUES (?, ?, ?, ?, ?)",
			);
			for (const p of analysis.pages) {
				insertPage.run(
					crypto.randomUUID(),
					bookId,
					p.pageNumber,
					p.bodyText,
					p.imagePrompt,
				);
			}
		});
		tx();
	}

	db.run("UPDATE book SET status = 'illustrating' WHERE id = ?", [bookId]);

	// 2. Anchor image — generate if missing.
	let anchorPath = book.anchor_path;
	if (!anchorPath) {
		const anchorRes = await runImage(modelDef.anchorModel, {
			prompt: anchorPrompt(styleGuide, protagonist),
			...modelDef.anchorParams,
		});
		anchorPath = join(bookDir, "anchor.png");
		await downloadTo(anchorRes.url, anchorPath);
		db.run("UPDATE book SET anchor_path = ? WHERE id = ?", [anchorPath, bookId]);
	}

	const anchorDataUri = await fileToDataUri(anchorPath);

	// 3. Per-page illustrations with bounded concurrency. Idempotent: pages
	// already 'ready' are skipped (resume case).
	const pages = db
		.query(
			"SELECT id, book_id, page_number, body_text, image_prompt, image_path, status, error_message FROM page WHERE book_id = ? ORDER BY page_number",
		)
		.all(bookId) as PageRow[];

	let failures = 0;
	await mapPool(pages, PAGE_CONCURRENCY, async (page) => {
		if (page.status === "ready" && page.image_path) return;
		try {
			const extra: Record<string, unknown> = { ...modelDef.pageParams };
			if (modelDef.referenceParam === "image_urls") {
				extra.image_urls = [anchorDataUri];
			} else {
				extra.image_url = anchorDataUri;
			}
			const res = await runImage(modelDef.id, {
				prompt: page.image_prompt,
				...extra,
			});
			const path = join(bookDir, `page-${page.page_number}.png`);
			await downloadTo(res.url, path);
			db.run(
				"UPDATE page SET image_path = ?, status = 'ready', error_message = NULL WHERE id = ?",
				[path, page.id],
			);
		} catch (err) {
			failures++;
			const message = err instanceof Error ? err.message : String(err);
			console.error(`[book ${bookId}] page ${page.page_number} failed:`, message);
			db.run(
				"UPDATE page SET status = 'failed', error_message = ? WHERE id = ?",
				[message, page.id],
			);
		}
	});

	if (failures === pages.length) {
		db.run(
			"UPDATE book SET status = 'failed', error_message = 'all page images failed to generate' WHERE id = ?",
			[bookId],
		);
	} else {
		db.run(
			"UPDATE book SET status = 'ready', error_message = NULL WHERE id = ?",
			[bookId],
		);
	}
}

async function downloadTo(url: string, path: string): Promise<void> {
	const res = await fetch(url);
	if (!res.ok) throw new Error(`download ${url}: ${res.status}`);
	await Bun.write(path, await res.arrayBuffer());
}

async function fileToDataUri(path: string): Promise<string> {
	const file = Bun.file(path);
	const buf = await file.arrayBuffer();
	const b64 = Buffer.from(buf).toString("base64");
	const mime = file.type || "image/png";
	return `data:${mime};base64,${b64}`;
}

async function mapPool<T>(
	items: T[],
	concurrency: number,
	fn: (item: T) => Promise<void>,
): Promise<void> {
	let next = 0;
	const workers = Array.from(
		{ length: Math.min(concurrency, items.length) },
		async () => {
			while (true) {
				const i = next++;
				if (i >= items.length) return;
				await fn(items[i] as T);
			}
		},
	);
	await Promise.all(workers);
}
