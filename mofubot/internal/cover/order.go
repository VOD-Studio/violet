package cover

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/songbook"
	"github.com/VOD-Studio/mofubot/protocol"
)

// ErrFull 表示今天的次数已经用完。
var ErrFull = errors.New("今天唱歌的次数已经用完")

// Order 是聊天室里的人点的一首歌。
type Order struct {
	Title, Artist, Version string
	// Persona 是用谁的声音唱。
	Persona string
	Room    Room
	// Limit 是这个网站从 Since 起最多做几首，为 0 时不限制。
	Limit int
	Since time.Time
}

// Takes 判断能不能为这个网站的聊天室翻唱它提供的歌。
func (s *Service) Takes(ctx context.Context, siteID string) bool {
	if s.Ready(ctx) != nil {
		return false
	}
	current, err := s.Sites.Get(ctx, siteID)
	return err == nil && current.Hello.Songs
}

// Order 向网站要来原曲，排队翻唱副歌，做好后发到聊天室。返回带版本的歌名。
// 次数用完时返回 ErrFull，网站没有这首歌时返回它给出的错误。
func (s *Service) Order(ctx context.Context, o Order) (string, error) {
	if label, err := s.admit(ctx, o); err != nil || label != "" {
		return label, err
	}
	found, err := s.Broker.Song(ctx, o.Room.Site, protocol.SongRequest{Title: o.Title, Artist: o.Artist, Version: o.Version})
	if err != nil {
		return "", err
	}
	data, err := found.Sound()
	if err != nil {
		return "", err
	}
	// 等原曲时别人可能点了同一首，或者用完了次数，排队前再确认一次。
	s.ordering.Lock()
	defer s.ordering.Unlock()
	if label, err := s.admit(ctx, o); err != nil || label != "" {
		return label, err
	}
	v := Job{Title: found.Title, Version: found.Version, Persona: o.Persona, Start: -1, Seconds: Chorus, site: o.Room.Site, rooms: []Room{o.Room}}
	// 网站的歌名写法可能不同，记下对方的说法，下次点就能直接找到。
	if same, _ := songbook.Match([]songbook.Song{{Title: found.Title, Version: found.Version}}, o.Title, ""); same == nil {
		v.names = []string{songbook.Name(o.Title)}
	}
	job, err := s.Add(ctx, "", data, v)
	if err != nil {
		return "", err
	}
	return songbook.Song{Title: job.Title, Version: job.Version}.Label(), nil
}

// admit 在同一首歌已经排着时加入等待并返回歌名，返回空表示可以新做一首，次数用完时返回 ErrFull。
func (s *Service) admit(ctx context.Context, o Order) (string, error) {
	if label, err := s.join(ctx, o); err != nil || label != "" {
		return label, err
	}
	if o.Limit > 0 {
		done, err := s.Models.SongsSince(ctx, o.Room.Site, o.Since)
		if err != nil {
			return "", err
		}
		waiting, err := s.query(ctx, `site = ? AND song = '' AND error = '' AND lyrics = ''`, o.Room.Site)
		if err != nil {
			return "", err
		}
		if done+len(waiting) >= o.Limit {
			return "", ErrFull
		}
	}
	return "", nil
}

// Revoice 把音乐模型唱的一首歌换成人设的声音，做好后发到聊天室，不放进歌单。
func (s *Service) Revoice(ctx context.Context, sound llm.Sound, lyrics, personaID string, room Room) error {
	_, err := s.Add(ctx, "", sound.Data, Job{Title: "现编的歌", Persona: personaID, lyrics: lyrics, site: room.Site, rooms: []Room{room}})
	return err
}

// join 在同一首歌已经排着时加入等待，没有排着时返回空。
func (s *Service) join(ctx context.Context, o Order) (string, error) {
	list, err := s.query(ctx, `persona = ? AND song = '' AND error = '' AND lyrics = ''`, o.Persona)
	if err != nil {
		return "", err
	}
	songs := make([]songbook.Song, len(list))
	for i, v := range list {
		songs[i] = songbook.Song{ID: v.ID, Title: v.Title, Version: v.Version, Names: v.names}
	}
	found, _ := songbook.Match(songs, o.Title, o.Version)
	if found == nil {
		return "", nil
	}
	raw, err := json.Marshal(o.Room)
	if err != nil {
		return "", err
	}
	// 同一个聊天室只发一次。
	_, err = s.DB.Write.ExecContext(ctx, `UPDATE covers SET rooms = json_insert(rooms, '$[#]', json(?1)) WHERE id = ?2
		AND NOT EXISTS (SELECT 1 FROM json_each(rooms) r WHERE r.value ->> 'site' = ?3 AND r.value ->> 'room' = ?4)`, string(raw), found.ID, o.Room.Site, o.Room.Room)
	return found.Label(), err
}
