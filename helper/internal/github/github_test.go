package github

import (
	"bytes"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"
)

const releaseJSON = `{
  "tag_name": "v1.2.3",
  "name": "Boosty Boost 1.2.3",
  "body": "notes",
  "html_url": "https://github.com/HardDie/boosty-boost/releases/tag/v1.2.3",
  "published_at": "2026-12-01T10:00:00Z",
  "assets": [
    {"name": "boosty-boost-chrome-1.2.3.zip", "browser_download_url": "https://github.com/a.zip", "size": 10},
    {"name": "SHA256SUMS", "browser_download_url": "https://github.com/sums", "size": 5}
  ]
}`

func hostOf(t *testing.T, raw string) string {
	t.Helper()

	u, err := url.Parse(raw)
	if err != nil {
		t.Fatal(err)
	}

	return u.Host
}

// testClient trusts srv and allows only the listed servers.
func testClient(t *testing.T, srv *httptest.Server, allowed ...*httptest.Server) *Client {
	t.Helper()

	hosts := map[string]bool{hostOf(t, srv.URL): true}
	for _, s := range allowed {
		hosts[hostOf(t, s.URL)] = true
	}

	c := New("test-agent")
	c.BaseURL = srv.URL
	c.HTTP = srv.Client()
	c.AllowHost = func(h string) bool { return hosts[h] }

	return c
}

func TestLatest(t *testing.T) {
	t.Parallel()

	var gotPath, gotAgent, gotAccept string

	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath, gotAgent, gotAccept = r.URL.Path, r.UserAgent(), r.Header.Get("Accept")
		_, _ = w.Write([]byte(releaseJSON))
	}))
	defer srv.Close()

	rel, err := testClient(t, srv).Latest(t.Context())
	if err != nil {
		t.Fatal(err)
	}

	if gotPath != "/repos/HardDie/boosty-boost/releases/latest" {
		t.Errorf("path = %q", gotPath)
	}

	if gotAgent != "test-agent" || gotAccept != "application/vnd.github+json" {
		t.Errorf("headers: agent %q, accept %q", gotAgent, gotAccept)
	}

	want := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)
	if rel.TagName != "v1.2.3" || rel.Body != "notes" || !rel.PublishedAt.Equal(want) || len(rel.Assets) != 2 {
		t.Errorf("release = %+v", rel)
	}
}

func TestLatestErrors(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		handler http.HandlerFunc
		limit   int64
		wantErr string
	}{
		{
			name:    "not found",
			handler: func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNotFound) },
			wantErr: "HTTP 404",
		},
		{
			name:    "bad json",
			handler: func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("{")) },
			wantErr: "decode release",
		},
		{
			name:    "empty tag",
			handler: func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("{}")) },
			wantErr: "empty tag_name",
		},
		{
			name: "content length too large",
			handler: func(w http.ResponseWriter, _ *http.Request) {
				_, _ = w.Write([]byte(releaseJSON))
			},
			limit:   10,
			wantErr: "response too large",
		},
		{
			name: "streamed body too large",
			handler: func(w http.ResponseWriter, _ *http.Request) {
				if f, ok := w.(http.Flusher); ok {
					f.Flush()
				}
				_, _ = w.Write([]byte(releaseJSON))
			},
			limit:   10,
			wantErr: "response too large",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			srv := httptest.NewTLSServer(tc.handler)
			defer srv.Close()

			c := testClient(t, srv)
			if tc.limit > 0 {
				c.MaxAPIBytes = tc.limit
			}

			_, err := c.Latest(t.Context())
			if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
				t.Fatalf("err = %v, want %q", err, tc.wantErr)
			}
		})
	}
}

func TestLatestStatusError(t *testing.T) {
	t.Parallel()

	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusForbidden)
	}))
	defer srv.Close()

	_, err := testClient(t, srv).Latest(t.Context())

	statusErr, ok := errors.AsType[*StatusError](err)
	if !ok || statusErr.Code != http.StatusForbidden {
		t.Fatalf("err = %v, want StatusError 403", err)
	}
}

func TestDownloadRedirects(t *testing.T) {
	t.Parallel()

	payload := []byte("zip-bytes")

	cdn := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write(payload)
	}))
	t.Cleanup(cdn.Close)

	foreign := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("evil"))
	}))
	t.Cleanup(foreign.Close)

	origin := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/to-cdn":
			http.Redirect(w, r, cdn.URL+"/file", http.StatusFound)
		case "/to-foreign":
			http.Redirect(w, r, foreign.URL+"/file", http.StatusFound)
		case "/to-http":
			http.Redirect(w, r, "http://"+hostOf(t, cdn.URL)+"/file", http.StatusFound)
		case "/loop":
			http.Redirect(w, r, "/loop", http.StatusFound)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(origin.Close)

	tests := []struct {
		name    string
		url     string
		wantErr error
	}{
		{name: "allowed redirect", url: origin.URL + "/to-cdn"},
		{name: "foreign host", url: origin.URL + "/to-foreign", wantErr: ErrForbiddenURL},
		{name: "downgrade to http", url: origin.URL + "/to-http", wantErr: ErrForbiddenURL},
		{name: "redirect loop", url: origin.URL + "/loop", wantErr: ErrTooManyRedirects},
		{name: "foreign start url", url: foreign.URL + "/file", wantErr: ErrForbiddenURL},
		{name: "plain http start url", url: "http://" + hostOf(t, origin.URL) + "/to-cdn", wantErr: ErrForbiddenURL},
		{name: "user info", url: "https://user:pw@" + hostOf(t, origin.URL) + "/to-cdn", wantErr: ErrForbiddenURL},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			var buf bytes.Buffer

			_, err := testClient(t, origin, cdn).Download(t.Context(), tc.url, 1<<20, &buf, nil)
			checkDownload(t, err, tc.wantErr, buf.Bytes(), payload)
		})
	}
}

