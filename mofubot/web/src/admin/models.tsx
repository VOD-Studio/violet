import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ClipboardEvent, useState } from "react";
import { seconds, when, yuan } from "../shared/format.ts";
import { tidyAddress } from "./address.ts";
import {
	api,
	type CatalogModel,
	type Connections,
	type Detected,
	type KeyBalance,
	type Model,
	type ModelConfig,
	type Provider,
	type ProviderKey,
	type Task,
	type Tested,
	type Use,
} from "./api.ts";
import { served } from "./i18n.ts";
import { Die, Icon, type IconName } from "./icon.tsx";
import { cn } from "./lib/utils.ts";
import { change, refresh, useData } from "./query.ts";
import { Column, Columns, Scroll } from "./scroll.tsx";
import { Sortable } from "./sortable.tsx";
import { supported, Thinking } from "./thinking.tsx";
import {
	Advanced,
	Button,
	Card,
	Check,
	Choice,
	Combo,
	Count,
	Decimal,
	Dialog,
	Field,
	Hint,
	Item,
	JsonArea,
	List,
	Page,
	report,
	Tag,
	Text,
	Thumb,
	TONES,
	type Tone,
	toast,
	useAction,
} from "./ui.tsx";

const LOOKS: Record<string, { icon: IconName; tone: Tone }> = {
	chat: { icon: "chat", tone: "sky" },
	light: { icon: "bolt", tone: "lemon" },
	vision: { icon: "eye", tone: "mint" },
	embedding: { icon: "search", tone: "lilac" },
	image: { icon: "paint", tone: "peach" },
	speech: { icon: "mic", tone: "pink" },
	song: { icon: "song", tone: "lilac" },
	cover: { icon: "persona", tone: "lemon" },
	hearing: { icon: "hearing", tone: "sky" },
};

/** 每项任务适合用途是哪些的模型，没有列出的任务用对话模型 */
const FITS: Record<string, Use[]> = {
	embedding: ["embedding"],
	image: ["image"],
	speech: ["speech", "voice"],
	song: ["song"],
	cover: ["cover"],
	hearing: ["hearing", "voice"],
};

const USES: Record<CatalogModel["use"], string> = {
	chat: "对话",
	embedding: "内容检索",
	image: "画图",
	speech: "说话",
	song: "唱歌",
	cover: "翻唱",
	hearing: "听语音",
	voice: "语音",
	other: "其他",
};

/** 还没有模型可用的任务。看图可以用能看图的对话模型，翻唱要另外运行服务，没有也不算缺 */
function missingTasks({ tasks, models, routes }: ModelConfig) {
	const chosen = (task: string) => models.filter((m) => routes[task]?.includes(m.id));
	return tasks.filter(({ id, fallback }) => {
		if (id === "cover" || chosen(id).length > 0) return false;
		const spare = chosen(fallback ?? "");
		return id === "vision" ? !spare.some((m) => m.vision) : spare.length === 0;
	});
}

type Tests = Record<string, { ok: boolean; text: string }>;

/** 画图按张、唱歌按首收费，测试时不会真的去做 */
const tested = (task: Pick<Task, "id">) => task.id !== "image" && task.id !== "song";

const THOUGHTS = {
	shown: "看得到思考的内容",
	hidden: "思考过，但服务商没有给出内容，聊天里只看得到用时",
	none: "这次没有思考",
};
const passed = ({ reply, thinking }: Tested) => (thinking ? `${reply || "有回应"}（${THOUGHTS[thinking]}）` : reply);

export function ModelsPage() {
	const data = useData<ModelConfig>("models");
	const [task, setTask] = useState<Task | null>(null);
	const [tests, setTests] = useState<Tests>({});
	const [detecting, setDetecting] = useState(false);
	const missing = missingTasks(data);
	const usable = data.providers.filter((p) => p.enabled);
	const detect = async (ids: string[]) => {
		setDetecting(true);
		try {
			let left: string[] = [];
			for (const id of ids) {
				left = (await api<Detected>("POST", `providers/${id}/detect`)).missing.map(served);
				if (left.length === 0) break;
			}
			toast(left.length === 0 ? "每一项都有模型了" : `还缺${left.join("、")}，可以再加一个提供它们的来源`);
		} finally {
			setDetecting(false);
			await refresh();
		}
	};
	const testAll = async () => {
		const ids = new Set(Object.entries(data.routes).flatMap(([id, list]) => (tested({ id }) ? list : [])));
		const results = await Promise.all(
			[...ids].map(async (id) => {
				const result = await api<Tested>("POST", `models/${id}/test`).then(
					(found) => ({ ok: true, text: passed(found) }),
					(error) => ({ ok: false, text: error instanceof Error ? error.message : String(error) }),
				);
				setTests((now) => ({ ...now, [id]: result }));
				return result;
			}),
		);
		const failed = results.filter((r) => !r.ok);
		toast(failed.length === 0 ? "都能用。画图和唱歌要收费，没有测" : `${failed.length} 个模型没有通过，打开对应的任务看原因`);
	};
	return (
		<Page title="模型" actions={data.models.length > 0 && <Button onClick={testAll}>测一遍</Button>}>
			<Columns className="lg:grid-cols-[minmax(0,1fr)_22rem] 2xl:grid-cols-[minmax(0,1fr)_26rem]">
				<Column label="任务分配" className="gap-4">
					<Card
						tone="lemon"
						tape
						className="py-3! pr-3!"
						title={
							<span role="status" className="text-[19px]">
								{detecting
									? "正在逐个试用模型，可能要一两分钟"
									: usable.length === 0
										? "先添加一个来源，模型会自动选好"
										: missing.length > 0
											? `${missing.map((t) => t.label).join("、")}还缺模型`
											: "全部配好啦"}
							</span>
						}
						actions={
							usable.length > 0 && (
								<Button
									kind="primary"
									state={detecting ? "busy" : undefined}
									disabled={missing.length === 0 && !detecting}
									onClick={() => detect(usable.map((p) => p.id))}
								>
									自动配好
								</Button>
							)
						}
					/>
					<ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,21rem),1fr))] gap-3.5">
						{data.tasks.map((t, i) => (
							<li key={t.id} className="enter" style={{ "--i": i }}>
								<TaskTile task={t} data={data} tests={tests} onOpen={() => setTask(t)} />
							</li>
						))}
						<li className="enter" style={{ "--i": data.tasks.length }}>
							<WebTile speed={data.speed.search} />
						</li>
					</ul>
				</Column>
				<Column>
					<Sources data={data} onAdded={(id) => detect([id]).catch(report)} />
				</Column>
			</Columns>
			{task && <TaskDialog task={task} data={data} tests={tests} onClose={() => setTask(null)} />}
		</Page>
	);
}

