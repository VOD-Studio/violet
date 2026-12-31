import { legacyJournalRedirect } from "@features/note-browse/model/navigation";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/journal/$id")({
	beforeLoad: ({ location, params }) => {
		throw legacyJournalRedirect(location.href, params.id);
	},
	server: {
		handlers: {
			GET: ({ request, params }) => legacyJournalRedirect(request.url, params.id),
		},
	},
});
