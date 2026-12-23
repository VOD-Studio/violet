import { api, type UsageRow } from "./api.ts";
import { useLoad } from "./ui.tsx";

const number = new Intl.NumberFormat("zh-CN");
const TASKS: Record<string, string> = {
	chat: "对话",
	light: "轻量任务",
	vision: "图片理解",
	embedding: "文本向量",
	test: "测试",
};

export function UsagePage() {
	const [data] = useLoad(() => api<{ usage: UsageRow[] }>("GET", "usage?days=30"));
	const rows = data?.usage ?? [];
	const sum = (key: "calls" | "input" | "output" | "cost" | "errors") => rows.reduce((total, row) => total + row[key], 0);
	return (
		<>
			<header>
				<h1>用量</h1>
			</header>
			<p>
				最近 30 天共调用 {number.format(sum("calls"))} 次，失败 {number.format(sum("errors"))} 次，使用{" "}
				{number.format(sum("input") + sum("output"))} token，估算费用 {sum("cost").toFixed(4)}。
			</p>
			<p class="hint">费用按模型设置中的价格计算，没有填写价格时为 0。</p>
			<div class="scroll">
				<table class="numbers">
					<thead>
						<tr>
							{["日期", "网站", "用途", "模型", "次数", "失败", "输入", "缓存命中", "输出", "平均耗时", "费用"].map((h) => (
								<th key={h} scope="col">
									{h}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{rows.map((r) => (
							<tr key={r.day + r.site + r.task + r.model}>
								<td>{r.day}</td>
								<td>{r.site}</td>
								<td>{TASKS[r.task] ?? r.task}</td>
								<td>{r.model}</td>
								<td>{number.format(r.calls)}</td>
								<td>{r.errors || ""}</td>
								<td>{number.format(r.input)}</td>
								<td>{number.format(r.cached)}</td>
								<td>{number.format(r.output)}</td>
								<td>{(r.avg_ms / 1000).toFixed(1)} 秒</td>
								<td>{r.cost.toFixed(4)}</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</>
	);
}
