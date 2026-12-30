import { Button, Popover, PopoverContent, PopoverTrigger } from "@violet/ui";
import { cn } from "cn";
import { Waves } from "lucide-react";
import { useId } from "react";
import { CHAT_BACKGROUNDS, useChatBackgroundStore } from "../../model/appearance-background";
import { chatBackgroundClassName, useChatBackground } from "../appearance/useChatBackground";

/** 会话列表底部的「对话背景」，选中立即生效，只存在本机。 */
export function ScenePicker({ userID }: { userID: string }) {
	const name = useId();
	const current = useChatBackground(userID);
	const setBackground = useChatBackgroundStore((state) => state.setBackground);
	return (
		<Popover>
			<PopoverTrigger asChild>
				<Button
					iconOnly
					variant="ghost"
					aria-label="对话背景"
					title="对话背景"
					className="size-9 rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
				>
					<Waves className="size-5" />
				</Button>
			</PopoverTrigger>
			<PopoverContent
				side="top"
				className="chat-lake w-75 rounded-3xl border-0 bg-popover p-3 shadow-soft"
			>
				<fieldset className="grid grid-cols-2 gap-3">
					<legend className="mb-2 px-1 text-[13px] text-muted-foreground">
						对话背景
					</legend>
					{CHAT_BACKGROUNDS.map((option) => (
						<label
							key={option.id}
							className="group cursor-pointer text-center text-[13px] text-muted-foreground has-checked:font-semibold has-checked:text-foreground"
						>
							<input
								type="radio"
								name={name}
								className="peer sr-only"
								checked={option.id === current}
								onChange={() => setBackground(userID, option.id)}
							/>
							<span
								aria-hidden="true"
								className={cn(
									"mb-1.5 block h-20 rounded-2xl outline-offset-2 peer-checked:outline-2 peer-checked:outline-primary peer-focus-visible:outline-3 peer-focus-visible:outline-ring",
									chatBackgroundClassName(option.id),
								)}
							/>
							{option.name}
						</label>
					))}
				</fieldset>
			</PopoverContent>
		</Popover>
	);
}
