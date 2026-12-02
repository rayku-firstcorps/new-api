# new-api 会话进度

> 此文件由 AI 在每次会话结束时更新，用于下次会话快速恢复上下文。
> 请勿手动大幅修改，保持结构稳定以便脚本解析。

## 当前 Stage

stage-signup-gallery（2026-12-02 开启）：广告推广注册 → 新用户在「你想从哪里开始？」选择页自选起点（图库 / Playground / 编程 / API / 跳过），推广链接只推荐。方案 docs/prd/signup-to-gallery-plan.md，Prompts docs/prd/signup-to-gallery-prompts.md。在 feat/image-studio 分支的未提交工作之上进行（依赖 Images）。

上一 Stage：stage-image-studio（13 个 feature 全部 done，未提交、待所有者浏览器验收；遗留问题见下方）。

## 功能进度

| 功能 | 状态 | 说明 |
|---|---|---|
| signup-gallery-spike | done | 调研与基线（方案 §11） |
| signup-gallery-promo-api | done | 公开推广 DTO、recommended_start、当前用户推荐起点 |
| signup-gallery-click | done | 落地采集统一计点击 |
| signup-gallery-signup-preview | done | 注册页图库预览 |
| signup-gallery-start-chooser | done | 「你想从哪里开始？」选择页 |
| signup-gallery-welcome | done | 图库欢迎面板、首跑提示、首图下一步、充值回流 |
| signup-gallery-reward-banner | done | 恢复体验券 Banner |
| signup-gallery-inapp-browser | done | App 内置浏览器识别与提示 |
| signup-gallery-post-signup | done | 注册后自动登录，进入选择页 |
| signup-gallery-funnel | done | 推广链接漏斗、埋点、后台展示 |
| image-studio-spike | done | 调研：后台生图入口、计费与断开行为、各处约定 |
| image-studio-storage | done | 后端：image_studio_setting、存储接口（local / s3）、魔数校验、缩略图 |
| image-studio-library | done | 后端：user_images、image_links、上传、图库 / 文件 / 连线接口 |
| image-studio-canvases | done | 后端：画布三表与接口 |
| image-studio-jobs | done | 后端：image_jobs、后台生图、结果入库（计费门槛） |
| image-studio-showcase | done | 后端：模板新列、12 张种子、导航模块、站点地图、保留命名空间 |
| image-studio-web-foundation | done | 前端：路由、feature 骨架、api / hooks、纯函数移植、SafeImage、访问状态 |
| image-studio-admin-ui | done | 前端：系统设置「生图」区块、模板管理界面 |
| image-studio-gallery | done | 前端：/images/gallery |
| image-studio-composer | done | 前端：/images 左栏、任务提交与轮询、API 片段 |
| image-studio-canvas | done | 前端：画布、连线、位置、意图参数 |
| image-studio-canvas-history | done | 前端：Clear canvas、History、多标签页 |
| image-studio-integrations | done | 前端：Usage 联动、埋点、旧路由重定向、页脚与 SEO |

## 上次停在哪里

2026-12-02 stage-signup-gallery 的 10 个 feature 全部完成并通过 verify.sh（多代理：A 后端与推广、B 选择页、C 认证页、D 图库欢迎，集成者核对契约）。go build / go vet 通过；go test ./... 仅 relay/channel 两个 HTTP/2 用例失败（Windows 回环网络，文件未改动，与本 Stage 无关）；web typecheck 通过，vitest 362 个文件 / 4338 个测试通过，build:check 通过；新列与漏斗查询在 SQLite / MySQL 8.4 / PostgreSQL 16 上通过。未提交 git。下一步：所有者在浏览器（含移动端与 App 内置浏览器）验收，然后按发布清单上线。

## 已知问题 / 待决策

### stage-signup-gallery 遗留问题与偏差（2026-12-02）

- 没有在浏览器里看过任何页面：注册预览、选择页、欢迎面板、首图下一步、钱包回流按钮、后台漏斗与推荐起点字段、375 / 768 / 1280 / 1920 无横向滚动、浅色 / 深色、App 内置浏览器真机，全部只经过 jsdom 测试。自动登录在生产 Turnstile 下是否能在 15 秒内取到新 token 也未实测。
- 偏差：B 无推荐且无已保存选择时预选第一个选项（原为 coding）；C 注册预览要求 模块开启 且 !requireAuth，没有 OAuth 注册埋点；D 钱包「回到 Images」按钮是启发式（存在 return_to 标记且余额 > 0）；漏斗点击是终身累计，其余按注册时间区间。详见方案 §11。
- 三库验证（2026-12-02）：一次性容器 mysql:8.4 与 postgres:16-alpine 加 SQLite；全新安装 AutoMigrate 两次、从去掉 recommended_start 列的 HEAD 形态升级两次（旧行读作 none，code 唯一索引仍有效）、600 用户漏斗（跨 500 一批）结果一致；容器与数据卷已删除。升级用「删列」模拟 HEAD，没有使用真实的旧版本二进制。
- 前端 lint：bun run lint 在未触碰的文件（scripts/、src/assets/、splash-ad、sso/authorize、auth/lib/validation.ts 等）仍有既存 error；本 Stage 与 stage-image-studio 改动 / 新增的 268 个文件 0 error。
- go test ./... 中 relay/channel 的 TestUpstreamGetBody_HTTP2RetryAfterGracefulGoAway_PassThrough、TestUpstreamGetBody_HTTP2CannotRetryWithoutGetBody 在本机失败，文件未改动（既存，Windows 回环连接被中止）。
- 发布清单（所有者执行，见方案 §10）：部署含 stage-image-studio 与本 Stage 的版本并确认 promotion_links.recommended_start 列；配置图片模型与价格，开启 HeaderNavModules.images 与用户引导 / 自动打开；给生图广告的推广链接设置 recommended_start=images；真机在投放 App 内走完注册 → 选择页 → 图库 / Playground / 跳过 → 后台漏斗。
- 一次性容器 sgal-test-mysql / sgal-test-pg 已删除；再做三库验证需重新创建。

