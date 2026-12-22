package host

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/HardDie/boosty-boost/helper/internal/nativemsg"
	"github.com/HardDie/boosty-boost/helper/internal/update"
)

type fakeService struct {
	infoErr   error
	checkErr  error
	updateErr error
	gotVer    string
}

func (f *fakeService) Info() (update.Info, error) {
	return update.Info{ExtensionDir: "/ext", InstalledVersion: "1.0.0"}, f.infoErr
}

func (f *fakeService) Check(context.Context) (update.Release, error) {
	return update.Release{
		Version: "1.1.0", Tag: "v1.1.0", Name: "n", Notes: "notes", URL: "u",
		PublishedAt: time.Date(2026, 12, 20, 0, 0, 0, 0, time.UTC), InstalledVersion: "1.0.0",
	}, f.checkErr
}

func (f *fakeService) Update(_ context.Context, version string, progress func(update.Progress)) (string, error) {
	f.gotVer = version
	progress(update.Progress{Stage: update.StageDownloading, Received: 5, Total: 10})
	progress(update.Progress{Stage: update.StageVerifying})

	if f.updateErr != nil {
		return "", f.updateErr
	}

	progress(update.Progress{Stage: update.StageInstalling})

	return "1.1.0", nil
}

func encode(t *testing.T, msgs ...any) *bytes.Buffer {
	t.Helper()

	var buf bytes.Buffer

	for _, m := range msgs {
		if raw, ok := m.(string); ok {
			var hdr [4]byte
			binary.NativeEndian.PutUint32(hdr[:], uint32(len(raw))) //nolint:gosec // Small test input.
			buf.Write(hdr[:])
			buf.WriteString(raw)

			continue
		}

		if err := nativemsg.Write(&buf, m); err != nil {
			t.Fatal(err)
		}
	}

	return &buf
}

func decodeAll(t *testing.T, r io.Reader) []map[string]any {
	t.Helper()

	var out []map[string]any

	for {
		body, err := nativemsg.Read(r)
		if errors.Is(err, io.EOF) {
			return out
		}

		if err != nil {
			t.Fatal(err)
		}

		var m map[string]any
		if err := json.Unmarshal(body, &m); err != nil {
			t.Fatal(err)
		}

		out = append(out, m)
	}
}

func newHost(svc Service) *Host {
	return &Host{Service: svc, Version: "v0.1.0", Log: slog.New(slog.DiscardHandler)}
}

func serve(t *testing.T, svc Service, in *bytes.Buffer) ([]map[string]any, error) {
	t.Helper()

	var out bytes.Buffer

	err := newHost(svc).Serve(t.Context(), in, &out)

	return decodeAll(t, &out), err
}

func TestServePing(t *testing.T) {
	t.Parallel()

	out, err := serve(t, &fakeService{}, encode(t, Request{Protocol: 1, ID: "a", Type: TypePing}))
	if err != nil {
		t.Fatal(err)
	}

	want := map[string]any{
		"protocol": float64(1), "id": "a", "type": "pong",
		"version": "v0.1.0", "extensionDir": "/ext", "installedVersion": "1.0.0",
	}
	if len(out) != 1 || !mapsEqual(out[0], want) {
		t.Fatalf("out = %v", out)
	}
}

func TestServeCheck(t *testing.T) {
	t.Parallel()

	out, err := serve(t, &fakeService{}, encode(t, Request{Protocol: 1, Type: TypeCheck}))
	if err != nil {
		t.Fatal(err)
	}

	if len(out) != 1 || out[0]["type"] != "release" || out[0]["version"] != "1.1.0" ||
		out[0]["publishedAt"] != "2026-12-20T00:00:00Z" || out[0]["notes"] != "notes" {
		t.Fatalf("out = %v", out)
	}

	if _, ok := out[0]["id"]; ok {
		t.Error("empty id must be omitted")
	}
}

func TestServeUpdate(t *testing.T) {
	t.Parallel()

	svc := &fakeService{}

	out, err := serve(t, svc, encode(t, Request{Protocol: 1, ID: "u1", Type: TypeUpdate, Version: "v1.1.0"}))
	if err != nil {
		t.Fatal(err)
	}

	if svc.gotVer != "v1.1.0" {
		t.Errorf("version passed = %q", svc.gotVer)
	}

	got := make([]string, 0, len(out))
	for _, m := range out {
		got = append(got, str(m["type"])+":"+str(m["stage"])+str(m["version"]))

		if m["id"] != "u1" {
			t.Errorf("id missing in %v", m)
		}
	}

	want := "progress:downloading,progress:verifying,progress:installing,done:1.1.0"
	if strings.Join(got, ",") != want {
		t.Errorf("messages = %v, want %s", got, want)
	}

	if out[0]["received"] != float64(5) || out[0]["total"] != float64(10) {
		t.Errorf("progress = %v", out[0])
	}
}

func str(v any) string {
	s, _ := v.(string)

	return s
}

func mapsEqual(a, b map[string]any) bool {
	return reflect.DeepEqual(a, b)
}