const TILE = "flex h-full w-full flex-col gap-4 rounded-[28px] px-5 pt-4 pb-4.5 text-left";

function TaskTile({ task, data, tests, onOpen }: { task: Task; data: ModelConfig; tests: Tests; onOpen: () => void }) {
	const { icon, tone } = LOOKS[task.id] ?? { icon: "model", tone: "off" };
	const chosen = data.routes[task.id] ?? [];
	const names = chosen.map((id) => data.models.find((m) => m.id === id)?.name ?? id);
	const fallback = data.tasks.find((t) => t.id === task.fallback);
	const missing = missingTasks(data).includes(task);
	const failed = tested(task) && chosen.some((id) => tests[id]?.ok === false);
	const faulty = chosen.some((id) => data.faults[task.id]?.[id] && !(tests[id]?.ok && tested(task)));
	const speed = data.speed[task.id];
	return (
		<button type="button" onClick={onOpen} className={cn(TILE, TONES[tone])}>
			<span className="flex w-full items-center gap-3.5">
				<Icon name={icon} size={52} className="wiggle -my-1" />
				<span className="min-w-0 flex-1">
					<span className="block font-cute text-xl/6.5">{task.label}</span>
					<span className="line-clamp-2 text-mut text-sm">{task.help}</span>
				</span>
				{failed ? (
					<Tag tone="pink">没通过</Tag>
				) : faulty ? (
					<Tag tone="pink">最近失败</Tag>
				) : speed ? (
					<span className="text-mut text-sm">{seconds(speed)}</span>
				) : null}
			</span>
			<span className="flex w-full items-center gap-1.5 text-sm">
				{names.length === 0 && (
					<span className="flex h-9 min-w-0 flex-1 items-center justify-center rounded-[14px] bg-paper/55 px-3 text-mut">
						{missing || !fallback ? "还没有模型" : `和${fallback.label}用同一个`}
					</span>
				)}
				{names.slice(0, 2).map((name, i) => (
					<span key={name} className="contents">
						{i > 0 && <Icon name="next" size={16} />}
						<span
							className={cn(
								"flex h-9 min-w-0 flex-1 items-center justify-center rounded-[14px] px-3",
								i === 0 ? "bg-paper" : "bg-paper/55 text-mut",
							)}
						>
							<span className="truncate">{name}</span>
						</span>
					</span>
				))}
				{names.length > 2 && <span className="text-mut">+{names.length - 2}</span>}
			</span>
		</button>
	);
}

/** 联网不用选模型，在“连接”里设置 */
function WebTile({ speed }: { speed?: number }) {
	const { settings, search_kinds } = useData<Connections>("connections");
	const kind = search_kinds.find((k) => k.id === settings.web.search);
	return (
		<Link to="/connections" className={cn(TILE, TONES.lilac)}>
			<span className="flex w-full items-center gap-3.5">
				<Icon name="web" size={52} className="wiggle -my-1" />
				<span className="min-w-0 flex-1">
					<span className="block font-cute text-xl/6.5">联网</span>
					<span className="line-clamp-2 text-mut text-sm">搜索和读网页，在“连接”里设置</span>
				</span>
				{speed ? <span className="text-mut text-sm">{seconds(speed)}</span> : null}
			</span>
			<span
				className={cn(
					"flex h-9 w-full items-center justify-center rounded-[14px] px-3 text-sm",
					kind ? "bg-paper" : "bg-paper/55 text-mut",
				)}
			>
				<span className="truncate">{kind?.label ?? "没有打开"}</span>
			</span>
		</Link>
	);
}

