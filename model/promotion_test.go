package model

import (
	"fmt"
	"sync"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func setupPromotionTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	dsn := fmt.Sprintf("file:%s?mode=memory&cache=shared", t.Name())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	require.NoError(t, err)
	oldDB := DB
	oldLogDB := LOG_DB
	oldOptionMap := common.OptionMap
	oldMainDatabaseType := common.MainDatabaseType()
	oldLogDatabaseType := common.LogDatabaseType()
	DB = db
	LOG_DB = db
	common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	common.OptionMap = make(map[string]string)
	t.Cleanup(func() {
		DB = oldDB
		LOG_DB = oldLogDB
		common.OptionMap = oldOptionMap
		common.SetDatabaseTypes(oldMainDatabaseType, oldLogDatabaseType)
	})
	require.NoError(t, db.AutoMigrate(&User{}, &PromotionLink{}, &PromotionRegistration{}, &Option{}, &Log{}))
	return db
}

func TestApplyPromotionRegistrationWithTxTrialCoupon(t *testing.T) {
	db := setupPromotionTestDB(t)
	link := &PromotionLink{
		Code:             "trial-code",
		Name:             "trial",
		ChannelTag:       "summer",
		ActivityType:     PromotionActivityTrialCoupon,
		TrialCouponQuota: DefaultPromotionTrialCouponQuota(),
		Enabled:          true,
	}
	user := &User{Username: "u1", Email: "", Quota: 0}
	require.NoError(t, db.Create(link).Error)
	require.NoError(t, db.Create(user).Error)

	err := db.Transaction(func(tx *gorm.DB) error {
		return ApplyPromotionRegistrationWithTx(tx, user, link, "127.0.0.1", "ua")
	})
	require.NoError(t, err)

	var updatedUser User
	require.NoError(t, db.First(&updatedUser, user.Id).Error)
	require.Equal(t, 0, updatedUser.Quota)

	registration, err := GetPromotionRegistrationByUserID(user.Id)
	require.NoError(t, err)
	require.Equal(t, PromotionActivityTrialCoupon, registration.ActivityType)
	require.Equal(t, PromotionRewardStatusPendingEmail, registration.RewardStatus)
	require.Equal(t, DefaultPromotionTrialCouponQuota(), registration.RewardQuota)
	require.Equal(t, 0, registration.GrantedQuota)
}

func TestClaimPromotionReward(t *testing.T) {
	db := setupPromotionTestDB(t)
	common.OptionMap[OptionKeyPromotionRewardAllowedEmailDomains] = `["gmail.com"]`
	link := &PromotionLink{
		Code:             "trial-claim",
		Name:             "trial",
		ChannelTag:       "summer",
		ActivityType:     PromotionActivityTrialCoupon,
		TrialCouponQuota: 123,
		Enabled:          true,
	}
	user := &User{Username: "u2", Email: "user@gmail.com", Quota: 0}
	require.NoError(t, db.Create(link).Error)
	require.NoError(t, db.Create(user).Error)
	require.NoError(t, db.Create(&PromotionRegistration{
		PromotionLinkId: link.Id,
		Code:            link.Code,
		ChannelTag:      link.ChannelTag,
		UserId:          user.Id,
		Username:        user.Username,
		ActivityType:    PromotionActivityTrialCoupon,
		RewardStatus:    PromotionRewardStatusPendingEmail,
		RewardQuota:     123,
	}).Error)

	registration, err := ClaimPromotionReward(user.Id)
	require.NoError(t, err)
	require.Equal(t, PromotionRewardStatusGranted, registration.RewardStatus)
	require.Equal(t, 123, registration.GrantedQuota)

	var updatedUser User
	require.NoError(t, db.First(&updatedUser, user.Id).Error)
	require.Equal(t, 123, updatedUser.Quota)
}

