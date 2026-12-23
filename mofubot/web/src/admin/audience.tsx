import { type Audience, type Site, siteName } from "./api.ts";
import { Hint, Seg } from "./ui.tsx";

const HINTS: Record<string, string> = {
	all: "群聊里也能用。",
	users: "群聊里不能用，只有登录用户在聊天窗口里能用。",
	admins: "只有网站的管理员在聊天窗口里能用。",
};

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
			<div className="flex flex-col gap-1.5">
				<h3 className="font-cute text-lg/6.5">谁可以用</h3>
				<Seg
					label="谁可以用"
					value={value.access}
					onChange={(access) => onChange({ access })}
					items={[
						["all", "所有人"],
						["users", "登录用户"],
						["admins", "管理员"],
					]}
				/>
				<Hint>{HINTS[value.access]}</Hint>
			</div>
			{sites.length > 1 && (
				<div className="flex flex-col gap-1.5">
					<h3 className="font-cute text-lg/6.5">用在哪些网站</h3>
					{/* biome-ignore lint/a11y/useSemanticElements: 一组按钮，不需要 fieldset 的样式 */}
					<div role="group" aria-label="用在哪些网站" className="flex flex-wrap gap-2">
						{sites.map((s) => {
							const on = value.sites.includes(s.id);
							return (
								<button
									key={s.id}
									type="button"
									aria-pressed={on}
									onClick={() => onChange({ sites: on ? value.sites.filter((id) => id !== s.id) : [...value.sites, s.id] })}
									className="h-11 max-w-full truncate rounded-2xl bg-field px-4 font-cute transition-colors not-aria-pressed:hover:bg-lilac aria-pressed:bg-sun aria-pressed:text-plum"
								>
									{siteName(s)}
								</button>
							);
						})}
					</div>
					<Hint>都不选表示全部。</Hint>
				</div>
			)}
		</>
	);
}
