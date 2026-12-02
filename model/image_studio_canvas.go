package model

import (
	"errors"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"

	"golang.org/x/text/unicode/norm"
	"gorm.io/gorm"
)

// Image canvases: a canvas is a named set of image references with optional
// positions. Images, prompts and links do not belong to a canvas; a canvas
// stores only references, names, coordinates and times. Each user has exactly
// one active canvas. Every write runs under the user's lock (see
// lockImageStudioUser), so "clear canvas" from two tabs, the empty-canvas
// rule and the member limits hold under concurrency.

const (
	ImageCanvasesMax            = 200
	ImageCanvasItemsMax         = 1000
	ImageCanvasAddMax           = 16
	ImageCanvasPositionsMax     = 1000
	ImageCanvasCoordMax         = 100000
	ImageCanvasListLimitDefault = 20
	ImageCanvasListLimitMax     = 50
	ImageCanvasNameMax          = 60
	ImageCanvasQueryMax         = 60

	imageCanvasIDPrefix = "cnv_"
	imageCanvasCursor   = "c"
)

var (
	imageCanvasIDPattern = regexp.MustCompile(`^cnv_[a-z0-9]{20}$`)
	// C0/C1 controls, DEL, and the bidirectional embedding, override, isolate
	// and mark controls.
	imageCanvasBadNameChars = regexp.MustCompile("[\\x00-\\x1f\\x7f-\\x9f‪-‮⁦-⁩‎‏]")

	ErrImageCanvasNotFound = errors.New("canvas not found")
	ErrImageCanvasLimit    = errors.New("canvas limit reached")
	ErrImageCanvasFull     = errors.New("canvas is full")
)

// ImageCanvasInvalidError is a refused input; Field names the request field
// and Reason is a short machine-readable cause.
type ImageCanvasInvalidError struct{ Field, Reason string }

func (e *ImageCanvasInvalidError) Error() string { return "invalid canvas request: " + e.Field }

// ImageCanvasConflictError means the canvas changed since the caller last
// saw it; Current is the server's latest summary.
type ImageCanvasConflictError struct{ Current ImageCanvasSummary }

func (e *ImageCanvasConflictError) Error() string { return "canvas changed" }

type ImageCanvas struct {
	Id           int     `gorm:"primaryKey;autoIncrement;index:idx_image_canvases_user_updated,priority:3"`
	PublicId     string  `gorm:"size:24;not null;uniqueIndex:uk_image_canvases_public_id"`
	UserId       int     `gorm:"not null;index:idx_image_canvases_user_updated,priority:1"`
	Name         *string `gorm:"size:255"`
	Version      int     `gorm:"not null"`
	CreatedAt    int64   `gorm:"not null"`
	UpdatedAt    int64   `gorm:"not null;index:idx_image_canvases_user_updated,priority:2"`
	LastOpenedAt int64   `gorm:"not null"`
}

func (ImageCanvas) TableName() string { return "image_canvases" }

// ImageCanvasItem is a member of a canvas. Id grows with insertion, which
// orders members and picks the cover (the most recently added member).
type ImageCanvasItem struct {
	Id       int    `gorm:"primaryKey;autoIncrement"`
	CanvasId int    `gorm:"not null;uniqueIndex:uk_image_canvas_items_canvas_ref,priority:1"`
	ImageRef string `gorm:"size:24;not null;uniqueIndex:uk_image_canvas_items_canvas_ref,priority:2;index:idx_image_canvas_items_user_ref,priority:2"`
	UserId   int    `gorm:"not null;index:idx_image_canvas_items_user_ref,priority:1"`
	PosX     *int
	PosY     *int
	AddedAt  int64 `gorm:"not null"`
}

func (ImageCanvasItem) TableName() string { return "image_canvas_items" }

// ImageCanvasState is the per-user row that holds the active canvas and is the
// lock every image studio write for the user takes.
type ImageCanvasState struct {
	UserId         int `gorm:"primaryKey;autoIncrement:false"`
	ActiveCanvasId *int
	UpdatedAt      int64 `gorm:"not null"`
}

func (ImageCanvasState) TableName() string { return "image_canvas_states" }

