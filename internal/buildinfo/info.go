package buildinfo

import (
	"runtime"
	"strconv"
)

// Set by the packaging build. Development builds remain visibly unversioned.
var Version = "dev"
var Build = ""
var Revision = "unknown"

// Public update verification key; the signing key never enters a build.
var UpdatePublicKey = ""

// Set only for a local desktop preview that attaches to an existing client.
var LocalDesktopPreview = ""

type Info struct {
	Build    int    `json:"build,omitempty"`
	Version  string `json:"version"`
	Revision string `json:"revision"`
	OS       string `json:"os"`
	Arch     string `json:"arch"`
	Go       string `json:"go"`
}

func Current() Info {
	build := LegacyBuild(Version)
	if Build != "" {
		build, _ = strconv.Atoi(Build)
	}
	return Info{Build: build, Version: Version, Revision: Revision, OS: runtime.GOOS, Arch: runtime.GOARCH, Go: runtime.Version()}
}
