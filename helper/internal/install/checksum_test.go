package install

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strings"
	"testing"
)

func TestParseChecksum(t *testing.T) {
	t.Parallel()

	sumA := sha256.Sum256([]byte("a"))
	sumB := sha256.Sum256([]byte("b"))
	hexA, hexB := hex.EncodeToString(sumA[:]), hex.EncodeToString(sumB[:])

	tests := []struct {
		name    string
		data    string
		want    []byte
		wantErr error
	}{
		{name: "two spaces", data: hexA + "  pkg.zip\n", want: sumA[:]},
		{name: "binary marker", data: hexA + " *pkg.zip\n", want: sumA[:]},
		{name: "among others", data: hexB + "  other\n\n" + hexA + "  pkg.zip\n", want: sumA[:]},
		{name: "uppercase hex", data: strings.ToUpper(hexA) + "  pkg.zip", want: sumA[:]},
		{name: "same entry twice", data: hexA + "  pkg.zip\n" + hexA + "  pkg.zip\n", want: sumA[:]},
		{name: "missing", data: hexB + "  other\n", wantErr: ErrChecksumMissing},
		{name: "empty file", data: "", wantErr: ErrChecksumMissing},
		{name: "prefix name only", data: hexA + "  pkg.zip.sig\n", wantErr: ErrChecksumMissing},
		{name: "conflicting", data: hexA + "  pkg.zip\n" + hexB + "  pkg.zip\n", wantErr: ErrChecksumFormat},
		{name: "short hash", data: "abcd  pkg.zip\n", wantErr: ErrChecksumFormat},
		{name: "not hex", data: strings.Repeat("z", 64) + "  pkg.zip\n", wantErr: ErrChecksumFormat},
		{name: "three fields", data: hexA + "  pkg zip\n", wantErr: ErrChecksumFormat},
		{name: "one field", data: hexA + "\n", wantErr: ErrChecksumFormat},
		{name: "line too long", data: strings.Repeat("x", 70_000), wantErr: ErrChecksumFormat},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			got, err := ParseChecksum([]byte(tc.data), "pkg.zip")
			if tc.wantErr != nil {
				if !errors.Is(err, tc.wantErr) {
					t.Fatalf("err = %v, want %v", err, tc.wantErr)
				}

				return
			}

			if err != nil || !bytes.Equal(got, tc.want) {
				t.Fatalf("got %x, %v", got, err)
			}
		})
	}
}

func TestVerifyChecksum(t *testing.T) {
	t.Parallel()

	a := sha256.Sum256([]byte("a"))
	b := sha256.Sum256([]byte("b"))

	if err := VerifyChecksum(a[:], a[:]); err != nil {
		t.Errorf("equal: %v", err)
	}

	if err := VerifyChecksum(a[:], b[:]); !errors.Is(err, ErrChecksumMismatch) {
		t.Errorf("different: %v", err)
	}

	if err := VerifyChecksum(nil, nil); !errors.Is(err, ErrChecksumMismatch) {
		t.Errorf("empty: %v", err)
	}
}
