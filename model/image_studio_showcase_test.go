package model

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// The embedded manifest is a verbatim copy of KuCode's samples.json. Pinning its
// hash keeps the seeded prompts from drifting; the optional comparison below
// checks the copy against the original when that file is on this machine.
const imageStudioSamplesSHA256 = "4d3baa5be751a88f18d1b166b00c52cec993e61eeb81518fdd200e89bcf02fc0"

func prepareShowcaseSeedTest(t *testing.T) {
	t.Helper()
	openImageStudioTestDB(t)
	require.NoError(t, DB.AutoMigrate(&Option{}))
	require.NoError(t, DB.Session(&gorm.Session{AllowGlobalUpdate: true}).Delete(&Option{}).Error)
	previousMaster := common.IsMasterNode
	common.IsMasterNode = true
	t.Cleanup(func() { common.IsMasterNode = previousMaster })
}

func listTemplatesByDisplayOrder(t *testing.T) []ImageGenerationTemplate {
	t.Helper()
	var templates []ImageGenerationTemplate
	require.NoError(t, DB.Order("sort DESC, id DESC").Find(&templates).Error)
	return templates
}

func TestImageStudioShowcaseSeedWritesOnce(t *testing.T) {
	prepareShowcaseSeedTest(t)

	require.NoError(t, SeedImageStudioShowcase())
	templates := listTemplatesByDisplayOrder(t)
	require.Len(t, templates, 12)
	first, last := templates[0], templates[11]
	assert.Equal(t, "Lighthouse dusk", first.Title)
	assert.Equal(t, "/image-samples/01-lighthouse-dusk.webp", first.ImageUrl)
	assert.Equal(t, "/image-samples/01-lighthouse-dusk-thumb.webp", first.ThumbUrl)
	assert.Equal(t, "gpt-image-2.6-sunburst", first.Model)
	require.NotNil(t, first.Width)
	require.NotNil(t, first.Height)
	assert.Equal(t, [2]int{1536, 1024}, [2]int{*first.Width, *first.Height})
	assert.Equal(t, "", first.Description)
	assert.Equal(t, "[]", first.Tags)
	assert.True(t, first.Visible)
	assert.Equal(t, "/image-samples/11-cabin-reading-room.webp", last.ImageUrl)
	assert.Equal(t, "Cabin reading room", last.Title)
	assert.Equal(t, "Fox watercolor a", templates[4].Title)
	assert.Equal(t, [2]int{1672, 941}, [2]int{*templates[3].Width, *templates[3].Height})
	assert.Equal(t, []string{}, first.GetTagList())

	// A second start writes nothing.
	require.NoError(t, SeedImageStudioShowcase())
	var count int64
	require.NoError(t, DB.Model(&ImageGenerationTemplate{}).Count(&count).Error)
	assert.EqualValues(t, 12, count)

	// An admin's deletions are never written back, not even when the table is empty.
	require.NoError(t, DB.Session(&gorm.Session{AllowGlobalUpdate: true}).Delete(&ImageGenerationTemplate{}).Error)
	require.NoError(t, SeedImageStudioShowcase())
	require.NoError(t, DB.Model(&ImageGenerationTemplate{}).Count(&count).Error)
	assert.EqualValues(t, 0, count)
}

func TestImageStudioShowcaseSeedSkips(t *testing.T) {
	t.Run("not the master node", func(t *testing.T) {
		prepareShowcaseSeedTest(t)
		common.IsMasterNode = false
		require.NoError(t, SeedImageStudioShowcase())
		var count int64
		require.NoError(t, DB.Model(&ImageGenerationTemplate{}).Count(&count).Error)
		assert.EqualValues(t, 0, count)
		require.NoError(t, DB.Model(&Option{}).Count(&count).Error)
		assert.EqualValues(t, 0, count)
	})
	t.Run("table already has templates", func(t *testing.T) {
		prepareShowcaseSeedTest(t)
		require.NoError(t, DB.Create(&ImageGenerationTemplate{Title: "Mine", Prompt: "p", ImageUrl: "/x.webp", Visible: true}).Error)
		require.NoError(t, SeedImageStudioShowcase())
		var count int64
		require.NoError(t, DB.Model(&ImageGenerationTemplate{}).Count(&count).Error)
		assert.EqualValues(t, 1, count)
		// The option is set, so deleting the last template later does not reseed.
		require.NoError(t, DB.Session(&gorm.Session{AllowGlobalUpdate: true}).Delete(&ImageGenerationTemplate{}).Error)
		require.NoError(t, SeedImageStudioShowcase())
		require.NoError(t, DB.Model(&ImageGenerationTemplate{}).Count(&count).Error)
		assert.EqualValues(t, 0, count)
	})
}

