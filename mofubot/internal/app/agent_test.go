package app

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/coder/websocket"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/connect"
)

const fakeAgent = "MOFUBOT_FAKE_AGENT"

func TestMain(m *testing.M) {
	if os.Getenv(fakeAgent) != "" {
		if os.Getenv("MOFUBOT_ADMIN_TOKEN") != "" {
			os.Exit(3) // MofuBot 自己的密钥不能交给它
		}
		runFakeAgent(os.Stdin, os.Stdout)
		os.Exit(0)
	}
	os.Exit(m.Run())
}

// runFakeAgent 是一个会先请求同意再动手的智能体，记得同一段会话里做过几件事。
func runFakeAgent(r io.Reader, w io.Writer) {
	in := bufio.NewScanner(r)
	type message struct {
		ID     json.RawMessage `json:"id"`
		Method string          `json:"method"`
		Params struct {
			Dir    string `json:"cwd"`
			Prompt []struct {
				Text string `json:"text"`
			} `json:"prompt"`
		} `json:"params"`
		Result struct {
			Outcome struct {
				Outcome string `json:"outcome"`
				Option  string `json:"optionId"`
			} `json:"outcome"`
		} `json:"result"`
	}
	next := func() (m message, ok bool) {
		ok = in.Scan()
		_ = json.Unmarshal(in.Bytes(), &m)
		return m, ok
	}
	update := func(v string) {
		_, _ = fmt.Fprintf(w, `{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"s1","update":%s}}`+"\n", v)
	}
	say := func(v string) {
		text, _ := json.Marshal(v)
		update(`{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":` + string(text) + `}}`)
	}
	dir, count := "", 0
	for {
		m, ok := next()
		if !ok {
			return
		}
		var result string
		switch m.Method {
		case "initialize":
			result = `{"protocolVersion":1}`
		case "session/new":
			dir, result = m.Params.Dir, `{"sessionId":"s1"}`
		case "session/prompt":
			count++
			if m.Params.Prompt[0].Text == "退出" {
				_, _ = fmt.Fprintln(os.Stderr, "内存不够")
				return
			}
			say("我先看看。")
			update(`{"sessionUpdate":"tool_call","toolCallId":"c1","title":"运行 make test","kind":"execute","status":"pending"}`)
			_, _ = fmt.Fprintln(w, `{"jsonrpc":"2.0","id":"ask","method":"session/request_permission","params":{"sessionId":"s1","toolCall":{"toolCallId":"c1","rawInput":{"command":"make test"}},"options":[{"optionId":"always","kind":"allow_always","name":"总是"},{"optionId":"once","kind":"allow_once","name":"这次"},{"optionId":"no","kind":"reject_once","name":"不"}]}}`)
			answer, ok := next()
			if !ok {
				return
			}
			if answer.Method == "session/cancel" {
				result = `{"stopReason":"cancelled"}`
				break
			}
			update(`{"sessionUpdate":"tool_call_update","toolCallId":"c1","status":"completed"}`)
			say(fmt.Sprintf("第 %d 件，在 %s，得到 %s", count, dir, answer.Result.Outcome.Option))
			result = `{"stopReason":"end_turn"}`
		default:
			continue
		}
		_, _ = fmt.Fprintf(w, `{"jsonrpc":"2.0","id":%s,"result":%s}`+"\n", m.ID, result)
	}
}

func (h *harness) addAgent(a connect.Agent) {
	h.t.Helper()
	a.ID, a.Name, a.Enabled, a.Access = "coder", "小码", true, assistant.AccessUsers
	config := h.app.Connections.Settings()
	config.Agents = []connect.Agent{a}
	if _, err := h.app.Connections.Save(h.t.Context(), config); err != nil {
		h.t.Fatal(err)
	}
}

