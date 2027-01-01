# Changelog

本项目所有重要变更记录在此文件中。

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本管理遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

v2.0.0 之前手工维护；v2.0.1 起由 [release-please](https://github.com/googleapis/release-please) 自动维护。分类由 `release-please-config.json` 的 `changelog-sections` 按 Conventional Commit type 归类。

## [3.0.0-beta.10](https://github.com/VOD-Studio/violet/compare/v3.0.0-beta.9...v3.0.0-beta.10) (2027-01-01)


### 新增

* **admin-chat:** 灵伴的预览可以从头放一遍 ([a5107a0](https://github.com/VOD-Studio/violet/commit/a5107a0904089d235e8db64862b2b9f321f5e300))
* **chat:** 灵伴的其余场景换成新样子 ([e73965a](https://github.com/VOD-Studio/violet/commit/e73965a91f3dbb467f72215762aa21101785590f))
* **chat:** 灵伴的其余场景换成新设计 ([d3c4207](https://github.com/VOD-Studio/violet/commit/d3c420707db0f2227c03e597a7ca62c3be16c5f2))
* **comments:** AI 写的评论和批注写明「AI 写的」 ([6078cc1](https://github.com/VOD-Studio/violet/commit/6078cc12a15ca484c8f8d3552dd32445c95d1f58))
* **web:** 推文和图集换成湖面新设计 ([09ec7aa](https://github.com/VOD-Studio/violet/commit/09ec7aadc3529a7afd6564040a4884325845b360))


### 重构

* **chat:** 细光的画法移到 shared，头像取色不再只认暖色 ([2c79c00](https://github.com/VOD-Studio/violet/commit/2c79c00adbbe32c979a76af98245f3bcb929f0a1))

## [3.0.0-beta.9](https://github.com/VOD-Studio/violet/compare/v3.0.0-beta.8...v3.0.0-beta.9) (2027-01-01)


### 新增

* **web:** 文章页、列表、系列和归档换成湖面新设计 ([60f99c3](https://github.com/VOD-Studio/violet/commit/60f99c3e1a92fd00a59f8ffa16015fb9411c49be))


### 修复

* **api:** 归档的年月一律按 UTC 分 ([3f57c0d](https://github.com/VOD-Studio/violet/commit/3f57c0d88a591277f552e51e7e67ddefcb149698))
* **auth:** 接管页面期间不用先取到的用户 ([5ec00e5](https://github.com/VOD-Studio/violet/commit/5ec00e54d75f39df1251f032c9c4a5615435cb99))
* **chat:** 回到底部和输入栏单独成层 ([13db771](https://github.com/VOD-Studio/violet/commit/13db7717a9b195b0683bf9f762bd23257c4a5e47))
* **chat:** 过程展开收起只由一个高度带动 ([c793800](https://github.com/VOD-Studio/violet/commit/c793800d07db3b1b3dd1b2c10f1457ed59b5c1ef))
* **date:** 换时区后的时间不再经过本机夏令时 ([d64cc42](https://github.com/VOD-Studio/violet/commit/d64cc42f32605ed43412da73563d216f36ac8803))
* **ui:** 相对时间允许服务端和浏览器不同 ([d76965c](https://github.com/VOD-Studio/violet/commit/d76965cb031e6f5e910ab4749c1cbec73ed94d09))
* **web:** 修好过程展开收起、浮动按钮层级和 React [#418](https://github.com/VOD-Studio/violet/issues/418) ([1b29509](https://github.com/VOD-Studio/violet/commit/1b29509c7c3d3afb8efe1912a29d46dc6486a815))
* **web:** 慢慢往下滚时文章页底部条也会收起 ([4530644](https://github.com/VOD-Studio/violet/commit/4530644856fc56629dd947bd19539904145c89e6))
* **web:** 服务端渲染的日期一律按站点时区 ([ba4a7f6](https://github.com/VOD-Studio/violet/commit/ba4a7f61ab549253bca03753bc02670cc31692d7))


### 性能优化

* **web:** 归档没加载的月份只画几行占位 ([47a220a](https://github.com/VOD-Studio/violet/commit/47a220a9e79a85baf00bea72fbe80124529178d7))

## [3.0.0-beta.8](https://github.com/VOD-Studio/violet/compare/v3.0.0-beta.7...v3.0.0-beta.8) (2027-01-01)


### 新增

* **chat:** 灵伴的过程移到气泡下面一行 ([36bd0ef](https://github.com/VOD-Studio/violet/commit/36bd0ef6841cde679534b9b143fb472fe230a1d4))
* **chat:** 聊天去掉全站页头，灵伴的过程移到气泡下面 ([a5727ae](https://github.com/VOD-Studio/violet/commit/a5727ae0c11c434761af34a73f5539457264e8c0))
* **chat:** 聊天页去掉全站页头 ([d596d8c](https://github.com/VOD-Studio/violet/commit/d596d8c60705181270ae80f3898cce7ab01cd9d7))
* **ui:** 新增现成答案按钮 ([e906459](https://github.com/VOD-Studio/violet/commit/e906459c48181d75641db8fe45cf5eae9e4a1a0d))

## [3.0.0-beta.7](https://github.com/VOD-Studio/violet/compare/v3.0.0-beta.6...v3.0.0-beta.7) (2027-01-01)


### 修复

* **auth:** 游客打开需要登录的页面由服务端直接转到登录页 ([8b3a35d](https://github.com/VOD-Studio/violet/commit/8b3a35dcc5d5f870947c847427f999c6ef91752f))
* **header:** 两份未读标题同时挂着时不再互相改写卡死页面 ([c195c84](https://github.com/VOD-Studio/violet/commit/c195c843b4a90db42493a5169486403cd01c321f))
* **layout:** 布局等新页面到了再换，离开首页时不再同时挂两个页头 ([8898db1](https://github.com/VOD-Studio/violet/commit/8898db1a5cfa35117d443735e01ac02fffbaabb5))
* **web:** 修好有未读时从首页进聊天卡死，以及游客打开聊天的报错 ([a09c17f](https://github.com/VOD-Studio/violet/commit/a09c17fc98a512d010283e86aae24651f9335a01))

## [3.0.0-beta.6](https://github.com/VOD-Studio/violet/compare/v3.0.0-beta.5...v3.0.0-beta.6) (2026-12-31)


### 新增

* **chat:** 看视频可以换清晰度 ([51f3d2e](https://github.com/VOD-Studio/violet/commit/51f3d2ec695270ac9551fa8b04a4648550b9d7ca))


### 修复

* **chat:** 同时补同一档清晰度时保留抢先的文件 ([ddf5d57](https://github.com/VOD-Studio/violet/commit/ddf5d575515b995b01a4a5fb116031b3e8284fb5))
* **chat:** 视频清晰度的迁移改用 221 ([9d0e9c2](https://github.com/VOD-Studio/violet/commit/9d0e9c261b58cb563ee0af712cfdfecae5d08d3f))
* **mofubot:** 登记视频清晰度接口不开放给灵伴 ([8f36a88](https://github.com/VOD-Studio/violet/commit/8f36a88b84724d1ff595582f5f8dac686fe9e638))

## [3.0.0-beta.5](https://github.com/VOD-Studio/violet/compare/v3.0.0-beta.4...v3.0.0-beta.5) (2026-12-31)


### 修复

* **home:** 封面加载失败时换成写着标题的水色封面 ([3dd1d03](https://github.com/VOD-Studio/violet/commit/3dd1d033bc180a213dbfb4c1e8ad2b61b37d51fa))
* **home:** 封面读不到时不再露出破图标，主脚本减小 140 KB ([dabb6a5](https://github.com/VOD-Studio/violet/commit/dabb6a505bff475273c04b083cd54084acc1775a))


### 性能优化

* **web:** 域名表不再进全站主脚本 ([14cd0bb](https://github.com/VOD-Studio/violet/commit/14cd0bb8bb0a7cc76676b86f6bda8acf7edf7bc9))

## [3.0.0-beta.4](https://github.com/VOD-Studio/violet/compare/v3.0.0-beta.3...v3.0.0-beta.4) (2026-12-31)


### 新增

* **appearance:** 换深浅支持整张淡过去 ([b94edaa](https://github.com/VOD-Studio/violet/commit/b94edaa8533d0f15f57187fe904614ef53994981))
* **chat:** 发视频前先压缩，表情面板改用缩图 ([44638c7](https://github.com/VOD-Studio/violet/commit/44638c7e8625d7282fdc597cb1fafdc5e9802cbd))
* **chat:** 发视频前先压缩，默认 720p ([2bce5ad](https://github.com/VOD-Studio/violet/commit/2bce5ad733e70e3d69e71694826b799560000c47))
* **content:** 重构笔记推文体系并接入莫芙日记与系列能力 ([61ac4ea](https://github.com/VOD-Studio/violet/commit/61ac4ea7608781f56ea659c7697a6b029c0c773b))
* **diary:** 新增 MofuBot 专属日记域与发布接入 ([6d6f16b](https://github.com/VOD-Studio/violet/commit/6d6f16be3ee8a9b79e47c567c571a148ce55ad40))
* **diary:** 新增莫芙日记公开浏览与详情页 ([a53ba5a](https://github.com/VOD-Studio/violet/commit/a53ba5a3a5a29b7ff278aef9fe96bd3acc23af99))
* **footer:** 前台新页脚 ([283c1cb](https://github.com/VOD-Studio/violet/commit/283c1cbb0fde3e9ae707dc245f5d6243f2c64fb7))
* **header:** 前台新顶栏 ([6e563da](https://github.com/VOD-Studio/violet/commit/6e563daf28ec8ef827a748da0d033f3a10d11865))
* **home:** 首页换成湖面新设计 ([35735b0](https://github.com/VOD-Studio/violet/commit/35735b04b20e691bb5c3684af183920c339e9604))
* **home:** 首页换成湖面新设计 ([97590c7](https://github.com/VOD-Studio/violet/commit/97590c7e80a555f632f4766159b0a083f11991d3))
* **media:** 上传任务能报告分步进度和线路速度 ([d1835b7](https://github.com/VOD-Studio/violet/commit/d1835b7d832b3cd3aac6c46ff7606526778c6d60))
* **mofubot:** 补齐 MofuBot 系列管理能力并放行本站 Bot 文章挂章 ([cb4b8b9](https://github.com/VOD-Studio/violet/commit/cb4b8b99c7630096622c77da1c50f08d94ff496f))
* **nav:** 统一全站笔记路径并接入莫芙日记导航 ([d540fea](https://github.com/VOD-Studio/violet/commit/d540fea1e6d07e70cdd4e4145499f453d1540ce7))
* **notes:** 升级笔记形态分类与轻量笔记本支持 ([e71cdbe](https://github.com/VOD-Studio/violet/commit/e71cdbec89e6d2dd3ead590713168c7abaaee5c4))
* **notes:** 重构笔记侧栏筛选与笔记本阅读体验 ([6aa9409](https://github.com/VOD-Studio/violet/commit/6aa9409d1fccc70338e2b4963a0495f7e225c216))
* **post:** 列表与章节返回阅读时长 ([8de345c](https://github.com/VOD-Studio/violet/commit/8de345c2817ab34070d0d944059c83c22b6ebfeb))
* **post:** 文章列表可按发布时间排 ([23d9b6c](https://github.com/VOD-Studio/violet/commit/23d9b6c7cb77af2a16e53f04b59e62969d6f2b44))
* **publication:** 发布记录按类型筛选 ([fa0cf16](https://github.com/VOD-Studio/violet/commit/fa0cf1623ff4b49251639c3c959ff414a92e8304))
* **search:** 公开搜索推文和图集 ([b4130de](https://github.com/VOD-Studio/violet/commit/b4130de34ec41b65bb29ab0a1ee30873b6270920))
* **series:** 书架可按最近更新排 ([17bc4f4](https://github.com/VOD-Studio/violet/commit/17bc4f475bb9bf503b538846886fedef6340b8b4))
* **tweets:** 接入 Twitter 标准权重计数与时间线长推折叠 ([e87a9c0](https://github.com/VOD-Studio/violet/commit/e87a9c07efea68baa46f7ecbf3f465c8768243a7))
* **tweet:** 按 Twitter 标准重构推文权重计字与长度上限 ([e698f97](https://github.com/VOD-Studio/violet/commit/e698f976b9690fb659644397997c3ddb4aa6c5f5))
* **water:** 整页的湖面背景和手写站名 ([2571aab](https://github.com/VOD-Studio/violet/commit/2571aabd5c14e84bdaaccc712ec30fac4255d42c))
* **web:** 前台首页要用的查询 ([df7da99](https://github.com/VOD-Studio/violet/commit/df7da990f3be2a3a6e4296c524e9db63fb4642d6))


### 修复

* **chat:** 上传文件时发消息不再误报没发出去 ([05975b4](https://github.com/VOD-Studio/violet/commit/05975b459e75738544752cfcf364646f0e86c4ce))
* **chat:** 会话列表的滚动条不再画在选中行的凹口上 ([2ab159f](https://github.com/VOD-Studio/violet/commit/2ab159f96a2c12a01808be9d3f66ca23311edeb5))
* **chat:** 传视频时不再堵住文字，重发不再多出一条 ([077fddc](https://github.com/VOD-Studio/violet/commit/077fddc109f88ea0fd82c257c77f7d925d76a8e4))
* **chat:** 修正未读定位、回到底部、消息菜单等显示问题，减少掉帧 ([c917885](https://github.com/VOD-Studio/violet/commit/c917885ac0b4cfa08d504c90468accbc8fad4f8d))
* **chat:** 回应比消息宽时接缝不再飘在外面 ([9991e3e](https://github.com/VOD-Studio/violet/commit/9991e3e97556a5183a32bb9c41d98c90c01d94d5))
* **chat:** 有视频超过上限时整批不能选原画 ([1c261a5](https://github.com/VOD-Studio/violet/commit/1c261a5a5cb11863353cc8166f310e6f47bfbf7f))
* **chat:** 来新消息时正在播的视频不再从头开始 ([9d29f09](https://github.com/VOD-Studio/violet/commit/9d29f09d517f073881d5ea084548de3a1790aec2))
* **chat:** 没有宽高的图片加载前先占好位置 ([736e12d](https://github.com/VOD-Studio/violet/commit/736e12d871c99eac8794d6f91079d21366f95691))
* **chat:** 滑动途中按键或拖滚动条时让开 ([f69f303](https://github.com/VOD-Studio/violet/commit/f69f303d9b1acd275657c0ed5b340ced3b9cada3))
* **chat:** 缓存还新鲜但缺了末条时补取一次再定未读 ([8445b81](https://github.com/VOD-Studio/violet/commit/8445b81c45c4d653e574c2cdc06e5caac5234066))
* **chat:** 菜单开着时消息留在原处，全部表情一次到位 ([951d13e](https://github.com/VOD-Studio/violet/commit/951d13e1f3b3ff1a231cd383c8f4219d1bd4bd53))
* **chat:** 超过上限的视频读完信息之前不发出 ([65d94e6](https://github.com/VOD-Studio/violet/commit/65d94e6834d951a4137d8d95c147f21a832662ff))
* **chat:** 输入框获得焦点时不再闪出方框 ([feda94c](https://github.com/VOD-Studio/violet/commit/feda94c5bb621185b29eae48f6c25d7e7a2c1a14))
* **chat:** 进入会话直接停在第一条未读，回到底部只滑最后一屏 ([b7d84bf](https://github.com/VOD-Studio/violet/commit/b7d84bf782f52b650d87a68b1641ac96ea579573))
* **chat:** 重发或撤回后不再多出一条残影 ([a74ace0](https://github.com/VOD-Studio/violet/commit/a74ace019d65a25a4f2933ad87addd1aae99919d))
* **footer:** 键盘走到水里的文章时显示题目 ([d1c40da](https://github.com/VOD-Studio/violet/commit/d1c40da88a5eccbd0be96830277165693077b3f5))
* **gallery:** 按图集数预分配编号 ([7361655](https://github.com/VOD-Studio/violet/commit/7361655a8edfe957067b8fbc964474a0c9f194ef))
* **header:** 搜索框里最近的文章按发布时间取 ([26f88ef](https://github.com/VOD-Studio/violet/commit/26f88ef17170db6bfaff8de61dccdd05470a9d05))
* **home:** 最近写的按发布时间取 ([824a6e4](https://github.com/VOD-Studio/violet/commit/824a6e48a418057700b910cceb57f9169ae87f41))
* **home:** 次要板块慢时不拖住首页 ([1240582](https://github.com/VOD-Studio/violet/commit/1240582c90c9b8613c39d23dc7f17f3e8342e29d))
* **mofubot:** 登记推文和图集检索接口 ([db59659](https://github.com/VOD-Studio/violet/commit/db59659902964b03f7323668da5767671620cfb7))
* **mofubot:** 翻页遍历全量系列后再按机器人归属过滤 ([d7e9ca1](https://github.com/VOD-Studio/violet/commit/d7e9ca168e8c64c14830d0ac52186febf5ab3372))
* **mofubot:** 脱敏发布挂章失败提示并单独记录内部错误 ([f616837](https://github.com/VOD-Studio/violet/commit/f6168379f1286d23d59eabae707dc03e0e3f0795))
* **notes:** 保留轻量摘要投影并移除笔记本目录截断上限 ([abaa823](https://github.com/VOD-Studio/violet/commit/abaa8234ccc1f5c83f8491cbf2586e7204860326))
* **notes:** 历史进展链接重定向至项目仓库进展页 ([608644d](https://github.com/VOD-Studio/violet/commit/608644d1bc756cb5c11cd5c9549a75c3e10b2359))
* **notes:** 新建笔记本按现有最大序号追加排序 ([001a1ef](https://github.com/VOD-Studio/violet/commit/001a1ef46b0648a9099fb2bdaa00892f8f54c0b3))
* **notes:** 笔记本公开目录改用轻量摘要投影与条数上限 ([217690e](https://github.com/VOD-Studio/violet/commit/217690ea503d8e715e76a06f5344db63be1181e7))
* **routing:** 文件分片单独计算上传额度 ([bd9af43](https://github.com/VOD-Studio/violet/commit/bd9af433dc4b05c2ade0800899d66f3a2bd80c48))
* **tweets:** 仅在连接 Emoji 时合并零宽连接符权重 ([6f03ec5](https://github.com/VOD-Studio/violet/commit/6f03ec51789c07bce9d21e95fcf2353d0f35f63b))
* **tweets:** 仅对依附合法序列的 Emoji 修饰符免计权重 ([1808bee](https://github.com/VOD-Studio/violet/commit/1808beef3336c5bd072880aa5221e03e812380ca))
* **tweet:** 仅在连接 Emoji 时合并零宽连接符权重 ([6e7afc4](https://github.com/VOD-Studio/violet/commit/6e7afc4e19442546fb36082d0859b5a2e9ebbabb))
* **tweet:** 仅对依附合法序列的 Emoji 修饰符免计权重 ([bcc188e](https://github.com/VOD-Studio/violet/commit/bcc188e87854054a17f1e5ffef0a23e87080ea2f))
* **tweet:** 移除标签序列计数中的冗余赋值 ([44d2946](https://github.com/VOD-Studio/violet/commit/44d2946cf9c1f5f2d083bd797a12dad31c2a0d63))


### 性能优化

* **chat:** 换会话时少算一遍全部消息的样式 ([4621606](https://github.com/VOD-Studio/violet/commit/462160647631859bdb948653d02c3e1bcfd75d8a))
* **emojis:** 表情面板按格子大小加载缩图 ([1e72731](https://github.com/VOD-Studio/violet/commit/1e72731b2a77aed74e6e074620ab7c953e901754))
* **home:** 封面按展示宽度选图 ([8cf566b](https://github.com/VOD-Studio/violet/commit/8cf566bab63dde16a88b930fd988eec5e778cab6))
* **image-preview:** 开关预览时整页不再重算样式 ([79b39d7](https://github.com/VOD-Studio/violet/commit/79b39d773f23bded6fb5c6be9a915e0df652d1e9))
* **image:** 表情缩图和原图一样长期缓存 ([50f2e63](https://github.com/VOD-Studio/violet/commit/50f2e63b7bc49d5204aeaf24a406ff0d4bd3c07a))
* **media:** 上传改用小分片并按线路快慢并行 ([084f33a](https://github.com/VOD-Studio/violet/commit/084f33a3ddd0fd8054b85bea65d19cdc523bad3f))
* **ui:** ScrollArea 悬停不再让整片内容重算样式 ([8555985](https://github.com/VOD-Studio/violet/commit/85559853e36aa1853b32302fb5ca1839365dde95))


### 重构

* **header:** 会话逻辑抽成共用的 hook ([6935cde](https://github.com/VOD-Studio/violet/commit/6935cde3a829abc583bcffd464534e74e88d6314))
* **theme:** 湖面底图移到全站样式目录 ([bbf9560](https://github.com/VOD-Studio/violet/commit/bbf9560e1296ccfd342bcb41a1eb9b3a37c285c7))
* **theme:** 湖面配色抽成聊天和前台共用的一份 ([26e88a4](https://github.com/VOD-Studio/violet/commit/26e88a4e98c573a3c5c701c0b4a47396560d907d))
* **water:** 水形、湖面网格和显卡工具上提到 shared ([eaade0e](https://github.com/VOD-Studio/violet/commit/eaade0e9f0bd8021e740fab73e1fa450409783b1))
* **web:** 查询拆出可预取的选项 ([8c3f44e](https://github.com/VOD-Studio/violet/commit/8c3f44ea8b8592c669e69200366082d846f7ef18))

## [3.0.0-beta.3](https://github.com/VOD-Studio/violet/compare/v3.0.0-beta.2...v3.0.0-beta.3) (2026-12-30)


### 新增

* **聊天:** 消息从输入栏飞出并弹开让位，删除时碎成水珠，切换会话和等待回复也有对应的水面动画 ([#1166](https://github.com/VOD-Studio/violet/pull/1166))
* **聊天:** 重做会话标题栏、会话内搜索和消息菜单 ([#1166](https://github.com/VOD-Studio/violet/pull/1166))
* **聊天:** 重做发起聊天、频道目录、聊天外观、会话资料和聊天后台 ([#1166](https://github.com/VOD-Studio/violet/pull/1166))
* **聊天:** 可以撤回自己发出的消息，引用里会区分撤回和管理员删除 ([#1166](https://github.com/VOD-Studio/violet/pull/1166))
* **聊天:** 可以把消息转发到其他会话，看图时也能直接转发 ([#1166](https://github.com/VOD-Studio/violet/pull/1166))
* **聊天:** 新增自己的收藏，消息可以一键放进去 ([#1166](https://github.com/VOD-Studio/violet/pull/1166))
* **聊天:** 可以置顶消息和会话，置顶的会话排在列表最前面 ([#1166](https://github.com/VOD-Studio/violet/pull/1166))
* **聊天:** 搜索和图片、文件合集覆盖全部历史消息 ([#1166](https://github.com/VOD-Studio/violet/pull/1166))
* **聊天:** 房间和频道里可以随时发起投票 ([#1166](https://github.com/VOD-Studio/violet/pull/1166))
* **聊天:** 房主和房管可以打开全员禁言、慢速模式和进房审批 ([#1166](https://github.com/VOD-Studio/violet/pull/1166))
* **聊天:** 移出成员时可以一并删除其消息，或不让对方再加入；被移出的人仍能翻看之前的消息 ([#1166](https://github.com/VOD-Studio/violet/pull/1166))
* **聊天:** 可以举报消息，房主和房管能处理举报、查看操作记录，房主可以把房间转让给别人 ([#1166](https://github.com/VOD-Studio/violet/pull/1166))
* **聊天:** 可以按灵伴设置思考过程怎样展示 ([#1166](https://github.com/VOD-Studio/violet/pull/1166))
* **聊天:** 灵伴的回答可以停下、当场同意和点选答案，并能展示计划、命令、文件改动、推荐和用量；需等 MofuBot 更新后才会出现 ([#1166](https://github.com/VOD-Studio/violet/pull/1166))
* **表情:** 评论、推文和聊天共用的表情面板换成新设计，表情回应改成与气泡相连的水滴 ([#1166](https://github.com/VOD-Studio/violet/pull/1166))

## [3.0.0-beta.2](https://github.com/VOD-Studio/violet/compare/v3.0.0-beta.1...v3.0.0-beta.2) (2026-12-30)


### 修复

* **部署:** 恢复 MofuBot 反代请求缓冲并将请求体内存缓冲调整为 1 MiB，避免 HTTP/2 下大体积插件包上传卡顿 ([#1162](https://github.com/VOD-Studio/violet/pull/1162))

## [3.0.0-beta.1](https://github.com/VOD-Studio/violet/compare/v2.34.57...v3.0.0-beta.1) (2026-12-30)


### 新增

* **聊天:** 按湖面设计重做聊天主界面，深色和浅色各有一套配色 ([#1145](https://github.com/VOD-Studio/violet/pull/1145))
* **聊天:** 对话背景默认是缓缓流动的湖面，也可以换成落墨、水底的光、水珠或素面，切换会话时水线从选中的那一行荡开 ([#1145](https://github.com/VOD-Studio/violet/pull/1145))
* **聊天:** 会话列表可以只看未读，并显示没发出的草稿和录音 ([#1145](https://github.com/VOD-Studio/violet/pull/1145))
* **聊天:** 重做消息气泡，连续消息相连，时间和发送状态移到气泡外 ([#1148](https://github.com/VOD-Studio/violet/pull/1148))
* **聊天:** 读者头像停在读到的最后一条消息旁，点开可看名单 ([#1148](https://github.com/VOD-Studio/violet/pull/1148))
* **聊天:** 回复、回应和更多按钮固定在气泡旁，右键和长按打开同一个菜单，消息不再移位 ([#1149](https://github.com/VOD-Studio/violet/pull/1149))
* **聊天:** 触屏左滑回复，键盘可以逐条选择消息、回复和回应 ([#1149](https://github.com/VOD-Studio/violet/pull/1149))
* **聊天:** 重做输入栏和录音条，录音可以暂停、试听和接着录 ([#1150](https://github.com/VOD-Studio/violet/pull/1150))
* **聊天:** 切换会话时录音留在原会话，回来可以继续录或发送 ([#1150](https://github.com/VOD-Studio/violet/pull/1150))
* **聊天:** 被限时禁言时在输入栏位置写明原因，最后一天内逐秒倒数 ([#1150](https://github.com/VOD-Studio/violet/pull/1150))
* **聊天:** 一条消息里有三个或更多链接时叠成一摞，可以左右翻看或铺开成列表 ([#1151](https://github.com/VOD-Studio/violet/pull/1151))
* **聊天:** 灵伴的过程和正文放进同一个气泡，写完后过程收成一行，点开可看每一步 ([#1153](https://github.com/VOD-Studio/violet/pull/1153))
* **看图:** 旋转后按新方向适配屏幕，上下拖动可关闭，新增还原、旋转和镜像快捷键 ([#1152](https://github.com/VOD-Studio/violet/pull/1152))


### 修复

* **聊天:** 退出登录后不再留下上一个账号的会话和消息缓存 ([#1145](https://github.com/VOD-Studio/violet/pull/1145))
* **聊天:** 网络较慢或消息很多时，不再漏掉编辑、删除和已读更新 ([#1147](https://github.com/VOD-Studio/violet/pull/1147))
* **聊天:** 回应更新时对话不再重复滚到底部 ([#1148](https://github.com/VOD-Studio/violet/pull/1148))

## [2.34.57](https://github.com/VOD-Studio/violet/compare/v2.34.56...v2.34.57) (2026-12-30)


### 修复

* **deploy:** 标明 Kizuna 0.4.1 镜像版本以发布新版边车 ([47c7d8d](https://github.com/VOD-Studio/violet/commit/47c7d8d518bd785c56ccb72a4e8ab69ca0a5d5b7))
* **deploy:** 标明 Kizuna 0.4.1 镜像版本以发布新版边车 ([12e81bf](https://github.com/VOD-Studio/violet/commit/12e81bfa03f4b1e549facc8f1914b7543ece7f07))

## [2.34.56](https://github.com/VOD-Studio/violet/compare/v2.34.55...v2.34.56) (2026-12-29)


### 新增

* **chat:** 优化发消息链路、修复已移出联邦成员提及并支持机器人表情回应 ([e5547cb](https://github.com/VOD-Studio/violet/commit/e5547cb0c460923201d9a0cfbbf8313d161fc347))
* **chat:** 支持私聊命令卡片、自动守护、表情回应并全面优化聊天与全站性能 ([4030cde](https://github.com/VOD-Studio/violet/commit/4030cde3bbf274018770b2363b81e6a9e63d112b))
* **chat:** 私聊内联渲染可点选操作卡片并同步联邦卡片组件 0.1.6 ([34f2e8e](https://github.com/VOD-Studio/violet/commit/34f2e8e538678343a06a29740744aa49ddb3137f))
* **mofubot:** 支持私聊跨群指令、交互式操作卡与自动守护任务 ([018c6de](https://github.com/VOD-Studio/violet/commit/018c6de322d6d9d9f38cabc514948d0c68fd9d76))


### 修复

* **chat:** 优化聊天预览与回应性能、修正链接与代码块排版并统一灵伴标签 ([64949b3](https://github.com/VOD-Studio/violet/commit/64949b3a12b46209f45c8c0849dbb3fc95400f60))
* **chat:** 补齐历史未读页回执刷新、回应写前取消在途查询与回声尾随同步 ([bd87b72](https://github.com/VOD-Studio/violet/commit/bd87b725553ffa55061fbd549fba9bd6a1ae1d49))
* **chat:** 补齐私聊指令权限复核、过滤邀请频道并解耦消息推送与水合失败 ([802092a](https://github.com/VOD-Studio/violet/commit/802092a99770d993020e8fbeb0cbe9ae5ca2a53f))
* **deploy:** 为 MofuBot 容器补齐 MOFUBOT_PUBLIC_URL 以启用 Telegram 群应用 ([94a99aa](https://github.com/VOD-Studio/violet/commit/94a99aad8ffc62f8005a5b3997a8e1590f756f59))
* **deploy:** 为 MofuBot 容器补齐 MOFUBOT_PUBLIC_URL 以启用 Telegram 群应用 ([900c347](https://github.com/VOD-Studio/violet/commit/900c34754787e2c61b59efc5cd6272ea9e4e179b))


### 性能优化

* **web:** 收敛全站高频轮询与全量缓存失效并优化 MofuBot 上传代理 ([321ad85](https://github.com/VOD-Studio/violet/commit/321ad85227c7f7eb0198e1dd9b999898ab275360))

## [2.34.55](https://github.com/VOD-Studio/violet/compare/v2.34.54...v2.34.55) (2026-12-29)

### 修复

* **聊天:** 切回会话或刷新页面时，历史消息和「想了几秒」「唱歌」等回复小结不再重复播放入场动画。新消息仍有动画。([#1133](https://github.com/VOD-Studio/violet/pull/1133))

## [2.34.54](https://github.com/VOD-Studio/violet/compare/v2.34.53...v2.34.54) (2026-12-29)


### 新增

* **chat:** 在站内聊天中以原生卡片展示并打开 MofuBot 插件应用 ([ae81df5](https://github.com/VOD-Studio/violet/commit/ae81df5b144ca6ea76947e52865c2d1629f944b9))
* **mofubot:** 支持群聊插件应用成员核对与站内卡片展示 ([a612327](https://github.com/VOD-Studio/violet/commit/a612327c8283d24638935254aa49f04726c8871f))
* **mofubot:** 支持聊天室成员核对回调以开放群聊插件应用 ([f2dd459](https://github.com/VOD-Studio/violet/commit/f2dd4599cd6c73ffacc84ded91134c6cfd083869))


### 修复

* **chat:** 收紧应用链接识别并将 MofuBot 类型下沉至 entities 层 ([621139b](https://github.com/VOD-Studio/violet/commit/621139bd6ebc195dd33f5e862f1b7ba0bbf9bcf0))
* **mofubot:** 加固聊天室核对的禁言归档校验与上下文隔离 ([5485773](https://github.com/VOD-Studio/violet/commit/5485773b993d709529ff9bd23ebf4f63b0e68c23))

## [2.34.53](https://github.com/VOD-Studio/violet/compare/v2.34.52...v2.34.53) (2026-12-29)


### 新增

* **chat:** 支持成员禁言、房间管理员与跨站身份徽标 ([b0648b3](https://github.com/VOD-Studio/violet/commit/b0648b3a5b4dacc5cdf3d4d2337ecf21fffcc825))
* **chat:** 补齐成员禁言治理与跨站身份徽标界面 ([29d51ab](https://github.com/VOD-Studio/violet/commit/29d51ab60e54a50a3612849f335dac10272612dd))
* **chat:** 补齐聊天成员禁言治理与跨站徽标并修复交互卡顿 ([783626a](https://github.com/VOD-Studio/violet/commit/783626a5f1407fa52b574071a19314a7d8513939))


### 修复

* **chat:** 修复房间切换卡顿、侧栏选中态漂移与未读跳转跳动 ([83a75af](https://github.com/VOD-Studio/violet/commit/83a75af23a4d18edd2f347c878097c9073ae89c3))
* **chat:** 消除未读分隔线与动态占位消失引起的抖动 ([f413204](https://github.com/VOD-Studio/violet/commit/f4132046020cd422a8d35cb1a73796910508f5ef))
* **chat:** 禁言接口缺省 silenced 字段时拒绝请求 ([7a52e88](https://github.com/VOD-Studio/violet/commit/7a52e881d3d195d21f17fe9a265bdd752a9911de))

## [2.34.52](https://github.com/VOD-Studio/violet/compare/v2.34.51...v2.34.52) (2026-12-28)


### 新增

* **chat:** 声明跨站机器人能力并支持个人群通知设置 ([fa1aee0](https://github.com/VOD-Studio/violet/commit/fa1aee0c2d5d99fa16e8b6e2254d285ebbec7ec8))
* **chat:** 按群所属站点的策略申请机器人操作权限 ([34cf2a0](https://github.com/VOD-Studio/violet/commit/34cf2a0bdb5d74474eedfa03467f346458f4281d))
* **mofubot:** 按群所属站点的实时目录发起操作 ([f2d0e58](https://github.com/VOD-Studio/violet/commit/f2d0e585f9e85a73d488ba6a14cb07842318081e))


### 修复

* **chat:** 按原请求重放本群通知的成功回执 ([59f9628](https://github.com/VOD-Studio/violet/commit/59f9628d67fbe8b81b95b0959c3cebfc05cf6d7d))
* **chat:** 确认本群通知设置后刷新本人在线会话 ([0aa003b](https://github.com/VOD-Studio/violet/commit/0aa003b3c5549f13f849397bc525f8b82281f12c))
* **mofubot:** 仅在发话人缺少直接资格时请求跨站审批 ([f78cdb7](https://github.com/VOD-Studio/violet/commit/f78cdb72afade882f095bb15ce9060ada2f6239b))

## [2.34.51](https://github.com/VOD-Studio/violet/compare/v2.34.50...v2.34.51) (2026-12-28)


### 新增

* **upload:** 允许聊天收发网页与源码类附件 ([de1c87c](https://github.com/VOD-Studio/violet/commit/de1c87c0bec0a008b8091cdcb481f86131cd1f41))


### 修复

* **chat:** 修复思考折叠空白、代码块扫光与流式刷新竞态 ([70a3ed8](https://github.com/VOD-Studio/violet/commit/70a3ed8b6ebc24cbc2df003c6fd4cfe44d4afbd6))
* **chat:** 修复思考折叠空白、流式代码扫光、长回复上限与源码附件支持 ([d988d37](https://github.com/VOD-Studio/violet/commit/d988d375439a4ad30a3d6759c5c754f6da425075))
* **chat:** 修复流式推送时序、长回复上限与引用提及解析 ([22c3b9f](https://github.com/VOD-Studio/violet/commit/22c3b9f2ed8c947b8c730b5ad1b9c70753925ed8))
* **chat:** 按事件 ID 精确去重 SSE 补发并按分片独立重试机器人长回复 ([1648958](https://github.com/VOD-Studio/violet/commit/16489588683deebfd1621627cb74644df6d14134))
* **chat:** 按接收者解析机器人回复中的自定义表情 ([b467518](https://github.com/VOD-Studio/violet/commit/b46751854331b8615dda3ee3b02b6bd1b714b828))
* **chat:** 跨站草稿墓碑到期后从 store 中彻底清除 ([32e36c0](https://github.com/VOD-Studio/violet/commit/32e36c0ebe86b332b5f1da3eb8624f718cf077c5))
* **mofubot:** 加固机器人长回复分片拆分边界 ([ee27717](https://github.com/VOD-Studio/violet/commit/ee277173782526790a7dab57992ca6ef697a02b3))
* **ui:** 稳定流式代码块的展开状态与语法高亮 ([613ae25](https://github.com/VOD-Studio/violet/commit/613ae25c094500ed80eac0175d487303bbcf9482))

## [2.34.50](https://github.com/VOD-Studio/violet/compare/v2.34.49...v2.34.50) (2026-12-28)


### 新增

* **deploy:** 接入 MofuBot 本机更新器并移交主容器升级权 ([bc8d6ca](https://github.com/VOD-Studio/violet/commit/bc8d6cafddc3eaf01bf49320f2cac69015c9ff95))
* **deploy:** 接入 MofuBot 本机更新器并移交主容器升级权 ([7a799a6](https://github.com/VOD-Studio/violet/commit/7a799a660917f88f1de5a2706abd90b1f0de732c))

## [2.34.49](https://github.com/VOD-Studio/violet/compare/v2.34.48...v2.34.49) (2026-12-27)


### 新增

* **chat:** 兼容联邦 kind=file 类型文件消息 ([c30d3fa](https://github.com/VOD-Studio/violet/commit/c30d3fad93d9037ac99b288faeaaec60f71726e5))
* **media:** 支持机器人保存聊天文件附件 ([7c211aa](https://github.com/VOD-Studio/violet/commit/7c211aa00b26ceaa46e5499f24e2e37e26864b01))
* **mofubot:** 支持站内聊天室双向收发文件 ([1e60df2](https://github.com/VOD-Studio/violet/commit/1e60df23dccf801a0216b14aa52caf64351ee313))
* **mofubot:** 支持站内聊天室双向收发文件 ([e01a42e](https://github.com/VOD-Studio/violet/commit/e01a42e95908125a503defb2ee0a4dd753a50f83))


### 修复

* **chat:** 修复跨站机器人卡片渲染与聊天室退群代办 ([1bd814f](https://github.com/VOD-Studio/violet/commit/1bd814f51839601f1ebeb588c7b56a01d7df3ed8))
* **chat:** 机器人发出的跨站卡片渲染为卡片组件 ([2f8f8fb](https://github.com/VOD-Studio/violet/commit/2f8f8fbdc58357781acd0dcd1ca056a7baec79f4))
* **mofubot:** 校验出站文件协议上限并显式重置回退状态 ([59ef94f](https://github.com/VOD-Studio/violet/commit/59ef94f3ca3e2a17aa4279045c94bd4a2a22a416))
* **mofubot:** 跨站群为本站成员提供退群并拒绝直接调用原始会话管理接口 ([7ac9779](https://github.com/VOD-Studio/violet/commit/7ac9779e0df5380de60cd877229c4f124606800e))
* **mofubot:** 跨站群为本站成员预留退群功能槽位 ([da01241](https://github.com/VOD-Studio/violet/commit/da012418e53f2d5c9ab0f937e2a25c6927368241))

## [2.34.48](https://github.com/VOD-Studio/violet/compare/v2.34.47...v2.34.48) (2026-12-27)


### 新增

* **chat:** 机器人的权限申请和执行确认换成新卡片 ([246095a](https://github.com/VOD-Studio/violet/commit/246095a1cc8098c12648dc448f938628445833c4))
* **chat:** 跨站权限申请说明原因，授权后接着办完 ([72f0047](https://github.com/VOD-Studio/violet/commit/72f0047c7554e5174666d6641e0356d18e99d7c7))
* **mofubot:** 权限申请说明原因与续办时间 ([fe948ec](https://github.com/VOD-Studio/violet/commit/fe948ec4a11d7343fc32bde7b4acbedfe1f8bae9))


### 修复

* **federation:** 申请卡片显示其他站点发起人的名字 ([2733cbf](https://github.com/VOD-Studio/violet/commit/2733cbfe523ce30f9e537647e762947e7bc59cc9))
* **mofubot:** 权限申请显示其他站点发起人的名字 ([b39a490](https://github.com/VOD-Studio/violet/commit/b39a490c43c7373995dbcfb723adcad287e3911e))

## [2.34.47](https://github.com/VOD-Studio/violet/compare/v2.34.46...v2.34.47) (2026-12-27)


### 新增

* **bot-link:** 增加聊天平台账号的绑定页 ([e5c9aae](https://github.com/VOD-Studio/violet/commit/e5c9aae728ee6ed1c43a3b0d6f8ef8ca51c81d0a))
* **mofubot:** 增加聊天平台绑定的查询与账号列表 ([692284b](https://github.com/VOD-Studio/violet/commit/692284bafe70866170a80054e1a0dd63269ca162))
* **mofubot:** 提供绑定其他聊天平台账号的接口 ([472efbe](https://github.com/VOD-Studio/violet/commit/472efbef2c75b6f09675c8453ae58fda40447898))
* **mofubot:** 绑定 Telegram、QQ 等平台的账号 ([775c308](https://github.com/VOD-Studio/violet/commit/775c3089fda998e419648cd69c95625bc8e11385))
* **mofubot:** 跨站群按需申请权限并在获批后续办原操作 ([b19f009](https://github.com/VOD-Studio/violet/commit/b19f009e1cc3ad5309800ec7097c6695b16a1d84))
* **mofubot:** 跨站群按需申请权限并在获批后续办原操作 ([ec35b23](https://github.com/VOD-Studio/violet/commit/ec35b23cbe8b08c292d38c23ef982f99d3ee371e))


### 修复

* **mofubot:** 续办前复核指挥权限并在停服时处理完已接收的调用 ([269a9d2](https://github.com/VOD-Studio/violet/commit/269a9d2ef359339af0c9a624ad739b50fbb91d38))
* **profile:** 已绑定的平台也能从设置页再绑一个账号 ([452015e](https://github.com/VOD-Studio/violet/commit/452015e00e667569e2924c5c92760b69058d3c24))

## [2.34.46](https://github.com/VOD-Studio/violet/compare/v2.34.45...v2.34.46) (2026-12-27)


### 新增

* **mofubot:** 在 MofuBot 后台管理其他站点的权限 ([c962a88](https://github.com/VOD-Studio/violet/commit/c962a88fc6a232cdd435867a93b04d8370379b48))
* **mofubot:** 在 MofuBot 后台管理其他站点的权限 ([1b7e8d3](https://github.com/VOD-Studio/violet/commit/1b7e8d3b9460b5694f27cb83c9ccf014ac8ca666))


### 修复

* **mofubot:** 连接中断时仍回传权限办理结果 ([50d4338](https://github.com/VOD-Studio/violet/commit/50d43382e7635301ec302eafd3ff20d2c87801f7))

## [2.34.45](https://github.com/VOD-Studio/violet/compare/v2.34.44...v2.34.45) (2026-12-27)


### 新增

* **mofubot:** 本站群聊可以代办成员与消息管理，思考内容按 Markdown 显示 ([de2d442](https://github.com/VOD-Studio/violet/commit/de2d442e49ffd3f2611d9a2801e2d84f6db0e5b4))
* **mofubot:** 本站群聊可以让智能助手代办成员与消息管理 ([846e88e](https://github.com/VOD-Studio/violet/commit/846e88e141cb0f794d081556a991779c99d83fc4))


### 修复

* **chat:** 智能助手的思考内容按 Markdown 显示 ([df684c0](https://github.com/VOD-Studio/violet/commit/df684c0c22e436ee3a3215b20d638ed290118d4d))
* **mofubot:** 撤回消息按聊天管理权限判断 ([4037cc4](https://github.com/VOD-Studio/violet/commit/4037cc45b5b7f4e10b4b7f75fb8e04f30f253ed0))

## [2.34.44](https://github.com/VOD-Studio/violet/compare/v2.34.43...v2.34.44) (2026-12-27)


### 新增

* **mofubot:** 向其他站点申请权限并使用获准的功能 ([33f1020](https://github.com/VOD-Studio/violet/commit/33f10206834f51fc8a945b25f7da69f3b2bb0ca7))
* **mofubot:** 向其他站点申请权限并使用获准的功能 ([e7f99ef](https://github.com/VOD-Studio/violet/commit/e7f99ef3b9e3731a3f5f62e5b8aa2a9fa5ea0439))


### 修复

* **chat:** 跨站消息带上提及的成员地址 ([5550429](https://github.com/VOD-Studio/violet/commit/555042921bce4ff5c7ca6203fca90d53cdfcfaa0))
* **mofubot:** 拒绝无效的禁言时长并重送卡片结果 ([353efcd](https://github.com/VOD-Studio/violet/commit/353efcd6eb85095ecc67d18f9deda3d4a19142b3))

## [2.34.43](https://github.com/VOD-Studio/violet/compare/v2.34.42...v2.34.43) (2026-12-27)


### 新增

* **chat:** 在聊天室显示外站机器人的卡片 ([271c7af](https://github.com/VOD-Studio/violet/commit/271c7af3d7cfba59d0ce614d07151688dbba53dd))
* **chat:** 在聊天室答复外站机器人的权限申请 ([e15b0d3](https://github.com/VOD-Studio/violet/commit/e15b0d3f4e16078c729cedd786179958a1b40db2))
* **chat:** 支持在聊天室答复外站机器人的卡片 ([a64cfe8](https://github.com/VOD-Studio/violet/commit/a64cfe8f4272cc6a6d267ee79aefc5bc2953ea7f))
* **deploy:** 升级 Kizuna 边车到 0.2.0 ([54f044e](https://github.com/VOD-Studio/violet/commit/54f044e50c753bea60bc3aaf72bdefc39a6dbe8c))


### 修复

* **mofubot:** 登记撤回与收回跨站卡片的开放方式 ([5ed2d79](https://github.com/VOD-Studio/violet/commit/5ed2d790df554cd9ad37aa5d543bc05fbd929b4b))


### 重构

* **deploy:** 官网部署移到 MofuBot 仓库 ([b224895](https://github.com/VOD-Studio/violet/commit/b224895168e11ce8e950379f2063c4e9fac7189d))
* **deploy:** 官网部署移到 MofuBot 仓库 ([83b7ed8](https://github.com/VOD-Studio/violet/commit/83b7ed8691a9f9a58a072a7f8f1526bf5c516338))

## [2.34.42](https://github.com/VOD-Studio/violet/compare/v2.34.41...v2.34.42) (2026-12-26)


### 修复

* **通知:** 页面角落的通知最多显示 6 秒，不再一直停着 ([#1096](https://github.com/VOD-Studio/violet/pull/1096))
* **智能助手:** 打开 MofuBot 后台时立刻显示加载画面，不再先停在空白标签页 ([#1096](https://github.com/VOD-Studio/violet/pull/1096))


### 重构

* **智能助手:** MofuBot 改由[独立仓库](https://github.com/VOD-Studio/MofuBot)发版，部署站点时自动换上最新版本，已有的设置和对话都保留 ([#1096](https://github.com/VOD-Studio/violet/pull/1096))

## [2.34.41](https://github.com/VOD-Studio/violet/compare/v2.34.40...v2.34.41) (2026-12-25)


### 新增

* **mofubot:** 思考档位按模型列出，说明看不看得到思考 ([2c0f88c](https://github.com/VOD-Studio/violet/commit/2c0f88ce28a1e5a83bc07cf2e34c830d118c1b6a))


### 修复

* **chat:** 只想过一次时不再重复显示一行 ([7b8ac45](https://github.com/VOD-Studio/violet/commit/7b8ac4586dbedb3b12256b029ff96e8f7ba420d5))

## [2.34.40](https://github.com/VOD-Studio/violet/compare/v2.34.39...v2.34.40) (2026-12-25)


### 新增

* **chat:** 流式回复的新字逐个淡入 ([aa97b2d](https://github.com/VOD-Studio/violet/commit/aa97b2d68f6cc3f01673806267f6ee26cd52365b))


### 修复

* **chat:** 不足一秒的思考也写进过程小结 ([6092786](https://github.com/VOD-Studio/violet/commit/609278654c3fcf2254d573242945f5b468b8373e))
* **chat:** 修复跨站图片、语音波形与回复过程的显示 ([1820272](https://github.com/VOD-Studio/violet/commit/1820272739020abba7db069a698d27fa2678ffe3))
* **chat:** 提前取回其他站点发来的图片 ([99e1e97](https://github.com/VOD-Studio/violet/commit/99e1e972b32ceac5b9a7736fa781040b23aef861))
* **chat:** 没有内容的短暂思考也写进小结 ([4513f79](https://github.com/VOD-Studio/violet/commit/4513f79daf53fb0adb596a91c4c0110a46a84a85))
* **chat:** 点文字里的失败图片时重新加载 ([0d94aa3](https://github.com/VOD-Studio/violet/commit/0d94aa3450144df4b00138cd32ad5d6a673dda4f))
* **chat:** 点的歌直接写歌名而不放文字按钮 ([f62e836](https://github.com/VOD-Studio/violet/commit/f62e836dcd60c4bac0a68dfa300a968e755a2e09))
* **chat:** 聊天图片加载失败后自动恢复 ([e28d02b](https://github.com/VOD-Studio/violet/commit/e28d02b9479acd6ce8840186baac93d24259b17c))
* **chat:** 语音没有波形时不再画成死线 ([34dcb01](https://github.com/VOD-Studio/violet/commit/34dcb01f0fa21bd4bfb6147e4dba005276ad9f76))
* **chat:** 过程那一行不再留下上一件事 ([0997ffa](https://github.com/VOD-Studio/violet/commit/0997ffa2f82d4f655649e84c7dbe7477bb9b6416))
* **photo-stack:** 点失败的照片时重新加载 ([a570c9f](https://github.com/VOD-Studio/violet/commit/a570c9f203d0cd015e8ff0a2e6b493c9978c4328))
* **shared:** 图片加载失败后自动重试 ([6051118](https://github.com/VOD-Studio/violet/commit/6051118d0366028da44a7f25ecd643dfb3db6983))

## [2.34.39](https://github.com/VOD-Studio/violet/compare/v2.34.38...v2.34.39) (2026-12-25)


### 新增

* **聊天:** 机器人的回复逐字写出，短回复也能看到书写过程；系统开启减少动态效果时直接显示全文 ([#1081](https://github.com/VOD-Studio/violet/pull/1081))
* **聊天:** 机器人正在生成的回复会同步到其他站点，对方站点需要把 Kizuna 升级到 0.1.4 ([#1081](https://github.com/VOD-Studio/violet/pull/1081))
* **聊天:** 其他站点机器人的回复也边生成边显示，写完后原位换成正式消息 ([#1081](https://github.com/VOD-Studio/violet/pull/1081))
* **聊天:** 能认出其他站点的机器人，也会告诉对方哪些账号是机器人，对方可以查看它的命令 ([#1081](https://github.com/VOD-Studio/violet/pull/1081))


### 修复

* **聊天:** 其他站点的机器人不再显示无效的发言开关，改为显示它的跨站地址 ([#1081](https://github.com/VOD-Studio/violet/pull/1081))

## [2.34.38](https://github.com/VOD-Studio/violet/compare/v2.34.37...v2.34.38) (2026-12-25)


### 新增

* **聊天:** 输入 `/` 时提示会话里机器人的命令、作用和来自哪个插件，中文名也能用；要提及机器人才执行的命令，选中后自动补上提及 ([#1077](https://github.com/VOD-Studio/violet/pull/1077))
* **聊天:** 也能提示其他站点机器人的命令，对方站点需要把 Kizuna 升级到 0.1.4 ([#1077](https://github.com/VOD-Studio/violet/pull/1077))
* **智能助手:** 后台能看到插件从哪里装的，出错停下来之后可以直接重新启动 ([#1077](https://github.com/VOD-Studio/violet/pull/1077))
* **智能助手:** 百宝箱的骰子能写加值，例如 `/dice 2d20+3`；抽签改为每人每天一支 ([#1077](https://github.com/VOD-Studio/violet/pull/1077))


### 修复

* **智能助手:** 管理员在聊天室里也能用只给管理员的插件 ([#1077](https://github.com/VOD-Studio/violet/pull/1077))
* **智能助手:** 插件在聊天室里也能参与回答；图片发不出来时会说明原因 ([#1077](https://github.com/VOD-Studio/violet/pull/1077))
* **智能助手:** 插件崩溃时不再把程序内部信息发到聊天里 ([#1077](https://github.com/VOD-Studio/violet/pull/1077))
* **智能助手:** 从别处装同名插件时先停用并清空配置，不把原来的密钥交给它 ([#1077](https://github.com/VOD-Studio/violet/pull/1077))
* **智能助手:** 梗百科能认出更多问法，不再查错词 ([#1077](https://github.com/VOD-Studio/violet/pull/1077))
* **智能助手:** 几个聊天室同时点歌时，不再重复录同一首或超过每天的次数 ([#1077](https://github.com/VOD-Studio/violet/pull/1077))

## [2.34.37](https://github.com/VOD-Studio/violet/compare/v2.34.36...v2.34.37) (2026-12-25)


### 新增

* **智能助手:** 后台新增“音色”，用一段录音复刻，或用文字描述，听过候选再保存；有几个账号时每个账号都能用同一个声音 ([#1075](https://github.com/VOD-Studio/violet/pull/1075))
* **智能助手:** 会主动发语音，打招呼、道晚安、安慰人时优先用语音，多少可以在人设里调 ([#1075](https://github.com/VOD-Studio/violet/pull/1075))
* **智能助手:** 没有选音色的人设自动用最像的音色，音色列表标出女声和男声 ([#1075](https://github.com/VOD-Studio/violet/pull/1075))
* **智能助手:** 后台显示版本号，`/changelog` 只说智能助手自己的更新 ([#1075](https://github.com/VOD-Studio/violet/pull/1075))
* **智能助手:** 现编的歌改由音乐模型写整首，伴奏跟着歌走 ([#1075](https://github.com/VOD-Studio/violet/pull/1075))
* **智能助手:** 可以另外部署翻唱服务，把现成的歌换成人设的声音唱，默认不启用 ([#1075](https://github.com/VOD-Studio/violet/pull/1075))
* **聊天:** 自动账号的回答过程收成一行，做完显示彩色图标，点开看全部步骤 ([#1075](https://github.com/VOD-Studio/violet/pull/1075))


### 修复

* **聊天:** 自动账号刚开始想时不再显示空的“想了一下”，什么也没说的回复不再占一条 ([#1075](https://github.com/VOD-Studio/violet/pull/1075))
* **聊天:** 多图消息与气泡边缘对齐，照片堆叠翻页和展开时不再重新加载图片 ([#1075](https://github.com/VOD-Studio/violet/pull/1075))
* **网站:** 打开弹窗和批注卡时不再自动聚焦输入框，键盘不会突然弹出来 ([#1075](https://github.com/VOD-Studio/violet/pull/1075))
* **智能助手:** 下拉菜单滑到顶部或底部时不再跳动 ([#1075](https://github.com/VOD-Studio/violet/pull/1075))


### 性能优化

* **聊天:** 跨站图片没有变化时不再重新下载 ([#1075](https://github.com/VOD-Studio/violet/pull/1075))

## [2.34.36](https://github.com/VOD-Studio/violet/compare/v2.34.35...v2.34.36) (2026-12-24)


### 新增

* **mofubot:** 新增歌单，点歌时直接发做好的翻唱 ([2b2469b](https://github.com/VOD-Studio/violet/commit/2b2469bb09685dcc813a986c3443f51ca3b1b8d5))


### 修复

* **mofubot:** 压缩机器人发来的歌曲时保留立体声 ([42eb518](https://github.com/VOD-Studio/violet/commit/42eb518628b5fd5c184b9cc294256e6f5483d845))


### 性能优化

* **media:** 复用机器人已发过的语音文件 ([15efbad](https://github.com/VOD-Studio/violet/commit/15efbad8039a8bb20d8fc1c5117fabb4d47f659a))

## [2.34.35](https://github.com/VOD-Studio/violet/compare/v2.34.34...v2.34.35) (2026-12-24)


### 新增

* **chat:** 保存自动账号分头去做的事 ([b9db85e](https://github.com/VOD-Studio/violet/commit/b9db85e814de7a69eb7b0b34d9c8aea034d02c74))
* **chat:** 支持把文件拖进会话发送 ([30d4c77](https://github.com/VOD-Studio/violet/commit/30d4c776159495f6aea0415592608ee5a9992af2))
* **chat:** 视频消息改用站点播放器 ([4af9e41](https://github.com/VOD-Studio/violet/commit/4af9e41e733d3c2fd3144cd76e20c896b8173d66))
* **chat:** 重做自动账号的过程展示 ([598f4d7](https://github.com/VOD-Studio/violet/commit/598f4d7ba0ca3a0cf2efe3161110ee48594c6d91))
* **media:** 记录视频的宽高并给短视频生成封面 ([6876a0b](https://github.com/VOD-Studio/violet/commit/6876a0bbdef4138a4d70bd857a74f50c5af2840b))
* **web:** 重做视频播放器并加上放大窗口 ([31df24f](https://github.com/VOD-Studio/violet/commit/31df24f7198f0c17d6459521134af4bb95a628fc))
* 聊天视频、拖拽发送与机器人唱歌改进 ([8e09781](https://github.com/VOD-Studio/violet/commit/8e09781a621f584ab3be251fc95b9e32d7a16330))


### 修复

* **chat:** 以文件发送的图片不保留本机预览 ([e95d48b](https://github.com/VOD-Studio/violet/commit/e95d48bedbf86be440e60065de3df72de58220d4))
* **chat:** 保留屏幕上正在使用的本机预览 ([2eb8cfc](https://github.com/VOD-Studio/violet/commit/2eb8cfc0f8237b8542a7fa29a8a3a0369154758b))
* **chat:** 发完消息不再重新取整个会话 ([4fb2121](https://github.com/VOD-Studio/violet/commit/4fb2121db667fd38fd3e65b489554876b2a9a0ff))
* **chat:** 当过头像或封面的图片也能发到聊天 ([8a80bff](https://github.com/VOD-Studio/violet/commit/8a80bff69607a3c3d529fc6d7b03028ad5a79a05))
* **chat:** 移除待发送文件时取消上传 ([49c8a2e](https://github.com/VOD-Studio/violet/commit/49c8a2e1b23b4cd4efffefd4f702ec334985640b))
* **chat:** 语音没到时显示正在取而不是空波形 ([75789ce](https://github.com/VOD-Studio/violet/commit/75789ceb07e85674581fb7d5bfe95211c82261e1))
* **web:** 上传任务没有人使用时取消上传 ([3e3667c](https://github.com/VOD-Studio/violet/commit/3e3667ccbb30b74be4b7ca5e46a77adaf61de1d6))
* **web:** 图片堆叠快速连划和从箭头起手都能翻页 ([db5f377](https://github.com/VOD-Studio/violet/commit/db5f377d032836cc45cf6f555b5a5736ad4a1fbb))
* **web:** 放大和收起视频时保持播放状态 ([76e05f7](https://github.com/VOD-Studio/violet/commit/76e05f76a068616cbdd7037dc4c97e3aa23910c4))


### 性能优化

* **chat:** 收到外站语音时提前取回 ([aae98ad](https://github.com/VOD-Studio/violet/commit/aae98ad2a797541cf9077dbab8fcbb1727f560dd))


### 重构

* **chat:** 合并发送消息时重复的发送者与回复快照 ([6307511](https://github.com/VOD-Studio/violet/commit/6307511205de658178dc40d31405d81f541abd4e))

## [2.34.34](https://github.com/VOD-Studio/violet/compare/v2.34.33...v2.34.34) (2026-12-24)


### 新增

* **web/chat:** 聊天合并图片支持展开 ([55b2c3c](https://github.com/VOD-Studio/violet/commit/55b2c3c18ad5ada1861bdc84198df57b43a703ea))


### 修复

* **chat:** 修复跨站视频与合并图片交互 ([c191bd2](https://github.com/VOD-Studio/violet/commit/c191bd20b79e96174ee6f8f2204a3b68fa16d65f))
* **chat:** 恢复含多个视频的 QuickTime 来件 ([8fa7b4d](https://github.com/VOD-Studio/violet/commit/8fa7b4d9e69d12a8f97ec6019c03d76e62ed288c))
* **chat:** 恢复带配文的 QuickTime 来件并支持回滚 ([371a263](https://github.com/VOD-Studio/violet/commit/371a2633951b444b39f65f0c2d6f75880190b4df))
* **chat:** 跨站收发 QuickTime 视频 ([5943845](https://github.com/VOD-Studio/violet/commit/59438450e3ab9f9e48ec3ca20c2627467c881e6c))
* **web/ui:** 照片堆叠按手势意图翻页 ([b95e8d8](https://github.com/VOD-Studio/violet/commit/b95e8d8d593d98cece00d574943a9abea230ba7e))

## [2.34.33](https://github.com/VOD-Studio/violet/compare/v2.34.32...v2.34.33) (2026-12-24)


### 新增

* **chat:** 自动账号回复时逐步列出过程 ([e0f1c1e](https://github.com/VOD-Studio/violet/commit/e0f1c1efacf476cf2c49b830db79f822e500678f))
* 机器人逐步显示在做什么，用选好的音色唱歌 ([075fb34](https://github.com/VOD-Studio/violet/commit/075fb34a163ac4a61fca7f7ecea906bb9368c586))


### 修复

* **chat:** 一次写完的自动回复预览显示正文 ([9fe9d66](https://github.com/VOD-Studio/violet/commit/9fe9d66544e7e1ae0e7da192ca95c3d33b2e65fc))
* **chat:** 自动账号发的表情图片标成贴纸 ([d0a482a](https://github.com/VOD-Studio/violet/commit/d0a482adbb57aefe18ea99169c9d59b1f5758e2e))
* **mofubot:** 各聊天室的消息互不等待 ([eee2eaf](https://github.com/VOD-Studio/violet/commit/eee2eafb3fbdda75d0fa293016a9e5a39a7351d7))
* **web/chat:** 自动账号的图片和贴纸不再套气泡 ([3db70b0](https://github.com/VOD-Studio/violet/commit/3db70b0423c96f0e7249c911f9ec82f56fc180ba))

## [2.34.32](https://github.com/VOD-Studio/violet/compare/v2.34.31...v2.34.32) (2026-12-24)


### 修复

* **media:** 接受第一帧不透明的动态 WebP ([dfd0a54](https://github.com/VOD-Studio/violet/commit/dfd0a54d89da3bcd96545510fb88933162fb7e64))
* **mofubot:** 画好的图能发到聊天室 ([30f796a](https://github.com/VOD-Studio/violet/commit/30f796a65d05422bc33e36af402ba3fde3df6131))
* **mofubot:** 画好的大图能发到聊天室 ([8ae6abb](https://github.com/VOD-Studio/violet/commit/8ae6abb19403c1c1e8c98dd8537fa69f5daf2fad))

## [2.34.31](https://github.com/VOD-Studio/violet/compare/v2.34.30...v2.34.31) (2026-12-24)


### 新增

* **mofubot:** 展示回答过程与来源，内置梗库并发出完整链接 ([8e1d8b4](https://github.com/VOD-Studio/violet/commit/8e1d8b4c4c8d3b102d7c0a346b96904b416e6db7))

## [2.34.30](https://github.com/VOD-Studio/violet/compare/v2.34.29...v2.34.30) (2026-12-24)


### 新增

* **mofubot:** 自动账号的名字和头像跟着人设 ([67ed6eb](https://github.com/VOD-Studio/violet/commit/67ed6eb776c42617bc9412fbf25ae1ec362f5dc8))
* **mofubot:** 说到做到、看得到引用、心情会变、换人设马上生效 ([829baa7](https://github.com/VOD-Studio/violet/commit/829baa7f19aa0a22b54894ff0d59207e5a7d7c04))
* **mofubot:** 转交聊天消息时附上被回复的内容 ([de85684](https://github.com/VOD-Studio/violet/commit/de856842e515cfb9aad12035a17a56c3cb27e19e))


### 修复

* **chat:** 引用和推送预览用昵称显示提及 ([4408551](https://github.com/VOD-Studio/violet/commit/440855109fe75dd685c349cd5842038fc5578f05))
* **web:** 发出的图片不再闪空，重新发送按钮放到气泡旁 ([169bf84](https://github.com/VOD-Studio/violet/commit/169bf8470018ecee3187746363bbd15175e62e8a))
* **web:** 聊天预览用昵称显示提及 ([5e4c7a5](https://github.com/VOD-Studio/violet/commit/5e4c7a50fb8e61efef71785145adfe304e7a982f))

## [2.34.29](https://github.com/VOD-Studio/violet/compare/v2.34.28...v2.34.29) (2026-12-24)


### 修复

* **chat:** 机器人先查再答，修正长按菜单与链接卡片 ([f15c9f0](https://github.com/VOD-Studio/violet/commit/f15c9f00e8cfc1cc3e5f7638197a58e04229d346))
* **ui:** 链接卡片完整显示横向封面 ([ed7d8ae](https://github.com/VOD-Studio/violet/commit/ed7d8ae5dc9e068fca75779646d14df62ff0b953))
* **web/chat:** 触屏长按不再选中文字 ([18c5e26](https://github.com/VOD-Studio/violet/commit/18c5e265b18a4e94e90f14de9ec871f64f556380))
* **web/link-preview:** 适配新封面尺寸并收紧仓库卡片 ([307a837](https://github.com/VOD-Studio/violet/commit/307a8379ae296c78104a16efdb97c8008e045fae))

## [2.34.28](https://github.com/VOD-Studio/violet/compare/v2.34.27...v2.34.28) (2026-12-24)


### 新增

* **api/mofubot:** 向 MofuBot 登记更新日志 ([0b5df40](https://github.com/VOD-Studio/violet/commit/0b5df40742eee66aa2af34028cef2aa7b019c553))
* **mofubot:** 查询更新日志并在更新后通知群聊 ([14f9157](https://github.com/VOD-Studio/violet/commit/14f91574c1b44b281216935a2ab909c38878d1a8))

## [2.34.27](https://github.com/VOD-Studio/violet/compare/v2.34.26...v2.34.27) (2026-12-24)


### 新增

* **mofubot:** 完善代办、模型管理与聊天里的语音和图片 ([be8e7c4](https://github.com/VOD-Studio/violet/commit/be8e7c45508ae94871bf69aae59ff4729bd0ddfa))
* **web/chat:** 语音气泡改成圆形按钮加波形 ([af08284](https://github.com/VOD-Studio/violet/commit/af08284aa31ced73801e8eca51f38839e5e97483))
* **web/image-preview:** 手机上可以双指缩放图片 ([df4736b](https://github.com/VOD-Studio/violet/commit/df4736b90b3e9e84eb04184dee842cf370081f5f))
* **web/mofubot:** 重新设计代办确认卡片 ([ff25265](https://github.com/VOD-Studio/violet/commit/ff2526513a08c5aeeb57b866076532d71fb2850d))


### 修复

* **mofubot:** 确认后的执行结果回报给机器人 ([bde7f4a](https://github.com/VOD-Studio/violet/commit/bde7f4ada00cb540991e7835969bb00de795af6b))
* **web/audio-preview:** 换音频地址后按钮恢复成播放 ([c5254ab](https://github.com/VOD-Studio/violet/commit/c5254ab78ebfcb420422e907a6bd20a29707fdbb))

## [2.34.26](https://github.com/VOD-Studio/violet/compare/v2.34.25...v2.34.26) (2026-12-24)


### 修复

* **web/chat:** 连点继续录音不再同时录两份 ([d0900e0](https://github.com/VOD-Studio/violet/commit/d0900e002613dba200de72f9e9e21f0bd9b0cabf))
* **web:** 修复连点继续录音，补上页面巡检缺少的模拟接口 ([4691a08](https://github.com/VOD-Studio/violet/commit/4691a08690f2e28d5563b85fead003af003caacf))

## [2.34.25](https://github.com/VOD-Studio/violet/compare/v2.34.24...v2.34.25) (2026-12-24)


### 新增

* **chat:** 聊天支持发送文件，跨站也能收 ([4469365](https://github.com/VOD-Studio/violet/commit/446936597d431103a22c12d6af1996a4f0fee8d5))
* **web/chat:** 删除消息时内容碎成尘埃 ([774fb8b](https://github.com/VOD-Studio/violet/commit/774fb8bb564a65075d73715614db3ccfdcdce977))
* **web/chat:** 合并语音气泡与删除动画，适配文件消息 ([60cf91c](https://github.com/VOD-Studio/violet/commit/60cf91c23586ed5098cdf5d82af629998ece799c))
* **web/chat:** 语音消息改成气泡，录音放进输入栏 ([18b9629](https://github.com/VOD-Studio/violet/commit/18b9629947ebe9048c301afd2ab355994ed8a81d))
* **web/rich-text-input:** 单行输入可以临时换成其他内容 ([c94ead5](https://github.com/VOD-Studio/violet/commit/c94ead56091a4ce67bac2050fba48ecfd2e23a27))

## [2.34.24](https://github.com/VOD-Studio/violet/compare/v2.34.23...v2.34.24) (2026-12-23)


### 修复

* **settings:** 已下线的限流规则不再阻止服务启动 ([a38d2ee](https://github.com/VOD-Studio/violet/commit/a38d2ee03439728614923d9e46d4d69496a4081b))
* **settings:** 已下线的限流规则不再阻止服务启动 ([1a033af](https://github.com/VOD-Studio/violet/commit/1a033af313b714ca89cc2ed88a64abcbf7738de4))

## [2.34.23](https://github.com/VOD-Studio/violet/compare/v2.34.22...v2.34.23) (2026-12-23)


### 新增

* **mofubot:** 助手的站内账号可在助手接口中管理 ([d233e21](https://github.com/VOD-Studio/violet/commit/d233e2141dc986b804b45d438eed7eeb6da1221e))
* **web:** 助手的站内账号在智能助手页管理 ([e86f3b8](https://github.com/VOD-Studio/violet/commit/e86f3b8385dbbc2003da68da5cae8e0e8146b2ed))


### 重构

* **chat:** 下线外部 Bot 接入面 ([1fc0710](https://github.com/VOD-Studio/violet/commit/1fc07105f92d6560377ac122fbff783d76f8dbe4))
* **chat:** 旧 Bot 接入面退役，站内账号并入智能助手 ([2e680ee](https://github.com/VOD-Studio/violet/commit/2e680eefb4691844af232ab7fd1482a217a8ee39))
* **web:** 移除聊天输入框的 Bot 命令菜单 ([6307614](https://github.com/VOD-Studio/violet/commit/6307614fab8e23fcb6876399af93b048a38eea87))

## [2.34.22](https://github.com/VOD-Studio/violet/compare/v2.34.21...v2.34.22) (2026-12-23)


### 新增

* **mofubot:** 同一个人设接入 Telegram、QQ 和微信 ([1d88b98](https://github.com/VOD-Studio/violet/commit/1d88b985413fcfd5bd99f5074c3e055919ddd99d))


### 修复

* **comments:** 工具条刚出现时按快捷键也能写批注 ([e255fac](https://github.com/VOD-Studio/violet/commit/e255fac95c43dbeae052a63c0669f7a66cbc267d))

## [2.34.21](https://github.com/VOD-Studio/violet/compare/v2.34.20...v2.34.21) (2026-12-23)


### 新增

* **mofubot:** 聊天窗口改成贴纸风格，模型可以设置思考强度 ([a42e7bf](https://github.com/VOD-Studio/violet/commit/a42e7bf32983c657b8e6e7f5c55c8494a632c066))

## [2.34.20](https://github.com/VOD-Studio/violet/compare/v2.34.19...v2.34.20) (2026-12-23)


### 新增

* **mofubot:** 后台改成贴纸风格，并修复慢线路上传超时 ([9c17711](https://github.com/VOD-Studio/violet/commit/9c1771118cb8bf3da9facb0d87bf19d754bbe137))


### 修复

* **mention:** 取消提及候选默认条数截断以支持滚动浏览 ([#1016](https://github.com/VOD-Studio/violet/issues/1016)) ([f818d35](https://github.com/VOD-Studio/violet/commit/f818d35dcd24d2c0ab2084762312b4f543600ca0))
* **upload:** 慢线路上传不再因 15 秒总时限失败 ([a18e915](https://github.com/VOD-Studio/violet/commit/a18e9155d922c621414f8e98f193c88c35f5617a))

## [2.34.19](https://github.com/VOD-Studio/violet/compare/v2.34.18...v2.34.19) (2026-12-23)


### 新增

* **api:** 把站点表情登记给 MofuBot ([3227a04](https://github.com/VOD-Studio/violet/commit/3227a040631c7318b8cc8432c68fb5ede430179f))
* **mofubot:** DeepSeek 语音与联网，后台改用 TanStack ([fd834fb](https://github.com/VOD-Studio/violet/commit/fd834fb7402fe58d217c1176367ebeec95438822))

## [2.34.18](https://github.com/VOD-Studio/violet/compare/v2.34.17...v2.34.18) (2026-12-23)


### 新增

* **mofubot:** 在聊天室里替成员代办，由本人确认 ([4adcc99](https://github.com/VOD-Studio/violet/commit/4adcc9984e347a3b2638009dc3ea115d5519c89d))


### 修复

* **web/chat:** 换账号或到期后撤下代办确认内容 ([c4e19eb](https://github.com/VOD-Studio/violet/commit/c4e19eb493ebadf4c70ec8427427e7e50eb08b93))

## [2.34.17](https://github.com/VOD-Studio/violet/compare/v2.34.16...v2.34.17) (2026-12-23)


### 新增

* **chat:** 支持语音消息 ([9f9cb5f](https://github.com/VOD-Studio/violet/commit/9f9cb5f3f40dd05af1d13095c213ef6a303b19e7))
* **mofubot:** 日记、自主发布、语音与免手填配置 ([6bf983e](https://github.com/VOD-Studio/violet/commit/6bf983eed48f383e3dafc7e661e9d18ed3e8533a))
* **mofubot:** 用自己的账号发推文和文章并分享卡片 ([0478e85](https://github.com/VOD-Studio/violet/commit/0478e85ca32938a060f8d6830102157b0f08dd7f))
* **mofubot:** 首次连接时自动沿用网站的模型 ([2b6d6f6](https://github.com/VOD-Studio/violet/commit/2b6d6f6875e9e7ed38fc665afce1500ab848b558))
* **web/chat:** 录制、发送和播放语音消息 ([b410fe3](https://github.com/VOD-Studio/violet/commit/b410fe3d3703db0d2d86c39b82fe898d54297b76))


### 修复

* **chat:** 把 10 MB 以内的语音完整转交给 MofuBot ([f551220](https://github.com/VOD-Studio/violet/commit/f55122023e171b39747e3eff8464113987776337))

## [2.34.16](https://github.com/VOD-Studio/violet/compare/v2.34.15...v2.34.16) (2026-12-23)


### 新增

* **mofubot:** 聊天室收发图片适配跨站传输 ([93be99e](https://github.com/VOD-Studio/violet/commit/93be99e58c3cef189e2704c7290d71523b0884e9))
* **mofubot:** 自动配置模型并支持看图画图 ([1dae54a](https://github.com/VOD-Studio/violet/commit/1dae54a097d76ec5bd2a08a518c0979054be921c))


### 修复

* **chat:** 跨站群聊显示机器人的头像 ([7a7b55e](https://github.com/VOD-Studio/violet/commit/7a7b55e42dc71b48fe4db55b5203cb9411f3aaf0))

## [2.34.15](https://github.com/VOD-Studio/violet/compare/v2.34.14...v2.34.15) (2026-12-23)


### 新增

* **mofubot-web:** 说明如何把助手拉进群聊 ([b3ee0f5](https://github.com/VOD-Studio/violet/commit/b3ee0f5d8908681e27cc894461bb647623b3c321))
* **mofubot:** 群聊主动接话并支持跨站群聊 ([ca09936](https://github.com/VOD-Studio/violet/commit/ca09936c00165ac6efe9a65a24a61d5b1b00d735))


### 修复

* **mofubot-api:** 跨站群聊转交全部消息 ([0acdc18](https://github.com/VOD-Studio/violet/commit/0acdc1804366fb628b9dfedfabc6610f260e1783))

## [2.34.14](https://github.com/VOD-Studio/violet/compare/v2.34.13...v2.34.14) (2026-12-23)


### 新增

* **api:** 接入 MofuBot 智能助手 ([402a33d](https://github.com/VOD-Studio/violet/commit/402a33dc3d0927d3490edb726c9417ee1090e309))
* **deploy:** 支持随站点部署 MofuBot ([fc7a32b](https://github.com/VOD-Studio/violet/commit/fc7a32b6c3012aadff4bfa5357ff1646169df383))
* **deploy:** 自动选用 MofuBot 镜像并配置密钥 ([620f8ec](https://github.com/VOD-Studio/violet/commit/620f8ec0fd8536bf0d3850a216504561b50d2d28))
* **deploy:** 默认启用大肥鱼原版表情 ([d206160](https://github.com/VOD-Studio/violet/commit/d206160dc6b96a8ebd34130c2190db3758c600fb))
* **mofubot-api:** 支持免凭据管理智能助手 ([8dac684](https://github.com/VOD-Studio/violet/commit/8dac6845c24dca77fb5a77fe377a0fa0f760d99d))
* **mofubot-web:** 后台直接打开和启用智能助手 ([1eec746](https://github.com/VOD-Studio/violet/commit/1eec74680021faa60fd64c1240937542db5312ea))
* **mofubot:** 学习聊天室的说法与词语 ([1a9ec27](https://github.com/VOD-Studio/violet/commit/1a9ec275c669cf12e1ba2dcfedbd7b7f6247c102))
* **mofubot:** 支持安装插件扩展能力 ([254312a](https://github.com/VOD-Studio/violet/commit/254312a0e8e962a79aec58156c5dc05c83960160))
* **mofubot:** 新增可独立部署的智能助手并接入站点 ([c5cf5cb](https://github.com/VOD-Studio/violet/commit/c5cf5cb160ac8cfa42c16d878e6ed6b51f4fb0b5))
* **mofubot:** 让 MofuBot 参与站内聊天和推文评论 ([1890440](https://github.com/VOD-Studio/violet/commit/1890440b8535070185fc93e90cdad16032a8b8cf))
* **web:** 在站内页面接入 MofuBot 聊天窗口 ([26ec4f4](https://github.com/VOD-Studio/violet/commit/26ec4f4a389fcbe442a3fed515b99f00b709226f))


### 修复

* **api:** 修正用户确认后的操作执行 ([c719ded](https://github.com/VOD-Studio/violet/commit/c719dedd75d015bda217a0c704f99f9fff832c38))
* **mofubot-api:** 会话结束时撤销助手身份 ([db78d2e](https://github.com/VOD-Studio/violet/commit/db78d2e2b8cda1f4a946253883b248f6e7716a7e))
* **mofubot-api:** 列表接口缺失时停止内容核对 ([dd06f9b](https://github.com/VOD-Studio/violet/commit/dd06f9bf5c43b4e065f18ea2ec43e53322835678))
* **mofubot-web:** 助手稍后连上时自动显示窗口 ([641d0b7](https://github.com/VOD-Studio/violet/commit/641d0b7951854059c694443501633f9882cde18b))

## [2.34.13](https://github.com/VOD-Studio/violet/compare/v2.34.12...v2.34.13) (2026-12-22)


### 新增

* **MCP:** PAT 鉴权能力收口至统一入口 `/api/v1/mcp`，按令牌权限与可选 `?domains=` 自动裁剪可见工具并保留抓取限流与旧路径兼容 ([#978](https://github.com/VOD-Studio/violet/pull/978))
* **MCP:** 后台 MCP 接入页默认提供单条统一配置，公开只读入口 `/api/v1/mcp/reader` 按需开启 ([#978](https://github.com/VOD-Studio/violet/pull/978))
* **聊天:** 后台标签页收到新消息时支持标题闪烁提示（被提及优先显示「有人@你」）、Favicon 未读角标与可静音 Web Audio 提示音 ([#979](https://github.com/VOD-Studio/violet/pull/979))
* **聊天:** 新增全站与会话级未读 `@` 提及提醒，会话列表展示 `[有人@我]` 与 `@` 角标，视口内支持一键逐条跳转提及消息 ([#979](https://github.com/VOD-Studio/violet/pull/979))
* **聊天:** 离开标签页或积压大量未读时锚定当前阅读位置并插入「以下为新消息」分隔线，不再自动跳到底部 ([#979](https://github.com/VOD-Studio/violet/pull/979))
* **聊天:** 重绘群聊头像为圆角方形 4 格马赛克样式 ([#979](https://github.com/VOD-Studio/violet/pull/979))
* **聊天:** 实时事件直推完整消息快照并改用有界异步 Web Push，结合会话列表预取与加载骨架屏大幅提升收发与切会话响应速度 ([#979](https://github.com/VOD-Studio/violet/pull/979))


### 修复

* **聊天:** 移动端触屏默认隐藏消息旁常显操作栏，改为长按消息或独立图片/贴纸唤起菜单并在菜单内添加回应 ([#979](https://github.com/VOD-Studio/violet/pull/979))
* **聊天:** 移除输入框上方常驻空白占位条，将连接中、更新中与对方正在输入状态并入顶栏副标题 ([#979](https://github.com/VOD-Studio/violet/pull/979))

## [2.34.12](https://github.com/VOD-Studio/violet/compare/v2.34.11...v2.34.12) (2026-12-21)


### 新增

* **admin:** 请求限流改成一张表，点一行展开编辑 ([a907bd9](https://github.com/VOD-Studio/violet/commit/a907bd9205a852f8584964b008b0bfda81bb0607))
* **admin:** 请求限流改成一张表，点一行展开编辑 ([6dff26e](https://github.com/VOD-Studio/violet/commit/6dff26e30ab4103303eb2be74eb275e48ff61832))


### 修复

* **admin:** 令牌后面一页吊销光了回到上一页 ([7769291](https://github.com/VOD-Studio/violet/commit/776929194e74f86274c2e122e4999f223144a7c7))
* **admin:** 设置说明收进提示图标，令牌改列表，步进器收窄 ([0fc639f](https://github.com/VOD-Studio/violet/commit/0fc639f4a03fd125d4fc0801b6d8ec20d470f0e2))
* **admin:** 设置说明收进提示图标，令牌改列表，步进器收窄 ([2cb94a2](https://github.com/VOD-Studio/violet/commit/2cb94a24ca821d655b4310aaa3d4e4ddda558221))

## [2.34.11](https://github.com/VOD-Studio/violet/compare/v2.34.10...v2.34.11) (2026-12-21)


### 新增

* **admin-announcements:** 按画板重做公告排期页 ([8af639b](https://github.com/VOD-Studio/violet/commit/8af639b0e62773bb0c1a401b2f29a08fe94097a5))
* **admin-announcements:** 按画板重做公告排期页 ([4bf1d91](https://github.com/VOD-Studio/violet/commit/4bf1d91df236aa8bd6a5bbb0584ccf5a93e5f352))
* **admin-emojis:** 按 UED 改为表情包左右分栏 ([b5fea36](https://github.com/VOD-Studio/violet/commit/b5fea3638888434ca78db66acd415a685b12d9b4))
* **admin-emojis:** 表情包左右分栏，停用不影响历史显示 ([9826d59](https://github.com/VOD-Studio/violet/commit/9826d59b5f0dddc22ff765a329b27e4c2e860eec))
* **admin-emojis:** 重构表情管理工作区排版与卡片密度 ([8bef859](https://github.com/VOD-Studio/violet/commit/8bef859cb72930d60958efdf0212bb874e733105))
* **admin-friend-links:** 已收录、申请中、失联视图与全部检测 ([8033020](https://github.com/VOD-Studio/violet/commit/80330202845bd712f1d458cd7041e6a0a9308ed9))
* **admin-friend-links:** 按 UED 改为已收录、申请中、失联视图 ([71159f2](https://github.com/VOD-Studio/violet/commit/71159f29b70431fec10494172fc454a17334f1fd))
* **admin-galleries:** 按 UED 改为相册卡网格 ([ecaa04f](https://github.com/VOD-Studio/violet/commit/ecaa04fd93a263136496eb102e8d13ab02aa74ca))
* **admin-galleries:** 相册卡网格与公开中/未公开筛选 ([3c9fa63](https://github.com/VOD-Studio/violet/commit/3c9fa6350b487322440c78483b510733828697a8))
* **admin-layout:** 分区轨底部常驻返回前台入口 ([23b94b1](https://github.com/VOD-Studio/violet/commit/23b94b1753b5a44554229b0b9f753f0af2de5422))
* **admin-media:** 按 UED 改为类型页签、只看未引用与网格多选 ([01e3529](https://github.com/VOD-Studio/violet/commit/01e3529c0635a31776ec564c9b946001e0af4788))
* **admin-media:** 类型页签、只看未引用与网格多选 ([f35fb28](https://github.com/VOD-Studio/violet/commit/f35fb28f3e58817590d3853529bc65cec96b648c))
* **admin-music:** 展示歌单按 UED 补顺序说明、移到最前与曲目权益 ([ee38fb7](https://github.com/VOD-Studio/violet/commit/ee38fb72ee86054bc7ab88ce7eab338e3e641213))
* **admin-music:** 展示歌单顺序说明、移到最前与曲目权益 ([73d4def](https://github.com/VOD-Studio/violet/commit/73d4def5dfa85801c39ef98062101414068d5a5f))
* **admin-notes:** 手记页按设计稿补快记提示、今日条数、搜索与行尾菜单 ([1c5c889](https://github.com/VOD-Studio/violet/commit/1c5c889958677dcfe0e1d1a5f0883b0f68cc0222))
* **admin-notes:** 手记页按设计稿补快记提示、今日条数、搜索与行尾菜单 ([f1991d5](https://github.com/VOD-Studio/violet/commit/f1991d5e38c5d270dc5815a7e017ec63eaa69e94))
* **admin-notes:** 支持在编辑器侧栏把手记转为文章草稿 ([0da4e5d](https://github.com/VOD-Studio/violet/commit/0da4e5d3a9891f38c18d6cb54382ffbbff1f7287))
* **admin-notes:** 支持手记转文章草稿 ([05388b3](https://github.com/VOD-Studio/violet/commit/05388b3fccb3f9b52a0ddc2fff63d88d3fec0a9b))
* **admin-notes:** 清单上方快记，按类型计数并单列仓库进展 ([e586fca](https://github.com/VOD-Studio/violet/commit/e586fca4f05e0be2d8743569592c0eb57e6c9296))
* **admin-notes:** 清单上方快记，按类型计数并单列仓库进展 ([3d335ee](https://github.com/VOD-Studio/violet/commit/3d335eec162dcef3f176aa7e387c45b8cbcbd84d))
* **admin-people:** 成员与权限按设计稿改为行内改角色与可编辑授权表 ([4c03a72](https://github.com/VOD-Studio/violet/commit/4c03a725683a312819155156771b7833d2bc675e))
* **admin-projects:** 按 UED 改为项目状态筛选与发布、星标、进度列 ([cdf1195](https://github.com/VOD-Studio/violet/commit/cdf11952eb374252109c10d8a3991df44fc8a35f))
* **admin-projects:** 状态筛选与星标、最新版本、路线图列 ([b1b065b](https://github.com/VOD-Studio/violet/commit/b1b065bc52ca9ec34b0a883085b3f635d030d5fc))
* **admin-settings:** 设置按分类导航组织，凭据不再回显 ([3df12db](https://github.com/VOD-Studio/violet/commit/3df12db7fbe34ff50c7a5b19750a92082e9af36c))
* **admin-settings:** 设置按分类导航组织，凭据不再回显 ([9f6de75](https://github.com/VOD-Studio/violet/commit/9f6de7544d3ef5807bc883ad45013a2adfc03a90))
* **admin-settings:** 设置页改用底部保存条，有改动才出现、可放弃、⌘S 保存 ([a2d345b](https://github.com/VOD-Studio/violet/commit/a2d345b3f0361f54fe34d6b320b9ec049412a821))
* **admin-settings:** 设置页改用底部保存条，有改动才出现、可放弃、⌘S 保存 ([16c1a89](https://github.com/VOD-Studio/violet/commit/16c1a89b0e0dc1b297e024462aa001cdf8517eb3))
* **admin-subscriptions:** 按 UED 改为转载订阅页 ([56f3f75](https://github.com/VOD-Studio/violet/commit/56f3f7581306468b4ab5fa30eebb4639b0de5e5c))
* **admin-subscriptions:** 转载订阅页，出错行内重试与导入草稿入口 ([0c6683e](https://github.com/VOD-Studio/violet/commit/0c6683e1a787d8730505e98c4484d65b9823cb8b))
* **admin-system:** 系统页按 UED 改为运行状态与操作日志 ([1a358c1](https://github.com/VOD-Studio/violet/commit/1a358c172e2c6776e096eaca21bfe7a08328ba2a))
* **admin-system:** 系统页按 UED 改为运行状态与操作日志 ([30d188c](https://github.com/VOD-Studio/violet/commit/30d188c40f61676d9ff693d47307dc88c34ffe6a))
* **admin-tags:** 按画板重做标签使用清单 ([af1ce55](https://github.com/VOD-Studio/violet/commit/af1ce55d2d155e0b9ab64f75218bff03e2a1ea1a))
* **admin-tags:** 按画板重做标签使用清单 ([2e1e61d](https://github.com/VOD-Studio/violet/commit/2e1e61d578b5855163d5d0c90bbe23837c672ccd))
* **admin-tweets:** 后台推文页与前台置顶、隐藏展示 ([70338d0](https://github.com/VOD-Studio/violet/commit/70338d04bcb6a86a09e6b4f846a0178492c4b3fd))
* **admin-tweets:** 推文清单分清本站推文与外站转发 ([7be5758](https://github.com/VOD-Studio/violet/commit/7be57581cfd3cd8d69c8bb6ada77dfc3d4c1c488))
* **admin-tweets:** 推文清单分清本站推文与外站转发 ([cf4e846](https://github.com/VOD-Studio/violet/commit/cf4e846039d2a4ca2f0547c010022652c1ca7758))
* **admin-users:** 成员与权限用页签切换用户与角色，补登录方式与授权对照 ([743d07e](https://github.com/VOD-Studio/violet/commit/743d07ed4915cb23b608e7bc392761ee8802f387))
* **admin-users:** 成员与权限用页签切换用户与角色，补登录方式与授权对照 ([a94daa9](https://github.com/VOD-Studio/violet/commit/a94daa9831e76975106e3afb189538275c1e04d6))
* **admin:** 人设与 Bot 两个页签 ([39521c4](https://github.com/VOD-Studio/violet/commit/39521c4594d50bd91b309a54a0d9ba3e0bdfab01))
* **admin:** 人设与 Bot 合为一页，两页签各为左列表右详情 ([27ba3c3](https://github.com/VOD-Studio/violet/commit/27ba3c30883087a75015e6e384e8544280e40d6a))
* **admin:** 抽签管理按设计稿重排，右侧常驻预览与分享 ([ff0df83](https://github.com/VOD-Studio/violet/commit/ff0df831e9f85c4cb5484ad31c9af4d046bac87a))
* **admin:** 抽签管理按设计稿重排，右侧常驻预览与分享 ([959f206](https://github.com/VOD-Studio/violet/commit/959f2065fabd040fcb1299b92719c59a63e1002c))
* **admin:** 系统只占一个入口，操作日志与维护并入系统页页签 ([6e8143d](https://github.com/VOD-Studio/violet/commit/6e8143daf84bd326c12886791fd77b3204d87ba7))
* **admin:** 系统只占一个入口，操作日志与维护并入系统页页签 ([6ce0f5d](https://github.com/VOD-Studio/violet/commit/6ce0f5d7ab0abe097ff88159c538110631ca971d))
* **admin:** 设置分三组十二类，一类一页，开关放回字段行内 ([0ebea32](https://github.com/VOD-Studio/violet/commit/0ebea322ebbc52a925da6a755888fa3705d854c2))
* **admin:** 设置分三组十二类，一类一页，开关放回字段行内 ([7ea47fa](https://github.com/VOD-Studio/violet/commit/7ea47fa88d6c27bd9c5be5b8b0e018c2e8473c4d))
* **announcement:** 后台公告按排期状态筛选与计数 ([adf1e28](https://github.com/VOD-Studio/violet/commit/adf1e28df5fb4fcbf7a0626fee0c812e89fc0c99))
* **auth:** 注册邀请链接与仅限邀请注册 ([0a4d6f9](https://github.com/VOD-Studio/violet/commit/0a4d6f93e603a601c9b23f7f5c4d3febc66a5fd7))
* **auth:** 注册邀请链接与仅限邀请注册 ([b27e011](https://github.com/VOD-Studio/violet/commit/b27e011b11fb0fbe0e9f58280973f60ee2aca975))
* **chat:** 公开频道 ([f55b5e3](https://github.com/VOD-Studio/violet/commit/f55b5e32322222bd448b8929788b93b4986f5fae))
* **chat:** 公开频道后端：目录、预览、加入与后台管理 ([0a0e48d](https://github.com/VOD-Studio/violet/commit/0a0e48d4840ff855f9a0045f2393650a186ae966))
* **chat:** 加入频道时发系统消息 ([90cf8ad](https://github.com/VOD-Studio/violet/commit/90cf8add92f12c496ce8c5f6155d0f0d333c5e47))
* **chat:** 只发表情时不套气泡并按贴纸尺寸放大 ([687eda1](https://github.com/VOD-Studio/violet/commit/687eda1f8c9ac008e2b38856a5af8b042a394f9f))
* **chat:** 只发表情时不套气泡并按贴纸尺寸放大 ([3e593b9](https://github.com/VOD-Studio/violet/commit/3e593b9db5a3cb594830622a9072ac0041392060))
* **chat:** 群聊默认头像改为按成员头像拼接 ([503ec72](https://github.com/VOD-Studio/violet/commit/503ec726ca52387a2451c34a194aa6f96ea0e24a))
* **chat:** 频道里被点名提及时进全站通知铃铛 ([5d4a68a](https://github.com/VOD-Studio/violet/commit/5d4a68a3fc043287642870e790bf8c8b908ffb4e))
* **chat:** 频道里被点名提及时进全站通知铃铛 ([b8884c5](https://github.com/VOD-Studio/violet/commit/b8884c5461ba6f757eb462d8725b86216b7606d3))
* **emoji-text:** 抽出小表情与贴纸两档共用尺寸规则 ([c5cc24e](https://github.com/VOD-Studio/violet/commit/c5cc24ef447f6d63c0adaa7a5233bcefc9bd54a3))
* **emoji:** 停用表情包不影响历史显示，整包切换尺寸并锁定短码 ([8fe2d2e](https://github.com/VOD-Studio/violet/commit/8fe2d2ee1de2f9f287f03d05e24ca44293232998))
* **friendlink:** 后台失联视图与全部检测 ([7fa2669](https://github.com/VOD-Studio/violet/commit/7fa2669829081fb2ef9b31d7f5ba2a4000a70f85))
* **gallery:** 管理列表返回首图缩略图并支持按公开与否筛选 ([6ca539b](https://github.com/VOD-Studio/violet/commit/6ca539b4b1278995466671eebeb649064532e5aa))
* **journal:** 手记时间线按天汇总仓库进展 ([2aaefb5](https://github.com/VOD-Studio/violet/commit/2aaefb51539d2731712736ea08e588623d54fb78))
* **journal:** 手记时间线按天汇总仓库进展 ([cb03f91](https://github.com/VOD-Studio/violet/commit/cb03f915b15ae231c2b4688c3fcb3f72424e7647))
* **journal:** 手记自动关联发布当天的提交 ([b748419](https://github.com/VOD-Studio/violet/commit/b74841951003d53003ca6940afae563ae8030123))
* **media:** 素材库支持只看确认未引用的素材 ([249ae0c](https://github.com/VOD-Studio/violet/commit/249ae0c0f3cbddc4b3dfdce951da531701efc519))
* **note:** 手记管理列表支持关键词搜索，计数给出今天新记的条数 ([6363a5a](https://github.com/VOD-Studio/violet/commit/6363a5a1a52619a4c89c2145273d79fb541be814))
* **note:** 新增手记转文章草稿接口 ([56d2c27](https://github.com/VOD-Studio/violet/commit/56d2c27785f7b539b355549ff4fbc011c80d07ba))
* **notifications:** 铃铛展示频道里的提及并跳到频道 ([0c642b3](https://github.com/VOD-Studio/violet/commit/0c642b3e07365da911e08423e6f75337d402a946))
* **profile:** 公开主页可分别隐藏评论与批注 ([b730aac](https://github.com/VOD-Studio/violet/commit/b730aac1457bd108b6e08e3147328df2a0c6029b))
* **profile:** 公开主页按本人开关隐藏评论与批注 ([5e43052](https://github.com/VOD-Studio/violet/commit/5e430523b26b91d70e4a810bf7d80fd8376be95e))
* **project:** 管理分页支持按维护状态筛选并附带正式发布 ([ea1cd49](https://github.com/VOD-Studio/violet/commit/ea1cd497a7c5af51737904773652d3da048cd0ce))
* **publicprofile:** 支持关闭主页上的评论与批注展示 ([6e418cd](https://github.com/VOD-Studio/violet/commit/6e418cd5c3529e50b0d4c0c1cbb44cff2498a7db))
* **subscription:** 后台列表附导入统计并支持正常筛选 ([d429f8a](https://github.com/VOD-Studio/violet/commit/d429f8a923e3706e824240c07510dce54a096919))
* **tag:** 新增后台标签用量列表与计数接口 ([1028f2d](https://github.com/VOD-Studio/violet/commit/1028f2db7c6586cf8f38551c57a51cab4b372901))
* **tweet:** 后台推文管理，支持置顶与隐藏 ([6e5794c](https://github.com/VOD-Studio/violet/commit/6e5794c5aa3b2b5fac41a6d1cfd10a0bd8591df8))
* **tweet:** 推文置顶与隐藏的接口和权限 ([1b0ee46](https://github.com/VOD-Studio/violet/commit/1b0ee46b6efdb007256e52cc080566b643069c49))
* **ui:** Field 增加标签下说明 description ([7c77840](https://github.com/VOD-Studio/violet/commit/7c77840e03baf92cfd999c85cfe75c177e88d9de))
* **useradmin:** 新增退出所有设备接口 ([3632a77](https://github.com/VOD-Studio/violet/commit/3632a7776c071be7ad4f57b8091ce3f138f2d11c))
* **web:** 后台邀请注册、仅限邀请开关与注册页邀请链接 ([e511388](https://github.com/VOD-Studio/violet/commit/e511388038336b32ccf54f9d2e314bfc3f8d549e))
* **web:** 聊天公开频道与后台频道管理 ([52ac3f9](https://github.com/VOD-Studio/violet/commit/52ac3f9bbc8c796116145cc596ffc46bac35bc24))


### 修复

* **admin-ai:** Bot 与人设列表可翻页，新凭据按返回的 Bot ID 认人 ([35f152a](https://github.com/VOD-Studio/violet/commit/35f152ad0850b9aaaa2b5d24ff699592acb92af2))
* **admin-ai:** 关掉新凭据卡时一并清掉明文，命令目录读取失败如实提示 ([e7fcded](https://github.com/VOD-Studio/violet/commit/e7fcded629e7e7a4ddee2bff49e37cd99b006247))
* **admin-ai:** 开关外层改用 div，修复 biome 标签关联报错 ([7a4fd58](https://github.com/VOD-Studio/violet/commit/7a4fd58ef331e9429ac6c58ae30cb93ce4d584d5))
* **admin-emojis:** 占位卡与表情卡同高，多页时预留分页条 ([967eed3](https://github.com/VOD-Studio/violet/commit/967eed377254c489a2ebea76484efeea400a2ed2))
* **admin-emojis:** 占位格按搜索结果数铺，尺寸单选组支持方向键 ([b9f2f59](https://github.com/VOD-Studio/violet/commit/b9f2f59a30ed035df58db78bc378fdad4ee35762))
* **admin-emojis:** 表情页按设计稿调整并修切换表情包时的跳动 ([ef72006](https://github.com/VOD-Studio/violet/commit/ef72006818ef8979998fb1a1b2fe75155469a2ed))
* **admin-emojis:** 表情页按设计稿调整并修切换表情包时的跳动 ([012cdd4](https://github.com/VOD-Studio/violet/commit/012cdd4b8b7452a9d8da948ef794f13bb0035506))
* **admin-layout:** 手机上表格不再被挤没，滚动时标题区不再跳动 ([f0c4205](https://github.com/VOD-Studio/violet/commit/f0c4205653fbc2deb674634c15171eef9e084db5))
* **admin-layout:** 手机上表格不再被挤没，滚动时标题区不再跳动 ([ff949f8](https://github.com/VOD-Studio/violet/commit/ff949f8f4d39e41fd85d322f8e714c9ff092715d))
* **admin-layout:** 无标题区的 PageShell 在窄屏也随外层滚动 ([d7e2fb7](https://github.com/VOD-Studio/violet/commit/d7e2fb7c4fde9de075763f303710e8e7879f6636))
* **admin-layout:** 桌面侧栏目录滚动区占满剩余高度并匹配卡片底色 ([553e79a](https://github.com/VOD-Studio/violet/commit/553e79afd55140113ea5ecdfe8dfe09e0c4caf43))
* **admin-layout:** 窄屏非概览页外层底色与内容画布对齐 ([29808bf](https://github.com/VOD-Studio/violet/commit/29808bf8850185934da20d5054e0a16da1cd0ffb))
* **admin-navigation:** 账户菜单外观切换改为单行图标分段 ([67f82b9](https://github.com/VOD-Studio/violet/commit/67f82b91b57093df583bb619d698e78c74823880))
* **admin-notes:** 没有文章查看权限时转换后不跳转 ([92f01f2](https://github.com/VOD-Studio/violet/commit/92f01f2aec6c30bf89a7a7d9fc05aead2cfe82b1))
* **admin-notes:** 类型筛选的页签与清单内容建立关联 ([e511fc9](https://github.com/VOD-Studio/violet/commit/e511fc9c8f3571d430fb488aaf995abd7b9da549))
* **admin-notes:** 转成文章按接口实际权限放行，切页签保留搜索词 ([7c5e7a1](https://github.com/VOD-Studio/violet/commit/7c5e7a1c1cbc6461897114c9fc9f0c35386f7d4c))
* **admin-notes:** 顶栏标题随页面改为「手记」 ([db1a5c6](https://github.com/VOD-Studio/violet/commit/db1a5c64d75c5c649d50fa1ed6756701fa039db9))
* **admin-roles:** 授权对照读完全部角色，保存权限后刷新角色列表 ([4daa1bb](https://github.com/VOD-Studio/violet/commit/4daa1bbb452d8ad14b3e8cbc1476b1ac74768712))
* **admin-roles:** 授权表列出没有上级的权限 ([588ad4b](https://github.com/VOD-Studio/violet/commit/588ad4beb79ba9267caca447f0e507ebb7d520d4))
* **admin-roles:** 授权表列出没有上级的权限 ([5b6f7b3](https://github.com/VOD-Studio/violet/commit/5b6f7b35829531c810c6c09c7f525bc7f328687b))
* **admin-roles:** 没有上级的动作并进同对象的菜单行 ([251325f](https://github.com/VOD-Studio/violet/commit/251325fd10c2f25ebef1dd93ad5329c666b9294a))
* **admin:** 公告排期表格按与计数相同的间隔刷新 ([4dfa23c](https://github.com/VOD-Studio/violet/commit/4dfa23c11cae60ec5641a1a1e8d7116ea16e92de))
* **admin:** 区块提示改用 warning 语义色，清掉旧关于页的颜色白名单 ([f8aa3aa](https://github.com/VOD-Studio/violet/commit/f8aa3aa2ec6f26eb2779d0e3dd45634e72967dbd))
* **admin:** 复制令牌与地址时剪贴板不可用要退回并提示 ([fa11567](https://github.com/VOD-Studio/violet/commit/fa1156718a520ce39148ed16875ec91226bc031d))
* **admin:** 字节类运行参数按字段选单位，小值不被取整 ([6f93a1b](https://github.com/VOD-Studio/violet/commit/6f93a1b93e928caa9f637ac0d58714c8228c87b3))
* **admin:** 抽签卡面只收能播放的视频，缩略图尺寸改用标准刻度 ([695d3a8](https://github.com/VOD-Studio/violet/commit/695d3a86fe95924aaecfa39fe31cb4d10d5c2787))
* **admin:** 系统读数刷新失败时依赖状态标为未采集 ([a02632a](https://github.com/VOD-Studio/violet/commit/a02632acf3004b9bd1d7f704926a5135234b271a))
* **admin:** 系统页的操作日志页签只给能打开系统页的账号 ([0711dc9](https://github.com/VOD-Studio/violet/commit/0711dc97c0a4e19e9f0d59e21394055d542f2629))
* **admin:** 设置、MCP、站长此刻与抽签管理按设计稿排版并换用组件库 ([9d1c80a](https://github.com/VOD-Studio/violet/commit/9d1c80ae66d8d47c5bcdedb3cbc59c416a79e3cc))
* **admin:** 设置、MCP、站长此刻与抽签管理按设计稿排版并换用组件库 ([ce5213a](https://github.com/VOD-Studio/violet/commit/ce5213ad25524ce0da766910ebdfafd6a4f50a04))
* **announcements:** 前台预览与页签计数按间隔刷新 ([836ed4b](https://github.com/VOD-Studio/violet/commit/836ed4b08637954fb7f856d2846801cbd674296d))
* **announcements:** 进行中的公告超过一页时预览说明未列出的条数 ([715d0b6](https://github.com/VOD-Studio/violet/commit/715d0b61b132905b3034bdbea182655167de808e))
* **announcement:** 关键字同时匹配文章型公告正文 ([32744ed](https://github.com/VOD-Studio/violet/commit/32744ed491c911f2cc31c45f8de513f1e397b5b8))
* **announcement:** 关键字搜索也匹配文章型公告的 HTML 正文 ([f249d3b](https://github.com/VOD-Studio/violet/commit/f249d3b2126f191d3934c628d636ff26347cfb79))
* **auth:** 不带邀请重填清掉旧邀请，邀请核销可安全重试 ([1e6c9cc](https://github.com/VOD-Studio/violet/commit/1e6c9cc55ed8da4d63dfa17f39d2ef8d6128313c))
* **auth:** 核销后换了邀请再验证时以已用掉的邀请为准 ([9edc152](https://github.com/VOD-Studio/violet/commit/9edc1528c06be69ce548709c800cb47ef8266145))
* **auth:** 注册页在邀请核对完成前不能提交，核对失败时可重试 ([2e13444](https://github.com/VOD-Studio/violet/commit/2e13444f742b6b3d59767e3bd5f0fea9d7beeb4a))
* **auth:** 邀请预检先拿 CSRF，第三方建号授予角色失败时撤回核销 ([14abb99](https://github.com/VOD-Studio/violet/commit/14abb9924764e399f532fbc371987771e50de30f))
* **backdrop:** 移除前台磨砂窗背景层 ([74b07aa](https://github.com/VOD-Studio/violet/commit/74b07aa1bebf20331e9dfe24fbbdcd3269b8951d))
* **chat:** 优化聊天体验并修复主题外观与导航缺陷 ([42581a0](https://github.com/VOD-Studio/violet/commit/42581a0773e82f21400dac5638fadde20f12f3ea))
* **chat:** 已加入但不在会话第一页的频道也能打开 ([551e1c3](https://github.com/VOD-Studio/violet/commit/551e1c342b16a26d33c45f20ccaafc29e1f37bc7))
* **chat:** 归档频道不能增删回应，建频道前先校验 Bot ([f7c6507](https://github.com/VOD-Studio/violet/commit/f7c65077de05b0334b0e9215bc25c2ff657cb9b7))
* **chat:** 恢复暂停曲目走统一播放异常捕获路径 ([55c0269](https://github.com/VOD-Studio/violet/commit/55c026942da504e14ece81a75a17a3d746938c6b))
* **chat:** 改造音乐卡片小卡与全屏展开、禁编分享卡片并修复灯箱滚轮 ([a55cba2](https://github.com/VOD-Studio/violet/commit/a55cba262826b73f84271a94ada3595409b593c8))
* **chat:** 窄屏聊天页外层底色与工作区画布对齐 ([cb4f219](https://github.com/VOD-Studio/violet/commit/cb4f219b138d5b4e09618a5137b76cace19b3945))
* **chat:** 站长改频道配置后通知在场成员刷新 ([85de24c](https://github.com/VOD-Studio/violet/commit/85de24ced243aaf114b79d7061c7f34763841554))
* **chat:** 统一群聊头像形态、相邻卡片间距与详情抽屉底栏布局 ([5f97f3e](https://github.com/VOD-Studio/violet/commit/5f97f3eac2644eefc6cfaa4a5bc5ee22bb9f64b8))
* **chat:** 补齐联邦入站提及解析与影子用户资料变更广播 ([9c06748](https://github.com/VOD-Studio/violet/commit/9c06748282d7a12dd8f22c2eb7e6112736c8e143))
* **chat:** 裸联邦提及域名不吞掉句末标点 ([a3d2a53](https://github.com/VOD-Studio/violet/commit/a3d2a538e321c27481f751605301f22695809e3d))
* **chat:** 频道目录列出已加入的归档频道 ([e1d35fc](https://github.com/VOD-Studio/violet/commit/e1d35fc1ca5de1f3532aa281d15a3fd2dc2c6171))
* **chat:** 频道目录列出自己已加入的归档频道 ([f819c15](https://github.com/VOD-Studio/violet/commit/f819c1561b9c8d77c0fc09dac7f8f84d4a2cb8c3))
* **chat:** 频道目录定时刷新，加入失败时重新读取 ([13054da](https://github.com/VOD-Studio/violet/commit/13054da36418ca6ba2c0d8135ce42312741c7021))
* **embeds:** 移除内嵌卡片悬停描边变色并改推文图灯箱滚轮为缩放 ([a085f78](https://github.com/VOD-Studio/violet/commit/a085f78629633e0e72d7fb4501ae37d72d2c8a8d))
* **emojis:** B 站重新同步新增的表情跟随表情包当前尺寸 ([4c40a79](https://github.com/VOD-Studio/violet/commit/4c40a790c385c0acf571dbfe110831c393feff71))
* **emojis:** 编辑分组时不再单独改大小，统一走表情包详情的级联更新 ([80f42ac](https://github.com/VOD-Studio/violet/commit/80f42ac89e57e90e0842607503ba126a70c221af))
* **emoji:** 右栏表情筛选也匹配别名 ([d823a75](https://github.com/VOD-Studio/violet/commit/d823a758df996de8d26c2fc341804af348d7bd37))
* **emoji:** 编辑分组不再写回尺寸，避免与组内表情档位不一致 ([eac45c2](https://github.com/VOD-Studio/violet/commit/eac45c24a4031794d4c3f41fb3aa9c53925bf513))
* **emoji:** 表情包搜索与分页修正，整包改尺寸改为单事务 ([e2195be](https://github.com/VOD-Studio/violet/commit/e2195bed55782563c334ea10d57da53e2c89669b))
* **galleries:** 结果变少时把页码收回到最后一页 ([9e4cbd0](https://github.com/VOD-Studio/violet/commit/9e4cbd0203e1f29bbe5d9a5a09839fda54fa738f))
* **invite:** 待验证注册改为不带邀请时撤回旧核销，登录页前暂存邀请 ([2bb77cf](https://github.com/VOD-Studio/violet/commit/2bb77cf9d4a62b546aae6abf8c58514259236012))
* **invite:** 撤回核销时补记审计 ([32195d8](https://github.com/VOD-Studio/violet/commit/32195d8a25df77523b56e801ef1819266687d415))
* **invite:** 邀请注册评审跟进：撤回旧核销、登录前暂存邀请、撤回补记审计 ([f03f821](https://github.com/VOD-Studio/violet/commit/f03f821b005757a0cc2c5c2fc714682b9e0cd294))
* **invite:** 重试核销不重复写审计，保存注册设置后刷新公开设置 ([d7be840](https://github.com/VOD-Studio/violet/commit/d7be840844c9c73a8557bd5223d2435e11d835e9))
* **journal:** 全部视图也提示仓库同步落后 ([5e82722](https://github.com/VOD-Studio/violet/commit/5e82722dc09f722a06ee8e01d695d6d8cce958cf))
* **journal:** 空的全部视图也提示同步状态，缓存过的日卡直接展开 ([19baf0e](https://github.com/VOD-Studio/violet/commit/19baf0ee34133468c62f4dc29582e155a70b02e0))
* **linkpreview:** 代理不可达时回退安全直连并记录抓取告警 ([9a7cc20](https://github.com/VOD-Studio/violet/commit/9a7cc206325b9c5f41df241f0bb8580a618b72f8))
* **media:** 素材目录请求带上只看未引用筛选 ([11d71f9](https://github.com/VOD-Studio/violet/commit/11d71f928b701cc9ca529840212c2004b47b9ed9))
* **notification:** 推文隐藏后抹掉别人通知里的推文摘录 ([4873da6](https://github.com/VOD-Studio/violet/commit/4873da6b5dee4ecfed2efe077e076c632835782e))
* **notification:** 频道提及不再经通知通道重复推浏览器通知 ([33a2d4d](https://github.com/VOD-Studio/violet/commit/33a2d4d58c83b2dd5feda54aa6a5859df2ccc84a))
* **profile:** 隐藏页签回退时丢掉旧游标 ([46a7a6c](https://github.com/VOD-Studio/violet/commit/46a7a6cabaeab7da41f0ab04b6f4e4cd3d7e4654))
* **projects:** 管理列表星标改由服务端随本页批量附带 ([bb0eb57](https://github.com/VOD-Studio/violet/commit/bb0eb57acb4f5a807e93241f0318fdfd840306af))
* **subscriptions:** 最新草稿按导入时间排序，有草稿时也显示导入方式 ([339fc99](https://github.com/VOD-Studio/violet/commit/339fc992438561a3c80d9a76814f39af487d7a8b))
* **subscriptions:** 没有文章查看权限时不显示最新草稿链接 ([f0212d3](https://github.com/VOD-Studio/violet/commit/f0212d35eedaa34d638159e7d5753cfb1b87b129))
* **subscription:** 无文章查看权限时不返回最近草稿信息 ([5c23e9f](https://github.com/VOD-Studio/violet/commit/5c23e9f9288b5c4be42385878f720a7c6f2bb968))
* **tag:** 同名话题推文计数排除被隐藏的推文 ([b0cbd99](https://github.com/VOD-Studio/violet/commit/b0cbd9980ed8d5499cab000f12907027242cd002))
* **tag:** 同名话题推文计数排除被隐藏的推文 ([70cdae0](https://github.com/VOD-Studio/violet/commit/70cdae063838dfd236839144e81886157b2ae0e6))
* **theme:** 切换主题配色不改动背景与面板中性色 ([ade47fe](https://github.com/VOD-Studio/violet/commit/ade47fe9d72edd149b363c4a9fe84626151b2522))
* **tweets:** 作者在自己的主页仍能看到被隐藏的推文 ([34807f0](https://github.com/VOD-Studio/violet/commit/34807f0b61754dac117bdcb2fddcf8213977e850))
* **tweets:** 发推后刷新后台列表，隐藏推文详情不再请求侧栏 ([3a68f33](https://github.com/VOD-Studio/violet/commit/3a68f33719482b6259a52b3a48ed4ac3630760d5))
* **tweets:** 置顶卡片带上访客点赞状态并随点赞同步 ([404420e](https://github.com/VOD-Studio/violet/commit/404420ef14553c4dc7cc03f66dce4a2b8e24cd37))
* **tweets:** 隐藏推文评审跟进：作者主页可见、抹掉通知里的摘录 ([023c6a8](https://github.com/VOD-Studio/violet/commit/023c6a8f4882fff4c34afdc660e9a26e0e41f787))
* **tweets:** 隐藏的推文不计浏览 ([76daaaf](https://github.com/VOD-Studio/violet/commit/76daaaf595b11c4b0bb293066d8c8b62420f587d))
* **tweet:** 隐藏推文的点赞与评论回应也对他人关闭 ([7c5bc8d](https://github.com/VOD-Studio/violet/commit/7c5bc8dded21ac7abb2c81c106a3ec372a6651c6))
* **tweet:** 隐藏推文的评论区对他人关闭 ([cf2a858](https://github.com/VOD-Studio/violet/commit/cf2a8588e06a21199502d9144eecbb4a0c06f5a8))
* **ui:** 横向与双向滚动区放行纵轴滚动链 ([43b89f4](https://github.com/VOD-Studio/violet/commit/43b89f4215cff0ff3551d7fff2a5349a1aeec62c))
* **ui:** 移除 LinkCard 悬停描边变色 ([792dc13](https://github.com/VOD-Studio/violet/commit/792dc1308cefeb3c64d2a544fad41ab0a0cbe2d0))


### 性能优化

* **chat:** 优化聊天渲染与滚动性能并修复已读未读角标残留 ([1c1fc6e](https://github.com/VOD-Studio/violet/commit/1c1fc6e53e8ad4d0f4c53cb0cdaf38ca4b1cfc79))
* **chat:** 批量预加载会话与消息查询并禁止编辑分享卡片 ([a1509e4](https://github.com/VOD-Studio/violet/commit/a1509e48098cc32f14e433b9da521e25a0a59484))


### 重构

* **admin:** 设置表单项上提到 shared，抽签步进器清空后恢复原值 ([5ab3ce9](https://github.com/VOD-Studio/violet/commit/5ab3ce9e5e60549514bd1f06fd725d0a58bf821c))
* **web:** 操作日志的接口、类型与标签移到 entities/audit-log ([a5b615a](https://github.com/VOD-Studio/violet/commit/a5b615a0dfa3cc4100de0668c100f7e6d405af44))
* **window:** 移除前端窗模块与后台设置页入口 ([70d9829](https://github.com/VOD-Studio/violet/commit/70d98298f223dc448052aa18719be67702cd9ad5))
* **window:** 移除后端窗模块与天气配置接口 ([6fda9f0](https://github.com/VOD-Studio/violet/commit/6fda9f0eba05928ba435f94e7fa0ab30124b24eb))

## [2.34.10](https://github.com/VOD-Studio/violet/compare/v2.34.9...v2.34.10) (2026-12-19)


### 新增

* **draw-preset:** 新增抽签短链配置存取接口 ([56f128e](https://github.com/VOD-Studio/violet/commit/56f128e590e8c437120dee92076735322839fb73))
* **lucky-draw:** 接入服务端短链分享功能 ([e7b4651](https://github.com/VOD-Studio/violet/commit/e7b465142b3aef2a52f0317e884e8fc97338e46f))
* **lucky-draw:** 支持服务端短链分享 ([513e395](https://github.com/VOD-Studio/violet/commit/513e395db075a4d763963c5b7a48757032e1c2aa))


### 修复

* **draw-preset:** 定时清理已过期的抽签短链预设 ([9626513](https://github.com/VOD-Studio/violet/commit/96265133870f9b66eca2f74dcb6d704c77751b5a))
* **lucky-draw:** 补齐 /draw 路由壳并收紧窄屏顶栏单行布局 ([73fbb1f](https://github.com/VOD-Studio/violet/commit/73fbb1f7029ba93425a6f68ffef10543e9771998))
* **lucky-draw:** 补齐匿名短链 CSRF 引导与失效兜底 ([cb936d2](https://github.com/VOD-Studio/violet/commit/cb936d2a4f5d4c278cf40f4a8fc9ba53d58b91e3))

## [2.34.9](https://github.com/VOD-Studio/violet/compare/v2.34.8...v2.34.9) (2026-12-19)


### 新增

* **lucky-draw:** 升级 WebGL2 视差翻面全息卡与全自动 3D 洗牌动画 ([3cf071a](https://github.com/VOD-Studio/violet/commit/3cf071a309ce8b4616b2ed80fcd6fee55e841516))
* **lucky-draw:** 升级真分层视差卡牌、3D 弧线抽卡与后台媒体配置 ([b3a9557](https://github.com/VOD-Studio/violet/commit/b3a9557a19982ea9347cfa187ebc899cba55e5e9))
* **lucky-draw:** 新增后台管理菜单并支持可控人数与防抖动布局 ([1f38b04](https://github.com/VOD-Studio/violet/commit/1f38b043e62bce62cb8438c75cedd160f0e51af5))
* **lucky-draw:** 新增撕卡包与 3D 视差全息抽卡风格 ([cc4fdac](https://github.com/VOD-Studio/violet/commit/cc4fdac28ad6735dc03e990e7f67293dfbc3c1fc))
* **lucky-draw:** 新增独立 8 人抽签页面 ([185278d](https://github.com/VOD-Studio/violet/commit/185278d5b1fb94036f476f0bec5f1317f05395e4))
* **lucky-draw:** 新增独立幸运抽签页面 ([596bdc6](https://github.com/VOD-Studio/violet/commit/596bdc62cf90db90586d21d11e7cadbf8c3c2fb3))
* **lucky-draw:** 统一 WebGL2 拆包翻卡舞台、重做 3D 回廊自动抽卡并优化底栏布局 ([b8dc4b1](https://github.com/VOD-Studio/violet/commit/b8dc4b1c72ea3b6ec2ed7a14ad33b6d67a77cf99))
* **lucky-draw:** 重构 WebGL2 真 3D 鼓胀铝箔盲包与撕口彩虹卡堆抽出物理 ([5819631](https://github.com/VOD-Studio/violet/commit/581963164af1e784ee23da7f411bc6dc9a735fcf))
* **lucky-draw:** 重构物理撕卡包与大模型 AI 娘图库并支持后台上传素材 ([d98ea55](https://github.com/VOD-Studio/violet/commit/d98ea557d19452f3f9256c509190a72f97244294))

## [2.34.8](https://github.com/VOD-Studio/violet/compare/v2.34.7...v2.34.8) (2026-12-15)


### 新增

* **resume-editor:** 支持技能自由语句编辑与雇佣形式不显示选项 ([d15f113](https://github.com/VOD-Studio/violet/commit/d15f113e22b9bf4b4e4efeda7775183693231ef0))
* **resume:** 优化简历跨页排版、专业技能陈述与编辑体验 ([c0551aa](https://github.com/VOD-Studio/violet/commit/c0551aaab0ab053a40fa3fafbd4fbdf2b8c409ed))
* **resume:** 支持专业技能要点陈述、项目链接移至标题行并取消雇佣形式默认全职 ([2802522](https://github.com/VOD-Studio/violet/commit/2802522de14b0e4f784066b40e98ed7faa7126f0))
* **resume:** 支持长项目与经历按要点跨页拆分 ([7cf5321](https://github.com/VOD-Studio/violet/commit/7cf5321dd757c774c40a533d9a935a30a2d5fa24))


### 修复

* **resume-editor:** 修复技能与语言分组名在左侧页边被截断 ([36f1992](https://github.com/VOD-Studio/violet/commit/36f199235b36dd61de309f5063575901bde4cdcb))

## [2.34.7](https://github.com/VOD-Studio/violet/compare/v2.34.6...v2.34.7) (2026-12-14)


### 修复

* **server:** 避免前置微缓存写入未压缩的冷流响应 ([68f4ff7](https://github.com/VOD-Studio/violet/commit/68f4ff7cb5994a7a05978a32ffbb113a31fb5d97))


### 性能优化

* **api:** 为公开只读接口增加内存单飞缓存与预压缩 ([3d008d4](https://github.com/VOD-Studio/violet/commit/3d008d44d5f07b1f0a18ff2ae73d233928665dc0))
* **deploy:** 启用静态预压缩、上游长连接与匿名微缓存 ([1edd1b7](https://github.com/VOD-Studio/violet/commit/1edd1b7dafc263791d0e2c5392570db539a05a48))
* **server:** 预压缩匿名 HTML 缓存并输出前置微缓存头 ([62b1ac8](https://github.com/VOD-Studio/violet/commit/62b1ac8dfea5ab305a754f2d64bf1fa5f1e93bb9))
* **web:** 自托管站点字体并消除外部阻塞加载 ([2ea7d46](https://github.com/VOD-Studio/violet/commit/2ea7d4633d8a89a34831883c054d43b20d5194e6))
* **web:** 预压缩静态产物、懒加载全局弹窗并精简文章脱水载荷 ([0573732](https://github.com/VOD-Studio/violet/commit/05737327a7eeac72038c31a73ce25746d986ce9c))
* 全链路提速（API/SSR 预压缩缓存、自托管字体与 Nginx 微缓存） ([faa672f](https://github.com/VOD-Studio/violet/commit/faa672f0267da3b354c39a9ea0304f3636341084))

## [2.34.6](https://github.com/VOD-Studio/violet/compare/v2.34.5...v2.34.6) (2026-12-14)


### 性能优化

* **post:** 裁剪文章非详情查询的正文大字段 ([ee1b3ff](https://github.com/VOD-Studio/violet/commit/ee1b3ff8552a50ea830b9c582ea185fdec69b7ef))
* **server:** 合并匿名 HTML 缓存的并发回源渲染 ([8a89fec](https://github.com/VOD-Studio/violet/commit/8a89fec6c68feef14fcfcac7915b87be264172cf))
* **server:** 扩展匿名 HTML 缓存覆盖公开页面 ([7881bd6](https://github.com/VOD-Studio/violet/commit/7881bd6b295f21f2f7dc832ead78969a7ef11d26))
* 优化公开文章列表查询并扩展首页 SSR 匿名缓存 ([7580a83](https://github.com/VOD-Studio/violet/commit/7580a830e9c997e82c7ba54658d299517e8cca2e))

## [2.34.5](https://github.com/VOD-Studio/violet/compare/v2.34.4...v2.34.5) (2026-12-14)


### 新增

* **chat:** 完善聊天链接卡片预览与视频点播 ([678c390](https://github.com/VOD-Studio/violet/commit/678c390dd26be050206ff0aa4cfcf81fe30d11fe))
* **chat:** 支持 B 站视频点播与知乎链接预览 ([34c8e93](https://github.com/VOD-Studio/violet/commit/34c8e936a463185471c0976371b0b6961f5fa35b))
* **linkpreview:** 解析 B 站视频分享与相关推荐 ([17a89b8](https://github.com/VOD-Studio/violet/commit/17a89b88d91f35c9a691f261a7d1d0a9c2e92079))


### 修复

* **chat:** 专用卡片缺少数据时保留可辨识的链接 ([1817394](https://github.com/VOD-Studio/violet/commit/1817394d95d784ac0b7f3465a49f540175624773))
* **chat:** 按发送者正文统一卡片气泡展示 ([aeb327b](https://github.com/VOD-Studio/violet/commit/aeb327ba639bc1b4e1dbc749d29756cc30bd432a))
* **chat:** 改用 primary-hover 修复 B 站卡片颜色检查 ([d7c20ad](https://github.com/VOD-Studio/violet/commit/d7c20ad971742308c3271362c056656500c6169a))
* **link-preview:** 合并分散轮询并按限流时间恢复查询 ([d3639f7](https://github.com/VOD-Studio/violet/commit/d3639f7e4474eb26d54c1bba577aa1f58bcc9268))
* **linkpreview:** 保留断流前读到的网页预览 ([0739a4a](https://github.com/VOD-Studio/violet/commit/0739a4adf48389702138f16eb051ec093f924853))
* **linkpreview:** 修复 B 站数据源静态检查告警 ([045d9cb](https://github.com/VOD-Studio/violet/commit/045d9cb365ed3ce6076960e68e03e127024d5d55))

## [2.34.4](https://github.com/VOD-Studio/violet/compare/v2.34.3...v2.34.4) (2026-12-13)


### 新增

* **chat:** 升级聊天联邦媒体交互并完善富媒体体验 ([0051dc1](https://github.com/VOD-Studio/violet/commit/0051dc15aed86b00314bcb9687cce93f93682502))
* **chat:** 升级适配 Kizuna v0.1.1 图片反应、头像与流式代理 ([44413f2](https://github.com/VOD-Studio/violet/commit/44413f29ae6585c35a8c58218467ae59bd86fed5))
* **chat:** 支持前端聊天视频发送播放与多图配文画廊渲染 ([202d0c4](https://github.com/VOD-Studio/violet/commit/202d0c465e2f22c464e98bc00b658ec77cb7e18d))
* **chat:** 支持可拼接表情包连续点选拼接与后台配置 ([92a53aa](https://github.com/VOD-Studio/violet/commit/92a53aaf82d7b5a91d86ebc38a5a958bfcac4947))
* **chat:** 支持聊天分享音乐弹窗与网易云单曲链接自动卡片 ([e502505](https://github.com/VOD-Studio/violet/commit/e50250521441b924088964e6c27a0cf469f5f853))
* **chat:** 支持聊天视频消息与联邦多图/视频同步 ([eb55436](https://github.com/VOD-Studio/violet/commit/eb55436caf20c4e31627bdcfef7fd776220a2e15))
* **emoji:** 支持可拼接行内表情元数据与联邦解析 ([a69d390](https://github.com/VOD-Studio/violet/commit/a69d39083236dd8cbfbb83652423d41db9b8e323))
* **emoji:** 支持渲染跨站独有图片表情反应 ([6051fd0](https://github.com/VOD-Studio/violet/commit/6051fd0dd755ed4695bb58f849811ebc2664ac9d))
* **emoji:** 新增前端可拼接表情领域判定与行内渲染 ([c9d0109](https://github.com/VOD-Studio/violet/commit/c9d0109c89ea7c8a665eeea459a52722333e3cee))
* **music:** 将公开歌单、单曲与搜索接口上提至实体层 ([5ca353c](https://github.com/VOD-Studio/violet/commit/5ca353c0864fe58d751976b6dcd8c02c197a64ef))
* **music:** 开放公开歌曲搜索接口供聊天分享检索 ([5afd6da](https://github.com/VOD-Studio/violet/commit/5afd6da9096db919219bb0a3d30c9ce8903fd329))


### 修复

* **chat:** 保留联邦视频配文中的行内表情媒体 ([94320aa](https://github.com/VOD-Studio/violet/commit/94320aae53ddfcd79439e408936d91dfbff4e6ea))
* **chat:** 修复当前会话最新消息可见时未读角标残留问题 ([2e0d19e](https://github.com/VOD-Studio/violet/commit/2e0d19e9bfb3cbb1eb4c2dd9e5745231716b5b83))
* **chat:** 修复推文卡片宽度与图文链接气泡布局 ([1bce449](https://github.com/VOD-Studio/violet/commit/1bce449856ffc9cfede46fe72411841c1c3a58c1))
* **chat:** 启动期缓存联邦反应表存在性避免热路径额外查询 ([a5f30bb](https://github.com/VOD-Studio/violet/commit/a5f30bb2c62fc78bb4ecc11941da94bc6d8aeba2))
* **linkpreview:** 补齐环境代理支持并缩短失败退避周期 ([0a1c5fd](https://github.com/VOD-Studio/violet/commit/0a1c5fd43ae9c56c0634002c52f8dbf89ab5b626))
* **openapi:** 补齐联邦媒体与头像 HEAD 路由契约 ([72e11d5](https://github.com/VOD-Studio/violet/commit/72e11d574118fb170a9fac9b0ef483214821b530))


### 重构

* **music-player:** 复用音乐实体层公开查询客户端 ([68c42ad](https://github.com/VOD-Studio/violet/commit/68c42ad3b3cfb6d757f3465df2acca03b25af627))

## [2.34.3](https://github.com/VOD-Studio/violet/compare/v2.34.2...v2.34.3) (2026-12-12)


### 新增

* **footer:** 站点页脚接入可配置域名备案展示 ([9fd32ea](https://github.com/VOD-Studio/violet/commit/9fd32ea32c44e8ac947e8fe1902fe39c763ab128))
* **settings:** 后台基础信息支持配置备案号并同步页脚展示 ([8ff969a](https://github.com/VOD-Studio/violet/commit/8ff969a1075ce749fd7fa0dbafa5d7657d92d67c))
* **settings:** 新增 ICP 与公安联网备案号配置字段 ([d73a0b5](https://github.com/VOD-Studio/violet/commit/d73a0b5a98571cc6ad586bd599af6c245e7a67e5))
* **site-footer:** 支持在页脚底行并排展示域名备案号 ([90f72e5](https://github.com/VOD-Studio/violet/commit/90f72e56b1a4ceb19c9fbcadbc8ef8a76c096907))


### 修复

* **settings:** 将表单占位符与前端测试中的备案号改为通用示例 ([7fa4250](https://github.com/VOD-Studio/violet/commit/7fa42501d48fb976193093092d0ed9d18fea1c0f))
* **settings:** 迁移默认留空站点备案号避免污染其他部署实例 ([cfd2206](https://github.com/VOD-Studio/violet/commit/cfd2206d6f92d1b5b5de31f7eb2df7c0c63b8328))

## [2.34.2](https://github.com/VOD-Studio/violet/compare/v2.34.1...v2.34.2) (2026-12-11)


### 新增

* **聊天:** 纯图消息无气泡展示，多图支持合并堆叠或按序单独发送
* **聊天:** 解锁导入本站的 B 站表情包，支持自定义表情与大表情点击即发及无气泡大图展示


### 修复

* **聊天:** 支持联邦聊天双向头像同步与同源代理读取
* **聊天:** 修复联邦自定义表情出站附带原始占位符文本及连发相同小表情仅解析一个的问题
* **聊天:** 修正联邦纯图消息残余转义文案、内联图片占位符被自动链接拆分及出站提及/回应回退文本异常
* **聊天:** 修复乐观发送消息时草稿 `@提及` 未渲染为显示名的问题
* **聊天:** 优化堆叠照片点击预览、翻页控制与连续拖拽交互，并修复编辑区删空残留换行节点的问题
* **表情:** 为内置默认表情增加命名空间前缀并统一查表优先级，隐藏表情选择器标签栏滚动条
* **链接预览:** 改用流式解析页面 `<head>` 并支持多 IP 拨号回退，修复 Bilibili 等站点预览抓取失败

## [2.34.1](https://github.com/VOD-Studio/violet/compare/v2.34.0...v2.34.1) (2026-12-11)


### 新增

* **chat:** 在后台复制机器人联邦地址 ([51fbed6](https://github.com/VOD-Studio/violet/commit/51fbed6ccd6112be8b577ae8bc352437eb920d9c))
* **chat:** 在聊天列表查看联邦地址 ([14b8b66](https://github.com/VOD-Studio/violet/commit/14b8b667daa94a49e771b311fb0a224a00b916aa))
* **chat:** 展示联邦成员的实时状态 ([35d8738](https://github.com/VOD-Studio/violet/commit/35d8738e6adc15710e744b4dfe8873b647434923))
* **chat:** 接入联邦图片消息 ([860d82f](https://github.com/VOD-Studio/violet/commit/860d82f5efcb705906a1034fc62c3f4e049f28ad))
* **chat:** 接入联邦拍一拍和投票 ([bb86965](https://github.com/VOD-Studio/violet/commit/bb86965a78d7a9bee48803f8461140ddca0df458))
* **chat:** 接入联邦输入与在线状态 ([1956bdc](https://github.com/VOD-Studio/violet/commit/1956bdc33a784c571ca0ce45c8908034f7a703f0))
* **chat:** 接通机器人的跨站邀请和收发 ([630e765](https://github.com/VOD-Studio/violet/commit/630e765fe6e4d49f73eb6e0fd07647c6ed137a1d))
* **chat:** 提供跨站拍一拍和投票入口 ([e054659](https://github.com/VOD-Studio/violet/commit/e054659dc9c4da06fa758b345fb4f64e7510ea1b))
* **chat:** 补齐 Kizuna 聊天联邦能力 ([cf0cc3f](https://github.com/VOD-Studio/violet/commit/cf0cc3fa955e204f6709bfa69e9ffe5ca9318d41))
* **chat:** 跨站同步自定义贴纸 ([7175a8b](https://github.com/VOD-Studio/violet/commit/7175a8bb4a15bef76e9d879785c9f8aa7c653758))


### 修复

* **chat:** 串行化联邦富交互发件箱游标写入 ([03799fa](https://github.com/VOD-Studio/violet/commit/03799fa862255dd2e6dd4f51dc13e03c1b078918))
* **chat:** 以独立卡片展示链接预览 ([03e294c](https://github.com/VOD-Studio/violet/commit/03e294c1f6004c444d38d6f4401f07d7076a9ce4))
* **chat:** 修复联邦接口的后端检查 ([512bd86](https://github.com/VOD-Studio/violet/commit/512bd86e789c6b2eefd1a84f9e53966de89d8ff7))
* **chat:** 关闭在线共享或隐身前撤回联邦租约 ([4ee0764](https://github.com/VOD-Studio/violet/commit/4ee076414568c204b50d0a041ee2bf259e738050))
* **chat:** 在正文显示跨站表情 ([f2c835d](https://github.com/VOD-Studio/violet/commit/f2c835da6d9f42a2190076948904c46b2cb99c66))
* **chat:** 按需加载拍一拍按钮 ([ad54cec](https://github.com/VOD-Studio/violet/commit/ad54cec6e930b7c9ee51c5592643c9cc9067b0a6))
* **chat:** 补齐联邦对端管理接口契约 ([b92bcd4](https://github.com/VOD-Studio/violet/commit/b92bcd44f52043b4e69c62a4f7808ae22af9e060))
* **chat:** 跨站传输消息表情图片 ([f2b39c8](https://github.com/VOD-Studio/violet/commit/f2b39c8ffd65d749e88ca9b18836c30c6fd7164e))


### 重构

* **chat:** 整理房间联邦设置布局 ([8db70ed](https://github.com/VOD-Studio/violet/commit/8db70ed9e2cadf6dfd3cde2b8836ba303437be82))

## [2.34.0](https://github.com/VOD-Studio/violet/compare/v2.33.0...v2.34.0) (2026-12-11)


### 新增

* **chat:** 增加聊天联邦管理界面 ([744c461](https://github.com/VOD-Studio/violet/commit/744c46109622b9be35d07c57257d8b337a20fb86))
* **chat:** 接入 Kizuna 聊天联邦 ([560af40](https://github.com/VOD-Studio/violet/commit/560af40605de92df97ac21a56652e8ab0a3e74be))
* **chat:** 接入 Kizuna 联邦适配器 ([a716289](https://github.com/VOD-Studio/violet/commit/a71628937cc028dd6fefc2f683120024582a8f9f))
* **deploy:** 随发布初始化 Kizuna 边车 ([e93e2da](https://github.com/VOD-Studio/violet/commit/e93e2dadd9a8f30cb499cfdcd5f14e3911d8f7b2))


### 修复

* **chat:** 同步已退群用户的联邦注销 ([189c9e1](https://github.com/VOD-Studio/violet/commit/189c9e1a285b33373c56913b22476673fe3f60f9))
* **chat:** 联邦撤回时清理素材引用 ([0ec9477](https://github.com/VOD-Studio/violet/commit/0ec947781946e3be2118d93f2dc5c57232a685fe))

## [2.33.0](https://github.com/VOD-Studio/violet/compare/v2.32.1...v2.33.0) (2026-12-08)


### 新增

* **admin-comments:** 重做双栏评论审核工作台 ([a4311dd](https://github.com/VOD-Studio/violet/commit/a4311dd05d125208d466c3bf08498365ce7b4fb8))
* **admin-comments:** 重做双栏评论审核工作台并接入内容风控 ([534c028](https://github.com/VOD-Studio/violet/commit/534c02866d1b1b022d56ff83663d029417de89d7))
* **admin-media:** 实现素材持有来源详情与孤儿候选预览 ([eee782a](https://github.com/VOD-Studio/violet/commit/eee782afb008e08407e4c55238c9736c5fd19ee9))
* **admin-moderation:** 新增后台内容风控管理页 ([ba53bc0](https://github.com/VOD-Studio/violet/commit/ba53bc0efdbd0026afa0b09e641125542f3b64c3))
* **comment:** 增强后台评论审核接口 ([6062b71](https://github.com/VOD-Studio/violet/commit/6062b71320a849c66c1cb3bd734a4712391848a2))
* **comment:** 扩展后台评论实体的风控命中与上下文类型 ([5169134](https://github.com/VOD-Studio/violet/commit/516913480a664aa16b516891a4826a61c0d9d183))
* **media:** 全站内容写入路径接入素材引用同步 ([579ff23](https://github.com/VOD-Studio/violet/commit/579ff23283279b666696556398543eff6b6efd9c))
* **media:** 建立全站素材引用登记与只读孤儿预览 ([508259a](https://github.com/VOD-Studio/violet/commit/508259a156c14c077c20dcb7e0880cf567f9fd8d))
* **media:** 建立素材引用登记模型与孤儿预览接口 ([730de6f](https://github.com/VOD-Studio/violet/commit/730de6ff3d47a83731efc554437cefcd383340f7))
* **media:** 扩展素材实体引用与用途字段类型 ([97819e2](https://github.com/VOD-Studio/violet/commit/97819e2109ed5cace58d22c3d9fca560e2f848f1))
* **moderation:** 实现站内内容风控引擎 ([9b22c6d](https://github.com/VOD-Studio/violet/commit/9b22c6da08cb22cec19705d1e81a4c9f0cdba0b3))


### 修复

* **media:** 修复素材引用核对并发覆盖与删除保护边界 ([3b897cd](https://github.com/VOD-Studio/violet/commit/3b897cdffaab1a244cad32d1b038852ab771119b))
* **media:** 去重 basename 候选索引中的重复文件 ID ([45d9fbb](https://github.com/VOD-Studio/violet/commit/45d9fbb75f485ebc3f121f1cad600bc33196280f))
* **media:** 将项目公告系列写入纳入引用同步事务 ([a440c6b](https://github.com/VOD-Studio/violet/commit/a440c6b1311076314f985fd4356d08fd28aaeb98))
* **media:** 补强核对快照并发一致性与删除前核对门槛 ([dda5140](https://github.com/VOD-Studio/violet/commit/dda51409cbacc8372e4558f32a33215c38794ccc))
* **moderation:** 加固跨实例热刷新启动链路 ([5db230d](https://github.com/VOD-Studio/violet/commit/5db230d324e24b6c4b177f20f5bc40f12d84c177))
* **moderation:** 启动时先确认订阅就绪再加载初始快照 ([9d349b2](https://github.com/VOD-Studio/violet/commit/9d349b248b1f80f5ec8db0cdb8d7162375dfb47c))


### 重构

* **moderation:** 将规则热刷新通知抽离为应用层端口 ([c81c886](https://github.com/VOD-Studio/violet/commit/c81c8867c6c056fc91ed5ed12662011ee609d696))

## [2.32.1](https://github.com/VOD-Studio/violet/compare/v2.32.0...v2.32.1) (2026-12-06)


### 修复

* **api:** 新增单飞 ensureCSRFToken 辅助函数 ([2918231](https://github.com/VOD-Studio/violet/commit/291823109fcf1e7f4c95f0900372e199f3f4fe5f))
* **resume-viewer:** 修正私密访问码门禁表单显示 ([87db53b](https://github.com/VOD-Studio/violet/commit/87db53b9a6f3ccbda0b24c1062fcb06e35376472))
* **resume:** 修复私密简历访问码门禁缺陷 ([ff9478b](https://github.com/VOD-Studio/violet/commit/ff9478bbb60dea512b7a4aaf2a31f42963436da1))
* **resume:** 校验分享访问码前补齐 CSRF 令牌 ([35a458a](https://github.com/VOD-Studio/violet/commit/35a458a84e357fd7bd4099d14d1de23080c25b9e))
* **ui:** 窄屏下等比收缩 InputOTP 格子 ([286fac0](https://github.com/VOD-Studio/violet/commit/286fac08cb1bd58f4e07806b6a4c9a49e046a454))


### 重构

* **link-preview:** 复用共享 ensureCSRFToken ([8ab0aec](https://github.com/VOD-Studio/violet/commit/8ab0aec94c79756435de4a6205c5bdd2bda5c31e))

## [2.32.0](https://github.com/VOD-Studio/violet/compare/v2.31.1...v2.32.0) (2026-12-06)


### 新增

* **admin-mcp:** 令牌列表支持随时查看明文凭据 ([da866ca](https://github.com/VOD-Studio/violet/commit/da866ca3ae6111a2030e0866b6910857c8475052))
* **api-token:** 支持 PAT 密文存储与按需查看 ([c39564d](https://github.com/VOD-Studio/violet/commit/c39564d407738a65861eba75b60203b03221d861))
* **mcp:** 完善 MCP 简历创建与令牌回看流程 ([bfa954b](https://github.com/VOD-Studio/violet/commit/bfa954bdeb322db657167c4707c72f9ed7e2a602))
* **mcp:** 简历服务新增 create_resume 工具 ([b28e1f9](https://github.com/VOD-Studio/violet/commit/b28e1f9d23023d59fcd145ff6cae8bfc8529997f))


### 修复

* **admin-mcp:** 清理查看令牌 mutation 缓存与竞态 ([72d23ca](https://github.com/VOD-Studio/violet/commit/72d23caa8de0a8f6b68367397a8e0091484710b6))
* **api-token:** 收紧密钥空白校验与领域不变式 ([2035c1b](https://github.com/VOD-Studio/violet/commit/2035c1b551efcbaf624b93da15e177070bf42d58))


### 重构

* **deploy:** 统一生产容器、数据卷与静态目录为 violet 命名 ([#888](https://github.com/VOD-Studio/violet/issues/888)) ([e63fc28](https://github.com/VOD-Studio/violet/commit/e63fc282b681be7894c9da67d6a4fc0ebcae616b))

## [2.31.1](https://github.com/VOD-Studio/violet/compare/v2.31.0...v2.31.1) (2026-12-04)


### 重构

* **api:** 统一后端 Go 模块名为 violet-api ([662a296](https://github.com/VOD-Studio/violet/commit/662a29637b7cd3527bb94d6e76d1ae611aee5133))
* **deploy:** 收口生产与 CI Compose 编排至 deploy/compose ([341f9dc](https://github.com/VOD-Studio/violet/commit/341f9dcdd6dde3f0f82620164677d7d90bbc8d3c))
* **dev:** 收口根目录开发启动脚本至 scripts/dev ([ee3d594](https://github.com/VOD-Studio/violet/commit/ee3d5948f2cd05e2ad1c65b2040b06fac2f0a90a))
* **dev:** 统一本地开发容器名为 violet 前缀 ([c04a585](https://github.com/VOD-Studio/violet/commit/c04a5856ce6be6d63b719194da4987ad2e52df93))
* **repo:** 统一 violet 命名与仓库目录结构 ([7299e22](https://github.com/VOD-Studio/violet/commit/7299e221eeefeea426f82c25a75fbec04d7bc5a6))
* **scripts:** 按职责将 CI 与部署脚本收口至子目录 ([3973d9e](https://github.com/VOD-Studio/violet/commit/3973d9ebe5fcd6918acf4d7ef1c431a5786dd429))
* **web:** 统一前端包名为 violet-web ([0ce3493](https://github.com/VOD-Studio/violet/commit/0ce3493839440d67169e03e0d48a4b7a49b8d810))

## [2.31.0](https://github.com/VOD-Studio/violet/compare/v2.30.0...v2.31.0) (2026-12-04)


### 新增

* **admin-mcp:** 接入简历 MCP 服务与 resumes:read/write 授权选项 ([225998a](https://github.com/VOD-Studio/violet/commit/225998a0184385ede428cf6dcb965f7546bfb44f))
* **mcp:** 新增独立简历 MCP 服务 violet-resumes 与 PAT 权限范围 ([37a6de2](https://github.com/VOD-Studio/violet/commit/37a6de277c6b150d82c9f46748bd3781801d9e19))
* **resume:** 实现个人简历核心模块 ([b45332b](https://github.com/VOD-Studio/violet/commit/b45332bfff2b6f057fe167696bf8f6df51857313))
* **resume:** 实现简历 PDF 导出与私密分享治理 ([123c191](https://github.com/VOD-Studio/violet/commit/123c191760c197c5fc0da4a1a2bfdb75a6226d04))
* **resume:** 新增独立简历 MCP 服务 ([0bb7fde](https://github.com/VOD-Studio/violet/commit/0bb7fde67b788795bfcfed0190b93310defdb98e))


### 修复

* **admin-layout:** 统一后台全局无衬线字体避免切换页面跳变 ([2fe3081](https://github.com/VOD-Studio/violet/commit/2fe308169386ee24d332df5c28eb1ee23506c845))
* **admin-resumes:** 适配成员详情短链脱敏预览字段 token_preview ([e7cd328](https://github.com/VOD-Studio/violet/commit/e7cd32817929af770a5f563897ca6e54a78864b2))
* **mcp:** 为简历 MCP 全部工具与 Prompt 强制校验 resume:self 实时权限 ([8bdbf04](https://github.com/VOD-Studio/violet/commit/8bdbf0483c362ca6ec789215570b63fcb1b4b1df))
* **resume:** 修复下架事务回滚、管理端令牌脱敏与多字节访问码哈希 ([3df5281](https://github.com/VOD-Studio/violet/commit/3df5281eb796a2a55288a9a01ef97872f7cb8d29))
* **resume:** 补齐简历弹窗 DialogBody 并将斜杠菜单改为 Combobox ([fe677bc](https://github.com/VOD-Studio/violet/commit/fe677bc3ec1e36b30e213429f05481ec4487d2df))
* **resume:** 隔离 PDF 私有缓存目录并调大渲染请求体上限 ([c860c13](https://github.com/VOD-Studio/violet/commit/c860c1338c0d46abfd665891f2fd16f9c99a13ec))

## [2.30.0](https://github.com/VOD-Studio/violet/compare/v2.29.2...v2.30.0) (2026-12-04)


### 新增

* **admin-posts:** 后台文章清单与写作工作台 ([2f6f65d](https://github.com/VOD-Studio/violet/commit/2f6f65d01c73a606c0ffcfd597d8b780f041b6d6))
* **series:** 支持原子转移章节到目标书根 ([bc11c37](https://github.com/VOD-Studio/violet/commit/bc11c373e851b5311b9ea164607fe3ebb19e680d))


### 修复

* **admin-posts:** 用语义颜色表达文章状态 ([83f67d4](https://github.com/VOD-Studio/violet/commit/83f67d40ed5af6a2afc043bfe556f1153c12fca7))
* **editor:** 恢复画布内的正文导入入口 ([8e4b7a4](https://github.com/VOD-Studio/violet/commit/8e4b7a45c71d7660689ffdb5c8df32aebd837d43))
* **post-editor:** 切换所属系列时保留原章节归属 ([ce98b2d](https://github.com/VOD-Studio/violet/commit/ce98b2dad0dcb48427cd19c766cf48319c257d67))
* **post:** 将全书章序限定在后台文章读取 ([a339d71](https://github.com/VOD-Studio/violet/commit/a339d715489eddbca179e1a5c5d08cc5c72b41fb))
* **post:** 让后台文章清单按 slug 检索 ([0836ab4](https://github.com/VOD-Studio/violet/commit/0836ab43a6eedf5b915f014ac371a37ebd8acfaa))

## [2.29.2](https://github.com/VOD-Studio/violet/compare/v2.29.1...v2.29.2) (2026-12-01)


### 修复

* **deploy:** 提升生产镜像拉取稳定性 ([3ac171f](https://github.com/VOD-Studio/violet/commit/3ac171f4c0f39f38a412790d27581c3ad38815dc))


### 性能优化

* **web:** 优化运行时镜像分层缓存 ([474178e](https://github.com/VOD-Studio/violet/commit/474178ede814705711f473b2a2007dd77df9b0a3))

## [2.29.1](https://github.com/VOD-Studio/violet/compare/v2.29.0...v2.29.1) (2026-12-01)


### 新增

* **admin-layout:** 按权限串起后台双轨导航 ([9902898](https://github.com/VOD-Studio/violet/commit/9902898605b8f1b094717f501c3b56e9dd4d7da9)), closes [#829](https://github.com/VOD-Studio/violet/issues/829)
* **admin-posts:** 在文章清单和编辑器管理定时发布 ([1fd601c](https://github.com/VOD-Studio/violet/commit/1fd601c1fbceeae1db034cd0ac47706a655691cf))
* **admin-posts:** 支持批量导入 Markdown 草稿 ([b53ec0e](https://github.com/VOD-Studio/violet/commit/b53ec0e12028c4c46592da4b9a28d011a1188848))
* **admin-settings:** 在基础设置编辑浏览目标 ([bb44273](https://github.com/VOD-Studio/violet/commit/bb44273feaf5d950bee4622eb9e2bfc7b7bb2996))
* **admin-stats:** 为概览操作和图表补上悬停反馈 ([5f3944e](https://github.com/VOD-Studio/violet/commit/5f3944e2a88c91eaaf2e77061ad1177db4cd8eef))
* **admin-stats:** 在概览和侧栏展示本周发布日程 ([b5bd284](https://github.com/VOD-Studio/violet/commit/b5bd284d0235896919dc35f529334d8d40321de7))
* **admin-stats:** 按已发布画板实现后台概览 ([c95e792](https://github.com/VOD-Studio/violet/commit/c95e792f21855edeed3b2a76202c7fd89bb54402))
* **admin-stats:** 隔离后台导航统计缓存 ([2dfc4a7](https://github.com/VOD-Studio/violet/commit/2dfc4a7f9916d62ec1470d9021dee0447aa53540))
* **admin-subscriptions:** 支持失败订阅筛选书签 ([2d5d320](https://github.com/VOD-Studio/violet/commit/2d5d320ad7f942276f42f4d53d373c70ab0004f2))
* **admin:** 串起后台内容管理与发布流程 ([50c10c3](https://github.com/VOD-Studio/violet/commit/50c10c3cad4acc721c1ebfbd4042b3cca43675d1))
* **list-highlight:** 让持久选中独立于指针与键盘激活 ([a915ba5](https://github.com/VOD-Studio/violet/commit/a915ba5e96d45928d1970ccd4aa04390f2432449))
* **posts:** 原子导入 Markdown 文章草稿 ([59f09ab](https://github.com/VOD-Studio/violet/commit/59f09ab111657b61b948daa389c559c744d04c9e))
* **posts:** 支持按计划时间发布文章 ([f1955d4](https://github.com/VOD-Studio/violet/commit/f1955d436a4f30074a8b1f4c54a7a039772ce5f7))
* **post:** 提供后台文章排期查询 ([d7dd4d2](https://github.com/VOD-Studio/violet/commit/d7dd4d23b468e9e229d104b8a17c8e326aac7960))
* **settings:** 持久化可选的浏览里程碑 ([a038410](https://github.com/VOD-Studio/violet/commit/a03841062c6807ba3289850ef510911a15c3e8c8))
* **stats:** 按资源权限读取后台导航指标 ([2cb157d](https://github.com/VOD-Studio/violet/commit/2cb157d748edd15c1bd0e038c31404a099d14934))
* **stats:** 聚合后台概览的真实日统计 ([61ca581](https://github.com/VOD-Studio/violet/commit/61ca581d0f425fad0b3cd9fa409038e4b7b7e66b))
* **subscription:** 按连续抓取失败筛选订阅 ([ab31ced](https://github.com/VOD-Studio/violet/commit/ab31ced53b376b916463021c9c9b0fe69becf34c))
* **system:** 记录后台概览的真实 HTTP 延迟 ([18bd9bc](https://github.com/VOD-Studio/violet/commit/18bd9bc3c4342e0d31114a16051081cf83408c05))


### 修复

* **admin-layout:** 补齐侧栏开合与悬停动效 ([061e9b8](https://github.com/VOD-Studio/violet/commit/061e9b8afdfea349d323e98cfd88810a269eb4db))
* **admin-layout:** 让概览内容在滚动时从顶栏下方渐隐 ([7e2cb59](https://github.com/VOD-Studio/violet/commit/7e2cb59a2e60e2bbb4dfe1d01e7b537a612ff61e))
* **admin-navigation:** 切换菜单时保留展开状态与滚动位置 ([4f16baa](https://github.com/VOD-Studio/violet/commit/4f16baab6fa3c7fbdb25f252712b7f644af6f85f))
* **admin-navigation:** 悬停其他栏目时保留当前页标记 ([f28b520](https://github.com/VOD-Studio/violet/commit/f28b520534f27a8c61829e7123074232e36ddd6f))
* **admin-navigation:** 拉开相邻菜单项的高亮间距 ([8b55f4f](https://github.com/VOD-Studio/violet/commit/8b55f4fe2ba0ee81b4b101af033caec63e6c0ee5))
* **admin-navigation:** 让概览一次激活直达后台首页 ([224f25d](https://github.com/VOD-Studio/violet/commit/224f25db4b87aa51a0b4bdca4d4d2ad52db84995))
* **admin-posts:** 允许仅有创建权限的作者导入 Markdown ([409c0dd](https://github.com/VOD-Studio/violet/commit/409c0dd024826d0593ee2eb9549bef3f9eeb9abe))
* **admin-stats:** 区分发布日程的今天和选中日期 ([3632138](https://github.com/VOD-Studio/violet/commit/363213800027c869f5bbedb67a4f165817c136b9))
* **admin-stats:** 用扇区和日期游标表达图表焦点 ([b3b16f7](https://github.com/VOD-Studio/violet/commit/b3b16f7e3025595a94747350101fda5ba06f0fa4))
* **admin-stats:** 让待处理入口只在图标内提示跳转 ([91bb253](https://github.com/VOD-Studio/violet/commit/91bb25311b2611eaacac5cfa8e5d7ee6014dec1b))
* **admin-stats:** 让稀疏趋势的相邻气泡清晰可辨 ([192aa11](https://github.com/VOD-Studio/violet/commit/192aa1139a2f6c70d795a27ff39797df0d1c3879))
* **count-up:** 从当前读数继续过渡动画 ([b68637c](https://github.com/VOD-Studio/violet/commit/b68637c7f10d69d0738c4fc186f1bfacdecc79fb))
* **dev-mixed:** 在 IPv4 回环地址顺延前端端口 ([#826](https://github.com/VOD-Studio/violet/issues/826)) ([58b4df9](https://github.com/VOD-Studio/violet/commit/58b4df9d90fab1f01a1f1137f562e6a7282adc96))
* **dev-mixed:** 随前端启动同步后端源码 ([3ce223e](https://github.com/VOD-Studio/violet/commit/3ce223ee92bf3961f3373c70183e5581eab300ac))
* **list-highlight:** 保留跨分隔线的滑动起点 ([c02a770](https://github.com/VOD-Studio/violet/commit/c02a7708c480857f7a250e887f8f3b94059c5237))
* **list-highlight:** 对齐旋转浮层内当前行的高亮底色 ([df95d2e](https://github.com/VOD-Studio/violet/commit/df95d2ed375d87eb459805b13b47dd1bc25ed322))
* **list-highlight:** 让选中底色从上一项滑至新项 ([7052a57](https://github.com/VOD-Studio/violet/commit/7052a575c069ed8a9f06fc7e51e23a189ee46d12))
* **posts:** 为未公开文章返回页面 404 ([cdbb50f](https://github.com/VOD-Studio/violet/commit/cdbb50f1822d55922064ad3758223cfeef48dffe))
* **post:** 修正删除鉴权与日程测试的静态检查 ([47f6c47](https://github.com/VOD-Studio/violet/commit/47f6c4769b95e374610256027939e8d9b7253cbd))


### 性能优化

* **posts:** 在服务端生成导入草稿的编辑正文 ([33f7c91](https://github.com/VOD-Studio/violet/commit/33f7c9151d92d0f5f5bfea3a2ba800e877b515e8))


### 重构

* **admin-posts:** 按职责拆分 Markdown 草稿导入 ([ad61022](https://github.com/VOD-Studio/violet/commit/ad6102246c0cb8dae387b4a1e433afbceceab2e1))
* **media:** 在实体层提供分片上传 ([ad935a1](https://github.com/VOD-Studio/violet/commit/ad935a1fc0d2591684d4e3fcde672a723d7f0e66))
* **series:** 共享后台系列查询根键 ([82d993c](https://github.com/VOD-Studio/violet/commit/82d993c37c23344db134d0c364592971670c4211))
* **shared:** 将浏览器文件工具移至公共层 ([1500b30](https://github.com/VOD-Studio/violet/commit/1500b30d96f60a2eeca826e539bb0b06adb0697f))
* **upload:** 将上传调用方切换到媒体实体 ([9972139](https://github.com/VOD-Studio/violet/commit/9972139f7e37c60ce0fe43cba538466a920a63cb))

## [2.29.0](https://github.com/VOD-Studio/violet/compare/v2.28.0...v2.29.0) (2026-11-20)


### 新增

* **about:** 按画板呈现花园生长图 ([aeeb2fa](https://github.com/VOD-Studio/violet/commit/aeeb2faca808347870f5d1de2ec6a1f1ff7f2df2)), closes [#767](https://github.com/VOD-Studio/violet/issues/767)
* **journal:** 提供同源的花园生长历史 ([0a8ad33](https://github.com/VOD-Studio/violet/commit/0a8ad33ae68a1e5a6b738cda2b4114a584eba674)), closes [#767](https://github.com/VOD-Studio/violet/issues/767)


### 修复

* **about:** 按设计稿展开花园生长图 ([2bf72aa](https://github.com/VOD-Studio/violet/commit/2bf72aa2eb486d1b8f60b0087146ee8c7a8e21f6))
* **auth:** 按设计稿调整登录双栏 ([5112202](https://github.com/VOD-Studio/violet/commit/5112202cb2d556c60799a388788580250822953f))
* **friends:** 对齐友链页头与交换区域 ([2cbdfa7](https://github.com/VOD-Studio/violet/commit/2cbdfa7d9b04995594ac71071ec97605a3bb1e16))
* **galleries:** 对齐精选图集的页头留白 ([5b36036](https://github.com/VOD-Studio/violet/commit/5b360368f3579cf48e55f1a7dfec285e6aec79c1))
* **journal:** 只展示已发布的手写手记 ([bd67666](https://github.com/VOD-Studio/violet/commit/bd67666992bb751f83f4cc1bd46ad661b93947d7))
* **journal:** 对齐手记页头与时间线 ([07ef960](https://github.com/VOD-Studio/violet/commit/07ef960fd1687a69dbff1adc9bafac49c921983e))
* **profile:** 对齐公开主页横幅与统计区 ([c323193](https://github.com/VOD-Studio/violet/commit/c3231935ecf11ec7540abe589f1491a130a6cf0e))
* **projects:** 恢复项目总览封面与路线图层级 ([4c89400](https://github.com/VOD-Studio/violet/commit/4c89400120156a493427bbf14708aeae44bd5a61))
* **site:** 对齐站点页面设计稿 ([15ab326](https://github.com/VOD-Studio/violet/commit/15ab32677cc302891d5c20fb5a780e184a98383e))

## [2.28.0](https://github.com/VOD-Studio/violet/compare/v2.27.0...v2.28.0) (2026-11-19)


### 新增

* **about:** 展示花园的真实站点资料 ([4924fe9](https://github.com/VOD-Studio/violet/commit/4924fe9ba5a0b9035aabc4d4a3c60e070130c353))
* **auth:** 统一注册登录与账号设置入口 ([74ab634](https://github.com/VOD-Studio/violet/commit/74ab63478af0e7341bff6544ee3cbfcdee33225d))
* **disclosure:** 提供展开状态回调 ([bf4aec9](https://github.com/VOD-Studio/violet/commit/bf4aec93b06fb97fbfeaf0417c00e033f5597555))
* **email:** 重做邮箱验证码邮件 ([3c6c443](https://github.com/VOD-Studio/violet/commit/3c6c443c6ecf1f3ef9a13951ff81386a3c8bbd6f))
* **friendlink:** 维护公开友链的订阅状态 ([8ec2e8d](https://github.com/VOD-Studio/violet/commit/8ec2e8d715414d1455a487b8bd1575b1be5fe9a1))
* **friendlink:** 重做友链列表和申请区 ([413c804](https://github.com/VOD-Studio/violet/commit/413c80499b59462d75c9396a6b3e471e0e02efae))
* **gallery:** 共用相册封面布局与公开读模型 ([bcd1a07](https://github.com/VOD-Studio/violet/commit/bcd1a0749ad47f3a10a1a9d8052817bd53d1c2c8))
* **gallery:** 改版图集发现与编辑预览 ([aecaada](https://github.com/VOD-Studio/violet/commit/aecaadafc26f784b937070cda1474a2022f07ccb))
* **gallery:** 补齐公开图集统计与地点 ([c06d3cf](https://github.com/VOD-Studio/violet/commit/c06d3cf0784bd0a212ced0cb0a07ea00290eabdf))
* **journal:** 同步公开仓库进展 ([f8561ad](https://github.com/VOD-Studio/violet/commit/f8561ad5afd602f5d459c55de829ab40f4215544))
* **journal:** 在时间线展示仓库进展 ([31631ba](https://github.com/VOD-Studio/violet/commit/31631ba6f23760bec1195db1da1fe41223793ece))
* **journal:** 展示公开仓库进展手记 ([fe2b66d](https://github.com/VOD-Studio/violet/commit/fe2b66dc43be7d0457f16e910fd7dc29b8d3026f))
* **notes:** 按画板实现手写手记时间线 ([a666d51](https://github.com/VOD-Studio/violet/commit/a666d51cd3419cba5659166519205644539fb11d))
* **notes:** 按画板实现手写手记时间线 ([2e0cf4e](https://github.com/VOD-Studio/violet/commit/2e0cf4e8d573111257022c4ec7dc84617e964696))
* **notes:** 支持手记分类和项目关联 ([773f781](https://github.com/VOD-Studio/violet/commit/773f7815a2a7f6f045e1770fd34b2feca63cc705))
* **profile:** 提供公开活动档案 ([6b9866f](https://github.com/VOD-Studio/violet/commit/6b9866f3205771735cf42f89526163f14f258c68))
* **profile:** 改版公开个人主页 ([60fb667](https://github.com/VOD-Studio/violet/commit/60fb66705dc7ed40e090fddb20ab58c446bed065))
* **projects:** 按画板改版项目总览 ([0fbdd0a](https://github.com/VOD-Studio/violet/commit/0fbdd0aeb4eed4bbeef09123f98b4be4157a143f))
* **projects:** 按画板改版项目总览 ([4c3256f](https://github.com/VOD-Studio/violet/commit/4c3256f1dcce1802819fc5fe315d37b435640f65))
* **project:** 提供公开项目总览数据 ([b29ba78](https://github.com/VOD-Studio/violet/commit/b29ba78669986ef15888c3a57eb5a5a77e5d32eb))
* **routes:** 迁移公开文档与人设入口 ([0fd2d6a](https://github.com/VOD-Studio/violet/commit/0fd2d6aa16ae416c72ce688d5167174bb0e8478b))
* **site:** 交付公开页面与账号流程改版 ([306e666](https://github.com/VOD-Studio/violet/commit/306e6660bdd2a8381d91d3d58d30b4f739dc4818))


### 修复

* **auth:** 允许待验证注册安全更正邮箱 ([5fa362e](https://github.com/VOD-Studio/violet/commit/5fa362e45ac4c9f03af45d2ae0bc7579d45d054e))
* **auth:** 只公布已配置的登录提供方 ([4c72e8a](https://github.com/VOD-Studio/violet/commit/4c72e8a689a84f353e19a77ba914bb0e936668fe))
* **ci:** 修复后端镜像依赖下载超时 ([06bae7e](https://github.com/VOD-Studio/violet/commit/06bae7e860a22e3b7c7db5e486b06be0bc9e7310))
* **customemoji:** 隔离全站右键菜单的定位状态 ([87673cf](https://github.com/VOD-Studio/violet/commit/87673cf084560941d6812febc6fe877fb601f7b8))
* **deferred-content:** 避免首屏水合期间重复启用 ([a3be03f](https://github.com/VOD-Studio/violet/commit/a3be03fc40520b4e9cd437ec02c64cf49d2c4f14))
* **gallery:** 复用相册封面的语义软阴影 ([325c188](https://github.com/VOD-Studio/violet/commit/325c188e917090d06c308892120c6b1bc5dea066))
* **journal:** 保留展开提交的聚焦环 ([e060c82](https://github.com/VOD-Studio/violet/commit/e060c820559fef84ecac91a60f5dd783aab1aa48))
* **migrations:** 消除注册与手记迁移编号冲突 ([787f2e4](https://github.com/VOD-Studio/violet/commit/787f2e44fe760ba41647addefd35b3b5b1586f1c))
* **publicprofile:** 修复带图评论动态读取 ([32b489e](https://github.com/VOD-Studio/violet/commit/32b489ed862f1815202e8e5ce50da72bb361b302))
* **publicprofile:** 隐藏不可见推文的评论动态 ([4c272a2](https://github.com/VOD-Studio/violet/commit/4c272a216a394121d37bfee8e3b808f584f15ac4))
* **register:** 继续原注册流程更正邮箱 ([52a3422](https://github.com/VOD-Studio/violet/commit/52a34224c3bed8002858548b2ff214797f59cb9b))
* **roadmap:** 卡片接管后再启用详情按钮 ([765a720](https://github.com/VOD-Studio/violet/commit/765a7202d1dc82c082598f83a2c579c64df7c2d8))


### 重构

* **projects:** 上提公开项目查询 ([1748179](https://github.com/VOD-Studio/violet/commit/174817963c58b06ea87c77a3b284d6a55073c213))

## [2.27.0](https://github.com/VOD-Studio/violet/compare/v2.26.1...v2.27.0) (2026-11-18)


### 新增

* **tweets:** 增加快捷发布入口 ([78df164](https://github.com/VOD-Studio/violet/commit/78df16443c942f2deae00062fa8d6de6351ac2b4))
* **tweets:** 按画板改版推文时间线 ([57d7ec8](https://github.com/VOD-Studio/violet/commit/57d7ec852d121421dc58bb64f5395de93dd25acf))
* **tweets:** 按画板改版推文浏览 ([984d5d0](https://github.com/VOD-Studio/violet/commit/984d5d0394f205dbaa8c97eaf9dc6500c93affe5))
* **tweets:** 按画板改版推文详情 ([bf9c4a5](https://github.com/VOD-Studio/violet/commit/bf9c4a5c6f5fefd9f66e013a9e7f470285631020))
* **tweet:** 提供公开时间线筛选与发现数据 ([6fbe81a](https://github.com/VOD-Studio/violet/commit/6fbe81af17bfdfee0b6da28666b8c9bedd337ee9))
* **tweet:** 提供推文详情侧栏数据 ([d761a02](https://github.com/VOD-Studio/violet/commit/d761a025afea2ced34299525e3745819b5e1eb8f))


### 修复

* **auth:** 区分主动登录与重新登录提示 ([14ca936](https://github.com/VOD-Studio/violet/commit/14ca9363ca1b385d5c299b7777d90a52f6e6d49f))
* **share-tweet:** 前往登录时关闭分享弹窗 ([335deda](https://github.com/VOD-Studio/violet/commit/335dedac2fcb073c0b31215da51622aa7ca63adf))
* **timeline:** 登录转换后刷新推文点赞 ([c38b673](https://github.com/VOD-Studio/violet/commit/c38b67345d2f4247ccbf3182c7ada6b315a8c70e))
* **tweet-card:** 取消推文点赞缩放 ([4619162](https://github.com/VOD-Studio/violet/commit/4619162ebb3fd151ab71eb2a68ad33f79be0d691))
* **tweets:** 分离详情页双栏滚动 ([fe1c169](https://github.com/VOD-Studio/violet/commit/fe1c16928030adac5b9289a6827fe6fb07a9239b))
* **tweets:** 复用首页爱心点赞反馈 ([1cdf2d7](https://github.com/VOD-Studio/violet/commit/1cdf2d704c306197f13812375a95c28bf3e70a09))
* **tweets:** 恢复推文详情整页滚动 ([9294c27](https://github.com/VOD-Studio/violet/commit/9294c27139891a6e7faa4b7ca3bfd48d20c29225))
* **tweets:** 拉开正文与发布工具栏间距 ([ac1d6dc](https://github.com/VOD-Studio/violet/commit/ac1d6dc2e3db6982c5328fc8ea604360b248c398))
* **tweet:** 限定推文回复的楼层范围 ([293bb69](https://github.com/VOD-Studio/violet/commit/293bb69dfc10c4a9ce66efe241afa97766f15b71))


### 重构

* **affection-heart:** 分离爱心回弹与粒子反馈 ([9e7babf](https://github.com/VOD-Studio/violet/commit/9e7babf665c3eab81942141b02547b9344fe8ebd))
* **affection-heart:** 提供共用印记爱心 ([403fe69](https://github.com/VOD-Studio/violet/commit/403fe69523b1c2aa34a97c8dbe3136db2b379307))
* **affection-heart:** 提取首页印记爱心 ([f52ccad](https://github.com/VOD-Studio/violet/commit/f52ccadd0b56cfb68ed42a35069749aeaed7c3c2))
* **share-tweet:** 提供分享弹窗状态 ([fcac855](https://github.com/VOD-Studio/violet/commit/fcac8555286bb58637436cca040f2cff135b4e3e))
* **tweet:** 提供时间线实体契约 ([0e15964](https://github.com/VOD-Studio/violet/commit/0e15964fa0eb6d2b5e5d82fb45053237f3e95bbc))
* **tweet:** 提供详情和评论回应的缓存前缀 ([50adc90](https://github.com/VOD-Studio/violet/commit/50adc90a4136ff61ff1debc3a9e90db0d7d99cd3))

## [2.26.1](https://github.com/VOD-Studio/violet/compare/v2.26.0...v2.26.1) (2026-11-17)


### 新增

* **admin-posts:** 完善表格内文章管理 ([e5cfbca](https://github.com/VOD-Studio/violet/commit/e5cfbca01bb4aee2d5a4989304b2a51b970d39a6))
* **chat:** 将消息链接解析为既有卡片 ([4405c29](https://github.com/VOD-Studio/violet/commit/4405c29d205e88c70173a97c182104e88c935ef1))
* **github:** 提供公开仓库只读查询 ([9ffc25b](https://github.com/VOD-Studio/violet/commit/9ffc25bc1d69547bf1d06127b00342cccae4dc2b))
* **link-card:** 提供统一骨架加载状态 ([10c9164](https://github.com/VOD-Studio/violet/commit/10c916498eb6aca2eed2b3bae747e841539ec85c))
* **link-preview:** 提供统一的紧凑预览形态 ([2c47920](https://github.com/VOD-Studio/violet/commit/2c47920cdf706d3e881dfe18be23fcb22d18ec77))
* **post:** 提供文章浏览记录分页查询 ([2c4f903](https://github.com/VOD-Studio/violet/commit/2c4f9035d348c4c980288a36bd47717f72c6a2f6))
* **post:** 支持持久化文章排序 ([dc81926](https://github.com/VOD-Studio/violet/commit/dc819261e7956969755b0aaf45b922e71faa0b95))
* **table:** 支持真实表格行内拖拽排序 ([5aa00be](https://github.com/VOD-Studio/violet/commit/5aa00beb8dedfd0a07302bdd761384c015932ca0))
* **theme:** 提供点赞情感色语义变量 ([4e9ea48](https://github.com/VOD-Studio/violet/commit/4e9ea4827bd5ca58263dff4639ba8520e98e3d25))
* **tweet:** 提供外部推文只读解析 ([66f96b8](https://github.com/VOD-Studio/violet/commit/66f96b82e5ef0258bdb78f6a271640a42cd6b78c))
* **tweet:** 提供外部推文实体查询 ([323ad44](https://github.com/VOD-Studio/violet/commit/323ad44471cef2849fa8e82938356bb8e2e1f0e1))


### 修复

* **chat:** 发送失败显示紧凑提示与重试 ([126120a](https://github.com/VOD-Studio/violet/commit/126120a73b1aa2c78a67b575c3808c9d343c0a09))
* **chat:** 发送者名字移到气泡外 ([8fcba73](https://github.com/VOD-Studio/violet/commit/8fcba73babeae35fb6b19e178d65da26de8deeff))
* **chat:** 统一紧凑链接预览呈现 ([b9610cc](https://github.com/VOD-Studio/violet/commit/b9610ccc72a9f4299a60d41c4eaee27644ce0699))
* **chat:** 补全图片表情的灯箱开合 ([b031167](https://github.com/VOD-Studio/violet/commit/b03116779d36d2304d39d6fcd7e41cf26cb12d6b))
* **chat:** 补齐发送失败提示的上下文 ([943156e](https://github.com/VOD-Studio/violet/commit/943156ed5700b9f5d1a7af848774a2487628db76))
* **chat:** 输入提示不再引起布局抖动 ([6e5d9c1](https://github.com/VOD-Studio/violet/commit/6e5d9c177eaf4d183ce6d55bb26d2c24d7e03317))
* **home:** 恢复印记爱心的点击反馈 ([f627f3f](https://github.com/VOD-Studio/violet/commit/f627f3f7a7df2ab0586126aca5bfb3fe6df89aad))
* **image-preview:** 区分滚轮关闭与滚轮缩放 ([6c3efa7](https://github.com/VOD-Studio/violet/commit/6c3efa70b37258b130d4e8f133deab617bc19546))
* **image-preview:** 显示完整缩略图列表 ([6ac210f](https://github.com/VOD-Studio/violet/commit/6ac210f9beb4e0ba908302ec0f9a896f38c88ccf))
* **posts:** 修复博客瀑布流分列失衡 ([97ee405](https://github.com/VOD-Studio/violet/commit/97ee4058b0dd8332c86dcc4b70aae95b50079f9d))
* **posts:** 恢复博客封面悬停放大 ([ad9c101](https://github.com/VOD-Studio/violet/commit/ad9c101e0592d06a3a14ffeb3ffa75fa35986add))
* **site-navbar:** 修复无选中项时收起文字重叠 ([56f4399](https://github.com/VOD-Studio/violet/commit/56f43990666061ab6b28bac73096e882ab680e30))
* **site:** 站点导航与文章管理批次修复 ([d809177](https://github.com/VOD-Studio/violet/commit/d809177d0cd5bd30f9b38a4e9e7aa3f097265da1))
* **tabs:** 修复亚像素底线撑出滚动条 ([38a74b6](https://github.com/VOD-Studio/violet/commit/38a74b6c5d95e3305829bfccba9826ecaa583c9d))
* **tweet:** 隔离只读原文解析的限流额度 ([7f64a88](https://github.com/VOD-Studio/violet/commit/7f64a88b801013d3e96a420ed47f9a6ffc126973))


### 重构

* **github:** 仓库查询上提为共享实体 ([910c6aa](https://github.com/VOD-Studio/violet/commit/910c6aa94786b18eb1a6f44c558bcd97d41a337a))
* **ui:** 统一业务组件内局部回调 ([d9203a7](https://github.com/VOD-Studio/violet/commit/d9203a74718e1c3c3b38f79fd3ae3097a8712cc8))
* **ui:** 统一站点公共组件内局部回调 ([43fcc12](https://github.com/VOD-Studio/violet/commit/43fcc12cf3488a972c6d41c77e6028524a44211c))
* **ui:** 统一组件内局部回调为箭头函数 ([2375bb3](https://github.com/VOD-Studio/violet/commit/2375bb38fb9ee58cd9778c06abd06b7a53ac36fa))
* **ui:** 表格行拖拽复用共享排序控制 ([78c8b75](https://github.com/VOD-Studio/violet/commit/78c8b759befa6ac1aa7465483b75d857f5f6d2ca))

## [2.26.0](https://github.com/VOD-Studio/violet/compare/v2.25.1...v2.26.0) (2026-11-16)


### 新增

* **chatappearance:** 接受基础气泡主题目录 ([9834543](https://github.com/VOD-Studio/violet/commit/9834543af4786b0999ea08a7aaa4390d57f10623))
* **chat:** Bot 增加角色简介字段 ([7ec70d4](https://github.com/VOD-Studio/violet/commit/7ec70d4e89dc988e7b9bfc2d65471612a23079f2))
* **chat:** 会话头部显示在线人数与在场角色 ([dd52f4f](https://github.com/VOD-Studio/violet/commit/dd52f4f4f13ccb19d432dc2716d88fd54a9e5e6e))
* **chat:** 会话行以 # 标注群聊并标出角色 ([a531e6b](https://github.com/VOD-Studio/violet/commit/a531e6bbdfc2a77f1c4060652e38c7b04c83a966))
* **chat:** 会话详情分区展示在场的角色 ([8ddfa87](https://github.com/VOD-Studio/violet/commit/8ddfa8791953dba548cfaeb9c7715381db5bdb8b))
* **chat:** 会话详情成员区按画板补齐 ([eff3fc6](https://github.com/VOD-Studio/violet/commit/eff3fc6984d38a87bbeb172fdef13b0ffbe481b4))
* **chat:** 已读名单标题给出已读与未读人数 ([c7be511](https://github.com/VOD-Studio/violet/commit/c7be511f3a4291a36e3e11a935ce5456d5e35e70))
* **chat:** 成员在线状态与隐身设置 ([f4da9e1](https://github.com/VOD-Studio/violet/commit/f4da9e1cef745481d0a7fc5eae2e59bde8860c59))
* **chat:** 房主可设置角色在会话里的发言权限 ([cd3d511](https://github.com/VOD-Studio/violet/commit/cd3d511548cab41e4128697fa7e8e8b8bbc76839))
* **chat:** 按画板重构聊天工作区 ([682ae37](https://github.com/VOD-Studio/violet/commit/682ae37896660e6b0898b63c97f7976f489a508b))
* **chat:** 机器人消息在名字旁标出“角色” ([2da0a0a](https://github.com/VOD-Studio/violet/commit/2da0a0af3b2ba2e5ce63f4cffc9d84f1c00769bc))
* **chat:** 气泡内展示歌曲分享卡 ([076b595](https://github.com/VOD-Studio/violet/commit/076b595ee2dae26dadcb7442cd91d64f71afa455))
* **chat:** 消息支持歌曲分享并保存歌曲快照 ([1ac8f04](https://github.com/VOD-Studio/violet/commit/1ac8f0495aac635f6388231d7a26c3dcb484e8d2))
* **chat:** 聊天内机器人徽标统一为“角色” ([ddcb531](https://github.com/VOD-Studio/violet/commit/ddcb53131ef134fe3891fa47a0bc7ef5e87cdfc0))
* **chat:** 聊天用户资料带出站长标记 ([5741287](https://github.com/VOD-Studio/violet/commit/57412872b3f410d3493334bbac002a21c7e44aca))
* **music-player:** 支持无歌单时播放独立歌曲 ([5e3d7f7](https://github.com/VOD-Studio/violet/commit/5e3d7f775b788f87d046fda8f8032a76fa59f1cc))
* **pages:** 实施前台部分页面改版 ([148e7ca](https://github.com/VOD-Studio/violet/commit/148e7ca8ac74326c55efb98acfde1ef726b3966c))
* **rich-text-input:** 支持同行工具栏与浮层候选 ([7267dae](https://github.com/VOD-Studio/violet/commit/7267dae8e46a14088e7677f924706f05d8bc674a))


### 修复

* **blog:** 工具栏重排并去掉独立的清除筛选 ([a69a62e](https://github.com/VOD-Studio/violet/commit/a69a62edec4ff53cc508fd0c6ef0043d2474dcd9))
* **chat-appearance:** 稳定外观抽屉布局 ([254f167](https://github.com/VOD-Studio/violet/commit/254f1674b7340e734e30d7c5f4125dbc7898fc73))
* **chat:** 在线人数在重连与成员变动后保持准确 ([9ebd01f](https://github.com/VOD-Studio/violet/commit/9ebd01fb2d71941e7d47c8a590e6ad622b87f8ab))
* **chat:** 在线状态广播串行并对隐身用户静默 ([7a04883](https://github.com/VOD-Studio/violet/commit/7a048830fe6f2962c0f9e89b45dbb7c83704b6a9))
* **chat:** 在线状态开关读取失败时可重试 ([9fa1899](https://github.com/VOD-Studio/violet/commit/9fa1899ec77e3afa5573a895bcf3ecf788204d13))
* **chat:** 在绘制前保持历史消息锚点 ([4079520](https://github.com/VOD-Studio/violet/commit/40795205457e80291ac798c8bcd16df400078a0f))
* **chat:** 将发送等待移至气泡左侧 ([8f8d36e](https://github.com/VOD-Studio/violet/commit/8f8d36edea4c57ed5916cf69c455871eef63ed89))
* **chat:** 稳定连续消息的阅读布局 ([e6a263f](https://github.com/VOD-Studio/violet/commit/e6a263fa06f11b715945d2559792672bca095737))
* **chat:** 系统消息读模型返回提示文字 ([51e0ea4](https://github.com/VOD-Studio/violet/commit/51e0ea4dd4d4feb7315fbf4fd7e68863718daad3))
* **dialog:** 解析形变动画的主题颜色 ([27e667d](https://github.com/VOD-Studio/violet/commit/27e667d3248ad37c6459d73b43badb91d86651da))
* **overlays:** 保留弹层退场期间的内容 ([71b01ed](https://github.com/VOD-Studio/violet/commit/71b01eda8caf9a0802481125a1b1267cc5630922))
* **reaction:** 区分回应胶囊与承载面底色 ([a95f068](https://github.com/VOD-Studio/violet/commit/a95f0680638b0378b2efde9f4728847838494bd8))
* **rich-text-input:** 修复提及标签退格删除 ([7aa9a46](https://github.com/VOD-Studio/violet/commit/7aa9a461097310620613995df37cfe2a84ced72f))
* **rich-text-input:** 居中行内输入操作按钮 ([8424f38](https://github.com/VOD-Studio/violet/commit/8424f38bcd4680705d64a73c87b9eed268843be5))
* **scroll-area:** 柔化边缘渐隐切换 ([4275621](https://github.com/VOD-Studio/violet/commit/4275621f3caa696a8123e468826dddafe0ee9c31))
* **scroll-area:** 约束纵向滚动内容宽度 ([e3dc65f](https://github.com/VOD-Studio/violet/commit/e3dc65f657e5601fab6441352e0411b08fd238c5))


### 重构

* **chat:** 重排聊天工作区布局 ([974bb68](https://github.com/VOD-Studio/violet/commit/974bb6886844107da8581320f1731716d191342b))

## [2.25.1](https://github.com/VOD-Studio/violet/compare/v2.25.0...v2.25.1) (2026-11-14)


### 修复

* **ExternalTweetCard:** 正文图片使用原图展示 ([c9e3acc](https://github.com/VOD-Studio/violet/commit/c9e3acc4d379af98f320d861d378e1e4d409ef3a))
* **react-tweet:** 按码点解析正文实体索引 ([f767325](https://github.com/VOD-Studio/violet/commit/f767325e788bd4500873a1765ef283736b302f19))
* **react-tweet:** 极窄竖图横条保持原始比例 ([b2e7cb8](https://github.com/VOD-Studio/violet/commit/b2e7cb84c37a6e6a21e6f4bf2aa7695cb8d5a058))
* **xtweet:** 按码点解析正文显示范围与实体索引 ([f70044c](https://github.com/VOD-Studio/violet/commit/f70044cd40185197e1fa50623a99de5ab33cb746))
* **xtweet:** 放开单条推文 20 张图片上限 ([75e1cbd](https://github.com/VOD-Studio/violet/commit/75e1cbdc555167680cafddc5df1396be291897b4))

## [2.25.0](https://github.com/VOD-Studio/violet/compare/v2.24.0...v2.25.0) (2026-11-12)


### 新增

* **admin-announcements:** 支持编辑公告链接 ([e2075eb](https://github.com/VOD-Studio/violet/commit/e2075eb0e2f0283c472fe296bc9611dc2859d00d)), closes [#711](https://github.com/VOD-Studio/violet/issues/711)
* **annotation:** 新增批注显示单元 ([f2ebd98](https://github.com/VOD-Studio/violet/commit/f2ebd98a9106de54abef4372341f94b4c62ea967)), closes [#716](https://github.com/VOD-Studio/violet/issues/716)
* **announcement-bar:** 新增公告浮条单元 ([54806c2](https://github.com/VOD-Studio/violet/commit/54806c2d24b4edb5aa96b117424f2496ddbd8884))
* **announcement:** 公告改为导航下方浮条并退役电传打字横幅 ([2e4dc28](https://github.com/VOD-Studio/violet/commit/2e4dc287b2fd3302292b2004f13e5666f789f087))
* **announcement:** 支持可选公告链接 ([ea10ec3](https://github.com/VOD-Studio/violet/commit/ea10ec3dc7f2b3e9cefe91c74e765b0d1b72615a)), closes [#711](https://github.com/VOD-Studio/violet/issues/711)
* **article-blocks:** 引用段落按设计稿重做 ([712afba](https://github.com/VOD-Studio/violet/commit/712afba49e5b9a497508d907f36cbeb5c2448895))
* **chat:** 不在聊天室时新消息弹轻提示 ([8e8b457](https://github.com/VOD-Studio/violet/commit/8e8b457f4cc6246c14e411a8c2463d780a0eb9bd))
* **chat:** 提及对齐设计稿并去掉对评论 feature 的类型依赖 ([1caefc0](https://github.com/VOD-Studio/violet/commit/1caefc032152303f93aadcfaecdfaa5e14aeef18))
* **code-block:** 按设计稿重建代码块单元 ([8ebf184](https://github.com/VOD-Studio/violet/commit/8ebf18428e8b3b8f1aa0e24e5383325d8b0b537b))
* **comments:** 划线按 AI 署名与站长分色 ([318566c](https://github.com/VOD-Studio/violet/commit/318566c6ad9c6b05e61f0f2e6e3c4fbfdaed8549))
* **comments:** 批注卡回复输入的展开与收起动效 ([a4d032f](https://github.com/VOD-Studio/violet/commit/a4d032f30ace2aae4ddd67c650b82114c24e39a5)), closes [#744](https://github.com/VOD-Studio/violet/issues/744)
* **comments:** 批注对齐设计稿 ([63ffea9](https://github.com/VOD-Studio/violet/commit/63ffea95974803b806872b0e5b49556eedddf777)), closes [#716](https://github.com/VOD-Studio/violet/issues/716)
* **comments:** 按节点能力收敛批注入口 ([e622143](https://github.com/VOD-Studio/violet/commit/e62214391ae89c864817e244b766b8556e73ad46)), closes [#751](https://github.com/VOD-Studio/violet/issues/751)
* **comments:** 接入真实热门排序 ([3d08470](https://github.com/VOD-Studio/violet/commit/3d084705238c64ee53ed65329ef486de645de08c))
* **comments:** 段评入口支持键盘与触屏 ([95a2420](https://github.com/VOD-Studio/violet/commit/95a242038a7df6fc16386ad0f2bba6f1908a8d68)), closes [#752](https://github.com/VOD-Studio/violet/issues/752)
* **comment:** 批注摘要的划线区间带作者标记 ([3731de3](https://github.com/VOD-Studio/violet/commit/3731de3999ff85edc26acb7a612f3c2ee0b63b6d)), closes [#716](https://github.com/VOD-Studio/violet/issues/716)
* **comment:** 按真实回应热度分页排序 ([d648d8c](https://github.com/VOD-Studio/violet/commit/d648d8ce53cce918fc0ff4c4be21c7c3f391603a))
* **comment:** 校验新批注锚点的文章节点 ([cb7f7c2](https://github.com/VOD-Studio/violet/commit/cb7f7c22994e038fe1a90d2801c6843cec6dae50)), closes [#751](https://github.com/VOD-Studio/violet/issues/751)
* **comment:** 重建统一评论展示单元 ([76967bf](https://github.com/VOD-Studio/violet/commit/76967bf38e5f7e9cba2e3666ecad06a5a7176730))
* **date:** 新增消息相对时间格式化 ([ed182b1](https://github.com/VOD-Studio/violet/commit/ed182b1e2a0519aa7145202157fbf529f1469a64))
* **disclosure:** 增加受控的 Collapse ([120cee9](https://github.com/VOD-Studio/violet/commit/120cee982c18d58c2164b158ec0532bbc1de1676)), closes [#744](https://github.com/VOD-Studio/violet/issues/744)
* **editor:** 支持代码块展示元数据 ([7808c9e](https://github.com/VOD-Studio/violet/commit/7808c9ecd8d767aa768be2c488b3fe152d02c0b3))
* **emoji-picker:** 重建可访问的表情选择面板 ([9a4a1df](https://github.com/VOD-Studio/violet/commit/9a4a1df1cb0918b0e428608054ad9cb018e599bf))
* **emojis:** 提供系统表情回应适配 ([c66c546](https://github.com/VOD-Studio/violet/commit/c66c546a08df3a7500fbd73d9e3a74ab5939cfdc))
* **emojis:** 无最近记录时回应入口使用默认小黄脸 ([02c1359](https://github.com/VOD-Studio/violet/commit/02c1359ed15ac3069ce3324a3f6cc38038620704))
* **emojis:** 无封面的内置分组使用线性图标页签 ([2a35067](https://github.com/VOD-Studio/violet/commit/2a350673b4f2cf35a3dfa136e49aad582e82762e))
* **emojis:** 补充常用回应、手势与符号图标 ([6928e0f](https://github.com/VOD-Studio/violet/commit/6928e0f428041be79c047d548d0002adb9686e34))
* **emoji:** 共享本机最近使用记录 ([38c4e77](https://github.com/VOD-Studio/violet/commit/38c4e7749fa33c09f837755cfa284f0a4e71141c))
* **emoji:** 内置常用回应、手势与符号分组 ([9e623a5](https://github.com/VOD-Studio/violet/commit/9e623a54253b8db90d089ff200d8c4cdc309b3ec))
* **emoji:** 迁移内置默认小黄脸分组 ([406cb9d](https://github.com/VOD-Studio/violet/commit/406cb9d63bf18d1ad5dd1dd2a651051f0d129c84))
* **emoji:** 默认表情合并为单个分组 ([83e0013](https://github.com/VOD-Studio/violet/commit/83e0013d2bf8453f25f0d259eb1ec96bf72072da))
* **icons:** 图标单元升为 foundation 并补自绘图标与尺寸入口 ([83502f9](https://github.com/VOD-Studio/violet/commit/83502f9b2436a1d508bafd89b2197c011d2454b9))
* **image-grid:** 新增图片网格单元 ([9b4df5e](https://github.com/VOD-Studio/violet/commit/9b4df5ed22160f759715e63ff7d6d6cdb161b315)), closes [#719](https://github.com/VOD-Studio/violet/issues/719)
* **markdown-preview:** 标记文章嵌入卡的范围 ([b8f6da8](https://github.com/VOD-Studio/violet/commit/b8f6da879de7997cabed19060b20700c6c0f8f6d)), closes [#751](https://github.com/VOD-Studio/violet/issues/751)
* **markdown:** 保留代码围栏的展示元数据 ([db379ec](https://github.com/VOD-Studio/violet/commit/db379ec6001b240f8fb82ae58dc7d0bf7946e705))
* **mention:** 候选面板补齐读屏与指针行为 ([971f5ac](https://github.com/VOD-Studio/violet/commit/971f5ac3ef09cba57d02558d48f25c77ed308ac2)), closes [#717](https://github.com/VOD-Studio/violet/issues/717)
* **mention:** 新增提及候选单元 ([a432896](https://github.com/VOD-Studio/violet/commit/a4328965613853b347019a48abfb1d53e8eed931))
* **message-panel:** 新建消息面板展示层并上架展品 ([e7a1259](https://github.com/VOD-Studio/violet/commit/e7a12590190ed307d753a4c1918a187ade7fa251))
* **notifications:** 铃铛接入消息面板 ([ba30f07](https://github.com/VOD-Studio/violet/commit/ba30f07cbf1b6312430cf29b5221c71ab5bd5201))
* **notification:** 新增公告通知类型 ([384ec32](https://github.com/VOD-Studio/violet/commit/384ec3298c68037fe178a93e22dd8e6dc30029e6))
* **notification:** 通知读模型带行为人、对象与引用 ([38acf3c](https://github.com/VOD-Studio/violet/commit/38acf3c9b9a8003e4e81b920eb7cf11e30d588d2))
* **pending-badge:** 增加与署名小标签同高的 sm 尺寸 ([8282452](https://github.com/VOD-Studio/violet/commit/82824529552655c3094381b0355ac3e82982fa08)), closes [#744](https://github.com/VOD-Studio/violet/issues/744)
* **quote-card:** 引用卡三态统一整卡唯一链接 ([6d076c4](https://github.com/VOD-Studio/violet/commit/6d076c419960ada05d886418eb303daa471d70ec)), closes [#718](https://github.com/VOD-Studio/violet/issues/718)
* **quote-card:** 新增引用卡单元 ([df1a352](https://github.com/VOD-Studio/violet/commit/df1a352eb1b88c27f6c8aa10bbd1e4d3e0741657))
* **reaction:** 共享评论批量读取边界 ([82a29e2](https://github.com/VOD-Studio/violet/commit/82a29e2c6afc88866d44011c8a167727a70913df))
* **reaction:** 提供目标级乐观更新 ([ddcd975](https://github.com/VOD-Studio/violet/commit/ddcd9756967a16bea16df38e87197f62519ff08d))
* **reaction:** 返回最近三位回应者 ([cd2c655](https://github.com/VOD-Studio/violet/commit/cd2c655dde92296ce606bc7f0b178f9df2eb1a66))
* **reaction:** 重建统一回应条 ([2abbe66](https://github.com/VOD-Studio/violet/commit/2abbe66b87322c7d279c2d050a7deb1a1c2df2ab))
* **scroll-area:** 按设计稿重建滚动区域 ([5026feb](https://github.com/VOD-Studio/violet/commit/5026febb3b42a68095a108b63988032a288e36fa))
* **server:** 识别匿名访客的渲染变体 ([3bf6cd0](https://github.com/VOD-Studio/violet/commit/3bf6cd085681cf38ad02c3927a1b3e0778b0d0cc))
* **shared:** 提取正文编辑共享能力 ([b933a12](https://github.com/VOD-Studio/violet/commit/b933a12073b6d027cf47fe61c53315d8b3f19561)), closes [#717](https://github.com/VOD-Studio/violet/issues/717)
* **sortable:** 实现可访问的纵向拖拽排序 ([79b2296](https://github.com/VOD-Studio/violet/commit/79b22968c8a08871395811d8dc11061ea5225688))
* **tweet-comment-reaction:** 提供推文评论多表情回应 ([7eb23b1](https://github.com/VOD-Studio/violet/commit/7eb23b1829c974dc873d2ba5b7609cd54c1b572f))
* **tweets:** 接入统一评论回应 ([e1b5946](https://github.com/VOD-Studio/violet/commit/e1b5946ce56fde3bdedd236b0b88de63a2f3e970))
* **tweet:** 引用摘要返回下一层引用 ([8574657](https://github.com/VOD-Studio/violet/commit/8574657ac6e7b62a1c898afaacc2aaa17cf2f560)), closes [#718](https://github.com/VOD-Studio/violet/issues/718)
* **ued:** 落地 UED 组件设计稿改版 ([792db08](https://github.com/VOD-Studio/violet/commit/792db08feed3ca7d43f57008bb0ad88b28a4b438))
* **ui-showcase:** 上架图标展品 ([78915a8](https://github.com/VOD-Studio/violet/commit/78915a8110d8d2f12af206a8ddd3bcb80d188355))
* **ui-showcase:** 上架灯箱与外站推文展品 ([38dafb4](https://github.com/VOD-Studio/violet/commit/38dafb4f060f7921186ef3b5fa428d14d4ccb9fd))


### 修复

* **a11y:** 仅图标按钮补 aria-label ([d124cc2](https://github.com/VOD-Studio/violet/commit/d124cc29319890f59d00b1d6808efcfe2d4ad1f1))
* **a11y:** 补齐站点图标按钮的操作名称 ([7d69032](https://github.com/VOD-Studio/violet/commit/7d690326b1e85d603dbb1ad56a32803c1d32aa00))
* **announcement-bar:** 关闭时固定已读公告快照 ([f4732fc](https://github.com/VOD-Studio/violet/commit/f4732fc0036e26f74c65ac0ec9908221a344b345)), closes [#714](https://github.com/VOD-Studio/violet/issues/714)
* **auth:** 停止游客身份请求 ([47da731](https://github.com/VOD-Studio/violet/commit/47da7317e1134c0140c99d4e1e1b76e28b54bf10))
* **auth:** 内嵌登录区重排，第三方登录占主位 ([8d700df](https://github.com/VOD-Studio/violet/commit/8d700df75dd2a80ffb0134ae99c175e55969f979)), closes [#744](https://github.com/VOD-Studio/violet/issues/744)
* **banner-ticker:** 独立维护悬停与聚焦暂停 ([03d941d](https://github.com/VOD-Studio/violet/commit/03d941d3acee42de721205afdc402a53e42299e1)), closes [#714](https://github.com/VOD-Studio/violet/issues/714)
* **blockquote:** 保留编辑器引用出处语义 ([33559c6](https://github.com/VOD-Studio/violet/commit/33559c61ea40f5b57867d87544c56aa71e42bfd2))
* **blockquote:** 隐藏阅读端装饰引号的无障碍文本 ([031b9aa](https://github.com/VOD-Studio/violet/commit/031b9aab4d94e4f78d27ce1a7782cf2ac4254258))
* **blog:** 登录读者刷新文章页后看不到已有批注 ([e01b38d](https://github.com/VOD-Studio/violet/commit/e01b38d81213f0a8f12f0bb477770fce0d0bf7c2)), closes [#716](https://github.com/VOD-Studio/violet/issues/716)
* **chat:** 待发送消息保留禁用的回应入口 ([571c0a4](https://github.com/VOD-Studio/violet/commit/571c0a43c4fe42ac064f64757f9abd4f38db41af))
* **check-package:** 修正视觉工具类检查误报 ([b411dc1](https://github.com/VOD-Studio/violet/commit/b411dc17bbb2660716403be79e7325cba3eb3efc))
* **code-block:** 保留还原操作的完整编辑历史 ([4c8a320](https://github.com/VOD-Studio/violet/commit/4c8a320b342164579c2a2e1ad6e8e5c3e8ac63e3))
* **code-block:** 隔离正文排版对代码单元的覆盖 ([864eaff](https://github.com/VOD-Studio/violet/commit/864eaff73862de6d4f615659db37530b6dbd036b))
* **code-block:** 隔离正文排版对代码样式的覆盖 ([eaaa26e](https://github.com/VOD-Studio/violet/commit/eaaa26ea79486abba16035a2ffca96284dc4ebfb))
* **code-runner:** 结束已取消与已完成的执行订阅 ([9b6d377](https://github.com/VOD-Studio/violet/commit/9b6d3771e68adb59706de4807a8a708ccf97ef0f))
* **colors:** 提示图标与图集浮标改用语义颜色 token ([4ab1b74](https://github.com/VOD-Studio/violet/commit/4ab1b74336fb52fe0544263f885ac683123420a2))
* **comments:** 刷新后第一次选中文字就画荧光笔笔触 ([dc921d1](https://github.com/VOD-Studio/violet/commit/dc921d154e1e8cb8b6c227fd009569f579c23ecc))
* **comments:** 刷新时段评入口不再露在正文左上角 ([51f78c5](https://github.com/VOD-Studio/violet/commit/51f78c54977811bc08b076abde14c6a1576ea5aa))
* **comments:** 头像组展开时头像之间留出间距 ([05555f7](https://github.com/VOD-Studio/violet/commit/05555f709c78ad2bb43e3859fc85be28db4cae0d))
* **comments:** 批注卡内回复改用字段输入 ([afb2248](https://github.com/VOD-Studio/violet/commit/afb22482aa220b4efbd0662ea90d4ebd7cd60916)), closes [#744](https://github.com/VOD-Studio/violet/issues/744)
* **comments:** 批注卡引用与条目层级重排 ([4c757f5](https://github.com/VOD-Studio/violet/commit/4c757f5336e55e4c070b53cf33524d63ce055417)), closes [#744](https://github.com/VOD-Studio/violet/issues/744)
* **comments:** 批注卡引用补上结尾引号 ([2c293e8](https://github.com/VOD-Studio/violet/commit/2c293e8d209db9eeca810f1c16e7bad2b99276b7)), closes [#744](https://github.com/VOD-Studio/violet/issues/744)
* **comments:** 批注卡锚点与段评入口的两处交互回归 ([941f475](https://github.com/VOD-Studio/violet/commit/941f4755415bc8349e74d51ad4f5a2cd87064f73)), closes [#744](https://github.com/VOD-Studio/violet/issues/744)
* **comments:** 批注等待改用花形指示器 ([9692010](https://github.com/VOD-Studio/violet/commit/9692010091afc0625ae8ef43fbe4261fd8e91309)), closes [#744](https://github.com/VOD-Studio/violet/issues/744)
* **comments:** 批注输入写不下一行时图标钮移到文字下方 ([c157b30](https://github.com/VOD-Studio/violet/commit/c157b308470d99de567cfa20a2dbe05c44a253f1)), closes [#744](https://github.com/VOD-Studio/violet/issues/744)
* **comments:** 批注输入改用组件库字段外观 ([19ee712](https://github.com/VOD-Studio/violet/commit/19ee712776572da638dcf2586874974ac6c55b6d)), closes [#744](https://github.com/VOD-Studio/violet/issues/744)
* **comments:** 段评入口始终跟随指针并保留关闭后的入口 ([dc4ca40](https://github.com/VOD-Studio/violet/commit/dc4ca407e78ab73c4865086fb849e5f4cd11ad46)), closes [#744](https://github.com/VOD-Studio/violet/issues/744)
* **comments:** 段评入口悬停不再中途丢失并改为圆钮 ([e5cbd11](https://github.com/VOD-Studio/violet/commit/e5cbd11704d7730c8342d0965b91caa9468d0c85))
* **comments:** 段评面板打开时不再先出空白外壳 ([630af2f](https://github.com/VOD-Studio/violet/commit/630af2f3e0d967c19e034a7e37a2c7c2289b6892)), closes [#744](https://github.com/VOD-Studio/violet/issues/744)
* **comments:** 段评面板被外部点击关闭时立即收起入口 ([20768d3](https://github.com/VOD-Studio/violet/commit/20768d3c4043bbc1d82954da01b98923d58f7487)), closes [#744](https://github.com/VOD-Studio/violet/issues/744)
* **comments:** 移上段评入口后入口不再自行消失 ([416172b](https://github.com/VOD-Studio/violet/commit/416172b2e91b5000658b51973c37b9bc37efdb3e))
* **comments:** 统一批注卡回复的即时展示语义 ([9813466](https://github.com/VOD-Studio/violet/commit/9813466e1b7b802822fca38dcc50d3571d94cdf4)), closes [#745](https://github.com/VOD-Studio/violet/issues/745)
* **comments:** 评论区回复计数按无限列表形态递增 ([c96925b](https://github.com/VOD-Studio/violet/commit/c96925ba2ea4ca261ab1885a719edcc90d24302f)), closes [#745](https://github.com/VOD-Studio/violet/issues/745)
* **comments:** 评论区回复计数按无限列表形态递增 ([c4fd999](https://github.com/VOD-Studio/violet/commit/c4fd999c7bd26da9cc2c93b20c77ae42a5779e5d)), closes [#745](https://github.com/VOD-Studio/violet/issues/745)
* **comment:** 入场动画结束后不再保留层叠上下文 ([6cdf7f4](https://github.com/VOD-Studio/violet/commit/6cdf7f46d21db6a5f97831cb01203394d7701701))
* **comment:** 移除回复框内置取消按钮 ([27970a2](https://github.com/VOD-Studio/violet/commit/27970a2d3ff924442561db327874ffd726a1e0cb))
* **emoji:** 保留颜文字的插入原文 ([ecde7c4](https://github.com/VOD-Studio/violet/commit/ecde7c4b5a5cd701d6644a0449555a25997058f4))
* **float:** 遵循宿主减弱动态偏好 ([21a6868](https://github.com/VOD-Studio/violet/commit/21a68686c908cb54ee9bbd4369e95a5d6e4a873c))
* **icons:** 保留组件组合中的显式尺寸档位 ([15f6f4b](https://github.com/VOD-Studio/violet/commit/15f6f4b9295423a73d98bc0bcece8b6898eabe81))
* **icons:** 接入站点统一图标规范 ([28a3083](https://github.com/VOD-Studio/violet/commit/28a30838b00ee1bb5e8127baa1348f703962a780))
* **icons:** 统一六档图标展示契约 ([2eeae70](https://github.com/VOD-Studio/violet/commit/2eeae701aebb0f3eeaebe0915195ed9580fe925c))
* **image-cropper:** 裁剪封面在服务端首帧可见 ([7b85ac9](https://github.com/VOD-Studio/violet/commit/7b85ac9cf943e3766b2787e7877435b20f85a49f)), closes [#746](https://github.com/VOD-Studio/violet/issues/746)
* **katex:** 块公式在浏览器空闲时提前排版 ([73ad5b9](https://github.com/VOD-Studio/violet/commit/73ad5b9ffa92d698cc40cbe9815f5c6238e7933d)), closes [#744](https://github.com/VOD-Studio/violet/issues/744)
* **kbd:** 修复空平台提示导致的键帽误判 ([a5164d6](https://github.com/VOD-Studio/violet/commit/a5164d63d244243330da70dfc3719cea3fc7eba2))
* **markdown:** 阻止语言属性引入代码运行声明 ([4690bf7](https://github.com/VOD-Studio/violet/commit/4690bf74218abae47ab2eb4794cd910516908b6b))
* **mention:** 展品在光标中间插入时保留前后正文 ([73a97df](https://github.com/VOD-Studio/violet/commit/73a97dfda18744aabc158290e1e1a37b3a72bff8)), closes [#717](https://github.com/VOD-Studio/violet/issues/717)
* **message-panel:** 账号菜单收起不再带走刚打开的面板 ([d17c6c8](https://github.com/VOD-Studio/violet/commit/d17c6c8c547b911df11798378dc198159a5b1173))
* **message-panel:** 面板改为打开时测量并对齐药丸右缘 ([1639421](https://github.com/VOD-Studio/violet/commit/1639421707e66850ab757f94b4a1aa998fca353e))
* **morphing-popover:** 限定接力面板的视口边界 ([d9ae33b](https://github.com/VOD-Studio/violet/commit/d9ae33b175f2dd9fe849681e255ecc3e71d3fd69))
* **persona:** 浅色身份边界取第 8 档满足 3:1 ([cdf2d0c](https://github.com/VOD-Studio/violet/commit/cdf2d0c74752a15af821f6c00f1b0fa4199d2c53))
* **post:** 隔离历史代码载体中的语言标识 ([d2d9c04](https://github.com/VOD-Studio/violet/commit/d2d9c04f8b359085dfc7587707c42381dd86297a))
* **preview:** 补齐图标操作的可访问名称 ([2c0f77a](https://github.com/VOD-Studio/violet/commit/2c0f77ae1b1c8cef0ba2602833041f7830ef578e))
* **rich-text-input:** 按保存的选区插入表情 ([bfc7e9e](https://github.com/VOD-Studio/violet/commit/bfc7e9e917a60cb426740d1db09bca087498e915))
* **scroll-area:** 保持滚动装饰节点稳定 ([6293efe](https://github.com/VOD-Studio/violet/commit/6293efe5460394e33f6cb0290cbfeb00bfaa0544))
* **scroll-area:** 保持焦点框四边完整 ([ffd09ed](https://github.com/VOD-Studio/violet/commit/ffd09ed94adcc5c6c5895557ae0d00f119d1787a))
* **series:** 等待排序缓存刷新后结束提交 ([e431a5c](https://github.com/VOD-Studio/violet/commit/e431a5cf17f63aaef195618dd4dfe4848177f1e6))
* **sortable:** 修正拖动边界与落点槽 ([3fe8e0f](https://github.com/VOD-Studio/violet/commit/3fe8e0f13df2a463f4dd2e88551b3c339d196174))
* **sortable:** 等待受控顺序确认后结束落位 ([95cd072](https://github.com/VOD-Studio/violet/commit/95cd07298f27ef6294c8a24c014b6e1eab402b31))
* **sortable:** 避免播报节点撑高滚动范围 ([5dee03f](https://github.com/VOD-Studio/violet/commit/5dee03fc0c42cd81385b39ee56f0e6fd3d6d74ad))
* **theme-switcher:** 自定义主题预览的主要按钮使用主要变体 ([598a36e](https://github.com/VOD-Studio/violet/commit/598a36e71ef7d045f1370d72b5aacc0f367cb102))
* **ui-showcase:** 恢复局部浅色主题的实际配色 ([d8dcf6a](https://github.com/VOD-Studio/violet/commit/d8dcf6ab6efbca86ceaacc2e1caf01284fed225f))


### 性能优化

* **api-docs:** 彩蛋文档首次唤出时再下载 ([4def8af](https://github.com/VOD-Studio/violet/commit/4def8af414ce80b6be3cd47f11a545298552e1e9)), closes [#747](https://github.com/VOD-Studio/violet/issues/747)
* **chat:** 推文分享面板首次发起分享时再下载 ([699653f](https://github.com/VOD-Studio/violet/commit/699653fbe8fbd2b2b2f65e82b317abbde6baf2a3)), closes [#747](https://github.com/VOD-Studio/violet/issues/747)
* **diagram:** 图表字体改为同源交付 ([84bd0fa](https://github.com/VOD-Studio/violet/commit/84bd0fa1128dfff86aa2d584a784b96cc8bba582)), closes [#748](https://github.com/VOD-Studio/violet/issues/748)
* **editor-docs:** 手册正文不进全站入口包 ([df34600](https://github.com/VOD-Studio/violet/commit/df34600fc6ea078f91bfce8051ad8db3d65ff055)), closes [#747](https://github.com/VOD-Studio/violet/issues/747)
* **katex:** 块公式可同步排版并随公式声明样式 ([89512e7](https://github.com/VOD-Studio/violet/commit/89512e7bf2d286c637b7c76e35e1529a39468569)), closes [#750](https://github.com/VOD-Studio/violet/issues/750)
* **markdown-preview:** 首屏块公式由服务端直出排版 ([2bc9a53](https://github.com/VOD-Studio/violet/commit/2bc9a53e19a41c2cffd5cd9b4b2cfdc7d685f070)), closes [#750](https://github.com/VOD-Studio/violet/issues/750)
* **music-player:** 播放器核心在页面接管后再下载 ([ca90f15](https://github.com/VOD-Studio/violet/commit/ca90f150422d9d5ca56050527a614855c0c19b02)), closes [#747](https://github.com/VOD-Studio/violet/issues/747)
* **posts:** 预取阅读页辅助数据 ([44cabb1](https://github.com/VOD-Studio/violet/commit/44cabb1e027aae4f3f2edc44236b9565ba3a4d8d))
* **routes:** 路由查询参数校验不再依赖 zod ([cb4599f](https://github.com/VOD-Studio/violet/commit/cb4599f07538bdd341da95de9c639ebb2c0daf6c)), closes [#747](https://github.com/VOD-Studio/violet/issues/747)
* **routes:** 首页与手记加载器直接引用数据模块 ([7df8ebf](https://github.com/VOD-Studio/violet/commit/7df8ebfe9812530d0361f2d44563fb42165b43fe)), closes [#747](https://github.com/VOD-Studio/violet/issues/747)
* **server:** 缓存匿名文章的安全 HTML 副本 ([8a7a8a5](https://github.com/VOD-Studio/violet/commit/8a7a8a52f97ab9d1b7551244552ab9104413aaab))


### 重构

* **chat:** 上提打开聊天会话的跳转 ([87dabbd](https://github.com/VOD-Studio/violet/commit/87dabbdb54812dbbcb671e6edc52355245c9a8e1))
* **chat:** 接入统一回应条 ([308bbdf](https://github.com/VOD-Studio/violet/commit/308bbdf71df0c67c2adc4d024d01f4a0509650f4))
* **chat:** 聊天分享与预览改用引用卡单元 ([47dce7f](https://github.com/VOD-Studio/violet/commit/47dce7fb7feb71b66fe57da06b72fd45238fe87f))
* **chat:** 聊天输入接入共享编辑能力 ([172ab0a](https://github.com/VOD-Studio/violet/commit/172ab0aa1eebc3ced31079233d755616b9526b32)), closes [#717](https://github.com/VOD-Studio/violet/issues/717)
* **code-block:** 拆分展品数据与状态投影 ([ea229d7](https://github.com/VOD-Studio/violet/commit/ea229d7c1c8313dbaa08448a827ee01572a64e94))
* **code-preview:** 完成代码块消费方切换 ([f157e5b](https://github.com/VOD-Studio/violet/commit/f157e5b439edc9d9ca74fe93b4349b6b782e8568))
* **code-renderer:** 统一阅读与运行代码渲染 ([b1eca7f](https://github.com/VOD-Studio/violet/commit/b1eca7fa8f4c64ed41dfc9532aff2ab7c24ea964))
* **comment-section:** 接入统一评论展示壳 ([e1b898a](https://github.com/VOD-Studio/violet/commit/e1b898a710373a35bbc431a39a03872dd1ec6691))
* **comments:** 回复输入与登录区改用共享 Collapse ([e8a4fcc](https://github.com/VOD-Studio/violet/commit/e8a4fcc869d9b3e30c88c3d5efba8328031109bf)), closes [#744](https://github.com/VOD-Studio/violet/issues/744)
* **comments:** 字段输入的图标钮与发送钮复用组件库 ([324e99e](https://github.com/VOD-Studio/violet/commit/324e99ef0d79210d06769a8c03032187f710b66e)), closes [#744](https://github.com/VOD-Studio/violet/issues/744)
* **comments:** 批注工具栏与纸片改用组件库单元 ([08c8e39](https://github.com/VOD-Studio/violet/commit/08c8e3984fc20cb40a64c23c6c540177b0034683)), closes [#716](https://github.com/VOD-Studio/violet/issues/716)
* **comments:** 接入统一回应条 ([a81d6d8](https://github.com/VOD-Studio/violet/commit/a81d6d8c89eedbaafeabd4048f6bc3f5925221f6))
* **comments:** 提及候选改用组件库单元 ([cf6fee6](https://github.com/VOD-Studio/violet/commit/cf6fee605c79d2c7a26c591ea69b2269c95395b3))
* **comments:** 评论输入改用共享编辑内核 ([2bbd458](https://github.com/VOD-Studio/violet/commit/2bbd458a04f2c5d41fbcdcd35f4ee7ff32f64db2)), closes [#717](https://github.com/VOD-Studio/violet/issues/717)
* **emojis:** 接入统一表情选择面板 ([163bb71](https://github.com/VOD-Studio/violet/commit/163bb716226808a5d620c9a46222f10ebca6c921))
* **icons:** 代码里的旧图标名换成新名 ([486b317](https://github.com/VOD-Studio/violet/commit/486b31762b7a22cd997626114c4c2214e1e7d035))
* **image-grid:** 评论与推文改用统一图片网格 ([063e6f4](https://github.com/VOD-Studio/violet/commit/063e6f407179269b6a4f3660ec6ddc3cfe66e520)), closes [#719](https://github.com/VOD-Studio/violet/issues/719)
* **image-preview:** 灯箱换用新材质 token ([356dbb5](https://github.com/VOD-Studio/violet/commit/356dbb504a26c44fb36d27d7237f0bcaf7b9292f))
* **link-card:** 链接卡换用新材质 token ([c1e84e5](https://github.com/VOD-Studio/violet/commit/c1e84e537b22e443dc372ed9fe8c8bcbfe5af361))
* **mention:** 删除 entities 中的旧提及占位符实现 ([ba34647](https://github.com/VOD-Studio/violet/commit/ba346473ee94c416ca395cb549888e8db9de8db0)), closes [#717](https://github.com/VOD-Studio/violet/issues/717)
* **react-tweet:** 嵌入样式换用 token ([5454f28](https://github.com/VOD-Studio/violet/commit/5454f28551a3c0a9f550c12e1c2ef3aab43e73c5))
* **scroll-area:** 站点改用 ScrollArea 并删除 OverlayScroll ([cf99999](https://github.com/VOD-Studio/violet/commit/cf999997f9c8ef38f1c11e19079231bbf2f62b8e))
* **shared-ui:** photo-stack 收拢为独立目录 ([cd70a5b](https://github.com/VOD-Studio/violet/commit/cd70a5b1b601f23a148f22f84c86175bc752962e))
* **sortable:** 统一站点手动排序列表 ([7898a18](https://github.com/VOD-Studio/violet/commit/7898a182642e5bff0bcd8cf1897915791aa53f52))
* **tweets:** 引用卡改用组件库单元 ([2d6747b](https://github.com/VOD-Studio/violet/commit/2d6747b2aa5a69e3910df3a80bbfe6cd0b0828cb))

## [2.24.0](https://github.com/VOD-Studio/violet/compare/v2.23.0...v2.24.0) (2026-11-09)


### 新增

* **chat:** 支持 Bot Token 更换自身头像 ([#722](https://github.com/VOD-Studio/violet/issues/722)) ([549a0df](https://github.com/VOD-Studio/violet/commit/549a0dfb797c4ed7bf2a6e547ad339084a183a5b))

## [Unreleased]

### 新增

- **chat:** Bot Token 可上传 PNG/JPEG/GIF/WebP 图片更换自身头像（最多 10 MiB），资料与素材引用原子提交；拒绝指定其他账号或现有素材 ID。

## [2.23.0](https://github.com/VOD-Studio/violet/compare/v2.22.2...v2.23.0) (2026-11-04)


### 新增

* **chat:** 完善 Bot 接入能力 ([3f4f740](https://github.com/VOD-Studio/violet/commit/3f4f740173e08cb88014ce9737f80e09d4afb81c))
* **chat:** 展示可展开的工具调用 ([bcb5b84](https://github.com/VOD-Studio/violet/commit/bcb5b843f5e36dea520a935aa7ddbab082f42c99))
* **chat:** 支持 Bot 回复上报工具调用 ([936153d](https://github.com/VOD-Studio/violet/commit/936153d8d77b44eafcc18ec31819d91d312a3101))
* **chat:** 支持 Bot 表情目录与收藏 ([0cd48da](https://github.com/VOD-Studio/violet/commit/0cd48da0db331ade1275d418898e804d528694d0))
* **tweet:** 支持 Bot 发布与互动推文 ([0ef1b62](https://github.com/VOD-Studio/violet/commit/0ef1b62cd9c11bbdd7603bb365324f3dbcd5d431))
* **tweet:** 标注 Bot 推文与评论身份 ([cc8a087](https://github.com/VOD-Studio/violet/commit/cc8a0879044d623dcf2e4aecc5c14905217c4ed0))

## [2.22.2](https://github.com/VOD-Studio/violet/compare/v2.22.1...v2.22.2) (2026-11-03)


### 修复

* **ci:** 修复版本意图检查吞掉尾注 ([#687](https://github.com/VOD-Studio/violet/issues/687)) ([68a982f](https://github.com/VOD-Studio/violet/commit/68a982f1df39fe21acd25e4250b54f460909da8e))
* **subscription:** 修复后台导入的自动发布鉴权 ([#684](https://github.com/VOD-Studio/violet/issues/684)) ([d50f76d](https://github.com/VOD-Studio/violet/commit/d50f76d07e806dc4d1ffa82ed02abb968a8a4c08))

## [2.22.1](https://github.com/VOD-Studio/violet/compare/v2.22.0...v2.22.1) (2026-10-29)


### 修复

* **seasonal-decor:** 修复角落插画被大幅裁切 ([85a025e](https://github.com/VOD-Studio/violet/commit/85a025e4c8cfb5a1dd0d53d2095dddcfeb4e696d))


### 重构

* **theme-switcher:** 将主题设置整合为单层面板 ([0df9ee5](https://github.com/VOD-Studio/violet/commit/0df9ee5f9ffce87e1fd28621bc8727a0cdfe4823))
* **theme-switcher:** 整合主题与装饰设置面板 ([6eda9bc](https://github.com/VOD-Studio/violet/commit/6eda9bcea2dc08cc8db9811d94a1621ae5e87790))

## [2.22.0](https://github.com/VOD-Studio/violet/compare/v2.21.0...v2.22.0) (2026-10-29)


### 新增

* **omp-usage:** 支持补传历史会话用量 ([9f52ee0](https://github.com/VOD-Studio/violet/commit/9f52ee0dfe8cad9a50cd3d25b8b961f857be38f7))
* **omp-usage:** 支持补传历史会话用量 ([7c1b7ae](https://github.com/VOD-Studio/violet/commit/7c1b7aeabfb819f5c648c9884340121dbf3a82e7))
* **profile:** 用量迁移到用户主页子路由 ([8fa2f20](https://github.com/VOD-Studio/violet/commit/8fa2f208c92c622537c6529c4e414816a3c42247))


### 重构

* **auth:** 抽出路由登录守卫 requireLogin ([f520388](https://github.com/VOD-Studio/violet/commit/f5203882e306745abfa1d9e4e78a2609afd8d364))

## [2.21.0](https://github.com/VOD-Studio/violet/compare/v2.20.0...v2.21.0) (2026-10-29)


### 新增

* **omp-usage:** 接入个人 OMP 用量看板 ([4ed3615](https://github.com/VOD-Studio/violet/commit/4ed36157bae57285329225507e53d535f55159dd))
* **omp-usage:** 支持原生 Marketplace 安装 ([ce12179](https://github.com/VOD-Studio/violet/commit/ce12179820c48445fcef64fd0c236815aecbe099))
* **profile:** 在用量页提供 OMP 接入面板 ([ec4b2bc](https://github.com/VOD-Studio/violet/commit/ec4b2bc4fdd28d08d22799221db9347c4627928d))


### 修复

* **ompusage:** 排除亚纳秒间隔的速率统计 ([cf2473e](https://github.com/VOD-Studio/violet/commit/cf2473ec15ca9e66ce0ba420e4ff0247ac146a2e))
* **ompusage:** 校验重编号后的迁移快照 ([850b0c2](https://github.com/VOD-Studio/violet/commit/850b0c27cba29da2715e6c1d01c4c7faefc63111))
* **profile:** 修正用量趋势的错误色 ([3789fa5](https://github.com/VOD-Studio/violet/commit/3789fa51a097eacd50b304643b96e9db0d1f91de))
* **profile:** 整理个人中心侧栏交互 ([8bf83e5](https://github.com/VOD-Studio/violet/commit/8bf83e58875fd7cb8fbc3cb53740ad72586cbeda))

## [2.20.0](https://github.com/VOD-Studio/violet/compare/v2.19.0...v2.20.0) (2026-10-29)


### 新增

* **admin-presence:** 后台管理 Nowbeam 设备与公开展示 ([6369a4a](https://github.com/VOD-Studio/violet/commit/6369a4af59894dcd26c352122434aaaad6daf9d6))
* **header:** 顶栏与底部岛展示实时状态 ([64d425c](https://github.com/VOD-Studio/violet/commit/64d425c3fafb4caa477c15527d625775795344ed))
* **presence:** 实时状态展示组件与推送订阅 ([7b05132](https://github.com/VOD-Studio/violet/commit/7b05132dd2631603037f3c9afa86598f8e482e49))
* **presence:** 实现 Nowbeam 实时状态接收端 ([27ceb2f](https://github.com/VOD-Studio/violet/commit/27ceb2fb0ebbb4b4b7d654f7d882504543cf1776))
* **presence:** 接入 Nowbeam 实时状态 ([b3430fb](https://github.com/VOD-Studio/violet/commit/b3430fb461e37f758559830d2760f8d62a46d416))


### 修复

* **admin-layout:** 顶栏显示实时状态页标题 ([5de63ab](https://github.com/VOD-Studio/violet/commit/5de63ab74b0477c2d603ed93d565595f3a4f378e))
* **admin-presence:** 修正后台页布局 ([c0f587b](https://github.com/VOD-Studio/violet/commit/c0f587bb4d382cb5acddee406f20516aa80cc2dd))
* **middleware:** Logger 包装器补齐 Unwrap ([289e497](https://github.com/VOD-Studio/violet/commit/289e4970bacbf4bf58a0083ca71e85a73f1e5804))

## [2.19.0](https://github.com/VOD-Studio/violet/compare/v2.18.1...v2.19.0) (2026-10-28)


### 新增

* **linkpreview:** 独立 OG 链接卡片模块 ([c77f9f5](https://github.com/VOD-Studio/violet/commit/c77f9f50ec2cdffaac77359f40e231cb5210acc4))
* **music-player:** 播放器默认收起为圆盘 ([49c994e](https://github.com/VOD-Studio/violet/commit/49c994eca4c6c9ab905e6a89a8bf6bbaa5cda571))
* **react-tweet:** 导出 TweetPhotos 与本地化构造 ([63cca56](https://github.com/VOD-Studio/violet/commit/63cca56852c5fddd3cbe3dd9711db1b0876556ca))
* **shared:** OG 链接卡片展示组件 ([100caeb](https://github.com/VOD-Studio/violet/commit/100caebcab4513e59e495320c66f371c4bc66d8c))
* **shared:** 通用链接识别 tokenizer linkify ([1a8f5a0](https://github.com/VOD-Studio/violet/commit/1a8f5a092b8a641ccddf6e4486b73276081cd742))
* **tweets:** 前端适配推文图片引用与链接卡片类型 ([5638980](https://github.com/VOD-Studio/violet/commit/5638980cbc7fca592e01499a77ea60a505de4173))
* **tweets:** 推文卡片接入 OG 链接卡片 ([ec597bf](https://github.com/VOD-Studio/violet/commit/ec597bf208666408b2308539cdecc7a6be5f70a1))
* **tweets:** 推文图片布局切换 TweetPhotos ([2c7cec3](https://github.com/VOD-Studio/violet/commit/2c7cec3c2f65332f29523a41df31e8079af4b6da))
* **tweets:** 推文媒体与链接展示 ([b39e377](https://github.com/VOD-Studio/violet/commit/b39e3779f4d78ed8df704941aa5149fbc56bc98c))
* **tweets:** 正文 URL 渲染为可点击链接 ([f0182e1](https://github.com/VOD-Studio/violet/commit/f0182e1fed27da3bd2db70702d6d781893c95311))
* **tweet:** 推文图片带尺寸快照并内嵌链接卡片 ([171b4f2](https://github.com/VOD-Studio/violet/commit/171b4f29620a8c7f6bf763e8c768489dc878bb0e))


### 修复

* **ci:** 禁用 golangci-lint 结果缓存 ([644c1dc](https://github.com/VOD-Studio/violet/commit/644c1dc7673b8fcdc93ef079b7c013cd16d10d0b))
* **linkpreview:** 按 De Morgan 定律化简条件 ([047a304](https://github.com/VOD-Studio/violet/commit/047a304fc09eac1cacaf4540f49af59665b4447d))
* **linkpreview:** 补全抓取终态落库与封面校验 ([2eb2023](https://github.com/VOD-Studio/violet/commit/2eb20239b58dfcb8970240609b0d542368de6c49))
* **music-player:** 升级 Kite Player 至 0.4.2 ([5239d9c](https://github.com/VOD-Studio/violet/commit/5239d9ca9c77056ce6eddfed8ec57b59f366d864))
* **shared:** 统一前后端 URL 识别与规范化规则 ([897dadd](https://github.com/VOD-Studio/violet/commit/897dadd10d302ec3737e98adb595b0c8415e2530))
* **tweets:** 链接预览异步回填与小卡片接入 ([7b8f86c](https://github.com/VOD-Studio/violet/commit/7b8f86c33c36eb57da06f7c7b46f8c0133b75d19))
* **ui-docs:** 链接卡片示例改用站内图片资源 ([01f3547](https://github.com/VOD-Studio/violet/commit/01f3547944a33ff8fc30bb9eb57662c9cd5af999))
* **ui:** LinkCard 改为 X 式小卡片 ([a3b5994](https://github.com/VOD-Studio/violet/commit/a3b599482e651660431f82c537cea756af47afcb))

## [2.18.1](https://github.com/VOD-Studio/violet/compare/v2.18.0...v2.18.1) (2026-10-28)


### 修复

* **decoration:** 持久化独立图层偏好 ([20ec781](https://github.com/VOD-Studio/violet/commit/20ec7818f40c19dbefe84fcd3b3fd1f3a58fe4ef))
* **music-player:** 升级 Kite Player 至 0.4.1 ([78242f3](https://github.com/VOD-Studio/violet/commit/78242f30718bfc8ed5182a91a834848256043135))
* **seasonal-decor:** 补齐独立装饰控制 ([32bdbdd](https://github.com/VOD-Studio/violet/commit/32bdbddceaaf3d7b470af56fd97289cea27e6b78))
* **seasonal-decor:** 补齐独立装饰控制 ([e631b20](https://github.com/VOD-Studio/violet/commit/e631b208dfa8b652ea5ef2cda6f1a30db9fbe5cf))

## [2.18.0](https://github.com/VOD-Studio/violet/compare/v2.17.2...v2.18.0) (2026-10-27)


### 新增

* **color-guard:** 禁止主色透明度悬停 ([3f19382](https://github.com/VOD-Studio/violet/commit/3f193827a720b5db71c8c785bc32016e6ae3ea94))
* **color-guard:** 禁止把角色实色当文字色 ([1f14d76](https://github.com/VOD-Studio/violet/commit/1f14d765bcb0d093a24b8116c2e9732a84a6514d)), closes [#650](https://github.com/VOD-Studio/violet/issues/650)
* **color-guard:** 阻止新增颜色违规与白名单扩张 ([e4020cc](https://github.com/VOD-Studio/violet/commit/e4020cc83839dfc4aadbadab9203db379368180b)), closes [#636](https://github.com/VOD-Studio/violet/issues/636)
* **command-palette:** 新增主题切换命令 ([03a4d54](https://github.com/VOD-Studio/violet/commit/03a4d54db905a3188af276ec9ed9d9dc0471dfb6)), closes [#647](https://github.com/VOD-Studio/violet/issues/647)
* **decor:** 新增四季装饰的插画粒子与挂件 ([54e9b29](https://github.com/VOD-Studio/violet/commit/54e9b291e8b8e6a679c426aa41af3f7642849673)), closes [#649](https://github.com/VOD-Studio/violet/issues/649)
* **decor:** 站点投放季节装饰插槽 ([62f8e21](https://github.com/VOD-Studio/violet/commit/62f8e21ffb4365b70e35311885ddaa4d9497bf03)), closes [#649](https://github.com/VOD-Studio/violet/issues/649)
* **header:** 接入主题切换入口 ([0fd643c](https://github.com/VOD-Studio/violet/commit/0fd643cc1232477ac3efbc33dd4b48878e466713)), closes [#647](https://github.com/VOD-Studio/violet/issues/647)
* **home:** 冬季寄语改为初雪映窗 ([bcb3c9a](https://github.com/VOD-Studio/violet/commit/bcb3c9a3df8a210d9a62f8db1b79d57f5ebec634))
* **home:** 季节寄语跟随当前主题 ([fd796c0](https://github.com/VOD-Studio/violet/commit/fd796c0c078c9108b695e5ab1877a3f9ab7f5c5a)), closes [#646](https://github.com/VOD-Studio/violet/issues/646)
* **theme-switcher:** 主题菜单支持切换季节装饰 ([f0929ee](https://github.com/VOD-Studio/violet/commit/f0929eeb6838d12dfba5534afa2dd77ff1138fd2)), closes [#649](https://github.com/VOD-Studio/violet/issues/649)
* **theme-switcher:** 支持自定义主题 ([494d18b](https://github.com/VOD-Studio/violet/commit/494d18b6709cf6e5ed6f04f1b97f95c5f660a0c7)), closes [#648](https://github.com/VOD-Studio/violet/issues/648)
* **theme-switcher:** 新增主题切换入口组件 ([4d02381](https://github.com/VOD-Studio/violet/commit/4d02381a026dd3eb8e236fcf982d8b96b053fe27)), closes [#647](https://github.com/VOD-Studio/violet/issues/647)
* **theme:** 为主题切换提供共享状态 ([ae15924](https://github.com/VOD-Studio/violet/commit/ae15924fbcecfb4fb1536889e0f6aa8886422c83)), closes [#647](https://github.com/VOD-Studio/violet/issues/647)
* **theme:** 主题偏好支持自定义主题 ([c7410bb](https://github.com/VOD-Studio/violet/commit/c7410bb5292f5a854a7e471037d5e886fcd5c3a0)), closes [#648](https://github.com/VOD-Studio/violet/issues/648)
* **theme:** 支持提高对比度档位 ([5dba594](https://github.com/VOD-Studio/violet/commit/5dba594300089e746f09851c71509bf9ac8e70af))
* **theme:** 文字工具类改取角色的可读文字档 ([33feca7](https://github.com/VOD-Studio/violet/commit/33feca718702c623840518806ee553ea896a0cec)), closes [#650](https://github.com/VOD-Studio/violet/issues/650)
* **theme:** 新增品牌与中性的透明度色阶 ([c9b7388](https://github.com/VOD-Studio/violet/commit/c9b738857b9706233d2bd12cc3e4ee49da0b770e))
* **theme:** 新增种子色生成明暗色阶的算法包 ([12b83e7](https://github.com/VOD-Studio/violet/commit/12b83e7849bac9aaf86030ed82a7efbb686585df))
* **theme:** 新增色相固定的状态色阶 ([2c421ff](https://github.com/VOD-Studio/violet/commit/2c421ffb30f33c7370b37bf61e556686c922eb43))
* **theme:** 新增装饰偏好 ([3e27815](https://github.com/VOD-Studio/violet/commit/3e278159567f58f5902cf4f2a12f56caada48e7b)), closes [#649](https://github.com/VOD-Studio/violet/issues/649)
* **theme:** 新增近等亮度且色盲可辨的分类色阶 ([d80ed5c](https://github.com/VOD-Studio/violet/commit/d80ed5c23c0d7e64d55c535ccbd32242d97c0e2c))
* **theme:** 方言提供主色文字映射 ([38c0a3d](https://github.com/VOD-Studio/violet/commit/38c0a3d8684dcd35d1561f2c70c64c6a61093f12)), closes [#650](https://github.com/VOD-Studio/violet/issues/650)
* **theme:** 生成四季预设主题样式 ([9185595](https://github.com/VOD-Studio/violet/commit/91855959044c13e3fb1546a55cae62c494b4423c)), closes [#646](https://github.com/VOD-Studio/violet/issues/646)
* **theme:** 由生成色阶提供组件语义色 ([4e8503d](https://github.com/VOD-Studio/violet/commit/4e8503df4a5bdafec73b321bda1337745f58cc2f))
* **theme:** 种子色生成全站主题与四季装饰 ([b088f91](https://github.com/VOD-Studio/violet/commit/b088f912f4f38c8efc1f373e4b8b705534a2e9f8))
* **theme:** 自定义主题在 SSR 首帧生效 ([ee7454c](https://github.com/VOD-Studio/violet/commit/ee7454cd0abbabe02297342927391cbc24821e4c)), closes [#648](https://github.com/VOD-Studio/violet/issues/648)
* **theme:** 装饰偏好在 SSR 首帧生效 ([4eb4907](https://github.com/VOD-Studio/violet/commit/4eb4907ff87e25d81aa798226d48a6a0c0ddd4a4)), closes [#649](https://github.com/VOD-Studio/violet/issues/649)
* **theme:** 解析主题偏好与跟随季节 ([9c41827](https://github.com/VOD-Studio/violet/commit/9c4182754276d73bdd756846bf2650d909028a8b)), closes [#646](https://github.com/VOD-Studio/violet/issues/646)
* **theme:** 预设主题在 SSR 首帧生效 ([aecc02f](https://github.com/VOD-Studio/violet/commit/aecc02ff935e34e7d7ab27a0a1afcb2d94b37a8c)), closes [#646](https://github.com/VOD-Studio/violet/issues/646)


### 修复

* **color-guard:** 初始基准改为远程可达的提交 ([5b11e84](https://github.com/VOD-Studio/violet/commit/5b11e84c35a9c99674e5bd71852949543fa94c72)), closes [#649](https://github.com/VOD-Studio/violet/issues/649)
* **cursor:** 移除跟随指针的自定义光标 ([fc3ffcc](https://github.com/VOD-Studio/violet/commit/fc3ffcceeae0e3e686aec9f06340ddfad079b85f))


### 性能优化

* **theme:** 色度在色域内时跳过二分查找 ([81f6d44](https://github.com/VOD-Studio/violet/commit/81f6d44c361a26311f405ea721a1108f3eb5e004))


### 重构

* **appearance:** 将外观切换迁入正式功能层 ([107e76a](https://github.com/VOD-Studio/violet/commit/107e76ad986498c379de4454277e56af678d868a)), closes [#635](https://github.com/VOD-Studio/violet/issues/635)
* **appearance:** 将站点消费方切换到语义色 ([3de1b5d](https://github.com/VOD-Studio/violet/commit/3de1b5d45607d1ef5ccb439f50558eacc90c472f))
* **appearance:** 提供外观命名的共享状态桥接 ([724f5f0](https://github.com/VOD-Studio/violet/commit/724f5f071d1ce99a42e445cf5c89d2a5c223069d))
* **appearance:** 迁移站点公共层颜色语义 ([5d0df2f](https://github.com/VOD-Studio/violet/commit/5d0df2f60968dfd6ce7ea396768210f472c97aa5))
* **decor:** 按评审收拢装饰模块的重复与形态 ([df041b7](https://github.com/VOD-Studio/violet/commit/df041b792781a7433ac44c7c0c3c31239f6bd4c2)), closes [#649](https://github.com/VOD-Studio/violet/issues/649)
* **theme:** 公共层文字改取角色可读档 ([fa31cf2](https://github.com/VOD-Studio/violet/commit/fa31cf2362274811cb8b0fcba1bae0cd04f44cd6)), closes [#650](https://github.com/VOD-Studio/violet/issues/650)
* **theme:** 删除带 -text 后缀的颜色工具类 ([738f5ae](https://github.com/VOD-Studio/violet/commit/738f5ae0d0ce6ce96cfcae8224e27b43b1a9f378)), closes [#650](https://github.com/VOD-Studio/violet/issues/650)
* **theme:** 删除组件包旧颜色接口 ([3fb1280](https://github.com/VOD-Studio/violet/commit/3fb128003f42b4924628964060091654ae530b43))
* **theme:** 抽出偏好 cookie 的读写 ([23a06de](https://github.com/VOD-Studio/violet/commit/23a06decda10d8a36af52aed643c0701b3c4c3b0)), closes [#649](https://github.com/VOD-Studio/violet/issues/649)
* **theme:** 抽出单个主题样式的生成 ([6f5d377](https://github.com/VOD-Studio/violet/commit/6f5d37784b5c1637a326c7a1969791e55b0940a5)), closes [#648](https://github.com/VOD-Studio/violet/issues/648)
* **theme:** 站点消费方文字改取角色可读档 ([0437995](https://github.com/VOD-Studio/violet/commit/04379954d2a41141a344b94432553f4ff2f70b08)), closes [#650](https://github.com/VOD-Studio/violet/issues/650)

## [2.17.2](https://github.com/VOD-Studio/violet/compare/v2.17.1...v2.17.2) (2026-10-24)


### 修复

* **date:** 支持明确时区的日历日期格式化 ([b6bc640](https://github.com/VOD-Studio/violet/commit/b6bc640ba95506189a70923e1f261817afc55603))
* **image:** 让 WebP 展示请求应用质量参数 ([aeec90f](https://github.com/VOD-Studio/violet/commit/aeec90f1a1205b8a0630db62768cb1ad7d356e7d))
* **posts:** 统一文章日期的水合时区 ([27504ad](https://github.com/VOD-Studio/violet/commit/27504ad69d4a0da0d9cde2c7ffbf2ae2b2d5f916))


### 性能优化

* **article-toc:** 让目录进度收敛后停止排帧 ([0a6bde6](https://github.com/VOD-Studio/violet/commit/0a6bde6b8d7bac37704f8efd8cfe80fe7a436161))
* **auth:** 按登录入口准备 Google SDK ([0bdd009](https://github.com/VOD-Studio/violet/commit/0bdd009f7a45b36ed7a0169ed0834bea5776b5e6))
* **comments:** 按交互准备批注工具 ([cf20a7f](https://github.com/VOD-Studio/violet/commit/cf20a7f17bfd9c6b657c514df738e4aba64c0531))
* **image:** 按实际展示需求选择派生图片 ([f38116a](https://github.com/VOD-Studio/violet/commit/f38116ae10587806fa8cf1633695549ce6411722))
* **image:** 接入文章与资源页响应式选图 ([ff318f0](https://github.com/VOD-Studio/violet/commit/ff318f0cd1fe3e53e2b8444bc4e38ff7e2c44141))
* **posts:** 优化文章富内容加载与渲染时序 ([fade111](https://github.com/VOD-Studio/violet/commit/fade111bed29a85cf1c18befc01418c6ec241d5d))
* **posts:** 接入按需阅读交互 ([6d65e3c](https://github.com/VOD-Studio/violet/commit/6d65e3c30348cb2ba289ab55ea196bfd7b4c528a))
* **rich-content:** 按视口分批准备正文增强 ([1ad74d1](https://github.com/VOD-Studio/violet/commit/1ad74d1a65cf66312caa4e695b7a4c80bfd10358))
* **roadmap:** 延后画布并保留嵌入语义内容 ([e1425f5](https://github.com/VOD-Studio/violet/commit/e1425f5efce46a9da195e75b18969bb78a83fb6e))


### 重构

* **async-loader:** 统一异步任务的并发复用 ([260467b](https://github.com/VOD-Studio/violet/commit/260467b188ba2005abe2c2af5110d47c6f52e25b))
* **blog-detail:** 收紧文章阅读页模块边界 ([723133f](https://github.com/VOD-Studio/violet/commit/723133f7602b40d1d5d32e5b18375a9e0c8362da))
* **rich-content:** 切换应用层模块加载入口 ([38b8e75](https://github.com/VOD-Studio/violet/commit/38b8e75363a2dd96167f1f50aeb66b25785498d1))

## [2.17.1](https://github.com/VOD-Studio/violet/compare/v2.17.0...v2.17.1) (2026-10-23)


### 修复

* **music-player:** 恢复新版播放器原生动效 ([0067356](https://github.com/VOD-Studio/violet/commit/0067356d9e1c2938f1a0a80e6bcc5e6bf33ccc89))
* **music-player:** 恢复新版播放器原生动效 ([3e04fec](https://github.com/VOD-Studio/violet/commit/3e04fecd2ab669f616025697363eb3f8da64ffdb))

## [2.17.0](https://github.com/VOD-Studio/violet/compare/v2.16.1...v2.17.0) (2026-10-23)


### 新增

* **code-runner:** 提供共享代码执行能力 ([c2a478f](https://github.com/VOD-Studio/violet/commit/c2a478f10a2cd016d69144d92f782956e7e1c1d3))
* **coderunner:** 按有效策略调度沙箱任务 ([44c8067](https://github.com/VOD-Studio/violet/commit/44c8067c2c14e0416c88a9721c81a35f078e94df))
* **http:** 保留限流期限与主动取消语义 ([13d151a](https://github.com/VOD-Studio/violet/commit/13d151a9be38601ce38f515a4e82fc6741e4699e))
* **image:** 应用可配置编码与缓存边界 ([2b6836a](https://github.com/VOD-Studio/violet/commit/2b6836a0adb810d16f0908650d48f1777ab97d96))
* **ratelimit:** 配置真实入口的原子配额 ([982542c](https://github.com/VOD-Studio/violet/commit/982542cf126138a4f6bc7c22410e667fd27464b6))
* **runtime-policy:** 提供共享运行策略接口 ([32d8afe](https://github.com/VOD-Studio/violet/commit/32d8afe9512c29dd50d2a08cf5039d60155b3d87))
* **settings:** 实现运行策略的可配置管理 ([8748424](https://github.com/VOD-Studio/violet/commit/8748424938d959486c17e9d666bb2aa2df5035f9))
* **settings:** 提供分组策略草稿编辑 ([0c37763](https://github.com/VOD-Studio/violet/commit/0c37763a32c41ca1e013943e376b36a5d8154ae0))
* **settings:** 提供版本化运行策略 ([28d78c6](https://github.com/VOD-Studio/violet/commit/28d78c6eb3b33d881f3d8ec545365787ca50b2ea))
* **upload:** 原子确认上传取消与完成 ([391826f](https://github.com/VOD-Studio/violet/commit/391826f9cc2126e0a050d167fd9fb3d0104ccac9))
* **upload:** 按运行策略调度批量上传 ([fa3ad32](https://github.com/VOD-Studio/violet/commit/fa3ad32b94533d75a1667a16b9ba25497484cf47))


### 修复

* **image:** 在源缓冲前约束动态处理准入 ([ce8fe83](https://github.com/VOD-Studio/violet/commit/ce8fe8363d7c7d1d8c83d4e2a7b7971ddb7ef8ee))
* **xtweet:** 在完整解码前执行图片策略 ([56a8a43](https://github.com/VOD-Studio/violet/commit/56a8a433e54ec35b657aa03af52f17b63c00be3d))


### 重构

* **editor:** 接入统一运行器策略 ([4adc05f](https://github.com/VOD-Studio/violet/commit/4adc05f7d783fa3816f5e5a5b0e8e8e6a64f7e4e))

## [2.16.1](https://github.com/VOD-Studio/violet/compare/v2.16.0...v2.16.1) (2026-10-22)


### 修复

* **music:** 恢复播放器滚动收起 ([2c8557d](https://github.com/VOD-Studio/violet/commit/2c8557d787b56d30115c84675bd4c16bc09412f2))
* **music:** 恢复播放器滚动收起与毛玻璃透出 ([87e9370](https://github.com/VOD-Studio/violet/commit/87e937069bbd6ad09b4fdd92921809597e219df3))
* **music:** 恢复播放条毛玻璃透出感 ([9e66b13](https://github.com/VOD-Studio/violet/commit/9e66b1381cc58dfaf28f92051786541f93345260))

## [2.16.0](https://github.com/VOD-Studio/violet/compare/v2.15.1...v2.16.0) (2026-10-22)


### 新增

* **inkline-workbench:** 新增 /inkline 包演示页 ([01f63d1](https://github.com/VOD-Studio/violet/commit/01f63d1cf52e9dac0bc75a6316982bca9b5017e9))
* **inkline:** 支持把手绘时间轴导出为 GIF 与 WebM ([d71356e](https://github.com/VOD-Studio/violet/commit/d71356e24bf4d33f1233c0dd1599d908baec8890))
* **inkline:** 支持把手绘时间轴导出为 GIF 与 WebM ([80b6569](https://github.com/VOD-Studio/violet/commit/80b6569c93e4e74cd2a294e542c543d475bd3c08))


### 修复

* **inkline:** 保留 WebM 导出的固定帧率 ([7e8410c](https://github.com/VOD-Studio/violet/commit/7e8410cd7556f937bee73d6c1d264c7c5d892f9c))


### 重构

* **inkline:** 拆出可指定像素尺寸的 Canvas 绘制 ([65e9441](https://github.com/VOD-Studio/violet/commit/65e944182b90b9f7d477c4316bd5c15e0185d5b4))
* **inkline:** 样例导出场景、绘制选项与配色 ([9dbd81a](https://github.com/VOD-Studio/violet/commit/9dbd81a0da0f1adc77d7ab2846d949387dad2142))

## [2.15.1](https://github.com/VOD-Studio/violet/compare/v2.15.0...v2.15.1) (2026-10-21)


### 修复

* **admin-music:** 修复网易云登录二维码无法识别 ([#608](https://github.com/VOD-Studio/violet/issues/608)) ([2777ddc](https://github.com/VOD-Studio/violet/commit/2777ddcf6267773500313c190500f4941fbd973f))

## [2.15.0](https://github.com/VOD-Studio/violet/compare/v2.14.0...v2.15.0) (2026-10-21)


### 新增

* **music:** 接入 Kite 站点音乐管理与前台播放 ([#604](https://github.com/VOD-Studio/violet/issues/604)) ([2676434](https://github.com/VOD-Studio/violet/commit/267643464df356ff65355cb68a717d62fd942cc8))

## [2.14.0](https://github.com/VOD-Studio/violet/compare/v2.13.2...v2.14.0) (2026-10-21)


### 新增

* **music:** 接入 Kite 站点音乐后端 ([c50bf59](https://github.com/VOD-Studio/violet/commit/c50bf5971359bdeff8d3a9fe8ff89a0def328370))
* **music:** 接入 Kite 站点音乐后端 ([2bc49dc](https://github.com/VOD-Studio/violet/commit/2bc49dc85016a475a92ca18599c0f0fe6b19dee3))


### 修复

* **music:** 保留已续期的账号凭据 ([8e4b3e4](https://github.com/VOD-Studio/violet/commit/8e4b3e4e66328027f0d0d7b01af559ecfeaf7538))
* **music:** 区分 Kite 故障与请求错误 ([8aa1a44](https://github.com/VOD-Studio/violet/commit/8aa1a44bbb537729c95edf71f428cb1aadb9edcd))
* **music:** 限制公开 Kite 查询频率 ([9a57c49](https://github.com/VOD-Studio/violet/commit/9a57c49ef1a76dd2dc3e38964045efee3c156a37))

## [2.13.2](https://github.com/VOD-Studio/violet/compare/v2.13.1...v2.13.2) (2026-10-20)


### 重构

* **music:** 下线旧音乐模块 ([#597](https://github.com/VOD-Studio/violet/issues/597)) ([2feaf15](https://github.com/VOD-Studio/violet/commit/2feaf1598063dac5e005270929cc5d3fdb2b1517))

## [2.13.1](https://github.com/VOD-Studio/violet/compare/v2.13.0...v2.13.1) (2026-10-20)


### 修复

* **router:** 保证本地路由生成失败时中止构建 ([#595](https://github.com/VOD-Studio/violet/issues/595)) ([db86fe6](https://github.com/VOD-Studio/violet/commit/db86fe654eeafb1faadf3c307fff046377139dee))

## [2.13.0](https://github.com/VOD-Studio/violet/compare/v2.12.1...v2.13.0) (2026-10-19)


### 新增

* **api-token:** 支持原位修改 MCP 授权 ([7c481f7](https://github.com/VOD-Studio/violet/commit/7c481f76adfb7b5c2ab2fd41555d87d4c70161ed))
* **mcp:** 增加访问令牌编辑入口 ([4d1562a](https://github.com/VOD-Studio/violet/commit/4d1562a97fbd473a5e0cb175d44e30e1b8a43c16))
* **projects:** 项目路线图 ([25da392](https://github.com/VOD-Studio/violet/commit/25da3925d4404b29c4fe1829a33b3eb027370c9d))

## [2.12.1](https://github.com/VOD-Studio/violet/compare/v2.12.0...v2.12.1) (2026-10-19)


### 修复

* **router:** 修复公开页首访水合回退 ([c6540b1](https://github.com/VOD-Studio/violet/commit/c6540b1f87b3222d227a84906da003dc95091e68))
* **router:** 修复公开页首访水合回退 ([#588](https://github.com/VOD-Studio/violet/issues/588)) ([40805b6](https://github.com/VOD-Studio/violet/commit/40805b67715db9ae8729f1d16a3ba5e5cd4a6919))

## [2.12.0](https://github.com/VOD-Studio/violet/compare/v2.11.2...v2.12.0) (2026-10-19)


### 新增

* **editor-docs:** 编辑器手册拆为站内系列并加漂移防线 ([868d4c4](https://github.com/VOD-Studio/violet/commit/868d4c4174cfc0853bf281b389d83f7bd831d91d))
* **editor-docs:** 编辑器手册站内系列页 ([b711699](https://github.com/VOD-Studio/violet/commit/b7116992704c99da0a95bd785dfbba97593b5485))


### 重构

* **shared:** 上提指南目录三件套到共享层 ([fe6a4af](https://github.com/VOD-Studio/violet/commit/fe6a4af541f4566d0584dfa8d9760c8576a204c1))

## [2.11.2](https://github.com/VOD-Studio/violet/compare/v2.11.1...v2.11.2) (2026-10-17)


### 新增

* **input:** 统一输入控件及聚焦交互 ([aac1eb4](https://github.com/VOD-Studio/violet/commit/aac1eb406a79ae168e5bde64bb89b7f3fd1033f1))


### 修复

* **ai-comment-profile:** 跟随外层会话停用简介 ([7a9f3dd](https://github.com/VOD-Studio/violet/commit/7a9f3dd1674d7cba6db88c95078de2d6908ddfa9))
* **annotations:** 保留批注浮层的编辑会话 ([7e7ab63](https://github.com/VOD-Studio/violet/commit/7e7ab63f3e8a4b64788b302cd9058662c3a5c5d7))
* **cartoon-popover:** 支持嵌套浮层的独立语义 ([7f1608a](https://github.com/VOD-Studio/violet/commit/7f1608a4473fceaa92fac10661fa318382f3c422))
* **comment-section:** 按实际回复目标展示同名标注 ([f0af8aa](https://github.com/VOD-Studio/violet/commit/f0af8aaa073f3eba78f9fa08a4835f0034ad5418))
* **comments:** 修复批注浮层交互 ([e7a320b](https://github.com/VOD-Studio/violet/commit/e7a320bf4cb3f5b3d2315c90319406625d99e4fe))
* **comments:** 按顶层线程更新新增回复缓存 ([20a2fb4](https://github.com/VOD-Studio/violet/commit/20a2fb426cf5adf10edddcedaa8cf63541812785))
* **comment:** 保留实际回复对象与所属线程 ([498d93c](https://github.com/VOD-Studio/violet/commit/498d93c562857b77e24331899439461f66013353))
* **emoji-picker:** 关闭不可用会话的表情浮层 ([6b35ac2](https://github.com/VOD-Studio/violet/commit/6b35ac27581d6061b727cc56d7fc9d76e73eaebe))
* **input:** 统一后台搜索控件尺寸 ([3370655](https://github.com/VOD-Studio/violet/commit/337065552770a7aa8f9b079197697d6ae645bf88))
* **input:** 统一输入控件交互与场景形态 ([5bb1594](https://github.com/VOD-Studio/violet/commit/5bb15947a8f5f85a618e97dfe114d880278c126f))
* **input:** 隐藏搜索型原生清除按钮 ([b1cd898](https://github.com/VOD-Studio/violet/commit/b1cd89882d8f742bd1d12023ee6b4eade85b9992))


### 重构

* **color-picker:** 采用紧凑填色输入形态 ([009677d](https://github.com/VOD-Studio/violet/commit/009677dcf3a3a0adb7d24b35cca7210a96748099))
* **input:** SearchInput 并入 input 单元并统一内部实现 ([ab2f358](https://github.com/VOD-Studio/violet/commit/ab2f35817c2b9d640d0c17ebabc4055facac7b7a))
* **input:** 按场景迁移站点输入控件 ([9b37cfb](https://github.com/VOD-Studio/violet/commit/9b37cfba5a3bdfd46a5ebd0b418c17f47005de95))
* **input:** 迁移站点原生输入到统一组件 ([944f121](https://github.com/VOD-Studio/violet/commit/944f121cf92ab0511177ca6a01c08e29a1d4ba90))
* **input:** 迁移站点输入框外层布局 ([89f3def](https://github.com/VOD-Studio/violet/commit/89f3defb99d89aa7c6ab4a2fa5bf3a71da355b13))
* **pdf-preview:** 统一页码输入的紧凑形态 ([78b3af0](https://github.com/VOD-Studio/violet/commit/78b3af05527bf2096c6ea91bbf142b3b4303c680))
* **search-input:** 拆出独立搜索组合单元 ([30cce0b](https://github.com/VOD-Studio/violet/commit/30cce0b24f3069e89da101934201b8353dfe8a92))

## [2.11.1](https://github.com/VOD-Studio/violet/compare/v2.11.0...v2.11.1) (2026-10-15)


### 修复

* **ci:** 为自托管冷启动保留构建时间 ([f7d6a72](https://github.com/VOD-Studio/violet/commit/f7d6a72d9bc2b1c6e3bae6b04364df01a10965d3))
* **ci:** 修复自托管 runner 环境 ([a14dd30](https://github.com/VOD-Studio/violet/commit/a14dd30e3b6553fcc69b18502be94979125d7130))
* **ci:** 增加强制自托管的全量验收 ([d65eba3](https://github.com/VOD-Studio/violet/commit/d65eba36a3165a84b077bbe1e24a3e53bf3f37f8))
* **ci:** 隔离工作流检查的 Python 环境 ([fb55e9b](https://github.com/VOD-Studio/violet/commit/fb55e9b3d0daf3e5c401a7bd8b31566a9628c5dc))
* **runner:** 补齐自托管镜像的构建依赖 ([5f4e082](https://github.com/VOD-Studio/violet/commit/5f4e0820d8f6b8f59076b09d9a52376973ebc985))


### 性能优化

* **ci:** 将测试数据库数据放入限额内存盘 ([aeaba45](https://github.com/VOD-Studio/violet/commit/aeaba45de101272db372e498b0ec332f813a15ed))

## [2.11.0](https://github.com/VOD-Studio/violet/compare/v2.10.3...v2.11.0) (2026-10-14)


### 新增

* **pet-demo:** 添加电子宠物演示页 ([6b0528b](https://github.com/VOD-Studio/violet/commit/6b0528b7c27fa168f7cf339e308fd56dbe7de168))
* **pet:** 出生证书支持密钥轮换与撤销 ([27d2dfe](https://github.com/VOD-Studio/violet/commit/27d2dfe153f43c5e5829c50aec620a0474545010))
* **pet:** 添加像素画风与 sprite 命令 ([4dbfab4](https://github.com/VOD-Studio/violet/commit/4dbfab41a9a3d97d73baf7beb3a83344713166de))
* **pet:** 添加成长规则：经验、性格漂移与进化分支 ([92878c1](https://github.com/VOD-Studio/violet/commit/92878c18326172712040eea1a7349db3bd64d196))
* **pet:** 添加服务镜像与部署说明 ([048d3db](https://github.com/VOD-Studio/violet/commit/048d3db54bc3a2f60feab88005bb5b3faedc86f1))
* **pet:** 添加独立宠物服务 ([95d9c95](https://github.com/VOD-Studio/violet/commit/95d9c953d8625b8d5a6d966e4a090b9d32e5e39e))
* **pet:** 添加独立宠物服务 ([f3d46ec](https://github.com/VOD-Studio/violet/commit/f3d46ec786a0823427870dac1492f15f4f86b005))
* **pet:** 添加规则版本字段与黄金出生向量 ([f2d3a24](https://github.com/VOD-Studio/violet/commit/f2d3a24b50831fb3e7bc3a2a7512fd1bd3f0555c))
* **pet:** 电子宠物 PRD 与 Rust 切片评审证据 ([#516](https://github.com/VOD-Studio/violet/issues/516)) ([a02e976](https://github.com/VOD-Studio/violet/commit/a02e9761b420f65489747b7da100182442b470e9))
* **pet:** 终端画风补齐八个物种与全部姿态 ([eb66831](https://github.com/VOD-Studio/violet/commit/eb668310c152ff723a8a9f3d3c3a08fd33193741))


### 修复

* **pet:** 修正离开后回来即死亡与高频结算冻结衰减 ([d659588](https://github.com/VOD-Studio/violet/commit/d65958867ac7b9aef8763e2c0c38d92737b667ad))
* **pet:** 动作请求的幂等指纹不再包含时间 ([012cd78](https://github.com/VOD-Studio/violet/commit/012cd787aa3ddd5664038238cab685aabca375d1))
* **pet:** 并发的同一次领取不再被当作已有主宠 ([244c75c](https://github.com/VOD-Studio/violet/commit/244c75c83506feb872db019d910fa6cdcb3c18e7))

## [2.10.3](https://github.com/VOD-Studio/violet/compare/v2.10.2...v2.10.3) (2026-10-13)


### 修复

* **comments:** 扩展 AI 模型署名兼容性 ([#514](https://github.com/VOD-Studio/violet/issues/514)) ([2ecb5bf](https://github.com/VOD-Studio/violet/commit/2ecb5bf17162a9ea5581a66e5ac503e6ae45494b))

## [2.10.2](https://github.com/VOD-Studio/violet/compare/v2.10.1...v2.10.2) (2026-10-13)


### 新增

* **api_token:** 新增 comments:write scope ([01e6ae3](https://github.com/VOD-Studio/violet/commit/01e6ae3fa63fe8698e8529ff7c5806ed84e95219))
* **comment-section:** 展示 AI 评论身份徽章 ([48320f7](https://github.com/VOD-Studio/violet/commit/48320f7282368eb21e2201d891cb4bc4485ccce4))
* **comment-section:** 开放作者展示插槽 ([0f53b1c](https://github.com/VOD-Studio/violet/commit/0f53b1c6585e0c71c7edda86864e42fe6f450061))
* **comments:** 批注卡与 PAT 接入 AI 身份与 write scope ([496629f](https://github.com/VOD-Studio/violet/commit/496629f20aa3ed18f424a6cd95dd163a2f789664))
* **comments:** 接入分角色批注展示 ([0cb1623](https://github.com/VOD-Studio/violet/commit/0cb16239e1b88cc9586efb16c67d2134988b6557))
* **comment:** 保留批注划线的作者署名 ([f4d17eb](https://github.com/VOD-Studio/violet/commit/f4d17eb4399d0eb1f075e0531874e98ef2a1535d))
* **comment:** 展示独立 AI 角色资料卡 ([e324733](https://github.com/VOD-Studio/violet/commit/e3247337f4c5e2d6c55710539a2cbbca8adbcd2c))
* **comment:** 展示跨页面的 AI 评论标记 ([cc948e9](https://github.com/VOD-Studio/violet/commit/cc948e92c535d04fcb32c89c5fdc35bf924fd966))
* **comment:** 支持 AI 身份标记与锚点构建 ([8f98ffb](https://github.com/VOD-Studio/violet/commit/8f98ffbb486caf40f694423f09d7a22b149aa2b6))
* **dropdown:** 提供菜单项跟随高亮 ([a708ac3](https://github.com/VOD-Studio/violet/commit/a708ac378147cfd044b1779f7a9ba32d2b2421f3))
* **dropdown:** 暴露共享高亮的目标状态 ([1e28b46](https://github.com/VOD-Studio/violet/commit/1e28b46ebebdd614d79040d4d20f983064b61aa1))
* **header:** 将品牌档案接入项目主题下拉面板 ([afce75e](https://github.com/VOD-Studio/violet/commit/afce75e04806bc6740b0726c6c28c55270296d26))
* **header:** 接入下拉菜单跟随高亮 ([56b838b](https://github.com/VOD-Studio/violet/commit/56b838bbdd714e0725e2001676faf3ea109b33a4))
* **mcp:** violet-comments 增加发表评论工具 ([c84bdf1](https://github.com/VOD-Studio/violet/commit/c84bdf1d946a5dab05878160a89ae66539fc349a))
* **mcp:** violet-comments 支持发表评论/批注/段评（AI 身份） ([1442386](https://github.com/VOD-Studio/violet/commit/1442386ace18cb8e0b4473f398e03b614c2b76dd))
* **mcp:** 支持 AI 自署名批注 ([99a5b06](https://github.com/VOD-Studio/violet/commit/99a5b06befdc554f57540e532097d819c51bcbe8))
* **overlay-scroll:** 支持文档级覆盖式滚动条 ([4c3edf0](https://github.com/VOD-Studio/violet/commit/4c3edf01935a595caa901b5abe6d859a302ed935))
* **react-tweet:** 重做视频与 GIF 的播放展示 ([348007b](https://github.com/VOD-Studio/violet/commit/348007ba9aeb65c9fcb1e9af8323343549d38dec))
* **tweet:** 代理外部推文的视频与 GIF 播放源 ([32936f8](https://github.com/VOD-Studio/violet/commit/32936f88c68ae83fb8fd6bddc2eba8437320d3cb))
* **tweet:** 外部推文快照保留视频播放源 ([9541069](https://github.com/VOD-Studio/violet/commit/9541069754caac411a4498dbcb8249943be4417a))
* **tweet:** 外部推文经本站代理播放视频与 GIF ([46a4652](https://github.com/VOD-Studio/violet/commit/46a46525dd237752b808fd7fc1683c8fa229a147))


### 修复

* **annotation-layer:** 稳定批注层的异步更新 ([892fb9c](https://github.com/VOD-Studio/violet/commit/892fb9c3a8691b59b5327200a20c7e4bf3289a15))
* **annotation-layer:** 避免头像边界裁剪 AI 徽章 ([3697e98](https://github.com/VOD-Studio/violet/commit/3697e98badbdf0a8e159b8bca1e3af2edb63d499))
* **annotation-layer:** 重新定位公式加载后的批注 ([99f5422](https://github.com/VOD-Studio/violet/commit/99f54225f2d1db8664b5e8a59ebb52ea6574db05))
* **annotation-layer:** 重新绑定异步加载的代码块批注 ([49135f5](https://github.com/VOD-Studio/violet/commit/49135f58a05c8aab6db4603e3a663d54123b61b4))
* **comments:** 保留历史公式批注的正文定位 ([a4c2663](https://github.com/VOD-Studio/violet/commit/a4c26631e77f7a6b836f51dfa62b534b57ac1aea))
* **comments:** 修正含公式正文的高亮区间 ([fcabf84](https://github.com/VOD-Studio/violet/commit/fcabf84df9a2c7901f515bb46c2d226914bf290d))
* **comments:** 按实际位置映射历史批注区间 ([d59849c](https://github.com/VOD-Studio/violet/commit/d59849c1fc04c469b208da2ad6c88fb8f09f7c0b))
* **comments:** 禁止从可运行代码块创建交互批注 ([9108e61](https://github.com/VOD-Studio/violet/commit/9108e61da64a8d90cc4a3244f22f430578b3c914))
* **comments:** 统一公式批注的选区坐标 ([c1f9592](https://github.com/VOD-Studio/violet/commit/c1f9592f35034f766e4541236f54cbcfb90bad89))
* **comment:** 修正 MCP 评论的授权与身份边界 ([ddcf8a8](https://github.com/VOD-Studio/violet/commit/ddcf8a822e5391abf74da0b9cf0ae01bb709e24e))
* **comment:** 完善 AI 批注的锚点摘要 ([3962eeb](https://github.com/VOD-Studio/violet/commit/3962eeb234d4de58b1cf3572aeb5366b1ab411b4))
* **comment:** 完善 MCP 评论的发表校验 ([6d46940](https://github.com/VOD-Studio/violet/commit/6d46940b468c314035b293b464d9dfc291a6bc79))
* **comment:** 对齐批注使用的正文载体文本 ([d883053](https://github.com/VOD-Studio/violet/commit/d8830535b0af8e8cc29bb107f9e4666309f89e83))
* **comment:** 拒绝与正文块不一致的批注标识 ([f44254e](https://github.com/VOD-Studio/violet/commit/f44254e47d269f7e4aed5704096e6fc69d193f6e))
* **comment:** 按阅读正文校验批注锚点 ([759bdf3](https://github.com/VOD-Studio/violet/commit/759bdf33ff363ae77fa1f60b1f58295b90d180df))
* **comment:** 过滤非阅读白名单的标签文本 ([4e4cfe2](https://github.com/VOD-Studio/violet/commit/4e4cfe27ab335bcd085c603d765ed069b777fbe0))
* **dropdown:** 保持安全区内的悬停高亮 ([b8d10f1](https://github.com/VOD-Studio/violet/commit/b8d10f17a81fd3cf2311a665ffbf0245f7427218))
* **dropdown:** 修复悬停面板的开合生命周期 ([8a64630](https://github.com/VOD-Studio/violet/commit/8a64630e1eb82b750c49c848b66579d288808648))
* **header-island:** 避免初始化时误收起导航面板 ([d416efe](https://github.com/VOD-Studio/violet/commit/d416efe80d66274c4b04a3f8c651998bfa1f5916))
* **header:** 修正二级导航的精确匹配 ([03e9815](https://github.com/VOD-Studio/violet/commit/03e9815a2c77f37e1c6d954bdeeb864df2b8f19c))
* **header:** 统一导航图标的高亮反馈 ([9024de9](https://github.com/VOD-Studio/violet/commit/9024de9ad34bf7cb33be4d1b80341c4ea0b0d928))
* **mcp:** 保留评论写入的令牌操作者身份 ([1a4a971](https://github.com/VOD-Studio/violet/commit/1a4a9718a3125c4a0d1b966bb2c6d6a3c6dfb1bf))
* **mcp:** 拒绝冲突的文章定位参数 ([9be34be](https://github.com/VOD-Studio/violet/commit/9be34be0a69cddfbc69e0eb4cd2e130ca7a99980))
* **mcp:** 禁止向自由评论发表批注回复 ([9086f7d](https://github.com/VOD-Studio/violet/commit/9086f7d75bcd3e3db87bb8dde752524fd9432868))
* **post:** 禁止向回收站文章发表评论 ([399ed6f](https://github.com/VOD-Studio/violet/commit/399ed6f5bd5ffc72c2c2cf5871cfe3be4214ab01))
* **react-tweet:** 单张照片按自身比例左对齐 ([4cfeaaf](https://github.com/VOD-Studio/violet/commit/4cfeaaf658a2904c261e307f39b245d6693360f7))
* **react-tweet:** 滚动条卡片限宽并逐张对齐 ([da26ac3](https://github.com/VOD-Studio/violet/commit/da26ac375a7aba2dec75b17598b982264d74fb01))
* **root:** 消除文档滚动条的宽度占位 ([aa2bb38](https://github.com/VOD-Studio/violet/commit/aa2bb38fed5a2a74c3348fef0547fa8a5a719f35))
* **tweet:** 缺少视频播放源的快照绕过缓存重新抓取 ([28c3287](https://github.com/VOD-Studio/violet/commit/28c3287e29b63887b97dd482e2c15d1cee394e40))
* **ui:** 稳定站点悬浮控件的交互 ([83e8431](https://github.com/VOD-Studio/violet/commit/83e84312f7116fea785c7921706de3fb97809ba9))


### 重构

* **comment-section:** 解耦通用评论区的 AI 徽章 ([8c81e8e](https://github.com/VOD-Studio/violet/commit/8c81e8e6a4f6be27727bb3a42a2e77c737501261))
* **comment:** 统一 AI 评论身份展示 ([3745171](https://github.com/VOD-Studio/violet/commit/3745171388aea914886886dd2c46a7c59b529049))

## [2.10.1](https://github.com/VOD-Studio/violet/compare/v2.10.0...v2.10.1) (2026-10-11)


### 新增

* **chat:** 分享推文改为摘要卡与引用小卡片 ([f73a076](https://github.com/VOD-Studio/violet/commit/f73a0763b302ca23f5d1046896faa9a4505d48a0))
* **comments:** 评论昵称链接到作者个人空间 ([2492826](https://github.com/VOD-Studio/violet/commit/24928268b5e4372d0ac5eaf22c5d556a4adee58e))
* **comment:** 评论 DTO 返回作者站内用户名 ([9f1cf81](https://github.com/VOD-Studio/violet/commit/9f1cf819d53b29b625daed8b85ae886443594b2f))
* **image-cropper:** 新增固定取景框的拖动与缩放组件 ([c12391a](https://github.com/VOD-Studio/violet/commit/c12391aaf87ad81d5f1a5b00e9610b218965b385))
* **image-cropper:** 锁定比例时自动居中选区并支持实时取景预览 ([2f34684](https://github.com/VOD-Studio/violet/commit/2f3468412cb48384499e0602f9862b0651446c65))
* **mcp:** 文章 server 新增 upload_image 配图上传 ([df6af64](https://github.com/VOD-Studio/violet/commit/df6af649e99267f4bd8d9faf0b1cad05f1af13cb))
* **posts:** 接入统一内置签名识别 ([48a7c49](https://github.com/VOD-Studio/violet/commit/48a7c492f44e582a2c3e86f28c6c122f27347512))
* **profile-cover:** 封面图层随鼠标带阻尼移动 ([1e7f387](https://github.com/VOD-Studio/violet/commit/1e7f387f5b93701645c957f45208bf7dc247af6c))
* **profile:** 主页封面统一 3:1 取景并增加加载与遮罩效果 ([7121774](https://github.com/VOD-Studio/violet/commit/712177408aaf1a139b61f7b09a0d20573296d0ec))
* **profile:** 封面裁剪放宽为 2:1 并移除比例与分辨率提示 ([e545bb7](https://github.com/VOD-Studio/violet/commit/e545bb784b40b85ebb39e78fdaeac955b6d2265f))
* **react-tweet:** EmbeddedTweet 支持 quoted 引用小卡片模式 ([9c8578c](https://github.com/VOD-Studio/violet/commit/9c8578c949a2b5cd8bb3b434a1f7b85e9143b5e6))
* **react-tweet:** 引用推文改为带方形缩略图的小卡片 ([bc2a634](https://github.com/VOD-Studio/violet/commit/bc2a63498a49fe0ecaf8a4a741a2ee6059f66d5b))
* **signature:** 内置水月系列手写签名 ([064af52](https://github.com/VOD-Studio/violet/commit/064af52f1a04db9051efd2b216236a4c97f338e5))
* **tweets:** 推文详情页改为左图右文分栏 ([de924b3](https://github.com/VOD-Studio/violet/commit/de924b365ec58a82deb2c3dbdc396668b8c5c40e))
* **tweets:** 时间线宽屏三栏，两侧增加话题、作者与图片墙 ([2b0ce44](https://github.com/VOD-Studio/violet/commit/2b0ce440633a067dc84def7f8b283a5507ea09d4))
* **tweets:** 被引用的本站推文改为小拼图引用卡片 ([626c68d](https://github.com/VOD-Studio/violet/commit/626c68df5c029827801f0decc8f02e0989fcdd75))
* **upload:** 重做裁剪上传弹窗 ([24dd114](https://github.com/VOD-Studio/violet/commit/24dd114af209ad54e64a89b0dbd92afe7b3ea088))
* **upload:** 锁定比例的裁剪改为拖动图片取景 ([b42f569](https://github.com/VOD-Studio/violet/commit/b42f569d05fbfa4f8ef49518a7b1d98b3001137c))
* 作者签名及推文、封面界面改进 ([#508](https://github.com/VOD-Studio/violet/issues/508)) ([c5861f2](https://github.com/VOD-Studio/violet/commit/c5861f2be8f5e4bcc0dfcd792f58d70d24955065))


### 修复

* **comment-section:** 登录来源角标固定在头像右下角 ([460fffc](https://github.com/VOD-Studio/violet/commit/460fffcc54382046ea254e2665b97528010b4b39))
* **comments:** 所有评论框支持 ⌘/Ctrl+Enter 提交 ([5e6c9d9](https://github.com/VOD-Studio/violet/commit/5e6c9d9e5fd9bf724b11908f68c157f3742acfd1))
* **react-tweet:** 同步示例产物哈希清单 ([81a536e](https://github.com/VOD-Studio/violet/commit/81a536ea9ff0617639b413c2a30f9f979732f2ca))


### 内部维护

* 指定本批次发布补丁版本 2.10.1 ([7787fe6](https://github.com/VOD-Studio/violet/commit/7787fe6b70941a2d147883a375e1ab8104f239d5))

## [2.10.0](https://github.com/VOD-Studio/violet/compare/v2.9.4...v2.10.0) (2026-10-11)


### 新增

* **auth:** 新增内嵌登录组件并抽出共用登录流程 ([40f7ee1](https://github.com/VOD-Studio/violet/commit/40f7ee19820f5d7ffc2304059e0a169b0ddcbef4))
* **comment-section:** 评论改为对话气泡布局并新增作者尊贵档样式 ([b4d8e8f](https://github.com/VOD-Studio/violet/commit/b4d8e8f72c84969441f6b590edd5d61d0c8dad50))
* **comments:** 批注与评论区改用内嵌登录并新增评论抽屉入口 ([b4cd9c6](https://github.com/VOD-Studio/violet/commit/b4cd9c6f2a3182e64bcd2ad59c7a4a86fdd2adea))
* **comments:** 批注改为点击头像淡入气泡与手绘荧光笔划线 ([900bf8d](https://github.com/VOD-Studio/violet/commit/900bf8dc0d9cdebc1e953e44b31ccd01461a302f))
* **comments:** 段评角标改为右侧边距的评论者头像组 ([58c38df](https://github.com/VOD-Studio/violet/commit/58c38df64bacc984ed25f4489fe7c2c686515eca))
* **comments:** 评论区新增加入讨论卡片并折叠匿名留言 ([4b3c411](https://github.com/VOD-Studio/violet/commit/4b3c411ed605162436d75ec099316ba3aa32dc5b))
* **comments:** 选区荧光笔与批注浮层互斥,重做输入面板与作者批注样式 ([32c3b82](https://github.com/VOD-Studio/violet/commit/32c3b82170425c00ce52d7bee72302d70bc863ad))
* **comment:** 批注块计数附带划线区间 ([09ce9ab](https://github.com/VOD-Studio/violet/commit/09ce9ab54a3b0c77ac49b2154e324db92e8dc68c))
* **comment:** 批注块计数附带评论者列表 ([54d57ec](https://github.com/VOD-Studio/violet/commit/54d57ec07172ed2084bda19ffd5c568837b373fb))
* **diagram:** 图块手绘改用 @violet/sketch 的 G 笔草稿手法 ([0b79248](https://github.com/VOD-Studio/violet/commit/0b79248b7c7deefc311874e17a3ba3eb94ae78a9))
* **emoji-text:** 自定义表情放大并支持单发表情包展示 ([dcce6c6](https://github.com/VOD-Studio/violet/commit/dcce6c601893cdee88f2b342d6d589c71d4003af))
* **emojis:** 添加表情改为直接使用文件名并重做悬停预览 ([f2f7069](https://github.com/VOD-Studio/violet/commit/f2f7069c962294d1e0c6eb331874a781223a2f67))
* **header:** 灵动岛药丸滑动切换并在向下滚动时收成小圆标 ([357b109](https://github.com/VOD-Studio/violet/commit/357b109a77fbb90717c5f75d636c876d9dd0ecad))
* **header:** 移动端导航改为底部灵动岛 ([aefb90a](https://github.com/VOD-Studio/violet/commit/aefb90aadd5d2d25a9d45bf17e685e1685bb2869))
* **home:** 时间轴模型输出季节分段与节点归属 ([c6edcf0](https://github.com/VOD-Studio/violet/commit/c6edcf0a65e59b49763ca0a7f37e7b037c514fb7))
* **home:** 积微成著窄屏改为按季节分行 ([343bc2a](https://github.com/VOD-Studio/violet/commit/343bc2aed5ccaa022b20a21d80da3563ecbda3cf))
* **home:** 积微成著节点与季节随轴线依次落入 ([805caf3](https://github.com/VOD-Studio/violet/commit/805caf31ec57d7551cff1898d45efcd0b7002928))
* **inkline:** 新增 inkSvg 原地重画已渲染的 SVG ([0ebf487](https://github.com/VOD-Studio/violet/commit/0ebf487bfdcbe2f1aacdae5f2fff44d0324c0825))
* **posts:** 文章正文改为手绘风格排版 ([ea779b7](https://github.com/VOD-Studio/violet/commit/ea779b769f5feb93258cc731eb7112226a454230))
* **posts:** 重做文章正文排版,默认宋体并改版表格与引用 ([29df261](https://github.com/VOD-Studio/violet/commit/29df261966f3509093518f8782b9c31f7b466618))
* **post:** 目录悬停菜单支持在阅读进度下方放置操作位 ([dd3b18f](https://github.com/VOD-Studio/violet/commit/dd3b18f51e6a0a047644bdaf2d61e50901363658))
* **site-backdrop:** 新增点阵生命游戏背景点缀 ([1272149](https://github.com/VOD-Studio/violet/commit/1272149dc383b0c726c09dfdba6e7bf7209c2562))
* **sketch-frame:** 新增随尺寸重绘的手绘外框组件 ([3d3804f](https://github.com/VOD-Studio/violet/commit/3d3804f0faae2aa58c84479260974cd6fc092a7c))
* **sketch:** 增加参考照片人像场景 ([3b03b0b](https://github.com/VOD-Studio/violet/commit/3b03b0bb47f762df5bacb95e11c7f737ab8023e2))
* **sketch:** 手法支持随机分段与笔间留白 ([e784709](https://github.com/VOD-Studio/violet/commit/e784709f2d241cda3703ccfeccd1dec6fd99970a))
* **sketch:** 新增 G 笔 ([a8e0f33](https://github.com/VOD-Studio/violet/commit/a8e0f332659df4fcc745bc460b1d98c4a393cef2))
* **sketch:** 新增勾线手法与线稿淡彩预设 ([d48367d](https://github.com/VOD-Studio/violet/commit/d48367d378a41ecbd2aba37d8002da2c983a06f4))
* **sketch:** 新增线稿淡彩动漫风格 ([c2b0f69](https://github.com/VOD-Studio/violet/commit/c2b0f69843ed299f5c2876f8557f4d260aeb82ca))
* **sketch:** 替换人物举牌插画场景 ([94bfd08](https://github.com/VOD-Studio/violet/commit/94bfd08720b635fcdd472ff1144bb93151dbd659))
* **sketch:** 替换咖啡少女插画场景 ([e715068](https://github.com/VOD-Studio/violet/commit/e71506866b6662aabf6a9d77e79dacc6b529c49e))
* **sketch:** 钢笔支持压感强度调节 ([1a9f9ec](https://github.com/VOD-Studio/violet/commit/1a9f9ecbfab0468a549f99063d236f310b90f0fa))
* **sketch:** 马克笔支持压感强度调节 ([7e21c4d](https://github.com/VOD-Studio/violet/commit/7e21c4dc6d70c7f224cb6f3d49a6ee31ce2ecb75))
* 完善博客前台阅读交互体验 ([fcc15e7](https://github.com/VOD-Studio/violet/commit/fcc15e745de0dc6f1d9ef34a1eac10b046821bc5))


### 修复

* **code-block:** 修复代码块加载占位发黑与文字不可见 ([2fb707a](https://github.com/VOD-Studio/violet/commit/2fb707a4e86ae1b9ea7563cf8e17625f67f5c199))
* **comments:** 提交提示按评论实际审核状态显示 ([5ce648d](https://github.com/VOD-Studio/violet/commit/5ce648d05382963b3a73b0414ad25c3032585de5))
* **comments:** 荧光笔笔触两端保持圆润不随长度变尖 ([d85dff5](https://github.com/VOD-Studio/violet/commit/d85dff55f99f4e88932e47177811d66d512e9b9d))
* **comments:** 选区笔触后面不再露出原生直角色块 ([3b9ba14](https://github.com/VOD-Studio/violet/commit/3b9ba14fca9bc1ffa3c24f2875d6706724380470))
* **dropdown:** 调整上下方向的面板开合动效 ([0ffa823](https://github.com/VOD-Studio/violet/commit/0ffa82348b6ec75f39ab2c1ec423c1d65f3e9ff8))
* **header:** 修正移动导航的液态切换 ([0d3fdea](https://github.com/VOD-Studio/violet/commit/0d3fdea242cc4c8a785338eae18c259a6ff620ca))
* **header:** 补全移动导航的页面接入 ([01e5576](https://github.com/VOD-Studio/violet/commit/01e557600bd013c4e27a00eed48a13ba3759abc8))
* **home-accumulation:** 修正今日刻度显示与定位 ([e769e0a](https://github.com/VOD-Studio/violet/commit/e769e0a94b6f0c78b797a02c47d0226eaafc2f0e))
* **home:** 修正选中圆盘遮住节点并简化宽屏条目布局 ([39bc78f](https://github.com/VOD-Studio/violet/commit/39bc78fb423c35ad5962370d7d50d7faa31af7f4))
* **home:** 固定积微成著详情区高度避免切换抖动 ([bae00bf](https://github.com/VOD-Studio/violet/commit/bae00bf7546954099b33138e703110a1e0faa21e))
* **home:** 积微成著宽屏底线恢复通栏等长 ([642b228](https://github.com/VOD-Studio/violet/commit/642b228b1b3c15337b860aa1c3b1222e4595a2e5))
* **home:** 积微成著浮层同一时间只展开一个并简化样式 ([9f2ded4](https://github.com/VOD-Studio/violet/commit/9f2ded4957dbe3b905ac9d537db8f4a0cfffb0a7))
* **inkline:** 发布产物按源文件分模块输出 ([150fda7](https://github.com/VOD-Studio/violet/commit/150fda7198ff2b9f63c99c86eae9e32a15449796))
* **inkline:** 错误信息改为英文 ([1ab87fa](https://github.com/VOD-Studio/violet/commit/1ab87fa9484e870f0568204c155e6919804146c8))
* **posts:** 收紧正文表格行高并去除引用斜体 ([8d232d8](https://github.com/VOD-Studio/violet/commit/8d232d84ed115dac194b5534d6e4f10e282cce2a))
* **react-tweet:** 构建产物排除测试辅助文件 ([775d177](https://github.com/VOD-Studio/violet/commit/775d1776ec309e32f86163f28bfcd0cd38b95d44))
* **segmented:** 首次测量前的选中底色与指示器形态一致 ([3235a3a](https://github.com/VOD-Studio/violet/commit/3235a3ab07b9dedab1fe440fc4a1508927467cdc))
* **sketch:** G 笔笔身对齐名义线宽 ([f94844b](https://github.com/VOD-Studio/violet/commit/f94844b7cd9a6dc6c71bb8abc501a97408919153))
* **sketch:** Mermaid 胶囊节点合并为单个闭合图形 ([dd2b15a](https://github.com/VOD-Studio/violet/commit/dd2b15a9ca907bded85f38c4b3e415c430f90cc5))
* **sketch:** 对照页的 Rough.js 一栏改称原线上配方 ([73b25cb](https://github.com/VOD-Studio/violet/commit/73b25cbd86072827f29545f126e674e375cb5b0a))
* **sketch:** 淡彩按图形厚度留白与排线 ([f8f100e](https://github.com/VOD-Studio/violet/commit/f8f100e3776c60ad531283c87c0c116c88186fe6))
* **sketch:** 短笔保留笔身并收缩短笔段越界 ([a9542c4](https://github.com/VOD-Studio/violet/commit/a9542c479a49d74fc94aea0c6028143814fdcfe8))
* **sketch:** 短笔画保留起收笔压力渐变 ([6c51964](https://github.com/VOD-Studio/violet/commit/6c519643dce21db32254d7b7390410e5f5698db4))
* **sketch:** 短笔起落笔抖动按笔长封顶 ([f79da93](https://github.com/VOD-Studio/violet/commit/f79da93c0fdd7963201e693f24cc1d9804deb801))
* **sketch:** 草稿复线偏离按长度分段 ([dceb0d3](https://github.com/VOD-Studio/violet/commit/dceb0d34d54e6192458f350dcca65ec1cf4f99de))
* **sketch:** 草稿复线按边偏离并在角点汇合 ([6b48292](https://github.com/VOD-Studio/violet/commit/6b482925769722e7f3341580b4de66331723bf5f))
* **toc:** 目录展开后不再被阅读位置拉回 ([73ac43d](https://github.com/VOD-Studio/violet/commit/73ac43d1574c90001d08e52e43d0bde52f0fcbc1))
* **toc:** 目录点击滚动改为自定义缓动 ([225daf0](https://github.com/VOD-Studio/violet/commit/225daf045ea0e8af152a5137a4cb2fd95a8d7c53))


### 性能优化

* **markdown-preview:** 缓存文章 HTML 解析结果并复用渲染节点 ([fbc1f83](https://github.com/VOD-Studio/violet/commit/fbc1f8362244aac0efc8b9475442f4349eda1664))
* **sketch:** SVG 序列化改为写入字节缓冲区 ([886c887](https://github.com/VOD-Studio/violet/commit/886c887db9eab0534e3b7364e8c210c0e1c28f90))
* **sketch:** SVG 挂载改用 HTML 解析器 ([e001fd4](https://github.com/VOD-Studio/violet/commit/e001fd49d0ca40f2f83a0175bb9fd1739d19778b))
* **sketch:** 减少生成热路径中的重复计算 ([f2d839c](https://github.com/VOD-Studio/violet/commit/f2d839cb3cca2004def984735a7cfb834e68652b))
* **sketch:** 条带轮廓成对精简顶点 ([c411f54](https://github.com/VOD-Studio/violet/commit/c411f544e06d5f78aae9fb9386d32399b2eed50f))
* **sketch:** 淡彩排线改用逐行区间相减 ([6e0425c](https://github.com/VOD-Studio/violet/commit/6e0425cf19fbfeb9d168bbe46d294d8fdd636b99))
* **sketch:** 淡彩色块轮廓精简并共用折线精简 ([fb2c4da](https://github.com/VOD-Studio/violet/commit/fb2c4da0f2f04914583ffcf8df81347c844d76a5))


### 重构

* **comments:** 抽出批注输入面板组件 ([9f34ae9](https://github.com/VOD-Studio/violet/commit/9f34ae97a827c830876267c29304dd26c5fb1c9b))
* **diagram:** 图块改用 inkline 的 inkSvg 重画 ([4b4fbb8](https://github.com/VOD-Studio/violet/commit/4b4fbb878ec2f6d9dc1189ab093c7b72a57cdacf))
* **home:** 优化积微成著宽屏版式 ([f6b60e7](https://github.com/VOD-Studio/violet/commit/f6b60e794ee6d6ed86383c6996b1b174ed5f5e84))
* **home:** 优化积微成著时间轴并处理今日发布 ([281fe90](https://github.com/VOD-Studio/violet/commit/281fe90e83604998f9e1cc109518fa36fbb06029))
* **home:** 积微成著改为节点详情区并适配移动端 ([a3cbabe](https://github.com/VOD-Studio/violet/commit/a3cbabed671c37b7580c3d91bcbb898a61653d5d))
* **home:** 积微成著显现节奏跟随轴线并简化今日节点 ([d06476c](https://github.com/VOD-Studio/violet/commit/d06476cd23bb7ae4e480b106a89aec45727e17c4))
* **home:** 积微成著选中节点改为淡色圆盘 ([d10e03c](https://github.com/VOD-Studio/violet/commit/d10e03ce287c822ca78f017b68eee56736d81e95))
* **home:** 重做积微成著加载骨架 ([cb53c5d](https://github.com/VOD-Studio/violet/commit/cb53c5d61610fa87ef12193402e489841376aecd))
* **inkline:** 消费方改从 @violet/inkline 导入 ([88388c8](https://github.com/VOD-Studio/violet/commit/88388c86b3118ec112cc3fe949851d27909af02b))
* **inkline:** 绘图库包更名为 @violet/inkline ([f54b6a3](https://github.com/VOD-Studio/violet/commit/f54b6a3b1a1d84d09c758f0af8d834a472e818da))
* **sketch:** 动漫风格线稿改用钢笔 ([0e1de18](https://github.com/VOD-Studio/violet/commit/0e1de184b78501ead45159f74b4865820014f32e))
* **sketch:** 压感强度纳入笔的契约 ([aad0996](https://github.com/VOD-Studio/violet/commit/aad0996c60aa6da7a3b67843fc854dfa69318da1))
* **sketch:** 填充可指定排线的颜色角色 ([39a4906](https://github.com/VOD-Studio/violet/commit/39a4906a0f5b6f610b0b12d9566f4dc0bdc4d6e5))
* **sketch:** 对照页按笔、压感、手法与填充组合 ([e526d5c](https://github.com/VOD-Studio/violet/commit/e526d5ca3dab46f2cfbf00cf01ed1a556a0df42a))
* **sketch:** 对照页改用动漫风格并移除赛璐璐卡通 ([0d5c7d3](https://github.com/VOD-Studio/violet/commit/0d5c7d3f7ea6c3cbc8c8330b6670e44d352637ab))
* **sketch:** 按线稿上色流程重建插画 ([af4f276](https://github.com/VOD-Studio/violet/commit/af4f2769ebd203638ade1b239a55804bf5f13dad))
* 消费方改从 [@violetjs](https://github.com/violetjs) 作用域导入 ([5a0b18e](https://github.com/VOD-Studio/violet/commit/5a0b18e9213a4f9529e80ab4981dafe46ebd4aac))
* 绘图库与推文组件迁到 [@violetjs](https://github.com/violetjs) 作用域 ([8d8a25a](https://github.com/VOD-Studio/violet/commit/8d8a25a15a1b3b77a47a3ac44d43502a8a2c7911))

## [2.9.4](https://github.com/VOD-Studio/violet/compare/v2.9.3...v2.9.4) (2026-10-10)


### 新增

* **profile:** 接入可管理的主页封面 ([ff125b6](https://github.com/VOD-Studio/violet/commit/ff125b691b7789196d2fc5bd79b2a1e6713b4660))
* **profile:** 支持独立主页封面管理 ([68b2472](https://github.com/VOD-Studio/violet/commit/68b2472fec3724660b6b609c6b04c065ec4d26aa))
* **user:** 扩展主页封面资料契约 ([c41325f](https://github.com/VOD-Studio/violet/commit/c41325f597b412b7006740eebc19a3d266b327a0))
* **user:** 提供独立主页封面字段 ([c3e9497](https://github.com/VOD-Studio/violet/commit/c3e9497749b8795af75b4af1e6edcb5c69399535))


### 修复

* **crop-upload:** 修复裁剪上传会话生命周期 ([0debcf0](https://github.com/VOD-Studio/violet/commit/0debcf0fe16f29222921ca625691a4fc5c9f814b))
* **upload:** 修复缺失文件仍命中秒传 ([9a797b3](https://github.com/VOD-Studio/violet/commit/9a797b37763674b609484d1698e72e936a8c9a0f))

## [2.9.3](https://github.com/VOD-Studio/violet/compare/v2.9.2...v2.9.3) (2026-10-10)


### 新增

* **series:** 书架书封与详情书封共享元素变形 ([f50b905](https://github.com/VOD-Studio/violet/commit/f50b9055fc15bd87754636232c65601b72fb1cee))
* **sketch:** 手绘绘图库 0.2.0 与前台页面转场重构 ([3f9f495](https://github.com/VOD-Studio/violet/commit/3f9f49548e312ae7b347e49a9fdd9f383e985bb6))
* **tweets:** 推文作者头像与用户主页头像共享元素变形 ([b44a092](https://github.com/VOD-Studio/violet/commit/b44a092c85d0fa1d282f8daaa0eef45cd14d994d))
* **view-transition:** 新增页面转场规则与共享元素模块 ([df10ead](https://github.com/VOD-Studio/violet/commit/df10ead90beaa7d84aa7025e7a3ce3fafb96fb18))


### 修复

* **react-tweet:** 竖图横条放得下时撑满整行 ([b39dc6a](https://github.com/VOD-Studio/violet/commit/b39dc6ad7c7a572d6765a273ce9c4bf489b8328f))
* **users:** 用户主页恢复整页滚动并固定两侧栏 ([1e01147](https://github.com/VOD-Studio/violet/commit/1e01147f5861218fd3ef9164421c3a67a0f6f127))


### 重构

* **users:** 公开用户主页改为封面加三栏布局 ([3005ad1](https://github.com/VOD-Studio/violet/commit/3005ad1db05e86a73d768f2461bc9d3c9795ef51))
* **users:** 用户主页封面与两侧栏加强设计 ([8f13e2d](https://github.com/VOD-Studio/violet/commit/8f13e2d36a36975ea07942c16f313e6770626c42))
* **users:** 重新设计公开用户主页 ([0b1c3d7](https://github.com/VOD-Studio/violet/commit/0b1c3d7de8f68849edab2850601d07c36742c647))
* **view-transition:** 推翻整页翻页动画，改用淡入淡出与共享元素变形 ([b643981](https://github.com/VOD-Studio/violet/commit/b64398107618685509eedf09203b88dfc80524c4))

## [2.9.2](https://github.com/VOD-Studio/violet/compare/v2.9.1...v2.9.2) (2026-10-09)


### 新增

* **ExternalTweetCard:** 外部推文图片采用推文包的滚动展示 ([15bfd98](https://github.com/VOD-Studio/violet/commit/15bfd9891d38a826ee6cb085adbc84693e16e022))
* **lab:** 对照页增加压感笔、卡通插画与整图时间轴 ([a4c3f8f](https://github.com/VOD-Studio/violet/commit/a4c3f8f15cf9dc026376ae92446d6e5f6d0f3175))
* **lab:** 新增 Rough.js 与手绘绘图库并排对照页 ([9569114](https://github.com/VOD-Studio/violet/commit/95691145530651b22e3c87109a698afe1153e015))
* **react-tweet:** 竖图为主的多张照片横向滚动展示 ([7c44da4](https://github.com/VOD-Studio/violet/commit/7c44da4a96fe3fe4c034f874d7af30b087206294))
* **sketch-prototype:** 接入手绘绘图库交互实验 ([0f32705](https://github.com/VOD-Studio/violet/commit/0f327059d9e29116a95bdf33cb5da6e8a4c774c7))
* **sketch:** 以手法、笔与填充组合重写绘图库 0.2.0 ([5a52d79](https://github.com/VOD-Studio/violet/commit/5a52d795b51ab15f3a0ad685c3a2484c6c523dfa))
* **sketch:** 增加卡通风格 ([9bc0789](https://github.com/VOD-Studio/violet/commit/9bc0789b77ff93b83698603b3aa7aba03c1aff61))
* **sketch:** 增加整图时间轴 ([b0cf1c8](https://github.com/VOD-Studio/violet/commit/b0cf1c88ecdc4a86650d18c1fd1027a1b4878eab))
* **sketch:** 增加逐点压力与变宽笔 ([2e424c0](https://github.com/VOD-Studio/violet/commit/2e424c03ddeb20d4d5ca47c33be99ad82759b2b4))
* **sketch:** 提供可扩展矢量笔迹实验包 ([b171a37](https://github.com/VOD-Studio/violet/commit/b171a375a1ae9e9f0134e68e89613ec4b22b6c3f))
* **sketch:** 提供组合式矢量绘图库 ([d068c4e](https://github.com/VOD-Studio/violet/commit/d068c4eb943ba3a2358f071c79b3b4dc6c449c94))


### 修复

* **image-preview:** 切换图片时按缩略图比例预留显示盒 ([46684e1](https://github.com/VOD-Studio/violet/commit/46684e1ce5992ff64e88935766042fc2c0a903e2))
* **sketch:** 缩短断笔越界并减少角点断笔 ([1e98222](https://github.com/VOD-Studio/violet/commit/1e98222fff177a2915723adcd11eb097d5c66e05))
* **sketch:** 识别转角较小的凹角点 ([08f0c79](https://github.com/VOD-Studio/violet/commit/08f0c79cfa9d9e079a8937e5f13e4b163398ce3f))


### 重构

* **lab:** 移除手绘绘图原型实验页 ([821a85a](https://github.com/VOD-Studio/violet/commit/821a85ab56d466dd91162b8c2e9bb7a1a136756c))

## [2.9.1](https://github.com/VOD-Studio/violet/compare/v2.9.0...v2.9.1) (2026-10-09)


### 修复

* **deps:** 修复部署安全门禁的可修复漏洞 ([#497](https://github.com/VOD-Studio/violet/issues/497)) ([63ef39e](https://github.com/VOD-Studio/violet/commit/63ef39e52655d0201d5dc0c3973e7dbc985a01b4))

## [2.9.0](https://github.com/VOD-Studio/violet/compare/v2.8.59...v2.9.0) (2026-10-09)


### 新增

* **dropdown:** 新增悬停下拉面板 ([33d742a](https://github.com/VOD-Studio/violet/commit/33d742a89d312dbeeed60de8356af5f4ea48d289))
* **header:** 主导航改用 Segmented 与 Dropdown ([ace5337](https://github.com/VOD-Studio/violet/commit/ace5337881058eca3b83b89ba7823f9f9dbcc802))
* **header:** 重做主导航 ([9a96cc6](https://github.com/VOD-Studio/violet/commit/9a96cc64c8886661ea4eb860495c98fc2f077f5a))
* **router:** 详情路由声明导航标题 ([a77c26d](https://github.com/VOD-Studio/violet/commit/a77c26d597da0a6f4be5192a86dab0d97c28cb06))
* **segmented:** 重做分段控制器的方向与动效 ([b89b160](https://github.com/VOD-Studio/violet/commit/b89b1603c826e506fbb19bee248077152f8f2d1a))

## [2.8.59](https://github.com/VOD-Studio/violet/compare/v2.8.58...v2.8.59) (2026-10-08)


### 新增

* **emojis:** 优化收藏表情浏览 ([979f5ad](https://github.com/VOD-Studio/violet/commit/979f5ad3c82e4c9dac55970aae6af68ee7d293fd))
* **upload-tile:** 添加网格上传入口 ([8d541ac](https://github.com/VOD-Studio/violet/commit/8d541ac65006122e9e02767e7fac7a969b0971fd))


### 修复

* **chat:** 稳定头像与消息的布局 ([2965216](https://github.com/VOD-Studio/violet/commit/2965216f1c850663c75e42cfb9094cd16080c6ca))
* **emojis:** 保留目录缓存并清理过期会话 ([ce5d5f0](https://github.com/VOD-Studio/violet/commit/ce5d5f0b2efdfaaafe6ba7271ccb68d414a019cb))
* **image-pixel-reveal:** 重设计随机瓦片展开效果 ([e26022d](https://github.com/VOD-Studio/violet/commit/e26022d68b21c216d70c07de141603d4fbef2808))
* **web:** 优化媒体展示交互 ([96eaf4f](https://github.com/VOD-Studio/violet/commit/96eaf4f72d53003531e291181f605e50eb8a0be5))


### 重构

* **image-pixel-reveal:** 将站点切换至组件包 ([1ac4627](https://github.com/VOD-Studio/violet/commit/1ac4627ad6dcda27a988ed046b057f8fc3818b8b))
* **upload:** 复用文件选择与校验 ([62ff464](https://github.com/VOD-Studio/violet/commit/62ff46436d1d91f4d6c28b83e4442b31417d86a9))

## [2.8.58](https://github.com/VOD-Studio/violet/compare/v2.8.57...v2.8.58) (2026-10-07)


### 新增

* **article-embeds:** 支持推文全文展示配置 ([1c0f908](https://github.com/VOD-Studio/violet/commit/1c0f908bf798651086b722084ad4b4a1fb6871be))
* **editor:** 保留原生文本与折叠结构 ([aa7cfb2](https://github.com/VOD-Studio/violet/commit/aa7cfb2a8d7da992931ecf3d0903c90f4c8a7d24))
* **editor:** 完善原生文章语法 ([218d27c](https://github.com/VOD-Studio/violet/commit/218d27c2e62f3b37b3e1711f66c99654d28e473a))
* **editor:** 编辑 GitHub 提示块 ([042efb3](https://github.com/VOD-Studio/violet/commit/042efb30f376a115d4054e6c142f6ccd27f1dc2d))
* **markdown-preview:** 渲染原生文章语法 ([c671dc0](https://github.com/VOD-Studio/violet/commit/c671dc021f4636b5406e0eb2dd53560af5ceaa0f))
* **markdown:** 解析 GitHub 提示块 ([ba2c5ee](https://github.com/VOD-Studio/violet/commit/ba2c5ee83bd6e6300e7991bb7030f153f113d7e2))
* **post:** 保留原生内容的 Markdown 转换语义 ([efdace6](https://github.com/VOD-Studio/violet/commit/efdace6db9e45c5c85ca23264e6d4f99c6418a2b))
* **react-tweet:** 默认折叠长推文正文 ([dd91acb](https://github.com/VOD-Studio/violet/commit/dd91acbb39978c6231eec816d7069c7617ef1ffc))
* **tweets:** 完善推文浏览与发布 ([8f21001](https://github.com/VOD-Studio/violet/commit/8f21001e2087cb8ea7c0c170f7e48e36f1dea7df))
* **tweets:** 重设计推文浏览与发布界面 ([2473373](https://github.com/VOD-Studio/violet/commit/24733737c0d3a390caf118d4dd6816bed6afab10))


### 修复

* **markdown-preview:** 按正文来源选择解析格式 ([ee19b4a](https://github.com/VOD-Studio/violet/commit/ee19b4a1b5af73bba76ba1a4fd875090162e6fc8))
* **tweets:** 将原文链接输入收进浮层 ([6e4f1dc](https://github.com/VOD-Studio/violet/commit/6e4f1dc4d161a15f19efea31be04c99834143147))
* **xtweet:** 修复原作者头像的代理下载 ([4357da9](https://github.com/VOD-Studio/violet/commit/4357da949c2b04a8c3b3ec9f594e9376d7aa0621))

## [2.8.57](https://github.com/VOD-Studio/violet/compare/v2.8.56...v2.8.57) (2026-10-06)


### 修复

* **react-tweet:** 保留生产构建的默认样式 ([#485](https://github.com/VOD-Studio/violet/issues/485)) ([5563720](https://github.com/VOD-Studio/violet/commit/55637209e801f198e519fd7dc41fcfdb62f901fc))

## [2.8.56](https://github.com/VOD-Studio/violet/compare/v2.8.55...v2.8.56) (2026-10-06)


### 新增

* **article-embeds:** 接入原生推文引用 ([9990c03](https://github.com/VOD-Studio/violet/commit/9990c03141be0e34ab40c66b5f7486a361f0c21c))
* **article-embeds:** 添加 GitHub 项目原生操作入口 ([fa0fe55](https://github.com/VOD-Studio/violet/commit/fa0fe5510c462acf30c15d35da84bc59cab2b4d9))
* **article-embeds:** 重建 GitHub 项目引用 ([e6010fb](https://github.com/VOD-Studio/violet/commit/e6010fb5357f8cf95dbb2f8fe93e15428555f7fd))
* **diagram:** 启用 Mermaid 原生手绘风格 ([aa5fffb](https://github.com/VOD-Studio/violet/commit/aa5fffbc8a516e473e3ce865fd4ff2bd258dc95c))
* **diagram:** 统一全图型手绘渲染 ([2515203](https://github.com/VOD-Studio/violet/commit/251520385ad4936cf8715e700251f5b08cf54b3a))
* **posts:** 完善文章内容渲染与阅读体验 ([90a29d6](https://github.com/VOD-Studio/violet/commit/90a29d67c92c6a2edd4ec422e768d0aa3fac6cc8))
* **posts:** 重设计阅读轨与目录切换动画 ([027de5e](https://github.com/VOD-Studio/violet/commit/027de5e2056f5d46560762d96b2660a42e746f9f))
* **react-tweet:** 使用卡片骨架展示加载状态 ([2b63e03](https://github.com/VOD-Studio/violet/commit/2b63e032acc3ca17114de47d2ea18687d02272a5))
* **react-tweet:** 提供来源无关的组合卡片 ([fb9e829](https://github.com/VOD-Studio/violet/commit/fb9e8293742dc204e0687a1f196bc5adddb82adf))
* **react-tweet:** 提供独立推文数据接口 ([1759909](https://github.com/VOD-Studio/violet/commit/1759909956d6b86f78d3b4aace4ac52f8725b1cb))
* **react-tweet:** 支持异步推文加载 ([b457ffa](https://github.com/VOD-Studio/violet/commit/b457ffa8eaec33798b01e3a5b79480c860be3b9b))
* **react-tweet:** 支持按行折叠正文 ([b6f4a70](https://github.com/VOD-Studio/violet/commit/b6f4a70fae0db210be3993c32d2f1803d2dbe585))
* **react-tweet:** 渲染原生推文快照 ([9f61b5a](https://github.com/VOD-Studio/violet/commit/9f61b5a7d8ce6b35c4d01a133619ae1ab965439d))
* **react-tweet:** 补充官方作者元数据 ([6ccac62](https://github.com/VOD-Studio/violet/commit/6ccac62dbe94d561b5dc1f805fea31282c14a120))


### 修复

* **diagram:** 修复甘特图日期轴挤压 ([71817eb](https://github.com/VOD-Studio/violet/commit/71817eb96c0ba2a3f44baf0208660fa58b8fc8c7))
* **editor:** 修复 Markdown 编辑与阅读往返 ([a508739](https://github.com/VOD-Studio/violet/commit/a50873980e603cf035ed6fedb5c2feef9a71cd8f))
* **markdown:** 保留解析上下文与语义载体 ([93ee926](https://github.com/VOD-Studio/violet/commit/93ee926d8dabe43ff3cc8f19c61a65c77548162c))
* **markdown:** 替换废弃的围栏信息读取方法 ([44f074d](https://github.com/VOD-Studio/violet/commit/44f074d6fdbbab1651493823c7362f2050566779))
* **posts:** 修复鼠标点击后目录常驻 ([41355f2](https://github.com/VOD-Studio/violet/commit/41355f2c65f15cbdc34f5cb17acd23181c0caf1a))
* **posts:** 调整文章页阅读排版 ([cebbd89](https://github.com/VOD-Studio/violet/commit/cebbd89d806ef5ef4c7d735562729f14317d600d))
* **post:** 稳定阅读轨与目录切换 ([ec6af0f](https://github.com/VOD-Studio/violet/commit/ec6af0f0fed3eabc399a38d86717de3f9a2e0067))
* **react-tweet:** 优先处理改名作者的私密状态 ([b033cb3](https://github.com/VOD-Studio/violet/commit/b033cb309a0d4e20f3b30ff2ec9671e320338b29))
* **react-tweet:** 保留移动端紧凑间距 ([86ba34f](https://github.com/VOD-Studio/violet/commit/86ba34f7bc802451b015228b24e8861bd6131fcc))
* **react-tweet:** 保留请求取消的错误语义 ([58cfa4d](https://github.com/VOD-Studio/violet/commit/58cfa4d174cc9821d46f244f1b109821a4f95a7f))
* **react-tweet:** 映射来源企业认证类型 ([33d3209](https://github.com/VOD-Studio/violet/commit/33d320965d69c1258655009b21860272d066ad50))
* **react-tweet:** 格式化高精度发布时间 ([c7a9195](https://github.com/VOD-Studio/violet/commit/c7a919592de020e39d9f68699f66953e3376414d))
* **react-tweet:** 让卡片宽度跟随父容器 ([759d952](https://github.com/VOD-Studio/violet/commit/759d95282acf78b1d573477a3841366ad033369e))
* **react-tweet:** 调整推文链接悬停反馈 ([c901502](https://github.com/VOD-Studio/violet/commit/c9015029583efe88e534c7081062a978c9a5c5bb))


### 重构

* **article-embeds:** 统一嵌入配置类型映射 ([0fe51de](https://github.com/VOD-Studio/violet/commit/0fe51ded7e2619a2f9eec390f5557cb2365373f1))
* **react-tweet:** 使用独立 SVG 图标资源 ([a305691](https://github.com/VOD-Studio/violet/commit/a3056910f7006055491ba86b78480dd638c5d2ee))
* **react-tweet:** 使用真实源码扩展名 ([e63d095](https://github.com/VOD-Studio/violet/commit/e63d09504261ab6d8c7f174760c501029275d178))
* **tweets:** 使用公共推文卡片 ([12c0ede](https://github.com/VOD-Studio/violet/commit/12c0ede9ad331fbdf32bebe527ca4aa93dca0167))
* **tweet:** 使用公共组件渲染外部推文 ([5234a12](https://github.com/VOD-Studio/violet/commit/5234a128b1129132660665f67bf3b80f02e77020))

## [2.8.55](https://github.com/VOD-Studio/violet/compare/v2.8.54...v2.8.55) (2026-10-02)


### 修复

* **deploy:** 隔离公网检查的网络代理 ([#477](https://github.com/VOD-Studio/violet/issues/477)) ([1a65338](https://github.com/VOD-Studio/violet/commit/1a65338de2c98bb9c277a600b48dbafac157c3fb))

## [2.8.54](https://github.com/VOD-Studio/violet/compare/v2.8.53...v2.8.54) (2026-10-02)


### 修复

* **ci:** 使用最新 Go 补丁执行安全检查 ([2092477](https://github.com/VOD-Studio/violet/commit/20924778992b7ca0e470b7606a22a619d26234ad))
* **ci:** 补齐发布前检查 ([0ab7018](https://github.com/VOD-Studio/violet/commit/0ab70189e2f210a59feab224998e9f0168bd42f0))
* **migrate:** 分离生产迁移与应用启动 ([4dee18f](https://github.com/VOD-Studio/violet/commit/4dee18fe8e6e824acd731760848b8483dec56e12))


### 重构

* **deploy:** 使用不可变发布清单部署 ([97b74d0](https://github.com/VOD-Studio/violet/commit/97b74d02eec4b59792f2346514ea9b40d1393604))
* **deploy:** 按不可变清单执行发布事务 ([57237c6](https://github.com/VOD-Studio/violet/commit/57237c69ec004f958ec8088d1a0a633008969253))

## [2.8.53](https://github.com/VOD-Studio/violet/compare/v2.8.52...v2.8.53) (2026-10-01)


### 修复

* **auth:** GitHub 登录确认流落点修复与 popup 授权改造 ([#469](https://github.com/VOD-Studio/violet/issues/469)) ([61203b1](https://github.com/VOD-Studio/violet/commit/61203b18d8357e1c589408b08a43e3f8fffe7d24))

## [2.8.52](https://github.com/VOD-Studio/violet/compare/v2.8.51...v2.8.52) (2026-10-01)


### 新增

* **blog:** 文章修订标识改用 hover 驱动 Popover 与墨线组件 ([c3aae0c](https://github.com/VOD-Studio/violet/commit/c3aae0c07c2f22db48a7b040ad53e06b62537658))
* **post:** 修订胶囊以悬停浮层展示编辑摘要 ([c492e02](https://github.com/VOD-Studio/violet/commit/c492e02070b2a3f7a9da9450f289da00a292e12f))
* **post:** 日期旁以已编辑标记替代独立编辑时间项 ([7aaeab0](https://github.com/VOD-Studio/violet/commit/7aaeab0ec2277767c1a77218e8426adc8ac6eddc))
* **post:** 详情返回发布后编辑时间 ([f46afb3](https://github.com/VOD-Studio/violet/commit/f46afb3887f44c3813bae64d316483705b041d59))
* **post:** 详情返回发布后编辑版本数 ([95f04d1](https://github.com/VOD-Studio/violet/commit/95f04d1238c09b03e6876e1bc511e38e8a5138cc))
* **post:** 详情页显示编辑时间 ([a8f2171](https://github.com/VOD-Studio/violet/commit/a8f21710a34771f7bcc1259c64f4ab4530840f15))


### 修复

* **chat:** 首连不重放历史事件 ([574329e](https://github.com/VOD-Studio/violet/commit/574329e14e52816aafc5c94dfd3f2d2678f433f3))
* **handler:** GitHub 登录绑定确认流错误码修复 ([89acf7c](https://github.com/VOD-Studio/violet/commit/89acf7cf5f65b17a54a7001ebf77a184554fa019))
* **post:** 目录滚动跟随与悬停展开对账修复 ([1a672f3](https://github.com/VOD-Studio/violet/commit/1a672f3a5431930d240d0ea5d34c706d3eca63b4))
* **post:** 目录跟随滚动改缓动趋近 ([dd1f4bc](https://github.com/VOD-Studio/violet/commit/dd1f4bca987970e4293bf7a8a1f47b793ff47e5f))
* **post:** 评论区与章节导航行不再遮挡悬停目录 ([66b2acf](https://github.com/VOD-Studio/violet/commit/66b2acf9622db1d78f4b9b001c102110b72d0352))


### 重构

* **ui:** TextUnderline 上提到组件库 ([f2c2e89](https://github.com/VOD-Studio/violet/commit/f2c2e896311d6ff6cd7bd12b17f3a68adf8fdcb6))

## [2.8.51](https://github.com/VOD-Studio/violet/compare/v2.8.50...v2.8.51) (2026-09-30)


### 修复

* **auth:** OAuth 绑定确认成功后跳转离开登录页 ([9ef57f6](https://github.com/VOD-Studio/violet/commit/9ef57f69fd90e565522d88153f4e565f77b1f641))
* **auth:** 修复 GitHub 授权回调重复请求 ([5d74a9b](https://github.com/VOD-Studio/violet/commit/5d74a9bff9d16cc335ebc2718d45d600b9d14032))
* **auth:** 修复 GitHub 授权回调重复请求 ([3ec5206](https://github.com/VOD-Studio/violet/commit/3ec5206a4d2b15d9a2c2c93e498f3b672214ade2))
* **auth:** 校验登录跳转目标防开放重定向 ([c237e67](https://github.com/VOD-Studio/violet/commit/c237e67dda4c9634dc0550766cea0ad29d99eaab))
* **layout:** 矮内容页 main 撑满视口让 footer 沉底 ([82be73b](https://github.com/VOD-Studio/violet/commit/82be73bd5a82ba67e6828b0102d857b37cca1b12))
* **notification:** 按用户核验浏览器通道订阅 ([5d44698](https://github.com/VOD-Studio/violet/commit/5d44698ef0991611275ea28fb875aeb3fe5d6d07))
* OAuth 绑定确认跳转与矮内容页 footer 布局修复 ([2bee159](https://github.com/VOD-Studio/violet/commit/2bee15924e0b3403590125cc8e82f363ac8e8968))
* **shared:** 修复浏览器推送订阅状态 ([9d5cdd4](https://github.com/VOD-Studio/violet/commit/9d5cdd499570a005595cb786cb149b7591b407da))
* **webpush:** 修复浏览器推送订阅与离线投递 ([7389fcf](https://github.com/VOD-Studio/violet/commit/7389fcf662145fc03d02681e9400b764a38917ed))
* **webpush:** 修复短暂离线后的通知丢失 ([3bf3399](https://github.com/VOD-Studio/violet/commit/3bf339976ff6ced09b897da816e1a17342de60b1))

## [2.8.50](https://github.com/VOD-Studio/violet/compare/v2.8.49...v2.8.50) (2026-09-30)


### 新增

* **admin-shared:** DataTable 支持列级点击拦截 ([3085005](https://github.com/VOD-Studio/violet/commit/308500554c78b6cbb98cdeed93bf565250a4d70b))
* **auth:** OAuth 绑定与解绑端点 ([56d3c15](https://github.com/VOD-Studio/violet/commit/56d3c15421d7bb6bf1e5439f424fb5d0acf1ba8e)), closes [#453](https://github.com/VOD-Studio/violet/issues/453)
* **auth:** OAuth 首次匹配需密码确认绑定 ([bed343e](https://github.com/VOD-Studio/violet/commit/bed343e29e353731a774a21ac363a2dae522019b)), closes [#451](https://github.com/VOD-Studio/violet/issues/451)
* **comment:** 已注销用户评论占位显示 ([8c8b9c7](https://github.com/VOD-Studio/violet/commit/8c8b9c7635bf23a7912ab352e8254a7ce1e5d6f8)), closes [#459](https://github.com/VOD-Studio/violet/issues/459)
* **useradmin:** Update 支持 email 变更 ([8371f7f](https://github.com/VOD-Studio/violet/commit/8371f7f20bc183c9139a59252f6e39cbc6cda2f6))
* **useradmin:** 注销编排与恢复端点 ([1831184](https://github.com/VOD-Studio/violet/commit/18311845906c4d66d77f303f4662472433ae3872)), closes [#458](https://github.com/VOD-Studio/violet/issues/458)
* **useradmin:** 管理员账号合并端点 ([44e4a0c](https://github.com/VOD-Studio/violet/commit/44e4a0cba360829780f99e6ecf8801fadfd03727)), closes [#455](https://github.com/VOD-Studio/violet/issues/455)
* **user:** 用户软删除与部分唯一索引 ([54b5469](https://github.com/VOD-Studio/violet/commit/54b546997c65745b5dd1e4a6b87f30970d0f5008)), closes [#457](https://github.com/VOD-Studio/violet/issues/457)
* **web:** 放开 root 与自己的基础信息编辑 ([6ad2cee](https://github.com/VOD-Studio/violet/commit/6ad2cee32dd6d954c6f4179f62e8fb7824d95c44))
* **web:** 登录绑定确认流覆盖三处登录入口 ([c8a7788](https://github.com/VOD-Studio/violet/commit/c8a778871de60280683d43aa55e3171eb38c139a)), closes [#452](https://github.com/VOD-Studio/violet/issues/452)
* **web:** 管理后台已注销视图与恢复 ([cbb6ca0](https://github.com/VOD-Studio/violet/commit/cbb6ca05c3c98039054c6753f0e5200f9969b047)), closes [#460](https://github.com/VOD-Studio/violet/issues/460)
* **web:** 管理后台账号合并入口 ([cdeae06](https://github.com/VOD-Studio/violet/commit/cdeae06ba0e8c2053d992687ac761b46c93ed507)), closes [#456](https://github.com/VOD-Studio/violet/issues/456)
* **web:** 设置页登录方式绑定与解绑 ([3b789d8](https://github.com/VOD-Studio/violet/commit/3b789d87c985af51b904fbd0cd459b79a4601e29)), closes [#454](https://github.com/VOD-Studio/violet/issues/454)
* 账号关联体系与用户注销软删除 ([44d9581](https://github.com/VOD-Studio/violet/commit/44d9581512a1704e5bd059141ea7cc5ff63958a0))


### 修复

* **admin-notes:** 让操作列按内容宽度显示 ([a422f30](https://github.com/VOD-Studio/violet/commit/a422f304c6edb1d1ae8590b268886b4a1b6e61ac))
* **auth:** GitHub 登录只认已验证主邮箱 ([38f8bea](https://github.com/VOD-Studio/violet/commit/38f8bea1023dd7557defb0b6a6a9db2ebf212461)), closes [#449](https://github.com/VOD-Studio/violet/issues/449)
* **auth:** OAuth 登录按 provider id 优先查找 ([c0ce8bc](https://github.com/VOD-Studio/violet/commit/c0ce8bca9faefaba9b062d9f5d5fed3d3473a160)), closes [#450](https://github.com/VOD-Studio/violet/issues/450)
* **auth:** 绑定确认不再吞掉 link_token 存储错误 ([0f6e1c0](https://github.com/VOD-Studio/violet/commit/0f6e1c0d9f7a18e8222b6dd5120dfbf27c2380e6))
* **data-table:** 不再固化首次渲染的列宽 ([402740b](https://github.com/VOD-Studio/violet/commit/402740b6b9984e098dd49a42bc24b5ac8c79bad0))
* **data-table:** 拖动列宽时保持其他列稳定 ([7bd2a21](https://github.com/VOD-Studio/violet/commit/7bd2a21dfe2340d52d023e536e48f839611d7732))
* **data-table:** 按行内容适配右固定列宽 ([610c10b](https://github.com/VOD-Studio/violet/commit/610c10ba1873fb0c0736f8e3039bd9fccc7aee02))
* **deploy:** Docker 依赖层补齐 workspace 包清单 ([07edd98](https://github.com/VOD-Studio/violet/commit/07edd98e643db099684f2cf03e469b9eaade69bc))
* **ui:** 修正覆盖滚动条滑块拖拽终点 ([d483537](https://github.com/VOD-Studio/violet/commit/d4835375d54ec39206f1879b5dfe801fb70fb541))
* **ui:** 隐藏覆盖滚动条的原生轨道 ([eaf482d](https://github.com/VOD-Studio/violet/commit/eaf482d2396a995dcccf21c869319b7899879b89))
* **useradmin:** 删除用户后吊销其全部 session ([41fcc88](https://github.com/VOD-Studio/violet/commit/41fcc887d65db414fd18e4cc04b7f1aada790701))
* **useradmin:** 账号恢复的身份预检错误直接上抛 ([defdf34](https://github.com/VOD-Studio/violet/commit/defdf34464c1abefc933c0a0324ded115e75e5a6))
* **users:** 创建时间列按内容宽度完整展示 ([456bb95](https://github.com/VOD-Studio/violet/commit/456bb957e5607ce59ae3ee36da165019adad5815))

## [2.8.49](https://github.com/VOD-Studio/violet/compare/v2.8.48...v2.8.49) (2026-09-29)


### 新增

* **chat:** Telegram 式组头像跟随滚动 ([698d585](https://github.com/VOD-Studio/violet/commit/698d58551266d69e650e1c6de914c582d6c27780))
* **comments:** 评论头像第三方登录角标 ([c316bf2](https://github.com/VOD-Studio/violet/commit/c316bf24fff9649df510a33b6108065d3e71a553))
* **comment:** 评论作者第三方登录角标字段 ([107adef](https://github.com/VOD-Studio/violet/commit/107adeff6f5e48b7265ae8020ab0f1a5d37c2b70))
* **ui:** BadgeAnchor 支持右下角角标方向 ([feaacb8](https://github.com/VOD-Studio/violet/commit/feaacb80def5efaa14f417534e3a3ae5584527f9))
* **user:** GitHub 登录名存储与第三方登录身份标识 ([480b804](https://github.com/VOD-Studio/violet/commit/480b8046b311047aa26f50234513abb9dfb7ede6))


### 修复

* **chat:** 会话相对时间负时长显示 -1 天修复 ([9e41b35](https://github.com/VOD-Studio/violet/commit/9e41b35e4f0c0ff19b90e837072413968d4f4591))
* **user:** GitHub 登录空 login 不落库 ([a992a47](https://github.com/VOD-Studio/violet/commit/a992a473f751683c7aa7f612d2a6ab5ba4b623cd))


### 重构

* **chat:** 会话详情抽屉改为 overlay 滑入 ([87f852a](https://github.com/VOD-Studio/violet/commit/87f852ab0a19c20c59a1deef9c17cd34f0ebe811))

## [2.8.48](https://github.com/VOD-Studio/violet/compare/v2.8.47...v2.8.48) (2026-09-29)


### 新增

* **chat:** Bot 媒体 API 支持图片消息与上传端点 ([de94d32](https://github.com/VOD-Studio/violet/commit/de94d32f4880dfe92b1c96d58369de6b5978d710))
* **posts:** 优化文章目录阅读体验 ([e8add62](https://github.com/VOD-Studio/violet/commit/e8add6210f2c4dd923400d1c902ed6a8346cd9bf))
* **posts:** 优化文章目录阅读体验 ([272e179](https://github.com/VOD-Studio/violet/commit/272e179ab9628850973d59f70271ee8384f57c5f))


### 修复

* **editor:** 修复文章设置栏窄窗口裁剪 ([41a47c9](https://github.com/VOD-Studio/violet/commit/41a47c9167184ca8ccc17bb4d5eda7111b6ea513))
* **editor:** 修复文章设置栏窄窗口裁剪 ([d35ea51](https://github.com/VOD-Studio/violet/commit/d35ea5127fea6bd481c8eb3e8ccc0b8398d82643))
* **media:** 上传前校验图片像素与结构 ([7eb2b00](https://github.com/VOD-Studio/violet/commit/7eb2b004ad28a1fe2809636027c988c1d027f9ca))

## [2.8.47](https://github.com/VOD-Studio/violet/compare/v2.8.46...v2.8.47) (2026-09-29)


### 新增

* **anchored-heading:** 标题复制按钮悬停显现与统一反馈动效 ([370edd3](https://github.com/VOD-Studio/violet/commit/370edd3f76e284a481c67440be33af9fb4776557))
* **anchored-heading:** 点击标题按钮复制直达链接 ([4a97978](https://github.com/VOD-Studio/violet/commit/4a97978b9105ea4746b4793762d0039b906618f2))
* **design-system:** 主题构建器指南页 ([fd83f76](https://github.com/VOD-Studio/violet/commit/fd83f766eb7247f6aa2fedd0d5bb76a752d43477))
* **design-system:** 指南 Markdown 化管线与右侧目录树 ([f881ca2](https://github.com/VOD-Studio/violet/commit/f881ca2d151bf196e7b3624b19b53b514a2a0e8c))
* **design-system:** 移除主题构建器指南 ([7839c5e](https://github.com/VOD-Studio/violet/commit/7839c5e2ebb66ec5d8145c719f16e562ff0fc9f7))
* **design-system:** 组件文档接入页内目录并自研吸附位测量 ([1c5bcf0](https://github.com/VOD-Studio/violet/commit/1c5bcf0f4d6e561204469bd14ca02019866fd74d))
* **design-system:** 组件目录页接入页内目录 ([d366ca3](https://github.com/VOD-Studio/violet/commit/d366ca37819d5a9662116ec4677444baed29d2e9))
* **ui:** BEM 类名化组件样式与 classes 导出 ([a6e3de9](https://github.com/VOD-Studio/violet/commit/a6e3de9d5271829cd02a680334f1d5b67b4c48f6))
* **ui:** 包级 useTheme hook ([e23ab7b](https://github.com/VOD-Studio/violet/commit/e23ab7be380540a7a424f759c916a0c9a4aa12f7))
* **ui:** 样式分层子导出与命名主题色板 ([ae355ff](https://github.com/VOD-Studio/violet/commit/ae355ffb7403480bc03a119c6b6568dcb6c6a2b2))


### 修复

* **cartoon-popover:** 修复气泡代码换行越界 ([8089f69](https://github.com/VOD-Studio/violet/commit/8089f6970227086679e8d9191c8e2d5809d79491))
* **cartoon-popover:** 让短内容气泡按内容收缩 ([ac89ce6](https://github.com/VOD-Studio/violet/commit/ac89ce636fc8113833e1bfa6ea1721218715e767))
* **design-system:** 主色卡文字改为按对比度取黑白 ([fa969b2](https://github.com/VOD-Studio/violet/commit/fa969b21e28dfc708261ee69543b174f23614bfe))
* **design-system:** 修正页内目录跟随与高亮范围 ([fc590ac](https://github.com/VOD-Studio/violet/commit/fc590acc970efcbe66921abe271da56e885563df))
* **design-system:** 处理 PR 评审意见 ([1281a7e](https://github.com/VOD-Studio/violet/commit/1281a7e0cdb1f225f5983df6dceb0d005350a4db))
* **design-system:** 恢复颜色章节原有内容 ([630ef0e](https://github.com/VOD-Studio/violet/commit/630ef0edc75581de44e33241c91674bfeb6c6ba8))
* **design-system:** 收敛侧栏交互并重组纲纪章节 ([684dba8](https://github.com/VOD-Studio/violet/commit/684dba865ce8d921e6a534c6d83d08236ceb145d))
* **design-system:** 统一颜色章标题字阶与目录动效 ([a4ae9ba](https://github.com/VOD-Studio/violet/commit/a4ae9bab3f6f84fc69ee40ce197e8a72a36f8143))
* **header:** 修复主导航分段点击无法切换 ([dfc9d49](https://github.com/VOD-Studio/violet/commit/dfc9d49178cb5a1cada648205a7fd3d54a3e2e21))
* **toc:** 修复目录点击正文跳变 ([ac842d3](https://github.com/VOD-Studio/violet/commit/ac842d3ead288db44a1c67323ba8789215258c30))
* **toc:** 统一目录锚点导航与滚动定位 ([36c96b9](https://github.com/VOD-Studio/violet/commit/36c96b92d2a9d81aae5b1320f2a52cfd04bb8e29))
* **ui:** 状态色实色与前景对齐 WCAG AA ([11ca6be](https://github.com/VOD-Studio/violet/commit/11ca6bece44e89a871ed89128b0e9529bbb0ec3b))

## [2.8.46](https://github.com/VOD-Studio/violet/compare/v2.8.45...v2.8.46) (2026-09-28)


### 新增

* **design-system:** 将营造法式扩展为组件库手册 ([dece64d](https://github.com/VOD-Studio/violet/commit/dece64dda5033709e2c2b33ad6616976002bf48a))
* **design-system:** 色板页用色指引三节重造 ([6399219](https://github.com/VOD-Studio/violet/commit/63992192952eb72908ebdd0f29f0d7cedce5260b))
* **design-system:** 色板页重构为受控预览与明暗并列颜色章节 ([bc9de9f](https://github.com/VOD-Studio/violet/commit/bc9de9f5b7ecab1eea10efda063b6ad215655144))
* **design-system:** 颜色页角色化重构并收拢业务色 ([129e2ad](https://github.com/VOD-Studio/violet/commit/129e2ad6828802088852abb51cd11b2d65e106e2))
* **image-grid:** 为图片预览补充可访问名称 ([44039b4](https://github.com/VOD-Studio/violet/commit/44039b4ccd4d7c7d43849a7e058a8fd8b3979099))
* **shared-ui:** CodeCard 支持亮色形态行号演示与行数阈值折叠 ([87ba525](https://github.com/VOD-Studio/violet/commit/87ba5254616274ddcfd4c5e576bad38fa85c728f))
* **tweet:** 实现免凭据 X 原文转发流程 ([553d0ce](https://github.com/VOD-Studio/violet/commit/553d0ce1f5542c84127a47a88d14de793d15e8a9))
* **tweet:** 接入 X 转发与统一原文展示 ([ee222e0](https://github.com/VOD-Studio/violet/commit/ee222e0376b52ab6ce5fa917f6a75fad1e716629))
* **tweet:** 支持 X 推文免凭据转发 ([c64b4e4](https://github.com/VOD-Studio/violet/commit/c64b4e43163ae087db401752e294a1726f83027c))
* **tweet:** 添加共享 X 原文展示卡片 ([9bc7e98](https://github.com/VOD-Studio/violet/commit/9bc7e9852affb0249258f8de1e2e797409f74dd5))
* **tweet:** 添加聊天分享的当前原文查询 ([ea6102b](https://github.com/VOD-Studio/violet/commit/ea6102b30ebe36b133bbcbcfd916bfcc38485678))
* **ui:** 将语义主题样式纳入组件库 ([b3051cc](https://github.com/VOD-Studio/violet/commit/b3051cc13ed13f29ec150825ff6cd8de1b3a588e))
* **ui:** 组件库具备独立构建与打包能力 ([8ac834c](https://github.com/VOD-Studio/violet/commit/8ac834c5a68202baa7d5416ca474905496ca511a))
* 组件库提取与设计系统文档体系重构 ([1e5eab4](https://github.com/VOD-Studio/violet/commit/1e5eab41f90d2f85dc097a313c2fecc80db904e3))


### 修复

* **cartoon-popover:** 修复群组弹层描边错位与切换首帧文字重排 ([592276a](https://github.com/VOD-Studio/violet/commit/592276a3a097bc867717898d681e88c82632ee8f))
* **cartoon-popover:** 完全关闭后重开浮层不再从旧位置飞入 ([98ef645](https://github.com/VOD-Studio/violet/commit/98ef64530d64f83b6f445467cd8fc7cef26446a2))
* **design-system:** 色板页收敛为单根气泡群组 ([d949200](https://github.com/VOD-Studio/violet/commit/d949200fd0986d1d2253ee9c7bba9cd5b5f4b36a))
* **image-preview:** 修复嵌套弹窗的焦点与快捷键 ([8de237d](https://github.com/VOD-Studio/violet/commit/8de237ddb969c64512eeda6d6870c06ff703204e))
* **tweets:** 外部推文组件迁移组件库导入 ([49dcb33](https://github.com/VOD-Studio/violet/commit/49dcb33030ded26a5728b83190c7a98649e2d057))


### 重构

* **design-system:** 指南正文按章节路由化并懒加载 ([362befd](https://github.com/VOD-Studio/violet/commit/362befd0119f2fb8575f9556ede63e5d3f01be99))
* **design-system:** 文档页示例代码与渲染同源化 ([9a7c1cd](https://github.com/VOD-Studio/violet/commit/9a7c1cdca771a60c0aa9f76f3473728c173ad48c))
* **design-system:** 目录统一为单一卷别结构并移除重复章节 ([5859df3](https://github.com/VOD-Studio/violet/commit/5859df38814c0ef8e873064bc7232099430d4547))
* **design-system:** 组件文档页演示迁移至 CodeCard ([dfeb425](https://github.com/VOD-Studio/violet/commit/dfeb425d5a26cbe295e1654f2df505c8a9063f67))
* **shared-ui:** 代码卡主题收敛为缺省双主题的两值形态 ([c2755c0](https://github.com/VOD-Studio/violet/commit/c2755c0d3c6fa1d5494bd2ee960aca90f4884a7c))
* **shared-ui:** 代码卡改双主题高亮并以 children 提供演示区 ([f3ab26e](https://github.com/VOD-Studio/violet/commit/f3ab26eeb978d14a56b4ac7da2bd3b533ea98440))
* **shared-ui:** 通用组件迁入 @violet/ui 组件库 ([b2b802a](https://github.com/VOD-Studio/violet/commit/b2b802a26ecaae74fd8dd33df72c310c5869004e))
* **tweet:** 将推文缓存键归入实体层 ([5f41a54](https://github.com/VOD-Studio/violet/commit/5f41a54e9ea8c020c032267950b7c37a24ad96a0))
* **tweet:** 将聊天分享状态归入实体层 ([1dfeb0b](https://github.com/VOD-Studio/violet/commit/1dfeb0b756e70ee013ab1277023f0bb44457704c))
* **ui:** brand 语义色全量迁移为 primary ([8bca851](https://github.com/VOD-Studio/violet/commit/8bca8514f4b2a94c8cfc380c25f44609f71200cd))
* **ui:** 将组件变体迁移到 tailwind-variants ([5c428ea](https://github.com/VOD-Studio/violet/commit/5c428ea7e20f2554c4d6ed90d3a73b45fc28d5ee))
* **ui:** 语义色明暗定义迁移 light-dark() ([7a8af01](https://github.com/VOD-Studio/violet/commit/7a8af01538a70f24e97948a6ff20d914bd50fee6))

## [2.8.45](https://github.com/VOD-Studio/violet/compare/v2.8.44...v2.8.45) (2026-09-28)


### 新增

* **badge:** 添加徽章与角标组件 ([075565e](https://github.com/VOD-Studio/violet/commit/075565ec45caa2b35ca5a092f9f70f83e4b539aa))
* **chat:** 改造聊天外观工作区 ([54783e0](https://github.com/VOD-Studio/violet/commit/54783e0d3d5060bc8d5013427365b00cc0b11069))


### 修复

* **cartoon-popover:** 恢复气泡开合描线动画 ([f843be9](https://github.com/VOD-Studio/violet/commit/f843be968a3fbcb314537c026edfbaa4e09d2a48))
* **chat:** 分类菜单流体滑动并锁定预览舞台高度 ([b0b1e3f](https://github.com/VOD-Studio/violet/commit/b0b1e3fd39a4dbdc5c424777e446ba9fe67cf5ea))
* **chat:** 外观预览只保留对方视角单条消息 ([187a1bb](https://github.com/VOD-Studio/violet/commit/187a1bb7e72863fd7a316080660321b29654db4f))
* **chat:** 徽章改四列网格陈列修复铺满排版 ([4053e34](https://github.com/VOD-Studio/violet/commit/4053e34e0449ab3ae16b978aff62ad73b5b939a9))
* **chat:** 统一默认与主题气泡尺寸 ([3b9437f](https://github.com/VOD-Studio/violet/commit/3b9437f0d8263a6388c8416e89be1c62023a99d5))
* **chat:** 补齐徽章选中描边 ([ddd61de](https://github.com/VOD-Studio/violet/commit/ddd61de2dd7259961dd09c16858408c9324fed56))
* **header:** 修复未读角标裁切 ([6f08702](https://github.com/VOD-Studio/violet/commit/6f08702ce9bfd57b8f50628451d2c092c034335a))
* **theme:** 修复主题切换器水合首帧不一致 ([22c334d](https://github.com/VOD-Studio/violet/commit/22c334d06af2cad1c69b6846db87ac3fe19c544a))


### 重构

* **chat:** 外观选择改为分栏布局并去除选项卡片 ([37cad7f](https://github.com/VOD-Studio/violet/commit/37cad7f702586453f36a10e8f1a30856a4c316a5))
* **chat:** 外观选择界面重排为QQ式目录与展架 ([8310f39](https://github.com/VOD-Studio/violet/commit/8310f397d22b681192f4b1b1de766220d53e2d37))
* **chat:** 外观选项按素材形态重排布局 ([f49234b](https://github.com/VOD-Studio/violet/commit/f49234b975285e218e7567cfa5c04ad444ee8547))
* **chat:** 气泡主题改大格网格陈列 ([f70d61a](https://github.com/VOD-Studio/violet/commit/f70d61a765229521519bde15c2a8dcd8aec0b2e0))
* **chat:** 聊天外观入口收敛到会话列表侧栏 ([2a3133d](https://github.com/VOD-Studio/violet/commit/2a3133da067a175819d8ed410ed45a6ba13b41c9))
* **chat:** 聊天外观改为右侧装扮面板并对齐品牌视觉 ([dee693a](https://github.com/VOD-Studio/violet/commit/dee693a6472fdf908590523d3411d952cb01e21f))

## [2.8.44](https://github.com/VOD-Studio/violet/compare/v2.8.43...v2.8.44) (2026-09-25)


### 新增

* **cartoon-popover:** 气泡轮廓改为尾巴起笔的一笔描线 ([f592655](https://github.com/VOD-Studio/violet/commit/f592655fa56512b4e63513cb1966d584269157cf))
* **chat:** 在聊天框补全 Bot 斜杠命令 ([632fdc2](https://github.com/VOD-Studio/violet/commit/632fdc2c73d55ec4521f3e4b751a1f471b39f115))
* **chat:** 支持 Bot 命令目录发布与查询 ([a1ba36b](https://github.com/VOD-Studio/violet/commit/a1ba36bbf56ef7eee63c1ca2ae7d170167428dbf))
* **chat:** 支持聊天 Bot API 与斜杠命令 ([498af3c](https://github.com/VOD-Studio/violet/commit/498af3cbc157e45c056651035f68823a235e2658))
* **design-system:** 多级展开左侧竖线增加组选中流体注入动效 ([62eda79](https://github.com/VOD-Studio/violet/commit/62eda794bac51edccd10cad135a712f3043ff98b))
* **design-system:** 完善营造法式导航体系与基础组件质感 ([928153b](https://github.com/VOD-Studio/violet/commit/928153b8e6b8628c6f1956740ceaf95ba6226831))
* **design-system:** 对齐 HeroUI 完整组件文档规范 ([ce5e189](https://github.com/VOD-Studio/violet/commit/ce5e1891536bcffaf42f11e0e61fffafe1f7aac2))
* **design-system:** 按 HeroUI 规范重构评论组件文档页 ([409b6f4](https://github.com/VOD-Studio/violet/commit/409b6f47bcb1b809e7d7b35031ce3a7df161de7a))
* **design-system:** 新增评论区组件文档页 ([dc6d0c1](https://github.com/VOD-Studio/violet/commit/dc6d0c112107a0843cf8593a4f7b2b62fc2f4040))
* **design-system:** 演示面板改为一体化舞台卡片并统一中文文案 ([8667755](https://github.com/VOD-Studio/violet/commit/866775547e9a7d3a8ea7c60db6d2ad8f2fcb2859))
* **design-system:** 组件文档代码区改为浅色主题折叠面板 ([da7709b](https://github.com/VOD-Studio/violet/commit/da7709b36b3e1c7a00904c45afde68044e9729d1))
* **design-system:** 重新设计营造法式多路由与典籍导航体系 ([383cdd7](https://github.com/VOD-Studio/violet/commit/383cdd70c6929c8abc62b0a1a24f924ee69cd62f))
* **shared-ui:** 卡通气泡改用弹簧动力学动效 ([94440c1](https://github.com/VOD-Studio/violet/commit/94440c1a369705368cfda2e4576bc00d8c885145))
* **shared-ui:** 实现 CartoonPopoverGroup 连续平滑滑动与自适应形变 ([853bbdb](https://github.com/VOD-Studio/violet/commit/853bbdb5f711dd541a81eab6403b26460c30df26))
* **shared-ui:** 实现卡通风格 Popover 通用组件 ([92a0a87](https://github.com/VOD-Studio/violet/commit/92a0a87b867447abf2c0e5e84857e31f0fa96a21))
* **shared-ui:** 新增多级树导航组件 TreeNav 并支持最多 4 级 ([c8b2ed1](https://github.com/VOD-Studio/violet/commit/c8b2ed1fb68ff0875eff7376b497b59e03e0c574))


### 修复

* **cartoon-popover:** 修复重新悬停跨位飞入 ([084ae39](https://github.com/VOD-Studio/violet/commit/084ae39466b7efa9c9569d33a1c15d7b787b748a))
* **cartoon-popover:** 缩小对白气泡尾巴 ([168c395](https://github.com/VOD-Studio/violet/commit/168c395f253253b03282211f272ee1555cb23bb1))
* **cartoon-popover:** 重设计 Dark 气泡的配色与显影 ([c45d603](https://github.com/VOD-Studio/violet/commit/c45d60352db00df207945649142820f9dffae91f))
* **chat:** 群聊命令仅投递开头寻址的 Bot ([2387b75](https://github.com/VOD-Studio/violet/commit/2387b75ec57bc4a71b0de4cddd9197741da166d7))
* **design-system:** 二级菜单平滑缓动滚动与滑动指示器 ([22f7507](https://github.com/VOD-Studio/violet/commit/22f7507915631d37e604e850cfd46812b13d9a1c))
* **design-system:** 优化组件演示卡片代码对比度与展开交互 ([e963689](https://github.com/VOD-Studio/violet/commit/e9636897d371d1c3cccfddf56108072d3a064981))
* **design-system:** 修复代码示例收起卡顿 ([3432b79](https://github.com/VOD-Studio/violet/commit/3432b79feeba4c43cbbcbaefd826cf9d80b9ee48))
* **design-system:** 复制按钮零遮挡与表单空值渲染优化 ([3e7c6bf](https://github.com/VOD-Studio/violet/commit/3e7c6bf025cf9db0aba12c67839768574962555f))
* **design-system:** 对齐侧栏吸附位置 ([40a51ab](https://github.com/VOD-Studio/violet/commit/40a51abb2e57611a3f53bf2c71f4ece47b955782))
* **design-system:** 收紧组件文档代码区排版 ([a57ec19](https://github.com/VOD-Studio/violet/commit/a57ec199449de655e987174c0e84122d6152e6d4))
* **design-system:** 文档界面文案中文化并精修折叠胶囊 ([173aace](https://github.com/VOD-Studio/violet/commit/173aace78f3fd59c1a18cece52c679a137e2affe))
* **design-system:** 根除全屏快照闪烁与接入纯Tween流体滑动指示器 ([2bc2391](https://github.com/VOD-Studio/violet/commit/2bc2391fdfed2d471cfab7c7bc946076a0135f39))
* **design-system:** 组件文档正文限宽居中适配大屏 ([2019507](https://github.com/VOD-Studio/violet/commit/2019507cfb17546da13fee7b8f4c0f7f3a71fbce))
* **design-system:** 组件演示与代码块统一为等宽排版 ([f342c05](https://github.com/VOD-Studio/violet/commit/f342c0588efa25dcf2b280fabfec66dedd72996a))
* **design-system:** 组件目录子项改用组件名命名 ([3e88d14](https://github.com/VOD-Studio/violet/commit/3e88d14cb9a960ca2803b767d1e5e8f008f498be))
* **shared-ui:** 优化 Button 加载过渡与点击反馈 ([b9886c5](https://github.com/VOD-Studio/violet/commit/b9886c5677746dc8f00365a1c9360dd9a8f93e01))
* **shared-ui:** 修复卡通气泡群组三类位移与贴边缺陷 ([a705e32](https://github.com/VOD-Studio/violet/commit/a705e32304b5ff2de8cdbd9a1cf7242d687e790d))
* **shared-ui:** 修复卡通气泡边框穿透并移除强制虚线 ([ebdb9de](https://github.com/VOD-Studio/violet/commit/ebdb9de8c51bf9df35532819792d917d1270bf20))
* **shared-ui:** 卡通气泡群组宽度改为最小宽度内容撑开 ([c18d45b](https://github.com/VOD-Studio/violet/commit/c18d45b0d6489bb74d7d71aa5bb8e6332606268f))
* **web:** 锁定 seroval 1.6.7 解决 isStream 缺失报错 ([865855c](https://github.com/VOD-Studio/violet/commit/865855c277d2676bee609311e35af21c642a5020))


### 重构

* **button:** 移除废弃品牌按钮变体 ([cae9949](https://github.com/VOD-Studio/violet/commit/cae994995fa87349489729f8eccf5112186b291a))
* **design-system:** 抽取组件文档公共基建并泛型化参数表格 ([4dd7cb9](https://github.com/VOD-Studio/violet/commit/4dd7cb961ac3f168331a194e706b86bba0107f0f))
* **design-system:** 演示卡片重构为预览与代码视图切换 ([3b8ba68](https://github.com/VOD-Studio/violet/commit/3b8ba68486f238df112441c8402597e2912891c9))
* **design-system:** 目录导航迁移至公共组件 TreeNav ([8015cf3](https://github.com/VOD-Studio/violet/commit/8015cf3507ff14ff0616fed994d4aa23d2117e83))
* **shared-ui:** 移除怪异思考小天线并禁止使用Sparkles图标 ([fd9930e](https://github.com/VOD-Studio/violet/commit/fd9930e4293a392c408f5f535f92e0d05acecd6f))
* **shared-ui:** 重构 Button 触感质感与功能扩展 ([0fa279c](https://github.com/VOD-Studio/violet/commit/0fa279c7d203b91328c68820469648e215c6a4db))
* **shared-ui:** 重构 Checkbox 触感质感并补齐三态支持 ([486f088](https://github.com/VOD-Studio/violet/commit/486f088b4e765dc6c36dd657d48c0766f34e0700))
* **web:** 全局迁移 cn 导入至 cn 独立包并清理旧依赖 ([571782d](https://github.com/VOD-Studio/violet/commit/571782dab67ef18a91313fe4de892d3a622d7bd5))

## [2.8.43](https://github.com/VOD-Studio/violet/compare/v2.8.42...v2.8.43) (2026-09-23)


### 新增

* **design-system:** 全域清退三方动画依赖并补全高频交互动效 ([698e674](https://github.com/VOD-Studio/violet/commit/698e67433a26ebd126569c5c1baff04e97fa26d6))
* **design-system:** 动效库解耦三方依赖并扩充交互类动效 ([74109b6](https://github.com/VOD-Studio/violet/commit/74109b63b2dc97d835fdcf23f08b03d998a006ea))
* **design-system:** 动效章程自研体系重塑与色板生成器升级 ([#418](https://github.com/VOD-Studio/violet/issues/418)) ([1c61bae](https://github.com/VOD-Studio/violet/commit/1c61baedc711fbd7d4669660dc6a97257638635e))
* **design-system:** 动效章程重塑为可复用效果库画廊 ([d313886](https://github.com/VOD-Studio/violet/commit/d3138869f5e09d855ccbeb23f69f3a7ebe7976f3))
* **design-system:** 动效章程重构为四职责体系与真实动效样例 ([d50e78e](https://github.com/VOD-Studio/violet/commit/d50e78e252209e6e291864dd2720c638f36d40fa))
* **design-system:** 扩充常驻持续循环动效原语 ([ff6ae2c](https://github.com/VOD-Studio/violet/commit/ff6ae2cf55c61a4d60e6d62897fb913be945764f))
* **design-system:** 新增流水波浪线动效 ([bb5a61a](https://github.com/VOD-Studio/violet/commit/bb5a61af1035f38b88d0de3dc3ef65aee90d6802))
* **design-system:** 移除模糊聚焦并落地文字下划线与引用线动效 ([2f08847](https://github.com/VOD-Studio/violet/commit/2f08847bc466b22c0a0d0f04a1dc550d870ed73f))
* **design-system:** 计数气泡升级为逐位比对动效并清理折叠展开组件 ([e8be447](https://github.com/VOD-Studio/violet/commit/e8be447478aa9093edfd2141ca45b00c026aa0f4))
* **design-system:** 重构功能色体系与色板生成器 ([b0165be](https://github.com/VOD-Studio/violet/commit/b0165bed0b976e4478d6ad62ac74a5e40ba7f0dd))


### 修复

* **design-system:** 修复复制按钮形态突变与定时器泄露 ([1db3995](https://github.com/VOD-Studio/violet/commit/1db3995287726c9d2f28627cb740c4578d4dddad))
* **design-system:** 修复首屏闪烁、重构波浪线为裁剪揭示并拉开逐词与级联质感区隔 ([641c7ad](https://github.com/VOD-Studio/violet/commit/641c7ad12826e32e89dd1e078e997df748b31d85))
* **design-system:** 移除违规微浮动效、重构折叠展开视差并根治气泡闪烁 ([0dccc74](https://github.com/VOD-Studio/violet/commit/0dccc74f632e4d5060898d838377979b5bd94fac))


### 重构

* **design-system:** 复用 shared/ui/segmented 分段器组件 ([6d0b4a7](https://github.com/VOD-Studio/violet/commit/6d0b4a70bacb0aa577159aa4a35b30e34f0ca311))
* **design-system:** 重构品牌色阶算法与功能色卡片美学排版 ([ee49dfa](https://github.com/VOD-Studio/violet/commit/ee49dfad2de22bd9b2cc3a700a5e813a6ecdfeeb))

## [2.8.42](https://github.com/VOD-Studio/violet/compare/v2.8.41...v2.8.42) (2026-09-23)


### 新增

* **design-system:** 营造法式页新增色板生成器与菜单工作台 ([#414](https://github.com/VOD-Studio/violet/issues/414)) ([27b842e](https://github.com/VOD-Studio/violet/commit/27b842e9a074096074a815de8186a06b038c6b8f))

## [2.8.41](https://github.com/VOD-Studio/violet/compare/v2.8.40...v2.8.41) (2026-09-22)


### 新增

* **design-system:** token 词典章节与运行时探针及防漂移对账 ([a62606d](https://github.com/VOD-Studio/violet/commit/a62606d063f936a992bfd4a82142af08de5042a5))
* **design-system:** 布局规格与动效章程章节 ([ebf208e](https://github.com/VOD-Studio/violet/commit/ebf208e3cdaaffc0253b58d29f8463915797e6c5))
* **design-system:** 快速决策表章节与裁定清单 ([01fc654](https://github.com/VOD-Studio/violet/commit/01fc654a326ecc66e6e33e498f7ff7dc36f775f9))
* **design-system:** 新增营造法式设计系统页面 ([#408](https://github.com/VOD-Studio/violet/issues/408)) ([e11d0fe](https://github.com/VOD-Studio/violet/commit/e11d0fe8ca965d9349c17acf02bc67a770ac1f57))
* **design-system:** 生成器语义角色补全对齐现行 token ([b5bee1d](https://github.com/VOD-Studio/violet/commit/b5bee1d8c4d0e981654320ac0ea8830c757c16eb))
* **design-system:** 组件活样例章节 ([bf65566](https://github.com/VOD-Studio/violet/commit/bf655660e4cea9cdd0fa1c031b4057a4087d76a1))
* **design-system:** 色板生成器重做为给主色推整板 ([130bf47](https://github.com/VOD-Studio/violet/commit/130bf4754235d2b2b8d5dad8e56f1a1327c3523a))
* **design-system:** 色板生成器章节 ([3da1489](https://github.com/VOD-Studio/violet/commit/3da1489ed24542de4d0270f29bea2198a30f17f6))
* **design-system:** 营造法式骨架页与更多入口 ([31bd285](https://github.com/VOD-Studio/violet/commit/31bd28599f620faad67db91804697ee340d818ef))
* **theme:** 新增 --font-serif 宋体字体映射 ([b4d9693](https://github.com/VOD-Studio/violet/commit/b4d9693d9f484155f4216bd28703529cd865d376))


### 修复

* **design-system:** 投影浮起样例与红线改正 ([fd6f6e7](https://github.com/VOD-Studio/violet/commit/fd6f6e7ba5855de0042c44c54eccd222c0334005))
* **design-system:** 浮起感语义更正为唯一软影配方 ([ea00a36](https://github.com/VOD-Studio/violet/commit/ea00a367a9b2d7edee6040d7273dee421125fc46))
* **tweets:** 推文编辑器幽灵 token 替换为真实弱背景 ([0f1bbde](https://github.com/VOD-Studio/violet/commit/0f1bbde5339419ed3e2a63ab197e698cda28a609))
* **ui:** brand 按钮移除投影 ([19c0096](https://github.com/VOD-Studio/violet/commit/19c0096950fb8a6e29263f2563b501fdfa511e5f))
* **web:** 清扫剩余 bg-surface 幽灵类 ([37a3ab8](https://github.com/VOD-Studio/violet/commit/37a3ab88d068878e49ddd91833f1508f1b7c759f))


### 重构

* **shared-lib:** color-math 新增 hexToOklch 反向换算 ([f5327a6](https://github.com/VOD-Studio/violet/commit/f5327a64d2365508ec805fa1c5f77bb90a27d4df))
* **shared-lib:** CSS 变量探针上提共享层 ([b00179d](https://github.com/VOD-Studio/violet/commit/b00179d8d1e9a7c2ff7eafab3c1dc3fcc3d32769))
* **shared-lib:** 将 color-math 上提共享层 ([103eb55](https://github.com/VOD-Studio/violet/commit/103eb553ccf4341fb84e30ea25cdfa195e6d9bb5))

## [2.8.40](https://github.com/VOD-Studio/violet/compare/v2.8.39...v2.8.40) (2026-09-21)


### 新增

* **lab:** 新增冷香紫罗兰主题色彩展示页 ([8081424](https://github.com/VOD-Studio/violet/commit/8081424b699b90744a998b4e556e88c5e07212f1))
* **theme:** 重新设计全站冷香紫罗兰主题色体系与组件样式 ([09faa0d](https://github.com/VOD-Studio/violet/commit/09faa0d33bce4a23a2e4dea229d29b1c175abe30))
* **theme:** 重设计冷香紫罗兰主题色体系并新增色彩实验室 ([#399](https://github.com/VOD-Studio/violet/issues/399)) ([42d7be8](https://github.com/VOD-Studio/violet/commit/42d7be809fd7edf4b84968009e6f408caac47369))


### 修复

* **chat:** 调整悬停时间戳至气泡外侧 ([4efb695](https://github.com/VOD-Studio/violet/commit/4efb695b4a84eedd444b30f87cab35fc7295eb44))
* **lab:** 增强色彩实验室剪贴板降级与无障碍合规审计 ([3e04ec8](https://github.com/VOD-Studio/violet/commit/3e04ec8753e3e94926e081eb1d5b2a2eef86a7cc))
* **lab:** 完善色彩实验室双域并置、表面文字对比度与组件演练 ([48c6b66](https://github.com/VOD-Studio/violet/commit/48c6b661bac8e1746808a952fd30897d4f42b827))
* **theme:** 修复主题 cookie 写入在非安全上下文崩溃 ([55f88e0](https://github.com/VOD-Studio/violet/commit/55f88e05fa2316c9db3ac96b05791513982fb5d6))
* **theme:** 修复暗色模式层叠覆盖与色域裁剪 ([96756cf](https://github.com/VOD-Studio/violet/commit/96756cff2a10f5f9a272beb1753c5fcf810318f0))

## [2.8.39](https://github.com/VOD-Studio/violet/compare/v2.8.38...v2.8.39) (2026-09-21)


### 修复

* **chat:** 修复消息气泡布局 ([#397](https://github.com/VOD-Studio/violet/issues/397)) ([0ac860e](https://github.com/VOD-Studio/violet/commit/0ac860e8f5cdd1eeff199088e07a820c901a4543))

## [2.8.38](https://github.com/VOD-Studio/violet/compare/v2.8.37...v2.8.38) (2026-09-21)


### 新增

* **comment:** 新增全站最新已审核评论公开端点 ([c63480d](https://github.com/VOD-Studio/violet/commit/c63480dd2176805415a73a66128df67bddc8962b))
* **home:** 首页尺素区接入真实评论 ([fd81e55](https://github.com/VOD-Studio/violet/commit/fd81e55cee0e0fbd2ae214a0fc93162368c674da))
* **posts:** 文章正文标题悬停显露章节锚点 ([e252b90](https://github.com/VOD-Studio/violet/commit/e252b90f3da6a43974e2b71d0634ca7579c74c0c))
* 首页尺素区接入真实评论与文章阅读体验优化 ([#395](https://github.com/VOD-Studio/violet/issues/395)) ([e5d2e73](https://github.com/VOD-Studio/violet/commit/e5d2e7387d7bd74f58dbf060915ea80071a0eb26))


### 修复

* **posts:** 文章内容列与封面图宽度对齐 ([28aa07b](https://github.com/VOD-Studio/violet/commit/28aa07b9f52a1951b21720d3d4f61088a2e35c3c))
* **posts:** 文章目录移至右侧浮层不再占据正文空间 ([a31a47d](https://github.com/VOD-Studio/violet/commit/a31a47dbcd364d598f07fcf514db0a1b35077965))
* **posts:** 阅读轨迹强调色跟随品牌主题 ([7455676](https://github.com/VOD-Studio/violet/commit/74556764b6983c5c827af20768f39dcce37a5de8))


### 重构

* **shared:** AnchoredHeading 支持透传 inline style ([2b8afe8](https://github.com/VOD-Studio/violet/commit/2b8afe85bed5b9256a64223da26e83c3528e99c2))

## [2.8.37](https://github.com/VOD-Studio/violet/compare/v2.8.36...v2.8.37) (2026-09-20)


### 修复

* **migrations:** 消除重复的迁移版本号 119 ([#393](https://github.com/VOD-Studio/violet/issues/393)) ([c03bd1e](https://github.com/VOD-Studio/violet/commit/c03bd1eabeabacc6d76158b96c19971b00f66b5e))

## [2.8.36](https://github.com/VOD-Studio/violet/compare/v2.8.35...v2.8.36) (2026-09-20)


### 新增

* **notifications:** 铃铛接入推文互动与浏览器通知开关 ([196e69e](https://github.com/VOD-Studio/violet/commit/196e69e8588fea2ee9c910ac998db8073b5b9940))
* **notification:** 完善推文互动与浏览器通知 ([#390](https://github.com/VOD-Studio/violet/issues/390)) ([37fe848](https://github.com/VOD-Studio/violet/commit/37fe8487a33d952216d1ef5536f19ea5d0f4364f))
* **notification:** 推文互动事件写入站内通知 ([7e8a61f](https://github.com/VOD-Studio/violet/commit/7e8a61f52cd08146b1dcd92a440ca3b8349014ce))
* **notification:** 站内通知接入浏览器 Web Push ([f5010e9](https://github.com/VOD-Studio/violet/commit/f5010e9c1c85482faef5817f19659c5fbfcc30de))
* **notification:** 通知来源新增推文互动四类 ([d1eddba](https://github.com/VOD-Studio/violet/commit/d1eddba8a5e3c97f0f77d48620efb86e94fdcc81))
* **tweet:** 发布推文互动事件供通知订阅者消费 ([a58b46e](https://github.com/VOD-Studio/violet/commit/a58b46ece1bd8d195f95dd4a631122c215eff0ff))
* **tweet:** 新增点赞、转发与评论的互动领域事件 ([4108f00](https://github.com/VOD-Studio/violet/commit/4108f0029422e7f6e1d2568298bc3273b8013135))


### 修复

* **chat:** 外观预览时间戳同步气泡外位置 ([dc4bea3](https://github.com/VOD-Studio/violet/commit/dc4bea3512fdd1b9286ba7bb7df5cc4b82301d86))
* **chat:** 放大消息流头像尺寸 ([830a4d8](https://github.com/VOD-Studio/violet/commit/830a4d8df6e3d5074298aa6c2638a61904d55d04))
* **chat:** 消息时间戳移到气泡外悬停展示 ([825969b](https://github.com/VOD-Studio/violet/commit/825969bbafcec0a06ab3f7bd574588b7aacd6926))
* **comments:** 提及浮层跟随键盘高亮滚动 ([b26f5f2](https://github.com/VOD-Studio/violet/commit/b26f5f2026da1fb887ccff1dc3b50dcc1100f847))


### 重构

* **shared:** 推送 service worker 改为站点级共用 ([67f42e5](https://github.com/VOD-Studio/violet/commit/67f42e5b2436143f2bb1402b0a2d50824e7c692a))
* **shared:** 浏览器推送授权流程上提到 shared ([ffbd9eb](https://github.com/VOD-Studio/violet/commit/ffbd9eb05d49718b9e84fe1372c2c9f66b9d8488))
* **webpush:** 发送器抽出域中立的投递接口 ([ea4f848](https://github.com/VOD-Studio/violet/commit/ea4f848ce37d88696a248d2c9b2a043cb8819a04))

## [2.8.35](https://github.com/VOD-Studio/violet/compare/v2.8.34...v2.8.35) (2026-09-20)


### 新增

* **about:** 重设计公开档案页面 ([755cce4](https://github.com/VOD-Studio/violet/commit/755cce4d7da479d1fed185b1f13d716f61a20502))
* **system:** 完成系统面板五页签 ([2ddb175](https://github.com/VOD-Studio/violet/commit/2ddb175b2793fb1085447c02f8749830cfa4f3e2))
* **system:** 完成系统面板五页签 ([#387](https://github.com/VOD-Studio/violet/issues/387)) ([0fc77c5](https://github.com/VOD-Studio/violet/commit/0fc77c57ace6ed9d2f79f75ca7832d601e463397))
* **system:** 实现数据库运维服务链路 ([1ad1a5c](https://github.com/VOD-Studio/violet/commit/1ad1a5c45aae25a29dd4deedaa90d3aa27edf3de))
* **system:** 暴露数据库外键关系 ([23023d7](https://github.com/VOD-Studio/violet/commit/23023d7b727dfdd12eb983e00126e0b77b266eb8))
* **system:** 添加交互式数据库关系图 ([16cdcca](https://github.com/VOD-Studio/violet/commit/16cdccaa5234059d537eb3a023d049894c7bcedc))


### 修复

* **about:** 对齐参考页重写叙事与技术栈 ([97c7f26](https://github.com/VOD-Studio/violet/commit/97c7f26a360d78bbcc7d1144ad4c6435ea081830))
* **about:** 重写页面叙事并移除章节索引 ([1684110](https://github.com/VOD-Studio/violet/commit/1684110210698d8c018ba34a34fc7e8b02527495))
* **api-client:** 保留二进制响应错误信息 ([a99e8b1](https://github.com/VOD-Studio/violet/commit/a99e8b13695753a1cdc1e871b3f7f5b7415049d7))
* **system:** 消除 SQL 控制台输入卡顿 ([ede2fad](https://github.com/VOD-Studio/violet/commit/ede2fad09d53a6245897f765924aa3d56df27f34))
* **system:** 说明活动查询采样语义 ([b7d9177](https://github.com/VOD-Studio/violet/commit/b7d9177d7481f2ca54a59d6e8a304f0ffa2f2e6b))

## [2.8.34](https://github.com/VOD-Studio/violet/compare/v2.8.33...v2.8.34) (2026-09-17)


### 修复

* **migrations:** 恢复 118 迁移建表语句换行 ([#384](https://github.com/VOD-Studio/violet/issues/384)) ([b8c60b3](https://github.com/VOD-Studio/violet/commit/b8c60b3e9b9db85805175b1bddec1cf3438d3b11))

## [2.8.33](https://github.com/VOD-Studio/violet/compare/v2.8.32...v2.8.33) (2026-09-17)


### 新增

* **chat:** 佩戴徽章并接入消息流与管理端授予 ([7bddaf0](https://github.com/VOD-Studio/violet/commit/7bddaf0cc6db2510377793a66759c1266eb31a0e))
* **chat:** 保存聊天外观并提供账号级查询接口 ([64ce8b8](https://github.com/VOD-Studio/violet/commit/64ce8b899e5df9929ca5ddc76c6fabb46c49f002))
* **chat:** 外观编辑器改用纸面弹窗 ([1feeb47](https://github.com/VOD-Studio/violet/commit/1feeb47d089a4a01f8b6a3be611b28d9a15a2e00))
* **chat:** 接入头像挂件和自适应消息气泡 ([2d1f1e8](https://github.com/VOD-Studio/violet/commit/2d1f1e8a76c8c6d9428ebe94cf92ef006f577779))
* **chat:** 新增聊天徽章持有台账与授予管理接口 ([f2fbd64](https://github.com/VOD-Studio/violet/commit/f2fbd64e2c968a5cfddb84d42b0be5ec64c0a200))
* **chat:** 账号级聊天外观与徽章系统 ([e4a13cf](https://github.com/VOD-Studio/violet/commit/e4a13cf275773ef8201eba21824875b0db275268))
* **chat:** 重设计外观编辑器为预览加分类面板 ([1b34cda](https://github.com/VOD-Studio/violet/commit/1b34cdab48621c210b1f587253d67021d167fbf6))


### 修复

* **chat:** 徽章佩戴写入外观偏好表 ([cdbbdf7](https://github.com/VOD-Studio/violet/commit/cdbbdf7c039a6b9e01f59d10583b4fcf18fdb31e))

## [2.8.32](https://github.com/VOD-Studio/violet/compare/v2.8.31...v2.8.32) (2026-09-16)


### 新增

* **chat:** 向发送者回传客户端消息标识 ([bec72bf](https://github.com/VOD-Studio/violet/commit/bec72bf8a3b1d58faf7465dcc61fddee73b7f558))
* **chat:** 统一所有消息的乐观发送 ([c09bf0e](https://github.com/VOD-Studio/violet/commit/c09bf0e41a73d3610233ae8be54c2fc53df25ca2))
* **chat:** 统一消息乐观发送与浏览器通知修复 ([#379](https://github.com/VOD-Studio/violet/issues/379)) ([8727c1d](https://github.com/VOD-Studio/violet/commit/8727c1de1213908f13190e383e2b1222a96046c0))
* **composer:** 保留待上传图片的本地占位符 ([0263c30](https://github.com/VOD-Studio/violet/commit/0263c30df97529ac3a02f46faaf9a40af4e8e925))


### 修复

* **chat:** 保留临时推送失败后的浏览器订阅 ([e776be9](https://github.com/VOD-Studio/violet/commit/e776be9f11196497a05dd70c6ecd8d8014b77472))
* **chat:** 恢复连续消息的浏览器通知提醒 ([a573c15](https://github.com/VOD-Studio/violet/commit/a573c159509934378489300bf95028c76f89aa35))
* **chat:** 按实际订阅状态切换浏览器通知 ([8dde66a](https://github.com/VOD-Studio/violet/commit/8dde66a4052873b8678d6768a7d457d8ab9cdee8))


### 重构

* **upload:** 支持图片上传任务在提交后继续运行 ([c21dd8d](https://github.com/VOD-Studio/violet/commit/c21dd8d9b2b681839af4d4000bf045684ca9ee66))

## [2.8.31](https://github.com/VOD-Studio/violet/compare/v2.8.30...v2.8.31) (2026-09-16)


### 新增

* **web:** 个人中心挂载 Tool 方言作用域 ([eb5da42](https://github.com/VOD-Studio/violet/commit/eb5da42b5b1f1985ce439bd105f829a281531f18))
* **web:** 后台当前导航指示条改品牌强调色 ([e7816ee](https://github.com/VOD-Studio/violet/commit/e7816ee54973b5c58be549cb80f6735eef923f32))
* **web:** 图集页标题头统一 PageHeader 并支持副标题 ([9f75751](https://github.com/VOD-Studio/violet/commit/9f75751f8daab311c96995f40cbfc5fd2a60d847))
* **web:** 媒体查看器与灯箱落 Immersive 方言 ([07a1df5](https://github.com/VOD-Studio/violet/commit/07a1df5b96488770e95d4083f76d5d6cd8ba4384))
* **web:** 按页面家族完成全站视觉方言迁移 ([b02363d](https://github.com/VOD-Studio/violet/commit/b02363d190cd1baa738235651db8b7e2fbefb171))
* **web:** 更新日志页迁移语义状态色并统一标题头 ([13193ad](https://github.com/VOD-Studio/violet/commit/13193ad26e563811c1f4558f881c7962b8551189))
* **web:** 聊天页挂载 Tool 方言作用域 ([f34ea2e](https://github.com/VOD-Studio/violet/commit/f34ea2e15d23dd746e78a76f8830b542fe9a9da3))


### 修复

* **web:** About 页光斑与技能卡迁移语义 token ([888e6fc](https://github.com/VOD-Studio/violet/commit/888e6fccbc96b94203b8ce212c399334626f3c52))
* **web:** Footer 色值迁移语义 token ([a8cbf70](https://github.com/VOD-Studio/violet/commit/a8cbf702c4604a8fd9738934317492868c4d782f))
* **web:** 公告 severity 配置迁移行为状态 token ([a7eedcc](https://github.com/VOD-Studio/violet/commit/a7eedccdbfe673697af238353b1c3a09bbb51f3c))
* **web:** 友链申请待审核印章改 warning token ([3c0bc98](https://github.com/VOD-Studio/violet/commit/3c0bc98e31d7d2b1e5147b3819b7acfa678a86be))
* **web:** 后台仪表盘状态色迁移语义 token ([0939dd9](https://github.com/VOD-Studio/violet/commit/0939dd9ec390e00de301ceed4996230afa6212c9))
* **web:** 工具方言焦点环映射品牌强调色 ([961160a](https://github.com/VOD-Studio/violet/commit/961160ad02a68030c56a6c87b221eb750704ce52))
* **web:** 推文互动操作色迁移 neon token ([4297814](https://github.com/VOD-Studio/violet/commit/4297814cf995b765ae9a19a5e1b70ca52d48e2eb))
* **web:** 文章阅读进度条改品牌渐变 ([6e6e10a](https://github.com/VOD-Studio/violet/commit/6e6e10aaa9df59fcee21394819ca8e22d8f239ee))
* **web:** 笔记后台状态色迁移语义 token ([dd13b31](https://github.com/VOD-Studio/violet/commit/dd13b31caa0dbb3eac6b97fc682d3a094e6cde20))
* **web:** 笔记页状态色迁移 success token ([74b8485](https://github.com/VOD-Studio/violet/commit/74b8485e373d12dc3dbf93e592c617c35f83de8c))
* **web:** 表情分组来源标签迁移语义 token ([aab99c8](https://github.com/VOD-Studio/violet/commit/aab99c8fd27445a0e9c3e4b7ad07e6cf393accdf))
* **web:** 设置与运维状态色迁移语义 token ([64e457e](https://github.com/VOD-Studio/violet/commit/64e457e1b02b532e50964b0fecef102a527561c8))
* **web:** 评论色阶迁移语义 token ([ae5240e](https://github.com/VOD-Studio/violet/commit/ae5240e0f61dcdfbe9112cbcd54c49e8e50a50d9))
* **web:** 返回顶部按钮改安静中性浮层 ([ee81fec](https://github.com/VOD-Studio/violet/commit/ee81fec4abff31da5327bf1f3fb354b3fb26728d))
* **web:** 通知铃铛与博客卡片 hover 色统一语义 token ([e1d8c54](https://github.com/VOD-Studio/violet/commit/e1d8c5412116dd48d07d241fa5d33ab9a814639d))

## [2.8.30](https://github.com/VOD-Studio/violet/compare/v2.8.29...v2.8.30) (2026-09-15)


### 新增

* **web:** 公开壳层统一挂载 Public Content 方言作用域 ([98172c8](https://github.com/VOD-Studio/violet/commit/98172c8d40412c320884a6aa36fc3904498fc4e9))
* **web:** 公开路由错误与 404 状态统一到真实页面几何 ([78fca54](https://github.com/VOD-Studio/violet/commit/78fca54f59b618db90f042b1ee2461e9c541e2af))
* **web:** 建立三方言主题契约并统一公开壳层 ([#374](https://github.com/VOD-Studio/violet/issues/374)) ([b195d73](https://github.com/VOD-Studio/violet/commit/b195d73317abacdc31afc2163fd153a4498e9a11))
* **web:** 建立品牌强调与主要动作分离的三方言主题作用域 ([a3e1c27](https://github.com/VOD-Studio/violet/commit/a3e1c277789ab4e1c14e241a1864ebc6de444004))
* **web:** 统一公开页面标题头为共享 PageHeader ([e5ccb9e](https://github.com/VOD-Studio/violet/commit/e5ccb9ec4a156bb377a61d3cbf0156cc60901b7f))


### 修复

* **api-docs:** 完整文档尾链改指自托管文档站 ([199e14b](https://github.com/VOD-Studio/violet/commit/199e14bb2ee14922eba011b8d2cfa330a8ec773b))
* **web:** 评审修正方言作用域归属与共享组件形态 ([b6cc3d3](https://github.com/VOD-Studio/violet/commit/b6cc3d3d90fcf3a011a603cc377a6b8d1983e076))


### 重构

* **web:** 按所有权拆分全局样式到 styles 目录 ([42574b1](https://github.com/VOD-Studio/violet/commit/42574b1df533b742ce5995eaa0e6d0c7c4da66ab))
* **web:** 评审修正契约脚手架与方言入口形态 ([bac0e78](https://github.com/VOD-Studio/violet/commit/bac0e787f2c3c7c4cb799b7da829c38122fb4dfd))

## [2.8.29](https://github.com/VOD-Studio/violet/compare/v2.8.28...v2.8.29) (2026-09-15)


### 新增

* **chat:** 支持房间全体提及通知 ([d51fc3f](https://github.com/VOD-Studio/violet/commit/d51fc3f6d9e115dde87cad72993661bd71a34591))
* **chat:** 添加所有人提及入口 ([7e2e327](https://github.com/VOD-Studio/violet/commit/7e2e3271c495ef2baf13f782cb1c9243a42cf4a4))
* **chat:** 点击用户名字追加提及 ([99699cc](https://github.com/VOD-Studio/violet/commit/99699ccf95217ed937f3a90bcc3f5d9c3fbbe4fe))
* **mentions:** 支持全体提及占位符 ([dc9e404](https://github.com/VOD-Studio/violet/commit/dc9e4042f32495869c1f8ec2cf6ca1de7a607a0d))
* **rich-input:** 支持外部追加用户提及 ([3fe12fa](https://github.com/VOD-Studio/violet/commit/3fe12faa14870da34c0820e106595acab36a2564))
* **tweets:** 支持输入框粘贴图片 ([ff2e96b](https://github.com/VOD-Studio/violet/commit/ff2e96b5cb2a86d0ffd982f9b7b80aaabf589666))


### 修复

* **chat:** 修复已读名单姓名截断 ([d37d033](https://github.com/VOD-Studio/violet/commit/d37d033227df23af028fc27877714067a8f7e50e))
* **chat:** 同步消息已读计数与名单 ([a977035](https://github.com/VOD-Studio/violet/commit/a9770357e1614a6e26c82dd9ab974ffd392deae2))
* **chat:** 完善聊天已读与提及体验 ([#371](https://github.com/VOD-Studio/violet/issues/371)) ([4cb10d6](https://github.com/VOD-Studio/violet/commit/4cb10d68f3467c648e6bf5469d444be80df5092f))
* **chat:** 按可见消息推进阅读位置 ([2bdc1c2](https://github.com/VOD-Studio/violet/commit/2bdc1c21d8e3fc84e9dad993045b0a6ec77c3700))
* **chat:** 补充浏览器标签页未读提示 ([4fab56b](https://github.com/VOD-Studio/violet/commit/4fab56b9677837523959435f8ee2c8669739e7f1))
* **chat:** 防止阅读位置被过期请求回退 ([9eed873](https://github.com/VOD-Studio/violet/commit/9eed87380094c8bc851b026333fe886fdfd166c2))

## [2.8.28](https://github.com/VOD-Studio/violet/compare/v2.8.27...v2.8.28) (2026-09-15)


### 修复

* **chat:** 修复超长消息气泡溢出布局 ([#369](https://github.com/VOD-Studio/violet/issues/369)) ([04c594c](https://github.com/VOD-Studio/violet/commit/04c594c00ac3dd9c5543e37d15ac8080763556c0))

## [2.8.27](https://github.com/VOD-Studio/violet/compare/v2.8.26...v2.8.27) (2026-09-14)


### 修复

* **chat:** 消息编辑框进入即自动聚焦 ([#364](https://github.com/VOD-Studio/violet/issues/364)) ([22e531d](https://github.com/VOD-Studio/violet/commit/22e531deb51adc42c9f89b73070cc1a5b296eef2))

## [2.8.26](https://github.com/VOD-Studio/violet/compare/v2.8.25...v2.8.26) (2026-09-13)


### 修复

* **ci:** API 文档推送拆独立 workflow 并修复 Deploy 解析失败 ([3a8b703](https://github.com/VOD-Studio/violet/commit/3a8b703d9c82a655bbbaf86585e89e45dc81bf1e))
* **ci:** 还原 deploy.yml 修复 workflow 解析失败 ([7883d3b](https://github.com/VOD-Studio/violet/commit/7883d3bd8e32edd50dc6f3937bcdf6085ad93c80))

## [2.8.25](https://github.com/VOD-Studio/violet/compare/v2.8.24...v2.8.25) (2026-09-13)


### 新增

* **api-docs:** 弹窗重设计为书卷总目双栏排版 ([489812f](https://github.com/VOD-Studio/violet/commit/489812fcf020d53acb6dcbc6307112d669584fd3))
* **api-docs:** 毛边纸弹窗与首页入口、键入彩蛋 ([d271d50](https://github.com/VOD-Studio/violet/commit/d271d50b09906c061ab7e1899603084dc332d2c0))
* **api-docs:** 站内文档弹窗与 Apifox 发版自动同步 ([#357](https://github.com/VOD-Studio/violet/issues/357)) ([f50206d](https://github.com/VOD-Studio/violet/commit/f50206d2f9807934dc7826d839ac5c4a96f08bc2))
* **api-docs:** 编辑风 API 文档渲染器与 /docs 全页 ([c5f394b](https://github.com/VOD-Studio/violet/commit/c5f394b437ae74eab320b1afd38a67ac3ad5ad54))
* **api-docs:** 重设计弹窗内容版面并对齐首页设计语言 ([29ed6a1](https://github.com/VOD-Studio/violet/commit/29ed6a1eba4506f7f6b1f4fe3258ce876cf2bdf2))
* **home:** 首页序章头像优先使用公开人设头像 ([7619fcc](https://github.com/VOD-Studio/violet/commit/7619fcc75cbc58381f57a808bc38519adf4b0eb1))
* **openapi:** spec 版本号改为构建期 ldflags 注入 ([f5e4927](https://github.com/VOD-Studio/violet/commit/f5e49276ca3486d27e60048237f729bb68f14dc1))
* **openapi:** 补齐 94 个未入册端点的 spec 条目 ([820c65d](https://github.com/VOD-Studio/violet/commit/820c65db673e136964b957f2212a4b847af47bb9))
* **paper-dialog:** 增加错位底层纸叠层 ([8742020](https://github.com/VOD-Studio/violet/commit/8742020db99f04bd035d7cf805492d506dab8635))
* **persona-motion:** RuaLoading 改用 SpriteSheet 播放胶卷雪碧图 ([f0d3d6f](https://github.com/VOD-Studio/violet/commit/f0d3d6f5fb0fb6c7a0ab853634536a0bbd4acf02))
* **shared-ui:** 为 PaperDialog 引入四种纸张动效预设与即时演练器 ([a956942](https://github.com/VOD-Studio/violet/commit/a956942b305d1e5ccd988f7871f25cc300c90f97))
* **shared-ui:** 新增 PaperDialog 手撕毛边纸弹窗组件 ([4efffe7](https://github.com/VOD-Studio/violet/commit/4efffe7fdd2eb48877514b3f51c81d1f857f15c7))
* **shared-ui:** 新增 SpriteSheet 雪碧图逐帧动画组件 ([a4c7185](https://github.com/VOD-Studio/violet/commit/a4c718527022c017e1d2ec49671b8d57fc73f3c9))


### 修复

* **api-docs:** 目录发起跳转期间不再被途经章节拖动 ([1ef49a3](https://github.com/VOD-Studio/violet/commit/1ef49a395ca37354b8f4815f87f1924415880055))
* **api-docs:** 端点行箭头旋转不再撑出横向滚动条 ([9b97bb8](https://github.com/VOD-Studio/violet/commit/9b97bb84ec9a1130dfccb453c0c3795e6feebc4d))
* **api-docs:** 过滤态结果列表恢复滚动 ([4f3a163](https://github.com/VOD-Studio/violet/commit/4f3a163bb4844559fb235255f19c1497c64549c0))
* **api-docs:** 重新设计纯白手撕毛边纸弹窗并回退独立页改动 ([4db96fd](https://github.com/VOD-Studio/violet/commit/4db96fd2a35a7a59522aab3bfa38b546c697ee29))
* **auth:** 修正登录弹窗的会话触发边界 ([a01c16c](https://github.com/VOD-Studio/violet/commit/a01c16c5c8132021a24a9adf8c32bc15616be55e))
* **chat:** 按需加载分享弹窗的私有数据 ([f2e90db](https://github.com/VOD-Studio/violet/commit/f2e90db2ef1e46b09f9b802cecbc8ba78485c655))
* **paper-dialog:** 以分层纤维表现手撕纸边 ([efcdc62](https://github.com/VOD-Studio/violet/commit/efcdc62493ab80ba7489d0477794604b31981e94))
* **paper-dialog:** 使用参考原图还原撕纸轮廓 ([a416e6e](https://github.com/VOD-Studio/violet/commit/a416e6e790408f8fb6da329758cd24055d404e28))
* **paper-dialog:** 加大底层纸叠层可见度 ([b37734b](https://github.com/VOD-Studio/violet/commit/b37734b46c7261ff5fee6aa15d66c3a696aa8efd))
* **paper-dialog:** 实现四边细碎手撕毛边 ([aeafcf3](https://github.com/VOD-Studio/violet/commit/aeafcf37cca11513560caf438f7f8b4128cf5ebb))
* **paper-dialog:** 收敛底层纸叠层避免脏边感 ([b7f8ab2](https://github.com/VOD-Studio/violet/commit/b7f8ab22af642770b827d93047ba5c494e877a47))
* **paper-dialog:** 精修纸边层次与纤维细节 ([1719529](https://github.com/VOD-Studio/violet/commit/171952946a9e1510047c9ba1e7e3a9ead0cc5a4b))
* **paper-dialog:** 重写纸边绘制呈现撕纸质感 ([b4ea11b](https://github.com/VOD-Studio/violet/commit/b4ea11bd0586fd64f6dba74acfc91beb18eccb80))
* **persona-motion:** 修正写字精灵播放 ([f40d9e3](https://github.com/VOD-Studio/violet/commit/f40d9e370cdb0c801cd3f0225f7cb1ac3e9a5b50))
* **shared-ui:** PaperDialog 独立解耦实现并还原共享 Modal ([6db181b](https://github.com/VOD-Studio/violet/commit/6db181b4de563364f0ffe4190a83f577a15a0c9e))
* **shared-ui:** 定稿报纸对折摊开动效并精调退出节奏 ([bbc4246](https://github.com/VOD-Studio/violet/commit/bbc4246dc7e8e0ec8b4b647a19ed9d99a554b6b8))
* **shared-ui:** 简化 PaperDialog 外壳与优化居中纸张动效 ([ca87d59](https://github.com/VOD-Studio/violet/commit/ca87d59d001651f06a1d4f33c2d1bc3201122289))


### 重构

* **api-docs:** 接入 PaperDialog 公共手撕纸弹窗 ([2d811c1](https://github.com/VOD-Studio/violet/commit/2d811c1edcc2a2b99ecd10bd664b59a16e7a2fa1))
* **api-docs:** 移除 /docs 独立页,弹窗尾链改指站外完整文档 ([8e44dc9](https://github.com/VOD-Studio/violet/commit/8e44dc90a2d8c7e6b14542c16689ae01e47640a5))
* **api-docs:** 移除冗余头部并接入简化版 PaperDialog ([8adcac0](https://github.com/VOD-Studio/violet/commit/8adcac0b04c80a2a38501b1429554e8ada187d6b))

## [2.8.24](https://github.com/VOD-Studio/violet/compare/v2.8.23...v2.8.24) (2026-09-09)


### 新增

* **persona:** 人设图集展板接入错峰进出场并改写画册文案 ([9565095](https://github.com/VOD-Studio/violet/commit/9565095563150c98753e7ea98d09eca330b8701d))
* **persona:** 升级人设档案为日系画报排版与规格名录 ([b5910a2](https://github.com/VOD-Studio/violet/commit/b5910a269504c1387ea7387768ae22eed3daf424))
* **persona:** 设定图集接入 PhotoStack 并在展开态呈现交错大展板 ([1aeec9b](https://github.com/VOD-Studio/violet/commit/1aeec9b7b1185766647c04278fb528f5e7555108))
* **persona:** 重排人设页并接入照片堆叠与返回顶部 ([f5dd610](https://github.com/VOD-Studio/violet/commit/f5dd6103548118783b4ef98288a66ad8e3fa1a86))
* **persona:** 重设计人设公开页排版与动效 ([6560336](https://github.com/VOD-Studio/violet/commit/656033616205dff90d6df9901a20c22216d49448))
* **photo-stack:** 展开收起改为解散收拢队形编排 ([acd2210](https://github.com/VOD-Studio/violet/commit/acd22104f9983c2a46d12e50c71c87a6eb8e9859))
* **theme:** 泛化公开内容方言作用域 ([5514e7c](https://github.com/VOD-Studio/violet/commit/5514e7c90b9e746e6de45331fdec262e041db658))


### 修复

* **epigraph:** 恢复首页引言强调色 ([3a00908](https://github.com/VOD-Studio/violet/commit/3a00908930b7e228499468d3cf71a1da35bf9670))
* **header:** 修复贡献卡片热力图异常放大 ([3d75a95](https://github.com/VOD-Studio/violet/commit/3d75a95e7396c9f413e54732d8702156f598cdc3))
* **header:** 补全本周贡献格位 ([89efffe](https://github.com/VOD-Studio/violet/commit/89efffe149729b800ac92f1333e4824cf8b1ede5))
* **image-preview:** 平滑慢速原图加载过渡 ([1bfeb34](https://github.com/VOD-Studio/violet/commit/1bfeb34f01716018af07933e411bb2b90c58e998))
* **persona:** 使用精灵图恢复加载动画 ([553effa](https://github.com/VOD-Studio/violet/commit/553effadbe651134605f8d76c928fe473b3c2c1a))
* **persona:** 装饰分隔符包字符串表达式通过 Biome 校验 ([f3971c9](https://github.com/VOD-Studio/violet/commit/f3971c90f6240e750102de9f99fdad01c57452d5))
* **photo-stack:** 修复覆盖层遮挡并为展开加动画 ([be60a0a](https://github.com/VOD-Studio/violet/commit/be60a0a674e293daaccfdb9b6a887e04a2dc4264))
* **photo-stack:** 展开改为大图资料册并保持展开态 ([3f8395b](https://github.com/VOD-Studio/violet/commit/3f8395be8ac3e95331185bec345b5a4309f5de28))
* **photo-stack:** 恢复后置卡拖拽起点的活值捕获 ([7153d5e](https://github.com/VOD-Studio/violet/commit/7153d5e515d0501f24b7b60a539a5576f3bd6714))
* **photo-stack:** 设定图集默认原图并根治快速切图不灵敏问题 ([066793f](https://github.com/VOD-Studio/violet/commit/066793ff85812802935fb3bceb23ff97f08e3ed5))
* **theme:** 恢复首页暖珊瑚作用域 ([65da12f](https://github.com/VOD-Studio/violet/commit/65da12f34000a5e5a2744659fa1c86cb35172515))

## [2.8.23](https://github.com/VOD-Studio/violet/compare/v2.8.22...v2.8.23) (2026-09-08)


### 新增

* **header:** 显示当前人设头像 ([fdaab63](https://github.com/VOD-Studio/violet/commit/fdaab63806eb41f6adc6da5f9e378fb3bd5f3a4e))
* **home:** 接入统一首页资源读模型 ([9da6c21](https://github.com/VOD-Studio/violet/commit/9da6c2123a233cee4f76f59e4110e1f61b16ddc7))
* **home:** 接入首页资源接口 ([9315a54](https://github.com/VOD-Studio/violet/commit/9315a54c6fee4e26fbb9b1ed1ed3cbd2676b27ea))
* **image-preview:** 添加图片列表显隐控制 ([ec663cd](https://github.com/VOD-Studio/violet/commit/ec663cd99e0a146c1c1d6d04a081e999cae4ff09))
* **markdown:** 打磨语义卡片交互 ([2d6d2ff](https://github.com/VOD-Studio/violet/commit/2d6d2ff7911c14a32d021ea681b420e8becca449))
* **markdown:** 支持文章语义内容卡片 ([f3b1816](https://github.com/VOD-Studio/violet/commit/f3b1816ace827bb8da585b3221acd114938e345e))
* **persona-motion:** 添加人设加载与纸页转场 ([c76d020](https://github.com/VOD-Studio/violet/commit/c76d02066a8e20171e8eece32cfbbf55ea1a94c1))
* **persona:** 人设档案多语言管理与前台阅读体验 ([#318](https://github.com/VOD-Studio/violet/issues/318)) ([2448b9d](https://github.com/VOD-Studio/violet/commit/2448b9d0c395b2cbc2d32bb3a0848e45a3d9bb0c))
* **persona:** 人设页等待态接入瑠爱加载动画 ([efe1ab7](https://github.com/VOD-Studio/violet/commit/efe1ab77cf5162b9866f34c08f80689a670b7dfd))
* **persona:** 实现人设档案管理与公开页面 ([531ab57](https://github.com/VOD-Studio/violet/commit/531ab5792a90f9455f3011e94093b235d8daaf3a))
* **persona:** 建立多档案单激活模型 ([1a88b79](https://github.com/VOD-Studio/violet/commit/1a88b796e7ad1409ec09fbfc17e7bb1d16d1d9c8))
* **persona:** 接通公开与管理接口 ([8a3bcb9](https://github.com/VOD-Studio/violet/commit/8a3bcb98614ae1eba35e24057f10988647e986f1))
* **persona:** 支持多语言档案 ([153d72f](https://github.com/VOD-Studio/violet/commit/153d72f567b3e094ee21081cfe16f9671a450551))
* **persona:** 支持多语言档案编辑与切换 ([fd7d3a8](https://github.com/VOD-Studio/violet/commit/fd7d3a8faddc994baa8a508b61561d14520dd3ef))
* **persona:** 重塑公开档案阅读体验 ([789ac92](https://github.com/VOD-Studio/violet/commit/789ac9282400ff06f74a9afad68b0c9d8337cc66))
* **posts:** 增加文章作者落款 ([8662c79](https://github.com/VOD-Studio/violet/commit/8662c79583529473e7b1320d8d8347daed75e9b5))
* **post:** 支持可选作者落款 ([475c483](https://github.com/VOD-Studio/violet/commit/475c48378c5bd3c15245239b65190ee43684d8a1))
* **publication:** 同步维护发布物投影 ([031da14](https://github.com/VOD-Studio/violet/commit/031da14a810f9e28305f374bfb5d36ca532d9f0c))
* **publication:** 建立统一发布物读模型 ([6fec567](https://github.com/VOD-Studio/violet/commit/6fec56743777e645e7f6ccff51ae2c0c2c2ea643))
* **rss:** 提供动态发布物订阅源 ([a646f74](https://github.com/VOD-Studio/violet/commit/a646f74093a20555ab4c1dbdc3b13770599d0ea5))
* **site-identity:** 提供公开站点身份资源 ([e165e8b](https://github.com/VOD-Studio/violet/commit/e165e8b87ea187465f81792ccf8eacd8aaa2b706))
* **site-impression:** 实现匿名设备印记 ([695844a](https://github.com/VOD-Studio/violet/commit/695844a05ab73297fac8dddcb5f9221f07f686ce))


### 修复

* **editor:** 修复受控内容同步误报变更 ([b5209c8](https://github.com/VOD-Studio/violet/commit/b5209c858a2b3b5381f626815b9c4b27a7f231f3))
* **header:** 保持活动工具区展开 ([44ca4ae](https://github.com/VOD-Studio/violet/commit/44ca4ae97b0649c751ad987c658650e19851cb26))
* **header:** 取消聊天路由固定展开 ([75c1091](https://github.com/VOD-Studio/violet/commit/75c109137c10ef2e431766d41af63af8752ce19b))
* **header:** 对齐导航胶囊圆角 ([a3da2a0](https://github.com/VOD-Studio/violet/commit/a3da2a0643373164f4cbb3a081b54f08548b9b09))
* **header:** 激活结束后收起工具区 ([47d3a93](https://github.com/VOD-Studio/violet/commit/47d3a931ae3db1fa2826df657eb6618069f9eb57))
* **header:** 贡献热力图列对齐自然周 ([b889846](https://github.com/VOD-Studio/violet/commit/b8898464ea1c09980ee44ec888c8821fd84de4ae))
* **header:** 贡献热力图列对齐自然周 ([#319](https://github.com/VOD-Studio/violet/issues/319)) ([52d9222](https://github.com/VOD-Studio/violet/commit/52d9222e4b7461ba046d4f668a151f47ad85795b))
* **header:** 避免按钮焦点误固定工具区 ([bddb25c](https://github.com/VOD-Studio/violet/commit/bddb25c0a86242c126cceef7fd25360d38c3e69d))
* **image-preview:** 优化滚轮关闭跟随 ([2aca0c2](https://github.com/VOD-Studio/violet/commit/2aca0c21e19644f94f8e0c1eef4575f03fd1c564))
* **image-preview:** 修复灯箱切图交互 ([8091f72](https://github.com/VOD-Studio/violet/commit/8091f7216c8fcf37f317637bd60c4ed2803c314d))
* **persona-motion:** 将加载动画提升至 24 FPS ([4f8fda6](https://github.com/VOD-Studio/violet/commit/4f8fda632f5638a501468e74a4316080ee95b7cc))
* **persona-motion:** 重做叙事式加载动画 ([f4c2c24](https://github.com/VOD-Studio/violet/commit/f4c2c24cf63acae581f792e24a7c455202dea67a))
* **persona:** 固定后台编辑操作栏 ([064be0c](https://github.com/VOD-Studio/violet/commit/064be0c5facad32f79276f320665f4fc4202ba69))
* **repository:** 修复人设列表分页计数 ([08bb891](https://github.com/VOD-Studio/violet/commit/08bb89153594c90f796e94dac0b0d83a9c80bfa6))
* **site-impression:** 遵循 Cookie 安全配置 ([88360b9](https://github.com/VOD-Studio/violet/commit/88360b9fa5623e8afdca6b291c987d9f9a10f44a))
* **theme:** 隔离首页品牌色与后台交互色 ([c8819dd](https://github.com/VOD-Studio/violet/commit/c8819dd09014e2b76725ea67e8a148222a1f55ce))


### 性能优化

* **media:** 复用内容图响应式候选 ([bf71d93](https://github.com/VOD-Studio/violet/commit/bf71d93ebc339969d6fb99870ab9e1988806efb0))


### 重构

* **session-notes:** 完善工程文章成文流程 ([42911b2](https://github.com/VOD-Studio/violet/commit/42911b2fd66fa4b35cebf6a256661553aba8f3ad))
* **shared:** 统一日期展示格式 ([8d4633f](https://github.com/VOD-Studio/violet/commit/8d4633fa52bcae15ee1c90a304b3464f2827101c))

## [2.8.22](https://github.com/VOD-Studio/violet/compare/v2.8.21...v2.8.22) (2026-09-07)


### 新增

* **header:** Logo 胶囊接入站长开源档案与贡献卡片 ([75a4882](https://github.com/VOD-Studio/violet/commit/75a4882d482cd1ed3d81c4fac5a5d80e93d7d6ba))
* **header:** 中段导航绝对居中与右侧胶囊收起展开重构 ([e90bdfc](https://github.com/VOD-Studio/violet/commit/e90bdfcebe73c8f14e6e5aa58d3009646ce5e4d4))
* **header:** 站长档案卡片新增独立模块入口区并支持人设跳转 ([7ecc42e](https://github.com/VOD-Studio/violet/commit/7ecc42e9b103a88f25c70b9c7cab86e3155a6c84))
* **header:** 重构为三段式悬浮胶囊导航栏 ([bc8a73f](https://github.com/VOD-Studio/violet/commit/bc8a73f7e976a18613a6565e41a624abe44c11b1))
* **home:** 创作板块与四类内容命名落位 ([554cd70](https://github.com/VOD-Studio/violet/commit/554cd7029109fd1393652ae6ade564df1bd912ad))
* **home:** 增加首页全景 1:1 骨架屏 ([d6a2a3c](https://github.com/VOD-Studio/violet/commit/d6a2a3cd8c3defa1f2ba39174652ded5015d390b))
* **home:** 接入图灵论文双语引语与手写签名署名 ([befd55a](https://github.com/VOD-Studio/violet/commit/befd55ab1d2922671575423bc6ace5b309ebfed4))
* **home:** 重做首页发布足迹 ([5f506de](https://github.com/VOD-Studio/violet/commit/5f506dee934da956c93a8d6b1c06ac209668061e))
* **home:** 重构个人创作首页体验 ([c33f800](https://github.com/VOD-Studio/violet/commit/c33f800dab5c523a927bf8999f1784c56cc97576))
* **posts:** 重做文章目录阅读轨迹 ([83d8085](https://github.com/VOD-Studio/violet/commit/83d8085e426b0c71f16a736672eedde4bf79dcb1))
* **settings:** 增加首页足迹配置 ([9b9b18c](https://github.com/VOD-Studio/violet/commit/9b9b18c56efaa5ef27f580f2383c8a47634a64c4))
* **shared-ui:** 实现纯动态连笔手写签名组件 ([d0a7064](https://github.com/VOD-Studio/violet/commit/d0a7064fb4f187f2b78877faae39ac5aa2188f6e))
* **shared-ui:** 抽象 Epigraph 卷首引言公共组件并优化序章排版 ([dc50bc2](https://github.com/VOD-Studio/violet/commit/dc50bc228094309f1d74c3921054b180e908c7f0))
* **shared-ui:** 新增图片像素矩阵解构展开动效组件 ([623d17f](https://github.com/VOD-Studio/violet/commit/623d17f78c6f14ea8ae9f66e0545ef6ae02c5210))


### 修复

* **footer:** 将 tagline 默认值换为原创寄语 ([71e281b](https://github.com/VOD-Studio/violet/commit/71e281b39f57d2b75e9f00451c5d2efd4a830d3d))
* **header:** 优化 Segmented 选中项高对比反色药丸样式 ([0ad81be](https://github.com/VOD-Studio/violet/commit/0ad81be1f6e7bd973e9075c1c755b558905fd621))
* **header:** 消除滚动抖动并固定导航栏恒定几何尺寸 ([200e527](https://github.com/VOD-Studio/violet/commit/200e5273fd20f1f227ac2fa06d6e734bccadaaf7))
* **home:** 优化首页自白引言排版层次 ([9aa4ee2](https://github.com/VOD-Studio/violet/commit/9aa4ee206dae7d03682b182d318c96ae54f73bd7))
* **home:** 消除滚动位置刷新时的页面抖动 ([f31fa14](https://github.com/VOD-Studio/violet/commit/f31fa14722c006ffd61b687cf148f07498955163))
* **home:** 简化首页头像展示样式 ([b75d257](https://github.com/VOD-Studio/violet/commit/b75d25715396699cdab3754e5ba7afc44a2caf7c))
* **home:** 重构社交图标栏与浮动标签 ([3886302](https://github.com/VOD-Studio/violet/commit/3886302a12fab4fa01a67fe3d2a1ec3cd2f059e8))
* **settings:** 将默认站点名称由 My Blog 改为 Violet ([0991941](https://github.com/VOD-Studio/violet/commit/09919417c230f28e39e027fd68cca774428d5658))
* **shared-ui:** 修复 Segmented 滑块未测量态竖线与激活文字隐形 ([0489ec4](https://github.com/VOD-Studio/violet/commit/0489ec467d3f9f010ff4cc342dd4790748a2c349))
* **shared-ui:** 修复像素揭示动画交接 ([c4c5369](https://github.com/VOD-Studio/violet/commit/c4c53693928fbc07305147e973452d81e65b0b02))
* **web:** 修复按钮全局样式污染并重构首屏为满屏视差空间 ([51fd374](https://github.com/VOD-Studio/violet/commit/51fd374ec5e2c3047571596e91eaf3fce971fd49))
* **web:** 统一全站底色消除分层并将名称全量修正为 Violet ([762a54f](https://github.com/VOD-Studio/violet/commit/762a54f7125da6c65d20bbdad863af6cc74df718))


### 重构

* **footer:** 更名页脚专栏与四类链接为著述文雅体系 ([f4a78f9](https://github.com/VOD-Studio/violet/commit/f4a78f92907b18baf2b84186a7a635c9b8838725))
* **github:** 贡献分档逻辑上提至 model 层供复用 ([84b5b3f](https://github.com/VOD-Studio/violet/commit/84b5b3f1625d67c9515dae1aa5eca1e200a22dab))
* **header:** 拆分站长档案卡片为独立子组件 ([daf21df](https://github.com/VOD-Studio/violet/commit/daf21df1a49a874538e02f72024ce1039f066768))
* **header:** 接入 shared Segmented 分段滑块驱动主导航动画 ([119346a](https://github.com/VOD-Studio/violet/commit/119346a453185546aba183446ad2e6d3111743f8))
* **home:** 删除结语区冗余的全站漫游导航 ([1b2b3a8](https://github.com/VOD-Studio/violet/commit/1b2b3a8cb7fa80946b8eaa49c4757c86878ff745))
* **home:** 将首页骨架屏按业务区块模块化拆分 ([b9debd8](https://github.com/VOD-Studio/violet/commit/b9debd8941a0f67f4b2ef1590ec34604af0270b6))
* **home:** 更换首页板块命名为自有文雅文案 ([ad94c77](https://github.com/VOD-Studio/violet/commit/ad94c77ed430c739a2a36d0e9ee03288abec728a))
* **home:** 重构发布足迹与近期笔墨双栏展台 ([349aae2](https://github.com/VOD-Studio/violet/commit/349aae283f77ece8779d4fcf68f36d74715246ff))
* **home:** 重构发布足迹今天指示器与悬停浮层 ([1876a53](https://github.com/VOD-Studio/violet/commit/1876a5342cb2d864ac8ea0819d403d01e141e8f2))
* **home:** 重构探索导航与页脚自然消融过渡层 ([4561b68](https://github.com/VOD-Studio/violet/commit/4561b68080289170811f3371551016f22fb159de))
* **home:** 重构诗意落幕与原生渐变消融页脚 ([c8eea11](https://github.com/VOD-Studio/violet/commit/c8eea114b5e7e7366f83d9bc9c323f1755db7aa9))
* **home:** 重构首屏序章并接入像素展开头像动效 ([223eb34](https://github.com/VOD-Studio/violet/commit/223eb3469d16e64f3c0eda08503137725cd72e38))
* **shared-ui:** 签名预置配置抽离与真手写引擎重构 ([9078659](https://github.com/VOD-Studio/violet/commit/90786595e860de50f43442a7d2792ba89887b008))

## [2.8.21](https://github.com/VOD-Studio/violet/compare/v2.8.20...v2.8.21) (2026-09-04)


### 新增

* **admin-mcp:** 登记笔记 PAT scope 与 violet-notes server ([cbdbbe1](https://github.com/VOD-Studio/violet/commit/cbdbbe1e23c6be852d11a618c28252386c4c46d2))
* **admin-notes:** 后台笔记管理页 ([90a7fca](https://github.com/VOD-Studio/violet/commit/90a7fca796c7d61ed9cef740012c62ad84f3face))
* **admin-notes:** 笔记列表操作列支持行级直接删除与二次确认 ([b4177aa](https://github.com/VOD-Studio/violet/commit/b4177aad823feceb37bdb2797ca6500d6745b370))
* **admin-notes:** 笔记新建与编辑改为侧滑抽屉并接入富文本编辑器 ([811f525](https://github.com/VOD-Studio/violet/commit/811f525d3621b478ac189370507fb8e6040a264b))
* **admin-notes:** 重构笔记管理列表与全屏双栏工作台编辑器 ([63d358c](https://github.com/VOD-Studio/violet/commit/63d358c9526c1ea82e53b771ba2d0103eeb138a7))
* **editor:** 富文本编辑器支持内容格式与可裁剪能力开关 ([74ec6f3](https://github.com/VOD-Studio/violet/commit/74ec6f33e02260d731f9834fc527a882a380ad80))
* **mcp:** violet-notes 笔记 MCP server ([d8ccfeb](https://github.com/VOD-Studio/violet/commit/d8ccfebc8846aa7336648d2f19ca1950a570b92d))
* **note-browse:** 独创战地工程工单与案卷系统重构前台笔记与详情 ([d7f6a06](https://github.com/VOD-Studio/violet/commit/d7f6a064442d9d52f1e7fa1af26a54c5a0c35483))
* **note-browse:** 笔记前台页面重构为典藏索表与强化元信息排版 ([d7c613b](https://github.com/VOD-Studio/violet/commit/d7c613b679d02bac43fecac164c9cf5f1644b364))
* **note:** GORM 仓储与持久化模型 ([986e945](https://github.com/VOD-Studio/violet/commit/986e945592651d73005e8bccd2f057a835b0185a))
* **note:** HTTP 端点、路由装配与 OpenAPI 文档 ([a2c4acc](https://github.com/VOD-Studio/violet/commit/a2c4acc8af054032a59bd3ee3a0695022bfdbe5b))
* **notes:** AI 会话沉淀与笔记域 ([#301](https://github.com/VOD-Studio/violet/issues/301)) ([14f5a0e](https://github.com/VOD-Studio/violet/commit/14f5a0ea3e09149548eff41ec6cc6ee310af1656))
* **notes:** 前台笔记流与详情页 ([dfed95f](https://github.com/VOD-Studio/violet/commit/dfed95fe4269f3cb795986a4f1afba5488b86c23))
* **note:** 笔记应用服务与 DTO ([804293f](https://github.com/VOD-Studio/violet/commit/804293f6b56688c69918b0392a54bbb32103f004))
* **note:** 笔记聚合、仓储接口与数据迁移 ([5a2f723](https://github.com/VOD-Studio/violet/commit/5a2f7230da569e12444a094cfc0e30c2a68f1b70))
* **session-notes:** 添加 AI 会话沉淀技能 ([52a0f6c](https://github.com/VOD-Studio/violet/commit/52a0f6c72464613d4771a29aa7e91e7e1e66f55c))


### 修复

* **admin-notes:** 标签输入提示需已存在 ([9380086](https://github.com/VOD-Studio/violet/commit/9380086e0800373f61a930982c1f0c88ef94941e))
* **editor:** 修复斜杠菜单上下滚动贴边问题 ([0fae35e](https://github.com/VOD-Studio/violet/commit/0fae35e6121527dc1e7b74a671b04e883183d80a))
* **editor:** 抽屉场景编辑器改为文档流自增高消除双层滚动 ([4ed09a5](https://github.com/VOD-Studio/violet/commit/4ed09a570544a19f0573a53838133e93eaacd071))
* **note:** 修复笔记管理列表查询缺失标签预载 ([dea76e3](https://github.com/VOD-Studio/violet/commit/dea76e336138cc171242fd4cb527b10f587e8094))
* **session-notes:** 支持文章直接发布 ([ff66a87](https://github.com/VOD-Studio/violet/commit/ff66a87e4791db9653f4310dff8500ba5e179c66))


### 重构

* **admin-notes:** 对齐权限管理规范重构列表操作列 ([6004fd5](https://github.com/VOD-Studio/violet/commit/6004fd576d018c70c0efd4b616372377320bdde4))
* **admin:** 全局后台管理表格操作列对齐统一设计规范 ([be75380](https://github.com/VOD-Studio/violet/commit/be753806ffe0eabbd1eae5f6b42d205dd281d0a0))
* **post:** 将 markdown 渲染管线抽为独立包 ([d6bcba9](https://github.com/VOD-Studio/violet/commit/d6bcba969fc6db74993a23a42f12d47a14ad6b86))
* **shared-ui:** 将 BackLink 上提到 shared ([29b3c07](https://github.com/VOD-Studio/violet/commit/29b3c071f911cab98c0828d75099941b9a525115))

## [2.8.20](https://github.com/VOD-Studio/violet/compare/v2.8.19...v2.8.20) (2026-09-01)


### 新增

* **gallery:** 图集视觉作品全栈实现 ([#279](https://github.com/VOD-Studio/violet/issues/279)) ([92587cb](https://github.com/VOD-Studio/violet/commit/92587cbda71d706853642299dddbdecda67f26fc))


### 修复

* **chat:** 修复 B 站表情发送后无法显示 ([#290](https://github.com/VOD-Studio/violet/issues/290)) ([9c6d839](https://github.com/VOD-Studio/violet/commit/9c6d839d962cf1acc42435e49607d186f129bc1f))

## [2.8.19](https://github.com/VOD-Studio/violet/compare/v2.8.18...v2.8.19) (2026-08-31)


### 新增

* **chat:** 新增消息已读回执 ([c0b5400](https://github.com/VOD-Studio/violet/commit/c0b540006c436ecea8aa0ac19766bbea6301ad69))
* **chat:** 新增消息已读回执 ([#287](https://github.com/VOD-Studio/violet/issues/287)) ([ea01598](https://github.com/VOD-Studio/violet/commit/ea015986cc9fea0ff32d708dbd98a8fd9ce032e8))
* **chat:** 消息气泡已读状态展示 ([e286061](https://github.com/VOD-Studio/violet/commit/e28606160a366e28bc1ec907cb3dfb7eb4711072))


### 修复

* **chat:** 已读名单排序改用时间比较 ([28728c2](https://github.com/VOD-Studio/violet/commit/28728c235c361d79b3b40a7cb6f1bf3d308cf400))
* **chat:** 自动聚焦消息输入框 ([84d2b81](https://github.com/VOD-Studio/violet/commit/84d2b813d508f26d53b1f2c4ac8b57dae226ceb7))
* **comments:** 修复聊天输入框大表情与工具栏错位 ([c461366](https://github.com/VOD-Studio/violet/commit/c4613660c1d22dbfecdc7c8408d53dd9ea990eb5))


### 重构

* **chat:** 复用统一图片灯箱 ([1d0e93c](https://github.com/VOD-Studio/violet/commit/1d0e93c2700eeeb2a161731ced83ccb3adf93016))
* **chat:** 提取 messageDTOWithReadState 消除三处重复 ([ed2bf48](https://github.com/VOD-Studio/violet/commit/ed2bf4899dd663efb3ee3a00ae301bfccf6c7f5e))

## [2.8.18](https://github.com/VOD-Studio/violet/compare/v2.8.17...v2.8.18) (2026-08-27)


### 新增

* **admin-emojis:** 用户自定义表情接入表情管理页 ([2fc9b3b](https://github.com/VOD-Studio/violet/commit/2fc9b3b8bfd89d6d2d872cb8e4783d06c341bffd))
* **admin-series:** 系列书管理端（T3） ([80ec7ed](https://github.com/VOD-Studio/violet/commit/80ec7ed2c53e3b70e856d0d3f6b952fdf7471575)), closes [#262](https://github.com/VOD-Studio/violet/issues/262)
* **apitoken:** PAT 支持 MCP 交互偏好 interactive ([be17b94](https://github.com/VOD-Studio/violet/commit/be17b94bb3d312b94161f4766f7d4114dbaa3d27))
* **chat:** 发出的图片消息按输入流图文环绕渲染 ([ea4010c](https://github.com/VOD-Studio/violet/commit/ea4010caf78801fd3646343aef8dbb745efc08e1))
* **chat:** 图片消息支持单条多图 ([8731404](https://github.com/VOD-Studio/violet/commit/87314042b2f512073030b7b34a5d9daae2084e39))
* **chat:** 完善聊天消息与表情交互 ([#274](https://github.com/VOD-Studio/violet/issues/274)) ([e0d3e1d](https://github.com/VOD-Studio/violet/commit/e0d3e1da4e7677bb9c91af408df54b97f6050920))
* **chat:** 引用预览剥离内联图片占位符 ([e559a5f](https://github.com/VOD-Studio/violet/commit/e559a5f7b282dc7884357ff325fe6dc399e42ae7))
* **chat:** 支持发送者重新编辑消息 ([b8d8a24](https://github.com/VOD-Studio/violet/commit/b8d8a241ff846d7eaf140d0e4a80636121198e81))
* **chat:** 新消息接入站内通知中心 ([74598b6](https://github.com/VOD-Studio/violet/commit/74598b6da77e6df428684f0d92a6d130e4182fb8))
* **chat:** 消息内联编辑与已编辑标识 ([6f28032](https://github.com/VOD-Studio/violet/commit/6f2803282313e5d53e0d627a793eaed256a10039))
* **chat:** 消息内自定义表情按大表情档渲染 ([78e87b7](https://github.com/VOD-Studio/violet/commit/78e87b78c2237a1462616857e3134906ad2f9f54))
* **chat:** 消息列表支持滚动加载历史记录 ([fc2e5a8](https://github.com/VOD-Studio/violet/commit/fc2e5a8abeab822d196fe2d9cf34b900c67aea46))
* **chat:** 消息界面按即时通讯排版重构 ([d2638ab](https://github.com/VOD-Studio/violet/commit/d2638ab519c14d610664e3d8596d62595ddd7aeb))
* **chat:** 聊天事件流挂载到站点头部 ([f8d646d](https://github.com/VOD-Studio/violet/commit/f8d646df8bb810308d960a46c8ea8e7c8612d7a1))
* **chat:** 输入框多图合并为单条消息发送 ([10b0440](https://github.com/VOD-Studio/violet/commit/10b0440a2417b26f6cceaad9751ad5b915d23c01))
* **comments:** RichCommentInput 支持预填已上传图片 ([045e01f](https://github.com/VOD-Studio/violet/commit/045e01fac41fdf22c3157b72d468e61e6c9f0503))
* **comments:** 扩展富文本输入组件支持 inline 药丸布局 ([7af2706](https://github.com/VOD-Studio/violet/commit/7af2706613f418cb5862adde44bf51e13f8514b4))
* **customemoji:** 后台自定义表情分页列表接口 ([396efbc](https://github.com/VOD-Studio/violet/commit/396efbc54abf71435f47b4aa21a9c47a8e84ddd0))
* **emojis:** 放大「我的表情」网格为 6 列 ([92b380c](https://github.com/VOD-Studio/violet/commit/92b380c1aa05af549c292bb00586b7f9c582b173))
* **emojis:** 表情选择器打开时默认选中「我的」 ([e972dd5](https://github.com/VOD-Studio/violet/commit/e972dd5e44ff59a109a5e58df082831f26d5381e))
* **llm:** 支持 OpenAI images 协议文生图 ([6ae15cd](https://github.com/VOD-Studio/violet/commit/6ae15cda01fa6a188ca334495c282a0eb6c8e412))
* **notifications:** 铃铛支持聊天消息通知 ([b623fd0](https://github.com/VOD-Studio/violet/commit/b623fd069bbab0b6bd7ca70eddfeb63f1927509c))
* **series:** AI 生图支持建书创建态 ([789342d](https://github.com/VOD-Studio/violet/commit/789342d0aeee47a87848e8867331571ab4c34a44))
* **series:** AI 生成书籍封面（T5） ([ebc1867](https://github.com/VOD-Studio/violet/commit/ebc1867c5bf9172b0462f81bdc2092f3346e1c01))
* **series:** MCP 接入 violet-posts 与 violet-reader（T6） ([11fd426](https://github.com/VOD-Studio/violet/commit/11fd426a940e9b95e15ce5856fbcffeaae26a6a6))
* **series:** 书籍聚合分卷与目录 API（T1） ([92848ff](https://github.com/VOD-Studio/violet/commit/92848ff595177725757b29fd2dda903006ba5b73)), closes [#260](https://github.com/VOD-Studio/violet/issues/260)
* **series:** 前台书架与阅读器导航（T2/T4） ([e20b1c3](https://github.com/VOD-Studio/violet/commit/e20b1c3494863c0c787c0b9c3074f0c91ca1027d))
* **series:** 接入 AI 封面生成前端并修正错误呈现 ([4c6f64a](https://github.com/VOD-Studio/violet/commit/4c6f64a29934841f2100189933673d41ad03f70f))
* **series:** 文章合订成书（PRD-0021 T1-T4） ([7a2a868](https://github.com/VOD-Studio/violet/commit/7a2a868938353406f07da66975a3262956115833))
* **series:** 重做在线书籍体验原型 ([97aad3d](https://github.com/VOD-Studio/violet/commit/97aad3d7458ee950074cc292bc8ee7385970fcbc))
* **shared-ui:** Segmented 支持胶囊圆角形态 ([085b488](https://github.com/VOD-Studio/violet/commit/085b4886c2fbfecc047c11aa4ac5aea938f1b0c0))
* **shared-ui:** 新增内容区统一错误状态组件 InlineError ([e912c2a](https://github.com/VOD-Studio/violet/commit/e912c2ab0a29c4dad5d8a6e2b530929f48988952))


### 修复

* **auth:** .env 新键追加顺序不稳定 ([994c6cd](https://github.com/VOD-Studio/violet/commit/994c6cdf7939569782a4ec9bcf6f0f72255c28f8))
* **auth:** 401 拦截器不再提前清除 sessionActive ([acd436f](https://github.com/VOD-Studio/violet/commit/acd436f1015dd13966556e4a480a419c295be2b5))
* **auth:** 修复 OAuth 配置写入顺序 ([c1f1c51](https://github.com/VOD-Studio/violet/commit/c1f1c519f2c3abc4bd09f57782b9b891984f4a20))
* **chat:** 修复服务 lint 检查失败 ([f81d3fd](https://github.com/VOD-Studio/violet/commit/f81d3fd3efd20f542c0b5fd34ec95d3c1fec42d7))
* **chat:** 内联图片占位符不再误判为自定义表情 token ([028c50b](https://github.com/VOD-Studio/violet/commit/028c50b7f1dde19bfd6daa5c718ca58c698e7cb6))
* **chat:** 前端事件类型补充 conversation.created ([366b2e8](https://github.com/VOD-Studio/violet/commit/366b2e8cb041fcdc9db5c495584021f5125e9d9b))
* **chat:** 回复预览与会话列表摘要剥离表情占位符 ([8f8be69](https://github.com/VOD-Studio/violet/commit/8f8be69642fc32ba1c98540c32c8193125dd565b))
* **chat:** 图片消息渲染说明文字 ([f0cf032](https://github.com/VOD-Studio/violet/commit/f0cf0324b6b866588126414dfc8b5d27598a0ca0))
* **chat:** 引用预览剥离表情占位符，避免裸吐 token 文本 ([fc642aa](https://github.com/VOD-Studio/violet/commit/fc642aa94c86f3cc544d406ddeac7840f310d875))
* **chat:** 私聊创建实时通知对端 ([6e7cb3c](https://github.com/VOD-Studio/violet/commit/6e7cb3c47b1dfc7ab2c9ad6cd66c15542550766a))
* **chat:** 窄气泡消息溢出导致横向滚动条 ([3a233f7](https://github.com/VOD-Studio/violet/commit/3a233f7b050b4f6d0a3c2cdaf6ca2209f01360e9))
* **chat:** 详情抽屉与聊天区开关动画同步 ([44c821b](https://github.com/VOD-Studio/violet/commit/44c821ba689d8949c5f995e768fb15cc548f9bd2))
* **comments:** 修复图片上传完成替换后光标跳到图片左侧 ([fa37f55](https://github.com/VOD-Studio/violet/commit/fa37f55387a6cab29feb16f4159ee15ea48b6580))
* **customemoji:** 表情名称禁用 markdown 语法字符 ([9e99697](https://github.com/VOD-Studio/violet/commit/9e99697f398b2fd579e5c361cfef1e5d49d9f300))
* **emojis:** 上传表情时拦截含 markdown 语法字符的名称 ([19f9a35](https://github.com/VOD-Studio/violet/commit/19f9a35e227b4ee1bfda744b5a134b5c93e5d6ea))
* **migrations:** 修复聊天迁移版本号 092 冲突 ([29112b7](https://github.com/VOD-Studio/violet/commit/29112b797054afa33c8e6717365fc02bd2a6aad2))
* **series:** 书籍详情补最近章节时间 ([d00750b](https://github.com/VOD-Studio/violet/commit/d00750baf57cf0a9a7e6e10cbb44f4289e9a8f8b))
* **series:** 优化无图书籍封面 ([a1583c5](https://github.com/VOD-Studio/violet/commit/a1583c561c723cd032bbbfebe646516a3a664d59))
* **series:** 优化无图书籍封面 ([c403aa9](https://github.com/VOD-Studio/violet/commit/c403aa93cd6ffd6b027975c0fbadae8a7454dc0d))
* **series:** 优化立体书籍样式 ([85c0917](https://github.com/VOD-Studio/violet/commit/85c0917956d04b8ed2dceffddebedf35f8344eda))
* **series:** 修复 PR [#271](https://github.com/VOD-Studio/violet/issues/271) 第三轮评审缺陷 ([18655df](https://github.com/VOD-Studio/violet/commit/18655df49277c17b1f671b051490a42380a97f05))
* **series:** 修复 PR [#271](https://github.com/VOD-Studio/violet/issues/271) 第二轮评审缺陷 ([2798d87](https://github.com/VOD-Studio/violet/commit/2798d872b61d7a2c24dd8b514e585f79f662274b))
* **series:** 修复 PR [#271](https://github.com/VOD-Studio/violet/issues/271) 评审指出的正确性问题 ([566df78](https://github.com/VOD-Studio/violet/commit/566df78c9443095767b8e9ba36d134f6cadde5c0))
* **series:** 增强书籍封面质感 ([75e6918](https://github.com/VOD-Studio/violet/commit/75e691843b690747f38edc68954c9bbe21801371))
* **series:** 封面校验放行站内相对路径 ([900d60a](https://github.com/VOD-Studio/violet/commit/900d60a56361b224d3fb412561f7dbdbfb1ae214))
* **series:** 收敛书籍封面底边 ([f30b3b7](https://github.com/VOD-Studio/violet/commit/f30b3b788736fddfdce0644faf80f43d656b8145))
* **series:** 统一原型主题配色 ([a7fd498](https://github.com/VOD-Studio/violet/commit/a7fd498bf1dd3e19e4c5daaa58c4baba4767a737))
* **series:** 重构实体书封视觉 ([9cf6061](https://github.com/VOD-Studio/violet/commit/9cf60610fb5d927bee6e1c32d2081a89c6cc3aae))


### 重构

* **chat:** ChatWorkspace 按职责拆分为独立组件文件 ([fcad1ce](https://github.com/VOD-Studio/violet/commit/fcad1cec98d7c91e3dd46b3c037767de60f0c347))
* **chat:** 聊天消息移出站内通知中心 ([f5baf5b](https://github.com/VOD-Studio/violet/commit/f5baf5b3a5237470f82719dea699bc9b685cb323))
* **notifications:** 铃铛移除聊天消息条目 ([598a6e6](https://github.com/VOD-Studio/violet/commit/598a6e6ffb30a84e96f9d7b903de4e0f259b6d4d))
* **series:** 书籍原型表面切换复用 Segmented ([71a8d55](https://github.com/VOD-Studio/violet/commit/71a8d55f7318eca50d3ffa8907b26bd288a54e8f))

## [2.8.17](https://github.com/VOD-Studio/violet/compare/v2.8.16...v2.8.17) (2026-08-24)


### 新增

* **mascot:** 聚光特效改为驱动舞台真实灯光 ([33fc1a7](https://github.com/VOD-Studio/violet/commit/33fc1a72deb39ad98a5bf3da347f38553cf07e3f))
* **mascot:** 重设实验室标题与无边框控件 ([ebf8fc1](https://github.com/VOD-Studio/violet/commit/ebf8fc1f097c03253411a5de34148c7647acf717))
* **mascot:** 重设计堇喵动作室 ([669ae67](https://github.com/VOD-Studio/violet/commit/669ae673d69696b01c57df709d99378d31ab13ef))
* **mascot:** 重设计实验室工作台界面 ([62297b6](https://github.com/VOD-Studio/violet/commit/62297b6229f36e9c64e07140fd48bb1e79ac1327))
* **mascot:** 重设计实验室工作台界面 ([6993c20](https://github.com/VOD-Studio/violet/commit/6993c2003a6323e203a06e47e3fc1035fe140dfb))
* **mascot:** 重设计舞台特效与导演台 ([479d6fe](https://github.com/VOD-Studio/violet/commit/479d6fe46a1cbd287b3bb0922d1a7e848329d424))
* **mascot:** 重设计舞台特效控制区 ([bc14a38](https://github.com/VOD-Studio/violet/commit/bc14a3897e0229eddb70a8f3a3c2dbb2ff995c0d))
* **mascot:** 重设计黑盒舞台 ([1562eb1](https://github.com/VOD-Studio/violet/commit/1562eb1238fdafdbbace5f381f31f567440b8190))


### 修复

* **lab:** 调整各实验室页面的内边距 ([4d5af52](https://github.com/VOD-Studio/violet/commit/4d5af520f9ce02e242f3a117e1f092ae53ca7bf3))
* **mascot:** 优化表情卡片选中反馈 ([10c8ce2](https://github.com/VOD-Studio/violet/commit/10c8ce2c9770b6c26d2b829d733a1f7ed4ff58a5))
* **mascot:** 保持尾巴位于身体后层 ([aeec463](https://github.com/VOD-Studio/violet/commit/aeec463f62bef98fa19e45d799ee733d77751302))
* **mascot:** 修复浅角度旋转耳朵淡出 ([595b1f1](https://github.com/VOD-Studio/violet/commit/595b1f172e707a7710cbbdb5a8b26850ce816ece))
* **mascot:** 修正侧视旋转层级 ([2d950f2](https://github.com/VOD-Studio/violet/commit/2d950f2a6ead0e2063bd52af95d5a293801d090b))
* **mascot:** 修正背面尾巴层级 ([f90a8b8](https://github.com/VOD-Studio/violet/commit/f90a8b86a8c2c8c5e2b6231067d1aa0771351649))
* **mascot:** 分离舞台与导演台 ([647ff16](https://github.com/VOD-Studio/violet/commit/647ff16716bfdb3eaba6bc47a295f948e5e216ca))
* **mascot:** 加强偏航静态帧的侧面可读性 ([46f7be3](https://github.com/VOD-Studio/violet/commit/46f7be33443457fae7ebe4c0f842440c63709bbc))
* **mascot:** 固定移动端工作台高度避免切换跳动 ([063bea6](https://github.com/VOD-Studio/violet/commit/063bea66392e6e7f2dae60060b903218e8c44a54))
* **mascot:** 对齐远程黑盒舞台质感 ([52fd683](https://github.com/VOD-Studio/violet/commit/52fd683b48c63ad2fef387dad7a2ce0a78550e89))
* **mascot:** 平滑路径加角点保持修复眼环畸形 ([b423aab](https://github.com/VOD-Studio/violet/commit/b423aabe9c87a456d6eb3e8a2c4325d959c145cf))
* **mascot:** 指针注视跟随从五官扩展到身体 ([c8b52d1](https://github.com/VOD-Studio/violet/commit/c8b52d16fc1c2cf039c5cca2215400e72e3f0c5d))
* **mascot:** 界面文案统一为中文 ([4e83adf](https://github.com/VOD-Studio/violet/commit/4e83adff596c37654d090d082008bfdb42d3b1a4))
* **mascot:** 视线跟随限定舞台区并在离开时回中 ([38a591f](https://github.com/VOD-Studio/violet/commit/38a591f0907911f26c778f16248b62ba9cf0d129))
* **mascot:** 移除 rigG 偏航压缩，消除转圈时各部件双重投影 ([ec22e65](https://github.com/VOD-Studio/violet/commit/ec22e65973d71bbe6ff6a261d29a799c976d6f2d))
* **mascot:** 统一转圈部件投影 ([014fda4](https://github.com/VOD-Studio/violet/commit/014fda4f911430442e60a7d5d1241dff5233d2aa))
* **mascot:** 统一返回入口并稳定图鉴计数宽度 ([bcaaa3d](https://github.com/VOD-Studio/violet/commit/bcaaa3d5f40a71f8cf9ed7bab6014fb29c057e3f))
* **mascot:** 腮红胡须改贴纸式跟随消除平面旋转感 ([3bc2dda](https://github.com/VOD-Studio/violet/commit/3bc2dda61da088b2325b6dfd87624d35c9edc1cb))
* **mascot:** 自旋补全旋转叙事并新增偏航调试滑条 ([c4bad43](https://github.com/VOD-Studio/violet/commit/c4bad4316c1200ce907799ce3ad26b433594baf0))
* **mascot:** 逐项调优眼环几何与高光渲染 ([00dc0d1](https://github.com/VOD-Studio/violet/commit/00dc0d11d88239a6916071c6ee9ad7b366d9ff4c))


### 重构

* **mascot:** 引擎按职责拆分为门面/姿态控制器/形象渲染器/特效 ([0202e98](https://github.com/VOD-Studio/violet/commit/0202e984e1fc756813554912204ec41d47f2b7cf))
* **mascot:** 拆分舞台特效模块 ([1bb5f35](https://github.com/VOD-Studio/violet/commit/1bb5f35844486bdb8dc52eeb9cc2d1ee2cf29c1f))
* **mascot:** 耳朵尾巴并入统一球面投影 ([47ccc7e](https://github.com/VOD-Studio/violet/commit/47ccc7e835c8bc720950baae138194049eae63c5))
* **mascot:** 面部部件统一球面投影 ([f5c0b30](https://github.com/VOD-Studio/violet/commit/f5c0b3015c76b3c3eb131428d4a91d78dea2e3b3))

## [2.8.16](https://github.com/VOD-Studio/violet/compare/v2.8.15...v2.8.16) (2026-08-20)


### 新增

* **admin-settings:** OAuth 卡片已配置折叠与回调地址展示 ([e670a9f](https://github.com/VOD-Studio/violet/commit/e670a9febf082de323b3c6a5c7e58aca65c77257))
* **admin:** OAuth 认证设置页交互优化与后台侧边栏动画治理 ([ea61952](https://github.com/VOD-Studio/violet/commit/ea61952eb96ce00d2cf17dc170cf7715517a11bd))
* **agent-status:** SSE 通道实现 transport SPI ([91c495f](https://github.com/VOD-Studio/violet/commit/91c495fedbc76f6f336ff30e3a7ff881dbc5c1ac))
* **agent-status:** 新建协议 v2 独立包与 TTL 状态机 ([7cbfec8](https://github.com/VOD-Studio/violet/commit/7cbfec88210d95845f24c172fa400393eea98363))
* **mascot:** 吉祥物「堇喵」形象实验室与展馆重构 ([1cf598e](https://github.com/VOD-Studio/violet/commit/1cf598e06b8a8f914869847cabe45cd4b81c29dc))
* **mascot:** 吉祥物形象实验室新增 Ciallo 专属动作表情 ([9771a14](https://github.com/VOD-Studio/violet/commit/9771a142e3bc7153c2096823a645e2ed40e68015))
* **mascot:** 堇喵 Codex 桌宠导出与一键安装工具链 ([249c31e](https://github.com/VOD-Studio/violet/commit/249c31e191c37c2716c7e1582bbae08fbe6c9a4f))
* **mascot:** 堇喵舞台接入 agent 状态流 ([e390bb7](https://github.com/VOD-Studio/violet/commit/e390bb7ef8beecec66774c48736ba26e7c33496d))
* **mascot:** 引擎与 React 宿主独立为 @violet/mascot 包 ([f42c404](https://github.com/VOD-Studio/violet/commit/f42c4045975e2fa6f41f0e2d99c8628c039cdef7))
* **mascot:** 新增吉祥物「堇喵」形象与交互实验室 ([3a2470c](https://github.com/VOD-Studio/violet/commit/3a2470cf215db99f73a920837157c88b00285225))
* **mascot:** 目录悬停不再切换舞台 ([99730ba](https://github.com/VOD-Studio/violet/commit/99730bae24d44dd5c835bc0247e35ee4cdb74ae6))
* **mascot:** 重做聚光舞台光影 ([6867202](https://github.com/VOD-Studio/violet/commit/68672025bcd2edbc6de61795cf6465917d531f74))
* **mascot:** 重构展馆排版与聚光舞台并落地 AI 协议 ([6659aaa](https://github.com/VOD-Studio/violet/commit/6659aaac30e3035cf1e612d3bd8a0faab2d879be))
* **mascot:** 重构舞台控制台与AI输入区并置顶Ciallo表情 ([ffd453d](https://github.com/VOD-Studio/violet/commit/ffd453daf2531aa77e000df1264a36facc528c1a))
* **nav-menu:** 二级菜单展开收起改高度过渡并自动滚入视野 ([3bdebb9](https://github.com/VOD-Studio/violet/commit/3bdebb9d6cd43c6505745f1deb19ab7fc45568a6))
* **tweets:** 推文发布框与正文支持表情选择与内联渲染 ([dbb4e26](https://github.com/VOD-Studio/violet/commit/dbb4e26666cddc1dc16f3fed158ce9f078bd47dc))
* **tweets:** 推文发布框与正文支持表情选择与内联渲染 ([0215ae3](https://github.com/VOD-Studio/violet/commit/0215ae370b0ded0a905c7d33ea95897066003a1b))
* **tweet:** 推文读模型补充 emote 表情富化 ([5cbad58](https://github.com/VOD-Studio/violet/commit/5cbad58ca0a5c59068a5216c2aa0aea4863e6fdd))
* **web:** dev 汇聚端中间件打通 agent 状态 SSE endpoint ([85065e6](https://github.com/VOD-Studio/violet/commit/85065e67c2c92d5e4a84910110799a5eb67f9730))


### 修复

* **admin-layout:** 侧边栏收展动画全链路消除硬切 ([b738d60](https://github.com/VOD-Studio/violet/commit/b738d60da7357c9546263e91fcaf49ea80e7c0ef))
* **admin-layout:** 品牌区收展过渡消除 logo 摇晃与文字溢出 ([eb9c800](https://github.com/VOD-Studio/violet/commit/eb9c800a5944a436dbee70b25fb8ce5cda47547e))
* **admin-settings:** OAuth 卡片显隐改用高度过渡消除布局抖动 ([5402505](https://github.com/VOD-Studio/violet/commit/54025059e1daabd94f4e950ee13b529248e4e546))
* **mascot:** SDK 协议区移出两列 grid 修复 sticky 舞台遮挡 ([5a1cddf](https://github.com/VOD-Studio/violet/commit/5a1cddf89103a29871e440b1422e42d76401923b))
* **mascot:** 优化动作文案字数并增加重播按钮 ([c652645](https://github.com/VOD-Studio/violet/commit/c6526452f987a1b0052fa4211b51554d5b1515e8))
* **mascot:** 重设舞台按钮交互状态为几何恒定 ([0833b81](https://github.com/VOD-Studio/violet/commit/0833b8187cc0815ca44b5917c4b1d77147019b57))
* **mascot:** 锁定几何高度与网格容器消除切换页面抖动 ([04592a5](https://github.com/VOD-Studio/violet/commit/04592a5c77a0666ee446fb44f353e9630327c095))


### 重构

* **agent-status:** 表情映射移交 mascot 包回归纯协议 ([38bbba0](https://github.com/VOD-Studio/violet/commit/38bbba09aed5bb00689b86cff90b549d1ee59922))
* **mascot:** SDK 示例接入公共 CodeCard ([1ea8926](https://github.com/VOD-Studio/violet/commit/1ea8926ee4b32a2418a50d03361ac0a341068daf))
* **mascot:** 引擎纯函数域拆分独立文件并补全 JSDoc ([cfb591f](https://github.com/VOD-Studio/violet/commit/cfb591f7a7a9cb28704ed2fe9fa89a17a4c4edfc))
* **mascot:** 消费方切换拆分后模块路径 ([367292d](https://github.com/VOD-Studio/violet/commit/367292dc85dbf7caa5ab2c34ea9ea3ad749caeff))
* **mascot:** 表情类型与数据按职责拆分独立文件 ([780af7d](https://github.com/VOD-Studio/violet/commit/780af7d94f6991b5ea47d8c2c9a016e7fcdde532))
* **mascot:** 通用数值工具归位 lib 目录对齐 web 结构惯例 ([5268c3d](https://github.com/VOD-Studio/violet/commit/5268c3d0d18770007b1ebc0b682273f2bc1c2d2d))
* **mascot:** 重构控制台信息架构分离播放控制与互动手势 ([8f7526e](https://github.com/VOD-Studio/violet/commit/8f7526e42c693798e83d264606c68c5b81b28149))
* **shared-ui:** 代码卡上提为 code-preview 公共 CodeCard ([5f8529e](https://github.com/VOD-Studio/violet/commit/5f8529e755b1539a92d847f51d72294d229e4a45))
* **shared-ui:** 删除 FencedCodeBlock 薄壳全量切换公共 CodeCard ([ce9ebc3](https://github.com/VOD-Studio/violet/commit/ce9ebc32a3a61c69112729b51c92dc23b1be0243))

## [2.8.15](https://github.com/VOD-Studio/violet/compare/v2.8.14...v2.8.15) (2026-08-19)


### 新增

* **admin-stats:** 概览待办三行动卡与最近活动流 ([526e764](https://github.com/VOD-Studio/violet/commit/526e764480c9be087860de57ad84b4901cc0cf9d))
* **admin-stats:** 概览驾驶舱 feature 与 bento tile 组件 ([7604b5c](https://github.com/VOD-Studio/violet/commit/7604b5cad552e367f95601512d2fe704a0c0dcae))
* **admin:** 实现后台概览驾驶舱（PRD-0016） ([f817344](https://github.com/VOD-Studio/violet/commit/f817344c2c1d49dc69adeeb3c0cb55104083a34e))
* **admin:** 概览页接线驾驶舱并清理占位内容 ([092adcf](https://github.com/VOD-Studio/violet/commit/092adcf15207270d429a23d766fa517e07a7421a))
* **stats:** 总览统计补待办聚合口径 ([e7bcc8d](https://github.com/VOD-Studio/violet/commit/e7bcc8d8d491ae5e5950020e4d66778357a23fb0))
* **stats:** 概览统计补对比口径并参数化趋势窗口 ([1b27bd7](https://github.com/VOD-Studio/violet/commit/1b27bd708348faa2e6d3d61563e2edf6ec3f63e3))


### 修复

* **admin-stats:** bento 同行等高与断点空洞修复 ([a2ff08a](https://github.com/VOD-Studio/violet/commit/a2ff08ad8f5c94d724cc840348575591abef9baf))
* **admin-stats:** 最近活动改为 GPU 驱动的自适应无缝循环滚动 ([d2e905f](https://github.com/VOD-Studio/violet/commit/d2e905ff65e3d927fe22568dbc951acfb87e6e2a))
* **admin-stats:** 概览首屏仪表带排版与信息层级重构 ([a36ca9d](https://github.com/VOD-Studio/violet/commit/a36ca9d066c925e40609abc42860bbbb265f6644))
* **admin-stats:** 热门与最近列表靠上对齐并补跳转交互 ([24236b9](https://github.com/VOD-Studio/violet/commit/24236b9f9096a99fef866abf46a4a8fdc16434d1))
* **admin-stats:** 趋势分段器换用 shared Segmented 组件 ([b615a64](https://github.com/VOD-Studio/violet/commit/b615a64eba99d8fc94f6c1faca285f353ceaca86))
* **admin-stats:** 趋势卡适配补零序列的空态与加载态 ([5c819a4](https://github.com/VOD-Studio/violet/commit/5c819a4fb5f9e0ddbc196f5baeb58b955eba0ff9))
* **stats:** 最近发布口径改为仅已发布文章 ([1f0e1b8](https://github.com/VOD-Studio/violet/commit/1f0e1b8ca89ab1a15eccc61fbeff439b34421308))
* **stats:** 浏览趋势按窗口补零输出完整时间序列 ([fc069e6](https://github.com/VOD-Studio/violet/commit/fc069e6c22b9a97373479e5fa74f97eacca484b6))


### 重构

* **admin-stats:** 概览重构为终端驾驶舱视觉 ([4cecef8](https://github.com/VOD-Studio/violet/commit/4cecef89bb9a5057431d43a1f62a86c1e225c1f4))
* **shared:** useCountUp 上提到 shared/hooks 并支持首屏入场动画 ([61b8f3e](https://github.com/VOD-Studio/violet/commit/61b8f3e05345f048fb9ad998bfd4972c5eadf3cc))


### 内部维护

* **release:** 锁定下个版本为 v2.8.15 ([#243](https://github.com/VOD-Studio/violet/issues/243)) ([080999b](https://github.com/VOD-Studio/violet/commit/080999bf9dcab27170c95ee0299ec6d75a9a8869))

## [2.8.14](https://github.com/VOD-Studio/violet/compare/v2.8.13...v2.8.14) (2026-08-19)


### 修复

* **comment-section:** SpotlightCard 聚光联动改命名组修复回复 hover 串扰 ([#228](https://github.com/VOD-Studio/violet/issues/228)) ([f369282](https://github.com/VOD-Studio/violet/commit/f369282b23f8a3837d617647c71dc66b2c9802a9))

## [2.8.13](https://github.com/VOD-Studio/violet/compare/v2.8.12...v2.8.13) (2026-08-19)


### 修复

* **image-cropper:** 容器测量改读布局尺寸防动画污染 ([#227](https://github.com/VOD-Studio/violet/issues/227)) ([b220b71](https://github.com/VOD-Studio/violet/commit/b220b7104eaacf112780347a7508a33e80951236))

## [2.8.12](https://github.com/VOD-Studio/violet/compare/v2.8.11...v2.8.12) (2026-08-18)


### 新增

* **admin-settings:** OAuth 凭据卡与登录开关同卡配置 ([7217ad6](https://github.com/VOD-Studio/violet/commit/7217ad6d0bb8e6c75b32d9a0b880285570c8b2f4))
* **auth:** OAuth 凭据后台配置与登录超时修复 ([5df38b1](https://github.com/VOD-Studio/violet/commit/5df38b1c8d9f7a4e8c6915ef9ec8b702274e66f2))
* **auth:** OAuth 凭据支持后台检测写入与有效性探测 ([fa3f747](https://github.com/VOD-Studio/violet/commit/fa3f747c377f084292de7be5d327de0ed9659807))


### 修复

* **deploy:** api 容器 OAuth 外呼走宿主机 v2ray 分流代理 ([df32693](https://github.com/VOD-Studio/violet/commit/df326932272a78cdc9cf08aedcb7ae4777b7d6ae))
* **image-cropper:** 修复选区比例劫持 absolute 容器高度致封面未铺满 ([fe8dcbd](https://github.com/VOD-Studio/violet/commit/fe8dcbd29525b316d479d219fd7ee3a11c4cc560))

## [2.8.11](https://github.com/VOD-Studio/violet/compare/v2.8.10...v2.8.11) (2026-08-18)


### 修复

* **github:** 修复仓库列表为 null 导致的运行时异常与空切片序列化 ([#222](https://github.com/VOD-Studio/violet/issues/222)) ([afcafc6](https://github.com/VOD-Studio/violet/commit/afcafc68d6fe859f175daf59a4b3759db689b0bf))

## [2.8.10](https://github.com/VOD-Studio/violet/compare/v2.8.9...v2.8.10) (2026-08-18)


### 新增

* **admin:** 素材管理网格视图接入触底无限滚动加载 ([a6da31d](https://github.com/VOD-Studio/violet/commit/a6da31d71122eafce74997c997c19ef0cba7e406))
* **admin:** 表格页统一接入服务端分页 ([a09bc39](https://github.com/VOD-Studio/violet/commit/a09bc3998eeb13aae3404e0b191633449dc89c29))
* **api:** 适配订阅与项目分页 query hooks ([5836599](https://github.com/VOD-Studio/violet/commit/5836599a9bd93d50041d614f995cd28308bf4c62))
* **data-table:** 所有表格显示分页器并默认每页 50 条 ([84f8287](https://github.com/VOD-Studio/violet/commit/84f828716abea0402567bf088f62e5bc577372e6))
* **domain:** 统一分页原语并补齐五实体服务端分页 ([a4395d6](https://github.com/VOD-Studio/violet/commit/a4395d6f7652002cf671947a4f944a7f00e3c233))
* **media:** 新增 useAdminInfiniteMedia 无限滚动 Hook ([03a7d08](https://github.com/VOD-Studio/violet/commit/03a7d086e2be7dd34e7ba8e80343ffa782db74b0))
* **media:** 替换素材管理加载态为网格与表格骨架屏 ([30d629f](https://github.com/VOD-Studio/violet/commit/30d629f0c61930fd9f84dde3283ad19c7cbb2e6d))
* **media:** 素材库用途与类型全量对齐后端并实现单向联动 ([dd1568f](https://github.com/VOD-Studio/violet/commit/dd1568fbe6231710870d46d64350f52eb912136e))
* **response:** 新增 ParseLimit 条数钳制原语 ([9d0ccb2](https://github.com/VOD-Studio/violet/commit/9d0ccb239ed1cff1872a7646385712e4b08e568b))


### 修复

* **admin-layout:** 恢复表格内部自适应滚动 ([f7a5946](https://github.com/VOD-Studio/violet/commit/f7a59463bda839f08843e57cf31bbfc6e680e387))
* **admin-subscriptions:** 清理适配层删除后的残留 import ([0ef926e](https://github.com/VOD-Studio/violet/commit/0ef926e2d3b635cb8f73819f5eff33c7debcb55c))
* **admin:** 恢复表格自适应滚动并统一全站分页架构 ([#211](https://github.com/VOD-Studio/violet/issues/211)) ([1890121](https://github.com/VOD-Studio/violet/commit/18901213af896402c120b1a3b2d0ee4deceaf609))
* **admin:** 补齐表格列表操作列按钮图标 ([f656665](https://github.com/VOD-Studio/violet/commit/f656665165af73832f665c0fda99e54b51efe3f5))
* **admin:** 评论与操作日志页显示完整分页器 ([c38d5e6](https://github.com/VOD-Studio/violet/commit/c38d5e6cc90cd70dde3e3f6c33d87951d97d7126))
* **domain:** 分页页码钳制上限防超大 OFFSET ([2587e57](https://github.com/VOD-Studio/violet/commit/2587e57ac776b3437c6e6043b526df165ed3b973))
* **emojis:** 空态内容区引导创建时隐藏右上角重复创建按钮 ([23d1b37](https://github.com/VOD-Studio/violet/commit/23d1b3763d24ba2f57468c811d871904884b5025))
* **media:** 表格模式使用 usePagedQuery 接入标准分页 ([c5860df](https://github.com/VOD-Studio/violet/commit/c5860dfe0f5d4ac35826439be3f5c9f3fc3b77f1))
* **role:** FindPage 权限回填查询补排序并短路空页 ([4c94db1](https://github.com/VOD-Studio/violet/commit/4c94db13174752306453623f5f15b97ac20e8dd0))


### 性能优化

* **role:** 角色列表用户数改为批量统计消除 N+1 ([92069de](https://github.com/VOD-Studio/violet/commit/92069ded8c3dda3d186ecc69b41a4f3f6db03b38))


### 重构

* **admin-subscriptions:** 删除订阅列表响应适配层 ([29fc249](https://github.com/VOD-Studio/violet/commit/29fc2496d09e6f4dab4976d0519edea15c11d2d7))
* **admin:** 表格页面统一接入 usePagedQuery ([658f3d8](https://github.com/VOD-Studio/violet/commit/658f3d8619884f2b813da34d66604684cdc0365b))
* **audit:** 审计日志分页迁移并收敛 ListResult ([5c1fc8a](https://github.com/VOD-Studio/violet/commit/5c1fc8ac398ab1fe5e66f40803848fb94f8a7a60)), closes [#218](https://github.com/VOD-Studio/violet/issues/218)
* **auth:** 迁移 useOAuthVisibility 至 hooks 目录并规范 TSDoc ([2eed358](https://github.com/VOD-Studio/violet/commit/2eed3583e3b7ab58a2ff51838d50bd6c47ed4133))
* **comments:** 迁移 useAnnotations 至 hooks 目录并规范 TSDoc ([eab5611](https://github.com/VOD-Studio/violet/commit/eab5611ecb1cd3fff669f158f8f8189a5ebd5ba4))
* **comment:** 评论分页迁移 FindPage 统一原语 ([bf99d38](https://github.com/VOD-Studio/violet/commit/bf99d3823e54271d53f14fc00133f3e284223707)), closes [#212](https://github.com/VOD-Studio/violet/issues/212)
* **data-table:** 统一 usePagedQuery 与 useClientPagination hooks ([6950289](https://github.com/VOD-Studio/violet/commit/6950289b9c789edc4d7fbc0054664a3ff7a3c067))
* **friendlink:** 友链分页迁移 FindPage 统一原语 ([b34c30e](https://github.com/VOD-Studio/violet/commit/b34c30efe94633ecd9062db4cd3f14241a325777)), closes [#216](https://github.com/VOD-Studio/violet/issues/216)
* **media:** 拆分媒体领域纯类型与运行时常量 ([69f277f](https://github.com/VOD-Studio/violet/commit/69f277f7f9bb46b8b58ae7fc002cd0ee8a4db201))
* **media:** 素材分页迁移并收敛 FileListResult ([7ddfbe2](https://github.com/VOD-Studio/violet/commit/7ddfbe255a2346f86e9bc9b93279342f42a9bf98)), closes [#214](https://github.com/VOD-Studio/violet/issues/214)
* **notification:** 通知列表分页迁移 FindPage 统一原语 ([5300f7f](https://github.com/VOD-Studio/violet/commit/5300f7f13a4323fed3a0fca14afaa452e452af73)), closes [#219](https://github.com/VOD-Studio/violet/issues/219)
* **post:** 文章分页迁移 FindPage 统一原语 ([7590151](https://github.com/VOD-Studio/violet/commit/759015113a52b6e5882e6ca716bd7030b8ae5775)), closes [#213](https://github.com/VOD-Studio/violet/issues/213)
* **repository:** 公告与项目 PO 转换函数去掉恒空 error ([3e6c140](https://github.com/VOD-Studio/violet/commit/3e6c1403d89e8470097e63f20fdb3f41f07fcbcb))
* **shared:** 规范 shared/hooks 目录结构与 TSDoc ([d680298](https://github.com/VOD-Studio/violet/commit/d680298a6bd500c55ad23504c73946fba4041f62))
* **subscription:** 分页链路迁移至 PageQuery 统一原语 ([a2ebd23](https://github.com/VOD-Studio/violet/commit/a2ebd23e0e073bedcdf9f45b446b611b1e189db6))
* **tweet:** 推文评论分页迁移 FindPage 统一原语 ([d168a12](https://github.com/VOD-Studio/violet/commit/d168a12c4c371d98d7704f4fcb05b150cd835292)), closes [#215](https://github.com/VOD-Studio/violet/issues/215)
* **useradmin:** 用户列表分页迁移并收敛 ListResult ([fd4b29a](https://github.com/VOD-Studio/violet/commit/fd4b29aa4262208a5ba0c006477a3b4c80984e1e)), closes [#217](https://github.com/VOD-Studio/violet/issues/217)
* **web:** 更新 shared/hooks 迁移后的业务层导入路径 ([f8fda41](https://github.com/VOD-Studio/violet/commit/f8fda41d45d630417462a618f617330b65d28f48))
* **web:** 查询类型统一继承 shared PageQuery ([ef8dc5e](https://github.com/VOD-Studio/violet/commit/ef8dc5eb2c0cd57a56e71a558e80dd938b10421a))

## [2.8.9](https://github.com/VOD-Studio/violet/compare/v2.8.8...v2.8.9) (2026-08-17)


### 新增

* **shared-ui:** CroppedImage 支持选区比例撑高与失败回调透传 ([e7d19be](https://github.com/VOD-Studio/violet/commit/e7d19be4249399a999f0bbbb58a41d5a035d97b9))
* **web:** 封面裁剪接入与长滚动浮动返回 ([#209](https://github.com/VOD-Studio/violet/issues/209)) ([a394443](https://github.com/VOD-Studio/violet/commit/a394443dbcf4037ce7e7a18210bf61eafce00351))
* **web:** 长滚动页面接入浮动返回钮 ([e01244d](https://github.com/VOD-Studio/violet/commit/e01244d893eee48ce704c4bb5b9eaf248c94b5d4))


### 修复

* **shared-ui:** 浮动返回出场动画尊重减少动态 ([27ab2f5](https://github.com/VOD-Studio/violet/commit/27ab2f5032af58fa339f6cdb135a6948af97e2d7))
* **tweets:** 页头随时间线同列对齐 ([03701f9](https://github.com/VOD-Studio/violet/commit/03701f99d6d6ef664992bdff3fbc9846e462553c))
* **web:** hero 封面设计比例不被选区比例顶掉 ([b6728e7](https://github.com/VOD-Studio/violet/commit/b6728e71a2ccf6db1084fc550275c6d478ba6204))
* **web:** 列表与首页封面接入选区裁剪复现 ([a86f564](https://github.com/VOD-Studio/violet/commit/a86f564697c8031f3ad7973bb1fb6cc894a87144))

## [2.8.8](https://github.com/VOD-Studio/violet/compare/v2.8.7...v2.8.8) (2026-08-16)


### 新增

* **auth:** 用户读模型暴露密码与 OAuth 绑定状态，OAuth 建号改存空哈希 ([751f693](https://github.com/VOD-Studio/violet/commit/751f69337742d476dc844c689481e0caea3a50b3))
* **blog-lab:** 博客排版原型实验室（七方向×三态） ([8b89c10](https://github.com/VOD-Studio/violet/commit/8b89c10202de2e571e1772d5e834e55369af17bb))
* **blog-lab:** 新增日刊分组方向并移除胶片条 ([597c0c1](https://github.com/VOD-Studio/violet/commit/597c0c12fed49ed159a7c6c23cfbbe799d3a1952))
* **blog-lab:** 新增特写列表方向并调整胶片定位 ([1b22722](https://github.com/VOD-Studio/violet/commit/1b22722ad8ada17836402c4c9268c22ab13c15bc))
* **blog-lab:** 日刊分组换为对开特写方向 ([b494cc0](https://github.com/VOD-Studio/violet/commit/b494cc0ca8464af829e5c3591ccfe818ae70b4bb))
* **comment:** 站点评论开关与免审核设置生效 ([ddcebdd](https://github.com/VOD-Studio/violet/commit/ddcebdd5c5ecca0e9f73b5680ea064940be5c883))
* **domain:** 通知新增五类 source_type 与迁移 081 ([9c66fe7](https://github.com/VOD-Studio/violet/commit/9c66fe76f84d9aa586a3600cf4ec36e37fe8522b))
* **lab:** 公告实验室扩五方向并补横幅三候选 ([ddc5f58](https://github.com/VOD-Studio/violet/commit/ddc5f58d41f4e5afabf1aa1a9be0103f62b0a99e))
* **lab:** 公告实验室按统一格式重做为三方向 ([e662c7f](https://github.com/VOD-Studio/violet/commit/e662c7f4bd14c88ca5bc23db45ea0e058a289930))
* **lab:** 建立 /lab 聚合路由收纳全部实验室 ([3e8970b](https://github.com/VOD-Studio/violet/commit/3e8970ba7d928564810fff556598660b001ac29b))
* **lab:** 新增子页统一页头 LabHeader ([35bb7e4](https://github.com/VOD-Studio/violet/commit/35bb7e46665291833d67d694dbee12a919f4f52b))
* **lab:** 新增返回导航实验室 ([b63a09b](https://github.com/VOD-Studio/violet/commit/b63a09b21b23bee73af03a846246c7758fd0ebf0))
* **lab:** 统一常态返回入口为页头胶囊 ([1e99eb1](https://github.com/VOD-Studio/violet/commit/1e99eb1e9861c8d4688417b0d2ce8de5e76c8c55))
* **notifications:** 前端补全九类来源类型与图标映射 ([85e6621](https://github.com/VOD-Studio/violet/commit/85e662125e2376200776c5128531c677efceeb58))
* **notifications:** 友链审核结果通知登录申请者 ([b64b6c0](https://github.com/VOD-Studio/violet/commit/b64b6c030ac0787f322a9ee3b29951078df03289))
* **notifications:** 文章新评论通知文章作者 ([aff724b](https://github.com/VOD-Studio/violet/commit/aff724bcdc84c05a39aa26c94355cabbb1d0baac))
* **notifications:** 新用户注册通知管理员 ([53545b8](https://github.com/VOD-Studio/violet/commit/53545b8bbc27a8c31161d75e3b45a15c4aef00d8))
* **notifications:** 评论提交待审通知管理员 ([8fcceb2](https://github.com/VOD-Studio/violet/commit/8fcceb2af64a9ce20b9be327f9728725ebce1fdf))
* **notifications:** 评论被拒通知评论作者 ([0414c44](https://github.com/VOD-Studio/violet/commit/0414c44ba11bd67488c7c553d48a404667739bdb))
* **notifications:** 账号安全通知（改密、token 增删、角色与状态变更） ([f1ce48a](https://github.com/VOD-Studio/violet/commit/f1ce48a26b322a1d55bb0618cf9d2665848262cc))
* **shared-ui:** CroppedImage 加载失败兜底占位 ([4013d24](https://github.com/VOD-Studio/violet/commit/4013d248f874871da2d422fd85cfc9fc8cc7b504))
* **shared-ui:** CroppedImage 加载失败兜底占位 ([e342b3a](https://github.com/VOD-Studio/violet/commit/e342b3adf706d700cc2118e62aab53c439dde070))
* **subscription:** 自动暂停信号进抓取事件并升级失败通知文案 ([bebb1b4](https://github.com/VOD-Studio/violet/commit/bebb1b461f5684cba958de881eaa5ac7cf70c907))
* **web:** 个人中心分段器滑动指示块与按钮高度统一 ([85015aa](https://github.com/VOD-Studio/violet/commit/85015aaa612ad846b4bd48d9cf084582a8496420))
* **web:** 个人中心排版细节与文案打磨 ([0f631ea](https://github.com/VOD-Studio/violet/commit/0f631ea373a9c9444585940e7bfdb5940254de97))
* **web:** 个人中心重组为两 Tab 并支持 OAuth 用户密码引导 ([14701b3](https://github.com/VOD-Studio/violet/commit/14701b37b582b95bd31344a4e7bcff3e71529a5e))
* **web:** 主轴瀑布精选视觉表达 ([fb76fc1](https://github.com/VOD-Studio/violet/commit/fb76fc1ad2d06701a6fa607334e77bbb318f7977))
* **web:** 公告详情页重做对齐文章页排版 ([db4c80f](https://github.com/VOD-Studio/violet/commit/db4c80fe61edc4d8f1924858cbe54fa50f86c036))
* **web:** 前台按站点设置控制评论显示与每页文章数 ([f5b9092](https://github.com/VOD-Studio/violet/commit/f5b90927552eba693c6fdd78abe2ac20732bb8a7))
* **web:** 博客列表页换装主轴瀑布方向 ([ca3bae9](https://github.com/VOD-Studio/violet/commit/ca3bae98df6f6b44fc5551688d77cc831090e7c1))
* **web:** 博客瀑布接入触底无限加载 ([68cabad](https://github.com/VOD-Studio/violet/commit/68cabad4fd34cdfdeddcdbb859d1036830f6c02e))
* **web:** 顶部公告横幅换装电传打字方向 ([91fa9da](https://github.com/VOD-Studio/violet/commit/91fa9da619223096ed93b32aed9c53a1f2b45e9f))
* **web:** 首页公告区换装告示板方向 ([fa11d74](https://github.com/VOD-Studio/violet/commit/fa11d749deb78feb42ee03adfd2bb958a6ecf5b1))
* **web:** 首页公告区换装编辑索引方向 ([ed4440b](https://github.com/VOD-Studio/violet/commit/ed4440bddaa7a6f375fa2a1a96466d9a63b5ab21))
* **web:** 首页公告区替换为事件日志方向 ([0f81499](https://github.com/VOD-Studio/violet/commit/0f81499a3a3c727cde9bfaea45460fb62557a483))
* **web:** 首页最新文章换装织纹 Bento 方向 ([f9e09a8](https://github.com/VOD-Studio/violet/commit/f9e09a8c583eee0864aa79a41e8acda6e24edeb7))
* 通知中心接入与公告展示全链路重做 ([#205](https://github.com/VOD-Studio/violet/issues/205)) ([ded47bd](https://github.com/VOD-Studio/violet/commit/ded47bdda176e57e4c76970ed726c05097f68463))


### 修复

* **admin-layout:** 后台顶栏挂通知铃铛保持 SSE 在线 ([b135ae3](https://github.com/VOD-Studio/violet/commit/b135ae3194a57d36bca4afee6e4953d04a1f8f1f))
* **admin/subscriptions:** 抓取进行态提升到 store，导航不丢 spin ([acce151](https://github.com/VOD-Studio/violet/commit/acce151d441cb96564352a6cca4cc96f8287346f))
* **admin:** 公告表单编辑回填与创建默认值修复 ([8369900](https://github.com/VOD-Studio/violet/commit/83699009e5064d0403e4fa6232f11cf22e118522))
* **blog-lab:** 容器与 friends-lab 对齐 ([4c4b3f5](https://github.com/VOD-Studio/violet/commit/4c4b3f55b9804f5976d6c1e4aec9a4b3ad97dad7))
* **blog-lab:** 报纸图文版按存活图数量自适应分版 ([5617db4](https://github.com/VOD-Studio/violet/commit/5617db472d2c05b8de9d44ef243d597b62fa29c6))
* **blog-lab:** 报纸图文版按封面运行时存活性分流 ([5c96f7f](https://github.com/VOD-Studio/violet/commit/5c96f7fbdfa7ec2e830ed6ddce64d1fdee1b3131))
* **blog-lab:** 文字简讯版改双栏中缝报纸摘要栏排版 ([a96e43b](https://github.com/VOD-Studio/violet/commit/a96e43b731fe7087366e5455c1ee3c57e682b498))
* **blog-lab:** 死图封面兜底与实验室细节修正 ([f398040](https://github.com/VOD-Studio/violet/commit/f39804008cf665d7b06a8418142000363f96b7bc))
* **blog-lab:** 短讯栏改 CSS columns 三栏流式均分 ([a4095e4](https://github.com/VOD-Studio/violet/commit/a4095e4d534c75a2c5735b5721bf55e4fcf019e1))
* **blog-lab:** 织纹与胶片的死图兜底视觉区分 ([ca53288](https://github.com/VOD-Studio/violet/commit/ca5328874d0df82838aa7c4cff7d31bd82962e38))
* **blog-lab:** 织纹跨度数学重排消除空洞 ([adb1ae4](https://github.com/VOD-Studio/violet/commit/adb1ae45058a5b857131d59051c3c6f7e0852b98))
* **blog-lab:** 编年轨道节点精确压线 ([80eb139](https://github.com/VOD-Studio/violet/commit/80eb1399cb23875a6ac718dc9ac2155f50f83d71))
* **comment:** 评论总开关拦截匿名验证码发送 ([dac4a28](https://github.com/VOD-Studio/violet/commit/dac4a2856471dee09a61c8057db5ab581df25fe7))
* **data-table:** 调整 Skeleton 组件最大宽度 ([1408047](https://github.com/VOD-Studio/violet/commit/14080472bc3c15b2bf9e4d3c317305ea491debd0))
* **lab:** 修正实验室页描述文案 ([01be531](https://github.com/VOD-Studio/violet/commit/01be531a05787231a01b8a56ec175bc27c39f3d0))
* **lab:** 吸顶返回条改浮层消除阈值抖动 ([a329b73](https://github.com/VOD-Studio/violet/commit/a329b7315484e2196fc19fb723d16cb355ed0595))
* **lab:** 实验室描述改为方案库定位 ([74a445b](https://github.com/VOD-Studio/violet/commit/74a445bab69cd634e88dff0db7ba9f09a87f8cd1))
* **lab:** 实验室描述文案改为功能型一句话 ([64cb3b5](https://github.com/VOD-Studio/violet/commit/64cb3b5d91be43c078f8dbabe790e4d54f8edd74))
* **lab:** 棱柱改累计角度消除循环边界的反向重置 ([a13d2f6](https://github.com/VOD-Studio/violet/commit/a13d2f6a55c04b7c1b964903bc8273e542ba6b62))
* **lab:** 横幅滚轮触控板穿透修复并恢复真 3D 棱柱 ([0ef9c8d](https://github.com/VOD-Studio/violet/commit/0ef9c8d6bcf3d5fa59ae0a2992f973a107858895))
* **lab:** 返回导航实验室对齐生产排版并修浮层锚点 ([2eecc38](https://github.com/VOD-Studio/violet/commit/2eecc38b94431993bcd1925140ceeb2e2b41a63f))
* **migrations:** 通知 source_type 约束补上 subscription_succeeded ([e7bd242](https://github.com/VOD-Studio/violet/commit/e7bd2420fd58b2a2bc6f03e0cae2e37d8fdcedc4))
* **migrations:** 通知表补齐 event_id 列与幂等唯一约束 ([e28c393](https://github.com/VOD-Studio/violet/commit/e28c393ffa67bcb4aba8f308d3c42fd234ddcf10))
* **notifications:** SSE 建连对账并新通知弹 toast ([dff4cac](https://github.com/VOD-Studio/violet/commit/dff4cac182cddfc96d8316646d905c278c49dac8))
* **notifications:** 免审自动通过不再通知评论者本人 ([2872812](https://github.com/VOD-Studio/violet/commit/28728124b350125147cc776c260776b8426097e8))
* **profile:** 修改密码表单前置忘记原密码入口 ([c77cfe6](https://github.com/VOD-Studio/violet/commit/c77cfe6297b888a9444ba7e159101ab996273a6f))
* **scene-button:** 修正背景渐变类名为线性背景 ([0b1e34a](https://github.com/VOD-Studio/violet/commit/0b1e34a98807ed11509e449628cd0e07953411c4))
* **web:** 个人中心两处细节修正 ([3b9fc0b](https://github.com/VOD-Studio/violet/commit/3b9fc0bc09e277552ccb760422cc48e5e979dbfd))
* **web:** 个人中心四项视觉问题修正 ([cf286aa](https://github.com/VOD-Studio/violet/commit/cf286aab48a8aa116e1265bf14217751fa468982))
* **web:** 主轴瀑布 hero 移动端宽高比适配 ([7dd4290](https://github.com/VOD-Studio/violet/commit/7dd4290c8dac892065227c78931956a651d1474f))
* **web:** 侧栏滑块遮挡文字修正 ([9dcc905](https://github.com/VOD-Studio/violet/commit/9dcc9050bf78b2015ee467f31770c1101895e573))
* **web:** 公告条钉出导航转场并消除刷新布局跳变 ([082cf5c](https://github.com/VOD-Studio/violet/commit/082cf5ca79d06274c35d71580cd0339388fb9855))
* **web:** 公告横幅 SSR 与 hydration 首帧不渲染 ([b11181f](https://github.com/VOD-Studio/violet/commit/b11181fa1c2dd0f8a339c51541ea02a392ed5d80))
* **web:** 公告横幅滚轮翻页接管页面滚动 ([a7687d8](https://github.com/VOD-Studio/violet/commit/a7687d8292a7d05e8dbb721fd4b42b98c7d7eddd))
* **web:** 公告详情页标题改静态渲染 ([e4dde41](https://github.com/VOD-Studio/violet/commit/e4dde415a5c6f48e1f34d168f2c672cf224edae7))
* **web:** 博客瀑布翻页改 JS 分列避免整墙重排 ([f2a3e1f](https://github.com/VOD-Studio/violet/commit/f2a3e1f8ffade6478ff8b33216a79ce4b8718007))
* **web:** 博客瀑布翻页统一容器并堵住未滚动级联拉页 ([ec1d36f](https://github.com/VOD-Studio/violet/commit/ec1d36f1a15a29f4a525b1b9872ab46554605089))
* **web:** 博客瀑布触底翻页改每页普通查询恢复 SSR ([9378531](https://github.com/VOD-Studio/violet/commit/93785311c204e87b33516272d5c65385a04076aa))
* **web:** 友链空态收敛申请入口 ([96ebe28](https://github.com/VOD-Studio/violet/commit/96ebe28209369c3d6450f05773442bdc258e0a71))
* **web:** 消除列表 hydration 首帧的双请求 ([0d91fd2](https://github.com/VOD-Studio/violet/commit/0d91fd261408b98c62c2a58ea6d625ee1512843e))
* **web:** 织纹 Bento 移动端窄格适配 ([162c024](https://github.com/VOD-Studio/violet/commit/162c024d3b85826fb6ba3bfeb5356630cf50d509))
* **web:** 首页最新文章上限 6 篇 ([a9fb2e3](https://github.com/VOD-Studio/violet/commit/a9fb2e3f9382e8002614ecceebea6aaa3d145ef8))


### 性能优化

* **web:** 主题切换扩散动画对齐 yggdrasil 基准 ([db4e4a3](https://github.com/VOD-Studio/violet/commit/db4e4a3b74e34d9f5cc335682175b5d496e0f002))
* **web:** 首屏光斑渐变化修复刷新进入掉帧 ([db17490](https://github.com/VOD-Studio/violet/commit/db174906e34437ef81937fa72c3dea64e1222438))


### 重构

* **blog-lab:** 头版报纸报头与简讯版按报纸解剖学重排 ([7bb181e](https://github.com/VOD-Studio/violet/commit/7bb181e92dbca05c69f17e2667666f1fb4d934de))
* **blog-lab:** 头版报纸按报纸解剖学重做 ([ac239f0](https://github.com/VOD-Studio/violet/commit/ac239f0d20f94c1182e8c572f68d64198d7d7f7d))
* **blog-lab:** 报纸简讯按版块分组消除异质混排 ([b806e67](https://github.com/VOD-Studio/violet/commit/b806e67181cfbb356d7f9b7be728a90d128943b4))
* **blog-lab:** 报纸简讯版改为三栏要闻索引 ([3526bac](https://github.com/VOD-Studio/violet/commit/3526bace871589c1fb4c842bbc9f8345fb300983))
* **blog-lab:** 报纸简讯统一结构预算与底线对齐 ([b6be714](https://github.com/VOD-Studio/violet/commit/b6be714d63f567306f43d98394dd220d66a3d2bc))
* **blog-lab:** 报纸要闻索引改为分类短讯栏 ([95c2124](https://github.com/VOD-Studio/violet/commit/95c21248c1ec76dc20b8247013c8d15f0ff5a4f9))
* **blog-lab:** 杂志目录改栏目分区与特写列表区分 ([549b6c2](https://github.com/VOD-Studio/violet/commit/549b6c21f574b2496093c1ab68ded43e756c1d95))
* **blog-lab:** 杂志目录改真目录语法 ([14d728a](https://github.com/VOD-Studio/violet/commit/14d728a32ade428dd3ec13d0ffcf5f40639c65f5))
* **blog-lab:** 瀑布 hero 入场按动效原则重做 ([6ea6fd9](https://github.com/VOD-Studio/violet/commit/6ea6fd9c12cf3febab376f687ef8156aa08cc80d))
* **blog-lab:** 织纹无图格改排版织块 ([f861b34](https://github.com/VOD-Studio/violet/commit/f861b34159231556feef5b37be75d13755489f71))
* **blog-lab:** 胶片条重做为暗色胶卷带 ([5f3254d](https://github.com/VOD-Studio/violet/commit/5f3254d59df9cb2c9ba8e787e99d026d6800a5ef))
* **lab:** lab 模块目录收拢至 features/lab 下 ([f98cfce](https://github.com/VOD-Studio/violet/commit/f98cfce9928faa2c772020eda3645438d366dd03))
* **lab:** 主题切换器归入 lab 并统一方向切换结构 ([3a02af8](https://github.com/VOD-Studio/violet/commit/3a02af8b88cc36a871e246ca3237203921bfebe8))
* **lab:** 主题实验室砍三方向并改尺寸陈列 ([5fc0125](https://github.com/VOD-Studio/violet/commit/5fc01258eb0f53fd69be4b77fad1b942f91c4180))
* **lab:** 横幅候选按返修意见重做并扩至四方向 ([7194aa8](https://github.com/VOD-Studio/violet/commit/7194aa8a1d852cc48b0ccf743b3a8c9777da9275))
* **web:** 瀑布卡片拆独立组件文件 ([9702333](https://github.com/VOD-Studio/violet/commit/9702333e0f5fc9fbb4f70ac7bbb8bb878a188ffb))

## [2.8.7](https://github.com/VOD-Studio/violet/compare/v2.8.6...v2.8.7) (2026-08-14)


### 修复

* **admin/media:** 筛选栏移入 PageShell sticky 区域 ([8a32a06](https://github.com/VOD-Studio/violet/commit/8a32a066f6a0efb666c425b73eb350824b229f68))
* **admin/subscriptions:** 抓取按钮改为按行 loading 并保持反馈 ([f7caefb](https://github.com/VOD-Studio/violet/commit/f7caefba3e8efa7fa10ff342759ca88a662d35b1))
* **admin/subscriptions:** 抓取轮询改为订阅详情并修复 timer 管理 ([8c0902a](https://github.com/VOD-Studio/violet/commit/8c0902ae5257487121d7279421359f237b486ec1))
* **admin/subscriptions:** 轮询检测到完成后调用 clearFetching 清除 spin ([2193f62](https://github.com/VOD-Studio/violet/commit/2193f6238bc4c1d7b4d7db77896f829c2959b27b))
* **admin:** 全部表格页筛选栏移入 PageShell sticky ([64173ea](https://github.com/VOD-Studio/violet/commit/64173ea7e8025d7a7349e6618b660dcce0548a94))
* **subscription:** 抓取事件 title 回填修复与 FeedReport 补全 ([cb6d92f](https://github.com/VOD-Studio/violet/commit/cb6d92f5cca4e0408fb95dee1615012e67a97b66))
* 后台筛选栏固定与订阅抓取体验修复 ([#199](https://github.com/VOD-Studio/violet/issues/199)) ([6431ebe](https://github.com/VOD-Studio/violet/commit/6431ebe499b1ed8071fc2ecdc68b5fda63643740))

## [2.8.6](https://github.com/VOD-Studio/violet/compare/v2.8.5...v2.8.6) (2026-08-14)


### 新增

* **application:** 通知 EventBus subscriber 与查询 API ([cc472ff](https://github.com/VOD-Studio/violet/commit/cc472ff8514764896700fcf191b4e190bc457123))
* **application:** 通知 SSE 实时推送通道 ([b0f8fdd](https://github.com/VOD-Studio/violet/commit/b0f8fdde9e4fda5240aff9adad8c86064f463df0))
* **domain:** 通知领域模型与迁移与仓储装配 ([d9fd6f1](https://github.com/VOD-Studio/violet/commit/d9fd6f1f5f0d5288268b25b459313f4eb52f044d))
* **handler:** 订阅抓取异步化与完成通知 ([d90c67a](https://github.com/VOD-Studio/violet/commit/d90c67a0fccbd2d73cd0c36c44a8ae0ceaa434a9))
* **web:** 通知铃铛与 SSE 实时推送前端 ([1b8aab5](https://github.com/VOD-Studio/violet/commit/1b8aab5ea304416c31ab13fe9b3ac9252c76c05b))
* 全站通知系统 ([5a735a3](https://github.com/VOD-Studio/violet/commit/5a735a3d65f223b0d18a9922632ae676dd0ebba9))


### 修复

* **application/notification:** 写入失败降级不阻断并补全日志 ([8088a82](https://github.com/VOD-Studio/violet/commit/8088a828752b5232bece4392f81dc30eec6f726f))
* **domain:** 通知幂等键与订阅成功来源类型 ([e836113](https://github.com/VOD-Studio/violet/commit/e8361136ea7820ce1c1645462e14ceb569c117ff))
* **feed:** feed 抓取支持代理（自动检测 + config 保底） ([f2dae7d](https://github.com/VOD-Studio/violet/commit/f2dae7d63e5aed2efc964defb34ae52946c4f78c))
* **handler:** 通知列表改用 RespondPaged 统一信封格式 ([7090f33](https://github.com/VOD-Studio/violet/commit/7090f3362b8d55df74d57def52ea747cc04c2c9a))
* **notifier:** cleanup 闭包用 sync.Once 防重复 close panic ([3894ca0](https://github.com/VOD-Studio/violet/commit/3894ca0cb0b4b4f23c40770b223a4302c61ce637))
* **notifier:** SSE 推送持锁消除连接清理竞态 ([0dd9a76](https://github.com/VOD-Studio/violet/commit/0dd9a76556accb7b7843a68d156d7c03024c3461))
* **web:** 通知乐观更新用 setQueryData 泛型推导类型替代 unknown as ([1e709b9](https://github.com/VOD-Studio/violet/commit/1e709b950da6eec9ef5b661db4981e604b2ac4e1))
* **web:** 通知乐观更新用项目 PagedResponse 类型与 setQueriesData 模式 ([4a23c56](https://github.com/VOD-Studio/violet/commit/4a23c56d986a51604f9fe0a64a4a7e7678a93da5))
* 通知 ID 零值导致主键冲突与前端异步抓取 report 解析错误 ([e9f40ff](https://github.com/VOD-Studio/violet/commit/e9f40ffc26faaa7b6b4635c0c09769c5d6f09a37))


### 重构

* **domain:** 新增 IDFromUUID 消除 uuid-string-id 绕路 ([2099354](https://github.com/VOD-Studio/violet/commit/2099354aaccef6bf0dfad6d8fd791c34994600af))

## [2.8.5](https://github.com/VOD-Studio/violet/compare/v2.8.4...v2.8.5) (2026-08-13)


### 修复

* **shared-ui:** OverlayScroll 困住 z-index 到组件内 ([#182](https://github.com/VOD-Studio/violet/issues/182)) ([07075b2](https://github.com/VOD-Studio/violet/commit/07075b2ecd92d0f6f0d84e1284990fa0b071db54))

## [2.8.4](https://github.com/VOD-Studio/violet/compare/v2.8.3...v2.8.4) (2026-08-13)


### 新增

* **posts:** 文章管理批量操作搜索与标签筛选 ([cabb804](https://github.com/VOD-Studio/violet/commit/cabb80402a2f6d3504c2fc71e9fa13c50d1728a7))
* **post:** 文章批量操作接口与列表搜索 ([c44ca8d](https://github.com/VOD-Studio/violet/commit/c44ca8dd15eeeb7137ce9f660d3be5e6b614684a))


### 修复

* **admin-layout:** 恢复 DataTable 高度链修复表格内部滚动失效 ([663fd3b](https://github.com/VOD-Studio/violet/commit/663fd3bf446f2ee2660d7dca9c2d00ddcd581640))
* **admin:** 后台表格交互优化与文章管理增强 ([1f1b020](https://github.com/VOD-Studio/violet/commit/1f1b020a95060ead51aaf3d2ff3928067885a7c1))
* **data-table:** 移除工具栏重复的已选数量显示 ([75013ba](https://github.com/VOD-Studio/violet/commit/75013baeb5fe06042422f66b0f5751d173786cc3))

## [2.8.3](https://github.com/VOD-Studio/violet/compare/v2.8.2...v2.8.3) (2026-08-13)


### 新增

* **nav-menu:** 收起态分组图标支持飞出菜单并指示子路由激活 ([f8c47a7](https://github.com/VOD-Studio/violet/commit/f8c47a710cb324f768732eee4471e4d6271a845a))


### 修复

* **admin-layout:** FLIP 动画 finished promise 加 catch 防未处理拒绝 ([1614849](https://github.com/VOD-Studio/violet/commit/161484904e6387cdbd57460593f81f2087f98dfd))
* **admin-layout:** 非表格页内容溢出可滚动 ([e6af4e4](https://github.com/VOD-Studio/violet/commit/e6af4e4cafb613ecb494f8f97de4a3d5d6cfaa34))
* **admin:** 全部表格迁移到 pagination 属性 ([06eadcc](https://github.com/VOD-Studio/violet/commit/06eadcc155dc503633b29ac24750539db33381e6))
* **admin:** 恢复 subscriptions 与 users 每页条数选择器 ([4868ed5](https://github.com/VOD-Studio/violet/commit/4868ed5b3eb7a2fe3e60d66e97e5819d12b49bbe))
* **admin:** 权限分组默认折叠、侧边栏切换掉帧与分组导航交互 ([99bb67b](https://github.com/VOD-Studio/violet/commit/99bb67b30815e8ea782ea0818c7aa80a88cede31))
* **audit:** 订阅抓取摘要隐藏技术错误并兜底空标题 ([22c71a8](https://github.com/VOD-Studio/violet/commit/22c71a806b7a58e042ed6db3ad536fbe950e9944))
* **data-table:** 每页条数选择器默认显示并支持 opt-out ([df6019c](https://github.com/VOD-Studio/violet/commit/df6019cba9d77c22e8a6ed8361d162d1849b444a))
* **data-table:** 移除未实现的 stickyHeader prop ([96760f6](https://github.com/VOD-Studio/violet/commit/96760f6d1a70c9768783cc08be11f69d700c3668))
* **data-table:** 表格自适应剩余空间并内部滚动 ([4d1a6ec](https://github.com/VOD-Studio/violet/commit/4d1a6eceaa09c42a9298b60f09986c763312dd27))
* **nav-menu:** 父项默认折叠不再跟随路由自动展开 ([5b36fe8](https://github.com/VOD-Studio/violet/commit/5b36fe81d10ab8bbe50d9aa78a8ddaa2076bc0ee))
* **permissions:** 权限分组默认折叠 ([5cebd98](https://github.com/VOD-Studio/violet/commit/5cebd98c09c5da834e528f640997af44ec77dcf0))


### 性能优化

* **data-table:** 无展开行时容器 resize 不再触发表格重渲染 ([1febc31](https://github.com/VOD-Studio/violet/commit/1febc318c29b7ea7023ed1e4f1eafbae4d279ca0))
* **overlay-scroll:** 消除滚动时 React 重渲染 ([c39b597](https://github.com/VOD-Studio/violet/commit/c39b597ca384ab19ee2023684d2fe6e7d91fc144))
* **sidebar:** 侧边栏切换改 FLIP 滑动消除大表格页掉帧 ([ace2d51](https://github.com/VOD-Studio/violet/commit/ace2d51bd6fbbff40589a2f2370f96fdec2d92c2))


### 重构

* **subscription:** 提取 feed 错误分类字符串为 domain 常量 ([97c9033](https://github.com/VOD-Studio/violet/commit/97c90338e2bc8a1455b682652c8e5facd1fe073d))

## [2.8.2](https://github.com/VOD-Studio/violet/compare/v2.8.1...v2.8.2) (2026-08-12)


### 新增

* **admin:** 操作日志列表与详情页支持 summary 展现 ([2177cc5](https://github.com/VOD-Studio/violet/commit/2177cc561bf281964d01c556ac6226c9653b73d8)), closes [#175](https://github.com/VOD-Studio/violet/issues/175)
* **audit:** mapEvent 升级为业务 Action 与人话摘要 ([b2a847b](https://github.com/VOD-Studio/violet/commit/b2a847b837197dd8fd9b75da1810d3d05664a856)), closes [#174](https://github.com/VOD-Studio/violet/issues/174)
* **audit:** 操作日志 Action 业务化与人话摘要重构 ([048912e](https://github.com/VOD-Studio/violet/commit/048912e0595f35da9ce8d8993c2339288224054d))
* **domain:** audit 新增 summary 字段与业务 Action 枚举 ([5c2ac25](https://github.com/VOD-Studio/violet/commit/5c2ac25bc71bb3b92f1ebbc35e8f475e8cc71981)), closes [#173](https://github.com/VOD-Studio/violet/issues/173)


### 修复

* **audit:** Summary 边界文案修复 ([c361976](https://github.com/VOD-Studio/violet/commit/c361976efb89a186aa33aad025b796ac877f107f))
* **audit:** 修复评审两处边界问题 ([9c638e8](https://github.com/VOD-Studio/violet/commit/9c638e833ddb0447d045ee4e08c3c2c7fef92012))

## [2.8.1](https://github.com/VOD-Studio/violet/compare/v2.8.0...v2.8.1) (2026-08-12)


### 修复

* 消除前端 Biome 基线 lint 残留 ([#166](https://github.com/VOD-Studio/violet/issues/166)) ([c951377](https://github.com/VOD-Studio/violet/commit/c951377b0124be466308f1739e6088bd76dc213f))

## [2.8.0](https://github.com/VOD-Studio/violet/compare/v2.7.0...v2.8.0) (2026-08-12)


### 新增

* **admin-friend-links:** 友链后台审核管理页 ([d81308e](https://github.com/VOD-Studio/violet/commit/d81308e0c04a8019ccb3ffb9774c8e0371317fb8))
* **friend-links:** 前台友链页与申请弹窗 ([d56411b](https://github.com/VOD-Studio/violet/commit/d56411bc88c3662169e7723b6155148f145e884c))
* **friendlink:** 友链后端与审核流落地 ([10a695b](https://github.com/VOD-Studio/violet/commit/10a695b38a680d0934b36749c75dd3219e00183e))
* **friendlink:** 友链模块（申请制全栈） ([7c1a2e5](https://github.com/VOD-Studio/violet/commit/7c1a2e5edf3c0b7e45b536b7b435048b56117fd7))
* **friends-lab:** 友链页视觉原型实验室 ([3df6a6d](https://github.com/VOD-Studio/violet/commit/3df6a6df1815b11444c0b183b6c934c2dedac20e))


### 修复

* **friend-links:** 修正 ApplyDialog 行首多余空格 ([a9928b9](https://github.com/VOD-Studio/violet/commit/a9928b9a46fddc99198866e1f1303aef5ee64d3a))
* **middleware:** GetClientIP 返回剥离端口的纯 IP ([7778082](https://github.com/VOD-Studio/violet/commit/777808262e283976d6afe59e1f1f5d68a8487496))

## [2.7.0](https://github.com/VOD-Studio/violet/compare/v2.6.1...v2.7.0) (2026-08-11)


### 新增

* **tweets:** 推文功能完整实现 ([1dcfc1b](https://github.com/VOD-Studio/violet/commit/1dcfc1b56faa43a39472c1fce259bb4e745db914))
* **tweets:** 推文评论输入与展示接入表情图片 ([b8ccb40](https://github.com/VOD-Studio/violet/commit/b8ccb40eea298dd489182a95fb89fa7b53ce1e0a))
* **tweets:** 评论展示接入 replies_count 驱动回复区显隐 ([688bd34](https://github.com/VOD-Studio/violet/commit/688bd3417b06b7285aec426c10eaaaef9b0dc4ea))
* **tweet:** 推文评论支持表情与图片 ([9b98b47](https://github.com/VOD-Studio/violet/commit/9b98b47ea2bad6a97dfd9d29982a6f7c018fbffe))
* **tweet:** 评论列表返回回复数 replies_count ([336bea1](https://github.com/VOD-Studio/violet/commit/336bea170d620cba8f7b207d7dc98b4558044d44))
* **tweet:** 评论支持纯图片发布 ([f258766](https://github.com/VOD-Studio/violet/commit/f258766f5abb105b196f9e9bfe545c0e9b514c2b))


### 修复

* **migrations:** 推文迁移重编号为 070-074 解决合并版本冲突 ([3a4bde7](https://github.com/VOD-Studio/violet/commit/3a4bde7f185af187dfaf56a73980b78006c43139))
* **shared-ui:** 无回复的评论不显示「查看回复」toggle ([533c979](https://github.com/VOD-Studio/violet/commit/533c979946f37a14474fc6b88aac33e3a4f78b63))


### 重构

* **shared-ui:** 评论区展示层抽离为公共组件供文章与推文复用 ([1c3b769](https://github.com/VOD-Studio/violet/commit/1c3b769f0f8fc441dd448e98484872a565780bf2))

## [2.6.1](https://github.com/VOD-Studio/violet/compare/v2.6.0...v2.6.1) (2026-08-10)


### 新增

* **command-palette:** 搜索结果增加加载骨架与空状态 ([cc15980](https://github.com/VOD-Studio/violet/commit/cc15980c51e1892f9cdfd3c95f43a77bb2fb8376))
* **domain:** 拆分用户名与显示名并收紧 username 规则 ([96e4efa](https://github.com/VOD-Studio/violet/commit/96e4efa9b65f862f823d711e35ab524ed48d56a9))
* **web:** 前端适配 display_name 拆分与 username 规则收紧 ([7108843](https://github.com/VOD-Studio/violet/commit/7108843eeeda6dd77a4e6003ad0a413b1be4ecd7))


### 修复

* **auth:** beforeLoad 不再基于 getAuthSession 清缓存 ([872061f](https://github.com/VOD-Studio/violet/commit/872061fdde6151c89b108032d8dce1a4fb541e26))
* **auth:** cookie 兜底改用 violet_csrf 并清除 debug 日志 ([8957cef](https://github.com/VOD-Studio/violet/commit/8957cefe6240fd7dbf21017df1fe621604bfcafa))
* **auth:** me 接口补全用户 ID 返回 ([5434a9d](https://github.com/VOD-Studio/violet/commit/5434a9d68c69cc95a3348f4fe0173e8e2539022d))
* **auth:** session 过期时同步清 useMe 缓存消除 Header 假登录 ([90d1701](https://github.com/VOD-Studio/violet/commit/90d17017a7d942e2dcf4f226e135efd58f73d955))
* **auth:** 守卫加 violet_csrf cookie 判定页面刷新后登录态 ([324e626](https://github.com/VOD-Studio/violet/commit/324e6269a404e7352f48bba326912e151b625f97))
* **auth:** 守卫追加 me 缓存兜底防止刷新误踢已登录用户 ([aaff231](https://github.com/VOD-Studio/violet/commit/aaff231a450b68676ed1f52b492d8745e9abc5a6))
* **auth:** 客户端 hydrate 用 cookie 兜底 RPC 探活假阴性 ([1898037](https://github.com/VOD-Studio/violet/commit/1898037c87eaf90d18efc2f18316da636738fda9))
* **command-palette:** 关闭面板时重置输入查询 ([b370a68](https://github.com/VOD-Studio/violet/commit/b370a68986972554693524d5fd8b704125e416cd))
* **dev:** dev-mixed 加 --build 确保新代码进入容器 ([12b9c0b](https://github.com/VOD-Studio/violet/commit/12b9c0b59d98e0c79d6cee66c03bd86d3dd53fbf))
* **domain:** username 测试用例对齐 ASCII-only 规则 ([860a8a0](https://github.com/VOD-Studio/violet/commit/860a8a0f4ce7a64c465440f62b15abbef4ade432))
* **header:** 用户菜单触发器去掉用户名并统一为圆形头像槽位 ([2bb4196](https://github.com/VOD-Studio/violet/commit/2bb4196f7f008959d550bb18bf46efc79b3690b8))
* **profile:** 个人中心 root 角色统一显示为 root ([877e483](https://github.com/VOD-Studio/violet/commit/877e48336d616e379092b342191e51288e0fc269))
* 认证守卫加固与 release/2.0 多项改进整合 ([#128](https://github.com/VOD-Studio/violet/issues/128)) ([c3fa938](https://github.com/VOD-Studio/violet/commit/c3fa93887def241002c0acf3dec82daec6d2c2a7))


### 重构

* **admin-users:** 请求类型收敛到 model 层 ([7b6ba98](https://github.com/VOD-Studio/violet/commit/7b6ba98694a22a141e4003406ae3943a0207f9fe))
* **settings:** 前端同步去除重复字段与 footer_text 归组 ([5e0c9d7](https://github.com/VOD-Studio/violet/commit/5e0c9d7d1b1bb9a0fd0ebc2e68e441dd07ab8012))
* **settings:** 去除基础信息与关于博主的重复字段 ([3a98225](https://github.com/VOD-Studio/violet/commit/3a98225980f51790226261383c696a3d18dac1a5))

## [2.6.0](https://github.com/VOD-Studio/violet/compare/v2.5.3...v2.6.0) (2026-08-10)


### 新增

* **auth:** 登录支持用户名或邮箱 ([7c293d8](https://github.com/VOD-Studio/violet/commit/7c293d8c5b0d10d85aea3efa82d285784229326d))
* **auth:** 登录表单改为账号输入 ([ef68428](https://github.com/VOD-Studio/violet/commit/ef68428d7144e6e3742a8d53a124f3a16c8ed489))
* **command-palette:** 命令面板整合文章搜索并去重触发入口 ([c7d3097](https://github.com/VOD-Studio/violet/commit/c7d3097d4f021cceca3c92b5e658ccedbe8d40b2))
* **post:** 新增前台公开搜索接口 ([3adb781](https://github.com/VOD-Studio/violet/commit/3adb7814066702fe20f1d019a9219b552e8607a6))
* 前台文章搜索与登录账号输入优化 ([de13f25](https://github.com/VOD-Studio/violet/commit/de13f2571a40c7b2d170a9380275eefa0affbf18))

## [2.5.3](https://github.com/VOD-Studio/violet/compare/v2.5.2...v2.5.3) (2026-08-09)


### 修复

* **header:** 优化下拉菜单视觉与 root 用户冗余信息 ([33f181b](https://github.com/VOD-Studio/violet/commit/33f181bbe6a1f798db08b3cb3ce4425759fdf216))
* **header:** 登出按钮去掉 destructive variant 视觉提示 ([eac07fb](https://github.com/VOD-Studio/violet/commit/eac07fba7be383c26fba1c28be54d2584954a210))
* **header:** 锁定用户菜单 trigger 宽度避免登录跳动 ([09c697a](https://github.com/VOD-Studio/violet/commit/09c697a3e12bf993042291fe03efb4f89ba31bba))
* **profile:** 账户信息 Tab 补回图标 ([307a3ae](https://github.com/VOD-Studio/violet/commit/307a3aeb48cf756a787f7778382781d97e59e082))
* **profile:** 账户信息补回行首图标 ([7d523b6](https://github.com/VOD-Studio/violet/commit/7d523b6dd978586e246636fae2292f7524b8a466))


### 重构

* **header:** 重设计用户菜单 Dropdown ([e3ffb11](https://github.com/VOD-Studio/violet/commit/e3ffb114cc5dc5f029dbdda6966de9590063008d))
* **profile:** 统一个人中心卡片样式与字号 ([51df7f7](https://github.com/VOD-Studio/violet/commit/51df7f7ddcd871a5e2f828fb2d381fdadd78fcce))
* **profile:** 重设计个人中心页 ([7106788](https://github.com/VOD-Studio/violet/commit/7106788d05e514411a66f5b3eb62a47c3cbde346))
* 重设计 Header 用户菜单与个人中心页 ([#124](https://github.com/VOD-Studio/violet/issues/124)) ([7b014da](https://github.com/VOD-Studio/violet/commit/7b014da5abc32ea18ce90c06cb9dc711735fbc84))

## [2.5.2](https://github.com/VOD-Studio/violet/compare/v2.5.1...v2.5.2) (2026-08-08)


### 修复

* **command:** 亮色模式命令面板发灰 ([e088c37](https://github.com/VOD-Studio/violet/commit/e088c372ae5ddaea21b6c7eb14b7747da4e6c8b8))
* **header:** 修复刷新瞬间 nav 全部高亮 ([586ac68](https://github.com/VOD-Studio/violet/commit/586ac682aaa6912c1c29ed3103cefd8187f0d2ab))
* **header:** 刷新时不闪过登录按钮再切换登录态 ([44a4078](https://github.com/VOD-Studio/violet/commit/44a40789ea6e7645837eb4d591c4976a16a639f7))
* **web:** LandingHero 按钮 transition 防暗黑刷新闪烁 ([9b9a323](https://github.com/VOD-Studio/violet/commit/9b9a323f0938e9c063b7c1c98d4cf5c5aadbd44d))
* **web:** SSR cookie 读取主题根治暗黑刷新闪烁 ([32f67a9](https://github.com/VOD-Studio/violet/commit/32f67a9b6db6265d51987fc3fc0b2d69fed4c9ee))
* **web:** 主题切换器补全跟随系统模式 ([816126e](https://github.com/VOD-Studio/violet/commit/816126eda506fae1990bc10501a106fad451985b))
* **web:** 缩短主题切换 VT 对页面加载的阻塞 ([2959c42](https://github.com/VOD-Studio/violet/commit/2959c423acbfa913fab17b38feb25ee7bdb5ea66))


### 重构

* **auth:** 登录内联品牌图标替换为共享图标组件 ([269c3f0](https://github.com/VOD-Studio/violet/commit/269c3f0f4d5dc6647d9d5fff170d00d3dffb61aa))
* **shared-ui:** 新增 GitHub 与 Google 图标组件 ([5d15b67](https://github.com/VOD-Studio/violet/commit/5d15b67bd73145438d420a156ffe96d97baca77f))
* **theme-toggle:** 默认变体改为 segmented ([655819f](https://github.com/VOD-Studio/violet/commit/655819fc651ec3aed8a9bbe15d976ba1fc7d5011))
* **web:** 移除 #/* 路径别名统一用 FSD 别名 ([84c60af](https://github.com/VOD-Studio/violet/commit/84c60afeb2d769b4ab6f99e6b064d6a21ad092be))

## [2.5.1](https://github.com/VOD-Studio/violet/compare/v2.5.0...v2.5.1) (2026-08-07)


### 修复

* **admin-subscriptions:** 操作列加宽恢复按钮组 padding ([35d3063](https://github.com/VOD-Studio/violet/commit/35d3063529b10c65c7aea030d2bd7a7abb3b28a1))
* **admin:** 标题行 min-h-9 统一有无 action 页面高度 ([5565fee](https://github.com/VOD-Studio/violet/commit/5565fee3d3b6cb8c935cb58d18bff53cb07ba568))
* **admin:** 筛选栏 Segmented 统一 h-9 高度消除切换抖动 ([ec7a221](https://github.com/VOD-Studio/violet/commit/ec7a2215e8e2936ba2fd051800fed58bdad5a121))
* **admin:** 统一各页面筛选项位置到表格工具栏 ([6bc6eba](https://github.com/VOD-Studio/violet/commit/6bc6eba495dc876954117c31d730d0f384d99641))
* **auth:** 已登录用户访问 /login 自动重定向 ([1f5c882](https://github.com/VOD-Studio/violet/commit/1f5c882c35c1782527c6bda2c34e663757e39e60))
* **feed:** 抓取超时从 15s 调大到 30s ([a41063b](https://github.com/VOD-Studio/violet/commit/a41063b395eb6f35f557f43d2587f63d8f8d81a4))
* **header:** nav 激活态改用显式 pathname 判定 ([dc76adf](https://github.com/VOD-Studio/violet/commit/dc76adf7305b2dba0d9d426040724951e443e1c1))
* **post:** 空 slug 自动按标题生成 ([8955dc3](https://github.com/VOD-Studio/violet/commit/8955dc3f5a50f09cd8c262021bcd3c287ff45c00))
* **subscription:** 抓取事件 success 语义改为整轮无失败 ([1f968e9](https://github.com/VOD-Studio/violet/commit/1f968e9e1627ea432b5eec0467baebac4c74cc35))

## [2.5.0](https://github.com/VOD-Studio/violet/compare/v2.4.8...v2.5.0) (2026-08-07)


### 新增

* **audit:** Actor 增加 actor_type 区分真人与系统操作 ([5da1379](https://github.com/VOD-Studio/violet/commit/5da1379e50b1b333dbe0e07572f7acaff116c218))
* **audit:** 订阅域全部操作补入操作日志 ([af4420f](https://github.com/VOD-Studio/violet/commit/af4420f1ba85e63f43e44c82f6b06e4612b608cb))
* MCP 标签工具与订阅立即拉取及操作日志 ([6929b3a](https://github.com/VOD-Studio/violet/commit/6929b3a86c914a6bfbc50bdfd50abbbc159a704e))
* **mcp:** 新增 create_tag 与 list_tags tool ([8f5307c](https://github.com/VOD-Studio/violet/commit/8f5307c1f42f05b9724e860bccceb11171d78f66))
* **subscription:** 新增立即拉取端点 ([be6dcd1](https://github.com/VOD-Studio/violet/commit/be6dcd1396c272c8b020f7bb0d87075490bfdf74))
* **web:** 操作日志展示系统操作标记 ([2cb779e](https://github.com/VOD-Studio/violet/commit/2cb779e369397cc71635084f09f526ad18637fc4))
* **web:** 订阅管理页新增立即抓取按钮 ([6c1004a](https://github.com/VOD-Studio/violet/commit/6c1004a16b649118671e88731e48429c6bb3ffa9))


### 修复

* **audit:** buildPO 补全 IPAddress 与 UserAgent 赋值 ([#100](https://github.com/VOD-Studio/violet/issues/100)) ([720cbab](https://github.com/VOD-Studio/violet/commit/720cbabf098d75a7fb3b0224b9e7ddcaf80ee28d))
* **web:** 长耗时请求单独加 5 分钟超时 ([db6d385](https://github.com/VOD-Studio/violet/commit/db6d3852fcf4125963d32ddab348a08e48c233a8))


### 重构

* **subscription:** 抓取状态机从 job 提到 service.FetchNow ([1dc7a9c](https://github.com/VOD-Studio/violet/commit/1dc7a9cce6b4671a84d571f7ba7a37582749acc8))

## [2.4.8](https://github.com/VOD-Studio/violet/compare/v2.4.7...v2.4.8) (2026-08-06)


### 修复

* **deploy:** deploy-web always() 与 release 锚点前置 ([#94](https://github.com/VOD-Studio/violet/issues/94)) ([e77c98b](https://github.com/VOD-Studio/violet/commit/e77c98ba457b3687693a9cd04dcec8c67e27741e))

## [2.4.7](https://github.com/VOD-Studio/violet/compare/v2.4.6...v2.4.7) (2026-08-06)


### 修复

* **deploy:** detect 恢复全量拉取修复锚点 tag 解析 ([#91](https://github.com/VOD-Studio/violet/issues/91)) ([8fb8b06](https://github.com/VOD-Studio/violet/commit/8fb8b06c398fab8f7cf64a33a4df56f5a842629b))

## [2.4.6](https://github.com/VOD-Studio/violet/compare/v2.4.5...v2.4.6) (2026-08-06)


### 修复

* **deploy:** npm registry 换国内镜像源 ([#89](https://github.com/VOD-Studio/violet/issues/89)) ([fa44bd3](https://github.com/VOD-Studio/violet/commit/fa44bd312db93495ba6ffc7e218f200b9f1b7624))

## [2.4.5](https://github.com/VOD-Studio/violet/compare/v2.4.4...v2.4.5) (2026-08-06)


### 修复

* **deploy:** 调大 pnpm 下载超时容忍慢链路 ([#87](https://github.com/VOD-Studio/violet/issues/87)) ([6fa555b](https://github.com/VOD-Studio/violet/commit/6fa555b8647d1ef924b55f1cfcaad96ec3246af3))

## [2.4.4](https://github.com/VOD-Studio/violet/compare/v2.4.3...v2.4.4) (2026-08-06)


### 新增

* **editor:** 源码模式改用 CodeMirror 6 替换滚动镜像 ([309e901](https://github.com/VOD-Studio/violet/commit/309e90111d65d72a8f9cd3c4b991c6bd93cf10fb))


### 修复

* **admin:** 文章编辑器移动端布局适配 ([9ccb88f](https://github.com/VOD-Studio/violet/commit/9ccb88fab3be5d0a7b2a2d99e9c4ade010cbcb61))
* **admin:** 文章设置移动端改侧滑抽屉与工具栏排版 ([cc7ec1f](https://github.com/VOD-Studio/violet/commit/cc7ec1f50d732f696029f8dd2fa78fdbf561acd4))
* **admin:** 移除桌面端冗余的文章设置按钮 ([7f14136](https://github.com/VOD-Studio/violet/commit/7f14136f9deaffa1174a5b20207db8593ccf007f))
* **diagram:** mermaid 渲染临时容器改为离屏挂载 ([ff13782](https://github.com/VOD-Studio/violet/commit/ff13782861beeae571158f29124616cc7c63d389))
* **editor:** 源码模式滚动镜像撑开页面产生滚动条 ([6dcb797](https://github.com/VOD-Studio/violet/commit/6dcb7977fdb707c60b70a24d53b631a6a647989f))
* **editor:** 源码模式移动端滚动定位修正 ([86e68a3](https://github.com/VOD-Studio/violet/commit/86e68a30f7cb28dc91befddcb2ae4cdbcb6e40eb))
* **editor:** 编辑器源码模式滚动与移动端布局修复 ([a050496](https://github.com/VOD-Studio/violet/commit/a0504961fb78aef6315aca47fcfaac87c2b1b899))


### 内部维护

* **release:** 强制本次发版为补丁版本 2.4.4 ([4e568a0](https://github.com/VOD-Studio/violet/commit/4e568a0eb59b36300879977c93541a676b0105d7))

## [2.4.3](https://github.com/VOD-Studio/violet/compare/v2.4.2...v2.4.3) (2026-08-06)


### 修复

* **admin:** 后台权限管理修复与 superadmin 语义化重构 ([#81](https://github.com/VOD-Studio/violet/issues/81)) ([591b079](https://github.com/VOD-Studio/violet/commit/591b0794b304316f0fcbedef4e32a0a9f0623665))

## [2.4.2](https://github.com/VOD-Studio/violet/compare/v2.4.1...v2.4.2) (2026-08-05)


### 修复

* **更新日志:** 页面重设计：版本目录导航与阅读位置高亮，移动端横向版本条 ([#77](https://github.com/VOD-Studio/violet/pull/77))
* **更新日志:** 条目清洗与按模块分组——裸链接、任务号不再显示，同模块变更聚合展示
* **更新日志:** 移动端时间线对齐与徽章样式统一

## [2.4.1](https://github.com/VOD-Studio/violet/compare/v2.4.0...v2.4.1) (2026-08-05)


### 修复

* **部署:** 删除 web Dockerfile 对已移除 .npmrc 的 COPY 引用 ([#74](https://github.com/VOD-Studio/violet/issues/74)) ([1022a44](https://github.com/VOD-Studio/violet/commit/1022a448df41aebb488f6dc72eabe17ba8879bba))

## [2.4.0](https://github.com/VOD-Studio/violet/compare/v2.3.0...v2.4.0) (2026-08-05)


### 新增

* **图块:** 全屏模态查看 ([#69](https://github.com/VOD-Studio/violet/issues/69))
* **图块:** 移动端双指捏合缩放 ([#68](https://github.com/VOD-Studio/violet/issues/68))
* **图块:** 阅读端导出 SVG / PNG ([#67](https://github.com/VOD-Studio/violet/issues/67))
* **图块:** 缩放平移与交互开关
* **图块:** 加载占位与失败降级重设计
* **图块:** 键盘可访问性与 aria-label 语义化 ([#71](https://github.com/VOD-Studio/violet/issues/71))


### 修复

* **页头:** 导航绝对定位消除左右抖动
* **页头:** 背景常驻修复刷新后非顶部位置背景丢失
* **主题:** 多图块页面切换主题时卡死
* **目录:** 异步内容撑开后重算激活标题
* **目录:** "Contents" 汉化为"目录"

## [2.3.0](https://github.com/VOD-Studio/violet/compare/v2.2.1...v2.3.0) (2026-08-03)


### 新增

* **网站:** 更新日志页 /changelog 与 about 页入口卡片（含骨架屏与错误重试）


### 修复

* **发版:** 更新日志条目去重，去掉 commit hash 引用

## [2.2.1](https://github.com/VOD-Studio/violet/compare/v2.2.0...v2.2.1) (2026-08-02)


### 修复

* **订阅:** 抓取时回填订阅源标题 ([704a52a](https://github.com/VOD-Studio/violet/commit/704a52abbe6b5c26aea032b8ae633593b738b44f))

## [2.2.0](https://github.com/VOD-Studio/violet/compare/v2.1.3...v2.2.0) (2026-08-02)


### 新增

* **announcement:** 公告创建/更新/删除事件（含 ID 回填） ([1f641dd](https://github.com/VOD-Studio/violet/commit/1f641dd307ac3b9b05ea01854bda6a3ba51d13b7))
* **api-token:** PAT 签发/吊销审计（凭据生命周期） ([378c437](https://github.com/VOD-Studio/violet/commit/378c437b044b41b9c7d8248b778807f2e848d4e7))
* **audit:** append-only AuditEventPO + EventStore GORM 实现 ([b623e6f](https://github.com/VOD-Studio/violet/commit/b623e6f27d4da20cf4d18d5e23272856a8803226))
* **audit:** AuditEvent JSON 序列化 + 查询筛选（ListFiltered + Query 用例） ([e707bd3](https://github.com/VOD-Studio/violet/commit/e707bd340ba4ffbb506356d901b2e1b572fba929))
* **audit:** HTTP handler + /admin/logs 路由 + OpenAPI 重建 ([e7310e4](https://github.com/VOD-Studio/violet/commit/e7310e4d9db71e5ecbecd08d4edaa4a07440fa44))
* **audit:** useradmin 操作发布领域事件（特权操作审计闭环） ([6bc1155](https://github.com/VOD-Studio/violet/commit/6bc1155ad59f4195c1eacc510711d9a349b4087e))
* **audit:** 审计订阅者消费领域事件写入 audit_events ([0887583](https://github.com/VOD-Studio/violet/commit/088758341ae0d032e6c5fb5414e2407fd7aea774))
* **audit:** 操作日志模块推倒重做——事件驱动审计基础设施 ([4e354c2](https://github.com/VOD-Studio/violet/commit/4e354c2c3a2a23b5469144b0727e008d98c75ffc))
* **audit:** 数据库迁移 064 drop audit_logs + 065 create audit_events ([240bc63](https://github.com/VOD-Studio/violet/commit/240bc63fb94cc2023865c5747fa276f59fc0afb6))
* **audit:** 结构化 AuditEvent + 受控 Action 枚举 ([5df5007](https://github.com/VOD-Studio/violet/commit/5df5007c2533781143976e0d4ed5cd67755f9aff))
* **audit:** 订阅者映射 auth 登录/登出/失败事件 ([53795f4](https://github.com/VOD-Studio/violet/commit/53795f48a060e19131476610d35c6fa23c97e88d))
* **audit:** 订阅者映射 comment/PAT/settings 事件 ([aade746](https://github.com/VOD-Studio/violet/commit/aade746848e5a6684d686c79b7f4d2248af15245))
* **audit:** 订阅者映射 post/role/announcement 事件 ([7ec661a](https://github.com/VOD-Studio/violet/commit/7ec661aafe6e90c1a6453780e0ae963858810df5))
* **audit:** 领域事件补全资源快照与 before/after（review [#58](https://github.com/VOD-Studio/violet/issues/58) 修复） ([4d60e4f](https://github.com/VOD-Studio/violet/commit/4d60e4f7c0f75bae5e03a1e0ce45dd4385419adc))
* **auth:** login/logout/verify 发布领域事件（审计接入） ([98298e7](https://github.com/VOD-Studio/violet/commit/98298e78109e9fb641b090646bae1ae915e92b08))
* **comment:** 评论审核审计（Approve/Spam/Delete + 批量） ([9c4579d](https://github.com/VOD-Studio/violet/commit/9c4579d196b203acd7b492ae574fea87708b5eed))
* **eventbus:** EventBus 加 Subscribe 机制，激活领域事件分发 ([268977f](https://github.com/VOD-Studio/violet/commit/268977ff39ab7ab8ee3d6d8a8fae178471e207cb))
* **post:** 文章状态变更事件（发布/归档/回退草稿） ([bfc1d2d](https://github.com/VOD-Studio/violet/commit/bfc1d2d39283251469c07eaf5db36246f9138393))
* **role:** 角色更新/删除事件（含创建事件 ID 修复） ([1968f0e](https://github.com/VOD-Studio/violet/commit/1968f0e653012b3c132c42e73ec99f479a9ea35a))
* **settings:** 站点配置变更审计（SettingsUpdated 事件） ([b002297](https://github.com/VOD-Studio/violet/commit/b0022970b1fd533942d0425d9a44cbac1c5a4815))
* **user:** 用户聚合根状态变更事件（角色/状态/用户名/删除/批量） ([8edfdc7](https://github.com/VOD-Studio/violet/commit/8edfdc775afc42227caf570a1ca8498980f2fe63))
* **web:** 操作日志页适配新 AuditEvent 读模型 ([467b28c](https://github.com/VOD-Studio/violet/commit/467b28c5892848aae55756d32ea8da2c0c5915ae))


### 修复

* **audit:** 空值写入 uuid/jsonb 列失败修复（e2e 发现） ([810d629](https://github.com/VOD-Studio/violet/commit/810d6292b5b3a3d2469133399c706703b9455e23))
* **audit:** 订阅者映射快照字段 + 登录/注册审计修复（review [#58](https://github.com/VOD-Studio/violet/issues/58)） ([e807700](https://github.com/VOD-Studio/violet/commit/e807700357c18221acac3a50d93364672e4d4234))
* **eventbus:** 合并双 bus 实例 + Publish 死锁修复 ([f5704a0](https://github.com/VOD-Studio/violet/commit/f5704a0ac336370eec1cf20a0c7007dc47202d60))
* **role:** 修复权限断言顺序依赖（flaky 测试，CI 撞出） ([d4600f7](https://github.com/VOD-Studio/violet/commit/d4600f73ff5a2df50123e6075743a22b8a6fbcb7))


### 重构

* **audit:** 删除旧 audit 服务/存储/handler 装配（前置 [#49](https://github.com/VOD-Studio/violet/issues/49)/[#11](https://github.com/VOD-Studio/violet/issues/11)） ([c365b68](https://github.com/VOD-Studio/violet/commit/c365b68f9127d76b934df1394b6d08de064aa5e1))
* **audit:** 清理 review 发现的注释违规与读路径 panic ([6a81488](https://github.com/VOD-Studio/violet/commit/6a81488e52af084e0f63a80a862826dd2f1aa960))


### 文档

* **prd:** 沉淀操作日志重构 PRD-0010 ([c0e4a7c](https://github.com/VOD-Studio/violet/commit/c0e4a7c2690b09bf08426a36986f35afa6cd277b))
* **prd:** 重写 PRD-0010 为事件驱动 audit 推倒重做方案 ([aaa1402](https://github.com/VOD-Studio/violet/commit/aaa1402266709d62bc6abbecab344441d9cf9a6c))

## [2.1.3](https://github.com/VOD-Studio/violet/compare/v2.1.2...v2.1.3) (2026-08-02)


### 文档

* **changelog:** 更新描述,移除已删除的 generate-release-notes 引用 ([#36](https://github.com/VOD-Studio/violet/issues/36)) ([215569c](https://github.com/VOD-Studio/violet/commit/215569c2dbd36d34f85b69ce370a382e5a7ee02f))

## [2.1.2](https://github.com/VOD-Studio/violet/compare/v2.1.1...v2.1.2) (2026-08-02)


### 修复

* **ci:** release-please changelog 从 github 原生改为 release-please 原生 ([#34](https://github.com/VOD-Studio/violet/issues/34)) ([e8ad47c](https://github.com/VOD-Studio/violet/commit/e8ad47ca9f49832d8a6b12af14f5d93561f412c1))

## 2.1.1 (2026-08-02)

<!-- Release notes generated using configuration in .github/release.yml at release/2.0 -->

## What's Changed
### 重构
* refactor(domain): TagRepository 接口从 entity.go 拆到 repository.go by @xunrua in https://github.com/VOD-Studio/violet/pull/32
### 其他
* [release] Release notes 切换为 GitHub 原生生成器 by @xunrua in https://github.com/VOD-Studio/violet/pull/24
* [app] main.go 装配层与路由架构治理 by @xunrua in https://github.com/VOD-Studio/violet/pull/23


**Full Changelog**: https://github.com/VOD-Studio/violet/compare/v2.1.0...v2.1.1

## [2.1.0](https://github.com/VOD-Studio/violet/compare/v2.0.4...v2.1.0) (2026-08-01)


### ✨ 新增

* **about:** About 页重设计 + 更新日志（PRD-0009） ([#7](https://github.com/VOD-Studio/violet/issues/7)) ([b718fbe](https://github.com/VOD-Studio/violet/commit/b718fbec809103cec0564a4f06307d9f176a73c6))


### 👷 CI

* **release-please:** 升级 action v4→v5(Node 24 运行时) ([#5](https://github.com/VOD-Studio/violet/issues/5)) ([fa5a5c6](https://github.com/VOD-Studio/violet/commit/fa5a5c6c53482421fa1a64f4144f28bd3b50607b))

## [2.0.4](https://github.com/VOD-Studio/violet/compare/v2.0.3...v2.0.4) (2026-07-30)


### 🐛 修复

* **media:** 补注册 admin 组批量删除路由修复 405 ([#3](https://github.com/VOD-Studio/violet/issues/3)) ([f5eff6f](https://github.com/VOD-Studio/violet/commit/f5eff6fa2413c87c8f8c67fd8a57f24e972e6ad1))

## [2.0.3](https://github.com/VOD-Studio/violet/compare/v2.0.2...v2.0.3) (2026-07-30)


### 📝 文档

* **changelog:** 重写 v2.0.0 段落 ([f378a4d](https://github.com/VOD-Studio/violet/commit/f378a4dfaeff0ea3ab8dec72decee2a204dac8b6))


### 👷 CI

* 升级 setup-node v4→v7 与 pnpm/action-setup v4→v6 消除 Node 20 警告 ([54540df](https://github.com/VOD-Studio/violet/commit/54540dfbafe9c9d025fffa45d10b31222cdf5559))
* 清理旧发版系统残留 + 修复 CHANGELOG 配置 + nginx reload ([96e0099](https://github.com/VOD-Studio/violet/commit/96e00991fd8f984ed90b34f31629074185629568))

## [Unreleased]

> 未发版的改动。push 发版型 commit（feat/fix 等）到 `release/2.0` 后，release-please 自动开 release PR，合并即发版。

## [2.0.2](https://github.com/VOD-Studio/violet/compare/v2.0.1...v2.0.2) - 2026-07-30

### 🐛 修复

- **ci:** release-please 改用 manifest 配置文件(v4 不再支持内联参数) ([e8218cf](https://github.com/VOD-Studio/violet/commit/e8218cf6075d557f870219850f4d0ea41a75b69a))
- **ci:** release-please 用 PAT 绕过组织 GITHUB_TOKEN 创建 PR 限制 ([2ce1386](https://github.com/VOD-Studio/violet/commit/2ce1386843c7122320651562226c43116837f6f4))

## [2.0.1] - 2026-07-30

CI/CD 基础设施修复版本。rebrand（mimo-blog → violet）后遗留的部署链路不一致问题集中修复，并正式接入 release-please 自动发版与 self-hosted runner 自动部署。

### 🐛 修复

- **CI 镜像名统一**：deploy.yml 与 docker-compose.ci.yml 的镜像名从 `blog-api` 统一为 `violet-api`，与 docker-compose.prod.yml 对齐（rebrand 时漏改 CI 路径导致手动/CI 部署镜像名不一致）
- **网络名规范化**：`blog_network` → `violet_network`（mimo-blog 迁移残留），同步 patch-nginx-api.sh 与部署文档
- **CORS 启动门禁**：docker-compose.prod.yml 新增 `CORS_ALLOWED_ORIGINS` 强制检查（compose `:?` 语法）与 `COOKIE_SECURE=true` 生产安全基线

### ♻️ 重构

- **配置架构收敛**：配置链收敛为 `env > .env > config.yaml > 默认值` 单链，部署目录收敛到根 `.env` 单一来源（api/.env 废弃），config.yaml 入库随镜像分发
- **环境变量架构**：根 `.env.example` 成为唯一模板，启动时 tabwriter 对齐打印 50 项配置来源

### 👷 CI

- **release-please 自动发版**：push release/2.0 自动开 release PR（含 CHANGELOG 段落），合并即打 tag 触发部署；PAT 绕过组织 GITHUB_TOKEN 创建 PR 限制
- **deploy.yml 扩展**：支持 api+web 原子部署，新增 web 镜像构建 + sync-client 静态资源同步 + web 健康检查；`component` 输入支持单组件回滚（api/web/both）
- **self-hosted runner**：接入 GitHub Actions self-hosted runner（标签 `rua`，root 身份），本地 podman-docker 兼容层让 CI 用标准 docker 命令
- **actions/checkout v4 → v7**：消除 Node 20 弃用警告
- 废弃本地 `scripts/release.sh` + `make release*` + commit-and-tag-version 依赖，发版统一走 release-please

## [2.0.0] - 2026-07-30

violet（原 mimo-blog）仓库迁移到 VOD-Studio 后的首个正式 release，沉淀了从项目脚手架到完整博客平台的全部开发成果（2093 个 commit）。这是一个全栈博客平台的成型版本。

### ✨ 新增 — 核心平台

- **文章系统**: 基于 Tiptap 的富文本编辑器（bubble menu、代码块高亮、封面图、Markdown 导入导出）、文章 CRUD、回收站、草稿与发布流程
- **评论双轨制**: 底部匿名留言板 + 文内批注，双轨认证与匿名配额（黑洞 + 验证码）
- **用户与权限**: 角色 + 权限树管理、超级管理员、OAuth 登录（Google / GitHub）、PAT 个人访问令牌
- **素材管理**: 媒体库（分片上传、视频封面截取、PDF/音频/图片预览）、素材选择器

### ✨ 新增 — 后台管理

- **管理控制台**: DataTable 全家桶（分页、批量操作、CSV 导出）、服务器监控面板、操作日志（audit）、站点设置、公告、标签、项目管理
- **侧边栏导航**: 品牌区、菜单分组、激活指示条、收起模式

### ✨ 新增 — 高级功能

- **MCP 集成**: 文章/评论检索 tool、匿名公开只读 server（violet-reader）、客户端接入面板与配置生成
- **RSS 订阅**: 订阅源管理、定时抓取调度器、Feed 解析与去重
- **图块与流程图**: Mermaid 流程图渲染、可运行代码块沙箱执行（python/node/go/rust/bun）
- **SEO 与发现**: sitemap、canonical URL、OpenGraph meta、转载来源标记

### ♻️ 重构 — 架构演进

- **认证架构**: opaque session（Redis 后端）+ CSRF double-submit，公开页 SSR 直出
- **路由**: 迁移到 `@tanstack/react-router`，类型安全路由树 + `beforeLoad` 守卫
- **后端 DDD**: 按领域划分四层（domain/application/infrastructure/interfaces），wire 依赖注入
- **SSR**: TanStack Start + Vite，`server.mjs` 桥接 node:http，nginx 直接服务静态资源

### 👷 部署

- 生产 docker-compose（postgres + redis + api + web SSR），nginx-proxy 反代 + Let's Encrypt
- self-hosted runner 本地构建，podman-docker 兼容层

## [1.0.1] - 2026-06-16

> 此 tag 在仓库迁移时丢失，内容为迁移前的早期版本。详见迁移前的历史仓库。

### 修复
- **web**: 修复 `$RefreshSig$ is not defined` (pnpm hoist 导致 React Fast Refresh
  preamble 注入失败) — [9dc66ae](https://example/9dc66ae)
- **web**: 降级 `@vitejs/plugin-react` v6→v5，适配 Fast Refresh preamble — [0753132](https://example/0753132)
- **web**: 降级 Vite v8→v7（v8 为前沿版本，plugin-react 未完全适配），
  彻底解决 `$RefreshSig$ is not defined` 问题 — [c751227](https://example/c751227)

> 补丁版本，不含功能变更。

## [1.0.0] - 2026-06-16

### 重构 — DDD 架构迁移（P0-P3）

#### P0 致命修复与安全加固
- **安全**: 移除 docker-compose 与 .env.example 中的硬编码数据库凭据 `super@123`，
  改为 `${VAR:?msg}` 必填校验
- **基础设施**: 修复 Makefile 死引用 `load-config.sh`；新增 `cmd/migrate` 迁移 CLI；
  数据库连接池配置（MaxOpenConns/MaxIdleConns/ConnMaxLifetime）
- **可观测性**: 新增 RequestID 中间件，日志带 `request_id` 字段打通链路追踪
- **前端**: 开启 TypeScript strict 模式；修复 `adminLoader` 重定向失效；
  修正 Redux→Zustand 文档失真

#### P1 DDD 架构奠基
- **领域层**: `internal/domain/` 四层骨架（shared 基类 + user/role/permission 聚合），
  AggregateRoot/DomainEvent/DomainError/ID/Timestamps 完整基础设施
- **应用层**: `internal/application/` CQRS command/query 用例 + EventBus/UnitOfWork 端口
- **基础设施层**: `internal/infrastructure/` GORM repository + 进程内事件总线
- **接口层**: `internal/interfaces/` HTTP handler + 统一错误翻译中间件
- **依赖注入**: 引入 google/wire 编译期代码生成
- **前端**: 路由 React.lazy 懒加载 + ErrorBoundary + env 集中化
- **工程化**: .editorconfig + .golangci.yml + LICENSE(MIT) + README + CONTRIBUTING +
  纯 shell Git 钩子（pre-commit gofmt）
- **包管理**: 迁移到 pnpm，修复 npm workspace 探测 bug

#### P2 全业务模块 DDD 迁移
- **9 个模块**全部迁移到 DDD 四层架构:
  - user/auth: JWT(ES256) + Redis(refresh token/验证码) + 9 CQRS 用例
  - role/permission: RBAC 权限系统 + 33 预定义权限常量
  - post: 文章状态机(draft/published/archived) + slug 唯一性 + 标签关联
  - comment: 物化路径嵌套(depth≤4) + JSONB 图片 + emoji 反应
  - announcement/project: 简化 DDD(CRUD 合一)
  - emoji/music/upload: 完整 domain + GORM repository
- **全 GORM AutoMigrate**: model struct 即 schema，废弃 sqlc 手写 SQL
- **测试**: 26 domain 单测 + 20 集成测 + 16 application mock 测 + 16 前端单测
- **影子路由**: DDD 路由通过 `/ddd/` 前缀与旧路由并存运行
