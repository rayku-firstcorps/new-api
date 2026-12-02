package helper

import (
	"github.com/QuantumNous/new-api/setting/billing_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
)

// ModelPriceConfigured reports, without any write or request context, whether
// ModelPriceHelper would find a price for modelName instead of failing with
// "price not configured". It composes the same lookups in the same order:
// the billing name resolution, then the tiered-expression mode (which needs an
// expression), then a fixed model price, then a model ratio (GetModelRatio
// also answers true in self-use mode), and finally the requesting user's
// accept-unset-ratio setting. A plugin billing expression override for the
// model also counts, because a task plugin that claims the model prices it
// through that override instead of the lookups above.
func ModelPriceConfigured(modelName string, acceptUnsetRatio bool) bool {
	billingName := resolveBillingModelName(modelName)
	if billing_setting.GetBillingMode(billingName) == billing_setting.BillingModeTieredExpr {
		_, ok := billing_setting.GetBillingExpr(billingName)
		return ok
	}
	if _, ok := ratio_setting.GetModelPrice(billingName, false); ok {
		return true
	}
	if _, ok, _ := ratio_setting.GetModelRatio(billingName); ok {
		return true
	}
	if acceptUnsetRatio {
		return true
	}
	for key := range billing_setting.GetPluginBillingExprCopy() {
		if _, pluginModel, ok := billing_setting.SplitPluginBillingExprKey(key); ok && pluginModel == modelName {
			return true
		}
	}
	return false
}
