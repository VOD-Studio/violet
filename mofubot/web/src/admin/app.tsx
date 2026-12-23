import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/fredoka/index.css";
import "@fontsource-variable/nunito/index.css";
import "@fontsource/zcool-kuaile/index.css";
import logo from "../../../logo/logo-stacked.svg";
import logoDark from "../../../logo/logo-stacked-dark.svg";
import { api, signIn, token } from "./api.ts";
import { queryClient } from "./query.ts";
import { makeRouter } from "./router.tsx";
import "./style.css";
import { LanguagePicker } from "./language.tsx";
import { Button, Field, Overlays, onExpired, report, Text, useAction } from "./ui.tsx";

function Login({ done }: { done: () => void }) {
	const [value, setValue] = useState("");
	const [state, run] = useAction();
	return (
		<main className="grid min-h-dvh place-items-center p-4">
			<form
				className="flex w-full max-w-md flex-col gap-6 rounded-[38px] bg-card p-8 shadow-[0_14px_30px_-14px_var(--shade)]"
				onSubmit={(e) => {
					e.preventDefault();
					void run(async () => {
						token.set(value.trim());
						try {
							await api("GET", "sites");
						} catch (error) {
							token.set("");
							throw error;
						}
						done();
					});
				}}
			>
				<h1>
					<picture>
						<source srcSet={logoDark} media="(prefers-color-scheme: dark)" />
						<img src={logo} alt="MofuBot 后台" className="mx-auto h-44" />
					</picture>
				</h1>
				<Field
					label="后台凭据"
					help="从已接入的网站后台打开时会自动登录。也可以填写 MOFUBOT_ADMIN_TOKEN 的值，或数据目录中 admin-token 文件的内容。"
				>
					<Text type="password" required value={value} onChange={setValue} />
				</Field>
				<Button type="submit" kind="primary" state={state}>
					进入
				</Button>
				<LanguagePicker />
			</form>
		</main>
	);
}

function App() {
	const [router] = useState(makeRouter);
	const [signedIn, setSignedIn] = useState(Boolean(token.get()));
	useEffect(
		() =>
			onExpired(() => {
				token.set("");
				queryClient.clear();
				setSignedIn(false);
			}),
		[],
	);
	return (
		<QueryClientProvider client={queryClient}>
			{signedIn ? <RouterProvider router={router} /> : <Login done={() => setSignedIn(true)} />}
			<Overlays />
		</QueryClientProvider>
	);
}

document.title = "MofuBot 后台";
const show = () => createRoot(document.getElementById("app") as HTMLElement).render(<App />);
signIn().then(show, (error) => {
	show();
	setTimeout(() => report(error)); // 提示要等界面出现后才能显示
});
