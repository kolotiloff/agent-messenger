package core

import (
	"context"
	"path/filepath"
)

// RemoteTaskFileLocation reads the executor folder and the local folder of
// the same project without opening a writable store or starting a client.
func RemoteTaskFileLocation(ctx context.Context, root, id string) (executorFolder, localFolder string, err error) {
	reader, err := OpenTaskEventReader(filepath.Join(root, "queue.sqlite"))
	if err != nil {
		return "", "", err
	}
	defer reader.Close()
	if err := reader.selectGeneration(); err != nil {
		return "", "", err
	}
	tasks, computer := reader.db, reader.db
	if reader.computer != nil {
		computer = reader.computer
		_, file, err := taskProjectFile(ctx, computer, id)
		if err != nil {
			return "", "", err
		}
		tasks, err = openReadOnlyDatabase(filepath.Join(root, reader.generation, file))
		if err != nil {
			return "", "", err
		}
		defer tasks.Close()
	}
	var project, executor, here string
	if err := tasks.QueryRowContext(ctx, "SELECT project,computer,folder FROM tasks WHERE id=?", id).
		Scan(&project, &executor, &executorFolder); err != nil {
		return "", "", err
	}
	if err := computer.QueryRowContext(ctx, "SELECT value FROM meta WHERE key='computer_id'").Scan(&here); err != nil {
		return "", "", err
	}
	if here == "" || here == executor {
		return "", "", ErrRejected
	}
	err = computer.QueryRowContext(ctx, `SELECT f.folder FROM project_folders f JOIN projects p ON p.name=f.project
 WHERE p.removed_at IS NULL AND f.project=? AND f.computer=? AND f.folder<>''`, project, here).Scan(&localFolder)
	return executorFolder, localFolder, err
}
