package middleware

import (
	"context"
	"errors"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/ratio_setting"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// imageStudioCallerKey is unexported so no other package can put a caller on
// a context: the only way to reach ImageStudioInternalAuth with an identity is
// WithImageStudioCaller, which is called by the image studio runner for a
// session user it already authenticated. The private engine that uses this
// middleware never listens on a port.
type imageStudioCallerKey struct{}

// ImageStudioCaller is the session user and the group a background image
// request is made for.
type ImageStudioCaller struct {
	UserID int
	Group  string
}

// WithImageStudioCaller returns ctx carrying the caller.
func WithImageStudioCaller(ctx context.Context, caller ImageStudioCaller) context.Context {
	return context.WithValue(ctx, imageStudioCallerKey{}, caller)
}

// ImageStudioInternalAuth stands in for TokenAuth on the private image engine.
// It does what TokenAuth and the Playground do for a session user: loads the
// user, checks the status and that the group exists, writes the user and
// group to the context and sets up a temporary token bound to the group. The
// group need not be one the user could pick for an API key: the admin binds it
// for every image job.
//
// The temporary token has Id 0 and UnlimitedQuota, so the token-quota steps of
// the relay (reserve, decrement) run against no real token: the UPDATE
// statements match no row. The user's wallet or subscription is still
// pre-consumed and settled, and the consume log is written as usual with
// token_id 0 and the name "image-studio-<group>".
func ImageStudioInternalAuth() gin.HandlerFunc {
	return func(c *gin.Context) {
		caller, ok := c.Request.Context().Value(imageStudioCallerKey{}).(ImageStudioCaller)
		if !ok || caller.UserID <= 0 {
			abortWithOpenAiMessage(c, http.StatusUnauthorized, common.TranslateMessage(c, i18n.MsgTokenInvalid))
			return
		}
		userCache, err := model.GetUserCache(caller.UserID)
		if errors.Is(err, gorm.ErrRecordNotFound) {
			abortWithOpenAiMessage(c, http.StatusUnauthorized, common.TranslateMessage(c, i18n.MsgTokenInvalid))
			return
		}
		if err != nil {
			abortWithOpenAiMessage(c, http.StatusInternalServerError, common.TranslateMessage(c, i18n.MsgDatabaseError))
			return
		}
		if userCache.Status != common.UserStatusEnabled {
			abortWithOpenAiMessage(c, http.StatusForbidden, common.TranslateMessage(c, i18n.MsgAuthUserBanned))
			return
		}
		userCache.WriteContext(c)

		group := caller.Group
		if group == "" {
			group = userCache.Group
		}
		// The group is not checked against the user's usable groups: it is the
		// one the admin bound for Images and the caller (the studio runner, the only
		// code that can put one on the context) names it, whatever the user's own
		// group is. It must still exist in the group ratio list, as for a token.
		if !ratio_setting.ContainsGroupRatio(group) && group != "auto" {
			abortWithOpenAiMessage(c, http.StatusForbidden, i18n.T(c, i18n.MsgAuthTokenGroupDeprecated, map[string]any{"Group": group}))
			return
		}
		common.SetContextKey(c, constant.ContextKeyUsingGroup, group)

		c.Set("id", caller.UserID)
		tempToken := &model.Token{
			UserId:         caller.UserID,
			Name:           "image-studio-" + group,
			Group:          group,
			UnlimitedQuota: true,
		}
		if err := SetupContextForToken(c, tempToken); err != nil {
			return
		}
		c.Next()
	}
}
