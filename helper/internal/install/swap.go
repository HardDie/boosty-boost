package install

import (
	"errors"
	"fmt"
	"io"
	"os"
	"runtime"
	"time"
)

// BackupSuffix is appended to the extension folder for the one backup.
const BackupSuffix = ".bak"

// RollbackError reports a failed swap whose rollback also failed.
//
// The previous version stays in Backup.
type RollbackError struct {
	Err      error
	Rollback error
	Backup   string
}

func (e *RollbackError) Error() string {
	return fmt.Sprintf("%v; rollback failed: %v; previous version kept in %s", e.Err, e.Rollback, e.Backup)
}

func (e *RollbackError) Unwrap() error {
	return e.Err
}

// Swapper replaces a folder with a staged one and keeps one backup.
//
// File system calls are fields so tests can inject failures.
type Swapper struct {
	Rename    func(oldpath, newpath string) error
	RemoveAll func(path string) error
	CopyFile  func(src, dst string) error
	Sleep     func(d time.Duration)
	// Attempts is how many times a rename is tried.
	Attempts int
	// Backoff is the first retry delay; it doubles each retry.
	Backoff time.Duration
	// CopyFallback copies files over when renames keep failing.
	// It is on for Windows, where open files block renames.
	CopyFallback bool
}

// NewSwapper returns a Swapper backed by the os package.
func NewSwapper() *Swapper {
	return &Swapper{
		Rename:       os.Rename,
		RemoveAll:    os.RemoveAll,
		CopyFile:     copyFile,
		Sleep:        time.Sleep,
		Attempts:     5,
		Backoff:      200 * time.Millisecond,
		CopyFallback: runtime.GOOS == "windows",
	}
}

// BackupPath returns the backup folder for dir.
func BackupPath(dir string) string {
	return dir + BackupSuffix
}

// Swap puts staged in place of dir and moves the old dir to the backup.
//
// On failure dir holds the old version again, or a RollbackError
// tells where the old version is.
func (s *Swapper) Swap(dir, staged string) error {
	bak := BackupPath(dir)

	if err := s.RemoveAll(bak); err != nil {
		return fmt.Errorf("remove old backup: %w", err)
	}

	if err := s.retry(func() error { return s.Rename(dir, bak) }); err != nil {
		if !s.CopyFallback {
			return fmt.Errorf("move current version to backup: %w", err)
		}

		return s.copySwap(dir, staged, bak)
	}

	if err := s.retry(func() error { return s.Rename(staged, dir) }); err != nil {
		err = fmt.Errorf("move new version into place: %w", err)

		if rbErr := s.retry(func() error { return s.Rename(bak, dir) }); rbErr != nil {
			return &RollbackError{Err: err, Rollback: rbErr, Backup: bak}
		}

		return err
	}

	return nil
}

func (s *Swapper) retry(op func() error) error {
	delay := s.Backoff

	var err error

	for attempt := range max(s.Attempts, 1) {
		if attempt > 0 {
			s.Sleep(delay)
			delay *= 2
		}

		if err = op(); err == nil {
			return nil
		}
	}

	return err
}

func copyFile(src, dst string) error {
	in, err := os.Open(src) //nolint:gosec // src is inside the extension or staging folder.
	if err != nil {
		return fmt.Errorf("open %s: %w", src, err)
	}
	defer func() { _ = in.Close() }()

	out, err := os.OpenFile(dst, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600) //nolint:gosec // dst is inside the extension folder.
	if err != nil {
		return fmt.Errorf("create %s: %w", dst, err)
	}

	_, copyErr := io.Copy(out, in)
	closeErr := out.Close()

	if err := errors.Join(copyErr, closeErr); err != nil {
		return fmt.Errorf("copy %s: %w", src, err)
	}

	return nil
}
