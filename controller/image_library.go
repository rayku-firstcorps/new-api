package controller

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/service/imagestore"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

// Image library API (/api/images). Every query is scoped to the session user;
// another user's resource and a missing one both answer 404. Prompts are
// returned to their owner only and are never logged.

const (
	imageJSONBodyLimit      = 256 << 10
	imageUploadFormOverhead = 1 << 20
	// no-cache lets the browser keep the bytes but revalidate each use, so a
	// deleted image stops being served at once (the owner check runs first).
	imageFileCacheControl = "private, no-cache"
	imageKindShowcase     = "showcase"
)

// imageAPIError answers with a 4xx/5xx status, an English message key the web
// console translates, and a machine-readable IMAGE_* code.
func imageAPIError(c *gin.Context, status int, code, key string, params ...map[string]any) {
	common.ApiErrorStatus(c, status, common.NewMessage(key, params...), gin.H{"code": code})
}

func imageNotFound(c *gin.Context) {
	imageAPIError(c, http.StatusNotFound, "IMAGE_NOT_FOUND", "Image not found")
}

func imageInvalid(c *gin.Context, field string) {
	imageAPIError(c, http.StatusUnprocessableEntity, "IMAGE_INVALID", "Invalid image request: {{field}}", map[string]any{"field": field})
}

// imageInternalError answers 500 without exposing the cause and logs only the
// operation and the error type: error text can carry SQL arguments.
func imageInternalError(c *gin.Context, op string, err error) {
	logger.LogError(c.Request.Context(), fmt.Sprintf("image studio %s failed (%T)", op, err))
	imageAPIError(c, http.StatusInternalServerError, "IMAGE_INTERNAL", "Image request failed")
}

func imageDecodeBody(c *gin.Context, v any) bool {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, imageJSONBodyLimit)
	if err := common.DecodeJsonBody(c.Request.Body, v); err != nil {
		imageInvalid(c, "body")
		return false
	}
	return true
}

// ImageView is one image as the API returns it. Storage keys, the driver, the
// user id and the internal id never appear.
type ImageView struct {
	PublicId   string   `json:"public_id"`
	Kind       string   `json:"kind"`
	Prompt     string   `json:"prompt"`
	Model      string   `json:"model"`
	Size       string   `json:"size"`
	Quality    string   `json:"quality"`
	Width      int      `json:"width"`
	Height     int      `json:"height"`
	Format     string   `json:"format"`
	Favorite   bool     `json:"favorite"`
	Quota      *int     `json:"quota"`
	RequestId  string   `json:"request_id"`
	CreatedAt  int64    `json:"created_at"`
	FileUrl    string   `json:"file_url"`
	ThumbUrl   string   `json:"thumb_url"`
	SourceRefs []string `json:"source_refs"`
}

// NewImageView builds the view of a library image.
func NewImageView(img model.UserImage, sources []string) ImageView {
	if sources == nil {
		sources = []string{}
	}
	return ImageView{
		PublicId:   img.PublicId,
		Kind:       img.Kind,
		Prompt:     string(img.Prompt),
		Model:      img.Model,
		Size:       img.Size,
		Quality:    img.Quality,
		Width:      img.Width,
		Height:     img.Height,
		Format:     img.Format,
		Favorite:   img.Favorite,
		Quota:      img.Quota,
		RequestId:  img.RequestId,
		CreatedAt:  img.CreatedAt,
		FileUrl:    "/api/images/" + img.PublicId + "/file",
		ThumbUrl:   "/api/images/" + img.PublicId + "/thumb",
		SourceRefs: sources,
	}
}

// newTemplateImageView is the image view of a showcase template (ref tpl_N):
// the picture address and prompt are the template's own, public content.
func newTemplateImageView(t model.ImageGenerationTemplate, sources []string) ImageView {
	if sources == nil {
		sources = []string{}
	}
	thumbURL := t.ThumbUrl
	if thumbURL == "" {
		thumbURL = t.ImageUrl
	}
	view := ImageView{
		PublicId:   model.TemplateRef(t.Id),
		Kind:       imageKindShowcase,
		Prompt:     t.Prompt,
		Model:      t.Model,
		FileUrl:    t.ImageUrl,
		ThumbUrl:   thumbURL,
		CreatedAt:  t.CreatedAt,
		SourceRefs: sources,
	}
	if t.Width != nil {
		view.Width = *t.Width
	}
	if t.Height != nil {
		view.Height = *t.Height
	}
	return view
}

