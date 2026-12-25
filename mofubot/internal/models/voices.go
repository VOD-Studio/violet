package models

import (
	"cmp"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/store"
)

const (
	maxVoiceName = 40
	maxVoiceNote = 200
	minVoiceLook = 3
	maxVoiceLook = 500
	// maxVoiceLine 让候选的录音不超过复刻时会听的长度。
	maxVoiceLine = 150

	// draftAge 与 maxDrafts 限制没有保存的候选占用的内存。
	draftAge  = 30 * time.Minute
	maxDrafts = 12

	// copyRest 是在一个账号里没有做成之后，过多久才在说话时再试。
	copyRest = time.Hour
)

// OwnVoice 是自己做的音色。来源按账号各存一份，录音由这里保存，所以换账号后声音不变。
type OwnVoice struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Note   string `json:"note"`
	Gender string `json:"gender"`
	// Language 是录音说的语言。
	Language  string      `json:"language"`
	CreatedAt time.Time   `json:"created_at"`
	Copies    []VoiceCopy `json:"copies"`
}

// VoiceCopy 是音色在一个账号里的情况。
type VoiceCopy struct {
	Account string `json:"account"`
	Source  string `json:"source"`
	Key     Key    `json:"key"`
	Ready   bool   `json:"ready"`
	// Error 是上次没有做成的原因。
	Error string `json:"error,omitempty"`
}

// StrayVoice 是账号里已有、但没有收进来的音色，换到别的账号就用不了。
type StrayVoice struct {
	llm.Voice
	Source string `json:"source"`
	Key    Key    `json:"key"`
}

// VoiceSketch 是一个等待挑选的候选。
type VoiceSketch struct {
	ID    string
	Sound llm.Sound
}

type sketch struct {
	brief   llm.VoiceBrief
	account string
	remote  string
	// sample 是以后复刻到其他账号用的录音。
	sample llm.Sound
	at     time.Time
}

// noCopy 表示这个账号里没有要用的音色，也没能做出来。它不带原来的错误，密钥不会因此停用。
type noCopy struct{ reason string }

func (e *noCopy) Error() string {
	return fmt.Errorf("这个账号里没有选中的音色：%s", e.reason).Error()
}

// voiceAccount 是一个能创建音色的账号。
type voiceAccount struct {
	llm.VoiceMaker
	client llm.Provider
	source string
	key    Key
	// model 是这个来源的语音模型，用于记录费用。
	model Model
}

// voiceAccounts 列出能创建音色的账号，正在说话的来源在前。
func (s *Service) voiceAccounts(ctx context.Context) (list []voiceAccount, err error) {
	speaking, err := s.routed(ctx, TaskSpeech)
	if err != nil && !errors.Is(err, ErrNotConfigured) {
		return nil, err
	}
	all, err := s.Models(ctx)
	if err != nil {
		return nil, err
	}
	providers, err := s.Providers(ctx)
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	for n, m := range append(slices.Clip(speaking), all...) {
		i := slices.IndexFunc(providers, func(p Provider) bool { return p.ID == m.ProviderID })
		if seen[m.ProviderID] || i < 0 || !providers[i].Enabled || n >= len(speaking) && llm.UseOf(m.Model) != llm.UseSpeech {
			continue
		}
		seen[m.ProviderID] = true
		r, err := s.ring(ctx, m.ProviderID)
		if err != nil {
			return nil, err
		}
		for n, client := range r.clients {
			if maker, ok := client.(llm.VoiceMaker); ok && r.keys[n] != "" {
				list = append(list, voiceAccount{maker, client, providers[i].Name, describeKey(m.ProviderID, r.keys[n]), m})
			}
		}
	}
	return list, nil
}

