package core

import (
	"context"
	"path/filepath"
	"testing"
)

func TestRemoteTaskFileLocationInBothStorageLayouts(t *testing.T) {
	ctx := context.Background()
	pair := newNetPair(t)
	id := pair.startRemote(t, "file-location", "codex", "Review project files")
	pair.carry(t, true)
	pair.carry(t, false)
	executor, local, remote, err := TaskFileLocation(ctx, filepath.Dir(pair.b.path), pair.mirror(t, id).ID)
	if err != nil || remote || executor != pair.b.folder || local != pair.b.folder {
		t.Fatalf("executor: locations = %q, %q, remote=%t, %v", executor, local, remote, err)
	}
	root := filepath.Dir(pair.a.path)
	for _, layout := range []string{"legacy", "split"} {
		if layout == "split" {
			if err := ActivateProjectStorage(ctx, pair.a.path); err != nil {
				t.Fatal(err)
			}
		}
		executor, local, remote, err := TaskFileLocation(ctx, root, id)
		if err != nil || !remote || executor != pair.b.folder || local != pair.a.folder {
			t.Fatalf("%s: locations = %q, %q, %v", layout, executor, local, err)
		}
		if _, _, _, err := TaskFileLocation(ctx, root, "unknown-task"); err == nil {
			t.Fatalf("%s: resolved a nonexistent task", layout)
		}
	}
}