func checkDownload(t *testing.T, err, wantErr error, got, payload []byte) {
	t.Helper()

	if wantErr == nil {
		if err != nil || !bytes.Equal(got, payload) {
			t.Fatalf("got %q, %v", got, err)
		}

		return
	}

	if !errors.Is(err, wantErr) {
		t.Fatalf("err = %v, want %v", err, wantErr)
	}

	if len(got) != 0 {
		t.Fatalf("wrote %q despite the error", got)
	}
}

func TestDownloadProgressAndLimit(t *testing.T) {
	t.Parallel()

	payload := bytes.Repeat([]byte("a"), 100_000)

	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Length", strconv.Itoa(len(payload)))
		_, _ = w.Write(payload)
	}))
	defer srv.Close()

	c := testClient(t, srv)

	var last, total int64

	var buf bytes.Buffer

	_, err := c.Download(t.Context(), srv.URL, int64(len(payload)), &buf, func(r, tot int64) { last, total = r, tot })
	if err != nil {
		t.Fatal(err)
	}

	if last != int64(len(payload)) || total != int64(len(payload)) {
		t.Errorf("progress = %d/%d", last, total)
	}

	_, err = c.Download(t.Context(), srv.URL, int64(len(payload)-1), &buf, nil)
	if !errors.Is(err, ErrTooLarge) {
		t.Errorf("err = %v, want ErrTooLarge", err)
	}
}

type failWriter struct{}

func (failWriter) Write([]byte) (int, error) {
	return 0, errors.New("disk full")
}

func TestDownloadWriteError(t *testing.T) {
	t.Parallel()

	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("data"))
	}))
	defer srv.Close()

	_, err := testClient(t, srv).Download(t.Context(), srv.URL, 100, failWriter{}, nil)
	if err == nil || !strings.Contains(err.Error(), "disk full") {
		t.Fatalf("err = %v", err)
	}
}

func TestDownloadTimeout(t *testing.T) {
	t.Parallel()

	release := make(chan struct{})

	srv := httptest.NewTLSServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		select {
		case <-release:
		case <-r.Context().Done():
		}
	}))
	defer srv.Close()
	defer close(release)

	c := testClient(t, srv)
	c.DownloadTimeout = 50 * time.Millisecond

	if _, err := c.Download(t.Context(), srv.URL, 100, &bytes.Buffer{}, nil); err == nil {
		t.Fatal("want timeout error")
	}
}

func TestBadURL(t *testing.T) {
	t.Parallel()

	c := New("ua")
	if _, err := c.Download(t.Context(), "://bad", 1, &bytes.Buffer{}, nil); err == nil {
		t.Fatal("want parse error")
	}
}

func TestAllowedHost(t *testing.T) {
	t.Parallel()

	tests := map[string]bool{
		"github.com":                             true,
		"api.github.com":                         true,
		"objects.githubusercontent.com":          true,
		"release-assets.githubusercontent.com":   true,
		"githubusercontent.com":                  false,
		"evilgithubusercontent.com":              false,
		"github.com.evil.com":                    false,
		"evil.com":                               false,
		"github.com:8443":                        false,
		"objects.githubusercontent.com:8443":     false,
		"objects.githubusercontent.com.evil.com": false,
	}

	for host, want := range tests {
		if got := AllowedHost(host); got != want {
			t.Errorf("AllowedHost(%q) = %v, want %v", host, got, want)
		}
	}
}

func TestDefaultCheckURLUsesAllowlist(t *testing.T) {
	t.Parallel()

	c := &Client{}

	if err := c.checkURL(&url.URL{Scheme: "https", Host: "github.com"}); err != nil {
		t.Errorf("github.com rejected: %v", err)
	}

	if err := c.checkURL(&url.URL{Scheme: "https", Host: "example.com"}); !errors.Is(err, ErrForbiddenURL) {
		t.Errorf("example.com: err = %v", err)
	}

	if c.client() == nil {
		t.Error("client() = nil")
	}
}

func TestSelectAssets(t *testing.T) {
	t.Parallel()

	zip := Asset{Name: "boosty-boost-chrome-1.2.3.zip", DownloadURL: "z"}
	sums := Asset{Name: SumsAssetName, DownloadURL: "s"}
	other := Asset{Name: "boosty-boost-helper-linux-amd64"}

	tests := []struct {
		name    string
		assets  []Asset
		wantErr bool
	}{
		{name: "both present", assets: []Asset{other, zip, sums}},
		{name: "zip missing", assets: []Asset{sums, other}, wantErr: true},
		{name: "sums missing", assets: []Asset{zip}, wantErr: true},
		{name: "other version only", assets: []Asset{{Name: "boosty-boost-chrome-1.2.4.zip"}, sums}, wantErr: true},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			got, err := SelectAssets(&Release{Assets: tc.assets}, "1.2.3")
			if tc.wantErr {
				if !errors.Is(err, ErrAssetMissing) {
					t.Fatalf("err = %v, want ErrAssetMissing", err)
				}

				return
			}

			if err != nil || got.Zip != zip || got.Sums != sums {
				t.Fatalf("got %+v, %v", got, err)
			}
		})
	}
}

func TestStatusErrorMessage(t *testing.T) {
	t.Parallel()

	e := &StatusError{URL: "https://x", Code: 500}
	if e.Error() != "GET https://x: HTTP 500" {
		t.Errorf("Error() = %q", e.Error())
	}
}
