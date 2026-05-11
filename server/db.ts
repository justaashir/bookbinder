import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

export const DATA_DIR = join(process.cwd(), "data");
export const ASSETS_DIR = join(DATA_DIR, "assets");
mkdirSync(ASSETS_DIR, { recursive: true });

const db = new Database(join(DATA_DIR, "bookbinder.db"));
db.exec("PRAGMA journal_mode = WAL");
db.exec("PRAGMA foreign_keys = ON");

db.exec(`
	CREATE TABLE IF NOT EXISTS book (
		id TEXT PRIMARY KEY,
		title TEXT NOT NULL,
		subtitle TEXT,
		story_text TEXT NOT NULL,
		page_count INTEGER NOT NULL,
		image_model TEXT NOT NULL,
		style_guide TEXT,
		protagonist TEXT,
		status TEXT NOT NULL DEFAULT 'analyzing',
		error_message TEXT,
		anchor_path TEXT,
		created_at INTEGER NOT NULL
	);

	CREATE TABLE IF NOT EXISTS page (
		id TEXT PRIMARY KEY,
		book_id TEXT NOT NULL REFERENCES book(id) ON DELETE CASCADE,
		page_number INTEGER NOT NULL,
		body_text TEXT NOT NULL,
		image_prompt TEXT NOT NULL,
		image_path TEXT,
		status TEXT NOT NULL DEFAULT 'pending',
		error_message TEXT
	);
	CREATE INDEX IF NOT EXISTS page_book_idx ON page(book_id, page_number);
`);

export { db };

export type BookRow = {
	id: string;
	title: string;
	subtitle: string | null;
	story_text: string;
	page_count: number;
	image_model: string;
	style_guide: string | null;
	protagonist: string | null;
	status: string;
	error_message: string | null;
	anchor_path: string | null;
	created_at: number;
};

export type PageRow = {
	id: string;
	book_id: string;
	page_number: number;
	body_text: string;
	image_prompt: string;
	image_path: string | null;
	status: string;
	error_message: string | null;
};
