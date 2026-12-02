# 方案：把 KuCode 的 Images（生图页 + 画布 + 图库）迁移到 new-api

> 状态：**只有方案和 Prompts，尚未写任何代码。** 日期：2026-12-02。
> 来源设计：KuCode 仓库 `C:\Users\Administrator\Desktop\kucode-landing-page`（Images 相关代码在磁盘上，**尚未提交**，按路径直接读取）；规格为该仓库的 `prompts/image-generator-prompts.md`（Prompt 0–13）与 `CLAUDE.md` 的 Images 各节。
> 目标仓库：本仓库（new-api，`main` @ 9fe63c982）。
> 执行文档：[image-studio-migration-prompts.md](image-studio-migration-prompts.md)（P0–P14，每个 Prompt 一个 Harness feature / 一次会话）。
> 本文件与 Prompts 文档按所有者的明确要求放在 `docs/prd/`（AGENTS.md「不得新增 docs」的例外，2026-12-02）。后续会话只允许更新这两个文件，不再新增文档。

---

## 1. 目标与边界

KuCode 的 Images 是一个运行在 mock 和本机开发代理上的原型：生图页（`/images/`：左侧 Composer，右侧画布）、图库页（`/images/gallery/`：Showcase | My images）、按指令编辑图片（含上传）、图片之间可编辑的多对多连线（DAG）、画布的 Clear canvas 与 History（MySQL 表 + 真实 HTTP 契约）。

**目标：在 new-api 中把它做成真实功能。**

- 生成和编辑走 **new-api 自己的渠道、分发、计费和消费日志**，用的是用户自己的额度和分组（与 Playground 相同的「会话 + 临时令牌」方式）。KuCode 的「所有者本机图片服务代理」（`server/image-service/`、`~/.codex/config.toml` 令牌、LAN unlock）**不迁移**
- 图片文件存进 new-api 的**可插拔存储**（默认本地磁盘，可切换 S3 兼容存储）；图片元数据、连线、画布、任务存进 new-api 的**主库**（SQLite / MySQL / PostgreSQL 三库兼容）
- 页面版式、交互和安全规则以 KuCode 规格为准（Prompt 11 的两页结构、Prompt 12 的左右布局、Prompt 13 的画布历史），外观使用 new-api 已经应用的 KuCode 皮肤 token
- KuCode 中只为「没有后端」而存在的部分**不迁移**：mock / simulated 模式、`?demo=` 场景、`Simulated` 占位图（`image-placeholder.ts`）、DemoNotice、`ServiceNotice`、本机代理及其回环 / LAN 守卫、`localStorage` 画布位置的一次性导入（new-api 上没有旧数据）、开发账户 `user_id = 1`

**与换肤方案的关系**：KuCode 仓库 `prompts/new-api-rebuild-plan.md` 的 D5 / D12（「不改后端、不加 KuCode 独有功能」）只约束那次换肤 Stage。本方案是一个**新的功能 Stage**，明确允许新增后端代码、表、路由和设置；但仍然**不改变任何既有功能的行为**：relay、分发、计费规则、价格、现有接口的响应结构、现有页面都保持原样。

## 2. 已确认的决定（2026-12-02，所有者）

| # | 问题 | 决定 |
|---|---|---|
| M1 | 页面位置与访问 | **公开页面** `/images`（生图页）与 `/images/gallery`（图库页），通过 `HeaderNavModules` 的新模块 `images` 出现在顶部导航。未登录访客可只读浏览 Showcase；生成 / 编辑需要登录并且有可用额度；My images、画布和历史只属于登录用户自己 |
| M2 | 图片存储 | **可插拔存储接口**：默认本地磁盘驱动（new-api 数据目录下，只能通过鉴权路由读取），管理员可在设置中切换为 S3 兼容驱动（R2 / S3 / OSS / MinIO） |
| M3 | Showcase 来源 | **复用现有的 `image_generation_templates` 后端**（公开列表 / 详情 / 标签接口与管理端 CRUD / 导入导出仍在，前端在提交 9bf2770a1 中被删除），恢复管理端界面，并用 KuCode 的 12 张示例图及其**原样提示词**做一次性种子数据 |
| M4 | 文档位置 | 本方案与 Prompts 放在 new-api 的 `docs/prd/`，中文，按 P0…Pn 分会话 |

### 决定更新（2026-12-02）：Images 的分组由管理员统一指定

所有者决定：**用户不能在 Images 页面选择分组。** 管理员在系统设置的「Image studio」里为 Images 绑定**唯一**一个分组（选项 `image_studio_setting.group`，默认空）。

- 绑定后，**所有用户**的生图 / 编辑任务都在该分组里运行（该分组的渠道与分组倍率），不论用户自己的分组或可用分组；管理员设置是唯一依据，不再校验用户的可用分组（只在私有引擎的内部鉴权里放宽，普通 API Key 和 Playground 不变）。模型必须在该分组内启用，否则仍是 `IMAGE_INVALID`（`model`）。
- **未绑定（空，或绑定的分组已不存在、为 `auto`）时，新任务一律拒绝**：`422 IMAGE_GROUP_NOT_CONFIGURED`，不创建任务、不计费。图库、Showcase、画布、资料库照常可浏览；页面提示「Image generation isn't set up yet.」，管理员另有指向设置页的「Set it up」链接。
- 创建任务的请求体不再有 `group`（客户端发来的会被忽略）；`GET /api/images/config` 增加 `generation_configured`、`group_ratio`（绑定分组的倍率，供费用预估），`models` 只含该分组已启用的模型；不返回分组名。
- 保存校验：空值允许；否则必须是系统中已存在的分组（分组倍率表）、不能是 `auto`、不超过 64 个字符。
- 上线前必须先绑定该分组，再打开 `HeaderNavModules.images`（见 claude-progress.md 发布清单）。

## 3. 默认决定（P0 中向所有者确认；确认前按默认值执行）

| # | 问题 | 默认值 |
|---|---|---|
| D1 | 生图页可用的模型 | 由管理员在新设置 `image_studio_setting.models` 中列出（模型名、可选尺寸、质量档位、单次最多张数、是否支持编辑）。列表为空 = 页面显示「暂无图片模型」，不报错。最终可用模型 = 该列表 ∩ 管理员绑定的 Images 分组内启用的模型（2026-12-02 更新：用户不再选分组） |
| D2 | 价格与费用显示 | 完全沿用 new-api 现有计费（模型价格 / 倍率 / 计费表达式），**不新增任何价格**。实际费用取自该请求的消费日志 `quota`，用 `@/lib/currency` 显示；预估费用只在能由 `/api/pricing` 数据算出时显示，否则显示 `—`，**绝不显示为 0** |
| D3 | 任务执行方式 | `POST /api/images/jobs` 在几秒内返回 `202` + 任务，生成在**后台**执行，前端轮询。原因：生图 15–120 秒，生产链路前面有 nginx 中继（默认 `proxy_read_timeout` 60s），同步长请求会 504。具体执行入口由 P1 调研确定 |
| D4 | 取消 | 上游请求发出后**不能在服务端中止**（中止不保证不计费）。界面上的 `Cancel` 改为「不再等待」：幽灵节点消失，结果仍会保存并计费，文案明确说明。排队中的任务（尚未发出上游请求）可以真正取消且不计费 |
| D5 | 图库范围 | 只保存在生图页中生成、编辑、上传的图片；通过 API Key 调用 `/v1/images/*` 的结果**不保存** |
| D6 | 保留期 | 不过期，用户自己删除。设置项：每用户最多 `max_images_per_user`（默认 5,000）张，达到上限时生成前就拒绝 |
| D7 | 新导航模块默认值 | `HeaderNavModules.images` 默认 `{ enabled: false, requireAuth: false }`：上线后由管理员配置好模型再打开，避免出现一个不能用的入口。后端 `common.GetHeaderNavAccess` 对未配置的模块默认开启，所以 `images` 在那里有显式的关闭回退（有测试） |
| D8 | 旧路由 `/image-generation` | 前端重定向到 `/images/gallery`；`footer-columns.ts` 中的标签映射改为新路径 |
| D9 | 审计 | 生成、编辑、删除图片、画布操作都**不是**审计事件（与 KuCode 一致）；管理员修改模板和设置沿用现有的管理端审计链路 |
| D10 | 下载文件名 | `image-{publicId}.{ext}`（品牌名在 new-api 中是运行时配置，不写死 `kucode-`） |

## 4. 已知冲突（KuCode 规格 vs new-api 现状）与处理

