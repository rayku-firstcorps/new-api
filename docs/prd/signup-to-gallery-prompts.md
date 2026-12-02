# 广告推广注册 → 新用户自选起点（图库 / Playground / 编程 / API）— 分阶段开发 Prompts

> 来源方案：[signup-to-gallery-plan.md](signup-to-gallery-plan.md)（下称「方案」）
> 创建日期：2026-12-02
> 用途：按 Harness「单功能原则」，每个 Prompt 对应一个 feature / 一次会话，依次交给 AI 编码代理执行。

---

## 使用说明

1. **按顺序执行**：P0 → P1 → P2 → … → P11。P3、P7、P8 只依赖 P1，可以与 P2 并行；P4、P5 依赖 P2；P6、P9 依赖 P5；P10 依赖 P5、P6。
2. **一次会话只粘贴一个 Prompt**。每个 Prompt 自包含，开头带「通用前置块」。
3. 每个 Prompt 结束时代理必须：更新 `.harness/feature_list.json` 状态、运行 `bash .harness/verify.sh <feature-id>`、更新 `claude-progress.md`。
4. 发现方案与代码现状冲突时，代理停下说明冲突并给出选项，不自行扩大范围。
5. 所有图库相关 UI 都以 images 导航模块开启为前提；模块关闭时选择页不显示图库选项，其余页面行为与现在一致。
6. **核心原则：用户自己决定从哪里开始。** 推荐（`recommended_start`）只影响选项顺序与预选，任何代码都不得因推荐而替用户跳转。

### Feature 一览

| Prompt | feature id | 范围 | 依赖 |
|---|---|---|---|
| P0 | — | 开 `stage-signup-gallery`，确认方案 §4 G1–G11，登记 P1–P10 | 无 |
| P1 | `signup-gallery-spike` | 调研与基线；结论写入方案 §11（新增） | P0 |
| P2 | `signup-gallery-promo-api` | 后端：公开推广 DTO、`recommended_start`、当前用户的推荐起点；后台推广链接表单字段 | P1 |
| P3 | `signup-gallery-click` | 前端：落地采集统一计点击（会话去重） | P1 |
| P4 | `signup-gallery-signup-preview` | 前端：注册页图库预览（推荐 images 时） | P2 |
| P5 | `signup-gallery-start-chooser` | 前端 + 少量后端：「你想从哪里开始？」选择页 | P2 |
| P6 | `signup-gallery-welcome` | 前端 + 少量后端：图库欢迎面板、首跑提示、首图下一步、充值回流 | P5 |
| P7 | `signup-gallery-reward-banner` | 前端：恢复体验券 Banner | P1 |
| P8 | `signup-gallery-inapp-browser` | 前端：App 内置浏览器识别与提示 | P1 |
| P9 | `signup-gallery-post-signup` | 前端：注册后自动登录，进入选择页 | P5 |
| P10 | `signup-gallery-funnel` | 后端 + 前端：推广链接漏斗（含起点选择分布）、埋点、后台展示 | P5, P6 |
| P11 | — | 全量回归与验收（移动端为主） | P2–P10 |

---

## 通用前置块（已嵌入每个 Prompt，此处仅供参考）

