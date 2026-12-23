package main

import "testing"

func TestMenuSummary(t *testing.T) {
	s := snapshot{Errors: 1, Limits: Limits{Primary: &Window{Used: 17}}, Groups: []*group{
		{ID: "root", Agents: []agent{{ID: "root", Status: "Orchestrating"}, {ID: "child", Status: "Working"}, {ID: "done", Status: "Complete"}}},
		{ID: "other", Agents: []agent{{ID: "other", Status: "Idle"}}},
	}}
	got := menuSummary(s)
	if got.Active != 2 || got.Workers != 1 || got.Groups != 1 || got.Errors != 1 || got.Limits.Primary.Used != 17 {
		t.Fatalf("unexpected menu summary: %+v", got)
	}
}
