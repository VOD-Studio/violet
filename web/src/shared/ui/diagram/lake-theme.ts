/** 图表的湖面配色与 Mermaid 参数；颜色只定义在 styles/lake-palette.css，这里读出来烘焙进 SVG。 */
import { cssColorToHex } from "@shared/lib/css-vars";
import type { MermaidConfig } from "mermaid";

/** 图表配色域。 */
export type DiagramTheme = "light" | "dark";

/** 已解析的颜色，均为六位十六进制。 */
export interface DiagramPalette {
	/** 垫在整张图下面的一块。 */
	panel: string;
	node: string;
	ink: string;
	inkSoft: string;
	line: string;
	/** 判断、激活条这类次要的块。 */
	ask: string;
	deep: string;
	onDeep: string;
	group: string;
	note: string;
	/** 顺着连线流过的光。 */
	glint: string;
	/** 分类色：饼图、导图、甘特的分组。 */
	kinds: readonly (readonly [fill: string, text: string])[];
}

const COLORS = {
	panel: "--prose-soft",
	node: "--lake-sheet",
	ink: "--lake-ink",
	inkSoft: "--lake-ink-soft",
	line: "--diagram-line",
	ask: "--diagram-ask",
	deep: "--lake-deep",
	onDeep: "--lake-on-deep",
	group: "--diagram-group",
	note: "--prose-warn-soft",
	glint: "--diagram-glint",
} as const;
const KINDS = [
	["--lake-deep", "--lake-on-deep"],
	["--diagram-kind-1", "--diagram-on-kind-1"],
	["--diagram-kind-2", "--diagram-on-kind-2"],
	["--diagram-kind-3", "--diagram-on-kind-3"],
	["--diagram-kind-4", "--diagram-on-kind-4"],
	["--diagram-kind-5", "--diagram-on-kind-5"],
] as const;
// 没有样式表的环境（jsdom）读不到颜色，Mermaid 又不接受空值
const MISSING = "#808080";

/** 图表用的颜色和字体。 */
export interface DiagramLook extends DiagramPalette {
	font: string;
}

/**
 * 读出图表的湖面配色和正文字体。
 *
 * @param theme - 要与页面当前的明暗一致：浅色的变量在深色页面里读不到。
 * @remarks 图表也出现在还没换成湖面的页面，所以用自带 `.site-lake` 的探针读，不看图表放在哪里。
 */
export function readDiagramLook(theme: DiagramTheme): DiagramLook {
	const root = document.createElement("div");
	root.hidden = true;
	if (theme === "dark") root.className = "dark";
	const lake = document.createElement("div");
	lake.className = "site-lake";
	root.append(lake);
	const probes = new Map<string, HTMLElement>();
	for (const name of [...Object.values(COLORS), ...KINDS.flat()]) {
		const probe = document.createElement("i");
		probe.style.color = `var(${name})`;
		probes.set(name, probe);
	}
	lake.append(...probes.values());
	document.body.append(root);
	const defined = getComputedStyle(lake);
	const read = (name: string) => {
		const probe = probes.get(name);
		if (!probe || !defined.getPropertyValue(name)) return MISSING;
		return cssColorToHex(getComputedStyle(probe).color) ?? MISSING;
	};
	const colors = Object.fromEntries(
		Object.entries(COLORS).map(([key, name]) => [key, read(name)]),
	) as Record<keyof typeof COLORS, string>;
	const look = {
		...colors,
		kinds: KINDS.map(([fill, text]) => [read(fill), read(text)] as const),
		font: defined.fontFamily || "sans-serif",
	};
	root.remove();
	return look;
}

