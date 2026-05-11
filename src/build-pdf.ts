// Client-side PDF rendering. pdf-lib + fonts (~500 KB gzipped) is dynamically
// imported from the Download button so it only loads when needed.

import garamondItalicUrl from "@fontsource/eb-garamond/files/eb-garamond-latin-400-italic.woff" with { type: "file" };
import garamondRegularUrl from "@fontsource/eb-garamond/files/eb-garamond-latin-400-normal.woff" with { type: "file" };
import garamondSemiBoldUrl from "@fontsource/eb-garamond/files/eb-garamond-latin-600-normal.woff" with { type: "file" };
import fontkit from "@pdf-lib/fontkit";
import {
	PDFDocument as PDFDoc,
	type PDFDocument,
	type PDFFont,
	rgb,
} from "pdf-lib";
import type { BookDetail, PageRecord, BookRecord } from "../shared/types";

const PAGE_SIZE = 612;
const MARGIN_X = 96;
const MARGIN_Y = 96;
const TEXT_WIDTH = PAGE_SIZE - MARGIN_X * 2;

const BODY_SIZE = 18;
const BODY_LINE_HEIGHT = 30;
const PARAGRAPH_GAP = 14;
const IMAGE_BLEED = 1.04;

const TEXT_COLOR = rgb(0.16, 0.14, 0.12);
const MUTED_COLOR = rgb(0.45, 0.4, 0.36);
const COVER_BG = rgb(0.98, 0.96, 0.91);
const PLACEHOLDER_BG = rgb(0.96, 0.95, 0.93);

type Fonts = { regular: PDFFont; italic: PDFFont; semibold: PDFFont };

export async function buildBookPdf(input: BookDetail): Promise<Uint8Array> {
	const pdf = await PDFDoc.create();
	pdf.registerFontkit(fontkit);
	const [regular, italic, semibold] = await Promise.all([
		fetchFontBytes(garamondRegularUrl),
		fetchFontBytes(garamondItalicUrl),
		fetchFontBytes(garamondSemiBoldUrl),
	]);
	const fonts: Fonts = {
		regular: await pdf.embedFont(regular, { subset: true }),
		italic: await pdf.embedFont(italic, { subset: true }),
		semibold: await pdf.embedFont(semibold, { subset: true }),
	};

	drawCover(pdf, input.project, fonts);

	let pdfPageNumber = 1;
	for (const page of input.pages) {
		drawTextPage(pdf, page.bodyText, fonts, pdfPageNumber);
		pdfPageNumber += 1;
		const img = await fetchPageImage(input.project.id, page);
		if (img) {
			const embedded =
				img.kind === "jpeg"
					? await pdf.embedJpg(img.bytes)
					: await pdf.embedPng(img.bytes);
			drawImagePage(pdf, embedded);
		} else {
			drawPlaceholderImagePage(pdf, page.pageNumber, fonts);
		}
		pdfPageNumber += 1;
	}

	return pdf.save();
}

async function fetchFontBytes(url: string): Promise<Uint8Array> {
	const res = await fetch(url);
	if (!res.ok) throw new Error(`font fetch ${url}: ${res.status}`);
	return new Uint8Array(await res.arrayBuffer());
}

async function fetchPageImage(
	bookId: string,
	page: PageRecord,
): Promise<{ bytes: Uint8Array; kind: "png" | "jpeg" } | null> {
	if (!page.hasImage || page.status !== "ready") return null;
	const res = await fetch(`/api/books/${bookId}/pages/${page.pageNumber}/image`);
	if (!res.ok) return null;
	const bytes = new Uint8Array(await res.arrayBuffer());
	const ct = res.headers.get("content-type") ?? "";
	return { bytes, kind: ct.includes("jpeg") ? "jpeg" : "png" };
}

function drawCover(pdf: PDFDocument, project: BookRecord, fonts: Fonts) {
	const page = pdf.addPage([PAGE_SIZE, PAGE_SIZE]);
	page.drawRectangle({
		x: 0,
		y: 0,
		width: PAGE_SIZE,
		height: PAGE_SIZE,
		color: COVER_BG,
	});
	const titleSize = 32;
	const titleLineH = 40;
	const wrapped = wrapText(
		project.title,
		fonts.semibold,
		titleSize,
		TEXT_WIDTH,
	);
	const totalH = wrapped.length * titleLineH;
	let y = PAGE_SIZE / 2 + totalH / 2;
	for (const line of wrapped) {
		const w = fonts.semibold.widthOfTextAtSize(line, titleSize);
		page.drawText(line, {
			x: (PAGE_SIZE - w) / 2,
			y,
			size: titleSize,
			font: fonts.semibold,
			color: TEXT_COLOR,
		});
		y -= titleLineH;
	}
	if (project.subtitle) {
		const subSize = 14;
		const subWrap = wrapText(project.subtitle, fonts.italic, subSize, TEXT_WIDTH);
		let sy = y - 8;
		for (const line of subWrap) {
			const w = fonts.italic.widthOfTextAtSize(line, subSize);
			page.drawText(line, {
				x: (PAGE_SIZE - w) / 2,
				y: sy,
				size: subSize,
				font: fonts.italic,
				color: MUTED_COLOR,
			});
			sy -= subSize + 6;
		}
	}
}

