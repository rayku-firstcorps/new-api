package model

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Image studio library: the user's own images and the links between images.
//
// Conventions shared by every image studio table (library, links, canvases,
// jobs):
//   - time columns are int64 Unix seconds (common.GetTimestamp); rows created
//     in the same second are ordered by their auto-increment id, so cursors
//     encode (created_at, id);
//   - public ids are lower-case ([a-z0-9], so MySQL's case-insensitive
//     collations cannot confuse two ids) and the internal id never leaves the
//     server;
//   - no foreign keys or CHECK constraints: rules live in Go and cascades run
//     in one transaction;
//   - every write for one user serializes on that user's image_canvas_states
//     row (see lockImageStudioUser), which is what makes limits, link cycles
//     and "delete an image everywhere" safe under concurrency on MySQL and
//     PostgreSQL. SQLite serializes writers by itself.

const (
	ImageKindGenerate = "generate"
	ImageKindEdit     = "edit"
	ImageKindUpload   = "upload"

	// ImageLinkMaxSources is the most source images one image can be linked from.
	ImageLinkMaxSources = 8
	// ImageRefsLookupMax is the most references one lookup may name.
	ImageRefsLookupMax = 1000
	// ImageDeleteMax is the most images one delete call may name.
	ImageDeleteMax = 100
	// ImageListLimitMax is the largest page of the image list.
	ImageListLimitMax     = 60
	ImageListLimitDefault = 24
	ImageQueryMaxChars    = 200

	imageRefTemplatePrefix = "tpl_"
	imagePublicIDPrefix    = "img_"
	imageLinkWalkLimit     = 20000
	imageIDAlphabet        = "abcdefghijklmnopqrstuvwxyz0123456789"
)

var (
	imagePublicIDPattern = regexp.MustCompile(`^img_[a-z0-9]{20}$`)
	imageTemplateRefExpr = regexp.MustCompile(`^tpl_[1-9][0-9]{0,9}$`)
	imageRequestIDExpr   = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	imageCursorExpr      = regexp.MustCompile(`^[A-Za-z0-9_-]{1,128}$`)

	ErrImageNotFound     = errors.New("image not found")
	ErrImageLimitReached = errors.New("image limit reached")
	ErrImageInvalidInput = errors.New("invalid image request")
)

// UserImage is one image of a user's library: generated, edited or uploaded.
// The prompt lives here (and in image_jobs) only; it is never logged.
type UserImage struct {
	Id       int      `json:"-" gorm:"primaryKey;autoIncrement;index:idx_user_images_user_created,priority:3"`
	PublicId string   `json:"public_id" gorm:"size:24;not null;uniqueIndex:uk_user_images_public_id"`
	UserId   int      `json:"-" gorm:"not null;index:idx_user_images_user_created,priority:1;index:idx_user_images_user_favorite,priority:1;index:idx_user_images_user_sha,priority:1;index:idx_user_images_user_request,priority:1"`
	Kind     string   `json:"kind" gorm:"size:16;not null"`
	Prompt   LongText `json:"prompt"`
	Model    string   `json:"model" gorm:"size:128;not null"`
	Size     string   `json:"size" gorm:"size:16;not null"`
	Quality  string   `json:"quality" gorm:"size:16;not null"`
	// UsingGroup is the group the image was requested with ("group" is a
	// reserved word, so the column is named differently).
	UsingGroup    string `json:"-" gorm:"column:using_group;size:64;not null"`
	Width         int    `json:"width" gorm:"not null"`
	Height        int    `json:"height" gorm:"not null"`
	Format        string `json:"format" gorm:"size:8;not null"`
	Bytes         int64  `json:"bytes" gorm:"not null"`
	Sha256        string `json:"-" gorm:"size:64;not null;index:idx_user_images_user_sha,priority:2"`
	StorageDriver string `json:"-" gorm:"size:16;not null"`
	StorageKey    string `json:"-" gorm:"size:255;not null"`
	ThumbKey      string `json:"-" gorm:"size:255;not null"`
	Favorite      bool   `json:"favorite" gorm:"not null;index:idx_user_images_user_favorite,priority:2"`
	JobPublicId   string `json:"-" gorm:"size:24;not null;index:idx_user_images_job"`
	RequestId     string `json:"request_id" gorm:"size:64;not null;index:idx_user_images_user_request,priority:2"`
	// Quota is this image's share of the request's consumed quota; nil when it
	// is unknown (never shown as 0).
	Quota     *int  `json:"quota"`
	CreatedAt int64 `json:"created_at" gorm:"not null;index:idx_user_images_user_created,priority:2"`
}

