package mofubot

import (
	"encoding/base64"
	"net/http"
	"os"
	"strings"

	app "violet-api/internal/application/mofubot"
)

// maxImage 转交图片的大小上限，过大的图片只会以“发了图片”出现。
const maxImage = 4 << 20

// Images 读取本站上传目录中的图片。
type Images struct{ dir, prefix string }

func NewImages(dir, prefix string) *Images { return &Images{dir: dir, prefix: prefix} }

var _ app.ImageReader = (*Images)(nil)

// DataURL 只读取上传目录之内的图片，其他地址返回空。
func (i *Images) DataURL(address string) string {
	address, _, _ = strings.Cut(address, "?")
	name, ok := strings.CutPrefix(address, strings.TrimSuffix(i.prefix, "/")+"/")
	if !ok {
		return ""
	}
	root, err := os.OpenRoot(i.dir)
	if err != nil {
		return ""
	}
	defer func() { _ = root.Close() }()
	info, err := root.Stat(name)
	if err != nil || info.Size() > maxImage {
		return ""
	}
	data, err := root.ReadFile(name)
	if err != nil {
		return ""
	}
	mime := http.DetectContentType(data)
	if !strings.HasPrefix(mime, "image/") {
		return ""
	}
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)
}
