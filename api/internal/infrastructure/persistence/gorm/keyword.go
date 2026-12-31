package gorm

import (
	"strings"

	"gorm.io/gorm"
)

// containsKeyword 返回列包含关键词的谓词，不分大小写；参数须先经 likeEscaper 转义并两端加 %。
func containsKeyword(column string) string {
	return "LOWER(" + column + ") LIKE LOWER(?) ESCAPE '\\'"
}

// matchKeyword 按空白分词取交集：每个词至少命中一个谓词，谓词里各有且只有一个参数。
func matchKeyword(query *gorm.DB, keyword string, predicates ...string) *gorm.DB {
	clause := "(" + strings.Join(predicates, " OR ") + ")"
	for word := range strings.FieldsSeq(keyword) {
		args := make([]any, len(predicates))
		for i := range args {
			args[i] = "%" + likeEscaper.Replace(word) + "%"
		}
		query = query.Where(clause, args...)
	}
	return query
}
