package main

import (
	"encoding/json"
	"path/filepath"
	"time"
)

type usage struct {
	Input  int64 `json:"input_tokens"`
	Cached int64 `json:"cached_input_tokens"`
	Output int64 `json:"output_tokens"`
}
type rateWindow struct {
	Used    float64 `json:"used_percent"`
	Minutes int64   `json:"window_minutes"`
	Reset   int64   `json:"resets_at"`
}
type rateLimits struct {
	ID        string      `json:"limit_id"`
	Primary   *rateWindow `json:"primary"`
	Secondary *rateWindow `json:"secondary"`
}
type parser struct {
	Session
	previous usage
}

func (p *parser) line(b []byte) error {
	var e struct {
		Timestamp time.Time       `json:"timestamp"`
		Type      string          `json:"type"`
		Payload   json.RawMessage `json:"payload"`
	}
	if err := json.Unmarshal(b, &e); err != nil {
		return err
	}
	switch e.Type {
	case "session_meta":
		var m struct {
			ID     string          `json:"id"`
			Parent string          `json:"parent_thread_id"`
			Path   string          `json:"agent_path"`
			Nick   string          `json:"agent_nickname"`
			Cwd    string          `json:"cwd"`
			Source json.RawMessage `json:"source"`
		}
		if json.Unmarshal(e.Payload, &m) != nil {
			return nil
		}
		var source struct {
			Subagent struct {
				Spawn struct {
					Parent string `json:"parent_thread_id"`
					Path   string `json:"agent_path"`
					Nick   string `json:"agent_nickname"`
				} `json:"thread_spawn"`
			} `json:"subagent"`
		}
		_ = json.Unmarshal(m.Source, &source)
		if m.ID != "" {
			p.ID = m.ID
		}
		p.Parent = m.Parent
		if p.Parent == "" {
			p.Parent = source.Subagent.Spawn.Parent
		}
		name := m.Path
		if name == "" {
			name = source.Subagent.Spawn.Path
		}
		if name != "" {
			p.Name = filepath.Base(name)
		} else if m.Nick != "" {
			p.Name = m.Nick
		} else {
			p.Name = source.Subagent.Spawn.Nick
		}
		if m.Cwd != "" {
			p.Project = filepath.Base(m.Cwd)
		}
		if p.Status == "" {
			p.Status = "Idle"
		}
		if p.Start.IsZero() {
			p.Start = e.Timestamp
		}
	case "turn_context":
		var c struct {
			Model string `json:"model"`
		}
		if json.Unmarshal(e.Payload, &c) != nil {
			return nil
		}
		if c.Model != "" {
			p.Model = c.Model
		}
	case "event_msg":
		var m struct {
			Type string `json:"type"`
			Info *struct {
				Total *usage `json:"total_token_usage"`
			} `json:"info"`
			Limits *rateLimits `json:"rate_limits"`
		}
		if json.Unmarshal(e.Payload, &m) != nil {
			return nil
		}
		if !e.Timestamp.Before(p.Start) {
			switch m.Type {
			case "task_started", "task_complete", "turn_aborted":
				if n := len(p.turns); n > 0 && p.turns[n-1].end.IsZero() {
					p.turns[n-1].end = e.Timestamp
				}
				if m.Type == "task_started" {
					p.turns = append(p.turns, span{start: e.Timestamp})
				}
			}
		}
		switch m.Type {
		case "task_started":
			p.Status = "Working"
		case "task_complete":
			p.Status = "Complete"
		case "turn_aborted":
			p.Status = "Stopped"
		case "token_count":
			if m.Info != nil && m.Info.Total != nil {
				t := *m.Info.Total
				if t.Input >= 0 && t.Cached >= 0 && t.Output >= 0 {
					prev := p.previous
					if t.Input < prev.Input || t.Cached < prev.Cached || t.Output < prev.Output {
						prev = usage{}
					}
					d := Counts{Input: t.Input - prev.Input, Cached: t.Cached - prev.Cached, Output: t.Output - prev.Output}
					if (p.Start.IsZero() || !e.Timestamp.Before(p.Start)) && (d.Input > 0 || d.Cached > 0 || d.Output > 0) {
						p.Samples = append(p.Samples, Sample{At: e.Timestamp, Model: p.Model, Counts: d})
					}
					p.previous = t
				}
			}
			if m.Limits != nil && m.Limits.ID == "codex" {
				convert := func(w *rateWindow) *Window {
					if w == nil {
						return nil
					}
					return &Window{Used: w.Used, Minutes: w.Minutes, Reset: w.Reset}
				}
				p.Limits = Limits{At: e.Timestamp, Primary: convert(m.Limits.Primary), Secondary: convert(m.Limits.Secondary)}
			}
		default:
			return nil
		}
	default:
		return nil
	}
	if e.Timestamp.After(p.Updated) {
		p.Updated = e.Timestamp
	}
	return nil
}
