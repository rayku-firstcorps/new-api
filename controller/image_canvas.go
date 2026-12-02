package controller

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

// Image canvas API (/api/images/canvases): the history, the active canvas,
// Clear canvas, rename, delete, members and positions. A canvas stores image
// references, a name, coordinates and times only, never prompts.

func canvasNotFound(c *gin.Context) {
	imageAPIError(c, http.StatusNotFound, "IMAGE_NOT_FOUND", "Canvas not found")
}

// canvasError maps a model error to the API contract; unknown errors become a
// generic 500 that does not echo the cause.
func canvasError(c *gin.Context, op string, err error) {
	var invalid *model.ImageCanvasInvalidError
	var conflict *model.ImageCanvasConflictError
	switch {
	case errors.Is(err, model.ErrImageCanvasNotFound):
		canvasNotFound(c)
	case errors.As(err, &conflict):
		common.ApiErrorStatus(c, http.StatusConflict,
			common.NewMessage("The canvas was changed elsewhere"),
			gin.H{"code": "IMAGE_CONFLICT", "current": conflict.Current})
	case errors.Is(err, model.ErrImageCanvasLimit):
		imageAPIError(c, http.StatusUnprocessableEntity, "IMAGE_CANVAS_LIMIT", "You have reached the canvas limit")
	case errors.Is(err, model.ErrImageCanvasFull):
		imageAPIError(c, http.StatusUnprocessableEntity, "IMAGE_CANVAS_FULL", "This canvas is full")
	case errors.As(err, &invalid):
		common.ApiErrorStatus(c, http.StatusUnprocessableEntity,
			common.NewMessage("Invalid image request: {{field}}", map[string]any{"field": invalid.Field}),
			gin.H{"code": "IMAGE_INVALID", "field": invalid.Field, "reason": invalid.Reason})
	default:
		imageInternalError(c, op, err)
	}
}

// ImageStudioListCanvases serves GET /api/images/canvases (q, cursor, limit 1-50).
func ImageStudioListCanvases(c *gin.Context) {
	limit := 0
	if raw := c.Query("limit"); raw != "" {
		value, err := strconv.Atoi(raw)
		if err != nil || value < 1 || value > model.ImageCanvasListLimitMax {
			imageInvalid(c, "limit")
			return
		}
		limit = value
	}
	cursor := c.Query("cursor")
	if len(cursor) > 512 {
		imageInvalid(c, "cursor")
		return
	}
	page, err := model.ListImageCanvases(c.GetInt("id"), model.NormalizeImageCanvasQuery(c.Query("q")), cursor, limit)
	if err != nil {
		canvasError(c, "list canvases", err)
		return
	}
	common.ApiSuccess(c, page)
}

// ImageStudioGetActiveCanvas serves GET /api/images/canvases/active; the user's first
// call creates an empty untitled canvas.
func ImageStudioGetActiveCanvas(c *gin.Context) {
	canvas, err := model.GetActiveImageCanvas(c.GetInt("id"))
	if err != nil {
		canvasError(c, "get active canvas", err)
		return
	}
	common.ApiSuccess(c, gin.H{"canvas": canvas})
}

// ImageStudioGetCanvas serves GET /api/images/canvases/:id.
func ImageStudioGetCanvas(c *gin.Context) {
	canvas, err := model.GetImageCanvas(c.GetInt("id"), c.Param("id"))
	if err != nil {
		canvasError(c, "get canvas", err)
		return
	}
	common.ApiSuccess(c, gin.H{"canvas": canvas})
}

// ImageStudioClearCanvas serves POST /api/images/canvases with {previous_canvas_id}:
// 201 + a new empty active canvas, or 200 + reused when the active canvas is
// already empty, or 409 IMAGE_CONFLICT + the server's current canvas.
func ImageStudioClearCanvas(c *gin.Context) {
	var body struct {
		PreviousCanvasId string `json:"previous_canvas_id"`
	}
	if !imageDecodeBody(c, &body) {
		return
	}
	canvas, reused, err := model.ClearImageCanvas(c.GetInt("id"), body.PreviousCanvasId)
	if err != nil {
		canvasError(c, "clear canvas", err)
		return
	}
	status := http.StatusCreated
	if reused {
		status = http.StatusOK
	}
	c.JSON(status, gin.H{"success": true, "message": "", "data": gin.H{"canvas": canvas, "reused": reused}})
}

