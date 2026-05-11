// Tiny ANSI logger. No deps. Coloured levels + scoped tags.
const C = {
	reset: "\x1b[0m",
	dim: "\x1b[2m",
	bold: "\x1b[1m",
	red: "\x1b[31m",
	green: "\x1b[32m",
	yellow: "\x1b[33m",
	blue: "\x1b[34m",
	magenta: "\x1b[35m",
	cyan: "\x1b[36m",
	gray: "\x1b[90m",
} as const;

const USE_COLOR = Bun.env.NO_COLOR ? false : process.stdout.isTTY ?? true;
const paint = (code: string, s: string) => (USE_COLOR ? `${code}${s}${C.reset}` : s);

function ts(): string {
	const d = new Date();
	const hh = String(d.getHours()).padStart(2, "0");
	const mm = String(d.getMinutes()).padStart(2, "0");
	const ss = String(d.getSeconds()).padStart(2, "0");
	const ms = String(d.getMilliseconds()).padStart(3, "0");
	return paint(C.gray, `${hh}:${mm}:${ss}.${ms}`);
}

function fmt(
	level: "INFO" | "WARN" | "ERROR" | "DEBUG" | "OK",
	tag: string | undefined,
	msg: string,
	extra?: Record<string, unknown>,
): string {
	const colorMap = {
		INFO: C.blue,
		OK: C.green,
		WARN: C.yellow,
		ERROR: C.red,
		DEBUG: C.gray,
	} as const;
	const lvl = paint(colorMap[level] + C.bold, level.padEnd(5));
	const tagPart = tag ? paint(C.magenta, `[${tag}]`) + " " : "";
	let extraPart = "";
	if (extra && Object.keys(extra).length > 0) {
		const parts = Object.entries(extra).map(
			([k, v]) =>
				`${paint(C.dim, k)}=${paint(C.cyan, typeof v === "string" ? v : JSON.stringify(v))}`,
		);
		extraPart = " " + parts.join(" ");
	}
	return `${ts()} ${lvl} ${tagPart}${msg}${extraPart}`;
}

export type Logger = {
	info: (msg: string, extra?: Record<string, unknown>) => void;
	ok: (msg: string, extra?: Record<string, unknown>) => void;
	warn: (msg: string, extra?: Record<string, unknown>) => void;
	error: (msg: string, extra?: Record<string, unknown>) => void;
	debug: (msg: string, extra?: Record<string, unknown>) => void;
	scope: (tag: string) => Logger;
};

export function makeLogger(tag?: string): Logger {
	return {
		info: (m, x) => console.log(fmt("INFO", tag, m, x)),
		ok: (m, x) => console.log(fmt("OK", tag, m, x)),
		warn: (m, x) => console.warn(fmt("WARN", tag, m, x)),
		error: (m, x) => console.error(fmt("ERROR", tag, m, x)),
		debug: (m, x) => {
			if (Bun.env.DEBUG) console.log(fmt("DEBUG", tag, m, x));
		},
		scope: (t) => makeLogger(tag ? `${tag} ${t}` : t),
	};
}

export const log = makeLogger();

export function banner(title: string, lines: string[] = []): void {
	const width = Math.max(title.length, ...lines.map((l) => l.length)) + 4;
	const bar = "─".repeat(width);
	console.log(paint(C.cyan, `\n╭${bar}╮`));
	console.log(paint(C.cyan, "│ ") + paint(C.bold, title.padEnd(width - 2)) + paint(C.cyan, " │"));
	if (lines.length > 0) {
		console.log(paint(C.cyan, `├${bar}┤`));
		for (const l of lines) {
			console.log(paint(C.cyan, "│ ") + l.padEnd(width - 2) + paint(C.cyan, " │"));
		}
	}
	console.log(paint(C.cyan, `╰${bar}╯\n`));
}

export function short(id: string): string {
	return id.slice(0, 8);
}
