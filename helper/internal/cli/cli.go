// Package cli parses helper arguments and runs the chosen command.
package cli

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"strings"

	"github.com/HardDie/boosty-boost/helper/internal/config"
	"github.com/HardDie/boosty-boost/helper/internal/github"
	"github.com/HardDie/boosty-boost/helper/internal/host"
	"github.com/HardDie/boosty-boost/helper/internal/install"
	"github.com/HardDie/boosty-boost/helper/internal/update"
)

// Exit codes returned by Run.
const (
	ExitOK    = 0
	ExitError = 1
	ExitUsage = 2
)

// Name is the helper binary name used in messages.
const Name = "boosty-boost-helper"

// ExtensionOrigin is the only caller allowed in native messaging mode.
const ExtensionOrigin = "chrome-extension://fndjhinjijfmabehhdgnpdclnhblphhm/"

const originPrefix = "chrome-extension://"

// Options are the inputs of Run.
type Options struct {
	// Args are the arguments without the program name.
	Args    []string
	Version string
	Stdin   io.Reader
	Stdout  io.Writer
	Stderr  io.Writer
	// ConfigPath overrides the config next to the binary.
	ConfigPath string
	// GitHub overrides the default GitHub client.
	GitHub *github.Client
	// Swapper overrides the default folder swapper.
	Swapper *install.Swapper
}

// Run runs the helper and returns an exit code.
func Run(opts *Options) int {
	if origin, ok := nativeOrigin(opts.Args); ok {
		return runNative(opts, origin)
	}

	return runManual(opts)
}

// nativeOrigin finds the caller origin Chrome passes to a host.
//
// Chrome passes the origin as the first argument; on Windows it adds
// --parent-window=<handle>.
func nativeOrigin(args []string) (string, bool) {
	for _, a := range args {
		if strings.HasPrefix(a, originPrefix) {
			return a, true
		}
	}

	return "", false
}

// runNative serves native messaging; stdout carries only framed messages.
func runNative(opts *Options, origin string) int {
	log := slog.New(slog.NewTextHandler(opts.Stderr, nil))

	if origin != ExtensionOrigin {
		log.Error("caller not allowed", slog.String("origin", origin))

		return ExitUsage
	}

	h := &host.Host{Service: service(opts), Version: opts.Version, Log: log}

	if err := h.Serve(context.Background(), opts.Stdin, opts.Stdout); err != nil {
		log.Error("native messaging stopped", slog.String("error", err.Error()))

		return ExitError
	}

	return ExitOK
}

func service(opts *Options) host.Service {
	u, err := newUpdater(opts)
	if err != nil {
		return host.Unavailable(err)
	}

	return u
}

func newUpdater(opts *Options) (*update.Updater, error) {
	path := opts.ConfigPath
	if path == "" {
		p, err := config.DefaultPath()
		if err != nil {
			return nil, &update.Error{Code: update.CodeConfig, Err: err}
		}

		path = p
	}

	cfg, err := config.Load(path)
	if err != nil {
		return nil, &update.Error{Code: update.CodeConfig, Err: err}
	}

	gh := opts.GitHub
	if gh == nil {
		gh = github.New(Name + "/" + opts.Version)
	}

	sw := opts.Swapper
	if sw == nil {
		sw = install.NewSwapper()
	}

	return update.New(cfg.ExtensionDir, gh, sw), nil
}

func runManual(opts *Options) int {
	fs := flag.NewFlagSet(Name, flag.ContinueOnError)
	fs.SetOutput(opts.Stderr)

	showVersion := fs.Bool("version", false, "print the version and exit")
	check := fs.Bool("check", false, "print the latest release and the installed version")
	configPath := fs.String("config", "", "config file (default: "+config.FileName+" next to the binary)")

	if err := fs.Parse(opts.Args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return ExitOK
		}

		return ExitUsage
	}

	if fs.NArg() > 0 {
		_ = writef(opts.Stderr, "%s: unexpected argument %q\n", Name, fs.Arg(0))
		fs.Usage()

		return ExitUsage
	}

	switch {
	case *showVersion:
		if err := writef(opts.Stdout, "%s %s\n", Name, opts.Version); err != nil {
			return ExitError
		}

		return ExitOK
	case *check:
		checkOpts := *opts
		if *configPath != "" {
			checkOpts.ConfigPath = *configPath
		}

		return runCheck(&checkOpts)
	default:
		fs.Usage()

		return ExitUsage
	}
}

func runCheck(opts *Options) int {
	u, err := newUpdater(opts)
	if err != nil {
		_ = writef(opts.Stderr, "%s: %s: %v\n", Name, update.CodeOf(err), err)

		return ExitError
	}

	rel, err := u.Check(context.Background())
	if err != nil {
		_ = writef(opts.Stderr, "%s: %s: %v\n", Name, update.CodeOf(err), err)

		return ExitError
	}

	err = writef(opts.Stdout, "extension dir: %s\ninstalled: %s\nlatest: %s (%s)\npublished: %s\nurl: %s\n",
		u.ExtensionDir, rel.InstalledVersion, rel.Version, rel.Tag,
		rel.PublishedAt.Format("2006-01-02"), rel.URL)
	if err != nil {
		return ExitError
	}

	return ExitOK
}

func writef(w io.Writer, format string, a ...any) error {
	if _, err := fmt.Fprintf(w, format, a...); err != nil {
		return fmt.Errorf("write output: %w", err)
	}

	return nil
}
