package install

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
)

// ErrSpecialFile reports a file that is neither regular nor a folder.
var ErrSpecialFile = errors.New("special file")

// copySwap is the fallback when the folder cannot be renamed.
//
// It copies dir to bak, then copies staged over dir and removes stale
// entries. Every change is journaled, so a failure restores exactly
// the touched entries from bak.
func (s *Swapper) copySwap(dir, staged, bak string) error {
	if err := s.copyTree(dir, bak); err != nil {
		_ = s.RemoveAll(bak)

		return fmt.Errorf("back up current version: %w", err)
	}

	var journal []string

	err := s.overlay(staged, dir, &journal)
	if err == nil {
		err = s.removeStale(staged, dir, &journal)
	}

	if err == nil {
		return nil
	}

	err = fmt.Errorf("copy new version into place: %w", err)

	if rbErr := s.restore(dir, bak, journal); rbErr != nil {
		return &RollbackError{Err: err, Rollback: rbErr, Backup: bak}
	}

	return err
}

// copyTree copies the folder src to the new folder dst.
func (s *Swapper) copyTree(src, dst string) error {
	return walk(src, func(rel string, d fs.DirEntry) error {
		target := filepath.Join(dst, rel)
		if d.IsDir() {
			return mkdir(target)
		}

		return s.CopyFile(filepath.Join(src, rel), target)
	})
}

// overlay copies src over dst, journaling every entry it creates or changes.
func (s *Swapper) overlay(src, dst string, journal *[]string) error {
	return walk(src, func(rel string, d fs.DirEntry) error {
		if rel == "." {
			return nil
		}

		target := filepath.Join(dst, rel)

		if d.IsDir() {
			if info, err := os.Lstat(target); err == nil && info.IsDir() {
				return nil
			}

			*journal = append(*journal, rel)

			return mkdir(target)
		}

		*journal = append(*journal, rel)

		return s.CopyFile(filepath.Join(src, rel), target)
	})
}

// removeStale removes entries of dst that src does not have.
func (s *Swapper) removeStale(src, dst string, journal *[]string) error {
	var stale []string

	err := walk(dst, func(rel string, d fs.DirEntry) error {
		if rel == "." {
			return nil
		}

		if _, err := os.Lstat(filepath.Join(src, rel)); errors.Is(err, fs.ErrNotExist) {
			stale = append(stale, rel)
			if d.IsDir() {
				return fs.SkipDir
			}
		}

		return nil
	})
	if err != nil {
		return err
	}

	for _, rel := range stale {
		*journal = append(*journal, rel)

		if err := s.RemoveAll(filepath.Join(dst, rel)); err != nil {
			return fmt.Errorf("remove stale %s: %w", rel, err)
		}
	}

	return nil
}

// restore undoes journaled changes in reverse order using bak.
func (s *Swapper) restore(dir, bak string, journal []string) error {
	var errs []error

	for _, rel := range slices.Backward(journal) {
		errs = append(errs, s.restoreEntry(filepath.Join(dir, rel), filepath.Join(bak, rel)))
	}

	return errors.Join(errs...)
}

func (s *Swapper) restoreEntry(target, saved string) error {
	info, err := os.Lstat(saved)

	switch {
	case errors.Is(err, fs.ErrNotExist):
		if rmErr := s.RemoveAll(target); rmErr != nil {
			return fmt.Errorf("remove %s: %w", target, rmErr)
		}

		return nil
	case err != nil:
		return fmt.Errorf("stat backup: %w", err)
	}

	if cur, err := os.Lstat(target); err == nil && cur.IsDir() != info.IsDir() {
		if err := s.RemoveAll(target); err != nil {
			return fmt.Errorf("remove %s: %w", target, err)
		}
	}

	switch {
	case info.IsDir():
		return s.copyTree(saved, target)
	default:
		return s.CopyFile(saved, target)
	}
}

// walk calls fn for every entry under root with its path relative to root.
func walk(root string, fn func(rel string, d fs.DirEntry) error) error {
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}

		if !d.IsDir() && !d.Type().IsRegular() {
			return fmt.Errorf("%w: %s", ErrSpecialFile, p)
		}

		rel, err := filepath.Rel(root, p)
		if err != nil {
			return fmt.Errorf("relative path: %w", err)
		}

		return fn(rel, d)
	})
	if err != nil {
		return fmt.Errorf("walk %s: %w", root, err)
	}

	return nil
}

func mkdir(dir string) error {
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return fmt.Errorf("create dir: %w", err)
	}

	return nil
}
