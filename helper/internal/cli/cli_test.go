package cli

import (
	"bytes"
	"errors"
	"strings"
	"testing"
)

type failWriter struct{}

func (failWriter) Write([]byte) (int, error) {
	return 0, errors.New("write failed")
}

func TestRun(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		args       []string
		wantCode   int
		wantStdout string
		wantStderr string
	}{
		{
			name:       "version flag",
			args:       []string{"--version"},
			wantCode:   ExitOK,
			wantStdout: "boosty-boost-helper v1.2.3\n",
		},
		{
			name:       "single dash version",
			args:       []string{"-version"},
			wantCode:   ExitOK,
			wantStdout: "boosty-boost-helper v1.2.3\n",
		},
		{
			name:       "help",
			args:       []string{"--help"},
			wantCode:   ExitOK,
			wantStderr: "Usage of boosty-boost-helper",
		},
		{
			name:       "no args prints usage",
			args:       nil,
			wantCode:   ExitUsage,
			wantStderr: "Usage of boosty-boost-helper",
		},
		{
			name:       "unknown flag",
			args:       []string{"--nope"},
			wantCode:   ExitUsage,
			wantStderr: "flag provided but not defined: -nope",
		},
		{
			name:       "unexpected argument",
			args:       []string{"update"},
			wantCode:   ExitUsage,
			wantStderr: `unexpected argument "update"`,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			var stdout, stderr bytes.Buffer

			code := Run(tc.args, "v1.2.3", &stdout, &stderr)

			if code != tc.wantCode {
				t.Errorf("code = %d, want %d", code, tc.wantCode)
			}

			if got := stdout.String(); got != tc.wantStdout {
				t.Errorf("stdout = %q, want %q", got, tc.wantStdout)
			}

			if got := stderr.String(); !strings.Contains(got, tc.wantStderr) {
				t.Errorf("stderr = %q, want it to contain %q", got, tc.wantStderr)
			}
		})
	}
}

func TestRunWriteError(t *testing.T) {
	t.Parallel()

	var stderr bytes.Buffer

	if code := Run([]string{"--version"}, "dev", failWriter{}, &stderr); code != ExitError {
		t.Errorf("code = %d, want %d", code, ExitError)
	}
}
