package voice

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/cover"
	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/songbook"
	"github.com/VOD-Studio/mofubot/protocol"
)

// 哼一句也算唱，太长时对方要等很久。
const minLyrics, maxLyrics = 4, 300

// wantsSinging 匹配可能想听它唱歌的话。
var wantsSinging = regexp.MustCompile(`唱|歌|曲|哼|(?i:\bsing\b|\bsong\b)|歌って`)

// sang 匹配说自己唱过了的话。
var sang = regexp.MustCompile(posted.String() + `|(唱|哼)(好|完)了|(?i:\bi sang\b)|歌ったよ`)

// wait 说明录歌要等多久，换声音做得慢。
const wait = "要几分钟到十几分钟，录好会自动发到这里。"

// maxListed 限制写进工具说明的歌名，更多的点到时再找。
const maxListed, maxNear = 40, 5

// sing 是唱歌工具。歌单里有的直接发成品；都唱不了、次数用完或没有唱成时，改为念出歌词。
func (s *Service) sing(t assistant.Scope, say speaker, list []songbook.Song, songs, orders bool) assistant.Tool {
	able, writes := "", songs || say != nil
	if len(list) > 0 {
		able = "会按原曲唱的有：" + repertoire(list) + "，对方没点歌时先从里面挑。"
	}
	if orders {
		able += "没有列出的歌也照样写进 song，网站有原曲时会去录一段，录好后自动发到这里。"
	}
	switch {
	case writes:
		able += "没有点歌，或者点的歌没有原曲时，自己写 lyrics，曲子会另外谱好；按那个主题现写，不照抄原词。"
	case !orders:
		able += "别的歌你现在唱不了，直说就好。"
	}
	return assistant.Tool{
		Name: "mofu_sing", Title: "唱歌", Icon: protocol.IconMusic, Commits: true,
		Hint: wantsSinging, Claim: sang, Settles: true, Alone: true, Regret: "没唱成，等会儿再试试",
		Description: "用你自己的声音唱一首歌，带伴奏，作为语音发出去，每次最多一首。对方要你唱歌、哼一段时就用它，不要用分享歌曲代替，也不要只把歌词打出来。对方点了歌就把歌名写进 song。" + able + "唱多长看你现在的心情和对方的要求：没精神或闹别扭就只哼一两句，平常唱四句，心情好、对方想多听时唱八到十二句。",
		Parameters:  json.RawMessage(`{"type":"object","properties":{"song":{"type":"string","description":"对方点的歌名，没有点就不填"},"artist":{"type":"string","description":"对方说到的歌手，没说就不填"},"version":{"type":"string","description":"对方要的版本，例如“抖音版”，没说就不填"},"lyrics":{"type":"string","description":"自己写的歌词，每句一行，句数按现在的心情定。只写唱出来的词，不写段落标记和动作。有原曲可唱时不填"},"style":{"type":"string","description":"曲风、速度和此刻的情绪，例如“轻快的民谣，唱得很开心”“慢悠悠的，有点困”。不要写歌手或歌曲的名字"}}}`),
		Run: func(ctx context.Context, args json.RawMessage) (string, error) {
			var in struct {
				Song    string `json:"song"`
				Artist  string `json:"artist"`
				Version string `json:"version"`
				Lyrics  string `json:"lyrics"`
				Style   string `json:"style"`
			}
			if json.Unmarshal(args, &in) != nil {
				return "", failure("参数不对，需要 song 或 lyrics")
			}
			in.Song, in.Lyrics, in.Style = strings.TrimSpace(in.Song), strings.TrimSpace(in.Lyrics), strings.TrimSpace(in.Style)
			if in.Song == "" && in.Lyrics == "" && len(list) > 0 {
				// 没说唱什么时挑唱得最少的，免得总是那一首。
				return s.play(ctx, t, slices.MinFunc(list, func(a, b songbook.Song) int { return a.Uses - b.Uses }), "")
			}
			song, near := songbook.Match(list, in.Song, in.Version)
			if song != nil {
				return s.play(ctx, t, *song, in.Version)
			}
			if orders && in.Song != "" {
				if done, err := s.order(ctx, t, cover.Order{Title: in.Song, Artist: strings.TrimSpace(in.Artist), Version: strings.TrimSpace(in.Version)}); done != "" || err != nil {
					return done, err
				}
			}
			switch {
			case writes:
			case len(list) > 0:
				return "", failure(fmt.Sprintf("现在只会唱歌单里的：%s", repertoire(list)))
			case in.Song == "":
				return "", failure("现在只能唱有原曲的歌，先问对方想听哪一首")
			default:
				return "", failure("没有找到这首歌的原曲，现在唱不了")
			}
			if len(near) > 0 {
				return "", failure(fmt.Sprintf("歌单里没有《%s》，名字相近的有：%s。是其中一首就在 song 里写对歌名；都不是就不填 song，按这个主题自己写 lyrics，并说明不是原曲", in.Song, repertoire(near[:min(len(near), maxNear)])))
			}
			if in.Lyrics == "" && in.Song != "" {
				return "", failure(fmt.Sprintf("不会唱《%s》的原曲，要唱就按这个主题自己写 lyrics", in.Song))
			}
			if n := utf8.RuneCountInString(in.Lyrics); n < minLyrics || n > maxLyrics {
				return "", failure("lyrics 需要 4 到 300 字")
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
				var later bool
				if later, why, err = s.perform(ctx, t, llm.Song{Lyrics: in.Lyrics, Style: in.Style}, config); err != nil {
					return "", err
				}
				if why == "" {
					done, end := "已经唱好，会作为语音发出去，不要把歌词再打一遍。", "没有别的要说就只输出 [语音]"
					if later {
						done, end = "曲子写好了，正在用你的声音录，"+wait+"不要把歌词打出来。", "用一句话告诉对方等一会儿，不要说已经唱好了"
					}
					if in.Song != "" {
						done += "你不会《" + in.Song + "》的原曲，唱的是自己现编的，"
						if end = "用一句话向对方说明，不要说这就是那首歌"; later {
							end += "，也不要说已经唱好了"
						}
					}
					return done + end, nil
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

// order 向网站点一首歌，做好后另外发出。网站没有这首歌时返回空。
func (s *Service) order(ctx context.Context, t assistant.Scope, o cover.Order) (string, error) {
	config, err := s.Settings.Get(ctx, t.SiteID)
	if err != nil {
		return "", err
	}
	if settings.Blocked(o.Title, config.Chat.BlockedWords) {
		return "", failure("歌名含有不能发送的词")
	}
	o.Persona, o.Room, o.Limit, o.Since = t.Persona.ID, cover.Room{Site: t.SiteID, Room: t.RoomID, Message: t.MessageID}, config.Limits.Songs, config.Today()
	label, err := s.Covers.Order(ctx, o)
	switch {
	case errors.Is(err, cover.ErrFull):
		return "", failure("今天唱歌的次数已经用完，明天再点")
	case ctx.Err() != nil:
		return "", ctx.Err()
	case err != nil:
		slog.Info("没有拿到点的歌", "site", t.SiteID, "title", o.Title, "error", err)
		return "", nil
	}
	return "已经拿到" + label + "的原曲，正在用你的声音录，" + wait + "用一句话告诉对方等一会儿，不要说已经唱好了，也不要写歌词", nil
}

// repertoire 列出歌名，同一首歌的版本写在一起。
func repertoire(list []songbook.Song) string {
	var titles []string
	versions := map[string][]string{}
	for _, v := range list {
		if _, ok := versions[v.Title]; !ok {
			titles, versions[v.Title] = append(titles, v.Title), nil
		}
		if v.Version != "" {
			versions[v.Title] = append(versions[v.Title], v.Version)
		}
	}
	more := ""
	if n := len(titles) - maxListed; n > 0 {
		titles, more = titles[:maxListed], fmt.Sprintf("等 %d 首，没列出的点到时照样写进 song", n+maxListed)
	}
	for i, title := range titles {
		titles[i] = songbook.Song{Title: title, Version: strings.Join(versions[title], "、")}.Label()
	}
	return strings.Join(titles, "") + more
}

// play 发出歌单里的一首歌，不调用模型，也不占唱歌的次数。
func (s *Service) play(ctx context.Context, t assistant.Scope, song songbook.Song, version string) (string, error) {
	data, mime, err := s.Songs.Audio(ctx, song.ID)
	if err != nil {
		return "", err
	}
	if err := s.Songs.Used(ctx, song.ID); err != nil {
		slog.Warn("记录唱过的歌失败", "site", t.SiteID, "song", song.ID, "error", err)
	}
	t.AddVoice(song.Label(), mime, data)
	done := song.Label() + "会作为语音发出去。"
	if !song.Is(version) {
		return done + "没有对方要的“" + version + "”，用一句话说明发的是哪个版本", nil
	}
	return done + "没有别的要说就只输出 [语音]", nil
}

// perform 让音乐模型写曲并唱出来，返回没有唱成的原因，成功时为空。
// 有翻唱服务时再换成人设的声音，later 表示录好后另外发出。
func (s *Service) perform(ctx context.Context, t assistant.Scope, song llm.Song, config settings.Settings) (later bool, why string, err error) {
	release, ok, err := s.Quota.Reserve(ctx, t.SiteID, models.TaskSong, config.Limits.Songs, config.Today())
	if err != nil {
		return false, "", err
	}
	if !ok {
		return false, "今天唱歌的次数已经用完", nil
	}
	defer release()
	composed := song
	if manner := strings.TrimSpace(t.Persona.Voice); manner != "" {
		composed.Style = strings.TrimSpace(song.Style + "\nVocals: " + manner)
	}
	sound, err := s.Models.Sing(ctx, models.Call{Task: models.TaskSong, SiteID: t.SiteID}, composed)
	if ctx.Err() != nil {
		return false, "", ctx.Err()
	}
	if err != nil {
		slog.Warn("唱歌失败", "site", t.SiteID, "error", err)
		return false, "这次没有唱成", nil
	}
	if t.RoomID != "" && s.Covers.Ready(ctx) == nil {
		if err = s.Covers.Revoice(ctx, *sound, song.Lyrics, t.Persona.ID, cover.Room{Site: t.SiteID, Room: t.RoomID, Message: t.MessageID}); err == nil {
			return true, "", nil
		}
		slog.Warn("没能换成人设的声音，直接发出", "site", t.SiteID, "error", err)
	}
	t.AddVoice(song.Lyrics, sound.MIME, sound.Data)
	return false, "", nil
}