| # | KuCode 写法 | new-api 现状 | 处理 |
|---|---|---|---|
| C1 | 只面向 MySQL 8.4 的 DDL：`CHECK (REGEXP_LIKE …)`、外键 `ON DELETE CASCADE`、`DATETIME(3)`、`ascii_bin` | 三库必须同时支持，优先 GORM，禁止方言特性（AGENTS.md） | 用 GORM 模型 + `AutoMigrate`；格式、范围、长度在 Go 中校验；级联删除在事务中由代码完成；时间用 `int64`（与现有表一致，毫秒或秒在 P3 统一定下）；不用 CHECK / 外键 |
| C2 | id 为 `img_` / `cnv_` / `job_` + 16 个 **大小写敏感** base62 | MySQL 默认排序规则大小写不敏感，唯一索引会把 `aB` 与 `Ab` 视为相同 | 对外 id 改为 **小写** `[a-z0-9]{20}`（CSPRNG），正则改为 `^img_[a-z0-9]{20}$` 等；前端移植的正则同步修改 |
| C3 | 开发服务器固定 `user_id = 1`、`X-KuCode-Request` 头、回环 / Host / Origin 守卫、LAN unlock | 会话由 `middleware.UserAuth()` 鉴权（含 `New-Api-User` 头）；每个控制台路由要在 `middleware/access_token_routes.go` 声明访问令牌规则 | 全部使用现有 `UserAuth` / `AdminAuth` 与 CSRF 约定；新路由逐条声明访问令牌规则（v1 全部 `accessTokenSessionRule`，不对个人访问令牌开放）；限流用现有限流中间件 |
| C4 | `ConsoleResult`、camelCase JSON、`{ error: { code } }` | `{ success, message, data }`，snake_case，管理端消息为英文 key（`common.ApiErrorT`），前端翻译 | 按 new-api 约定；需要分支处理的错误额外带顶层机器可读 `code`，统一为 `IMAGE_*` 大写下划线（`IMAGE_CONFLICT`、`IMAGE_CANVAS_FULL`、`IMAGE_CANVAS_LIMIT`、`IMAGE_BUSY`、`IMAGE_ALREADY_RUNNING`、`IMAGE_LINK_*`、`IMAGE_INVALID` 等），HTTP 状态为 4xx（见 §11.7-b）；额度不足是任务的 `failure_reason`，不是接口错误码 |
| C5 | 金额为 `costUsd`（美元，`null` 显示 `—`） | 额度单位 + `quota_display_type` + `@/lib/currency` | 存 `quota`（整数，可为 `null`），显示一律经 `@/lib/currency`；`null` 显示 `—` |
| C6 | 缩略图由浏览器生成后 `PUT` 上传 | Go 已依赖 `golang.org/x/image` | **服务端**生成缩略图（长边 512px，JPEG；`x/image/draw` 缩放），不提供上传缩略图的接口 |
| C7 | 图片模型目录 `image-models.ts`（价格经官方核实） | 价格由管理员在 new-api 中配置 | 不迁移该目录；模型来自 D1 的设置，价格来自 new-api 计费 |
| C8 | `ProviderLogo` + `providers.ts` | 单色 `@lobehub/icons` + 现有的模型→供应商解析 | 复用 new-api 现有的供应商图标与解析，不迁移 KuCode 的 provider 数据 |
| C9 | 示例图 `sample: true`，id 与用户图片同格式 | Showcase = 模板表，整数自增 id | 统一的「图片引用」：用户图片 `img_…`，模板 `tpl_{id}`（`^tpl_[1-9][0-9]{0,9}$`）。连线、画布成员、编辑来源都存引用字符串 |
| C10 | `/images/` 是新页面 | 提交 9bf2770a1 把 `/image-generation` 从站点地图和插件保留命名空间中移除；`footer-columns.ts` 仍有旧标签映射 | 把 `/images` 加入 `pkg/jsplugin/routing.go` 的 `reservedRouteNamespaces` 和 `controller/seo.go` 的站点地图（仅当模块公开时），更新 `web/src/lib/seo.ts` 与页脚映射 |
| C11 | 提示词不进入 URL、Storage、Console、日志 | new-api 的日志、埋点（`trackFeature`）、错误处理各有自己的通道 | 提示词只存在于 `user_images.prompt` 与 `image_jobs.prompt`；新代码不把提示词写进任何日志、错误、埋点事件、URL、浏览器存储；P1 核实现有消费日志在图片请求上是否记录请求内容，结论写入本文件 §11 |
| C12 | 账户「有余额」= `creditsUsd > 0` | new-api 有钱包额度、订阅额度、分组倍率，能否扣费由预扣逻辑判断 | 前端门槛只是 UX：P1 确认用哪个字段判断「明显没有额度」；服务端预扣失败映射为 `quota_insufficient` |
| C13 | 示例图是同站 WebP | 模板 `image_url` 是管理员填写的任意 URL | 前端只渲染同站路径（`/image-samples/*.webp`、`/api/images/…`）和 `image_studio_setting.showcase_hosts` 中的 https 主机；管理端保存模板时校验 URL（同站路径或 https）；旧数据中不合规的 URL 显示「图片不可用」 |
| C14 | 一次只处理一个 feature | `.harness/feature_list.json` 当前为空 Stage | P0 开新 Stage `stage-image-studio` 并登记 P1–P13 的 feature |

## 5. 概念与代码对照（KuCode → new-api）

| KuCode | new-api |
|---|---|
| `images/index.html`、`images/gallery/index.html` → `src/images-main.tsx` | TanStack 路由 `web/src/routes/images/index.tsx`、`web/src/routes/images/gallery.tsx`，用公开布局（与 `/pricing`、`/rankings` 相同） |
| `pages/images/StudioPage.tsx`、`GalleryPage.tsx`、`ImagesFrame`、`useImagesAccess` … | `web/src/features/images/`（`index.tsx` 入口、`components/{composer,canvas,canvas/history,gallery,detail,shared,api}`、`hooks/`、`lib/`、`api.ts`、`types.ts`、`constants.ts`、`__tests__/`） |
| `console-api.ts` + `console-images.mock.ts` + `canvas-service.ts` + `image-service.ts` | `features/images/api.ts`（项目 `api` axios 实例）+ react-query hooks；没有 mock |
| 纯函数：`images.ts`、`image-graph.ts`、`image-links.ts`、`image-canvases.ts`、`image-intents.ts`、`image-composer.ts`、`image-gallery.ts`、`image-detail.ts`、`image-uploads.ts`（只取 `validateImageUpload`） | 移植到 `features/images/lib/`，测试移到 `features/images/__tests__/`；按 C2 改 id 正则；去掉 mock / simulated 分支和 `costUsd` |
| `useOptionalSession` + `imageAccess({ loading, balanceUsd })` | new-api 的认证 store（选择器订阅）+ `imageAccess({ loading, signedIn, hasQuota })` |
| `content/console/images*.ts`（英文文案） | i18n key（英文原文为 key），7 个语言文件，`bun run i18n:sync` 缺失 / 多余为 0 |
| `SafeImage` + `isAllowedImageUrl` | 保留同名概念：`features/images/components/shared/safe-image.tsx`，规则见 §8 |
| 共享组件 `Dialog`、`Menu`、`Toast`、`EmptyState`、`CopyButton` … | 先用 new-api 的 `@/components/dialog`、`confirm-dialog`、`copy-button`、`empty-state`、`loading-state`、`error-state`、`components/ui/*`（web/AGENTS.md 的复用顺序） |
| `server/image-service/`（本机代理） | `POST /api/images/jobs` 等真实接口（§7），经 new-api relay 生成 |
| `server/canvas-api/` + `server/db/migrations/001_image_canvases.sql` | `controller/image_canvas.go` + `model/image_canvas.go`（GORM），契约沿用 KuCode Prompt 13.3，按 C1–C4 调整 |
| `.local/image-studio/links.json` | `image_links` 表 |
| 12 张示例图（`public/image-samples/*.webp` + `prompts/assets/image-samples/samples.json`） | 复制 24 个 WebP 到 `web/public/image-samples/`，一次性写入 `image_generation_templates`（§6.5） |
| Usage 抽屉的 `View image →` | usage-logs 详情对话框中，对生图页产生的请求显示「查看图片」链接（§7.6） |

## 6. 数据模型（GORM，三库兼容）

字段类型和索引以 P3 / P4 / P5 的实现为准，这里是约束。所有表名带 `image_` 前缀（图库表为 `user_images`），**不修改 `users` 表**。时间字段为 `int64` **秒**（`common.GetTimestamp()`，P3 定下，后续表一致；同一秒内靠自增 `id` 排序，游标编码 `(created_at, id)`）。`group` 列命名为 `using_group`。同一用户的所有图库写操作（上传 / 删除 / 连线 / 画布）都先对该用户的 `image_canvas_states` 行加锁（`lockImageStudioUser`：先 `INSERT … ON CONFLICT DO NOTHING` 再 `lockForUpdate`，避免 MySQL 空行间隙锁死锁和 REPEATABLE READ 旧快照）。画布成员表另有自增 `id`（成员顺序与封面 = 最后加入的成员，按 `id` 判定，不依赖秒级时间）。布尔字段不加 `default:true` 标签（AGENTS.md）。

### 6.1 `user_images`（用户自己的图片）

- `id`（主键，内部，不出现在任何响应中）、`public_id`（`img_` + 20 位小写字母数字，唯一索引）、`user_id`（索引）
- `kind`：`generate` | `edit` | `upload`
- `prompt`（text，`upload` 为空）、`model`、`size`、`quality`、`group`（发起时的分组；注意 `group` 是保留字，用 `commonGroupCol`）
- `width`、`height`（取自文件本身，不取请求参数）、`format`（`png` | `jpeg` | `webp`）、`bytes`、`sha256`（`upload` 用于按用户去重：索引 `(user_id, sha256)`）
- `storage_driver`、`storage_key`、`thumb_key`（存储驱动中的对象键，**不对外暴露**）
- `favorite`、`job_public_id`（来源任务）、`request_id`（对应消费日志的 `request_id`，用于 Usage 联动）、`quota`（该张分摊的实际额度，可为 `null`）
- `created_at`
- 索引：`(user_id, created_at, id)`（My images 倒序分页）、`(user_id, favorite)`

### 6.2 `image_jobs`（生成 / 编辑任务）

