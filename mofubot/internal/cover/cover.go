// Package cover 把原曲排队做成用人设声音唱的翻唱，做好后放进歌单，有人在聊天室等着就发过去。
package cover

import (
	"cmp"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"sync"
	"time"

	"github.com/VOD-Studio/mofubot/internal/chat"
	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/persona"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/internal/songbook"
	"github.com/VOD-Studio/mofubot/internal/store"
)

// Chorus 是只唱副歌时最长的秒数。
const Chorus = 45

const (
	maxWaiting  = 50
	maxAttempts = 3
	// keepFailed 是没有做成的保留多久，期间可以重试。
	keepFailed = 7 * 24 * time.Hour
	// keepUnsent 是做好后聊天室一直不能说话时等多久。
	keepUnsent = time.Hour
)

// sample 是交给翻唱服务参考的话，念出来约 15 秒，语气平稳，声母和韵母都覆盖到。
const sample = "今天的风很轻，云走得很慢。我沿着河边一直往前走，看见有人在桥下吹口哨，几只小鸭子排着队游了过去。等太阳落山以后，我们就去吃热乎乎的面，好不好？"

// ErrInvalid 表示不能做这首翻唱。
var ErrInvalid = errors.New("不能翻唱")

// ErrFull 表示今天的次数已经用完。
var ErrFull = errors.New("今天唱歌的次数已经用完")

// 一首翻唱的状态。
const (
	Waiting = "waiting"
	Working = "working"
	Failed  = "failed"
)

// Job 是一首等着做、正在做或没有做成的翻唱。
type Job struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	Version string `json:"version"`
	Persona string `json:"persona"`
	// Start 与 Seconds 的含义与 llm.Original 相同。
	Start   float64 `json:"start"`
	Seconds float64 `json:"seconds"`
	State   string  `json:"state"`
	// Error 是没有做成的原因。
	Error string `json:"error,omitempty"`
	// Stage 与 Progress 是正在做的进度，阶段见 llm.CoverQueue 等。
	Stage     string    `json:"stage,omitempty"`
	Progress  float64   `json:"progress,omitempty"`
	CreatedAt time.Time `json:"created_at"`

	site, song string
	rooms      []Room
	attempts   int
	updated    time.Time
}

// Room 是等着听的一个聊天室。
type Room struct {
	Site string `json:"site"`
	Room string `json:"room"`
	// Message 是点歌的消息，做好后引用它。
	Message string `json:"message,omitempty"`
}

// Service 排队做翻唱，一次只做一首。
type Service struct {
	DB       *store.DB
	Models   *models.Service
	Songs    *songbook.Service
	Personas *persona.Service
	Sites    *site.Service
	Chat     *chat.Service
	// Timbre 返回人设的声线。
	Timbre func(persona.Persona) models.Timbre

	mu sync.Mutex
	// current 是正在做的一首，没有时为空。
	current  string
	stage    string
	progress float64
	cancel   context.CancelFunc

	sending sync.Mutex
}

func scan(r *sql.Rows) (v Job, err error) {
	var rooms string
	var created, updated int64
	if err = r.Scan(&v.ID, &v.Title, &v.Version, &v.Persona, &v.Start, &v.Seconds, &v.site, &rooms, &v.attempts, &v.Error, &v.song, &created, &updated); err != nil {
		return v, err
	}
	v.State, v.CreatedAt, v.updated = Waiting, time.Unix(created, 0), time.Unix(updated, 0)
	if v.Error != "" {
		v.State = Failed
	}
	return v, json.Unmarshal([]byte(rooms), &v.rooms)
}

func (s *Service) query(ctx context.Context, where string, args ...any) ([]Job, error) {
	return store.Query(ctx, s.DB.Read, scan, `SELECT id, title, version, persona, start, seconds, site, rooms, attempts, error, song, created_at, updated_at FROM covers WHERE `+where+` ORDER BY rowid`, args...)
}

