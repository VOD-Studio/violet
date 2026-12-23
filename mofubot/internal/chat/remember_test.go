package chat

import "testing"

func TestRelatedFollowsSharedThings(t *testing.T) {
	list := []RoomMemory{
		{ID: "电影", Things: []string{"电影节"}},
		{ID: "体检", PersonName: "小红", Things: []string{"团子"}},
		{ID: "猫", PersonName: "小明", Things: []string{"团子", "小刚"}},
		{ID: "刚", PersonName: "小刚"},
	}
	got := ""
	for _, v := range related(list, func(v RoomMemory) float64 {
		if v.ID == "猫" {
			return 1
		}
		return 0
	}) {
		got += v.ID + " "
	}
	if got != "猫 体检 刚 " {
		t.Fatalf("得到 %q", got)
	}
}
