import { tokenizeLinks } from "@shared/lib/linkify";

/** Twitter/X 标准短推文权重阈值（280 英文 / 140 汉字）；时间线超过此值折叠。 */
export const STANDARD_TWEET_WEIGHT = 280;

/** Twitter/X 长推文权重上限。 */
export const MAX_TWEET_WEIGHT = 25000;

/** 原始字符安全上限，对齐后端聚合根不变量。 */
export const MAX_TWEET_RAW_RUNES = 50000;

/** 每条识别到的 URL 固定计重（对齐 Twitter t.co 23 字符）。 */
export const TWEET_URL_WEIGHT = 23;

/** 标准 Emoji 与本站自定义表情占位符的固定权重。 */
export const TWEET_EMOJI_WEIGHT = 2;

const CUSTOM_EMOJI_TOKEN =
	/\[[^[\]\r\n:]{1,64}:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\]/g;

/** 时间线正文默认最大展示行数。 */
const TIMELINE_COLLAPSE_LINES = 6;

/**
 * 按 Twitter/X 权重规则计算推文正文长度（先 trim 首尾空白）。
 *
 * 与后端 `domain/tweet.WeightedLength` 保持一致：URL 固定计 23、自定义表情占位符计 2、
 * 拉丁/ASCII 区间计 1、CJK/全角/Emoji 等其余字符计 2。
 */
export function countTweetWeight(content: string): number {
	const trimmed = content.trim();
	if (!trimmed) return 0;

	const links = tokenizeLinks(trimmed);
	let total = 0;
	let cursor = 0;
	for (const link of links) {
		if (link.start > cursor) {
			total += weightedChunk(trimmed.slice(cursor, link.start));
		}
		total += TWEET_URL_WEIGHT;
		cursor = link.end;
	}
	if (cursor < trimmed.length) {
		total += weightedChunk(trimmed.slice(cursor));
	}
	return total;
}

/** 判断推文正文是否超出后端允许的最大权重或原始字符上限。 */
export function isTweetOverLimit(content: string): boolean {
	const trimmed = content.trim();
	if (!trimmed) return false;
	return (
		countTweetWeight(trimmed) > MAX_TWEET_WEIGHT || [...trimmed].length > MAX_TWEET_RAW_RUNES
	);
}

/** 判断推文在时间线卡片中是否应默认折叠。 */
export function shouldCollapseTweet(content: string): boolean {
	const trimmed = content.trim();
	if (!trimmed) return false;
	if (countTweetWeight(trimmed) > STANDARD_TWEET_WEIGHT) return true;
	return trimmed.split(/\r?\n/).length > TIMELINE_COLLAPSE_LINES;
}

function weightedChunk(chunk: string): number {
	if (!chunk) return 0;
	CUSTOM_EMOJI_TOKEN.lastIndex = 0;
	let total = 0;
	let cursor = 0;
	let match = CUSTOM_EMOJI_TOKEN.exec(chunk);
	while (match !== null) {
		if (match.index > cursor) {
			total += weightedPlainText(chunk.slice(cursor, match.index));
		}
		total += TWEET_EMOJI_WEIGHT;
		cursor = match.index + match[0].length;
		match = CUSTOM_EMOJI_TOKEN.exec(chunk);
	}
	if (cursor < chunk.length) {
		total += weightedPlainText(chunk.slice(cursor));
	}
	return total;
}

function weightedPlainText(text: string): number {
	const codePoints = Array.from(text, (ch) => ch.codePointAt(0) ?? 0);
	let total = 0;
	let prevEmoji = false;
	let prevKeycapBase = false;
	let usedVS = false;
	let usedSkinTone = false;
	let usedKeycap = false;
	let inTagSeq = false;
	let tagCount = 0;
	for (let i = 0; i < codePoints.length; i++) {
		const cp = codePoints[i] ?? 0;
		if ((cp === 0xfe0e || cp === 0xfe0f) && (prevEmoji || prevKeycapBase) && !usedVS) {
			usedVS = true;
			continue;
		}
		if (cp >= 0x1f3fb && cp <= 0x1f3ff && prevEmoji && !usedSkinTone) {
			usedSkinTone = true;
			continue;
		}
		if (cp === 0x20e3 && prevKeycapBase && !usedKeycap) {
			usedKeycap = true;
			prevEmoji = true;
			continue;
		}
		if (cp >= 0xe0020 && cp <= 0xe007f && inTagSeq) {
			if (cp === 0xe007f) {
				inTagSeq = false;
				continue;
			}
			if (tagCount < 32) {
				tagCount++;
				continue;
			}
			inTagSeq = false;
		}
		if (
			cp === 0x200d &&
			prevEmoji &&
			i + 1 < codePoints.length &&
			isEmojiComponent(codePoints[i + 1] ?? 0)
		) {
			i++;
			prevKeycapBase = false;
			usedVS = false;
			usedSkinTone = false;
			usedKeycap = false;
			inTagSeq = (codePoints[i] ?? 0) === 0x1f3f4;
			tagCount = 0;
			continue;
		}
		if (
			isRegionalIndicator(cp) &&
			i + 1 < codePoints.length &&
			isRegionalIndicator(codePoints[i + 1] ?? 0)
		) {
			total += TWEET_EMOJI_WEIGHT;
			prevEmoji = true;
			prevKeycapBase = false;
			usedVS = false;
			usedSkinTone = false;
			usedKeycap = false;
			inTagSeq = false;
			tagCount = 0;
			i++;
			continue;
		}
		total += codePointWeight(cp);
		prevEmoji = isEmojiComponent(cp);
		prevKeycapBase = isKeycapBase(cp);
		usedVS = false;
		usedSkinTone = false;
		usedKeycap = false;
		inTagSeq = cp === 0x1f3f4;
		tagCount = 0;
	}
	return total;
}

function codePointWeight(cp: number): number {
	if (
		(cp >= 0x0000 && cp <= 0x10ff) ||
		(cp >= 0x2000 && cp <= 0x200d) ||
		(cp >= 0x2010 && cp <= 0x201f) ||
		(cp >= 0x2032 && cp <= 0x2037)
	) {
		return 1;
	}
	return 2;
}

function isRegionalIndicator(cp: number): boolean {
	return cp >= 0x1f1e6 && cp <= 0x1f1ff;
}

function isKeycapBase(cp: number): boolean {
	return (cp >= 0x30 && cp <= 0x39) || cp === 0x23 || cp === 0x2a;
}

function isEmojiComponent(cp: number): boolean {
	if (cp >= 0x1f3fb && cp <= 0x1f3ff) return false;
	return (
		(cp >= 0x1f000 && cp <= 0x1faff) ||
		(cp >= 0x2600 && cp <= 0x27bf) ||
		(cp >= 0x2300 && cp <= 0x23ff) ||
		(cp >= 0x2b00 && cp <= 0x2bff) ||
		(cp >= 0x2194 && cp <= 0x21aa) ||
		(cp >= 0x25aa && cp <= 0x25fe) ||
		cp === 0x203c ||
		cp === 0x2049 ||
		cp === 0x2122 ||
		cp === 0x2139 ||
		cp === 0x2934 ||
		cp === 0x2935 ||
		cp === 0x3030 ||
		cp === 0x303d ||
		cp === 0x3297 ||
		cp === 0x3299
	);
}