type ImageCanvasSummary struct {
	Id            string  `json:"id"`
	Name          *string `json:"name"`
	ItemCount     int     `json:"item_count"`
	CoverImageRef *string `json:"cover_image_ref"`
	CreatedAt     int64   `json:"created_at"`
	UpdatedAt     int64   `json:"updated_at"`
	LastOpenedAt  int64   `json:"last_opened_at"`
	Version       int     `json:"version"`
}

type ImageCanvasItemView struct {
	ImageRef string `json:"image_ref"`
	X        *int   `json:"x"`
	Y        *int   `json:"y"`
	AddedAt  int64  `json:"added_at"`
}

type ImageCanvasFull struct {
	ImageCanvasSummary
	Items []ImageCanvasItemView `json:"items"`
}

type ImageCanvasPage struct {
	Items          []ImageCanvasSummary `json:"items"`
	NextCursor     *string              `json:"next_cursor"`
	ActiveCanvasId string               `json:"active_canvas_id"`
	Total          int64                `json:"total"`
}

type ImageCanvasPosition struct {
	ImageRef string
	X, Y     *int
}

// IsImageCanvasID reports whether s is a well-formed canvas id.
func IsImageCanvasID(s string) bool { return imageCanvasIDPattern.MatchString(s) }

// ValidateImageCanvasName applies the one naming rule: NFC, trimmed, empty
// means "untitled" (nil), at most 60 code points, no control or bidirectional
// control characters. reason is "" on success, else "invalid_chars" or "too_long".
func ValidateImageCanvasName(input string) (name *string, reason string) {
	normalized := strings.TrimSpace(norm.NFC.String(input))
	if normalized == "" {
		return nil, ""
	}
	if imageCanvasBadNameChars.MatchString(normalized) {
		return nil, "invalid_chars"
	}
	if utf8.RuneCountInString(normalized) > ImageCanvasNameMax {
		return nil, "too_long"
	}
	return &normalized, ""
}

// NormalizeImageCanvasQuery trims the history search text and cuts it to
// ImageCanvasQueryMax code points.
func NormalizeImageCanvasQuery(q string) string {
	q = strings.TrimSpace(q)
	if utf8.RuneCountInString(q) > ImageCanvasQueryMax {
		q = string([]rune(q)[:ImageCanvasQueryMax])
	}
	return q
}

type imageCanvasCounts struct {
	CanvasId int
	N        int
	LastId   int
}

// summarizeImageCanvases computes item counts and covers for a set of canvases
// with two grouped queries (nothing is stored redundantly).
func summarizeImageCanvases(tx *gorm.DB, canvases []ImageCanvas) ([]ImageCanvasSummary, error) {
	out := make([]ImageCanvasSummary, 0, len(canvases))
	if len(canvases) == 0 {
		return out, nil
	}
	ids := make([]int, 0, len(canvases))
	for _, canvas := range canvases {
		ids = append(ids, canvas.Id)
	}
	var counts []imageCanvasCounts
	if err := tx.Model(&ImageCanvasItem{}).
		Select("canvas_id, COUNT(*) AS n, MAX(id) AS last_id").
		Where("canvas_id IN ?", ids).Group("canvas_id").Scan(&counts).Error; err != nil {
		return nil, err
	}
	countByCanvas := make(map[int]imageCanvasCounts, len(counts))
	lastIDs := make([]int, 0, len(counts))
	for _, c := range counts {
		countByCanvas[c.CanvasId] = c
		lastIDs = append(lastIDs, c.LastId)
	}
	coverByCanvas := make(map[int]string, len(counts))
	if len(lastIDs) > 0 {
		var covers []ImageCanvasItem
		if err := tx.Where("id IN ?", lastIDs).Find(&covers).Error; err != nil {
			return nil, err
		}
		for _, item := range covers {
			coverByCanvas[item.CanvasId] = item.ImageRef
		}
	}
	for _, canvas := range canvases {
		summary := ImageCanvasSummary{
			Id:           canvas.PublicId,
			Name:         canvas.Name,
			ItemCount:    countByCanvas[canvas.Id].N,
			CreatedAt:    canvas.CreatedAt,
			UpdatedAt:    canvas.UpdatedAt,
			LastOpenedAt: canvas.LastOpenedAt,
			Version:      canvas.Version,
		}
		if ref, ok := coverByCanvas[canvas.Id]; ok {
			cover := ref
			summary.CoverImageRef = &cover
		}
		out = append(out, summary)
	}
	return out, nil
}

