package host

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"

	"github.com/HardDie/boosty-boost/helper/internal/nativemsg"
	"github.com/HardDie/boosty-boost/helper/internal/update"
)

// Service does the work behind each request.
type Service interface {
	Info() (update.Info, error)
	Check(ctx context.Context) (update.Release, error)
	Update(ctx context.Context, version string, progress func(update.Progress)) (string, error)
}

// Unavailable returns a Service that fails every request with err.
//
// The helper uses it when its config cannot be loaded, so the
// extension still gets a clear error instead of a dead host.
func Unavailable(err error) Service {
	return unavailable{err: err}
}

type unavailable struct {
	err error
}

func (u unavailable) Info() (update.Info, error) {
	return update.Info{}, u.err
}

func (u unavailable) Check(context.Context) (update.Release, error) {
	return update.Release{}, u.err
}

func (u unavailable) Update(context.Context, string, func(update.Progress)) (string, error) {
	return "", u.err
}

// Host serves requests from one native messaging connection.
type Host struct {
	Service Service
	// Version is the helper version reported by ping.
	Version string
	Log     *slog.Logger
}

// Serve reads requests from r until EOF and writes responses to w.
//
// Requests run one at a time. It returns nil on a clean EOF.
func (h *Host) Serve(ctx context.Context, r io.Reader, w io.Writer) error {
	for {
		body, err := nativemsg.Read(r)
		if errors.Is(err, io.EOF) {
			return nil
		}

		if err != nil {
			// The stream is out of sync; report and stop.
			_ = h.send(w, h.errorMsg("", update.CodeBadRequest, err))

			return fmt.Errorf("read request: %w", err)
		}

		if err := h.handle(ctx, body, w); err != nil {
			return err
		}
	}
}

func (h *Host) handle(ctx context.Context, body []byte, w io.Writer) error {
	var req Request
	if err := json.Unmarshal(body, &req); err != nil {
		return h.send(w, h.errorMsg("", update.CodeBadRequest, fmt.Errorf("decode request: %w", err)))
	}

	if req.Protocol != ProtocolVersion {
		err := fmt.Errorf("protocol %d is not supported, want %d", req.Protocol, ProtocolVersion)

		return h.send(w, h.errorMsg(req.ID, update.CodeUnsupportedProtocol, err))
	}

	h.Log.InfoContext(ctx, "request", slog.String("type", req.Type), slog.String("id", req.ID))

	switch req.Type {
	case TypePing:
		return h.ping(w, req)
	case TypeCheck:
		return h.check(ctx, w, req)
	case TypeUpdate:
		return h.update(ctx, w, req)
	default:
		return h.send(w, h.errorMsg(req.ID, update.CodeUnknownType, fmt.Errorf("unknown request type %q", req.Type)))
	}
}

func (h *Host) ping(w io.Writer, req Request) error {
	info, err := h.Service.Info()
	if err != nil {
		return h.fail(w, req.ID, err)
	}

	return h.send(w, Pong{
		Protocol:         ProtocolVersion,
		ID:               req.ID,
		Type:             TypePong,
		Version:          h.Version,
		ExtensionDir:     info.ExtensionDir,
		InstalledVersion: info.InstalledVersion,
	})
}

func (h *Host) check(ctx context.Context, w io.Writer, req Request) error {
	rel, err := h.Service.Check(ctx)
	if err != nil {
		return h.fail(w, req.ID, err)
	}

	return h.send(w, ReleaseInfo{
		Protocol:         ProtocolVersion,
		ID:               req.ID,
		Type:             TypeRelease,
		Version:          rel.Version,
		Tag:              rel.Tag,
		Name:             rel.Name,
		Notes:            truncate(rel.Notes),
		URL:              rel.URL,
		PublishedAt:      rel.PublishedAt,
		InstalledVersion: rel.InstalledVersion,
	})
}

func (h *Host) update(ctx context.Context, w io.Writer, req Request) error {
	var sendErr error

	progress := func(p update.Progress) {
		if sendErr != nil {
			return
		}

		sendErr = h.send(w, Progress{
			Protocol: ProtocolVersion,
			ID:       req.ID,
			Type:     TypeProgress,
			Stage:    p.Stage,
			Received: p.Received,
			Total:    p.Total,
		})
	}

	version, err := h.Service.Update(ctx, req.Version, progress)
	if sendErr != nil {
		return sendErr
	}

	if err != nil {
		return h.fail(w, req.ID, err)
	}

	h.Log.InfoContext(ctx, "updated", slog.String("version", version))

	return h.send(w, Done{Protocol: ProtocolVersion, ID: req.ID, Type: TypeDone, Version: version})
}

func (h *Host) fail(w io.Writer, id string, err error) error {
	return h.send(w, h.errorMsg(id, update.CodeOf(err), err))
}

func (h *Host) errorMsg(id string, code update.Code, err error) Error {
	h.Log.Error("request failed", slog.String("code", string(code)), slog.String("error", err.Error()))

	return Error{
		Protocol: ProtocolVersion,
		ID:       id,
		Type:     TypeError,
		Code:     string(code),
		Message:  truncate(err.Error()),
	}
}

func (*Host) send(w io.Writer, msg any) error {
	if err := nativemsg.Write(w, msg); err != nil {
		return fmt.Errorf("send response: %w", err)
	}

	return nil
}

// maxMessageLen keeps error messages well under the 1 MiB limit.
const maxMessageLen = 64 << 10

func truncate(s string) string {
	if len(s) <= maxMessageLen {
		return s
	}

	return s[:maxMessageLen] + "…"
}
