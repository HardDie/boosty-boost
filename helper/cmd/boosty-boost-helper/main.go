// Command boosty-boost-helper is the Boosty Boost update helper.
package main

import (
	"os"

	"github.com/HardDie/boosty-boost/helper/internal/cli"
	"github.com/HardDie/boosty-boost/helper/internal/version"
)

func main() {
	os.Exit(cli.Run(os.Args[1:], version.Get(), os.Stdout, os.Stderr))
}
