package speech

import "github.com/ebitengine/purego"

func openLibrary(dir string) (func(string) (uintptr, error), func(), error) {
	// Preload the pinned dependency by full path even if the upstream
	// library has no relative runtime search path.
	dep, err := purego.Dlopen(dir+"/libonnxruntime.so", purego.RTLD_NOW|purego.RTLD_GLOBAL)
	if err != nil {
		return nil, nil, err
	}
	lib, err := purego.Dlopen(dir+"/libsherpa-onnx-c-api.so", purego.RTLD_NOW|purego.RTLD_LOCAL)
	if err != nil {
		_ = purego.Dlclose(dep)
		return nil, nil, err
	}
	return func(name string) (uintptr, error) { return purego.Dlsym(lib, name) }, func() {
		_ = purego.Dlclose(lib)
		_ = purego.Dlclose(dep)
	}, nil
}
