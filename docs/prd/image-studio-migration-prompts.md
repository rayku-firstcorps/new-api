# Images（生图页 + 画布 + 图库）迁移到 new-api — 分阶段开发 Prompts

> 来源方案：[image-studio-migration-plan.md](image-studio-migration-plan.md)（下称「方案」）
> 设计来源：KuCode 仓库 `C:\Users\Administrator\Desktop\kucode-landing-page`（Images 代码在磁盘上、尚未提交；规格 `prompts/image-generator-prompts.md` Prompt 0–13）
> 创建日期：2026-12-02
> 用途：按 Harness「单功能原则」，每个 Prompt 对应一个 feature / 一次会话，依次交给 AI 编码代理执行。

---

## 使用说明

1. **按顺序执行**：P0 → P1 → … → P14。后端（P2–P6）在前端（P7–P13）之前；P7 之后 P8 / P9 可以并行，P10 → P11 → P12 必须按顺序。
2. **一次会话只粘贴一个 Prompt**。每个 Prompt 自包含，开头已带「通用前置块」。
3. 每个 Prompt 结束时代理必须：更新 `.harness/feature_list.json` 状态、运行 `bash .harness/verify.sh <feature-id>`、更新 `claude-progress.md`。
4. 发现方案与代码现状冲突时，代理停下说明冲突并给出选项，不自行扩大范围。方案 §4 已列出 C1–C14，各 Prompt 已嵌入处理要求。
5. KuCode 的代码是**设计参考和可移植的纯函数来源**，不是要原样复制的实现：栈不同（React 18 + Vite MPA vs React 19 + Rsbuild + TanStack），组件、i18n、数据层都按 new-api 的约定重写。

### Feature 一览

| Prompt | feature id | 范围 | 依赖 |
|---|---|---|---|
| P0 | —（开 Stage + 登记） | 开 `stage-image-studio`，确认方案 §3 默认决定，登记 P1–P13 | 无 |
| P1 | `image-studio-spike` | 调研，不写业务代码；结论写入方案 §11 | P0 |
| P2 | `image-studio-storage` | 后端：`image_studio_setting`、存储接口（local / s3）、魔数校验、缩略图 | P1 |
| P3 | `image-studio-library` | 后端：`user_images`、`image_links`、上传、图库 / 文件 / 连线接口 | P2 |
| P4 | `image-studio-canvases` | 后端：画布三表与接口 | P3 |
| P5 | `image-studio-jobs` | 后端：`image_jobs`、后台生图、结果入库（计费门槛） | P3, P4 |
| P6 | `image-studio-showcase` | 后端：模板新列、12 张种子、导航模块、站点地图、保留命名空间 | P3 |
| P7 | `image-studio-web-foundation` | 前端：路由、feature 骨架、api / hooks、纯函数移植、SafeImage、访问状态 | P3–P6 |
| P8 | `image-studio-admin-ui` | 前端：系统设置「生图」区块、模板管理界面 | P7 |
| P9 | `image-studio-gallery` | 前端：`/images/gallery` | P7 |
| P10 | `image-studio-composer` | 前端：`/images` 左栏、任务提交与轮询、API 片段 | P7 |
| P11 | `image-studio-canvas` | 前端：画布、连线、位置、`?edit=` / `?use=` | P10 |
| P12 | `image-studio-canvas-history` | 前端：Clear canvas、History、多标签页 | P11 |
| P13 | `image-studio-integrations` | 前端：Usage 联动、埋点、旧路由重定向、页脚与 SEO | P9, P12 |
| P14 | —（验收） | 全量回归、三库、安全核对、发布清单 | P1–P13 |

---

## 通用前置块（已嵌入每个 Prompt，此处仅供参考）

```text
开始前必须按顺序完成：
1. 用 Read 工具完整阅读仓库根目录 AGENTS.md（不得用 grep / 摘要代替）。
2. 阅读 claude-progress.md 与 .harness/feature_list.json，确认本 feature 的 scope、acceptance 与 out_of_scope。
3. 完整阅读 docs/prd/image-studio-migration-plan.md（下称「方案」），特别是 §2 已确认决定、§3 默认决定（以 P0 写进 claude-progress.md 的确认结果为准）、§4 冲突表、§8 安全与隐私、§11 调研结论。
4. 涉及 web/ 时完整阅读 web/AGENTS.md 与项目 shadcn-ui skill，并先搜索 web/src/components/ 与相关 feature 中可复用的组件。
5. 需要参考 KuCode 时，只读取 Prompt 中点名的文件（路径前缀 C:\Users\Administrator\Desktop\kucode-landing-page\），不修改那个仓库。
6. 向我声明：本次只实现哪个 feature，明确不会触碰哪些范围。
全程红线：
- 提示词只存在于 user_images.prompt 与 image_jobs.prompt；不进入任何日志、错误消息、埋点、URL、浏览器存储、测试快照以外的输出。测试夹具使用中性的示例提示词。
- 不修改任何既有功能的行为：relay、分发、计费规则与价格、现有接口的响应结构、现有页面。
- 数据库代码三库兼容（SQLite / MySQL / PostgreSQL），GORM 优先，不用方言特性；JSON 编解码只用 common.*。
- 不修改受保护的项目标识（new-api / QuantumNous 相关内容、AGPL 头）；新文件按 scripts/add-copyright.mjs 加 AGPL 头。
- 不连接生产数据库，不打印任何凭据（SQL_DSN、S3 密钥、令牌）。
结束前必须：
- 运行本 Prompt 列出的验证命令并如实报告结果（失败就贴输出，不得声称完成）。
- 运行 bash .harness/verify.sh <feature-id>，通过后才可把 feature 标记为 done，否则标记 in_progress。
- 更新 claude-progress.md：本次进展、遗留问题、下一步具体动作。
- 不提交 git commit，除非我明确要求。
```

