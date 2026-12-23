import { useState } from "react";
import type { Settings, SiteFunction } from "./api.ts";
import { Die, Icon } from "./icon.tsx";
import { cn } from "./lib/utils.ts";
import { change, useData } from "./query.ts";
import { Column, Columns, Scroll } from "./scroll.tsx";
import { Button, Check, Empty, Hint, Item, List, report, Tag, Text, TONES } from "./ui.tsx";

const RISK = {
	read: { label: "只读", tone: "mint" },
	write: { label: "会修改", tone: "lemon" },
	confirm: { label: "先问本人", tone: "pink" },
} as const;

export function FunctionsTab({ base }: { base: string }) {
	const { functions } = useData<{ functions: SiteFunction[] }>(`${base}/functions`);
	const settings = useData<Settings>(`${base}/settings`);
	const [query, setQuery] = useState("");
	const [chosen, setChosen] = useState("");
	const disabled = new Set(settings.disabled_functions);
	const groups = Map.groupBy(functions, (f) => f.group || "其他");
	const group = groups.has(chosen) ? chosen : ([...groups.keys()][0] ?? "");
	const words = query.trim().toLowerCase();
	// 筛选时在所有分组里找
	const shown = words
		? functions.filter((f) => `${f.title} ${f.name} ${f.group} ${f.description}`.toLowerCase().includes(words))
		: (groups.get(group) ?? []);
	const off = shown.some((f) => disabled.has(f.name));
	const toggle = (list: SiteFunction[], enabled: boolean) => {
		const next = new Set(disabled);
		for (const { name } of list) enabled ? next.delete(name) : next.add(name);
		return change("PUT", `${base}/settings`, { ...settings, disabled_functions: [...next] });
	};
	if (functions.length === 0) return <Empty title="还没有功能">功能由网站登记，连接后会出现在这里。</Empty>;
	return (
		<Columns className="lg:grid-cols-[15rem_minmax(0,1fr)]">
			<Column>
				<Scroll className="max-lg:max-h-60">
					<List label="功能分组">
						{[...groups].map(([name, list]) => (
							<Item
								key={name}
								media={<Die name={name} size={42} />}
								title={name}
								hint={`${list.filter((f) => !disabled.has(f.name)).length} 项在用`}
								selected={!words && name === group}
								onClick={() => {
									setChosen(name);
									setQuery("");
								}}
							/>
						))}
					</List>
				</Scroll>
			</Column>
			<Column className="gap-4">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="relative min-w-0 flex-1 sm:max-w-md">
						<Icon name="search" size={30} className="pointer-events-none absolute top-2.25 left-3.5" />
						<Text type="search" aria-label="找功能" placeholder="找功能" value={query} onChange={setQuery} className="pl-13" />
					</div>
					{shown.length > 0 && <Button onClick={() => toggle(shown, off)}>{off ? "全部启用" : "全部停用"}</Button>}
				</div>
				{shown.length === 0 && <Empty>没有符合的功能。</Empty>}
				<ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-3">
					{shown.map((f) => {
						const on = !disabled.has(f.name);
						const risk = RISK[f.risk];
						return (
							<li
								key={f.name}
								className={cn(
									"flex flex-col gap-2 rounded-[28px] px-5 pt-3 pb-4 transition-colors",
									TONES[on ? risk.tone : "off"],
								)}
							>
								<Check
									label={f.title || f.name}
									help={f.description}
									value={on}
									onChange={(value) => {
										toggle([f], value).catch(report);
									}}
								/>
								<div className="mt-auto flex flex-wrap gap-1.5">
									<Tag tone={risk.tone}>{risk.label}</Tag>
									{f.public && <Tag tone="paper">访客可用</Tag>}
									{f.admin && <Tag tone="paper">仅管理员</Tag>}
									{f.target === "page" && <Tag tone="paper">在页面里执行</Tag>}
								</div>
							</li>
						);
					})}
				</ul>
				<Hint>功能由网站登记，执行时仍按用户在网站里的权限校验。关掉后助手不再使用它。</Hint>
			</Column>
		</Columns>
	);
}