function TaskDialog({ task, data, tests, onClose }: { task: Task; data: ModelConfig; tests: Tests; onClose: () => void }) {
	const chosen = data.routes[task.id] ?? [];
	const fallback = data.tasks.find((t) => t.id === task.fallback);
	const named = (id: string) => {
		const m = data.models.find((m) => m.id === id);
		return { model: m?.name ?? id, provider: data.providers.find((p) => p.id === m?.provider_id)?.name ?? "" };
	};
	const set = (models: string[]) => change("PUT", `routes/${task.id}`, { models });
	const [adding, setAdding] = useState(false);
	const fits = FITS[task.id] ?? ["chat"];
	const others = data.models.filter((m) => !chosen.includes(m.id));
	const options = (list: Model[], group?: string) =>
		list.map((m) => ({ value: m.id, label: m.name, group: group ?? named(m.id).provider, note: <Cost of={m} /> }));
	return (
		<Dialog title={task.label} onClose={onClose}>
			<Hint>{task.help}。第一个是正在用的，它失败时才依次换后面的，拖动可以调整先后。自己改过之后不会再被自动修改。</Hint>
			{chosen.length === 0 && <p>{fallback ? `现在和${fallback.label}用同一个模型。` : "还没有模型。"}</p>}
			<Sortable label="使用顺序" items={chosen} idOf={(id) => id} nameOf={(id) => named(id).model} onSort={set}>
				{(id, i) => {
					const { model, provider } = named(id);
					const test = tested(task) ? tests[id] : undefined;
					const fault = test ? undefined : data.faults[task.id]?.[id];
					return (
						<>
							<span className="min-w-0 flex-1">
								<span className="wrap-anywhere block">{model}</span>
								<span className="block text-mut text-sm">
									{i === 0 ? "正在用" : "备用"} · {provider}
								</span>
								{test && <span className={cn("wrap-anywhere block text-sm", !test.ok && "text-bad")}>{test.text}</span>}
								{fault && (
									<span className="wrap-anywhere block text-bad text-sm">
										{when(fault.at)} 失败：{fault.error}
									</span>
								)}
							</span>
							<Button kind="plain" icon="close" label={`移除 ${model}`} onClick={() => set(chosen.filter((c) => c !== id))} />
						</>
					);
				}}
			</Sortable>
			<Choice
				label={`${task.label}换用的模型`}
				placeholder={
					adding
						? "正在试一下能不能用…"
						: others.length === 0
							? "没有别的模型了"
							: chosen.length > 0
								? "换一个模型，原来的留作备用"
								: "选一个模型"
				}
				value=""
				onChange={(id) => {
					if (adding) return;
					setAdding(true);
					set([id, ...chosen])
						.catch(report)
						.finally(() => setAdding(false));
				}}
				options={[
					...options(others.filter((m) => fits.includes(m.use))),
					...options(
						others.filter((m) => !fits.includes(m.use)),
						`看起来不适合${task.label}`,
					),
				]}
			/>
		</Dialog>
	);
}

/** 直接显示的服务商数量，其余放进“更多” */
const SHOWN = 3;
const CUSTOM = "kind:";

function Sources({ data, onAdded }: { data: ModelConfig; onAdded: (id: string) => void }) {
	const [chosen, setChosen] = useState("");
	const [editing, setEditing] = useState<Provider | null>(null);
	const [model, setModel] = useState<Partial<Model> | null>(null);
	const provider = data.providers.find((p) => p.id === chosen) ?? data.providers[0];
	const models = data.models.filter((m) => m.provider_id === provider?.id);
	const speaks = speechOnly(data, provider?.id);
	return (
		<div className="flex min-w-0 flex-col gap-4">
			<AddSource data={data} onAdded={onAdded} />
			<List label="已添加的来源">
				{data.providers.map((p) => {
					const count = data.models.filter((m) => m.provider_id === p.id).length;
					const spent = data.spend[p.id] ?? 0;
					return (
						<Item
							key={p.id}
							media={<Die name={p.name} size={42} />}
							title={p.name}
							hint={
								!p.enabled
									? "已停用"
									: p.keys?.some((k) => k.trouble)
										? `${count} 个模型，有密钥用不了`
										: `${count} 个模型${keyCount(p)}${spent > 0 ? "，30 天估算" : ""}`
							}
							end={spent > 0 && <span className="font-cute text-lg">{yuan(spent)}</span>}
							selected={p === provider}
							onClick={() => setChosen(p.id)}
						/>
					);
				})}
			</List>
			{provider && (
				<Card
					key={provider.id}
					tone="off"
					className="gap-2!"
					title={provider.name}
					actions={
						<>
							<Button kind="plain" icon="edit" label={`设置 ${provider.name}`} onClick={() => setEditing(provider)} />
							<Button
								kind="plain"
								icon="add"
								label={`给 ${provider.name} 添加模型`}
								onClick={() => setModel({ provider_id: provider.id })}
							/>
						</>
					}
				>
					<Balance provider={provider} data={data} />
					{provider.twins ? (
						<div className="flex items-center gap-3 rounded-3xl bg-sun/45 py-2 pr-2 pl-4.5">
							<p className="min-w-0 flex-1 text-sm">
								还有 {provider.twins} 个一样的来源，合成一个后，一个密钥用不了会自动换下一个。
							</p>
							<Button
								confirm={`把另外 ${provider.twins} 个一样的来源并进“${provider.name}”？密钥放到一起，重复的模型只留一个，不能撤销。`}
								onClick={() => change("POST", `providers/${provider.id}/merge`)}
							>
								合成一个
							</Button>
						</div>
					) : null}
					{models.length > 0 && (
						<div aria-hidden="true" className="grid grid-cols-[minmax(0,1fr)_4rem_4rem] gap-1.5 text-[13px] text-mut">
							<span>模型</span>
							{speaks ? (
								<span className="col-span-2 text-right">每万字 ¥</span>
							) : (
								<>
									<span className="text-right">输入 ¥</span>
									<span className="text-right">输出 ¥</span>
								</>
							)}
						</div>
					)}
					<Scroll className="-mx-2.5 max-h-80">
						<ul className="flex flex-col gap-1">
							{models.map((m) => (
								<ModelRow key={m.id} model={m} speaks={speaks} onOpen={() => setModel(m)} />
							))}
						</ul>
					</Scroll>
					<Hint>
						{models.length > 0 && speaks
							? "念一万个汉字的估算价格，按 1 美元 = 7 元折算。点开模型可以改。"
							: models.length > 0
								? "每百万 token 的价格，来自社区维护的公开价目表，按 1 美元 = 7 元折算，每天更新；来源没有公开标价时参考其他服务。点开模型可以改。"
								: speaks
									? "还没有模型。点右上角的加号选一个，音色在“人设”页挑。"
									: "还没有模型。"}
					</Hint>
				</Card>
			)}
			{editing && <ProviderDialog value={editing} data={data} onClose={() => setEditing(null)} />}
			{model && <ModelDialog value={model} data={data} onClose={() => setModel(null)} />}
		</div>
	);
}

