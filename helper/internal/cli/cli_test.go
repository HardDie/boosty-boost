package cli

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/HardDie/boosty-boost/helper/internal/config"
	"github.com/HardDie/boosty-boost/helper/internal/github"
	"github.com/HardDie/boosty-boost/helper/internal/host"
	"github.com/HardDie/boosty-boost/helper/internal/install"
	"github.com/HardDie/boosty-boost/helper/internal/nativemsg"
)

type failWriter struct{}

func (failWriter) Write([]byte) (int, error) {
	return 0, errors.New("write failed")
}

type result struct {
	code   int
	stdout string
	stderr string
}

func run(args []string, stdin []byte, configPath string, gh *github.Client) result {
	var stdout, stderr bytes.Buffer

	code := Run(&Options{
		Args:       args,
		Version:    "v1.2.3",
		Stdin:      bytes.NewReader(stdin),
		Stdout:     &stdout,
		Stderr:     &stderr,
		ConfigPath: configPath,
		GitHub:     gh,
		Swapper:    install.NewSwapper(),
	})

	return result{code: code, stdout: stdout.String(), stderr: stderr.String()}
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
		{
			name:       "foreign extension origin",
			args:       []string{"chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/"},
			wantCode:   ExitUsage,
			wantStderr: "caller not allowed",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			res := run(tc.args, nil, "", nil)

			if res.code != tc.wantCode {
				t.Errorf("code = %d, want %d", res.code, tc.wantCode)
			}

			if res.stdout != tc.wantStdout {
				t.Errorf("stdout = %q, want %q", res.stdout, tc.wantStdout)
			}

			if !strings.Contains(res.stderr, tc.wantStderr) {
				t.Errorf("stderr = %q, want it to contain %q", res.stderr, tc.wantStderr)
			}
		})
	}
}

func TestRunWriteError(t *testing.T) {
	t.Parallel()

	var stderr bytes.Buffer

	code := Run(&Options{Args: []string{"--version"}, Version: "dev", Stdout: failWriter{}, Stderr: &stderr})
	if code != ExitError {
		t.Errorf("code = %d, want %d", code, ExitError)
	}
}

// fixture writes an extension folder and a config pointing at it.
func fixture(t *testing.T) string {
	t.Helper()

	dir := filepath.Join(t.TempDir(), "ext")
	if err := os.Mkdir(dir, 0o750); err != nil {
		t.Fatal(err)
	}

	manifest := `{"version":"1.0.0","key":"K"}`
	if err := os.WriteFile(filepath.Join(dir, "manifest.json"), []byte(manifest), 0o600); err != nil {
		t.Fatal(err)
	}

	cfg, err := json.Marshal(config.Config{ExtensionDir: dir, Repo: github.Repo})
	if err != nil {
		t.Fatal(err)
	}

	path := filepath.Join(t.TempDir(), config.FileName)
	if err := os.WriteFile(path, cfg, 0o600); err != nil {
		t.Fatal(err)
	}

	return path
}

func frames(t *testing.T, reqs ...host.Request) []byte {
	t.Helper()

	var buf bytes.Buffer

	for _, r := range reqs {
		if err := nativemsg.Write(&buf, r); err != nil {
			t.Fatal(err)
		}
	}

	return buf.Bytes()
}

func readFrames(t *testing.T, out string) []map[string]any {
	t.Helper()

	r := strings.NewReader(out)

	var msgs []map[string]any

	for r.Len() > 0 {
		body, err := nativemsg.Read(r)
		if err != nil {
			t.Fatalf("stdout is not clean native messaging: %v", err)
		}

		var m map[string]any
		if err := json.Unmarshal(body, &m); err != nil {
			t.Fatal(err)
		}

		msgs = append(msgs, m)
	}

	return msgs
}

