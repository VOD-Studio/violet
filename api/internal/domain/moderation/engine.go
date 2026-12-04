package moderation

import (
	"fmt"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Snapshot 不可变风控规则编译快照，供高并发无锁只读评估。
type Snapshot struct {
	policies      map[Scene]ScenePolicy
	wordMatcher   *acMatcher
	whiteMatcher  *acMatcher
	regexRules    []compiledRegex
	ipHashes      map[string]BlacklistEntry
	emails        map[string]BlacklistEntry
	emailDomains  map[string]BlacklistEntry
	linkDomains   map[string]BlacklistEntry
}

type compiledWord struct {
	term     Term
	normLen  int
	folded   string
	stripped string
}

type compiledRegex struct {
	term Term
	re   *regexp.Regexp
}

// NewSnapshot 从策略、词库与黑名单编译一份不可变内存快照。
func NewSnapshot(policies []ScenePolicy, terms []Term, blacklist []BlacklistEntry) *Snapshot {
	pm := DefaultScenePolicies()
	for _, p := range policies {
		if IsValidScene(p.Scene) {
			pm[p.Scene] = p.WithEffectiveActions()
		}
	}

	var words []acPattern
	var whites []acPattern
	var regexes []compiledRegex
	for _, t := range terms {
		if !t.Enabled {
			continue
		}
		switch t.Kind {
		case TermKindWord:
			stripped := stripNormalized(t.Pattern)
			if stripped == "" {
				continue
			}
			words = append(words, acPattern{
				key:      []rune(stripped),
				term:     t,
				stripped: stripped,
			})
		case TermKindWhitelist:
			folded := foldNormalized(t.Pattern)
			if folded == "" {
				continue
			}
			whites = append(whites, acPattern{
				key:  []rune(folded),
				term: t,
			})
		case TermKindRegex:
			re, err := regexp.Compile(t.Pattern)
			if err != nil {
				continue
			}
			regexes = append(regexes, compiledRegex{term: t, re: re})
		}
	}

	s := &Snapshot{
		policies:     pm,
		wordMatcher:  newACMatcher(words),
		whiteMatcher: newACMatcher(whites),
		regexRules:   regexes,
		ipHashes:     make(map[string]BlacklistEntry),
		emails:       make(map[string]BlacklistEntry),
		emailDomains: make(map[string]BlacklistEntry),
		linkDomains:  make(map[string]BlacklistEntry),
	}
	for _, b := range blacklist {
		if !b.Enabled {
			continue
		}
		val := strings.ToLower(strings.TrimSpace(b.Value))
		if val == "" {
			continue
		}
		switch b.Kind {
		case BlacklistIPHash:
			s.ipHashes[val] = b
		case BlacklistEmail:
			s.emails[val] = b
		case BlacklistEmailDomain:
			s.emailDomains[strings.TrimPrefix(val, "@")] = b
		case BlacklistLinkDomain:
			if host := extractHost(val); host != "" {
				s.linkDomains[host] = b
			}
		}
	}
	return s
}

// Evaluate 对单次 UGC 提交执行风控判定。
func (s *Snapshot) Evaluate(in CheckInput) Decision {
	policy, ok := s.policies[in.Scene]
	if !ok {
		return Decision{Action: ActionAllow, Hits: []RuleHit{}}
	}
	if !policy.Enabled {
		return Decision{Action: ActionAllow, Hits: []RuleHit{}}
	}
	if policy.ExemptAdmin && in.Actor.Exempt {
		return Decision{Action: ActionAllow, Hits: []RuleHit{}, Exempted: true}
	}

	decision := Decision{
		Action: ActionAllow,
		Hits:   []RuleHit{},
	}

	addHit := func(hit RuleHit) {
		decision.Hits = append(decision.Hits, hit)
		decision.Action = stricterAction(decision.Action, hit.Action)
	}

	// 1. 黑名单：IP Hash / 邮箱 / 邮箱域名
	if ip := strings.ToLower(strings.TrimSpace(in.Actor.IPHash)); ip != "" {
		if entry, ok := s.ipHashes[ip]; ok {
			label := "命中黑名单 IP"
			if entry.Reason != "" {
				label += "（" + entry.Reason + "）"
			}
			addHit(RuleHit{
				Source: "local", RuleType: "blacklist", Category: "blacklist",
				Label: label, Action: policy.BlacklistAction,
			})
		}
	}
	if email := strings.ToLower(strings.TrimSpace(in.Actor.Email)); email != "" {
		if entry, ok := s.emails[email]; ok {
			label := "命中黑名单邮箱"
			if entry.Reason != "" {
				label += "（" + entry.Reason + "）"
			}
			addHit(RuleHit{
				Source: "local", RuleType: "blacklist", Category: "blacklist",
				Label: label, Action: policy.BlacklistAction,
			})
		} else if _, domainPart, found := strings.Cut(email, "@"); found {
			if entry, ok := s.emailDomains[domainPart]; ok {
				label := "命中黑名单邮箱域名：" + domainPart
				if entry.Reason != "" {
					label += "（" + entry.Reason + "）"
				}
				addHit(RuleHit{
					Source: "local", RuleType: "blacklist", Category: "blacklist",
					Label: label, Action: policy.BlacklistAction,
				})
			}
		}
	}

	// 2. 收集全部链接并检查外链域名黑名单与外链数量上限
	allLinks := make([]string, 0, len(in.Links))
	for _, link := range in.Links {
		if trimmed := strings.TrimSpace(link); trimmed != "" {
			allLinks = append(allLinks, trimmed)
		}
	}
	fieldKeys := sortedKeys(in.Fields)
	for _, k := range fieldKeys {
		allLinks = append(allLinks, extractURLs(in.Fields[k])...)
	}
	decision.LinkCount = len(allLinks)

	seenBlockedDomains := make(map[string]struct{})
	for _, link := range allLinks {
		host := extractHost(link)
		if host == "" {
			continue
		}
		if entry, matchedDomain, ok := s.matchLinkDomain(host); ok {
			if _, dup := seenBlockedDomains[matchedDomain]; dup {
				continue
			}
			seenBlockedDomains[matchedDomain] = struct{}{}
			label := "命中黑名单外链域名：" + matchedDomain
			if entry.Reason != "" {
				label += "（" + entry.Reason + "）"
			}
			addHit(RuleHit{
				Source: "local", RuleType: "blacklist", Category: "blacklist",
				Label: label, Action: policy.BlacklistAction,
			})
		}
	}
	if policy.MaxLinks >= 0 && len(allLinks) > policy.MaxLinks {
		addHit(RuleHit{
			Source: "local", RuleType: "link_limit", Category: string(CategoryAd),
			Label: fmt.Sprintf("包含 %d 条链接（超过上限 %d）", len(allLinks), policy.MaxLinks),
			Action: policy.AdAction,
		})
	}

	// 3. 逐字段词库 + 白名单 + 正则匹配
	maskSpansByField := make(map[string][]runeSpan)
	for _, field := range fieldKeys {
		raw := in.Fields[field]
		if strings.TrimSpace(raw) == "" {
			continue
		}
		origRunes := []rune(raw)
		folded, foldedMap := buildNormalized(origRunes, false)
		stripped, strippedMap := buildNormalized(origRunes, true)

		// 白名单跨度（按 folded 精准匹配，避免被拆词穿透）
		whiteSpans := make([]runeSpan, 0)
		for _, m := range s.whiteMatcher.findAll(folded) {
			whiteSpans = append(whiteSpans, runeSpan{
				start: foldedMap[m.start],
				end:   foldedMap[m.end-1] + 1,
			})
		}

		// 敏感词匹配（按 stripped 匹配，可识别夹杂空格/符号的变体）
		seenWordHit := make(map[string]struct{})
		for _, m := range s.wordMatcher.findAll(stripped) {
			origSpan := runeSpan{
				start: strippedMap[m.start],
				end:   strippedMap[m.end-1] + 1,
			}
			if coveredByAny(origSpan, whiteSpans) {
				continue
			}
			action := mapSeverityAction(policy, m.term.Severity)
			if action == ActionMask {
				maskSpansByField[field] = append(maskSpansByField[field], origSpan)
			}
			hitKey := field + "|" + m.term.ID.String()
			if _, dup := seenWordHit[hitKey]; dup {
				continue
			}
			seenWordHit[hitKey] = struct{}{}
			label := categoryLabel(m.term.Category) + "词库命中"
			if m.term.Note != "" {
				label += "：" + m.term.Note
			}
			addHit(RuleHit{
				Source: "local", RuleType: "word", Category: string(m.term.Category),
				Field: field, Label: label, Action: action,
			})
		}

		// 正则规则匹配（在折叠后的原文上执行，同时保留原始字符边界）
		foldedText := string(folded)
		for _, rule := range s.regexRules {
			action := mapRegexAction(policy, rule.term)
			if action == ActionMask {
				spans := maskSpansByField[field]
				before := len(spans)
				spans, empty := appendRegexSpans(spans, rule.re, raw, nil)
				if !empty && foldedText != raw {
					spans, empty = appendRegexSpans(spans, rule.re, foldedText, foldedMap)
				}
				switch {
				case empty:
					// 零宽命中不含可替换字符，不能原样放行。
					action = ActionBlock
				case len(spans) == before:
					continue
				default:
					maskSpansByField[field] = spans
				}
			} else if !rule.re.MatchString(raw) && (foldedText == raw || !rule.re.MatchString(foldedText)) {
				continue
			}
			label := "命中正则规则"
			if rule.term.Note != "" {
				label += "：" + rule.term.Note
			}
			addHit(RuleHit{
				Source: "local", RuleType: "regex", Category: string(rule.term.Category),
				Field: field, Label: label, Action: action,
			})
		}
	}

	// 4. 仅当最终动作是 mask 时输出打码后字段副本
	if decision.Action == ActionMask && len(maskSpansByField) > 0 {
		decision.Sanitized = make(map[string]string, len(in.Fields))
		for k, v := range in.Fields {
			if spans := maskSpansByField[k]; len(spans) > 0 {
				decision.Sanitized[k] = applyMask(v, spans)
			} else {
				decision.Sanitized[k] = v
			}
		}
	}

	// 5. 汇总原因与信任放行标记
	if len(decision.Hits) > 0 {
		labels := make([]string, 0, len(decision.Hits))
		seen := make(map[string]struct{}, len(decision.Hits))
		for _, h := range decision.Hits {
			if _, ok := seen[h.Label]; ok {
				continue
			}
			seen[h.Label] = struct{}{}
			labels = append(labels, h.Label)
		}
		decision.Reason = strings.Join(labels, "；")
	} else if policy.TrustApprovedThreshold > 0 && in.Actor.UserID != "" && in.Actor.ApprovedCount >= int64(policy.TrustApprovedThreshold) {
		decision.Trusted = true
	}

	return decision
}

func (s *Snapshot) matchLinkDomain(host string) (BlacklistEntry, string, bool) {
	if entry, ok := s.linkDomains[host]; ok {
		return entry, host, true
	}
	// 支持匹配父域名（如 sub.spam.example 命中 spam.example）
	parts := strings.Split(host, ".")
	for i := 1; i < len(parts)-1; i++ {
		parent := strings.Join(parts[i:], ".")
		if entry, ok := s.linkDomains[parent]; ok {
			return entry, parent, true
		}
	}
	return BlacklistEntry{}, "", false
}

func mapSeverityAction(p ScenePolicy, sev TermSeverity) Action {
	switch sev {
	case SeverityBlock:
		return p.ProhibitedAction
	case SeverityReview:
		return p.SensitiveAction
	case SeverityMask:
		return p.MildAction
	default:
		return ActionAllow
	}
}

func mapRegexAction(p ScenePolicy, t Term) Action {
	if t.Category == CategoryAd {
		return p.AdAction
	}
	return mapSeverityAction(p, t.Severity)
}

func categoryLabel(c TermCategory) string {
	switch c {
	case CategoryProhibited:
		return "违禁"
	case CategoryAd:
		return "广告"
	case CategoryAbuse:
		return "辱骂"
	default:
		return "敏感"
	}
}

func sortedKeys(m map[string]string) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

// ============================================================
// 文本规范化与原文位置映射
// ============================================================

type runeSpan struct {
	start int
	end   int
}

// appendRegexSpans 将 RE2 字节区间转回原文 rune 区间；空匹配单独返回，不能视为打码成功。
func appendRegexSpans(spans []runeSpan, re *regexp.Regexp, text string, original []int) ([]runeSpan, bool) {
	var prevByte, prevRune int
	for _, match := range re.FindAllStringIndex(text, -1) {
		if match[0] == match[1] {
			return spans, true
		}
		start := prevRune + utf8.RuneCountInString(text[prevByte:match[0]])
		end := start + utf8.RuneCountInString(text[match[0]:match[1]])
		prevByte, prevRune = match[1], end
		if original != nil {
			start, end = original[start], original[end-1]+1
		}
		spans = append(spans, runeSpan{start: start, end: end})
	}
	return spans, false
}

func coveredByAny(span runeSpan, covers []runeSpan) bool {
	for _, c := range covers {
		if span.start >= c.start && span.end <= c.end {
			return true
		}
	}
	return false
}

// applyMask 将命中区间合并后替换为等长或固定 ***（保留周围原文格式）。
func applyMask(raw string, spans []runeSpan) string {
	if len(spans) == 0 {
		return raw
	}
	sort.Slice(spans, func(i, j int) bool {
		if spans[i].start == spans[j].start {
			return spans[i].end < spans[j].end
		}
		return spans[i].start < spans[j].start
	})
	merged := make([]runeSpan, 0, len(spans))
	for _, sp := range spans {
		if len(merged) == 0 || sp.start > merged[len(merged)-1].end {
			merged = append(merged, sp)
		} else if sp.end > merged[len(merged)-1].end {
			merged[len(merged)-1].end = sp.end
		}
	}
	runes := []rune(raw)
	var b strings.Builder
	cursor := 0
	for _, sp := range merged {
		if sp.start > cursor {
			b.WriteString(string(runes[cursor:sp.start]))
		}
		b.WriteString("***")
		cursor = sp.end
	}
	if cursor < len(runes) {
		b.WriteString(string(runes[cursor:]))
	}
	return b.String()
}

func foldNormalized(s string) string {
	r, _ := buildNormalized([]rune(s), false)
	return string(r)
}

func stripNormalized(s string) string {
	r, _ := buildNormalized([]rune(s), true)
	return string(r)
}

// buildNormalized 统一全角转半角、小写折叠、去零宽字符；stripNoise=true 时额外忽略夹杂干扰符号与空白。
func buildNormalized(orig []rune, stripNoise bool) ([]rune, []int) {
	norm := make([]rune, 0, len(orig))
	mapping := make([]int, 0, len(orig))
	for i, r := range orig {
		if isZeroWidth(r) {
			continue
		}
		r = normalizeRune(r)
		if stripNoise && isNoiseSeparator(r) {
			continue
		}
		norm = append(norm, r)
		mapping = append(mapping, i)
	}
	return norm, mapping
}

func normalizeRune(r rune) rune {
	// 全角 ASCII（！..～）转半角
	if r >= 0xFF01 && r <= 0xFF5E {
		r = r - 0xFEE0
	} else if r == 0x3000 {
		r = ' '
	}
	return unicode.ToLower(r)
}

func isZeroWidth(r rune) bool {
	switch r {
	case '\u200b', '\u200c', '\u200d', '\ufeff', '\u00ad':
		return true
	}
	return false
}

func isNoiseSeparator(r rune) bool {
	if unicode.IsSpace(r) {
		return true
	}
	if unicode.IsPunct(r) || unicode.IsSymbol(r) {
		return true
	}
	return false
}

// ============================================================
// 外链提取与域名规范化
// ============================================================

var urlPattern = regexp.MustCompile(`(?i)\b(?:https?://[^\s<>"'\)\]]+|www\.[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:/[^\s<>"'\)\]]*)?)`)

func extractURLs(text string) []string {
	return urlPattern.FindAllString(text, -1)
}

func extractHost(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	candidate := raw
	if !strings.Contains(candidate, "://") {
		candidate = "http://" + candidate
	}
	u, err := url.Parse(candidate)
	if err != nil {
		return ""
	}
	host := strings.ToLower(strings.TrimSpace(u.Hostname()))
	return strings.TrimPrefix(strings.TrimSuffix(host, "."), "www.")
}

// ============================================================
// 零依赖 Aho-Corasick 多模匹配器（按 rune 建树，完美支持中文）
// ============================================================

type acPattern struct {
	key      []rune
	term     Term
	stripped string
}

type acNode struct {
	next    map[rune]int
	fail    int
	outputs []acPattern
}

type acMatch struct {
	start int
	end   int
	term  Term
}

type acMatcher struct {
	nodes []acNode
}

func newACMatcher(patterns []acPattern) *acMatcher {
	m := &acMatcher{
		nodes: []acNode{{next: make(map[rune]int)}},
	}
	for _, p := range patterns {
		if len(p.key) == 0 {
			continue
		}
		cur := 0
		for _, r := range p.key {
			nxt, ok := m.nodes[cur].next[r]
			if !ok {
				nxt = len(m.nodes)
				m.nodes = append(m.nodes, acNode{next: make(map[rune]int)})
				m.nodes[cur].next[r] = nxt
			}
			cur = nxt
		}
		m.nodes[cur].outputs = append(m.nodes[cur].outputs, p)
	}
	// BFS 构建失配指针
	queue := make([]int, 0, len(m.nodes))
	for _, nxt := range m.nodes[0].next {
		m.nodes[nxt].fail = 0
		queue = append(queue, nxt)
	}
	for len(queue) > 0 {
		u := queue[0]
		queue = queue[1:]
		for r, v := range m.nodes[u].next {
			f := m.nodes[u].fail
			for f != 0 {
				if _, ok := m.nodes[f].next[r]; ok {
					break
				}
				f = m.nodes[f].fail
			}
			if nxt, ok := m.nodes[f].next[r]; ok {
				m.nodes[v].fail = nxt
			} else {
				m.nodes[v].fail = 0
			}
			if len(m.nodes[m.nodes[v].fail].outputs) > 0 {
				m.nodes[v].outputs = append(m.nodes[v].outputs, m.nodes[m.nodes[v].fail].outputs...)
			}
			queue = append(queue, v)
		}
	}
	return m
}

func (m *acMatcher) findAll(text []rune) []acMatch {
	if m == nil || len(m.nodes) <= 1 || len(text) == 0 {
		return nil
	}
	var matches []acMatch
	cur := 0
	for i, r := range text {
		for cur != 0 {
			if _, ok := m.nodes[cur].next[r]; ok {
				break
			}
			cur = m.nodes[cur].fail
		}
		if nxt, ok := m.nodes[cur].next[r]; ok {
			cur = nxt
		}
		for _, out := range m.nodes[cur].outputs {
			l := len(out.key)
			matches = append(matches, acMatch{
				start: i - l + 1,
				end:   i + 1,
				term:  out.term,
			})
		}
	}
	return matches
}
