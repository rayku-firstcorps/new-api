package service

import (
	"context"
	"testing"
	"testing/fstest"

	"github.com/QuantumNous/new-api/service/imagestore"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestReadImageSample(t *testing.T) {
	previous := imageSampleFS.Load()
	t.Cleanup(func() { imageSampleFS.Store(previous) })
	imageSampleFS.Store(nil)
	_, err := ReadImageSample("/image-samples/a.webp", 1024)
	assert.ErrorIs(t, err, imagestore.ErrNotFound)

	SetImageSampleFS(fstest.MapFS{
		"image-samples/lighthouse-dusk.webp": {Data: []byte("RIFFxxxxWEBP")},
		"image-samples/big.webp":             {Data: make([]byte, 100)},
		"index.html":                         {Data: []byte("<html>")},
		"secret.webp":                        {Data: []byte("x")},
	})
	data, err := ReadImageSample("/image-samples/lighthouse-dusk.webp", 1024)
	require.NoError(t, err)
	assert.Equal(t, "RIFFxxxxWEBP", string(data))
	_, err = ReadImageSample("/image-samples/big.webp", 10)
	assert.ErrorIs(t, err, imagestore.ErrTooLarge)
	_, err = ReadImageSample("/image-samples/missing.webp", 10)
	assert.ErrorIs(t, err, imagestore.ErrNotFound)

	for _, bad := range []string{
		"/image-samples/../index.html", "/image-samples/../secret.webp", "/index.html", "/image-samples/a.png",
		"/image-samples/A.webp", "image-samples/lighthouse-dusk.webp", "/image-samples/a/b.webp", "/image-samples/a.webp?x=1",
		"/image-samples/%2e%2e/secret.webp", "",
	} {
		_, err := ReadImageSample(bad, 1024)
		assert.ErrorIs(t, err, imagestore.ErrInvalidKey, bad)
	}
}

func TestTestImageStorageLocal(t *testing.T) {
	setting := operation_setting.GetImageStudioSetting()
	previous := *setting
	t.Cleanup(func() { *setting = previous })
	setting.StorageDriver = operation_setting.ImageStudioStorageLocal
	setting.LocalDir = t.TempDir()
	assert.Equal(t, "", TestImageStorage(context.Background()))

	setting.LocalDir = " "
	assert.Equal(t, ImageStorageTestNotConfigured, TestImageStorage(context.Background()))

	setting.StorageDriver = operation_setting.ImageStudioStorageS3
	setting.S3Bucket = ""
	assert.Equal(t, ImageStorageTestNotConfigured, TestImageStorage(context.Background()))
}
