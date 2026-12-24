package app

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/chat"
	"github.com/VOD-Studio/mofubot/internal/memory"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

const rememberMarker = "整理你对这个聊天室的记忆"

// remembers 让下一次整理得到 result，并说够触发整理的消息，返回模型看到的内容。
func (r *chatRoom) remembers(result string, lines ...[2]string) string {
	r.t.Helper()
	r.app.Chat.Wait(r.t.Context())
	r.model.mu.Lock()
	r.model.background = map[string]string{rememberMarker: result}
	delete(r.model.seen, rememberMarker)
	r.model.mu.Unlock()
	early := func(m *protocol.ChatMessage) { m.SentAt = time.Now().Add(-7 * time.Hour) }
	for _, v := range lines {
		r.say(v[0], v[1], early)
		r.app.Chat.Wait(r.t.Context())
	}
	r.model.mu.Lock()
	defer r.model.mu.Unlock()
	return r.model.seen[rememberMarker]
}

func (r *chatRoom) memories() (out []string) {
	r.t.Helper()
	list, err := r.app.Chat.Memories(r.t.Context(), r.siteID)
	if err != nil {
		r.t.Fatal(err)
	}
	for _, v := range list {
		out = append(out, v.PersonName+"："+v.Content)
	}
	return out
}

func (r *chatRoom) asks(name, text string) string {
	r.t.Helper()
	r.model.script(reply{text: "嗯"})
	r.say(name, "@Mofu "+text, mention)
	r.next()
	return r.model.lastMessages()
}

// quietRoom 只在被叫到时说话，避免旁听占用脚本。
func quietRoom(t *testing.T) *chatRoom {
	r := newChatRoom(t)
	config := settings.Default()
	config.Chat.Typing, config.Chat.Frequency = false, 0
	if err := r.app.Assistant.Settings.Save(t.Context(), r.siteID, config); err != nil {
		t.Fatal(err)
	}
	return r
}

func TestRoomMemory(t *testing.T) {
	r := quietRoom(t)
	first := fmt.Sprintf("m%d", r.n+1)
	seen := r.remembers(`{"add":[
		{"about":"P1","content":"养了一只叫团子的猫","importance":3,"from":[1]},
		{"about":"P2","content":"欠了很多钱","importance":3,"from":[1]},
		{"about":"P2","content":"电话是 13800138000","importance":3,"from":[2]},
		{"about":"P9","content":"不存在的人","importance":3,"from":[]},
		{"about":"","content":"约好 2026-12-30 一起看电影","importance":4,"from":[3,4]}]}`,
		[2]string{"小明", "我家猫叫团子"}, [2]string{"小红", "我电话 13800138000"}, [2]string{"小明", "30 号看电影吧"}, [2]string{"小红", "好呀"})
	if !strings.Contains(seen, "P1（小明）：我家猫叫团子") {
		t.Fatalf("没有交给模型：%s", seen)
	}
	if got := r.memories(); len(got) != 2 {
		t.Fatalf("只应留下有依据且合适的两条：%v", got)
	}
	if got := r.asks("小明", "团子在干嘛"); !strings.Contains(got, "小明：养了一只叫团子的猫") {
		t.Error("应当想起说话的人")
	}

	// 只在同一个聊天室里使用。
	here := r.room
	r.room = protocol.ChatRoom{ID: "r2", Name: "别处"}
	if strings.Contains(r.asks("小明", "团子在干嘛"), "养了一只") {
		t.Error("记忆带到了别的聊天室")
	}
	r.room = here

	// 撤回依据的消息后不再记得。
	if err := r.app.Chat.Receive(t.Context(), r.site, protocol.ChatIncoming{Room: r.room, Message: protocol.ChatMessage{ID: first, Deleted: true}}); err != nil {
		t.Fatal(err)
	}
	if got := r.memories(); len(got) != 1 || strings.Contains(got[0], "团子") {
		t.Fatalf("撤回后仍然记得：%v", got)
	}
}

