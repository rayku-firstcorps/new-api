# 方案：广告推广注册 → 新用户自选起点（图库 / Playground / 编程 / API）

> 创建日期：2026-12-02
> 配套 Prompts：[signup-to-gallery-prompts.md](signup-to-gallery-prompts.md)
> 依赖：推广链接（[prd-promotion-stage1.md](prd-promotion-stage1.md)、[promotion-trial-coupon-prd.md](promotion-trial-coupon-prd.md)）、用户引导（[user-onboarding-first-setup-plan.md](user-onboarding-first-setup-plan.md)）、Images（[image-studio-migration-plan.md](image-studio-migration-plan.md)，stage-image-studio 全部 done）、行为埋点（[behavior-analytics-design.md](behavior-analytics-design.md)）
> 本文只写方案，不含代码。

---

## 1. 背景与目标

所有者在移动 App 里投放广告。用户点击广告后打开 `https://www.kucodeapi.com/sign-up?promotion_code=xxxx`（多数情况下在 App 内置浏览器 / WebView 里），进入注册页。

**目标**：新用户注册后**自己选择从哪里开始**：图库（生图）、Playground（在线对话）、AI 编程客户端、API 接入，或直接进控制台。**不强制**进入任何页面。图库是其中一个选项；投放生图广告的推广链接可以把它标为「推荐」并预选，用户仍可改选。选择图库的用户在第一次会话里生成第一张图。

衡量指标（按推广链接分组）：

| 指标 | 定义 |
|---|---|
| 点击 | 打开带 `promotion_code` 的任意页面（每个浏览器会话每个推广码计一次） |
| 注册 | `promotion_registrations` 记录数（已有） |
| 起点选择 | 注册用户在起点选择页选了哪一项（图库 / Playground / 编程 / API / 跳过），来自 `users.setting` 的 `onboarding_use_case` 与跳过标记 |
| 首图 | 有至少一个成功生图任务（`image_jobs` 成功）的用户数 |
| 首充 | 有至少一笔成功充值的用户数 |

---

## 2. 现状（2026-12-02 核实，P1 复核）

