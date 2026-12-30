import type { LucideIcon } from "lucide-react";

/** 加在右上角的一个动作，例如转发。 */
export interface ImagePreviewAction {
	label: string;
	icon: LucideIcon;
	/** 收到当前图片的序号。打开的弹窗要盖在预览上面，期间键盘归弹窗。 */
	onSelect: (index: number) => void;
}

/**
 * 全屏查看图片组。
 *
 * @remarks 鼠标拖动与触摸轻扫可循环切图，放大后拖动平移。双指捏合以指间为中心缩放，双击放大或还原，
 * 未放大时上下拖动可以关闭。快捷键：`+` `-` 缩放，`0` 还原，`r` 旋转，`h` 左右镜像，方向键切图。
 * 阅读场景滚轮直接关闭，图片检查场景滚轮缩放；工具栏与缩略图保留自身交互。
 */
export interface ImagePreviewProps {
	open: boolean;
	onClose: () => void;
	images: string[];
	/** 与 images 一一对应的替代文本，缺省回退「预览图片 n」。 */
	alts?: string[];
	/**
	 * 与 images 一一对应的加载占位和底部导航图。
	 * 原图尺寸未知时按触发图比例预留视口显示盒，解码完成后在同一几何盒内替换。
	 */
	thumbnails?: string[];
	currentIndex?: number;
	/** close 用于快速预览后返回正文；zoom 用于图库与素材检查，滚轮不关闭。 */
	wheelAction?: "close" | "zoom";
	/** 多张图时打开就显示底部的缩略图列表，默认收起。 */
	defaultListVisible?: boolean;
	/** 加在预览层上，挂到 `document.body` 后仍要沿用所在页面配色时使用。 */
	className?: string;
	action?: ImagePreviewAction;
	onIndexChange?: (index: number) => void;
	/** 触发预览的原始图片元素，用于计算入场与收回位置。 */
	triggerElement?: HTMLElement | null;
	/**
	 * 触发元素的位置快照，触发元素可能卸载时可传入。
	 * 用于首图入场；切图后优先收回到当前图片对应的页面元素。
	 */
	triggerRect?: DOMRect | null;
	/** 退出动画播放完成回调（关闭动画结束后触发，调用方可据此清理数据） */
	onExitComplete?: () => void;
	/**
	 * 本次打开的首图原始像素尺寸，可直接确定入场目标盒。
	 * 不传时读取原图尺寸，不从缩略图尺寸或 URL 参数推断。
	 */
	initialNaturalSize?: { w: number; h: number } | null;
	/**
	 * 挂载点，省略时挂到 `document.body` 并铺满视口。
	 *
	 * @remarks 传入容器时预览铺满该容器、按容器尺寸适配图片，不锁页面滚动也不启用模态焦点限制；
	 * 容器需要是定位元素。
	 */
	container?: HTMLElement | null;
}
