package openapi

import "github.com/getkin/kin-openapi/openapi3"

// registerAuthPaths 注册认证接口（/auth/*）。
func registerAuthPaths(t *openapi3.T) {
	// ---- 请求体 schema ----
	registerSchema(t, "RegisterRequest", openapi3.Schemas{
		"email":              reqStr("邮箱"),
		"username":           reqStr("用户名（3-32 字符）"),
		"password":           reqStr("密码（至少 8 位）"),
		"registration_token": optStr("原始注册凭据；继续该待验证注册或更正邮箱时传入"),
		"invite_token":       optStr("邀请链接令牌；站点仅限邀请注册时必填。邀请在验证邮箱时才核销，届时已撤销、过期或用完会拒绝激活"),
	}, "email", "username", "password")
	registerSchema(t, "RegisterResponse", openapi3.Schemas{
		"registration_token": optStr("仅创建待验证注册时签发，邮箱验证成功后失效"),
	})

	registerSchema(t, "VerifyEmailRequest", openapi3.Schemas{
		"email": reqStr("邮箱"),
		"code":  reqStr("验证码"),
	}, "email", "code")

	registerSchema(t, "LoginRequest", openapi3.Schemas{
		"email":    reqStr("邮箱"),
		"password": reqStr("密码"),
	}, "email", "password")

	registerSchema(t, "ForgotPasswordRequest", openapi3.Schemas{
		"email": reqStr("邮箱"),
	}, "email")

	registerSchema(t, "ResetPasswordRequest", openapi3.Schemas{
		"email":        reqStr("邮箱"),
		"code":         reqStr("验证码"),
		"new_password": reqStr("新密码（至少 8 位）"),
	}, "email", "code", "new_password")

	registerSchema(t, "UpdateProfileRequest", openapi3.Schemas{
		"username":                   optStr("用户名（3-32 字符）"),
		"bio":                        optStr("个人简介（最多 500 字）"),
		"avatar_url":                 optStr("头像 URL（最多 2048 字符）"),
		"cover_url":                  optStr("主页封面 URL（最多 2048 字符），省略保留，空串移除；保留 GIF 裁剪坐标"),
		"location":                   optStr("主动公开的所在地，最多 100 字"),
		"website":                    optStr("主动公开的完整 HTTP(S) 主页，空串清除"),
		"public_reading_preferences": strArray("本人主动公开的常读主题，至多 8 项，每项至多 30 字；空数组清除，省略保留"),
		"show_comments":              optBool("公开主页是否展示本人的文章评论与推文评论；省略保留"),
		"show_annotations":           optBool("公开主页是否展示本人的批注；省略保留"),
	})

	registerSchema(t, "ChangePasswordRequest", openapi3.Schemas{
		"old_password": reqStr("原密码"),
		"new_password": reqStr("新密码（至少 8 位）"),
	}, "old_password", "new_password")

	// ---- 响应 schema ----
	// UserDTO：当前用户信息（auth/me）
	registerSchema(t, "UserDTO", openapi3.Schemas{
		"id":               reqStr("用户 ID（UUID）"),
		"username":         reqStr("用户名"),
		"email":            reqStr("邮箱"),
		"avatar_url":       optStr("头像 URL"),
		"cover_url":        reqStr("主页封面 URL，未设置时为空串"),
		"bio":              optStr("个人简介"),
		"role":             reqStr("角色"),
		"role_description": optStr("角色描述（来自 roles 表）"),
		"email_verified":   optBool("邮箱是否已验证"),
		"is_active":        optBool("是否启用"),
		"created_at":       optStr("创建时间（RFC3339）"),
		"permissions":      strArray("权限代码列表"),
	})

	// LoginResponse：login/google/github 响应的 data（session id 与 csrf 走 cookie，不在 body）
	registerSchema(t, "LoginResponse", openapi3.Schemas{
		"user_id": reqStr("用户 ID（UUID）"),
	})

	// SessionResponse：/auth/session 响应的 data（SSR 探活，只读不续期）
	registerSchema(t, "SessionResponse", openapi3.Schemas{
		"user_id": reqStr("用户 ID（UUID）"),
		"role":    strEnum("角色", "user", "admin", "superadmin"),
		"email":   reqStr("邮箱"),
		"is_root": optBool("是否 root 用户"),
	})

	// ProfileResponse：auth/profile 响应的 data
	registerSchema(t, "ProfileResponse", openapi3.Schemas{
		"id":                         reqStr("用户 ID（UUID）"),
		"username":                   reqStr("用户名"),
		"email":                      reqStr("邮箱"),
		"avatar_url":                 optStr("头像 URL"),
		"cover_url":                  reqStr("主页封面 URL，未设置时为空串"),
		"bio":                        optStr("个人简介"),
		"role":                       strEnum("角色", "user", "admin", "superadmin"),
		"location":                   reqStr("主动公开的所在地"),
		"website":                    reqStr("主动公开的网站"),
		"public_reading_preferences": strArray("主动公开的常读主题"),
		"show_comments":              optBool("公开主页是否展示评论"),
		"show_annotations":           optBool("公开主页是否展示批注"),
	})

	// CSRFToken：auth/csrf-token 响应的 data
	registerSchema(t, "CSRFToken", openapi3.Schemas{
		"csrf_token": reqStr("CSRF Token（64 字符 hex）"),
	})

	// ---- GET /auth/csrf-token ----
	t.Paths.Set("/auth/csrf-token", &openapi3.PathItem{
		Get: &openapi3.Operation{
			Tags:        []string{"认证"},
			Summary:     "获取 CSRF Token",
			Description: "返回 CSRF Token，并设置 violet_csrf cookie（JS 可读）。首次访问需先调用此端点拿到 cookie 才能 login。",
			Responses: responses(
				200, dataResponse("CSRFToken", "CSRF Token", 200),
			),
		},
	})

	// ---- POST /auth/register ----
	t.Paths.Set("/auth/register", &openapi3.PathItem{
		Post: &openapi3.Operation{
			Tags:        []string{"认证"},
			Summary:     "注册",
			Description: "注册并发送验证邮件。持有原始注册凭据时，可以在待验证阶段更正邮箱并保留账号。受认证限流保护。",
			Parameters:  openapi3.Parameters{csrfHeaderParam()},
			RequestBody: jsonBody("RegisterRequest", true, "注册信息"),
			Responses: responses(
				201, dataResponse("RegisterResponse", "已发起邮箱验证", 201),
				400, errorResponse("请求参数错误"),
				409, errorResponse("邮箱或用户名已被占用，或待验证注册已失效"),
			),
		},
	})

	// ---- POST /auth/verify-email ----
	t.Paths.Set("/auth/verify-email", &openapi3.PathItem{
		Post: &openapi3.Operation{
			Tags:        []string{"认证"},
			Summary:     "邮箱验证",
			Description: "校验邮箱验证码。受认证限流保护。",
			Parameters:  openapi3.Parameters{csrfHeaderParam()},
			RequestBody: jsonBody("VerifyEmailRequest", true, "邮箱与验证码"),
			Responses: responses(
				200, messageResponse("邮箱验证成功"),
				400, errorResponse("验证码错误"),
			),
		},
	})

	// ---- POST /auth/login ----
	t.Paths.Set("/auth/login", &openapi3.PathItem{
		Post: &openapi3.Operation{
			Tags:        []string{"认证"},
			Summary:     "登录",
			Description: "校验凭证并下发 session/CSRF cookie（HttpOnly）。受认证限流保护。",
			Parameters:  openapi3.Parameters{csrfHeaderParam()},
			RequestBody: jsonBody("LoginRequest", true, "登录凭证"),
			Responses: responses(
				200, dataResponse("LoginResponse", "登录用户 ID（session/csrf 走 cookie，不在 body）", 200),
				401, errorResponse("凭证错误"),
			),
		},
	})

	// ---- GET /auth/session（登录，只读）----
	t.Paths.Set("/auth/session", &openapi3.PathItem{
		Get: &openapi3.Operation{
			Tags:        []string{"认证"},
			Summary:     "SSR 登录态探活",
			Description: "只读校验当前 session，返回用户身份。不续期、不写 cookie（命门不变量）。",
			Security:    securityCookie(),
			Responses: responses(
				200, dataResponse("SessionResponse", "当前登录用户身份", 200),
				401, errorResponse("未登录"),
			),
		},
	})

	// ---- POST /auth/forgot-password ----
	t.Paths.Set("/auth/forgot-password", &openapi3.PathItem{
		Post: &openapi3.Operation{
			Tags:        []string{"认证"},
			Summary:     "忘记密码",
			Description: "发送密码重置码到邮箱（邮箱不存在也返回成功，防探测）。受认证限流保护。",
			Parameters:  openapi3.Parameters{csrfHeaderParam()},
			RequestBody: jsonBody("ForgotPasswordRequest", true, "注册邮箱"),
			Responses: responses(
				200, messageResponse("如果该邮箱已注册，重置码已发送"),
			),
		},
	})

	// ---- POST /auth/reset-password ----
	t.Paths.Set("/auth/reset-password", &openapi3.PathItem{
		Post: &openapi3.Operation{
			Tags:        []string{"认证"},
			Summary:     "重置密码",
			Description: "用验证码重置密码。受认证限流保护。",
			Parameters:  openapi3.Parameters{csrfHeaderParam()},
			RequestBody: jsonBody("ResetPasswordRequest", true, "邮箱、验证码、新密码"),
			Responses: responses(
				200, messageResponse("密码已重置"),
				400, errorResponse("验证码错误"),
			),
		},
	})

	// ---- POST /auth/logout（登录）----
	t.Paths.Set("/auth/logout", &openapi3.PathItem{
		Post: &openapi3.Operation{
			Tags:        []string{"认证"},
			Summary:     "登出",
			Description: "登出当前设备并清除 session/CSRF cookie。",
			Security:    securityCookie(),
			Parameters:  openapi3.Parameters{csrfHeaderParam()},
			Responses: responses(
				200, messageResponse("已登出"),
			),
		},
	})

	// ---- GET /auth/me（登录）----
	t.Paths.Set("/auth/me", &openapi3.PathItem{
		Get: &openapi3.Operation{
			Tags:     []string{"认证"},
			Summary:  "获取当前用户信息",
			Security: securityCookie(),
			Responses: responses(
				200, dataResponse("UserDTO", "当前用户信息", 200),
				401, errorResponse("未登录"),
			),
		},
	})

	// ---- PATCH /auth/profile（登录）----
	t.Paths.Set("/auth/profile", &openapi3.PathItem{
		Patch: &openapi3.Operation{
			Tags:        []string{"认证"},
			Summary:     "更新个人资料",
			Description: "更新头像、简介等个人资料。",
			Security:    securityCookie(),
			Parameters:  openapi3.Parameters{csrfHeaderParam()},
			RequestBody: jsonBody("UpdateProfileRequest", true, "待更新字段"),
			Responses: responses(
				200, dataResponse("ProfileResponse", "更新后的用户资料", 200),
				401, errorResponse("未登录"),
			),
		},
	})

	// ---- PATCH /auth/password（登录）----
	t.Paths.Set("/auth/password", &openapi3.PathItem{
		Patch: &openapi3.Operation{
			Tags:        []string{"认证"},
			Summary:     "修改密码",
			Description: "修改密码并吊销该用户全部 session（全部设备需重新登录）。",
			Security:    securityCookie(),
			Parameters:  openapi3.Parameters{csrfHeaderParam()},
			RequestBody: jsonBody("ChangePasswordRequest", true, "原密码与新密码"),
			Responses: responses(
				200, messageResponse("密码已修改，请重新登录"),
				401, errorResponse("原密码错误"),
			),
		},
	})

	// ---- POST /auth/google、/auth/github（OAuth 登录，公开 + 限流）----
	registerSchema(t, "OAuthLoginRequest", openapi3.Schemas{
		"credential":   reqStr("OAuth ID Token（前端 SDK 拿到的 credential）"),
		"invite_token": optStr("首次登录建号时的邀请链接令牌；站点仅限邀请注册且该身份尚无账号时必填"),
	}, "credential")

	oauthLogin := func(provider string) *openapi3.Operation {
		return &openapi3.Operation{
			Tags:    []string{"认证"},
			Summary: provider + " OAuth 登录",
			Description: "校验 " + provider + " ID Token 后创建 opaque session：" +
				"violet_session（HttpOnly）+ violet_csrf cookie 由响应 Set-Cookie 下发，" +
				"body 只含 user_id。受认证类限流保护；provider 未启用返回 403。",
			Parameters:  openapi3.Parameters{csrfHeaderParam()},
			RequestBody: jsonBody("OAuthLoginRequest", true, "OAuth 凭证"),
			Responses: responses(
				200, dataResponse("LoginResponse", "登录成功（session 走 cookie）", 200),
				400, errorResponse("provider 状态响应异常"),
				401, errorResponse("ID Token 校验失败"),
				403, errorResponse("该 OAuth 登录方式未启用"),
				409, errorResponse("email 已注册账号且未绑定该 provider：需 link_token + 密码确认（POST /auth/link/confirm）"),
			),
		}
	}
	post(t, "/auth/google", oauthLogin("Google"))
	post(t, "/auth/github", oauthLogin("GitHub"))

	// ---- POST /auth/link/confirm（OAuth 首次匹配密码确认绑定，公开 + 限流）----
	registerSchema(t, "LinkConfirmRequest", openapi3.Schemas{
		"link_token": reqStr("OAuth 登录 409 响应下发的一次性确认凭证（5 分钟有效）"),
		"password":   reqStr("该邮箱账号的密码"),
	}, "link_token", "password")
	post(t, "/auth/link/confirm", &openapi3.Operation{
		Tags:    []string{"认证"},
		Summary: "OAuth 绑定确认",
		Description: "OAuth 登录 email 匹配到已有账号且未绑定该 provider 时（409 LINK_CONFIRMATION_REQUIRED），" +
			"输入账号密码确认后绑定 provider 身份并创建 session。密码错 5 次作废 link_token。",
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("LinkConfirmRequest", true, "确认凭证与密码"),
		Responses: responses(
			200, dataResponse("LoginResponse", "绑定并登录成功（session 走 cookie）", 200),
			400, errorResponse("link_token 无效或已过期"),
			401, errorResponse("密码错误"),
			403, errorResponse("账号未设置密码或被禁用"),
			409, errorResponse("该 provider 身份已绑定其他账号"),
		),
	})

	// ---- /auth/connections/{provider}（设置页登录方式管理，登录态）----
	registerSchema(t, "BindingsDTO", openapi3.Schemas{
		"has_password": optBool("是否设置了密码"),
		"google_bound": optBool("是否绑定 Google"),
		"github_bound": optBool("是否绑定 GitHub"),
	}, "has_password", "google_bound", "github_bound")
	registerSchema(t, "BindConnectionRequest", openapi3.Schemas{
		"credential": optStr("Google access token（provider=google 时必填）"),
		"code":       optStr("GitHub 授权码（provider=github 时必填）"),
	})
	post(t, "/auth/connections/{provider}", &openapi3.Operation{
		Tags:        []string{"认证"},
		Summary:     "绑定 OAuth 登录",
		Description: "登录态绑定：校验 provider 身份未被任何账号占用（409），成功返回最新绑定状态。",
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("BindConnectionRequest", true, "provider 凭证"),
		Responses: responses(
			200, dataResponse("BindingsDTO", "最新绑定状态", 200),
			400, errorResponse("请求不合法或已绑定该 provider"),
			409, errorResponse("该 provider 身份已绑定其他账号"),
		),
	})
	del(t, "/auth/connections/{provider}", &openapi3.Operation{
		Tags:        []string{"认证"},
		Summary:     "解绑 OAuth 登录",
		Description: "登录态解绑：解绑后必须仍存在至少一种登录方式（密码或剩余 OAuth），否则 400。",
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		Responses: responses(
			200, dataResponse("BindingsDTO", "最新绑定状态", 200),
			400, errorResponse("未绑定该 provider 或解绑后无登录方式"),
		),
	})

	// ---- admin OAuth 凭据管理 ----
	registerSchema(t, "OAuthProviderStatus", openapi3.Schemas{
		"configured":        optBool("凭据是否已配置"),
		"client_id_preview": optStr("client id 脱敏预览"),
		"issue":             optStr("异常说明（空=正常）"),
		"persisted":         optBool("是否已落盘（false=重启失效）"),
	})

	registerSchema(t, "OAuthStatusResponse", openapi3.Schemas{
		"google_login_enabled": optBool("Google 登录是否启用"),
		"github_login_enabled": optBool("GitHub 登录是否启用"),
		"google":               optRef("Google 凭据状态", "OAuthProviderStatus"),
		"github":               optRef("GitHub 凭据状态", "OAuthProviderStatus"),
	})

	registerSchema(t, "OAuthVerifyRequest", openapi3.Schemas{
		"provider": strEnum("provider", "google", "github"),
	}, "provider")

	registerSchema(t, "OAuthVerifyResponse", openapi3.Schemas{
		"valid":  optBool("凭据是否有效"),
		"detail": optStr("探测详情"),
	})

	registerSchema(t, "OAuthCredentialsRequest", openapi3.Schemas{
		"google_client_id":     optStr("Google client ID（缺省=不更新）"),
		"github_client_id":     optStr("GitHub client ID（缺省=不更新）"),
		"github_client_secret": optStr("GitHub client secret（缺省=不更新）"),
	})

	get(t, "/admin/oauth/status", &openapi3.Operation{
		Tags:        []string{"站点设置"},
		Summary:     "OAuth 凭据状态",
		Description: "需 settings:view 权限。两个 provider 的配置/健康/落盘状态。",
		Security:    securityAdmin(),
		Responses: responses(
			200, dataResponse("OAuthStatusResponse", "凭据状态", 200),
		),
	})

	post(t, "/admin/oauth/verify", &openapi3.Operation{
		Tags:        []string{"站点设置"},
		Summary:     "探测 OAuth 凭据",
		Description: "需 settings:update 权限。外呼 provider 校验（读操作但与写入同权限域）。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("OAuthVerifyRequest", true, "要探测的 provider"),
		Responses: responses(
			200, dataResponse("OAuthVerifyResponse", "探测结果", 200),
		),
	})

	put(t, "/admin/oauth/credentials", &openapi3.Operation{
		Tags:        []string{"站点设置"},
		Summary:     "更新 OAuth 凭据",
		Description: "需 settings:update 权限。PATCH 语义：缺省字段不改，三者全缺省 400。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{csrfHeaderParam()},
		RequestBody: jsonBody("OAuthCredentialsRequest", true, "凭据"),
		Responses: responses(
			200, dataResponse("OAuthStatusResponse", "更新后的凭据状态", 200),
			400, errorResponse("三个字段全为空"),
		),
	})
}

