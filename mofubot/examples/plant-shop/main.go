// Command plant-shop 运行示例网站，演示登录、嵌入聊天窗口与确认操作。
//
// 登录是演示用的：点击名字即视为该用户，不要在真实网站中照搬。
package main

import (
	"context"
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"html/template"
	"log"
	"net/http"
	"os"
	"os/signal"
	"time"

	"github.com/VOD-Studio/mofubot/examples/plant-shop/shop"
	"github.com/VOD-Studio/mofubot/protocol"
	mofubot "github.com/VOD-Studio/mofubot/sdk/go"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	err := run(ctx)
	stop()
	if err != nil {
		log.Fatal(err)
	}
}

func env(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}

func run(ctx context.Context) error {
	key := os.Getenv("MOFUBOT_SITE_KEY")
	if key == "" {
		return errors.New("请设置 MOFUBOT_SITE_KEY，可用 mofubot site add 取得")
	}
	addr, endpoint := env("SHOP_ADDR", "127.0.0.1:8790"), env("MOFUBOT_ENDPOINT", "http://127.0.0.1:8787")
	// 演示每次启动都换新密钥；真实网站应持久保存私钥。
	_, private, err := ed25519.GenerateKey(nil)
	if err != nil {
		return err
	}
	s := shop.New(env("SHOP_URL", "http://"+addr))
	bot, err := s.Connect(endpoint, key, private)
	if err != nil {
		return err
	}
	go bot.Run(ctx)
	server := &http.Server{Addr: addr, Handler: routes(s, bot, env("MOFUBOT_PUBLIC_URL", endpoint)), ReadHeaderTimeout: 5 * time.Second}
	go func() { <-ctx.Done(); _ = server.Close() }()
	log.Printf("示例网站：%s", s.URL)
	if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

var page = template.Must(template.New("").Parse(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>半亩植物店</title>
<style>body{font:16px/1.7 system-ui;max-width:42rem;margin:3rem auto;padding:0 1rem}</style>
<h1>半亩植物店</h1>
<p>当前用户：{{if .User}}{{.User}}（<a href="/logout">退出</a>）{{else}}访客，<a href="/login?as=alice">以 alice 登录</a>{{end}}</p>
<ul>{{range .Plants}}<li><a href="{{.URL}}">{{.Title}}</a>：{{.Body}}</li>{{end}}</ul>
{{if .User}}<h2>我的订单</h2><ul>{{range .Orders}}<li>{{.SKU}} × {{.Quantity}}</li>{{else}}<li>还没有订单</li>{{end}}</ul>{{end}}
<script>
addEventListener("mofubot:ready", ({ detail: bot }) => {
  bot.identity(async () => (await fetch("/mofubot/identity")).text());
  bot.confirm(async (id, approve) => {
    const r = await fetch("/mofubot/confirm", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, approve }) });
    if (!r.ok) throw new Error(await r.text());
  });
  bot.on("open_page", ({ path }) => { location.assign(new URL(path, location.origin)); return "已打开"; });
});
</script>
<script src="{{.Bot}}/widget.js" data-site="{{.SiteID}}" defer></script></html>`))

func routes(s *shop.Shop, bot *mofubot.Client, publicURL string) http.Handler {
	user := func(r *http.Request) string {
		if c, err := r.Cookie("demo_user"); err == nil {
			return c.Value
		}
		return ""
	}
	mux := http.NewServeMux()
	home := func(w http.ResponseWriter, r *http.Request) {
		entries, _ := s.Manifest(r.Context())
		ids := make([]string, len(entries))
		for i, e := range entries {
			ids[i] = e.ID
		}
		docs, _ := s.Documents(r.Context(), ids)
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		if err := page.Execute(w, map[string]any{"User": user(r), "Plants": docs, "Orders": s.Orders(user(r)), "Bot": publicURL, "SiteID": bot.SiteID()}); err != nil {
			log.Print(err)
		}
	}
	mux.HandleFunc("GET /{$}", home)
	mux.HandleFunc("GET /plants/{sku}", home)
	mux.HandleFunc("GET /login", func(w http.ResponseWriter, r *http.Request) {
		http.SetCookie(w, &http.Cookie{Name: "demo_user", Value: r.URL.Query().Get("as"), Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
		http.Redirect(w, r, "/", http.StatusSeeOther)
	})
	mux.HandleFunc("GET /logout", func(w http.ResponseWriter, r *http.Request) {
		http.SetCookie(w, &http.Cookie{Name: "demo_user", Path: "/", MaxAge: -1})
		http.Redirect(w, r, "/", http.StatusSeeOther)
	})
	mux.HandleFunc("GET /mofubot/identity", func(w http.ResponseWriter, r *http.Request) {
		name := user(r)
		if name == "" {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		token, err := bot.SignIdentity(protocol.Identity{Subject: name, Name: name}, 5*time.Minute)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		_, _ = w.Write([]byte(token))
	})
	mux.HandleFunc("POST /mofubot/confirm", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			ID      string `json:"id"`
			Approve bool   `json:"approve"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&in); err != nil {
			http.Error(w, "请求无效", http.StatusBadRequest)
			return
		}
		if err := s.Decide(r.Context(), user(r), in.ID, in.Approve); err != nil {
			http.Error(w, err.Error(), http.StatusConflict)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	return http.NewCrossOriginProtection().Handler(mux)
}
