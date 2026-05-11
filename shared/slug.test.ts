import { describe, expect, test } from "bun:test";
import { slugify } from "./slug";

describe("slugify", () => {
	test.each([
		["Hello World", "hello-world"],
		["  Spaces   Everywhere  ", "spaces-everywhere"],
		["MiXeD-Case_Stuff", "mixed-case-stuff"],
		["The Boy Who Sailed!", "the-boy-who-sailed"],
		["---only-punct---", "only-punct"],
		["!!!", "book"],
		["", "book"],
		["Café résumé", "caf-r-sum"],
	])("slugify(%j) → %j", (input, expected) => {
		expect(slugify(input)).toBe(expected);
	});
});
