package install

import (
	"errors"
	"path/filepath"
	"strings"
	"testing"
)

func TestReadManifest(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		files   map[string]string
		want    Manifest
		wantErr bool
	}{
		{
			name:  "valid",
			files: map[string]string{"manifest.json": `{"version":"1.2.3","key":"K","name":"x"}`},
			want:  Manifest{Version: "1.2.3", Key: "K"},
		},
		{name: "missing", files: map[string]string{}, wantErr: true},
		{name: "bad json", files: map[string]string{"manifest.json": "{"}, wantErr: true},
		{name: "no version", files: map[string]string{"manifest.json": `{"key":"K"}`}, wantErr: true},
		{
			name:    "too large",
			files:   map[string]string{"manifest.json": `{"version":"1",` + strings.Repeat(" ", maxManifestBytes) + `}`},
			wantErr: true,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			writeTree(t, dir, tc.files)

			got, err := ReadManifest(dir)
			if tc.wantErr {
				if !errors.Is(err, ErrBadManifest) {
					t.Fatalf("err = %v, want ErrBadManifest", err)
				}

				return
			}

			if err != nil || got != tc.want {
				t.Fatalf("got %+v, %v", got, err)
			}
		})
	}
}

func TestReadManifestDirMissing(t *testing.T) {
	t.Parallel()

	if _, err := ReadManifest(filepath.Join(t.TempDir(), "nope")); !errors.Is(err, ErrBadManifest) {
		t.Fatalf("err = %v", err)
	}
}

func TestCheckManifest(t *testing.T) {
	t.Parallel()

	cur := Manifest{Version: "1.0.0", Key: "KEY"}

	tests := []struct {
		name    string
		current Manifest
		next    Manifest
		wantErr error
	}{
		{name: "same key, right version", current: cur, next: Manifest{Version: "1.1.0", Key: "KEY"}},
		{name: "different key", current: cur, next: Manifest{Version: "1.1.0", Key: "OTHER"}, wantErr: ErrKeyMismatch},
		{name: "no key in new", current: cur, next: Manifest{Version: "1.1.0"}, wantErr: ErrKeyMismatch},
		{
			name:    "no key installed",
			current: Manifest{Version: "1.0.0"},
			next:    Manifest{Version: "1.1.0"},
			wantErr: ErrKeyMismatch,
		},
		{name: "wrong version", current: cur, next: Manifest{Version: "1.2.0", Key: "KEY"}, wantErr: ErrVersionMismatch},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			err := CheckManifest(tc.current, tc.next, "1.1.0")
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("err = %v, want %v", err, tc.wantErr)
			}
		})
	}
}
