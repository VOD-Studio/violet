import {
	getPublicMusicPlaylists,
	getPublicPlaylistTracks,
	getPublicSong,
	searchPublicSongs,
} from "@entities/music/api/client";
import { musicKeys } from "@entities/music/api/keys";
import type { MusicSong } from "@entities/music/model/types";
import { useQuery } from "@tanstack/react-query";
import { Input, iconProps, Modal, Segmented } from "@violet/ui";
import { cn } from "cn";
import { Disc3, Loader2, Music2, Search, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { extractNeteaseSongID } from "../lib/chat-links";

type MusicPickerMode = "search" | "playlists";

const PURE_SONG_ID = /^[1-9][0-9]{0,19}$/;

/** 聊天窗口内检索并分享网易云歌曲卡片的弹窗。 */
export interface ShareMusicDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onSelect: (song: MusicSong, caption?: string) => void;
}

function formatDuration(durationMs?: number): string {
	if (!durationMs || durationMs <= 0) return "0:00";
	const seconds = Math.floor(durationMs / 1000);
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function resolveDirectSongID(raw: string): string | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	if (PURE_SONG_ID.test(trimmed)) return trimmed;
	return extractNeteaseSongID(trimmed);
}

function SongRow({ song, onSelect }: { song: MusicSong; onSelect: (song: MusicSong) => void }) {
	const artists = (song.artists ?? [])
		.map((artist) => artist.name)
		.filter(Boolean)
		.join(" / ");
	const albumName = song.album?.name ?? "";
	const subtitle = [artists || "未知歌手", albumName, formatDuration(song.duration_ms)]
		.filter(Boolean)
		.join(" · ");
	return (
		<button
			type="button"
			onClick={() => onSelect(song)}
			className="group flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
		>
			{song.album?.cover_url ? (
				<img
					alt=""
					src={song.album.cover_url}
					loading="lazy"
					className="size-10 shrink-0 rounded-lg object-cover"
				/>
			) : (
				<div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
					<Music2 {...iconProps(18)} />
				</div>
			)}
			<div className="min-w-0 flex-1">
				<p className="truncate text-sm font-medium text-foreground">{song.name}</p>
				<p className="truncate text-xs text-muted-foreground">{subtitle}</p>
			</div>
			<span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
				<Send {...iconProps(12)} />
				分享
			</span>
		</button>
	);
}

