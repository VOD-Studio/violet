import { apiDelete, apiGet, apiPatch, apiPost } from "@shared/api/request";
import type { ChatConversation } from "../model/types";

interface FederationSettings {
	address: string;
	allow_federated_dm: boolean;
	share_read_receipts: boolean;
	share_presence: boolean;
}

const settingsPath = "/chat/federation/settings";

export const federationSettingsKey = ["chat", "federation-settings"] as const;

export const fetchFederationSettings = () => apiGet<FederationSettings>(settingsPath);

export const updateFederationSettings = (patch: Partial<Omit<FederationSettings, "address">>) =>
	apiPatch<FederationSettings>(settingsPath, patch);

export const changeFederation = (roomID: string, enable: boolean) => {
	const path = `/chat/conversations/${roomID}/federation`;
	return enable ? apiPost(path) : apiDelete(path);
};

export const inviteRemoteMember = (roomID: string, address: string, txnID: string) =>
	apiPost(`/chat/conversations/${roomID}/federation/invitations`, {
		target_federation_id: address,
		txn_id: txnID,
	});

export const openFederatedDM = (address: string) =>
	apiPost<NonNullable<ChatConversation["federation"]>>("/chat/federation/direct-messages", {
		target_federation_id: address,
	});
