import { cn } from "cn";
import { type ReactNode, useId } from "react";
import type { AppearanceAsset, BubbleTheme } from "../../model/appearance";
import type { ChatBackground } from "../../model/appearance-background";
import { CHAT_BACKGROUNDS } from "../../model/appearance-background";
import { AVATAR_CHARMS, AVATAR_FRAMES, BUBBLE_THEMES } from "../../model/appearance-catalog";
import { DecorativeImage } from "./DecorativeImage";
import { chatBackgroundClassName } from "./useChatBackground";

interface Choice {
	id: string;
	name: string;
	figure: ReactNode;
}

interface ChoiceGridProps {
	legend: string;
	/** 旁边的标签已经写了同样的话时，标题只留给读屏。 */
	quiet?: boolean;
	choices: readonly Choice[];
	value: string;
	disabled: boolean;
	onChange: (id: string) => void;
}

/** 一格一个样子，三列；选中的那格收成一滴。 */
function ChoiceGrid({ legend, quiet, choices, value, disabled, onChange }: ChoiceGridProps) {
	const name = useId();
	return (
		<fieldset disabled={disabled}>
			<legend className={quiet ? "sr-only" : "mt-1.5 mb-2 text-sm font-bold"}>
				{legend}
			</legend>
			<div className="mb-3.5 grid grid-cols-3 gap-x-2 gap-y-3">
				{choices.map((choice) => (
					<label
						key={choice.id}
						className="group grid cursor-pointer content-start justify-items-center gap-1.5 text-center text-[13px]/snug text-muted-foreground has-checked:font-bold has-checked:text-foreground"
					>
						<input
							type="radio"
							name={name}
							value={choice.id}
							checked={choice.id === value}
							onChange={() => onChange(choice.id)}
							className="sr-only"
						/>
						<span
							aria-hidden="true"
							className="relative grid h-19.5 w-full place-items-center rounded-[20px] bg-(--lake) transition-[border-radius,background-color] duration-250 group-has-checked:rounded-[38px] group-has-checked:bg-(--lake-soft-strong) group-has-focus-visible:outline-2 group-has-focus-visible:outline-ring motion-reduce:transition-none"
						>
							{choice.figure}
						</span>
						{choice.name}
					</label>
				))}
			</div>
		</fieldset>
	);
}

/** 两个连在一起的气泡，样子和聊天里的一样。 */
const BUBBLES =
	"M12 0H52A12 12 0 0 1 64 12V16A12 12 0 0 1 60 25Q59 29 64 30H68A12 12 0 0 1 80 42V52A4 4 0 0 1 76 56H36A12 12 0 0 1 24 44V42Q24 29 14 28H12A12 12 0 0 1 0 16V12A12 12 0 0 1 12 0Z";

const bubbleChoice = ({ id, name, fill, ornament }: BubbleTheme): Choice => ({
	id,
	name,
	figure: (
		<>
			<svg viewBox="0 0 80 56" className="h-13 w-18.5" aria-hidden="true">
				<path d={BUBBLES} fill={fill ?? "var(--lake-mine-from)"} />
			</svg>
			{ornament && (
				<DecorativeImage
					src={ornament}
					className="absolute top-1 left-3 size-7 object-contain"
				/>
			)}
		</>
	),
});

const assetChoice = (item: AppearanceAsset, size: string): Choice => ({
	id: item.id,
	name: item.name,
	figure: <DecorativeImage src={item.image} className={cn(size, "object-contain")} />,
});

const NONE: Choice = {
	id: "",
	name: "不戴",
	figure: <span className="size-6.5 rounded-full bg-(--lake-soft-strong)" />,
};

const BUBBLE_CHOICES = BUBBLE_THEMES.map(bubbleChoice);
const FRAME_CHOICES = [NONE, ...AVATAR_FRAMES.map((item) => assetChoice(item, "size-15"))];
const CHARM_CHOICES = [NONE, ...AVATAR_CHARMS.map((item) => assetChoice(item, "size-11"))];

type GridProps = Pick<ChoiceGridProps, "value" | "disabled" | "onChange">;

export const BubbleChoices = (props: GridProps) => (
	<ChoiceGrid legend="气泡" quiet choices={BUBBLE_CHOICES} {...props} />
);
export const FrameChoices = (props: GridProps) => (
	<ChoiceGrid legend="头像框" choices={FRAME_CHOICES} {...props} />
);
export const CharmChoices = (props: GridProps) => (
	<ChoiceGrid legend="挂件" choices={CHARM_CHOICES} {...props} />
);

export interface SceneChoicesProps {
	value: ChatBackground;
	disabled: boolean;
	onChange: (background: ChatBackground) => void;
}

/** 对话背景，两列。 */
export function SceneChoices({ value, disabled, onChange }: SceneChoicesProps) {
	const name = useId();
	return (
		<fieldset disabled={disabled}>
			<legend className="sr-only">背景</legend>
			<div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
				{CHAT_BACKGROUNDS.map((option) => (
					<label
						key={option.id}
						className="group grid cursor-pointer gap-1.5 text-center text-sm text-muted-foreground has-checked:font-bold has-checked:text-foreground"
					>
						<input
							type="radio"
							name={name}
							value={option.id}
							checked={option.id === value}
							onChange={() => onChange(option.id)}
							className="sr-only"
						/>
						<span
							aria-hidden="true"
							className={cn(
								"block h-24.5 rounded-[18px] transition-[border-radius] duration-250 group-has-checked:rounded-[44px] group-has-focus-visible:outline-2 group-has-focus-visible:outline-ring motion-reduce:transition-none",
								chatBackgroundClassName(option.id),
							)}
						/>
						{option.name}
					</label>
				))}
			</div>
			<p className="px-1 pt-3 text-[13px] text-muted-foreground">
				背景只存在这个浏览器里，别人看不到。
			</p>
		</fieldset>
	);
}
