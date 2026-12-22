package nativemsg

import (
	"bytes"
	"encoding/binary"
	"errors"
	"io"
	"strings"
	"testing"
)

func frame(n uint32, body string) []byte {
	b := make([]byte, 4, 4+len(body))
	binary.NativeEndian.PutUint32(b, n)

	return append(b, body...)
}

func TestRead(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		in      []byte
		want    string
		wantErr error
		anyErr  bool
	}{
		{name: "one message", in: frame(7, `{"a":1}`), want: `{"a":1}`},
		{name: "empty body", in: frame(0, ""), want: ""},
		{name: "clean eof", in: nil, wantErr: io.EOF},
		{name: "short header", in: []byte{1, 0}, anyErr: true},
		{name: "short body", in: frame(10, "abc"), anyErr: true},
		{name: "too large", in: frame(MaxIncoming+1, ""), wantErr: ErrTooLarge},
		{name: "max size header accepted then short", in: frame(MaxIncoming, "x"), anyErr: true},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			got, err := Read(bytes.NewReader(tc.in))

			switch {
			case tc.wantErr != nil:
				if !errors.Is(err, tc.wantErr) {
					t.Fatalf("err = %v, want %v", err, tc.wantErr)
				}
			case tc.anyErr:
				if err == nil || errors.Is(err, io.EOF) {
					t.Fatalf("err = %v, want a non-EOF error", err)
				}
			case err != nil:
				t.Fatalf("unexpected err: %v", err)
			case string(got) != tc.want:
				t.Fatalf("got %q, want %q", got, tc.want)
			}
		})
	}
}

func TestReadLittleEndian(t *testing.T) {
	t.Parallel()

	got, err := Read(bytes.NewReader([]byte{2, 0, 0, 0, '{', '}'}))
	if err != nil || string(got) != "{}" {
		t.Fatalf("got %q, %v", got, err)
	}
}

func TestReadSequence(t *testing.T) {
	t.Parallel()

	in := append(frame(2, "{}"), frame(4, "null")...)
	r := bytes.NewReader(in)

	for _, want := range []string{"{}", "null"} {
		got, err := Read(r)
		if err != nil || string(got) != want {
			t.Fatalf("got %q, %v; want %q", got, err, want)
		}
	}

	if _, err := Read(r); !errors.Is(err, io.EOF) {
		t.Fatalf("err = %v, want EOF", err)
	}
}

type countWriter struct {
	calls int
	buf   bytes.Buffer
}

func (c *countWriter) Write(p []byte) (int, error) {
	c.calls++
	_, _ = c.buf.Write(p)

	return len(p), nil
}

type failWriter struct{}

func (failWriter) Write([]byte) (int, error) {
	return 0, errors.New("broken pipe")
}

func TestWrite(t *testing.T) {
	t.Parallel()

	var w countWriter
	if err := Write(&w, map[string]int{"protocol": 1}); err != nil {
		t.Fatal(err)
	}

	if w.calls != 1 {
		t.Errorf("Write calls = %d, want 1", w.calls)
	}

	got, err := Read(&w.buf)
	if err != nil || string(got) != `{"protocol":1}` {
		t.Fatalf("round trip = %q, %v", got, err)
	}
}

func TestWriteErrors(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		w       io.Writer
		v       any
		wantErr error
	}{
		{name: "too large", w: io.Discard, v: strings.Repeat("x", MaxOutgoing), wantErr: ErrTooLarge},
		{name: "unencodable", w: io.Discard, v: func() {}},
		{name: "writer fails", w: failWriter{}, v: 1},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			err := Write(tc.w, tc.v)
			if err == nil {
				t.Fatal("want error")
			}

			if tc.wantErr != nil && !errors.Is(err, tc.wantErr) {
				t.Fatalf("err = %v, want %v", err, tc.wantErr)
			}
		})
	}
}
