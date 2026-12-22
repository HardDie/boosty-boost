package update

import (
	"strconv"
	"strings"
)

const maxVersionParts = 4

// NormalizeVersion turns "v1.2.3" or "1.2.3" into "1.2.3".
//
// It accepts Chrome manifest versions: one to four dot-separated
// integers in 0..65535 without leading zeros.
func NormalizeVersion(v string) (string, bool) {
	v = strings.TrimPrefix(v, "v")

	parts := strings.Split(v, ".")
	if len(parts) > maxVersionParts {
		return "", false
	}

	for _, p := range parts {
		if p == "" || (len(p) > 1 && p[0] == '0') || strings.ContainsFunc(p, isNotDigit) {
			return "", false
		}

		if n, err := strconv.Atoi(p); err != nil || n > 65535 {
			return "", false
		}
	}

	return v, true
}

func isNotDigit(r rune) bool {
	return r < '0' || r > '9'
}
