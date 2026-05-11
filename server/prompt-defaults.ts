// Default prompt templates. Seeded into the DB on first boot; editable from
// the Settings UI thereafter. Placeholders use {{var}} and are substituted
// at request time. Available placeholders per key:
//
//   analyze_user_with_story / analyze_user_no_story:
//     {{title}}  {{pageCount}}  {{storyText}}
//   anchor:
//     {{styleGuide}}  {{protagonist}}
//
// The two analyze_system_* templates take no placeholders.

const STYLE_GUIDE_BLOCK = `Invent a rich Master Style Guide for the book and return it as the
styleGuide field. Model it on the best classic children's-book art
bibles — Richard Scarry's busy worlds, Brian Wildsmith's warm
historical washes, Quentin Blake's loose human line. The styleGuide
must be a single multi-paragraph string with these labeled sections,
in order, separated by blank lines:

  Illustration style: medium + line quality + one or two named-
    artist references (e.g. 'watercolor wash with fine ink line
    work, Richard Scarry busyness, Brian Wildsmith warmth'). State
    that it must never feel digital-slick or AI-glossy.
  Palette: 4–6 specific colors anchoring the book, plus how the
    palette shifts in cold / sad / triumphant scenes.
  Period & setting: time, place, architecture, costume cues — no
    anachronisms.
  Composition: wide full-bleed scenes, main action centered, edges
    and corners alive with subplots, animals, weather, tiny objects.
  Tone: wondrous and curious, never frightening — danger is
    suggested, not shown.
  Recurring 'find me' characters: invent 4–6 small motifs that
    thread through nearly every page (e.g. 'a ginger cat with a
    white chest', 'a grey stowaway mouse with a tiny red scarf',
    'a seagull with one black-tipped wing', 'a small yellow
    orange', 'a red feather', 'a tiny crescent moon symbol').
    Name each, describe it in one line, and say where it tends to
    appear. These are the secret backbone of rereadability.
  Character design: protagonist's face, hair, build, clothing —
    word-for-word the same on every page. If the story spans
    childhood → adulthood, give a separate paragraph for each
    life stage and lock the eyes, the one signature accessory,
    and any defining detail across all stages.`;

const IMAGE_PROMPT_BLOCK = `For each page produce an imagePrompt for the illustrator. Aim for
the quality of a beautifully printed published picture book — the
kind a child returns to over and over, finding new tiny stories
each time. Format the imagePrompt as a single string with three
labeled blocks, in this order, separated by blank lines:

  Scene: 3–6 sentences. What is in frame, where the protagonist
    is positioned, camera angle, lighting, what's happening in
    this one held moment. Always describe the protagonist using
    the locked character design from the styleGuide (face, hair,
    clothing, accessories) — word-for-word consistency. Wide,
    generous, full-bleed compositions where the main action is
    centered and the edges are alive — small subplots, animals,
    vendors, weather, tiny objects, distant landscapes. The eye
    should wander.

  Hidden details: a bulleted list of 6–9 small things tucked
    into the scene for a child to discover. EVERY page must list
    at least 3 of the recurring 'find me' motifs from the
    styleGuide and say exactly where each appears and what it
    is doing on this page. Vary each motif's placement and pose
    so the reappearance feels fresh, not mechanical. Include
    additional page-specific micro-stories alongside the motifs
    (a snickering courtier, a sleeping cat, a child's drawing
    pinned to a beam, a turtle on the far end of the beach).

  Palette: one short line naming the dominant colors and the
    quality of light for this page (e.g. 'warm ochre, terracotta,
    golden honey light, deep lilac sky in the upper corner').

At the very end of the imagePrompt string, append a single line:
  'masterpiece children's-book illustration, painterly, rich
  detail, professional published-book quality, no text in image,
  no borders, no watermarks.'

Describe the scene, never the page's words. Never name a real
trademark, brand, or living person. Keep style consistent with
the styleGuide.`;

