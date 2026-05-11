import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import index from "../index.html";
import { DEFAULT_IMAGE_MODEL_ID, findImageModel } from "../shared/image-models";
import type { BookDetail, BookRecord, PageRecord } from "../shared/types";
import { ASSETS_DIR, db } from "./db";
import { isRunning, resetPage, resumeInFlight, runBookGeneration } from "./generate";
import { banner, makeLogger, short } from "./log";
import { PROMPT_KEYS, PROMPT_META, type PromptKey } from "./prompt-defaults";
import { listPrompts, resetPrompt, setPrompt } from "./prompts";

const httpLog = makeLogger("http");

const PORT = Number(Bun.env.PORT ?? 3001);

const server = Bun.serve({
	port: PORT,
	development: Bun.env.NODE_ENV !== "production",
	routes: {
		"/": index,

		"/api/books": {
			GET: () => json({ books: listBooks() }),
			POST: async (req) => {
				const body = (await req.json()) as Partial<{
					title: string;
					storyText: string;
					pageCount: number;
					imageModel: string;
				}>;
				const title = (body.title ?? "").trim();
				if (!title) return json({ error: "title required" }, 400);
				const pageCount = clamp(Number(body.pageCount ?? 10), 3, 40);
				const imageModel = body.imageModel ?? DEFAULT_IMAGE_MODEL_ID;
				if (!findImageModel(imageModel)) {
					return json({ error: `unknown imageModel: ${imageModel}` }, 400);
				}
				const id = crypto.randomUUID();
				db.run(
					"INSERT INTO book (id, title, story_text, page_count, image_model, status, created_at) VALUES (?, ?, ?, ?, ?, 'analyzing', ?)",
					[id, title, body.storyText ?? "", pageCount, imageModel, Date.now()],
				);
				httpLog.info("book created", {
					id: short(id),
					title,
					pages: pageCount,
					model: imageModel,
				});
				void runBookGeneration(id);
				return json({ id });
			},
		},

		"/api/books/:id/delete": {
			POST: (req) => {
				const id = req.params.id;
				const exists = db.query("SELECT id FROM book WHERE id = ?").get(id);
				if (!exists) return json({ error: "not found" }, 404);
				if (isRunning(id)) {
					return json(
						{ error: "book is currently generating — wait for it to finish or fail" },
						409,
					);
				}
				db.run("DELETE FROM book WHERE id = ?", [id]);
				const dir = join(ASSETS_DIR, id);
				if (existsSync(dir)) {
					rmSync(dir, { recursive: true, force: true });
				}
				httpLog.info("book deleted", { id: short(id) });
				return json({ ok: true });
			},
		},

		"/api/books/:id": (req) => {
			const detail = getBook(req.params.id);
			if (!detail) return json({ error: "not found" }, 404);
			return json(detail);
		},

		"/api/books/:id/retry": {
			POST: (req) => {
				const id = req.params.id;
				const exists = db.query("SELECT id, status FROM book WHERE id = ?").get(id) as
					| { id: string; status: string }
					| undefined;
				if (!exists) return json({ error: "not found" }, 404);
				if (isRunning(id) || exists.status === "analyzing" || exists.status === "illustrating") {
					return json({ error: "book is already generating" }, 409);
				}
				// If pages already exist, jump straight to 'illustrating' so the UI
				// reflects what's actually happening (anchor + page retries).
				const pageCount = db.query("SELECT COUNT(*) as n FROM page WHERE book_id = ?").get(id) as {
					n: number;
				};
				const nextStatus = pageCount.n > 0 ? "illustrating" : "analyzing";
				db.run("UPDATE book SET status = ?, error_message = NULL WHERE id = ?", [nextStatus, id]);
				db.run(
					"UPDATE page SET status = 'pending', error_message = NULL WHERE book_id = ? AND status = 'failed'",
					[id],
				);
				httpLog.info("book retry", { id: short(id), nextStatus });
				void runBookGeneration(id);
				return json({ ok: true });
			},
		},

		"/api/books/:id/pages/:n/regenerate": {
			POST: (req) => {
				const id = req.params.id;
				const n = Number(req.params.n);
				const book = db.query("SELECT id, status FROM book WHERE id = ?").get(id) as
					| { id: string; status: string }
					| undefined;
				if (!book) return json({ error: "not found" }, 404);
				// Only block during analyzing — page rows may not exist yet.
				if (book.status === "analyzing") {
					return json({ error: "wait for analysis to finish first" }, 409);
				}
				if (!resetPage(id, n)) return json({ error: "page not found" }, 404);
				db.run("UPDATE book SET status = 'illustrating', error_message = NULL WHERE id = ?", [id]);
				httpLog.info("page regenerate", { id: short(id), page: n });
				// runBookGeneration is safe to call repeatedly: if a run is already
				// in flight, it sets a rerun-pending flag instead of starting another.
				void runBookGeneration(id);
				return json({ ok: true });
			},
		},

		"/api/books/:id/pages/:n/image": (req) =>
			serveAsset(getPageImagePath(req.params.id, req.params.n)),

		"/api/books/:id/anchor": (req) => serveAsset(getAnchorPath(req.params.id)),

		"/api/settings/prompts": () =>
			json({ prompts: listPrompts(), meta: PROMPT_META, keys: PROMPT_KEYS }),

		"/api/settings/prompts/:key": {
			PUT: async (req) => {
				const key = req.params.key as PromptKey;
				if (!PROMPT_KEYS.includes(key)) return json({ error: "unknown prompt key" }, 400);
				const body = (await req.json()) as { content?: string };
				if (typeof body.content !== "string") return json({ error: "content required" }, 400);
				setPrompt(key, body.content);
				return json({ ok: true });
			},
		},

		"/api/settings/prompts/:key/reset": {
			POST: (req) => {
				const key = req.params.key as PromptKey;
				if (!PROMPT_KEYS.includes(key)) return json({ error: "unknown prompt key" }, 400);
				resetPrompt(key);
				return json({ ok: true });
			},
		},
	},
});

