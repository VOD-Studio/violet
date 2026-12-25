package models

import (
	"bytes"
	"cmp"
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"log/slog"
	"maps"
	"math"
	mathrand "math/rand/v2"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
)

// 自动选择从来源列出的模型里为每类任务找一个能用的。来源的声明不可靠也不统一，
// 因此对话、看图、向量和语音都用一次真实请求验证；画图和唱歌按次收费，翻唱要做几分钟，不验证，按顺序备用。

const (
	autoKey = "auto_models"
	// maxProbes 限制每类任务试用的模型数，聚合服务可能有上百个模型。
	maxProbes    = 8
	probeTimeout = time.Minute
	// maxVoices 限制从来源的音色列表里试用几个。
	maxVoices   = 3
	probeTokens = 2000
	// maxPainters 是画图、唱歌和翻唱备用的模型数。
	maxPainters   = 3
	autoInterval  = 24 * time.Hour
	autoSettle    = 3 * time.Second
	detectTimeout = 10 * time.Minute
)

// autoState 记录不需要再次尝试的事。
type autoState struct {
	// Decided 是管理员指定过或已经自动选好的任务，之后即使清空也不再自动填上。
	Decided map[string]bool `json:"decided"`
	// Blind 是试过确定不能看图的模型，键为来源与模型标识。
	Blind map[string]bool `json:"blind"`
}