```text
开始前必须按顺序完成：
1. 用 Read 工具完整阅读仓库根目录 AGENTS.md（不得用 grep / 摘要代替）。
2. 阅读 claude-progress.md 与 .harness/feature_list.json，确认本 feature 的 scope、acceptance 与 out_of_scope。
3. 完整阅读 docs/prd/signup-to-gallery-plan.md（下称「方案」），特别是 §2 现状、§4 决定（以 P0 写进 claude-progress.md 的确认结果为准）、§6 安全与隐私、§11 调研结论。
4. 涉及 web/ 时完整阅读 web/AGENTS.md 与项目 shadcn-ui skill，先搜索 web/src/components/ 与 features/images、features/onboarding、features/promotions 中可复用的组件和函数。
5. 向我声明：本次只实现哪个 feature，明确不会触碰哪些范围。
全程红线：
- 不修改 relay、分发、计费规则与价格、支付回跳地址、既有接口的响应结构（P2 收窄公开推广接口除外）。
- 登录后跳转只接受枚举映射出的固定路径，并继续经过 sanitizeAuthRedirect；URL 中不出现任意跳转地址；推广推荐从不替用户跳转。
- 密码、提示词、推广码、渠道标签、图片 id、金额不进入埋点、日志、错误消息；密码不进入任何存储或 URL。
- 浏览器存储只放枚举与时间戳，所有读写 try/catch，失败时页面照常工作。
- 数据库代码三库兼容（SQLite / MySQL / PostgreSQL），GORM 优先；JSON 编解码只用 common.*。
- 不修改受保护的项目标识（new-api / QuantumNous 相关内容、AGPL 头）；新文件按 scripts/add-copyright.mjs 加 AGPL 头。
- 用户可见文案全部走 i18n（与现有 features 相同的做法），中英文都要有。
- 不连接生产数据库，不打印任何凭据。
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
   docs/prd/signup-to-gallery-plan.md、docs/prd/signup-to-gallery-prompts.md。
2. 当前 current_stage 是 stage-image-studio（features 全部 done）。先向我确认可以关闭它（把它的记录按项目惯例归档到 claude-progress.md），
   再提议新 Stage「stage-signup-gallery」及 out_of_scope 草案，例如：
   - 修改 relay、分发、计费规则、模型价格、支付回跳地址
   - 修改推广归因口径（首次 / 末次归因，方案 G8）、返佣与 aff 逻辑
   - 新的推广活动类型、券系统
   - 多步蒙层导览、新增引导 / 导览 / 动画库
   - 用 intent / scheme 强行跳出 App 内置浏览器
   - 方案 signup-to-gallery-plan.md 以外的新需求
   等我确认后再写入 current_stage 与 out_of_scope。
3. 向我逐条确认方案 §4 的 G1–G11（给出默认值，我可以逐条改）。G6 要单独问：9bf2770a1 去掉体验券 Banner 是否有意。
   G10 要问我：生产是否已部署 Images、是否已开启 images 模块、新用户赠额是多少、用户引导与自动打开是否开启。
   把结果写进 claude-progress.md 新小节「stage-signup-gallery 已确认决定」，后续 Prompt 以此为准。
4. 在 .harness/feature_list.json 追加 10 个 feature（P1–P10 的 id），status 全部为 "pending"；
   字段 id / title / status / scope[] / acceptance[]，从本文档对应 Prompt 的「要做的事」与「验证」提炼 3–6 条可验证条目，不发明方案以外的需求。
   如果某个 G 被我改成「不做」，对应 feature 不登记，并在进度文件里写明。
5. 在 .harness/verify.sh 中为这些 feature id 追加验证分支：后端 feature 跑相关包 go test；前端 feature 在 web/ 下跑 bun run typecheck 与对应 __tests__。
6. 校验 JSON：node -e "JSON.parse(require('fs').readFileSync('.harness/feature_list.json','utf8'))"。
7. 确认 docs/prd/INDEX.md 已登记两份文档。
8. 更新 claude-progress.md：当前 Stage、已确认决定、下一步执行 P1。
```

---

## P1 — 调研与基线（signup-gallery-spike）