func TestValidatePromotionRewardBannerConfigRejectsScript(t *testing.T) {
	config := PromotionRewardBannerConfig{
		ContentFormat: PromotionBannerContentFormatHTML,
		Content:       `<script>alert(1)</script>`,
	}
	err := ValidatePromotionRewardBannerConfig(&config)
	require.Error(t, err)
}

func TestClearBindingBlocksEmailRemovalAfterTrialRewardClaimed(t *testing.T) {
	db := setupPromotionTestDB(t)
	user := &User{Username: "u3", Email: "user@gmail.com", Quota: 123}
	require.NoError(t, db.Create(user).Error)
	require.NoError(t, db.Create(&PromotionRegistration{
		UserId:       user.Id,
		Username:     user.Username,
		ActivityType: PromotionActivityTrialCoupon,
		RewardStatus: PromotionRewardStatusGranted,
		RewardQuota:  123,
		GrantedQuota: 123,
	}).Error)

	err := user.ClearBinding("email")
	require.Error(t, err)

	var updatedUser User
	require.NoError(t, db.First(&updatedUser, user.Id).Error)
	require.Equal(t, "user@gmail.com", updatedUser.Email)
}

func TestClearBindingAllowsEmailRemovalBeforeTrialRewardClaimed(t *testing.T) {
	db := setupPromotionTestDB(t)
	user := &User{Username: "u4", Email: "user@gmail.com"}
	require.NoError(t, db.Create(user).Error)
	require.NoError(t, db.Create(&PromotionRegistration{
		UserId:       user.Id,
		Username:     user.Username,
		ActivityType: PromotionActivityTrialCoupon,
		RewardStatus: PromotionRewardStatusPendingEmail,
		RewardQuota:  123,
		GrantedQuota: 0,
	}).Error)

	err := user.ClearBinding("email")
	require.NoError(t, err)

	var updatedUser User
	require.NoError(t, db.First(&updatedUser, user.Id).Error)
	require.Equal(t, "", updatedUser.Email)
}

func TestPromotionLinkRecommendedStartDefaultAndValidation(t *testing.T) {
	db := setupPromotionTestDB(t)
	link := &PromotionLink{Code: "rs-default", Name: "n", ChannelTag: "c", ActivityType: PromotionActivityNone, Enabled: true}
	require.NoError(t, CreatePromotionLink(link))
	stored, err := GetPromotionLinkByID(link.Id)
	require.NoError(t, err)
	require.Equal(t, PromotionRecommendedStartNone, stored.RecommendedStart)

	// A row written before the column existed reads back as none.
	require.NoError(t, db.Model(&PromotionLink{}).Where("id = ?", link.Id).Update("recommended_start", "").Error)
	stored, err = GetPromotionLinkByID(link.Id)
	require.NoError(t, err)
	require.Equal(t, PromotionRecommendedStartNone, stored.ToPublic().RecommendedStart)

	for _, value := range []string{"images", "playground", "coding", "api", "none"} {
		update := *stored
		update.RecommendedStart = value
		require.NoError(t, UpdatePromotionLink(&update), value)
		stored, err = GetPromotionLinkByID(link.Id)
		require.NoError(t, err)
		require.Equal(t, value, stored.RecommendedStart)
	}
	for _, value := range []string{"Images", "dashboard", "images;", "/images"} {
		bad := &PromotionLink{Code: "rs-bad-" + value, Name: "n", ChannelTag: "c", RecommendedStart: value}
		require.Error(t, CreatePromotionLink(bad), value)
		update := *stored
		update.RecommendedStart = value
		require.Error(t, UpdatePromotionLink(&update), value)
	}
	stored, err = GetPromotionLinkByID(link.Id)
	require.NoError(t, err)
	require.Equal(t, PromotionRecommendedStartNone, stored.RecommendedStart)
}