| # | 现状 | 依据 | 影响 |
|---|---|---|---|
| F1 | 任意页面都会采集 `promotion_code` / `promo`、`aff`、`utm_source` / `registration_source`，推广码存入 localStorage `promotion_source`（JSON：code、source_param、landing_path、created_at）。每次带码访问都会**覆盖**（末次归因），与 Stage 1 PRD「首次归因」不一致 | `web/src/routes/__root.tsx` 约 79–101 行；`web/src/features/auth/lib/storage.ts` `savePromotionCode` | 归因口径（见 G8） |
| F2 | **点击只在首页计数**：`recordPromotionClick` 只在 `PromotionLandingDialog` 里调用，而该对话框只挂在 `features/home/index.tsx`。广告直接落到 `/sign-up` 时不弹落地内容、**不计点击** | `web/src/features/promotions/components/promotion-landing-dialog.tsx` 约 121–126 行 | 后台点击数偏低，转化率不可信 |
| F3 | 公开接口 `GET /api/promotion/public/:code` 把**整条 `PromotionLink`** 返回给任何人：`channel_tag`、`clicks`、`registrations`、`max_registrations`、首充规则、`created_by` 等 | `controller/promotion.go` 44–60 行 | 信息泄露；需要公开 DTO |
| F4 | 注册页只显示全局新用户赠额提示 `SignupBonusHint`，不显示推广链接的奖励，也不提图库 | `web/src/features/auth/sign-up/components/signup-bonus-hint.tsx` | 广告承诺与落地页脱节 |
| F5 | **注册成功后不登录**：提示「Account created! Please sign in」并跳 `/sign-in`（不带 `redirect`）；后端 `Register` 不返回会话。手机上要再输一次账号密码 | `sign-up-form.tsx` 约 186–189 行；`use-auth-redirect.ts` `redirectToLogin`；`controller/user.go` `Register`（253 行起，390 行只返回 success） | 移动端流失点 |
| F6 | 所有登录都落到 `/dashboard`，`useOnboardingAutoOpen` 把没有 API Key 的新用户送到 `/onboarding`；引导向导只有 `coding` / `api` / `playground` 三个场景 | `use-auth-redirect.ts` 默认 `/dashboard`；`features/onboarding/hooks/use-onboarding-auto-open.ts`；`features/onboarding/components/use-case-step.tsx` | 「选择起点」的页面其实已经存在（向导第 1 步），但没有「生图」选项；选 Playground 也要先走创建 API Key 的两步 |
| F7 | `/images`、`/images/gallery` 已实现（stage-image-studio 全部 done，本地）。导航模块 `images` **默认关闭**（`common/header_nav.go` 15 行），关闭时路由重定向到 `/`。访问状态 `signed_out` / `no_quota` / `ok`；提示里的链接是 `/sign-in?redirect=` 与 `/wallet`；`?use=<id>` / `?edit=<id>` 意图已存在 | `routes/images/index.tsx`；`features/images/lib/image-access.ts`；`features/images/components/access-notice.tsx` | 生产是否已部署、是否开启，待 P1 确认 |
| F8 | **体验券领取 Banner 从未被挂载**：`PromotionRewardBanner` 组件在任何提交里都没有被引用（`git log -S'<PromotionRewardBanner />'` 无结果）；`9bf2770a1`（KuCode 换肤 stage 2）只是重新设计了它的外观，并没有移除挂载（本方案早期版本称其「被移除」，有误）。`trial_coupon` 活动的 `pending_email` 用户因此一直看不到「绑定邮箱领取」提示（接口 `GET /api/user/self/promotion-reward` 仍在） | `web/src/features/promotions/components/promotion-reward-banner.tsx`；`router/api-router.go` 159–160 行 | 体验券活动实际一直没有前端入口（见 G6） |
| F9 | OAuth 注册会带上推广码并写推广归因，但同样落到 `/dashboard`。App 内置浏览器里 Google OAuth 会被拒（`disallowed_useragent`），其他提供方行为待核实 | `controller/oauth.go` 59–75、527–581 行 | 移动广告流量的注册失败点 |
| F10 | 埋点没有注册事件（白名单只有 `auth.login`、`onboarding.*`、`images.*`），无法按渠道看「注册 → 图库 → 首图」。`promotion_registrations` 有 user_id ↔ channel_tag，可在服务端算漏斗 | `web/src/lib/analytics/whitelist.ts` | 度量（§7） |

---

## 3. 目标路径（移动端为主）

```text
App 广告
  └─ https://www.kucodeapi.com/sign-up?promotion_code=xxxx   （广告链接不变，G1）
       ├─ __root 采集推广码 + 本会话计一次点击（F2 修复）
       ├─ 注册页顶部：一条紧凑的「图库预览」：3 张 Showcase 缩略图 + 奖励一句话（只在链接推荐 images 时显示）
       ├─ 内置浏览器：隐藏会失败的 OAuth，提示「在浏览器中打开」（G7）
       └─ 提交注册
            └─ 自动登录（G3）→ /dashboard → 现有自动打开逻辑 → /onboarding 第 1 步「你想从哪里开始？」
                 │   （推广链接推荐的选项排第一、带「推荐」标记并预选；用户可以改选）
                 ├─ 图库（生图）→ 直接进入 /images/gallery（不需要 API Key）
                 │    ├─ 欢迎面板：余额 ≈ N 张图；三步：选一张样图 → 用这段提示词 → 生成
                 │    │    └─ 「试试这张」→ /images/?use=<样图 id> → 提示词已填好 → Generate
                 │    │         └─ 首图成功 → 下一步：在画布上编辑 / 回图库 / 获取 API Key
                 │    └─ 没有额度 → 去充值，充值成功页提供「回到 Images」
                 ├─ Playground（在线对话）→ 直接进入 /playground（G11）
                 ├─ AI 编程客户端 / API 接入 → 现有向导第 2、3 步（创建 Key → 连接 / 测试）
                 └─ 跳过，进入控制台 → /dashboard（现有）
       体验券待领取 → 控制台与 Images 顶部 Banner「绑定邮箱领取」（G6）
OAuth / Passkey / OTP 注册 → 同样落到 /dashboard → 同一个自动打开逻辑 → 同一个选择页（不改登录处理器）
```

---

## 4. 待所有者确认的决定（P0 逐条确认；确认前按默认值执行）

