/** 佩戴徽章的数量上限;持有数量不限,展示至多三枚。 */
export const MAX_EQUIPPED_BADGES = 3;

/** 公开装饰的目录 ID;空串表示“保持原始聊天样式”。 */
export interface ChatAppearance {
	/** 空串移除圆形头像框。 */
	avatar_frame_id: string;
	/** 空串移除右下角小挂件。 */
	avatar_charm_id: string;
	/** 空串恢复既有的收发双方气泡配色。 */
	bubble_theme_id: string;
	/** 佩戴的徽章 ID,按展示顺序;只含已授予项。 */
	badge_ids: string[];
}

/** 只有本人(已登录)的端点才返回 revision。 */
export interface ChatAppearanceState extends ChatAppearance {
	/** 服务端返回的乐观锁版本号;零表示还没有偏好行。 */
	revision: number;
}

/** 本应用素材目录中登记的安全图片。 */
export interface AppearanceAsset {
	/** 服务端白名单接受的稳定 ID。 */
	id: string;
	/** 选择器里展示的可读名称。 */
	name: string;
	/** 同源静态资源,绝不是用户提供的 URL。 */
	image: string;
}

/** 头像框围绕原头像的尺寸标定。 */
export interface AvatarFrameAsset extends AppearanceAsset {
	/** 相对头像本体的固定放大比;不改变头像的布局盒。 */
	scale: number;
}

/** 一种气泡：同样的水形，换颜色，贴图款在外角上多一个装饰。 */
export interface BubbleTheme {
	id: string;
	name: string;
	/** 水的颜色；省略时跟着湖面走，深浅色各有一套。 */
	fill?: string;
	/** 在这个底色上看得清的字色。 */
	ink?: string;
	/** 落在第一条外角上的小图。 */
	ornament?: string;
}