func TestGetPromotionFunnelCountsAcrossPagesAndSharesConcurrentMisses(t *testing.T) {
	db := setupPromotionTestDB(t)
	require.NoError(t, db.AutoMigrate(&ImageJob{}, &TopUp{}))
	link := &PromotionLink{Code: "funnel-pages", Name: "f", ChannelTag: "c", ActivityType: PromotionActivityNone, Enabled: true, Clicks: 9}
	require.NoError(t, db.Create(link).Error)

	// More registered users than one page (500), plus a registration whose user no longer exists.
	total := promotionFunnelUserBatchSize*2 + 3
	users := make([]User, 0, total)
	for i := range total {
		setting := ""
		switch i % 3 {
		case 0:
			setting = `{"onboarding_use_case":"images"}`
		case 1:
			setting = `{"onboarding_use_case":"api"}`
		}
		users = append(users, User{Username: fmt.Sprintf("pg-%d", i), AffCode: fmt.Sprintf("pg-aff-%d", i), Setting: setting})
	}
	require.NoError(t, db.CreateInBatches(&users, 100).Error)
	registrations := make([]PromotionRegistration, 0, total+1)
	for _, user := range users {
		registrations = append(registrations, PromotionRegistration{
			PromotionLinkId: link.Id, Code: link.Code, UserId: user.Id, Username: user.Username,
			ActivityType: PromotionActivityNone, RewardStatus: PromotionRewardStatusNone, CreatedAt: 1000,
		})
	}
	// A registration whose user no longer exists counts as no choice.
	registrations = append(registrations,
		PromotionRegistration{PromotionLinkId: link.Id, Code: link.Code, UserId: 987654, Username: "gone", ActivityType: PromotionActivityNone, RewardStatus: PromotionRewardStatusNone, CreatedAt: 1000},
	)
	require.NoError(t, db.CreateInBatches(&registrations, 100).Error)

	for index, job := range []ImageJob{
		{UserId: users[0].Id, Status: ImageJobSucceeded},
		{UserId: users[0].Id, Status: ImageJobSucceeded},
		{UserId: users[1].Id, Status: ImageJobSucceeded},
		{UserId: users[2].Id, Status: "failed"},
	} {
		job.PublicId = fmt.Sprintf("pgjob%d", index)
		job.IdempotencyKey = fmt.Sprintf("pg-idem-%d", index)
		job.Kind, job.Model, job.Size, job.Quality, job.N, job.UsingGroup = "generate", "m", "1024x1024", "auto", 1, "default"
		require.NoError(t, db.Create(&job).Error)
	}
	require.NoError(t, db.Create(&TopUp{UserId: users[1].Id, TradeNo: "pg-t1", Status: common.TopUpStatusSuccess}).Error)
	require.NoError(t, db.Create(&TopUp{UserId: users[1].Id, TradeNo: "pg-t2", Status: common.TopUpStatusSuccess}).Error)
	require.NoError(t, db.Create(&TopUp{UserId: users[2].Id, TradeNo: "pg-t3", Status: common.TopUpStatusPending}).Error)

	const start, end = int64(900), int64(1100)
	results := make([]PromotionFunnel, 6)
	var wg sync.WaitGroup
	for i := range results {
		wg.Go(func() {
			funnel, err := GetPromotionFunnel(link, start, end)
			assert.NoError(t, err)
			results[i] = funnel
		})
	}
	wg.Wait()

	// i%3==0 -> images (indexes 0,3,..), i%3==1 -> api, i%3==2 -> no choice; +1 for the missing user.
	images := (total + 2) / 3
	api := (total + 1) / 3
	want := PromotionFunnel{
		Clicks:        9,
		Registrations: total + 1,
		StartChoices:  PromotionStartChoices{Images: images, API: api, None: total - images - api + 1},
		ImageUsers:    2,
		PaidUsers:     1,
	}
	for _, got := range results {
		assert.Equal(t, want, got)
	}

	// A range that excludes every registration is a different cache key and counts nothing.
	empty, err := GetPromotionFunnel(link, 2000, 3000)
	require.NoError(t, err)
	assert.Equal(t, PromotionFunnel{Clicks: 9}, empty)
}