---

## P0 — 开启 Stage、确认决定、登记 Feature

```text
任务：只做 Harness 登记与决定确认，不写任何业务代码。

1. 用 Read 工具完整阅读 AGENTS.md、claude-progress.md、.harness/feature_list.json、
   docs/prd/image-studio-migration-plan.md、docs/prd/image-studio-migration-prompts.md。
2. 当前 current_stage 为空、features 为空。提议新 Stage「stage-image-studio」及其 out_of_scope 草案，例如：
   - 修改 relay、分发、计费规则、模型价格或既有接口的响应结构
   - 保存通过 API Key 调用 /v1/images/* 产生的图片（方案 D5）
   - 公开分享链接、社区投稿与审核、点赞评论
   - 蒙版 / 局部重绘、放大、多图参考、视频生成
   - 新增图 / 画布 / 拖拽 / 图片处理的前端库
   - 删除或精简 new-api 原有功能；修改受保护的项目标识
   - 方案 image-studio-migration-plan.md 以外的新需求
   等我确认后再写入 current_stage 与 out_of_scope。
3. 向我逐条确认方案 §3 的默认决定 D1–D10（给出默认值，我可以逐条改），并确认：
   (a) 存储默认目录是否放在现有数据目录下（P1 会核实约定）；
   (b) 每用户上限的默认值（5,000 张图片、2 个运行中任务、每分钟 6 个任务、200 个画布、每画布 1,000 个成员）。
   把确认结果写进 claude-progress.md 的「已知问题 / 待决策」下方的新小节「stage-image-studio 已确认决定」，后续 Prompt 以此为准。
4. 在 .harness/feature_list.json 的 features 数组中追加 13 个 feature（P1–P13 的 id），status 全部为 "pending"。
   字段：id / title / status / scope[] / acceptance[]；title、scope 与 acceptance（3–6 条可验证条目）从本 Prompts 文档对应 Prompt 的「要做的事」与「验证」提炼，不要发明方案里没有的需求。
5. 在 .harness/verify.sh 中为这些 feature id 按注释说明的格式追加验证分支：
   后端 feature 跑相关包的 go test 与关键文件存在性检查；前端 feature 在 web/ 下跑 bun run typecheck 与对应 __tests__；
   P5 额外检查 relay/、service/ 中计费门槛列出的文件没有被修改（git diff --name-only 不含这些路径）。只改验证脚本，不改业务代码。
6. 校验 JSON 合法：node -e "JSON.parse(require('fs').readFileSync('.harness/feature_list.json','utf8'))"。
7. 在 docs/prd/INDEX.md 中确认两份文档已登记（没有就补一行）。
8. 更新 claude-progress.md：当前 Stage、已确认决定、下一步执行 P1。
```

---

## P1 — 调研（image-studio-spike）

```text
[通用前置块，见上]

任务：只调研、只写结论，不写业务代码（允许在临时目录写一次性试验代码，结束前删除，不进入 git）。
结论写入方案 §11「调研结论」，每条给出：结论、依据（文件:行号）、对后续 Prompt 的影响。

必须回答的问题：
1. 后台生图入口（最重要）。目标：会话用户提交后，在后台以该用户、所选分组的身份，经过 Distribute（渠道选择）、
   预扣 / 结算 / 退款、消费日志，完成 /v1/images/generations 与 /v1/images/edits（multipart），并拿到响应体。
   - 阅读 controller/playground.go（会话 + 临时令牌 + Relay）、controller/channel-test.go（gin.CreateTestContext + httptest.NewRecorder 跑图片请求）、
     router/relay-router.go 与 SetTaskPluginProtocolRouter（/v1/images/* 由插件协议注册，未认领的模型回落到 Relay）、
     controller/plugin_protocol_image.go、relay/image_handler.go、middleware/distributor.go。
   - 给出能同时覆盖「插件认领的模型」和「普通 Relay」两条路径的方案，比较至少两种：
     (A) 在 goroutine 中构造独立的 gin.Context（脱离浏览器请求的取消），复用 Playground 的临时令牌与中间件链；
     (B) 进程内对自身发起一次受保护的内部请求（说明如何鉴权、如何防止被外部利用）。
   - 说明怎样取得该次请求的 request_id 与实际 quota（消费日志），以及多节点部署时任务在哪个节点执行、状态如何共享。
   - 若找不到不改动 relay / 计费代码就能成立的方案，停下汇报，不要继续。
2. 计费行为：上游已返回但我们保存失败、浏览器断开、进程在请求中途重启，这三种情况下是否计费、是否退款。
   只读 .agents/rules/billing.md 和相关代码得出结论，不改代码。
3. 上游响应：所配置的图片渠道返回 b64_json 还是 url（读适配器代码，不调用真实上游）；url 时用 service/protected_fetch_client.go 下载的方式与限制。
4. 生产 nginx 中继的超时：只读方式查看中继上 /etc/nginx/snippets/kucode-proxy.conf 与站点配置中的 proxy_read_timeout / proxy_send_timeout / client_max_body_size
   （ssh root@kucodeapi.com；不修改任何配置；不打印与超时无关的内容）。结论用于确认方案 D3 与上传大小上限。
5. 消费日志是否记录图片请求的内容（提示词）；如果某个设置会让它记录，写明设置名。我们的新代码不得额外记录。
6. 约定核实：
   - 错误响应中机器可读 code 的现有先例（common.ApiErrorT 等），给出本 Stage 统一的写法；
   - UserAuth 的 CSRF 约定（New-Api-User 头等）与 middleware/access_token_routes.go 的声明方式；现有的按用户限流中间件；
   - setting/operation_setting/analytics_setting.go 的设置写法，以及 controller/option.go 的敏感键过滤规则（S3 密钥键名必须被过滤）；
   - 数据目录约定（SQLite 文件、日志、上传等放在哪里；Docker 部署 /opt/new-api-deploy 下挂载了什么）；
   - 内嵌前端资源（web/dist）在 Go 中如何读取，用于读取 /image-samples/*.webp 作为编辑来源；
   - 判断「明显没有额度」的前端字段（钱包额度、订阅额度），以及服务端预扣失败时的错误类型；
   - model/main.go 中 AutoMigrate 的注册方式，以及 commonGroupCol / lockForUpdate 的用法；
   - 公开布局（/pricing、/rankings 的路由文件）、HeaderNavModules 前后端的模块定义（common/header_nav.go、web/src/features/system-settings/maintenance/config.ts）、
     controller/seo.go 站点地图、pkg/jsplugin/routing.go 的 reservedRouteNamespaces；
   - 前端认证 store 的选择器、/api/user/models?group= 与 Playground 的分组选择逻辑、useGatewayBaseUrl()、usage-logs 详情对话框的位置；
   - 提交 9bf2770a1 删除的模板管理前端（git show 9bf2770a1^ -- web/src/features/system-settings/content/image-gen-templates/）现在能否直接恢复。
7. 列出 P2–P13 中需要随结论调整的地方（只列，不改 Prompts 文档）。

验证：方案 §11 已填写且每条有依据；临时代码已删除；git status 只显示方案文档与 Harness 文件的变化。
```