func TestRunNative(t *testing.T) {
	t.Parallel()

	good := fixture(t)
	missing := filepath.Join(t.TempDir(), "none.json")

	tests := []struct {
		name     string
		args     []string
		config   string
		wantType string
		wantCode string
	}{
		{name: "posix launch", args: []string{ExtensionOrigin}, config: good, wantType: "pong"},
		{
			name:     "windows launch",
			args:     []string{ExtensionOrigin, "--parent-window=0"},
			config:   good,
			wantType: "pong",
		},
		{name: "missing config", args: []string{ExtensionOrigin}, config: missing, wantType: "error", wantCode: "config"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			in := frames(t, host.Request{Protocol: host.ProtocolVersion, Type: host.TypePing})

			res := run(tc.args, in, tc.config, nil)
			if res.code != ExitOK {
				t.Fatalf("code = %d", res.code)
			}

			msgs := readFrames(t, res.stdout)
			if len(msgs) != 1 || msgs[0]["type"] != tc.wantType {
				t.Fatalf("msgs = %v", msgs)
			}

			if tc.wantCode != "" && msgs[0]["code"] != tc.wantCode {
				t.Errorf("code = %v, want %s", msgs[0]["code"], tc.wantCode)
			}
		})
	}
}

func TestRunNativeBrokenStream(t *testing.T) {
	t.Parallel()

	res := run([]string{ExtensionOrigin}, []byte{1, 2}, fixture(t), nil)
	if res.code != ExitError || !strings.Contains(res.stderr, "native messaging stopped") {
		t.Fatalf("code = %d, stderr = %q", res.code, res.stderr)
	}
}

func releaseServer(t *testing.T) *github.Client {
	t.Helper()

	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"tag_name":"v1.1.0","html_url":"https://github.com/x","published_at":"2026-12-20T00:00:00Z"}`))
	}))
	t.Cleanup(srv.Close)

	u, err := url.Parse(srv.URL)
	if err != nil {
		t.Fatal(err)
	}

	gh := github.New("test")
	gh.BaseURL = srv.URL
	gh.HTTP = srv.Client()
	gh.AllowHost = func(h string) bool { return h == u.Host }

	return gh
}

func TestRunCheck(t *testing.T) {
	t.Parallel()

	res := run([]string{"--check", "--config", fixture(t)}, nil, "", releaseServer(t))
	if res.code != ExitOK {
		t.Fatalf("code = %d, stderr = %q", res.code, res.stderr)
	}

	for _, want := range []string{"installed: 1.0.0", "latest: 1.1.0 (v1.1.0)", "published: 2026-12-20"} {
		if !strings.Contains(res.stdout, want) {
			t.Errorf("stdout = %q, want %q", res.stdout, want)
		}
	}
}

func TestRunCheckErrors(t *testing.T) {
	t.Parallel()

	missing := filepath.Join(t.TempDir(), "none.json")

	res := run([]string{"--check", "--config", missing}, nil, "", nil)
	if res.code != ExitError || !strings.Contains(res.stderr, "config:") {
		t.Errorf("missing config: code = %d, stderr = %q", res.code, res.stderr)
	}

	gh := releaseServer(t)
	gh.AllowHost = func(string) bool { return false }

	res = run([]string{"--check", "--config", fixture(t)}, nil, "", gh)
	if res.code != ExitError || !strings.Contains(res.stderr, "network:") {
		t.Errorf("network: code = %d, stderr = %q", res.code, res.stderr)
	}
}

func TestNewUpdaterDefaults(t *testing.T) {
	t.Parallel()

	u, err := newUpdater(&Options{ConfigPath: fixture(t), Version: "v1"})
	if err != nil {
		t.Fatal(err)
	}

	if u.GitHub == nil || u.Swapper == nil || u.GitHub.BaseURL != github.DefaultBaseURL {
		t.Errorf("defaults not set: %+v", u)
	}

	// The default path sits next to the test binary, where no config exists.
	if _, err := newUpdater(&Options{}); err == nil {
		t.Error("want config error for the default path")
	}
}
