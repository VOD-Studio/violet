import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { Link, useLocation } from "@tanstack/react-router";
import { Input, iconProps } from "@violet/ui";
import { cn } from "cn";
import {
	Bot,
	Gauge,
	GitBranch,
	ImageUp,
	KeyRound,
	LayoutGrid,
	type LucideIcon,
	MessageSquareText,
	PawPrint,
	RadioTower,
	Search,
	ShieldCheck,
	SquareTerminal,
	SquareUserRound,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import {
	findSettingsCategory,
	matchesSettingsQuery,
	SETTINGS_CATEGORIES,
	SETTINGS_GROUPS,
	type SettingsCategory,
} from "../model/categories";

const CATEGORY_ICONS: Record<string, LucideIcon> = {
	site: LayoutGrid,
	content: MessageSquareText,
	about: SquareUserRound,
	auth: ShieldCheck,
	github: GitBranch,
	ai: Bot,
	mofubot: PawPrint,
	presence: RadioTower,
	mcp: KeyRound,
	media: ImageUp,
	runner: SquareTerminal,
	rate: Gauge,
};

function useVisibleCategories(): SettingsCategory[] {
	const settings = useHasPermission("settings:view");
	const presence = useHasPermission("presence:view");
	const mcp = useHasPermission("mcp:manage-tokens");
	const granted: Record<string, boolean> = {
		"settings:view": settings,
		"presence:view": presence,
		"mcp:manage-tokens": mcp,
	};
	return SETTINGS_CATEGORIES.filter((category) =>
		category.permissions.some((code) => granted[code]),
	);
}

/**
 * 设置的分类外框：左侧按「站点 / 账号与接入 / 运行参数」三组列出分类，右侧只放所选分类的一页。
 * 窄屏分类列改为表单上方可横向滚动的一行，先选分类再编辑。分类都是链接，不在表单内，切换不会触发保存。
 */
export function SettingsFrame({ children }: { children: ReactNode }) {
	const { pathname } = useLocation();
	const visible = useVisibleCategories();
	const current = findSettingsCategory(pathname);
	const [query, setQuery] = useState("");
	const categories = visible.filter((category) => matchesSettingsQuery(category, query));

	return (
		<div className="flex flex-col md:h-full md:min-h-0 md:flex-row">
			<nav
				aria-label="设置分类"
				className="shrink-0 border-b border-edge-hairline md:w-56 md:overflow-y-auto md:border-r md:border-b-0"
			>
				<div className="hidden px-3 pt-4 md:block">
					<Input
						type="search"
						controlSize="sm"
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						placeholder="搜索设置项"
						aria-label="搜索设置项"
						leading={<Search {...iconProps(16)} />}
						clearable
					/>
				</div>
				{categories.length === 0 ? (
					<p
						role="status"
						className="hidden px-6 py-4 text-sm text-muted-foreground md:block"
					>
						没有匹配的设置项
					</p>
				) : null}
				<div className="flex gap-1 overflow-x-auto px-4 py-2 md:flex-col md:gap-4 md:overflow-visible md:px-3 md:py-4">
					{SETTINGS_GROUPS.map((group) => {
						const items = categories.filter((category) => category.group === group.id);
						if (items.length === 0) return null;
						return (
							<div
								key={group.id}
								className="flex shrink-0 gap-1 md:flex-col md:gap-0.5"
							>
								<h2 className="hidden px-3 pb-1 text-xs font-normal text-muted-foreground md:block">
									{group.label}
								</h2>
								<ul
									aria-label={group.label}
									className="flex gap-1 md:flex-col md:gap-0.5"
								>
									{items.map((category) => {
										const active = category.id === current?.id;
										const Icon = CATEGORY_ICONS[category.id];
										return (
											<li key={category.id} className="shrink-0">
												<Link
													to={category.to}
													aria-current={active ? "page" : undefined}
													className={cn(
														"flex items-center gap-2.5 rounded-md px-3 py-1.5 text-sm whitespace-nowrap transition-colors",
														active
															? "bg-accent font-medium text-foreground"
															: "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
													)}
												>
													{Icon ? (
														<Icon
															{...iconProps(16)}
															aria-hidden="true"
														/>
													) : null}
													{category.label}
												</Link>
											</li>
										);
									})}
								</ul>
							</div>
						);
					})}
				</div>
			</nav>
			<div className="flex min-w-0 flex-1 flex-col [--v-field-control-width:35rem] [--v-field-label-width:13.75rem] md:min-h-0">
				{children}
			</div>
		</div>
	);
}
