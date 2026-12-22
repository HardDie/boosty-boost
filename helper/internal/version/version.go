// Package version holds the helper build version.
package version

// version is set at link time:
//
//	go build -ldflags "-X github.com/HardDie/boosty-boost/helper/internal/version.version=v1.2.3"
var version = "dev"

// Default is the version reported by builds without -ldflags.
const Default = "dev"

// Get returns the build version, or Default when it is empty.
func Get() string {
	return orDefault(version)
}

func orDefault(v string) string {
	if v == "" {
		return Default
	}

	return v
}
