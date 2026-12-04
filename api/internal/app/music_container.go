package app

import (
	"violet-api/config"
	appmusic "violet-api/internal/application/music"
	"violet-api/internal/infrastructure/crypto"
	"violet-api/internal/infrastructure/kite"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	musichttp "violet-api/internal/interfaces/http/handler/music"

	"gorm.io/gorm"
)

type MusicContainer struct {
	Service *appmusic.Service
	Handler *musichttp.Handler
}

func NewMusicContainer(db *gorm.DB, cfg config.MusicConfig) *MusicContainer {
	var box appmusic.CredentialBox
	if len(cfg.CredentialKey) >= 32 {
		// DeriveKey 固定为合法 AES-256 密钥；缺失/弱密钥不允许凭据持久化。
		tokenBox, err := crypto.NewTokenBoxFromSecret(cfg.CredentialKey)
		if err == nil {
			box = tokenBox
		}
	}
	service := appmusic.NewService(gormrepo.NewMusicRepository(db), kite.NewClient(cfg.BaseURL, cfg.AuthToken), box)
	return &MusicContainer{Service: service, Handler: musichttp.NewHandler(service)}
}
