import { useCallback, useEffect, useState } from "react";
import {
	DEFAULT_IMAGE_MODEL_ID,
	findImageModel,
	IMAGE_MODELS,
} from "../shared/image-models";
import type { BookDetail, BookRecord, PageRecord } from "../shared/types";

const ACTIVE: BookRecord["status"][] = ["analyzing", "illustrating"];

export function Books() {
	const [books, setBooks] = useState<BookRecord[] | null>(null);
	const [error, setError] = useState<string | null>(null);

	const refresh = useCallback(async () => {
		try {
			const res = await fetch("/api/books");
			const data = (await res.json()) as { books: BookRecord[] };
			setBooks(data.books);
		} catch (err) {
			setError(err instanceof Error ? err.message : "Failed to load");
		}
	}, []);

	useEffect(() => {
		refresh();
	}, [refresh]);

	useEffect(() => {
		if (!books?.some((b) => ACTIVE.includes(b.status))) return;
		const id = setInterval(refresh, 2500);
		return () => clearInterval(id);
	}, [books, refresh]);

	return (
		<>
			{error ? <p className="error">{error}</p> : null}
			<NewBookForm onCreated={refresh} onError={setError} />
			{books && books.length > 0 ? (
				<>
					<h2>Your books</h2>
					<ul className="books">
						{books.map((b) => (
							<BookRow book={b} key={b.id} onRetry={refresh} />
						))}
					</ul>
				</>
			) : null}
		</>
	);
}

function NewBookForm(props: {
	onCreated: () => void;
	onError: (msg: string | null) => void;
}) {
	const [title, setTitle] = useState("");
	const [storyText, setStoryText] = useState("");
	const [pageCount, setPageCount] = useState(10);
	const [imageModel, setImageModel] = useState(DEFAULT_IMAGE_MODEL_ID);
	const [submitting, setSubmitting] = useState(false);

	const model = findImageModel(imageModel);
	const estCostUsd = model
		? ((pageCount + 1) * model.costMicroUsdPerImage) / 1_000_000
		: 0;

	return (
		<form
			onSubmit={async (e) => {
				e.preventDefault();
				props.onError(null);
				setSubmitting(true);
				try {
					const res = await fetch("/api/books", {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({
							title: title.trim(),
							storyText: storyText.trim(),
							pageCount,
							imageModel,
						}),
					});
					if (!res.ok) throw new Error(await res.text());
					setTitle("");
					setStoryText("");
					props.onCreated();
				} catch (err) {
					props.onError(err instanceof Error ? err.message : "Failed");
				} finally {
					setSubmitting(false);
				}
			}}
		>
			<div className="field">
				<label htmlFor="title">Title</label>
				<input
					id="title"
					type="text"
					value={title}
					onChange={(e) => setTitle(e.target.value)}
					placeholder="The Boy Who Sailed the Spice Wind"
				/>
			</div>

			<div className="field">
				<label htmlFor="story">
					Story <span style={{ fontWeight: 400 }}>— optional</span>
				</label>
				<textarea
					id="story"
					value={storyText}
					onChange={(e) => setStoryText(e.target.value)}
					placeholder={
						"Once, on a small island lashed by salt wind, a boy named Enrique watched the great ships pass…\n\n## Page 2\nHe begged the captain for a place at the rope…"
					}
				/>
				<p className="hint">
					Leave blank and we'll write it from the title. Use{" "}
					<code>## Page 1</code> headings to control splits.
				</p>
			</div>

			<div className="row">
				<div>
					<label htmlFor="pages">Pages</label>
					<input
						id="pages"
						type="number"
						min={3}
						max={40}
						value={pageCount}
						onChange={(e) => setPageCount(Number(e.target.value))}
					/>
				</div>
				<div style={{ flex: 2 }}>
					<label htmlFor="model">Illustration model</label>
					<select
						id="model"
						value={imageModel}
						onChange={(e) => setImageModel(e.target.value)}
					>
						{IMAGE_MODELS.map((m) => (
							<option key={m.id} value={m.id}>
								{m.label} (${(m.costMicroUsdPerImage / 1_000_000).toFixed(2)}
								/img)
							</option>
						))}
					</select>
				</div>
			</div>

			{model ? (
				<p className="hint" style={{ marginTop: 8 }}>
					{model.description} · ~${estCostUsd.toFixed(2)} for {pageCount} pages
					+ 1 anchor
				</p>
			) : null}

			<button
				className="primary"
				type="submit"
				disabled={submitting || title.trim().length < 1}
				style={{ marginTop: 16 }}
			>
				{submitting
					? "Starting…"
					: storyText.trim().length === 0
						? "Write & bind it"
						: "Bind it"}
			</button>
		</form>
	);
}

