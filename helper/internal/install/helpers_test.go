package install

import (
	"archive/zip"
	"bytes"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

type entry struct {
	name string
	body string
	mode fs.FileMode
}

func buildZip(t *testing.T, entries ...entry) string {
	t.Helper()

	var buf bytes.Buffer

	zw := zip.NewWriter(&buf)

	for _, e := range entries {
		h := &zip.FileHeader{Name: e.name, Method: zip.Deflate}
		if e.mode != 0 {
			h.SetMode(e.mode)
		}

		w, err := zw.CreateHeader(h)
		if err != nil {
			t.Fatal(err)
		}

		if _, err := w.Write([]byte(e.body)); err != nil {
			t.Fatal(err)
		}
	}

	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}

	path := filepath.Join(t.TempDir(), "pkg.zip")
	if err := os.WriteFile(path, buf.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}

	return path
}

// writeTree creates files (path -> body) under dir; a "/" suffix makes a dir.
func writeTree(t *testing.T, dir string, files map[string]string) {
	t.Helper()

	for _, name := range slices.Sorted(maps.Keys(files)) {
		p := filepath.Join(dir, filepath.FromSlash(name))

		if name[len(name)-1] == '/' {
			if err := os.MkdirAll(p, 0o750); err != nil {
				t.Fatal(err)
			}

			continue
		}

		if err := os.MkdirAll(filepath.Dir(p), 0o750); err != nil {
			t.Fatal(err)
		}

		if err := os.WriteFile(p, []byte(files[name]), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

// readTree returns every regular file under dir as slash path -> body.
func readTree(t *testing.T, dir string) map[string]string {
	t.Helper()

	got := map[string]string{}

	err := filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}

		rel, err := filepath.Rel(dir, p)
		if err != nil {
			return fmt.Errorf("rel: %w", err)
		}

		if d.IsDir() {
			if rel != "." {
				got[filepath.ToSlash(rel)+"/"] = ""
			}

			return nil
		}

		b, err := os.ReadFile(p) //nolint:gosec // Test helper reading its own temp dir.
		if err != nil {
			return fmt.Errorf("read: %w", err)
		}

		got[filepath.ToSlash(rel)] = string(b)

		return nil
	})
	if err != nil {
		t.Fatal(err)
	}

	return got
}

func assertTree(t *testing.T, dir string, want map[string]string) {
	t.Helper()

	got := readTree(t, dir)
	if !maps.Equal(got, want) {
		t.Fatalf("tree %s:\n got  %v\n want %v", dir, got, want)
	}
}
