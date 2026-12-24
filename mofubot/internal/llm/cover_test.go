package llm

import (
	"context"
	"encoding/base64"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestCoverServiceMakesASong(t *testing.T) {
	left, forms := make(chan struct{}, 2), make(chan map[string]string, 10)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/models" {
			_, _ = w.Write([]byte(`{"data":[{"id":"acme-svc","name":"Acme"}]}`))
			return
		}
		if err := r.ParseMultipartForm(1 << 20); err != nil {
			t.Error(err)
			return
		}
		form := map[string]string{"key": r.Header.Get("Authorization")}
		for name, values := range r.MultipartForm.Value {
			form[name] = values[0]
		}
		for name, files := range r.MultipartForm.File {
			file, _ := files[0].Open()
			raw, _ := io.ReadAll(file)
			form[name] = string(raw)
		}
		forms <- form
		say := func(line string) {
			_, _ = w.Write([]byte(line + "\n"))
			w.(http.Flusher).Flush()
		}
		say(`{"stage":"separate","progress":0.5}`)
		switch form["model"] {
		case "silent":
			<-r.Context().Done()
			left <- struct{}{}
		case "refuses":
			say(`{"error":{"message":"没有听到足够的人声"}}`)
		case "breaks":
		default:
			say(`{"stage":"convert","progress":1}`)
			say(`{"start":31.8,"seconds":20.5,"shift":0,"audio":"` + base64.StdEncoding.EncodeToString([]byte("ID3\x04歌")) + `"}`)
		}
	}))
	defer server.Close()
	p := &coverService{ProviderConfig{BaseURL: server.URL, APIKey: "key"}, time.Minute}
	if list, err := p.List(t.Context()); err != nil || !reflect.DeepEqual(list, []ModelInfo{{ID: "acme-svc", Name: "Acme", Use: UseCover}}) {
		t.Fatalf("%+v %v", list, err)
	}
	var seen []string
	cover := func(ctx context.Context, model string, start, seconds float64) (*Sound, Usage, error) {
		seen = nil
		return p.Cover(ctx, model, Original{Data: []byte("song"), Voice: Sound{Data: []byte("voice")}, Start: start, Seconds: seconds},
			func(stage string, _ float64) { seen = append(seen, stage) })
	}

	sound, usage, err := cover(t.Context(), "acme-svc", -1, 45)
	if err != nil || sound.MIME != "audio/mpeg" || usage.Chars != 1 || !reflect.DeepEqual(seen, []string{CoverSeparate, CoverConvert}) {
		t.Fatalf("%+v %+v %v %v", sound, usage, err, seen)
	}
	if form, want := <-forms, map[string]string{"model": "acme-svc", "seconds": "45", "song": "song", "voice": "voice", "key": "Bearer key"}; !reflect.DeepEqual(form, want) {
		t.Errorf("没有指定起点时不能写 0：%v", form)
	}
	if _, _, err := cover(t.Context(), "acme-svc", 0, 0); err != nil {
		t.Error(err)
	}
	if form := <-forms; form["start"] != "0" || form["seconds"] != "" {
		t.Errorf("从头唱到尾：%v", form)
	}
	for model, want := range map[string]string{"refuses": "没有听到足够的人声", "breaks": "中途断开"} {
		if _, usage, err := cover(t.Context(), model, -1, 45); err == nil || !strings.Contains(err.Error(), want) || usage.Chars != 0 {
			t.Errorf("%s：%v", model, err)
		}
	}

	// 取消时要断开，服务才会停下来。
	stopped := errors.New("管理员取消了")
	ctx, cancel := context.WithCancelCause(t.Context())
	time.AfterFunc(20*time.Millisecond, func() { cancel(stopped) })
	if _, _, err := cover(ctx, "silent", -1, 45); !errors.Is(err, stopped) {
		t.Errorf("%v", err)
	}
	p.silence = 50 * time.Millisecond
	if _, _, err := cover(t.Context(), "silent", -1, 45); err == nil || !strings.Contains(err.Error(), "没有响应") {
		t.Errorf("一直没有进度时应放弃：%v", err)
	}
	for range 2 {
		select {
		case <-left:
		case <-time.After(5 * time.Second):
			t.Fatal("没有断开连接")
		}
	}
}
