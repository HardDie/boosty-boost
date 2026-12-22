package update

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/HardDie/boosty-boost/helper/internal/github"
	"github.com/HardDie/boosty-boost/helper/internal/install"
)

const testKey = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA"

func manifestJSON(version, key string) string {
	return fmt.Sprintf(`{"manifest_version":3,"name":"Boosty Boost","version":%q,"key":%q}`, version, key)
}

func zipBytes(t *testing.T, files map[string]string) []byte {
	t.Helper()

	var buf bytes.Buffer

	zw := zip.NewWriter(&buf)
	for name, body := range files {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}

		if _, err := w.Write([]byte(body)); err != nil {
			t.Fatal(err)
		}
	}

	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}

	return buf.Bytes()
}

// fakeRelease is one GitHub release served by httptest.
type fakeRelease struct {
	tag      string
	zipName  string
	zip      []byte
	sums     string // empty: computed from zip
	noSums   bool
	failZip  bool
	zipURL   string // overrides the zip download URL
	apiError int
}

func (f *fakeRelease) server(t *testing.T) *httptest.Server {
	t.Helper()

	var srv *httptest.Server

	srv = httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/repos/HardDie/boosty-boost/releases/latest":
			f.serveRelease(t, w, srv.URL)
		case "/dl/" + f.zipName:
			if f.failZip {
				w.WriteHeader(http.StatusInternalServerError)

				return
			}

			_, _ = w.Write(f.zip)
		case "/dl/SHA256SUMS":
			_, _ = w.Write([]byte(f.sumsText()))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(srv.Close)

	return srv
}

func (f *fakeRelease) sumsText() string {
	if f.sums != "" {
		return f.sums
	}

	sum := sha256.Sum256(f.zip)

	return hex.EncodeToString(sum[:]) + "  " + f.zipName + "\n"
}

func (f *fakeRelease) serveRelease(t *testing.T, w http.ResponseWriter, base string) {
	t.Helper()

	if f.apiError != 0 {
		w.WriteHeader(f.apiError)

		return
	}

	zipURL := base + "/dl/" + f.zipName
	if f.zipURL != "" {
		zipURL = f.zipURL
	}

	assets := []github.Asset{{Name: f.zipName, DownloadURL: zipURL, Size: int64(len(f.zip))}}
	if !f.noSums {
		assets = append(assets, github.Asset{Name: "SHA256SUMS", DownloadURL: base + "/dl/SHA256SUMS"})
	}

	rel := map[string]any{
		"tag_name":     f.tag,
		"name":         "Release " + f.tag,
		"body":         "changes",
		"html_url":     "https://github.com/HardDie/boosty-boost/releases/tag/" + f.tag,
		"published_at": "2026-12-20T12:00:00Z",
		"assets":       assets,
	}

	if err := json.NewEncoder(w).Encode(rel); err != nil {
		t.Error(err)
	}
}

func goodRelease(t *testing.T) *fakeRelease {
	t.Helper()

	return &fakeRelease{
		tag:     "v1.1.0",
		zipName: "boosty-boost-chrome-1.1.0.zip",
		zip: zipBytes(t, map[string]string{
			"manifest.json": manifestJSON("1.1.0", testKey),
			"content.js":    "new",
		}),
	}
}

