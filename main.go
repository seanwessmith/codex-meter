package main

import (
	"embed"
	"encoding/json"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"sync/atomic"
	"time"
)

//go:embed web/*
var assets embed.FS

type agent struct {
	ID, Name, Model, Status string
	Updated                 time.Time
	Counts
	Minute         Counts
	Models         map[string]Counts
	FiveHourModels map[string]Counts `json:",omitempty"`
}
type group struct {
	Label          string
	Peak           int
	ID, Project    string
	Start, Updated time.Time
	Agents         []agent
}
type snapshot struct {
	Now    time.Time
	Errors int
	Groups []*group
	Limits Limits
	// Sparse Unix ten-second buckets, keyed by session ID.
	Recent map[string]map[int64]Counts
}

func (c Counts) plus(d Counts) Counts {
	return Counts{c.Input + d.Input, c.Cached + d.Cached, c.Output + d.Output}
}

func summarize(list []Session, now time.Time, errs int) snapshot {
	out := snapshot{Now: now, Errors: errs, Recent: make(map[string]map[int64]Counts)}
	byID := map[string]Session{}
	parents := map[string]bool{}
	for _, s := range list {
		byID[s.ID] = s
		parents[s.Parent] = true
		if s.Limits.At.After(out.Limits.At) {
			out.Limits = s.Limits
		}
	}
	// Align all agents with the same account reading, including other tasks.
	var windowStart time.Time
	for _, w := range []*Window{out.Limits.Primary, out.Limits.Secondary} {
		if w != nil && w.Minutes == 300 && w.Reset > now.Unix() {
			windowStart = time.Unix(w.Reset, 0).Add(-5 * time.Hour)
			break
		}
	}
	groups := map[string]*group{}
	events := map[string]map[int64]int{}
	for _, s := range list {
		root := s
		for i := 0; i < len(list) && root.Parent != ""; i++ {
			next, ok := byID[root.Parent]
			if !ok {
				break
			}
			root = next
		}
		g := groups[root.ID]
		if g == nil {
			g = &group{ID: root.ID, Project: root.Project, Start: root.Start}
			groups[root.ID] = g
			out.Groups = append(out.Groups, g)
		}
		if events[root.ID] == nil {
			events[root.ID] = map[int64]int{}
		}
		for _, turn := range s.turns {
			end := turn.end
			if end.IsZero() {
				end = s.Updated.Add(5 * time.Minute)
			}
			if end.After(turn.start) && !turn.start.After(now) {
				events[root.ID][turn.start.UnixMilli()]++
				events[root.ID][end.UnixMilli()]--
			}
		}
		if s.Updated.After(g.Updated) {
			g.Updated = s.Updated
		}
		a := agent{ID: s.ID, Name: s.Name, Model: s.Model, Status: s.Status, Updated: s.Updated, Models: map[string]Counts{}}
		if s.Parent == "" {
			a.Name = "Main"
		} else if a.Name == "" {
			a.Name = "Worker"
		}
		if a.Status == "Working" {
			if now.Sub(s.Updated) > 5*time.Minute {
				a.Status = "Idle"
			} else if parents[s.ID] {
				a.Status = "Orchestrating"
			}
		}
		for _, v := range s.Samples {
			a.Counts = a.Counts.plus(v.Counts)
			a.Models[v.Model] = a.Models[v.Model].plus(v.Counts)
			if !windowStart.IsZero() && !v.At.Before(windowStart) && !v.At.After(out.Limits.At) {
				if a.FiveHourModels == nil {
					a.FiveHourModels = make(map[string]Counts)
				}
				a.FiveHourModels[v.Model] = a.FiveHourModels[v.Model].plus(v.Counts)
			}
			if v.At.After(now.Add(-time.Hour)) && !v.At.After(now) {
				if v.At.After(now.Add(-time.Minute)) {
					a.Minute = a.Minute.plus(v.Counts)
				}
				if out.Recent[s.ID] == nil {
					out.Recent[s.ID] = map[int64]Counts{}
				}
				k := v.At.Unix() / 10
				out.Recent[s.ID][k] = out.Recent[s.ID][k].plus(v.Counts)
			}
		}
		g.Agents = append(g.Agents, a)
	}
	for _, g := range out.Groups {
		var times []int64
		for t := range events[g.ID] {
			times = append(times, t)
		}
		slices.Sort(times)
		active := 0
		for _, t := range times {
			active += events[g.ID][t]
			g.Peak = max(g.Peak, active)
		}
		sort.Slice(g.Agents, func(i, j int) bool {
			a, b := g.Agents[i], g.Agents[j]
			if a.ID == g.ID || b.ID == g.ID {
				return a.ID == g.ID && b.ID != g.ID
			}
			return a.Name < b.Name
		})
	}
	sort.Slice(out.Groups, func(i, j int) bool { return out.Groups[i].Updated.After(out.Groups[j].Updated) })
	return out
}

func main() {
	home, err := os.UserHomeDir()
	if err != nil {
		log.Fatal(err)
	}
	base := os.Getenv("CODEX_HOME")
	if base == "" {
		base = filepath.Join(home, ".codex")
	}
	dir := flag.String("dir", filepath.Join(base, "sessions"), "Codex sessions directory")
	port := flag.Int("port", 7331, "local HTTP port")
	idleInterval := flag.Duration("idle-interval", 10*time.Second, "scan interval when no agents are active")
	flag.Parse()
	if *idleInterval < 2*time.Second {
		log.Fatal("idle interval must be at least 2s")
	}
	if info, err := os.Stat(*dir); err == nil && !info.IsDir() {
		log.Fatal("expected a sessions directory")
	}
	ln, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", *port))
	if err != nil {
		log.Fatal(err)
	}
	var data atomic.Value
	var menuData atomic.Value
	go func() {
		var r reader
		for {
			sessions, n := r.scan(*dir)
			view := summarize(sessions, time.Now(), n)
			if filepath.Base(filepath.Clean(*dir)) == "sessions" {
				applyTitles(filepath.Join(filepath.Dir(filepath.Clean(*dir)), "session_index.jsonl"), view.Groups)
			}
			b, err := json.Marshal(view)
			if err != nil {
				log.Print(err)
			} else {
				data.Store(b)
			}
			menu := menuSummary(view)
			if b, err := json.Marshal(menu); err == nil {
				menuData.Store(b)
			}
			interval := *idleInterval
			if menu.Active > 0 {
				interval = 2 * time.Second
			}
			time.Sleep(interval)
		}
	}()
	web, _ := fs.Sub(assets, "web")
	mux := http.NewServeMux()
	mux.Handle("/", http.FileServer(http.FS(web)))
	mux.HandleFunc("GET /api/snapshot", func(w http.ResponseWriter, r *http.Request) {
		b := data.Load()
		if b == nil {
			http.Error(w, "Indexing", 503)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(b.([]byte))
	})
	mux.HandleFunc("GET /api/menu", func(w http.ResponseWriter, r *http.Request) {
		b := menuData.Load()
		if b == nil {
			http.Error(w, "Indexing", 503)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(b.([]byte))
	})
	server := http.Server{ReadHeaderTimeout: 5 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != ln.Addr().String() && r.Host != fmt.Sprintf("localhost:%d", ln.Addr().(*net.TCPAddr).Port) {
			http.Error(w, "Invalid host", 403)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		mux.ServeHTTP(w, r)
	})}
	fmt.Printf("Codex Meter at http://%s\n", ln.Addr())
	log.Fatal(server.Serve(ln))
}