// Ready 在现在做不了翻唱时返回原因。
func (s *Service) Ready(ctx context.Context) error {
	switch {
	case !s.Models.Ready(ctx, models.TaskCover):
		return errors.New("还没有接上翻唱服务，先在“模型”页添加")
	case !s.Models.Ready(ctx, models.TaskSpeech):
		return errors.New("还没有能说话的模型，不知道人设的声音是什么样")
	}
	return nil
}

// List 返回还没有做好的翻唱，先加的在前。
func (s *Service) List(ctx context.Context) ([]Job, error) {
	list, err := s.query(ctx, `song = ''`)
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range list {
		if list[i].ID == s.current {
			list[i].State, list[i].Stage, list[i].Progress = Working, s.stage, s.progress
		}
	}
	return list, err
}

// Add 加入一首翻唱。没有写歌名和版本时按文件名填写。
func (s *Service) Add(ctx context.Context, file string, data []byte, v Job) (*Job, error) {
	if err := s.Ready(ctx); err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalid, err)
	}
	if len(data) == 0 || len(data) > llm.MaxOriginal {
		return nil, fmt.Errorf("%w: 原曲不能是空的，也不能超过 %d MB", ErrInvalid, llm.MaxOriginal>>20)
	}
	if _, err := s.persona(ctx, v.Persona); err != nil {
		return nil, err
	}
	title, version := songbook.Guess(file)
	if version == "" && v.Start < 0 && v.Seconds > 0 {
		version = "副歌"
	}
	v.ID, v.Title, v.Version = store.NewID("cover"), cmp.Or(songbook.Name(v.Title), title), cmp.Or(songbook.Name(v.Version), version)
	v.Seconds = max(v.Seconds, 0)
	v.State, v.CreatedAt = Waiting, time.Now()
	rooms, err := json.Marshal(append([]Room{}, v.rooms...))
	if err != nil {
		return nil, err
	}
	err = store.MustAffect(s.DB.Write.ExecContext(ctx, `INSERT INTO covers (id, title, version, persona, start, seconds, site, rooms, created_at, updated_at, data)
		SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM covers WHERE song = '') < ?`,
		v.ID, v.Title, v.Version, v.Persona, v.Start, v.Seconds, v.site, string(rooms), v.CreatedAt.Unix(), v.CreatedAt.Unix(), data, maxWaiting))
	if errors.Is(err, store.ErrNotFound) {
		return nil, fmt.Errorf("%w: 最多同时排 %d 首，等做完一些再加", ErrInvalid, maxWaiting)
	}
	return &v, err
}

// Request 为聊天室做一首歌的副歌，做好后发过去。这个网站从 since 起做过的和排着的达到 limit 首时返回 ErrFull，limit 为 0 时不限制。
func (s *Service) Request(ctx context.Context, title, version, who string, data []byte, room Room, limit int, since time.Time) error {
	if limit > 0 {
		done, err := s.Models.CountSince(ctx, room.Site, models.TaskCover, since)
		if err != nil {
			return err
		}
		waiting, err := s.query(ctx, `site = ? AND song = '' AND error = ''`, room.Site)
		if err != nil {
			return err
		}
		if done+len(waiting) >= limit {
			return ErrFull
		}
	}
	_, err := s.Add(ctx, "", data, Job{Title: title, Version: version, Persona: who, Start: -1, Seconds: Chorus, site: room.Site, rooms: []Room{room}})
	return err
}

