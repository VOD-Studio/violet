import type { MusicPlaylist, MusicSong } from "@entities/music/model/types";
import { apiGet, apiGetPaged } from "@shared/api/request";
import type { PagedResponse, PageQuery } from "@shared/api/types";

const BASE = "/music";
const READ_OPTIONS = { "axios-retry": { retries: 0 } };

export const getPublicMusicPlaylists = (signal?: AbortSignal): Promise<MusicPlaylist[]> =>
	apiGet<MusicPlaylist[]>(`${BASE}/playlists`, { ...READ_OPTIONS, signal });

export const getPublicPlaylistTracks = (
	id: string,
	query: PageQuery,
	signal?: AbortSignal,
): Promise<PagedResponse<MusicSong>> =>
	apiGetPaged<MusicSong>(`${BASE}/playlists/${encodeURIComponent(id)}/tracks`, {
		...READ_OPTIONS,
		params: query,
		signal,
	});

export const getPublicSong = (id: string, signal?: AbortSignal): Promise<MusicSong> =>
	apiGet<MusicSong>(`${BASE}/songs/${encodeURIComponent(id)}`, { ...READ_OPTIONS, signal });

export const searchPublicSongs = (
	q: string,
	query: PageQuery = { page: 1, limit: 20 },
	signal?: AbortSignal,
): Promise<PagedResponse<MusicSong>> =>
	apiGetPaged<MusicSong>(`${BASE}/songs/search`, {
		...READ_OPTIONS,
		params: { ...query, q },
		signal,
	});
