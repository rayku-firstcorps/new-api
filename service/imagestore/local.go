package imagestore

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// LocalStore keeps objects as files under root. Directories are 0700 and
// files 0600; writes go to a temporary file in the target directory and are
// renamed into place.
type LocalStore struct {
	root string
}

// NewLocalStore returns a store rooted at dir (relative paths resolve against
// the working directory). The directory is created on first write.
func NewLocalStore(dir string) (*LocalStore, error) {
	if strings.TrimSpace(dir) == "" || strings.ContainsRune(dir, 0) {
		return nil, fmt.Errorf("invalid local directory")
	}
	root, err := filepath.Abs(dir)
	if err != nil {
		return nil, fmt.Errorf("invalid local directory")
	}
	return &LocalStore{root: root}, nil
}

func (s *LocalStore) path(key string) (string, error) {
	if err := ValidateKey(key); err != nil {
		return "", err
	}
	full := filepath.Join(s.root, filepath.FromSlash(key))
	rel, err := filepath.Rel(s.root, full)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || filepath.IsAbs(rel) {
		return "", ErrInvalidKey
	}
	return full, nil
}

func (s *LocalStore) Put(ctx context.Context, key string, body io.Reader, size int64, _ string) error {
	full, err := s.path(key)
	if err != nil {
		return err
	}
	if size > MaxObjectBytes {
		return ErrTooLarge
	}
	dir := filepath.Dir(full)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return ErrUnavailable
	}
	tmp, err := os.CreateTemp(dir, ".put-*")
	if err != nil {
		return ErrUnavailable
	}
	tmpName := tmp.Name()
	committed := false
	defer func() {
		if !committed {
			_ = tmp.Close()
			_ = os.Remove(tmpName)
		}
	}()
	written, err := io.Copy(tmp, io.LimitReader(&ctxReader{ctx: ctx, r: body}, MaxObjectBytes+1))
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return ErrUnavailable
	}
	if written > MaxObjectBytes {
		return ErrTooLarge
	}
	if size >= 0 && written != size {
		return ErrSizeMatch
	}
	if err := tmp.Sync(); err != nil {
		return ErrUnavailable
	}
	if err := tmp.Close(); err != nil {
		return ErrUnavailable
	}
	if err := os.Rename(tmpName, full); err != nil {
		return ErrUnavailable
	}
	committed = true
	return nil
}

func (s *LocalStore) Open(_ context.Context, key string) (io.ReadCloser, error) {
	full, err := s.path(key)
	if err != nil {
		return nil, err
	}
	file, err := os.Open(full)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, ErrUnavailable
	}
	return file, nil
}

func (s *LocalStore) Delete(_ context.Context, key string) error {
	full, err := s.path(key)
	if err != nil {
		return err
	}
	if err := os.Remove(full); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return ErrUnavailable
	}
	return nil
}

func (s *LocalStore) Stat(_ context.Context, key string) (ObjectInfo, error) {
	full, err := s.path(key)
	if err != nil {
		return ObjectInfo{}, err
	}
	info, err := os.Stat(full)
	if errors.Is(err, fs.ErrNotExist) || (err == nil && !info.Mode().IsRegular()) {
		return ObjectInfo{}, ErrNotFound
	}
	if err != nil {
		return ObjectInfo{}, ErrUnavailable
	}
	return ObjectInfo{Size: info.Size()}, nil
}

// ctxReader stops a copy when the context is done.
type ctxReader struct {
	ctx context.Context
	r   io.Reader
}

func (c *ctxReader) Read(p []byte) (int, error) {
	if err := c.ctx.Err(); err != nil {
		return 0, err
	}
	return c.r.Read(p)
}
