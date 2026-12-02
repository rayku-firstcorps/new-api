package imagestore

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	v4 "github.com/aws/aws-sdk-go-v2/aws/signer/v4"
)

// S3Config configures an S3-compatible store (AWS S3, R2, OSS, MinIO). It is
// built from settings per use; the secret never leaves this struct.
type S3Config struct {
	Endpoint        string
	Region          string
	Bucket          string
	Prefix          string
	AccessKeyID     string
	SecretAccessKey string
	ForcePathStyle  bool
}

// S3Store talks to an S3-compatible API with SigV4-signed requests over the
// supplied HTTP client (callers pass the SSRF-protected client). It does not
// use the S3 SDK and never produces presigned URLs. Errors carry no URLs,
// credentials or response bodies.
type S3Store struct {
	cfg    S3Config
	client *http.Client
	now    func() time.Time
}

func NewS3Store(cfg S3Config, client *http.Client) (*S3Store, error) {
	if client == nil {
		return nil, fmt.Errorf("http client required")
	}
	if cfg.Bucket == "" || cfg.AccessKeyID == "" || cfg.SecretAccessKey == "" {
		return nil, fmt.Errorf("s3 storage is not configured")
	}
	if cfg.Region == "" {
		cfg.Region = "us-east-1"
	}
	cfg.Prefix = strings.Trim(cfg.Prefix, "/")
	if _, err := cfg.baseURL(); err != nil {
		return nil, err
	}
	return &S3Store{cfg: cfg, client: client, now: time.Now}, nil
}

// baseURL returns the URL prefix that precedes the object path.
func (c S3Config) baseURL() (*url.URL, error) {
	raw := c.Endpoint
	if raw == "" {
		raw = "https://s3." + c.Region + ".amazonaws.com"
	}
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" || u.User != nil {
		return nil, fmt.Errorf("invalid s3 endpoint")
	}
	out := &url.URL{Scheme: u.Scheme, Host: u.Host}
	if c.ForcePathStyle {
		out.Path = "/" + c.Bucket
	} else {
		out.Host = c.Bucket + "." + u.Host
	}
	return out, nil
}

func (s *S3Store) objectURL(key string) (string, error) {
	if err := ValidateKey(key); err != nil {
		return "", err
	}
	base, _ := s.cfg.baseURL()
	objectKey := key
	if s.cfg.Prefix != "" {
		objectKey = s.cfg.Prefix + "/" + key
	}
	segments := strings.Split(objectKey, "/")
	for i, segment := range segments {
		segments[i] = url.PathEscape(segment)
	}
	return base.String() + "/" + strings.Join(segments, "/"), nil
}

func (s *S3Store) do(ctx context.Context, method, key string, body []byte, contentType string) (*http.Response, error) {
	target, err := s.objectURL(key)
	if err != nil {
		return nil, err
	}
	var reader io.Reader
	if body != nil {
		reader = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, target, reader)
	if err != nil {
		return nil, ErrUnavailable
	}
	sum := sha256.Sum256(body)
	payloadHash := hex.EncodeToString(sum[:])
	req.Header.Set("X-Amz-Content-Sha256", payloadHash)
	if body != nil {
		req.ContentLength = int64(len(body))
		if contentType != "" {
			req.Header.Set("Content-Type", contentType)
		}
	}
	credentials := aws.Credentials{AccessKeyID: s.cfg.AccessKeyID, SecretAccessKey: s.cfg.SecretAccessKey}
	signer := v4.NewSigner(func(o *v4.SignerOptions) { o.DisableURIPathEscaping = true })
	if err := signer.SignHTTP(ctx, credentials, req, payloadHash, "s3", s.cfg.Region, s.now()); err != nil {
		return nil, ErrUnavailable
	}
	resp, err := s.client.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		// The transport error would include the endpoint address; drop it.
		return nil, ErrUnavailable
	}
	return resp, nil
}

func statusError(status int) error {
	switch {
	case status == http.StatusNotFound:
		return ErrNotFound
	case status == http.StatusUnauthorized || status == http.StatusForbidden:
		return ErrAccess
	default:
		return ErrUnavailable
	}
}

func (s *S3Store) Put(ctx context.Context, key string, body io.Reader, size int64, contentType string) error {
	data, err := readBounded(body, size)
	if err != nil {
		return err
	}
	resp, err := s.do(ctx, http.MethodPut, key, data, contentType)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<16))
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent {
		return statusError(resp.StatusCode)
	}
	return nil
}

func (s *S3Store) Open(ctx context.Context, key string) (io.ReadCloser, error) {
	resp, err := s.do(ctx, http.MethodGet, key, nil, "")
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		_ = resp.Body.Close()
		return nil, statusError(resp.StatusCode)
	}
	return resp.Body, nil
}

func (s *S3Store) Delete(ctx context.Context, key string) error {
	resp, err := s.do(ctx, http.MethodDelete, key, nil, "")
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<16))
	if resp.StatusCode == http.StatusNotFound {
		return nil
	}
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent {
		return statusError(resp.StatusCode)
	}
	return nil
}

func (s *S3Store) Stat(ctx context.Context, key string) (ObjectInfo, error) {
	resp, err := s.do(ctx, http.MethodHead, key, nil, "")
	if err != nil {
		return ObjectInfo{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return ObjectInfo{}, statusError(resp.StatusCode)
	}
	return ObjectInfo{Size: resp.ContentLength}, nil
}
