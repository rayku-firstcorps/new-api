package model

import (
	_ "embed"
	"fmt"
	"net/url"
	"path"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// ImageStudioShowcaseSeededOptionKey is set once the Showcase templates were
// seeded (or the table already had rows), so templates an admin deletes later
// are never written back.
const ImageStudioShowcaseSeededOptionKey = "ImageStudioShowcaseSeeded"

const (
	imageTemplateMaxURLLength = 2048
	imageTemplateMaxModelLen  = 128
	imageTemplateMaxDimension = 16384
	imageTemplateSamplePath   = "/image-samples/"
)

// imageStudioShowcaseSamplesJSON is a byte-identical copy of the KuCode
// prompts/assets/image-samples/samples.json manifest. Its prompts are public
// seed text and must not be edited.
//
//go:embed image_studio_showcase_samples.json
var imageStudioShowcaseSamplesJSON []byte

type imageStudioShowcaseManifest struct {
	Model  string `json:"model"`
	Images []struct {
		File   string `json:"file"`
		Prompt string `json:"prompt"`
		Width  int    `json:"width"`
		Height int    `json:"height"`
	} `json:"images"`
}

func imageTemplateInvalid(field string) error {
	return common.NewMessage("Invalid image template field: {{field}}", map[string]any{"field": field})
}

// IsSafeImageTemplateURL accepts a same-site path (starts with a single "/",
// no backslash, no ".." segment) or an https URL with a host and no
// credentials. Anything else, including other schemes and protocol-relative
// URLs, is rejected.
func IsSafeImageTemplateURL(raw string) bool {
	if raw == "" || len(raw) > imageTemplateMaxURLLength || raw != strings.TrimSpace(raw) {
		return false
	}
	for _, r := range raw {
		if r == '\\' || unicode.IsControl(r) || unicode.IsSpace(r) {
			return false
		}
	}
	if strings.HasPrefix(raw, "/") {
		return isSafeSitePath(raw)
	}
	parsed, err := url.Parse(raw)
	if err != nil {
		return false
	}
	return parsed.Scheme == "https" && parsed.Hostname() != "" && parsed.User == nil
}

func isSafeSitePath(raw string) bool {
	if strings.HasPrefix(raw, "//") {
		return false
	}
	pathPart, _, _ := strings.Cut(raw, "?")
	pathPart, _, _ = strings.Cut(pathPart, "#")
	decoded, err := url.PathUnescape(pathPart)
	if err != nil || strings.HasPrefix(decoded, "//") || strings.Contains(decoded, "\\") {
		return false
	}
	for segment := range strings.SplitSeq(decoded, "/") {
		if segment == ".." {
			return false
		}
	}
	return true
}

// ValidateImageGenerationTemplateInput checks the fields of an admin template
// write that are shown or fetched by the gallery. Rows saved before this check
// are not touched.
func ValidateImageGenerationTemplateInput(input *ImageGenerationTemplateInput) error {
	if input.ImageUrl != "" && !IsSafeImageTemplateURL(input.ImageUrl) {
		return imageTemplateInvalid("image_url")
	}
	if input.ThumbUrl != "" && !IsSafeImageTemplateURL(input.ThumbUrl) {
		return imageTemplateInvalid("thumb_url")
	}
	if strings.TrimSpace(input.ImageUrls) != "" {
		var urls []string
		if err := common.UnmarshalJsonStr(input.ImageUrls, &urls); err != nil {
			return imageTemplateInvalid("image_urls")
		}
		for _, imageURL := range urls {
			if !IsSafeImageTemplateURL(imageURL) {
				return imageTemplateInvalid("image_urls")
			}
		}
	}
	if (input.Width == nil) != (input.Height == nil) {
		return imageTemplateInvalid("width")
	}
	if input.Width != nil {
		if *input.Width < 1 || *input.Width > imageTemplateMaxDimension {
			return imageTemplateInvalid("width")
		}
		if *input.Height < 1 || *input.Height > imageTemplateMaxDimension {
			return imageTemplateInvalid("height")
		}
	}
	if utf8.RuneCountInString(input.Model) > imageTemplateMaxModelLen ||
		strings.IndexFunc(input.Model, unicode.IsControl) >= 0 {
		return imageTemplateInvalid("model")
	}
	return nil
}

// imageStudioShowcaseTitle derives a title from a sample file name:
// "01-lighthouse-dusk.png" becomes "Lighthouse dusk".
func imageStudioShowcaseTitle(file string) string {
	name := strings.TrimSuffix(file, path.Ext(file))
	if prefix, rest, ok := strings.Cut(name, "-"); ok && strings.Trim(prefix, "0123456789") == "" {
		name = rest
	}
	words := strings.ReplaceAll(name, "-", " ")
	first, size := utf8.DecodeRuneInString(words)
	return string(unicode.ToUpper(first)) + words[size:]
}

// buildImageStudioShowcaseTemplates turns the manifest into template rows.
// The list shows the highest sort first, so the first file gets the highest
// value and the gallery keeps the file-name order.
func buildImageStudioShowcaseTemplates() ([]ImageGenerationTemplate, error) {
	var manifest imageStudioShowcaseManifest
	if err := common.Unmarshal(imageStudioShowcaseSamplesJSON, &manifest); err != nil {
		return nil, err
	}
	templates := make([]ImageGenerationTemplate, 0, len(manifest.Images))
	for i, sample := range manifest.Images {
		name := strings.TrimSuffix(sample.File, path.Ext(sample.File))
		if name == "" || sample.Prompt == "" || sample.Width < 1 || sample.Height < 1 {
			return nil, fmt.Errorf("invalid image sample manifest entry %d", i)
		}
		width, height := sample.Width, sample.Height
		templates = append(templates, ImageGenerationTemplate{
			Title:    imageStudioShowcaseTitle(sample.File),
			Prompt:   sample.Prompt,
			ImageUrl: imageTemplateSamplePath + name + ".webp",
			ThumbUrl: imageTemplateSamplePath + name + "-thumb.webp",
			Width:    &width,
			Height:   &height,
			Model:    manifest.Model,
			Tags:     "[]",
			Sort:     len(manifest.Images) - i,
			Visible:  true,
		})
	}
	return templates, nil
}

// SeedImageStudioShowcase writes the 12 sample templates once, on the master
// node, when the table is empty and the seeded option is not set. Templates and
// the option are written in one transaction; the option row's primary key also
// stops a second writer from seeding twice. When the table already has rows the
// option is set without seeding.
func SeedImageStudioShowcase() error {
	if !common.IsMasterNode {
		return nil
	}
	templates, err := buildImageStudioShowcaseTemplates()
	if err != nil {
		return err
	}
	seeded := false
	err = DB.Transaction(func(tx *gorm.DB) error {
		var optionCount int64
		if err := tx.Model(&Option{}).Where(&Option{Key: ImageStudioShowcaseSeededOptionKey}).Count(&optionCount).Error; err != nil {
			return err
		}
		if optionCount > 0 {
			return nil
		}
		var templateCount int64
		if err := tx.Model(&ImageGenerationTemplate{}).Count(&templateCount).Error; err != nil {
			return err
		}
		if templateCount == 0 {
			if err := tx.Create(&templates).Error; err != nil {
				return err
			}
		}
		seeded = true
		return tx.Create(&Option{Key: ImageStudioShowcaseSeededOptionKey, Value: "true"}).Error
	})
	if err != nil {
		return err
	}
	if seeded {
		InvalidateImageGenerationTagsCache()
		common.OptionMapRWMutex.Lock()
		if common.OptionMap != nil {
			common.OptionMap[ImageStudioShowcaseSeededOptionKey] = "true"
		}
		common.OptionMapRWMutex.Unlock()
	}
	return nil
}
