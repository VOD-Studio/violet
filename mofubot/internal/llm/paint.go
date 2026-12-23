package llm

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	maxPicture   = 8 << 20
	paintTimeout = 3 * time.Minute
)

var (
	errNoPicture       = errors.New("模型没有返回图片")
	errPictureTooLarge = errors.New("图片过大")
)

func newPicture(data []byte) (*Picture, error) {
	if len(data) > maxPicture {
		return nil, errPictureTooLarge
	}
	mime := http.DetectContentType(data)
	if !strings.HasPrefix(mime, "image/") {
		return nil, errNoPicture
	}
	return &Picture{MIME: mime, Data: data}, nil
}

func decodePicture(encoded string) (*Picture, error) {
	if base64.StdEncoding.DecodedLen(len(encoded)) > maxPicture+2 {
		return nil, errPictureTooLarge
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return nil, fmt.Errorf("图片内容损坏: %w", err)
	}
	return newPicture(data)
}

// fetchPicture 读取来源给出的图片地址，它只在短时间内有效。
func fetchPicture(ctx context.Context, address string) (*Picture, error) {
	if _, data, ok := splitDataURL(address); ok {
		return decodePicture(data)
	}
	if u, err := url.Parse(address); err != nil || (u.Scheme != "https" && u.Scheme != "http") {
		return nil, errNoPicture
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	resp, err := do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxPicture+1))
	if err != nil {
		return nil, err
	}
	return newPicture(data)
}

// Paint 先使用图片接口。没有这个接口的服务通常让模型在对话中直接返回图片。
func (p *openAI) Paint(ctx context.Context, model, prompt string) (*Picture, Usage, error) {
	ctx, cancel := context.WithTimeout(ctx, paintTimeout)
	defer cancel()
	var out struct {
		Data []struct {
			Base64 string `json:"b64_json"`
			URL    string `json:"url"`
		} `json:"data"`
		Usage struct {
			Input  int `json:"input_tokens"`
			Output int `json:"output_tokens"`
		} `json:"usage"`
	}
	err := postJSON(ctx, p.cfg.BaseURL+"/images/generations", p.headers(), map[string]any{"model": model, "prompt": prompt, "n": 1}, &out)
	if e, ok := errors.AsType[*APIError](err); ok && (e.Status == http.StatusNotFound || e.Status == http.StatusMethodNotAllowed) {
		return p.paintInChat(ctx, model, prompt)
	}
	if err != nil {
		return nil, Usage{}, err
	}
	usage := Usage{Input: out.Usage.Input, Output: out.Usage.Output}
	if len(out.Data) == 0 {
		return nil, usage, errNoPicture
	}
	var picture *Picture
	if out.Data[0].Base64 != "" {
		picture, err = decodePicture(out.Data[0].Base64)
	} else {
		picture, err = fetchPicture(ctx, out.Data[0].URL)
	}
	return picture, usage, err
}

func (p *openAI) paintInChat(ctx context.Context, model, prompt string) (*Picture, Usage, error) {
	var out struct {
		Choices []struct {
			Message struct {
				Images []struct {
					ImageURL struct {
						URL string `json:"url"`
					} `json:"image_url"`
				} `json:"images"`
			} `json:"message"`
		} `json:"choices"`
		Usage struct {
			Input  int `json:"prompt_tokens"`
			Output int `json:"completion_tokens"`
		} `json:"usage"`
	}
	err := postJSON(ctx, p.cfg.BaseURL+"/chat/completions", p.headers(), map[string]any{
		"model": model, "modalities": []string{"image", "text"}, "messages": []any{map[string]any{"role": "user", "content": prompt}},
	}, &out)
	usage := Usage{Input: out.Usage.Input, Output: out.Usage.Output}
	if err != nil {
		return nil, usage, err
	}
	for _, c := range out.Choices {
		for _, image := range c.Message.Images {
			picture, err := fetchPicture(ctx, image.ImageURL.URL)
			return picture, usage, err
		}
	}
	return nil, usage, errNoPicture
}

// Paint 对话模型用 generateContent，专门的图片模型只提供 predict。
func (p *gemini) Paint(ctx context.Context, model, prompt string) (*Picture, Usage, error) {
	ctx, cancel := context.WithTimeout(ctx, paintTimeout)
	defer cancel()
	var out struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Inline struct {
						Data string `json:"data"`
					} `json:"inlineData"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
		Usage struct {
			Input  int `json:"promptTokenCount"`
			Output int `json:"candidatesTokenCount"`
		} `json:"usageMetadata"`
	}
	err := postJSON(ctx, p.endpoint(model, "generateContent"), p.headers(), map[string]any{
		"contents":         []any{map[string]any{"role": "user", "parts": []any{map[string]any{"text": prompt}}}},
		"generationConfig": map[string]any{"responseModalities": []string{"TEXT", "IMAGE"}},
	}, &out)
	if e, ok := errors.AsType[*APIError](err); ok && (e.Status == http.StatusNotFound || e.Status == http.StatusBadRequest) {
		if picture, predictErr := p.predict(ctx, model, prompt); predictErr == nil {
			return picture, Usage{}, nil
		}
	}
	usage := Usage{Input: out.Usage.Input, Output: out.Usage.Output}
	if err != nil {
		return nil, usage, err
	}
	for _, c := range out.Candidates {
		for _, part := range c.Content.Parts {
			if part.Inline.Data != "" {
				picture, err := decodePicture(part.Inline.Data)
				return picture, usage, err
			}
		}
	}
	return nil, usage, errNoPicture
}

func (p *gemini) predict(ctx context.Context, model, prompt string) (*Picture, error) {
	var out struct {
		Predictions []struct {
			Data string `json:"bytesBase64Encoded"`
		} `json:"predictions"`
	}
	if err := postJSON(ctx, p.endpoint(model, "predict"), p.headers(), map[string]any{
		"instances": []any{map[string]any{"prompt": prompt}}, "parameters": map[string]any{"sampleCount": 1},
	}, &out); err != nil {
		return nil, err
	}
	if len(out.Predictions) == 0 {
		return nil, errNoPicture
	}
	return decodePicture(out.Predictions[0].Data)
}