// OwnVoices 列出自己做的音色，新的在前。
func (s *Service) OwnVoices(ctx context.Context) ([]OwnVoice, error) {
	list, err := store.Query(ctx, s.db.Read, func(r *sql.Rows) (v OwnVoice, err error) {
		var created int64
		err = r.Scan(&v.ID, &v.Name, &v.Note, &v.Gender, &v.Language, &created)
		v.CreatedAt = time.Unix(created, 0)
		return v, err
	}, `SELECT id, name, note, gender, language, created_at FROM voices ORDER BY rowid DESC`)
	if err != nil || len(list) == 0 {
		return list, err
	}
	accounts, err := s.voiceAccounts(ctx)
	if err != nil {
		return nil, err
	}
	copies, err := s.voiceCopies(ctx)
	if err != nil {
		return nil, err
	}
	for i := range list {
		list[i].Copies = []VoiceCopy{}
		for _, a := range accounts {
			c := copies[copyKey{list[i].ID, a.Account()}]
			list[i].Copies = append(list[i].Copies, VoiceCopy{Account: a.Account(), Source: a.source, Key: a.key, Ready: c.remote != "", Error: c.failure})
		}
	}
	return list, nil
}

type copyKey struct{ voice, account string }

type voiceCopy struct {
	copyKey
	remote, failure string
	made            bool
	tried           time.Time
}

func (s *Service) voiceCopies(ctx context.Context) (map[copyKey]voiceCopy, error) {
	list, err := store.Query(ctx, s.db.Read, func(r *sql.Rows) (c voiceCopy, err error) {
		var tried int64
		err = r.Scan(&c.voice, &c.account, &c.remote, &c.made, &c.failure, &tried)
		c.tried = time.Unix(tried, 0)
		return c, err
	}, `SELECT voice_id, account, remote, made, error, tried_at FROM voice_copies`)
	out := make(map[copyKey]voiceCopy, len(list))
	for _, c := range list {
		out[c.copyKey] = c
	}
	return out, err
}

func (s *Service) ownVoice(ctx context.Context, id string) (*OwnVoice, error) {
	list, err := s.OwnVoices(ctx)
	if err != nil {
		return nil, err
	}
	i := slices.IndexFunc(list, func(v OwnVoice) bool { return v.ID == id })
	if i < 0 {
		return nil, store.ErrNotFound
	}
	return &list[i], nil
}

// VoiceSample 返回音色的录音。
func (s *Service) VoiceSample(ctx context.Context, id string) (*llm.Sound, error) {
	var sound llm.Sound
	err := s.db.Read.QueryRowContext(ctx, `SELECT mime, data FROM voices WHERE id = ?`, id).Scan(&sound.MIME, &sound.Data)
	if errors.Is(err, sql.ErrNoRows) {
		err = store.ErrNotFound
	}
	return &sound, err
}

// CheckVoiceSample 判断录音能不能用来复刻，返回它的格式。
func CheckVoiceSample(data []byte) (string, error) {
	if len(data) > llm.MaxVoiceSample {
		return "", fmt.Errorf("%w: 录音最大 %d MB", ErrInvalid, llm.MaxVoiceSample>>20)
	}
	kind := llm.SoundMIME(data)
	if kind == "" {
		return "", fmt.Errorf("%w: 不是能用的录音，可以用 MP3、WAV、M4A、OGG 或 WebM", ErrInvalid)
	}
	return kind, nil
}

