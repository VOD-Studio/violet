import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { FileText } from "lucide-react";
import type { BotFileChange } from "../../model/types";

/** 增删的行数。 */
function DiffCount({ added, removed }: Pick<BotFileChange, "added" | "removed">) {
	return (
		<span className="flex shrink-0 gap-2 font-semibold tabular-nums">
			<span className="text-(--lake-name-1)">
				<span className="sr-only">增加 {added} 行</span>
				<span aria-hidden="true">+{added}</span>
			</span>
			{removed > 0 && (
				<span className="text-destructive">
					<span className="sr-only">删除 {removed} 行</span>
					<span aria-hidden="true">−{removed}</span>
				</span>
			)}
		</span>
	);
}

/** 路径拆成文件名和所在目录。 */
function splitPath(path: string) {
	const at = path.lastIndexOf("/");
	return { name: path.slice(at + 1), folder: path.slice(0, Math.max(at, 0)) };
}

export interface AgentDiffProps {
	files: BotFileChange[];
}

/** 一步里改动的文件，增删的行衬不同底色。 */
export function AgentDiff({ files }: AgentDiffProps) {
	return (
		<div className="grid gap-2">
			{files.map((file, index) => {
				const { name, folder } = splitPath(file.path);
				const lines = file.diff?.replace(/\n+$/, "").split("\n") ?? [];
				return (
					<div
						key={`${index}-${file.path}`}
						className="overflow-hidden rounded-[13px] bg-(--chat-quote,var(--secondary)) text-foreground"
					>
						<p className="flex h-9.5 items-center gap-2 ps-2.5 pe-3.25 text-[13.5px]">
							<FileText
								{...iconProps(16, "shrink-0 text-muted-foreground")}
								aria-hidden
							/>
							<span className="min-w-0 truncate font-semibold">{name}</span>
							<span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
								{folder}
							</span>
							<DiffCount {...file} />
						</p>
						{lines.map((line, at) => {
							const sign = line[0] === "+" || line[0] === "-" ? line[0] : "";
							return (
								<p
									key={at}
									className={cn(
										"min-h-[1lh] font-mono text-[12.5px] leading-[1.7] ps-2.5 pe-3.25 whitespace-pre-wrap wrap-anywhere last:pb-0.75",
										sign === "+" &&
											"bg-[color-mix(in_srgb,var(--lake-name-1)_15%,transparent)]",
										sign === "-" &&
											"bg-[color-mix(in_srgb,var(--destructive)_11%,transparent)]",
									)}
								>
									<span className="inline-block w-3.5 opacity-70">{sign}</span>
									{line.slice(1)}
								</p>
							);
						})}
					</div>
				);
			})}
		</div>
	);
}