banner("bookbinder", [
	`listening on http://localhost:${server.port}`,
	`mode: ${Bun.env.NODE_ENV === "production" ? "production" : "development"}`,
	`data dir: ${ASSETS_DIR}`,
]);

resumeInFlight();

// Helpers ---------------------------------------------------------------------

function json(body: unknown, status = 200): Response {
	return Response.json(body, { status });
}

// Coerces to a finite integer in [min, max]. Non-finite input falls back to min.
function clamp(n: number, min: number, max: number): number {
	if (!Number.isFinite(n)) return min;
	return Math.max(min, Math.min(max, Math.trunc(n)));
}

function getPageImagePath(bookId: string, n: string): string | null {
	const row = db
		.query("SELECT image_path FROM page WHERE book_id = ? AND page_number = ?")
		.get(bookId, Number(n)) as { image_path: string | null } | undefined;
	return row?.image_path ? join(ASSETS_DIR, row.image_path) : null;
}

function getAnchorPath(bookId: string): string | null {
	const row = db.query("SELECT anchor_path FROM book WHERE id = ?").get(bookId) as
		| { anchor_path: string | null }
		| undefined;
	return row?.anchor_path ? join(ASSETS_DIR, row.anchor_path) : null;
}

function serveAsset(path: string | null): Response {
	if (!path || !existsSync(path)) return new Response("not found", { status: 404 });
	return new Response(Bun.file(path), { headers: { "cache-control": "no-store" } });
}

type BookListRow = {
	id: string;
	title: string;
	subtitle: string | null;
	story_text: string;
	page_count: number;
	image_model: string;
	status: string;
	error_message: string | null;
	created_at: number;
	pages_ready: number;
};

function rowToBookRecord(r: BookListRow): BookRecord {
	return {
		id: r.id,
		title: r.title,
		subtitle: r.subtitle,
		storyText: r.story_text,
		pageCount: r.page_count,
		imageModel: r.image_model,
		status: r.status as BookRecord["status"],
		errorMessage: r.error_message,
		createdAt: r.created_at,
		pagesReady: r.pages_ready,
	};
}

function listBooks(): BookRecord[] {
	const rows = db
		.query(
			`SELECT b.id, b.title, b.subtitle, b.story_text, b.page_count,
				b.image_model, b.status, b.error_message, b.created_at,
				(SELECT COUNT(*) FROM page WHERE book_id = b.id AND status = 'ready') AS pages_ready
			 FROM book b ORDER BY b.created_at DESC`,
		)
		.all() as BookListRow[];
	return rows.map(rowToBookRecord);
}

function getBook(id: string): BookDetail | null {
	const book = db
		.query(
			`SELECT id, title, subtitle, story_text, page_count, image_model,
				status, error_message, created_at
			 FROM book WHERE id = ?`,
		)
		.get(id) as Omit<BookListRow, "pages_ready"> | undefined;
	if (!book) return null;

	const pages = db
		.query(
			`SELECT id, book_id, page_number, body_text, image_path, status
			 FROM page WHERE book_id = ? ORDER BY page_number`,
		)
		.all(id) as {
		id: string;
		book_id: string;
		page_number: number;
		body_text: string;
		image_path: string | null;
		status: string;
	}[];

	const pagesReady = pages.filter((p) => p.status === "ready").length;

	return {
		project: rowToBookRecord({ ...book, pages_ready: pagesReady }),
		pages: pages.map(
			(p): PageRecord => ({
				id: p.id,
				bookId: p.book_id,
				pageNumber: p.page_number,
				bodyText: p.body_text,
				status: p.status as PageRecord["status"],
				hasImage: !!p.image_path,
			}),
		),
	};
}