func (UserImage) TableName() string { return "user_images" }

// ImageLink says "To was made from / is related to From". Links belong to a
// user, not to a canvas; both ends are image references (img_… or tpl_N).
type ImageLink struct {
	Id        int    `gorm:"primaryKey;autoIncrement"`
	UserId    int    `gorm:"not null;uniqueIndex:uk_image_links_user_to_from,priority:1;index:idx_image_links_user_from,priority:1"`
	FromRef   string `gorm:"size:24;not null;uniqueIndex:uk_image_links_user_to_from,priority:3;index:idx_image_links_user_from,priority:2"`
	ToRef     string `gorm:"size:24;not null;uniqueIndex:uk_image_links_user_to_from,priority:2"`
	CreatedAt int64  `gorm:"not null"`
}

func (ImageLink) TableName() string { return "image_links" }

// ImageLinkViolation is the reason a link was refused.
type ImageLinkViolation string

const (
	ImageLinkSelf      ImageLinkViolation = "self"
	ImageLinkDuplicate ImageLinkViolation = "duplicate"
	ImageLinkCycle     ImageLinkViolation = "cycle"
	ImageLinkLimit     ImageLinkViolation = "limit"
	ImageLinkUnknown   ImageLinkViolation = "unknown"
)

// ImageLinkError is returned by AddImageLink for a refused link.
type ImageLinkError struct{ Violation ImageLinkViolation }

func (e *ImageLinkError) Error() string { return "image link refused: " + string(e.Violation) }

// NewImagePublicID returns prefix + 20 lower-case alphanumerics drawn from the
// CSPRNG without modulo bias (36 * 7 = 252 is the largest multiple below 256).
func NewImagePublicID(prefix string) (string, error) {
	const length = 20
	out := make([]byte, 0, length)
	var buf [32]byte
	for len(out) < length {
		if _, err := rand.Read(buf[:]); err != nil {
			return "", err
		}
		for _, b := range buf {
			if b >= 252 {
				continue
			}
			out = append(out, imageIDAlphabet[int(b)%len(imageIDAlphabet)])
			if len(out) == length {
				break
			}
		}
	}
	return prefix + string(out), nil
}

// IsImagePublicID reports whether s is a well-formed library image id.
func IsImagePublicID(s string) bool { return imagePublicIDPattern.MatchString(s) }

// ParseTemplateRef extracts the template id of a tpl_{id} reference.
func ParseTemplateRef(ref string) (int, bool) {
	if !imageTemplateRefExpr.MatchString(ref) {
		return 0, false
	}
	id, err := strconv.Atoi(strings.TrimPrefix(ref, imageRefTemplatePrefix))
	return id, err == nil
}

// IsImageRef reports whether ref is an img_… id or a tpl_{id} reference.
func IsImageRef(ref string) bool {
	if IsImagePublicID(ref) {
		return true
	}
	_, ok := ParseTemplateRef(ref)
	return ok
}

// IsImageRequestID reports whether s can be a consume-log request id.
func IsImageRequestID(s string) bool { return imageRequestIDExpr.MatchString(s) }

// TemplateRef builds the reference of a showcase template.
func TemplateRef(id int) string { return imageRefTemplatePrefix + strconv.Itoa(id) }

// splitImageRefs separates references into library ids and template ids.
func splitImageRefs(refs []string) (imageIDs []string, templateIDs []int) {
	for _, ref := range refs {
		if tid, ok := ParseTemplateRef(ref); ok {
			templateIDs = append(templateIDs, tid)
		} else if IsImagePublicID(ref) {
			imageIDs = append(imageIDs, ref)
		}
	}
	return imageIDs, templateIDs
}

