package upload

import (
	"bytes"
	"net/http"
	"path"
	"strings"
	"unicode"

	"violet-api/internal/domain/shared"
)

const (
	// MaxChatFileSize 单个聊天文件的大小上限，与聊天视频、跨站边车的单文件上限一致。
	MaxChatFileSize int64 = 50 << 20
	// ChatFileHeadSize 判断内容类型需要的文件开头字节数。
	ChatFileHeadSize = 1024

	maxFileNameRunes = 120
)

// chatFileType 一种允许发送的文件：记录用的 MIME，以及内容是否与扩展名相符。
type chatFileType struct {
	mime  string
	match func(head []byte) bool
}

var (
	isZip    = magic("PK\x03\x04", "PK\x05\x06")
	isOffice = magic("\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1")
	isImage  = sniffed("image/")
	isVideo  = sniffed("video/")
)

// chatFileTypes 聊天文件的扩展名白名单，增删类型只改这里。
// 所有聊天文件均通过强制下载端点返回（application/octet-stream + attachment + nosniff + sandbox CSP），
// 不在本站源内联渲染，因此可安全收发网页源码与常见代码文件；可执行程序与 SVG 仍不放行。
var chatFileTypes = map[string]chatFileType{
	".pdf":  {"application/pdf", func(head []byte) bool { return bytes.Contains(head, []byte("%PDF-")) }},
	".doc":  {"application/msword", isOffice},
	".xls":  {"application/vnd.ms-excel", isOffice},
	".ppt":  {"application/vnd.ms-powerpoint", isOffice},
	".docx": {"application/vnd.openxmlformats-officedocument.wordprocessingml.document", isZip},
	".xlsx": {"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", isZip},
	".pptx": {"application/vnd.openxmlformats-officedocument.presentationml.presentation", isZip},
	".odt":  {"application/vnd.oasis.opendocument.text", isZip},
	".ods":  {"application/vnd.oasis.opendocument.spreadsheet", isZip},
	".odp":  {"application/vnd.oasis.opendocument.presentation", isZip},
	".epub": {"application/epub+zip", isZip},

	".txt":  {"text/plain", isText},
	".log":  {"text/plain", isText},
	".md":   {"text/markdown", isSourceText},
	".csv":  {"text/csv", isText},
	".tsv":  {"text/tab-separated-values", isText},
	".json": {"application/json", isText},
	".yaml": {"application/yaml", isText},
	".yml":  {"application/yaml", isText},
	".toml": {"application/toml", isSourceText},
	".ini":  {"text/plain", isSourceText},
	".conf": {"text/plain", isSourceText},
	".xml":  {"application/xml", isSourceText},
	".html": {"text/html", isSourceText},
	".htm":  {"text/html", isSourceText},
	".css":  {"text/css", isSourceText},
	".js":   {"text/javascript", isSourceText},
	".mjs":  {"text/javascript", isSourceText},
	".jsx":  {"text/javascript", isSourceText},
	".ts":   {"text/typescript", isSourceText},
	".tsx":  {"text/typescript", isSourceText},
	".py":   {"text/x-python", isSourceText},
	".go":   {"text/x-go", isSourceText},
	".rs":   {"text/x-rust", isSourceText},
	".java": {"text/x-java", isSourceText},
	".c":    {"text/x-c", isSourceText},
	".h":    {"text/x-c", isSourceText},
	".cpp":  {"text/x-c++", isSourceText},
	".hpp":  {"text/x-c++", isSourceText},
	".sh":   {"text/x-shellscript", isSourceText},
	".sql":  {"application/sql", isSourceText},

	".zip": {"application/zip", isZip},
	".rar": {"application/vnd.rar", magic("Rar!\x1a\x07")},
	".7z":  {"application/x-7z-compressed", magic("7z\xbc\xaf\x27\x1c")},
	".gz":  {"application/gzip", magic("\x1f\x8b")},
	".tar": {"application/x-tar", func(head []byte) bool { return len(head) >= 262 && string(head[257:262]) == "ustar" }},

	".jpg":  {"image/jpeg", isImage},
	".jpeg": {"image/jpeg", isImage},
	".png":  {"image/png", isImage},
	".gif":  {"image/gif", isImage},
	".webp": {"image/webp", isImage},
	".heic": {"image/heic", isMP4},
	".mp4":  {"video/mp4", isMP4},
	".mov":  {"video/quicktime", isMP4},
	".m4a":  {"audio/mp4", isMP4},
	".webm": {"video/webm", isVideo},
	".mkv":  {"video/x-matroska", isVideo},
	".mp3":  {"audio/mpeg", magic("ID3", "\xff\xfb", "\xff\xf3", "\xff\xf2")},
	".wav":  {"audio/wav", magic("RIFF")},
	".flac": {"audio/flac", magic("fLaC")},
	".ogg":  {"audio/ogg", magic("OggS")},
}

