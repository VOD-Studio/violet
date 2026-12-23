import { api, download } from "./api.ts";
import { Button, useLoad } from "./ui.tsx";

export function MaintenancePage() {
	const [data, reload] = useLoad(() => api<{ lines: string[] }>("GET", "logs"));
	return (
		<>
			<header>
				<h1>维护</h1>
			</header>
			<section class="row">
				<div class="grow">
					<h2>备份</h2>
					<p class="hint">
						包含全部网站、对话、记忆、人设、设置和插件。恢复时先停止服务，再解压到数据目录。加密密钥不在备份里，需要另外保存。
					</p>
				</div>
				<Button onClick={() => download("backup")}>下载备份</Button>
			</section>
			<section>
				<div class="row">
					<div class="grow">
						<h2>运行日志</h2>
						<p class="hint">最近 500 行，重启后清空。</p>
					</div>
					<Button onClick={reload}>刷新</Button>
				</div>
				<pre class="logs">{data?.lines.join("\n") || "还没有日志。"}</pre>
			</section>
		</>
	);
}