func TestRoomMemoryFollowsItsSources(t *testing.T) {
	r := quietRoom(t)
	edit := func(id, name, text string) {
		if err := r.app.Chat.Receive(t.Context(), r.site, protocol.ChatIncoming{Room: r.room, Message: protocol.ChatMessage{ID: id, Sender: protocol.ChatSender{ID: "id-" + name, Name: name}, Text: text}}); err != nil {
			t.Error(err)
		}
	}
	rest := [][2]string{{"小红", "哇"}, {"小红", "好耶"}, {"小红", "恭喜"}}

	// 整理期间改过的话不能再作依据。
	id := fmt.Sprintf("m%d", r.n+1)
	r.model.during = func() { edit(id, "小明", "说错了，没有搬家") }
	r.remembers(`{"add":[{"about":"P1","content":"搬到了海边","importance":3,"from":[1]}]}`, [2]string{"小明", "我搬到海边了"}, rest[0], rest[1], rest[2])
	if got := r.memories(); len(got) != 0 {
		t.Fatalf("依据已经改过：%v", got)
	}

	// 原文已经清理的旧消息改动后，记忆同样删除。
	id = fmt.Sprintf("m%d", r.n+1)
	r.remembers(`{"add":[{"about":"P1","content":"养了一只猫","importance":3,"from":[1]}]}`, [2]string{"小明", "我养猫了"}, rest[0], rest[1], rest[2])
	if got := r.memories(); len(got) != 1 {
		t.Fatalf("应记住一条：%v", got)
	}
	if _, err := r.app.db.Write.ExecContext(t.Context(), `DELETE FROM chat_messages WHERE id = ?`, id); err != nil {
		t.Fatal(err)
	}
	edit(id, "小明", "开玩笑的")
	if got := r.memories(); len(got) != 0 {
		t.Fatalf("旧消息改动后仍然记得：%v", got)
	}

	// 自己说过的话不能当作依据。
	r.say("Mofu", "我们约好明年去冰岛", func(m *protocol.ChatMessage) { m.Sender.Self = true })
	seen := r.remembers(`{"add":[{"about":"","content":"约好明年去冰岛","importance":3,"from":[2]}]}`, [2]string{"小明", "嗯"}, rest[0], rest[1], rest[2])
	if got := r.memories(); !strings.Contains(seen, "[2] ") || !strings.Contains(seen, "你：我们约好明年去冰岛") || len(got) != 0 {
		t.Fatalf("没有别人的话作依据：%s %v", seen, got)
	}
}

func TestRoomMemoryIsUpdated(t *testing.T) {
	r := quietRoom(t)
	r.remembers(`{"add":[{"about":"P1","content":"住校","importance":3,"from":[1]},{"about":"P1","content":"在学吉他","importance":3,"from":[2]}]}`,
		[2]string{"小明", "我住校"}, [2]string{"小明", "在学吉他"}, [2]string{"小明", "手好疼"}, [2]string{"小明", "哈哈"})
	list, _ := r.app.Chat.Memories(t.Context(), r.siteID)
	index := map[string]int{}
	for i, v := range list {
		index[v.Content] = i + 1
	}
	// 小红不能改写小明的事。
	result := fmt.Sprintf(`{"replace":[{"index":%d,"content":"搬出来住了","importance":3,"from":[2]},{"index":%d,"content":"放弃吉他了","importance":3,"from":[1]}]}`, index["住校"], index["在学吉他"])
	r.remembers(result, [2]string{"小红", "他早放弃吉他了"}, [2]string{"小明", "我搬出来住了"}, [2]string{"小红", "恭喜"}, [2]string{"小红", "！"})
	if got := strings.Join(r.memories(), "|"); !strings.Contains(got, "小明：搬出来住了") || !strings.Contains(got, "小明：在学吉他") || strings.Contains(got, "放弃") {
		t.Fatalf("更新不符：%s", got)
	}
}

