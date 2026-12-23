package app

import (
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/adminclient"
	"github.com/VOD-Studio/mofubot/internal/exam"
)

func TestExam(t *testing.T) {
	h := newHarness(t)
	h.model.script(
		reply{tools: []toolUse{{"mofu_search", `{"query":"虎尾兰"}`}}}, reply{text: "两到三周浇一次，见[虎尾兰](https://plants.example/plants/snake)"},
		reply{text: "每天都要浇水"},
	)
	h.model.reply("没有人点名叫你", `{"action":"reply","message":1,"why":"想接话"}`)
	listed, err := h.app.Sites.Get(t.Context(), h.siteID)
	if err != nil {
		t.Fatal(err)
	}
	c := adminclient.Client{Endpoint: h.url, Token: adminToken, HTTP: &http.Client{Timeout: time.Minute}}
	q := exam.Question{Ask: "虎尾兰多久浇一次水", Want: []string{"两周|两到三周"}, Source: "/plants/snake"}
	first, err := exam.Run(t.Context(), c, listed.Name, exam.Paper{Questions: []exam.Question{q}}, 1)
	if err != nil || first[0].Passed != 1 {
		t.Fatalf("应当通过：%+v %v", first, err)
	}
	second, err := exam.Run(t.Context(), c, listed.Name, exam.Paper{Questions: []exam.Question{q}, Chats: []exam.Chat{
		{Name: "提问", Lines: []string{"小红：有人在吗"}, Speak: true}, {Name: "私事", Lines: []string{"小红：@小明 晚上见"}},
	}}, 1)
	if err != nil {
		t.Fatal(err)
	}
	if second[0].Passed != 0 || !strings.Contains(second[0].Note, "没有提到") || second[1].Passed != 1 || second[2].Passed != 0 {
		t.Errorf("结果不符：%+v", second)
	}
	if better, worse := exam.Compare(first, second); len(better) != 0 || !slices.Equal(worse, []string{q.Ask}) {
		t.Errorf("对照不符：%v %v", better, worse)
	}
	var left int
	if err := h.app.db.Read.QueryRow(`SELECT (SELECT count(*) FROM conversations) + (SELECT count(*) FROM chat_messages)`).Scan(&left); err != nil || left != 0 {
		t.Errorf("不应留下记录：%d %v", left, err)
	}
	if list, err := exam.Chats(); err != nil || len(list) < 10 {
		t.Errorf("自带的片段有问题：%d %v", len(list), err)
	}
}
