package llm

import (
	"slices"
	"testing"
)

func TestLikenessOf(t *testing.T) {
	for _, c := range []struct{ voice, identity, gender, age string }{
		{"年轻女声，平淡随意", "你是个大学生", Female, Young},
		{"清亮的少年音，有精神", "", Male, Young},
		{"有少年感的女声", "", Female, Young},
		{"年长的男声，低沉平稳", "你是这里的老管家", Male, Old},
		{"温润明朗的御姐音", "", Female, MiddleAged},
		{"低沉平稳", "你是这里的老管家。你常常照顾家里的大小姐。", "", Old},
		{"", "你是一只变成女孩的蓝色鲸鱼", Female, ""},
		{"a deep female voice", "", Female, ""},
		{"像普通人一样 normal, human", "", "", ""},
	} {
		if got := LikenessOf("", c.voice, c.identity); got.Gender != c.gender || got.Age != c.age {
			t.Errorf("%s / %s 应为 %q %q：%+v", c.voice, c.identity, c.gender, c.age, got)
		}
	}
}

func TestPickVoice(t *testing.T) {
	list := []Voice{
		{ID: "girl", Name: "邻家少女", Tones: []string{"warm"}},
		{ID: "bright", Gender: Female, Age: Young, Tones: []string{"bright", "energetic"}},
		{ID: "butler", Gender: Male, Age: Old, Tones: []string{"steady"}},
		{ID: "boy", Gender: Male, Age: Young, Tones: []string{"bright"}},
		{ID: "unknown", Name: "音色"},
	}
	for want, like := range map[string]Likeness{
		"girl":   LikenessOf("", "少女音", ""),
		"bright": LikenessOf("", "清亮的少女音，活泼", ""),
		"butler": LikenessOf("", "年长的男声，低沉平稳", ""),
		"boy":    LikenessOf("", "清亮的少年音，活泼", ""),
	} {
		if got, ok := like.Pick(list); !ok || got.ID != want {
			t.Errorf("应选 %s：%+v", want, got)
		}
	}
	if got, ok := LikenessOf("阿喵", "少女音", "").Pick(append(slices.Clone(list), Voice{ID: "own", Name: "阿喵的声音"})); !ok || got.ID != "own" {
		t.Errorf("特意做的音色应优先：%+v", got)
	}
	if got, ok := LikenessOf("", "女声", "").Pick([]Voice{{ID: "a", Gender: Male}, {ID: "b"}}); ok {
		t.Errorf("没有相符的不应硬选：%+v", got)
	}
}

func TestGeminiVoicesHaveGenders(t *testing.T) {
	count := map[string]int{}
	for _, v := range geminiVoices {
		count[v.Gender]++
	}
	if len(geminiVoices) != 30 || count[Female] != 14 || count[Male] != 16 {
		t.Errorf("%v", count)
	}
}
