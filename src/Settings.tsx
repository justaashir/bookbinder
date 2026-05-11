import { useEffect, useState } from "react";

type PromptRow = { key: string; content: string; updated_at: number };
type Meta = Record<
	string,
	{ label: string; placeholders: string[]; description: string }
>;
type PromptsResponse = {
	prompts: PromptRow[];
	meta: Meta;
	keys: string[];
};

export function Settings() {
	const [data, setData] = useState<PromptsResponse | null>(null);
	const [error, setError] = useState<string | null>(null);

	async function load() {
		const res = await fetch("/api/settings/prompts");
		setData(await res.json());
	}

	useEffect(() => {
		load().catch((e) =>
			setError(e instanceof Error ? e.message : "Failed to load prompts"),
		);
	}, []);

	if (error) return <p className="error">{error}</p>;
	if (!data) return <p>Loading…</p>;

	const byKey = new Map(data.prompts.map((p) => [p.key, p.content]));

	return (
		<>
			<h2>Prompts</h2>
			<p className="hint" style={{ marginBottom: 16 }}>
				Edit the prompts sent to the story analyzer and the anchor image model.
				Placeholders like <code>{"{{title}}"}</code> are substituted at request
				time. Changes apply to new books only.
			</p>
			{data.keys.map((key) => (
				<PromptCard
					key={key}
					promptKey={key}
					initial={byKey.get(key) ?? ""}
					meta={data.meta[key]!}
					onSaved={load}
				/>
			))}
		</>
	);
}

function PromptCard(props: {
	promptKey: string;
	initial: string;
	meta: { label: string; placeholders: string[]; description: string };
	onSaved: () => void;
}) {
	const [content, setContent] = useState(props.initial);
	const [saved, setSaved] = useState(false);
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		setContent(props.initial);
	}, [props.initial]);

	const dirty = content !== props.initial;

	async function save() {
		setBusy(true);
		try {
			await fetch(`/api/settings/prompts/${props.promptKey}`, {
				method: "PUT",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ content }),
			});
			setSaved(true);
			setTimeout(() => setSaved(false), 1500);
			props.onSaved();
		} finally {
			setBusy(false);
		}
	}

	async function reset() {
		if (!confirm(`Reset "${props.meta.label}" to default?`)) return;
		setBusy(true);
		try {
			await fetch(`/api/settings/prompts/${props.promptKey}/reset`, {
				method: "POST",
			});
			props.onSaved();
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="prompt-card">
			<header>
				<h3>{props.meta.label}</h3>
				<div>
					<button
						className="ghost"
						type="button"
						onClick={reset}
						disabled={busy}
					>
						Reset
					</button>
					<button
						className="primary"
						type="button"
						onClick={save}
						disabled={busy || !dirty}
						style={{ marginLeft: 8 }}
					>
						{busy ? "Saving…" : "Save"}
					</button>
					{saved ? <span className="saved">saved</span> : null}
				</div>
			</header>
			<p className="hint">{props.meta.description}</p>
			{props.meta.placeholders.length > 0 ? (
				<p className="placeholders">
					Placeholders:{" "}
					{props.meta.placeholders.map((p) => `{{${p}}}`).join("  ")}
				</p>
			) : null}
			<textarea
				value={content}
				onChange={(e) => setContent(e.target.value)}
				style={{ minHeight: 280 }}
			/>
		</div>
	);
}
