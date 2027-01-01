import { useReleases } from "@shared/api/releases";
import { LakeHead, LakeNotice, LakePage, LakeRetry, Shimmer } from "@shared/ui/lake-page";
import { WaterButton } from "@violet/ui";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useScrollSpy } from "../hooks/use-scroll-spy";
import { versionAnchorId } from "../lib/version-anchor";
import styles from "./Changelog.module.css";
import { ReleaseArticle } from "./ReleaseArticle";
import { VersionNav } from "./VersionNav";

/** 一次列出多少版。 */
const PAGE = 10;

/** 更新日志：左边版本目录，右边从新到旧一版一版地写；地址带着版本锚点时直接翻到那一版。 */
export function ChangelogPage() {
	const { data, isPending, isFetching, refetch } = useReleases();
	const [shown, setShown] = useState(PAGE);
	const releases = useMemo(() => data?.releases ?? [], [data]);
	const visible = useMemo(() => releases.slice(0, shown), [releases, shown]);
	const anchorIds = useMemo(() => visible.map(({ tag }) => versionAnchorId(tag)), [visible]);
	const activeId = useScrollSpy(anchorIds);

	const target = useRef("");

	// 链接指向的那一版可能还没列出来，浏览器自己跳不过去：先列到那里，画出来以后再滚
	useEffect(() => {
		const id = decodeURIComponent(window.location.hash.slice(1));
		const index = releases.findIndex(({ tag }) => versionAnchorId(tag) === id);
		if (index < PAGE) return;
		target.current = id;
		setShown(index + 1);
	}, [releases]);
	useEffect(() => {
		const element = visible.length > 0 && document.getElementById(target.current);
		if (!element) return;
		target.current = "";
		element.scrollIntoView();
	}, [visible]);

	if (isPending)
		return (
			<Frame detail="">
				<div className={styles.layout}>
					<Shimmer className={styles.navLoading} />
					<Shimmer className={styles.loading} />
				</div>
			</Frame>
		);
	if (!data)
		return (
			<Frame>
				<LakeRetry
					title="更新日志没加载出来"
					description="可能是网断了一下。"
					retrying={isFetching}
					onRetry={() => void refetch()}
				/>
			</Frame>
		);
	const oldest = releases.at(-1);
	if (!oldest)
		return (
			<Frame>
				<LakeNotice title="还没有发过版" />
			</Frame>
		);

	const more = shown < releases.length ? () => setShown(shown + PAGE) : undefined;
	return (
		<Frame detail={`从 ${oldest.tag} 到现在，一共 ${releases.length} 版`}>
			<div className={styles.layout}>
				<VersionNav
					items={visible}
					activeId={activeId}
					onJump={(tag) =>
						document
							.getElementById(versionAnchorId(tag))
							?.scrollIntoView({ behavior: "smooth", block: "start" })
					}
					onMore={more}
				/>
				<div className={styles.sheet}>
					{visible.map((release) => (
						<ReleaseArticle
							key={release.tag}
							release={release}
							current={release.tag === data.current_version}
						/>
					))}
					{more && (
						<WaterButton variant="soft" onClick={more}>
							再往前翻
						</WaterButton>
					)}
				</div>
			</div>
		</Frame>
	);
}

function Frame({ detail, children }: { detail?: string; children: ReactNode }) {
	return (
		<LakePage>
			<LakeHead title="更新日志" detail={detail} />
			{children}
		</LakePage>
	);
}
