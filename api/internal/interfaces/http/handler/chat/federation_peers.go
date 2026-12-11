package chat

import (
	"net/http"
	"net/url"
	"strings"

	"github.com/go-chi/chi/v5"

	"violet-api/internal/domain/shared"
	"violet-api/internal/interfaces/http/response"
)

const sidecarPeersPath = "/local/v1/peers"

type federationPeer struct {
	Domain            string `json:"domain"`
	Endpoint          string `json:"endpoint"`
	AllowInsecureHTTP bool   `json:"allow_insecure_http"`
	Blocked           bool   `json:"blocked"`
}

func (h *Handler) FederationPeers(w http.ResponseWriter, r *http.Request) {
	out := struct {
		Enabled bool             `json:"enabled"`
		Items   []federationPeer `json:"items"`
	}{Enabled: h.federation != nil, Items: []federationPeer{}}
	if h.federation != nil {
		if err := h.federation.request(r.Context(), http.MethodGet, sidecarPeersPath, nil, &out); err != nil {
			respondFederationError(w, r, err)
			return
		}
	}
	response.RespondOK(w, out)
}

func (h *Handler) SaveFederationPeer(w http.ResponseWriter, r *http.Request) {
	if h.federation == nil {
		response.RespondError(w, r, shared.NotFound("Kizuna 联邦服务"))
		return
	}
	var in federationPeer
	if err := decodeJSON(r, &in); err != nil {
		response.RespondError(w, r, err)
		return
	}
	in.Domain = strings.ToLower(strings.TrimSpace(in.Domain))
	in.Endpoint = strings.TrimRight(strings.TrimSpace(in.Endpoint), "/")
	u, err := url.Parse(in.Endpoint)
	if in.Domain == "" || err != nil || u.Hostname() == "" || u.Path != "" || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" ||
		(u.Scheme != "https" && (u.Scheme != "http" || !in.AllowInsecureHTTP)) {
		response.RespondError(w, r, shared.BadRequest("填写联邦域名和服务地址，HTTP 地址需要明确允许明文连接"))
		return
	}
	in.Blocked = false
	var result map[string]string
	if err := h.federation.request(r.Context(), http.MethodPost, sidecarPeersPath, in, &result); err != nil {
		respondFederationError(w, r, err)
		return
	}
	response.RespondOK(w, result)
}

func (h *Handler) RemoveFederationPeer(w http.ResponseWriter, r *http.Request) {
	if h.federation == nil {
		response.RespondError(w, r, shared.NotFound("Kizuna 联邦服务"))
		return
	}
	domain := chi.URLParam(r, "domain")
	if domain == "" || strings.ContainsAny(domain, "/\\?#%") || domain == "." || domain == ".." {
		response.RespondError(w, r, shared.BadRequest("联邦域名无效"))
		return
	}
	var result map[string]string
	if err := h.federation.request(r.Context(), http.MethodDelete, sidecarPeersPath+"/"+url.PathEscape(domain), nil, &result); err != nil {
		respondFederationError(w, r, err)
		return
	}
	response.RespondOK(w, result)
}
