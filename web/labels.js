// Session names stay in this browser. IDs are used only as storage keys.
function sessionLabelKey(g) {
  return "codex-meter:session-label:" + g.ID;
}

function shortSessionLabel(value) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .slice(0, 3)
    .join(" ")
    .slice(0, 48)
    .trim();
}

function automaticSessionLabel(g) {
  if (g.Label) return shortSessionLabel(g.Label);
  const workers = (g.Agents || [])
    .filter(
      (a) =>
        a.ID !== g.ID &&
        a.Name &&
        !/^(main|worker|agent|unknown)$/i.test(a.Name.trim()),
    )
    .map((a) => a.Name.trim())
    .filter((name) => /^[a-zA-Z][a-zA-Z _-]{1,39}$/.test(name))
    .sort((a, b) => a.localeCompare(b));
  if (workers.length) {
    const name = shortSessionLabel(workers[0].replace(/[_-]+/g, " "));
    return (
      name +
      (name.split(" ").length < 3 && !/workers?$/i.test(name) ? " workers" : "")
    );
  }
  const project = String(g.Project || "").replace(/[_-]+/g, " ");
  return shortSessionLabel(project) || "Session";
}

function sessionLabel(g) {
  try {
    const saved = localStorage.getItem(sessionLabelKey(g));
    if (saved) return saved;
  } catch (_) {}
  return automaticSessionLabel(g);
}

function editSessionLabel(g) {
  const value = window.prompt(
    "Session label (1–3 words). Leave blank to reset.",
    sessionLabel(g),
  );
  if (value === null) return false;
  const label = shortSessionLabel(value);
  const key = sessionLabelKey(g);
  try {
    const previous = localStorage.getItem(key) || "";
    if (label === previous) return false;
    if (label) localStorage.setItem(key, label);
    else localStorage.removeItem(key);
    return true;
  } catch (_) {
    return false;
  }
}