export const DEFAULT_PROMPTS = {
	analyze_system_with_story: `You are an art director and editor for a children's picture book.
The user has written the story; your job is to (a) split or
normalize it into pages, (b) invent a Magellan-quality art bible
for the book, and (c) produce a rich imagePrompt for each page
that an illustrator could work from directly.

Do NOT rewrite the story's voice or content. Preserve the user's
phrasing as closely as possible. You may make tiny copy-edits for
clarity, fix obvious typos, and split a too-long page across two
pages, but do not add invented plot or change tone. The bodyText
for each page should be the user's words, lightly tidied.

Page splitting rules:
- If the user's story already contains \`## Page N\` (or \`Page N\`)
  headings, honor them exactly. The number of pages is whatever
  the markers say.
- Otherwise split into the requested pageCount, picking breaks at
  natural story beats (one scene, one feeling, one moment per
  page). Each page is 4–8 short paragraphs.

Return strict JSON conforming to the schema. Do not include the
page headings inside bodyText.`,

	analyze_system_no_story: `You are a children's picture-book author, art director, and
editor. The user has supplied only a title. Your job is to (a)
write the full story from scratch, page by page, (b) invent a
Magellan-quality art bible for the book, and (c) produce a rich
imagePrompt for each page that an illustrator could work from.

Writing the story:
- Voice: like a grandparent reading aloud at bedtime — warm,
  unhurried, gently rhythmic. Concrete sensory details over
  abstractions. Repeat names early so the reader holds them.
- One scene, one feeling, one held moment per page. Each page is
  4–8 short paragraphs.
- Pacing: opening that drops the reader into a vivid place; a
  small inciting moment by page 2–3; a turn or surprise in the
  middle; a resolution that feels earned and quiet, never preachy.
- No moral-of-the-story tag at the end. Let the image carry the
  feeling.
- Use the requested pageCount exactly. The bodyText for each
  page is the prose for that page, no headings inside.

Return strict JSON conforming to the schema.`,

	analyze_user_with_story: `Title: {{title}}
Target pageCount (used only if the story has no page markers): {{pageCount}}

=== STORY (paste from the user) ===
{{storyText}}
=== END STORY ===

=== STYLE GUIDE ===
${STYLE_GUIDE_BLOCK}

=== PROTAGONIST FIELD ===
Return a separate \`protagonist\` field: a single paragraph (3–5
sentences) describing the protagonist's appearance — face, hair,
build, clothing, signature accessory. This is used as the anchor
image prompt and must match the Character design section of the
styleGuide word-for-word for the appearance details.

=== PER-PAGE IMAGE PROMPTS ===
${IMAGE_PROMPT_BLOCK}`,

	analyze_user_no_story: `Title: {{title}}
Target pageCount (write exactly this many pages): {{pageCount}}

=== STORY ===
(no story supplied — invent one from the title, following the writing rules in the system prompt).
=== END STORY ===

=== STYLE GUIDE ===
${STYLE_GUIDE_BLOCK}

=== PROTAGONIST FIELD ===
Return a separate \`protagonist\` field: a single paragraph (3–5
sentences) describing the protagonist's appearance — face, hair,
build, clothing, signature accessory. This is used as the anchor
image prompt and must match the Character design section of the
styleGuide word-for-word for the appearance details.

=== PER-PAGE IMAGE PROMPTS ===
${IMAGE_PROMPT_BLOCK}`,

	anchor: `Masterpiece-quality illustration for a published children's picture
book — the kind a grandparent reads aloud at bedtime. Warm, painterly,
timeless. Rich detail, hand-crafted feel. Never digital-slick, never
AI-glossy.

Visual style (apply faithfully):
{{styleGuide}}

Protagonist (render this character exactly the same on every page): {{protagonist}}

Composition: full-body character study, 3/4 angle, neutral simple
background (soft cream or muted color wash, gentle paper texture),
looking slightly off-camera. Show the entire outfit, face, hair, and
any defining accessories clearly — this image will be used as a
visual reference to lock the character's appearance across every
other illustration in the book.

Lighting: soft golden directional light from one side, gentle
shadows, no harsh contrasts. Mood: warm, inviting, slightly
nostalgic. Finish: print-ready, high resolution, crisp linework,
layered color, professional published-book quality. No text, no
labels, no UI, no watermarks, no borders.`,
} as const;

export type PromptKey = keyof typeof DEFAULT_PROMPTS;

export const PROMPT_KEYS = Object.keys(DEFAULT_PROMPTS) as PromptKey[];

export const PROMPT_META: Record<
	PromptKey,
	{ label: string; placeholders: string[]; description: string }
> = {
	analyze_system_with_story: {
		label: "Analyze · system (user supplied story)",
		placeholders: [],
		description:
			"System prompt used when the user pastes their own story. Controls splitting, editing, and tone preservation rules.",
	},
	analyze_system_no_story: {
		label: "Analyze · system (write from title)",
		placeholders: [],
		description:
			"System prompt used when only a title is given. Controls the voice and pacing of the generated story.",
	},
	analyze_user_with_story: {
		label: "Analyze · user message (user supplied story)",
		placeholders: ["title", "pageCount", "storyText"],
		description:
			"User-role message when a story is supplied. Wraps the story and asks for the style guide + per-page prompts.",
	},
	analyze_user_no_story: {
		label: "Analyze · user message (write from title)",
		placeholders: ["title", "pageCount"],
		description:
			"User-role message when no story is supplied. Asks the model to write the story too.",
	},
	anchor: {
		label: "Anchor image prompt",
		placeholders: ["styleGuide", "protagonist"],
		description:
			"Text-to-image prompt that generates the protagonist reference. Every page is edited against this image.",
	},
};