/** 密钥数量，只有一个时不提 */
const MONEY: Record<string, (amount: number) => string> = {
	CNY: (v) => `¥${v.toFixed(2)}`,
	USD: (v) => `$${v.toFixed(2)}`,
	credit: (v) => `${Math.floor(v).toLocaleString()} 积分`,
};

/** 来源还剩多少额度。服务商没有提供接口时给出查看的页面 */
function Balance({ provider, data }: { provider: Provider; data: ModelConfig }) {
	const path = `providers/${provider.id}/balance`;
	const {
		data: found,
		isPending,
		isError,
	} = useQuery({
		queryKey: [path],
		queryFn: () => api<{ keys: KeyBalance[] }>("GET", path),
		enabled: provider.has_key,
		staleTime: 60_000,
		meta: { quiet: true },
	});
	if (!provider.has_key) return null;
	const source = sourceOf(provider, data.kinds);
	const vendor = data.vendors.find((v) => sourceOf(v, data.kinds) === source);
	const page = vendor?.billing_url || vendor?.key_url;
	const keys = found?.keys ?? [];
	return (
		<dl aria-busy={isPending} className="flex flex-col gap-1.5 rounded-3xl bg-paper px-4.5 py-2.5 text-sm">
			{keys.length === 0 && (
				<div className="flex min-h-7 items-center justify-between gap-3">
					<dt>余额</dt>
					<dd className="text-right text-mut">
						{isPending ? (
							"…"
						) : page ? (
							<a href={page} target="_blank" rel="noreferrer" className="rounded-md underline underline-offset-4">
								{isError ? "暂时查不到，去它的网站看" : "去它的网站看"}
							</a>
						) : isError ? (
							"暂时查不到"
						) : (
							"它不提供查询"
						)}
					</dd>
				</div>
			)}
			{keys.map((k, i) => (
				<div key={k.id} className="flex min-h-7 items-center justify-between gap-3">
					<dt className="shrink-0 tabular-nums">
						{keys.length === 1 ? "余额" : k.tail ? `密钥 …${k.tail}` : `第 ${i + 1} 个密钥`}
					</dt>
					{k.error ? (
						<dd className="line-clamp-2 wrap-anywhere text-right text-bad" title={k.error}>
							没查到：{k.error}
						</dd>
					) : (
						<dd className={cn("text-right font-cute text-lg/7", k.balances.every((b) => b.amount <= 0) && "text-bad")}>
							{k.balances.map((b) => MONEY[b.unit]?.(b.amount) ?? `${b.amount} ${b.unit}`).join("，")}
						</dd>
					)}
				</div>
			))}
		</dl>
	);
}

const keyCount = ({ has_key, keys = [] }: Provider) =>
	keys.length > 1 ? `，${keys.length} 个密钥` : has_key ? "" : "，没有密钥";

function ModelRow({ model, speaks, onOpen }: { model: Model; speaks: boolean; onOpen: () => void }) {
	const unit = unitOf(model.use, speaks);
	return (
		<li>
			<button
				type="button"
				onClick={onOpen}
				title={model.name}
				className="grid h-11 w-full grid-cols-[minmax(0,1fr)_4rem_4rem] items-center gap-1.5 rounded-[14px] px-2.5 text-left text-sm transition-colors hover:bg-paper"
			>
				<span className="flex min-w-0 items-center gap-1.5">
					<span className="truncate">{model.name}</span>
					<Fate of={model} />
					<span className="sr-only">，设置</span>
				</span>
				{unit ? (
					<span className={cn("col-span-2 text-right tabular-nums", !model.price_input && "text-mut")}>
						{!model.price_input
							? "—"
							: unit === UNITS.song
								? `每首 ${yuan(model.price_input / unit.per).slice(1)}`
								: yuan(model.price_input / unit.per).slice(1)}
					</span>
				) : (
					[model.price_input, model.price_output].map((price, i) => (
						<span key={i} className={cn("text-right tabular-nums", !price && "text-mut")}>
							{price ? yuan(price).slice(1) : "—"}
						</span>
					))
				)}
			</button>
		</li>
	);
}

