# 无联系方式老用户召回与触达补全计划

> 状态：待评审 / 待执行  
> 创建日期：2026-11-28  
> 关联模块：`model/user.go`、`model/topup.go`、`model/redemption.go`、`setting/operation_setting/quota_setting.go`、`controller/user.go`、`controller/redemption.go`、`relay/`、`web/src/features/`

---

## 1. 背景与目标

站点历史积累了大量沉默老用户，其中相当比例在注册时未绑定邮箱、手机号或其他即时联系方式（仅通过用户名/密码或第三方登录注册）。传统“群发邮件/短信召回”对这部分用户无法直接生效，同时未绑邮箱还带来“忘记密码后无法找回、直接流失”的二次损耗。

### 核心目标

1. **先分层、再触达**：基于 `users` 与 `top_ups` 现有数据，识别高价值沉默老用户及隐性触达线索，避免对零价值僵尸号盲目投入成本。
2. **多通道引回无联系方式老用户**：通过邀请关系链、原流量池社区定向认领、API 残余调用报错提示、旧入口承接等方式，把老用户引回登录与调用。
3. **回流即留资，阻断继续失联**：趁老用户回流完成邮箱/Telegram 等联系方式补全，并完善无邮箱账号的安全找回流程与新用户注册收口。

---

## 2. 现有数据盘点与用户分层（P0）

在启动任何召回动作前，先基于 [model/user.go](../../model/user.go) 与 [model/topup.go](../../model/topup.go) 摸清沉默池结构。

### 2.1 隐性触达线索盘点

未填写 `email` 并不等于完全失联，可优先盘点以下字段与外部记录：

| 线索类型 | 数据位置 | 可用触达方式 |
|---|---|---|
| 即时通讯 OAuth | `users.telegram_id`、`users.discord_id`、`users.wechat_id` | Telegram Bot 通知、Discord 服务器公告/私信、微信生态触达 |
| 社区 OAuth | `users.linux_do_id`、`users.github_id` | 反推用户聚集社区，在对应社区投放老用户专属认领贴 |
| 支付侧留痕 | `users.stripe_customer`、第三方支付后台订单（`top_ups.trade_no` / `payment_provider`） | 核对合规前提下的账单邮箱/通知渠道（须提供退订机制） |
| 渠道归因 | `users.registration_source`、`users.promotion_code`、`users.promotion_channel_tag` | 定位沉默用户原始来源渠道（论坛、KOL、推广群、广告位） |
| 邀请关系链 | `users.inviter_id` | 触达仍然活跃的邀请人/推广员，通过老友/私域代为唤回 |

### 2.2 沉默老用户价值分层

以“超过 30 天未登录（`last_login_at`）或无消费”为沉默基准（具体阈值按站点周期调整），按历史价值分为 4 档：

| 分层 | 判定条件（示例） | 优先级 | 核心策略 |
|---|---|---|---|
| **S 级（历史高价值付费）** | `top_ups` 有成功充值记录，或 `used_quota` 处于头部 | 最高 | 优先通过支付渠道/邀请人/专属回归礼包重点召回 |
| **A 级（账上有遗产余额）** | `quota > 0` 且长时间未登录 | 高 | 主打“历史余额全保留 + 额外回归体验金”，社区/入口强提醒 |
| **B 级（曾调用无充值）** | `request_count > 0`、`quota = 0` | 中 | 重点排查 API 残余调用日志，配合新模型体验/首充优惠召回 |
| **C 级（纯注册零调用）** | `request_count = 0`、`used_quota = 0` | 低 | 不单独投入人工成本，仅靠公共渠道活动自然覆盖 |

### 2.3 摸底统计 SQL 参考

> 说明：`users.created_at`、`users.last_login_at` 均为 Unix 秒级时间戳；`quota` / `used_quota` 原始单位为 `500000 = $1`；以下示例以 `30 天 = 2592000 秒`、`UNIX_TIMESTAMP()`（MySQL）为例，PostgreSQL/SQLite 请替换为 `EXTRACT(EPOCH FROM NOW())` / `strftime('%s','now')`。