- `public_id`（`job_…`）、`user_id`、`idempotency_key`（唯一索引 `(user_id, idempotency_key)`；同一个键重复提交返回同一个任务，不重复计费）
- `kind`（`generate` | `edit`）、`prompt`、`model`、`size`、`quality`、`n`、`group`、`source_ref`（`img_…` / `tpl_…`，编辑时必填）、`canvas_id`（提交时的当前画布，内部 id）
- `status`：`queued` | `running` | `succeeded` | `failed` | `canceled`；`failure_reason`：`content_policy` | `quota_insufficient` | `upstream_error` | `timeout` | `storage_error` | `interrupted` | `invalid_response` | `source_unavailable`（读取不到编辑来源图，尚未发出上游请求，不计费）| `model_unavailable`（提交后模型的价格被移除，relay 报 `model_price_error`，不计费，重试无用；创建任务时已对无价格的模型做预检，返回 `422 IMAGE_MODEL_UNPRICED`，不产生任务）；另有 `node_name`、`heartbeat_at`（秒，runner 每 10 秒更新，清理器只处理心跳超时的任务）
- `request_id`、`quota`、`result_refs`（text，JSON 数组，经 `common.Marshal`）、`created_at`、`started_at`、`finished_at`
- 进程重启：启动时把超过超时时间仍为 `running` 的任务标记为 `failed` / `interrupted`（是否已计费以消费日志为准，P5 说明）

### 6.3 `image_links`（图片之间的连线，全局，不属于画布）

- `user_id`、`from_ref`、`to_ref`、`created_at`；唯一索引 `(user_id, to_ref, from_ref)`，索引 `(user_id, from_ref)`
- 规则（与 KuCode `image-links.ts` 相同，服务端为准）：不能连自己、不能重复、不能成环、每个 `to_ref` 最多 8 个来源、两端必须是该用户自己的图片或可见的模板
- 编辑成功时在同一事务中写入 `source_ref → 结果`；删除图片时删除相关连线

### 6.4 画布：`image_canvases`、`image_canvas_items`、`image_canvas_states`

- 语义、上限和规则完全沿用 KuCode Prompt 13.1 / 13.3：每个用户恰好一个当前画布；Clear canvas = 新建空画布（当前为空时返回它，`reused`）；切换时删除空的旧当前画布；每用户最多 200 个画布，每画布最多 1,000 个成员；名称 1–60 个字符（NFC、去首尾空白、拒绝控制字符和双向控制字符）
- `image_canvases`：`id`（内部）、`public_id`（`cnv_…`）、`user_id`、`name`（可空）、`version`、`created_at`、`updated_at`、`last_opened_at`
- `image_canvas_items`：`canvas_id`、`image_ref`、`user_id`、`pos_x`、`pos_y`（可空整数，范围 ±100,000）、`added_at`；唯一索引 `(canvas_id, image_ref)`，索引 `(user_id, image_ref)`
- `image_canvas_states`：`user_id`（唯一）、`active_canvas_id`、`updated_at`
- 每个写操作在事务中先用 `lockForUpdate(tx)` 锁住该用户的状态行（SQLite 上该函数自动跳过）；成员数和封面查询时计算，不做冗余列
- 画布表只存 id、名称、坐标和时间，**永远不存提示词**

### 6.5 `image_generation_templates`（已有，Showcase）

- 新增可空列：`width`、`height`、`thumb_url`、`model`（只用于显示的模型标识）。用 `AutoMigrate` 加列，三库验证升级路径
- 种子：表为空且选项 `ImageStudioShowcaseSeeded` 未设置时，主节点（`common.IsMasterNode`）在启动时写入 12 条模板，然后设置该选项。管理员之后删改的数据不会被重新写入
  - `prompt` = `samples.json` 中的提示词，**一字不改**；`image_url` = `/image-samples/{name}.webp`；`thumb_url` = `/image-samples/{name}-thumb.webp`；`width` / `height` = 清单中的真实值；`model` = `gpt-image-2.6-sunburst`；`visible = true`；`sort` 按文件名顺序
  - `title` 由文件名得出（如 `01-lighthouse-dusk` → `Lighthouse dusk`），`description` 为空，`tags` 为空数组；不编造标签和描述
- 公开接口（`/api/image-generation/templates*`）响应增加上述字段；不改变已有字段

### 6.6 设置 `image_studio_setting`（参照 `setting/operation_setting/analytics_setting.go` 的写法）

- `models`：`[{ model, sizes[], qualities[], max_n (1–4), supports_edit }]`
- `max_prompt_chars`（默认 32,000）、`max_upload_bytes`（默认 10 MB）、`max_images_per_user`（默认 5,000）、`max_running_jobs_per_user`（默认 2）、`jobs_per_minute_per_user`（默认 6）、`job_timeout_seconds`（默认 300）
- `showcase_hosts`：模板图片允许的 https 主机名列表
- `group`：Images 统一使用的分组（见 §2「决定更新（2026-12-02）」），空 = 未配置，生图被拒绝
- `storage_driver`：`local` | `s3`；`local_dir`（默认在 new-api 数据目录下，例如 `data/image-studio`，P2 按现有数据目录约定确定）；`s3_endpoint`、`s3_region`、`s3_bucket`、`s3_prefix`、`s3_access_key_id`、`s3_secret`（**只写**：键名后缀 `secret` 被 `controller/option.go` 的敏感过滤命中，`GET /api/option` 不返回它，P2 有测试证明；管理端用 `GET /api/admin/images/storage` 的 `s3_secret_configured` 显示「已配置」）、`s3_force_path_style`
- 切换驱动只影响**新**写入；每条记录保存自己的 `storage_driver`，读取时按记录选择驱动（不做自动迁移）

## 7. 接口（前缀 `/api/images`，new-api 响应格式，snake_case）

通用：除标明「公开」的接口外都用 `UserAuth()`；每条查询带会话的 `user_id`；**别人的资源与不存在的资源一样返回 404**；路径中的 id 先按正则校验再进入查询；响应 `Cache-Control: no-store`（文件接口除外）；写接口按用户限流。

### 7.1 配置与 Showcase

| 方法与路径 | 说明 |
|---|---|
| `GET /api/images/config`（公开） | 生图页配置：`enabled`、`generation_configured`、`group_ratio`、`models`（D1 的设置，限于绑定分组内启用的模型；未登录也返回，便于展示）、各项上限、`showcase_hosts`；不含任何存储 / S3 设置，也不含分组名。模块关闭时 **403**（`HeaderNavModuleAuth("images")`，不是 404）；要求登录而未登录时 401 |
| `GET /api/image-generation/tags`、`/templates`、`/templates/:id`（已有，公开） | Showcase 数据；增加 §6.5 的字段 |

### 7.2 图库

| 方法与路径 | 说明 |
|---|---|
| `GET /api/images` | My images：`q`（提示词包含，≤ 200 字符）、`favorite`、`model`、`kind`、`from` / `to`、`sort`（`newest` / `oldest`）、`cursor`、`limit`（1–60）；`refs`（≤ 1,000 个，按引用精确取回，供画布和历史封面使用，不受其他筛选影响，`tpl_` 引用返回模板的图片视图） |
| `GET /api/images/:id` | 单张图片 |
| `PATCH /api/images/:id` | `{ favorite }` |
| `POST /api/images/delete` | `{ ids: [] }`（1–100）：删除文件、缩略图、连线、所有画布中的成员行，在一个事务中完成数据库部分；文件删除失败只记日志（不含提示词） |
| `GET /api/images/:id/file`、`/thumb` | 只给所有者：从存储流式返回，`Content-Type` 按记录的 `format`，`X-Content-Type-Options: nosniff`，`Cache-Control: private, max-age=…`；`?download=1` 时 `Content-Disposition: attachment; filename="image-{publicId}.{ext}"` |
| `POST /api/images/uploads` | multipart，`≤ max_upload_bytes`，按魔数只接受 PNG / JPEG / WebP（不信任文件名和 `Content-Type`，不接受 SVG）；按 `(user_id, sha256)` 去重，返回 `kind: upload` 的图片（作为画布上的根） |

### 7.3 任务

| 方法与路径 | 说明 |
|---|---|
| `POST /api/images/jobs` | `{ idempotency_key, prompt, model, size, quality, n, source_ref?, canvas_id? }`（没有 `group`，一律使用管理员绑定的分组） → `202` + 任务；同一个幂等键且请求完全相同再次提交 → `200` + 原任务（不再执行），同一个键但参数不同 → `422 IMAGE_INVALID`（`idempotency_key`）；超过每分钟 / 运行中任务数 → `429 IMAGE_BUSY` + `Retry-After`。校验：未绑定分组 → `422 IMAGE_GROUP_NOT_CONFIGURED`；模型在 D1 列表且在绑定的分组内启用、尺寸 / 质量 / `n` 在该模型的配置内、编辑时模型 `supports_edit` 且来源可读、提示词长度、运行中任务数、每分钟任务数、图片总数上限 |
| `GET /api/images/jobs?active=1` | 该用户进行中和最近结束（例如 10 分钟内）的任务，供页面重新加载后恢复幽灵节点 |
| `GET /api/images/jobs/:id` | 轮询（前端 2–5 秒一次，带退避） |
| `POST /api/images/jobs/:id/cancel` | 只能取消 `queued`；`running` 返回 `409` + `code: IMAGE_ALREADY_RUNNING`（D4） |

### 7.4 连线

