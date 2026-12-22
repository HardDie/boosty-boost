// Package config loads the helper config written by the installer.
package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"

	"github.com/HardDie/boosty-boost/helper/internal/github"
)

// FileName is the config file name, next to the helper binary.
const FileName = "boosty-boost-helper.config.json"

const maxConfigBytes = 64 << 10

// ErrInvalid reports a config that fails validation.
var ErrInvalid = errors.New("invalid config")

// Config is the helper config.
type Config struct {
	// ExtensionDir is the unpacked extension folder the helper updates.
	ExtensionDir string `json:"extensionDir"`
	// Repo is the GitHub repository; only github.Repo is accepted.
	Repo string `json:"repo"`
}

// DefaultPath returns FileName in the folder of the running binary.
func DefaultPath() (string, error) {
	exe, err := os.Executable()
	if err != nil {
		return "", fmt.Errorf("locate helper binary: %w", err)
	}

	if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}

	return filepath.Join(filepath.Dir(exe), FileName), nil
}

// Load reads and validates the config at path.
func Load(path string) (Config, error) {
	f, err := os.Open(path) //nolint:gosec // The path is the helper's own config file.
	if err != nil {
		return Config{}, fmt.Errorf("open config: %w", err)
	}
	defer func() { _ = f.Close() }()

	data, err := io.ReadAll(io.LimitReader(f, maxConfigBytes+1))
	if err != nil {
		return Config{}, fmt.Errorf("read config: %w", err)
	}

	if len(data) > maxConfigBytes {
		return Config{}, fmt.Errorf("%w: %s is larger than %d bytes", ErrInvalid, path, maxConfigBytes)
	}

	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()

	var cfg Config
	if err := dec.Decode(&cfg); err != nil {
		return Config{}, fmt.Errorf("%w: %s: %w", ErrInvalid, path, err)
	}

	if err := cfg.Validate(); err != nil {
		return Config{}, err
	}

	cfg.ExtensionDir = filepath.Clean(cfg.ExtensionDir)

	return cfg, nil
}

// Validate checks the repo allowlist and the extension folder.
func (c Config) Validate() error {
	if c.Repo != github.Repo {
		return fmt.Errorf("%w: repo %q is not allowed, want %q", ErrInvalid, c.Repo, github.Repo)
	}

	if c.ExtensionDir == "" || !filepath.IsAbs(c.ExtensionDir) {
		return fmt.Errorf("%w: extensionDir %q must be an absolute path", ErrInvalid, c.ExtensionDir)
	}

	dir := filepath.Clean(c.ExtensionDir)

	info, err := os.Lstat(dir)
	if err != nil {
		return fmt.Errorf("%w: extensionDir: %w", ErrInvalid, err)
	}

	if !info.IsDir() {
		return fmt.Errorf("%w: extensionDir %q is not a directory", ErrInvalid, dir)
	}

	manifest, err := os.Lstat(filepath.Join(dir, "manifest.json"))
	if err != nil {
		return fmt.Errorf("%w: extensionDir has no manifest.json: %w", ErrInvalid, err)
	}

	if !manifest.Mode().IsRegular() {
		return fmt.Errorf("%w: %s/manifest.json is not a regular file", ErrInvalid, dir)
	}

	return nil
}