| # | 问题 | 默认 | 备选 |
|---|---|---|---|
| G1 | 广告链接形式 | 保持 `/sign-up?promotion_code=xxxx` 不变（已投放） | 改投 `/images/gallery?promotion_code=` 让用户先看图再注册 |
| G2 | 注册后去哪里 | **用户自己选**：复用向导第 1 步作为「你想从哪里开始？」选择页，选项为图库（新增）、Playground、AI 编程客户端、API 接入，以及「跳过，进入控制台」。推广链接新增字段 `recommended_start`（**枚举**：`none`、`images`、`playground`、`coding`、`api`，默认 `none`）只决定哪个选项排第一、带「推荐」标记并预选，不跳过选择页；所有者可把 App 生图广告链接设为 `images` | 不推荐任何选项（全部链接都用 `none`） |
| G3 | 注册成功后是否自动登录 | 是：前端用表单内存中刚输入的账号密码调用现有登录接口，结果走 `handleLoginResult`（含二次验证挑战），然后进入选择页；失败退回 `/sign-in`。不改 `Register` 的响应 | 后端 `Register` 直接返回会话（改既有接口响应，不推荐） |
| G4 | 图库引导形式 | 图库顶部可关闭的欢迎面板（非模态）+ 「试试这张」入口 + 生图页首跑提示；**不做**多步蒙层导览（移动端易碎） | 多步导览 |
| G5 | 是否显示「≈ N 张图」 | 是：仅当默认图片模型有价格时，按余额向下取整，标注为估算 | 只显示余额 |
| G6 | 挂载体验券 Banner | 是：挂在控制台顶部与 Images 页（登录用户）。Banner 从未被挂载过（见 F8），这不是「恢复」而是首次挂载；所有者可决定是否保留 `trial_coupon` 活动 | 不挂载，同时停用 `trial_coupon` 活动 |
| G7 | 内置浏览器处理 | 识别常见 App 内置浏览器，隐藏已知会失败的 OAuth（Google），显示「在浏览器中打开」+ 复制链接；邮箱注册始终可用 | 不处理 |
| G8 | 推广归因口径 | 保持现状（末次归因），本 Stage 不改，只记录差异 | 改为首次归因（另开需求） |
| G9 | 选择页的选项顺序（无推荐时） | 图库、Playground、AI 编程客户端、API 接入；images 模块关闭时不显示图库 | 保持现有顺序，图库放最后 |
| G10 | 生产前提 | 所有者部署 Images、配置图片模型、开启 `HeaderNavModules.images`（未登录可浏览）、确定新用户赠额能生成几张图；**开启用户引导与自动打开**（`onboarding_enabled`、`onboarding_auto_open`），否则选择页不会出现 | — |
| G11 | 选图库 / Playground 后是否跳过「创建 Key、连接」两步 | 是：这两项都用登录会话，不需要 API Key，选中后点「开始」即完成向导并直接进入对应页面 | 保持现有三步（Playground 先建 Key） |

---

## 5. 设计

### 5.1 公开推广 DTO 与推荐起点（后端）

- `PromotionLink` 新增列 `recommended_start varchar(32) not null default 'none'`，取值只允许 G2 的枚举，创建 / 更新时校验；三库兼容 AutoMigrate。
- `GET /api/promotion/public/:code` 改为返回公开 DTO：`code`、`landing_*` 展示字段、`activity_type`、用于展示的奖励额度（按活动类型取 `reward_quota` 或 `trial_coupon_quota`）、`recommended_start`。**不返回** `channel_tag`、点击 / 注册计数、`max_registrations`、首充规则、`created_by`、时间戳。首页落地对话框只用到展示字段，继续可用。
- 登录后的选择页需要知道「这个用户是从哪个链接来的、推荐什么」，而且要对 OAuth 注册和换设备登录都成立，所以由**服务端**给出：在当前用户已有的 `GET /api/user/self/promotion-reward` 响应中**追加**可选字段 `recommended_start`（取自该用户 `promotion_registrations` 对应的链接；没有归因时省略）。P1 确认这是否是最合适的接口。
- 选项到路径的映射只在前端一个纯函数里：`images → /images/gallery`、`playground → /playground`、`coding` / `api` → 向导下一步。URL 里永远不出现任意跳转地址。