// lockImageStudioUser starts a user's critical section inside tx: it makes
// sure the user's image_canvas_states row exists and then locks it.
//
// The row is created with INSERT … ON CONFLICT DO NOTHING before the locking
// read, never after an empty locking read: on MySQL an empty SELECT … FOR
// UPDATE takes a gap lock and two first-time callers would deadlock on their
// inserts. The insert is also the first statement, so no consistent-read
// snapshot exists before the lock is held (MySQL REPEATABLE READ would
// otherwise keep serving rows from before a competing transaction committed).
func lockImageStudioUser(tx *gorm.DB, userID int) (*ImageCanvasState, error) {
	seed := ImageCanvasState{UserId: userID, UpdatedAt: common.GetTimestamp()}
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&seed).Error; err != nil {
		return nil, err
	}
	var state ImageCanvasState
	if err := lockForUpdate(tx).Where("user_id = ?", userID).First(&state).Error; err != nil {
		return nil, err
	}
	return &state, nil
}

// CountUserImages returns how many library images the user has.
func CountUserImages(userID int) (int64, error) {
	var n int64
	err := DB.Model(&UserImage{}).Where("user_id = ?", userID).Count(&n).Error
	return n, err
}

// FindUserUploadBySha returns the user's upload with this content hash, if any.
func FindUserUploadBySha(userID int, sha256 string) (*UserImage, error) {
	var img UserImage
	err := DB.Where("user_id = ? AND sha256 = ? AND kind = ?", userID, sha256, ImageKindUpload).
		Order("id ASC").First(&img).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &img, nil
}

// CreateUserImage inserts an image under the user's lock. It enforces the
// per-user image limit (maxImages <= 0 disables it) and, for uploads,
// deduplicates by content hash: when the user already has that upload, the
// existing row is returned with existed == true and nothing is inserted.
func CreateUserImage(img *UserImage, maxImages int) (stored *UserImage, existed bool, err error) {
	if img.UserId <= 0 || !IsImagePublicID(img.PublicId) {
		return nil, false, ErrImageInvalidInput
	}
	if img.CreatedAt == 0 {
		img.CreatedAt = common.GetTimestamp()
	}
	err = DB.Transaction(func(tx *gorm.DB) error {
		if _, err := lockImageStudioUser(tx, img.UserId); err != nil {
			return err
		}
		if img.Kind == ImageKindUpload && img.Sha256 != "" {
			var dup UserImage
			findErr := tx.Where("user_id = ? AND sha256 = ? AND kind = ?", img.UserId, img.Sha256, ImageKindUpload).
				Order("id ASC").First(&dup).Error
			if findErr == nil {
				stored, existed = &dup, true
				return nil
			}
			if !errors.Is(findErr, gorm.ErrRecordNotFound) {
				return findErr
			}
		}
		if maxImages > 0 {
			var n int64
			if err := tx.Model(&UserImage{}).Where("user_id = ?", img.UserId).Count(&n).Error; err != nil {
				return err
			}
			if n >= int64(maxImages) {
				return ErrImageLimitReached
			}
		}
		if err := tx.Create(img).Error; err != nil {
			return err
		}
		stored = img
		return nil
	})
	if err != nil {
		return nil, false, err
	}
	return stored, existed, nil
}

// GetUserImage returns one of the user's images; another user's image and a
// missing one are indistinguishable (ErrImageNotFound).
func GetUserImage(userID int, publicID string) (*UserImage, error) {
	if !IsImagePublicID(publicID) {
		return nil, ErrImageNotFound
	}
	var img UserImage
	err := DB.Where("user_id = ? AND public_id = ?", userID, publicID).First(&img).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrImageNotFound
	}
	if err != nil {
		return nil, err
	}
	return &img, nil
}

// SetUserImageFavorite flips the favourite flag of one of the user's images.
func SetUserImageFavorite(userID int, publicID string, favorite bool) (*UserImage, error) {
	if !IsImagePublicID(publicID) {
		return nil, ErrImageNotFound
	}
	res := DB.Model(&UserImage{}).Where("user_id = ? AND public_id = ?", userID, publicID).
		Update("favorite", favorite)
	if res.Error != nil {
		return nil, res.Error
	}
	return GetUserImage(userID, publicID)
}