// Join 在同一首歌已经排着时加入等待，返回有没有这样的一首。
func (s *Service) Join(ctx context.Context, title, version, who string, room Room) (bool, error) {
	list, err := s.query(ctx, `persona = ? AND song = '' AND error = ''`, who)
	if err != nil {
		return false, err
	}
	songs := make([]songbook.Song, len(list))
	for i, v := range list {
		songs[i] = songbook.Song{ID: v.ID, Title: v.Title, Version: v.Version}
	}
	found, _ := songbook.Match(songs, title, version)
	if found == nil {
		return false, nil
	}
	raw, err := json.Marshal(room)
	if err != nil {
		return false, err
	}
	// 同一个聊天室只发一次。
	_, err = s.DB.Write.ExecContext(ctx, `UPDATE covers SET rooms = json_insert(rooms, '$[#]', json(?1)) WHERE id = ?2
		AND NOT EXISTS (SELECT 1 FROM json_each(rooms) r WHERE r.value ->> 'site' = ?3 AND r.value ->> 'room' = ?4)`, string(raw), found.ID, room.Site, room.Room)
	return true, err
}

// Retry 重新做没有做成的一首。
func (s *Service) Retry(ctx context.Context, id string) error {
	return store.MustAffect(s.DB.Write.ExecContext(ctx, `UPDATE covers SET error = '', attempts = 0, updated_at = ? WHERE id = ? AND error <> ''`, time.Now().Unix(), id))
}

// Delete 取消一首，正在做的会停下来。
func (s *Service) Delete(ctx context.Context, id string) error {
	if err := store.MustAffect(s.DB.Write.ExecContext(ctx, `DELETE FROM covers WHERE id = ? AND song = ''`, id)); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.current == id {
		s.cancel()
	}
	return nil
}

// Tick 把排着的全部做完。
func (s *Service) Tick(ctx context.Context) error {
	if _, err := s.DB.Write.ExecContext(ctx, `DELETE FROM covers WHERE error <> '' AND updated_at < ?`, time.Now().Add(-keepFailed).Unix()); err != nil {
		return err
	}
	for {
		list, err := s.query(ctx, `song = '' AND error = ''`)
		if err != nil || len(list) == 0 {
			return err
		}
		if err := s.work(ctx, list[0]); err != nil {
			return err
		}
		if err := s.Deliver(ctx); err != nil {
			return err
		}
	}
}

// work 做一首，只有保存失败或程序退出时返回错误。
func (s *Service) work(ctx context.Context, v Job) error {
	if v.attempts >= maxAttempts {
		return s.fail(ctx, v, fmt.Errorf("做到一半中断了 %d 次", maxAttempts))
	}
	if _, err := s.DB.Write.ExecContext(ctx, `UPDATE covers SET attempts = attempts + 1 WHERE id = ?`, v.ID); err != nil {
		return err
	}
	making, cancel := context.WithCancel(ctx)
	defer cancel()
	s.report(v.ID, llm.CoverQueue, 0, cancel)
	defer s.report("", "", 0, nil)
	sound, err := s.make(making, v)
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if making.Err() != nil {
		return nil // 做到一半取消了
	}
	if err != nil {
		return s.fail(ctx, v, err)
	}
	song, _, err := s.Songs.Add(ctx, "", sound.Data)
	if err != nil {
		return s.fail(ctx, v, err)
	}
	if _, err := s.Songs.Save(ctx, song.ID, songbook.Song{Title: v.Title, Version: v.Version, Persona: v.Persona, Enabled: true}); err != nil {
		return err
	}
	_, err = s.DB.Write.ExecContext(ctx, `UPDATE covers SET song = ?, data = x'', updated_at = ? WHERE id = ?`, song.ID, time.Now().Unix(), v.ID)
	return err
}

// persona 返回这个人设。找不到时不能用默认的代替，否则会唱成别人的声音。
func (s *Service) persona(ctx context.Context, id string) (persona.Persona, error) {
	v, err := s.Personas.Get(ctx, id)
	if err == nil && v.ID != id {
		err = fmt.Errorf("%w: 没有这个人设，可能已经删除", ErrInvalid)
	}
	return v, err
}

