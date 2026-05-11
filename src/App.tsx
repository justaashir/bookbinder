import { useState } from "react";
import { Books } from "./Books";
import { Settings } from "./Settings";

type Tab = "books" | "settings";

export function App() {
	const [tab, setTab] = useState<Tab>("books");
	return (
		<div className="page">
			<header className="topbar">
				<h1>Bookbinder</h1>
				<nav>
					<button
						type="button"
						className={tab === "books" ? "active" : ""}
						onClick={() => setTab("books")}
					>
						Books
					</button>
					<button
						type="button"
						className={tab === "settings" ? "active" : ""}
						onClick={() => setTab("settings")}
					>
						Settings
					</button>
				</nav>
			</header>
			{tab === "books" ? <Books /> : <Settings />}
		</div>
	);
}
