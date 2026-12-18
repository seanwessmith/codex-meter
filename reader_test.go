package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestReaderIncremental(t *testing.T) {
	dir := t.TempDir()
	sub := filepath.Join(dir, "nested")
	if err := os.Mkdir(sub, 0700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(sub, "session.jsonl")
	meta := `{"timestamp":"2026-01-01T00:00:00Z","type":"session_meta","payload":{"id":"one","cwd":"/tmp/demo"}}`
	if err := os.WriteFile(path, []byte(meta), 0600); err != nil {
		t.Fatal(err)
	}
	var r reader
	s, n := r.scan(dir)
	if len(s) != 0 || n != 0 {
		t.Fatalf("partial: %v %d", s, n)
	}
	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.WriteString("\n"); err != nil {
		t.Fatal(err)
	}
	f.Close()
	s, n = r.scan(dir)
	if len(s) != 1 || s[0].ID != "one" || n != 0 {
		t.Fatalf("complete: %v %d", s, n)
	}
	s, n = r.scan(dir)
	if len(s) != 1 || n != 0 {
		t.Fatalf("rescan: %v %d", s, n)
	}
	if err := os.Rename(path, path+".old"); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(strings.Replace(meta, "one", "two", 1)+"\n"), 0600); err != nil {
		t.Fatal(err)
	}
	s, n = r.scan(dir)
	if len(s) != 1 || s[0].ID != "two" || n != 0 {
		t.Fatalf("rotation: %v %d", s, n)
	}
	if err := os.WriteFile(path, []byte(strings.Replace(meta, "one", "x", 1)+"\n"), 0600); err != nil {
		t.Fatal(err)
	}
	s, n = r.scan(dir)
	if len(s) != 1 || s[0].ID != "x" || n != 0 {
		t.Fatalf("truncation: %v %d", s, n)
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	s, n = r.scan(dir)
	if len(s) != 0 || n != 0 {
		t.Fatalf("removal: %v %d", s, n)
	}
}

func TestReaderOversizeAndSymlinks(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "large.jsonl")
	data := strings.Repeat("x", maxLine+1) + "\n" + `{"type":"session_meta","payload":{"id":"valid"}}` + "\n"
	if err := os.WriteFile(path, []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(path, filepath.Join(dir, "link.jsonl")); err != nil {
		t.Fatal(err)
	}
	var r reader
	s, n := r.scan(dir)
	if len(s) != 1 || s[0].ID != "valid" || n != 1 {
		t.Fatalf("oversize: %v %d", s, n)
	}
	_, n = r.scan(dir)
	if n != 0 {
		t.Fatalf("repeated error: %d", n)
	}
}
