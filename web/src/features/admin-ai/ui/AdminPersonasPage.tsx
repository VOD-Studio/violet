import { PageShell } from "@features/admin-layout/ui/PageShell";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { useCreatePersona } from "@features/persona-editor/api/mutations";
import { useNavigate } from "@tanstack/react-router";
import { Button, iconProps } from "@violet/ui";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { PersonaPane } from "./PersonaPane";

/** 后台「人设」：公开的角色档案，左列表右详情。 */
export function AdminPersonasPage() {
	const navigate = useNavigate();
	const canManage = useHasPermission("persona:manage");
	const createPersona = useCreatePersona();

	const onCreate = async () => {
		try {
			const created = await createPersona.mutateAsync();
			await navigate({ to: "/admin/personas/$id", params: { id: created.id } });
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "创建人设档案失败");
		}
	};

	return (
		<PageShell
			title="人设"
			description="公开的角色档案。"
			action={
				canManage && (
					<Button
						size="sm"
						loading={createPersona.isPending}
						onClick={() => void onCreate()}
					>
						<Plus {...iconProps(14)} />
						新建人设档案
					</Button>
				)
			}
		>
			<PersonaPane />
		</PageShell>
	);
}
