package upload

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestCheckChatFile(t *testing.T) {
	const png = "\x89PNG\r\n\x1a\n"
	for _, tc := range []struct{ name, content, mime string }{
		{"报价.PDF", "%PDF-1.7", "application/pdf"},
		{"资料.zip", "PK\x03\x04", "application/zip"},
		{"表.xlsx", "PK\x03\x04", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"},
		{"旧表.xls", "\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1", "application/vnd.ms-excel"},
		{"说明.txt", "\xc4\xe3\xba\xc3", "text/plain"}, // GBK
		{"README.md", "# 标题\n<div>示例</div>", "text/markdown"},
		{"page.html", "<!DOCTYPE html><html><body>hi</body></html>", "text/html"},
		{"app.ts", "export const x: number = 1;\n", "text/typescript"},
		{"main.py", "print('hello')\n", "text/x-python"},
		{"原图.png", png, "image/png"},
	} {
		mime, err := CheckChatFile(tc.name, []byte(tc.content))
		require.NoError(t, err, tc.name)
		require.Equal(t, tc.mime, mime)
	}
	for _, tc := range []struct{ name, content string }{
		{"icon.svg", "<svg>"},
		{"run.exe", "MZ"},
		{"没有扩展名", "text"},
		{"假的.pdf", "<html><script>"},
		{"假的.zip", "MZ\x90\x00"},
		{"假的.html", "\x7fELF\x00\x01"},
		{"网页.txt", "<!DOCTYPE html><script>"},
		{"矢量.txt", " <svg onload=alert(1)>"},
		{"程序.txt", "\x7fELF\x00\x01"},
	} {
		_, err := CheckChatFile(tc.name, []byte(tc.content))
		require.Error(t, err, tc.name)
	}
}

func TestCleanFileName(t *testing.T) {
	for in, want := range map[string]string{
		"报价单 v2.pdf":            "报价单 v2.pdf",
		"../../etc/passwd.txt":  "passwd.txt",
		`C:\Users\me\a.txt`:     "a.txt",
		"a\r\nSet-Cookie: x.md": "aSet-Cookie_ x.md",
		"gpj.\u202eexe.txt":     "gpj.exe.txt",
		".hidden.txt":           "hidden.txt",
		"a.txt. ":               "a.txt",
		"":                      "file",
		"/":                     "file",
		"bad\xff.txt":           "bad.txt",
	} {
		require.Equal(t, want, CleanFileName(in), "%q", in)
	}
	long := CleanFileName(strings.Repeat("长", 300) + ".pdf")
	require.Len(t, []rune(long), maxFileNameRunes)
	require.True(t, strings.HasSuffix(long, ".pdf"))
	require.Len(t, []rune(CleanFileName(strings.Repeat("a", 300))), maxFileNameRunes)
	require.LessOrEqual(t, len([]rune(CleanFileName("a."+strings.Repeat("b", 300)))), maxFileNameRunes)
}
