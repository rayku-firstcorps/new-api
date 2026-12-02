package service

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/imagestore"
	"github.com/QuantumNous/new-api/setting/operation_setting"
)

var (
	// ErrImageStudioUnsupportedFile: not a PNG / JPEG / WebP, or corrupt.
	ErrImageStudioUnsupportedFile = errors.New("unsupported image file")
	// ErrImageStudioFileTooLarge: the image exceeds the pixel or byte bounds.
	ErrImageStudioFileTooLarge = errors.New("image file too large")
	// ErrImageStudioStorage: the storage driver could not store the image.
	ErrImageStudioStorage = errors.New("image storage failed")
)

// SaveUserImageInput describes one image to add to a user's library. The
// prompt is stored with the image and nowhere else.
type SaveUserImageInput struct {
	UserID      int
	Kind        string
	Prompt      string
	Model       string
	Size        string
	Quality     string
	UsingGroup  string
	JobPublicID string
	RequestID   string
	Quota       *int
	Data        []byte
}

// ImageFileExtension returns the file extension used for a detected format.
func ImageFileExtension(format string) string {
	if format == imagestore.FormatJPEG {
		return "jpg"
	}
	return format
}

// SaveUserImage validates the bytes by their magic number and decoded size,
// writes the file and its thumbnail through the active storage driver and
// inserts the library row under the user's lock. For uploads, a user's second
// upload of the same bytes returns the existing image (existed == true) and
// stores nothing. When the row cannot be inserted the stored objects are
// removed again.
func SaveUserImage(ctx context.Context, in SaveUserImageInput) (stored *model.UserImage, existed bool, err error) {
	info, err := imagestore.Inspect(in.Data)
	if err != nil {
		if errors.Is(err, imagestore.ErrImageTooLarge) {
			return nil, false, ErrImageStudioFileTooLarge
		}
		return nil, false, ErrImageStudioUnsupportedFile
	}
	sum := sha256.Sum256(in.Data)
	digest := hex.EncodeToString(sum[:])
	maxImages := operation_setting.GetImageStudioSetting().MaxImagesPerUser

	if in.Kind == model.ImageKindUpload {
		existing, err := model.FindUserUploadBySha(in.UserID, digest)
		if err != nil {
			return nil, false, err
		}
		if existing != nil {
			return existing, true, nil
		}
	}
	if maxImages > 0 {
		count, err := model.CountUserImages(in.UserID)
		if err != nil {
			return nil, false, err
		}
		if count >= int64(maxImages) {
			return nil, false, model.ErrImageLimitReached
		}
	}

	staged, err := stageUserImageFiles(ctx, in, info, digest)
	if err != nil {
		return nil, false, err
	}
	stored, existed, err = model.CreateUserImage(staged.Row, maxImages)
	if err != nil || existed {
		// Nothing references the new objects: remove them.
		staged.Discard(ctx)
		return nil, false, err
	}
	return stored, false, nil
}

// StagedUserImage is an image whose files are stored but whose library row is
// not inserted yet. Whoever inserts the row owns it; otherwise Discard removes
// the files.
type StagedUserImage struct {
	Row   *model.UserImage
	store imagestore.Store
}

// Discard removes the stored file and thumbnail of an image that was never
// inserted (or whose insert failed).
func (s *StagedUserImage) Discard(ctx context.Context) {
	cleanupCtx := context.WithoutCancel(ctx)
	_ = s.store.Delete(cleanupCtx, s.Row.StorageKey)
	_ = s.store.Delete(cleanupCtx, s.Row.ThumbKey)
}

// StageUserImage validates the bytes by their magic number and decoded size
// and writes the file and its thumbnail through the active driver, returning
// the prepared library row (quota, request id, job id and the like are the
// caller's to fill in).
func StageUserImage(ctx context.Context, in SaveUserImageInput) (*StagedUserImage, error) {
	info, err := imagestore.Inspect(in.Data)
	if err != nil {
		if errors.Is(err, imagestore.ErrImageTooLarge) {
			return nil, ErrImageStudioFileTooLarge
		}
		return nil, ErrImageStudioUnsupportedFile
	}
	sum := sha256.Sum256(in.Data)
	return stageUserImageFiles(ctx, in, info, hex.EncodeToString(sum[:]))
}

