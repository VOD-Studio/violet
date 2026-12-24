package voice

import (
	"context"
	"encoding/json"
	"log/slog"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/protocol"
)

// 歌词太短唱不成一段，太长时一首三十秒的歌唱不完。
const minLyrics, maxLyrics = 8, 400

// wantsSinging 匹配可能想听它唱歌的话。
var wantsSinging = regexp.MustCompile(`唱|歌|曲|哼|(?i:\bsing\b|\bsong\b)|歌って`)

// sing 是唱歌工具。没有歌曲模型、次数用完或没有唱成时，改为念出歌词。
func (s *Service) sing(t assistant.Scope, say speaker, songs bool) assistant.Tool {
	return assistant.Tool{
		Name: "mofu_sing", Title: "唱歌", Icon: protocol.IconMusic, Quiet: true, Commits: true,
		Hint: wantsSinging, Settles: true, Alone: true, Regret: "没唱成，等会儿再试试",
		Description: "唱一首歌并作为语音发出去，每次最多一首。对方要你唱歌、哼一段时就用它，不要用分享歌曲代替，也不要只把歌词打出来。歌词要你自己现写，对方点了现成的歌也按那个主题重新写，不照抄。",
		Parameters:  json.RawMessage(`{"type":"object","properties":{"lyrics":{"type":"string","description":"自己写的歌词，4 到 8 句，每句一行，不写段落标记和动作"},"style":{"type":"string","description":"曲风、速度和情绪，例如“轻快的民谣，木吉他”。不要写歌手或歌曲的名字"}},"required":["lyrics"]}`),
		Run: func(ctx context.Context, args json.RawMessage) (string, error) {
			var in llm.Song
			if json.Unmarshal(args, &in) != nil {
				return "", failure("需要 lyrics")
			}
			in.Lyrics, in.Style = strings.TrimSpace(in.Lyrics), strings.TrimSpace(in.Style)
			if n := utf8.RuneCountInString(in.Lyrics); n < minLyrics || n > maxLyrics {
				return "", failure("lyrics 需要 8 到 400 字")
			}
			config, err := s.Settings.Get(ctx, t.SiteID)
			if err != nil {
				return "", err
			}
			if settings.Blocked(in.Lyrics, config.Chat.BlockedWords) {
				return "", failure("歌词含有不能发送的词")
			}
			why := "现在没有能唱歌的模型"
			if songs {
				if why, err = s.compose(ctx, t, in, config); err != nil || why == "" {
					return "已经唱好，会作为语音发出去。没有别的要说就只输出 [语音]，不要把歌词再打一遍", err
				}
			}
			if say == nil {
				return "", failure(why)
			}
			lyrics := []rune(in.Lyrics)
			if _, err := say(ctx, string(lyrics[:min(len(lyrics), maxSpeech)])); err != nil {
				return "", err
			}
			return why + "，所以只把歌词念了一遍发出去，不是唱的。用一句话老实告诉对方这是念的，不要说唱好了", nil
		},
	}
}

// compose 唱一首歌，返回没有唱成的原因，成功时为空。
func (s *Service) compose(ctx context.Context, t assistant.Scope, song llm.Song, config settings.Settings) (string, error) {
	release, ok, err := s.Quota.Reserve(ctx, t.SiteID, models.TaskSong, config.Limits.Songs, config.Today())
	if err != nil {
		return "", err
	}
	if !ok {
		return "今天唱歌的次数已经用完", nil
	}
	defer release()
	if manner := strings.TrimSpace(t.Persona.Voice); manner != "" {
		song.Style = strings.TrimSpace(song.Style + "\nVocals: " + manner)
	}
	sound, err := s.Models.Sing(ctx, models.Call{Task: models.TaskSong, SiteID: t.SiteID}, song)
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	if err != nil {
		slog.Warn("唱歌失败", "site", t.SiteID, "error", err)
		return "这次没有唱成", nil
	}
	t.AddVoice(song.Lyrics, sound.MIME, sound.Data)
	return "", nil
}