```text
[通用前置块，见上]

任务：只调研、只写结论，不写业务代码。在方案末尾新增「§11 调研结论」，每条给出：结论、依据（文件:行号 或 命令输出摘要）、对后续 Prompt 的影响。

必须回答：
1. 复核方案 §2 的 F1–F10 是否仍然成立（代码可能已变），逐条给出当前文件:行号。
2. 公开推广接口的调用方：搜索 web/src（含 classic 如仍构建）与 docs/ 中所有使用 GET /api/promotion/public/:code 的地方，列出它们用到的字段，
   确认 P2 收窄为公开 DTO 后不会破坏任何调用方。
3. 注册与登录：
   - 新注册账号用同一账号密码立即调用登录接口时，会不会触发登录挑战（二次验证、邮箱验证、Turnstile 等）；Turnstile token 能否复用（不能就说明自动登录要怎样处理）。
   - 注册开启邮箱验证码时，注册请求本身是否已经完成邮箱验证（影响体验券 pending_email 的领取时机）。
   - OAuth / Passkey / OTP 登录成功后的落点，确认它们都经过 /dashboard 与 useOnboardingAutoOpen。
   - 新注册用户（含 OAuth 注册）是否一定满足自动打开条件（非管理员、request_count = 0、没有 API Key）：
     Register 只在环境变量 GENERATE_DEFAULT_TOKEN=true 时自动创建默认令牌（controller/user.go 约 360 行、common/init.go 206 行，默认关闭）；
     核实生产是否设置了它（问我，或只读查看部署配置，不打印其他环境变量）。如果开启，新用户就有 Key、向导不会自动打开——给出处理办法，不要自行改动。
   - 当前用户的推荐起点从哪里取最合适：GET /api/user/self/promotion-reward 追加 recommended_start，还是其他已有的 self 接口；说明追加字段对现有调用方是否无影响。
   - Playground 是否只用登录会话（不需要用户自己的 API Key），确认 G11「选 Playground 直接进入」可行。
4. Images：
   - 公开 Showcase 接口（未登录可用）的路径、返回字段、图片 URL 的校验组件；取前 3 张精选样图的办法。
   - 「用户还没有自己的图片」用哪个接口判断最便宜（只要计数）。
   - 现有估价（use-image-estimate 等）能否算出「余额约可生成 N 张」，默认模型取哪个。
   - /wallet 充值成功后的前端状态在哪里，能否在不改支付回跳 URL 的前提下显示「回到 Images」。
5. users.setting 的白名单字段写法（onboarding_completed 等）与更新接口，P5 / P6 要新增 onboarding_use_case=images、images_welcome_dismissed、images_next_step_shown。
6. 内置浏览器：列出常见 App 内置浏览器的 UA 特征（微信、QQ、微博、抖音 / TikTok、Facebook、Instagram、LINE、X 等），
   哪些 OAuth 提供方在 WebView 中会拒绝（至少核实 Google 的 disallowed_useragent 政策，给出官方文档链接）；
   当前生产开启了哪些 OAuth（只读：公开的 /api/status）。问我投放的是哪些 App。
7. 生产只读核对（不改任何东西，不打印凭据）：
   - 公开 https://www.kucodeapi.com/api/status 中 images 模块、新用户赠额等字段；
   - 公开 https://www.kucodeapi.com/api/pricing 中图片模型价格，据此算出「新用户赠额约等于几张图」；
   - 打开一次广告链接形式的 URL（用一个不存在的推广码），确认注册页能打开。
   ssh 若被拒，直接写明，不要尝试其他凭据。
8. 基线：如果我提供管理员访问方式，只读导出现有推广链接的点击 / 注册数，作为改动前的基线；否则写「无基线」。
9. 列出 P2–P10 需要随结论调整的地方（只列，不改 Prompts 文档）。

验证：方案 §11 已填写且每条有依据；git status 只显示方案文档与 Harness 文件的变化。
```

---

## P2 — 后端：公开推广 DTO 与推荐起点（signup-gallery-promo-api）

