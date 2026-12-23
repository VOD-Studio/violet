import type { Audience, Site } from "./api.ts";
import { Check, Field } from "./ui.tsx";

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
				<select value={value.access} onChange={(e) => onChange({ access: e.currentTarget.value })}>
					<option value="all">所有人</option>
					<option value="users">登录用户</option>
					<option value="admins">网站管理员</option>
				</select>
			</Field>
			{sites.length > 1 && (
				<fieldset class="field">
					<legend>用于哪些网站</legend>
					<small>都不选表示全部。</small>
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