| 方法与路径 | 说明 |
|---|---|
| `GET /api/images/links?refs=…` | 给定引用（≤ 1,000）相关的全部连线 |
| `POST /api/images/links` | `{ from_ref, to_ref }` → 更新后的目标来源列表；违规 → `422` + `code`（`IMAGE_LINK_SELF` / `_DUPLICATE` / `_CYCLE` / `_LIMIT` / `_UNKNOWN`） |
| `DELETE /api/images/links?from_ref=&to_ref=` | 不存在的连线也视为成功 |

### 7.5 画布

沿用 KuCode Prompt 13.3 的全部路由和语义，路径改为 `/api/images/canvases…`，响应改为 new-api 格式与 snake_case，成员字段 `image_id` 改为 `image_ref`：`GET /canvases`（历史，游标分页，`q`）、`GET /canvases/active`（没有时创建）、`GET /canvases/:id`、`POST /canvases`（Clear canvas，`previous_canvas_id` 冲突检查）、`POST /canvases/:id/activate`、`PATCH /canvases/:id`（重命名，`version` 乐观锁）、`DELETE /canvases/:id`、`POST /canvases/:id/items`、`DELETE /canvases/:id/items/:ref`、`PUT /canvases/:id/positions`。没有 `bootstrapped` 的 `localStorage` 导入。

### 7.6 Usage 联动

- usage-logs 的详情对话框：当该日志的 `request_id` 对应一张生图页图片时显示「查看图片」，链接到 `/images/gallery?image={publicId}`。查找用 `GET /api/images?request_id=`（只查当前用户自己的图片；管理员查看他人日志时不显示该链接）
- 不修改消费日志的写入、字段和计费字段

## 8. 安全与隐私（逐条在每个相关 Prompt 的汇报中说明）

- **提示词是不可信文本**：只作为文本节点渲染；不进入 URL、浏览器存储、控制台、Toast、文件名、`href` / `src` / `style`、服务端日志、错误消息、埋点事件、画布表。URL 中只出现 id（`?image=`、`?edit=`、`?use=`），`q` 是唯一进入 URL 的自由文本
- **图片只通过 `SafeImage` 渲染**：私有图片 `/api/images/{id}/file|thumb` 需要 Bearer 令牌，`<img>` 带不了，所以由 `SafeImage` 经 axios 取 blob、自己创建并 revoke object URL（并发上限、懒加载，403 / 404 显示「图片不可用」）；同站 `/image-samples/[a-z0-9-]+\.webp` 与 `https:` 且主机在 `showcase_hosts` 中的地址用 `<img src>`；其余显示「图片不可用」且不发请求。下载同样走 blob。上传预览的 object URL 是唯一例外（用完 revoke）
- **用户图片私有**：文件接口只给所有者，没有公开分享链接；S3 驱动下浏览器也只访问 new-api 的文件接口（服务端流式转发），不下发预签名地址
- **服务端读取来源图**：用户图片从存储读取；同站示例图从内嵌的前端资源读取；https 模板图只能经现有的 SSRF 防护客户端（`service/protected_fetch_client.go`）获取，限制大小、校验魔数、不跟随到内网的重定向；其他来源 → `source_unsupported`
- **上游结果**：`b64_json` 直接解码；`url` 只经 SSRF 防护客户端下载；解码后校验魔数和尺寸上限；不把上游地址、响应体、渠道信息返回给浏览器
- **防重复计费**：幂等键（参数变化换新键，网络错误重试沿用同一个键）；不自动重试上游；幂等键和任务 id 不进入浏览器存储和控制台
- **S3 密钥只写**：不出现在 `GET /api/option`、响应、日志、错误中
- 限额（提示词长度、`n`、运行中任务数、每分钟任务数、上传大小、图片总数、画布数和成员数）全部以服务端为准，前端的禁用状态只是 UX
- 所有新路由在 `access_token_routes.go` 声明规则；所有写接口走现有 CSRF 约定

## 9. 页面（外观使用已应用的 KuCode 皮肤 token，不新增颜色）

- **`/images`（生图页）**：KuCode Prompt 12 的左右布局（≥ 1024px：左栏 360–380px = 标题、Composer、底部的本期汇总 + `Gallery →`；右栏 = 吸附在导航栏下方、占满视口高度的画布；< 1024px 单栏）；Composer 按自身宽度排版（`ResizeObserver`，≥ 640px 为宽布局）；`Use the API` 区块在两栏下方，使用真实网关地址（现有的 `useGatewayBaseUrl()`）和占位符 API Key
- **`/images/gallery`（图库页）**：KuCode Prompt 11 的结构：`Showcase | My images`（URL key `tab`，只写 `mine`）、网格卡片（图片在上、提示词在下）、详情弹窗（`Edit on canvas` → `/images?edit=`，`Use this prompt` → `/images?use=`，下载、复制提示词、收藏和删除只对自己的图片）
- **画布**：KuCode Prompt 9 / 11 / 13 的全部交互（分层 DAG 布局、平移缩放、拖动节点、端口拖动连线、`Link` 按钮与 `L` 键、连线中点的 `Unlink`、幽灵节点、`Final` 标记、`Remove from canvas`、`Add to canvas`、Clear canvas、History 面板、多标签页提示）；位置保存在服务端（500ms 合并批量保存）。不引入图 / 画布 / 拖拽库
- **管理端**：系统设置中新增「生图」区块（D1 模型列表、上限、Showcase 主机、存储驱动与「测试存储」按钮）；恢复模板管理界面（来自 9bf2770a1 之前的 `features/system-settings/content/image-gen-templates/`），按换肤后的组件重做外观
- 质量要求：375 / 768 / 1280 / 1920 无横向滚动；键盘可完成全部操作；尊重 `prefers-reduced-motion`；图片懒加载且固定宽高比（CLS = 0）；浅色 / 深色主题；7 种语言

## 10. 阶段与 feature（详见 Prompts 文档）

```
P0  开 Stage、确认 §3 默认决定、登记 feature（不写代码）
P1  image-studio-spike            调研：后台执行生图的入口、计费 / 日志 / 断开行为、nginx 超时、各处约定；结论写入 §11
P2  image-studio-storage          后端：设置 + 存储接口（local / s3）+ 魔数校验 + 缩略图
P3  image-studio-library          后端：user_images、image_links、上传、图库接口、文件接口
P4  image-studio-canvases         后端：画布三表与 §7.5 接口
P5  image-studio-jobs             后端：image_jobs、后台执行、结果入库、连线与画布写入（计费门槛）
P6  image-studio-showcase         后端：模板新列、12 张种子、导航模块、站点地图、保留命名空间
P7  image-studio-web-foundation   前端：路由、feature 骨架、api 与 hooks、纯函数移植与测试、SafeImage、访问状态
P8  image-studio-admin-ui         前端：生图设置区块、模板管理界面
P9  image-studio-gallery          前端：/images/gallery
P10 image-studio-composer         前端：/images 左栏、任务提交与轮询、API 片段
P11 image-studio-canvas           前端：画布、连线、位置、意图参数
P12 image-studio-canvas-history   前端：Clear canvas、History、多标签页
P13 image-studio-integrations     前端：Usage 联动、埋点、旧路由重定向、页脚
P14 验收                          全量回归与发布清单
```

粗略工作量：后端 6 次会话、前端 7 次、调研与验收各 1 次，约 15 次会话；P5 与 P11 风险最高。

## 11. 调研结论（P1 填写）

状态：P1 调研完成（2026-12-02）。每条为「结论 / 依据 / 影响」。「实验」指在仓库之外的临时 worktree（基于 `9fe63c982`）里写的一次性测试，已随 worktree 删除；它只用 SQLite 内存库和 `httptest` 假上游，没有调用任何真实供应商。

### 11.0 总结

- **方案成立，不需要改动 relay / 分发 / 计费代码。** 后台生图用「进程内私有 gin 引擎」：与 `/v1/images/generations`、`/v1/images/edits` 的生产中间件链完全相同，只把 `TokenAuth` 换成一个从请求 `context.Value` 读取调用者的内部鉴权中间件。实验已验证：分发、预扣 / 结算 / 退款、消费日志、浏览器断开后继续完成、额度不足、上游拒绝后退款（见 11.1）。
- **三处与方案原文不符，需要在后续 Prompt 中修正**：① 浏览器的 `<img>` 带不了 Bearer 令牌，私有图片必须经 axios 取 blob 再显示（11.7-k）；② S3 密钥的键名 `s3_secret_access_key` 不会被 `GET /api/option` 过滤，必须改名（11.7-g）；③ 后端 `GetHeaderNavAccess` 对没有配置的模块默认「开启」，D7 的「默认关闭」要显式处理（11.7-m）。

### 11.1 后台生图入口（P5 的核心）

