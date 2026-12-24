package llm

import (
	"cmp"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"
)

// 音色和人物共用的性别与年纪。
const (
	Female  = "female"
	Male    = "male"
	Neutral = "neutral"

	Child      = "child"
	Young      = "young"
	MiddleAged = "middle_aged"
	Old        = "old"
)

// ages 从小到大。
var ages = []string{Child, Young, MiddleAged, Old}

type trait struct {
	value string
	words *regexp.Regexp
}

var (
	// 直接说到声音性别的词比称呼可靠：“有少年感的女声”是女声。
	sexes = []trait{
		{Neutral, regexp.MustCompile(`中性|(?i:\bneutral\b)`)},
		{Female, regexp.MustCompile(`女声|女音|女性|(?i:\bfemale\b)`)},
		{Male, regexp.MustCompile(`男声|男音|男性|(?i:\bmale\b)`)},
	}
	callings = []trait{
		{Female, regexp.MustCompile(`女|娘|姐|妹|萝莉|奶奶|阿姨|妈妈|(?i:\b(girl|woman|lady)\b)`)},
		{Male, regexp.MustCompile(`男|少年|哥|弟|叔|正太|爷爷|伯伯|爸爸|学长|(?i:\b(boy|man|guy|gentleman)\b)`)},
	}
	years = []trait{
		{Child, regexp.MustCompile(`奶气|奶声|奶音|童声|童音|孩子气|小孩|小朋友|萝莉|正太|幼|(?i:\b(child|kid)\b)`)},
		{Old, regexp.MustCompile(`年长|年迈|苍老|老年|老人|老者|老爷|老奶|老管家|爷爷|奶奶|(?i:\b(old|elderly)\b)`)},
		{MiddleAged, regexp.MustCompile(`中年|成熟|大叔|御姐|阿姨|(?i:\b(middle[- _]aged|mature)\b)`)},
		{Young, regexp.MustCompile(`年轻|青年|少年|少女|青春|学长|学姐|(?i:\b(young|youthful|teen|girl|boy)\b)`)},
	}
	// 取值与音色库常用的语气标签一致，英文说明里的同名单词也算。
	tones = []trait{
		{"warm", regexp.MustCompile(`温暖|温润|温和|暖|(?i:\bwarm\b)`)},
		{"calm", regexp.MustCompile(`平静|沉静|冷静|清冷|平淡|从容|安静|(?i:\bcalm\b)`)},
		{"bright", regexp.MustCompile(`清亮|明亮|明朗|清澈|清甜|清脆|(?i:\bbright\b)`)},
		{"gentle", regexp.MustCompile(`温柔|柔和|柔软|软软|轻柔|声音轻|(?i:\b(gentle|soft)\b)`)},
		{"energetic", regexp.MustCompile(`活泼|元气|有精神|活力|欢快|轻快|(?i:\b(energetic|lively|upbeat)\b)`)},
		{"authoritative", regexp.MustCompile(`威严|坚定|霸气|(?i:\bauthoritative\b)`)},
		{"sincere", regexp.MustCompile(`真诚|诚恳|(?i:\bsincere\b)`)},
		{"weary", regexp.MustCompile(`慵懒|懒洋洋|疲惫|困倦|(?i:\b(weary|lazy)\b)`)},
		{"precise", regexp.MustCompile(`清楚|清晰|利落|(?i:\b(precise|clear)\b)`)},
		{"refined", regexp.MustCompile(`端庄|优雅|礼貌|高贵|知性|(?i:\b(refined|elegant)\b)`)},
		{"urgent", regexp.MustCompile(`急促|不耐烦|(?i:\burgent\b)`)},
		{"friendly", regexp.MustCompile(`亲切|友好|随和|(?i:\bfriendly\b)`)},
		{"articulate", regexp.MustCompile(`条理|讲解|播音|(?i:\barticulate\b)`)},
		{"steady", regexp.MustCompile(`沉稳|平稳|稳重|低沉|(?i:\b(steady|deep)\b)`)},
		{"playful", regexp.MustCompile(`俏皮|狡黠|灵动|灵巧|调皮|机灵|夸张|(?i:\b(playful|mischievous)\b)`)},
		{"compassionate", regexp.MustCompile(`体贴|关切|治愈|(?i:\bcompassionate\b)`)},
		{"reflective", regexp.MustCompile(`沉思|深沉|(?i:\breflective\b)`)},
		{"measured", regexp.MustCompile(`偏慢|缓慢|慢条斯理|克制|(?i:\bmeasured\b)`)},
		{"rhythmic", regexp.MustCompile(`节奏|抑扬|(?i:\brhythmic\b)`)},
		{"passionate", regexp.MustCompile(`热情|激动|激昂|热血|(?i:\bpassionate\b)`)},
	}
)