```sql
-- 1. 沉默老用户（30天未登录）的联系方式与 OAuth 覆盖分布
SELECT
  COUNT(*) AS dormant_total,
  SUM(CASE WHEN email <> '' THEN 1 ELSE 0 END) AS has_email,
  SUM(CASE WHEN email = '' AND telegram_id <> '' THEN 1 ELSE 0 END) AS no_email_has_tg,
  SUM(CASE WHEN email = '' AND discord_id <> '' THEN 1 ELSE 0 END) AS no_email_has_discord,
  SUM(CASE WHEN email = '' AND linux_do_id <> '' THEN 1 ELSE 0 END) AS no_email_has_linuxdo,
  SUM(CASE WHEN email = '' AND github_id <> '' THEN 1 ELSE 0 END) AS no_email_has_github,
  SUM(CASE WHEN email = '' AND telegram_id = '' AND discord_id = '' AND wechat_id = '' THEN 1 ELSE 0 END) AS truly_unreachable,
  SUM(CASE WHEN quota > 0 THEN 1 ELSE 0 END) AS has_remaining_quota,
  SUM(CASE WHEN used_quota > 0 THEN 1 ELSE 0 END) AS has_used_quota
FROM users
WHERE deleted_at IS NULL
  AND status = 1
  AND created_at < UNIX_TIMESTAMP() - 2592000
  AND (last_login_at = 0 OR last_login_at < UNIX_TIMESTAMP() - 2592000);

-- 2. 无邮箱沉默用户的来源渠道分布（用于决定去哪些社区发活动）
SELECT
  COALESCE(NULLIF(registration_source, ''), NULLIF(promotion_channel_tag, ''), 'unknown') AS source_channel,
  COUNT(*) AS user_cnt,
  SUM(CASE WHEN used_quota > 0 THEN 1 ELSE 0 END) AS used_cnt,
  SUM(CASE WHEN quota > 0 THEN 1 ELSE 0 END) AS balance_cnt
FROM users
WHERE deleted_at IS NULL
  AND status = 1
  AND email = ''
  AND created_at < UNIX_TIMESTAMP() - 2592000
  AND (last_login_at = 0 OR last_login_at < UNIX_TIMESTAMP() - 2592000)
GROUP BY source_channel
ORDER BY user_cnt DESC
LIMIT 20;

-- 3. 找出手握最多沉默用户的“活跃邀请人”（用于邀请人裂变召回）
SELECT
  inviter.id AS inviter_id,
  inviter.username AS inviter_username,
  inviter.email AS inviter_email,
  inviter.telegram_id AS inviter_tg,
  COUNT(u.id) AS dormant_invitees,
  SUM(CASE WHEN u.used_quota > 0 THEN 1 ELSE 0 END) AS dormant_used_invitees
FROM users u
JOIN users inviter ON u.inviter_id = inviter.id
WHERE u.deleted_at IS NULL
  AND u.inviter_id > 0
  AND u.email = ''
  AND u.created_at < UNIX_TIMESTAMP() - 2592000
  AND (u.last_login_at = 0 OR u.last_login_at < UNIX_TIMESTAMP() - 2592000)
  AND inviter.last_login_at >= UNIX_TIMESTAMP() - 2592000
GROUP BY inviter.id, inviter.username, inviter.email, inviter.telegram_id
ORDER BY dormant_used_invitees DESC, dormant_invitees DESC
LIMIT 50;
```

---

## 3. 五条核心召回路径

### 路径 1：借“活跃邀请人”撬动沉默被邀请人（高转化）

- **适用对象**：`inviter_id > 0` 且邀请人近期活跃的沉默用户。
- **运营动作**：
  - 推出限时 **“老友召回加码活动”**：邀请人唤回名下超过 30 天未登录的老用户，老用户回归登录并完成一次有效调用或充值，双方均可获得回归额度或更高比例返佣。
  - 通过站内公告、邮件或 Telegram 优先联系 Top 50 活跃邀请人（他们手里的沉默用户往往来自同一技术群/公司/私域）。