func summarizeImageCanvas(tx *gorm.DB, canvas ImageCanvas) (ImageCanvasSummary, error) {
	summaries, err := summarizeImageCanvases(tx, []ImageCanvas{canvas})
	if err != nil {
		return ImageCanvasSummary{}, err
	}
	return summaries[0], nil
}

func fullImageCanvas(tx *gorm.DB, canvas ImageCanvas) (*ImageCanvasFull, error) {
	summary, err := summarizeImageCanvas(tx, canvas)
	if err != nil {
		return nil, err
	}
	var rows []ImageCanvasItem
	if err := tx.Where("canvas_id = ?", canvas.Id).Order("id ASC").Find(&rows).Error; err != nil {
		return nil, err
	}
	items := make([]ImageCanvasItemView, 0, len(rows))
	for _, row := range rows {
		items = append(items, ImageCanvasItemView{ImageRef: row.ImageRef, X: row.PosX, Y: row.PosY, AddedAt: row.AddedAt})
	}
	return &ImageCanvasFull{ImageCanvasSummary: summary, Items: items}, nil
}

func loadImageCanvasByPublicID(tx *gorm.DB, userID int, publicID string) (*ImageCanvas, error) {
	if !IsImageCanvasID(publicID) {
		return nil, ErrImageCanvasNotFound
	}
	var canvas ImageCanvas
	err := tx.Where("user_id = ? AND public_id = ?", userID, publicID).First(&canvas).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrImageCanvasNotFound
	}
	if err != nil {
		return nil, err
	}
	return &canvas, nil
}

func loadImageCanvasByID(tx *gorm.DB, userID, id int) (*ImageCanvas, error) {
	var canvas ImageCanvas
	err := tx.Where("user_id = ? AND id = ?", userID, id).First(&canvas).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &canvas, nil
}

func createEmptyImageCanvas(tx *gorm.DB, userID int, now int64) (*ImageCanvas, error) {
	publicID, err := NewImagePublicID(imageCanvasIDPrefix)
	if err != nil {
		return nil, err
	}
	canvas := ImageCanvas{PublicId: publicID, UserId: userID, Version: 1, CreatedAt: now, UpdatedAt: now, LastOpenedAt: now}
	if err := tx.Create(&canvas).Error; err != nil {
		return nil, err
	}
	return &canvas, nil
}

func setActiveImageCanvas(tx *gorm.DB, state *ImageCanvasState, canvasID int, now int64) error {
	state.ActiveCanvasId = &canvasID
	state.UpdatedAt = now
	return tx.Model(&ImageCanvasState{}).Where("user_id = ?", state.UserId).
		Updates(map[string]any{"active_canvas_id": canvasID, "updated_at": now}).Error
}

// activeImageCanvas returns the user's active canvas, creating an empty
// untitled one when there is none. The user's lock must be held.
func activeImageCanvas(tx *gorm.DB, state *ImageCanvasState, now int64) (*ImageCanvas, error) {
	if state.ActiveCanvasId != nil {
		canvas, err := loadImageCanvasByID(tx, state.UserId, *state.ActiveCanvasId)
		if err != nil || canvas != nil {
			return canvas, err
		}
	}
	canvas, err := createEmptyImageCanvas(tx, state.UserId, now)
	if err != nil {
		return nil, err
	}
	if err := setActiveImageCanvas(tx, state, canvas.Id, now); err != nil {
		return nil, err
	}
	return canvas, nil
}

func countImageCanvasItems(tx *gorm.DB, canvasID int) (int64, error) {
	var n int64
	err := tx.Model(&ImageCanvasItem{}).Where("canvas_id = ?", canvasID).Count(&n).Error
	return n, err
}

func bumpImageCanvas(tx *gorm.DB, userID, canvasID int, now int64) error {
	return tx.Model(&ImageCanvas{}).Where("id = ? AND user_id = ?", canvasID, userID).
		Update("updated_at", now).Error
}

// withImageCanvasLock runs fn in a transaction that holds the user's lock.
func withImageCanvasLock(userID int, fn func(tx *gorm.DB, state *ImageCanvasState, now int64) error) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		state, err := lockImageStudioUser(tx, userID)
		if err != nil {
			return err
		}
		return fn(tx, state, common.GetTimestamp())
	})
}

