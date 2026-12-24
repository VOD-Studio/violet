package models

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"slices"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
)

// voiceListAge 是自动选音色时沿用同一份音色列表的时间。
const voiceListAge = 10 * time.Minute

type voiceList struct {
	at   time.Time
	list []llm.Voice
}

// Voices 列出模型可以使用的音色。来源不能列出时为空，由管理员自己填写。
func (s *Service) Voices(ctx context.Context, modelID string) ([]llm.Voice, error) {
	m, err := s.model(ctx, modelID)
	if err != nil {
		return nil, err
	}
	list, err := withKeys(ctx, s, m.ProviderID, func(client llm.Provider) ([]llm.Voice, error) {
		lister, ok := client.(llm.VoiceLister)
		if !ok {
			return nil, nil
		}
		list, err := lister.ListVoices(ctx, m.Model, m.Extra)
		if maker, ok := client.(llm.VoiceMaker); ok && err == nil {
			return s.withOwn(ctx, *m, maker, list)
		}
		return list, err
	})
	if err != nil {
		return nil, err
	}
	described := make([]llm.Voice, len(list))
	for i, v := range list {
		described[i] = v.Described()
	}
	s.voices.Store(modelID, voiceList{time.Now(), described})
	return described, nil
}

// withOwn 把自己做的音色放在最前面，再补上其他账号里的。list 来自 current 这个账号。
func (s *Service) withOwn(ctx context.Context, m Model, current llm.VoiceMaker, list []llm.Voice) ([]llm.Voice, error) {
	own, err := s.OwnVoices(ctx)
	if err != nil {
		return nil, err
	}
	copies, err := s.voiceCopies(ctx)
	if err != nil {
		return nil, err
	}
	out, known := make([]llm.Voice, 0, len(own)+len(list)), map[string]bool{}
	for _, v := range own {
		out = append(out, llm.Voice{ID: v.ID, Name: v.Name, Note: v.Note, Gender: v.Gender, Group: "做好的音色"})
	}
	for _, c := range copies {
		known[c.remote] = true
	}
	r, err := s.ring(ctx, m.ProviderID)
	if err != nil {
		return nil, err
	}
	var others []llm.VoiceMaker
	for _, client := range r.clients {
		if maker, ok := client.(llm.VoiceMaker); ok && maker.Account() != current.Account() {
			others = append(others, maker)
		}
	}
	if len(others) > 0 {
		// 一个账号读不到时只是少列几个。
		lists, err := everyOwn(ctx, others)
		if err != nil {
			slog.Warn("没有读到其他账号的音色", "model", m.Name, "error", err)
		}
		for _, more := range lists {
			for _, v := range more {
				if !known[v.ID] && !slices.ContainsFunc(list, func(o llm.Voice) bool { return o.ID == v.ID }) {
					known[v.ID] = true
					v.Group = "其他账号里的音色"
					out = append(out, v)
				}
			}
		}
	}
	for _, v := range list {
		if !slices.ContainsFunc(out, func(o llm.Voice) bool { return o.ID == v.ID }) && !known[v.ID] {
			out = append(out, v)
		}
	}
	return out, nil
}

// recentVoices 同 Voices，但短时间内不重复读取。读不到时也记下来，免得每次说话都等一遍。
func (s *Service) recentVoices(ctx context.Context, modelID string) ([]llm.Voice, error) {
	if known, ok := s.voices.Load(modelID); ok && time.Since(known.(voiceList).at) < voiceListAge {
		return known.(voiceList).list, nil
	}
	list, err := s.Voices(ctx, modelID)
	if err != nil && ctx.Err() == nil {
		s.voices.Store(modelID, voiceList{at: time.Now()})
	}
	return list, err
}

// MatchVoice 返回这个模型上最像 like 的音色，没有合适的时为 nil。选过一次的沿用下去。
func (s *Service) MatchVoice(ctx context.Context, m Model, like llm.Likeness) (*llm.Voice, error) {
	var chosen string
	err := s.db.Read.QueryRowContext(ctx, `SELECT voice FROM voice_matches WHERE model_id = ? AND likeness = ?`, m.ID, like.Key()).Scan(&chosen)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	list, listErr := s.recentVoices(ctx, m.ID)
	for _, v := range list {
		if v.ID == chosen {
			return &v, nil
		}
	}
	if chosen != "" { // 只是掉出了常用列表，或者暂时读不到列表
		return &llm.Voice{ID: chosen}, nil
	}
	if listErr != nil {
		return nil, listErr
	}
	// 一样像时用模型默认的。
	if usual, _ := m.Extra["voice"].(string); usual != "" {
		for i, v := range list {
			if v.ID == usual {
				list = append([]llm.Voice{v}, append(list[:i:i], list[i+1:]...)...)
				break
			}
		}
	}
	if v, ok := like.Pick(list); ok {
		return &v, nil
	}
	return nil, nil
}

// matched 为要发出的声音选音色并记下来。选不出时返回空，不影响说话。
func (s *Service) matched(ctx context.Context, m Model, like llm.Likeness) string {
	v, err := s.MatchVoice(ctx, m, like)
	if err != nil {
		slog.Warn("自动选择音色失败，使用模型的音色", "model", m.Name, "error", err)
	}
	if v == nil {
		return ""
	}
	if _, err := s.db.Write.ExecContext(ctx, `INSERT OR IGNORE INTO voice_matches (model_id, likeness, voice) SELECT id, ?, ? FROM models WHERE id = ?`, like.Key(), v.ID, m.ID); err != nil {
		slog.Warn("保存自动选择的音色失败", "model", m.Name, "error", err)
	}
	return v.ID
}

// forgetMatches 在音色下架，或者模型换了语言之后重新选。like 为 nil 时忘掉这个模型的全部选择。
func (s *Service) forgetMatches(ctx context.Context, modelID string, like *llm.Likeness) {
	s.voices.Delete(modelID)
	query, args := `DELETE FROM voice_matches WHERE model_id = ?`, []any{modelID}
	if like != nil {
		query, args = query+` AND likeness = ?`, append(args, like.Key())
	}
	if _, err := s.db.Write.ExecContext(ctx, query, args...); err != nil {
		slog.Warn("清除自动选择的音色失败", "model", modelID, "error", err)
	}
}

// MatchFor 返回没有选定音色时会自动用的音色，不需要自动选或没有合适的时为 nil。
func (s *Service) MatchFor(ctx context.Context, modelID string, as Timbre) (*llm.Voice, error) {
	m, err := s.model(ctx, modelID)
	if err != nil {
		return nil, err
	}
	p, err := s.provider(ctx, m.ProviderID)
	if err != nil || as.Hints[p.Kind] != "" || !as.Like.Known() {
		return nil, err
	}
	return s.MatchVoice(ctx, *m, as.Like)
}
