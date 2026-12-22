package update

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"

	"github.com/HardDie/boosty-boost/helper/internal/github"
	"github.com/HardDie/boosty-boost/helper/internal/install"
)

// Download caps.
const (
	MaxZipBytes  = 128 << 20
	MaxSumsBytes = 64 << 10
	// progressStep is the byte step between download progress reports.
	progressStep = 256 << 10
)

// Stage names sent in progress messages.
const (
	StageDownloading = "downloading"
	StageVerifying   = "verifying"
	StageInstalling  = "installing"
)

// Progress is one update progress report.
type Progress struct {
	Stage    string
	Received int64
	Total    int64
}

// Info describes the installed extension.
type Info struct {
	ExtensionDir     string
	InstalledVersion string
}

// Release describes the latest GitHub release.
type Release struct {
	Version          string
	Tag              string
	Name             string
	Notes            string
	URL              string
	PublishedAt      time.Time
	InstalledVersion string
}

// Updater checks and installs releases for one extension folder.
type Updater struct {
	ExtensionDir string
	GitHub       *github.Client
	Swapper      *install.Swapper
	Limits       install.Limits
	// TempDir holds the download; empty means os.TempDir.
	TempDir string
}

// New returns an Updater with default limits.
func New(extensionDir string, gh *github.Client, sw *install.Swapper) *Updater {
	return &Updater{
		ExtensionDir: extensionDir,
		GitHub:       gh,
		Swapper:      sw,
		Limits:       install.DefaultLimits(),
	}
}

// Info reads the installed manifest.
func (u *Updater) Info() (Info, error) {
	m, err := install.ReadManifest(u.ExtensionDir)
	if err != nil {
		return Info{}, &Error{Code: CodeExtensionInvalid, Err: err}
	}

	return Info{ExtensionDir: u.ExtensionDir, InstalledVersion: m.Version}, nil
}

// Check returns the latest release.
func (u *Updater) Check(ctx context.Context) (Release, error) {
	info, err := u.Info()
	if err != nil {
		return Release{}, err
	}

	rel, version, err := u.latest(ctx)
	if err != nil {
		return Release{}, err
	}

	return Release{
		Version:          version,
		Tag:              rel.TagName,
		Name:             rel.Name,
		Notes:            rel.Body,
		URL:              rel.HTMLURL,
		PublishedAt:      rel.PublishedAt,
		InstalledVersion: info.InstalledVersion,
	}, nil
}

func (u *Updater) latest(ctx context.Context) (*github.Release, string, error) {
	rel, err := u.GitHub.Latest(ctx)
	if err != nil {
		return nil, "", &Error{Code: CodeNetwork, Err: err}
	}

	version, ok := NormalizeVersion(rel.TagName)
	if !ok {
		return nil, "", Errorf(CodeNetwork, "latest release tag %q is not a version", rel.TagName)
	}

	return rel, version, nil
}

// Update installs version, which must be the latest release.
//
// It returns the installed version. progress may be nil.
func (u *Updater) Update(ctx context.Context, version string, progress func(Progress)) (string, error) {
	if progress == nil {
		progress = func(Progress) {}
	}

	want, ok := NormalizeVersion(version)
	if !ok {
		return "", Errorf(CodeBadRequest, "bad version %q", version)
	}

	current, err := install.ReadManifest(u.ExtensionDir)
	if err != nil {
		return "", &Error{Code: CodeExtensionInvalid, Err: err}
	}

	rel, latest, err := u.latest(ctx)
	if err != nil {
		return "", err
	}

	if latest != want {
		return "", Errorf(CodeVersionMismatch, "requested %s, but the latest release is %s", want, latest)
	}

	assets, err := github.SelectAssets(rel, want)
	if err != nil {
		return "", &Error{Code: CodeAssetMissing, Err: err}
	}

	zipPath, err := u.download(ctx, &assets, progress)
	if err != nil {
		return "", err
	}
	defer func() { _ = os.Remove(zipPath) }()

	progress(Progress{Stage: StageInstalling})

	if err := u.install(zipPath, current, want); err != nil {
		return "", err
	}

	return want, nil
}

// download fetches and verifies the zip; it returns the temp file path.
func (u *Updater) download(
	ctx context.Context, assets *github.Assets, progress func(Progress),
) (string, error) {
	zipAsset, sumsAsset := assets.Zip, assets.Sums

	progress(Progress{Stage: StageDownloading, Total: zipAsset.Size})

	var sums bytes.Buffer
	if _, err := u.GitHub.Download(ctx, sumsAsset.DownloadURL, MaxSumsBytes, &sums, nil); err != nil {
		return "", &Error{Code: CodeNetwork, Err: fmt.Errorf("download %s: %w", sumsAsset.Name, err)}
	}

	want, err := install.ParseChecksum(sums.Bytes(), zipAsset.Name)
	if err != nil {
		return "", &Error{Code: CodeChecksum, Err: err}
	}

	f, err := os.CreateTemp(u.TempDir, "boosty-boost-*.zip")
	if err != nil {
		return "", Errorf(CodeInternal, "create temp file: %w", err)
	}

	hash := sha256.New()
	_, dlErr := u.GitHub.Download(ctx, zipAsset.DownloadURL, MaxZipBytes, io.MultiWriter(f, hash),
		throttle(progress))
	closeErr := f.Close()

	if err := errors.Join(dlErr, closeErr); err != nil {
		_ = os.Remove(f.Name())

		return "", &Error{Code: CodeNetwork, Err: fmt.Errorf("download %s: %w", zipAsset.Name, err)}
	}

	progress(Progress{Stage: StageVerifying})

	if err := install.VerifyChecksum(hash.Sum(nil), want); err != nil {
		_ = os.Remove(f.Name())

		return "", &Error{Code: CodeChecksum, Err: err}
	}

	return f.Name(), nil
}

// install extracts, checks and swaps in the verified zip.
func (u *Updater) install(zipPath string, current install.Manifest, version string) error {
	parent, base := filepath.Split(u.ExtensionDir)

	staged, err := os.MkdirTemp(parent, "."+base+".new-")
	if err != nil {
		return Errorf(CodeInstall, "create staging folder: %w", err)
	}
	defer func() { _ = os.RemoveAll(staged) }()

	if exErr := install.Extract(zipPath, staged, u.Limits); exErr != nil {
		return &Error{Code: CodeBadPackage, Err: exErr}
	}

	next, err := install.ReadManifest(staged)
	if err != nil {
		return &Error{Code: CodeBadPackage, Err: err}
	}

	if err := install.CheckManifest(current, next, version); err != nil {
		code := CodeKeyMismatch
		if errors.Is(err, install.ErrVersionMismatch) {
			code = CodeVersionMismatch
		}

		return &Error{Code: code, Err: err}
	}

	if err := u.Swapper.Swap(u.ExtensionDir, staged); err != nil {
		code := CodeInstall
		if _, ok := errors.AsType[*install.RollbackError](err); ok {
			code = CodeRollbackFailed
		}

		return &Error{Code: code, Err: err}
	}

	return nil
}

// throttle reports download progress at most every progressStep bytes.
func throttle(progress func(Progress)) func(received, total int64) {
	var last int64

	return func(received, total int64) {
		if received-last < progressStep && received != total {
			return
		}

		last = received
		progress(Progress{Stage: StageDownloading, Received: received, Total: total})
	}
}