- **结论**：采用方案 A 的改进版「私有引擎」。在 `router` 包新增一个只在进程内使用、永不监听端口的 `*gin.Engine`，注册 `POST /v1/images/generations` 和 `POST /v1/images/edits`，中间件链为：`PanicRecover → RequestId → I18n → RouteTag("relay") → BodyStorageCleanup → SystemPerformanceCheck → ImageStudioInternalAuth → RouteTaskPluginEndpoint → PrepareTaskPluginEndpoint → Distribute → 末尾处理器`，末尾处理器与生产完全一致：`controller.RelayTaskPluginEndpoint(c, func(c){ controller.Relay(c, types.RelayFormatOpenAIImage) })`。这一条链同时覆盖两条路径：插件认领的模型走 `serveTaskPluginImageProtocol`（宿主协议 `openai_image`），未认领的模型回落到 `Relay`。调用方式：在 goroutine 里用 `httptest.NewRequest(...).WithContext(ctx)` 构造请求，`ctx` 来自 `context.Background()`（加超时 `job_timeout_seconds`），不继承浏览器请求，因此浏览器断开、关页面都不会取消上游调用；用 `httptest.NewRecorder` 取响应体。
- **内部鉴权中间件（`ImageStudioInternalAuth`）要做的事**，与 `TokenAuth` + `Playground` 对齐：从 `c.Request.Context().Value(<包内私有 key 类型>)` 取 `{userID, group}`（私有 key 类型保证外部代码无法伪造；引擎不监听端口，没有网络入口）；`model.GetUserCache(userID)`，用户状态必须启用；校验 `service.GetUserUsableGroups(user.Group)` 含该分组且 `ratio_setting.ContainsGroupRatio`（`auto` 例外，同 `TokenAuth`）；`userCache.WriteContext(c)`；`c.Set("id", …)`；`common.SetContextKey(c, constant.ContextKeyUsingGroup, group)`；用 `&model.Token{UserId, Name: "image-studio-"+group, Group: group, UnlimitedQuota: true}` 调 `middleware.SetupContextForToken`。实验里这样做后分发选路、令牌组、模型限制检查都正常。另外：把提交时的客户端 IP 写进合成请求的 `RemoteAddr`（用户开启「记录 IP」时消费日志才记录真实 IP，否则会记成 `192.0.2.1`），并把 `Accept-Language` 带上。
- **为什么 `UnlimitedQuota: true`**：Playground 靠 `IsPlayground`（路径前缀 `/pg`）跳过令牌额度的预扣和结算；私有引擎的路径必须是 `/v1/images/...`（`RouteTaskPluginEndpoint` 用精确路径查插件端点），`IsPlayground` 为 false，会走真实的令牌额度逻辑。临时令牌 `Id = 0`、`UnlimitedQuota = true` 时，`TryReserveTokenQuota` / `DecreaseTokenQuota` 对 `id = 0` 只做无匹配行的 `UPDATE`（以及 Redis 开启时对不存在的哈希的守卫式增量），不报错也不会改动任何真实令牌。实验验证消费日志里 `token_id = 0`、`token_name = image-studio-default`，`tokens` 表无 `id = 0` 行。**这是已知的、无害的副作用，需在 P5 的代码注释中写明；Redis 开启的路径只读了代码，没有运行实验。**
- **方案 B（进程内对自身发 HTTP 请求）被否决**：需要一个真实的 `sk-` 令牌（要么给每个用户建隐藏令牌，污染令牌列表；要么用一个全局内部令牌，一旦泄漏就是后门），要走 TCP 和 nginx，多一层超时；而私有引擎没有任何网络入口。
- **方案 A 原版（直接 `gin.CreateTestContext` 再手动调中间件函数）被否决**：`RouteTaskPluginEndpoint` / `Distribute` 之间通过 `c.Set` 传递大量状态，手工拼装容易漏；用一个真实的引擎跑同一条链最不容易漂移。需要在测试里断言「私有引擎的链 = 生产的链除鉴权外一致」（例如两边都用同一个函数生成处理器列表：见下条）。
- **对上游文件的最小改动**：`router/task-plugin-protocol-router.go:37` 的 `openai_image.*` 处理器链是内联写的。推荐把这个 case 抽成 `func openAIImageProtocolHandlers(auth gin.HandlerFunc) []gin.HandlerFunc`（生产传 `middleware.TokenAuth()`，私有引擎传内部鉴权），这样链不会漂移；若要零改动上游文件，则在新文件里复制这 6 个中间件并加一个测试比对。其余代码全部放在新文件（`router/image_studio_engine.go`、`middleware/image_studio_auth.go`、`service/image_studio_runner.go`）。
- **实验结果**（SQLite 内存库，OpenAI 类型渠道 + 假上游 + 每张 0.04 的按次计价）：
  1. 生成：上游耗时 300ms，请求发出 50ms 后取消「浏览器」上下文，请求仍完成，HTTP 200，`n = 2` 的结果按 2 张计费（quota 40000），钱包恰好减少该值，消费日志行 `request_id` 与引擎里的 `X-Oneapi-Request-Id` 一致，日志内容只有 `Size / Quality / Image count`，不含提示词。
  2. 编辑：`multipart/form-data`（`image` 文件 + `prompt`），上游收到 `/v1/images/edits` 的 multipart，计费正常；上游返回 2 张而请求 `n = 1` 时按 2 张结算（计费规则「按上游载荷计数」生效）。
  3. 额度为 0：直接 403，`error.code = "insufficient_user_quota"`，上游一次都没有被调用。
  4. 钱包余额较少（不触发「信任额度」旁路，真实预扣）：预扣 + 结算后钱包减少量等于消费日志 `quota`。
  5. 上游返回 400 `moderation_blocked`：HTTP 400，错误体原样带 `code`，钱包不变（已退款），没有消费日志。
  6. 未带调用者上下文直接请求私有引擎：401。
- **依据**：`controller/playground.go:22-99`（会话 + 临时令牌 + `Relay`，临时令牌在 `:91`）；`router/relay-router.go:64-78`（`/pg` 路由 `UserAuth + Distribute`）；`router/task-plugin-protocol-router.go:13-46`（宿主协议注册表与处理器链）；`controller/relay.go:491`（`RelayTaskPluginEndpoint` 无插件认领时调用 fallback）；`middleware/task_plugin.go:520,757`；`middleware/distributor.go:34`；`middleware/auth.go:534,684`（`TokenAuth`、`SetupContextForToken`）；`relay/common/relay_info.go:677`（`IsPlayground` 由路径 `/pg` 决定）；`service/quota.go:408-428`、`model/quota_reserve.go:202`。
- **影响**：P5 照此实现 `ImageStudioInternalAuth` + 私有引擎 + runner；P5 的测试要覆盖：浏览器上下文取消后仍完成、额度不足、上游拒绝退款、`edits` multipart、幂等重复提交只调用一次上游、私有引擎无调用者上下文时 401。需要在 P5 的提示里加入「对 `router/task-plugin-protocol-router.go` 做最小重构」的授权。**插件认领的任务路径（宿主协议 `openai_image`）没有在实验中运行**，只做了代码阅读（`controller/plugin_protocol_image.go:31-188`）并复用同一条链；P5 需要在 `plugins/` 的现有 Ali 图片测试夹具上补一条经过私有引擎的用例，若夹具不可复用，则在汇报中如实标注为缺口。

### 11.2 `request_id`、`quota` 的取得与多节点

- **结论**：`request_id`：私有引擎里的 `RequestId` 中间件生成，runner 在 `c.Next()` 之后从 `c.GetString(common.RequestIdKey)` 读出（实验：与消费日志行一致）。`quota`：`model.RecordConsumeLog` 在写库之前就把 `*RecordConsumeLogParams` 放进 `c`（`constant.ContextKeyConsumeLog`），**即使 `LogConsumeEnabled` 关闭也会放**，runner 在链末尾用 `common.GetContextKeyType[*model.RecordConsumeLogParams](c, constant.ContextKeyConsumeLog)` 读取 `Quota`，不需要查日志库（日志库可能是独立库或 ClickHouse）。读不到（例如未产生消费日志）时 `quota = null`，界面显示「—」，不是 0。
- **限制 1（插件认领的模型）**：任务计费在提交时写一条消费日志（请求 id 正确），之后由轮询结算差额，差额日志用新的请求 id（`model/log.go:430` 的 `RecordTaskBillingLog` → `createLog` 生成新 id），因此 `job.quota` 对这类模型是「提交时的扣费」，可能与最终结算有差额；以「使用日志」页为准。P5 在界面上不要把该值称为「最终费用」，可称「本次费用」并在详情里注明。
- **限制 2（`LogConsumeEnabled = false`）**：没有日志行，Usage 联动（P13）找不到图片，需降级为不显示「查看图片」。
- **多节点**：任务在接收 `POST /api/images/jobs` 的节点上执行；状态只放数据库，`GET /api/images/jobs/:id` 任一节点都能回答。`image_jobs` 增加 `node_name`（`common.NodeName`）和 `heartbeat_at`（runner 每 10–15 秒更新，秒）。**不要「进程启动时把所有 running 标为失败」**（会杀掉别的节点正在跑的任务）；改为定时清理：`status = running` 且 `heartbeat_at < now - (job_timeout_seconds + 60)` 的任务标记 `failed/interrupted`。清理器可以注册为现有 `SystemTask` 处理器，借用其租约避免多节点重复执行（先例：`service/system_task.go:80` 的 `logCleanupHandler`，`model/system_task.go:365` 的 `ClaimSystemTask`）。本地存储驱动在多节点下文件只在写入节点可见，P2 的设置页必须提示：多节点必须用 S3 驱动或共享卷。
- **优雅退出**：`main.go:264` 的 `srv.Shutdown` 只等待 HTTP 处理器，不等待 runner 的 goroutine；runner 用一个包级 `sync.WaitGroup` 登记，P5 在 `main.go` 的 `StopAnalyticsWriter` 旁加一行等待（受 `SHUTDOWN_TIMEOUT_SECONDS` 限制），超时则剩下的任务由清理器标记 `interrupted`。
- **影响**：P5 的 `image_jobs` 增加 `node_name`、`heartbeat_at`；P5 的验收增加「清理器只处理心跳超时的任务」；P2 的设置页文案增加多节点提示。

### 11.3 计费行为（只读 `.agents/rules/billing.md` 与代码）

