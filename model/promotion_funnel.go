package model

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/samber/hot"
	"golang.org/x/sync/singleflight"
	"gorm.io/gorm"
)

const (
	promotionFunnelCacheTTL      = 5 * time.Minute
	promotionFunnelCacheCapacity = 512
	promotionFunnelUserBatchSize = 500
	// PromotionFunnelMaxTimestamp bounds start/end (unix seconds); 4102444800 is 2100-01-01.
	PromotionFunnelMaxTimestamp int64 = 4102444800
)

// PromotionStartChoices counts registered users by the start they picked on
// the post-sign-up chooser.
type PromotionStartChoices struct {
	Images     int `json:"images"`
	Playground int `json:"playground"`
	Coding     int `json:"coding"`
	API        int `json:"api"`
	Skipped    int `json:"skipped"`
	None       int `json:"none"`
}

// PromotionFunnel is the admin funnel of one promotion link. Clicks is the
// link's lifetime counter (it has no timestamps); every other number covers
// the users registered through the link inside the optional [start, end] range.
type PromotionFunnel struct {
	Clicks        int                   `json:"clicks"`
	Registrations int                   `json:"registrations"`
	StartChoices  PromotionStartChoices `json:"start_choices"`
	ImageUsers    int                   `json:"image_users"`
	PaidUsers     int                   `json:"paid_users"`
}

var promotionFunnelCache = hot.NewHotCache[string, PromotionFunnel](hot.LRU, promotionFunnelCacheCapacity).
	WithTTL(promotionFunnelCacheTTL).
	Build()

// ValidatePromotionFunnelRange checks the optional unix-second range (0 = open).
func ValidatePromotionFunnelRange(start int64, end int64) error {
	if start < 0 || end < 0 || start > PromotionFunnelMaxTimestamp || end > PromotionFunnelMaxTimestamp {
		return errors.New("invalid time range")
	}
	if start > 0 && end > 0 && end < start {
		return errors.New("end must not be earlier than start")
	}
	return nil
}

func classifyPromotionStartChoice(rawSetting string) string {
	if strings.TrimSpace(rawSetting) == "" {
		return "none"
	}
	var setting dto.UserSetting
	if err := common.UnmarshalJsonStr(rawSetting, &setting); err != nil {
		return "none"
	}
	switch setting.OnboardingUseCase {
	case PromotionRecommendedStartImages, PromotionRecommendedStartPlayground,
		PromotionRecommendedStartCoding, PromotionRecommendedStartAPI:
		return setting.OnboardingUseCase
	}
	if setting.OnboardingDismissed {
		return "skipped"
	}
	return "none"
}

var promotionFunnelFlights singleflight.Group

type promotionFunnelUserRow struct {
	Id      int
	Setting *string
}

// GetPromotionFunnel returns the (cached for five minutes) funnel of a link.
// The caller has already loaded the link, so an unknown link is a 404 there.
// Concurrent cache misses for the same link and range share one computation.
func GetPromotionFunnel(link *PromotionLink, start int64, end int64) (PromotionFunnel, error) {
	cacheKey := fmt.Sprintf("%d:%d:%d", link.Id, start, end)
	if cached, found, err := promotionFunnelCache.Get(cacheKey); err == nil && found {
		return cached, nil
	}

	result, err, _ := promotionFunnelFlights.Do(cacheKey, func() (any, error) {
		if cached, found, err := promotionFunnelCache.Get(cacheKey); err == nil && found {
			return cached, nil
		}
		funnel, err := computePromotionFunnel(link, start, end)
		if err != nil {
			return PromotionFunnel{}, err
		}
		promotionFunnelCache.Set(cacheKey, funnel)
		return funnel, nil
	})
	if err != nil {
		return PromotionFunnel{}, err
	}
	return result.(PromotionFunnel), nil
}

func computePromotionFunnel(link *PromotionLink, start int64, end int64) (PromotionFunnel, error) {
	// The users registered through the link in the range, as a subquery: the counts below are
	// done by the database and no user id list is ever loaded into memory.
	registered := func() *gorm.DB {
		query := DB.Model(&PromotionRegistration{}).Where("promotion_link_id = ?", link.Id)
		if start > 0 {
			query = query.Where("created_at >= ?", start)
		}
		if end > 0 {
			query = query.Where("created_at <= ?", end)
		}
		return query.Select("user_id")
	}

	var registrations int64
	if err := registered().Distinct("user_id").Count(&registrations).Error; err != nil {
		return PromotionFunnel{}, err
	}
	funnel := PromotionFunnel{Clicks: link.Clicks, Registrations: int(registrations)}

	var imageUsers int64
	if err := DB.Model(&ImageJob{}).
		Where("status = ?", ImageJobSucceeded).
		Where("user_id IN (?)", registered()).
		Distinct("user_id").Count(&imageUsers).Error; err != nil {
		return PromotionFunnel{}, err
	}
	funnel.ImageUsers = int(imageUsers)

	var paidUsers int64
	if err := DB.Model(&TopUp{}).
		Where("status = ?", common.TopUpStatusSuccess).
		Where("user_id IN (?)", registered()).
		Distinct("user_id").Count(&paidUsers).Error; err != nil {
		return PromotionFunnel{}, err
	}
	funnel.PaidUsers = int(paidUsers)

	// The start choice lives in the users' setting JSON, which is decoded in Go: read it in
	// id-ordered pages of the registered users (keyset, no OFFSET).
	seen := 0
	lastId := 0
	for {
		var rows []promotionFunnelUserRow
		if err := DB.Model(&User{}).
			Where("id IN (?)", registered()).
			Where("id > ?", lastId).
			Order("id").Limit(promotionFunnelUserBatchSize).
			Select("id", "setting").Scan(&rows).Error; err != nil {
			return PromotionFunnel{}, err
		}
		for _, row := range rows {
			rawSetting := ""
			if row.Setting != nil {
				rawSetting = *row.Setting
			}
			switch classifyPromotionStartChoice(rawSetting) {
			case PromotionRecommendedStartImages:
				funnel.StartChoices.Images++
			case PromotionRecommendedStartPlayground:
				funnel.StartChoices.Playground++
			case PromotionRecommendedStartCoding:
				funnel.StartChoices.Coding++
			case PromotionRecommendedStartAPI:
				funnel.StartChoices.API++
			case "skipped":
				funnel.StartChoices.Skipped++
			default:
				funnel.StartChoices.None++
			}
			lastId = row.Id
		}
		seen += len(rows)
		if len(rows) < promotionFunnelUserBatchSize {
			break
		}
	}
	// A deleted user has no row; count them as having made no choice.
	if missing := funnel.Registrations - seen; missing > 0 {
		funnel.StartChoices.None += missing
	}
	return funnel, nil
}
