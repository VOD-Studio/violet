import { Link, Navigate, useParams } from "@tanstack/react-router";
import { Suspense, useEffect, useRef, useState } from "react";
import { number } from "../shared/format.ts";
import { type Site, siteName } from "./api.ts";
import { CallsTab } from "./calls.tsx";
import { ChatTab } from "./chat.tsx";
import { ContentTab } from "./content.tsx";
import { FunctionsTab } from "./functions.tsx";
import { Die, Icon } from "./icon.tsx";
import { JournalTab } from "./journal.tsx";
import { cn } from "./lib/utils.ts";
import { PlatformsTab } from "./platforms.tsx";
import { change, useData } from "./query.ts";
import { Column, Columns } from "./scroll.tsx";
import { SettingsTab } from "./settings.tsx";
import { Start } from "./start.tsx";
import { TracesTab } from "./traces.tsx";
import { Button, Card, Copyable, Empty, Field, Loading, Page, Text, Thumb, TONES, toneAt, useAction } from "./ui.tsx";

const TABS = {
	settings: { label: "设置", Tab: SettingsTab },
	chat: { label: "聊天室", Tab: ChatTab },
	platforms: { label: "平台", Tab: PlatformsTab },
	journal: { label: "日记", Tab: JournalTab },
	functions: { label: "功能", Tab: FunctionsTab },
	content: { label: "内容检索", Tab: ContentTab },
	calls: { label: "调用记录", Tab: CallsTab },
	traces: { label: "回答过程", Tab: TracesTab },
};

/** 网站是否连着，连上时小脸会点头 */
function Connected({ site }: { site: Site }) {
	const text = !site.enabled ? "已停用" : site.online ? "已连接" : "等它连过来";
	const on = site.enabled && site.online;
	return (
		<span
			className={cn(
				"inline-flex h-8 shrink-0 -rotate-2 items-center gap-1.5 rounded-[13px] pr-3 pl-2 font-cute text-base whitespace-nowrap shadow-[0_0_0_3px_#fff,0_4px_8px_1px_var(--shade)]",
				on ? "bg-mint-deep" : "bg-off-deep",
			)}
		>
			<svg
				aria-hidden="true"
				viewBox="0 0 24 24"
				className={cn("size-5", on && "animate-[nod_3.2s_ease-in-out_infinite]")}
				fill="none"
				stroke="currentColor"
				strokeWidth={2.2}
				strokeLinecap="round"
			>
				<path d={on ? "M5 10q2-3 4 0M15 10q2-3 4 0" : "M5 10h4M15 10h4"} />
				<path d="M9 15q1.500 2 3 0q1.500 2 3 0" />
			</svg>
			{text}
		</span>
	);
}

export function SitesPage() {
	const { sites } = useData<{ sites: Site[] }>("sites", () => 10_000);
	return (
		<Page title="网站">
			<Columns className="lg:grid-cols-[minmax(0,1fr)_22rem]">
				<Column className="gap-8">
					<Start sites={sites} />
					{sites.length === 0 ? (
						<Empty title="还没有网站">先生成一把密钥，填到网站的配置里，它会自己连过来。</Empty>
					) : (
						<ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,34rem),1fr))] gap-4">
							{sites.map((s, i) => (
								<li key={s.id} className="enter" style={{ "--i": i }}>
									<Link
										to="/sites/$site/{-$tab}"
										params={{ site: s.id }}
										className={cn(
											"group flex min-h-37 flex-wrap items-center gap-x-5.5 gap-y-3.5 rounded-[28px] px-6.5 py-5.5 transition-transform duration-400 ease-spring hover:-translate-y-1 hover:-rotate-[0.4deg]",
											TONES[s.online ? toneAt(i) : "off"],
										)}
									>
										<Die
											name={siteName(s)}
											size={66}
											className="-rotate-4 transition-transform duration-400 ease-spring group-hover:rotate-4 group-hover:scale-108"
										/>
										<span className="min-w-0 flex-1 basis-40">
											<span className="block truncate font-cute text-[25px]/8.5">{siteName(s)}</span>
											<span className="mt-2 block">
												<Connected site={s} />
											</span>
										</span>
										<dl className="flex gap-7">
											{(
												[
													["内容", s.documents],
													["功能", s.functions],
												] as const
											).map(([label, value]) => (
												<div key={label} className="flex min-w-14 flex-col-reverse">
													<dt className="text-mut text-sm">{label}</dt>
													<dd className="font-cute text-[25px]/8">{number(value)}</dd>
												</div>
											))}
										</dl>
									</Link>
								</li>
							))}
						</ul>
					)}
				</Column>
				<Column>
					<AddSite />
				</Column>
			</Columns>
		</Page>
	);
}