function AddSource({ data, onAdded }: { data: ModelConfig; onAdded: (id: string) => void }) {
	const [chosen, setChosen] = useState(data.vendors[0]?.id ?? "");
	const [key, setKey] = useState("");
	const [address, setAddress] = useState("");
	const [state, run] = useAction();
	const vendor = data.vendors.find((v) => v.id === chosen);
	const kind = data.kinds.find((k) => CUSTOM + k.id === chosen);
	const first = data.vendors.slice(0, SHOWN);
	const elsewhere = !first.some((v) => v.id === chosen);
	// 换服务商时清掉密钥，免得发给另一家
	const adding: Partial<Provider> = {
		kind: vendor?.kind ?? kind?.id,
		base_url: vendor?.base_url ?? tidyAddress(address, kind?.id ?? ""),
	};
	const keys = splitKeys(key).length;
	// 已经有同一个来源时，密钥加进去，不另外添加
	const same = keys > 0 && data.providers.find((p) => plain(p) && sourceOf(p, data.kinds) === sourceOf(adding, data.kinds));
	const pick = (id: string) => {
		setChosen(id);
		setKey("");
	};
	return (
		<form
			className="sheet-dots flex flex-col gap-3 rounded-4xl p-5"
			onSubmit={(e) => {
				e.preventDefault();
				void run(async () => {
					if (same) {
						const { keys: now = [] } = await change<Provider>("PUT", "providers", { ...same, add_keys: key });
						const more = now.length - (same.keys?.length ?? 0);
						toast(more > 0 ? `已经加进“${same.name}”，现在有 ${now.length} 个密钥` : `“${same.name}”里已经有这个密钥了`);
						setKey("");
						setAddress("");
						return;
					}
					const saved = await change<Provider>("PUT", "providers", { ...adding, api_key: key, enabled: true });
					setKey("");
					setAddress("");
					onAdded(saved.id);
				});
			}}
		>
			<h2 className="font-cute text-[22px]/7.5">添加来源</h2>
			{/* biome-ignore lint/a11y/useSemanticElements: 一组按钮，不需要 fieldset 的样式 */}
			<div role="group" aria-label="服务商" className="relative grid grid-cols-2 gap-1.5 font-cute text-base">
				<Thumb className="rounded-2xl bg-sun" />
				{first.map((v) => (
					<button
						key={v.id}
						type="button"
						aria-pressed={v.id === chosen}
						onClick={() => pick(v.id)}
						className="relative h-11 truncate rounded-2xl px-1.5 transition-colors not-aria-pressed:hover:bg-paper aria-pressed:text-plum"
					>
						{v.label}
					</button>
				))}
				<div
					data-on={elsewhere}
					className="relative [&>button]:h-11 [&>button]:justify-center [&>button]:gap-1 [&>button]:rounded-2xl [&>button]:bg-transparent [&>button]:px-1.5 data-[on=true]:[&>button]:text-plum"
				>
					<Choice
						label="更多服务商"
						placeholder="更多"
						value={elsewhere ? chosen : ""}
						onChange={pick}
						options={[
							...data.vendors.slice(SHOWN).map((v) => ({ value: v.id, label: v.label })),
							...data.kinds.map((k) => ({ value: CUSTOM + k.id, label: k.label, group: "其他服务，自己填写地址" })),
						]}
					/>
				</div>
			</div>
			{kind && (
				<Text
					type="text"
					inputMode="url"
					aria-label="接口地址"
					required={!kind.default_base_url}
					placeholder={kind.default_base_url ?? "接口地址，https://"}
					value={address}
					onChange={setAddress}
				/>
			)}
			<div className="field flex items-center gap-1.5 py-1.75 pr-2 pl-4.5">
				<input
					type="password"
					autoComplete="off"
					aria-label="密钥"
					required={Boolean(vendor?.key_url)}
					placeholder={vendor && !vendor.key_url ? "不需要密钥" : "粘贴密钥"}
					value={key}
					onChange={(e) => setKey(e.currentTarget.value)}
					onPaste={(e) => pasteKeys(e, key, setKey)}
					className="h-11 min-w-0 flex-1 bg-transparent text-base"
				/>
				<Button type="submit" kind="primary" state={state}>
					添加
				</Button>
			</div>
			<p className="min-h-10 text-mut text-sm">
				{(vendor?.note ?? kind?.help) && <span className="block">{vendor?.note ?? kind?.help}</span>}
				{same
					? `已经有“${same.name}”，密钥会加进去，一个用不了时自动换下一个。`
					: `密钥只发给${vendor ? ` ${vendor.label}` : "这个地址"}，加密保存。模型会自动试用并配好。有多个密钥可以一起粘贴。`}
				{vendor?.key_url && (
					<a href={vendor.key_url} target="_blank" rel="noreferrer" className="rounded-md underline underline-offset-4">
						去申请密钥
					</a>
				)}
			</p>
		</form>
	);
}

/** 停用的，或者另外设置过请求头和选项的来源，和新添加的不是同一个 */
const plain = ({ enabled, headers, options }: Provider) => enabled && Object.keys({ ...headers, ...options }).length === 0;

/** 来源的种类和地址 */
const sourceOf = ({ kind, base_url }: Partial<Provider>, kinds: ModelConfig["kinds"]) =>
	`${kind} ${(base_url || kinds.find((k) => k.id === kind)?.default_base_url || "").replace(/\/+$/, "")}`;

const splitKeys = (text: string) => text.split(/\s+/).filter(Boolean);

/** 单行输入框会直接去掉换行，把几个密钥连在一起，粘贴时改用空格隔开 */
function pasteKeys(e: ClipboardEvent<HTMLInputElement>, value: string, onChange: (value: string) => void) {
	const pasted = splitKeys(e.clipboardData.getData("text"));
	if (pasted.length < 2) return;
	e.preventDefault();
	onChange([...splitKeys(value), ...pasted].join(" "));
}

