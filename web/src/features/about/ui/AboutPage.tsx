import type { SiteSettings } from "@features/settings/model/types";
import { LakeSheet, Shimmer } from "@shared/ui/lake-page";
import { LAKE_PROSE } from "@shared/ui/lake-prose";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { useMemo } from "react";
import { gardenGrowthQueryOptions } from "../api/growth";
import { resolveSectionOrder } from "../model/about-config";
import { buildGrowthPeriod } from "../model/growth";
import styles from "./About.module.css";
import { CurrentProjects } from "./CurrentProjects";
import { GrowthHead } from "./GrowthHead";
import { GrowthHistory } from "./GrowthHistory";
import { GrowthMissing } from "./GrowthMissing";
import { GrowthTide } from "./GrowthTide";
import { OwnerCard } from "./OwnerCard";
import { ABOUT_SECTION_IDS, resolveAboutSection } from "./section-registry";

export interface AboutPageProps {
	settings: SiteSettings;
	/** 地址里要看的那一段，缺省为最近一段。 */
	requestedDate?: string;
}

/**
 * 关于页：上面是提交和发版涨起来的水，下面一整块岸写站长、最近的事和正文。
 *
 * @remarks 后台可以关掉或重排各个区块。「最近更新」和「站点数字」的位置是固定的，
 * 只看开没开；其余按后台的顺序排进正文。
 */
export function AboutPage({ settings, requestedDate }: AboutPageProps) {
	const growth = useQuery(gardenGrowthQueryOptions());
	const { data } = growth;
	const period = useMemo(
		() => (data ? buildGrowthPeriod(data, requestedDate) : null),
		[data, requestedDate],
	);
	const ids =
		settings.about_config === null
			? [...ABOUT_SECTION_IDS]
			: resolveSectionOrder(settings.about_config);
	const sections = ids.flatMap((id) => resolveAboutSection(id, settings) ?? []);
	const pick = (id: string) => sections.find((section) => section.id === id)?.Component;
	const Releases = pick("changelog");
	const Stats = pick("live_stats");
	const story = sections.filter(({ id }) => id !== "changelog" && id !== "live_stats");

	return (
		<main className={styles.page}>
			<section aria-label="提交和发版" aria-busy={growth.isPending || undefined}>
				<GrowthHead growth={data} period={period} />
				{growth.isPending ? (
					<Shimmer className={styles.tideLoading} />
				) : period ? (
					<GrowthTide key={period.start} period={period} />
				) : (
					<GrowthMissing
						growth={data}
						retrying={growth.isFetching}
						onRetry={() => void growth.refetch()}
					/>
				)}
			</section>
			<LakeSheet className={cn(styles.sheet, period && styles.afloat)}>
				<div className={styles.columns}>
					<OwnerCard />
					{Releases && <Releases settings={settings} />}
					<CurrentProjects />
				</div>
				{period && <GrowthHistory period={period} />}
				{(story.length > 0 || Stats) && (
					<div className={styles.body}>
						<article className={cn(LAKE_PROSE, styles.story)}>
							{story.map(({ id, Component }) => (
								<Component key={id} settings={settings} />
							))}
						</article>
						{Stats && (
							<aside>
								<Stats settings={settings} />
							</aside>
						)}
					</div>
				)}
			</LakeSheet>
		</main>
	);
}