```text
[通用前置块，见上]

任务：收窄公开推广接口，新增推广链接字段 recommended_start，让登录用户能取到自己的推荐起点，并在后台推广链接表单中可编辑。

要做的事：
1. model：PromotionLink 新增 RecommendedStart（列 recommended_start，varchar(32)，not null，default 'none'）。
   常量：none / images / playground / coding / api；创建与更新时校验，非法值返回明确错误（沿用本项目的错误写法）。三库 AutoMigrate。
2. 公开接口 GET /api/promotion/public/:code 改为返回公开 DTO（新类型，可选字段用指针 + omitempty）：
   code、landing_title、landing_content_format、landing_content、landing_image_url、landing_image_position、
   landing_min_width、landing_min_height、landing_primary_button、landing_secondary_button、activity_type、
   display_reward_quota（按活动类型取 reward_quota 或 trial_coupon_quota；none 为 0）、recommended_start。
   不返回 channel_tag、clicks、registrations、max_registrations、首充规则、enabled、expires_at、created_by、时间戳。
   不可用链接（停用 / 过期 / 达上限）的响应保持现状。
3. 当前用户的推荐起点：在 P1 选定的 self 接口（默认 GET /api/user/self/promotion-reward）响应中追加可选字段 recommended_start，
   取自该用户 promotion_registrations 对应链接的当前值；没有归因、链接已删除或值为 none 时省略。只追加，不改现有字段。
4. 前端类型与首页 PromotionLandingDialog 按新 DTO 调整，行为不变。
5. 后台推广链接创建 / 编辑表单新增「推荐起点」下拉（五个选项，i18n，说明文字：只决定注册后选择页上哪个选项排第一并预选），列表可选显示该列。
6. 管理员接口（列表 / 详情 / 创建 / 更新）照常返回完整字段，含新字段。

不做：选择页（P5）、注册页预览（P4）、自动登录（P9）。

验证：
- go test：DTO 不含被排除的字段（对 JSON 键做断言）；非法 recommended_start 被拒；老数据默认 'none'；
  self 接口：有归因的用户返回推荐、无归因的用户不返回该键、其他用户的归因不可见。
- 三库全新安装与从当前版本升级各通过一次（按项目已有方式起一次性容器，结束删除；不碰 new-api-mysql 以外的数据）。
- web：bun run typecheck；推广链接表单与首页对话框相关测试。
```

---

## P3 — 前端：落地采集统一计点击（signup-gallery-click）

```text
[通用前置块，见上]

任务：让带推广码的任意落地页（包括 /sign-up）都计一次点击，同一浏览器会话同一推广码只计一次。

要做的事：
1. 在 features/promotions/lib 新增纯函数与小封装：shouldRecordClick(code, storage) / markClickRecorded(code, storage)，
   sessionStorage 键形如 promotion_click_sent:<code>（code 已规范化、长度受限），读写 try/catch，存储不可用时每次页面加载最多计一次。
2. web/src/routes/__root.tsx 保存推广码后调用 recordPromotionClick（经过上述去重），失败静默。
3. PromotionLandingDialog 删除它自己的计数调用，改为依赖 __root 的计数，确保首页带码访问只计一次。
4. 不改推广码的保存与覆盖逻辑（归因口径不在本 Stage）。

验证：
- 单测：去重函数（同码二次不计、不同码各计一次、存储抛错时不崩溃）。
- 手动：本地带 ?promotion_code=<测试码> 打开 /sign-up 与 /，后台该链接点击数各 +1，刷新不再增加，新开无痕窗口再 +1。
- bun run typecheck。
```

---

## P4 — 前端：注册页图库预览（signup-gallery-signup-preview）

