package app

import (
	"net/http"
	"testing"
)

func TestPresetPersonas(t *testing.T) {
	h := newHarness(t)
	var out struct {
		Presets []struct{ ID, Name string } `json:"presets"`
	}
	if code := h.admin("GET", "personas", nil, &out); code != http.StatusOK || len(out.Presets) < 5 {
		t.Fatalf("缺少内置人设：%d %+v", code, out)
	}
	for _, p := range out.Presets {
		got, err := h.app.Assistant.Personas.Get(t.Context(), p.ID)
		if err != nil || got.Name != p.Name {
			t.Fatalf("内置人设不能选用：%+v %v", got, err)
		}
		if _, err := h.app.Assistant.Personas.Save(t.Context(), got); err == nil {
			t.Fatal("内置人设不应能改写")
		}
		got.ID = ""
		if _, err := h.app.Assistant.Personas.Save(t.Context(), got); err != nil {
			t.Fatalf("内置人设 %s 复制后不能保存：%v", got.Name, err)
		}
	}
}
