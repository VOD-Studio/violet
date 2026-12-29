import * as api from "@entities/runtime-policy/api/client";
import { useQuery } from "@tanstack/react-query";

export const runtimePolicyKeys = {
	rateLimit: ["runtime-policy", "rate-limit"] as const,
	image: ["runtime-policy", "image"] as const,
	uploadQueue: ["runtime-policy", "upload-queue"] as const,
	codeRunner: ["runtime-policy", "code-runner"] as const,
	uploadProjection: ["runtime-policy", "upload-projection"] as const,
};

const POLICY_POLL_INTERVAL_MS = 60_000;

export const useRateLimitPolicy = () =>
	useQuery({
		queryKey: runtimePolicyKeys.rateLimit,
		queryFn: api.getRateLimitPolicy,
		retry: false,
		staleTime: POLICY_POLL_INTERVAL_MS,
		refetchInterval: POLICY_POLL_INTERVAL_MS,
		refetchIntervalInBackground: false,
	});
export const useImagePolicy = () =>
	useQuery({
		queryKey: runtimePolicyKeys.image,
		queryFn: api.getImagePolicy,
		retry: false,
		staleTime: POLICY_POLL_INTERVAL_MS,
		refetchInterval: POLICY_POLL_INTERVAL_MS,
		refetchIntervalInBackground: false,
	});
export const useUploadQueueSettings = () =>
	useQuery({
		queryKey: runtimePolicyKeys.uploadQueue,
		queryFn: api.getUploadQueueSettings,
		retry: false,
		staleTime: POLICY_POLL_INTERVAL_MS,
		refetchInterval: POLICY_POLL_INTERVAL_MS,
		refetchIntervalInBackground: false,
	});
export const useCodeRunnerPolicy = () =>
	useQuery({
		queryKey: runtimePolicyKeys.codeRunner,
		queryFn: api.getCodeRunnerPolicy,
		retry: false,
		staleTime: POLICY_POLL_INTERVAL_MS,
		refetchInterval: POLICY_POLL_INTERVAL_MS,
		refetchIntervalInBackground: false,
	});
export const useUploadQueuePolicy = () =>
	useQuery({
		queryKey: runtimePolicyKeys.uploadProjection,
		queryFn: api.getUploadQueuePolicy,
		retry: false,
		staleTime: POLICY_POLL_INTERVAL_MS,
		refetchInterval: POLICY_POLL_INTERVAL_MS,
		refetchIntervalInBackground: false,
	});
