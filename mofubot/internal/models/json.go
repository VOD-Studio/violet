package models

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/VOD-Studio/mofubot/internal/llm"
)

// GenerateJSON 让模型按说明输出一个 JSON 对象并解析到 out。
//
// 不使用各家的结构化输出参数，因为并非所有来源都支持；格式不对时带着错误再试一次。
func (s *Service) GenerateJSON(ctx context.Context, call Call, system string, prompt llm.Message, out any) error {
	messages := []llm.Message{prompt}
	for attempt := range 2 {
		resp, err := s.Generate(ctx, call, llm.Request{System: system, Messages: messages}, nil)
		if err != nil {
			return err
		}
		if resp.Refused {
			return errors.New("模型拒绝处理")
		}
		text := resp.Message.Text()
		if err = parseObject(text, out); err == nil {
			return nil
		}
		if attempt > 0 || resp.Truncated {
			return fmt.Errorf("模型输出不是要求的 JSON: %w", err)
		}
		messages = append(messages, llm.Message{Role: llm.RoleAssistant, Parts: []llm.Part{{Text: text}}},
			llm.UserText("无法解析："+err.Error()+"。只输出一个符合要求的 JSON 对象，不要其他文字。"))
	}
	return nil
}

// parseObject 取出文本中的 JSON 对象，允许模型在前后附带说明或代码围栏。
func parseObject(text string, out any) error {
	start, end := strings.Index(text, "{"), strings.LastIndex(text, "}")
	if start < 0 || end < start {
		return errors.New("没有找到 JSON 对象")
	}
	return json.Unmarshal([]byte(text[start:end+1]), out)
}
