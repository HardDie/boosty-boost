// Package github reads releases of the Boosty Boost repository.
package github

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// Repo is the only repository the helper talks to.
const Repo = "HardDie/boosty-boost"

// DefaultBaseURL is the GitHub REST API root.
const DefaultBaseURL = "https://api.github.com"

// SumsAssetName is the checksum file attached to every release.
const SumsAssetName = "SHA256SUMS"

// Defaults for Client limits.
const (
	DefaultAPITimeout      = 30 * time.Second
	DefaultDownloadTimeout = 10 * time.Minute
	DefaultMaxAPIBytes     = 4 << 20
	maxRedirects           = 10
)

// Errors returned by the client.
var (
	ErrForbiddenURL     = errors.New("url not allowed")
	ErrTooManyRedirects = errors.New("too many redirects")
	ErrTooLarge         = errors.New("response too large")
	ErrAssetMissing     = errors.New("release asset missing")
)

// StatusError reports an unexpected HTTP status.
type StatusError struct {
	URL  string
	Code int
}

func (e *StatusError) Error() string {
	return fmt.Sprintf("GET %s: HTTP %d", e.URL, e.Code)
}

// Asset is one file attached to a release.
//
//nolint:tagliatelle // GitHub API uses snake_case.
type Asset struct {
	Name        string `json:"name"`
	DownloadURL string `json:"browser_download_url"`
	Size        int64  `json:"size"`
}

// Release is the subset of a GitHub release the helper uses.
//
//nolint:tagliatelle // GitHub API uses snake_case.
type Release struct {
	TagName     string    `json:"tag_name"`
	Name        string    `json:"name"`
	Body        string    `json:"body"`
	HTMLURL     string    `json:"html_url"`
	PublishedAt time.Time `json:"published_at"`
	Assets      []Asset   `json:"assets"`
}

// Client fetches releases and assets.
type Client struct {
	// BaseURL is the API root; tests point it at httptest.
	BaseURL string
	// HTTP is the transport; its CheckRedirect is replaced.
	HTTP *http.Client
	// UserAgent is sent with every request.
	UserAgent string
	// AllowHost decides which hosts (with port, if any) may be contacted.
	AllowHost func(host string) bool
	// APITimeout bounds one API call.
	APITimeout time.Duration
	// DownloadTimeout bounds one asset download.
	DownloadTimeout time.Duration
	// MaxAPIBytes caps an API response body.
	MaxAPIBytes int64
}

// New returns a client for api.github.com with safe defaults.
func New(userAgent string) *Client {
	transport := &http.Transport{
		Proxy:                 http.ProxyFromEnvironment,
		TLSHandshakeTimeout:   15 * time.Second,
		ResponseHeaderTimeout: 30 * time.Second,
		IdleConnTimeout:       30 * time.Second,
		ForceAttemptHTTP2:     true,
	}

	return &Client{
		BaseURL:         DefaultBaseURL,
		HTTP:            &http.Client{Transport: transport},
		UserAgent:       userAgent,
		AllowHost:       AllowedHost,
		APITimeout:      DefaultAPITimeout,
		DownloadTimeout: DefaultDownloadTimeout,
		MaxAPIBytes:     DefaultMaxAPIBytes,
	}
}

// AllowedHost accepts github.com, api.github.com and *.githubusercontent.com.
func AllowedHost(host string) bool {
	switch host {
	case "github.com", "api.github.com":
		return true
	default:
		return strings.HasSuffix(host, ".githubusercontent.com") && !strings.Contains(host, ":")
	}
}

// ZipAssetName returns the extension zip name for a version without "v".
func ZipAssetName(version string) string {
	return "boosty-boost-chrome-" + version + ".zip"
}

// Assets are the release files an update needs.
type Assets struct {
	Zip  Asset
	Sums Asset
}

// SelectAssets picks the extension zip and the checksum file.
func SelectAssets(rel *Release, version string) (Assets, error) {
	var zip, sums Asset

	want := ZipAssetName(version)

	for _, a := range rel.Assets {
		switch a.Name {
		case want:
			zip = a
		case SumsAssetName:
			sums = a
		default:
		}
	}

	if zip.Name == "" {
		return Assets{}, fmt.Errorf("%w: %s", ErrAssetMissing, want)
	}

	if sums.Name == "" {
		return Assets{}, fmt.Errorf("%w: %s", ErrAssetMissing, SumsAssetName)
	}

	return Assets{Zip: zip, Sums: sums}, nil
}

