package main

import (
	"bufio"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

const maxLine = 8 << 20

type fileState struct {
	info     os.FileInfo
	offset   int64
	pending  []byte
	skipping bool
	p        parser
}

type reader struct {
	files map[string]*fileState
}

// scan is called serially. Only complete lines are passed to the parser.
func (r *reader) scan(dir string) ([]Session, int) {
	if r.files == nil {
		r.files = make(map[string]*fileState)
	}
	seen := make(map[string]bool)
	nerr := 0
	err := filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			nerr++
			// Preserve cached entries under inaccessible directories.
			for name := range r.files {
				if name == path || strings.HasPrefix(name, path+string(os.PathSeparator)) {
					seen[name] = true
				}
			}
			return nil
		}
		if d.IsDir() || !d.Type().IsRegular() || !strings.HasSuffix(d.Name(), ".jsonl") {
			return nil
		}
		seen[path] = true
		if old := r.files[path]; old != nil {
			info, err := d.Info()
			if err == nil && os.SameFile(old.info, info) && info.Size() == old.offset && info.ModTime() == old.info.ModTime() {
				return nil
			}
		}
		f, err := os.Open(path)
		if err != nil {
			nerr++
			return nil
		}
		defer f.Close()
		info, err := f.Stat()
		if err != nil || !info.Mode().IsRegular() {
			nerr++
			return nil
		}
		s := r.files[path]
		if s == nil || !os.SameFile(s.info, info) || info.Size() < s.offset || (info.Size() == s.offset && info.ModTime() != s.info.ModTime()) {
			s = &fileState{info: info}
			r.files[path] = s
		}
		s.info = info
		if _, err := f.Seek(s.offset, io.SeekStart); err != nil {
			nerr++
			return nil
		}
		b := bufio.NewReaderSize(f, 64<<10)
		for {
			part, err := b.ReadSlice('\n')
			s.offset += int64(len(part))
			if !s.skipping {
				// The newline is not part of the size limit.
				content := part
				if len(content) > 0 && content[len(content)-1] == '\n' {
					content = content[:len(content)-1]
				}
				if len(s.pending)+len(content) > maxLine {
					s.pending = nil
					s.skipping = true
					nerr++
				} else {
					s.pending = append(s.pending, content...)
				}
			}
			if err == nil {
				if !s.skipping {
					if e := s.p.line(s.pending); e != nil {
						nerr++
					}
				}
				s.pending = nil
				s.skipping = false
				continue
			}
			if errors.Is(err, bufio.ErrBufferFull) {
				continue
			}
			if !errors.Is(err, io.EOF) {
				nerr++
			}
			break
		}
		return nil
	})
	if err != nil {
		nerr++
	}
	for path := range r.files {
		if !seen[path] {
			delete(r.files, path)
		}
	}
	var sessions []Session
	for _, s := range r.files {
		if s.p.Session.ID == "" {
			continue
		}
		v := s.p.Session
		v.turns = append([]span(nil), v.turns...)
		v.Samples = append([]Sample(nil), v.Samples...)
		if v.Limits.Primary != nil {
			w := *v.Limits.Primary
			v.Limits.Primary = &w
		}
		if v.Limits.Secondary != nil {
			w := *v.Limits.Secondary
			v.Limits.Secondary = &w
		}
		sessions = append(sessions, v)
	}
	return sessions, nerr
}
