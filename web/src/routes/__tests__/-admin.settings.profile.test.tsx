import { apiGet, apiPut } from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Route } from "../admin.settings.profile";

vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: () => true,
	useHasAnyPermission: () => true,
	useHasAllPermissions: () => true,
}));
vi.mock("@shared/api/request", () => ({ apiGet: vi.fn(), apiPut: vi.fn() }));
vi.mock("@entities/media/ui/AvatarPicker", () => ({ AvatarPicker: () => <div>头像选择</div> }));

const profile = {
	bio: "",
	avatar_url: "",
	tagline: "写代码",
	profile_role: "",
	profile_location: "",
	available_for: "",
	skills_strong: "",
	skills_learning: "",
	skills_interests: "",
	social_twitter: "",
	social_mastodon: "",
	social_email: "",
	social_rss: "",
	social_bilibili: "",
};

it("博主资料、联系方式与区块在同一页，只提交有改动的那组", async () => {
	vi.mocked(apiGet).mockImplementation((url: string) => {
		if (url.endsWith("/profile")) return Promise.resolve(profile);
		if (url.endsWith("/about")) return Promise.resolve({ about_config: { sections: [] } });
		return Promise.resolve({ releases_repo: "" });
	});
	vi.mocked(apiPut).mockResolvedValue({ ...profile, tagline: "写代码，也写字" });
	const Component = Route.options.component;
	if (!Component) throw new Error("关于页路由缺少页面");
	render(
		<QueryClientProvider client={new QueryClient()}>
			<Component />
		</QueryClientProvider>,
	);
	const tagline = await screen.findByRole("textbox", { name: "一句话标语" });
	await waitFor(() => expect(tagline).toHaveProperty("value", "写代码"));
	expect(screen.getByRole("heading", { name: /^联系方式/ })).toBeTruthy();
	expect(screen.getByRole("heading", { name: "区块" })).toBeTruthy();

	fireEvent.change(tagline, { target: { value: "写代码，也写字" } });
	fireEvent.click(screen.getByRole("button", { name: "保存" }));
	await waitFor(() =>
		expect(apiPut).toHaveBeenCalledWith(
			"/admin/settings/profile",
			expect.objectContaining({ tagline: "写代码，也写字" }),
		),
	);
	expect(apiPut).toHaveBeenCalledTimes(1);
});
