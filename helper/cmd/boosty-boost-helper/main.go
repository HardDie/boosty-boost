// Command boosty-boost-helper is the Boosty Boost update helper.
package main

import (
	"os"

	"github.com/HardDie/boosty-boost/helper/internal/cli"
	"github.com/HardDie/boosty-boost/helper/internal/version"
)

func main() {
	os.Exit(cli.Run(&cli.Options{
		Args:    os.Args[1:],
		Version: version.Get(),
		Stdin:   os.Stdin,
		Stdout:  os.Stdout,
		Stderr:  os.Stderr,
	}))
}
