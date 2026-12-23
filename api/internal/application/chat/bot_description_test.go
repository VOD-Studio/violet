package chat

import (
	"context"
	"strings"
	"testing"

	domainshared "violet-api/internal/domain/shared"
)

func TestUpdateBotDescriptionIsTrimmedAndClearable(t *testing.T) {
	ctx := context.Background()
	svc, _, _, _ := newBotService(t)
	created, err := svc.CreateBot(ctx, CreateBotInput{Name: "Rua", Username: "rua"})
	if err != nil {
		t.Fatal(err)
	}
	if created.Description != "" {
		t.Fatalf("新建 bot 简介应为空: %+v", created)
	}
	botID := domainshared.MustParseID(created.ID)

	text := "  看板娘，爱推荐歌  "
	dto, err := svc.UpdateBot(ctx, UpdateBotInput{ID: botID, Description: &text})
	if err != nil || dto.Description != "看板娘，爱推荐歌" {
		t.Fatalf("简介应去掉首尾空白后保存: %+v, %v", dto, err)
	}

	cleared := "   "
	dto, err = svc.UpdateBot(ctx, UpdateBotInput{ID: botID, Description: &cleared})
	if err != nil || dto.Description != "" {
		t.Fatalf("空白简介应清空: %+v, %v", dto, err)
	}

	tooLong := strings.Repeat("长", 81)
	if _, err := svc.UpdateBot(ctx, UpdateBotInput{ID: botID, Description: &tooLong}); err == nil {
		t.Fatal("超过 80 个字符的简介必须拒绝")
	}
}
