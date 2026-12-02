#!/bin/bash
# 验证脚本 — 在标记功能完成前运行
# 用法：bash .harness/verify.sh [feature-id]
# 不带参数时运行所有验证

GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m'

PASS=0
FAIL=0
SKIP=0

check() {
  local desc="$1"
  local cmd="$2"
  if eval "$cmd" &>/dev/null 2>&1; then
    echo -e "  ${GREEN}✓${NC} $desc"
    PASS=$((PASS + 1))
  else
    echo -e "  ${RED}✗${NC} $desc"
    FAIL=$((FAIL + 1))
  fi
}

skip() {
  echo -e "  ${YELLOW}−${NC} $1 (跳过)"
  SKIP=$((SKIP + 1))
}

TARGET="${1:-all}"

echo ""
echo "=== new-api Harness 验证 (target: $TARGET) ==="

# ── 通用验证（始终运行）──────────────────────────────
echo ""
echo "── 全局规则验证 ──"

check "Go 编译通过" "go build ./..."

check "未在业务代码中直接调用 encoding/json 编解码（Rule 1）" \
  "! grep -RInE '[[:alnum:]_]*json\.(Marshal|Unmarshal|NewDecoder|NewEncoder)' \
     --include='*.go' \
     controller/ service/ model/ relay/ oauth/ setting/ middleware/ 2>/dev/null \
   | grep -v '_test.go' \
   | grep -vE '^[^:]+:[0-9]+:[[:space:]]*//' \
   | grep -qv '^$'"

# ── 功能验证 ─────────────────────────────────────────
# 新 Stage 的 feature 在此按 if [[ "$TARGET" == "all" || "$TARGET" == "<feature-id>" ]] 追加检查块

# ── stage-image-studio ───────────────────────────────
is_target() { [[ "$TARGET" == "all" || "$TARGET" == "$1" ]]; }
BILLING_GATE='^(pkg/billingexpr/|setting/billing_setting/|common/quota_math.go|types/price_data.go|relay/request_billing.go|relay/image_handler.go|relay/relay_task.go|relay/helper/price.go|relay/helper/billing_expr_request.go|relay/helper/valid_request.go|service/quota.go|service/text_quota.go|service/image_billing.go|service/tiered_settle.go|service/task_billing.go|service/responses_usage.go|relay/common/relay_info.go)'
if is_target image-studio-spike; then
  echo ""; echo "── image-studio-spike ──"
  check "方案 §11 已填写" "! grep -q '> P1 完成后在这里记录' docs/prd/image-studio-migration-plan.md"
fi
for fid in image-studio-storage image-studio-library image-studio-canvases image-studio-jobs image-studio-showcase; do
  if is_target "$fid"; then
    echo ""; echo "── $fid ──"
    check "go vet 本 Stage 相关包" "go vet ./model/ ./controller/ ./service/... ./setting/... ./router/"
    check "model / controller / service / setting 测试通过" "go test ./model/ ./controller/ ./service/... ./setting/... ./router/ -count=1"
    check "未修改计费门槛文件" "! git diff --name-only HEAD | grep -qE \"$BILLING_GATE\""
  fi
done
for fid in image-studio-web-foundation image-studio-admin-ui image-studio-gallery image-studio-composer image-studio-canvas image-studio-canvas-history image-studio-integrations; do
  if is_target "$fid"; then
    echo ""; echo "── $fid ──"
    check "web 类型检查" "(cd web && bun run typecheck)"
    check "images feature 测试通过" "(cd web && bunx vitest run src/features/images)"
    check "i18n 无缺失 / 多余" "(cd web && bun run i18n:sync)"
  fi
done

# ── stage-signup-gallery ─────────────────────────────
if is_target signup-gallery-spike; then
  echo ""; echo "── signup-gallery-spike ──"
  check "方案 §11 已填写" "grep -q '^## 11. 调研结论' docs/prd/signup-to-gallery-plan.md"
fi
for fid in signup-gallery-promo-api signup-gallery-start-chooser signup-gallery-welcome signup-gallery-funnel; do
  if is_target "$fid"; then
    echo ""; echo "── $fid (后端) ──"
    check "go vet model / controller / service" "go vet ./model/ ./controller/ ./service/..."
    check "model / controller / service 测试通过" "go test ./model/ ./controller/ ./service/... -count=1"
    check "未修改计费门槛文件" "! git diff --name-only HEAD | grep -qE \"$BILLING_GATE\""
  fi
done
for fid in signup-gallery-promo-api signup-gallery-click signup-gallery-signup-preview signup-gallery-start-chooser signup-gallery-welcome signup-gallery-reward-banner signup-gallery-inapp-browser signup-gallery-post-signup signup-gallery-funnel; do
  if is_target "$fid"; then
    echo ""; echo "── $fid (前端) ──"
    check "web 类型检查" "(cd web && bun run typecheck)"
    check "相关 feature 测试通过" "(cd web && bunx vitest run src/features/promotions src/features/auth src/features/onboarding src/features/images src/features/analytics src/lib/analytics)"
    check "i18n 无缺失 / 多余" "(cd web && bun run i18n:sync)"
  fi
done

# ── 汇总 ─────────────────────────────────────────────
echo ""
echo "================================================"
echo -e "  通过: ${GREEN}${PASS}${NC}   失败: ${RED}${FAIL}${NC}   跳过: ${YELLOW}${SKIP}${NC}"
echo "================================================"

if [ "$FAIL" -gt 0 ]; then
  echo ""
  echo -e "${RED}请修复上述失败项后再将功能标记为 done。${NC}"
  exit 1
else
  echo ""
  echo -e "${GREEN}验证通过！可以更新 .harness/feature_list.json 并提交。${NC}"
fi