- **可选产品配合**：在推广/邀请页为邀请人展示“名下沉默老用户数量（脱敏用户名与最后活跃时间）”，降低其筛选和触达门槛。

### 路径 2：回到原流量池做“老用户专属认领”（覆盖无联系方式主体）

- **适用对象**：无邮箱/无即时通讯联系方式，但可通过 `registration_source`、`promotion_channel_tag`、`linux_do_id`、`github_id` 定位原始社区的老用户。
- **核心钩子设计**（比普通推广贴转化率高）：
  1. **“老账号查遗产”**：明确告知老用户站点升级后历史余额全部保留，且为某日期前注册的老号额外准备了回归体验额度，直接登录即可查收。
  2. **“老号专属限时兑换码”**：在原社区（如 Linux.do、V2EX、Telegram 频道、旧推广群、导航站）发放仅限“注册时间早于指定日期”的老号使用的兑换码，制造老用户专属稀缺感。
  3. **“重磅新模型 + 稳定性/价格升级”事件营销**：借行业热门新模型上线或上游政策变动窗口，主打“已第一时间接入 XXX，老用户免重新注册直接可用”。

### 路径 3：利用 API 残余调用报错做“通道内触达”（API 站点独有）

- **适用对象**：不再登录 Web 面板，但仍在 Cursor、Cherry Studio、NextChat、脚本或 CI 中保留了旧 API Key 的用户。
- **运营与研发动作**：
  1. 排查近期日志中触发余额不足、模型不可用或 Token 过期的历史账号，识别“仍有调用意图”的潜在回流用户。
  2. 优化额度不足等高频客户端报错文案，在标准错误结构 `error.message` 中附带简洁可点击的面板地址与回归活动提示（例如提示老用户登录控制台领取回归额度或查看新模型价格），避免破坏 OpenAI/Anthropic 等客户端协议解析。

### 路径 4：挖掘隐性联系方式合规触达

- **适用对象**：无 `email`，但存在 `telegram_id`、`discord_id` 或 `stripe_customer`/支付后台订单邮箱的 S/A 级沉默用户。
- **执行原则**：
  - 仅针对 S/A 级高价值用户分批触达，避免群发导致封号或投诉。
  - 文案以“账户余额/服务升级/新模型通知 + 回归福利”为主，并严格提供退订/关闭通知方式。

### 路径 5：旧入口回流承接与“无邮箱老号找回”

- **痛点**：大量无邮箱老用户看到社区活动想回来，但忘记密码后因未绑邮箱无法自助重置，最终二次流失。
- **承接方案**：
  - 在旧域名、文档站、登录页顶部挂置醒目的 **“老用户回归福利”** 横幅。
  - 提供清晰可控的 **“无邮箱老账号找回通道”**（工单/客服人工核验或自助凭据核验：如历史充值单号 `top_ups.trade_no`、历史 API Key 前后缀与创建时间等交叉验证），核验通过后引导其绑定邮箱并重设密码，避免账号接管风险。

---

## 4. 产品侧补洞：召回即留资，阻断后续失联

召回回来后，必须借回流窗口把联系方式补齐，避免形成新一轮失联池。

### 4.1 老用户绑定联系方式送额度

- 仓库当前已有 `quota_setting.new_user_quota_enabled`、`quota_setting.new_user_quota_require_email`（见 [setting/operation_setting/quota_setting.go](../../setting/operation_setting/quota_setting.go)）与 `users.new_user_quota_rewarded` 防重标记（见 [model/user.go](../../model/user.go)）。
- 可在此基础上设计独立的 **“补绑邮箱 / Telegram 奖励”** 开关与防重标记：
  - 当登录用户 `email == ""`（或未绑定任何通知方式）时，在总览页顶部展示轻提示条：“绑定邮箱即领 $X 回归额度，同时防止账号丢失”。
  - 绑定并完成验证后幂等发放一次额度（复用行锁防重模式，确保跨 SQLite / MySQL / PostgreSQL 兼容）。