### 5.2 落地采集与点击计数（前端）

- `__root` 保存推广码后，**每个浏览器会话每个推广码**调用一次 `recordPromotionClick`（sessionStorage 去重，读写都 try/catch，失败静默）。首页对话框改为复用同一去重，不重复计数。
- 后端点击接口已有 `CriticalRateLimit`；不新增表。

### 5.3 注册页的图库预览（前端）

- 仅当推广码解析成功且 `recommended_start = images`、且 images 模块开启时显示；否则注册页与现在完全一样。
- 内容：标题（`landing_title` 或默认文案）、3 张 Showcase 缩略图（走 Images 现有的公开 Showcase 接口与图片 URL 校验组件）、一句奖励（链接奖励，或现有 `SignupBonusHint`）。
- 移动端：375×667 下预览高度不超过一行缩略图（约 64–72px）+ 一行文字，注册表单首个输入框仍在首屏；预留尺寸避免布局抖动；尊重 `prefers-reduced-motion`；不出现横向滚动。
- Showcase 请求失败或为空时整块不渲染。

### 5.4 注册之后（前端）

- G3：注册成功后自动登录 → `handleLoginResult(result)`（不传 redirect）→ `/dashboard` → 现有 `useOnboardingAutoOpen` 把新用户送到 `/onboarding` 的选择页。自动登录失败：toast 现有文案 + 跳 `/sign-in`，登录后同样经过选择页。密码只在表单内存中，用后即清，不进存储、URL、日志、埋点。
- OAuth、Passkey、OTP 等路径本来就落到 `/dashboard` 并经过同一个自动打开逻辑，**不需要新增跳转状态或改登录处理器**。
- 选择页只对「新用户」自动出现（现有判断：非管理员、`request_count = 0`、没有 API Key、未完成 / 未跳过向导）。老用户不受影响，并可从控制台已有入口重新打开向导。

### 5.5 图库欢迎面板与首图（前端）

- 显示条件：已登录、图库处于 Showcase 标签、用户还没有自己的图片、未关闭过欢迎面板。关闭状态按 onboarding 的做法存在 `users.setting`（新增白名单字段 `images_welcome_dismissed`，`omitempty`）并用按用户隔离的 localStorage 做乐观缓存。
- 内容：标题、余额行（`ok`：「你有 $X，约可生成 N 张」；`no_quota`：「添加额度后即可生成」+ 充值按钮）、三步说明、主按钮「试试这张」（打开第一张精选样图的详情弹窗，弹窗里已有「Use this prompt」）、次按钮「关闭」。
- 生图页首跑（从 `?use=` 进入且用户还没有图片）：在生成按钮附近显示一行「本次约 $Y，余额 $X」（复用现有估价），不加新弹窗。
- 首图成功：结果区出现一张「下一步」卡片：在画布上编辑 / 回图库 / 获取 API Key（`/keys`）。只出现一次（同样存在 `users.setting`）。
- 充值回流：去充值前在 sessionStorage 记一个枚举标记 `return_to=images`；`/wallet` 充值成功状态显示「回到 Images」按钮。**不改**任何支付回跳 URL（nginx 中继有按路径的回跳规则，见所有者的生产拓扑说明）。

### 5.6 体验券 Banner（前端）

- 在已登录控制台布局顶部与 Images 页框架内挂载 `PromotionRewardBanner`（只在存在 `pending_email` 资格时显示，规则见 [promotion-trial-coupon-prd.md](promotion-trial-coupon-prd.md) §7.6）。HTML 内容继续经过现有 sanitize。
- 用 KuCode 皮肤 token 校对外观（浅色 / 深色）。

### 5.7 App 内置浏览器（前端）

- 纯函数 `detectInAppBrowser(userAgent)` → `{ inApp, kind }`，覆盖常见 App（微信、QQ、微博、抖音 / TikTok、Facebook、Instagram、LINE、X 等，P1 列出投放 App 的 UA），附 UA 样本测试。
- 认证页在 `inApp` 时：隐藏常量表里标记为「WebView 中会被拒」的 OAuth 提供方；显示提示「为了顺利登录，可以在浏览器中打开」+「复制链接」（复制当前地址，含推广码，推广码本就公开）。邮箱注册始终可用。
- 只做提示，不尝试用 intent / scheme 强行跳出 App。

