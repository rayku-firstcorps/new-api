package controller

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSEOEndpointsUseConfiguredPublicAddress(t *testing.T) {
	gin.SetMode(gin.TestMode)
	originalAddress := system_setting.ServerAddress
	t.Cleanup(func() { system_setting.ServerAddress = originalAddress })
	system_setting.ServerAddress = "https://gateway.example.com/"

	engine := gin.New()
	engine.GET("/robots.txt", RobotsTxt)
	engine.GET("/sitemap.xml", SitemapXML)

	robotsRecorder := httptest.NewRecorder()
	robotsRequest := httptest.NewRequest(http.MethodGet, "/robots.txt", nil)
	engine.ServeHTTP(robotsRecorder, robotsRequest)
	require.Equal(t, http.StatusOK, robotsRecorder.Code)
	assert.Contains(t, robotsRecorder.Body.String(), "Sitemap: https://gateway.example.com/sitemap.xml")
	assert.Contains(t, robotsRecorder.Body.String(), "Disallow: /api")
	assert.Contains(t, robotsRecorder.Body.String(), "Disallow: /system-settings")

	sitemapRecorder := httptest.NewRecorder()
	sitemapRequest := httptest.NewRequest(http.MethodGet, "/sitemap.xml", nil)
	engine.ServeHTTP(sitemapRecorder, sitemapRequest)
	require.Equal(t, http.StatusOK, sitemapRecorder.Code)
	assert.Contains(t, sitemapRecorder.Header().Get("Content-Type"), "application/xml")
	assert.Contains(t, sitemapRecorder.Body.String(), "<loc>https://gateway.example.com/</loc>")
	assert.Contains(t, sitemapRecorder.Body.String(), "<loc>https://gateway.example.com/docs</loc>")
	assert.False(t, strings.Contains(sitemapRecorder.Body.String(), "/dashboard"))
	assert.False(t, strings.Contains(sitemapRecorder.Body.String(), "/api/"))
}

func TestPublicSiteURLRejectsInvalidConfiguredAddress(t *testing.T) {
	originalAddress := system_setting.ServerAddress
	t.Cleanup(func() { system_setting.ServerAddress = originalAddress })
	system_setting.ServerAddress = "javascript:alert(1)"

	assert.Equal(t, "http://localhost:3000", publicSiteURL())

	system_setting.ServerAddress = "https://user:secret@example.com"
	assert.Equal(t, "http://localhost:3000", publicSiteURL())
}

func TestSitemapListsImagesOnlyWhenModuleIsPublic(t *testing.T) {
	gin.SetMode(gin.TestMode)
	originalAddress := system_setting.ServerAddress
	common.OptionMapRWMutex.Lock()
	originalOptions := common.OptionMap
	common.OptionMapRWMutex.Unlock()
	t.Cleanup(func() {
		system_setting.ServerAddress = originalAddress
		common.OptionMapRWMutex.Lock()
		common.OptionMap = originalOptions
		common.OptionMapRWMutex.Unlock()
	})
	system_setting.ServerAddress = "https://gateway.example.com"

	engine := gin.New()
	engine.GET("/sitemap.xml", SitemapXML)
	sitemap := func(modules string) string {
		common.OptionMapRWMutex.Lock()
		common.OptionMap = map[string]string{"HeaderNavModules": modules}
		common.OptionMapRWMutex.Unlock()
		recorder := httptest.NewRecorder()
		engine.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/sitemap.xml", nil))
		require.Equal(t, http.StatusOK, recorder.Code)
		return recorder.Body.String()
	}

	for _, modules := range []string{"", `{"images":{"enabled":false}}`, `{"images":{"enabled":true,"requireAuth":true}}`} {
		body := sitemap(modules)
		assert.NotContains(t, body, "/images", modules)
		assert.Contains(t, body, "<loc>https://gateway.example.com/pricing</loc>")
	}
	body := sitemap(`{"images":{"enabled":true,"requireAuth":false}}`)
	assert.Contains(t, body, "<loc>https://gateway.example.com/images</loc>")
	assert.Contains(t, body, "<loc>https://gateway.example.com/images/gallery</loc>")
	assert.Contains(t, body, "<loc>https://gateway.example.com/pricing</loc>")
	assert.Len(t, publicSitemapPaths, 7, "the shared path list is not modified by the request")
}