```text
[通用前置块，见上]

任务：广告用户落到 /sign-up 时，在注册表单上方显示一条紧凑的图库预览，让广告承诺（生图）与落地页一致。

显示条件（全部满足）：推广码解析成功、recommended_start 为 images、images 导航模块开启。否则注册页与现在完全一致。

要做的事：
1. 新组件（放在 features/auth/sign-up/components/ 或 features/promotions/components/，按 P1 结论）：
   - 标题：landing_title，或默认文案（i18n，例如「用 AI 生成图片 · 注册即可开始」）；
   - 3 张 Showcase 缩略图，复用 features/images 的公开 Showcase 查询与图片安全组件，不新写图片 URL 校验；
   - 一句奖励：display_reward_quota > 0 时按活动类型显示（体验券要说明「绑定常用邮箱后领取」），否则沿用 SignupBonusHint；
   - 在已有 SignupBonusHint 与本组件同时出现时，只保留一处奖励文案。
2. 推广链接查询复用首页对话框的 query key，避免重复请求。
3. 布局：375×667 下缩略图一行（约 64–72px）+ 标题一行 + 奖励一行，第一个输入框仍在首屏；骨架占位尺寸固定，加载前后无布局抖动；
   无横向滚动；图片 alt 使用中性描述（不读提示词）；尊重 prefers-reduced-motion；浅色 / 深色都用皮肤 token。
4. Showcase 失败或为空时整块不渲染，不显示错误。
5. 点击缩略图不离开注册页（可以无交互，或放大预览），避免流失。

验证：
- 组件测试：显示条件的各分支（无码、码无效、recommended_start 不是 images、模块关闭、Showcase 为空）都不渲染；满足时渲染 3 张图与正确的奖励文案。
- 截图：375 / 768 / 1280 宽度，浅色与深色（用 new-api-local-backups\shots\cdp-shot.mjs 一类的 DevTools 仿真脚本，报告横向溢出）。
- bun run typecheck。
```

---

## P5 — 「你想从哪里开始？」选择页（signup-gallery-start-chooser）

```text
[通用前置块，见上]

任务：新用户登录后由自己选择从哪里开始：图库（生图）、Playground、AI 编程客户端、API 接入，或跳过进入控制台。
复用现有用户引导向导的第 1 步（web/src/features/onboarding/components/use-case-step.tsx 与 onboarding-wizard.tsx），不新建页面、不新建路由。
推荐只影响顺序与预选，绝不替用户跳转。

要做的事：
1. 类型与后端：OnboardingUseCase 新增 'images'；后端 onboarding_use_case 白名单同步（go test：images 可写，未知值被拒）。
   isOnboardingUseCase 等守卫同步。
2. 选项（每张卡片：lucide 已有图标、标题、一句说明，文案 i18n 中英文）：
   - images：「图库与生图」「浏览样图，一键用同样的提示词生成」；images 导航模块关闭时不显示；
   - playground、coding、api：沿用现有文案；
   - 底部的「跳过，进入控制台」保持现有行为。
   无推荐时的顺序按 P0 确认的 G9（默认 images、playground、coding、api）。
3. 推荐：读取 P2 的当前用户 recommended_start（查询失败或无值 = 无推荐，不阻塞页面）。
   有推荐且该选项可显示时：卡片排第一，带文字标记「推荐」（不只靠颜色），并作为初始选中值；
   用户已保存过选择（onboarding_use_case）时以用户的选择为准。用户可以任意改选。
4. 去向（P0 确认的 G11，默认如下）：
   - images：点「开始」→ 保存 onboarding_use_case=images、标记向导完成 → navigate 到 /images/gallery；
   - playground：点「开始」→ 保存选择、标记完成 → navigate 到 /playground（不再要求先建 Key）；
   - coding / api：进入现有第 2、3 步，行为不变。
   路径来自一个纯函数 startPath(choice)（只认枚举，带单测），不读 URL 参数。
5. 向导标题 / 副标题 / 步骤指示随选择变化：选 images / playground 时显示为一步（不出现「三步完成第一次 AI 请求」）。
6. 移动端：375px 下卡片单列、整卡可点击、选中状态清晰；主按钮在首屏可见或固定在底部；无横向滚动；键盘可完整操作（现有 RadioGroup）。
7. 管理员向导与老用户行为不变（自动打开条件不改）。

不做：注册后自动登录（P9）、图库欢迎面板（P6）、埋点（P10）。

验证：
- 单测：startPath；选项过滤（模块关闭时无 images）；推荐排序与预选；已保存选择优先于推荐。
- 组件测试：选 images / playground 一步完成并跳转；选 coding / api 进入第 2 步；跳过行为不变。
- 截图：375 / 1280，浅色与深色，有推荐与无推荐两种，无横向溢出。
- go test 与 bun run typecheck。
```