---

## P2 — 后端：设置与存储（image-studio-storage）

```text
[通用前置块，见上]

要做的事：
1. 新设置 image_studio_setting（按 P1 确认的 analytics_setting 写法）：方案 §6.6 的全部字段与默认值；
   models 中每项校验：模型名非空、sizes 匹配 ^\d{2,4}x\d{2,4}$ 或 auto、qualities 来自白名单（auto/low/medium/high/standard/hd，P1 若发现上游另有值则补充）、max_n 1–4；
   showcase_hosts 只接受合法主机名（不含协议、路径、端口以外的内容）。
   S3 密钥键名必须被 controller/option.go 的敏感过滤命中：用测试证明 GET /api/option 不返回它，且保存时空值表示「不修改」。
2. 存储接口（service/imagestore/ 或按 P1 结论的位置，新文件）：
   Put(ctx, key, reader, size, contentType) / Open(ctx, key) / Delete(ctx, key) / Stat(ctx, key)；
   - local 驱动：根目录来自设置；对象键只由服务端生成（{user_id}/{yyyy}/{mm}/{public_id}.{ext}），拒绝包含 .. 或绝对路径的键；先写临时文件再原子重命名；目录权限 0700、文件 0600。
   - s3 驱动：用 github.com/aws/aws-sdk-go-v2/service/s3（与已依赖的 aws-sdk-go-v2 同一家族；在变更说明中写依赖理由）；支持自定义 endpoint 与 path-style；不生成预签名地址。
   - 驱动按记录的 storage_driver 选择；切换驱动只影响新写入。
3. 图片工具（同目录）：按魔数识别 PNG / JPEG / WebP（只读前 16 字节，不信任文件名与 Content-Type，拒绝 SVG / GIF / 其他）；
   解码取得宽高（拒绝超过 8,192 像素边长或 40 MP 的图片，防止解压炸弹）；生成缩略图（长边 512px，JPEG 质量 80，用 golang.org/x/image/draw）。
4. 管理端「测试存储」接口：POST /api/admin/images/storage/test（AdminAuth）：写入、读取、删除一个随机测试对象，返回成功或一个不含凭据和完整地址的错误代码。
   在 access_token_routes.go 声明规则。

不做：任何表、图库接口、前端。

验证：
- go test 覆盖：设置校验（合法 / 非法尺寸、max_n 边界、主机名）、敏感键不被返回、local 驱动的路径穿越拒绝与原子写入、魔数识别（伪造扩展名、SVG、截断文件）、尺寸上限、缩略图尺寸；
  s3 驱动用 httptest 假服务测试 Put / Open / Delete，不连接真实云存储。
- go build ./...；gofmt；bash .harness/verify.sh image-studio-storage。
```

---

## P3 — 后端：图片库与连线（image-studio-library）

