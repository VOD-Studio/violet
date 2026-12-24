import { useState } from "react";
import { date, elapsed, size } from "../shared/format.ts";
import { download, type ServiceStatus } from "./api.ts";
import { type Level, parseLogs } from "./logs.ts";
import { refresh, useData } from "./query.ts";
import { Column, Columns, Scroll } from "./scroll.tsx";
import { Button, Card, Mini, Page, Seg, Tag } from "./ui.tsx";

const LEVELS: Record<Level, { label: string; tone: "sky" | "lemon" | "pink" }> = {
	info: { label: "日常", tone: "sky" },
	warn: { label: "留意", tone: "lemon" },
	error: { label: "出错", tone: "pink" },
};

const Fact = ({ label, value, className }: { label: string; value: string; className: string }) => (
	<div className={`flex min-h-14.5 items-center justify-between gap-3 rounded-3xl px-5 ${className}`}>
		<dt className="shrink-0">{label}</dt>
		<dd className="wrap-anywhere text-right font-cute text-xl">{value}</dd>
	</div>
);

export function MaintenancePage() {
	const { lines } = useData<{ lines: string[] }>("logs");
	const status = useData<ServiceStatus>("status");
	const [level, setLevel] = useState<Level | "all">("all");
	const shown = parseLogs(lines).filter((line) => level === "all" || line.level === level);
	return (
		<Page title="维护">
			<Columns className="lg:grid-cols-[20rem_minmax(0,1fr)]">
				<Column className="gap-3.5">
					<Card
						tone="mint"
						tape
						icon="toolbox"
						title="备份"
						hint={status.backup_at ? `上次是 ${date(status.backup_at)}` : "还没有备份过"}
					>
						<p className="text-sm">
							网站、对话、记忆、人设、设置和插件都在里面。恢复时先停止服务，再解压到数据目录。加密密钥不在备份里，要另外存一份。
						</p>
						<Button
							kind="primary"
							onClick={async () => {
								await download("backup");
								await refresh();
							}}
						>
							下载备份
						</Button>
					</Card>
					<dl className="flex flex-col gap-2.5">
						<Fact
							label="版本"
							value={[status.version, status.build && `(${status.build.slice(0, 7)})`].filter(Boolean).join(" ")}
							className="bg-sky"
						/>
						<Fact label="已经运行" value={elapsed(Date.now() - Date.parse(status.started_at))} className="bg-lemon" />
						<Fact label="占用空间" value={size(status.bytes)} className="bg-pink" />
					</dl>
				</Column>
				<Column>
					<Card
						className="grow"
						title="运行日志"
						hint="最近 500 行，重启后清空。"
						actions={
							<>
								<Seg
									label="级别"
									value={level}
									onChange={setLevel}
									items={[
										["all", "全部"],
										["warn", "留意"],
										["error", "出错"],
									]}
								/>
								<Mini icon="refresh" label="刷新" onClick={refresh} className="hover:bg-sky" />
							</>
						}
					>
						<Scroll className="min-h-80 grow rounded-4xl bg-off max-lg:h-[70dvh] lg:basis-0" inner="p-5">
							<ol aria-label="运行日志" className="font-mono text-[13px]/6.5">
								{shown.length === 0 && <li className="text-mut">{level === "all" ? "还没有日志。" : "没有这一类日志。"}</li>}
								{shown.map((line, i) => (
									<li key={i} className="flex gap-3 max-sm:flex-wrap max-sm:gap-x-2">
										<time className="shrink-0 text-mut">{line.time}</time>
										<Tag tone={LEVELS[line.level].tone} className="font-sans">
											{LEVELS[line.level].label}
										</Tag>
										<span className="wrap-anywhere min-w-0 whitespace-pre-wrap max-sm:basis-full">{line.text}</span>
									</li>
								))}
							</ol>
						</Scroll>
					</Card>
				</Column>
			</Columns>
		</Page>
	);
}