// GetActiveImageCanvas returns the active canvas with its members, creating an
// empty one first when the user has none.
func GetActiveImageCanvas(userID int) (*ImageCanvasFull, error) {
	var out *ImageCanvasFull
	err := withImageCanvasLock(userID, func(tx *gorm.DB, state *ImageCanvasState, now int64) error {
		canvas, err := activeImageCanvas(tx, state, now)
		if err != nil {
			return err
		}
		out, err = fullImageCanvas(tx, *canvas)
		return err
	})
	return out, err
}

// GetImageCanvas returns one of the user's canvases with its members.
func GetImageCanvas(userID int, publicID string) (*ImageCanvasFull, error) {
	canvas, err := loadImageCanvasByPublicID(DB, userID, publicID)
	if err != nil {
		return nil, err
	}
	return fullImageCanvas(DB, *canvas)
}

// ListImageCanvases returns the history, newest update first, with the
// active canvas always first on the first page (when it matches the search).
func ListImageCanvases(userID int, q, cursor string, limit int) (*ImageCanvasPage, error) {
	if limit < 1 || limit > ImageCanvasListLimitMax {
		limit = ImageCanvasListLimitDefault
	}
	var state ImageCanvasState
	err := DB.Where("user_id = ?", userID).First(&state).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}
	var active *ImageCanvas
	if err == nil && state.ActiveCanvasId != nil {
		if active, err = loadImageCanvasByID(DB, userID, *state.ActiveCanvasId); err != nil {
			return nil, err
		}
	}
	if active == nil {
		created, err := GetActiveImageCanvas(userID)
		if err != nil {
			return nil, err
		}
		if active, err = loadImageCanvasByPublicID(DB, userID, created.Id); err != nil {
			return nil, err
		}
	}

	var afterAt int64
	var afterID int
	if cursor != "" {
		var err error
		if afterAt, afterID, err = decodeKeysetCursor(cursor, imageCanvasCursor); err != nil {
			return nil, &ImageCanvasInvalidError{Field: "cursor", Reason: "invalid"}
		}
	}
	like := ""
	if q != "" {
		like = "%" + escapeLikePattern(strings.ToLower(q)) + "%" // matched against LOWER(name)
	}

	includeActive := cursor == ""
	if includeActive && like != "" {
		var hits int64
		if err := DB.Model(&ImageCanvas{}).Where("id = ? AND LOWER(name) LIKE ? ESCAPE '!'", active.Id, like).
			Count(&hits).Error; err != nil {
			return nil, err
		}
		includeActive = hits > 0
	}
	restLimit := limit
	if includeActive {
		restLimit--
	}

	query := DB.Model(&ImageCanvas{}).Where("user_id = ? AND id <> ?", userID, active.Id)
	if like != "" {
		query = query.Where("LOWER(name) LIKE ? ESCAPE '!'", like)
	}
	if afterID > 0 {
		query = query.Where("(updated_at < ? OR (updated_at = ? AND id < ?))", afterAt, afterAt, afterID)
	}
	var rows []ImageCanvas
	if err := query.Order("updated_at DESC, id DESC").Limit(restLimit + 1).Find(&rows).Error; err != nil {
		return nil, err
	}
	var next *string
	if len(rows) > restLimit {
		rows = rows[:restLimit]
		// (0, 0) means "from the start, without the active canvas": the page
		// held only the active canvas.
		token := encodeKeysetCursor(imageCanvasCursor, 0, 0)
		if len(rows) > 0 {
			last := rows[len(rows)-1]
			token = encodeKeysetCursor(imageCanvasCursor, last.UpdatedAt, last.Id)
		}
		next = &token
	}
	if includeActive {
		rows = append([]ImageCanvas{*active}, rows...)
	}
	items, err := summarizeImageCanvases(DB, rows)
	if err != nil {
		return nil, err
	}
	var total int64
	if err := DB.Model(&ImageCanvas{}).Where("user_id = ?", userID).Count(&total).Error; err != nil {
		return nil, err
	}
	return &ImageCanvasPage{Items: items, NextCursor: next, ActiveCanvasId: active.PublicId, Total: total}, nil
}