func decide(ctx context.Context, tx *sql.Tx, task string) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO app_settings (key, data) VALUES (?1, json_object('decided', json_object(?2, json('true')))) ON CONFLICT (key) DO UPDATE SET data = json_patch(data, excluded.data)`, autoKey, task)
	return err
}

func (s *Service) markBlind(ctx context.Context, m Model) error {
	raw, err := json.Marshal(map[string]any{"blind": map[string]bool{blindKey(m): true}})
	if err != nil {
		return err
	}
	_, err = s.db.Write.ExecContext(ctx, `INSERT INTO app_settings (key, data) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET data = json_patch(data, excluded.data)`, autoKey, string(raw))
	return err
}

func blindKey(m Model) string { return m.ProviderID + "/" + m.Model }

func (s *Service) wake() {
	select {
	case s.kick <- struct{}{}:
	default:
	}
}

// Run 在来源变化后和每天一次为没有配置的任务选择模型，并更新价格，直到 ctx 取消。
func (s *Service) Run(ctx context.Context) {
	for {
		s.fill(ctx)
		again := autoInterval
		if !s.updatePrices(ctx) {
			again = listingRetry + time.Minute
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(again):
		case <-s.kick:
			// 添加来源、模型和分配任务往往接连发生，等它们都写完。
			select {
			case <-ctx.Done():
				return
			case <-time.After(autoSettle):
			}
		}
	}
}

func (s *Service) fill(ctx context.Context) {
	providers, err := s.Providers(ctx)
	if err != nil {
		if ctx.Err() == nil {
			slog.Error("读取模型来源失败", "error", err)
		}
		return
	}
	for _, p := range providers {
		if !p.Enabled {
			continue
		}
		if _, err := s.detect(ctx, p.ID, false); err != nil && ctx.Err() == nil && !errors.Is(err, errNoList) {
			slog.Warn("自动选择模型失败", "provider", p.Name, "error", err)
		}
	}
}

var errNoList = fmt.Errorf("%w: 这种来源不能列出模型，请手动添加", ErrInvalid)

// Listing 是来源提供的一个模型，以及价目表里的价格。价格的含义与 Model 相同，查不到时为 0。
type Listing struct {
	llm.ModelInfo
	PriceInput  float64 `json:"price_input"`
	PriceOutput float64 `json:"price_output"`
	PriceCached float64 `json:"price_cached"`
	// PriceReference 表示是其他服务的价格，这个来源没有自己的标价。
	PriceReference bool `json:"price_reference"`
	// Retired 是服务商公布的下线日期，可能还没到，没有公布时为空。
	Retired string `json:"retired,omitempty"`
	// Refused 是服务商拒绝使用这个模型的说明。列表里有的模型不一定能用，例如不再对新用户开放。
	Refused string `json:"refused,omitempty"`
	// Levels 是能选的思考档位，含义与 Model 相同。
	Levels []string `json:"levels,omitempty"`
}

// Catalog 列出来源提供的全部模型。
func (s *Service) Catalog(ctx context.Context, providerID string) ([]Listing, error) {
	list, err := withKeys(ctx, s, providerID, func(client llm.Provider) ([]llm.ModelInfo, error) {
		lister, ok := client.(llm.Lister)
		if !ok {
			return nil, errNoList
		}
		return lister.List(ctx)
	})
	if err != nil {
		return nil, err
	}
	provider, err := s.provider(ctx, providerID)
	if err != nil {
		return nil, err
	}
	out := make([]Listing, len(list))
	if table := s.prices.Load(); table == nil || table.Version != priceVersion {
		_ = s.awaitTable(ctx, listingTimeout)
	}
	for i, m := range list {
		found := s.listed(*provider, m.ID)
		m.Use = settleUse(m.Use, found, provider.Kind)
		m.Vision = m.Vision || found.Vision
		out[i] = Listing{m, found.Input, found.Output, found.Cached, found.Reference, found.Retired, s.refusal(providerID, m.ID), s.levels(*provider, m.ID)}
	}
	return out, nil
}

// Detected 是自动选择的结果。
type Detected struct {
	// Models 是来源提供的模型数。
	Models int `json:"models"`
	// Chosen 是这次为各任务选用的模型名称。
	Chosen map[string]string `json:"chosen"`
	// Missing 是仍然没有可用模型的任务。
	Missing []string `json:"missing"`
}

// Detect 从指定来源为没有模型的任务选择模型，由管理员主动触发，不改变已有的分配。
func (s *Service) Detect(ctx context.Context, providerID string) (*Detected, error) {
	return s.detect(ctx, providerID, true)
}

// detect 在 asked 为假时跳过对话任务和管理员清空过的任务：对话用哪个模型影响费用和效果，应当由人决定。
func (s *Service) detect(ctx context.Context, providerID string, asked bool) (*Detected, error) {
	s.auto.Lock()
	defer s.auto.Unlock()
	ctx, cancel := context.WithTimeout(ctx, detectTimeout)
	defer cancel()
	state := autoState{}
	if err := s.db.Setting(ctx, autoKey, &state); err != nil {
		return nil, err
	}
	if asked || state.Blind == nil {
		state.Blind = map[string]bool{}
	}
	if asked {
		state.Decided = nil
	}
	routes, err := s.Routes(ctx)
	if err != nil {
		return nil, err
	}
	// 管理员手动选的模型可能没有勾选“支持图片输入”，先核对正在使用的。
	if err := s.checkVision(ctx, state); err != nil {
		return nil, err
	}
	open := func(task string) bool { return len(routes[task]) == 0 && !state.Decided[task] }
	out := &Detected{Chosen: map[string]string{}, Missing: []string{}}
	needsVision := open(TaskVision) && !s.SupportsVision(ctx, TaskVision)
	if !asked && !needsVision && !open(TaskEmbedding) && !open(TaskImage) && !open(TaskSpeech) && !open(TaskSong) && !open(TaskCover) && !open(TaskHearing) {
		return out, nil
	}
	list, err := s.Catalog(ctx, providerID)
	if err != nil {
		return nil, err
	}
	out.Models = len(list)
	d := detector{Service: s, provider: providerID, state: state, list: list, out: out}
	if asked && open(TaskChat) {
		if err := d.choose(ctx, TaskChat, d.candidates(llm.UseChat), s.probeChat); err != nil {
			return nil, err
		}
		if err := s.checkVision(ctx, state); err != nil {
			return nil, err
		}
	}
	if open(TaskVision) && !s.SupportsVision(ctx, TaskVision) {
		if err := d.choose(ctx, TaskVision, d.seeing(), s.probeVision); err != nil {
			return nil, err
		}
	}
	if open(TaskEmbedding) {
		if err := d.choose(ctx, TaskEmbedding, d.candidates(llm.UseEmbedding), s.probeEmbedding); err != nil {
			return nil, err
		}
	}
	if open(TaskImage) {
		if found := d.candidates(llm.UseImage); len(found) > 0 {
			if err := d.assign(ctx, TaskImage, found[:min(len(found), maxPainters)]); err != nil {
				return nil, err
			}
		}
	}
	if open(TaskSpeech) {
		if err := d.choose(ctx, TaskSpeech, append(d.candidates(llm.UseSpeech), d.candidates(llm.UseVoice)...), s.probeSpeech); err != nil {
			return nil, err
		}
	}
	if open(TaskSong) {
		// 按首收费，不试唱。便宜的在前，价格未知的在后。
		if found := d.candidates(llm.UseSong); len(found) > 0 {
			price := map[string]float64{}
			for _, m := range d.list {
				price[m.ID] = cmp.Or(m.PriceInput, math.MaxFloat64)
			}
			slices.SortStableFunc(found, func(a, b Model) int { return cmp.Compare(price[a.Model], price[b.Model]) })
			if err := d.assign(ctx, TaskSong, found[:min(len(found), maxPainters)]); err != nil {
				return nil, err
			}
		}
	}
	if open(TaskCover) {
		if found := d.candidates(llm.UseCover); len(found) > 0 {
			if err := d.assign(ctx, TaskCover, found[:min(len(found), maxPainters)]); err != nil {
				return nil, err
			}
		}
	}
	if open(TaskHearing) {
		if err := d.choose(ctx, TaskHearing, append(d.candidates(llm.UseHearing), d.candidates(llm.UseVoice)...), s.probeHearing); err != nil {
			return nil, err
		}
	}
	for _, t := range Tasks {
		// 翻唱要另外运行服务，没有也不算缺。
		if t.ID != TaskCover && !s.Ready(ctx, t.ID) || t.ID == TaskVision && !s.SupportsVision(ctx, t.ID) {
			out.Missing = append(out.Missing, t.Label)
		}
	}
	return out, nil
}

type detector struct {
	*Service
	provider string
	state    autoState
	list     []Listing
	out      *Detected
}

func (d *detector) candidates(use string) (out []Model) {
	for _, m := range d.list {
		if m.Use == use && m.Refused == "" && !retired(m.Retired) {
			out = append(out, Model{ProviderID: d.provider, Name: m.Name, Model: m.ID, Vision: m.Vision})
		}
	}
	return out
}

var seeingWords = regexp.MustCompile(`(^|[^a-z])(vl|vision|visual|omni|multimodal)([^a-z]|$)|\dv([^a-z]|$)`)

// seeing 把来源声明能看图的和标识里带有相关功能词的排在前面。
func (d *detector) seeing() []Model {
	list := slices.DeleteFunc(d.candidates(llm.UseChat), func(m Model) bool { return d.state.Blind[blindKey(m)] })
	rank := func(m Model) int {
		switch {
		case m.Vision:
			return 0
		case seeingWords.MatchString(strings.ToLower(m.Model)):
			return 1
		}
		return 2
	}
	slices.SortStableFunc(list, func(a, b Model) int { return rank(a) - rank(b) })
	return list
}

// retired 判断下线日期是否已经到了。
func retired(date string) bool { return date != "" && date <= time.Now().Format(time.DateOnly) }

// errUnfit 表示模型明确不能胜任，不需要再试。
var errUnfit = errors.New("模型不能完成这项任务")

// unfit 判断试用失败是因为模型不能胜任，而不是网络、额度等暂时的问题。
func unfit(err error) bool {
	if e, ok := errors.AsType[*llm.APIError](err); ok {
		return e.Status == 400 || e.Status == 404 || e.Status == 415 || e.Status == 422
	}
	return errors.Is(err, errUnfit)
}

func (d *detector) choose(ctx context.Context, task string, list []Model, probe func(context.Context, *Model) error) error {
	existing, err := d.Models(ctx)
	if err != nil {
		return err
	}
	for _, m := range list[:min(len(list), maxProbes)] {
		// 已经添加过的模型沿用它的附加参数，试出来的结果合并进去。
		if i := slices.IndexFunc(existing, func(v Model) bool { return v.ProviderID == m.ProviderID && v.Model == m.Model }); i >= 0 {
			m.Extra = maps.Clone(existing[i].Extra)
		}
		err := d.try(ctx, &m, probe)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err == nil {
			m.Vision = task == TaskVision
			return d.assign(ctx, task, []Model{m})
		}
		slog.Info("试用模型没有通过", "task", task, "model", m.Model, "error", err)
	}
	return nil
}

func (s *Service) try(ctx context.Context, m *Model, probe func(context.Context, *Model) error) error {
	ctx, cancel := context.WithTimeout(ctx, probeTimeout)
	defer cancel()
	return probe(ctx, m)
}

// assign 保存选中的模型并分配给任务，已经添加过的模型沿用原来的设置。
func (d *detector) assign(ctx context.Context, task string, chosen []Model) error {
	existing, err := d.Models(ctx)
	if err != nil {
		return err
	}
	var ids, names []string
	for _, m := range chosen {
		saved := &m
		if i := slices.IndexFunc(existing, func(v Model) bool { return v.ProviderID == m.ProviderID && v.Model == m.Model }); i >= 0 {
			saved = &existing[i]
			voice, found := m.Extra["voice"]
			if (m.Vision && !saved.Vision) || (found && saved.Extra["voice"] != voice) {
				saved.Vision, saved.Extra = saved.Vision || m.Vision, m.Extra
				_, err = d.SaveModel(ctx, *saved)
			}
		} else {
			saved, err = d.SaveModel(ctx, m)
		}
		if err != nil {
			return err
		}
		ids, names = append(ids, saved.ID), append(names, saved.Name)
	}
	if err := d.setRoute(ctx, task, ids); err != nil {
		return err
	}
	d.out.Chosen[task] = strings.Join(names, "、")
	slog.Info("已自动选择模型", "task", task, "models", names)
	return d.db.Tx(ctx, func(tx *sql.Tx) error { return decide(ctx, tx, task) })
}

// checkVision 核对对话与图片理解正在使用的模型能不能看图。
func (s *Service) checkVision(ctx context.Context, state autoState) error {
	for _, task := range []string{TaskChat, TaskVision} {
		list, err := s.routed(ctx, task)
		if errors.Is(err, ErrNotConfigured) {
			continue
		}
		if err != nil {
			return err
		}
		m := list[0]
		if m.Vision || state.Blind[blindKey(m)] {
			continue
		}
		switch err := s.try(ctx, &m, s.probeVision); {
		case err == nil:
			m.Vision = true
			if _, err := s.SaveModel(ctx, m); err != nil {
				return err
			}
			slog.Info("模型可以看图", "model", m.Name)
		case errors.Is(err, errUnfit):
			state.Blind[blindKey(m)] = true
		case ctx.Err() != nil:
			return ctx.Err()
		}
	}
	return nil
}

func (s *Service) ask(ctx context.Context, m Model, req llm.Request) (string, error) {
	if m.MaxTokens == 0 {
		m.MaxTokens = probeTokens
	}
	resp, err := s.generate(ctx, Call{Task: taskTest}, m, req, func(llm.Delta) {})
	if err != nil {
		if unfit(err) {
			err = errors.Join(errUnfit, err)
		}
		return "", err
	}
	return resp.Message.Text(), nil
}

// probeChat 带上一个工具，不支持工具调用的模型会在这里报错。
func (s *Service) probeChat(ctx context.Context, m *Model) error {
	text, err := s.ask(ctx, *m, llm.Request{Messages: []llm.Message{llm.UserText("用一句话打个招呼，不要使用工具。")},
		Tools: []llm.ToolSpec{{Name: "now", Description: "读取当前时间", Parameters: json.RawMessage(`{"type":"object","properties":{}}`)}}})
	if err == nil && strings.TrimSpace(text) == "" {
		err = errUnfit
	}
	return err
}

var probeColors = []struct {
	color.RGBA
	name *regexp.Regexp
}{
	{color.RGBA{220, 20, 20, 255}, regexp.MustCompile(`(?i)红|red`)},
	{color.RGBA{20, 160, 40, 255}, regexp.MustCompile(`(?i)绿|green`)},
	{color.RGBA{20, 40, 220, 255}, regexp.MustCompile(`(?i)蓝|blue`)},
	{color.RGBA{250, 220, 0, 255}, regexp.MustCompile(`(?i)黄|yellow`)},
	{color.RGBA{0, 0, 0, 255}, regexp.MustCompile(`(?i)黑|black`)},
}

// probeVision 让模型按顺序说出一张图里的三种颜色。有的服务会忽略图片而不报错，只看状态码不够。
func (s *Service) probeVision(ctx context.Context, m *Model) error {
	pick := mathrand.Perm(len(probeColors))[:3] // #nosec G404 -- 不涉及安全
	img := image.NewRGBA(image.Rect(0, 0, 192, 128))
	for y := range 128 {
		for x := range 192 {
			img.SetRGBA(x, y, probeColors[pick[x/64]].RGBA)
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		return err
	}
	text, err := s.ask(ctx, *m, llm.Request{Messages: []llm.Message{{Role: llm.RoleUser, Parts: []llm.Part{
		{Image: "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())},
		{Text: "这张图从左到右分别是哪三种颜色？只按顺序回答颜色。"},
	}}}})
	if err == nil {
		last := -1
		for _, i := range pick {
			at := probeColors[i].name.FindStringIndex(text)
			if at == nil || at[0] < last {
				err = errUnfit
				break
			}
			last = at[0]
		}
	}
	if errors.Is(err, errUnfit) {
		return errors.Join(err, s.markBlind(ctx, *m))
	}
	return err
}

func (s *Service) probeEmbedding(ctx context.Context, m *Model) error {
	_, err := withKeys(ctx, s, m.ProviderID, func(client llm.Provider) (vectors [][]float32, err error) {
		embedder, ok := client.(llm.Embedder)
		if !ok {
			return nil, errUnfit
		}
		start := time.Now()
		vectors, err = embedder.Embed(ctx, m.Model, []string{"你好"})
		s.record(Call{Task: taskTest, Probe: TaskEmbedding}, *m, llm.Usage{}, start, err)
		return vectors, err
	})
	return err
}

// probeSpeech 顺便找出能用的音色，写进模型的附加参数。
func (s *Service) probeSpeech(ctx context.Context, m *Model) error {
	_, err := withKeys(ctx, s, m.ProviderID, func(client llm.Provider) (struct{}, error) {
		return struct{}{}, s.findVoice(ctx, client, m)
	})
	return err
}

func (s *Service) findVoice(ctx context.Context, client llm.Provider, m *Model) error {
	speaker, ok := client.(llm.Speaker)
	if !ok {
		return errUnfit
	}
	var errs []error
	voices := speaker.Voices(m.Model)
	if lister, ok := client.(llm.VoiceLister); ok && len(voices) == 0 {
		list, err := lister.ListVoices(ctx, m.Model, m.Extra)
		if err != nil {
			return err
		}
		for _, v := range list[:min(len(list), maxVoices)] {
			voices = append(voices, v.ID)
		}
	}
	if chosen, _ := m.Extra["voice"].(string); chosen != "" {
		voices = append([]string{chosen}, voices...) // 先试管理员填写的
	}
	for _, voice := range voices {
		extra := map[string]any{}
		maps.Copy(extra, m.Extra)
		delete(extra, "voice")
		if voice != "" {
			extra["voice"] = voice
		}
		start := time.Now()
		remote, err := s.lodged(ctx, client, *m, voice)
		if err != nil {
			errs = append(errs, err)
			continue
		}
		asked := maps.Clone(extra)
		if remote != "" {
			asked["voice"] = remote
		}
		_, usage, err := speaker.Speak(ctx, m.Model, "你好", "", asked)
		s.record(Call{Task: taskTest, Probe: TaskSpeech}, *m, usage, start, err)
		if err == nil {
			m.Extra = extra
			return nil
		}
		errs = append(errs, err)
		if e, ok := errors.AsType[*llm.APIError](err); !ok || e.Status == http.StatusUnauthorized || e.Status == http.StatusNotFound || e.Status == http.StatusTooManyRequests {
			break // 换音色也没有用
		}
	}
	if len(errs) == 0 {
		return fmt.Errorf("%w：没有可用的音色", errUnfit)
	}
	return errors.Join(errs...)
}

// probeHearing 用一段静音确认接口可用，不检查识别的内容。
func (s *Service) probeHearing(ctx context.Context, m *Model) error {
	_, err := withKeys(ctx, s, m.ProviderID, func(client llm.Provider) (string, error) {
		listener, ok := client.(llm.Listener)
		if !ok {
			return "", errUnfit
		}
		start := time.Now()
		text, usage, err := listener.Listen(ctx, m.Model, llm.Silence(time.Second))
		s.record(Call{Task: taskTest, Probe: TaskHearing}, *m, usage, start, err)
		return text, err
	})
	return err
}
