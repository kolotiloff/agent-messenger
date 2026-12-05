//go:build darwin || linux

package platform

import (
	"errors"
	"syscall"
)

func taskReservationProcessesAbsent(pid, pgid int) bool {
	// Signal zero asks the kernel what exists without sending a signal.
	// Check a PID omitted by the snapshot as well as its group. A zero PID
	// means the snapshot already identified a different process at that PID.
	return (pid == 0 || errors.Is(syscall.Kill(pid, 0), syscall.ESRCH)) &&
		errors.Is(syscall.Kill(-pgid, 0), syscall.ESRCH)
}
