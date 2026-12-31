import { Link } from "@tanstack/react-router";
import { iconProps } from "@violet/ui";
import { ArrowUpRight, BadgeCheck, ShieldCheck } from "lucide-react";
import { type ComponentType, Fragment, type ReactNode } from "react";

/** 页脚站内链接的渲染契约；展品里注入只阻止跳转的实现。 */
export interface SiteFooterLinkProps {
	href: string;
	className?: string;
	children?: ReactNode;
}

/** 默认站内链接：交给 TanStack Router 做客户端跳转。 */
function RouterLink({ href, className, children }: SiteFooterLinkProps) {
	return (
		<Link to={href} className={className}>
			{children}
		</Link>
	);
}

/** 页脚站内链接分组；外链（RSS、GitHub）由 props 决定是否出现。 */
const SECTIONS: { title: string; links: { label: string; href: string }[] }[] = [
	{
		title: "关于",
		links: [
			{ label: "关于本站", href: "/about" },
			{ label: "友链来往", href: "/friends" },
			{ label: "开源项目", href: "/projects" },
		],
	},
	{
		title: "著述",
		links: [
			{ label: "文心长墨", href: "/blog" },
			{ label: "求索札记", href: "/notes" },
			{ label: "莫芙日记", href: "/diary" },
			{ label: "长卷连载", href: "/blog/series" },
			{ label: "光影撷影", href: "/galleries" },
		],
	},
];

const LINK_CLASS = "transition-colors hover:text-foreground";
const BEIAN_LINK_CLASS =
	"group/beian inline-flex items-center gap-1 rounded-xs transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const BEIAN_ICON_CLASS =
	"shrink-0 opacity-65 transition-opacity group-hover/beian:opacity-100 group-focus-visible/beian:opacity-100";
const BEIAN_TEXT_CLASS =
	"tabular-nums underline-offset-4 group-hover/beian:underline group-hover/beian:decoration-muted-foreground/45";
export const DEFAULT_ICP_HREF = "https://beian.miit.gov.cn/";
const DEFAULT_POLICE_BEIAN_HREF = "https://beian.mps.gov.cn/";

/** 从公安联网备案号提取数字编号拼装核验链接；无数字时回退官网首页。 */
export function resolvePoliceBeianHref(beian: string, explicitHref?: string): string {
	const custom = explicitHref?.trim();
	if (custom) return custom;
	const digits = beian.match(/\d+/)?.[0];
	return digits
		? `${DEFAULT_POLICE_BEIAN_HREF}#/query/webSearch?code=${digits}`
		: DEFAULT_POLICE_BEIAN_HREF;
}

export interface SiteFooterProps {
	/** 左上角品牌名，同时是回首页的链接 */
	siteName: string;
	/** 品牌名下的格言 */
	tagline: string;
	/** 版权行里的年份；由调用方给出，展示层不读时钟 */
	year: number;
	/** 底行左侧的站点域名；省略则不显示 */
	domain?: string;
	/** 底行左侧与域名并排展示的 ICP 备案号；省略或为空白时不显示 */
	icpNumber?: string;
	/**
	 * ICP 备案核验外链地址。
	 *
	 * @default https://beian.miit.gov.cn/
	 */
	icpHref?: string;
	/** 底行左侧并排展示的公安联网备案号；省略或为空白时不显示 */
	policeBeian?: string;
	/**
	 * 公安联网备案核验外链地址；省略时自动提取备案号中的数字拼装查询链接。
	 *
	 * @default https://beian.mps.gov.cn/
	 */
	policeBeianHref?: string;
	/** 底行右侧版权文案；省略时为「© 年份 站名. All rights reserved.」 */
	copyright?: string;
	/** 「RSS 订阅」的地址；省略则不显示该项 */
	rssHref?: string;
	/** 「GitHub」外链地址；省略则不显示该项 */
	githubHref?: string;
	/** 季节挂件，渲染在着色主体的上沿；展示层不依赖 features，由接线层注入 */
	ornament?: ReactNode;
	/** 站内链接的渲染组件，默认走路由跳转 */
	LinkComponent?: ComponentType<SiteFooterLinkProps>;
}

/**
 * 站点页脚：上沿 64px 渐入条接着季节着色的主体，左品牌右三组导航，底行域名与版权。
 * 版式按自身容器宽度响应，窄容器里导航落到品牌下方。
 *
 * @param props - 见 {@link SiteFooterProps}
 * @example
 * <SiteFooter siteName="Violet" tagline="一花一叶，皆成文章。" year={2026} />
 */