```text
[通用前置块，见上]

参考（只读）：KuCode src/lib/image-links.ts（连线规则）、src/lib/images.ts（筛选、排序、游标）、server/image-service/ 中 library / links 的语义。

要做的事：
1. 模型（model/image_studio.go 等新文件，并在 model/main.go 的 AutoMigrate 中注册）：方案 §6.1 user_images、§6.3 image_links。
   - public_id：img_ + 20 位小写字母数字（CSPRNG），方案 C2；统一的引用解析：img_… 或 tpl_{id}（^tpl_[1-9][0-9]{0,9}$）。
   - 时间字段单位在本 feature 定下并写入方案 §6 开头（之后的表一致）。
2. 接口（controller/image_library.go 新文件；路由追加到 router/api-router.go 的 /api/images 组，UserAuth）：方案 §7.2 与 §7.4 的全部接口。
   - GET /api/images：筛选、排序、游标分页（游标不透明，编码排序键 + id；limit 1–60）；refs 精确查找（≤ 1,000，tpl_ 引用返回模板的图片视图：图片地址、提示词、宽高、model，标记 kind: showcase）；
     request_id 查找只返回当前用户自己的图片。q 用 LIKE + ESCAPE（参照 model/image_generation.go 的 escapeLikePattern）。
   - 响应字段：public_id、kind、prompt、model、size、quality、width、height、format、favorite、quota（可为 null）、request_id、created_at、
     file_url（/api/images/{id}/file）、thumb_url、source_refs（来自 image_links）；不返回 storage_key / storage_driver / user_id / 内部 id。
   - 上传：multipart，大小上限来自设置；魔数校验；按 (user_id, sha256) 去重返回已有图片；生成缩略图；达到 max_images_per_user 时拒绝（code: image_limit）。
   - 文件接口：只给所有者；流式输出；nosniff；private 缓存；?download=1 时的文件名 image-{publicId}.{ext}。
   - 删除：1–100 个；同一事务删除 user_images 行、相关 image_links、所有画布中的成员行（画布表在 P4 建立：本 feature 留一个由 P4 实现的清理钩子，或在 P4 中补上，二选一并写进 claude-progress.md）；事务提交后删除文件，失败只记日志（不含提示词）。
   - 连线：规则与 KuCode image-links.ts 相同（自连、重复、成环、每个目标最多 8 个来源、两端可见），成环检查在服务端做（有界的图遍历）；并发写入同一用户的连线时用事务保证不会形成环（说明加锁方式）。
3. 所有新路由在 middleware/access_token_routes.go 声明 accessTokenSessionRule；写接口加按用户限流（每分钟 120 次）。
4. 错误：别人的与不存在的资源都返回 404；路径 id 先按正则校验；错误不包含 SQL、表名、存储键、文件路径。

验证：
- go test（一个测试文件为主，遵守 AGENTS.md「不要分散测试」）：跨用户 404、恶意 id、游标分页稳定、refs 上限、上传去重与上限、删除级联、连线全部规则（含 8 个来源上限与环）。
- 三库验证：在真实的 SQLite、MySQL（≥ 5.7.8）、PostgreSQL（≥ 9.6）上全新安装与「从当前发布版本升级」，各启动两次，记录版本、命令与结果。
- go build ./...；gofmt；bash .harness/verify.sh image-studio-library。
```

---

## P4 — 后端：画布（image-studio-canvases）

```text
[通用前置块，见上]

参考（只读）：KuCode prompts/image-generator-prompts.md 的 Prompt 13（13.1 规则、13.3 契约、13.7 安全）、server/canvas-api/store.ts 与 routes.ts、src/lib/image-canvases.ts（validateCanvasName）。

要做的事：
1. 模型：方案 §6.4 的三张表（GORM，三库；不用 CHECK 和外键，规则在 Go 中执行，级联在事务中完成）。
2. 接口（controller/image_canvas.go 新文件）：方案 §7.5，语义与 KuCode Prompt 13.3 一一对应：
   - 当前画布（没有时在事务中创建一张空的未命名画布）；Clear canvas（previous_canvas_id 冲突 → 409 + code: conflict + 服务端当前画布摘要；当前画布为空 → 返回它并标记 reused；达到 200 → canvas_limit）；
   - 打开（更新 last_opened_at；原当前画布为空则删除）；重命名（version 乐观锁，冲突带最新摘要）；删除（删的是当前画布时打开最近更新的另一张，没有就新建空画布）；
   - 加成员（1–16 个引用，去重，已存在跳过；超过 1,000 → canvas_full；引用必须是该用户自己的图片或可见模板）；移出成员（不存在也成功）；保存位置（≤ 1,000 项，整数，±100,000，null 表示自动；reset 先清空）。
   - 历史列表：游标分页（limit 1–50）、q 名称包含（≤ 60 字符）、当前画布总在第一页第一位、item_count 与封面（最新加入的成员）查询时计算。
3. 每个写操作在事务中先对该用户的 image_canvas_states 行 lockForUpdate(tx)；名称校验与 KuCode validateCanvasName 相同（NFC、去首尾空白、1–60 个码点、拒绝控制字符与 U+202A–202E、U+2066–2069）。
4. 补上 P3 留下的「删除图片时清理所有画布成员行」。
5. 访问令牌规则、限流、404 规则、错误不泄露内部信息，同 P3。

验证：
- go test：KuCode 13.7 与验收列表中能在后端验证的条目——空画布规则（连点 Clear canvas 不产生多张空画布）、两个「标签页」的冲突、200 / 1,000 上限、跨用户 404、名称边界（60 / 61 个码点、emoji、全空白、双向控制字符）、坐标范围、删除当前画布后的回退、删除图片后的成员清理。
- 并发：两个 goroutine 同时 Clear canvas 只产生一张新画布（MySQL 与 PostgreSQL 上验证锁确实生效；SQLite 说明其串行写行为）。
- 三库全新安装与升级、各启动两次，记录版本、命令与结果。
- bash .harness/verify.sh image-studio-canvases。
```

---

## P5 — 后端：生图任务（image-studio-jobs）

