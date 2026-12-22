package update

import (
	"errors"
	"testing"
)

func TestNormalizeVersion(t *testing.T) {
	t.Parallel()

	tests := []struct {
		in   string
		want string
		ok   bool
	}{
		{in: "1.2.3", want: "1.2.3", ok: true},
		{in: "v1.2.3", want: "1.2.3", ok: true},
		{in: "0.1", want: "0.1", ok: true},
		{in: "1", want: "1", ok: true},
		{in: "1.2.3.4", want: "1.2.3.4", ok: true},
		{in: "65535.0", want: "65535.0", ok: true},
		{in: "1.2.3.4.5"},
		{in: "65536"},
		{in: "01.2"},
		{in: "1..2"},
		{in: ""},
		{in: "v"},
		{in: "1.2.3-beta"},
		{in: "vv1.2"},
		{in: "1.2/../x"},
		{in: " 1.2"},
	}

	for _, tc := range tests {
		got, ok := NormalizeVersion(tc.in)
		if ok != tc.ok || got != tc.want {
			t.Errorf("NormalizeVersion(%q) = %q, %v; want %q, %v", tc.in, got, ok, tc.want, tc.ok)
		}
	}
}

func TestCodeOf(t *testing.T) {
	t.Parallel()

	if got := CodeOf(Errorf(CodeChecksum, "x %d", 1)); got != CodeChecksum {
		t.Errorf("CodeOf = %s", got)
	}

	if got := CodeOf(errors.New("plain")); got != CodeInternal {
		t.Errorf("CodeOf plain = %s", got)
	}

	if got := CodeOf(nil); got != CodeInternal {
		t.Errorf("CodeOf nil = %s", got)
	}

	e := Errorf(CodeNetwork, "wrapped: %w", errors.ErrUnsupported)
	if !errors.Is(e, errors.ErrUnsupported) || e.Error() != "wrapped: unsupported operation" {
		t.Errorf("Error = %v", e)
	}
}