### 5.8 「你想从哪里开始？」选择页（前端，少量后端）

这是本方案的核心：**由用户决定去哪里**。复用现有向导第 1 步（`features/onboarding/components/use-case-step.tsx`），不新建页面。

- `OnboardingUseCase` 新增 `images`，后端 `onboarding_use_case` 白名单同步。
- 选项（每张卡片：图标、标题、一句说明，文案 i18n）：
  - **图库（生图）**：「浏览样图，一键用同样的提示词生成」；images 模块关闭时不显示。
  - **Playground**：「直接在网页里和模型对话」（现有）。
  - **AI 编程客户端**：Claude Code / Codex 等（现有）。
  - **API 接入**：SDK / curl（现有）。
  - 底部保留现有「跳过，进入控制台」。
- 推荐：读取 §5.1 的 `recommended_start`；有值时该卡片排第一、带「推荐」标记（文字，不只靠颜色）并预选；没有值时按 G9 的顺序，预选用户上次保存的选择或第一个选项。推荐只影响顺序与预选，用户可以改选。
- 选中后的去向（G11）：图库 / Playground 点「开始」→ 保存选择、标记向导完成 → 直接进入 `/images/gallery` / `/playground`；编程 / API → 现有第 2、3 步。
- 向导副标题随选择变化（例如图库不再说「三步完成第一次 AI 请求」）。
- 移动端：375px 下卡片单列、整卡可点、主按钮在首屏或固定在底部；键盘可选（现有 RadioGroup）。
- 记录选择：`onboarding_use_case` 已写入 `users.setting`；§7 的漏斗据此统计「起点选择」。

---

## 6. 安全与隐私红线

1. 选择页的去向只接受枚举 → 固定路径；所有登录后跳转继续经过 `sanitizeAuthRedirect`。推荐只影响顺序与预选，从不替用户跳转。
2. 公开推广接口只返回展示字段（§5.1）。
3. 密码只在表单内存中用于一次自动登录，不进 URL、存储、日志、埋点、错误消息。
4. 推广码、渠道标签、提示词、图片 id、金额不进入埋点（行为埋点零上下文原则）；漏斗由服务端按 `promotion_registrations` 计算。
5. 浏览器存储只放枚举与时间，所有读写 try/catch，失败时页面照常工作。
6. 不改 relay、计费规则与价格、支付回跳地址、既有接口的响应结构（§5.1 的公开接口收窄字段除外，需确认无其他调用方依赖被移除的字段）。
7. 体验券的发放仍由服务端决定；前端只展示。

---

## 7. 度量

- **服务端漏斗（主要）**：管理员接口 `GET /api/promotion/:id/funnel` 返回 §1 的计数（点击、注册、起点选择分布、首图、首充）。起点选择分布按该链接注册用户 `users.setting` 中的 `onboarding_use_case` / 跳过标记统计。首图 = 该链接注册用户中 `image_jobs` 有成功记录的人数；首充 = 有成功充值记录的人数。三库兼容的 GORM 查询，结果缓存 5 分钟。推广链接列表与详情显示这些列与转化率。
- **前端埋点（辅助，计数与枚举）**：`auth.register_succeeded { method }`、`onboarding.start_chosen { choice: images | playground | coding | api, recommended: bool }`、`images.welcome_shown`、`images.welcome_cta`、`images.welcome_dismissed`、`images.intent_used { kind: use | edit }`、`images.next_step { action }`，加入 `whitelist.ts`。不带推广码与渠道。

---

## 8. 阶段与 feature

Stage：`stage-signup-gallery`。详见 Prompts 文档。

