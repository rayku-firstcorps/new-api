package imagestore

import (
	"bytes"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"

	xdraw "golang.org/x/image/draw"
	"golang.org/x/image/webp"
)

const (
	// MaxImageEdge and MaxImagePixels bound decoded images (decompression
	// bombs). 16.7 MP covers every supported generation size (up to 4096x4096)
	// and keeps one decode near 70 MB (16-bit PNG about twice that).
	MaxImageEdge   = 8192
	MaxImagePixels = 16_777_216
	// maxConcurrentDecodes caps how many full decodes run at once in this
	// process, so parallel uploads cannot exhaust memory.
	maxConcurrentDecodes = 2
	// ThumbEdge is the long edge of thumbnails.
	ThumbEdge        = 512
	thumbJPEGQuality = 80

	FormatPNG  = "png"
	FormatJPEG = "jpeg"
	FormatWebP = "webp"
)

// decodeSlots is the process-wide semaphore around full image decodes.
var decodeSlots = make(chan struct{}, maxConcurrentDecodes)

var (
	ErrUnsupportedFormat = errors.New("unsupported image format")
	ErrInvalidImage      = errors.New("invalid image")
	ErrImageTooLarge     = errors.New("image dimensions too large")
)

// ImageInfo is what Inspect learns from the bytes themselves.
type ImageInfo struct {
	Format string
	Width  int
	Height int
}

// ContentType returns the MIME type for a detected format.
func ContentType(format string) string {
	switch format {
	case FormatPNG:
		return "image/png"
	case FormatJPEG:
		return "image/jpeg"
	case FormatWebP:
		return "image/webp"
	}
	return "application/octet-stream"
}

// DetectFormat identifies PNG, JPEG and WebP from the leading bytes only
// (never a file name or Content-Type). SVG, GIF and anything else is rejected.
func DetectFormat(head []byte) (string, error) {
	switch {
	case len(head) >= 8 && bytes.Equal(head[:8], []byte("\x89PNG\r\n\x1a\n")):
		return FormatPNG, nil
	case len(head) >= 3 && head[0] == 0xFF && head[1] == 0xD8 && head[2] == 0xFF:
		return FormatJPEG, nil
	case len(head) >= 12 && bytes.Equal(head[:4], []byte("RIFF")) && bytes.Equal(head[8:12], []byte("WEBP")):
		return FormatWebP, nil
	}
	return "", ErrUnsupportedFormat
}

func checkConfig(width, height int) error {
	if width <= 0 || height <= 0 {
		return ErrInvalidImage
	}
	if width > MaxImageEdge || height > MaxImageEdge || int64(width)*int64(height) > MaxImagePixels {
		return ErrImageTooLarge
	}
	return nil
}

// Inspect detects the format from magic bytes and reads the dimensions from
// the header without decoding pixels, rejecting oversized images.
func Inspect(data []byte) (ImageInfo, error) {
	head := data
	if len(head) > 16 {
		head = head[:16]
	}
	format, err := DetectFormat(head)
	if err != nil {
		return ImageInfo{}, err
	}
	var cfg image.Config
	switch format {
	case FormatPNG:
		cfg, err = png.DecodeConfig(bytes.NewReader(data))
	case FormatJPEG:
		cfg, err = jpeg.DecodeConfig(bytes.NewReader(data))
	default:
		cfg, err = webp.DecodeConfig(bytes.NewReader(data))
	}
	if err != nil {
		return ImageInfo{}, ErrInvalidImage
	}
	if err := checkConfig(cfg.Width, cfg.Height); err != nil {
		return ImageInfo{}, err
	}
	return ImageInfo{Format: format, Width: cfg.Width, Height: cfg.Height}, nil
}

// Thumbnail fully decodes the image (so truncated or corrupt data fails) and
// returns a JPEG whose long edge is at most ThumbEdge. Transparency is
// flattened onto white. Smaller images keep their size.
func Thumbnail(data []byte) (jpegBytes []byte, width, height int, err error) {
	info, err := Inspect(data)
	if err != nil {
		return nil, 0, 0, err
	}
	decodeSlots <- struct{}{}
	defer func() { <-decodeSlots }()
	var src image.Image
	switch info.Format {
	case FormatPNG:
		src, err = png.Decode(bytes.NewReader(data))
	case FormatJPEG:
		src, err = jpeg.Decode(bytes.NewReader(data))
	default:
		src, err = webp.Decode(bytes.NewReader(data))
	}
	if err != nil {
		return nil, 0, 0, ErrInvalidImage
	}
	width, height = info.Width, info.Height
	if long := max(width, height); long > ThumbEdge {
		width = max(1, width*ThumbEdge/long)
		height = max(1, height*ThumbEdge/long)
	}
	canvas := image.NewRGBA(image.Rect(0, 0, width, height))
	xdraw.Draw(canvas, canvas.Bounds(), image.NewUniform(color.White), image.Point{}, xdraw.Src)
	xdraw.CatmullRom.Scale(canvas, canvas.Bounds(), src, src.Bounds(), xdraw.Over, nil)
	var out bytes.Buffer
	if err := jpeg.Encode(&out, canvas, &jpeg.Options{Quality: thumbJPEGQuality}); err != nil {
		return nil, 0, 0, ErrInvalidImage
	}
	return out.Bytes(), width, height, nil
}