---

## P6 — 图库欢迎面板、首跑提示、首图下一步、充值回流（signup-gallery-welcome）

```text
[通用前置块，见上]

任务：新用户第一次进入图库时，告诉他能做什么、要花多少，并用一次点击把他带到「提示词已填好、按 Generate 即可」的状态。

要做的事：
1. 后端（最小）：users.setting 白名单新增 images_welcome_dismissed、images_next_step_shown（bool，omitempty），沿用 onboarding 字段的读写接口与校验；
   go test 覆盖白名单（其他字段不能借此写入）。
2. 欢迎面板（features/images/components/gallery/ 下新组件）：
   - 显示条件：已登录、Showcase 标签、用户没有自己的图片（P1 给出的最便宜的计数方式）、未关闭；未登录访客不显示（保持现有登录提示）。
   - 内容：标题；余额行——ok：「你有 $X，约可生成 N 张」（只在默认图片模型有价格时显示 N，向下取整，标注「约」）；
     no_quota：「添加额度后即可生成」+ 充值按钮；三步说明（选样图 → 用这段提示词 → 生成，可以继续在画布上编辑）；
     主按钮「试试这张」打开第一张精选样图的详情弹窗；次按钮「关闭」。
   - 关闭写 users.setting，并用按 user.id 隔离的 localStorage 做乐观缓存（try/catch）。
   - 非模态，不遮挡图库；移动端放在 Showcase 网格上方，宽度 100%。
3. 生图页首跑：从 ?use= 进入且用户没有图片时，在生成按钮附近显示一行「本次约 $Y，余额 $X」；复用现有估价，不新增弹窗。
4. 首图成功：结果区显示一次「下一步」卡片（在画布上编辑 / 回图库 / 获取 API Key → /keys），关闭或点击后写 images_next_step_shown。
5. 充值回流：从欢迎面板或 no_quota 提示去充值前，sessionStorage 写枚举标记 return_to=images（try/catch）；
   /wallet 充值成功状态下有此标记时显示「回到 Images」按钮并清除标记。不改任何支付回跳 URL 或 nginx 依赖的路径。
6. 文案全部 i18n；不新增依赖。

验证：
- 组件测试：显示条件各分支；ok / no_quota 两种余额行；无价格时不显示 N；关闭后不再显示（含刷新）。
- 端到端（本地，假上游或模拟模式，不调用真实生图服务）：新账号 → 图库 → 试试这张 → 生图页提示词已填 → 生成 → 下一步卡片。
- 截图 375 / 1280，浅色与深色，无横向溢出。
- go test 与 bun run typecheck。
```

---

## P7 — 前端：恢复体验券 Banner（signup-gallery-reward-banner）

```text
[通用前置块，见上]

前提：P0 中所有者确认 G6 =「恢复」。否则本 feature 不登记、不执行。

任务：让 trial_coupon 推广注册的用户重新看到「绑定邮箱领取体验券」的 Banner。

要做的事：
1. 先用 git log / git show 查看 9bf2770a1 移除挂载点时的上下文（原来挂在哪里、为什么），在汇报中说明。
2. 在已登录控制台布局顶部挂载 PromotionRewardBanner；在 Images 页框架内（仅登录用户）也挂载一次。同一页面不重复显示。
3. 按 docs/prd/promotion-trial-coupon-prd.md §7.6 核对行为：只在 pending_email 时显示；邮箱未绑定 / 已绑定未发放 / 域名不在白名单三种文案；
   领取成功后消失并刷新余额；会话内关闭不再显示。
4. 用 KuCode 皮肤 token 校对外观（浅色 / 深色）；HTML 内容继续经过现有 sanitize，不改 sanitize 规则。

验证：
- 组件测试：三种状态文案、无资格时不渲染、关闭后会话内不渲染。
- 本地端到端：创建 trial_coupon 测试推广链接 → 注册 → 控制台与图库都出现 Banner → 绑定白名单邮箱 → 领取成功、Banner 消失、余额增加。
- bun run typecheck。
```

