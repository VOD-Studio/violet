import { legacyJournalRedirect } from "@features/note-browse/model/navigation";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/journal/")({
	beforeLoad: ({ location }) => {
		throw legacyJournalRedirect(location.href);
	},
	server: {
		handlers: {
			GET: ({ request }) => legacyJournalRedirect(request.url),
		},
	},
});