func newTestUpdater(t *testing.T, srv *httptest.Server) *Updater {
	t.Helper()

	root := t.TempDir()
	dir := filepath.Join(root, "ext")

	if err := os.MkdirAll(dir, 0o750); err != nil {
		t.Fatal(err)
	}

	for name, body := range map[string]string{"manifest.json": manifestJSON("1.0.0", testKey), "content.js": "old"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	u, err := url.Parse(srv.URL)
	if err != nil {
		t.Fatal(err)
	}

	gh := github.New("test")
	gh.BaseURL = srv.URL
	gh.HTTP = srv.Client()
	gh.AllowHost = func(h string) bool { return h == u.Host }

	sw := install.NewSwapper()
	sw.Sleep = func(time.Duration) {}

	up := New(dir, gh, sw)
	up.TempDir = t.TempDir()

	return up
}

func readFile(t *testing.T, path string) string {
	t.Helper()

	b, err := os.ReadFile(path) //nolint:gosec // Test temp file.
	if err != nil {
		t.Fatal(err)
	}

	return string(b)
}

func TestUpdateSuccess(t *testing.T) {
	t.Parallel()

	up := newTestUpdater(t, goodRelease(t).server(t))

	var stages []string

	got, err := up.Update(t.Context(), "v1.1.0", func(p Progress) { stages = append(stages, p.Stage) })
	if err != nil {
		t.Fatal(err)
	}

	if got != "1.1.0" {
		t.Errorf("version = %q", got)
	}

	if body := readFile(t, filepath.Join(up.ExtensionDir, "content.js")); body != "new" {
		t.Errorf("content.js = %q", body)
	}

	if body := readFile(t, filepath.Join(install.BackupPath(up.ExtensionDir), "content.js")); body != "old" {
		t.Errorf("backup content.js = %q", body)
	}

	want := []string{StageDownloading, StageDownloading, StageVerifying, StageInstalling}
	if strings.Join(stages, ",") != strings.Join(want, ",") {
		t.Errorf("stages = %v, want %v", stages, want)
	}

	assertClean(t, up)
}

// assertClean checks no temp download or staging folder is left.
func assertClean(t *testing.T, up *Updater) {
	t.Helper()

	if left, _ := os.ReadDir(up.TempDir); len(left) != 0 {
		t.Errorf("temp files left: %v", left)
	}

	entries, err := os.ReadDir(filepath.Dir(up.ExtensionDir))
	if err != nil {
		t.Fatal(err)
	}

	for _, e := range entries {
		if strings.Contains(e.Name(), ".new-") {
			t.Errorf("staging folder left: %s", e.Name())
		}
	}
}

func TestUpdateErrors(t *testing.T) {
	t.Parallel()

	otherHash := strings.Repeat("ab", 32)

	tests := []updateCase{
		{name: "bad version", version: "latest", wantCode: CodeBadRequest},
		{name: "not the latest", version: "1.2.0", wantCode: CodeVersionMismatch},
		{
			name:     "api error",
			mutate:   func(_ *testing.T, f *fakeRelease) { f.apiError = http.StatusInternalServerError },
			wantCode: CodeNetwork,
		},
		{
			name:     "tag is not a version",
			mutate:   func(_ *testing.T, f *fakeRelease) { f.tag = "nightly" },
			wantCode: CodeNetwork,
		},
		{
			name:     "no checksum asset",
			mutate:   func(_ *testing.T, f *fakeRelease) { f.noSums = true },
			wantCode: CodeAssetMissing,
		},
		{
			name:     "zip asset has other name",
			mutate:   func(_ *testing.T, f *fakeRelease) { f.zipName = "boosty-boost-1.1.0.zip" },
			wantCode: CodeAssetMissing,
		},
		{
			name:     "no checksum entry",
			mutate:   func(_ *testing.T, f *fakeRelease) { f.sums = otherHash + "  other.zip\n" },
			wantCode: CodeChecksum,
		},
		{
			name: "checksum mismatch",
			mutate: func(_ *testing.T, f *fakeRelease) {
				f.sums = otherHash + "  " + f.zipName + "\n"
			},
			wantCode: CodeChecksum,
		},
		{
			name:     "zip download fails",
			mutate:   func(_ *testing.T, f *fakeRelease) { f.failZip = true },
			wantCode: CodeNetwork,
		},
		{
			name:     "zip on a foreign host",
			mutate:   func(_ *testing.T, f *fakeRelease) { f.zipURL = "https://evil.example/x.zip" },
			wantCode: CodeNetwork,
		},
		{
			name: "zip slip",
			mutate: func(t *testing.T, f *fakeRelease) {
				t.Helper()
				f.zip = zipBytes(t, map[string]string{
					"manifest.json":  manifestJSON("1.1.0", testKey),
					"../escaped.txt": "x",
				})
			},
			wantCode: CodeBadPackage,
		},
		{
			name: "no manifest",
			mutate: func(t *testing.T, f *fakeRelease) {
				t.Helper()
				f.zip = zipBytes(t, map[string]string{"content.js": "x"})
			},
			wantCode: CodeBadPackage,
		},
		{
			name: "different key",
			mutate: func(t *testing.T, f *fakeRelease) {
				t.Helper()
				f.zip = zipBytes(t, map[string]string{"manifest.json": manifestJSON("1.1.0", "OTHERKEY")})
			},
			wantCode: CodeKeyMismatch,
		},
		{
			name: "manifest version differs",
			mutate: func(t *testing.T, f *fakeRelease) {
				t.Helper()
				f.zip = zipBytes(t, map[string]string{"manifest.json": manifestJSON("9.9.9", testKey)})
			},
			wantCode: CodeVersionMismatch,
		},
		{
			name: "swap fails and rolls back",
			swapper: func(s *install.Swapper) {
				s.Rename = func(oldpath, newpath string) error {
					if strings.Contains(oldpath, ".new-") {
						return errors.New("locked")
					}

					return os.Rename(oldpath, newpath)
				}
			},
			wantCode: CodeInstall,
		},
		{
			name: "swap and rollback fail",
			swapper: func(s *install.Swapper) {
				s.Rename = func(oldpath, newpath string) error {
					if strings.HasSuffix(oldpath, "ext") {
						return os.Rename(oldpath, newpath)
					}

					return errors.New("locked")
				}
			},
			wantCode: CodeRollbackFailed,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			runUpdateCase(t, &tc)
		})
	}
}