function drawTextPage(
	pdf: PDFDocument,
	body: string,
	fonts: Fonts,
	pageNumber: number,
) {
	const page = pdf.addPage([PAGE_SIZE, PAGE_SIZE]);
	const paragraphs = body.split(/\n\n+/);
	const lines: { text: string; gap: number }[] = [];
	for (let i = 0; i < paragraphs.length; i += 1) {
		const para = paragraphs[i] ?? "";
		const wrapped = wrapText(para, fonts.regular, BODY_SIZE, TEXT_WIDTH);
		for (let j = 0; j < wrapped.length; j += 1) {
			lines.push({
				text: wrapped[j] ?? "",
				gap: j === wrapped.length - 1 ? PARAGRAPH_GAP : 0,
			});
		}
	}
	const blockH =
		lines.length * BODY_LINE_HEIGHT +
		lines.reduce((acc, l) => acc + l.gap, 0) -
		PARAGRAPH_GAP;
	let y = (PAGE_SIZE + blockH) / 2;
	for (const line of lines) {
		page.drawText(line.text, {
			x: MARGIN_X,
			y,
			size: BODY_SIZE,
			font: fonts.regular,
			color: TEXT_COLOR,
		});
		y -= BODY_LINE_HEIGHT + line.gap;
	}
	drawPageNumber(page, pageNumber, fonts);
}

function drawImagePage(
	pdf: PDFDocument,
	image: Awaited<ReturnType<PDFDocument["embedPng"]>>,
) {
	const page = pdf.addPage([PAGE_SIZE, PAGE_SIZE]);
	const { width, height } = image;
	const ratio = Math.max(PAGE_SIZE / width, PAGE_SIZE / height) * IMAGE_BLEED;
	const w = width * ratio;
	const h = height * ratio;
	page.drawImage(image, {
		x: (PAGE_SIZE - w) / 2,
		y: (PAGE_SIZE - h) / 2,
		width: w,
		height: h,
	});
}

function drawPlaceholderImagePage(
	pdf: PDFDocument,
	originalPageNumber: number,
	fonts: Fonts,
) {
	const page = pdf.addPage([PAGE_SIZE, PAGE_SIZE]);
	page.drawRectangle({
		x: 0,
		y: 0,
		width: PAGE_SIZE,
		height: PAGE_SIZE,
		color: PLACEHOLDER_BG,
	});
	const text = `(illustration unavailable — page ${originalPageNumber})`;
	const w = fonts.italic.widthOfTextAtSize(text, 12);
	page.drawText(text, {
		x: (PAGE_SIZE - w) / 2,
		y: PAGE_SIZE / 2,
		size: 12,
		font: fonts.italic,
		color: MUTED_COLOR,
	});
}

function drawPageNumber(
	page: ReturnType<PDFDocument["addPage"]>,
	n: number,
	fonts: Fonts,
) {
	const label = String(n);
	const size = 11;
	const w = fonts.regular.widthOfTextAtSize(label, size);
	page.drawText(label, {
		x: (PAGE_SIZE - w) / 2,
		y: MARGIN_Y / 2,
		size,
		font: fonts.regular,
		color: MUTED_COLOR,
	});
}

function wrapText(
	text: string,
	font: PDFFont,
	size: number,
	maxWidth: number,
): string[] {
	const out: string[] = [];
	for (const rawLine of text.split(/\n/)) {
		const words = rawLine.split(/\s+/).filter(Boolean);
		let line = "";
		for (const word of words) {
			const candidate = line ? `${line} ${word}` : word;
			const w = font.widthOfTextAtSize(candidate, size);
			if (w <= maxWidth) {
				line = candidate;
			} else {
				if (line) out.push(line);
				line = word;
			}
		}
		if (line) out.push(line);
	}
	return out;
}

export function downloadBlob(bytes: Uint8Array, filename: string) {
	const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = filename;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function slugify(title: string): string {
	return (
		title
			.replace(/[^a-z0-9]+/gi, "-")
			.replace(/^-|-$/g, "")
			.toLowerCase() || "book"
	);
}