// GetUserImagesByRefs returns the user's images among the given img_ ids, in
// the order of ids (missing ones are left out).
func GetUserImagesByRefs(userID int, ids []string) ([]UserImage, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	var rows []UserImage
	if err := DB.Where("user_id = ? AND public_id IN ?", userID, ids).Find(&rows).Error; err != nil {
		return nil, err
	}
	byID := make(map[string]UserImage, len(rows))
	for _, row := range rows {
		byID[row.PublicId] = row
	}
	out := make([]UserImage, 0, len(rows))
	for _, id := range ids {
		if row, ok := byID[id]; ok {
			out = append(out, row)
			delete(byID, id)
		}
	}
	return out, nil
}

// GetVisibleTemplatesByIDs returns the showcase templates (visible only) among ids.
func GetVisibleTemplatesByIDs(ids []int) ([]ImageGenerationTemplate, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	var rows []ImageGenerationTemplate
	err := DB.Where("id IN ? AND visible = ?", ids, true).Find(&rows).Error
	return rows, err
}

// ImageListFilter selects one page of the user's images.
type ImageListFilter struct {
	Q         string
	Favorite  bool
	Model     string
	Kind      string
	From      int64 // created_at >= From (0 = no bound)
	To        int64 // created_at <= To (0 = no bound)
	RequestID string
	Oldest    bool
	Cursor    string
	Limit     int
}

// encodeKeysetCursor builds an opaque cursor for (at, id) keyset pagination.
// tag binds the cursor to one listing and sort direction.
func encodeKeysetCursor(tag string, at int64, id int) string {
	raw := fmt.Sprintf("%s.%d.%d", tag, at, id)
	return base64.RawURLEncoding.EncodeToString([]byte(raw))
}

// decodeKeysetCursor validates and decodes a cursor made by encodeKeysetCursor.
func decodeKeysetCursor(cursor, tag string) (at int64, id int, err error) {
	if !imageCursorExpr.MatchString(cursor) {
		return 0, 0, ErrImageInvalidInput
	}
	raw, decodeErr := base64.RawURLEncoding.DecodeString(cursor)
	if decodeErr != nil {
		return 0, 0, ErrImageInvalidInput
	}
	parts := strings.Split(string(raw), ".")
	if len(parts) != 3 || parts[0] != tag {
		return 0, 0, ErrImageInvalidInput
	}
	at, err1 := strconv.ParseInt(parts[1], 10, 64)
	id, err2 := strconv.Atoi(parts[2])
	if err1 != nil || err2 != nil || at < 0 || id < 0 {
		return 0, 0, ErrImageInvalidInput
	}
	return at, id, nil
}

func imageCursorTag(oldest bool) string {
	if oldest {
		return "o"
	}
	return "n"
}

// ListUserImages returns one page (newest first unless f.Oldest) and the
// cursor of the next page ("" when this is the last one).
func ListUserImages(userID int, f ImageListFilter) ([]UserImage, string, error) {
	limit := f.Limit
	if limit < 1 || limit > ImageListLimitMax {
		limit = ImageListLimitDefault
	}
	query := DB.Model(&UserImage{}).Where("user_id = ?", userID)
	if f.Q != "" {
		// Case-insensitive on every database (PostgreSQL's LIKE is not).
		query = query.Where("LOWER(prompt) LIKE ? ESCAPE '!'", "%"+escapeLikePattern(strings.ToLower(f.Q))+"%")
	}
	if f.Favorite {
		query = query.Where("favorite = ?", true)
	}
	if f.Model != "" {
		query = query.Where("model = ?", f.Model)
	}
	if f.Kind != "" {
		query = query.Where("kind = ?", f.Kind)
	}
	if f.RequestID != "" {
		query = query.Where("request_id = ?", f.RequestID)
	}
	if f.From > 0 {
		query = query.Where("created_at >= ?", f.From)
	}
	if f.To > 0 {
		query = query.Where("created_at <= ?", f.To)
	}
	if f.Cursor != "" {
		at, id, err := decodeKeysetCursor(f.Cursor, imageCursorTag(f.Oldest))
		if err != nil || id < 1 {
			return nil, "", ErrImageInvalidInput
		}
		if f.Oldest {
			query = query.Where("(created_at > ? OR (created_at = ? AND id > ?))", at, at, id)
		} else {
			query = query.Where("(created_at < ? OR (created_at = ? AND id < ?))", at, at, id)
		}
	}
	order := "created_at DESC, id DESC"
	if f.Oldest {
		order = "created_at ASC, id ASC"
	}
	var rows []UserImage
	if err := query.Order(order).Limit(limit + 1).Find(&rows).Error; err != nil {
		return nil, "", err
	}
	next := ""
	if len(rows) > limit {
		rows = rows[:limit]
		last := rows[len(rows)-1]
		next = encodeKeysetCursor(imageCursorTag(f.Oldest), last.CreatedAt, last.Id)
	}
	return rows, next, nil
}

