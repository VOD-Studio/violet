import { useMe } from "@features/auth/api/queries";
import { LakeNotice, LakePage, LakeRetry, LakeSheet } from "@shared/ui/lake-page";
import { UserProfileCover } from "@shared/ui/profile-cover/UserProfileCover";
import { Link } from "@tanstack/react-router";
import { WaterButton, WaterSegmentLinks } from "@violet/ui";
import { cn } from "cn";
import {
	type ProfileTab,
	type PublicActivity,
	type PublicProfile,
	visibleProfileTabs,
} from "../model/public-profile";
import { ProfileActivityCalendar } from "./ProfileActivityCalendar";
import { ProfileHeader } from "./ProfileHeader";
import { PublicActivityFeed } from "./PublicActivityFeed";
import { PublicPreferencesDialog } from "./PublicPreferencesDialog";
import styles from "./PublicProfile.module.css";

const LABELS: Record<ProfileTab, string> = {
	all: "动态",
	posts: "文章",
	tweets: "推文",
	comments: "评论",
	annotations: "批注",
};

export interface PublicProfilePageProps {
	profile: PublicProfile;
	tab: ProfileTab;
	/** 正在看更早的一页。 */
	cursor?: string;
	items: PublicActivity[];
	nextCursor?: string | null;
	failed: boolean;
	retrying: boolean;
	onRetry: () => void;
}

/** 个人主页：上面是这个人和最近半年，下面一整块岸放他留下的东西。 */
export function PublicProfilePage({
	profile,
	tab,
	cursor,
	items,
	nextCursor,
	failed,
	retrying,
	onRetry,
}: PublicProfilePageProps) {
	const { username } = profile;
	const { data: currentUser } = useMe();
	const isSelf = currentUser?.id === profile.id;
	const tabs = visibleProfileTabs(profile);
	const search = (next: ProfileTab, at?: string) => ({
		tab: next === "all" ? undefined : next,
		cursor: at,
	});

	let feed = <PublicActivityFeed items={items} />;
	if (failed) feed = <LakeRetry retrying={retrying} onRetry={onRetry} />;
	else if (items.length === 0)
		feed = (
			<LakeNotice
				title={isSelf ? "这里还空着" : "还没有留下什么"}
				description={isSelf ? "发条推文，或者去文章里写句评论。" : undefined}
			/>
		);

	return (
		<LakePage className={cn(styles.page, profile.cover_url && styles.covered)}>
			{profile.cover_url && (
				<UserProfileCover coverSrc={profile.cover_url} className={styles.banner} />
			)}
			<ProfileHeader profile={profile} currentUser={currentUser} />
			<ProfileActivityCalendar activity={profile.activity} />
			<LakeSheet aria-label="留下的东西" className={styles.sheet}>
				<div className={styles.columns}>
					<div className={styles.main}>
						<WaterSegmentLinks
							label="内容分类"
							value={tab}
							segments={tabs.map((value) => ({ value, label: LABELS[value] }))}
							track
							className={styles.tabs}
							renderLink={(value, props) => (
								<Link
									key={value}
									to="/users/$username"
									params={{ username }}
									search={search(value)}
									resetScroll={false}
									{...props}
								/>
							)}
						/>
						{feed}
						{(cursor || nextCursor) && (
							<nav aria-label="翻页" className={styles.pages}>
								{cursor && (
									<WaterButton variant="ghost" asChild>
										<Link
											to="/users/$username"
											params={{ username }}
											search={search(tab)}
											resetScroll={false}
										>
											回到最新
										</Link>
									</WaterButton>
								)}
								{nextCursor && (
									<WaterButton variant="soft" asChild>
										<Link
											to="/users/$username"
											params={{ username }}
											search={search(tab, nextCursor)}
											resetScroll={false}
										>
											再往前
										</Link>
									</WaterButton>
								)}
							</nav>
						)}
					</div>
					<Aside profile={profile} tabs={tabs} isSelf={isSelf} />
				</div>
			</LakeSheet>
		</LakePage>
	);
}

interface AsideProps {
	profile: PublicProfile;
	tabs: ProfileTab[];
	isSelf: boolean;
}

/** 几个数和常读的主题；每个数都通向对应的分类。 */
function Aside({ profile, tabs, isSelf }: AsideProps) {
	const { username, stats, public_reading_preferences: topics } = profile;
	return (
		<aside aria-label="数量和常读" className={styles.aside}>
			<dl className={styles.numbers}>
				{tabs.map(
					(tab) =>
						tab !== "all" && (
							<div key={tab}>
								<dt>{LABELS[tab]}</dt>
								<dd>
									<Link
										to="/users/$username"
										params={{ username }}
										search={{ tab }}
										resetScroll={false}
										aria-label={`${LABELS[tab]} ${stats[tab]}`}
									>
										{stats[tab]}
									</Link>
								</dd>
							</div>
						),
				)}
				<div>
					<dt>获赞</dt>
					<dd>{stats.received_likes}</dd>
				</div>
			</dl>
			{stats.received_reactions > 0 && (
				<p className={styles.reactions}>
					评论和批注还收到 {stats.received_reactions} 次表情回应
				</p>
			)}
			{(topics.length > 0 || isSelf) && (
				<section className={styles.topics}>
					<h2>常读</h2>
					{topics.length > 0 ? (
						<ul>
							{topics.map((topic) => (
								<li key={topic}>{topic}</li>
							))}
						</ul>
					) : (
						<p>还没有公开常读的主题。</p>
					)}
					{isSelf && <PublicPreferencesDialog profile={profile} />}
				</section>
			)}
		</aside>
	);
}
