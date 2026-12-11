import { apiDelete, apiGet, apiPost } from "@shared/api/request";

export interface FederationPeerInput {
	domain: string;
	endpoint: string;
	allow_insecure_http: boolean;
}

export interface FederationPeer extends FederationPeerInput {
	blocked: boolean;
}

const peersPath = "/admin/chat-federation/peers";

export const listFederationPeers = () =>
	apiGet<{ enabled: boolean; items: FederationPeer[] }>(peersPath);

export const saveFederationPeer = (peer: FederationPeerInput) => apiPost(peersPath, peer);

export const removeFederationPeer = (domain: string) =>
	apiDelete(`${peersPath}/${encodeURIComponent(domain)}`);