function BookRow({ book, onRetry }: { book: BookRecord; onRetry: () => void }) {
	const active = ACTIVE.includes(book.status);
	const [downloading, setDownloading] = useState(false);
	const [retrying, setRetrying] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const [dlError, setDlError] = useState<string | null>(null);
	const [expanded, setExpanded] = useState(false);
	const [detail, setDetail] = useState<BookDetail | null>(null);

	const loadDetail = useCallback(async () => {
		const res = await fetch(`/api/books/${book.id}`);
		if (res.ok) setDetail((await res.json()) as BookDetail);
	}, [book.id]);

	useEffect(() => {
		if (!expanded) return;
		loadDetail();
	}, [expanded, loadDetail]);

	// While the book is actively generating and panel is open, keep refreshing
	// pages so users see progress on the redo they just triggered.
	useEffect(() => {
		if (!expanded || !active) return;
		const id = setInterval(loadDetail, 2500);
		return () => clearInterval(id);
	}, [expanded, active, loadDetail]);

	async function handleDownload() {
		setDlError(null);
		setDownloading(true);
		try {
			const [detailRes, mod] = await Promise.all([
				fetch(`/api/books/${book.id}`),
				import("./build-pdf"),
			]);
			const detail = await detailRes.json();
			const bytes = await mod.buildBookPdf(detail);
			mod.downloadBlob(bytes, `${mod.slugify(book.title)}.pdf`);
		} catch (err) {
			setDlError(err instanceof Error ? err.message : "Download failed");
		} finally {
			setDownloading(false);
		}
	}

	async function handleRetry() {
		setRetrying(true);
		try {
			await fetch(`/api/books/${book.id}/retry`, { method: "POST" });
			onRetry();
		} finally {
			setRetrying(false);
		}
	}

	async function handleDelete() {
		if (!confirm(`Delete "${book.title}"? This removes the book and all its images.`)) {
			return;
		}
		setDeleting(true);
		try {
			const res = await fetch(`/api/books/${book.id}/delete`, { method: "POST" });
			if (!res.ok) {
				const body = (await res.json().catch(() => ({}))) as { error?: string };
				setDlError(body.error ?? `delete failed (${res.status})`);
				return;
			}
			onRetry();
		} finally {
			setDeleting(false);
		}
	}

	return (
		<li>
			<div className="book-head">
				<button
					type="button"
					className="ghost"
					onClick={() => setExpanded((v) => !v)}
					style={{ width: 28, padding: 0 }}
					aria-label={expanded ? "Collapse" : "Expand"}
				>
					{expanded ? "▾" : "▸"}
				</button>
				<div style={{ flex: 1, minWidth: 0 }}>
					<p className="title">{book.title}</p>
					<p className="meta">
						{book.pageCount} pages · {statusLine(book)}
					</p>
					{dlError ? <p className="meta" style={{ color: "var(--danger)" }}>{dlError}</p> : null}
				</div>
				<div style={{ display: "flex", gap: 8 }}>
					{book.status === "ready" ? (
						<button
							className="primary"
							type="button"
							onClick={handleDownload}
							disabled={downloading}
						>
							{downloading ? "Building PDF…" : "Download PDF"}
						</button>
					) : book.status === "failed" ? (
						<button
							className="ghost"
							type="button"
							onClick={handleRetry}
							disabled={retrying}
						>
							{retrying ? "Retrying…" : "Retry"}
						</button>
					) : null}
					{!active ? (
						<button
							className="ghost"
							type="button"
							onClick={handleDelete}
							disabled={deleting}
							title="Delete book"
						>
							{deleting ? "Deleting…" : "Delete"}
						</button>
					) : null}
				</div>
			</div>
			{active ? (
				<div className="bar">
					{book.status === "analyzing" ? (
						<div className="indeterminate" />
					) : (
						<div
							style={{
								width: `${book.pageCount > 0 ? Math.round((book.pagesReady / book.pageCount) * 100) : 0}%`,
							}}
						/>
					)}
				</div>
			) : null}
			{expanded ? (
				<PageGrid
					bookId={book.id}
					bookStatus={book.status}
					pages={detail?.pages ?? null}
					onRefresh={() => {
						loadDetail();
						onRetry();
					}}
				/>
			) : null}
		</li>
	);
}

