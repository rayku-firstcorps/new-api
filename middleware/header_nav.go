package middleware

import (
	"fmt"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/gin-gonic/gin"
)

func HeaderNavModuleAuth(module string) gin.HandlerFunc {
	return func(c *gin.Context) {
		access := common.GetHeaderNavAccess(module)
		if !access.Enabled {
			// Keep root pricing management available without reopening the public model square.
			if module == "pricing" && c.GetHeader("Authorization") != "" {
				RootAuth()(c)
				return
			}
			c.JSON(http.StatusForbidden, gin.H{
				"success": false,
				"message": fmt.Sprintf("%s is disabled", module),
			})
			c.Abort()
			return
		}

		if access.RequireAuth {
			UserAuth()(c)
			return
		}

		TryUserAuth()(c)
	}
}

func HeaderNavModulePublicOrUserAuth(module string) gin.HandlerFunc {
	return func(c *gin.Context) {
		access := common.GetHeaderNavAccess(module)
		if !access.Enabled || access.RequireAuth {
			UserAuth()(c)
			return
		}

		TryUserAuth()(c)
	}
}

// HeaderNavModuleEnabled refuses a request while an admin has the module
// switched off. It does not look at the session: put it after UserAuth.
// message is the English key the web console translates and code the
// machine-readable error code.
func HeaderNavModuleEnabled(module, code, message string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if common.GetHeaderNavAccess(module).Enabled {
			c.Next()
			return
		}
		common.ApiErrorStatus(c, http.StatusForbidden, common.NewMessage(message), gin.H{"code": code})
		c.Abort()
	}
}
