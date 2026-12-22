// Package nativemsg implements Chrome native messaging framing.
//
// Every message is a 4-byte length in native byte order
// (little-endian on all supported targets) followed by UTF-8 JSON.
package nativemsg

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
)

// Size limits set by Chrome.
const (
	// MaxIncoming is the largest message Chrome sends to a host.
	MaxIncoming = 64 << 20
	// MaxOutgoing is the largest message a host may send to Chrome.
	MaxOutgoing = 1 << 20
)

const headerSize = 4

// ErrTooLarge reports a message above the size limit.
var ErrTooLarge = errors.New("native message too large")

// Read reads one message body from r.
//
// It returns io.EOF unwrapped when r ends cleanly before a header.
func Read(r io.Reader) ([]byte, error) {
	var hdr [headerSize]byte

	if _, err := io.ReadFull(r, hdr[:]); err != nil {
		if errors.Is(err, io.EOF) {
			return nil, io.EOF
		}

		return nil, fmt.Errorf("read message header: %w", err)
	}

	n := binary.NativeEndian.Uint32(hdr[:])
	if n > MaxIncoming {
		return nil, fmt.Errorf("%w: %d bytes, limit %d", ErrTooLarge, n, MaxIncoming)
	}

	body := make([]byte, n)
	if _, err := io.ReadFull(r, body); err != nil {
		return nil, fmt.Errorf("read message body: %w", err)
	}

	return body, nil
}

// Write encodes v as JSON and writes it as one framed message.
//
// Header and body go out in a single Write call.
func Write(w io.Writer, v any) error {
	body, err := json.Marshal(v)
	if err != nil {
		return fmt.Errorf("encode message: %w", err)
	}

	if len(body) > MaxOutgoing {
		return fmt.Errorf("%w: %d bytes, limit %d", ErrTooLarge, len(body), MaxOutgoing)
	}

	frame := make([]byte, headerSize, headerSize+len(body))
	binary.NativeEndian.PutUint32(frame, uint32(len(body))) //nolint:gosec // Bounded by MaxOutgoing above.
	frame = append(frame, body...)

	if _, err := w.Write(frame); err != nil {
		return fmt.Errorf("write message: %w", err)
	}

	return nil
}