function PageGrid({
	bookId,
	bookStatus,
	pages,
	onRefresh,
}: {
	bookId: string;
	bookStatus: BookRecord["status"];
	pages: PageRecord[] | null;
	onRefresh: () => void;
}) {
	if (!pages) return <p className="meta">Loading pages…</p>;
	if (pages.length === 0) return <p className="meta">No pages yet.</p>;
	const canRedo = bookStatus !== "analyzing";
	return (
		<div className="page-grid">
			{pages.map((p) => (
				<PageThumb
					key={p.id}
					bookId={bookId}
					page={p}
					canRedo={canRedo}
					onRefresh={onRefresh}
				/>
			))}
		</div>
	);
}

function PageThumb({
	bookId,
	page,
	canRedo,
	onRefresh,
}: {
	bookId: string;
	page: PageRecord;
	canRedo: boolean;
	onRefresh: () => void;
}) {
	const [redoing, setRedoing] = useState(false);
	const [error, setError] = useState<string | null>(null);
	// Bump on every refresh so the <img> reloads after regeneration.
	const [bump, setBump] = useState(0);

	async function handleRedo() {
		setError(null);
		setRedoing(true);
		try {
			const res = await fetch(
				`/api/books/${bookId}/pages/${page.pageNumber}/regenerate`,
				{ method: "POST" },
			);
			if (!res.ok) {
				const body = (await res.json().catch(() => ({}))) as { error?: string };
				setError(body.error ?? `failed (${res.status})`);
				return;
			}
			setBump((n) => n + 1);
			onRefresh();
		} finally {
			setRedoing(false);
		}
	}

	return (
		<div className="page-thumb">
			<div className="thumb-img">
				{page.hasImage ? (
					<img
						src={`/api/books/${bookId}/pages/${page.pageNumber}/image?v=${bump}`}
						alt={`Page ${page.pageNumber}`}
					/>
				) : (
					<div className="thumb-empty">
						{page.status === "failed" ? "failed" : "pending"}
					</div>
				)}
			</div>
			<div className="thumb-meta">
				<span className="num">#{page.pageNumber}</span>
				<button
					className="ghost"
					type="button"
					onClick={handleRedo}
					disabled={!canRedo || redoing}
					title="Regenerate this page"
				>
					{redoing ? "Redoing…" : "Redo"}
				</button>
			</div>
			{error ? <p className="meta" style={{ color: "var(--danger)" }}>{error}</p> : null}
		</div>
	);
}

function statusLine(b: BookRecord): string {
	if (b.status === "ready") return "ready";
	if (b.status === "analyzing") {
		return b.storyText.trim().length === 0 ? "writing story" : "analyzing story";
	}
	if (b.status === "illustrating") {
		return `illustrating ${b.pagesReady}/${b.pageCount}`;
	}
	return b.errorMessage ? `failed — ${b.errorMessage}` : "failed";
}
