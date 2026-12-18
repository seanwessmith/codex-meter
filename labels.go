package main

import (
	"bufio"
	"encoding/json"
	"os"
	"strings"
	"unicode"
)

// Reduce the existing Codex title locally before sending it to the browser.
func shortTitle(title string) string {
	var words []string
	for _, raw := range strings.Fields(title) {
		if strings.ContainsAny(raw, "/@\\=") || len([]rune(raw)) > 24 {
			continue
		}
		word := strings.TrimFunc(raw, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) })
		switch strings.ToLower(word) {
		case "", "a", "an", "the", "and", "for", "in", "to", "of", "with", "on", "from", "please", "can", "you", "we", "help", "me", "my", "this", "how", "do", "i":
			continue
		case "build", "create", "implement", "add", "make", "develop", "set", "up":
			if len(words) == 0 {
				continue
			}
		}
		words = append(words, word)
		if len(words) == 3 {
			break
		}
	}
	return strings.Join(words, " ")
}

func applyTitles(path string, groups []*group) {
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()
	targets := make(map[string]*group, len(groups))
	for _, g := range groups {
		targets[g.ID] = g
	}
	scan := bufio.NewScanner(f)
	for scan.Scan() {
		var row struct {
			ID    string `json:"id"`
			Title string `json:"thread_name"`
		}
		if json.Unmarshal(scan.Bytes(), &row) != nil {
			continue
		}
		if g := targets[row.ID]; g != nil {
			g.Label = shortTitle(row.Title)
		}
	}
}