func TestServeErrors(t *testing.T) {
	t.Parallel()

	codeErr := &update.Error{Code: update.CodeChecksum, Err: errors.New("checksum mismatch")}

	tests := []struct {
		name     string
		svc      *fakeService
		in       any
		wantCode string
		wantMsg  string
		wantLen  int
	}{
		{name: "bad json", in: "{", wantCode: "bad_request", wantLen: 1},
		{name: "old protocol", in: Request{Protocol: 0, Type: TypePing}, wantCode: "unsupported_protocol", wantLen: 1},
		{name: "future protocol", in: Request{Protocol: 2, Type: TypePing}, wantCode: "unsupported_protocol", wantLen: 1},
		{name: "unknown type", in: Request{Protocol: 1, Type: "reboot"}, wantCode: "unknown_type", wantLen: 1},
		{
			name:     "ping with config error",
			svc:      &fakeService{infoErr: &update.Error{Code: update.CodeConfig, Err: errors.New("no config")}},
			in:       Request{Protocol: 1, Type: TypePing},
			wantCode: "config",
			wantMsg:  "no config",
			wantLen:  1,
		},
		{
			name:     "check fails",
			svc:      &fakeService{checkErr: errors.New("boom")},
			in:       Request{Protocol: 1, Type: TypeCheck},
			wantCode: "internal",
			wantLen:  1,
		},
		{
			name:     "update fails after progress",
			svc:      &fakeService{updateErr: codeErr},
			in:       Request{Protocol: 1, Type: TypeUpdate, Version: "1.1.0"},
			wantCode: "checksum",
			wantMsg:  "checksum mismatch",
			wantLen:  3,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			svc := tc.svc
			if svc == nil {
				svc = &fakeService{}
			}

			out, err := serve(t, svc, encode(t, tc.in))
			if err != nil {
				t.Fatal(err)
			}

			assertLastError(t, out, tc.wantLen, tc.wantCode, tc.wantMsg)
		})
	}
}

func assertLastError(t *testing.T, out []map[string]any, wantLen int, wantCode, wantMsg string) {
	t.Helper()

	if len(out) != wantLen {
		t.Fatalf("got %d messages: %v", len(out), out)
	}

	last := out[len(out)-1]
	if last["type"] != "error" || last["code"] != wantCode || last["protocol"] != float64(1) {
		t.Fatalf("last = %v, want code %s", last, wantCode)
	}

	if !strings.Contains(str(last["message"]), wantMsg) {
		t.Errorf("message = %q, want %q", last["message"], wantMsg)
	}
}

func TestServeKeepsGoingAfterErrors(t *testing.T) {
	t.Parallel()

	in := encode(t, "not json", Request{Protocol: 1, Type: TypePing}, Request{Protocol: 1, Type: TypeCheck})

	out, err := serve(t, &fakeService{}, in)
	if err != nil {
		t.Fatal(err)
	}

	if len(out) != 3 || out[0]["type"] != "error" || out[1]["type"] != "pong" || out[2]["type"] != "release" {
		t.Fatalf("out = %v", out)
	}
}

func TestServeOversizedStops(t *testing.T) {
	t.Parallel()

	var in bytes.Buffer

	var hdr [4]byte
	binary.NativeEndian.PutUint32(hdr[:], nativemsg.MaxIncoming+1)
	in.Write(hdr[:])

	out, err := serve(t, &fakeService{}, &in)
	if !errors.Is(err, nativemsg.ErrTooLarge) {
		t.Fatalf("err = %v, want ErrTooLarge", err)
	}

	if len(out) != 1 || out[0]["code"] != "bad_request" {
		t.Fatalf("out = %v", out)
	}
}

type failWriter struct{}

func (failWriter) Write([]byte) (int, error) {
	return 0, errors.New("pipe closed")
}

func TestServeWriteFails(t *testing.T) {
	t.Parallel()

	for _, typ := range []string{TypePing, TypeUpdate} {
		in := encode(t, Request{Protocol: 1, Type: typ, Version: "1.1.0"})

		err := newHost(&fakeService{}).Serve(t.Context(), in, failWriter{})
		if err == nil || !strings.Contains(err.Error(), "pipe closed") {
			t.Errorf("%s: err = %v", typ, err)
		}
	}
}

func TestUnavailable(t *testing.T) {
	t.Parallel()

	cause := &update.Error{Code: update.CodeConfig, Err: errors.New("missing")}
	svc := Unavailable(cause)

	in := encode(t,
		Request{Protocol: 1, Type: TypePing},
		Request{Protocol: 1, Type: TypeCheck},
		Request{Protocol: 1, Type: TypeUpdate, Version: "1.0.0"},
	)

	out, err := serve(t, svc, in)
	if err != nil {
		t.Fatal(err)
	}

	if len(out) != 3 {
		t.Fatalf("out = %v", out)
	}

	for _, m := range out {
		if m["code"] != "config" {
			t.Errorf("message = %v", m)
		}
	}
}

func TestTruncate(t *testing.T) {
	t.Parallel()

	if got := truncate("short"); got != "short" {
		t.Errorf("truncate short = %q", got)
	}

	long := strings.Repeat("x", maxMessageLen+10)
	if got := truncate(long); len(got) != maxMessageLen+len("…") {
		t.Errorf("truncate long len = %d", len(got))
	}
}
