import type { MusicPlaylist, MusicSong } from "@entities/music/model/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShareMusicDialog } from "../ShareMusicDialog";

const musicApi = vi.hoisted(() => ({
	searchPublicSongs: vi.fn(),
	getPublicSong: vi.fn(),
	getPublicMusicPlaylists: vi.fn(),
	getPublicPlaylistTracks: vi.fn(),
}));

vi.mock("@entities/music/api/client", () => musicApi);

const sampleSong: MusicSong = {
	id: "347230",
	name: "雨の日",
	artists: [{ id: "1", name: "歌手 A" }],
	album: { id: "10", name: "晴天专辑", cover_url: "https://example.com/cover.jpg" },
	duration_ms: 215000,
};

const samplePlaylist: MusicPlaylist = {
	id: "pl-1",
	name: "深夜电台",
	cover_url: "",
	track_count: 1,
	creator: "Violet",
};

function renderDialog(onSelect = vi.fn()) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return {
		onSelect,
		...render(
			<QueryClientProvider client={client}>
				<ShareMusicDialog open onOpenChange={vi.fn()} onSelect={onSelect} />
			</QueryClientProvider>,
		),
	};
}

beforeEach(() => {
	musicApi.searchPublicSongs.mockReset();
	musicApi.getPublicSong.mockReset();
	musicApi.getPublicMusicPlaylists.mockReset();
	musicApi.getPublicPlaylistTracks.mockReset();
});

afterEach(() => cleanup());

describe("ShareMusicDialog", () => {
	it("支持关键词检索歌曲并携带可选附言分享", async () => {
		musicApi.searchPublicSongs.mockResolvedValue({
			data: [sampleSong],
			pagination: { page: 1, limit: 20, total: 1, total_pages: 1 },
		});
		const { onSelect } = renderDialog();

		fireEvent.change(screen.getByLabelText("搜索歌曲或粘贴链接"), {
			target: { value: "雨の日" },
		});
		fireEvent.change(screen.getByLabelText("分享音乐附言"), {
			target: { value: "听听看" },
		});

		const row = await screen.findByRole("button", { name: /雨の日/ });
		fireEvent.click(row);
		expect(onSelect).toHaveBeenCalledWith(sampleSong, "听听看");
	});

	it("粘贴网易云单曲链接时直接解析单曲而不走关键词搜索", async () => {
		musicApi.getPublicSong.mockResolvedValue(sampleSong);
		const { onSelect } = renderDialog();

		fireEvent.change(screen.getByLabelText("搜索歌曲或粘贴链接"), {
			target: { value: "https://music.163.com/#/song?id=347230" },
		});

		await waitFor(() =>
			expect(musicApi.getPublicSong).toHaveBeenCalledWith("347230", expect.anything()),
		);
		expect(musicApi.searchPublicSongs).not.toHaveBeenCalled();

		fireEvent.click(await screen.findByRole("button", { name: /雨の日/ }));
		expect(onSelect).toHaveBeenCalledWith(sampleSong, undefined);
	});

	it("切换到本站歌单后加载歌单曲目并可点选分享", async () => {
		musicApi.getPublicMusicPlaylists.mockResolvedValue([samplePlaylist]);
		musicApi.getPublicPlaylistTracks.mockResolvedValue({
			data: [sampleSong],
			pagination: { page: 1, limit: 50, total: 1, total_pages: 1 },
		});
		const { onSelect } = renderDialog();

		fireEvent.click(screen.getByRole("radio", { name: "本站歌单" }));
		const row = await screen.findByRole("button", { name: /雨の日/ });
		fireEvent.click(row);
		expect(onSelect).toHaveBeenCalledWith(sampleSong, undefined);
	});
});
