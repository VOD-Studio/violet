import { LuckyDrawPage } from "@features/lucky-draw/ui/LuckyDrawPage";
import { createFileRoute } from "@tanstack/react-router";

function DrawPresetRoute() {
	const { code } = Route.useParams();
	return <LuckyDrawPage presetCode={code} />;
}

export const Route = createFileRoute("/draw/$code")({
	component: DrawPresetRoute,
});