// ClearImageCanvas implements "Clear canvas": a new empty canvas becomes the
// active one and the old one stays in the history. previousID must be the
// canvas the caller believes is active (else conflict). An empty active
// canvas is returned as is (reused), so repeated clicks never pile up empty
// canvases.
func ClearImageCanvas(userID int, previousID string) (canvas *ImageCanvasFull, reused bool, err error) {
	if !IsImageCanvasID(previousID) {
		return nil, false, &ImageCanvasInvalidError{Field: "previous_canvas_id", Reason: "invalid"}
	}
	err = withImageCanvasLock(userID, func(tx *gorm.DB, state *ImageCanvasState, now int64) error {
		active, err := activeImageCanvas(tx, state, now)
		if err != nil {
			return err
		}
		summary, err := summarizeImageCanvas(tx, *active)
		if err != nil {
			return err
		}
		if active.PublicId != previousID {
			return &ImageCanvasConflictError{Current: summary}
		}
		if summary.ItemCount == 0 {
			reused = true
			canvas, err = fullImageCanvas(tx, *active)
			return err
		}
		var total int64
		if err := tx.Model(&ImageCanvas{}).Where("user_id = ?", userID).Count(&total).Error; err != nil {
			return err
		}
		if total >= ImageCanvasesMax {
			return ErrImageCanvasLimit
		}
		fresh, err := createEmptyImageCanvas(tx, userID, now)
		if err != nil {
			return err
		}
		if err := setActiveImageCanvas(tx, state, fresh.Id, now); err != nil {
			return err
		}
		canvas, err = fullImageCanvas(tx, *fresh)
		return err
	})
	if err != nil {
		return nil, false, err
	}
	return canvas, reused, nil
}

// ActivateImageCanvas opens a canvas. The previously active canvas is deleted
// when it is empty (an empty canvas never goes to the history).
func ActivateImageCanvas(userID int, publicID string) (*ImageCanvasFull, error) {
	var out *ImageCanvasFull
	err := withImageCanvasLock(userID, func(tx *gorm.DB, state *ImageCanvasState, now int64) error {
		target, err := loadImageCanvasByPublicID(tx, userID, publicID)
		if err != nil {
			return err
		}
		if state.ActiveCanvasId != nil && *state.ActiveCanvasId != target.Id {
			previous, err := loadImageCanvasByID(tx, userID, *state.ActiveCanvasId)
			if err != nil {
				return err
			}
			if previous != nil {
				n, err := countImageCanvasItems(tx, previous.Id)
				if err != nil {
					return err
				}
				// A job still running for this canvas will place its results here.
				var pending int64
				if err := tx.Model(&ImageJob{}).Where("canvas_id = ? AND status IN ?", previous.Id, []string{ImageJobQueued, ImageJobRunning}).
					Count(&pending).Error; err != nil {
					return err
				}
				if n == 0 && pending == 0 {
					if err := tx.Where("id = ? AND user_id = ?", previous.Id, userID).Delete(&ImageCanvas{}).Error; err != nil {
						return err
					}
				}
			}
		}
		if err := setActiveImageCanvas(tx, state, target.Id, now); err != nil {
			return err
		}
		if err := tx.Model(&ImageCanvas{}).Where("id = ? AND user_id = ?", target.Id, userID).
			Update("last_opened_at", now).Error; err != nil {
			return err
		}
		target.LastOpenedAt = now
		out, err = fullImageCanvas(tx, *target)
		return err
	})
	return out, err
}

// RenameImageCanvas sets (or clears, when name is nil) a canvas name with
// optimistic concurrency on version.
func RenameImageCanvas(userID int, publicID string, name *string, version int) (*ImageCanvasSummary, error) {
	if version < 1 {
		return nil, &ImageCanvasInvalidError{Field: "version", Reason: "invalid"}
	}
	var out *ImageCanvasSummary
	err := withImageCanvasLock(userID, func(tx *gorm.DB, state *ImageCanvasState, now int64) error {
		target, err := loadImageCanvasByPublicID(tx, userID, publicID)
		if err != nil {
			return err
		}
		var nameValue any
		if name != nil {
			nameValue = *name
		}
		res := tx.Model(&ImageCanvas{}).
			Where("id = ? AND user_id = ? AND version = ?", target.Id, userID, version).
			Updates(map[string]any{"name": nameValue, "version": version + 1, "updated_at": now})
		if res.Error != nil {
			return res.Error
		}
		current, err := loadImageCanvasByID(tx, userID, target.Id)
		if err != nil {
			return err
		}
		summary, err := summarizeImageCanvas(tx, *current)
		if err != nil {
			return err
		}
		if res.RowsAffected != 1 {
			return &ImageCanvasConflictError{Current: summary}
		}
		out = &summary
		return nil
	})
	return out, err
}

