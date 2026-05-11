export type BookStatus = "analyzing" | "illustrating" | "ready" | "failed";
export type PageStatus = "pending" | "ready" | "failed";

export type BookRecord = {
	id: string;
	title: string;
	subtitle: string | null;
	storyText: string;
	pageCount: number;
	imageModel: string;
	status: BookStatus;
	errorMessage: string | null;
	createdAt: number;
	pagesReady: number;
};

export type PageRecord = {
	id: string;
	bookId: string;
	pageNumber: number;
	bodyText: string;
	imagePrompt: string;
	status: PageStatus;
	hasImage: boolean;
};

export type BookDetail = {
	project: BookRecord;
	pages: PageRecord[];
};