```text
[通用前置块，见上]

本 feature 转发 n 等计费乘数，属于 AGENTS.md 的计费门槛：开始前必须用 Read 工具完整阅读 .agents/rules/billing.md。
本 feature 不修改任何计费门槛列出的文件；如果发现必须修改，停下告诉我。

参考：方案 §6.2、§7.3、§11（P1 的执行入口结论，以它为准）；KuCode src/hooks/useImageJobs.ts 与 server/image-service/ 的任务语义（只读）。

要做的事：
1. 模型 image_jobs（方案 §6.2，三库）。
2. POST /api/images/jobs：
   - 校验（全部在服务端）：模块开启；模型在 image_studio_setting.models 且对所选分组可用（复用现有的用户可用分组与模型判断）；size / quality / n 在该模型配置内；
     提示词 1..max_prompt_chars（按码点计）；编辑时模型 supports_edit、source_ref 可读（用户图片、同站示例图、https 模板图经 SSRF 防护客户端；其余 source_unsupported）；
     运行中任务数、每分钟任务数、图片总数上限（剩余容量 < n 时拒绝）。
   - 幂等：同一 (user_id, idempotency_key) 返回已有任务，不重复执行；参数不同但键相同 → 422。
   - 写入任务行（queued）后立即返回 202，按 P1 的方案在后台执行：
     以该用户、该分组的身份经分发与计费调用 images/generations 或 images/edits（编辑时由服务端用存储中的来源字节构造 multipart）；
     不自动重试上游；超时 job_timeout_seconds；解析 b64_json 或经 SSRF 防护客户端下载 url；魔数与尺寸校验；写入存储与缩略图；
     在一个数据库事务中：创建 user_images 行（宽高取自文件）、编辑时写入 source_ref → 每个结果的 image_links、把（来源 + 结果）加入任务记录的 canvas_id 画布（画布已被删除则跳过并记录）、任务改为 succeeded，记录 request_id 与 quota（多张时分摊到每张，余数规则写清楚）。
   - 失败映射为方案 §6.2 的 failure_reason；上游的错误正文、地址、渠道信息不返回给浏览器、不写进任务行。
     已计费但保存失败（storage_error）时：在任务行记录 request_id，服务器日志写一条不含提示词的错误，便于管理员处理；按 P1 结论说明是否退款。
3. GET /api/images/jobs?active=1、GET /api/images/jobs/:id、POST /api/images/jobs/:id/cancel（只能取消 queued；running → 409 already_running，方案 D4）。
4. 启动时把超时仍为 running 的任务标记为 failed / interrupted（多节点时只处理本节点的任务或用条件更新避免竞争，按 P1 结论）。
5. 访问令牌规则、限流同 P3。任务接口的响应：public_id、status、failure_reason、kind、model、size、quality、n、source_ref、canvas_id（public）、result_refs、quota、created_at、started_at、finished_at；
   prompt 只在 GET 单个任务时返回给所有者（用于 Edit prompt / Try again）。

验证：
- go test：用假的上游（httptest）覆盖成功（b64 与 url 两种）、内容策略拒绝、额度不足、超时、无效响应、保存失败；幂等重复提交只执行一次；并发与频率上限；取消规则；
  编辑结果的连线与画布成员；跨用户 404。测试不得调用任何真实上游，不得读取真实渠道密钥。
- 计费核对：对照 billing.md 写出本 feature 没有改变任何预扣 / 结算 / 退款路径的证据（git diff 不含计费门槛列出的文件），并在一次测试中断言消费日志的 quota 与任务记录一致。
- 三库全新安装与升级、各启动两次，记录版本、命令与结果。
- bash .harness/verify.sh image-studio-jobs。
```

---

## P6 — 后端：Showcase 与导航（image-studio-showcase）

```text
[通用前置块，见上]

要做的事：
1. image_generation_templates 增加可空列 width、height、thumb_url、model（方案 §6.5）；公开接口与管理端接口返回这些字段；管理端保存时校验
   image_url / image_urls / thumb_url 只能是同站路径（以 / 开头、不以 // 开头、不含反斜杠和 ..）或 https 地址；旧数据不做批量修改。
2. 示例图资源：把 KuCode public/image-samples/ 下的 24 个 WebP（12 张原图 + 12 张 -thumb）原样复制到 web/public/image-samples/（不重新生成、不重新压缩）。
3. 一次性种子（主节点、表为空、选项 ImageStudioShowcaseSeeded 未设置时）：按 KuCode prompts/assets/image-samples/samples.json 写入 12 条模板，
   prompt 一字不改，宽高用清单值，model = 清单的 model，title 由文件名得出，description 为空，tags 为空数组，sort 按文件名顺序；写入后设置该选项。
   用测试证明：重复启动不重复写入；管理员删除后不会被重新写入；种子中的提示词与 samples.json 逐字一致。
4. 导航模块 images：后端 common/header_nav.go 与前端 maintenance/config.ts 的模块定义（默认 enabled: false、requireAuth: false，方案 D7）；
   GET /api/images/config 在模块关闭时 404（方案 §7.1，接口本身在本 feature 实现）。
5. /images 加入 pkg/jsplugin/routing.go 的 reservedRouteNamespaces；controller/seo.go 的站点地图在模块公开时包含 /images 与 /images/gallery（参照 /rankings 的处理）。

验证：go test（种子、URL 校验、模块开关、站点地图、保留命名空间各有用例）；三库升级验证（新列）；go build ./...；bash .harness/verify.sh image-studio-showcase。
```

---

## P7 — 前端：基础（image-studio-web-foundation）

