package controller

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func setupPromotionControllerDB(t *testing.T) *gorm.DB {
	t.Helper()
	db := setupManageUserTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.PromotionLink{}, &model.PromotionRegistration{}, &model.Option{}, &model.ImageJob{}, &model.TopUp{}))
	return db
}

func promotionRequest(t *testing.T, router *gin.Engine, target string, token string) (int, map[string]any) {
	t.Helper()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, target, nil)
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	router.ServeHTTP(recorder, request)
	var body map[string]any
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &body))
	return recorder.Code, body
}

// The anonymous endpoint exposes display fields only.
func TestGetPublicPromotionLinkReturnsOnlyDisplayFields(t *testing.T) {
	db := setupPromotionControllerDB(t)
	link := model.PromotionLink{
		Code: "public-dto", Name: "n", ChannelTag: "secret-channel", ActivityType: model.PromotionActivityTrialCoupon,
		TrialCouponQuota: 777, RewardQuota: 5, FirstTopupRewardQuota: 9, FirstTopupMinAmount: 3, Enabled: true,
		MaxRegistrations: 100, CreatedBy: 7, RecommendedStart: model.PromotionRecommendedStartImages,
	}
	require.NoError(t, model.CreatePromotionLink(&link))
	require.NoError(t, db.Model(&link).Updates(map[string]any{"clicks": 41, "registrations": 12}).Error)

	router := gin.New()
	router.GET("/api/promotion/public/:code", GetPublicPromotionLinkByCode)
	code, body := promotionRequest(t, router, "/api/promotion/public/public-dto", "")
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, true, body["success"])
	data, ok := body["data"].(map[string]any)
	require.True(t, ok)

	keys := make([]string, 0, len(data))
	for key := range data {
		keys = append(keys, key)
	}
	assert.ElementsMatch(t, []string{
		"code", "landing_title", "landing_content_format", "landing_content", "landing_image_url", "landing_image_position",
		"landing_min_width", "landing_min_height", "landing_primary_button", "landing_secondary_button",
		"activity_type", "display_reward_quota", "recommended_start",
	}, keys)
	assert.EqualValues(t, 777, data["display_reward_quota"])
	assert.Equal(t, "images", data["recommended_start"])
	for _, hidden := range []string{"id", "channel_tag", "clicks", "registrations", "max_registrations", "first_topup_reward_quota",
		"first_topup_min_amount", "first_topup_count", "enabled", "expires_at", "created_by", "created_at", "updated_at", "reward_quota", "trial_coupon_quota"} {
		assert.NotContains(t, data, hidden)
	}

	// An unavailable link still answers with the old failure shape.
	require.NoError(t, db.Model(&link).Update("enabled", false).Error)
	_, body = promotionRequest(t, router, "/api/promotion/public/public-dto", "")
	assert.Equal(t, false, body["success"])
	assert.NotContains(t, body, "data")
}

func TestPromotionPublicDisplayRewardQuotaFollowsActivityType(t *testing.T) {
	setupPromotionControllerDB(t)
	cases := []struct {
		link model.PromotionLink
		want int
	}{
		{model.PromotionLink{Code: "q", Name: "q", ChannelTag: "c", ActivityType: model.PromotionActivityQuotaReward, RewardQuota: 123, TrialCouponQuota: 9, Enabled: true}, 123},
		{model.PromotionLink{Code: "t", Name: "t", ChannelTag: "c", ActivityType: model.PromotionActivityTrialCoupon, TrialCouponQuota: 456, RewardQuota: 9, Enabled: true}, 456},
		{model.PromotionLink{Code: "n", Name: "n", ChannelTag: "c", ActivityType: model.PromotionActivityNone, RewardQuota: 9, TrialCouponQuota: 9, Enabled: true}, 0},
	}
	for _, tc := range cases {
		link := tc.link
		require.NoError(t, model.CreatePromotionLink(&link))
		public := link.ToPublic()
		assert.Equal(t, tc.want, public.DisplayRewardQuota, tc.link.ActivityType)
		assert.Equal(t, "none", public.RecommendedStart)
	}
}