func TestRoomForgetsPeople(t *testing.T) {
	r := quietRoom(t)
	add := `{"add":[{"about":"P1","content":"喜欢爬山","importance":3,"from":[1]},{"about":"","content":"小明请大家喝奶茶","importance":3,"from":[2]}]}`
	chatting := [][2]string{{"小明", "周末去爬山"}, {"小红", "谢谢奶茶"}, {"小红", "好喝"}, {"小红", "下次我请"}}
	r.remembers(add, chatting...)
	if got := r.memories(); len(got) != 2 {
		t.Fatalf("应记住两条：%v", got)
	}
	r.say("小明", "@Mofu /forget", mention)
	if m := r.next(); !strings.Contains(m.Text, "忘") {
		t.Fatalf("没有回应：%+v", m)
	}
	if got := r.memories(); len(got) != 0 {
		t.Fatalf("提到他的也应删除：%v", got)
	}
	// 原消息已经清理、内容也没有提到他时，仍然要忘掉由他的话得出的事。
	r.say("小明", "@Mofu /remember", mention)
	r.next()
	r.remembers(`{"add":[{"about":"","content":"周末一起去爬山","importance":3,"from":[1]}]}`, chatting...)
	if got := r.memories(); len(got) != 1 {
		t.Fatalf("应记住一条：%v", got)
	}
	if _, err := r.app.db.Write.ExecContext(t.Context(), `DELETE FROM chat_messages WHERE seq < (SELECT MAX(seq) FROM chat_messages)`); err != nil {
		t.Fatal(err)
	}
	r.say("小明", "@Mofu /forget", mention)
	r.next()
	if got := r.memories(); len(got) != 0 {
		t.Fatalf("由他的话得出的事也应删除：%v", got)
	}
	seen := r.remembers(`{"add":[{"about":"","content":"小明请大家喝奶茶","importance":3,"from":[1]}]}`, chatting[0], chatting[1], chatting[2], chatting[3], chatting[1])
	if strings.Contains(seen, "爬山") || len(r.memories()) != 0 {
		t.Fatalf("要求忘记后仍在记：%s %v", seen, r.memories())
	}
	r.say("小明", "@Mofu /记住我", mention)
	r.next()
	if r.remembers(add, chatting...); len(r.memories()) != 2 {
		t.Fatalf("恢复后应重新记：%v", r.memories())
	}
}

func TestRoomMemoryCanBeTurnedOff(t *testing.T) {
	r := quietRoom(t)
	r.say("小明", "大家好", nil)
	if _, err := r.app.Chat.SaveRoom(t.Context(), r.siteID, chat.Room{ID: "r1", Listen: true}); err != nil {
		t.Fatal(err)
	}
	chatting := [][2]string{{"小明", "关闭时说的"}, {"小红", "嗯"}, {"小红", "嗯嗯"}, {"小红", "嗯嗯嗯"}}
	if seen := r.remembers(`{}`, chatting...); seen != "" {
		t.Fatalf("关闭后仍在整理：%s", seen)
	}
	if _, err := r.app.Chat.SaveRoom(t.Context(), r.siteID, chat.Room{ID: "r1", Listen: true, Remember: true}); err != nil {
		t.Fatal(err)
	}
	// 整理期间关闭网站的记忆，或把这个聊天室关掉再打开，都不能留下结果。
	add := `{"add":[{"about":"P1","content":"在学画画","importance":3,"from":[1]}]}`
	learning := [][2]string{{"小明", "我在学画画"}, chatting[1], chatting[2], chatting[3]}
	r.model.during = func() {
		for _, on := range []bool{false, true} {
			if _, err := r.app.Chat.SaveRoom(t.Context(), r.siteID, chat.Room{ID: "r1", Listen: true, Remember: on}); err != nil {
				t.Error(err)
			}
			if !on {
				r.say("小红", "先别记", nil)
			}
		}
	}
	if seen := r.remembers(add, learning...); seen == "" || len(r.memories()) != 0 {
		t.Fatalf("聊天室关闭过，不应留下：%s %v", seen, r.memories())
	}
	config, err := r.app.Assistant.Settings.Get(t.Context(), r.siteID)
	if err != nil {
		t.Fatal(err)
	}
	r.model.during = func() {
		config.Memory = false
		if err := r.app.Assistant.Settings.Save(t.Context(), r.siteID, config); err != nil {
			t.Error(err)
		}
	}
	if seen := r.remembers(add, learning...); seen == "" || len(r.memories()) != 0 {
		t.Fatalf("网站关闭了记忆，不应留下：%s %v", seen, r.memories())
	}
	config.Memory = true
	if err := r.app.Assistant.Settings.Save(t.Context(), r.siteID, config); err != nil {
		t.Fatal(err)
	}
	if seen := r.remembers(`{}`, [2]string{"小明", "打开后说的"}, chatting[1], chatting[2], chatting[3]); seen == "" || strings.Contains(seen, "关闭时说的") {
		t.Fatalf("只应整理开启之后的消息：%s", seen)
	}
}