// imageViews attaches link sources to a set of library images.
func imageViews(userID int, images []model.UserImage) ([]ImageView, error) {
	ids := make([]string, 0, len(images))
	for _, img := range images {
		ids = append(ids, img.PublicId)
	}
	sources, err := model.GetImageSourceRefs(userID, ids)
	if err != nil {
		return nil, err
	}
	views := make([]ImageView, 0, len(images))
	for _, img := range images {
		views = append(views, NewImageView(img, sources[img.PublicId]))
	}
	return views, nil
}

// parseImageRefsParam splits a comma-separated list of references: at most
// model.ImageRefsLookupMax well-formed, distinct entries.
func parseImageRefsParam(raw string) ([]string, bool) {
	parts := strings.Split(raw, ",")
	if len(parts) > model.ImageRefsLookupMax {
		return nil, false
	}
	seen := make(map[string]bool, len(parts))
	refs := make([]string, 0, len(parts))
	for _, part := range parts {
		ref := strings.TrimSpace(part)
		if !model.IsImageRef(ref) {
			return nil, false
		}
		if !seen[ref] {
			seen[ref] = true
			refs = append(refs, ref)
		}
	}
	return refs, true
}

func parseImageQueryInt(c *gin.Context, name string, lo, hi int64) (int64, bool, bool) {
	raw := c.Query(name)
	if raw == "" {
		return 0, false, true
	}
	value, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || value < lo || value > hi {
		return 0, false, false
	}
	return value, true, true
}

// ImageStudioListImages serves GET /api/images: the user's images with filters, sorting
// and cursor paging, or an exact lookup by references (?refs=, up to 1,000;
// tpl_ references return the showcase template's image view).
func ImageStudioListImages(c *gin.Context) {
	userID := c.GetInt("id")

	if raw, ok := c.GetQuery("refs"); ok {
		listImagesByRefs(c, userID, raw)
		return
	}

	filter := model.ImageListFilter{}
	q := strings.TrimSpace(c.Query("q"))
	if utf8.RuneCountInString(q) > model.ImageQueryMaxChars {
		q = string([]rune(q)[:model.ImageQueryMaxChars])
	}
	filter.Q = q
	switch c.Query("favorite") {
	case "", "0", "false":
	case "1", "true":
		filter.Favorite = true
	default:
		imageInvalid(c, "favorite")
		return
	}
	filter.Model = c.Query("model")
	if utf8.RuneCountInString(filter.Model) > 128 {
		imageInvalid(c, "model")
		return
	}
	switch kind := c.Query("kind"); kind {
	case "", model.ImageKindGenerate, model.ImageKindEdit, model.ImageKindUpload:
		filter.Kind = kind
	default:
		imageInvalid(c, "kind")
		return
	}
	if from, _, ok := parseImageQueryInt(c, "from", 0, 1<<40); ok {
		filter.From = from
	} else {
		imageInvalid(c, "from")
		return
	}
	if to, _, ok := parseImageQueryInt(c, "to", 0, 1<<40); ok {
		filter.To = to
	} else {
		imageInvalid(c, "to")
		return
	}
	if requestID := c.Query("request_id"); requestID != "" {
		if !model.IsImageRequestID(requestID) {
			imageInvalid(c, "request_id")
			return
		}
		filter.RequestID = requestID
	}
	switch c.Query("sort") {
	case "", "newest":
	case "oldest":
		filter.Oldest = true
	default:
		imageInvalid(c, "sort")
		return
	}
	limit, _, ok := parseImageQueryInt(c, "limit", 1, model.ImageListLimitMax)
	if !ok {
		imageInvalid(c, "limit")
		return
	}
	filter.Limit = int(limit)
	filter.Cursor = c.Query("cursor")

	images, next, err := model.ListUserImages(userID, filter)
	if errors.Is(err, model.ErrImageInvalidInput) {
		imageInvalid(c, "cursor")
		return
	}
	if err != nil {
		imageInternalError(c, "list images", err)
		return
	}
	views, err := imageViews(userID, images)
	if err != nil {
		imageInternalError(c, "list images", err)
		return
	}
	var nextCursor *string
	if next != "" {
		nextCursor = &next
	}
	common.ApiSuccess(c, gin.H{"items": views, "next_cursor": nextCursor})
}