func TestGetSelfPromotionRewardReturnsRecommendedStartOfOwnAttribution(t *testing.T) {
	db := setupPromotionControllerDB(t)
	images := model.PromotionLink{Code: "rec-images", Name: "i", ChannelTag: "c", ActivityType: model.PromotionActivityNone, Enabled: true, RecommendedStart: "images"}
	plain := model.PromotionLink{Code: "rec-none", Name: "p", ChannelTag: "c", ActivityType: model.PromotionActivityNone, Enabled: true}
	gone := model.PromotionLink{Code: "rec-gone", Name: "g", ChannelTag: "c", ActivityType: model.PromotionActivityNone, Enabled: true, RecommendedStart: "api"}
	for _, link := range []*model.PromotionLink{&images, &plain, &gone} {
		require.NoError(t, model.CreatePromotionLink(link))
	}
	users := map[string]*model.User{}
	for _, name := range []string{"attributed", "plainlink", "deleted", "unattributed"} {
		user := &model.User{Username: name, Role: common.RoleCommonUser, Status: common.UserStatusEnabled, AffCode: "aff-" + name}
		require.NoError(t, db.Create(user).Error)
		users[name] = user
	}
	for name, link := range map[string]*model.PromotionLink{"attributed": &images, "plainlink": &plain, "deleted": &gone} {
		require.NoError(t, db.Create(&model.PromotionRegistration{
			PromotionLinkId: link.Id, Code: link.Code, ChannelTag: "c", UserId: users[name].Id, Username: name,
			ActivityType: model.PromotionActivityNone, RewardStatus: model.PromotionRewardStatusNone,
		}).Error)
	}
	require.NoError(t, db.Delete(&gone).Error)

	fetch := func(userId int) map[string]any {
		recorder := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(recorder)
		c.Request = httptest.NewRequest(http.MethodGet, "/api/user/self/promotion-reward", nil)
		c.Set("id", userId)
		GetSelfPromotionReward(c)
		var body struct {
			Success bool           `json:"success"`
			Data    map[string]any `json:"data"`
		}
		require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &body))
		require.True(t, body.Success)
		return body.Data
	}

	assert.Equal(t, "images", fetch(users["attributed"].Id)["recommended_start"])
	for _, name := range []string{"plainlink", "deleted", "unattributed"} {
		data := fetch(users[name].Id)
		assert.NotContains(t, data, "recommended_start", name)
		assert.Equal(t, false, data["has_pending_reward"], name)
	}
}

func TestGetPromotionFunnelCountsPermissionsAndUnknownLink(t *testing.T) {
	db := setupPromotionControllerDB(t)
	link := model.PromotionLink{Code: "funnel-link", Name: "f", ChannelTag: "c", ActivityType: model.PromotionActivityNone, Enabled: true}
	other := model.PromotionLink{Code: "funnel-other", Name: "o", ChannelTag: "c", ActivityType: model.PromotionActivityNone, Enabled: true}
	require.NoError(t, model.CreatePromotionLink(&link))
	require.NoError(t, model.CreatePromotionLink(&other))
	require.NoError(t, db.Model(&link).Update("clicks", 20).Error)

	settings := map[string]string{
		"images":  `{"onboarding_use_case":"images","onboarding_completed":true}`,
		"play":    `{"onboarding_use_case":"playground"}`,
		"coding":  `{"onboarding_use_case":"coding","language":"en"}`,
		"api":     `{"onboarding_use_case":"api"}`,
		"skipped": `{"onboarding_dismissed":true}`,
		"nothing": "",
		"garbage": "{not json",
		"outside": `{"onboarding_use_case":"images"}`,
	}
	userIds := map[string]int{}
	for name, setting := range settings {
		user := model.User{Username: "fn-" + name, Role: common.RoleCommonUser, Status: common.UserStatusEnabled, AffCode: "fn-aff-" + name, Setting: setting}
		require.NoError(t, db.Create(&user).Error)
		userIds[name] = user.Id
		target := link
		if name == "outside" {
			target = other
		}
		require.NoError(t, db.Create(&model.PromotionRegistration{
			PromotionLinkId: target.Id, Code: target.Code, ChannelTag: "c", UserId: user.Id, Username: user.Username,
			ActivityType: model.PromotionActivityNone, RewardStatus: model.PromotionRewardStatusNone, CreatedAt: 1000,
		}).Error)
	}
	// Two succeeded jobs for one user count once; a failed job and a job of a user outside the link do not count.
	for index, job := range []model.ImageJob{
		{UserId: userIds["images"], Status: model.ImageJobSucceeded},
		{UserId: userIds["images"], Status: model.ImageJobSucceeded},
		{UserId: userIds["play"], Status: "failed"},
		{UserId: userIds["outside"], Status: model.ImageJobSucceeded},
	} {
		job.PublicId = fmt.Sprintf("job%d", index)
		job.IdempotencyKey = fmt.Sprintf("idem-key-%d", index)
		job.Kind, job.Model, job.Size, job.Quality, job.N, job.UsingGroup = "generate", "m", "1024x1024", "auto", 1, "default"
		require.NoError(t, db.Create(&job).Error)
	}
	// Two successful top-ups for one user count once; a pending one does not.
	for index, topUp := range []model.TopUp{
		{UserId: userIds["api"], Status: common.TopUpStatusSuccess},
		{UserId: userIds["api"], Status: common.TopUpStatusSuccess},
		{UserId: userIds["coding"], Status: common.TopUpStatusPending},
		{UserId: userIds["outside"], Status: common.TopUpStatusSuccess},
	} {
		topUp.TradeNo = fmt.Sprintf("trade-%d", index)
		require.NoError(t, db.Create(&topUp).Error)
	}

	tokens := map[string]string{}
	for name, role := range map[string]int{"admin": common.RoleAdminUser, "member": common.RoleCommonUser} {
		operator := model.User{Username: "funnel-" + name, Role: role, Status: common.UserStatusEnabled, AuthVersion: 1, AffCode: "f-" + name}
		require.NoError(t, db.Create(&operator).Error)
		require.NoError(t, model.PublishUserAuthCache(operator.Id))
		bundle, err := service.CreateLoginSession(operator.Id, "password", "127.0.0.1", "funnel-test")
		require.NoError(t, err)
		tokens[name] = bundle.AccessToken
	}
	adminToken, memberToken := tokens["admin"], tokens["member"]
	router := gin.New()
	router.Use(middleware.RequestId())
	router.GET("/api/promotion/:id/funnel", middleware.AdminAuth(), GetPromotionFunnel)
	target := func(id any, query string) string { return fmt.Sprintf("/api/promotion/%v/funnel%s", id, query) }

	code, body := promotionRequest(t, router, target(link.Id, ""), memberToken)
	assert.Equal(t, http.StatusForbidden, code)
	assert.NotEqual(t, true, body["success"])
	code, _ = promotionRequest(t, router, target(link.Id, ""), "")
	assert.NotEqual(t, http.StatusOK, code)

	code, body = promotionRequest(t, router, target(link.Id, ""), adminToken)
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, true, body["success"], body["message"])
	data := body["data"].(map[string]any)
	assert.EqualValues(t, 20, data["clicks"])
	assert.EqualValues(t, 7, data["registrations"])
	assert.EqualValues(t, 1, data["image_users"])
	assert.EqualValues(t, 1, data["paid_users"])
	assert.Equal(t, map[string]any{"images": 1.0, "playground": 1.0, "coding": 1.0, "api": 1.0, "skipped": 1.0, "none": 2.0}, data["start_choices"])

	// Registrations were created at 1000: an excluding range gives zeros, an including one all seven.
	_, body = promotionRequest(t, router, target(link.Id, "?start=2000&end=3000"), adminToken)
	assert.EqualValues(t, 0, body["data"].(map[string]any)["registrations"])
	_, body = promotionRequest(t, router, target(link.Id, "?start=500&end=1500"), adminToken)
	assert.EqualValues(t, 7, body["data"].(map[string]any)["registrations"])
	for _, query := range []string{"?start=abc", "?start=-1", "?start=20&end=10", "?end=99999999999"} {
		_, body = promotionRequest(t, router, target(link.Id, query), adminToken)
		assert.Equal(t, false, body["success"], query)
	}

	code, body = promotionRequest(t, router, target(987654, ""), adminToken)
	assert.Equal(t, http.StatusNotFound, code)
	assert.Equal(t, false, body["success"])
}

