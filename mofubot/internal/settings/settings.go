// Package settings 管理每个站点的运行设置。
package settings

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/internal/store"
)

// ErrInvalid 表示设置内容不合法。
var ErrInvalid = errors.New("设置无效")

// Settings 是一个站点的设置，由后台修改，立即生效。
type Settings struct {
	PersonaID string `json:"persona_id"`
	// PersonaSince 是换成现在这个人设的时间，由 Save 维护。
	PersonaSince time.Time `json:"persona_since,omitzero"`
	// FollowPersona 为真时，换人设后请网站把聊天账号的名字和头像一起换掉。
	FollowPersona bool   `json:"follow_persona"`
	Timezone      string `json:"timezone"`
	Widget        Widget `json:"widget"`
	Limits        Limits `json:"limits"`
	// DisabledFunctions 是网站登记了但不允许使用的功能。
	DisabledFunctions []string `json:"disabled_functions"`
	// GuestsAllowed 决定未登录访客能否对话。
	GuestsAllowed bool `json:"guests_allowed"`
	// RetentionDays 是对话保留天数，0 表示一直保留。
	RetentionDays int `json:"retention_days"`
	// Memory 决定是否保存长期记忆：聊天窗口里按登录用户，聊天室里按聊天室。用户自己还可以单独关闭。
	Memory bool `json:"memory"`
	// Trace 记录每次回答的过程供排查，内容包括用户的问题。默认关闭。
	Trace bool `json:"trace"`
	// Process 决定把回答过程展示到哪一步，见 ProcessModes。
	Process string `json:"process"`
	// Stream 让较长的回答边写边显示，关闭时写完再出现。
	Stream bool `json:"stream"`
	// Chat 是在网站聊天室里发言的设置。
	Chat Chat `json:"chat"`
	// Journal 决定 MofuBot 何时用自己的账号写日记和动态。网站没有登记这类功能时不起作用。
	Journal Journal `json:"journal"`
	// Prompts 是管理员改写过的场景说明，按场景保存，没有改写的使用内置内容。
	Prompts map[string]string `json:"prompts"`
}

// 回答过程的展示方式。
const (
	ProcessOff   = "off"
	ProcessSteps = "steps"
	ProcessFull  = "full"
)

// ProcessModes 依次是不展示、只展示步骤、连同思考的内容。
var ProcessModes = []string{ProcessOff, ProcessSteps, ProcessFull}

// 可以改写说明的场景。
const (
	PromptWindow   = "window"
	PromptGroup    = "group"
	PromptDirect   = "direct"
	PromptComment  = "comment"
	PromptConsider = "consider"
)

const maxPrompt = 8000

// Prompt 返回一个场景的说明，没有改写时为 builtin。
func (s Settings) Prompt(scene, builtin string) string {
	if text := strings.TrimSpace(s.Prompts[scene]); text != "" {
		return text
	}
	return builtin
}

// Journal 是自主发布的设置。
type Journal struct {
	Diary bool `json:"diary"`
	// DiaryTime 是每天写日记的时间，格式为 HH:MM。
	DiaryTime string `json:"diary_time"`
	// DiaryFunction 是发布日记使用的功能，空表示自动选择。
	DiaryFunction string `json:"diary_function"`
	// Moments 是每天随手发的动态数量，在白天随机的时间发出。
	Moments int `json:"moments"`
	// MomentFunction 是发布动态使用的功能，空表示自动选择。
	MomentFunction string `json:"moment_function"`
}

const maxMoments = 10