func TestExternalAgent(t *testing.T) {
	t.Setenv("MOFUBOT_ADMIN_TOKEN", "不能泄露")
	h := newHarness(t)
	alice := h.user("alice")
	id := ""
	// 依次回答各次确认，返回确认的标题。
	hand := func(args string, answers ...bool) (titles []string) {
		t.Helper()
		h.model.script(reply{tools: []toolUse{{"mofu_run_agent", args}}}, reply{text: "好了"})
		for _, e := range alice.say(id, "交给小码", func(e assistant.Event) bool {
			if e.Type == assistant.EventStart {
				id = e.ConversationID
			}
			if e.Type == assistant.EventConfirm {
				titles = append(titles, e.Confirmation.Title)
				alice.request("POST", "/confirmations/"+e.Confirmation.ID, map[string]bool{"approve": answers[len(titles)-1]})
			}
			return true
		}) {
			if e.Type == assistant.EventStep && e.Step.Status == "running" && e.Step.Detail != "" {
				titles = append(titles, "正在"+e.Step.Detail)
				answers = append([]bool{true}, answers...)
			}
		}
		return titles
	}
	command := connect.Agent{Command: []string{os.Args[0]}, Env: map[string]string{fakeAgent: "1"}}
	h.addAgent(command)
	titles := strings.Join(hand(`{"agent":"小码","task":"跑测试"}`, true, true), "；")
	if !strings.Contains(titles, "交给外部智能体；小码想要：运行 make test") || !strings.Contains(titles, "正在运行 make test") {
		t.Errorf("应先问要不要交给它，再问它要做的事：%s", titles)
	}
	seen := h.model.lastMessages()
	if !strings.Contains(seen, "第 1 件，在 "+h.app.Connections.Workspace+"，得到 once") || strings.Contains(seen, "我先看看") {
		t.Errorf("应只带回结论，并且只同意一次：%s", seen)
	}
	hand(`{"agent":"小码","task":"再来"}`, true, false)
	if seen := h.model.lastMessages(); !strings.Contains(seen, "第 2 件") || !strings.Contains(seen, "得到 no") {
		t.Errorf("应接着上次的会话，并转告拒绝：%s", seen)
	}
	hand(`{"agent":"小码","task":"再来","fresh":true}`, true, true)
	if seen := h.model.lastMessages(); strings.Count(seen, "第 1 件") != 1 {
		t.Errorf("应重新开始：%s", seen)
	}
	hand(`{"agent":"小码","task":"退出"}`, true)
	if seen := h.model.lastMessages(); !strings.Contains(seen, "程序中途退出：") || !strings.Contains(seen, "内存不够") {
		t.Errorf("应说明退出的原因：%s", seen)
	}

	var out struct{ Runs []connect.Run }
	if h.admin("GET", "connections/runs", nil, &out); len(out.Runs) != 4 || out.Runs[0].Status != connect.RunFailed || out.Runs[3].Status != connect.RunDone || len(out.Runs[3].Steps) != 1 || out.Runs[3].Steps[0].Status != "completed" {
		t.Errorf("记录不完整：%+v", out.Runs)
	}

	// 用户停止时通知它，不留下进行中的任务。
	h.model.script(reply{tools: []toolUse{{"mofu_run_agent", `{"agent":"小码","task":"慢慢来"}`}}}, reply{text: "好了"})
	n := 0
	alice.say(id, "交给小码", func(e assistant.Event) bool {
		if e.Type == assistant.EventConfirm {
			if n++; n == 1 {
				alice.request("POST", "/confirmations/"+e.Confirmation.ID, map[string]bool{"approve": true})
			} else {
				alice.request("POST", "/conversations/"+id+"/stop", nil)
			}
		}
		return true
	})
	if h.admin("GET", "connections/runs", nil, &out); out.Runs[0].Status != connect.RunStopped {
		t.Errorf("应记为停止：%+v", out.Runs[0])
	}

	// 在别的机器上的智能体通过 WebSocket 连接，每条消息是一帧，末尾没有换行。
	remote := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer 密钥" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		stream := websocket.NetConn(r.Context(), conn, websocket.MessageText)
		runFakeAgent(stream, trimmed{stream})
	}))
	defer remote.Close()
	h.addAgent(connect.Agent{URL: strings.Replace(remote.URL, "http", "ws", 1), Headers: map[string]string{"Authorization": "Bearer 密钥"}, Dir: "/srv/app"})
	hand(`{"agent":"小码","task":"跑测试"}`, true, true)
	if seen := h.model.lastMessages(); !strings.Contains(seen, "第 1 件，在 /srv/app") {
		t.Errorf("应能使用远程的智能体：%s", seen)
	}
	h.app.Connections.Close()

	h.model.script(reply{text: "嗯"})
	h.guest("a").say("", "交给小码", nil)
	if strings.Contains(h.model.lastMessages(), "mofu_run_agent") {
		t.Error("没有权限的人不应看到")
	}
}

type trimmed struct{ io.Writer }

func (w trimmed) Write(p []byte) (int, error) {
	_, err := w.Writer.Write([]byte(strings.TrimSuffix(string(p), "\n")))
	return len(p), err
}
