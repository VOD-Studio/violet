// @vitest-environment node
import { LinkPreviews } from "@entities/link-preview/ui/LinkPreviews";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";

it("服务端直出就按正在读取画，水合时与浏览器的首帧一致", () => {
	const html = renderToString(
		<QueryClientProvider client={new QueryClient()}>
			<LinkPreviews urls={["https://example.com/article"]} />
		</QueryClientProvider>,
	);
	expect(html).toContain("正在读取链接预览");
});