// earliest 返回最先出现的特征，没有时为空。
func earliest(text string, traits []trait) string {
	found, at := "", len(text)
	for _, t := range traits {
		if span := t.words.FindStringIndex(text); span != nil && span[0] < at {
			found, at = t.value, span[0]
		}
	}
	return found
}

func sexOf(text string) string { return cmp.Or(earliest(text, sexes), earliest(text, callings)) }

func tonesOf(text string) (found []string) {
	for _, t := range tones {
		if t.words.MatchString(text) {
			found = append(found, t.value)
		}
	}
	return found
}

// Described 补上来源没有给出、但名称或说明里写着的性别、年纪和语气。
func (v Voice) Described() Voice {
	text := v.Name + " " + v.Note
	v.Gender, v.Age = cmp.Or(v.Gender, sexOf(text)), cmp.Or(v.Age, earliest(text, years))
	if len(v.Tones) == 0 {
		v.Tones = tonesOf(text)
	}
	return v
}

// Likeness 是一个人物听起来应有的样子，用来在音色里找最像的。零值表示看不出来。
type Likeness struct {
	Name, Gender, Age string
	Tones             []string
}

// LikenessOf 从声线描述里读出特征，描述里没写性别和年纪时再看身份的第一句。
// 身份后面的句子常常提到别人，不能当作它自己的特征。
func LikenessOf(name, voice, identity string) Likeness {
	if end := strings.IndexAny(identity, "。！？\n"); end >= 0 {
		identity = identity[:end]
	}
	return Likeness{
		Name:   strings.TrimSpace(name),
		Gender: cmp.Or(sexOf(voice), sexOf(identity)),
		Age:    cmp.Or(earliest(voice, years), earliest(identity, years)),
		Tones:  tonesOf(voice),
	}
}

// Known 表示有可以用来比较的特征。
func (l Likeness) Known() bool {
	return l.Name != "" || l.Gender != "" || l.Age != "" || len(l.Tones) > 0
}

// Key 在特征相同时相同。
func (l Likeness) Key() string {
	return strings.Join([]string{l.Name, l.Gender, l.Age, strings.Join(l.Tones, " ")}, "|")
}

// Pick 选出最像的音色，一样像时取靠前的。性别相反的不选，没有任何相符之处时返回 false。
func (l Likeness) Pick(list []Voice) (best Voice, ok bool) {
	top := 0
	for _, v := range list {
		v = v.Described()
		if l.Gender == Female && v.Gender == Male || l.Gender == Male && v.Gender == Female {
			continue
		}
		if score := l.score(v); score > top {
			best, top, ok = v, score, true
		}
	}
	return best, ok
}

func (l Likeness) score(v Voice) (score int) {
	if l.Gender != "" && v.Gender == l.Gender {
		score += 8
	}
	if utf8.RuneCountInString(l.Name) > 1 && strings.Contains(v.Name, l.Name) {
		score += 20 // 特意为它做的
	}
	if want, have := slices.Index(ages, l.Age), slices.Index(ages, v.Age); want >= 0 && have >= 0 {
		// 差一档还算接近，差得更多就不像了。
		score += 5 - 3*max(want-have, have-want)
	}
	for _, tone := range l.Tones {
		if slices.Contains(v.Tones, tone) {
			score += 2
		}
	}
	return score
}