// ImageStudioActivateCanvas serves POST /api/images/canvases/:id/activate.
func ImageStudioActivateCanvas(c *gin.Context) {
	canvas, err := model.ActivateImageCanvas(c.GetInt("id"), c.Param("id"))
	if err != nil {
		canvasError(c, "activate canvas", err)
		return
	}
	common.ApiSuccess(c, gin.H{"canvas": canvas})
}

// ImageStudioRenameCanvas serves PATCH /api/images/canvases/:id with
// {name: string|null, version}. A stale version answers 409 with the current
// summary.
func ImageStudioRenameCanvas(c *gin.Context) {
	var body struct {
		Name    json.RawMessage `json:"name"`
		Version int             `json:"version"`
	}
	if !imageDecodeBody(c, &body) {
		return
	}
	if len(body.Name) == 0 || body.Version < 1 {
		imageInvalid(c, "name")
		return
	}
	var name *string
	if string(body.Name) != "null" {
		var text string
		if err := common.Unmarshal(body.Name, &text); err != nil {
			imageInvalid(c, "name")
			return
		}
		checked, reason := model.ValidateImageCanvasName(text)
		if reason != "" {
			canvasError(c, "rename canvas", &model.ImageCanvasInvalidError{Field: "name", Reason: reason})
			return
		}
		name = checked
	}
	summary, err := model.RenameImageCanvas(c.GetInt("id"), c.Param("id"), name, body.Version)
	if err != nil {
		canvasError(c, "rename canvas", err)
		return
	}
	common.ApiSuccess(c, gin.H{"canvas": summary})
}

// ImageStudioDeleteCanvas serves DELETE /api/images/canvases/:id. Images are never
// deleted with a canvas.
func ImageStudioDeleteCanvas(c *gin.Context) {
	activeID, err := model.DeleteImageCanvas(c.GetInt("id"), c.Param("id"))
	if err != nil {
		canvasError(c, "delete canvas", err)
		return
	}
	common.ApiSuccess(c, gin.H{"active_canvas_id": activeID})
}

// ImageStudioAddCanvasItems serves POST /api/images/canvases/:id/items with
// {image_refs: [1-16 references]}.
func ImageStudioAddCanvasItems(c *gin.Context) {
	var body struct {
		ImageRefs []string `json:"image_refs"`
	}
	if !imageDecodeBody(c, &body) {
		return
	}
	items, err := model.AddImageCanvasItems(c.GetInt("id"), c.Param("id"), body.ImageRefs)
	if err != nil {
		canvasError(c, "add canvas items", err)
		return
	}
	common.ApiSuccess(c, gin.H{"items": items})
}

// ImageStudioRemoveCanvasItem serves DELETE /api/images/canvases/:id/items/:ref.
func ImageStudioRemoveCanvasItem(c *gin.Context) {
	if err := model.RemoveImageCanvasItem(c.GetInt("id"), c.Param("id"), c.Param("ref")); err != nil {
		canvasError(c, "remove canvas item", err)
		return
	}
	common.ApiSuccess(c, gin.H{})
}

// ImageStudioSaveCanvasPositions serves PUT /api/images/canvases/:id/positions with
// {positions: [{image_ref, x, y}], reset}. x and y are integers within
// +/-100,000, or both null for automatic layout.
func ImageStudioSaveCanvasPositions(c *gin.Context) {
	var body struct {
		Positions []struct {
			ImageRef string `json:"image_ref"`
			X        *int   `json:"x"`
			Y        *int   `json:"y"`
		} `json:"positions"`
		Reset bool `json:"reset"`
	}
	if !imageDecodeBody(c, &body) {
		return
	}
	if body.Positions == nil {
		imageInvalid(c, "positions")
		return
	}
	positions := make([]model.ImageCanvasPosition, 0, len(body.Positions))
	for _, p := range body.Positions {
		positions = append(positions, model.ImageCanvasPosition{ImageRef: p.ImageRef, X: p.X, Y: p.Y})
	}
	if err := model.SaveImageCanvasPositions(c.GetInt("id"), c.Param("id"), positions, body.Reset); err != nil {
		canvasError(c, "save canvas positions", err)
		return
	}
	common.ApiSuccess(c, gin.H{})
}
