package platform

import (
	"runtime"
	"strconv"
	"strings"
)

// TaskReservationStopped checks a recorded task worker without signalling it.
// Persistent CLI owners require their existing, separate recovery proof.
func TaskReservationStopped(stored Observation, epoch RecoveryEpoch) bool {
	if stored.PID <= 0 || stored.PGID <= 1 || stored.StartToken == "" || stored.BootID == "" {
		return false
	}
	boot, live, err := Snapshot()
	if err != nil || boot == "" {
		return false
	}
	if boot != stored.BootID {
		switch runtime.GOOS {
		case "linux":
			return uuidPattern.MatchString(stored.BootID) && uuidPattern.MatchString(boot)
		case "windows":
			return windowsTaskBootChanged(stored.BootID, boot)
		case "darwin":
			current, err := CurrentRecoveryEpoch()
			if err != nil {
				return false
			}
			proof, err := ProvePreviousBoot(epoch, current)
			return err == nil && proof.Proven
		}
		return false
	}
	for _, proc := range live {
		if proc.PID == stored.PID {
			return proc.StartToken != "" && proc.StartToken != stored.StartToken &&
				taskReservationProcessesAbsent(0, stored.PGID)
		}
	}
	return taskReservationProcessesAbsent(stored.PID, stored.PGID)
}

func windowsTaskBootChanged(stored, current string) bool {
	// ShutdownTime is a fallback of a different kind from the boot counter.
	// Losing access to either registry value does not prove a restart.
	oldCounter, oldOK := strings.CutPrefix(stored, "bootid:")
	newCounter, newOK := strings.CutPrefix(current, "bootid:")
	old, oldErr := strconv.ParseUint(oldCounter, 10, 64)
	new, newErr := strconv.ParseUint(newCounter, 10, 64)
	return oldOK && newOK && oldErr == nil && newErr == nil && new > old
}
