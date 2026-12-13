package gorm

import (
	"errors"
	"io"
	"net/url"
	"os"
	"path"
	"regexp"
	"strings"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	appmedia "violet-api/internal/application/media"
	appshared "violet-api/internal/application/shared"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/upload"
)

var federationEmojiToken = regexp.MustCompile(`\[([^\[\]\r\n]{1,100})\]`)

type federationEmojiFiles struct {
	uploadDir string
	urlPrefix string
}

// WithFederationEmojiFiles resolves the local files referenced by outgoing emoji.
func (r *ChatRepository) WithFederationEmojiFiles(dir, prefix string) {
	r.federationEmojiFiles = &federationEmojiFiles{uploadDir: dir, urlPrefix: upload.CanonicalUploadPrefix(prefix)}
}

type federationEmojiMediaRow struct {
	MessageID     uuid.UUID
	Token         string
	MediaID       string
	CustomEmojiID *uuid.UUID
	Alt           string
	Path          string
	MIMEType      string `gorm:"column:mime_type"`
	Size          int64
	Position      int
}

func (r *ChatRepository) saveFederationEmojiMedia(tx *gorm.DB, message *domainchat.Message, replace bool) error {
	if r.federationEmojiFiles == nil {
		return nil
	}
	matches := federationEmojiToken.FindAllStringSubmatch(appshared.WithoutInlineImagePlaceholders(message.Content()), -1)
	if len(matches) == 0 && !replace {
		return nil
	}
	room, err := findFederationRoom(tx, message.ConversationID().UUID())
	if err != nil || !room.Federated || room.ReadOnly {
		return err
	}
	if replace {
		if err := tx.Exec("DELETE FROM chat_federation_emoji_media WHERE message_id = ?", message.ID().UUID()).Error; err != nil {
			return err
		}
	}
	budget := maxFederationMediaItems - len(message.MediaIDs())
	if budget <= 0 {
		return nil
	}
	if len(matches) == 0 {
		return nil
	}
	rows := make([]federationEmojiMediaRow, 0, min(budget, len(matches)))
	seen := make(map[string]bool, len(matches))
	for _, match := range matches {
		token := match[0]
		if seen[token] {
			continue
		}
		seen[token] = true
		candidate, err := resolveFederationEmoji(tx, message.SenderID().UUID(), token, match[1])
		if err != nil {
			return err
		}
		relative, mimeType, size := r.federationEmojiFiles.inspect(candidate.GIFURL)
		if size == 0 {
			relative, mimeType, size = r.federationEmojiFiles.inspect(candidate.URL)
		}
		if size == 0 {
			continue
		}
		prefix := "emoji-"
		if candidate.Large {
			prefix = "sticker-"
		}
		mediaID := prefix + uuid.NewSHA1(message.ID().UUID(), []byte(token+"\x00"+relative)).String()
		rows = append(rows, federationEmojiMediaRow{
			MessageID: message.ID().UUID(), Token: token, MediaID: mediaID, CustomEmojiID: candidate.CustomEmojiID, Alt: candidate.Name,
			Path: relative, MIMEType: mimeType, Size: size, Position: len(rows),
		})
		if len(rows) == budget {
			break
		}
	}
	if len(rows) == 0 {
		return nil
	}
	return tx.Table("chat_federation_emoji_media").Clauses(clause.OnConflict{DoNothing: true}).Create(&rows).Error
}

type federationEmojiCandidate struct {
	CustomEmojiID *uuid.UUID
	Name          string
	URL           string
	GIFURL        string `gorm:"column:gif_url"`
	Large         bool
}

func resolveFederationEmoji(tx *gorm.DB, sender uuid.UUID, token, name string) (federationEmojiCandidate, error) {
	var candidate federationEmojiCandidate
	var err error
	if id, ok := appshared.ParseCustomEmojiToken(name); ok {
		err = tx.Table("custom_emojis e").Select("e.id AS custom_emoji_id, e.name, e.url, true AS large").
			Where(`e.id = ? AND e.deleted_at IS NULL AND (e.owner_id = ? OR EXISTS (
				SELECT 1 FROM custom_emoji_favorites fav WHERE fav.emoji_id = e.id AND fav.user_id = ?
			))`, id.UUID(), sender, sender).Take(&candidate).Error
	} else {
		err = tx.Table("emojis e").Joins("JOIN emoji_groups g ON g.id = e.group_id AND g.is_enabled").
			Select(`e.name, e.url, coalesce(e.gif_url, '') AS gif_url,
				(coalesce(e.meta->>'size', g.meta->>'size', '') = '2'
					AND coalesce(e.meta->>'type', '') <> '8'
					AND coalesce(g.meta->>'type', '') <> '8'
					AND coalesce(e.meta->>'combinable', 'false') <> 'true'
					AND coalesce(g.meta->>'combinable', 'false') <> 'true') AS large`).
			Where("e.name IN ? AND g.type <> 1 AND coalesce(e.meta->>'type', '') <> '4'", []string{token, name}).
			Order("g.sort_order, g.id, e.sort_order, e.id").Take(&candidate).Error
	}
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return candidate, nil
	}
	candidate.Name = strings.Trim(candidate.Name, "[]")
	return candidate, err
}

func (f *federationEmojiFiles) inspect(rawURL string) (string, string, int64) {
	u, err := url.Parse(rawURL)
	if err != nil || u.IsAbs() || u.Host != "" || u.RawQuery != "" || u.Fragment != "" || path.Clean(u.Path) != u.Path {
		return "", "", 0
	}
	relative, ok := strings.CutPrefix(u.Path, f.urlPrefix)
	if !ok || !strings.HasPrefix(relative, "emojis/") {
		return "", "", 0
	}
	root, err := os.OpenRoot(f.uploadDir)
	if err != nil {
		return "", "", 0
	}
	defer root.Close()
	file, err := root.Open(relative)
	if err != nil {
		return "", "", 0
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() < 1 || info.Size() > maxFederationImageSize {
		return "", "", 0
	}
	var header [32]byte
	n, err := io.ReadFull(file, header[:])
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) {
		return "", "", 0
	}
	ext, ok := appmedia.SniffImageExt(header[:n])
	if !ok {
		return "", "", 0
	}
	mimeType := "image/" + strings.TrimPrefix(ext, ".")
	if mimeType == "image/jpg" {
		mimeType = "image/jpeg"
	}
	return relative, mimeType, info.Size()
}
