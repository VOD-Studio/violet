import { Archive, Download, RefreshCw, ScrollText } from "lucide-react";
import { download } from "./api.ts";
import { refresh, useData } from "./query.ts";
import { Button, Code, IconSticker, PageHeader, Panel } from "./ui.tsx";

export function MaintenancePage() {
	const { lines } = useData<{ lines: string[] }>("logs");
	return (
		<>
			<PageHeader title="维护" />
			<Panel
				media={<IconSticker icon={Archive} tone="mint" />}
				title="备份"
				hint="包含全部网站、对话、记忆、人设、设置和插件。恢复时先停止服务，再解压到数据目录。加密密钥不在备份里，需要另外保存。"
				actions={
					<Button icon={Download} onClick={() => download("backup")}>
						下载备份
					</Button>
				}
			/>
			<Panel
				media={<IconSticker icon={ScrollText} tone="sky" />}
				title="运行日志"
				hint="最近 500 行，重启后清空。"
				actions={
					<Button icon={RefreshCw} onClick={refresh}>
						刷新
					</Button>
				}
			>
				<Code>{lines.join("\n") || "还没有日志。"}</Code>
			</Panel>
		</>
	);
}
