// Package update checks for and installs new extension versions.
package update

import (
	"errors"
	"fmt"
)

// Code is a stable, machine-readable error code sent to the extension.
type Code string

// Error codes. They are part of the native messaging protocol.
const (
	CodeBadRequest          Code = "bad_request"
	CodeUnsupportedProtocol Code = "unsupported_protocol"
	CodeUnknownType         Code = "unknown_type"
	CodeConfig              Code = "config"
	CodeExtensionInvalid    Code = "extension_invalid"
	CodeNetwork             Code = "network"
	CodeVersionMismatch     Code = "version_mismatch"
	CodeAssetMissing        Code = "asset_missing"
	CodeChecksum            Code = "checksum"
	CodeBadPackage          Code = "bad_package"
	CodeKeyMismatch         Code = "key_mismatch"
	CodeInstall             Code = "install"
	CodeRollbackFailed      Code = "rollback_failed"
	CodeInternal            Code = "internal"
)

// Error carries a Code next to the cause.
type Error struct {
	Code Code
	Err  error
}

// Errorf builds an *Error with a formatted cause.
func Errorf(code Code, format string, a ...any) *Error {
	return &Error{Code: code, Err: fmt.Errorf(format, a...)}
}

func (e *Error) Error() string {
	return e.Err.Error()
}

func (e *Error) Unwrap() error {
	return e.Err
}

// CodeOf returns the code of err, or CodeInternal.
func CodeOf(err error) Code {
	if e, ok := errors.AsType[*Error](err); ok {
		return e.Code
	}

	return CodeInternal
}