---

## P8 — 前端：App 内置浏览器识别与提示（signup-gallery-inapp-browser）

```text
[通用前置块，见上]

任务：广告流量多在 App 内置浏览器里，避免用户点了会失败的 OAuth 按钮。

要做的事：
1. 纯函数 detectInAppBrowser(userAgent) → { inApp: boolean, kind: 'wechat' | 'qq' | 'weibo' | 'douyin' | 'facebook' | 'instagram' | 'line' | 'x' | 'other' | null }，
   UA 特征来自 P1 结论；附 UA 样本单测（含普通 iOS Safari / Android Chrome 不应被识别）。
2. 常量表：WebView 中会被拒的 OAuth 提供方（至少 google，按 P1 结论补充）。
3. 认证页（sign-up、sign-in）在 inApp 时：
   - 隐藏常量表中的提供方按钮，其余提供方与邮箱注册照常；
   - 在表单上方显示一行提示：「为了顺利登录，可以在浏览器中打开本页」+「复制链接」按钮（复制当前完整地址，含推广码；复制成功 / 失败都有反馈）；
   - 提示可关闭，会话内不再显示。
4. 不用 intent:// 或自定义 scheme 强行跳出 App；不改 OAuth 后端。

验证：
- 单测：UA 样本；隐藏逻辑。
- DevTools 仿真：用几个内置浏览器 UA 打开 /sign-up?promotion_code=<测试码>，截图 375 宽，确认提示出现、Google 按钮隐藏、无横向溢出。
- bun run typecheck。
```

---

## P9 — 前端：注册后自动登录，进入选择页（signup-gallery-post-signup）

```text
[通用前置块，见上]

前提：P0 确认 G3 =「自动登录」。否则本 feature 不登记、不执行。

任务：注册成功后不用再输一次密码，直接进入 P5 的「你想从哪里开始？」选择页。不新增任何跳转状态。

要做的事：
1. sign-up-form.tsx 注册成功时：
   - 用表单内存中的用户名与密码调用现有登录 API，结果交给 handleLoginResult(result)（不传 redirect），
     由现有流程落到 /dashboard，再由现有 useOnboardingAutoOpen 打开 /onboarding 选择页；
   - 登录需要人工步骤（挑战 / OTP）时走现有挑战流程，完成后同样到达选择页；
   - 自动登录失败：保留现有「Account created! Please sign in」提示并跳 /sign-in（现行为）；
   - 按 P1 结论处理 Turnstile：不能复用就直接走上面的失败回退，不绕过人机验证；
   - 提交后清空表单中的密码字段；密码不进入任何存储、URL、日志、埋点、错误消息。
2. 若 P1 发现新用户不满足自动打开条件（例如生产开启了 GENERATE_DEFAULT_TOKEN），停下汇报并给出选项，不自行改自动打开逻辑。
3. 管理员注册与 OAuth / Passkey / OTP 路径不改。

验证：
- 组件测试：注册成功 → 调用登录 → handleLoginResult；登录失败 → 跳 /sign-in；密码字段被清空。
- 端到端（本地）：用 recommended_start=images 的测试推广链接注册 → 不需再输密码 → 出现选择页且「图库」排第一、带「推荐」；
  改选 Playground → 进入 /playground；另注册一个账号选「跳过」→ 控制台；无推广码注册 → 选择页无推荐。
- 检查浏览器 localStorage / sessionStorage / URL / 网络日志中没有密码。
- bun run typecheck。
```

---

## P10 — 推广链接漏斗、埋点、后台展示（signup-gallery-funnel）