func stageUserImageFiles(ctx context.Context, in SaveUserImageInput, info imagestore.ImageInfo, digest string) (*StagedUserImage, error) {
	thumb, _, _, err := imagestore.Thumbnail(in.Data)
	if err != nil {
		return nil, ErrImageStudioUnsupportedFile
	}
	publicID, err := model.NewImagePublicID("img_")
	if err != nil {
		return nil, err
	}
	now := time.Now()
	fileKey, err := imagestore.NewObjectKey(in.UserID, publicID, ImageFileExtension(info.Format), now)
	if err != nil {
		return nil, err
	}
	thumbKey, err := imagestore.NewObjectKey(in.UserID, publicID+"_t", "jpg", now)
	if err != nil {
		return nil, err
	}

	driver := ImageStudioStorageDriver()
	store, err := GetImageStore(driver)
	if err != nil {
		return nil, ErrImageStudioStorage
	}
	if err := store.Put(ctx, fileKey, bytes.NewReader(in.Data), int64(len(in.Data)), imagestore.ContentType(info.Format)); err != nil {
		return nil, ErrImageStudioStorage
	}
	if err := store.Put(ctx, thumbKey, bytes.NewReader(thumb), int64(len(thumb)), imagestore.ContentType(imagestore.FormatJPEG)); err != nil {
		_ = store.Delete(context.WithoutCancel(ctx), fileKey)
		return nil, ErrImageStudioStorage
	}
	row := &model.UserImage{
		PublicId:      publicID,
		UserId:        in.UserID,
		Kind:          in.Kind,
		Prompt:        model.LongText(in.Prompt),
		Model:         in.Model,
		Size:          in.Size,
		Quality:       in.Quality,
		UsingGroup:    in.UsingGroup,
		Width:         info.Width,
		Height:        info.Height,
		Format:        info.Format,
		Bytes:         int64(len(in.Data)),
		Sha256:        digest,
		StorageDriver: driver,
		StorageKey:    fileKey,
		ThumbKey:      thumbKey,
		JobPublicId:   in.JobPublicID,
		RequestId:     in.RequestID,
		Quota:         in.Quota,
		CreatedAt:     common.GetTimestamp(),
	}
	return &StagedUserImage{Row: row, store: store}, nil
}

// OpenUserImageFile opens the stored file (or thumbnail) of an image through
// the driver the row was written with.
func OpenUserImageFile(ctx context.Context, img *model.UserImage, thumbnail bool) (io.ReadCloser, error) {
	store, err := GetImageStore(img.StorageDriver)
	if err != nil {
		return nil, imagestore.ErrUnavailable
	}
	key := img.StorageKey
	if thumbnail && img.ThumbKey != "" {
		key = img.ThumbKey
	}
	return store.Open(ctx, key)
}

func init() {
	// A hard-deleted user's stored images go with the account.
	model.ImageFilesPurger = DeleteUserImageFiles
}

// DeleteUserImageFiles removes the stored objects of deleted images. It is
// best effort: a failure is logged by image id (never with prompts or keys)
// and the remaining objects are still attempted.
func DeleteUserImageFiles(ctx context.Context, images []model.UserImage) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Minute)
	defer cancel()
	for _, img := range images {
		store, err := GetImageStore(img.StorageDriver)
		if err != nil {
			common.SysError(common.LogText("image studio: storage driver unavailable while deleting %s", img.PublicId))
			continue
		}
		for _, key := range []string{img.StorageKey, img.ThumbKey} {
			if key == "" {
				continue
			}
			if err := store.Delete(ctx, key); err != nil {
				common.SysError(fmt.Sprintf("image studio: failed to delete a stored file of %s", img.PublicId))
			}
		}
	}
}
