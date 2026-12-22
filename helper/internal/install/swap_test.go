package install

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

var errLocked = errors.New("file is locked")

func oldTree() map[string]string {
	return map[string]string{
		"manifest.json":  "old-manifest",
		"stale.js":       "stale",
		"assets/":        "",
		"assets/app.js":  "old-app",
		"olddir/":        "",
		"olddir/x.txt":   "x",
		"shared/":        "",
		"shared/keep.js": "old-keep",
	}
}

func newTree() map[string]string {
	return map[string]string{
		"manifest.json":  "new-manifest",
		"assets/":        "",
		"assets/app.js":  "new-app",
		"assets/new.js":  "new",
		"newdir/":        "",
		"newdir/y.txt":   "y",
		"shared/":        "",
		"shared/keep.js": "new-keep",
	}
}

type fixture struct {
	dir, staged, bak string
}

func newFixture(t *testing.T) fixture {
	t.Helper()

	root := t.TempDir()
	f := fixture{
		dir:    filepath.Join(root, "ext"),
		staged: filepath.Join(root, ".ext.new-1"),
		bak:    filepath.Join(root, "ext"+BackupSuffix),
	}

	writeTree(t, f.dir, oldTree())
	writeTree(t, f.staged, newTree())

	return f
}

// testSwapper is a real-fs Swapper that records sleeps instead of sleeping.
func testSwapper(sleeps *[]time.Duration) *Swapper {
	s := NewSwapper()
	s.Backoff = time.Millisecond
	s.Sleep = func(d time.Duration) { *sleeps = append(*sleeps, d) }
	s.CopyFallback = false

	return s
}

// failRename fails renames whose source ends with suffix, times times (-1: always).
func failRename(suffix string, times int) func(string, string) error {
	n := 0

	return func(oldpath, newpath string) error {
		if strings.HasSuffix(oldpath, suffix) && (times < 0 || n < times) {
			n++

			return &os.LinkError{Op: "rename", Old: oldpath, New: newpath, Err: errLocked}
		}

		return os.Rename(oldpath, newpath)
	}
}

func assertSwapped(t *testing.T, f fixture) {
	t.Helper()

	assertTree(t, f.dir, newTree())
	assertTree(t, f.bak, oldTree())

	if _, err := os.Lstat(f.staged); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("staged folder still exists: %v", err)
	}
}

func assertBackoff(t *testing.T, sleeps []time.Duration, want int) {
	t.Helper()

	if len(sleeps) != want {
		t.Errorf("sleeps = %v, want %d", sleeps, want)
	}

	for i := 1; i < len(sleeps); i++ {
		if sleeps[i] != 2*sleeps[i-1] {
			t.Errorf("backoff not doubling: %v", sleeps)
		}
	}
}

func TestSwapRename(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		oldBackup  bool
		failSuffix string
		failTimes  int
		wantSleeps int
	}{
		{name: "clean swap"},
		{name: "replaces the old backup", oldBackup: true},
		{name: "retries a locked folder", failSuffix: "ext", failTimes: 2, wantSleeps: 2},
		{name: "retries a locked staged folder", failSuffix: ".new-1", failTimes: 4, wantSleeps: 4},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			f := newFixture(t)
			if tc.oldBackup {
				writeTree(t, f.bak, map[string]string{"ancient.txt": "a"})
			}

			var sleeps []time.Duration

			s := testSwapper(&sleeps)
			if tc.failSuffix != "" {
				s.Rename = failRename(tc.failSuffix, tc.failTimes)
			}

			if err := s.Swap(f.dir, f.staged); err != nil {
				t.Fatal(err)
			}

			assertSwapped(t, f)
			assertBackoff(t, sleeps, tc.wantSleeps)
		})
	}
}

func TestSwapCurrentStaysLocked(t *testing.T) {
	t.Parallel()

	f := newFixture(t)

	var sleeps []time.Duration

	s := testSwapper(&sleeps)
	s.Rename = failRename("ext", -1)

	if err := s.Swap(f.dir, f.staged); !errors.Is(err, errLocked) {
		t.Fatalf("err = %v, want locked", err)
	}

	assertTree(t, f.dir, oldTree())
	assertBackoff(t, sleeps, s.Attempts-1)
}

func TestSwapNewFailsRollbackWorks(t *testing.T) {
	t.Parallel()

	f := newFixture(t)

	var sleeps []time.Duration

	s := testSwapper(&sleeps)
	s.Rename = failRename(".new-1", -1)

	err := s.Swap(f.dir, f.staged)
	if !errors.Is(err, errLocked) {
		t.Fatalf("err = %v, want locked", err)
	}

	if _, ok := errors.AsType[*RollbackError](err); ok {
		t.Fatalf("rollback reported as failed: %v", err)
	}

	assertTree(t, f.dir, oldTree())
}

func TestSwapNewFailsRollbackFails(t *testing.T) {
	t.Parallel()

	f := newFixture(t)

	var sleeps []time.Duration

	s := testSwapper(&sleeps)
	failNew := failRename(".new-1", -1)
	s.Rename = func(oldpath, newpath string) error {
		if strings.HasSuffix(oldpath, BackupSuffix) {
			return errLocked
		}

		return failNew(oldpath, newpath)
	}

	err := s.Swap(f.dir, f.staged)

	rbErr, ok := errors.AsType[*RollbackError](err)
	if !ok {
		t.Fatalf("err = %v, want RollbackError", err)
	}

	if rbErr.Backup != f.bak || !strings.Contains(err.Error(), f.bak) {
		t.Errorf("backup = %q, message %q", rbErr.Backup, err.Error())
	}

	assertTree(t, f.bak, oldTree())
}

