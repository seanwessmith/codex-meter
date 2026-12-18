package main

import (
	"testing"
	"time"
)

func TestSummary(t *testing.T) {
	now := time.Unix(1800000000, 0)
	before := func(n int) time.Time { return now.Add(-time.Duration(n) * time.Second) }
	sessions := []Session{
		{ID: "c", Parent: "b", Updated: before(1), Status: "Complete", turns: []span{{before(25), before(1)}}},
		{ID: "b", Parent: "a", Updated: before(10), Status: "Complete", turns: []span{{before(30), before(10)}}},
		{ID: "a", Updated: before(2), Status: "Working", turns: []span{{start: before(100)}}, Samples: []Sample{
			{before(4000), "old", Counts{10, 3, 2}},
			{before(61), "new", Counts{5, 2, 1}},
			{before(10), "new", Counts{9, 6, 4}},
		}},
		{ID: "unrelated", Updated: before(350), Status: "Working", Limits: Limits{At: before(350), Primary: &Window{Used: 25}}},
	}
	out := summarize(sessions, now, 0)
	if len(out.Groups) != 2 || len(out.Groups[0].Agents) != 3 || out.Groups[0].Peak != 3 {
		t.Fatal("incorrect grouping or peak")
	}
	a := out.Groups[0].Agents[0]
	if a.ID != "a" || a.Status != "Orchestrating" || a.Models["new"] != (Counts{14, 8, 5}) || a.Counts != (Counts{24, 11, 7}) || a.Minute.Input != 9 || len(out.Recent["a"]) != 2 {
		t.Fatalf("bad totals: %+v", a)
	}
	if out.Groups[1].Agents[0].Status != "Idle" || out.Limits.Primary.Used != 25 {
		t.Fatal("idle or allowance mismatch")
	}
}