func listImagesByRefs(c *gin.Context, userID int, raw string) {
	refs, ok := parseImageRefsParam(raw)
	if !ok {
		imageInvalid(c, "refs")
		return
	}
	imageIDs := make([]string, 0, len(refs))
	templateIDs := make([]int, 0)
	for _, ref := range refs {
		if tid, isTemplate := model.ParseTemplateRef(ref); isTemplate {
			templateIDs = append(templateIDs, tid)
		} else {
			imageIDs = append(imageIDs, ref)
		}
	}
	images, err := model.GetUserImagesByRefs(userID, imageIDs)
	if err != nil {
		imageInternalError(c, "lookup images", err)
		return
	}
	templates, err := model.GetVisibleTemplatesByIDs(templateIDs)
	if err != nil {
		imageInternalError(c, "lookup images", err)
		return
	}
	sources, err := model.GetImageSourceRefs(userID, refs)
	if err != nil {
		imageInternalError(c, "lookup images", err)
		return
	}
	byRef := make(map[string]ImageView, len(images)+len(templates))
	for _, img := range images {
		byRef[img.PublicId] = NewImageView(img, sources[img.PublicId])
	}
	for _, t := range templates {
		ref := model.TemplateRef(t.Id)
		byRef[ref] = newTemplateImageView(t, sources[ref])
	}
	views := make([]ImageView, 0, len(byRef))
	for _, ref := range refs {
		if view, found := byRef[ref]; found {
			views = append(views, view)
		}
	}
	common.ApiSuccess(c, gin.H{"items": views, "next_cursor": nil})
}

// ImageStudioGetImage serves GET /api/images/:id.
func ImageStudioGetImage(c *gin.Context) {
	userID := c.GetInt("id")
	img, err := model.GetUserImage(userID, c.Param("id"))
	if errors.Is(err, model.ErrImageNotFound) {
		imageNotFound(c)
		return
	}
	if err != nil {
		imageInternalError(c, "get image", err)
		return
	}
	views, err := imageViews(userID, []model.UserImage{*img})
	if err != nil {
		imageInternalError(c, "get image", err)
		return
	}
	common.ApiSuccess(c, views[0])
}

// ImageStudioUpdateImage serves PATCH /api/images/:id with {favorite}.
func ImageStudioUpdateImage(c *gin.Context) {
	var body struct {
		Favorite *bool `json:"favorite"`
	}
	if !imageDecodeBody(c, &body) {
		return
	}
	if body.Favorite == nil {
		imageInvalid(c, "favorite")
		return
	}
	userID := c.GetInt("id")
	img, err := model.SetUserImageFavorite(userID, c.Param("id"), *body.Favorite)
	if errors.Is(err, model.ErrImageNotFound) {
		imageNotFound(c)
		return
	}
	if err != nil {
		imageInternalError(c, "update image", err)
		return
	}
	views, err := imageViews(userID, []model.UserImage{*img})
	if err != nil {
		imageInternalError(c, "update image", err)
		return
	}
	common.ApiSuccess(c, views[0])
}