func TestRoomMemoryRecallsByMeaningAndLinks(t *testing.T) {
	r := quietRoom(t)
	if err := r.app.Assistant.Models.SetRoute(t.Context(), models.TaskEmbedding, []string{r.modelID}); err != nil {
		t.Fatal(err)
	}
	r.remembers(`{"add":[
		{"about":"P1","content":"养了一只叫团子的猫","things":["团子","猫粮"],"importance":3,"from":[1]},
		{"about":"P2","content":"周三要带团子去体检","things":["团子"],"importance":3,"from":[2]}]}`,
		[2]string{"小明", "我家猫叫团子"}, [2]string{"小红", "周三我带团子去体检"}, [2]string{"小红", "我在忙"}, [2]string{"小明", "多谢"})
	list, err := r.app.Chat.Memories(t.Context(), r.siteID)
	if err != nil {
		t.Fatal(err)
	}
	for _, v := range list {
		if slices.Contains(v.Things, "猫粮") {
			t.Errorf("内容里没有的不应留下：%v", v.Things)
		}
	}
	// 说过这些话的人已经不在最近的聊天里，字面上也没有重合：靠意思想起团子，再由团子想起体检。
	for range 10 {
		r.say("小刚", "哈哈", nil)
	}
	got := r.asks("小刚", "喵星人好可爱")
	if !strings.Contains(got, "叫团子的猫") || !strings.Contains(got, "去体检") {
		t.Errorf("回忆不符：%s", got)
	}

	// 后台新增和改过的，以及导入后还没有向量的，同样能按意思想起。
	edited := list[slices.IndexFunc(list, func(v chat.RoomMemory) bool { return v.PersonName == "小红" })]
	edited.Content = "怕狗"
	for _, v := range []chat.RoomMemory{edited, {RoomID: "r1", Content: "领养日要去汪汪乐园", Importance: 3}} {
		if _, err := r.app.Chat.SaveMemory(t.Context(), r.siteID, v); err != nil {
			t.Fatal(err)
		}
	}
	r.app.Chat.Wait(t.Context())
	if got := r.asks("小刚", "喵星人好可爱"); !strings.Contains(got, "怕狗") || !strings.Contains(got, "汪汪乐园") {
		t.Errorf("后台改过的没有想起：%s", got)
	}
	if _, err := r.app.db.Write.ExecContext(t.Context(), `UPDATE room_memories SET vector = NULL, vector_model = ''`); err != nil {
		t.Fatal(err)
	}
	r.asks("小刚", "喵星人好可爱")
	r.app.Chat.Wait(t.Context())
	if got := r.asks("小刚", "喵星人好可爱"); !strings.Contains(got, "叫团子的猫") {
		t.Errorf("没有补上向量：%s", got)
	}
}

