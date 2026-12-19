import { LuckyDrawPage } from "@features/lucky-draw/ui/LuckyDrawPage";
import { createFileRoute } from "@tanstack/react-router";

function DrawIndexRoute() {
	return <LuckyDrawPage />;
}

export const Route = createFileRoute("/draw/")({
	component: DrawIndexRoute,
});
