import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { gardenGrowthQueryOptions } from "../api/growth";
import { growthDay, growthShortDay } from "../model/growth";
import { AboutList, MoreArrow } from "./AboutList";

const SHOWN = 4;

/** 最近几版和水位图里的圈来自同一份快照。 */
export function ChangelogSection() {
	const { data, isPending } = useQuery(gardenGrowthQueryOptions());
	const releases = data?.releases.slice(0, SHOWN) ?? [];
	return (
		<AboutList
			id="changelog"
			title="最近发的版"
			loading={isPending}
			note={emptyNote(isPending, releases.length, !!data)}
			more={
				<Link to="/changelog">
					全部更新日志
					<MoreArrow />
				</Link>
			}
		>
			{releases.map((release) => (
				<li key={release.url}>
					<a href={release.url}>
						<b>{release.tag}</b>
						<time dateTime={release.occurred_at}>
							{growthShortDay(
								growthDay(release.occurred_at),
								growthDay(data?.today ?? release.occurred_at),
							)}
						</time>
						{release.title !== release.tag && <span>{release.title}</span>}
					</a>
				</li>
			))}
		</AboutList>
	);
}

function emptyNote(pending: boolean, count: number, loaded: boolean) {
	if (pending) return "正在取…";
	if (count > 0) return undefined;
	return loaded ? "还没有发过版。" : "这会儿取不到，去更新日志里看。";
}