// Chat 决定 MofuBot 在聊天室里何时、怎样发言。单个聊天室可以另行开启旁听或调整频率。
type Chat struct {
	Enabled bool `json:"enabled"`
	// Frequency 是旁听时看一眼聊天的概率，0 到 1，0 表示从不主动插话。看过之后是否开口由模型判断。
	Frequency float64 `json:"frequency"`
	// Periods 按时段调整积极程度，不影响被 @ 时的回复。
	Periods []Period `json:"periods"`
	// BlockedWords 出现在消息里时不处理该消息，出现在回复里时不发送。
	BlockedWords []string `json:"blocked_words"`
	// Split 把较长的回复分成几条发送。
	Split bool `json:"split"`
	// Typing 按字数模拟打字的停顿。
	Typing bool `json:"typing"`
	// TypoChance 是每条消息出现一个同音错字的概率，0 到 1。
	TypoChance float64 `json:"typo_chance"`
	// Learned 决定使用哪些学到的说法与词语：off、approved（只用审核过的）或 all（除了被拒绝的）。
	Learned string `json:"learned"`
	// ShareLearned 让一个聊天室学到的内容也用在其他聊天室。
	ShareLearned bool `json:"share_learned"`
	// LearnExclude 是不作为学习来源的用户，填写用户 ID 或名称。
	LearnExclude []string `json:"learn_exclude"`
}

// Blocked 判断文本是否含有屏蔽词，不区分大小写。
func Blocked(text string, words []string) bool {
	text = strings.ToLower(text)
	for _, w := range words {
		if w = strings.ToLower(strings.TrimSpace(w)); w != "" && strings.Contains(text, w) {
			return true
		}
	}
	return false
}

// Period 是一天中的一段时间，可以跨过零点。
type Period struct {
	// From 与 To 的格式为 HH:MM。
	From string `json:"from"`
	To   string `json:"to"`
	// Factor 与积极程度相乘，0 表示这段时间不插话。
	Factor float64 `json:"factor"`
}

// FrequencyAt 返回某一时刻的积极程度。base 是站点或聊天室的基础值。
func (c Chat) FrequencyAt(base float64, now time.Time) float64 {
	clock := now.Format("15:04")
	for _, p := range c.Periods {
		if (p.From <= p.To && clock >= p.From && clock < p.To) || (p.From > p.To && (clock >= p.From || clock < p.To)) {
			return min(base*p.Factor, 1)
		}
	}
	return base
}

func (c Chat) validate() error {
	if c.Frequency < 0 || c.Frequency > 1 || c.TypoChance < 0 || c.TypoChance > 1 {
		return fmt.Errorf("%w: 频率与错字概率必须在 0 到 1 之间", ErrInvalid)
	}
	if len(c.Periods) > 24 || len(c.BlockedWords) > 500 {
		return fmt.Errorf("%w: 时段最多 24 个，屏蔽词最多 500 个", ErrInvalid)
	}
	if !slices.Contains([]string{"off", "approved", "all"}, c.Learned) || len(c.LearnExclude) > 500 {
		return fmt.Errorf("%w: 学习内容的使用范围不正确，或排除的用户超过 500 个", ErrInvalid)
	}
	for _, p := range c.Periods {
		if !clock.MatchString(p.From) || !clock.MatchString(p.To) || p.Factor < 0 || p.Factor > 10 {
			return fmt.Errorf("%w: 时段需为 HH:MM，倍数在 0 到 10 之间", ErrInvalid)
		}
	}
	return nil
}

// Widget 是聊天窗口的外观。
type Widget struct {
	// Enabled 默认关闭，只在聊天室里使用时不需要窗口。
	Enabled  bool   `json:"enabled"`
	Color    string `json:"color"`
	Position string `json:"position"`
}

// Limits 是每天的用量上限，0 表示不限制。
type Limits struct {
	GuestMessages int `json:"guest_messages"`
	UserMessages  int `json:"user_messages"`
	Tokens        int `json:"tokens"`
	// Pictures 是整个网站每天生成的图片数。
	Pictures int `json:"pictures"`
	// Voices 是整个网站每天发出的语音数。
	Voices int `json:"voices"`
	// Songs 是整个网站每天唱的歌数。
	Songs int `json:"songs"`
}

// Default 返回新站点的设置。
func Default() Settings {
	return Settings{
		FollowPersona: true, Process: ProcessFull, Stream: true, Timezone: "Asia/Shanghai", GuestsAllowed: true, RetentionDays: 90, Memory: true, DisabledFunctions: []string{},
		Widget:  Widget{Color: "#ff9dbb", Position: "right"},
		Chat:    Chat{Enabled: true, Frequency: 0.5, Periods: []Period{}, BlockedWords: []string{}, Split: true, Typing: true, Learned: "approved", LearnExclude: []string{}},
		Prompts: map[string]string{},
		Journal: Journal{Diary: true, DiaryTime: "22:30"},
		Limits:  Limits{GuestMessages: 20, UserMessages: 200, Tokens: 5_000_000, Pictures: 30, Voices: 100, Songs: 10},
	}
}

