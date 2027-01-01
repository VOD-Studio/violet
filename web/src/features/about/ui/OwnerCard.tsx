import { useSiteIdentity } from "@entities/site-identity/api/queries";
import { LakeRetry, Shimmer } from "@shared/ui/lake-page";
import { Link } from "@tanstack/react-router";
import { Avatar, GithubIcon, iconProps, WaterButton } from "@violet/ui";
import { MessageCircle, Rss } from "lucide-react";
import styles from "./About.module.css";

/** 站长是谁、去哪里找。用全站统一的匿名身份，不拿当前登录的人代替。 */
export function OwnerCard() {
	const { data, isError, isFetching, refetch } = useSiteIdentity();
	if (isError && !data)
		return (
			<section className={styles.owner}>
				<LakeRetry
					className={styles.retry}
					title="站长的资料没取到"
					description=""
					retrying={isFetching}
					onRetry={() => void refetch()}
				/>
			</section>
		);
	if (!data)
		return (
			<section className={styles.owner} aria-busy="true">
				<Shimmer className={styles.ownerLoading} />
			</section>
		);
	const links = data.social_links
		.filter((link) => link.kind === "github")
		.concat(data.subscription_channels);
	return (
		<section aria-labelledby="owner" className={styles.owner}>
			<Avatar name={data.owner_name} src={data.avatar_url || undefined} size={64} />
			<div>
				<h2 id="owner">{data.owner_name}</h2>
				<p>{data.bio}</p>
				{data.location && <p>{data.location}</p>}
			</div>
			<div className={styles.ownerLinks}>
				{links.map((link) => (
					<WaterButton key={link.kind} asChild variant="soft">
						<a href={link.href}>
							{link.kind === "github" ? (
								<GithubIcon aria-hidden="true" />
							) : (
								<Rss {...iconProps(18)} aria-hidden="true" />
							)}
							{link.label}
						</a>
					</WaterButton>
				))}
				<WaterButton asChild>
					<Link to="/chat">
						<MessageCircle {...iconProps(18)} aria-hidden="true" />
						去聊天
					</Link>
				</WaterButton>
			</div>
		</section>
	);
}
