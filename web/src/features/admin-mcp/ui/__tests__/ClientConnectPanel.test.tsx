import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ClientConnectPanel } from "../ClientConnectPanel";

const clipboard = vi.hoisted(() => ({ ok: true }));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("@shared/lib/clipboard", () => ({ copyText: async () => clipboard.ok }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: toastError } }));

describe("ClientConnectPanel", () => {
	afterEach(() => {
		cleanup();
	});

	it("tokenViewable=false 时显示一次性提示横幅，关闭后横幅与命令均恢复占位符", async () => {
		const { rerender } = render(<ClientConnectPanel token="tok_secret" scopes={null} />);
		expect(screen.getByText("令牌已创建，仅此一次完整显示")).toBeTruthy();
		expect(screen.getByDisplayValue("tok_secret")).toBeTruthy();
		expect((await screen.findAllByText(/Bearer tok_secret/)).length).toBeGreaterThan(0);
		fireEvent.click(screen.getByRole("button", { name: "我已保存，关闭提示" }));
		expect(screen.queryByDisplayValue("tok_secret")).toBeNull();
		expect(screen.queryByText(/Bearer tok_secret/)).toBeNull();
		expect((await screen.findAllByText(/<TOKEN>/)).length).toBeGreaterThan(0);

		// A → B → A 切换后重新显示 A 的横幅，不滞留旧 dismiss 状态
		rerender(<ClientConnectPanel token="tok_other" scopes={null} />);
		expect(screen.getByDisplayValue("tok_other")).toBeTruthy();
		rerender(<ClientConnectPanel token="tok_secret" scopes={null} />);
		expect(screen.getByDisplayValue("tok_secret")).toBeTruthy();
	});

	it("tokenViewable=true 时显示可反复查看横幅并支持收起回调", async () => {
		const onDismissToken = vi.fn();
		render(
			<ClientConnectPanel
				token="tok_reusable"
				tokenName="resume"
				tokenViewable
				onDismissToken={onDismissToken}
				scopes={["resumes:read", "resumes:write"]}
			/>,
		);
		expect(screen.getByText("令牌「resume」")).toBeTruthy();
		expect(screen.getByText(/凭据已加密保存/)).toBeTruthy();
		expect(screen.getByDisplayValue("tok_reusable")).toBeTruthy();
		expect((await screen.findAllByText(/Bearer tok_reusable/)).length).toBeGreaterThan(0);
		fireEvent.click(screen.getByRole("button", { name: "收起明文" }));
		expect(onDismissToken).toHaveBeenCalledOnce();
	});

	it("无令牌时配置以 <TOKEN> 占位", async () => {
		render(<ClientConnectPanel token={null} scopes={null} />);
		expect((await screen.findAllByText(/<TOKEN>/)).length).toBeGreaterThan(0);
	});

	it("关闭 server 开关后配置不再包含该 server", async () => {
		render(<ClientConnectPanel token={null} scopes={null} />);
		fireEvent.click(screen.getByRole("button", { name: /抓取/ }));
		expect(
			await screen.findByText(/claude mcp add --transport http violet-posts /),
		).toBeTruthy();
		expect(screen.queryByText(/violet-scraper/)).toBeNull();
	});

	it("按令牌 scope 限定可见 server（无抓取权限则不出现）", async () => {
		render(<ClientConnectPanel token={null} scopes={["posts:read"]} />);
		expect(screen.queryByRole("button", { name: /抓取/ })).toBeNull();
		expect((await screen.findAllByText(/violet-posts/)).length).toBeGreaterThan(0);
		expect(screen.queryByText(/violet-scraper/)).toBeNull();
	});

	it("切换客户端展示对应安装方式（Codex 走环境变量）", async () => {
		render(<ClientConnectPanel token={null} scopes={null} />);
		fireEvent.click(screen.getByRole("radio", { name: "Codex" }));
		expect(
			(await screen.findAllByText(/codex mcp add violet-posts --url/)).length,
		).toBeGreaterThan(0);
		expect((await screen.findAllByText(/bearer-token-env-var/)).length).toBeGreaterThan(0);
	});

	it("Cursor 无令牌时不出 deeplink", () => {
		render(<ClientConnectPanel token={null} scopes={null} />);
		fireEvent.click(screen.getByRole("radio", { name: "Cursor" }));
		expect(screen.queryByText(/安装「文章」到 Cursor/)).toBeNull();
	});

	it("Cursor 有令牌时出 deeplink 按钮", () => {
		render(<ClientConnectPanel token="tok_secret" scopes={null} />);
		fireEvent.click(screen.getByRole("radio", { name: "Cursor" }));
		const link = screen.getByRole("link", { name: /安装「文章」到 Cursor/ });
		expect(link.getAttribute("href")).toContain(
			"cursor://anysphere.cursor-deeplink/mcp/install",
		);
	});

	it("令牌编辑后的权限与明文上下文变化会同步到客户端配置", async () => {
		const { rerender } = render(
			<ClientConnectPanel token="tok_created" scopes={["posts:read", "comments:write"]} />,
		);
		expect(screen.getByDisplayValue("tok_created")).toBeTruthy();
		expect(screen.getByRole("button", { name: /评论/ })).toBeTruthy();

		rerender(<ClientConnectPanel token={null} scopes={["notes:read"]} />);
		expect(screen.queryByDisplayValue("tok_created")).toBeNull();
		expect(screen.queryByRole("button", { name: /评论/ })).toBeNull();
		expect(screen.queryByRole("button", { name: /文章/ })).toBeNull();
		expect(screen.getByRole("button", { name: /笔记/ })).toBeTruthy();
		expect(
			await screen.findByText(/claude mcp add --transport http violet-notes/),
		).toBeTruthy();
		expect(screen.queryByText(/Bearer tok_created/)).toBeNull();
	});

	it("一次性令牌复制失败时提示手动复制，不悄悄吞掉", async () => {
		clipboard.ok = false;
		render(<ClientConnectPanel token="tok_once" scopes={null} />);
		fireEvent.click(screen.getByRole("button", { name: "复制令牌" }));
		await waitFor(() => expect(toastError).toHaveBeenCalledWith("复制失败，请手动选中后复制"));
		clipboard.ok = true;
	});
});
