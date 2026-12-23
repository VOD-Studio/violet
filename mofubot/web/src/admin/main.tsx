import { type ComponentType, render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { Avatar } from "../shared/Avatar.tsx";
import { api, signIn, token } from "./api.ts";
import { ConnectionsPage } from "./connections.tsx";
import { MaintenancePage } from "./maintenance.tsx";
import { ModelsPage } from "./models.tsx";
import { PersonasPage } from "./personas.tsx";
import { PluginsPage } from "./plugins.tsx";
import { SitesPage } from "./sites.tsx";
import { StickersPage } from "./stickers.tsx";
import "./style.css";
import { Button, Field, onExpired, report, Text, Toaster } from "./ui.tsx";
import { UsagePage } from "./usage.tsx";

const PAGES: [string, string, ComponentType][] = [
	["sites", "网站", SitesPage],
	["models", "模型", ModelsPage],
	["personas", "人设", PersonasPage],
	["stickers", "表情包", StickersPage],
	["connections", "连接", ConnectionsPage],
	["plugins", "插件", PluginsPage],
	["usage", "用量", UsagePage],
	["maintenance", "维护", MaintenancePage],
];

function Login({ done }: { done: () => void }) {
	const [value, setValue] = useState("");
	return (
		<main class="login">
			<div class="face large">
				<Avatar name="MofuBot" />
			</div>
			<h1>MofuBot 后台</h1>
			<form class="fields" onSubmit={(e) => e.preventDefault()}>
				<Field
					label="后台凭据"
					help="从已接入的网站后台打开时会自动登录。也可以填写 MOFUBOT_ADMIN_TOKEN 的值，或数据目录中 admin-token 文件的内容。"
				>
					<Text type="password" required value={value} onChange={setValue} />
				</Field>
				<Button
					type="submit"
					kind="primary"
					onClick={async () => {
						token.set(value.trim());
						try {
							await api("GET", "sites");
							done();
						} catch (error) {
							token.set("");
							throw error;
						}
					}}
				>
					进入
				</Button>
			</form>
		</main>
	);
}

function App() {
	const [signedIn, setSignedIn] = useState(Boolean(token.get()));
	const [page, setPage] = useState(location.hash.slice(1) || "sites");
	useEffect(() => {
		const update = () => setPage(location.hash.slice(1) || "sites");
		addEventListener("hashchange", update);
		onExpired(() => {
			token.set("");
			setSignedIn(false);
		});
		return () => removeEventListener("hashchange", update);
	}, []);
	const Current = PAGES.find(([id]) => id === page)?.[2] ?? SitesPage;
	return (
		<>
			{signedIn ? (
				<div class="layout">
					<nav aria-label="后台">
						<div class="brand">
							<span class="face">
								<Avatar name="" />
							</span>
							MofuBot
						</div>
						{PAGES.map(([id, label]) => (
							<a key={id} href={`#${id}`} aria-current={page === id ? "page" : undefined}>
								{label}
							</a>
						))}
						<Button
							kind="plain"
							onClick={async () => {
								await api("DELETE", "session").catch(() => undefined);
								token.set("");
								setSignedIn(false);
							}}
						>
							退出
						</Button>
					</nav>
					<main>
						<Current />
					</main>
				</div>
			) : (
				<Login done={() => setSignedIn(true)} />
			)}
			<Toaster />
		</>
	);
}

const show = () => render(<App />, document.getElementById("app") as HTMLElement);
signIn().then(show, (error) => {
	show();
	report(error);
});
