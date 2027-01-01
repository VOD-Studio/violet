import { cn } from "cn";
import type { FriendLinkPublicDTO } from "../model/types";
import { FriendCard } from "./FriendCard";
import styles from "./Friends.module.css";

/** 只有一两位朋友时用大卡，不在三栏里空着。 */
export function FriendGrid({ links, few }: { links: FriendLinkPublicDTO[]; few: boolean }) {
	return (
		<ul className={cn(styles.grid, few && styles.few)}>
			{links.map((link) => (
				<li key={link.id}>
					<FriendCard link={link} large={few} />
				</li>
			))}
		</ul>
	);
}