### stage-signup-gallery 评审修复（2026-12-02）

1. 体验券 Banner：已修复。不在 `/onboarding` 显示；「稍后」/ 关闭按用户 + 推广码存 sessionStorage（try/catch），控制台与 Images 两处挂载共用；消毒逻辑未动。
2. 后台推广列表漏斗：已修复。列表不再逐行请求 funnel（已移除 image_users / paid_users 两列及 `PromotionFunnelCell`），漏斗数字只在详情里按需加载；后端注册数 / 图片用户 / 付费用户改为 `COUNT(DISTINCT)` + 子查询，起点选择按 500 用户 keyset 分页，同缓存键用 singleflight 合并。响应形状不变。
3. 「首图已就绪」：已修复。`useNextStep` 取页面加载后第一次得到的「是否已有自己的图片」，已有图片的老用户不再看到。
4. 注册页图库预览：已修复。推广码解析完成且 `recommended_start = images` 之前不渲染预览 / 骨架，沿用 `SignupBonusHint`；骨架只在其后加载 Showcase 时出现。
5. 自动登录回退：已修复。`handleLoginResult` 返回 false 且数据不是登录挑战时回退 toast + `/sign-in`；挑战仍直接去 `/otp`。
6. 点击计数：已修复。仅在服务端成功响应后标记；失败（含 `success: false`）不标记，下次访问重试；同页加载内有 in-flight 防重复。
7. 钱包「回到 Images」：已修复。标记为 `images:<时间戳>`，2 小时后忽略并清除；无时间戳的旧值视为无效。
8. 更新推广链接重置 `recommended_start`：已修复。请求体缺该字段时保留已存值，有值时仍校验；方案 §11 的偏差 D5 已删除。
9. 引导设置并发覆盖：已修复。`model.MergeUserSetting` 在事务内用 `lockForUpdate` 锁用户行后读改写，`UpdateUserOnboarding` 改用它。
- 验证：go build / vet / 相关包测试、web typecheck / vitest 全量 / i18n:sync / build:check、verify.sh 两个 feature 通过；MySQL 8.4 与 PostgreSQL 16 用一次性容器重跑了新漏斗查询与 `MergeUserSetting`（通过，容器已删除）。

### stage-image-studio 遗留问题（2026-12-02）

- 2026-12-02 所有者要求：画布工具栏 Clear canvas 改为 New canvas（行为不变，当前画布为空时不发请求），新建后在工具栏内联命名（Enter 保存、Esc 保持未命名）；图库页「在画布上创作」改为带箭头的描边按钮。
- 2026-12-02 本地 Docker 部署后修复：未定价的模型此前在后台失败并显示为可重试的 upstream_error。现在建任务时预检（422 IMAGE_MODEL_UNPRICED，复用 relay 的定价判断 relay/helper/price_configured.go），后台定价错误映射为不可重试的 model_unavailable，管理端对未定价模型给出警告（GET /api/admin/images/unpriced-models）。本地按生产公开定价为 gpt-image-2.6-sunburst 配置了 tiered_expr 表达式。
- 没有在浏览器中看过任何页面：375 / 768 / 1280 / 1920 无横向滚动、浅色 / 深色、画布拖动 / 缩放手感、历史面板焦点陷阱都只经过 jsdom 测试。
- 插件认领的 openai_image 模型没有经过私有引擎的端到端测试（只有普通 OpenAI 渠道路径）；Redis 额度路径、job 超时退款、进程中途被杀、真实 S3 端点、go test -race（cgo 关闭）均未实测。
- 从基线 9fe63c982 升级的验证只在 P6 做过一次（三库通过）；之后的修复没有新增表或列。
- 图库 / 画布 / 连线的读和删除不受 images 导航模块开关限制（写入受限）；模块开启但没有配置模型时仍可上传。
- 更改本地目录或 S3 位置在已有图片时被拒绝，没有迁移工具。
- 发布清单（所有者执行）：先绑定 Images 的分组（系统设置 → Image Studio → Group for Images），再打开 HeaderNavModules.images；生产 nginx proxy_read_timeout / proxy_send_timeout / client_max_body_size（上传 10 MB）；/data/image-studio 挂载卷与备份；多节点需 S3 或共享卷；DEBUG=true 会把提示词写进服务器日志；配置 image_studio_setting 模型后再打开 HeaderNavModules.images；部署后确认 AutoMigrate 与 12 条种子。
- 一次性测试容器 imgstudio-test-mysql / imgstudio-test-pg 已于 2026-12-02 删除（含数据卷）；再做三库验证时需重新创建。本地 Docker 已改用 MySQL 8.4（new-api-mysql，127.0.0.1:33316，配置在 git 忽略的 docker-compose.override.yml），postgres 容器保留为回退。