- **结论**：
  1. **上游已返回但我们保存失败**：此时 `Relay` 已完成结算（`ImageHelper` 在 `relay/image_handler.go:259` 调 `PostTextConsumeQuota` 后才把响应交回给我们），**已计费，没有自动退款路径**。我们不得为此调用任何退款代码。缓解：runner 收到响应后第一步就把原始图片字节落盘（存储写入失败重试最多 3 次），任务标记 `failed/storage_error` 并保留 `request_id`、`quota`，界面如实说明「已扣费」，管理员可通过使用日志核对；P5 需要在汇报里明确这一点。
  2. **浏览器断开**：不影响。runner 的上下文与浏览器请求无关（实验 1），上游调用继续，结果保存并计费。这是 D4 的「取消只是不再等待」的依据。生产路径上直接调用 `/v1/images/*` 时，客户端断开会取消上游请求（`relay/channel/api_request.go:646` 用 `c.Request.Context()`）并触发 `RefundFailedRequestBilling`（`relay/request_billing.go:58`，退款在 `service/billing_session.go:112` 的 `gopool.Go` 中异步进行）；我们的 runner 只在 `job_timeout_seconds` 到期时会走这条路径，此时预扣会退回，但上游可能已经出图并向渠道计费（与 D4 一致：不保证不计费）。
  3. **进程在请求中途重启**：预扣（若用户余额低于「信任额度」阈值才会真实预扣，`service/billing_session.go:329-361`；钱包余额高于 `TrustQuotaUSD`（默认 10 美元，`setting/operation_setting/quota_setting.go:22`）的用户走「信任旁路」，不预扣）不会被退回，也不会有消费日志；仓库里没有找到钱包预扣的孤儿对账逻辑（grep `orphan|reconcil` 无相关结果）。这是现有 relay 对所有请求的同一行为，不是本功能新引入的。清理器把该任务标记 `failed/interrupted`，界面文案不得声称「未扣费」，应写「请在使用日志中核对」。
- **依据**：`relay/image_handler.go:32-261`；`relay/request_billing.go:21-67`；`service/billing_session.go:88-129,208-262`；`model/log.go:340-343`；`.agents/rules/billing.md`（图片数量按上游载荷计数）。
- **影响**：P5 的失败原因枚举保持不变，但 `interrupted`、`storage_error` 的界面文案要写明「可能已扣费」；P5 不修改任何计费代码。

### 11.4 上游响应形态与 URL 下载

- **结论**：两种都会出现。OpenAI 兼容渠道的响应原样透传（`relay/channel/openai/relay_image.go:23-48`），按 OpenAI 的行为，`gpt-image-*` 返回 `b64_json`，旧模型默认返回 `url`（这一点来自 OpenAI 的 API 行为，不是仓库代码）；宿主协议（插件）路径只有在请求带 `response_format: "b64_json"` 时才由宿主内联（`controller/plugin_protocol_image.go:163`），否则返回插件渲染的上游 URL。**请求里不要发送 `response_format`**（新的 `gpt-image-*` 会拒绝这个参数），两种形态都要处理：`b64_json` 直接解码；`url` 用 `service.GetImageFromUrl`（`service/image.go:69`，内部走 `DoDownloadRequest` → 受 SSRF 防护的客户端，`service/download.go:52`；限制大小 `constant.MaxFileDownloadMB`，校验 `Content-Type`）。该客户端遵循管理员的「获取设置」（`EnableSSRFProtection` 关闭时不防护）；如果启用了 Worker，则经 Worker 下载。解码 / 下载后仍要自行校验魔数、宽高上限、大小上限。
- **计费计数**：请求 `n` 先在我们这边按 D1 的 `max_n`（≤ `dto.MaxImageN` = 128，且设置里限制 1–4）校验；上游实际返回的张数以 `openaiImageResponseCount` 为准（`relay/channel/openai/relay_image.go:56-72`），所以返回张数可能不等于 `n`（实验 2），入库按返回张数。
- **影响**：P2 的 `StoredImage` 校验、P5 的结果解码都按「两种形态」写，测试夹具两种都要有；`url` 形态必须只走 `service.GetImageFromUrl`，不得自己 `http.Get`。

### 11.5 生产 nginx 超时

- **结论**：未在开发中核实，列入发布清单（P14）：核对 `/etc/nginx/snippets/kucode-proxy.conf` 与站点配置的 `proxy_read_timeout` / `proxy_send_timeout` / `client_max_body_size`。
- **影响**：D3 的「后台执行 + 轮询」设计不依赖该值（`POST /api/images/jobs` 几秒内返回 `202`）；`max_upload_bytes` 的默认值 10 MB 要在 P14 与 `client_max_body_size` 对照，nginx 默认只有 1 MB，若未调大，上传会被中继拒绝。

### 11.6 消费日志是否记录图片请求内容

- **结论**：不记录提示词。图片消费日志内容只有 `Size / Quality / Image count`（`relay/image_handler.go:247-256`）；`other` 里是价格、分组、渠道、请求路径（实验中检查了 `content` 与 `other` 均不含提示词）。会让提示词落到日志 / 磁盘的开关，均为管理员的全局设置，**我们的代码不得依赖也不得额外记录**：
  1. 环境变量 `DEBUG=true`（`common.DebugEnabled`）：`relay/image_handler.go` 的 `logger.LogDebug(c, "image request body: %s", …)` 会把请求体写进服务端日志；
  2. 错误日志（`ERROR_LOG_ENABLED`，`service/relay_error.go:84`、`model/log.go:279`）：记录的是错误消息，上游的错误消息偶尔会复述提示词片段；
  3. 请求插件（`request_plugin_setting` 的实例，如 `content-moderation`、`request-redact`）的报告钩子会收到请求；
  4. 渠道透传请求体（`PassThroughRequestEnabled`）只是转发，不记录。
- **影响**：P5 的 runner 不得把请求体、上游错误消息原文写入 `image_jobs.failure_reason` 以外的任何字段，也不得写进日志；对上游错误只映射成固定枚举。P14 的发布清单提醒管理员：开启 `DEBUG` 会把提示词写进日志。

### 11.7 约定核实

