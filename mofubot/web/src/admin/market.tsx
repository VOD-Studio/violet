import { Suspense, useState } from "react";
import type { Market, Offer, Plugin } from "./api.ts";
import { Die } from "./icon.tsx";
import { change, useData } from "./query.ts";
import { Area, Button, Dialog, Field, Hint, Loading, lines, Problem, Strip, Tag, toast } from "./ui.tsx";

/** 安装别人写的插件之前的提醒 */
export const TRUST = "插件会作为程序在服务器上运行，能读取 MofuBot 的数据。只安装你信任的插件。继续？";

/** 挑选并安装插件 */
export function MarketDialog({ onClose, onInstalled }: { onClose: () => void; onInstalled: (id: string) => void }) {
	return (
		<Dialog title="插件市场" onClose={onClose}>
			<div className="flex min-h-96 flex-col gap-6">
				<Suspense fallback={<Loading rows={3} tall />}>
					<Shelf onInstalled={onInstalled} />
				</Suspense>
			</div>
		</Dialog>
	);
}

/** 插件从哪里来，不知道时为空 */
export function origin(source: string) {
	if (source === "bundled") return "自带";
	if (source === "upload") return "自己上传";
	return source && new URL(source).host;
}

function Shelf({ onInstalled }: { onInstalled: (id: string) => void }) {
	const { sources, plugins } = useData<Market>("market");
	const [text, setText] = useState(() => lines.from(sources.map((s) => s.url)));
	const install = async (o: Offer) => {
		const p = await change<Plugin>("POST", "market/install", { source: o.source, id: o.id });
		toast(`已安装 ${p.manifest.name} ${p.manifest.version}`);
		if (!o.installed) onInstalled(o.id);
	};
	return (
		<>
			{plugins.length === 0 ? (
				<Hint>还没有可以安装的插件。</Hint>
			) : (
				<ul className="flex flex-col gap-2">
					{plugins.map((o) => (
						<Strip
							key={`${o.source} ${o.id}`}
							tone="lilac"
							media={<Die name={o.name} size={46} />}
							title={o.name}
							hint={
								<>
									{o.description}
									<span className="block text-mut text-xs">
										{[origin(o.source), o.author, o.version].filter(Boolean).join("，")}
										{o.homepage && (
											<>
												，
												<a href={o.homepage} target="_blank" rel="noreferrer" className="rounded-md underline underline-offset-4">
													主页
												</a>
											</>
										)}
									</span>
								</>
							}
							actions={
								o.installed && o.installed_from && o.installed_from !== o.source ? (
									<Button
										confirm={`已经装了同名的插件，来自${origin(o.installed_from)}。换成这一份会先停用，原来的配置和密钥会清空，保存的数据会留给它用。${o.source === "bundled" ? "" : TRUST}`}
										onClick={() => install(o)}
									>
										换成这份
									</Button>
								) : o.installed === o.version ? (
									<Tag tone="mint">已安装</Tag>
								) : (
									<Button confirm={o.source === "bundled" ? undefined : TRUST} onClick={() => install(o)}>
										{o.installed ? "更新" : "安装"}
									</Button>
								)
							}
						/>
					))}
				</ul>
			)}
			{sources.map((s) => s.error && <Problem key={s.url}>{`${origin(s.url)} 读不到：${s.error}`}</Problem>)}
			<div className="flex flex-col items-start gap-3">
				<div className="w-full">
					<Field label="更多插件目录" help="每行一个 https 地址。插件由目录的作者负责，只填你信任的。">
						<Area rows={2} value={text} placeholder="https://example.com/plugins.json" onChange={setText} />
					</Field>
				</div>
				<Button onClick={() => change("PUT", "market/sources", { sources: lines.to(text) })}>保存目录</Button>
			</div>
		</>
	);
}
