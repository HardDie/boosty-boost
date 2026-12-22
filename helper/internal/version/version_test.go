package version

import "testing"

func TestOrDefault(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		in   string
		want string
	}{
		{name: "empty falls back", in: "", want: Default},
		{name: "dev stays", in: "dev", want: "dev"},
		{name: "release tag", in: "v1.2.3", want: "v1.2.3"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			if got := orDefault(tc.in); got != tc.want {
				t.Errorf("orDefault(%q) = %q, want %q", tc.in, got, tc.want)
			}
		})
	}
}

func TestGetDefault(t *testing.T) {
	t.Parallel()

	if got := Get(); got != Default {
		t.Errorf("Get() = %q, want %q", got, Default)
	}
}