### stage-signup-gallery 已确认决定（2026-12-02）

- 所有者 2026-12-02 先要求「用户自己选择去图库、Playground 等」，随后指示「fanout subagent and build it」：方案 §4 G1–G11 全部按默认值执行，未逐条修改。
- G6：按默认挂载体验券 Banner。更正：该 Banner 从未被任何提交挂载（9bf2770a1 只改了外观），所以是首次挂载；只在存在 pending_email 资格时出现，所有者可决定是否保留 trial_coupon 活动。
- 生产只读核对（公开 /api/status，2026-12-02）：onboarding_enabled=true、onboarding_auto_open=true、new_user_quota_amount=1500000（$3）、email_verification=false、turnstile_check=true、所有 OAuth 均关闭、HeaderNavModules 为空（images 模块默认关闭）。
- 因 turnstile_check=true，G3 自动登录的做法：注册成功后重置 Turnstile 组件取新 token（最多等待约 15 秒），再调用登录；取不到则回退 /sign-in（现行为）。不绕过人机验证、不改后端。
- 生产当前没有启用 OAuth，P8（内置浏览器）按默认实现，作为防御性改动。
- 埋点契约已先行登记（web/src/lib/analytics/index.ts、whitelist.ts、service/analytics_whitelist.go、features/analytics/lib/labels.ts）：onboarding.start_chosen、auth.register_succeeded、images.welcome_shown / welcome_cta / welcome_dismissed / intent_used / next_step。

### stage-image-studio 决定：Images 分组由管理员绑定（2026-12-02）

- 用户在 Images 页面**不能**选择分组。管理员在系统设置「Image Studio」里绑定唯一一个分组（`image_studio_setting.group`，默认空）；绑定后所有用户的生图 / 编辑都在该分组里运行（渠道与分组倍率），覆盖用户自己的分组和可用分组。
- 未绑定时新任务被拒绝：`422 IMAGE_GROUP_NOT_CONFIGURED`；页面提示「Image generation isn't set up yet.」，管理员有「Set it up」链接；图库 / Showcase / 画布 / 资料库照常浏览。
- 实现：`service.ImageStudioGroup()` 是唯一取值点；`middleware.ImageStudioInternalAuth` 不再校验用户可用分组（只影响私有引擎，普通 API Key 与 Playground 不变），分组仍须存在于分组倍率表；`GET /api/images/config` 增加 `generation_configured`、`group_ratio`，`models` 限于该分组已启用的模型，不返回分组名。
- 已知取舍：分组倍率仍走 relay 的 `GetGroupGroupRatio(用户分组, 绑定分组)`，若管理员给某个用户分组配置了「分组-分组特殊倍率」，该用户的实际价格用特殊倍率，而页面预估只用绑定分组的普通倍率。
- 发布清单新增（所有者执行）：**先在系统设置里绑定 Images 的分组（并确认该分组有对应图片模型的渠道），再打开 HeaderNavModules.images**；未绑定时模块即使打开也无法生成。

### stage-image-studio 已确认决定

- M1–M4 见方案 §2（所有者 2026-12-02 确认）。
- 方案 §3 的默认决定 D1–D10 全部按默认值执行：所有者 2026-12-02 指示「fanout subagent and build it」，未逐条修改。
- 每用户上限按方案默认值：5,000 张图片、2 个运行中任务、每分钟 6 个任务、200 个画布、每画布 1,000 个成员。
- 生产 nginx 超时不在开发中 ssh 核实，列入发布清单（D3 的后台执行方案与该值无关）。
- 三库验证使用一次性容器 imgstudio-test-mysql（127.0.0.1:33307）与 imgstudio-test-pg（127.0.0.1:55437），不触碰其他容器和生产库。

## 最近完成

## 本次验证

## 关键约束（每次会话必读）

1. **JSON**：所有 marshal/unmarshal 使用 `common.*`，禁止直接用 `encoding/json`
2. **数据库**：GORM API 优先，禁止 MySQL/PG 专用语法，bool 字面量用变量
3. **布尔字段**：用 `commonTrueVal`/`commonFalseVal`，不写死 `1`/`0` 或 `true`/`false`
4. **DTO**：可选标量字段用指针 + `omitempty`
5. **前端包管理**：用 `bun`，不用 npm/yarn

## 不做的事（out of scope）

以 `.harness/feature_list.json` 的 `out_of_scope` 为准。

---

## 参考文档

- 所有 PRD 索引：`docs/prd/INDEX.md`

---

*最后更新：2026-11-29 清除全部 Stage 记录。*
