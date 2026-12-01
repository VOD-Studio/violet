import { apiGet } from "@shared/api/request";
import type { OverviewData, OverviewHttpStatus } from "../model/overview";

export const getOverview = (signal: AbortSignal) =>
	apiGet<OverviewData>("/admin/stats/overview", { signal });

export const getOverviewHttpStatus = (signal: AbortSignal) =>
	apiGet<OverviewHttpStatus>("/admin/system/http-overview", { signal });