- **(a) 时间单位 = 秒。** 占主导：`common.GetTimestamp()` 返回 `time.Now().Unix()`（`common/utils.go:239`），`autoCreateTime` 的 `int64`（`model/image_generation.go:33`、`model/audit_log.go:32`、`model/task.go:53`、`model/log.go:61`）。毫秒只用于缓存过期字段（`model/token_cache.go:91`）。**新表一律 `int64` 秒**，同一秒内的排序靠 `(created_at, id)`，游标同时编码两者。**影响**：P3 / P4 / P5 统一；方案 §6 的「毫秒或秒」改为秒。
- **(b) 机器可读错误码约定。** 先例：`common.ApiErrorStatus(c, status, common.NewMessage(key, params...), gin.H{"code": CODE})`（`common/gin.go:285`，`controller/access_token.go:47`，`controller/secure_verification.go:135`）；`code` 是**大写下划线**（`ACCESS_TOKEN_LIMIT`、`AUTH_SESSION_NOT_FOUND`），位于响应顶层，与 `success`、`message` 同级；前端 `getServerErrorMessageKey` 已按 `response.data.code` 读取（`web/src/lib/server-error-message.ts:113`）。注意 `common.ApiErrorT` / `ApiError` 默认返回 **HTTP 200** + `success:false`（`common/gin.go:279`），需要分支处理的错误必须用 `ApiErrorStatus` 带 4xx，axios 才会抛出并带上 `response.data.code`。**本 Stage 统一**：`message` 用英文 key（`common.NewMessage`，前端翻译），`code` 用 `IMAGE_` 前缀的大写下划线：`IMAGE_QUOTA_INSUFFICIENT`（403）、`IMAGE_CONFLICT`（409）、`IMAGE_CANVAS_FULL`、`IMAGE_CANVAS_LIMIT`（422）、`IMAGE_ALREADY_RUNNING`（409）、`IMAGE_BUSY`（429，另带 `Retry-After`）、`IMAGE_LINK_SELF` / `_DUPLICATE` / `_CYCLE` / `_LIMIT` / `_UNKNOWN`（422）、`IMAGE_NOT_FOUND`（404）、`IMAGE_MODULE_DISABLED`（403）。**任务的 `failure_reason`**（`content_policy` 等小写枚举）是数据字段，不是错误码，保持不变。**影响**：方案 §4 C4 与 §7 中写作小写的 `code`（`already_running`、`quota_insufficient`、`self/duplicate/…`）改为上述写法；P3–P5 的控制器统一使用；每个新 message key 要在 7 个前端语言文件里补齐（后端链不改 locale 文件，汇报新增 key，前端链补）。
- **(c) CSRF / 访问令牌规则 / 限流。** 控制台 API 用 `Authorization: Bearer <会话访问令牌>`（`middleware/auth.go:194-231`），刷新用的 Cookie 是 `SameSite=Strict`、路径 `/api/user/auth`（`service/auth_session.go:333`），所以 `/api/images/*` 没有需要的 CSRF 令牌；`New-Api-User` 头后端不再使用。每个 `/api/*` 路由必须在 `middleware/access_token_routes.go` 声明一次（`accessTokenSessionRule` / `accessTokenAnyRule` / `accessTokenScopeRule`），`router/access_token_scope_test.go:118` 的 `TestAccessTokenRouteRulesCoverEveryDashboardRoute` 会在漏声明或多声明时失败；公开路由要么声明 `accessTokenAnyRule`（如 `GET /api/pricing`），要么加入该测试的 `accessTokenExemptRoutes`（`:26-82`，现有的 `/api/image-generation/*` 在其中）。键格式为 `"METHOD /api/images/:id/file"`（gin 完整路径）。限流：`middleware.UserCriticalRateLimit(scope)`、`UploadRateLimit()`、`DownloadRateLimit()`（`middleware/rate-limit.go:197,212,208`）的参数来自环境配置，是固定值；**`jobs_per_minute_per_user` 是管理员设置，不能用这些固定工厂（`userRateLimitFactory` 未导出且参数在构造时固定）**，改为在创建任务的事务里数最近 60 秒该用户的任务数（多节点安全，设置改动即时生效）；上传和图片文件下载用现有的 `UploadRateLimit` / `DownloadRateLimit`。**影响**：方案 §4 C3 的「v1 全部 `accessTokenSessionRule`」成立；P3–P5 各自在路由注册的同一提交里声明规则并跑该测试。
- **(d) 图片文件默认存放位置。** SQLite 默认 `one-api.db`（相对工作目录，`common/database.go:66`），Docker 镜像 `WORKDIR /data`（`Dockerfile:41`），`docker-compose.yml:29` 挂载 `./data:/data`，日志 `--log-dir ./logs`（`common/init.go:22`）。**结论**：`local_dir` 默认值为相对路径 `image-studio`，启动时解析为 `<工作目录>/image-studio`：Docker 里是 `/data/image-studio`（已在持久卷中），开发时是仓库根目录下的 `image-studio/`；P2 在 `.gitignore` 加 `/image-studio/`。不要用 `data/image-studio`（Docker 里会变成 `/data/data/image-studio`）。S3 键与本地文件的相对键相同：`{user_id}/{yyyymm}/{random}.{ext}`，**不含提示词和用户名**。生产 `/opt/new-api-deploy` 的实际挂载未在开发中核实，列入发布清单（确认 `/data` 为持久卷）。
- **(e) 前端如何读会话用户并判断「明显没有额度」。** 用 `useAuthStore((s) => s.auth.user)`（选择器订阅，`web/src/stores/auth-store.ts`），`AuthUser` 有 `quota`（钱包剩余额度，整数额度单位）、`group`、`role`。规则：`user == null` → `signed_out`；`bootstrapState !== 'complete'` → `loading`；`user.quota > 0` → `ok`；否则查 `GET /api/subscription/self`（`web/src/features/subscriptions/api.ts:211`，`subscriptions` 为生效中的订阅，每项 `subscription.amount_total - amount_used > 0`，或 `amount_total === 0`（0 表示不限，`model/subscription.go:193`）视为有额度），有则 `ok`，无则 `no_credits`；该查询失败时按 `ok`（失败即放行，由服务端判断）。这只是体验层门槛：服务端预扣失败时 relay 返回 `error.code = "insufficient_user_quota"`（HTTP 403，`relaykit/types/error.go:89`，订阅不足同码），runner 映射为 `failure_reason = quota_insufficient`，接口层返回 `IMAGE_QUOTA_INSUFFICIENT`。任务结束后要刷新用户 store 的 `quota`（`getSelf`）。**影响**：P7 的 `imageAccess({ loading, signedIn, hasQuota })`；`hasQuota` 的来源如上。
- **(f) 公开页面的布局 / 路由模板。** 抄 `/pricing`、`/rankings`：路由文件 `web/src/routes/pricing/index.tsx`（`createFileRoute('/pricing/')`，`beforeLoad` 里 `getModuleAccessForGuard(context.queryClient, 'pricing')`，未开启 → `redirect({ to: '/' })`，要求登录且未登录 → `/sign-in?redirect=`），页面组件包在 `PublicLayout`（`@/components/layout`，`web/src/features/pricing/index.tsx:22,180`，可传 `showMainContainer={false}`）。`/images` 与 `/images/gallery` 同样写成 `web/src/routes/images/index.tsx`、`web/src/routes/images/gallery.tsx`，模块名 `images`。
- **(g) 设置写法与敏感键过滤。** 先例 `setting/operation_setting/analytics_setting.go`：结构体 + `config.GlobalConfig.Register("image_studio_setting", &setting)`，选项键 `image_studio_setting.<json 字段名>`，切片 / 结构体字段以 JSON 字符串存储（`setting/config/config.go:249-264`），逐项校验写在 `model/option.go:309` 的 `validateOptionValue` 里。**敏感键过滤的缺陷**：`controller/option.go:93-99` 只过滤后缀 `Token`、`Secret`、`Key`、`secret`、`api_key`、`private_key`，**区分大小写**；方案 §6.6 的 `image_studio_setting.s3_secret_access_key` 以小写 `key` 结尾，**不会被过滤，会通过 `GET /api/option` 泄漏给所有管理员**。**结论**：S3 密钥的 JSON 字段名改为 `s3_secret`（后缀 `secret`，被过滤）；`s3_access_key_id`（后缀 `id`）会被返回，它是标识符不是密钥，可以接受；前端写入只用 `PUT /api/option`，读取「是否已配置」用一个管理员接口返回 `s3_secret_configured` 布尔（路径由 P2 定）。P2 必须加测试证明 `GET /api/option` 的响应里没有 `s3_secret`。
- **(h) 内嵌前端资源的读取。** `main.go:45` 用 `//go:embed web/dist` 得到 `buildFS`（`package main` 内，其他包拿不到）；`router.SetRouter` 通过 `WebAssets{BuildFS}` 接收，并经 `common.EmbedFolder(fsEmbed, "web/dist")`（`common/embed-file-system.go:35`）得到 `static.ServeFileSystem`。**结论**：在 `main.go` 里加两行，把 `fs.Sub(buildFS, "web/dist")` 注入新包函数 `service.SetImageSampleFS(fs.FS)`；服务端读取 `/image-samples/{name}.webp` 时只接受正则 `^/image-samples/[a-z0-9-]+\.webp$`，用 `fs.ReadFile`。`web/dist` 必须已构建才能 `go build`（现有约束，开发机上存在）。
- **(i) AutoMigrate、`commonGroupCol`、`lockForUpdate`。** 新模型加到 `model/main.go:348` 起的 `DB.AutoMigrate(...)` 列表（已含 `&ImageGenerationTemplate{}`，`:385`）；新增列用同一列表即可（SQLite 加列走 `ALTER TABLE ADD COLUMN`）。`group` 是保留字：GORM 条件里用 `commonGroupCol`（`model/main.go:22,46,51`），或 `Where(&Model{Group: x})` 让 GORM 自己引用；新表里的 `group` 列建议命名为 `using_group`，避免所有原生 SQL 的转义问题。行锁用 `lockForUpdate(tx)`（`model/locking.go:20`，SQLite 自动跳过）。
- **(j) 前端分组与模型。** Playground 用 `GET /api/user/self/groups`（`web/src/lib/api.ts:65`，`Record<group,{desc,ratio}>`）和 `GET /api/user/models?group=`（`web/src/features/playground/api.ts:63`，`controller/user.go:680`）。后端对应函数：`service.GetUserUsableGroups(user.Group)`、`service.GetGroupsEnabledModels(groups)`；`group = "auto"` 用 `service.GetUserAutoGroup`。D1 的「列表 ∩ 分组可用」在服务端用这两个函数做，前端复用同样的两个接口。网关地址：`useGatewayBaseUrl()`（`web/src/hooks/use-gateway-base-url.ts:50`）。Usage 详情对话框：`web/src/features/usage-logs/components/dialogs/details-dialog.tsx`（P13）。
- **(k) 私有图片不能直接用 `<img src>`。** 控制台鉴权只认 `Authorization` 头，没有 Cookie 鉴权路径；`<img>` 请求带不了 Bearer。仓库里已有同样的处理：`web/src/features/task-plugins/components/plugin-icon.tsx:36-63` 经 `api.get(url, { responseType: 'blob' })` 取回再 `URL.createObjectURL`，卸载时 `revokeObjectURL`。**结论**：用户私有图片（`/api/images/:id/file|thumb`）由 `SafeImage` 通过 react-query + axios 取 blob 显示（缩略图 `staleTime` 5 分钟、`IntersectionObserver` 懒加载、`skipErrorHandler`、卸载时 revoke）；方案 §8 中「同站 `/api/images/...` 路径可直接渲染」改为「由 `SafeImage` 取 blob 渲染，blob URL 只能由 `SafeImage` 自己创建」；示例图（`/image-samples/*.webp`、`showcase_hosts` 的 https 地址）仍可直接用 `<img src>`。下载按钮同样走 blob（`?download=1` 由 axios 取 blob 再触发保存）。**影响**：P7 的 `SafeImage` 设计、P9 / P11 的缩略图加载、P3 的 `Cache-Control: private, max-age=…` 仍有效（浏览器 HTTP 缓存对 XHR 同样生效）；`SafeImage` 的单元测试要覆盖：并发上限、卸载 revoke、403 / 404 显示「图片不可用」。
- **(l) 文件路由的压缩。** `/api` 分组全局挂了 `gzip.Gzip(DefaultCompression)`（`router/api-router.go:20`）；图片已压缩，再 gzip 是浪费 CPU。P3 需验证文件路由的响应没有被压缩（给 `Content-Encoding: identity` 或把路由注册在 gzip 之外的路径，如 `gzip.WithExcludedPathsRegexs`），并写测试。
- **(m) 导航模块 `images`。** 后端 `common.GetHeaderNavAccess(module)`（`common/header_nav.go:10-28`）对**没有配置的模块默认 `Enabled: true`**；前端 `DEFAULT_HEADER_NAV_MODULES`（`web/src/lib/nav-modules.ts`）和 `maintenance/config.ts` 也是逐模块硬编码（`pricing`、`rankings` 有专门分支，类型 `HeaderNavModule = 'rankings' | 'pricing'`）。要让 `images` 默认关闭（D7）：后端在 `GetHeaderNavAccess` 为 `images` 单独给 `fallback = {Enabled:false}`（并加测试），前端三处（`nav-modules.ts` 的类型 / 默认值 / 解析分支，`maintenance/config.ts`，`use-top-nav-links.ts`）都要加 `images`，否则管理员保存导航配置时会丢掉或误开该模块。API 保护用现有 `middleware.HeaderNavModuleAuth("images")`（`middleware/header_nav.go:11`：关闭 → 403 JSON，要求登录 → `UserAuth`，否则 `TryUserAuth`）；它的 403 响应与方案 §7.1 的「模块关闭时 404」不同，二选一：沿用 403（推荐，零新代码）。`/api/status` 的 `HeaderNavModules` 字段（`controller/misc.go:116`）自然带出新模块。
- **(n) SEO 与保留命名空间。** 站点地图是 `controller/seo.go:13` 的静态列表，保留命名空间是 `pkg/jsplugin/routing.go:455` 的字符串列表；加 `/images`（模块公开时才进站点地图：用 `common.IsHeaderNavModulePubliclyVisible("images")` 在 `SitemapXML` 里动态追加）。`web/src/lib/seo.ts` 同步。
- **(o) Showcase 接口。** 公开列表只返回 `prompt_excerpt`（前 120 个字符，`model/image_generation.go:89-99`），完整提示词只在详情接口里。图库卡片要显示「图片下方的提示词」，列表接口响应应增加 `prompt`（P6 评估：模板提示词本来就是公开内容，列表直接返回完整 `prompt` 并保留 `prompt_excerpt` 即可，不破坏旧字段）。`/api/images?refs=tpl_…` 返回模板的图片视图时同样用完整 `prompt`。

