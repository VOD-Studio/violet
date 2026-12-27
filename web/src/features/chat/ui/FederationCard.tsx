import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { useIsDarkAppearance } from "@shared/lib/dark-appearance";
import { useQuery } from "@tanstack/react-query";
import "@violetjs/kizuna";
import type {
	CardAnswerDetail,
	CardEventDetail,
	CardViewer,
	KizunaCard,
	ResolveUser,
} from "@violetjs/kizuna";
import type { CSSProperties } from "react";
import { useCallback, useMemo } from "react";
import {
	changeFederationCard,
	federationSettingsKey,
	fetchFederationSettings,
	submitFederationAction,
} from "../api/federation";
import type { ChatMessage } from "../model/types";

declare module "react" {
	namespace JSX {
		interface IntrinsicElements {
			"kizuna-card": DetailedHTMLProps<HTMLAttributes<KizunaCard>, KizunaCard> &
				Partial<Pick<KizunaCard, "card" | "bot" | "fallback" | "resolveUser">> & {
					viewer?: CardViewer | null;
					theme?: "light" | "dark";
					"onkizuna-answer"?: (event: CustomEvent<CardAnswerDetail>) => void;
					"onkizuna-withdraw"?: (event: CustomEvent<CardEventDetail>) => void;
					"onkizuna-revoke"?: (event: CustomEvent<CardEventDetail>) => void;
				};
		}
	}
}

const colors = {
	"--kizuna-accent": "var(--material-accent)",
	"--kizuna-paper": "var(--card)",
	"--kizuna-ink": "var(--card-foreground)",
	"--kizuna-muted": "var(--muted-foreground)",
} as CSSProperties;

/** 外站机器人的权限申请或执行确认。界面由各网站共用的组件提供，这里只接上身份、资料和请求。 */
export function FederationCard({
	message,
	readOnly = false,
}: {
	message: ChatMessage;
	/** 房间已停用联邦，只能看不能操作。 */
	readOnly?: boolean;
}) {
	const { card, conversation_id: roomID, id } = message;
	const siteAdmin = useHasPermission("admin:access");
	const dark = useIsDarkAppearance();
	const { data: settings } = useQuery({
		queryKey: federationSettingsKey,
		queryFn: fetchFederationSettings,
		staleTime: Number.POSITIVE_INFINITY,
	});
	const user = readOnly ? undefined : settings?.address;
	const viewer = useMemo(() => (user ? { user, siteAdmin } : null), [user, siteAdmin]);
	const people = card?.people;
	const resolveUser = useCallback<ResolveUser>((address) => people?.[address], [people]);
	if (!card) return null;
	return (
		<kizuna-card
			card={card.content}
			bot={card.bot}
			fallback={card.fallback}
			viewer={viewer}
			resolveUser={resolveUser}
			theme={dark ? "dark" : "light"}
			style={colors}
			onkizuna-answer={({ detail: { action, values, waitUntil } }) =>
				waitUntil(
					submitFederationAction(
						roomID,
						{ kind: "card", target_id: id, answer: { action, values } },
						crypto.randomUUID(),
					),
				)
			}
			onkizuna-withdraw={({ detail }) =>
				detail.waitUntil(changeFederationCard(roomID, id, "withdraw"))
			}
			onkizuna-revoke={({ detail }) =>
				detail.waitUntil(changeFederationCard(roomID, id, "revoke"))
			}
		/>
	);
}