const TROUBLES: Record<NonNullable<ProviderKey["trouble"]>, string> = {
	limited: "太频繁或额度用完，过一会儿再用",
	broke: "没有余额了",
	refused: "无效或没有权限",
};

/** 来源的密钥：调整先后、移除已有的，或者再加几个，保存后生效 */
function Keys({ value, onChange }: { value: Provider; onChange: (patch: Partial<Provider>) => void }) {
	const dropped = value.drop_keys ?? [];
	const saved = value.keys ?? [];
	const order = value.key_order ?? [];
	const kept = saved.filter((k) => !dropped.includes(k.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
	const name = (k: ProviderKey) => (k.tail ? `…${k.tail}` : `第 ${saved.indexOf(k) + 1} 个`);
	const added = splitKeys(value.add_keys ?? "").length;
	return (
		<div className="flex flex-col gap-2.5">
			{kept.length > 0 && (
				<Sortable
					label="已保存的密钥"
					items={kept}
					idOf={(k) => k.id}
					nameOf={name}
					onSort={(keys) => onChange({ key_order: keys.map((k) => k.id) })}
				>
					{(k) => (
						<>
							<span className="min-w-0 flex-1">
								<span className="block tabular-nums">{name(k)}</span>
								{k.trouble && <span className="block text-bad text-sm">{TROUBLES[k.trouble]}</span>}
							</span>
							<Button
								kind="plain"
								icon="close"
								label={`移除密钥 ${name(k)}`}
								onClick={() => onChange({ drop_keys: [...dropped, k.id] })}
							/>
						</>
					)}
				</Sortable>
			)}
			<Field
				label={kept.length > 0 ? "再加密钥" : "密钥"}
				help={
					added > 1
						? `会加进 ${added} 个密钥。`
						: "可以一次粘贴多个。平时只用第一个，它限流、没有余额或失效时自动换下一个。加密保存，之后只显示末尾几位。"
				}
			>
				<Text
					type="password"
					value={value.add_keys ?? ""}
					onChange={(add_keys) => onChange({ add_keys })}
					onPaste={(e) => pasteKeys(e, value.add_keys ?? "", (add_keys) => onChange({ add_keys }))}
				/>
			</Field>
		</div>
	);
}

function ProviderDialog({ value, data, onClose }: { value: Provider; data: ModelConfig; onClose: () => void }) {
	const [draft, setDraft] = useState(value);
	const patch = (v: Partial<Provider>) => setDraft((now) => ({ ...now, ...v }));
	const kind = data.kinds.find((k) => k.id === draft.kind);
	return (
		<Dialog
			title={value.name}
			onClose={onClose}
			onSave={() => change("PUT", "providers", draft)}
			actions={
				<Button
					kind="danger"
					icon="trash"
					label="删除来源"
					confirm={`删除“${value.name}”和它的全部模型？`}
					onClick={async () => {
						await change("DELETE", `providers/${value.id}`);
						onClose();
					}}
				/>
			}
		>
			<Check label="启用" value={draft.enabled} onChange={(enabled) => patch({ enabled })} />
			<Keys value={draft} onChange={patch} />
			<Field label="名称">
				<Text value={draft.name} onChange={(name) => patch({ name })} />
			</Field>
			<Advanced>
				<Field label="接口地址" help={kind?.default_base_url ? `留空使用 ${kind.default_base_url}` : kind?.help}>
					<Text value={draft.base_url} onChange={(base_url) => patch({ base_url })} />
				</Field>
				<Field label="种类" help={kind?.help}>
					<Choice
						value={draft.kind}
						onChange={(kind) => patch({ kind })}
						options={data.kinds.map((k) => ({ value: k.id, label: k.label }))}
					/>
				</Field>
				<Field label="附加请求头（JSON）">
					<JsonArea value={draft.headers} onChange={(headers) => patch({ headers: headers as Record<string, string> })} />
				</Field>
				<Field
					label="来源选项（JSON）"
					help="例如 OpenAI 兼容接口可用 max_tokens_field 指定输出上限的字段名，中转服务支持 Responses 接口时可写 api 为 responses 来显示思考。"
				>
					<JsonArea value={draft.options} onChange={(options) => patch({ options })} />
				</Field>
			</Advanced>
		</Dialog>
	);
}

const NO_PRICE = { price_input: 0, price_cached: 0, price_output: 0 };
type Price = typeof NO_PRICE;
const PRICES = [
	["price_input", "输入"],
	["price_cached", "缓存"],
	["price_output", "输出"],
] as const;

/**
 * 不按 token 收费的模型，价格存在 price_input 里，除以 per 得到显示的价格。
 * 说话存的是每百万计费字符的价格，一个汉字算两个字符；唱歌存的是每百万首的价格。
 */
const UNITS = {
	speech: { label: "念一万个汉字", per: 50 },
	song: { label: "唱一首", per: 1_000_000 },
};
type Unit = (typeof UNITS)[keyof typeof UNITS];
const unitOf = (use: string | undefined, speaks?: boolean) =>
	speaks ? UNITS.speech : use === "song" || use === "cover" ? UNITS.song : undefined;

/** 价格。价目表里有时直接显示，不用填写；价格都为 0 表示交给价目表 */
function Prices({
	value,
	listed,
	unit,
	reference,
	pending,
	onChange,
}: {
	value: Partial<Model>;
	listed?: Price;
	/** 价目表里是其他服务的价格 */
	reference?: boolean;
	/** 价目表还在下载 */
	pending?: boolean;
	/** 不按 token 收费 */
	unit?: Unit;
	onChange: (price: Partial<Price>) => void;
}) {
	const known = Boolean(listed && listed.price_input + listed.price_output > 0);
	const own = !value.price_listed && Boolean(value.price_input || value.price_output);
	const [editing, setEditing] = useState(own);
	const price = known && !editing ? listed : value;
	const rows = unit ? ([["price_input", unit.label]] as const) : PRICES;
	const scale = unit?.per ?? 1;
	return (
		<div className="flex flex-col gap-1.5">
			<div className="flex h-9 items-center justify-between gap-3">
				<h3 className="font-cute text-lg/6.5">价格</h3>
				<button
					type="button"
					aria-pressed={editing}
					onClick={() => {
						setEditing(!editing);
						onChange(editing ? NO_PRICE : { ...NO_PRICE, ...(known && pickPrice(listed as Price)) });
					}}
					className="h-9 rounded-[14px] bg-off px-3 font-cute text-[15px] transition-colors hover:bg-lilac"
				>
					{editing ? "用价目表的" : "自己填"}
				</button>
			</div>
			<div className={cn("grid gap-2.5 rounded-3xl bg-off p-3 [--field:var(--paper)]", !unit && "grid-cols-3")}>
				{rows.map(([key, label]) => (
					<div key={key} className="flex min-w-0 flex-col items-center gap-1">
						<span className="text-mut text-sm">{label}</span>
						{editing ? (
							<Decimal
								label={`${label}价格`}
								value={(value[key] ?? 0) / scale}
								onChange={(v) => onChange({ [key]: v * scale })}
							/>
						) : (
							<span className={cn("flex h-11 items-center font-cute text-xl", !price?.[key] && "text-base text-mut")}>
								{price?.[key] ? yuan(price[key] / scale) : key === "price_cached" && price?.price_input ? "同输入" : "—"}
							</span>
						)}
					</div>
				))}
			</div>
			<Hint>
				{unit
					? "费用由服务商扣，这里只是估算，1 美元 = 7 元。"
					: editing
						? "每百万 token 的价格，单位是元。“缓存”是命中缓存的输入，留空时和输入相同。"
						: known
							? reference
								? "每百万 token。来源没有公开标价，这是其他服务最常见的价格，仅供参考。"
								: "每百万 token，来自公开价目表，每天更新。"
							: pending
								? "正在下载价目表，稍等就有价格。"
								: value.model
									? "公开价目表里没有这个模型，费用不计入统计。"
									: "选好模型就会带出来，不用填。"}
			</Hint>
		</div>
	);
}
const pickPrice = ({ price_input, price_cached, price_output }: Price): Price => ({ price_input, price_cached, price_output });

const SOON = 90 * 24 * 60 * 60 * 1000;
const gone = ({ retired }: { retired?: string }) => Boolean(retired && Date.parse(retired) <= Date.now());

/** 用不了或快要下线的模型的标记 */
function Fate({ of: model }: { of: { retired?: string; refused?: string } }) {
	if (model.refused) return <Tag tone="pink">用不了</Tag>;
	if (gone(model)) return <Tag tone="pink">已下线</Tag>;
	if (!model.retired || Date.parse(model.retired) - Date.now() > SOON) return null;
	return <Tag tone="lemon">{model.retired.slice(5)} 下线</Tag>;
}

/** 选模型时显示的能力和价格 */
function Cost({
	of: model,
	unit,
	pending,
}: {
	of: Price & { vision?: boolean; retired?: string; refused?: string };
	unit?: Unit;
	pending?: boolean;
}) {
	const known = model.price_input + model.price_output > 0;
	return (
		<span className="flex shrink-0 flex-row-reverse flex-wrap items-center justify-end gap-2 text-sm tabular-nums @md:flex-row">
			<Fate of={model} />
			{model.vision && <Tag tone="sky">看图</Tag>}
			<span className={cn(!known && "text-mut")}>
				{known
					? unit
						? unit === UNITS.song
							? `每首 ${yuan(model.price_input / unit.per)}`
							: yuan(model.price_input / unit.per)
						: `输入 ${yuan(model.price_input)}，输出 ${yuan(model.price_output)}`
					: pending
						? "…"
						: "没有标价"}
			</span>
		</span>
	);
}

/** 来源是不是只提供语音合成 */
const speechOnly = ({ providers, kinds }: ModelConfig, provider?: string) =>
	Boolean(kinds.find((k) => k.id === providers.find((p) => p.id === provider)?.kind)?.speech_only);

function ModelDialog({ value, data: config, onClose }: { value: Partial<Model>; data: ModelConfig; onClose: () => void }) {
	const [draft, setDraft] = useState(value);
	// 不能列出模型的来源仍可手动填写
	const path = `providers/${value.provider_id}/catalog`;
	const { data } = useQuery({
		queryKey: [path],
		queryFn: () => api<{ models: CatalogModel[] | null; pricing: boolean }>("GET", path),
		// 价目表第一次下载要一会儿，下好之后价格才出来
		refetchInterval: ({ state }) => (state.data?.pricing ? 5_000 : false),
		meta: { quiet: true },
	});
	const catalog = data?.models ?? [];
	const patch = (v: Partial<Model>) => setDraft((now) => ({ ...now, ...v }));
	const listed = catalog.find((m) => m.id === draft.model);
	const use = listed?.use ?? (draft.model === value.model ? value.use : undefined);
	const speaking = config.routes.speech ?? [];
	const speaks = speechOnly(config, value.provider_id);
	const leading = Boolean(value.id) && speaking[0] === value.id;
	const [lead, setLead] = useState(speaks && !value.id);
	const talks =
		!use || use === "chat" || ["chat", "light", "vision"].some((t) => value.id && config.routes[t]?.includes(value.id));
	return (
		<Dialog
			title={value.id ? (value.name ?? "") : "添加模型"}
			onClose={onClose}
			onSave={async () => {
				const saved = await change<Model>("PUT", "models", draft).catch((error) => {
					// 试用没有通过的会在列表里标出来
					void refresh();
					throw error;
				});
				if (speaks) {
					// 后面试说没有通过时弹窗还开着，再保存要改这一个，不能又添加一次
					setDraft(saved);
					if (leading || (!lead && value.id)) return;
					const others = speaking.filter((id) => id !== saved.id);
					await change("PUT", "routes/speech", { models: lead ? [saved.id, ...others] : [...others, saved.id] });
					if (lead) toast("以后就用它说话。音色在“人设”页挑，可以试听");
					return;
				}
				const use = catalog.find((m) => m.id === saved.model)?.use ?? "chat";
				if (!draft.id && use === "chat" && !config.routes.chat?.length) {
					await change("PUT", "routes/chat", { models: [saved.id] });
				}
			}}
			actions={
				value.id && (
					<>
						<Button
							kind="danger"
							icon="trash"
							label="删除模型"
							confirm={`删除模型“${value.name}”？`}
							onClick={async () => {
								await change("DELETE", `models/${value.id}`);
								onClose();
							}}
						/>
						<Button
							onClick={async () => {
								const found = await api<Tested>("POST", `models/${value.id}/test`);
								toast(`能用：${passed(found)}`);
								await refresh();
							}}
						>
							测一下
						</Button>
					</>
				)
			}
		>
			<Field
				label="模型标识"
				help={
					speaks
						? "这里选的是合成声音的模型，不是音色。音色在“人设”页挑。"
						: catalog.length > 0
							? `可以从来源提供的 ${catalog.length} 个模型里选。价格按每百万 token 算。`
							: "填写服务商文档里的模型名称。"
				}
			>
				<Combo
					required
					value={draft.model ?? ""}
					onChange={(model) =>
						// 价格留空，由价目表填写
						patch({
							model,
							vision: catalog.find((m) => m.id === model)?.vision ?? draft.vision,
							thinking: supported(draft.thinking, catalog.find((m) => m.id === model)?.levels),
							...NO_PRICE,
						})
					}
					options={Object.entries(USES).flatMap(([id, group]) =>
						catalog
							.filter((m) => m.use === id)
							.sort((a, b) => Number(Boolean(a.refused) || gone(a)) - Number(Boolean(b.refused) || gone(b)))
							.map((m) => ({
								value: m.id,
								label: m.id,
								group,
								note: <Cost of={m} unit={unitOf(m.use, speaks)} pending={data?.pricing} />,
							})),
					)}
				/>
			</Field>
			{speaks ? (
				<div className="flex flex-col gap-1.5">
					{!leading && <Check label="说话时先用它" value={lead} onChange={setLead} />}
					<Hint>
						{leading
							? "现在说话先用它。"
							: !lead && value.id
								? "只改设置，说话的先后不变。"
								: speaking.length === 0
									? "保存时会说一句“你好”试一下。"
									: lead
										? "原来的模型留着，它失败时接着用。保存时会说一句“你好”试一下。"
										: "排在最后，前面的都失败时才用它。保存时会说一句“你好”试一下。"}
					</Hint>
					<div className="mt-3">
						<Prices
							key={draft.model}
							unit={UNITS.speech}
							value={draft}
							listed={listed ?? catalog.find((m) => m.use === "speech")}
							onChange={patch}
						/>
					</div>
				</div>
			) : (
				<>
					{/* 用不到时只变灰，换模型时弹窗大小不变 */}
					<div inert={!talks} className={cn("flex flex-col gap-4.5 transition-opacity", !talks && "opacity-35")}>
						<Check label="看得懂图片" value={draft.vision ?? false} onChange={(vision) => patch({ vision })} />
						<Thinking
							value={draft.thinking ?? ""}
							levels={listed?.levels ?? (draft.model === value.model ? value.levels : undefined)}
							onChange={(thinking) => patch({ thinking })}
						/>
					</div>
					<Prices
						key={draft.model}
						unit={unitOf(use)}
						value={draft}
						reference={listed?.price_reference}
						pending={data?.pricing}
						listed={listed ?? (draft.model === value.model && value.price_listed ? (value as Model) : undefined)}
						onChange={patch}
					/>
				</>
			)}
			<Advanced>
				<Field label="显示名称">
					<Text value={draft.name ?? ""} placeholder={draft.model} onChange={(name) => patch({ name })} />
				</Field>
				<Count
					label="单次最多输出"
					help="token 数"
					step={1000}
					zero="默认"
					value={draft.max_tokens ?? 0}
					onChange={(max_tokens) => patch({ max_tokens })}
				/>
				<Field label="附加参数（JSON）" help='合并进请求体，例如 {"temperature": 0.8}。'>
					<JsonArea value={draft.extra} onChange={(extra) => patch({ extra })} />
				</Field>
			</Advanced>
		</Dialog>
	);
}
