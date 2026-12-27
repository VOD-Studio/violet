import { Button, ConfirmDialog } from "@violet/ui";
import { CircleCheck } from "lucide-react";
import { useState } from "react";
import { type MofuBotLink, type MofuBotLinkChannel, useRemoveMofuBotLink } from "../api/links";
import { onPlatform } from "../lib/on-platform";

const label = (link: MofuBotLink) => (link.handle ? `@${link.handle}` : link.name || link.person);

/** 一个平台上已经绑定的账号，可以逐个解除。没有绑定时不显示。 */
export function LinkedAccounts({ channel }: { channel: MofuBotLinkChannel }) {
	const remove = useRemoveMofuBotLink();
	const [open, setOpen] = useState(false);
	const [target, setTarget] = useState<MofuBotLink>();
	if (channel.links.length === 0) return null;
	return (
		<>
			<ul className="space-y-1">
				{channel.links.map((link) => (
					<li key={link.person} className="flex min-w-0 items-center gap-2 text-sm">
						<CircleCheck aria-hidden className="size-3.5 shrink-0 text-success" />
						<span className="min-w-0 flex-1 truncate">{label(link)}</span>
						<Button
							variant="ghost"
							size="sm"
							aria-label={`解除 ${channel.platform} ${label(link)} 的绑定`}
							onClick={() => {
								remove.reset();
								setTarget(link);
								setOpen(true);
							}}
						>
							解除
						</Button>
					</li>
				))}
			</ul>
			<ConfirmDialog
				open={open}
				onOpenChange={setOpen}
				title={`解除「${target ? label(target) : ""}」的绑定？`}
				description={`在${onPlatform(channel.platform)}私聊时，${channel.name}不再想起你在这里说过的事。以后可以重新绑定。`}
				confirmLabel="解除绑定"
				loading={remove.isPending}
				error={remove.error?.message}
				onConfirm={() =>
					target &&
					remove.mutate(
						{ channel: channel.id, person: target.person },
						{ onSuccess: () => setOpen(false) },
					)
				}
			/>
		</>
	);
}
