package supervisor

import (
	"errors"
	"os"

	"github.com/google/safeopen"
	"golang.org/x/sys/windows"
)

func openTaskFile(root, path string) (*os.File, error) {
	file, err := safeopen.OpenBeneath(root, path)
	var status windows.NTStatus
	if errors.As(err, &status) {
		return file, status.Errno()
	}
	return file, err
}