func (s *Service) make(ctx context.Context, v Job) (*llm.Sound, error) {
	who, err := s.persona(ctx, v.Persona)
	if err != nil {
		return nil, err
	}
	var data []byte
	if err := s.DB.Read.QueryRowContext(ctx, `SELECT data FROM covers WHERE id = ?`, v.ID).Scan(&data); err != nil {
		return nil, err
	}
	// 参考的话不是说给谁听的，不算进网站的语音次数。
	voice, err := s.Models.Speak(ctx, models.Call{Task: models.TaskSpeech}, sample, s.Timbre(who))
	if err != nil {
		return nil, fmt.Errorf("没有录到人设的声音: %w", err)
	}
	return s.Models.Cover(ctx, models.Call{Task: models.TaskCover, SiteID: v.site}, llm.Original{Data: data, Voice: *voice, Start: v.Start, Seconds: v.Seconds},
		func(stage string, progress float64) { s.report(v.ID, stage, progress, nil) })
}

// report 记下正在做的一首和进度，cancel 为空时保留原来的。
func (s *Service) report(id, stage string, progress float64, cancel context.CancelFunc) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.current, s.stage, s.progress = id, stage, progress
	if cancel != nil {
		s.cancel = cancel
	}
}

// fail 记下没有做成的原因，并告诉等着的聊天室。
func (s *Service) fail(ctx context.Context, v Job, reason error) error {
	slog.Warn("翻唱没有做成", "title", v.Title, "error", reason)
	rooms, err := s.query(ctx, `id = ?`, v.ID)
	if err != nil {
		return err
	}
	if _, err := s.DB.Write.ExecContext(ctx, `UPDATE covers SET error = ?, rooms = '[]', updated_at = ? WHERE id = ?`, reason.Error(), time.Now().Unix(), v.ID); err != nil {
		return err
	}
	for _, v := range rooms {
		for _, room := range v.rooms {
			if err := s.say(ctx, room, songbook.Song{Title: v.Title}.Label()+"没录成，这次先欠着", nil); err != nil {
				slog.Warn("没有告诉聊天室翻唱失败", "site", room.Site, "room", room.Room, "error", err)
			}
		}
	}
	return nil
}

// Deliver 把做好的发给等着的聊天室，暂时不能说话的留到下一次。
func (s *Service) Deliver(ctx context.Context) error {
	s.sending.Lock()
	defer s.sending.Unlock()
	list, err := s.query(ctx, `song <> ''`)
	if err != nil {
		return err
	}
	for _, v := range list {
		rooms := v.rooms
		if len(rooms) > 0 {
			data, mime, err := s.Songs.Audio(ctx, v.song)
			if errors.Is(err, store.ErrNotFound) {
				rooms = nil // 管理员已经从歌单里删掉
			} else if err != nil {
				return err
			}
			label := songbook.Song{Title: v.Title, Version: v.Version}.Label()
			rooms = slices.DeleteFunc(rooms, func(room Room) bool {
				err := s.say(ctx, room, label, &llm.Sound{MIME: mime, Data: data})
				if err != nil {
					slog.Warn("翻唱没有发到聊天室", "site", room.Site, "room", room.Room, "error", err)
				} else if err := s.Songs.Used(ctx, v.song); err != nil {
					slog.Warn("记录唱过的歌失败", "song", v.song, "error", err)
				}
				return !errors.Is(err, chat.ErrAway)
			})
		}
		if len(rooms) == 0 || time.Since(v.updated) > keepUnsent {
			_, err = s.DB.Write.ExecContext(ctx, `DELETE FROM covers WHERE id = ?`, v.ID)
		} else {
			var raw []byte
			if raw, err = json.Marshal(rooms); err == nil {
				_, err = s.DB.Write.ExecContext(ctx, `UPDATE covers SET rooms = ? WHERE id = ?`, string(raw), v.ID)
			}
		}
		if err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) say(ctx context.Context, room Room, text string, voice *llm.Sound) error {
	current, err := s.Sites.Get(ctx, room.Site)
	if err != nil {
		return err
	}
	return s.Chat.Tell(ctx, current, room.Room, room.Message, text, voice)
}
