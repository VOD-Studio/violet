import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { Segmented } from "@violet/ui";
import { cn } from "cn";
import type { ReactNode } from "react";
import {
	findSettingsCategory,
	SETTINGS_CATEGORIES,
	type SettingsCategory,
	type SettingsPath,
} from "../model/categories";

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
 * 设置的分类外框：左侧分类列，右侧只放所选分类；分类有多页时在上方用页签切换。
 * 窄屏分类列改为表单上方可横向滚动的一行，先选分类再编辑。分类与页签都是链接，
 * 不在表单内，切换不会触发保存。
 */
export function SettingsFrame({ children }: { children: ReactNode }) {
	const { pathname } = useLocation();
	const navigate = useNavigate();
	const categories = useVisibleCategories();
	const current = findSettingsCategory(pathname);
	const currentPath = pathname.replace(/\/+$/, "") as SettingsPath;

	return (
		<div className="flex h-full min-h-0 flex-col md:flex-row">
			<nav
				aria-label="设置分类"
				className="shrink-0 border-b border-edge-hairline md:w-44 md:border-r md:border-b-0"
			>
				<ul className="flex gap-1 overflow-x-auto px-4 py-2 md:flex-col md:overflow-visible md:px-3 md:py-4">
					{categories.map((category) => {
						const active = category.id === current?.id;
						return (
							<li key={category.id} className="shrink-0">
								<Link
									to={category.pages[0].to}
									aria-current={active ? "page" : undefined}
									className={cn(
										"block rounded-md px-3 py-1.5 text-sm whitespace-nowrap transition-colors",
										active
											? "bg-accent font-medium text-foreground"
											: "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
									)}
								>
									{category.label}
								</Link>
							</li>
						);
					})}
				</ul>
			</nav>
			<div className="flex min-h-0 min-w-0 flex-1 flex-col">
				{current && current.pages.length > 1 ? (
					<div className="shrink-0 px-4 pt-3 md:px-9">
						<Segmented
							aria-label={`${current.label}分组`}
							value={currentPath}
							onValueChange={(to: SettingsPath) => void navigate({ to })}
							segments={current.pages.map((page) => ({
								value: page.to,
								label: page.label,
							}))}
						/>
					</div>
				) : null}
				<div className="min-h-0 flex-1">{children}</div>
			</div>
		</div>
	);
}