// DeleteImageCanvas deletes a canvas (never its images). When it was the
// active one, the most recently updated other canvas is opened, or a new
// empty one is created. It returns the id of the active canvas afterwards.
func DeleteImageCanvas(userID int, publicID string) (string, error) {
	var activeID string
	err := withImageCanvasLock(userID, func(tx *gorm.DB, state *ImageCanvasState, now int64) error {
		target, err := loadImageCanvasByPublicID(tx, userID, publicID)
		if err != nil {
			return err
		}
		if err := tx.Where("canvas_id = ? AND user_id = ?", target.Id, userID).Delete(&ImageCanvasItem{}).Error; err != nil {
			return err
		}
		if err := tx.Where("id = ? AND user_id = ?", target.Id, userID).Delete(&ImageCanvas{}).Error; err != nil {
			return err
		}
		if state.ActiveCanvasId != nil && *state.ActiveCanvasId != target.Id {
			current, err := loadImageCanvasByID(tx, userID, *state.ActiveCanvasId)
			if err != nil {
				return err
			}
			if current != nil {
				activeID = current.PublicId
				return nil
			}
		}
		var next ImageCanvas
		err = tx.Where("user_id = ?", userID).Order("updated_at DESC, id DESC").First(&next).Error
		switch {
		case err == nil:
			if err := tx.Model(&ImageCanvas{}).Where("id = ? AND user_id = ?", next.Id, userID).
				Update("last_opened_at", now).Error; err != nil {
				return err
			}
		case errors.Is(err, gorm.ErrRecordNotFound):
			fresh, err := createEmptyImageCanvas(tx, userID, now)
			if err != nil {
				return err
			}
			next = *fresh
		default:
			return err
		}
		if err := setActiveImageCanvas(tx, state, next.Id, now); err != nil {
			return err
		}
		activeID = next.PublicId
		return nil
	})
	return activeID, err
}

