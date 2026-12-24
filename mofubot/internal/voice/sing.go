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

// 哼一句也算唱，太长时对方要等很久。
const minLyrics, maxLyrics = 4, 400

// wantsSinging 匹配可能想听它唱歌的话。
var wantsSinging = regexp.MustCompile(`唱|歌|曲|哼|(?i:\bsing\b|\bsong\b)|歌って`)

// sing 是唱歌工具。都唱不了、次数用完或没有唱成时，改为念出歌词。
func (s *Service) sing(t assistant.Scope, say speaker, voiced, songs bool) assistant.Tool {
	return assistant.Tool{
		Name: "mofu_sing", Title: "唱歌", Icon: protocol.IconMusic, Quiet: true, Commits: true,
		Hint: wantsSinging, Settles: true, Alone: true, Regret: "没唱成，等会儿再试试",
		Description: "唱一首歌并作为语音发出去，每次最多一首。对方要你唱歌、哼一段时就用它，不要用分享歌曲代替，也不要只把歌词打出来。歌词要你自己现写，对方点了现成的歌也按那个主题重新写，不照抄。唱多长看你现在的心情和对方的要求：没精神或闹别扭就只哼一两句，平常唱三四句，心情好、对方想多听时唱六到十句。",
		Parameters:  json.RawMessage(`{"type":"object","properties":{"lyrics":{"type":"string","description":"自己写的歌词，每句一行，一句大约唱五秒，句数按现在的心情定。只写唱出来的词，不写段落标记和动作"},"style":{"type":"string","description":"曲风、速度和此刻的情绪，例如“轻快的民谣，唱得很开心”“慢悠悠的，有点困”。不要写歌手或歌曲的名字"}},"required":["lyrics"]}`),
		Run: func(ctx context.Context, args json.RawMessage) (string, error) {
			var in llm.Song
			if json.Unmarshal(args, &in) != nil {
				return "", failure("需要 lyrics")
			}
			in.Lyrics, in.Style = strings.TrimSpace(in.Lyrics), strings.TrimSpace(in.Style)
			if n := utf8.RuneCountInString(in.Lyrics); n < minLyrics || n > maxLyrics {
				return "", failure("lyrics 需要 4 到 400 字")
			}
			config, err := s.Settings.Get(ctx, t.SiteID)
			if err != nil {
				return "", err
			}
			if settings.Blocked(in.Lyrics, config.Chat.BlockedWords) {
				return "", failure("歌词含有不能发送的词")
			}
			why := "现在没有能唱歌的模型"
			if voiced || songs {
				if why, err = s.perform(ctx, t, in, config, voiced, songs); err != nil || why == "" {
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

// perform 唱一首歌，返回没有唱成的原因，成功时为空。先用人设说话的音色清唱，不行再让音乐模型唱。
func (s *Service) perform(ctx context.Context, t assistant.Scope, song llm.Song, config settings.Settings, voiced, songs bool) (string, error) {
	release, ok, err := s.Quota.Reserve(ctx, t.SiteID, models.TaskSong, config.Limits.Songs, config.Today())
	if err != nil {
		return "", err
	}
	if !ok {
		return "今天唱歌的次数已经用完", nil
	}
	defer release()
	call := models.Call{Task: models.TaskSong, SiteID: t.SiteID}
	var sound *llm.Sound
	if voiced {
		if sound, err = s.Models.SingAs(ctx, call, song, Of(t.Persona)); err != nil {
			slog.Warn("用说话的音色唱歌失败", "site", t.SiteID, "error", err)
		}
	}
	if sound == nil && songs && ctx.Err() == nil {
		composed := song
		if manner := strings.TrimSpace(t.Persona.Voice); manner != "" {
			composed.Style = strings.TrimSpace(song.Style + "\nVocals: " + manner)
		}
		if sound, err = s.Models.Sing(ctx, call, composed); err != nil {
			slog.Warn("唱歌失败", "site", t.SiteID, "error", err)
		}
	}
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	if sound == nil {
		return "这次没有唱成", nil
	}
	t.AddVoice(song.Lyrics, sound.MIME, sound.Data)
	return "", nil
}
