export function slugify(title: string): string {
	return (
		title
			.replace(/[^a-z0-9]+/gi, "-")
			.replace(/^-|-$/g, "")
			.toLowerCase() || "book"
	);
}
