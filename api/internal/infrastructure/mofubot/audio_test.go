package mofubot

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestFetchAudio(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/song.mp3" {
			w.WriteHeader(http.StatusForbidden)
		}
		_, _ = w.Write([]byte("12345678"))
	}))
	t.Cleanup(server.Close)
	_, err := NewAudio().FetchAudio(t.Context(), server.URL+"/song.mp3", 8)
	require.Error(t, err, "不能连接内网地址")

	audio := &Audio{server.Client()}
	data, err := audio.FetchAudio(t.Context(), server.URL+"/song.mp3", 8)
	require.NoError(t, err)
	require.Equal(t, "12345678", string(data))
	_, err = audio.FetchAudio(t.Context(), server.URL+"/song.mp3", 7)
	require.Error(t, err)
	_, err = audio.FetchAudio(t.Context(), server.URL+"/gone", 8)
	require.Error(t, err)
}