// ImageStudioDeleteImages serves POST /api/images/delete with {ids} (1-100). Rows, links
// and canvas membership go in one transaction; stored files are removed after
// the commit and a failure there is only logged. Ids that are not the user's
// are ignored, so the response cannot reveal another user's ids.
func ImageStudioDeleteImages(c *gin.Context) {
	var body struct {
		Ids []string `json:"ids"`
	}
	if !imageDecodeBody(c, &body) {
		return
	}
	if len(body.Ids) < 1 || len(body.Ids) > model.ImageDeleteMax {
		imageInvalid(c, "ids")
		return
	}
	seen := make(map[string]bool, len(body.Ids))
	ids := make([]string, 0, len(body.Ids))
	for _, id := range body.Ids {
		if !model.IsImagePublicID(id) {
			imageInvalid(c, "ids")
			return
		}
		if !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	removed, err := model.DeleteUserImages(c.GetInt("id"), ids)
	if err != nil {
		imageInternalError(c, "delete images", err)
		return
	}
	service.DeleteUserImageFiles(c.Request.Context(), removed)
	deleted := make([]string, 0, len(removed))
	for _, img := range removed {
		deleted = append(deleted, img.PublicId)
	}
	common.ApiSuccess(c, gin.H{"deleted_ids": deleted})
}

func imageStorageStatus(c *gin.Context, err error) {
	switch {
	case errors.Is(err, service.ErrImageStudioUnsupportedFile):
		imageAPIError(c, http.StatusUnprocessableEntity, "IMAGE_UNSUPPORTED_FILE", "Unsupported image file")
	case errors.Is(err, service.ErrImageStudioFileTooLarge):
		imageAPIError(c, http.StatusUnprocessableEntity, "IMAGE_UNSUPPORTED_FILE", "Unsupported image file")
	case errors.Is(err, model.ErrImageLimitReached):
		imageAPIError(c, http.StatusUnprocessableEntity, "IMAGE_LIMIT", "Image limit reached")
	case errors.Is(err, service.ErrImageStudioStorage):
		imageAPIError(c, http.StatusServiceUnavailable, "IMAGE_STORAGE_UNAVAILABLE", "Image storage is unavailable")
	default:
		imageInternalError(c, "store image", err)
	}
}

// ImageStudioUploadImage serves POST /api/images/uploads (multipart field "file"). The
// format comes from the magic bytes, never from the file name or Content-Type;
// SVG and everything but PNG / JPEG / WebP is refused. An identical earlier
// upload of the same user is returned instead of storing a copy.
func ImageStudioUploadImage(c *gin.Context) {
	maxBytes := operation_setting.GetImageStudioSetting().MaxUploadBytes
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxBytes+imageUploadFormOverhead)
	header, err := c.FormFile("file")
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			imageAPIError(c, http.StatusRequestEntityTooLarge, "IMAGE_FILE_TOO_LARGE", "Image file is too large")
			return
		}
		imageInvalid(c, "file")
		return
	}
	if header.Size > maxBytes {
		imageAPIError(c, http.StatusRequestEntityTooLarge, "IMAGE_FILE_TOO_LARGE", "Image file is too large")
		return
	}
	file, err := header.Open()
	if err != nil {
		imageInvalid(c, "file")
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxBytes+1))
	if err != nil {
		imageInvalid(c, "file")
		return
	}
	if int64(len(data)) > maxBytes {
		imageAPIError(c, http.StatusRequestEntityTooLarge, "IMAGE_FILE_TOO_LARGE", "Image file is too large")
		return
	}
	userID := c.GetInt("id")
	img, existed, err := service.SaveUserImage(c.Request.Context(), service.SaveUserImageInput{
		UserID: userID,
		Kind:   model.ImageKindUpload,
		Data:   data,
	})
	if err != nil {
		imageStorageStatus(c, err)
		return
	}
	views, err := imageViews(userID, []model.UserImage{*img})
	if err != nil {
		imageInternalError(c, "upload image", err)
		return
	}
	status := http.StatusCreated
	if existed {
		status = http.StatusOK
	}
	c.JSON(status, gin.H{"success": true, "message": "", "data": views[0]})
}

func serveImageFile(c *gin.Context, thumbnail bool) {
	img, err := model.GetUserImage(c.GetInt("id"), c.Param("id"))
	if errors.Is(err, model.ErrImageNotFound) {
		imageNotFound(c)
		return
	}
	if err != nil {
		imageInternalError(c, "serve image", err)
		return
	}
	// An image id never changes its bytes, so the id is a strong validator.
	etag := `"` + img.PublicId + `"`
	if thumbnail {
		etag = `"` + img.PublicId + `-t"`
	}
	c.Writer.Header().Set("ETag", etag)
	c.Writer.Header().Set("Cache-Control", imageFileCacheControl)
	if c.Query("download") != "1" && c.GetHeader("If-None-Match") == etag {
		c.Status(http.StatusNotModified)
		return
	}
	reader, err := service.OpenUserImageFile(c.Request.Context(), img, thumbnail)
	if err != nil {
		if errors.Is(err, imagestore.ErrNotFound) {
			imageNotFound(c)
			return
		}
		imageAPIError(c, http.StatusServiceUnavailable, "IMAGE_STORAGE_UNAVAILABLE", "Image storage is unavailable")
		return
	}
	defer reader.Close()

	contentType := imagestore.ContentType(img.Format)
	if thumbnail && img.ThumbKey != "" {
		contentType = imagestore.ContentType(imagestore.FormatJPEG)
	}
	header := c.Writer.Header()
	header.Set("Content-Type", contentType)
	header.Set("X-Content-Type-Options", "nosniff")
	header.Set("Cache-Control", imageFileCacheControl)
	if !thumbnail {
		header.Set("Content-Length", strconv.FormatInt(img.Bytes, 10))
		if c.Query("download") == "1" {
			header.Set("Content-Disposition", fmt.Sprintf(`attachment; filename="image-%s.%s"`, img.PublicId, service.ImageFileExtension(img.Format)))
		}
	}
	c.Status(http.StatusOK)
	_, _ = io.Copy(c.Writer, reader)
}

