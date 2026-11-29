package speech

import (
	"path/filepath"

	"golang.org/x/sys/windows"
)

func openLibrary(dir string) (func(string) (uintptr, error), func(), error) {
	lib, err := windows.LoadLibraryEx(filepath.Join(dir, "sherpa-onnx-c-api.dll"), 0,
		windows.LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR|windows.LOAD_LIBRARY_SEARCH_SYSTEM32)
	if err != nil {
		return nil, nil, err
	}
	return func(name string) (uintptr, error) { return windows.GetProcAddress(lib, name) },
		func() { _ = windows.FreeLibrary(lib) }, nil
}
