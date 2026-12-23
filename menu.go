package main

// Compact status for the menu bar. No session IDs, names or prompt contents.
type menuStatus struct {
	Active  int
	Workers int
	Groups  int
	Errors  int
	Limits  Limits
}

func menuSummary(s snapshot) menuStatus {
	out := menuStatus{Errors: s.Errors, Limits: s.Limits}
	for _, g := range s.Groups {
		active := false
		for _, a := range g.Agents {
			if a.Status != "Working" && a.Status != "Orchestrating" {
				continue
			}
			out.Active++
			if a.ID != g.ID {
				out.Workers++
			}
			active = true
		}
		if active {
			out.Groups++
		}
	}
	return out
}