// SketchVoice 做出候选。有录音时复刻它，没有时按 brief.Look 的描述创建。
func (s *Service) SketchVoice(ctx context.Context, brief llm.VoiceBrief, recording []byte) ([]VoiceSketch, error) {
	brief.Look, brief.Line = strings.TrimSpace(brief.Look), strings.TrimSpace(brief.Line)
	brief.Language = cmp.Or(strings.TrimSpace(brief.Language), "zh")
	var sample llm.Sound
	if recording != nil {
		kind, err := CheckVoiceSample(recording)
		if err != nil {
			return nil, err
		}
		sample = llm.Sound{MIME: kind, Data: recording}
	} else if n := utf8.RuneCountInString(brief.Look); n < minVoiceLook || n > maxVoiceLook {
		return nil, fmt.Errorf("%w: 声音描述要写 %d 到 %d 个字", ErrInvalid, minVoiceLook, maxVoiceLook)
	}
	if r := []rune(brief.Line); len(r) > maxVoiceLine {
		brief.Line = string(r[:maxVoiceLine])
	}
	accounts, err := s.voiceAccounts(ctx)
	if err != nil {
		return nil, err
	}
	if len(accounts) == 0 {
		return nil, fmt.Errorf("%w: 还没有能创建音色的语音模型", ErrInvalid)
	}
	m := accounts[0].model
	var account string
	drafts, err := withKeys(ctx, s, m.ProviderID, func(client llm.Provider) (drafts []llm.VoiceDraft, err error) {
		maker := client.(llm.VoiceMaker) // 同一个来源的密钥支持的能力相同
		account = maker.Account()
		start := time.Now()
		var usage llm.Usage
		if recording != nil {
			var draft *llm.VoiceDraft
			if draft, usage, err = maker.CloneVoice(ctx, brief, sample); err == nil {
				drafts = []llm.VoiceDraft{*draft}
			}
		} else {
			drafts, usage, err = maker.DesignVoice(ctx, brief)
		}
		s.record(Call{Task: taskTest, Probe: probeVoice}, m, usage, start, err)
		return drafts, err
	})
	if err != nil {
		return nil, err
	}
	out := make([]VoiceSketch, len(drafts))
	for i, d := range drafts {
		v := sketch{brief: brief, account: account, remote: d.ID, sample: sample, at: time.Now()}
		if recording == nil {
			v.sample = *d.Sound
		}
		out[i] = VoiceSketch{ID: s.sketches.add(v), Sound: *d.Sound}
	}
	return out, nil
}

// sketchbook 保存还没有选中的候选。
type sketchbook struct {
	mu   sync.Mutex
	list map[string]sketch
}

func (b *sketchbook) add(v sketch) string {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.list == nil {
		b.list = map[string]sketch{}
	}
	oldest := ""
	for id, old := range b.list {
		if time.Since(old.at) > draftAge {
			delete(b.list, id)
		} else if oldest == "" || old.at.Before(b.list[oldest].at) {
			oldest = id
		}
	}
	if len(b.list) >= maxDrafts {
		delete(b.list, oldest)
	}
	id := newID()
	b.list[id] = v
	return id
}

func (b *sketchbook) get(id string) (sketch, bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	v, ok := b.list[id]
	return v, ok && time.Since(v.at) <= draftAge
}

func (b *sketchbook) drop(id string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	delete(b.list, id)
}

func (v *OwnVoice) check() error {
	v.Name, v.Note = strings.TrimSpace(v.Name), strings.TrimSpace(v.Note)
	switch {
	case v.Name == "":
		return fmt.Errorf("%w: 要给音色起个名字", ErrInvalid)
	case utf8.RuneCountInString(v.Name) > maxVoiceName || utf8.RuneCountInString(v.Note) > maxVoiceNote:
		return fmt.Errorf("%w: 名字最多 %d 个字，说明最多 %d 个字", ErrInvalid, maxVoiceName, maxVoiceNote)
	case !slices.Contains([]string{"", llm.Female, llm.Male, llm.Neutral}, v.Gender):
		return fmt.Errorf("%w: 不认识的性别 %q", ErrInvalid, v.Gender)
	}
	return nil
}

// KeepVoice 把候选保存成音色。先只在做出它的账号里，其余的由 SyncVoice 或第一次说话时补上。
func (s *Service) KeepVoice(ctx context.Context, draft string, v OwnVoice) (*OwnVoice, error) {
	if err := v.check(); err != nil {
		return nil, err
	}
	chosen, ok := s.sketches.get(draft)
	if !ok {
		return nil, fmt.Errorf("%w: 这个候选已经过期，重新生成一次", ErrInvalid)
	}
	v.Language = chosen.brief.Language
	account, err := s.voiceAccount(ctx, chosen.account)
	if err != nil {
		return nil, err
	}
	if err := s.freshVoice(ctx, chosen.sample); err != nil {
		return nil, err
	}
	remote, err := account.KeepVoice(ctx, chosen.remote, llm.VoiceBrief{Name: v.Name, Note: v.Note, Gender: v.Gender, Language: v.Language})
	if err != nil {
		return nil, err
	}
	saved, err := s.addVoice(ctx, v, chosen.sample, voiceCopy{copyKey: copyKey{account: chosen.account}, remote: remote, made: true})
	if err != nil {
		return nil, err
	}
	s.sketches.drop(draft)
	return saved, nil
}