type updateCase struct {
	name     string
	version  string
	mutate   func(t *testing.T, f *fakeRelease)
	swapper  func(s *install.Swapper)
	wantCode Code
}

func runUpdateCase(t *testing.T, tc *updateCase) {
	t.Helper()

	rel := goodRelease(t)
	if tc.mutate != nil {
		tc.mutate(t, rel)
	}

	up := newTestUpdater(t, rel.server(t))
	if tc.swapper != nil {
		tc.swapper(up.Swapper)
	}

	version := tc.version
	if version == "" {
		version = "1.1.0"
	}

	_, err := up.Update(t.Context(), version, nil)
	if got := CodeOf(err); got != tc.wantCode {
		t.Fatalf("code = %s (%v), want %s", got, err, tc.wantCode)
	}

	if tc.wantCode != CodeRollbackFailed {
		if body := readFile(t, filepath.Join(up.ExtensionDir, "content.js")); body != "old" {
			t.Errorf("extension changed: content.js = %q", body)
		}
	}

	if _, err := os.Lstat(filepath.Join(filepath.Dir(up.ExtensionDir), "escaped.txt")); err == nil {
		t.Error("zip slip wrote outside the staging folder")
	}

	assertClean(t, up)
}

func TestUpdateBrokenInstall(t *testing.T) {
	t.Parallel()

	up := newTestUpdater(t, goodRelease(t).server(t))
	if err := os.Remove(filepath.Join(up.ExtensionDir, "manifest.json")); err != nil {
		t.Fatal(err)
	}

	if _, err := up.Update(t.Context(), "1.1.0", nil); CodeOf(err) != CodeExtensionInvalid {
		t.Fatalf("err = %v", err)
	}

	if _, err := up.Check(t.Context()); CodeOf(err) != CodeExtensionInvalid {
		t.Fatalf("Check err = %v", err)
	}
}

func TestUpdateTempDirFails(t *testing.T) {
	t.Parallel()

	up := newTestUpdater(t, goodRelease(t).server(t))
	up.TempDir = filepath.Join(up.TempDir, "missing")

	if _, err := up.Update(t.Context(), "1.1.0", nil); CodeOf(err) != CodeInternal {
		t.Fatalf("err = %v", err)
	}
}

func TestCheckAndInfo(t *testing.T) {
	t.Parallel()

	up := newTestUpdater(t, goodRelease(t).server(t))

	rel, err := up.Check(t.Context())
	if err != nil {
		t.Fatal(err)
	}

	if rel.Version != "1.1.0" || rel.Tag != "v1.1.0" || rel.InstalledVersion != "1.0.0" || rel.Notes != "changes" {
		t.Errorf("release = %+v", rel)
	}

	info, err := up.Info()
	if err != nil || info.ExtensionDir != up.ExtensionDir || info.InstalledVersion != "1.0.0" {
		t.Errorf("info = %+v, %v", info, err)
	}
}

func TestCheckNetworkError(t *testing.T) {
	t.Parallel()

	rel := goodRelease(t)
	rel.apiError = http.StatusNotFound

	if _, err := newTestUpdater(t, rel.server(t)).Check(t.Context()); CodeOf(err) != CodeNetwork {
		t.Fatalf("err = %v", err)
	}
}

func TestThrottle(t *testing.T) {
	t.Parallel()

	var got []int64

	report := throttle(func(p Progress) { got = append(got, p.Received) })

	total := int64(3 * progressStep)
	for _, n := range []int64{1, progressStep - 1, progressStep, progressStep + 1, 2*progressStep + 5, total} {
		report(n, total)
	}

	want := []int64{progressStep, 2*progressStep + 5, total}
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("reports = %v, want %v", got, want)
	}
}