// registerInvitePaths 注册邀请链接接口（issue #855）。
func registerInvitePaths(t *openapi3.T) {
	registerSchema(t, "InviteRedemptionDTO", openapi3.Schemas{
		"user_id": reqStr("注册账号 ID"), "username": reqStr("注册账号用户名"), "created_at": reqStr("注册时间（RFC3339）"),
	}, "user_id", "username", "created_at")
	maxUses := optInt("使用次数上限；null 表示不限")
	maxUses.Value.Nullable = true
	registerSchema(t, "InviteDTO", openapi3.Schemas{
		"id":          reqStr("邀请 ID"),
		"role":        strEnum("注册后的默认角色", "user", "author"),
		"max_uses":    maxUses,
		"used_count":  optInt("已注册人数"),
		"expires_at":  reqStr("过期时间（RFC3339）"),
		"revoked_at":  nullableStr("撤销时间；未撤销为 null"),
		"status":      strEnum("当前状态", "active", "expired", "revoked", "exhausted"),
		"note":        reqStr("备注"),
		"created_at":  reqStr("生成时间（RFC3339）"),
		"redemptions": refArray("通过该链接注册的账号，按注册时间升序", "InviteRedemptionDTO"),
	}, "id", "role", "max_uses", "used_count", "expires_at", "revoked_at", "status", "note", "created_at", "redemptions")
	registerSchema(t, "InviteCreatedDTO", openapi3.Schemas{
		"id": reqStr("邀请 ID"), "role": reqStr("注册后的默认角色"), "max_uses": maxUses,
		"used_count": optInt("已注册人数"), "expires_at": reqStr("过期时间"), "revoked_at": nullableStr("撤销时间"),
		"status": reqStr("当前状态"), "note": reqStr("备注"), "created_at": reqStr("生成时间"),
		"redemptions": refArray("恒为空数组", "InviteRedemptionDTO"),
		"token":       reqStr("邀请令牌，只在生成时返回一次；注册链接为 /register?invite=令牌"),
	}, "id", "token")
	createMax := optInt("使用次数上限（1–1000）；省略表示不限")
	createMax.Value.Nullable = true
	registerSchema(t, "InviteCreateRequest", openapi3.Schemas{
		"role":            strEnum("注册后的默认角色，默认 user", "user", "author"),
		"max_uses":        createMax,
		"expires_in_days": optInt("有效天数（1–90），省略或 0 为 7 天"),
		"note":            optStr("备注，最多 100 字"),
	})
	registerSchema(t, "InvitePreviewRequest", openapi3.Schemas{"token": reqStr("邀请令牌")}, "token")
	registerSchema(t, "InvitePreviewDTO", openapi3.Schemas{
		"valid":      optBool("是否还能用来注册"),
		"reason":     optStr("不能用时的原因：无效、已过期、已被撤销或次数已用完"),
		"role":       optStr("注册后的默认角色（valid 时返回）"),
		"expires_at": optStr("过期时间（valid 时返回）"),
	}, "valid")

	post(t, "/auth/invites/preview", &openapi3.Operation{
		Tags: []string{"认证"}, Summary: "校验邀请链接",
		Description: "注册页打开邀请链接时调用。令牌放在请求体，不进访问日志；不返回次数与备注。",
		RequestBody: jsonBody("InvitePreviewRequest", true, "邀请令牌"),
		Responses:   responses(200, dataResponse("InvitePreviewDTO", "校验结果", 200), 400, errorResponse("请求体格式错误")),
	})
	get(t, "/admin/invites", &openapi3.Operation{
		Tags: []string{"用户"}, Summary: "邀请链接列表", Description: "需 user:invite。按生成时间倒序，附每个链接注册的账号。",
		Security:   securityAdmin(),
		Parameters: openapi3.Parameters{pageParam(), limitParam(100)},
		Responses: responses(200, dataArrayResponse("InviteDTO", "邀请链接", 200, true),
			401, errorResponse("未登录"), 403, errorResponse("无权管理邀请链接")),
	})
	post(t, "/admin/invites", &openapi3.Operation{
		Tags: []string{"用户"}, Summary: "生成邀请链接",
		Description: "需 user:invite。默认 7 天有效、不限次数、注册后为读者；令牌只返回这一次。写入操作日志。",
		Security:    securityAdmin(),
		RequestBody: jsonBody("InviteCreateRequest", false, "邀请参数"),
		Responses: responses(201, dataResponse("InviteCreatedDTO", "新邀请与一次性令牌", 201),
			400, errorResponse("参数超出范围或角色不允许"), 403, errorResponse("无权管理邀请链接")),
	})
	post(t, "/admin/invites/{id}/revoke", &openapi3.Operation{
		Tags: []string{"用户"}, Summary: "撤销邀请链接",
		Description: "需 user:invite。撤销后不能再注册；已撤销时幂等。写入操作日志。",
		Security:    securityAdmin(),
		Parameters:  openapi3.Parameters{pathStrParam("id", "邀请 ID")},
		Responses: responses(200, messageResponse("邀请链接已撤销"),
			403, errorResponse("无权管理邀请链接"), 404, errorResponse("邀请不存在")),
	})
}