func (s *Service) voiceAccount(ctx context.Context, id string) (*voiceAccount, error) {
	accounts, err := s.voiceAccounts(ctx)
	if err != nil {
		return nil, err
	}
	i := slices.IndexFunc(accounts, func(a voiceAccount) bool { return a.Account() == id })
	if i < 0 {
		return nil, fmt.Errorf("%w: 这个账号已经移除", ErrInvalid)
	}
	return &accounts[i], nil
}

func soundHash(sound llm.Sound) string {
	sum := sha256.Sum256(sound.Data)
	return hex.EncodeToString(sum[:])
}

// freshVoice 拒绝用同一段录音再做一个。
func (s *Service) freshVoice(ctx context.Context, sample llm.Sound) error {
	var name string
	err := s.db.Read.QueryRowContext(ctx, `SELECT name FROM voices WHERE hash = ?`, soundHash(sample)).Scan(&name)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return fmt.Errorf("%w: 这段录音已经做成了“%s”", ErrInvalid, name)
}

func (s *Service) addVoice(ctx context.Context, v OwnVoice, sample llm.Sound, first voiceCopy) (*OwnVoice, error) {
	v.ID = store.NewID("voice")
	err := s.db.Tx(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `INSERT INTO voices (id, hash, name, note, gender, language, created_at, mime, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			v.ID, soundHash(sample), v.Name, v.Note, v.Gender, v.Language, time.Now().Unix(), sample.MIME, sample.Data); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `INSERT INTO voice_copies (voice_id, account, remote, made, tried_at) VALUES (?, ?, ?, ?, ?)`, v.ID, first.account, first.remote, first.made, time.Now().Unix())
		return err
	})
	if err != nil {
		return nil, err
	}
	s.voices.Clear()
	return s.ownVoice(ctx, v.ID)
}

// SaveVoice 修改音色的名字和说明，只改这里的。
func (s *Service) SaveVoice(ctx context.Context, id string, v OwnVoice) (*OwnVoice, error) {
	if err := v.check(); err != nil {
		return nil, err
	}
	if err := store.MustAffect(s.db.Write.ExecContext(ctx, `UPDATE voices SET name = ?, note = ?, gender = ? WHERE id = ?`, v.Name, v.Note, v.Gender, id)); err != nil {
		return nil, err
	}
	s.voices.Clear()
	return s.ownVoice(ctx, id)
}

// SyncVoice 在一个账号里补上音色。
func (s *Service) SyncVoice(ctx context.Context, id, account string) (*OwnVoice, error) {
	a, err := s.voiceAccount(ctx, account)
	if err != nil {
		return nil, err
	}
	if _, err := s.lodge(ctx, a, a.model, id, true); err != nil {
		return nil, err
	}
	return s.ownVoice(ctx, id)
}

// DeleteVoice 删除音色，连同在各个账号里做出来的。用着它的人设改用模型的音色。
func (s *Service) DeleteVoice(ctx context.Context, id string) error {
	copies, err := s.voiceCopies(ctx)
	if err != nil {
		return err
	}
	accounts, err := s.voiceAccounts(ctx)
	if err != nil {
		return err
	}
	s.copying.Lock()
	defer s.copying.Unlock()
	if err := s.db.Tx(ctx, func(tx *sql.Tx) error {
		if err := store.MustAffect(tx.ExecContext(ctx, `DELETE FROM voices WHERE id = ?`, id)); err != nil {
			return err
		}
		for _, query := range []string{`DELETE FROM voice_matches WHERE voice = ?`, `DELETE FROM persona_voices WHERE voice = ?`} {
			if _, err := tx.ExecContext(ctx, query, id); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		return err
	}
	s.voices.Clear()
	dropped := map[string]bool{} // 几个密钥可能属于同一个账号
	for _, a := range accounts {
		c := copies[copyKey{id, a.Account()}]
		if !c.made || dropped[c.remote] {
			continue
		}
		dropped[c.remote] = true
		if err := a.DropVoice(ctx, c.remote); err != nil {
			slog.Warn("没能删除账号里的音色", "source", a.source, "key", a.key.Tail, "voice", c.remote, "error", err)
		}
	}
	return nil
}

// everyOwn 同时读取各个账号自己的音色，读不到的账号为 nil。全都读不到时返回其中一个错误。
func everyOwn[T llm.VoiceMaker](ctx context.Context, makers []T) ([][]llm.Voice, error) {
	lists, errs := make([][]llm.Voice, len(makers)), make([]error, len(makers))
	var wait sync.WaitGroup
	for i, maker := range makers {
		wait.Go(func() { lists[i], errs[i] = maker.OwnVoices(ctx) })
	}
	wait.Wait()
	for i, err := range errs {
		if err == nil {
			return lists, nil
		}
		if i == len(errs)-1 {
			return nil, err
		}
	}
	return lists, nil
}

// StrayVoices 列出各个账号里还没有收进来的音色。
func (s *Service) StrayVoices(ctx context.Context) ([]StrayVoice, error) {
	accounts, err := s.voiceAccounts(ctx)
	if err != nil {
		return nil, err
	}
	copies, err := s.voiceCopies(ctx)
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	for _, c := range copies {
		seen[c.remote] = true
	}
	lists, err := everyOwn(ctx, accounts)
	if err != nil {
		return nil, err
	}
	out := []StrayVoice{}
	for i, list := range lists {
		for _, v := range list {
			if !seen[v.ID] {
				seen[v.ID] = true
				v = v.Described()
				v.Group = ""
				out = append(out, StrayVoice{v, accounts[i].source, accounts[i].key})
			}
		}
	}
	return out, nil
}

// AdoptVoice 把账号里已有的音色收进来，之后可以同步到其他账号。选了它的人设不用重选。
func (s *Service) AdoptVoice(ctx context.Context, id string) (*OwnVoice, error) {
	accounts, err := s.voiceAccounts(ctx)
	if err != nil {
		return nil, err
	}
	lists, err := everyOwn(ctx, accounts)
	if err != nil {
		return nil, err
	}
	for i, list := range lists {
		at := slices.IndexFunc(list, func(v llm.Voice) bool { return v.ID == id })
		if at < 0 {
			continue
		}
		v, a := list[at].Described(), accounts[i]
		sample, err := a.VoiceSample(ctx, id)
		if err == nil && sample == nil {
			sample, err = s.recite(ctx, a, id)
		}
		if err != nil {
			return nil, fmt.Errorf("没有拿到这个音色的录音：%w", err)
		}
		if err := s.freshVoice(ctx, *sample); err != nil {
			return nil, err
		}
		cut := func(text string, limit int) string {
			r := []rune(strings.TrimSpace(text))
			return string(r[:min(len(r), limit)])
		}
		saved, err := s.addVoice(ctx, OwnVoice{Name: cmp.Or(cut(v.Name, maxVoiceName), "没有名字的音色"), Note: cut(v.Note, maxVoiceNote), Gender: v.Gender, Language: cmp.Or(v.Language, "zh")},
			*sample, voiceCopy{copyKey: copyKey{account: a.Account()}, remote: id})
		if err != nil {
			return nil, err
		}
		if _, err := s.db.Write.ExecContext(ctx, `UPDATE persona_voices SET voice = ? WHERE voice = ?`, saved.ID, id); err != nil {
			return nil, err
		}
		return saved, nil
	}
	return nil, store.ErrNotFound
}

// sampleLine 是没有试听录音的音色说的话，够长才听得出音色。
const sampleLine = "今天天气很好，我们出去走走吧。路上可以买一杯热可可，边走边聊最近遇到的有趣的事。"

func (s *Service) recite(ctx context.Context, a voiceAccount, voice string) (*llm.Sound, error) {
	speaker, ok := a.client.(llm.Speaker)
	if !ok {
		return nil, errors.New("没有试听录音")
	}
	start := time.Now()
	sound, usage, err := speaker.Speak(ctx, a.model.Model, sampleLine, "", map[string]any{"voice": voice})
	s.record(Call{Task: taskTest, Probe: TaskSpeech}, a.model, usage, start, err)
	return sound, err
}

// ownVoiceID 找出 voice 对应的自己做的音色，它可以是这里的编号，也可以是某个账号里的编号。不是自己做的时为空。
func (s *Service) ownVoiceID(ctx context.Context, voice string) (id string, err error) {
	if voice == "" {
		return "", nil
	}
	err = s.db.Read.QueryRowContext(ctx, `SELECT id FROM voices WHERE id = ?1 UNION ALL SELECT voice_id FROM voice_copies WHERE remote = ?1 LIMIT 1`, voice).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return id, err
}

// lodged 把选中的音色换成它在这个账号里的编号，不是自己做的原样返回。
func (s *Service) lodged(ctx context.Context, client llm.Provider, m Model, voice string) (string, error) {
	id, err := s.ownVoiceID(ctx, voice)
	if err != nil || id == "" {
		return voice, err
	}
	maker, ok := client.(llm.VoiceMaker)
	if !ok {
		return "", &noCopy{m.Name}
	}
	return s.lodge(ctx, maker, m, id, false)
}

// lodge 返回音色在这个账号里的编号，没有时用保存的录音做一份。刚失败过的不再试，除非 force。
func (s *Service) lodge(ctx context.Context, maker llm.VoiceMaker, m Model, id string, force bool) (string, error) {
	account := maker.Account()
	find := func() (voiceCopy, map[copyKey]voiceCopy, error) {
		copies, err := s.voiceCopies(ctx)
		return copies[copyKey{id, account}], copies, err
	}
	if c, _, err := find(); err != nil || c.remote != "" {
		return c.remote, err
	}
	// 几句话可能同时用到它，只做一份。
	s.copying.Lock()
	defer s.copying.Unlock()
	c, copies, err := find()
	if err != nil || c.remote != "" {
		return c.remote, err
	}
	if c.failure != "" && !force && time.Since(c.tried) < copyRest {
		return "", &noCopy{c.failure}
	}
	remote, made, err := s.settle(ctx, maker, m, id, copies)
	if ctx.Err() != nil && err != nil {
		return "", err
	}
	failure := ""
	if err != nil {
		failure = err.Error()
	}
	if _, err := s.db.Write.ExecContext(ctx, `INSERT INTO voice_copies (voice_id, account, remote, made, error, tried_at) VALUES (?, ?, ?, ?, ?, ?)
		ON CONFLICT (voice_id, account) DO UPDATE SET remote = excluded.remote, made = excluded.made, error = excluded.error, tried_at = excluded.tried_at`, id, account, remote, made, failure, time.Now().Unix()); err != nil {
		return "", err
	}
	if err == nil {
		s.voices.Clear()
		return remote, nil
	}
	slog.Warn("没能在账号里做出音色", "model", m.Name, "voice", id, "error", err)
	if e, ok := errors.AsType[*llm.APIError](err); ok && slices.Contains([]int{http.StatusUnauthorized, http.StatusPaymentRequired, http.StatusTooManyRequests}, e.Status) {
		return "", err // 密钥本身用不了，由 withKeys 换下一个
	}
	return "", &noCopy{failure}
}

// settle 在账号里做出音色。几个密钥可能属于同一个账号，先看看是不是已经有了。
func (s *Service) settle(ctx context.Context, maker llm.VoiceMaker, m Model, id string, copies map[copyKey]voiceCopy) (remote string, made bool, err error) {
	own, err := maker.OwnVoices(ctx)
	if err != nil {
		return "", false, err
	}
	for _, c := range copies {
		if c.voice == id && c.remote != "" && slices.ContainsFunc(own, func(v llm.Voice) bool { return v.ID == c.remote }) {
			return c.remote, c.made, nil
		}
	}
	var brief llm.VoiceBrief
	var sample llm.Sound
	err = s.db.Read.QueryRowContext(ctx, `SELECT name, note, gender, language, mime, data FROM voices WHERE id = ?`, id).Scan(&brief.Name, &brief.Note, &brief.Gender, &brief.Language, &sample.MIME, &sample.Data)
	if errors.Is(err, sql.ErrNoRows) {
		return "", false, store.ErrNotFound
	}
	if err != nil {
		return "", false, err
	}
	start := time.Now()
	draft, usage, err := maker.CloneVoice(ctx, brief, sample)
	s.record(Call{Task: taskTest, Probe: probeVoice}, m, usage, start, err)
	if err != nil {
		return "", false, err
	}
	remote, err = maker.KeepVoice(ctx, draft.ID, brief)
	return remote, err == nil, err
}

func missing(err error) bool {
	if _, ok := errors.AsType[*noCopy](err); ok {
		return true
	}
	e, ok := errors.AsType[*llm.APIError](err)
	return ok && e.Status == http.StatusNotFound
}

// across 先用当前的账号发声。它没有这个音色时重新做一份，或者换一个有的账号。
func (s *Service) across(ctx context.Context, client llm.Provider, m Model, as Timbre, run func(llm.Provider, Timbre) (*llm.Sound, llm.Usage, error)) (*llm.Sound, llm.Usage, error) {
	sound, usage, err := run(client, as)
	maker, ok := client.(llm.VoiceMaker)
	if !ok || !missing(err) {
		return sound, usage, err
	}
	if gone, checkErr := s.vanished(ctx, maker, m, as); checkErr != nil {
		slog.Warn("没能确认音色是否还在", "model", m.Name, "error", checkErr)
	} else if gone {
		if sound, usage, err = run(client, as); !missing(err) {
			return sound, usage, err
		}
	}
	r, ringErr := s.ring(ctx, m.ProviderID)
	if ringErr != nil {
		return sound, usage, err
	}
	for _, i := range r.order(time.Now()) {
		if r.clients[i] == client || r.troubleOf(r.keys[i], time.Now()) != "" {
			continue
		}
		if sound, usage, err := run(r.clients[i], as); err == nil {
			return sound, usage, nil
		}
	}
	return sound, usage, err
}

// vanished 判断自己做的音色是不是在对方那边被删了，是的话忘掉它的编号，下次重新做。
func (s *Service) vanished(ctx context.Context, maker llm.VoiceMaker, m Model, as Timbre) (bool, error) {
	voice, err := s.voiceOf(ctx, m, as)
	if err != nil {
		return false, err
	}
	id, err := s.ownVoiceID(ctx, voice)
	if err != nil || id == "" {
		return false, err
	}
	var remote string
	err = s.db.Read.QueryRowContext(ctx, `SELECT remote FROM voice_copies WHERE voice_id = ? AND account = ?`, id, maker.Account()).Scan(&remote)
	if errors.Is(err, sql.ErrNoRows) || err == nil && remote == "" {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	own, err := maker.OwnVoices(ctx)
	if err != nil || slices.ContainsFunc(own, func(v llm.Voice) bool { return v.ID == remote }) {
		return false, err
	}
	_, err = s.db.Write.ExecContext(ctx, `DELETE FROM voice_copies WHERE voice_id = ? AND remote = ?`, id, remote)
	return err == nil, err
}