```text
[通用前置块，见上]

任务：让所有者按推广链接看到「点击 → 注册 → 起点选择 → 首图 → 首充」，判断广告是否值得继续投、推荐是否合适。

要做的事：
1. 后端：管理员接口 GET /api/promotion/:id/funnel（AdminAuth），返回 clicks、registrations、
   start_choices（该链接注册用户按 users.setting 中 onboarding_use_case 统计：images / playground / coding / api / skipped / none），
   image_users（该链接注册用户中有成功 image_jobs 的人数）、
   paid_users（有成功充值记录的人数，按 P1 找到的充值表与成功状态）、以及可选的时间范围参数（起止时间戳，校验范围）。
   GORM 实现，三库兼容，子查询按 user_id 去重；结果按 (link id, 范围) 缓存 5 分钟（沿用项目已有缓存方式）。不新增表。
2. 后端测试：用测试数据覆盖三库口径一致；非管理员 403；不存在的链接 404。
3. 后台推广链接列表与详情显示漏斗列与转化率（注册 / 点击、首图 / 注册、首充 / 注册），详情里显示起点选择分布；数字为 0 时显示「—」而不是除零。
4. 前端埋点（加入 web/src/lib/analytics/whitelist.ts，计数与枚举，不带推广码、渠道、金额、id、提示词）：
   auth.register_succeeded { method: password | oauth }、onboarding.start_chosen { choice: images | playground | coding | api, recommended: bool }、
   images.welcome_shown、images.welcome_cta、images.welcome_dismissed、
   images.intent_used { kind: use | edit }、images.next_step { action: canvas | gallery | keys }。在对应位置调用，分析关闭时为空操作。
5. 行为分析后台的标签映射（labels.ts）补齐新事件的可读名称。

验证：
- go test（漏斗口径、权限、缓存键）；三库各跑一次漏斗查询测试。
- web：whitelist 测试（新事件属性被白名单约束，多余属性被丢弃）；bun run typecheck。
- 本地：用测试链接注册 3 个账号，分别选图库、Playground、跳过，其中选图库的生成 1 张图；后台漏斗显示 registrations=3、
  start_choices 为 images=1 / playground=1 / skipped=1、image_users=1。
```

---

## P11 — 全量回归与验收

```text
[通用前置块，见上]

任务：不加新功能，只验证与修复本 Stage 引入的问题。

1. 全量：go test ./...；web 下 bun run typecheck、bun run lint、全部 __tests__；bun run build。
2. 三库：全新安装与从 stage-image-studio 版本升级各一次（一次性容器，结束删除）。
3. 移动端主路径（DevTools 仿真 375×667 + 内置浏览器 UA，各截图）：
   广告链接 /sign-up?promotion_code=<recommended_start=images 的测试码> → 预览出现 → 注册 → 自动登录 → 选择页（图库排第一、带「推荐」、已预选）→
   选图库 → 图库欢迎面板 → 试试这张 → 生成（模拟 / 假上游）→ 下一步卡片；
   同一链接再注册一个账号，改选 Playground → 进入 /playground；再一个选「跳过」→ 控制台。
   以及：recommended_start=none 的链接与无推广码注册，选择页无推荐；老用户登录不出现选择页；images 模块关闭时选择页无图库选项、其他新增图库 UI 不出现、不报错。
4. 安全核对（逐条在汇报中写结论与依据）：方案 §6 的 1–7；公开推广接口的 JSON 键；存储与 URL 中无密码、提示词；埋点载荷无推广码与 id。
5. 可访问性：新组件键盘可达、焦点可见、按钮有可读名称；浅色 / 深色对比度。
6. 后台：推广链接表单「推荐起点」字段、漏斗列与起点选择分布；trial_coupon Banner（若 G6 恢复）。
7. 更新方案 §10 发布清单（如有变化），把本 Stage 的发布注意事项写进 claude-progress.md；docs/prd/INDEX.md 标记状态。
```
