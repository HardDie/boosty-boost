// Package install verifies, extracts and swaps in a new extension version.
package install

import (
	"bufio"
	"bytes"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
)

// Checksum errors.
var (
	ErrChecksumMissing  = errors.New("no checksum for asset")
	ErrChecksumMismatch = errors.New("checksum mismatch")
	ErrChecksumFormat   = errors.New("malformed checksum file")
)

// ParseChecksum finds the SHA-256 of name in a sha256sum-style file.
//
// Lines look like "<64 hex>  <name>" or "<64 hex> *<name>".
func ParseChecksum(data []byte, name string) ([]byte, error) {
	var found []byte

	sc := bufio.NewScanner(bytes.NewReader(data))
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" {
			continue
		}

		fields := strings.Fields(line)
		if len(fields) != 2 {
			return nil, fmt.Errorf("%w: %q", ErrChecksumFormat, line)
		}

		sum, err := hex.DecodeString(fields[0])
		if err != nil || len(sum) != sha256.Size {
			return nil, fmt.Errorf("%w: bad hash in %q", ErrChecksumFormat, line)
		}

		if strings.TrimPrefix(fields[1], "*") != name {
			continue
		}

		if found != nil && !bytes.Equal(found, sum) {
			return nil, fmt.Errorf("%w: conflicting entries for %s", ErrChecksumFormat, name)
		}

		found = sum
	}

	if err := sc.Err(); err != nil {
		return nil, fmt.Errorf("%w: %w", ErrChecksumFormat, err)
	}

	if found == nil {
		return nil, fmt.Errorf("%w: %s", ErrChecksumMissing, name)
	}

	return found, nil
}

// VerifyChecksum compares got with want in constant time.
func VerifyChecksum(got, want []byte) error {
	if len(got) != sha256.Size || subtle.ConstantTimeCompare(got, want) != 1 {
		return fmt.Errorf("%w: got %x, want %x", ErrChecksumMismatch, got, want)
	}

	return nil
}
