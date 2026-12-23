import type { Audience, Site } from "./api.ts";
import { Check, Choice, Field } from "./ui.tsx";

/** 设置一项能力给谁用、在哪些网站用 */
export function AudienceFields({
	value,
	sites,
	onChange,
}: {
	value: Audience;
	sites: Site[];
	onChange: (change: Partial<Audience>) => void;
}) {
	return (
		<>
			<Field label="谁可以使用" help="聊天室里只能使用对所有人开放的能力。">
				<Choice
					value={value.access}
					onChange={(access) => onChange({ access })}
					options={[
						{ value: "all", label: "所有人" },
						{ value: "users", label: "登录用户" },
						{ value: "admins", label: "网站管理员" },
					]}
				/>
			</Field>
			{sites.length > 1 && (
				<fieldset className="flex flex-col gap-3">
					<legend className="mb-2 font-medium">
						用于哪些网站 <span className="font-normal text-muted-foreground text-xs">都不选表示全部</span>
					</legend>
					{sites.map((s) => (
						<Check
							key={s.id}
							label={s.name}
							value={value.sites.includes(s.id)}
							onChange={(on) => onChange({ sites: on ? [...value.sites, s.id] : value.sites.filter((id) => id !== s.id) })}
						/>
					))}
				</fieldset>
			)}
		</>
	);
}
