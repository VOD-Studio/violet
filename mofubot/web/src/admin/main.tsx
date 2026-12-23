import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { api, signIn, token } from "./api.ts";
import { queryClient } from "./query.ts";
import { makeRouter } from "./router.tsx";
import "./style.css";
import { Button, Face, Field, Overlays, onExpired, report, Text } from "./ui.tsx";

function Login({ done }: { done: () => void }) {
	const [value, setValue] = useState("");
	return (
		<main className="grid min-h-dvh place-items-center p-4">
			<form
				className="sticker flex w-full max-w-md flex-col gap-5 rounded-3xl bg-card p-6"
				onSubmit={(e) => {
					e.preventDefault();
					token.set(value.trim());
					api("GET", "sites").then(done, (error) => {
						token.set("");
						report(error);
					});
				}}
			>
				<div className="flex items-center gap-4">
					<Face name="" className="size-20 -rotate-6" />
					<h1 className="font-bold text-2xl">MofuBot 后台</h1>
				</div>
				<Field
					label="后台凭据"
					help="从已接入的网站后台打开时会自动登录。也可以填写 MOFUBOT_ADMIN_TOKEN 的值，或数据目录中 admin-token 文件的内容。"
				>
					<Text type="password" required value={value} onChange={setValue} />
				</Field>
				<Button type="submit" kind="primary">
					进入
				</Button>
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

const show = () => createRoot(document.getElementById("app") as HTMLElement).render(<App />);
signIn().then(show, (error) => {
	show();
	setTimeout(() => report(error)); // 提示要等界面出现后才能显示
});