// AddImageCanvasItems adds references to a canvas. References must be the
// user's own images or visible showcase templates; ones already on the canvas
// are skipped. It returns the members that were actually added.
func AddImageCanvasItems(userID int, publicID string, refs []string) ([]ImageCanvasItemView, error) {
	unique := make([]string, 0, len(refs))
	seen := make(map[string]bool, len(refs))
	for _, ref := range refs {
		if !IsImageRef(ref) {
			return nil, &ImageCanvasInvalidError{Field: "image_refs", Reason: "invalid"}
		}
		if !seen[ref] {
			seen[ref] = true
			unique = append(unique, ref)
		}
	}
	if len(unique) < 1 || len(unique) > ImageCanvasAddMax {
		return nil, &ImageCanvasInvalidError{Field: "image_refs", Reason: "invalid"}
	}
	added := []ImageCanvasItemView{}
	err := withImageCanvasLock(userID, func(tx *gorm.DB, state *ImageCanvasState, now int64) error {
		target, err := loadImageCanvasByPublicID(tx, userID, publicID)
		if err != nil {
			return err
		}
		visible, err := imageRefsVisible(tx, userID, unique)
		if err != nil {
			return err
		}
		for _, ref := range unique {
			if !visible[ref] {
				return &ImageCanvasInvalidError{Field: "image_refs", Reason: "unknown"}
			}
		}
		var have []string
		if err := tx.Model(&ImageCanvasItem{}).Where("canvas_id = ? AND image_ref IN ?", target.Id, unique).
			Pluck("image_ref", &have).Error; err != nil {
			return err
		}
		existing := make(map[string]bool, len(have))
		for _, ref := range have {
			existing[ref] = true
		}
		fresh := make([]ImageCanvasItem, 0, len(unique))
		for _, ref := range unique {
			if !existing[ref] {
				fresh = append(fresh, ImageCanvasItem{CanvasId: target.Id, ImageRef: ref, UserId: userID, AddedAt: now})
			}
		}
		if len(fresh) == 0 {
			return nil
		}
		count, err := countImageCanvasItems(tx, target.Id)
		if err != nil {
			return err
		}
		if int(count)+len(fresh) > ImageCanvasItemsMax {
			return ErrImageCanvasFull
		}
		if err := tx.Create(&fresh).Error; err != nil {
			return err
		}
		if err := bumpImageCanvas(tx, userID, target.Id, now); err != nil {
			return err
		}
		for _, item := range fresh {
			added = append(added, ImageCanvasItemView{ImageRef: item.ImageRef, AddedAt: now})
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return added, nil
}

// RemoveImageCanvasItem takes a reference off a canvas (a missing member is not an error).
func RemoveImageCanvasItem(userID int, publicID, ref string) error {
	if !IsImageRef(ref) {
		return ErrImageCanvasNotFound
	}
	return withImageCanvasLock(userID, func(tx *gorm.DB, state *ImageCanvasState, now int64) error {
		target, err := loadImageCanvasByPublicID(tx, userID, publicID)
		if err != nil {
			return err
		}
		res := tx.Where("canvas_id = ? AND user_id = ? AND image_ref = ?", target.Id, userID, ref).Delete(&ImageCanvasItem{})
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected > 0 {
			return bumpImageCanvas(tx, userID, target.Id, now)
		}
		return nil
	})
}

func validImageCanvasCoord(v *int) bool {
	return v == nil || (*v >= -ImageCanvasCoordMax && *v <= ImageCanvasCoordMax)
}

// SaveImageCanvasPositions stores node positions. reset clears every position
// first. Both coordinates nil means "automatic layout". Positions do not
// change the canvas's updated_at; references that are not members are ignored.
func SaveImageCanvasPositions(userID int, publicID string, positions []ImageCanvasPosition, reset bool) error {
	if len(positions) > ImageCanvasPositionsMax {
		return &ImageCanvasInvalidError{Field: "positions", Reason: "invalid"}
	}
	byRef := make(map[string]ImageCanvasPosition, len(positions))
	order := make([]string, 0, len(positions))
	for _, p := range positions {
		if !IsImageRef(p.ImageRef) || (p.X == nil) != (p.Y == nil) || !validImageCanvasCoord(p.X) || !validImageCanvasCoord(p.Y) {
			return &ImageCanvasInvalidError{Field: "positions", Reason: "invalid"}
		}
		if _, dup := byRef[p.ImageRef]; !dup {
			order = append(order, p.ImageRef)
		}
		byRef[p.ImageRef] = p // a later entry for the same image wins
	}
	return withImageCanvasLock(userID, func(tx *gorm.DB, state *ImageCanvasState, now int64) error {
		target, err := loadImageCanvasByPublicID(tx, userID, publicID)
		if err != nil {
			return err
		}
		if reset {
			if err := tx.Model(&ImageCanvasItem{}).Where("canvas_id = ?", target.Id).
				Updates(map[string]any{"pos_x": nil, "pos_y": nil}).Error; err != nil {
				return err
			}
		}
		for _, ref := range order {
			p := byRef[ref]
			var x, y any
			if p.X != nil {
				x, y = *p.X, *p.Y
			}
			if err := tx.Model(&ImageCanvasItem{}).Where("canvas_id = ? AND image_ref = ?", target.Id, ref).
				Updates(map[string]any{"pos_x": x, "pos_y": y}).Error; err != nil {
				return err
			}
		}
		return nil
	})
}

// removeRefsFromCanvases takes images out of every canvas of the user and
// bumps the affected canvases' updated_at. It runs inside the delete-image
// transaction, which already holds the user's lock.
func removeRefsFromCanvases(tx *gorm.DB, userID int, refs []string) error {
	if len(refs) == 0 {
		return nil
	}
	var canvasIDs []int
	if err := tx.Model(&ImageCanvasItem{}).Distinct().Where("user_id = ? AND image_ref IN ?", userID, refs).
		Pluck("canvas_id", &canvasIDs).Error; err != nil {
		return err
	}
	if len(canvasIDs) == 0 {
		return nil
	}
	if err := tx.Where("user_id = ? AND image_ref IN ?", userID, refs).Delete(&ImageCanvasItem{}).Error; err != nil {
		return err
	}
	return tx.Model(&ImageCanvas{}).Where("user_id = ? AND id IN ?", userID, canvasIDs).
		Update("updated_at", common.GetTimestamp()).Error
}
