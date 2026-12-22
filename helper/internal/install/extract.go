package install

import (
	"archive/zip"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// ErrUnsafeArchive reports a zip that breaks the extraction rules.
var ErrUnsafeArchive = errors.New("unsafe archive")

// Limits caps what Extract writes.
type Limits struct {
	MaxFiles     int
	MaxFileSize  int64
	MaxTotalSize int64
}

// DefaultLimits fits the extension with a wide margin.
func DefaultLimits() Limits {
	return Limits{
		MaxFiles:     5000,
		MaxFileSize:  64 << 20,
		MaxTotalSize: 256 << 20,
	}
}

// Extract unpacks the zip at zipPath into the existing empty dir dest.
//
// It rejects path traversal, absolute paths, symlinks and special
// files, and enforces lim on the bytes actually written.
func Extract(zipPath, dest string, lim Limits) error {
	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		if zr != nil {
			_ = zr.Close()
		}

		return fmt.Errorf("%w: open zip: %w", ErrUnsafeArchive, err)
	}
	defer func() { _ = zr.Close() }()

	if len(zr.File) > lim.MaxFiles {
		return fmt.Errorf("%w: %d entries, limit %d", ErrUnsafeArchive, len(zr.File), lim.MaxFiles)
	}

	var total int64

	for _, f := range zr.File {
		n, err := extractEntry(f, dest, min(lim.MaxFileSize, lim.MaxTotalSize-total))
		if err != nil {
			return err
		}

		total += n
	}

	return nil
}

func entryPath(dest, name string) (string, error) {
	clean := strings.TrimSuffix(name, "/")
	if clean == "" || strings.ContainsAny(clean, `\:`) || path.Clean(clean) != clean {
		return "", fmt.Errorf("%w: bad entry name %q", ErrUnsafeArchive, name)
	}

	local := filepath.FromSlash(clean)
	if !filepath.IsLocal(local) {
		return "", fmt.Errorf("%w: entry %q escapes the folder", ErrUnsafeArchive, name)
	}

	return filepath.Join(dest, local), nil
}

func extractEntry(f *zip.File, dest string, limit int64) (int64, error) {
	target, err := entryPath(dest, f.Name)
	if err != nil {
		return 0, err
	}

	mode := f.Mode()

	switch {
	case mode&fs.ModeSymlink != 0:
		return 0, fmt.Errorf("%w: symlink %q", ErrUnsafeArchive, f.Name)
	case mode.IsDir():
		if err := os.MkdirAll(target, 0o750); err != nil {
			return 0, fmt.Errorf("%w: create dir for %q: %w", ErrUnsafeArchive, f.Name, err)
		}

		return 0, nil
	case !mode.IsRegular():
		return 0, fmt.Errorf("%w: special file %q", ErrUnsafeArchive, f.Name)
	default:
		return writeEntry(f, target, limit)
	}
}

func writeEntry(f *zip.File, target string, limit int64) (int64, error) {
	if err := os.MkdirAll(filepath.Dir(target), 0o750); err != nil {
		return 0, fmt.Errorf("%w: create dir for %q: %w", ErrUnsafeArchive, f.Name, err)
	}

	rc, err := f.Open()
	if err != nil {
		return 0, fmt.Errorf("%w: open %q: %w", ErrUnsafeArchive, f.Name, err)
	}
	defer func() { _ = rc.Close() }()

	out, err := os.OpenFile(target, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600) //nolint:gosec // target is checked by entryPath.
	if err != nil {
		return 0, fmt.Errorf("%w: create %q: %w", ErrUnsafeArchive, f.Name, err)
	}

	n, copyErr := io.CopyN(out, rc, limit+1)
	closeErr := out.Close()

	if copyErr != nil && !errors.Is(copyErr, io.EOF) {
		return n, fmt.Errorf("%w: read %q: %w", ErrUnsafeArchive, f.Name, copyErr)
	}

	if n > limit {
		return n, fmt.Errorf("%w: %q exceeds the size limit", ErrUnsafeArchive, f.Name)
	}

	if closeErr != nil {
		return n, fmt.Errorf("write %q: %w", f.Name, closeErr)
	}

	return n, nil
}