/** Mermaid 初始化参数：交给它的只有字体、间距和颜色，明暗由 `c` 决定。 */
export function lakeConfig(c: DiagramLook, theme: DiagramTheme): MermaidConfig {
	const { font } = c;
	const kinds = Object.fromEntries(
		c.kinds.flatMap(([fill, text], i) => [
			[`git${i}`, fill],
			[`gitInv${i}`, text],
			[`gitBranchLabel${i}`, text],
			[`cScaleInv${i}`, fill],
			[`pie${i + 1}`, fill],
			[`cScale${i}`, fill],
			[`cScaleLabel${i}`, text],
			[`cScalePeer${i}`, fill],
		]),
	);
	return {
		startOnLoad: false,
		securityLevel: "strict",
		look: "classic",
		htmlLabels: false,
		suppressErrorRendering: true,
		fontFamily: font,
		altFontFamily: font,
		theme: "base",
		themeCSS: `text, tspan { font-family: ${font}; }
.node .label text, .node .label tspan, .mindmap-node text, text.actor > tspan { font-weight: 600; }
.edgeLabel text, .edgeLabel tspan, .messageText, .loopText, .loopText > tspan { font-weight: 500; fill: ${c.inkSoft}; }
.cluster-label text, .cluster-label tspan { font-weight: 600; fill: ${c.inkSoft}; }
.edgeLabel rect.background { fill: none; opacity: 1; }
.node .members-group text, .node .members-group tspan, .node .methods-group text, .node .methods-group tspan { font-weight: 500; }
.erDiagram .attribute-type tspan, .erDiagram .attribute-name tspan, .erDiagram .attribute-keys tspan { font-weight: 500; }
.titleText, .pieTitleText { font-weight: 600; fill: ${c.ink}; }
.taskText, .taskTextOutsideRight, .taskTextOutsideLeft { font-weight: 500; }
.grid .tick text { font-size: 13px; fill: ${c.inkSoft}; }
.legend text, .slice { font-weight: 500; }
.grid .tick line { stroke: ${c.ask}; opacity: 1; }
.activeText0, .activeText1, .activeText2, .activeText3 { fill: ${c.onDeep} !important; }
.critText0, .critText1, .critText2, .critText3 { fill: ${c.kinds[4][1]} !important; }
marker circle[fill="white"] { fill: ${c.panel}; }
.face, .task, .journey-section, circle[class^="actor-"] { stroke: none; }
.task-line { stroke: ${c.line}; }
.eventWrapper { filter: none; }
.section-root circle, .section-root path, .section-root rect { fill: ${c.deep} !important; }
.section-root text, .section-root tspan { fill: ${c.onDeep} !important; }`,
		flowchart: {
			htmlLabels: false,
			nodeSpacing: 44,
			rankSpacing: 54,
			subGraphTitleMargin: { top: 4, bottom: 16 },
			padding: 16,
			diagramPadding: 14,
			useMaxWidth: false,
		},
		state: { useMaxWidth: false },
		class: { useMaxWidth: false },
		er: { useMaxWidth: false },
		pie: { useMaxWidth: false, textPosition: 0.72 },
		mindmap: { useMaxWidth: false, padding: 12 },
		sequence: {
			useMaxWidth: false,
			height: 46,
			width: 128,
			actorMargin: 64,
			messageMargin: 40,
			boxMargin: 12,
			noteMargin: 12,
			actorFontFamily: font,
			messageFontFamily: font,
			noteFontFamily: font,
			actorFontWeight: 600,
			messageFontSize: 15,
			actorFontSize: 16,
			noteFontSize: 15,
		},
		gantt: {
			useWidth: 908, // 920px 正文宽度扣除两侧留白
			useMaxWidth: false,
			fontSize: 14,
			sectionFontSize: 14,
			barHeight: 28,
			barGap: 10,
			topPadding: 64,
			gridLineStartPadding: 44,
		},
		themeVariables: {
			darkMode: theme === "dark",
			fontFamily: font,
			fontSize: "16px",
			background: c.panel,
			primaryColor: c.node,
			primaryTextColor: c.ink,
			primaryBorderColor: c.node,
			secondaryColor: c.ask,
			secondaryTextColor: c.ink,
			secondaryBorderColor: c.ask,
			tertiaryColor: c.group,
			tertiaryTextColor: c.ink,
			tertiaryBorderColor: c.group,
			lineColor: c.line,
			textColor: c.ink,
			titleColor: c.inkSoft,
			mainBkg: c.node,
			nodeBorder: c.node,
			clusterBkg: c.group,
			clusterBorder: c.group,
			edgeLabelBackground: c.panel,
			noteBkgColor: c.note,
			noteBorderColor: c.note,
			noteTextColor: c.ink,
			actorBkg: c.node,
			actorBorder: c.node,
			actorTextColor: c.ink,
			actorLineColor: c.line,
			signalColor: c.line,
			signalTextColor: c.inkSoft,
			labelBoxBkgColor: c.group,
			labelBoxBorderColor: c.group,
			labelTextColor: c.inkSoft,
			loopTextColor: c.inkSoft,
			activationBkgColor: c.ask,
			activationBorderColor: c.ask,
			transitionColor: c.line,
			transitionLabelColor: c.inkSoft,
			labelColor: c.ink,
			stateBkg: c.node,
			stateLabelColor: c.ink,
			specialStateColor: c.deep,
			compositeBackground: c.group,
			compositeTitleBackground: c.group,
			compositeBorder: c.group,
			altBackground: c.group,
			innerEndBackground: c.deep,
			classText: c.ink,
			rowOdd: c.node,
			rowEven: c.node,
			sectionBkgColor: c.group,
			altSectionBkgColor: c.panel,
			sectionBkgColor2: c.group,
			taskBkgColor: c.kinds[1][0],
			taskBorderColor: c.kinds[1][0],
			taskTextColor: c.kinds[1][1],
			taskTextDarkColor: c.ink,
			taskTextLightColor: c.kinds[1][1],
			taskTextOutsideColor: c.ink,
			activeTaskBkgColor: c.deep,
			activeTaskBorderColor: c.deep,
			doneTaskBkgColor: c.kinds[5][0],
			doneTaskBorderColor: c.kinds[5][0],
			critBkgColor: c.kinds[4][0],
			critBorderColor: c.kinds[4][0],
			gridColor: c.line,
			todayLineColor: c.kinds[4][0],
			pieStrokeColor: c.panel,
			pieStrokeWidth: "0px",
			pieOuterStrokeWidth: "0px",
			pieOpacity: "1",
			pieTitleTextSize: "18px",
			pieTitleTextColor: c.ink,
			pieSectionTextSize: "15px",
			pieSectionTextColor: c.onDeep,
			pieLegendTextSize: "15px",
			pieLegendTextColor: c.ink,
			commitLabelColor: c.ink,
			commitLabelBackground: c.group,
			tagLabelColor: c.ink,
			tagLabelBackground: c.node,
			tagLabelBorder: c.node,
			faceColor: c.kinds[3][0],
			...Object.fromEntries(c.kinds.map(([fill], i) => [`actor${i}`, fill])),
			quadrant1Fill: c.ask,
			quadrant2Fill: c.group,
			quadrant3Fill: c.node,
			quadrant4Fill: c.group,
			quadrant1TextFill: c.ink,
			quadrant2TextFill: c.ink,
			quadrant3TextFill: c.ink,
			quadrant4TextFill: c.ink,
			quadrantPointFill: c.deep,
			quadrantPointTextFill: c.ink,
			quadrantXAxisTextFill: c.inkSoft,
			quadrantYAxisTextFill: c.inkSoft,
			quadrantTitleFill: c.ink,
			quadrantInternalBorderStrokeFill: c.panel,
			quadrantExternalBorderStrokeFill: c.panel,
			xyChart: {
				backgroundColor: c.panel,
				titleColor: c.ink,
				xAxisLabelColor: c.inkSoft,
				xAxisTitleColor: c.inkSoft,
				xAxisTickColor: c.line,
				xAxisLineColor: c.line,
				yAxisLabelColor: c.inkSoft,
				yAxisTitleColor: c.inkSoft,
				yAxisTickColor: c.line,
				yAxisLineColor: c.line,
				// 先柱后线，次序与源码里的数据一致
				plotColorPalette: [1, 0, 3, 2, 4, 5].map((i) => c.kinds[i][0]).join(","),
			},
			...kinds,
		},
	};
}