```text
[通用前置块，见上]

参考（只读）：KuCode src/lib/images.ts、image-graph.ts、image-links.ts、image-canvases.ts、image-intents.ts、image-composer.ts、image-gallery.ts、image-detail.ts、image-uploads.ts（validateImageUpload）及其 *.test.ts；
src/components/console/images/shared/SafeImage.tsx；pages/images/useImagesAccess.ts。

要做的事：
1. 路由：web/src/routes/images/index.tsx（生图页）与 web/src/routes/images/gallery.tsx（图库页），公开布局与 /pricing 相同；validateSearch 用 Zod
   （gallery：tab、image、q 与筛选；studio：image、edit、use）；非法值丢弃。两个页面目前只渲染骨架与访问状态，具体内容在 P9–P12。
   模块关闭（GET /api/images/config 404）时显示现有的 404 / 不可用页面。
2. web/src/features/images/：types.ts（与后端响应一致的 snake_case 类型）、api.ts（项目 api 实例；所有接口；requireServerSuccess；不把完整 axios 错误写入控制台）、
   hooks/ 中的 react-query 查询与变更（统一的 queryKey 层级，例如 ['images', 'library', params]），constants.ts。
3. 纯函数移植到 features/images/lib/，测试移到 features/images/__tests__/（按职责命名）：
   - id 正则按方案 C2 改为小写 20 位，并支持 tpl_ 引用；
   - 去掉 mock / simulated / costUsd 分支，费用改为 quota（显示交给 @/lib/currency）；
   - 文案不在 lib 中：需要文案的地方返回代码或 i18n key；
   - 保持 KuCode 测试中的行为断言（恶意 id、DAG 布局、连线规则、画布名称、意图参数），删除只验证 mock 的用例。
4. SafeImage（features/images/components/shared/safe-image.tsx）：方案 §8 的地址规则；不通过时显示「图片不可用」且不发请求；referrerPolicy no-referrer、decoding async、懒加载、固定宽高比。
5. 访问状态：imageAccess({ loading, signedIn, hasQuota }) → loading | signed_out | no_quota | ok（hasQuota 的判断按 P1 结论）；登录链接带回跳参数（现有的重定向约定）。
6. i18n：本 feature 用到的 key 加入 7 个语言文件（AI 翻译，遵守 docs/translation-glossary*.md）；bun run i18n:sync 缺失 / 多余为 0。

验证：bun run typecheck；涉及文件的 bun run lint；bun run test features/images；bun run i18n:sync；bun run build:check；
375 / 768 / 1280 / 1920 下两个骨架页面无横向滚动；bash .harness/verify.sh image-studio-web-foundation。
```

---

## P8 — 前端：管理端（image-studio-admin-ui）

```text
[通用前置块，见上]

要做的事：
1. 系统设置中新增「生图」区块（按现有 section-registry 的方式）：
   - 模型列表编辑器（模型名从现有模型列表中选择，尺寸 / 质量 / 单次最多张数 / 支持编辑）；各项上限；Showcase 允许的主机；
   - 存储：驱动（本地 / S3 兼容）、本地目录、S3 endpoint / region / bucket / prefix / path-style、Access Key ID、Secret（只写：显示「已设置」与替换输入框，留空不修改）、「测试存储」按钮（调用 P2 的接口，只显示结果代码）。
   - 所有校验与后端一致，后端错误映射到字段。
2. 恢复模板管理界面：以 git show 9bf2770a1^ 中的 image-gen-templates（表格、表单对话框、导入导出 hooks、api）为基础，按换肤后的组件与 token 重做外观，
   增加 width / height / thumb_url / model 字段；功能与删除前一致（列表、搜索、创建、编辑、删除、导入、导出、可见性、排序）。
3. 复用 @/components/dialog、confirm-dialog、data-table 等现有组件；新增实现需在变更说明中写明能力缺口。
4. i18n 7 个语言。

验证：组件交互测试（字段校验、Secret 只写、测试存储的成功 / 失败显示、模板表单的 URL 校验）；typecheck、lint、test、i18n:sync、build:check；bash .harness/verify.sh image-studio-admin-ui。
```

---

## P9 — 前端：图库页（image-studio-gallery）

```text
[通用前置块，见上]

参考（只读）：KuCode prompts/image-generator-prompts.md 的 Prompt 4、5、10.4、11.1；src/components/console/images/gallery/、detail/、pages/images/GalleryPage.tsx。

要做的事：
1. /images/gallery：页头（h1 + 「Create on canvas →」链接到 /images）→ Showcase | My images（URL key tab，只写 mine，切换后刷新保持）→ 网格 → 详情弹窗。
   - Showcase：模板列表（已有公开接口，游标或分页加载更多），卡片 = 图片在上（SafeImage，固定宽高比）+ 提示词在下（纯文本，行数截断）+ 模型 · 尺寸；不可删除。
   - My images：登录用户自己的图片（不含 upload 根），工具栏：搜索（防抖）、收藏、模型、类型、时间、排序、加载更多、多选删除（ConfirmDialog）；未登录显示登录提示且不发请求；空状态指向 /images。
2. 详情弹窗（?image=，非法 id 忽略并从 URL 移除）：大图、提示词（复制按钮）、参数、费用（@/lib/currency；null 显示 —）、Linked from（全部来源）、
   Edit on canvas（链接 /images?edit={ref}）、Use this prompt（链接 /images?use={ref}）、下载（经文件接口，文件名由服务端决定）、收藏与删除只对自己的图片；前后切换；键盘可操作。
3. 提示词只作为文本节点；URL 只有 id 与筛选；Toast 不回显提示词。

验证：组件测试（tab 与 URL、未登录不请求 My images、非法 ?image=、删除确认、Edit on canvas / Use this prompt 链接只含 id）；
typecheck、lint、test、i18n:sync、build:check；375 / 768 / 1280 / 1920 无横向滚动；浅色 / 深色；bash .harness/verify.sh image-studio-gallery。
```

---

## P10 — 前端：生图页左栏与任务（image-studio-composer）

