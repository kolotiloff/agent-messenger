package supervisor

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/kolotiloff/agent-messenger/internal/core"
	"github.com/kolotiloff/agent-messenger/internal/platform"
)

func TestStartupPrunesOnlyProvenTaskReservations(t *testing.T) {
	t.Run("legacy", func(t *testing.T) { testStartupPrunesTaskReservations(t, false) })
	t.Run("project-storage", func(t *testing.T) { testStartupPrunesTaskReservations(t, true) })
}

func testStartupPrunesTaskReservations(t *testing.T, projectStorage bool) {
	isolateUser(t)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	s, _ := netComputer(t, ctx, "startup-prune")
	if projectStorage {
		if err := s.store.Close(); err != nil {
			t.Fatal(err)
		}
		if err := core.ActivateProjectStorage(ctx, filepath.Join(s.root, dbName)); err != nil {
			t.Fatal(err)
		}
		s.store = mustStore(t, s.root)
		t.Cleanup(func() { s.store.Close() })
	}
	live, err := platform.ReadObservation(os.Getpid())
	if err != nil {
		t.Fatal(err)
	}
	const absentPID = 1<<31 - 1
	gone := platform.Observation{PID: absentPID, PGID: absentPID, StartToken: "old-worker", BootID: live.BootID}
	switch runtime.GOOS {
	case "linux":
		gone.BootID = "f3d3d680-d593-4c61-a939-f227ee11cbcc"
	case "windows":
		counter, ok := strings.CutPrefix(live.BootID, "bootid:")
		value, err := strconv.ParseUint(counter, 10, 64)
		if !ok || err != nil || value == 0 {
			t.Skip("Windows boot counter unavailable")
		}
		gone.BootID = "bootid:" + strconv.FormatUint(value-1, 10)
	}
	addTask := func(name string, observation platform.Observation) recordedRun {
		t.Helper()
		if _, _, err := s.store.StartTask(core.StartTaskRequest{Project: "Game", OpID: name, Provider: "codex", Text: name}); err != nil {
			t.Fatal(err)
		}
		ids, err := s.store.NextTaskRunIntents(1)
		if err != nil || len(ids) != 1 {
			t.Fatalf("run intents: %v %v", ids, err)
		}
		if _, _, err := s.store.BeginTaskRun(ids[0], name); err != nil {
			t.Fatal(err)
		}
		if err := s.store.RecordTaskRunProcess(ids[0], observation); err != nil {
			t.Fatal(err)
		}
		if err := s.store.BindTaskSession(ids[0], name+"-conversation"); err != nil {
			t.Fatal(err)
		}
		return recordedRun{ID: name, Root: s.root, TaskRunID: ids[0], PID: observation.PID,
			PGID: observation.PGID, StartToken: observation.StartToken, BootID: observation.BootID}
	}
	stale := addTask("stale-task", gone)
	withLiveGroup := gone
	withLiveGroup.BootID, withLiveGroup.PGID = live.BootID, live.PGID
	mismatched := addTask("mismatched-task", gone)
	mismatched.StartToken = "different-from-store"
	for _, record := range []recordedRun{
		stale, addTask("live-group", withLiveGroup), mismatched,
		{ID: "persistent", Root: s.root, StreamRunID: "stream", PID: gone.PID, PGID: gone.PGID, StartToken: gone.StartToken, BootID: gone.BootID},
	} {
		if err := rememberRun(record); err != nil {
			t.Fatal(err)
		}
	}
	ready := make(chan struct{})
	done := make(chan error, 1)
	go func() {
		done <- RunWithOptions(ctx, s.root, &countingLauncher{}, RunOptions{
			StartPaused: true, Ready: func() error { close(ready); return nil },
		})
	}()
	select {
	case <-ready:
	case err := <-done:
		t.Fatalf("startup failed: %v", err)
	case <-time.After(10 * time.Second):
		t.Fatal("startup did not complete")
	}
	cancel()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	runs, err := loadRuns()
	if err != nil || len(runs) != 3 || runs[0].ID != "live-group" || runs[1].ID != "mismatched-task" || runs[2].ID != "persistent" {
		t.Fatalf("remaining reservations: %v %v", runs, err)
	}
	run, err := s.store.TaskRun(stale.TaskRunID)
	if err != nil || run.State != "interrupted" || run.Reservation != stale.ID || run.Observation != gone {
		t.Fatalf("task history changed: %v %v", run.State, err)
	}
	task, err := s.store.TaskByID(run.TaskID)
	if err != nil || task.State != "interrupted" || task.SessionID != "stale-task-conversation" {
		t.Fatalf("task was closed or restarted: %v %v", task.State, err)
	}
	if err := s.store.ContinueTaskChecked(task.ID, "follow-up", "Keep going", core.AudienceCoordinator, core.CheckWorkerGone); err != nil {
		t.Fatal(err)
	}
	intents, err := s.store.NextTaskRunIntents(2)
	if err != nil || len(intents) != 1 {
		t.Fatalf("explicit continuation was not queued: %d %v", len(intents), err)
	}
	next, err := s.store.TaskRun(intents[0])
	if err != nil || next.TaskID != task.ID || next.Ordinal != 2 || next.Kind != "continue" {
		t.Fatalf("unexpected continuation: %v %v", next.Kind, err)
	}
}