// DeleteUserImages removes the user's images among ids in one transaction:
// the rows, every link that starts or ends at them, and their membership in
// every canvas. It returns the removed rows so the caller can delete the
// stored files after the commit. Ids that are not the user's are ignored.
func DeleteUserImages(userID int, ids []string) ([]UserImage, error) {
	if len(ids) == 0 || len(ids) > ImageDeleteMax {
		return nil, ErrImageInvalidInput
	}
	var removed []UserImage
	err := DB.Transaction(func(tx *gorm.DB) error {
		if _, err := lockImageStudioUser(tx, userID); err != nil {
			return err
		}
		if err := tx.Where("user_id = ? AND public_id IN ?", userID, ids).Find(&removed).Error; err != nil {
			return err
		}
		if len(removed) == 0 {
			return nil
		}
		rowIDs := make([]int, 0, len(removed))
		refs := make([]string, 0, len(removed))
		for _, img := range removed {
			rowIDs = append(rowIDs, img.Id)
			refs = append(refs, img.PublicId)
		}
		if err := tx.Where("user_id = ? AND id IN ?", userID, rowIDs).Delete(&UserImage{}).Error; err != nil {
			return err
		}
		if err := tx.Where("user_id = ? AND (from_ref IN ? OR to_ref IN ?)", userID, refs, refs).
			Delete(&ImageLink{}).Error; err != nil {
			return err
		}
		if err := scrubImageJobPrompts(tx, userID, refs); err != nil {
			return err
		}
		return removeRefsFromCanvases(tx, userID, refs)
	})
	if err != nil {
		return nil, err
	}
	return removed, nil
}

// validateImageStudioStorageMove refuses to change where stored images live
// (the local directory, or the S3 endpoint, bucket or prefix) while images are
// stored there: rows keep only their object keys, so the images would become
// unreachable. To use another location an admin switches the storage driver
// (new images go to the new one; old images stay readable through their own
// driver) or moves the files first and clears the images.
func validateImageStudioStorageMove(key, value string) error {
	setting := operation_setting.GetImageStudioSetting()
	var driver, current string
	switch strings.TrimPrefix(key, operation_setting.ImageStudioOptionPrefix) {
	case "local_dir":
		driver, current = operation_setting.ImageStudioStorageLocal, setting.LocalDir
	case "s3_endpoint":
		driver, current = operation_setting.ImageStudioStorageS3, setting.S3Endpoint
	case "s3_bucket":
		driver, current = operation_setting.ImageStudioStorageS3, setting.S3Bucket
	case "s3_prefix":
		driver, current = operation_setting.ImageStudioStorageS3, setting.S3Prefix
	default:
		return nil
	}
	if !operation_setting.IsImageStudioOption(key) || value == current {
		return nil
	}
	var stored int64
	if err := DB.Model(&UserImage{}).Where("storage_driver = ?", driver).Limit(1).Count(&stored).Error; err != nil {
		return err
	}
	if stored > 0 {
		return common.NewMessage("Stored images use this location, so it cannot be changed. Switch the storage driver instead, or move the files and delete the images first.")
	}
	return nil
}