export function SiteFooter({
	siteName,
	tagline,
	year,
	domain,
	icpNumber,
	icpHref = DEFAULT_ICP_HREF,
	policeBeian,
	policeBeianHref,
	copyright,
	rssHref,
	githubHref,
	ornament,
	LinkComponent = RouterLink,
}: SiteFooterProps) {
	const normalizedDomain = domain?.trim() || undefined;
	const normalizedIcp = icpNumber?.trim() || undefined;
	const normalizedPoliceBeian = policeBeian?.trim() || undefined;

	const metaItems: { key: string; node: ReactNode }[] = [];
	if (normalizedDomain) {
		metaItems.push({ key: "domain", node: <span>{normalizedDomain}</span> });
	}
	if (normalizedIcp) {
		metaItems.push({
			key: "icp",
			node: (
				<a
					href={icpHref}
					target="_blank"
					rel="noopener noreferrer"
					title="工业和信息化部政务服务平台"
					className={BEIAN_LINK_CLASS}
				>
					<ShieldCheck aria-hidden="true" {...iconProps(12, BEIAN_ICON_CLASS)} />
					<span className={BEIAN_TEXT_CLASS}>{normalizedIcp}</span>
				</a>
			),
		});
	}
	if (normalizedPoliceBeian) {
		metaItems.push({
			key: "police-beian",
			node: (
				<a
					href={resolvePoliceBeianHref(normalizedPoliceBeian, policeBeianHref)}
					target="_blank"
					rel="noopener noreferrer"
					title="全国互联网安全管理服务平台"
					className={BEIAN_LINK_CLASS}
				>
					<BadgeCheck aria-hidden="true" {...iconProps(12, BEIAN_ICON_CLASS)} />
					<span className={BEIAN_TEXT_CLASS}>{normalizedPoliceBeian}</span>
				</a>
			),
		});
	}

	return (
		<footer className="@container text-foreground relative z-1 w-full pt-16">
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-[linear-gradient(to_bottom,transparent,color-mix(in_oklab,var(--decoration)_7%,var(--background)))]"
			/>
			<div className="relative bg-[color-mix(in_oklab,var(--decoration)_7%,var(--background))] pt-8 pb-4">
				{ornament}
				<div className="mx-auto max-w-296 px-5 @3xl:px-8">
					<div className="flex flex-col gap-10 @3xl:flex-row @3xl:justify-between @3xl:gap-16">
						<div className="flex max-w-sm flex-col gap-3">
							<LinkComponent
								href="/"
								className="font-mono text-2xl/[1.3] font-bold tracking-wide transition-colors hover:text-primary"
							>
								{siteName}
							</LinkComponent>
							<p className="font-quote text-foreground/85 text-xs/[1.7] italic">
								{tagline}
							</p>
							<p className="text-muted-foreground font-mono text-xs tabular-nums">
								© {year} Powered by Violet.
							</p>
							<div
								role="status"
								className="text-muted-foreground flex items-center gap-2 pt-1 text-[11px]"
							>
								<span
									aria-hidden="true"
									className="bg-success size-1.5 rounded-full ring-3 ring-success/20"
								/>
								站点安静运行中
							</div>
						</div>
						<nav
							aria-label="页脚导航"
							className="grid grid-cols-[repeat(3,max-content)] gap-x-6 @md:gap-x-10 @3xl:gap-x-16"
						>
							{SECTIONS.map((section) => (
								<div key={section.title}>
									<h3 className="text-foreground text-xs font-semibold tracking-[.06em]">
										{section.title}
									</h3>
									<ul className="text-foreground/75 mt-3 flex flex-col gap-2.5 text-xs">
										{section.links.map((link) => (
											<li key={link.href}>
												<LinkComponent
													href={link.href}
													className={LINK_CLASS}
												>
													{link.label}
												</LinkComponent>
											</li>
										))}
									</ul>
								</div>
							))}
							<div>
								<h3 className="text-foreground text-xs font-semibold tracking-[.06em]">
									连接
								</h3>
								<ul className="text-foreground/75 mt-3 flex flex-col gap-2.5 text-xs">
									<li>
										<LinkComponent href="/tweets" className={LINK_CLASS}>
											推文微动态
										</LinkComponent>
									</li>
									{rssHref ? (
										<li>
											<a href={rssHref} className={LINK_CLASS}>
												RSS 订阅
											</a>
										</li>
									) : null}
									{githubHref ? (
										<li>
											<a
												href={githubHref}
												target="_blank"
												rel="noopener noreferrer"
												className={`${LINK_CLASS} inline-flex items-center gap-0.5`}
											>
												GitHub
												<ArrowUpRight
													aria-hidden="true"
													{...iconProps(12, "opacity-60")}
												/>
											</a>
										</li>
									) : null}
								</ul>
							</div>
						</nav>
					</div>
					<div className="text-muted-foreground mt-4 flex flex-col gap-1.5 font-mono text-xs @md:flex-row @md:items-center @md:gap-3">
						{metaItems.length > 0 ? (
							<div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
								{metaItems.map((item, index) => (
									<Fragment key={item.key}>
										{index > 0 ? (
											<span
												aria-hidden="true"
												className="text-muted-foreground/45 select-none"
											>
												·
											</span>
										) : null}
										{item.node}
									</Fragment>
								))}
							</div>
						) : null}
						<p className="tabular-nums @md:ml-auto">
							{copyright ?? `© ${year} ${siteName}. All rights reserved.`}
						</p>
					</div>
				</div>
			</div>
		</footer>
	);
}
