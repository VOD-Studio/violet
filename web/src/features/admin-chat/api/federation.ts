import { apiDelete, apiGet, apiPost } from "@shared/api/request";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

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

const peersKey = ["admin", "chat-federation", "peers"] as const;

export const useFederationPeers = () =>
	useQuery({ queryKey: peersKey, queryFn: listFederationPeers });

function usePeerMutation<T>(mutationFn: (input: T) => Promise<unknown>, failure: string) {
	const client = useQueryClient();
	return useMutation({
		mutationFn,
		onSuccess: () => {
			void client.invalidateQueries({ queryKey: peersKey });
		},
		onError: (error: Error) => toast.error(failure, { description: error.message }),
	});
}

export const useSaveFederationPeer = () => usePeerMutation(saveFederationPeer, "没存上");
export const useRemoveFederationPeer = () => usePeerMutation(removeFederationPeer, "没移除成");