| Prompt | feature id | 内容 |
|---|---|---|
| P0 | — | 开 Stage、确认 G1–G11、登记 feature |
| P1 | `signup-gallery-spike` | 调研与基线（只读，含生产只读核对） |
| P2 | `signup-gallery-promo-api` | 公开 DTO、`recommended_start`、当前用户的推荐起点、后台表单字段 |
| P3 | `signup-gallery-click` | 落地采集统一计点击 |
| P4 | `signup-gallery-signup-preview` | 注册页图库预览 |
| P5 | `signup-gallery-start-chooser` | 「你想从哪里开始？」选择页（图库选项、推荐、直接进入） |
| P6 | `signup-gallery-welcome` | 图库欢迎面板、首跑提示、首图下一步、充值回流 |
| P7 | `signup-gallery-reward-banner` | 恢复体验券 Banner |
| P8 | `signup-gallery-inapp-browser` | 内置浏览器识别与提示 |
| P9 | `signup-gallery-post-signup` | 注册后自动登录，进入选择页 |
| P10 | `signup-gallery-funnel` | 服务端漏斗 + 埋点 + 后台展示 |
| P11 | — | 全量回归与验收（移动端为主） |

---

## 9. 风险

- 生产 Images 尚未部署或模块未开启时，选择页不显示图库选项，其余照常（所有图库相关 UI 都以模块开启为前提）。
- 用户引导或自动打开被关闭时选择页不会出现，新用户落在控制台（现行为）；G10 要求开启。
- 选择页多了一步：用户可能直接点「跳过」。漏斗中的起点选择分布用来判断是否需要调整推荐或文案。
- 新用户赠额不够生成一张图时，「首图」只能走充值；G10 需要所有者给出赠额。
- 自动登录在开启了登录二次验证策略时会进入挑战页，属预期；需验证挑战完成后仍跳回图库。
- 内置浏览器的 UA 列表会过时；只影响提示是否显示，不影响注册本身。
- 收窄公开推广接口可能影响依赖旧字段的外部页面（P1 搜索调用方）。

## 10. 发布清单（所有者执行）

1. 部署包含 stage-image-studio 与本 Stage 的版本；确认 AutoMigrate（`promotion_links.recommended_start`）。
2. 配置图片模型与价格，开启 `HeaderNavModules.images`（未登录可浏览）；开启用户引导与自动打开。
3. 按广告内容设置推广链接的 `recommended_start`（生图广告 = `images`）；检查活动类型与赠额。
4. 用真机在投放 App 内点击广告链接走一遍：注册 → 选择页（推荐项在第一位）→ 分别选图库 / Playground / 跳过 → 后台漏斗计数。

---

## 11. 调研结论

> 2026-12-02 由 stage-signup-gallery 的四个构建代理（A 后端与推广、B 起点选择页、C 认证页、D 图库欢迎）汇总，集成者核对。未在浏览器中验证（见 claude-progress.md）。

### 11.1 与方案假设不同的发现