// Latest returns the latest published release.
func (c *Client) Latest(ctx context.Context) (*Release, error) {
	ctx, cancel := context.WithTimeout(ctx, c.APITimeout)
	defer cancel()

	var buf bytes.Buffer

	u := strings.TrimSuffix(c.BaseURL, "/") + "/repos/" + Repo + "/releases/latest"
	if _, err := c.get(ctx, u, "application/vnd.github+json", c.MaxAPIBytes, &buf, nil); err != nil {
		return nil, err
	}

	var rel Release
	if err := json.Unmarshal(buf.Bytes(), &rel); err != nil {
		return nil, fmt.Errorf("decode release: %w", err)
	}

	if rel.TagName == "" {
		return nil, errors.New("decode release: empty tag_name")
	}

	return &rel, nil
}

// Download writes the asset at rawURL to w and returns the byte count.
//
// It fails if the body exceeds limit. progress may be nil.
func (c *Client) Download(
	ctx context.Context, rawURL string, limit int64, w io.Writer, progress func(received, total int64),
) (int64, error) {
	ctx, cancel := context.WithTimeout(ctx, c.DownloadTimeout)
	defer cancel()

	return c.get(ctx, rawURL, "application/octet-stream", limit, w, progress)
}

func (c *Client) get(
	ctx context.Context, rawURL, accept string, limit int64, w io.Writer, progress func(received, total int64),
) (int64, error) {
	u, err := url.Parse(rawURL)
	if err != nil {
		return 0, fmt.Errorf("parse url: %w", err)
	}

	if uerr := c.checkURL(u); uerr != nil {
		return 0, uerr
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), http.NoBody)
	if err != nil {
		return 0, fmt.Errorf("build request: %w", err)
	}

	req.Header.Set("Accept", accept)
	req.Header.Set("User-Agent", c.UserAgent)
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")

	resp, err := c.client().Do(req)
	if err != nil {
		return 0, fmt.Errorf("GET %s: %w", rawURL, err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		return 0, &StatusError{URL: rawURL, Code: resp.StatusCode}
	}

	if resp.ContentLength > limit {
		return 0, fmt.Errorf("%w: %d bytes, limit %d", ErrTooLarge, resp.ContentLength, limit)
	}

	return copyLimited(w, resp.Body, limit, resp.ContentLength, progress)
}

func (c *Client) client() *http.Client {
	hc := http.Client{}
	if c.HTTP != nil {
		hc = *c.HTTP
	}

	hc.CheckRedirect = func(req *http.Request, via []*http.Request) error {
		if len(via) >= maxRedirects {
			return ErrTooManyRedirects
		}

		return c.checkURL(req.URL)
	}

	return &hc
}

func (c *Client) checkURL(u *url.URL) error {
	allow := c.AllowHost
	if allow == nil {
		allow = AllowedHost
	}

	if u.Scheme != "https" || u.User != nil || !allow(u.Host) {
		return fmt.Errorf("%w: %s", ErrForbiddenURL, u.Redacted())
	}

	return nil
}

type progressWriter struct {
	w        io.Writer
	n        int64
	total    int64
	progress func(received, total int64)
}

func (p *progressWriter) Write(b []byte) (int, error) {
	n, err := p.w.Write(b)
	p.n += int64(n)

	if p.progress != nil && n > 0 {
		p.progress(p.n, p.total)
	}

	if err != nil {
		return n, fmt.Errorf("write download: %w", err)
	}

	return n, nil
}

func copyLimited(w io.Writer, r io.Reader, limit, total int64, progress func(received, total int64)) (int64, error) {
	pw := &progressWriter{w: w, total: max(total, 0), progress: progress}

	n, err := io.CopyN(pw, r, limit+1)
	if err != nil && !errors.Is(err, io.EOF) {
		return n, fmt.Errorf("read body: %w", err)
	}

	if n > limit {
		return n, fmt.Errorf("%w: more than %d bytes", ErrTooLarge, limit)
	}

	return n, nil
}
