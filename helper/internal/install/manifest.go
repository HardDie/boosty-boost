package install

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

// ManifestName is the extension manifest file name.
const ManifestName = "manifest.json"

const maxManifestBytes = 1 << 20

// Package errors.
var (
	ErrBadManifest     = errors.New("bad manifest")
	ErrKeyMismatch     = errors.New("manifest key does not match the installed extension")
	ErrVersionMismatch = errors.New("manifest version does not match the requested version")
)

// Manifest holds the manifest fields the helper checks.
type Manifest struct {
	Version string `json:"version"`
	Key     string `json:"key"`
}

// ReadManifest reads manifest.json from dir.
func ReadManifest(dir string) (Manifest, error) {
	f, err := os.Open(filepath.Join(dir, ManifestName)) //nolint:gosec // dir is the configured or staged extension folder.
	if err != nil {
		return Manifest{}, fmt.Errorf("%w: %w", ErrBadManifest, err)
	}
	defer func() { _ = f.Close() }()

	data, err := io.ReadAll(io.LimitReader(f, maxManifestBytes+1))
	if err != nil {
		return Manifest{}, fmt.Errorf("%w: read: %w", ErrBadManifest, err)
	}

	if len(data) > maxManifestBytes {
		return Manifest{}, fmt.Errorf("%w: larger than %d bytes", ErrBadManifest, maxManifestBytes)
	}

	var m Manifest
	if err := json.Unmarshal(data, &m); err != nil {
		return Manifest{}, fmt.Errorf("%w: %w", ErrBadManifest, err)
	}

	if m.Version == "" {
		return Manifest{}, fmt.Errorf("%w: no version", ErrBadManifest)
	}

	return m, nil
}

// CheckManifest accepts next only if it keeps the key and has version.
func CheckManifest(current, next Manifest, version string) error {
	if current.Key == "" || next.Key != current.Key {
		return ErrKeyMismatch
	}

	if next.Version != version {
		return fmt.Errorf("%w: got %q, want %q", ErrVersionMismatch, next.Version, version)
	}

	return nil
}