### 11.8 已删除的模板管理前端能否恢复（(g) 的答案）

- **结论：能，代价小。** 从 `9bf2770a1^` 取出 `web/src/features/system-settings/content/image-gen-templates/` 下 9 个文件（`api.ts`、`types.ts`、`image-gen-templates-section.tsx`、`components/{image-gen-template-form-dialog,image-gen-template-table}.tsx`、`hooks/{use-image-gen-templates,use-image-gen-template-mutations,use-image-gen-template-io}.ts`、`lib/io.ts`）放回当前代码（在干净的临时 worktree 里实测）：`tsgo -p tsconfig.app.json --noEmit` 通过（0 个错误，它们引用的 `@/components/ui/*`、`confirm-dialog`、`status-badge`、`@/lib/api`、`../../components/settings-section` 在当前代码里都存在）；7 个语言文件已含这些文件用到的 54 个文案 key，缺 `Prompt is required`、`Title is required` 两个；`oxlint` 报 2 个错误（`form-dialog.tsx:342` 数组下标作 key，`:379` 嵌套三元）需要改。`/image-generation` 页面本身（`features/image-generation/`、`routes/image-generation/`）不恢复。
- **还要做**：在 `content/section-registry.tsx` 的 `CONTENT_SECTIONS` 里把 `{ id: 'image-gen-templates', titleKey: 'Image Gen Templates', build: () => <ImageGenTemplatesSection /> }` 加回去（`9bf2770a1^` 版本的第 125-135 行）；表单增加 §6.5 的新字段（`width`、`height`、`thumb_url`、`model`）；`image_url` / `thumb_url` 在前端也按 C13 校验（同站路径或 https）；这些文件是换肤之前写的，P8 要按当前 token 检查外观（没有硬编码调色板类名，实测 grep 为空）。后端管理接口 `/api/admin/image-generation/*` 仍在，且已在 `access_token_routes.go:369-375` 声明为 `accessTokenSessionRule`。
- **影响**：P8 的工作量比方案估计的小；P8 的提示要明确「先 `git show 9bf2770a1^:<path>` 恢复，再改」。

### 11.9 对 P2–P13 的调整清单（只列，未改 Prompts 文档）

- **P2**：S3 密钥键名改 `s3_secret` 并加「GET /api/option 不含该键」测试（11.7-g）；S3 驱动不要新增 `aws-sdk-go-v2/service/s3` 依赖：`go.mod` 只有 `aws-sdk-go-v2` 核心、`credentials`、`bedrockruntime`；核心模块自带 `aws/signer/v4`（`relay/channel/aws/mantle.go:20` 已在用），用它对 S3 兼容端点的 `PUT/GET/DELETE/HEAD Object` 签名，请求走 SSRF 防护客户端（管理员配置的 endpoint 也要校验）；若坚持引入官方 S3 SDK，需要所有者批准新增依赖并跑全量 `go mod` 验证；`local_dir` 默认 `image-studio`（11.7-d）；多节点提示；`SetImageSampleFS`（11.7-h）。
- **P3**：时间用秒；`group` 列命名 `using_group`；文件路由避开 gzip（11.7-l）；声明访问令牌规则并跑覆盖测试；错误码用 `IMAGE_*` 与 `ApiErrorStatus`（11.7-b）；`request_id` 查询仅限自己的图片。
- **P4**：画布并发 `lockForUpdate`；时间用秒；错误码同上。
- **P5**：私有引擎 + `ImageStudioInternalAuth` + runner（11.1）；对 `router/task-plugin-protocol-router.go` 做最小重构并加测试比对链；`image_jobs` 增加 `node_name`、`heartbeat_at`；清理器用 `SystemTask` 租约，不在启动时一刀切；`WaitGroup` 与优雅退出；`jobs_per_minute_per_user` 用数据库计数；请求里不发 `response_format`；两种结果形态；失败文案写「可能已扣费」；`quota` 取自 `ContextKeyConsumeLog`，插件任务的值是提交时扣费；上游错误只映射枚举，不落提示词。
- **P6**：`GetHeaderNavAccess` 为 `images` 默认关闭（11.7-m）；站点地图动态追加；保留命名空间加 `/images`；列表接口增加完整 `prompt`（11.7-o）。
- **P7**：`SafeImage` 经 axios 取 blob（11.7-k），更新方案 §8 的规则表述；`imageAccess` 用 11.7-e 的字段；错误码映射表按 11.7-b；`nav-modules.ts` 等前端三处加 `images`。
- **P8**：按 11.8 恢复模板管理前端；系统设置「生图」区块的 S3 密钥输入框为只写（placeholder 显示「已配置」）。
- **P9 / P10 / P11**：缩略图加载并发上限与懒加载；下载走 blob；`Cancel` 文案按 D4。
- **P12**：无需调整。
- **P13**：Usage 联动在 `LogConsumeEnabled = false` 或管理员查看他人日志时不显示「查看图片」；`details-dialog.tsx` 为入口。
- **P14**：发布清单加入：nginx 超时与 `client_max_body_size`（11.5）、生产数据卷是否挂载 `/data`（11.7-d）、`DEBUG` 会记录提示词（11.6）、多节点必须用 S3 或共享卷。

### 11.10 实验记录与未验证项

- 实验环境：干净 worktree（`9fe63c982`，在仓库之外），测试文件是 `router` 包内一个临时 `_test.go`，复用了现有 `newRelayHarness`（SQLite 内存库、`httptest` 假上游）；用完已删除，worktree 已移除；没有连接任何真实上游、没有读取 `~/.codex/config.toml`、没有访问生产。
- **没有验证的部分**：① 插件认领的 `openai_image` 任务路径（只读代码，见 11.1 影响）；② Redis 开启时的令牌额度缓存路径（只读代码）；③ `job_timeout_seconds` 到期取消上游的退款（只读代码）；④ 进程在请求中途被杀的真实表现（只读代码）；⑤ 三库（SQLite / MySQL / PostgreSQL）：本 feature 不改动数据库结构和 SQL，不适用；各建表的 feature 自行验证；⑥ 生产 nginx（按所有者指示未连接）。

## 12. 风险

- **生图在后台执行**：Relay 依赖 `gin.Context`。可参考的先例：`controller/playground.go`（会话 + 临时令牌）与 `controller/channel-test.go`（`gin.CreateTestContext` + `httptest.NewRecorder` 运行图片请求），以及插件协议的图片路由（`/v1/images/*` 由 `SetTaskPluginProtocolRouter` 注册，未被插件认领的模型回落到 Relay）。P1 必须给出能同时覆盖两种路径、并且经过分发和计费的方案，否则停下
- **计费**：转发 `n` 属于 AGENTS.md 计费门槛，P5 必须完整阅读 `.agents/rules/billing.md`；本 Stage 不修改任何计费代码
- **三库兼容**：每个加表 / 加列的 feature 都要在真实的 SQLite、MySQL、PostgreSQL 上跑全新安装和升级，至少启动两次
- **存储成本**：图片总数上限、上传上限；S3 驱动的流式转发占用带宽
- **上游合并**：新代码放在新文件；对上游文件（`router/api-router.go`、`model/main.go`、`access_token_routes.go`、`seo.go`、`routing.go`）只做最小追加
- **生产数据库**：只能通过 new-api 自己的 `AutoMigrate` 在部署时变更；开发和验证期间不得连接生产库（凭据在容器环境变量中，不得打印）