### 4.2 老用户专属兑换码（扩展 `redemptions` 校验能力）

- 当前 [model/redemption.go](../../model/redemption.go) 已支持 `expired_time` 过期时间。
- 若需上线“仅限老用户可用的社区回归码”，可按需扩展兑换码条件（如可选的 `max_user_created_at` 注册时间上限、单活动每人限领一次），让社区公开撒码时只惠及目标老用户，降低新号批量薅羊毛风险。

### 4.3 用高价值通知驱动主动绑定

与其强弹窗逼用户填邮箱，不如将联系方式与实用功能挂钩：
- **低余额预警通知**（余额低于阈值自动发邮件/TG）
- **充值到账与账单回执**
- **高危通道切换 / 新模型降价订阅**

### 4.4 新用户注册收口

- 逐步在新用户注册流程中开启邮箱验证或至少一种可触达 OAuth 登录，并在设置页引导首次登录用户补全备用联系方式，防止失联用户池继续增长。

---

## 5. 分阶段实施排期

| 阶段 | 周期建议 | 核心任务 | 产出 / 验收标准 |
|---|---|---|---|
| **P0：数据摸底** | 第 1–2 天 | 执行第 2.3 节 SQL，输出沉默池规模、S/A/B/C 分层、来源渠道 Top 榜单与 Top 活跃邀请人名单 | 明确优先攻克哪 2–3 个社区与多少 S/A 级用户 |
| **P1：零开发快速启动** | 第 3–7 天 | 1. 联系 Top 活跃邀请人启动老友召回<br>2. 在 Top 来源社区投放“老账号查遗产 + 新模型上线”活动贴<br>3. 上线登录页回归横幅与人工无邮箱找回指引 | 完成第一波回流验证，跑通话术与人工找回 SOP |
| **P2：轻研发增效** | 第 2–3 周 | 1. 扩展老用户专属兑换码条件（按注册时间/防重）<br>2. 优化余额不足 API 报错提示（附带回归入口链接）<br>3. 上线“老用户补绑邮箱/TG 领回归额度”提示条与幂等发奖 | 无联系方式用户回流后可自助领福利并完成留资 |
| **P3：长效防失联** | 第 4 周起 | 1. 完善低余额预警 / 账单回执等通知订阅<br>2. 邀请人后台增加沉默被邀请人看板<br>3. 复盘各渠道回流 ROI，固化常态化回归活动机制 | 沉默池联系方式覆盖率持续提升，新注册失联率显著下降 |

---

## 6. 核心指标与风控要点

### 6.1 衡量指标

- **回流登录率**：活动周期内重新登录的沉默老用户数 / 目标沉默池人数（按 S/A/B 分层拆分）。
- **联系方式补全率**：回流无联系方式老用户中，成功绑定邮箱或 Telegram 的占比。
- **有效激活率**：回流后 7 天内产生有效 API 调用或完成充值的老用户占比。
- **邀请人召回贡献比**：通过 `inviter_id` 渠道唤回的老用户占比及复充 ROI。

### 6.2 风控与安全注意事项

1. **防羊毛与防刷券**：回归体验额度与老用户兑换码必须绑定明确门槛（如注册早于活动公告发布时间、同一账号/同一邮箱限领一次、事务行锁幂等），避免被批量小号套利。
2. **账号找回安全（遵循 OWASP ASVS）**：无邮箱账号找回属于高风险认证变更，严禁仅凭用户名或单一弱信息重置密码；必须多因子交叉核验（历史充值订单号、历史 Token 特征、常用登录 IP/设备特征等），重置密码后强制轮换会话（更新 `auth_version`）并记录脱敏审计日志。
3. **API 错误兼容性**：在 API 报错文案中附带回归引导时，需保持原有 HTTP 状态码与错误码（`code`/`type`）不变，文案简短中性，避免干扰上游/下游 SDK 的错误重试或解析逻辑。
4. **消息合规**：通过 Telegram/Discord/历史支付邮箱触达时，严格控制频次并尊重用户退订意愿，仅面向真实历史用户发送服务与福利相关通知。
