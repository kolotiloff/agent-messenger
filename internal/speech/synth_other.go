//go:build (!windows && !linux) || (!amd64 && !arm64)

package speech

import (
	"errors"
	"io"
)

func RunSynth([]string, io.Reader, io.Writer) error {
	return errors.New("downloadable speech is unavailable on this platform")
}
