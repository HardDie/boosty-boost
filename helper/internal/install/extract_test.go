package install

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestExtract(t *testing.T) {
	t.Parallel()

	zipPath := buildZip(t,
		entry{name: "manifest.json", body: `{"version":"1.0.0"}`},
		entry{name: "assets/"},
		entry{name: "assets/app.js", body: "js"},
		entry{name: "deep/a/b/c.txt", body: "c"},
	)

	dest := t.TempDir()
	if err := Extract(zipPath, dest, DefaultLimits()); err != nil {
		t.Fatal(err)
	}

	assertTree(t, dest, map[string]string{
		"manifest.json":  `{"version":"1.0.0"}`,
		"assets/":        "",
		"assets/app.js":  "js",
		"deep/":          "",
		"deep/a/":        "",
		"deep/a/b/":      "",
		"deep/a/b/c.txt": "c",
	})
}

func TestExtractRejects(t *testing.T) {
	t.Parallel()

	small := Limits{MaxFiles: 3, MaxFileSize: 10, MaxTotalSize: 15}

	tests := []struct {
		name    string
		entries []entry
		limits  Limits
	}{
		{name: "parent traversal", entries: []entry{{name: "../evil.txt", body: "x"}}},
		{name: "nested traversal", entries: []entry{{name: "a/../../evil.txt", body: "x"}}},
		{name: "absolute path", entries: []entry{{name: "/etc/evil", body: "x"}}},
		{name: "windows drive", entries: []entry{{name: "C:/evil", body: "x"}}},
		{name: "drive relative", entries: []entry{{name: "C:evil", body: "x"}}},
		{name: "backslash", entries: []entry{{name: `..\evil`, body: "x"}}},
		{name: "dot segment", entries: []entry{{name: "./a", body: "x"}}},
		{name: "double slash", entries: []entry{{name: "a//b", body: "x"}}},
		{name: "empty name", entries: []entry{{name: "", body: "x"}}},
		{name: "symlink", entries: []entry{{name: "link", body: "/etc/passwd", mode: fs.ModeSymlink | 0o777}}},
		{name: "device", entries: []entry{{name: "dev", mode: fs.ModeDevice | 0o600}}},
		{name: "named pipe", entries: []entry{{name: "fifo", mode: fs.ModeNamedPipe | 0o600}}},
		{name: "duplicate entry", entries: []entry{{name: "a", body: "1"}, {name: "a", body: "2"}}},
		{name: "file then dir", entries: []entry{{name: "a", body: "1"}, {name: "a/b", body: "2"}}},
		{
			name:    "too many files",
			entries: []entry{{name: "a"}, {name: "b"}, {name: "c"}, {name: "d"}},
			limits:  small,
		},
		{name: "file too large", entries: []entry{{name: "a", body: strings.Repeat("x", 11)}}, limits: small},
		{
			name:    "total too large",
			entries: []entry{{name: "a", body: strings.Repeat("x", 10)}, {name: "b", body: strings.Repeat("x", 6)}},
			limits:  small,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			lim := tc.limits
			if lim == (Limits{}) {
				lim = DefaultLimits()
			}

			root := t.TempDir()
			dest := filepath.Join(root, "dest")

			if err := os.Mkdir(dest, 0o750); err != nil {
				t.Fatal(err)
			}

			err := Extract(buildZip(t, tc.entries...), dest, lim)
			if !errors.Is(err, ErrUnsafeArchive) {
				t.Fatalf("err = %v, want ErrUnsafeArchive", err)
			}

			if _, err := os.Lstat(filepath.Join(root, "evil.txt")); !errors.Is(err, fs.ErrNotExist) {
				t.Fatalf("file escaped the destination: %v", err)
			}
		})
	}
}

func TestExtractNotAZip(t *testing.T) {
	t.Parallel()

	path := filepath.Join(t.TempDir(), "x.zip")
	if err := os.WriteFile(path, []byte("not a zip"), 0o600); err != nil {
		t.Fatal(err)
	}

	if err := Extract(path, t.TempDir(), DefaultLimits()); !errors.Is(err, ErrUnsafeArchive) {
		t.Fatalf("err = %v, want ErrUnsafeArchive", err)
	}
}

func TestExtractCorruptData(t *testing.T) {
	t.Parallel()

	zipPath := buildZip(t, entry{name: "a.txt", body: strings.Repeat("hello ", 100)})

	data, err := os.ReadFile(zipPath) //nolint:gosec // Test temp file.
	if err != nil {
		t.Fatal(err)
	}

	// Flip a byte inside the compressed data to break the CRC.
	data[40] ^= 0xff
	if err := os.WriteFile(zipPath, data, 0o600); err != nil { //nolint:gosec // Test temp file.
		t.Fatal(err)
	}

	if err := Extract(zipPath, t.TempDir(), DefaultLimits()); err == nil {
		t.Fatal("want error for corrupt data")
	}
}
