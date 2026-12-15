package api

import (
	"os"
	"path/filepath"
)

func separator() string { return string(os.PathSeparator) }

func removeIfExists(p string) error {
	if _, err := os.Stat(p); err == nil {
		return os.Remove(p)
	}
	return nil
}

func mkdirAll(p string) error { return os.MkdirAll(p, 0o755) }

func writeFile(p, content string) error { return os.WriteFile(p, []byte(content), 0o644) }

func readFileBytes(p string) ([]byte, error) { return os.ReadFile(p) }

func joinPath(elem ...string) string { return filepath.Join(elem...) }
