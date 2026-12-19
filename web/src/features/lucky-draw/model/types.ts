/** 抽签最少参与人数。 */
export const MIN_PARTICIPANT_COUNT = 2;

/** 抽签最多参与人数。 */
export const MAX_PARTICIPANT_COUNT = 24;

/** 默认参与人数。 */
export const DEFAULT_PARTICIPANT_COUNT = 8;

/** 抽签模式：单人抽选、互抽配对、轮流翻牌。 */
export type DrawMode = "single" | "pairing" | "flip";

/** 抽签界面视觉风格：极简网格 / 潮玩撕卡包（3D 视差全息卡牌）。 */
export type DrawStyle = "minimal" | "pack";

/** 拆卡包抽卡交互流程：自动演绎 / 手动滑卡抽取（由后台配置）。 */
export type DrawFlow = "auto" | "manual";

/** 内置卡面插画主题包：大模型 AI 娘 / 赛博异世界。 */
export type ArtworkPackId = "ai-girls" | "cyber-world";

/** 单人抽选模式下暗箱的触发策略。 */
export type SingleRigTrigger = "always" | "round";

/** 参与抽签的成员。 */
export interface Participant {
	id: string;
	name: string;
	/** 可选的成员专属正面卡面素材地址（图片或 MP4/WebM 动态视频，留空则从图池轮播）。 */
	cardImageUrl?: string;
	/** 可选的成员专属背面翻转素材地址（图片或 MP4/WebM 循环视频）。 */
	backMediaUrl?: string;
}

/** 翻牌模式下的单条签文。 */
export interface DrawLot {
	id: string;
	label: string;
	/** 高亮展示（如焦点签 / 特别任务），仅作视觉区分。 */
	accent: boolean;
}

/** 隐蔽规则配置（在后台菜单 /admin/draw、隐蔽面板或 URL 参数中配置）。 */
export interface RigConfig {
	enabled: boolean;
	/** 抽选模式：指定必被抽中的成员 ID。 */
	singleTargetId: string;
	/** 抽选模式：每次命中或仅在指定轮次命中。 */
	singleTrigger: SingleRigTrigger;
	/** 抽选模式：当 singleTrigger 为 round 时生效的 1-based 轮次。 */
	singleTriggerRound: number;
	/** 互抽模式：指定谁必抽到谁（抽签者 ID）。 */
	pairFromId: string;
	/** 互抽模式：指定谁必抽到谁（被抽中者 ID）。 */
	pairToId: string;
	/** 翻牌模式：指定必中特定签文的成员 ID。 */
	flipPersonId: string;
	/** 翻牌模式：指定该成员必翻出的签文 ID。 */
	flipLotId: string;
}

/** 持久化到 localStorage 的抽签配置。 */
export interface DrawSettings {
	mode: DrawMode;
	style: DrawStyle;
	/** 拆卡包模式抽卡方式：auto 自动撕包翻卡演绎 / manual 手动划动 3D 翻卡。 */
	drawFlow: DrawFlow;
	/** 内置默认插画主题包（当未上传自定义卡面图池时生效）。 */
	artworkPack: ArtworkPackId;
	/** 自定义卡包封面地址；空串表示使用内置默认封面。 */
	packCoverUrl: string;
	/** 后台上传的自定义公共卡面素材池（支持图片与 MP4/WebM 视频）；非空时优先于内置图包轮播。 */
	customArtworks: string[];
	/** 后台上传的默认背面翻转素材（图片或 MP4/WebM 循环视频）；留空则展示内置角色档案卡背。 */
	defaultBackMediaUrl: string;
	/** 可选的抽卡背景音乐（BGM）音频地址；留空则仅播放程序化拆包音效。 */
	bgmUrl: string;
	/** 抽选模式下是否允许同一个人被重复抽中。 */
	allowRepeatSingle: boolean;
	participants: Participant[];
	lots: DrawLot[];
	rig: RigConfig;
}

/** 单人抽选记录。 */
export interface SingleDrawRecord {
	round: number;
	winnerId: string;
	winnerName: string;
	timestamp: number;
}

/** 互抽配对已揭晓记录。 */
export interface PairingRevealRecord {
	order: number;
	fromId: string;
	fromName: string;
	toId: string;
	toName: string;
}

/** 翻牌模式下的卡槽状态。 */
export interface FlipSlot {
	/** 卡槽序号（0..N-1）。 */
	slotIndex: number;
	/** 当前藏在该卡槽里的签文 ID（未翻开前可被隐蔽交换）。 */
	lotId: string;
	/** 翻开该卡槽的成员 ID，未翻开时为 null。 */
	revealedById: string | null;
	/** 翻开顺序（1..N），未翻开时为 null。 */
	revealOrder: number | null;
}