// validateImageStudioStorageReady refuses a save that would leave S3 as the
// active driver without a bucket, access key id or secret: every image
// generation would be billed and then fail to store its result. The values
// that are saved together are overlaid on the current settings, so a bulk save
// can switch the driver and fill in the S3 fields at once. A request that
// touches none of the four fields is not checked.
func validateImageStudioStorageReady(values map[string]string) error {
	prefix := operation_setting.ImageStudioOptionPrefix
	setting := operation_setting.GetImageStudioSetting()
	driver, bucket, keyID, secret := setting.StorageDriver, setting.S3Bucket, setting.S3AccessKeyID, setting.S3Secret
	touched := false
	for key, value := range values {
		switch key {
		case prefix + "storage_driver":
			driver, touched = value, true
		case prefix + "s3_bucket":
			bucket, touched = value, true
		case prefix + "s3_access_key_id":
			keyID, touched = value, true
		case operation_setting.ImageStudioS3SecretOptionKey:
			// An empty secret means "keep the stored one".
			if value != "" {
				secret = value
			}
			touched = true
		}
	}
	if touched && driver == operation_setting.ImageStudioStorageS3 && (bucket == "" || keyID == "" || secret == "") {
		return common.NewMessage("S3 storage needs a bucket, an access key id and a secret key before it can be used")
	}
	return nil
}

// ImageFilesPurger removes the stored objects of images that were deleted
// together with their owner. The service package sets it; model code cannot
// import the storage drivers.
var ImageFilesPurger func(ctx context.Context, images []UserImage)

// deleteUserImageStudioDataWithTx removes everything the image studio keeps
// for a user: images (prompts included), links, canvases and jobs. It returns
// the removed images so the caller can delete their stored objects after the
// commit.
func deleteUserImageStudioDataWithTx(tx *gorm.DB, userID int) ([]UserImage, error) {
	var removed []UserImage
	if err := tx.Where("user_id = ?", userID).Find(&removed).Error; err != nil {
		return nil, err
	}
	for _, table := range []any{&UserImage{}, &ImageLink{}, &ImageCanvasItem{}, &ImageCanvas{}, &ImageCanvasState{}, &ImageJob{}} {
		if err := tx.Where("user_id = ?", userID).Delete(table).Error; err != nil {
			return nil, err
		}
	}
	return removed, nil
}

// scrubImageJobPrompts blanks the prompt of every job that produced one of
// refs: a deleted image must not leave its prompt readable through the job.
func scrubImageJobPrompts(tx *gorm.DB, userID int, refs []string) error {
	for _, ref := range refs {
		if err := tx.Model(&ImageJob{}).Where("user_id = ? AND result_refs LIKE ?", userID, `%"`+ref+`"%`).
			Update("prompt", "").Error; err != nil {
			return err
		}
	}
	return nil
}

// ImageLinkPair is one stored link.
type ImageLinkPair struct {
	FromRef string `json:"from_ref"`
	ToRef   string `json:"to_ref"`
}

// GetImageLinks returns every link of the user that starts or ends at one of refs.
func GetImageLinks(userID int, refs []string) ([]ImageLinkPair, error) {
	if len(refs) == 0 {
		return []ImageLinkPair{}, nil
	}
	var rows []ImageLink
	err := DB.Where("user_id = ? AND (from_ref IN ? OR to_ref IN ?)", userID, refs, refs).
		Order("id ASC").Find(&rows).Error
	if err != nil {
		return nil, err
	}
	out := make([]ImageLinkPair, 0, len(rows))
	for _, row := range rows {
		out = append(out, ImageLinkPair{FromRef: row.FromRef, ToRef: row.ToRef})
	}
	return out, nil
}

// GetImageSourceRefs returns, for each of the given img_ ids, the references
// it is linked from, oldest link first.
func GetImageSourceRefs(userID int, toRefs []string) (map[string][]string, error) {
	out := make(map[string][]string, len(toRefs))
	if len(toRefs) == 0 {
		return out, nil
	}
	var rows []ImageLink
	if err := DB.Where("user_id = ? AND to_ref IN ?", userID, toRefs).Order("id ASC").Find(&rows).Error; err != nil {
		return nil, err
	}
	for _, row := range rows {
		out[row.ToRef] = append(out[row.ToRef], row.FromRef)
	}
	return out, nil
}

// imageRefsVisible returns which of refs the user may link or place on a
// canvas: their own images and visible showcase templates.
func imageRefsVisible(tx *gorm.DB, userID int, refs []string) (map[string]bool, error) {
	known := make(map[string]bool, len(refs))
	imageIDs, templateIDs := splitImageRefs(refs)
	if len(imageIDs) > 0 {
		var found []string
		if err := tx.Model(&UserImage{}).Where("user_id = ? AND public_id IN ?", userID, imageIDs).
			Pluck("public_id", &found).Error; err != nil {
			return nil, err
		}
		for _, id := range found {
			known[id] = true
		}
	}
	if len(templateIDs) > 0 {
		var found []int
		if err := tx.Model(&ImageGenerationTemplate{}).Where("id IN ? AND visible = ?", templateIDs, true).
			Pluck("id", &found).Error; err != nil {
			return nil, err
		}
		for _, id := range found {
			known[TemplateRef(id)] = true
		}
	}
	return known, nil
}

