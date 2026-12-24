package tune

import (
	"slices"
	"strings"
)

type song struct {
	title string
	// names 是别的叫法，按 plainTitle 的写法。
	names  []string
	bpm    float64
	meter  int
	pickup float64
	score  string
}

// known 是会唱的现成歌曲。只收词曲都已进入公有领域的，歌词取自原作或早期译本。
var known = []song{
	{"送别", []string{"长亭外"}, 80, 4, 0, `
长:5 亭:3_5_ 外:1'- 古:6 道:1' 边:5-
芳:5 草:1_2_ 碧:3 连:2_1_ 天:2--- 
晚:5 风:3_5_ 拂:1'. 柳:7_ 笛:6 声:1' 残:5-
夕:5 阳:2_3_ 山:4. 外:7,_ 山:1---
天:6 之:1' 涯:1'- 地:7 之:6_7_ 角:1'-
知:6_7_ 交:1'_6_ 半:6_5_ 零:3_1_ 落:2---
一:5 壶:3_5_ 浊:1'. 酒:7_ 尽:6 余:1' 欢:5-
今:5 宵:2_3_ 别:4. 梦:7,_ 寒:1---`},
	{"平安夜", []string{"圣诞", "silentnight"}, 92, 3, 0, `
平:5.6_ 安:5 夜:3-- 圣:5.6_ 善:5 夜:3--
万:2'- 暗:2' 中:7-- 光:1'- 华:1' 射:5--
照:6- 着:6 圣:1'. 母:7_ 也:6 照:5. 着:6_ 圣:5 婴:3--
多:6- 少:6 慈:1'. 祥:7_ 也:6 多:5. 少:6_ 天:5 真:3--
静:2'- 享:2' 天:4'. 赐:2'_ 安:7 眠:1'--3'--
静:1' 享:5 天:3 赐:5. 安:4_2 眠:1-----`},
	{"生日快乐", []string{"生日歌", "happybirthday"}, 104, 3, 1, `
祝:5,_ 你:5,_ 生:6, 日:5, 快:1 乐:7,-
祝:5,_ 你:5,_ 生:6, 日:5, 快:2 乐:1-
祝:5,_ 你:5,_ 生:5 日:3 快:1 乐:7,6,
祝:4_ 你:4_ 生:3 日:1 快:2 乐:1-`},
	{"两只老虎", []string{"frerejacques"}, 112, 4, 0, `
两:1 只:2 老:3 虎:1 两:1 只:2 老:3 虎:1
跑:3 得:4 快:5- 跑:3 得:4 快:5-
一:5_ 只:6_ 没:5_ 有:4_ 眼:3 睛:1 一:5_ 只:6_ 没:5_ 有:4_ 尾:3 巴:1
真:1 奇:5, 怪:1- 真:1 奇:5, 怪:1-`},
	{"新年好", []string{"新年好呀", "happynewyear"}, 116, 3, 0, `
新:1_ 年:1_ 好:1 呀:5, 新:3_ 年:3_ 好:3 呀:1
祝:1_ 贺:3_ 大:5 家:5 新:4_ 年:3_ 好:2-
我:2_ 们:3_ 唱:4 歌:4 我:3_ 们:2_ 跳:3 舞:1
祝:1_ 贺:3_ 大:2 家:5, 新:7,_ 年:2_ 好:1-`},
	{"Jingle Bells", []string{"铃儿响叮当", "圣诞歌", "叮叮当"}, 116, 4, 0, `
Jingle:33 bells:3- Jingle:33 bells:3-
Jingle:35 all:1. the:2_ way:3---
Oh:4 what:4 fun:4. it:4_ is:4 to:3 ride:3
in:3_ a:3_ one:3 horse:2 open:23 sleigh:2-5-
Jingle:33 bells:3- Jingle:33 bells:3-
Jingle:35 all:1. the:2_ way:3---
Oh:4 what:4 fun:4. it:4_ is:4 to:3 ride:3
in:3_ a:3_ one:5 horse:5 open:42 sleigh:1---`},
}

// Titles 列出会唱的现成歌曲。
func Titles() []string {
	out := make([]string, 0, len(known))
	for _, k := range known {
		out = append(out, k.title)
	}
	return out
}

func plainTitle(text string) string {
	return strings.ToLower(strings.NewReplacer("《", "", "》", "", " ", "", "'", "").Replace(text))
}

// Find 按歌名找现成的歌，不会唱时返回 false。
func Find(title string) (Sheet, bool) {
	title = plainTitle(title)
	i := slices.IndexFunc(known, func(k song) bool {
		return title != "" && (plainTitle(k.title) == title || slices.Contains(k.names, title))
	})
	if i < 0 {
		return Sheet{}, false
	}
	k := known[i]
	words, phrases, lines, err := score(k.score)
	if err != nil {
		panic(err) // 乐谱写在程序里，由测试保证能解析
	}
	s := Sheet{Title: k.title, BPM: k.bpm, Meter: k.meter, Pickup: k.pickup, Words: words, Phrases: phrases, Lines: lines}
	s.Chords = harmonize(s)
	return s, true
}