function ShareMusicSession({
	onSelect,
}: {
	onSelect: (song: MusicSong, caption?: string) => void;
}) {
	const [mode, setMode] = useState<MusicPickerMode>("search");
	const [queryInput, setQueryInput] = useState("");
	const [debouncedQuery, setDebouncedQuery] = useState("");
	const [caption, setCaption] = useState("");
	const [selectedPlaylistID, setSelectedPlaylistID] = useState<string>("");

	const directSongID = resolveDirectSongID(queryInput);

	useEffect(() => {
		const trimmed = queryInput.trim();
		if (!trimmed || resolveDirectSongID(trimmed)) {
			setDebouncedQuery("");
			return;
		}
		// 减少输入过程中的高频上游检索请求
		const timer = window.setTimeout(() => setDebouncedQuery(trimmed), 280);
		return () => window.clearTimeout(timer);
	}, [queryInput]);

	const directSongQuery = useQuery({
		queryKey: musicKeys.song(directSongID ?? ""),
		queryFn: ({ signal }) => getPublicSong(directSongID ?? "", signal),
		enabled: mode === "search" && directSongID !== null,
		retry: false,
		staleTime: 10 * 60_000,
	});

	const searchQuery = useQuery({
		queryKey: musicKeys.searchSongs(debouncedQuery),
		queryFn: ({ signal }) => searchPublicSongs(debouncedQuery, { page: 1, limit: 20 }, signal),
		enabled: mode === "search" && directSongID === null && debouncedQuery.length > 0,
		retry: false,
		staleTime: 60_000,
	});

	const playlistsQuery = useQuery({
		queryKey: musicKeys.playlists(),
		queryFn: ({ signal }) => getPublicMusicPlaylists(signal),
		enabled: mode === "playlists",
		retry: false,
		staleTime: 5 * 60_000,
	});

	const playlists = playlistsQuery.data ?? [];
	const activePlaylistID = selectedPlaylistID || playlists[0]?.id || "";

	const tracksQuery = useQuery({
		queryKey: musicKeys.playlistTracks(activePlaylistID, 1, 50),
		queryFn: ({ signal }) =>
			getPublicPlaylistTracks(activePlaylistID, { page: 1, limit: 50 }, signal),
		enabled: mode === "playlists" && activePlaylistID.length > 0,
		retry: false,
		staleTime: 5 * 60_000,
	});

	const handlePick = (song: MusicSong) => {
		onSelect(song, caption.trim() || undefined);
	};

	const searchResults = directSongID
		? directSongQuery.data
			? [directSongQuery.data]
			: []
		: (searchQuery.data?.data ?? []);
	const searchLoading = directSongID ? directSongQuery.isLoading : searchQuery.isLoading;
	const searchError = directSongID ? directSongQuery.isError : searchQuery.isError;
	const hasSearchIntent = Boolean(directSongID || debouncedQuery);

	return (
		<div className="flex flex-col gap-3">
			<div className="flex items-center justify-between gap-2">
				<Segmented
					aria-label="音乐来源"
					size="sm"
					value={mode}
					onValueChange={(value) => setMode(value as MusicPickerMode)}
					segments={[
						{ value: "search", label: "搜索歌曲" },
						{ value: "playlists", label: "本站歌单" },
					]}
				/>
			</div>

			{mode === "search" ? (
				<div className="relative">
					<Search
						{...iconProps(
							16,
							"pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground",
						)}
					/>
					<Input
						autoFocus
						value={queryInput}
						onChange={(event) => setQueryInput(event.target.value)}
						placeholder="搜索歌名、歌手，或粘贴网易云歌曲链接 / ID"
						aria-label="搜索歌曲或粘贴链接"
						className="pl-9"
					/>
				</div>
			) : (
				playlists.length > 0 && (
					<div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 py-1">
						{playlists.map((playlist) => {
							const active = playlist.id === activePlaylistID;
							return (
								<button
									key={playlist.id}
									type="button"
									onClick={() => setSelectedPlaylistID(playlist.id)}
									aria-pressed={active}
									className={cn(
										"inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
										active
											? "border-primary bg-primary text-primary-foreground"
											: "border-border bg-card text-foreground hover:bg-muted",
									)}
								>
									<Disc3 {...iconProps(14)} />
									<span className="max-w-36 truncate">{playlist.name}</span>
								</button>
							);
						})}
					</div>
				)
			)}

			<div className="-mx-1 h-72 overflow-y-auto px-1 py-1">
				{mode === "search" ? (
					!hasSearchIntent ? (
						<div className="flex h-full flex-col items-center justify-center gap-1.5 text-center text-sm text-muted-foreground">
							<Music2 {...iconProps(24, "opacity-60")} />
							<p>输入关键词搜索，或直接粘贴网易云单曲链接</p>
						</div>
					) : searchLoading ? (
						<div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
							<Loader2 {...iconProps(16, "animate-spin")} />
							<span>正在检索歌曲…</span>
						</div>
					) : searchError ? (
						<div className="flex h-full items-center justify-center text-sm text-destructive">
							暂时无法获取歌曲信息，请稍后重试
						</div>
					) : searchResults.length === 0 ? (
						<div className="flex h-full items-center justify-center text-sm text-muted-foreground">
							未找到匹配的歌曲
						</div>
					) : (
						<div className="flex flex-col gap-1">
							{searchResults.map((song) => (
								<SongRow key={song.id} song={song} onSelect={handlePick} />
							))}
						</div>
					)
				) : playlistsQuery.isLoading || tracksQuery.isLoading ? (
					<div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
						<Loader2 {...iconProps(16, "animate-spin")} />
						<span>正在加载歌单…</span>
					</div>
				) : playlistsQuery.isError || tracksQuery.isError ? (
					<div className="flex h-full items-center justify-center text-sm text-destructive">
						暂时无法读取本站歌单
					</div>
				) : playlists.length === 0 ? (
					<div className="flex h-full items-center justify-center text-sm text-muted-foreground">
						本站尚未配置公开歌单，可直接切换到「搜索歌曲」
					</div>
				) : (tracksQuery.data?.data ?? []).length === 0 ? (
					<div className="flex h-full items-center justify-center text-sm text-muted-foreground">
						当前歌单暂无曲目
					</div>
				) : (
					<div className="flex flex-col gap-1">
						{(tracksQuery.data?.data ?? []).map((song) => (
							<SongRow key={song.id} song={song} onSelect={handlePick} />
						))}
					</div>
				)}
			</div>

			<div className="border-t border-border pt-3">
				<Input
					value={caption}
					onChange={(event) => setCaption(event.target.value)}
					placeholder="附言（可选，选歌后一并发送）"
					aria-label="分享音乐附言"
					maxLength={200}
				/>
			</div>
		</div>
	);
}

export function ShareMusicDialog({ open, onOpenChange, onSelect }: ShareMusicDialogProps) {
	return (
		<Modal open={open} onOpenChange={onOpenChange} title="分享音乐" size="md">
			{open && <ShareMusicSession onSelect={onSelect} />}
		</Modal>
	);
}