func TestUpdatePromotionLinkKeepsRecommendedStartWhenOmittedAndValidatesWhenPresent(t *testing.T) {
	setupPromotionControllerDB(t)
	link := model.PromotionLink{Code: "upd-rec", Name: "u", ChannelTag: "c", ActivityType: model.PromotionActivityNone, Enabled: true, RecommendedStart: "images"}
	require.NoError(t, model.CreatePromotionLink(&link))

	router := gin.New()
	router.PUT("/api/promotion/:id", UpdatePromotionLink)
	put := func(body string) map[string]any {
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodPut, fmt.Sprintf("/api/promotion/%d", link.Id), strings.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(recorder, request)
		var response map[string]any
		require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &response))
		return response
	}
	stored := func() string {
		current, err := model.GetPromotionLinkByID(link.Id)
		require.NoError(t, err)
		return current.RecommendedStart
	}

	// The field is absent: the stored value stays, other fields still change.
	response := put(`{"code":"upd-rec","name":"renamed","channel_tag":"c","activity_type":"none","enabled":true}`)
	require.Equal(t, true, response["success"], response["message"])
	assert.Equal(t, "images", stored())
	current, err := model.GetPromotionLinkByID(link.Id)
	require.NoError(t, err)
	assert.Equal(t, "renamed", current.Name)

	// Present: it is validated and applied, including an explicit reset to none.
	response = put(`{"code":"upd-rec","name":"renamed","channel_tag":"c","activity_type":"none","enabled":true,"recommended_start":"bogus"}`)
	assert.Equal(t, false, response["success"])
	assert.Equal(t, "images", stored())
	response = put(`{"code":"upd-rec","name":"renamed","channel_tag":"c","activity_type":"none","enabled":true,"recommended_start":"playground"}`)
	require.Equal(t, true, response["success"], response["message"])
	assert.Equal(t, "playground", stored())
	response = put(`{"code":"upd-rec","name":"renamed","channel_tag":"c","activity_type":"none","enabled":true,"recommended_start":"none"}`)
	require.Equal(t, true, response["success"], response["message"])
	assert.Equal(t, "none", stored())
}