```text
[通用前置块，见上]

参考（只读）：KuCode Prompt 3、8.1、10.2、12；src/components/console/images/composer/、src/hooks/useImageComposer.ts、useImageJobs.ts、components/console/images/api/ApiSnippet.tsx、pages/images/StudioPage.tsx。

要做的事：
1. 版式（KuCode Prompt 12）：≥ 1024px 左右两栏（左 360px、xl 起 380px；右栏留给 P11 的画布，本 feature 先放占位并固定高度规则），< 1024px 单栏；左栏底部的本期汇总（由 My images 数据计算）+ Gallery → 链接。
2. Composer（按自身宽度排版，ResizeObserver，≥ 640px 为宽布局）：提示词（自动增高，Ctrl/⌘+Enter 提交，≥ 80% 时显示计数）、分组（用户有多个可用分组时显示，复用 Playground 的分组逻辑）、
   模型（config.models ∩ 该分组可用模型；空时显示「暂无图片模型」）、尺寸、质量、数量、上传 / 拖放来源图（模型支持编辑时；预览用一个 object URL 并 revoke；上传走 P3 接口）、
   预估费用（能由 /api/pricing 算出时显示，否则 —）、访问状态（未登录 → 登录链接；no_quota → 充值链接到钱包页；ok → Generate / Edit image）。
3. 任务：提交带幂等键（参数变化换新键，网络错误重试用同一个键）；轮询 GET /jobs/:id（2–5 秒，退避；页面隐藏时降低频率）；页面加载时用 ?active=1 恢复进行中的任务；
   beforeunload 提示（有运行中任务时）；结果播报（aria-live）；失败按 failure_reason 显示对应文案与 Try again / Edit prompt / Dismiss；额度不足时显示充值链接；
   Cancel 按方案 D4：queued 可取消；running 时按钮为「不再等待」并说明结果仍会保存并计费。
4. Use the API 区块（两栏下方，默认折叠）：curl / Python / Node 示例使用真实网关地址（useGatewayBaseUrl()）、占位符 API Key 和固定的示例提示词（不使用用户的提示词）。
5. 1280×800 下 Generate 按钮在首屏内（含 no_quota 状态）。

验证：组件 / hook 测试（访问状态四种、幂等键规则、轮询与恢复、取消规则、上传魔数校验失败提示、API 片段不含用户提示词）；
typecheck、lint、test、i18n:sync、build:check；375 / 768 / 1024 / 1280 / 1920；键盘完成写提示词→选参数→生成；bash .harness/verify.sh image-studio-composer。
```

---

## P11 — 前端：画布（image-studio-canvas）

```text
[通用前置块，见上]

参考（只读）：KuCode Prompt 9.2–9.3、11.2–11.3、13.1；src/components/console/images/canvas/（不含 history/）、src/hooks/useImageCanvas.ts、useCanvasPositions.ts、useCanvasViewport.ts、useImageIntent.ts、pages/images/useStudioCanvas.ts。

要做的事：
1. 右栏画布（sticky 在导航栏下方，高度约 max(480px, 100svh − 导航栏高度)）：读取当前画布（GET /canvases/active）→ 按 refs 取回成员图片与连线 → 分层 DAG 布局（P7 移植的 image-graph）。
2. 交互全部按 KuCode：平移、滚轮 / 捏合缩放、方向键 / + / - / 0 / F、拖动节点（4px 阈值）、Alt+方向键移动、Tidy up（reset）、Linked only；
   节点：缩略图（SafeImage）+ 提示词（纯文本）+ Showcase / Uploaded / Edited / Final / Source missing 文字角标；Enter 打开详情（复用 P9 的详情弹窗，弹窗内两个操作在本页就地执行）；
   连线：端口拖动、Link 按钮与 L 键、连线中点的 Unlink、Linked from 菜单（含不在本画布上的来源与 Add to canvas）；非法目标按 checkImageLink 变暗；乐观更新失败回滚；Toast（不含提示词）带 Undo。
3. 位置：拖动松开后 500ms 内合并，PUT /positions 批量保存，失败回滚并提示；Remove from canvas（带 Undo，恢复原位置）。
4. 幽灵节点：P10 的运行中任务（属于当前画布的），连着来源；完成后在原位替换；失败显示原因与操作。
5. 意图参数：?edit={ref} / ?use={ref}：校验格式 → replaceState 移除 → 取回图片 → edit：设为 Composer 来源、加入当前画布（POST /items）、聚焦提示词；use：填入提示词与参数（已有草稿时先确认）。提示词永远不进入 URL。
6. 未登录访客：只读空状态，不请求画布；canvas_full 提示。不引入图 / 画布 / 拖拽库；尊重 reduced motion。

验证：KuCode Prompt 9 / 11 验收中适用的条目逐条（对一张图编辑两次得到三层链并标 Final；端口拖动连线、Link 按钮连线、成环被拒、Unlink 与 Undo；刷新后位置与连线保留；恶意 ?edit= 被忽略）；
只用键盘完成打开节点、移动节点、平移、缩放、适配、连线、解绑；typecheck、lint、test、i18n:sync、build:check；bash .harness/verify.sh image-studio-canvas。
```

---

## P12 — 前端：清空画布与历史（image-studio-canvas-history）