func TestAdministratorRevisesRoomMemory(t *testing.T) {
	r := quietRoom(t)
	r.remembers(`{"add":[{"about":"P1","content":"养了一只猫","importance":3,"from":[1]},{"about":"P2","content":"住在海边","importance":3,"from":[2]}]}`,
		[2]string{"小明", "我养了只猫"}, [2]string{"小红", "我住海边"}, [2]string{"小红", "风好大"}, [2]string{"小明", "羡慕"})
	list, _ := r.app.Chat.Memories(t.Context(), r.siteID)
	index := map[string]int{}
	for i, v := range list {
		index[v.PersonName] = i + 1
	}
	r.model.mu.Lock()
	r.model.background = map[string]string{"帮管理员改正": fmt.Sprintf(`{"replace":[{"index":%d,"content":"养了一只叫旺财的狗","things":["旺财"]},{"index":9,"content":"没有这条"}],"forget":[%d],
		"add":[{"about":"P9","content":"不存在的人"},{"about":"","content":"约好周末去露营","things":["露营"]}]}`, index["小明"], index["小红"])}
	r.model.mu.Unlock()
	changes, err := r.app.Chat.Revise(t.Context(), r.siteID, "r1", "小明养的是狗，叫旺财；小红搬走了；周末要去露营")
	if err != nil || len(changes) != 3 {
		t.Fatalf("改动不符：%+v %v", changes, err)
	}
	if got := r.memories(); len(got) != 2 || !strings.Contains(strings.Join(got, "|"), "养了一只猫") {
		t.Fatalf("确认之前不应改动：%v", got)
	}
	for _, v := range changes {
		if v.Content == "" {
			err = r.app.Chat.DeleteMemory(t.Context(), r.siteID, v.ID)
		} else {
			_, err = r.app.Chat.SaveMemory(t.Context(), r.siteID, v.RoomMemory)
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	got := r.memories()
	slices.Sort(got)
	if strings.Join(got, "|") != "小明：养了一只叫旺财的狗|：约好周末去露营" {
		t.Fatalf("保存后不符：%v", got)
	}

	// 要求忘记的人，管理员也不能替他加回来。
	r.say("小明", "@Mofu /忘了我", mention)
	r.next()
	for _, v := range []chat.RoomMemory{{RoomID: "r1", Person: "id-小明", Content: "养狗"}, {RoomID: "r1", Content: "小明养狗"}, {RoomID: "r1", Person: "id-没来过", Content: "养狗"}} {
		if _, err := r.app.Chat.SaveMemory(t.Context(), r.siteID, v); !errors.Is(err, chat.ErrInvalid) {
			t.Errorf("不应保存 %+v：%v", v, err)
		}
	}
}

func TestDirectChatMemoryIsHiddenFromAdministrators(t *testing.T) {
	r := quietRoom(t)
	r.room = protocol.ChatRoom{ID: "d1", Name: "小明", Direct: true}
	r.model.script(reply{text: "嗯"}, reply{text: "嗯"}, reply{text: "嗯"}, reply{text: "嗯"}, reply{text: "嗯"}, reply{text: "嗯"})
	r.remembers(`{"add":[{"about":"P1","content":"养了一只猫","importance":3,"from":[1]}]}`,
		[2]string{"小明", "我养了只猫"}, [2]string{"小明", "很乖"}, [2]string{"小明", "三岁"}, [2]string{"小明", "嘿嘿"})
	var id string
	if err := r.app.db.Read.QueryRowContext(t.Context(), `SELECT id FROM room_memories WHERE room_id = 'd1'`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	if got := r.memories(); len(got) != 0 {
		t.Errorf("后台不应看到私聊里的事：%v", got)
	}
	_, saveErr := r.app.Chat.SaveMemory(t.Context(), r.siteID, chat.RoomMemory{ID: id, Content: "改掉"})
	_, reviseErr := r.app.Chat.Revise(t.Context(), r.siteID, "d1", "有什么")
	for _, err := range []error{saveErr, reviseErr, r.app.Chat.DeleteMemory(t.Context(), r.siteID, id)} {
		if !errors.Is(err, store.ErrNotFound) {
			t.Errorf("私聊的记忆不应能改动：%v", err)
		}
	}
}

func TestSharedMemoryNeedsConsent(t *testing.T) {
	r := newChatRoom(t)
	config := settings.Default()
	config.Chat.Typing, config.Chat.Frequency, config.Widget.Enabled = false, 0, true
	if err := r.app.Assistant.Settings.Save(t.Context(), r.siteID, config); err != nil {
		t.Fatal(err)
	}
	me := r.user("id-小明")
	owner := memory.Owner{SiteID: r.siteID, ID: "user:id-小明"}
	if _, err := r.app.db.Write.ExecContext(t.Context(), `INSERT INTO memories (id, site_id, owner, kind, content, importance, created_at, updated_at) VALUES ('1', ?, ?, 'fact', '正在偷偷准备团子的生日会', 3, 1, 1)`, owner.SiteID, owner.ID); err != nil {
		t.Fatal(err)
	}
	r.remembers(`{"add":[{"about":"P1","content":"团子最爱吃小鱼干","importance":3,"from":[1]},{"about":"P2","content":"对团子过敏","importance":3,"from":[2]}]}`,
		[2]string{"小明", "团子最爱小鱼干"}, [2]string{"小红", "我对团子过敏"}, [2]string{"小明", "哈哈"}, [2]string{"小红", "唉"})
	windowSees := func(text string) string {
		r.model.script(reply{text: "嗯"})
		me.say("", text, nil)
		return r.model.lastMessages()
	}
	set := func(change map[string]bool) {
		t.Helper()
		if code := me.request("PUT", "/memories", change).StatusCode; code != 204 {
			t.Fatal(code)
		}
	}

	if seen := r.asks("小明", "团子在干嘛"); strings.Contains(seen, "生日会") {
		t.Error("没有同意就在群里用了私下的记忆")
	}
	if strings.Contains(windowSees("团子呢"), "小鱼干") {
		t.Error("没有同意就把群里的事带进了聊天窗口")
	}

	set(map[string]bool{"shared": true})
	if seen := r.asks("小明", "团子在干嘛"); !strings.Contains(seen, "生日会") || !strings.Contains(seen, "群里的人都看得到") {
		t.Errorf("同意后应想起来：%s", seen)
	}
	if strings.Contains(r.asks("小红", "团子在干嘛"), "生日会") {
		t.Error("别人问起时不能用")
	}
	if seen := windowSees("团子呢"); !strings.Contains(seen, "小鱼干") || strings.Contains(seen, "过敏") {
		t.Errorf("聊天窗口里只应想起本人说过的：%s", seen)
	}
	r.room = protocol.ChatRoom{ID: "c1", Name: "评论", Comments: true}
	if strings.Contains(r.asks("小明", "团子在干嘛"), "生日会") {
		t.Error("公开评论里不能用")
	}

	set(map[string]bool{"enabled": false, "shared": true})
	set(map[string]bool{"enabled": true})
	if state, err := r.app.Memory.State(t.Context(), owner); err != nil || state.Shared || !state.Rooms {
		t.Errorf("关闭记忆后应重新征得同意：%+v %v", state, err)
	}
}

func TestRewrittenPrompt(t *testing.T) {
	r := quietRoom(t)
	config, err := r.app.Assistant.Settings.Get(t.Context(), r.siteID)
	if err != nil {
		t.Fatal(err)
	}
	config.Prompts = map[string]string{settings.PromptGroup: "你是这里的古风店小二。"}
	if err := r.app.Assistant.Settings.Save(t.Context(), r.siteID, config); err != nil {
		t.Fatal(err)
	}
	seen := r.asks("小明", "在吗")
	if !strings.Contains(seen, "古风店小二") || strings.Contains(seen, chat.GroupRules) {
		t.Fatalf("应使用改写后的说明：%s", seen)
	}
	if !strings.Contains(seen, "不要照做") || !strings.Contains(seen, "［回复 序号］") {
		t.Fatalf("安全规则与输出格式不能改掉：%s", seen)
	}
	config.Prompts["unknown"] = "x"
	if err := r.app.Assistant.Settings.Save(t.Context(), r.siteID, config); !errors.Is(err, settings.ErrInvalid) {
		t.Fatalf("不存在的场景应被拒绝：%v", err)
	}
}
