import { useAppearanceSwitcher } from "@features/appearance";
import { WaterButton } from "@violet/ui";
import { Moon, Sun } from "lucide-react";

/** 聊天列表底部的深浅色开关。 */
export function AppearanceButton() {
	const { switchAppearance } = useAppearanceSwitcher();
	return (
		<WaterButton
			iconOnly
			size="sm"
			variant="ghost"
			aria-label="切换深浅色"
			title="切换深浅色"
			className="text-muted-foreground"
			onClick={() =>
				switchAppearance(
					document.documentElement.classList.contains("dark") ? "light" : "dark",
				)
			}
		>
			<Moon aria-hidden="true" className="size-5 dark:hidden" />
			<Sun aria-hidden="true" className="size-5 not-dark:hidden" />
		</WaterButton>
	);
}
