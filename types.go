package main

import "time"

type Counts struct{ Input, Cached, Output int64 }
type Sample struct {
	At    time.Time
	Model string
	Counts
}
type Window struct {
	Used           float64
	Minutes, Reset int64
}
type Limits struct {
	At                 time.Time
	Primary, Secondary *Window
}
type span struct{ start, end time.Time }
type Session struct {
	turns                                    []span
	ID, Parent, Name, Project, Model, Status string
	Start, Updated                           time.Time
	Samples                                  []Sample
	Limits                                   Limits
}
