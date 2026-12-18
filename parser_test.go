package main

import "testing"

func TestParserLifecycle(t *testing.T) {
	var p parser
	lines := []string{
		`{"timestamp":"2026-01-01T00:00:00Z","type":"session_meta","payload":{"id":"child","cwd":"/work/project","source":{"subagent":{"thread_spawn":{"parent_thread_id":"parent","agent_path":"/root/reviewer"}}}}}`,
		`{"timestamp":"2026-01-01T00:00:01Z","type":"turn_context","payload":{"model":"test-model"}}`,
		`{"timestamp":"2026-01-01T00:00:02Z","type":"event_msg","payload":{"type":"task_started"}}`,
		`{"timestamp":"2026-01-01T00:00:03Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":100,"cached_input_tokens":40,"output_tokens":10}},"rate_limits":{"limit_id":"codex","primary":{"used_percent":12,"window_minutes":300,"resets_at":123}}}}`,
		`{"timestamp":"2026-01-01T00:00:04Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":100,"cached_input_tokens":40,"output_tokens":10}}}}`,
		`{"timestamp":"2026-01-01T00:00:05Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":120,"cached_input_tokens":50,"output_tokens":15}}}}`,
		`{"timestamp":"2026-01-01T00:00:06Z","type":"event_msg","payload":{"type":"task_complete"}}`,
	}
	for _, l := range lines {
		if err := p.line([]byte(l)); err != nil {
			t.Fatal(err)
		}
	}
	if p.ID != "child" || p.Parent != "parent" || p.Name != "reviewer" || p.Project != "project" || p.Status != "Complete" || p.Model != "test-model" {
		t.Fatalf("metadata mismatch: %+v", p.Session)
	}
	if len(p.Samples) != 2 || p.Samples[1].Counts != (Counts{Input: 20, Cached: 10, Output: 5}) {
		t.Fatal("unexpected samples")
	}
	if p.Limits.Primary == nil || p.Limits.Primary.Used != 12 {
		t.Fatal("missing limits")
	}
}

func TestParserResetAndIgnoredEvents(t *testing.T) {
	var p parser
	for _, l := range []string{
		`invalid`,
		`{"type":"session_meta","payload":{"id":"root","source":"cli"}}`,
		`{"type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":20,"output_tokens":5}},"rate_limits":{"limit_id":"other","primary":{"used_percent":99}}}}`,
		`{"type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":3,"output_tokens":1}}}}`,
		`{"type":"event_msg","payload":{"type":"turn_aborted"}}`,
	} {
		_ = p.line([]byte(l))
	}
	if p.ID != "root" || p.Status != "Stopped" || len(p.Samples) != 2 || p.Samples[1].Input != 3 || p.Limits.Primary != nil {
		t.Fatal("reset or filtering mismatch")
	}
}
