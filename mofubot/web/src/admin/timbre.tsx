import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { api, type Model, type ModelConfig, type Persona, type Voice } from "./api.ts";
import { served, servedIn } from "./i18n.ts";
import { useData } from "./query.ts";
import { Area, Button, Card, Combo, Field, Hint } from "./ui.tsx";
import { MakeVoice } from "./voices.tsx";

/** 音色里由服务端写好的说明 */
const WRITTEN = new Set(["note", "group"]);
const GENDER = { female: "女声", male: "男声", neutral: "中性" };

type Editing = { value: Persona; onChange: (patch: Partial<Persona>) => void };

/** 人设的声线：一段描述，以及它在每个语音模型上的音色 */
export function Timbre({ value, onChange }: Editing) {
	const { kinds, models, providers, routes } = useData<ModelConfig>("models");
	const speaking = (routes.speech ?? []).flatMap((id) => models.find((m) => m.id === id) ?? []);
	const [making, setMaking] = useState(false);
	const kindOf = (m: Model) => providers.find((p) => p.id === m.provider_id)?.kind ?? "";
	// 做好的音色只有能做音色的来源会用
	const makers = speaking.filter((m) => kinds.find((k) => k.id === kindOf(m))?.makes_voices);
	return (
		<Card
			tone="mint"
			title="声线"
			actions={
				makers.length > 0 && (
					<Button icon="mic" onClick={() => setMaking(true)}>
						做一个音色
					</Button>
				)
			}
			hint="试听会说见面第一句，按语音模型的价格收费。"
		>
			<Field label="声音和语气" help="听起来的年纪、音色、语速，高兴或难过时怎么变。语音模型支持时会照着说。">
				<Area rows={2} value={value.voice ?? ""} onChange={(voice) => onChange({ voice })} />
			</Field>
			{speaking.map((m) => (
				<ModelVoice key={m.id} model={m} kind={kindOf(m)} value={value} onChange={onChange} />
			))}
			{speaking.length === 0 && (
				<Hint>
					还没有能说话的模型。先到
					<Link to="/models" className="rounded-md underline underline-offset-4">
						模型
					</Link>
					页添加一个，再回来选音色和试听。
				</Hint>
			)}
			{making && (
				<MakeVoice
					persona={value}
					onClose={() => setMaking(false)}
					onMade={({ id }) =>
						onChange({ voice_ids: { ...value.voice_ids, ...Object.fromEntries(makers.map((m) => [m.id, id])) } })
					}
				/>
			)}
		</Card>
	);
}

const TONE = { female: "pink", male: "sky", neutral: "off" } as const;
const facetOf = (voice?: Voice) => (voice?.gender ? { facet: GENDER[voice.gender], tone: TONE[voice.gender] } : {});

/** 没有选音色时服务端会按人设自动用哪个。停下输入后才去问 */
function useMatch(model: string, { name, voice, identity }: Persona, enabled: boolean) {
	const like = JSON.stringify({ name, voice, identity });
	const [settled, setSettled] = useState(like);
	useEffect(() => {
		const timer = setTimeout(() => setSettled(like), 600);
		return () => clearTimeout(timer);
	}, [like]);
	const path = `models/${model}/voice-match`;
	const { data } = useQuery({
		queryKey: [path, settled],
		queryFn: () => api<{ voice: Voice | null }>("POST", path, JSON.parse(settled)),
		enabled,
		placeholderData: (before) => before,
		meta: { quiet: true },
	});
	return enabled ? data?.voice : undefined;
}

/** 在一个语音模型上的音色。来源不能列出音色时直接填写 */
function ModelVoice({ model, kind, value, onChange }: Editing & { model: Model; kind: string }) {
	const path = `models/${model.id}/voices`;
	const { data: voices = [], error } = useQuery({
		queryKey: [path],
		queryFn: () => api<{ voices: Voice[] }>("GET", path).then((v) => servedIn(v.voices, WRITTEN)),
		meta: { quiet: true },
	});
	const hints = (value.voice_hints ?? []).filter((h) => h.kind === kind);
	const chosen = value.voice_ids?.[model.id] ?? "";
	const match = useMatch(model.id, value, !chosen && !hints[0]);
	const spare = hints[0]?.voice ?? match?.id ?? String(model.extra?.voice ?? "");
	const describe = (id: string) => {
		const known = voices.find((v) => v.id === id);
		const name = hints.find((h) => h.voice === id)?.name || known?.name || id;
		return known?.gender ? `${name}（${GENDER[known.gender]}）` : name;
	};
	const played = useRef<{ of: string; audio: HTMLAudioElement }>(null);
	useEffect(() => () => played.current?.audio.pause(), []);
	const audition = async () => {
		// 内容没有变时重放刚才那段，不重复收费
		const of = JSON.stringify([chosen || spare, value.voice, value.greeting]);
		if (played.current?.of !== of) {
			played.current?.audio.pause();
			const { voice } = await api<{ voice: string }>("POST", "auditions", { model: model.id, persona: { ...value, avatar: "" } });
			played.current = { of, audio: new Audio(voice) };
		}
		const { audio } = played.current;
		audio.currentTime = 0;
		await audio.play().catch((e: unknown) => {
			throw e instanceof DOMException && e.name === "NotAllowedError" ? new Error("浏览器拦下了声音，再点一次就能听到") : e;
		});
	};
	return (
		<Field
			label={`${model.name} 的音色`}
			help={
				<>
					{chosen
						? `现在用的是${describe(chosen)}。`
						: match
							? `没有选，按人设自动用${describe(match.id)}。`
							: spare
								? `没有选，默认用${describe(spare)}。`
								: "没有选，用模型默认的。"}
					{error && `没有读到音色列表，可以直接填写：${served(error.message)}`}
				</>
			}
		>
			<div className="flex items-center gap-2">
				<div className="min-w-0 flex-1">
					<Combo
						value={chosen}
						placeholder={spare ? describe(spare) : "音色名称或编号"}
						onChange={(voice) => onChange({ voice_ids: { ...value.voice_ids, [model.id]: voice.trim() } })}
						options={[
							...hints.map((h) => ({
								value: h.voice,
								label: h.name || h.voice,
								group: "适合它的",
								also: h.voice,
								...facetOf(voices.find((v) => v.id === h.voice)),
							})),
							...voices
								.filter((v) => !hints.some((h) => h.voice === v.id))
								.map((v) => ({
									value: v.id,
									label: v.name || v.id,
									group: v.group ?? "可选的音色",
									also: `${v.id} ${v.note ?? ""} ${facetOf(v).facet ?? ""}`,
									...facetOf(v),
									note: v.note && <span className="text-mut text-sm @md:max-w-3/5">{v.note}</span>,
								})),
						]}
					/>
				</div>
				<Button icon="mic" onClick={audition}>
					试听
				</Button>
			</div>
		</Field>
	);
}