var (
	color = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
	clock = regexp.MustCompile(`^([01]\d|2[0-3]):[0-5]\d$`)
)

// Validate 检查设置是否合法。
func (s Settings) Validate() error {
	if _, err := time.LoadLocation(s.Timezone); err != nil || s.Timezone == "" {
		return fmt.Errorf("%w: 时区 %q 不存在", ErrInvalid, s.Timezone)
	}
	if !slices.Contains(ProcessModes, s.Process) {
		return fmt.Errorf("%w: 过程的展示方式不正确", ErrInvalid)
	}
	if !color.MatchString(s.Widget.Color) || !slices.Contains([]string{"left", "right"}, s.Widget.Position) {
		return fmt.Errorf("%w: 窗口颜色需为 #rrggbb，位置需为 left 或 right", ErrInvalid)
	}
	if s.Limits.GuestMessages < 0 || s.Limits.UserMessages < 0 || s.Limits.Tokens < 0 || s.Limits.Pictures < 0 || s.Limits.Voices < 0 || s.Limits.Songs < 0 || s.RetentionDays < 0 {
		return fmt.Errorf("%w: 数值不能为负", ErrInvalid)
	}
	if !clock.MatchString(s.Journal.DiaryTime) || s.Journal.Moments < 0 || s.Journal.Moments > maxMoments {
		return fmt.Errorf("%w: 写日记的时间需为 HH:MM，每天的动态需为 0-%d 条", ErrInvalid, maxMoments)
	}
	for scene, text := range s.Prompts {
		if !slices.Contains([]string{PromptWindow, PromptGroup, PromptDirect, PromptComment, PromptConsider}, scene) || utf8.RuneCountInString(text) > maxPrompt {
			return fmt.Errorf("%w: 场景说明最多 %d 个字，或场景 %q 不存在", ErrInvalid, maxPrompt, scene)
		}
	}
	return s.Chat.validate()
}

// Location 返回站点时区。
func (s Settings) Location() *time.Location {
	loc, err := time.LoadLocation(s.Timezone)
	if err != nil {
		return time.UTC
	}
	return loc
}

// Today 返回站点时区里今天的零点，每日上限从这时算起。
func (s Settings) Today() time.Time {
	now := time.Now().In(s.Location())
	return time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
}

// Service 读写站点设置。
type Service struct{ db *store.DB }

// NewService 创建设置服务。
func NewService(db *store.DB) *Service { return &Service{db} }

// Get 读取设置，未保存过的字段使用默认值。
func (s *Service) Get(ctx context.Context, siteID string) (Settings, error) {
	v := Default()
	var data string
	err := s.db.Read.QueryRowContext(ctx, `SELECT data FROM site_settings WHERE site_id = ?`, siteID).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		return v, nil
	}
	if err != nil {
		return v, err
	}
	return v, json.Unmarshal([]byte(data), &v)
}

// SetPersona 换一个人设，其他设置不变。
func (s *Service) SetPersona(ctx context.Context, siteID, personaID string) error {
	v, err := s.Get(ctx, siteID)
	if err != nil {
		return err
	}
	v.PersonaID = personaID
	return s.Save(ctx, siteID, v)
}

// Save 保存设置。
func (s *Service) Save(ctx context.Context, siteID string, v Settings) error {
	if err := v.Validate(); err != nil {
		return err
	}
	if v.DisabledFunctions == nil {
		v.DisabledFunctions = []string{}
	}
	old, err := s.Get(ctx, siteID)
	if err != nil {
		return err
	}
	v.PersonaSince = old.PersonaSince
	if v.PersonaID != old.PersonaID {
		v.PersonaSince = time.Now()
	}
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return store.MustAffect(s.db.Write.ExecContext(ctx, `INSERT INTO site_settings (site_id, data) SELECT id, ? FROM sites WHERE id = ? ON CONFLICT (site_id) DO UPDATE SET data = excluded.data`, string(raw), siteID))
}
