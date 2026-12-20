/**
 * 后台「人设与 Bot」：人设档案与聊天 Bot 两个页签，各为左列表右详情。
 * 人设是公开角色档案，Bot 是以虚拟用户身份参与聊天的外部程序，两者分别授权。
 */

import { useBots } from "@features/admin-bots/api/queries";
import { CreateBotDialog } from "@features/admin-bots/ui/CreateBotDialog";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { useCreatePersona } from "@features/persona-editor/api/mutations";
import { useAdminPersonas } from "@features/persona-editor/api/queries";
import { useNavigate } from "@tanstack/react-router";
import { Button, iconProps, Segmented } from "@violet/ui";
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { BotPane, type RevealedBot } from "./BotPane";
import { PersonaPane } from "./PersonaPane";

export type AdminAITab = "personas" | "bots";

const TAB_PATH: Record<AdminAITab, "/admin/personas" | "/admin/chat-bots"> = {
	personas: "/admin/personas",
	bots: "/admin/chat-bots",
};

export function AdminAIPage({ tab }: { tab: AdminAITab }) {
	const navigate = useNavigate();
	const canViewPersonas = useHasPermission("persona:view");
	const canManagePersonas = useHasPermission("persona:manage");
	const canManageBots = useHasPermission("chat:bot-manage");
	const personaCount = useAdminPersonas({ page: 1, limit: 1 }).data?.pagination?.total;
	const botCount = useBotTotal(canManageBots);
	const createPersona = useCreatePersona();
	const [createBotOpen, setCreateBotOpen] = useState(false);
	const [revealed, setRevealed] = useState<RevealedBot | null>(null);

	// 只开放有权限的页签；没有人设权限时直接落在 Bot。
	const tabs = [
		canViewPersonas && {
			value: "personas" as const,
			label: labelWithCount("人设档案", personaCount),
		},
		canManageBots && { value: "bots" as const, label: labelWithCount("聊天 Bot", botCount) },
	].filter(Boolean) as { value: AdminAITab; label: string }[];
	const current = tabs.some((t) => t.value === tab) ? tab : (tabs[0]?.value ?? tab);

	const onCreatePersona = async () => {
		try {
			const created = await createPersona.mutateAsync();
			await navigate({ to: "/admin/personas/$id", params: { id: created.id } });
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "创建人设档案失败");
		}
	};

	return (
		<PageShell
			title="人设与 Bot"
			description="人设是公开的角色档案，Bot 是以虚拟用户身份参与聊天的外部程序。"
			action={
				current === "personas"
					? canManagePersonas && (
							<Button
								size="sm"
								loading={createPersona.isPending}
								onClick={() => void onCreatePersona()}
							>
								<Plus {...iconProps(14)} />
								新建人设档案
							</Button>
						)
					: canManageBots && (
							<Button size="sm" onClick={() => setCreateBotOpen(true)}>
								<Plus {...iconProps(14)} />
								注册 Bot
							</Button>
						)
			}
			sticky={
				tabs.length > 1 ? (
					<Segmented
						aria-label="人设与 Bot"
						value={current}
						onValueChange={(next: AdminAITab) => void navigate({ to: TAB_PATH[next] })}
						segments={tabs}
					/>
				) : undefined
			}
		>
			{current === "personas" ? (
				<PersonaPane />
			) : (
				<BotPane revealed={revealed} onRevealedDismiss={() => setRevealed(null)} />
			)}
			<CreateBotDialog
				open={createBotOpen}
				onOpenChange={setCreateBotOpen}
				onCreated={(bot) => {
					setCreateBotOpen(false);
					setRevealed({ id: bot.id, token: bot.token ?? "" });
				}}
			/>
		</PageShell>
	);
}

function useBotTotal(enabled: boolean) {
	const bots = useBots({ page: 1, limit: 100 });
	return enabled ? bots.data?.pagination?.total : undefined;
}

function labelWithCount(label: string, count: number | undefined) {
	return count === undefined ? label : `${label} ${count}`;
}
