package llm

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"slices"
	"strconv"
)

const (
	// MaxVoiceSample 是复刻用的录音大小上限。
	MaxVoiceSample = 5 << 20
	// designCount 是一次创建的候选数量，几个候选只按一份试听文字收费。
	designCount = 3
	// ownPages 限制读取自己的音色时翻的页数。
	ownPages = 10
)

// Account 实现 VoiceMaker。
func (p *breeze) Account() string {
	sum := sha256.Sum256([]byte("breeze\x00" + p.cfg.BaseURL + "\x00" + p.cfg.APIKey))
	return hex.EncodeToString(sum[:12])
}

// OwnVoices 实现 VoiceMaker。
func (p *breeze) OwnVoices(ctx context.Context) (list []Voice, err error) {
	query := url.Values{"voice_type": {"personal"}}
	for range ownPages {
		page, next, err := p.library(ctx, query)
		if err != nil {
			return nil, err
		}
		list = append(list, page...)
		if next == "" {
			break
		}
		query.Set("next_page_token", next)
	}
	for i := range list {
		list[i].Group = "自己的音色"
	}
	return list, nil
}

type breezeMeter struct {
	Units int `json:"billable_units"`
}

// CloneVoice 实现 VoiceMaker。
func (p *breeze) CloneVoice(ctx context.Context, brief VoiceBrief, sample Sound) (*VoiceDraft, Usage, error) {
	ctx, cancel := context.WithTimeout(ctx, voiceTimeout)
	defer cancel()
	if len(sample.Data) > MaxVoiceSample {
		return nil, Usage{}, fmt.Errorf("录音最大 %d MB", MaxVoiceSample>>20)
	}
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	_ = form.WriteField("name", brief.Name)
	if brief.Language == "zh" {
		_ = form.WriteField("reference_language_code", "zh") // 只有中文能指定，其余的由它识别
	}
	_ = form.WriteField("remove_background_noise", strconv.FormatBool(brief.Denoise))
	file, err := form.CreateFormFile("files", soundNames[sample.MIME])
	if err != nil {
		return nil, Usage{}, err
	}
	_, _ = file.Write(sample.Data)
	if err := form.Close(); err != nil {
		return nil, Usage{}, err
	}
	resp, err := p.send(ctx, http.MethodPost, "/voice-previews/clone", form.FormDataContentType(), &body)
	if err != nil {
		return nil, Usage{}, err
	}
	defer func() { _ = resp.Body.Close() }()
	var out struct {
		ID     string       `json:"generated_voice_id"`
		Verify bool         `json:"requires_verification"`
		Usage  *breezeMeter `json:"usage"`
	}
	if err := decode(resp.Body, &out); err != nil {
		return nil, Usage{}, err
	}
	var usage Usage
	if out.Usage != nil {
		usage.Chars = out.Usage.Units
	}
	if out.Verify {
		return nil, usage, errors.New("对方要求先验证录音是不是本人，请到它的网站上完成")
	}
	sound, err := p.preview(ctx, out.ID)
	if err != nil {
		return nil, usage, err
	}
	return &VoiceDraft{ID: out.ID, Sound: sound}, usage, nil
}

// DesignVoice 实现 VoiceMaker。
func (p *breeze) DesignVoice(ctx context.Context, brief VoiceBrief) ([]VoiceDraft, Usage, error) {
	ctx, cancel := context.WithTimeout(ctx, voiceTimeout)
	defer cancel()
	body := map[string]any{"voice_description": brief.Look, "preview_count": designCount}
	if brief.Line != "" {
		body["text"] = brief.Line
	}
	if brief.Language != "" {
		body["language_code"] = brief.Language
	}
	var out struct {
		Previews []struct {
			ID string `json:"generated_voice_id"`
		} `json:"previews"`
		Usage *breezeMeter `json:"usage"`
	}
	if err := postJSON(ctx, p.cfg.BaseURL+"/voice-previews/design", p.headers(), body, &out); err != nil {
		return nil, Usage{}, err
	}
	var usage Usage
	if out.Usage != nil {
		usage.Chars = out.Usage.Units
	}
	var drafts []VoiceDraft
	var failed error
	for _, v := range out.Previews {
		sound, err := p.preview(ctx, v.ID)
		if err != nil {
			failed = err
			continue
		}
		drafts = append(drafts, VoiceDraft{ID: v.ID, Sound: sound})
	}
	if len(drafts) == 0 {
		if failed == nil {
			failed = errNoSound
		}
		return nil, usage, failed
	}
	return drafts, usage, nil
}

// preview 下载候选的声音。用无损的格式，以后复刻到别的账号时音质不变差。
func (p *breeze) preview(ctx context.Context, id string) (*Sound, error) {
	resp, err := p.send(ctx, http.MethodGet, "/voice-previews/"+url.PathEscape(id)+"/stream?output_format=wav", "", nil)
	if err != nil {
		return nil, err
	}
	return recording(resp)
}

// recording 读出一段录音，超过复刻的上限时失败。
func recording(resp *http.Response) (*Sound, error) {
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(io.LimitReader(resp.Body, MaxVoiceSample+1))
	if err != nil {
		return nil, err
	}
	if len(data) > MaxVoiceSample {
		return nil, errSoundTooLarge
	}
	return newSound(data)
}

// KeepVoice 实现 VoiceMaker。
func (p *breeze) KeepVoice(ctx context.Context, draft string, brief VoiceBrief) (string, error) {
	body := map[string]any{"voice_name": brief.Name, "language_code": brief.Language}
	if brief.Note != "" {
		body["voice_description"] = brief.Note
	}
	if brief.Gender != "" {
		body["gender"] = brief.Gender
	}
	var out struct {
		ID string `json:"voice_id"`
	}
	if err := postJSON(ctx, p.cfg.BaseURL+"/voice-previews/"+url.PathEscape(draft)+"/save", p.headers(), body, &out); err != nil {
		return "", err
	}
	if out.ID == "" {
		return "", errors.New("对方没有返回音色编号")
	}
	return out.ID, nil
}

// VoiceSample 实现 VoiceMaker。
func (p *breeze) VoiceSample(ctx context.Context, id string) (*Sound, error) {
	var out struct {
		Preview string `json:"preview_url"`
	}
	if err := getJSON(ctx, p.cfg.BaseURL+"/voices/"+url.PathEscape(id), p.headers(), &out); err != nil || out.Preview == "" {
		return nil, err
	}
	// 文件可能放在别的域名下，不能把密钥发过去。
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, out.Preview, nil)
	if err != nil || !slices.Contains([]string{"http", "https"}, req.URL.Scheme) {
		return nil, fmt.Errorf("试听录音的地址不能用：%s", out.Preview)
	}
	resp, err := do(req)
	if err != nil {
		return nil, err
	}
	return recording(resp)
}

// DropVoice 实现 VoiceMaker。
func (p *breeze) DropVoice(ctx context.Context, id string) error {
	resp, err := p.send(ctx, http.MethodDelete, "/voices/"+url.PathEscape(id), "", nil)
	if e, ok := errors.AsType[*APIError](err); ok && e.Status == http.StatusNotFound {
		return nil
	}
	if err != nil {
		return err
	}
	return resp.Body.Close()
}

func (p *breeze) send(ctx context.Context, method, path, kind string, body io.Reader) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, method, p.cfg.BaseURL+path, body)
	if err != nil {
		return nil, err
	}
	for k, v := range p.headers() {
		if v != "" {
			req.Header.Set(k, v)
		}
	}
	if kind != "" {
		req.Header.Set("Content-Type", kind)
	}
	return do(req)
}
