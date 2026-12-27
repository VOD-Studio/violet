import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, waitFor } from "@testing-library/react";
import type { KizunaCard } from "@violetjs/kizuna";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "../../model/types";
import { FederationCard } from "../FederationCard";

const mocks = vi.hoisted(() => ({
	siteAdmin: true,
	submit: vi.fn(),
	change: vi.fn(),
}));

vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: () => mocks.siteAdmin,
}));
vi.mock("../../api/federation", () => ({
	federationSettingsKey: ["settings"],
	fetchFederationSettings: async () => ({ address: "me@site-a.example" }),
	submitFederationAction: mocks.submit,
	changeFederationCard: mocks.change,
}));

const message = (result?: NonNullable<ChatMessage["card"]>["content"]["result"]): ChatMessage => ({
	id: "m1",
	conversation_id: "r1",
	sender: { id: "bot", username: "bot", display_name: "莫芙", avatar_url: "" },
	type: "text",
	content: "[卡片] 允许莫芙在本群撤回消息？",
	reactions: [],
	is_deleted: false,
	created_at: "2026-01-01T00:00:00Z",
	card: {
		bot: "bot@site-b.example",
		people: {
			"bot@site-b.example": { name: "莫芙" },
			"asker@site-b.example": { name: "小夏" },
		},
		content: {
			version: 1,
			kind: "grant",
			title: "允许莫芙在本群撤回消息？",
			blocks: [
				{
					type: "checks",
					id: "functions",
					options: [{ id: "message.redact", text: "撤回消息" }],
					value: ["message.redact"],
				},
			],
			actions: [
				{ id: "reject", text: "不授权" },
				{ id: "approve", text: "授予权限" },
			],
			answerers: { site_admin: "site-a.example" },
			requested_by: "asker@site-b.example",
			expires_at: "2999-01-01T00:00:00Z",
			...(result && { result }),
		},
	},
});

async function show(value: ChatMessage, readOnly = false) {
	const { container } = render(
		<QueryClientProvider client={new QueryClient()}>
			<FederationCard message={value} readOnly={readOnly} />
		</QueryClientProvider>,
	);
	const element = container.querySelector("kizuna-card") as KizunaCard;
	if (!readOnly) await waitFor(() => expect(element.viewer?.user).toBe("me@site-a.example"));
	return element;
}

const button = (element: KizunaCard, label: string) =>
	[...(element.shadowRoot?.querySelectorAll("button") ?? [])].find(
		(item) => item.textContent === label,
	);

beforeEach(() => {
	mocks.siteAdmin = true;
	mocks.submit.mockReset().mockResolvedValue({ accepted: true });
	mocks.change.mockReset().mockResolvedValue({ accepted: true });
});
afterEach(cleanup);

describe("FederationCard", () => {
	it("站长看到名字并能同意", async () => {
		const element = await show(message());
		expect(element.shadowRoot?.textContent).toContain("莫芙");
		expect(element.answerable).toBe(true);
		button(element, "授予权限")?.click();
		expect(mocks.submit).toHaveBeenCalledWith(
			"r1",
			{
				kind: "card",
				target_id: "m1",
				answer: { action: "approve", values: { functions: ["message.redact"] } },
			},
			expect.any(String),
		);
	});

	it("提交失败时在卡片里说明原因", async () => {
		mocks.submit.mockRejectedValue(new Error("网络断开了"));
		const element = await show(message());
		button(element, "授予权限")?.click();
		await waitFor(() => expect(element.shadowRoot?.textContent).toContain("网络断开了"));
	});

	it("普通成员与已停用联邦的房间没有按钮", async () => {
		mocks.siteAdmin = false;
		const member = await show(message());
		expect(member.answerable).toBe(false);
		expect(button(member, "授予权限")).toBeUndefined();
		cleanup();
		mocks.siteAdmin = true;
		const archived = await show(message(), true);
		expect(button(archived, "授予权限")).toBeUndefined();
	});

	it("站长可以收回已同意的权限", async () => {
		const element = await show(
			message({
				status: "approved",
				answered_by: "me@site-a.example",
				values: { functions: ["message.redact"] },
			}),
		);
		button(element, "收回权限")?.click();
		expect(mocks.change).toHaveBeenCalledWith("r1", "m1", "revoke");
	});
});
