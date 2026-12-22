// Package cli parses helper arguments and runs the chosen command.
package cli

import (
	"errors"
	"flag"
	"fmt"
	"io"
)

// Exit codes returned by Run.
const (
	ExitOK    = 0
	ExitError = 1
	ExitUsage = 2
)

// Name is the helper binary name used in messages.
const Name = "boosty-boost-helper"

// Run parses args (without the program name) and returns an exit code.
func Run(args []string, version string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet(Name, flag.ContinueOnError)
	fs.SetOutput(stderr)

	showVersion := fs.Bool("version", false, "print the version and exit")

	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return ExitOK
		}

		return ExitUsage
	}

	if fs.NArg() > 0 {
		_ = writef(stderr, "%s: unexpected argument %q\n", Name, fs.Arg(0))
		fs.Usage()

		return ExitUsage
	}

	if *showVersion {
		if err := writef(stdout, "%s %s\n", Name, version); err != nil {
			return ExitError
		}

		return ExitOK
	}

	fs.Usage()

	return ExitUsage
}

func writef(w io.Writer, format string, a ...any) error {
	if _, err := fmt.Fprintf(w, format, a...); err != nil {
		return fmt.Errorf("write output: %w", err)
	}

	return nil
}