func magic(prefixes ...string) func([]byte) bool {
	return func(head []byte) bool {
		for _, prefix := range prefixes {
			if bytes.HasPrefix(head, []byte(prefix)) {
				return true
			}
		}
		return false
	}
}

func sniffed(prefix string) func([]byte) bool {
	return func(head []byte) bool { return strings.HasPrefix(http.DetectContentType(head), prefix) }
}

// isMP4 识别 ISO 媒体容器，MP4、MOV、M4A 与 HEIC 都是这种格式。
func isMP4(head []byte) bool { return len(head) >= 8 && string(head[4:8]) == "ftyp" }

// isText 校验纯文本内容，拒绝伪装成纯文本的网页或 SVG 片段。
func isText(head []byte) bool {
	kind := http.DetectContentType(head)
	return strings.HasPrefix(kind, "text/") && !strings.HasPrefix(kind, "text/html") &&
		!bytes.HasPrefix(bytes.ToLower(bytes.TrimSpace(head)), []byte("<svg"))
}

// isSourceText 校验网页、Markdown 与源码类文本，允许 HTML/XML 标记但拒绝含 NUL 字节或二进制内容。
func isSourceText(head []byte) bool {
	if len(head) == 0 || bytes.IndexByte(head, 0) >= 0 {
		return false
	}
	return strings.HasPrefix(http.DetectContentType(head), "text/")
}

// ChatFileMIME 返回文件名对应的 MIME；类型不能作为聊天文件发送时 ok 为 false。
func ChatFileMIME(name string) (mime string, ok bool) {
	kind, ok := chatFileTypes[strings.ToLower(path.Ext(name))]
	return kind.mime, ok
}

// CheckChatFile 核对文件开头的内容与扩展名是否相符，返回记录用的 MIME。
func CheckChatFile(name string, head []byte) (string, error) {
	kind, ok := chatFileTypes[strings.ToLower(path.Ext(name))]
	if !ok {
		return "", shared.BadRequest("不支持发送这种文件，可以压缩成 zip 再发")
	}
	if !kind.match(head[:min(len(head), ChatFileHeadSize)]) {
		return "", shared.BadRequest("文件内容与扩展名不符，无法发送")
	}
	return kind.mime, nil
}

// CleanFileName 去掉文件名里的路径、控制字符和会颠倒显示顺序的不可见字符，过长时保留扩展名截断。
func CleanFileName(name string) string {
	name = strings.ToValidUTF8(name, "")
	name = name[strings.LastIndexAny(name, `/\`)+1:]
	name = strings.Map(func(r rune) rune {
		switch {
		case strings.ContainsRune(`<>:"|?*`, r):
			return '_'
		case unicode.IsControl(r), unicode.Is(unicode.Cf, r) && r != '\u200d', r == '\u2028', r == '\u2029':
			return -1
		default:
			return r
		}
	}, name)
	name = strings.Trim(name, " .")
	ext := path.Ext(name)
	if stem := []rune(strings.TrimSuffix(name, ext)); len(stem)+len([]rune(ext)) > maxFileNameRunes {
		if len([]rune(ext)) > 16 {
			ext = ""
		}
		name = string(stem[:min(len(stem), maxFileNameRunes-len([]rune(ext)))]) + ext
	}
	if name == "" {
		return "file"
	}
	return name
}