// AddImageLink records from → to under the user's lock and returns the
// updated source list of `to`. Rules (the server is the authority): no self
// link, both ends visible to the user, no duplicate, at most
// ImageLinkMaxSources sources per target, and no cycle.
func AddImageLink(userID int, from, to string) ([]string, error) {
	if from == to {
		return nil, &ImageLinkError{Violation: ImageLinkSelf}
	}
	if !IsImageRef(from) || !IsImageRef(to) {
		return nil, &ImageLinkError{Violation: ImageLinkUnknown}
	}
	var sources []string
	err := DB.Transaction(func(tx *gorm.DB) error {
		if _, err := lockImageStudioUser(tx, userID); err != nil {
			return err
		}
		known, err := imageRefsVisible(tx, userID, []string{from, to})
		if err != nil {
			return err
		}
		if !known[from] || !known[to] {
			return &ImageLinkError{Violation: ImageLinkUnknown}
		}
		var existing []ImageLink
		if err := tx.Where("user_id = ? AND to_ref = ?", userID, to).Order("id ASC").Find(&existing).Error; err != nil {
			return err
		}
		for _, link := range existing {
			if link.FromRef == from {
				return &ImageLinkError{Violation: ImageLinkDuplicate}
			}
		}
		if len(existing) >= ImageLinkMaxSources {
			return &ImageLinkError{Violation: ImageLinkLimit}
		}
		cyclic, err := imageLinkReaches(tx, userID, from, to)
		if err != nil {
			return err
		}
		if cyclic {
			return &ImageLinkError{Violation: ImageLinkCycle}
		}
		row := ImageLink{UserId: userID, FromRef: from, ToRef: to, CreatedAt: common.GetTimestamp()}
		if err := tx.Create(&row).Error; err != nil {
			return err
		}
		sources = make([]string, 0, len(existing)+1)
		for _, link := range existing {
			sources = append(sources, link.FromRef)
		}
		sources = append(sources, from)
		return nil
	})
	if err != nil {
		return nil, err
	}
	return sources, nil
}

// imageLinkReaches reports whether walking back through the sources of
// `from` reaches `to` (so adding from → to would close a loop). The walk is
// breadth-first by level and bounded: past imageLinkWalkLimit visited
// references it answers true (refuse) rather than run unbounded.
func imageLinkReaches(tx *gorm.DB, userID int, from, to string) (bool, error) {
	seen := map[string]bool{from: true}
	frontier := []string{from}
	for len(frontier) > 0 {
		var parents []string
		for start := 0; start < len(frontier); start += 500 {
			end := min(start+500, len(frontier))
			var batch []string
			if err := tx.Model(&ImageLink{}).Where("user_id = ? AND to_ref IN ?", userID, frontier[start:end]).
				Pluck("from_ref", &batch).Error; err != nil {
				return false, err
			}
			parents = append(parents, batch...)
		}
		frontier = frontier[:0]
		for _, ref := range parents {
			if ref == to {
				return true, nil
			}
			if seen[ref] {
				continue
			}
			seen[ref] = true
			if len(seen) > imageLinkWalkLimit {
				return true, nil
			}
			frontier = append(frontier, ref)
		}
	}
	return false, nil
}

// RemoveImageLink deletes from → to (a missing link is not an error) and
// returns the remaining sources of `to`.
func RemoveImageLink(userID int, from, to string) ([]string, error) {
	if err := DB.Where("user_id = ? AND from_ref = ? AND to_ref = ?", userID, from, to).
		Delete(&ImageLink{}).Error; err != nil {
		return nil, err
	}
	sources, err := GetImageSourceRefs(userID, []string{to})
	if err != nil {
		return nil, err
	}
	if sources[to] == nil {
		return []string{}, nil
	}
	return sources[to], nil
}
