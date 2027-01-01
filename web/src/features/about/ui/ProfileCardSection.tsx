import type { AboutSectionProps } from "./types";

/** 把身份、所在地和最近的状态写成正文里的一段。 */
export function ProfileCardSection({ settings }: AboutSectionProps) {
	const role = settings.profile_role.trim();
	const location = settings.profile_location.trim();
	const availableFor = settings.available_for.trim();
	const email = settings.social_email.trim();

	if (!role && !location && !availableFor && !email) return null;

	return (
		<p id="profile_card">
			{role ? (
				<>
					现在，我以 <strong>{role}</strong> 这个身份工作。
				</>
			) : null}
			{location ? <>坐标 {location}。</> : null}
			{availableFor ? (
				<>
					最近：<mark>{availableFor}</mark>。
				</>
			) : null}
			{email ? (
				<>
					也可以直接
					<a href={`mailto:${email}`}>写邮件</a>。
				</>
			) : null}
		</p>
	);
}
