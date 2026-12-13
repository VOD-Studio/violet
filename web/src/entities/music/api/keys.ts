/** 公开音乐缓存与后台账号、音乐库查询隔离。 */
export const musicKeys = {
	all: ["music"] as const,
	playlists: () => [...musicKeys.all, "playlists"] as const,
	playlistTracks: (id: string, page = 1, limit = 50) =>
		[...musicKeys.all, "playlist-tracks", id, page, limit] as const,
	song: (id: string) => [...musicKeys.all, "song", id] as const,
	searchSongs: (q: string) => [...musicKeys.all, "search-songs", q] as const,
	playback: () => [...musicKeys.all, "playback"] as const,
};
