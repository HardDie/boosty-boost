package config

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writeFile(t *testing.T, path, data string) {
	t.Helper()

	if err := os.WriteFile(path, []byte(data), 0o600); err != nil {
		t.Fatal(err)
	}
}

func extDir(t *testing.T) string {
	t.Helper()

	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "manifest.json"), `{"version":"1.0.0"}`)

	return dir
}

func configJSON(t *testing.T, dir, repo string) string {
	t.Helper()

	b, err := json.Marshal(Config{ExtensionDir: dir, Repo: repo})
	if err != nil {
		t.Fatal(err)
	}

	return string(b)
}

func TestLoad(t *testing.T) {
	t.Parallel()

	good := extDir(t)

	noManifest := t.TempDir()

	manifestDir := t.TempDir()
	if err := os.Mkdir(filepath.Join(manifestDir, "manifest.json"), 0o750); err != nil {
		t.Fatal(err)
	}

	notDir := filepath.Join(t.TempDir(), "file")
	writeFile(t, notDir, "x")

	tests := []struct {
		name    string
		data    string
		wantErr string
	}{
		{name: "valid", data: configJSON(t, good, "HardDie/boosty-boost")},
		{name: "valid with trailing slash", data: configJSON(t, good+string(filepath.Separator), "HardDie/boosty-boost")},
		{name: "foreign repo", data: configJSON(t, good, "evil/boosty-boost"), wantErr: "not allowed"},
		{name: "repo case differs", data: configJSON(t, good, "harddie/boosty-boost"), wantErr: "not allowed"},
		{name: "empty repo", data: configJSON(t, good, ""), wantErr: "not allowed"},
		{name: "relative dir", data: configJSON(t, "ext", "HardDie/boosty-boost"), wantErr: "absolute"},
		{name: "empty dir", data: configJSON(t, "", "HardDie/boosty-boost"), wantErr: "absolute"},
		{name: "missing dir", data: configJSON(t, filepath.Join(good, "nope"), "HardDie/boosty-boost"), wantErr: "extensionDir"},
		{name: "dir is a file", data: configJSON(t, notDir, "HardDie/boosty-boost"), wantErr: "not a directory"},
		{name: "no manifest", data: configJSON(t, noManifest, "HardDie/boosty-boost"), wantErr: "no manifest.json"},
		{name: "manifest is a dir", data: configJSON(t, manifestDir, "HardDie/boosty-boost"), wantErr: "not a regular file"},
		{name: "unknown field", data: `{"extensionDir":"/x","repo":"HardDie/boosty-boost","extra":1}`, wantErr: "unknown field"},
		{name: "bad json", data: `{`, wantErr: "invalid config"},
		{name: "too large", data: strings.Repeat(" ", maxConfigBytes+1), wantErr: "larger than"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			path := filepath.Join(t.TempDir(), FileName)
			writeFile(t, path, tc.data)

			cfg, err := Load(path)
			checkLoad(t, cfg, err, tc.wantErr, good)
		})
	}
}

func checkLoad(t *testing.T, cfg Config, err error, wantErr, wantDir string) {
	t.Helper()

	if wantErr != "" {
		if !errors.Is(err, ErrInvalid) || !strings.Contains(err.Error(), wantErr) {
			t.Fatalf("err = %v, want ErrInvalid containing %q", err, wantErr)
		}

		return
	}

	if err != nil {
		t.Fatalf("unexpected err: %v", err)
	}

	if cfg.ExtensionDir != wantDir {
		t.Errorf("ExtensionDir = %q, want %q", cfg.ExtensionDir, wantDir)
	}
}

func TestLoadMissingFile(t *testing.T) {
	t.Parallel()

	if _, err := Load(filepath.Join(t.TempDir(), "none.json")); err == nil {
		t.Fatal("want error")
	}
}

func TestDefaultPath(t *testing.T) {
	t.Parallel()

	got, err := DefaultPath()
	if err != nil {
		t.Fatal(err)
	}

	if filepath.Base(got) != FileName || !filepath.IsAbs(got) {
		t.Errorf("DefaultPath() = %q", got)
	}
}