func TestImageStudioShowcasePromptsMatchSamplesJSON(t *testing.T) {
	digest := sha256.Sum256(imageStudioShowcaseSamplesJSON)
	require.Equal(t, imageStudioSamplesSHA256, hex.EncodeToString(digest[:]), "the embedded manifest must stay a verbatim copy of samples.json")

	templates, err := buildImageStudioShowcaseTemplates()
	require.NoError(t, err)
	require.Len(t, templates, 12)

	var original imageStudioShowcaseManifest
	if source := os.Getenv("IMAGE_STUDIO_SAMPLES_JSON"); source != "" {
		raw, err := os.ReadFile(source)
		require.NoError(t, err)
		assert.Equal(t, imageStudioShowcaseSamplesJSON, raw)
		require.NoError(t, common.Unmarshal(raw, &original))
	} else {
		require.NoError(t, common.Unmarshal(imageStudioShowcaseSamplesJSON, &original))
	}
	require.Len(t, original.Images, len(templates))
	for i, sample := range original.Images {
		assert.Equal(t, sample.Prompt, templates[i].Prompt, "prompt %d must be verbatim", i)
		assert.Equal(t, sample.Width, *templates[i].Width)
		assert.Equal(t, sample.Height, *templates[i].Height)
		assert.Equal(t, original.Model, templates[i].Model)
		assert.True(t, IsSafeImageTemplateURL(templates[i].ImageUrl))
		assert.True(t, IsSafeImageTemplateURL(templates[i].ThumbUrl))
	}
}

func TestImageStudioShowcaseAssetsExist(t *testing.T) {
	dir := "../web/public/image-samples/"
	if _, err := os.Stat(dir); err != nil {
		t.Skip("the web sources are not in this tree")
	}
	templates, err := buildImageStudioShowcaseTemplates()
	require.NoError(t, err)
	for _, template := range templates {
		for _, url := range []string{template.ImageUrl, template.ThumbUrl} {
			_, err := os.Stat(dir + strings.TrimPrefix(url, "/image-samples/"))
			assert.NoError(t, err, url)
		}
	}
}

func TestIsSafeImageTemplateURL(t *testing.T) {
	tests := []struct {
		url  string
		safe bool
	}{
		{"/image-samples/01-lighthouse-dusk.webp", true},
		{"/api/images/img_abcdefghij0123456789/file", true},
		{"/a..b/file.webp", true},
		{"https://cdn.example.com/a.webp?x=1", true},
		{"https://cdn.example.com:8443/a.webp", true},
		{"HTTPS://cdn.example.com/a.webp", true},
		{"", false},
		{"//evil.example.com/a.webp", false},
		{"/\\evil.example.com/a.webp", false},
		{"/a\\b.webp", false},
		{"/a/../b.webp", false},
		{"/..", false},
		{"/a/%2e%2e/b.webp", false},
		{"/a/%2E%2E/b.webp", false},
		{"/%2F/evil.example.com", false},
		{"/a/%zz", false},
		{"http://cdn.example.com/a.webp", false},
		{"javascript:alert(1)", false},
		{"data:image/png;base64,AAAA", false},
		{"ftp://cdn.example.com/a.webp", false},
		{"relative/path.webp", false},
		{"https:///a.webp", false},
		{"https://user:pass@cdn.example.com/a.webp", false},
		{"https://cdn.example.com/a b.webp", false},
		{" /a.webp", false},
		{"/a.webp\n", false},
		{"/a\x00.webp", false},
		{"/" + strings.Repeat("a", 2048), false},
	}
	for _, test := range tests {
		assert.Equal(t, test.safe, IsSafeImageTemplateURL(test.url), "%q", test.url)
	}
}

