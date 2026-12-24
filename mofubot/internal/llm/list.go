package llm

import (
	"context"
	"net/url"
	"regexp"
	"slices"
	"strings"
)

// 多数来源只给出模型标识，用途从标识里通用的功能词判断，不依赖任何具体的模型名称。
var usePatterns = []struct {
	use     string
	pattern *regexp.Regexp
}{
	{UseOther, regexp.MustCompile(`rerank|realtime|video|moderation|guard|translat|t2v|i2v|image-?edit|voice-?(clon|conver|design|enroll)|diariz`)},
	{UseSong, regexp.MustCompile(`music|(^|[^a-z])(song|sing(ing)?)([^a-z]|$)`)},
	{UseHearing, regexp.MustCompile(`(^|[^a-z])(asr|stt)([^a-z]|$)|transcri|whisper|speech-?(to-?text|recogni)`)},
	{UseSpeech, regexp.MustCompile(`tts|speech|text-?to-?(speech|audio)`)},
	{UseVoice, regexp.MustCompile(`audio|voice`)},
	{UseEmbedding, regexp.MustCompile(`embed`)},
	{UseImage, regexp.MustCompile(`image|diffusion|(^|[^a-z])(t2i|img|draw|paint)([^a-z]|$)`)},
}

// UseOf 从模型标识判断用途。能唱歌的模型是否用得上还要看来源，见 Sings。
func UseOf(id string) string {
	id = strings.ToLower(id)
	for _, p := range usePatterns {
		if p.pattern.MatchString(id) {
			return p.use
		}
	}
	return UseChat
}

func (p *openAI) List(ctx context.Context) ([]ModelInfo, error) {
	var out struct {
		Data []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
			// 部分聚合服务会声明输入与输出的类型。
			Architecture struct {
				Input  []string `json:"input_modalities"`
				Output []string `json:"output_modalities"`
			} `json:"architecture"`
		} `json:"data"`
	}
	if err := getJSON(ctx, p.cfg.BaseURL+"/models", p.headers(), &out); err != nil {
		return nil, err
	}
	list := make([]ModelInfo, 0, len(out.Data))
	for _, m := range out.Data {
		info := ModelInfo{ID: m.ID, Name: m.Name, Use: UseOf(m.ID), Vision: slices.Contains(m.Architecture.Input, "image")}
		if output := m.Architecture.Output; len(output) > 0 {
			switch {
			case slices.Contains(output, "image"):
				info.Use = UseImage
			case slices.Contains(output, "text"):
				info.Use = UseChat
			}
		}
		list = append(list, info)
	}
	if p.toolkit() != "" {
		list = append(list, toolModels...)
	}
	return list, nil
}

func (p *anthropic) List(ctx context.Context) ([]ModelInfo, error) {
	var list []ModelInfo
	for after := ""; len(list) < 1000; {
		var out struct {
			Data []struct {
				ID   string `json:"id"`
				Name string `json:"display_name"`
			} `json:"data"`
			More bool   `json:"has_more"`
			Last string `json:"last_id"`
		}
		if err := getJSON(ctx, p.cfg.BaseURL+"/v1/models?limit=100"+after, p.headers(), &out); err != nil {
			return nil, err
		}
		for _, m := range out.Data {
			list = append(list, ModelInfo{ID: m.ID, Name: m.Name, Use: UseOf(m.ID)})
		}
		if !out.More || out.Last == "" {
			break
		}
		after = "&after_id=" + url.QueryEscape(out.Last)
	}
	return list, nil
}

func (p *gemini) List(ctx context.Context) ([]ModelInfo, error) {
	var list []ModelInfo
	for page := ""; len(list) < 1000; {
		var out struct {
			Models []struct {
				Name    string   `json:"name"`
				Title   string   `json:"displayName"`
				Methods []string `json:"supportedGenerationMethods"`
			} `json:"models"`
			Next string `json:"nextPageToken"`
		}
		if err := getJSON(ctx, p.cfg.BaseURL+"/models?pageSize=200"+page, p.headers(), &out); err != nil {
			return nil, err
		}
		for _, m := range out.Models {
			id := strings.TrimPrefix(m.Name, "models/")
			info := ModelInfo{ID: id, Name: m.Title, Use: UseOf(id)}
			switch {
			case slices.Contains(m.Methods, "embedContent"):
				info.Use = UseEmbedding
			case slices.Contains(m.Methods, "predict") && info.Use == UseChat:
				info.Use = UseImage
			case !slices.Contains(m.Methods, "generateContent") && !slices.Contains(m.Methods, "predict"):
				info.Use = UseOther
			}
			list = append(list, info)
		}
		if out.Next == "" {
			break
		}
		page = "&pageToken=" + url.QueryEscape(out.Next)
	}
	return list, nil
}