```text
[通用前置块，见上]

参考（只读）：KuCode Prompt 13.1、13.6；src/components/console/images/canvas/history/、src/hooks/useImageCanvases.ts、useCanvasHistory.ts。

要做的事：
1. 画布标题行：画布名按钮（打开历史；无障碍名称含当前画布名）+ 成员与分组计数；History、Clear canvas 按钮（画布为空时禁用并说明）。
2. Clear canvas：立即新建（防连点）；Toast「已清空，"{name}" 在历史中」+ Undo（重新打开旧画布）+ 打开历史；有运行中任务时追加说明（结果加入旧画布）；Composer 保留提示词与参数、清除来源图；
   canvas_limit → 打开历史并提示；conflict → 提示并加载服务端的当前画布。
3. 历史面板（右侧滑出，模态，焦点陷阱，Esc 关闭并还原焦点；< 640px 全屏）：200 个上限提示、搜索（防抖 250ms）、New canvas、列表（封面经 SafeImage + 名称 + 数量 + 相对时间，Current 角标与 aria-current）、
   行菜单 Open / Rename（行内输入，Enter 保存、Esc 取消；409 显示最新名称）/ Delete（ConfirmDialog；删除当前画布后打开服务端返回的画布）、加载更多、错误重试、只有一个画布时的说明。
4. 打开画布：关闭面板 → 加载 → Fit → 焦点到画布；aria-live 播报；其他画布的运行中任务不显示幽灵节点，但 Composer 的任务计数包含它们。
5. 多标签页：visibilitychange 时请求 /canvases/active，当前画布已被其他标签页切换时显示不遮挡的提示 + Switch（不自动切换）。
6. 画布名只作为文本节点；Toast 可以出现画布名，不出现提示词。

验证：KuCode Prompt 13 验收中的前端条目逐条（清空 → Undo 不留空画布；两个画布各自的成员与位置刷新后保留；两个标签页的 409；历史面板全键盘操作；名称边界）；
typecheck、lint、test、i18n:sync、build:check；375 / 768 / 1280 / 1920；浅色 / 深色；bash .harness/verify.sh image-studio-canvas-history。
```

---

## P13 — 前端：联动与收尾（image-studio-integrations）

```text
[通用前置块，见上]

要做的事：
1. Usage 联动（方案 §7.6）：usage-logs 详情对话框中，当前用户自己的、端点为图片生成 / 编辑的日志，用 GET /api/images?request_id= 查到图片时显示「查看图片」链接（/images/gallery?image={publicId}）；
   查询只在打开详情时发出；管理员查看他人日志时不显示；不修改日志列表、列和导出。
2. 埋点：用现有的 trackFeature() 记录生图页的枚举事件（例如 images.generate_submitted / succeeded / failed（failure_reason 枚举）、images.edit_submitted、images.canvas_cleared、images.history_opened、images.link_created），
   只含枚举与计数，不含提示词、画布名、图片 id 和金额；遵守 behavior-analytics 方案的零上下文红线。
3. 旧路由：/image-generation 重定向到 /images/gallery（方案 D8）；footer-columns.ts 的标签映射改为新路径；web/src/lib/seo.ts 在模块公开时包含 /images 与 /images/gallery；
   页脚与顶部导航的 Images 入口在两个页面上都高亮。
4. 更新 web/src/components/layout/__tests__/public-chrome.test.ts 中与旧路径相关的断言（只改路径，不削弱断言）。

验证：组件测试（查看图片链接只对自己的图片日志出现；埋点事件不含提示词与 id；重定向）；typecheck、lint、test、i18n:sync、build:check；bash .harness/verify.sh image-studio-integrations。
```

---

## P14 — 全量回归与验收

```text
[通用前置块，见上]

任务：不新增功能，只验收与修复本 Stage 引入的问题（修复超出单个 feature 范围时先告诉我）。

1. 后端：go build ./...；go test 覆盖本 Stage 的全部包；三库（SQLite / MySQL / PostgreSQL）全新安装 + 从当前发布版本升级 + 各启动两次，记录版本、命令与结果；bash .harness/verify.sh（不带参数）。
2. 前端：bun run typecheck、bun run test、bun run lint（涉及文件）、bun run i18n:sync（0 缺失 / 0 多余）、bun run build:check；构建 Go 二进制确认新的 web/dist 被内嵌。
3. 端到端（本地，用假上游或本地测试渠道，不调用任何付费上游）：
   - 未登录：/images/gallery 只读浏览 Showcase；/images 显示登录提示；网络面板中没有 /api/images（除 config）与画布请求。
   - 登录有额度：生成 → 结果出现在画布左上角并在 My images 中；编辑一张 Showcase 图 → 来源与结果连线；上传图片并编辑 → 上传图为根；刷新后都在。
   - 额度不足：服务端拒绝并显示充值链接，任务不计费。
   - Clear canvas / Undo / History / 重命名 / 删除；两个标签页冲突。
   - Usage 详情中的「查看图片」。
4. 安全核对（逐条写结论）：方案 §8 每一条；用 curl 验证跨用户 404、恶意 id、超大上传、伪造扩展名、缺少 CSRF 约定的写请求被拒；文件接口只给所有者；GET /api/option 不含 S3 密钥；
   全文搜索服务器日志与埋点表，确认没有测试提示词出现。
5. 质量：375 / 768 / 1280 / 1920 无横向滚动；键盘完成全部操作；reduced motion；浅色 / 深色；7 种语言抽查；Lighthouse（/images、/images/gallery）Perf ≥ 90、A11y ≥ 95。
6. 发布清单（写进 claude-progress.md，由所有者执行，不由代理执行）：生产配置 image_studio_setting 的模型与存储、确认数据目录已挂载卷且有备份、按 P1 结论调整 nginx 超时与 client_max_body_size（如需要）、
   部署后确认 AutoMigrate 成功与 12 条种子、最后打开 HeaderNavModules.images。
7. 把 Stage 中所有 feature 的状态与遗留问题汇总到 claude-progress.md；方案文档状态改为「已实现」并记录与方案的差异。
```
