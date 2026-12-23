// Package logs 在内存中保留最近的日志，供后台查看。
package logs

import (
	"fmt"
	"strings"
	"sync"
	"time"
)

const maxLine = 4096

// Buffer 是可以写入的最近日志，可并发使用。
type Buffer struct {
	// Limit 是保留的行数。
	Limit int
	// Stamp 在每行前加上时间，用于本身不带时间的来源。
	Stamp bool

	mu      sync.Mutex
	lines   []string
	partial string
}

func (l *Buffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	parts := strings.Split(l.partial+string(p), "\n")
	l.partial = parts[len(parts)-1]
	if len(l.partial) > maxLine {
		parts, l.partial = append(parts, ""), ""
	}
	for _, line := range parts[:len(parts)-1] {
		l.add(line)
	}
	return len(p), nil
}

func (l *Buffer) add(line string) {
	if len(line) > maxLine {
		line = strings.ToValidUTF8(line[:maxLine], "") + "…"
	}
	if l.Stamp {
		line = time.Now().Format("01-02 15:04:05 ") + line
	}
	l.lines = append(l.lines, line)
	if extra := len(l.lines) - l.Limit; extra > 0 {
		l.lines = l.lines[extra:]
	}
}

// Note 记录 MofuBot 自己的说明。
func (l *Buffer) Note(format string, args ...any) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.add("[MofuBot] " + fmt.Sprintf(format, args...))
}

// Lines 返回从旧到新的日志。
func (l *Buffer) Lines() []string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return append([]string{}, l.lines...)
}