| # | 发现 | 依据 | 处理 |
|---|---|---|---|
| R1 | F8 更正：`PromotionRewardBanner` 从未被任何提交挂载，`9bf2770a1` 只改了外观 | `git log -S'<PromotionRewardBanner />'` 无结果；组件 `web/src/features/promotions/components/promotion-reward-banner.tsx` | 首次挂载：`web/src/components/layout/components/authenticated-layout.tsx:64`、`web/src/features/images/components/images-frame.tsx:40`；组件按登录状态自行判断（未登录不请求）；不在 `/onboarding` 显示，「稍后」按用户在本浏览器会话内记住（sessionStorage，评审修复）。G6 的措辞同步更正 |
| R2 | 公开推广接口原先返回整条 `PromotionLink` | `controller/promotion.go:60` 现为 `link.ToPublic()`；DTO 为 `model/promotion.go:111`（13 个键：code、7 个 landing_*、activity_type、display_reward_quota、recommended_start 等） | 已收窄；唯一前端调用方是注册预览与首页落地对话框（`getPublicPromotionByCode`），均只用展示字段 |
| R3 | 选择页的推荐起点最合适的接口就是 `GET /api/user/self/promotion-reward`（已有，且对 OAuth 注册与换设备同样成立） | `model/promotion.go:1156`（取当前链接值）、`model/promotion.go:228`（`omitempty`） | 追加可选字段 `recommended_start`；无归因、链接已删除或值为 `none` 时省略 |
| R4 | 起点选择与首次引导标记都存在 `users.setting`，复用 `PUT /api/user/onboarding` 的白名单 | `controller/user.go:1541-1594`；`relaykit/dto/user_settings.go:24-25`；前端读取 `web/src/features/images/lib/image-onboarding.ts`（键名与后端一致） | `use_case` 增加 `images`；新增两个 `*bool`：`images_welcome_dismissed`、`images_next_step_shown` |
| R5 | 漏斗没有时间戳可用于点击 | `model/promotion_funnel.go`（`PromotionFunnel.Clicks` 为链接的累计计数器） | 点击为终身累计；其余数字按 `promotion_registrations.created_at` 的可选区间；5 分钟进程内缓存 + 同键 singleflight；起点选择按 500 个用户分页（keyset）读取，image_users / paid_users 与注册数用 `COUNT(DISTINCT)` + 子查询由数据库计算，不再把用户 id 读入内存；列表只显示列表响应已有的数据，漏斗数字仅在详情里按需加载；路由 `router/api-router.go:418`、`middleware/access_token_routes.go:362` |
| R6 | 带 `promotion_code` 的页面之前只有首页计点击 | `web/src/routes/__root.tsx:101` 现统一调用 `recordPromotionClickOnce`（`web/src/features/promotions/lib/click.ts`，按会话与页面加载去重，存储读写均 try/catch） | 已修复；首页对话框复用同一去重 |
| R7 | 埋点只放枚举与布尔 | `web/src/lib/analytics/whitelist.ts`、`service/analytics_whitelist.go`（7 个新事件，两端一致） | 注册事件只有 `method: password`（没有 OAuth 注册事件，见偏差 D3） |
| R8 | App 内置浏览器里确定会被拒的只有 Google OAuth | `web/src/features/auth/lib/in-app-browser.ts:72-77`（`WEBVIEW_BLOCKED_OAUTH_PROVIDERS = ['google']`，按提供方名称匹配） | 只隐藏 Google；其余提供方保留；邮箱注册始终可用；不跳转、不用 intent / scheme |
| R9 | 生产开了 Turnstile，注册会用掉一次性 token | `web/src/features/auth/lib/post-signup-login.ts`（`createTokenWaiter`，15 秒）；`sign-up-form.tsx` 的 `signInAfterSignUp` | 自动登录前重置组件取新 token；取不到则回退 `/sign-in`；成功后调用 `handleLoginResult`（不带 redirect），仍落到 `/dashboard` 并由 `useOnboardingAutoOpen` 送到 `/onboarding` |
| R10 | 通过变量传给 `t()` 的文案不会被字面量扫描到 | `web/src/i18n/static-keys.ts` 末尾 | 已登记：Gallery、AI coding client、API、Skipped、No choice yet、No recommendation 及选择页卡片文案 |

### 11.2 与方案的偏差（已接受）

| # | 偏差 | 原因 / 影响 |
|---|---|---|
| D1（B） | 没有推荐也没有已保存选择时，选择页预选**第一个选项**（图库，模块开启时），而不是原来的「coding」 | 与 G9 的顺序一致；`web/src/features/onboarding/lib/start-choice.ts` 的 `resolveInitialChoice`。用户仍需点「开始」，推荐从不替用户跳转 |
| D2（C） | 注册页图库预览只在 `模块已开启 && !requireAuth` 时显示 | 未登录用户若被要求登录才能浏览 Showcase，预览会请求失败；`web/src/features/auth/lib/signup-preview.ts` |
| D3（C） | 没有 OAuth 注册事件 | OAuth 回调由服务端完成，前端无法区分注册与登录；`auth.register_succeeded` 的 `method` 枚举保留 `oauth` 以备后用 |
| D4（D） | 钱包页「回到 Images」按钮在「存在 return_to 标记且余额 > 0」时显示 | 支付网关是重定向式，没有可靠的「充值成功」标志；这是启发式，余额本来就大于 0 的用户也可能看到；标记为 `images:<时间戳>`，超过 2 小时即忽略并清除（2026-12-02 评审修复）。`web/src/features/wallet/components/back-to-images.tsx` |
| D6（A） | 漏斗的点击是终身累计，其余数字受时间区间限制 | 见 R5；界面上有说明文案 |
| D7（集成） | `PromotionRewardBanner` 的测试环境：images 的页面测试把它 mock 掉（它需要真实 router），frame 是否挂载由 `images-pages.test.tsx` 断言 | 避免在 7 个 images 测试里引入 router |