function AddSite() {
	const [name, setName] = useState("");
	const [created, setCreated] = useState<{ name: string; key: string } | null>(null);
	const [state, run] = useAction();
	return (
		<Card dotted tape title="添加网站" hint="把密钥填进网站，它会自己连过来。">
			<form
				className="flex flex-col gap-3.5"
				onSubmit={(e) => {
					e.preventDefault();
					void run(async () => {
						const { key } = await change<{ key: string }>("POST", "sites", { name });
						setCreated({ name, key });
						setName("");
					});
				}}
			>
				<Field label="名称">
					<Text required value={name} onChange={setName} placeholder="比如：山月书房" />
				</Field>
				<Button type="submit" kind="primary" state={state}>
					生成密钥
				</Button>
			</form>
			{created ? (
				<div className="pop flex flex-col gap-2" role="status">
					<p className="text-sm">“{created.name}”的密钥，只显示这一次。</p>
					<Copyable text={created.key} label="复制密钥" />
				</div>
			) : (
				<div className="flex items-center gap-3.5">
					<Icon name="key" size={56} className="-rotate-8" />
					<p className="text-mut text-sm">密钥只显示一次，放在网站的服务端，不要写进页面。</p>
				</div>
			)}
		</Card>
	);
}

export function SitePage() {
	const { site: id, tab: chosen = "" } = useParams({ from: "/sites/$site/{-$tab}" });
	const { sites } = useData<{ sites: Site[] }>("sites", () => 10_000);
	const tabs = useRef<HTMLElement>(null);
	const site = sites.find((s) => s.id === id);
	const tab = Object.hasOwn(TABS, chosen) ? (chosen as keyof typeof TABS) : "settings";
	// 手机上栏目排不下，让选中的一项露出来
	useEffect(() => {
		const show = () => tabs.current?.querySelector(`[data-tab=${tab}]`)?.scrollIntoView({ block: "nearest", inline: "center" });
		// 路由恢复滚动位置在这之后
		const frame = requestAnimationFrame(show);
		return () => cancelAnimationFrame(frame);
	}, [tab]);
	if (!site) return <Navigate to="/sites" replace />;
	const { Tab } = TABS[tab];
	return (
		<Page
			title={siteName(site)}
			view={tab}
			back={
				<Link
					to="/sites"
					aria-label="全部网站"
					className="-ml-3 grid size-11 shrink-0 place-items-center rounded-2xl transition-colors hover:bg-sky"
				>
					<Icon name="back" size={30} className="wiggle" />
				</Link>
			}
			badge={<Connected site={site} />}
			actions={
				<nav ref={tabs} aria-label="网站的栏目" className="relative flex max-w-full overflow-x-auto [scrollbar-width:none]">
					<Thumb className="rounded-[17px] bg-sun" />
					{Object.entries(TABS).map(([id, { label }]) => (
						<Link
							key={id}
							to="/sites/$site/{-$tab}"
							params={{ site: site.id, tab: id }}
							replace
							resetScroll={false}
							data-tab={id}
							aria-current={id === tab ? "page" : undefined}
							activeProps={{}}
							className="relative h-11 shrink-0 rounded-[17px] px-3.5 font-cute text-[17px]/11 transition-colors not-aria-[current=page]:hover:bg-off aria-[current=page]:text-plum"
						>
							{label}
						</Link>
					))}
				</nav>
			}
		>
			<Suspense key={`${site.id}/${tab}`} fallback={<Loading />}>
				<Tab base={`sites/${site.id}`} site={site} />
			</Suspense>
		</Page>
	);
}
