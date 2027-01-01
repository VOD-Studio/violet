import { type ErrorComponentProps, Link, useRouter } from "@tanstack/react-router";
import { WaterButton } from "@violet/ui";
import { LakeNotice } from "./lake-page";

/** 路由出错时代替页面：写出错误本身方便排查，给重试和回首页两个出口。 */
export default function RouteError({ error, reset }: ErrorComponentProps) {
	const router = useRouter();
	const retry = () => {
		reset();
		void router.invalidate();
	};
	return (
		<main className="mx-auto flex min-h-[78vh] max-w-2xl flex-col justify-center px-5 pt-20">
			<LakeNotice
				title="这一页出错了"
				description={
					<span className="wrap-anywhere">
						{error instanceof Error && error.message
							? error.message
							: "没说清楚是什么错，过一会儿再试。"}
					</span>
				}
				action={
					<div className="flex gap-2.5">
						<WaterButton onClick={retry}>再试一次</WaterButton>
						<WaterButton asChild variant="soft">
							<Link to="/">回首页</Link>
						</WaterButton>
					</div>
				}
			/>
		</main>
	);
}
