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
	root := filepath.Dir(pair.a.path)
	for _, layout := range []string{"legacy", "split"} {
		if layout == "split" {
			if err := ActivateProjectStorage(ctx, pair.a.path); err != nil {
				t.Fatal(err)
			}
		}
		executor, local, err := RemoteTaskFileLocation(ctx, root, id)
		if err != nil || executor != pair.b.folder || local != pair.a.folder {
			t.Fatalf("%s: locations = %q, %q, %v", layout, executor, local, err)
		}
		if _, _, err := RemoteTaskFileLocation(ctx, root, "unknown-task"); err == nil {
			t.Fatalf("%s: resolved a nonexistent task", layout)
		}
	}
}
