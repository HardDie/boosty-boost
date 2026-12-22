// Package host runs the native messaging protocol for the extension.
package host

import "time"

// ProtocolVersion is sent in every message; requests must match it.
const ProtocolVersion = 1

// Request types.
const (
	TypePing   = "ping"
	TypeCheck  = "check"
	TypeUpdate = "update"
)

// Response types.
const (
	TypePong     = "pong"
	TypeRelease  = "release"
	TypeProgress = "progress"
	TypeDone     = "done"
	TypeError    = "error"
)

// Request is a message from the extension.
type Request struct {
	Protocol int    `json:"protocol"`
	ID       string `json:"id,omitempty"`
	Type     string `json:"type"`
	Version  string `json:"version,omitempty"`
}

// Pong answers ping.
type Pong struct {
	Protocol         int    `json:"protocol"`
	ID               string `json:"id,omitempty"`
	Type             string `json:"type"`
	Version          string `json:"version"`
	ExtensionDir     string `json:"extensionDir"`
	InstalledVersion string `json:"installedVersion"`
}

// ReleaseInfo answers check.
type ReleaseInfo struct {
	Protocol         int       `json:"protocol"`
	ID               string    `json:"id,omitempty"`
	Type             string    `json:"type"`
	Version          string    `json:"version"`
	Tag              string    `json:"tag"`
	Name             string    `json:"name"`
	Notes            string    `json:"notes"`
	URL              string    `json:"url"`
	PublishedAt      time.Time `json:"publishedAt"`
	InstalledVersion string    `json:"installedVersion"`
}

// Progress reports one update stage.
type Progress struct {
	Protocol int    `json:"protocol"`
	ID       string `json:"id,omitempty"`
	Type     string `json:"type"`
	Stage    string `json:"stage"`
	Received int64  `json:"received,omitempty"`
	Total    int64  `json:"total,omitempty"`
}

// Done ends a successful update.
type Done struct {
	Protocol int    `json:"protocol"`
	ID       string `json:"id,omitempty"`
	Type     string `json:"type"`
	Version  string `json:"version"`
}

// Error ends a failed request.
type Error struct {
	Protocol int    `json:"protocol"`
	ID       string `json:"id,omitempty"`
	Type     string `json:"type"`
	Code     string `json:"code"`
	Message  string `json:"message"`
}