func TestImageGenerationTemplateWritesAreValidated(t *testing.T) {
	openImageStudioTestDB(t)
	width, height, huge := 1024, 768, 99999
	valid := func() *ImageGenerationTemplateInput {
		return &ImageGenerationTemplateInput{
			Title: "T", Prompt: "p", ImageUrl: "/image-samples/a.webp", ImageUrls: `["/image-samples/a.webp","https://cdn.example.com/b.webp"]`,
			ThumbUrl: "/image-samples/a-thumb.webp", Width: &width, Height: &height, Model: "m", Tags: "[]", Visible: true,
		}
	}
	created, err := AdminCreateImageGenerationTemplate(valid())
	require.NoError(t, err)
	assert.Equal(t, "/image-samples/a-thumb.webp", created.ThumbUrl)

	invalid := map[string]func(*ImageGenerationTemplateInput){
		"image_url":               func(in *ImageGenerationTemplateInput) { in.ImageUrl = "http://cdn.example.com/a.webp" },
		"thumb_url":               func(in *ImageGenerationTemplateInput) { in.ThumbUrl = "//evil.example.com/t.webp" },
		"image_urls":              func(in *ImageGenerationTemplateInput) { in.ImageUrls = `["/ok.webp","javascript:alert(1)"]` },
		"image_urls not an array": func(in *ImageGenerationTemplateInput) { in.ImageUrls = "/ok.webp" },
		"width":                   func(in *ImageGenerationTemplateInput) { in.Width = &huge },
		"height only":             func(in *ImageGenerationTemplateInput) { in.Width = nil },
		"model":                   func(in *ImageGenerationTemplateInput) { in.Model = strings.Repeat("m", 129) },
	}
	for name, mutate := range invalid {
		input := valid()
		mutate(input)
		var message *common.Message
		_, err := AdminCreateImageGenerationTemplate(input)
		require.ErrorAs(t, err, &message, name)
		_, err = AdminUpdateImageGenerationTemplate(created.Id, input)
		require.ErrorAs(t, err, &message, name)
	}
	stored, err := AdminGetImageGenerationTemplateById(created.Id)
	require.NoError(t, err)
	assert.Equal(t, "/image-samples/a.webp", stored.ImageUrl, "a rejected update leaves the row alone")

	// A template saved before the check keeps its old address, so an admin can
	// still hide it; changing the address to another unsafe one is refused.
	legacy := &ImageGenerationTemplate{Title: "Old", Prompt: "p", ImageUrl: "http://cdn.example.com/old.png", Visible: true}
	require.NoError(t, DB.Create(legacy).Error)
	hide := &ImageGenerationTemplateInput{Title: "Old", Prompt: "p", ImageUrl: legacy.ImageUrl, Visible: false}
	updated, err := AdminUpdateImageGenerationTemplate(legacy.Id, hide)
	require.NoError(t, err)
	assert.False(t, updated.Visible)
	hide.ImageUrl = "http://cdn.example.com/other.png"
	_, err = AdminUpdateImageGenerationTemplate(legacy.Id, hide)
	assert.Error(t, err)

	// Batch import skips rows that fail validation and keeps the others.
	bad := valid()
	bad.ImageUrl = "javascript:alert(1)"
	imported, err := AdminBatchCreateImageGenerationTemplates([]ImageGenerationTemplateInput{*valid(), *bad})
	require.NoError(t, err)
	assert.Equal(t, 1, imported)
}

func TestImageGenerationTemplatePublicViewsCarryNewFields(t *testing.T) {
	openImageStudioTestDB(t)
	width, height := 1536, 1024
	long := strings.Repeat("a long prompt ", 20)
	created, err := AdminCreateImageGenerationTemplate(&ImageGenerationTemplateInput{
		Title: "T", Prompt: long, ImageUrl: "/image-samples/a.webp", ThumbUrl: "/image-samples/a-thumb.webp",
		Width: &width, Height: &height, Model: "m", Tags: "[]", Visible: true,
	})
	require.NoError(t, err)

	item := created.ToListItem()
	assert.Equal(t, long, item.Prompt, "the list carries the full prompt")
	assert.True(t, strings.HasSuffix(item.PromptExcerpt, "..."), "the excerpt stays")
	assert.Equal(t, "/image-samples/a-thumb.webp", item.ThumbUrl)
	assert.Equal(t, "m", item.Model)
	assert.Equal(t, [2]int{1536, 1024}, [2]int{*item.Width, *item.Height})
	detail := created.ToDetail()
	assert.Equal(t, [2]int{1536, 1024}, [2]int{*detail.Width, *detail.Height})
	assert.Equal(t, "m", created.ToExportItem().Model)
}

// Rows written before the new columns existed read back with empty values.
func TestImageGenerationTemplateUpgradeKeepsLegacyRows(t *testing.T) {
	openImageStudioTestDB(t)
	type legacyTemplate struct {
		Id        int    `gorm:"primaryKey;autoIncrement"`
		Title     string `gorm:"not null;index"`
		Prompt    string `gorm:"type:text;not null"`
		ImageUrl  string `gorm:"not null"`
		Visible   bool   `gorm:"not null"`
		CreatedAt int64
		UpdatedAt int64
	}
	migrator := DB.Migrator()
	require.NoError(t, migrator.DropTable(&ImageGenerationTemplate{}))
	require.NoError(t, DB.Table("image_generation_templates").AutoMigrate(&legacyTemplate{}))
	require.NoError(t, DB.Table("image_generation_templates").Create(&legacyTemplate{Title: "Old", Prompt: "old prompt", ImageUrl: "https://cdn.example.com/old.png", Visible: true}).Error)

	for range 2 { // the migration is idempotent
		require.NoError(t, DB.AutoMigrate(&ImageGenerationTemplate{}))
	}
	for _, column := range []string{"width", "height", "thumb_url", "model"} {
		assert.True(t, migrator.HasColumn(&ImageGenerationTemplate{}, column), column)
	}
	templates, total, err := GetImageGenerationTemplates("", "", 1, 24)
	require.NoError(t, err)
	require.EqualValues(t, 1, total)
	item := templates[0].ToListItem()
	assert.Equal(t, "old prompt", item.Prompt)
	assert.Nil(t, item.Width)
	assert.Nil(t, item.Height)
	assert.Equal(t, "", item.ThumbUrl)
	assert.Equal(t, "", item.Model)
	assert.Equal(t, "https://cdn.example.com/old.png", item.ImageUrl, "old rows are not modified")
}
