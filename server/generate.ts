import { existsSync, mkdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { findImageModel } from "../shared/image-models";
import { ASSETS_DIR, db, type PageRow } from "./db";
import { runImage } from "./fal";
import { makeLogger, short } from "./log";
import { analyzeStory } from "./openrouter";
import { analyzeStoryMessages, anchorPrompt } from "./prompts";

const PAGE_CONCURRENCY = 4;
const PAGE_MAX_ATTEMPTS = 4;
const PAGE_RETRY_BACKOFF_MS = [1_000, 4_000, 10_000];

// Errors that are clearly not retryable — no point burning attempts.
function isPermanentError(message: string): boolean {
	const m = message.toLowerCase();
	return (
		m.includes("exhausted balance") ||
		m.includes("invalid api key") ||
		m.includes("unauthorized") ||
		m.includes("not found")
	);
}

function sleep(ms: number): Promise<void> {
	return new Promise((r) => setTimeout(r, ms));
}

// Per-book worker state: at most one runInner per book, but additional
// requests (e.g. user clicks Redo on two pages) set `rerunPending` so a fresh
// pass kicks off as soon as the current one finishes. This way any number of
// concurrent redos collapse into one extra run that picks up every reset page.
const running = new Set<string>();
const rerunPending = new Set<string>();

export function isRunning(bookId: string): boolean {
	return running.has(bookId);
}

export async function runBookGeneration(bookId: string): Promise<void> {
	if (running.has(bookId)) {
		rerunPending.add(bookId);
		makeLogger(`book ${short(bookId)}`).info(
			"already running — queued a follow-up pass",
		);
		return;
	}
	running.add(bookId);
	const logger = makeLogger(`book ${short(bookId)}`);
	try {
		do {
			rerunPending.delete(bookId);
			const t0 = Date.now();
			try {
				await runInner(bookId, logger);
				logger.ok("done", { elapsedMs: Date.now() - t0 });
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				logger.error("failed", { error: message, elapsedMs: Date.now() - t0 });
				db.run(
					"UPDATE book SET status = 'failed', error_message = ? WHERE id = ?",
					[message, bookId],
				);
			}
			if (rerunPending.has(bookId)) {
				logger.info("follow-up pass starting (queued during last run)");
			}
		} while (rerunPending.has(bookId));
	} finally {
		running.delete(bookId);
		rerunPending.delete(bookId);
	}
}

// Re-kick any books that were mid-flight when the process died. Called once at
// boot. Books in `analyzing` or `illustrating` had no in-memory worker after a
// restart, so without this they'd stay stuck.
export function resumeInFlight(): void {
	const rows = db
		.query(
			"SELECT id, title, status FROM book WHERE status IN ('analyzing', 'illustrating')",
		)
		.all() as { id: string; title: string; status: string }[];
	if (rows.length === 0) return;
	const logger = makeLogger("resume");
	logger.info("found in-flight books from previous run", { count: rows.length });
	for (const r of rows) {
		logger.info(`resuming "${r.title}"`, { id: short(r.id), status: r.status });
		void runBookGeneration(r.id);
	}
}

async function runInner(bookId: string, logger: ReturnType<typeof makeLogger>) {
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

	logger.info(`starting "${book.title}"`, {
		pages: book.page_count,
		model: book.image_model,
	});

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
		const wantsWriting = book.story_text.trim().length === 0;
		logger.info(wantsWriting ? "writing story from title" : "analyzing story", {
			storyChars: book.story_text.length,
		});
		const tStart = Date.now();
		const analysis = await analyzeStory(
			analyzeStoryMessages({
				title: book.title,
				storyText: book.story_text,
				pageCount: book.page_count,
			}),
		);
		logger.ok("analysis complete", {
			elapsedMs: Date.now() - tStart,
			pages: analysis.pages.length,
			protagonist: analysis.protagonist.slice(0, 60),
		});

		if (analysis.pages.length !== book.page_count) {
			throw new Error(
				`analysis returned ${analysis.pages.length} pages but ${book.page_count} were requested`,
			);
		}
		const seen = new Set<number>();
		for (const p of analysis.pages) {
			if (seen.has(p.pageNumber)) {
				throw new Error(`analysis returned duplicate page number ${p.pageNumber}`);
			}
			seen.add(p.pageNumber);
		}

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
	} else {
		logger.info("analysis already done, skipping", { pages: existingPages.n });
	}

	db.run("UPDATE book SET status = 'illustrating' WHERE id = ?", [bookId]);

	// 2. Anchor image — generate if missing or file on disk vanished.
	let anchorPath = book.anchor_path;
	if (!anchorPath || !existsSync(anchorPath)) {
		if (anchorPath && !existsSync(anchorPath)) {
			logger.warn("anchor file missing on disk, regenerating", { path: anchorPath });
		}
		const tStart = Date.now();
		logger.info("generating anchor image", { model: modelDef.anchorModel });
		const anchorRes = await runImage(modelDef.anchorModel, {
			prompt: anchorPrompt(styleGuide, protagonist),
			...modelDef.anchorParams,
		});
		anchorPath = join(bookDir, "anchor.png");
		await downloadTo(anchorRes.url, anchorPath);
		db.run("UPDATE book SET anchor_path = ? WHERE id = ?", [anchorPath, bookId]);
		logger.ok("anchor ready", { elapsedMs: Date.now() - tStart });
	} else {
		logger.info("anchor already exists, reusing");
	}

	const anchorDataUri = await fileToDataUri(anchorPath);

	// 3. Per-page illustrations with bounded concurrency. Idempotent: pages
	// already 'ready' with the file on disk are skipped (resume case).
	const pages = db
		.query(
			"SELECT id, book_id, page_number, body_text, image_prompt, image_path, status, error_message FROM page WHERE book_id = ? ORDER BY page_number",
		)
		.all(bookId) as PageRow[];

	const todo = pages.filter(
		(p) => !(p.status === "ready" && p.image_path && existsSync(p.image_path)),
	);
	logger.info("illustrating pages", {
		total: pages.length,
		todo: todo.length,
		concurrency: PAGE_CONCURRENCY,
	});

	let failures = 0;
	let completed = 0;
	const tPages = Date.now();
	await mapPool(pages, PAGE_CONCURRENCY, async (page) => {
		if (page.status === "ready" && page.image_path && existsSync(page.image_path)) {
			return;
		}
		const tStart = Date.now();
		const extra: Record<string, unknown> = { ...modelDef.pageParams };
		if (modelDef.referenceParam === "image_urls") {
			extra.image_urls = [anchorDataUri];
		} else {
			extra.image_url = anchorDataUri;
		}

		let lastError: string | null = null;
		for (let attempt = 1; attempt <= PAGE_MAX_ATTEMPTS; attempt++) {
			try {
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
				completed++;
				logger.ok(`page ${page.page_number} ready`, {
					elapsedMs: Date.now() - tStart,
					progress: `${completed}/${todo.length}`,
					attempts: attempt,
				});
				return;
			} catch (err) {
				lastError = err instanceof Error ? err.message : String(err);
				if (isPermanentError(lastError) || attempt === PAGE_MAX_ATTEMPTS) break;
				const backoff = PAGE_RETRY_BACKOFF_MS[attempt - 1] ?? 10_000;
				logger.warn(`page ${page.page_number} attempt ${attempt} failed, retrying`, {
					error: lastError,
					backoffMs: backoff,
				});
				await sleep(backoff);
			}
		}

		failures++;
		logger.error(`page ${page.page_number} failed`, {
			elapsedMs: Date.now() - tStart,
			error: lastError ?? "unknown",
		});
		db.run(
			"UPDATE page SET status = 'failed', error_message = ? WHERE id = ?",
			[lastError, page.id],
		);
	});

	logger.info("page batch finished", {
		elapsedMs: Date.now() - tPages,
		completed,
		failures,
	});

	if (failures > 0) {
		const msg =
			failures === pages.length
				? "all page images failed to generate"
				: `${failures} of ${pages.length} pages failed — retry to regenerate them`;
		db.run("UPDATE book SET status = 'failed', error_message = ? WHERE id = ?", [
			msg,
			bookId,
		]);
	} else {
		db.run(
			"UPDATE book SET status = 'ready', error_message = NULL WHERE id = ?",
			[bookId],
		);
	}
}

// Resets one page so the next runBookGeneration regenerates only it. Callers
// must guard against the book already being in flight.
export function resetPage(bookId: string, pageNumber: number): boolean {
	const row = db
		.query(
			"SELECT id, image_path FROM page WHERE book_id = ? AND page_number = ?",
		)
		.get(bookId, pageNumber) as
		| { id: string; image_path: string | null }
		| undefined;
	if (!row) return false;
	if (row.image_path && existsSync(row.image_path)) {
		try {
			unlinkSync(row.image_path);
		} catch {
			/* best effort */
		}
	}
	db.run(
		"UPDATE page SET image_path = NULL, status = 'pending', error_message = NULL WHERE id = ?",
		[row.id],
	);
	return true;
}

async function downloadTo(url: string, path: string): Promise<void> {
	const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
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