// ImageStudioGetFile serves GET /api/images/:id/file to the owner only.
func ImageStudioGetFile(c *gin.Context) { serveImageFile(c, false) }

// ImageStudioGetThumb serves GET /api/images/:id/thumb to the owner only.
func ImageStudioGetThumb(c *gin.Context) { serveImageFile(c, true) }

func imageLinkError(c *gin.Context, violation model.ImageLinkViolation) {
	switch violation {
	case model.ImageLinkSelf:
		imageAPIError(c, http.StatusUnprocessableEntity, "IMAGE_LINK_SELF", "An image cannot be linked to itself")
	case model.ImageLinkDuplicate:
		imageAPIError(c, http.StatusUnprocessableEntity, "IMAGE_LINK_DUPLICATE", "These images are already linked")
	case model.ImageLinkCycle:
		imageAPIError(c, http.StatusUnprocessableEntity, "IMAGE_LINK_CYCLE", "This link would create a loop")
	case model.ImageLinkLimit:
		imageAPIError(c, http.StatusUnprocessableEntity, "IMAGE_LINK_LIMIT", "An image can have at most {{count}} source images", map[string]any{"count": model.ImageLinkMaxSources})
	default:
		imageAPIError(c, http.StatusUnprocessableEntity, "IMAGE_LINK_UNKNOWN", "One of these images cannot be linked")
	}
}

// ImageStudioListLinks serves GET /api/images/links?refs=: every link that starts or
// ends at one of the references (up to 1,000).
func ImageStudioListLinks(c *gin.Context) {
	refs, ok := parseImageRefsParam(c.Query("refs"))
	if !ok {
		imageInvalid(c, "refs")
		return
	}
	links, err := model.GetImageLinks(c.GetInt("id"), refs)
	if err != nil {
		imageInternalError(c, "list links", err)
		return
	}
	common.ApiSuccess(c, gin.H{"links": links})
}

// ImageStudioCreateLink serves POST /api/images/links with {from_ref, to_ref}. The
// server re-checks every rule: no self link, both ends known to the user, no
// duplicate, at most 8 sources per target, no cycle.
func ImageStudioCreateLink(c *gin.Context) {
	var body struct {
		FromRef string `json:"from_ref"`
		ToRef   string `json:"to_ref"`
	}
	if !imageDecodeBody(c, &body) {
		return
	}
	if !model.IsImageRef(body.FromRef) || !model.IsImageRef(body.ToRef) {
		imageInvalid(c, "link")
		return
	}
	sources, err := model.AddImageLink(c.GetInt("id"), body.FromRef, body.ToRef)
	var refused *model.ImageLinkError
	if errors.As(err, &refused) {
		imageLinkError(c, refused.Violation)
		return
	}
	if err != nil {
		imageInternalError(c, "create link", err)
		return
	}
	common.ApiSuccess(c, gin.H{"to_ref": body.ToRef, "source_refs": sources})
}

// ImageStudioDeleteLink serves DELETE /api/images/links?from_ref=&to_ref=. A link
// that does not exist counts as removed.
func ImageStudioDeleteLink(c *gin.Context) {
	from, to := c.Query("from_ref"), c.Query("to_ref")
	if !model.IsImageRef(from) || !model.IsImageRef(to) {
		imageInvalid(c, "link")
		return
	}
	sources, err := model.RemoveImageLink(c.GetInt("id"), from, to)
	if err != nil {
		imageInternalError(c, "delete link", err)
		return
	}
	common.ApiSuccess(c, gin.H{"to_ref": to, "source_refs": sources})
}