func TestSwapOldBackupLocked(t *testing.T) {
	t.Parallel()

	f := newFixture(t)

	var sleeps []time.Duration

	s := testSwapper(&sleeps)
	s.RemoveAll = func(string) error { return errLocked }

	if err := s.Swap(f.dir, f.staged); !errors.Is(err, errLocked) {
		t.Fatalf("err = %v", err)
	}

	assertTree(t, f.dir, oldTree())
}

// faultySwapper always fails renames, so Swap takes the copy fallback.
// failCopy and failRemove pick extra faults; nil means none.
func faultySwapper(failCopy func(src, dst string) bool, failRemove func(path string) bool) *Swapper {
	var sleeps []time.Duration

	s := testSwapper(&sleeps)
	s.CopyFallback = true
	s.Rename = func(oldpath, newpath string) error {
		return &os.LinkError{Op: "rename", Old: oldpath, New: newpath, Err: errLocked}
	}

	s.CopyFile = func(src, dst string) error {
		if failCopy != nil && failCopy(src, dst) {
			return errLocked
		}

		return copyFile(src, dst)
	}

	s.RemoveAll = func(p string) error {
		if failRemove != nil && failRemove(p) {
			return errLocked
		}

		return os.RemoveAll(p)
	}

	return s
}

func TestSwapCopyFallback(t *testing.T) {
	t.Parallel()

	f := newFixture(t)

	if err := faultySwapper(nil, nil).Swap(f.dir, f.staged); err != nil {
		t.Fatal(err)
	}

	assertTree(t, f.dir, newTree())
	assertTree(t, f.bak, oldTree())
}

func lockedNewFile(src, dst string) bool {
	return strings.Contains(src, ".new-1") && strings.HasSuffix(dst, "keep.js")
}

func TestSwapCopyFallbackRollback(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name            string
		failCopy        func(src, dst string) bool
		failRemove      func(path string) bool
		wantRollbackErr bool
		wantNoBackup    bool
		wantErrSubstr   string
	}{
		{
			name:          "backup copy fails",
			failCopy:      func(_, dst string) bool { return strings.Contains(dst, BackupSuffix) },
			wantNoBackup:  true,
			wantErrSubstr: "back up current version",
		},
		{
			name:          "locked file during overlay",
			failCopy:      lockedNewFile,
			wantErrSubstr: "copy new version into place",
		},
		{
			name:          "stale file cannot be removed",
			failRemove:    func(p string) bool { return strings.HasSuffix(p, "stale.js") },
			wantErrSubstr: "remove stale",
		},
		{
			name: "rollback cannot restore",
			failCopy: func(src, dst string) bool {
				fromBak := strings.Contains(src, BackupSuffix) && strings.HasSuffix(dst, "manifest.json")

				return lockedNewFile(src, dst) || fromBak
			},
			wantRollbackErr: true,
			wantErrSubstr:   "rollback failed",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			f := newFixture(t)

			err := faultySwapper(tc.failCopy, tc.failRemove).Swap(f.dir, f.staged)
			if err == nil || !strings.Contains(err.Error(), tc.wantErrSubstr) {
				t.Fatalf("err = %v, want %q", err, tc.wantErrSubstr)
			}

			if _, isRollback := errors.AsType[*RollbackError](err); isRollback != tc.wantRollbackErr {
				t.Errorf("RollbackError = %v for %v", isRollback, err)
			}

			assertAfterRollback(t, f, tc.wantRollbackErr, tc.wantNoBackup)
		})
	}
}

func assertAfterRollback(t *testing.T, f fixture, rollbackFailed, noBackup bool) {
	t.Helper()

	if !rollbackFailed {
		assertTree(t, f.dir, oldTree())
	}

	if !noBackup {
		assertTree(t, f.bak, oldTree())

		return
	}

	if _, err := os.Lstat(f.bak); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("partial backup left behind: %v", err)
	}
}

func TestWalkRejectsSymlink(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	if err := os.Symlink(os.TempDir(), filepath.Join(dir, "link")); err != nil {
		t.Skipf("symlinks unavailable: %v", err)
	}

	err := walk(dir, func(string, fs.DirEntry) error { return nil })
	if !errors.Is(err, ErrSpecialFile) {
		t.Fatalf("err = %v, want ErrSpecialFile", err)
	}
}

func TestRestoreTypeChange(t *testing.T) {
	t.Parallel()

	root := t.TempDir()
	dir, bak := filepath.Join(root, "ext"), filepath.Join(root, "bak")

	writeTree(t, dir, map[string]string{"a/": "", "a/x": "new", "b": "file-now"})
	writeTree(t, bak, map[string]string{"a": "file-before", "b/": "", "b/y": "dir-before"})

	if err := NewSwapper().restore(dir, bak, []string{"a", "b"}); err != nil {
		t.Fatal(err)
	}

	assertTree(t, dir, map[string]string{"a": "file-before", "b/": "", "b/y": "dir-before"})
}

func TestCopyFileErrors(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()

	if err := copyFile(filepath.Join(dir, "missing"), filepath.Join(dir, "out")); err == nil {
		t.Error("missing source: want error")
	}

	src := filepath.Join(dir, "src")
	if err := os.WriteFile(src, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}

	if err := copyFile(src, filepath.Join(dir, "no", "such", "dir")); err == nil {
		t.Error("missing target dir: want error")
	}
}

func TestRollbackErrorUnwrap(t *testing.T) {
	t.Parallel()

	e := &RollbackError{Err: errLocked, Rollback: errors.New("x"), Backup: "/b"}
	if !errors.Is(e, errLocked) {
		t.Error("Unwrap does not expose Err")
	}
}
