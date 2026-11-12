#!/usr/bin/env python3
"""
Makes the UI one-colour (maroon + grey).

Run from your project root (the folder that contains frontend-react/):
    python3 one_color_theme.py            # preview only, prints what would change per file
    python3 one_color_theme.py --apply    # writes the changes (keeps .bak copies)

Rules
  green, blue, indigo, purple, cyan   -> maroon   ("good / info / brand")
  amber, yellow, orange               -> grey     ("pending / warning")
Ready vs Not-ready badges stay distinguishable: maroon vs grey (they also have text labels).
"""
import re, sys, pathlib, shutil

SRC = pathlib.Path("frontend-react/src")
APPLY = "--apply" in sys.argv

# ---------- per-file exact overrides (run first; these are the spots a blind swap would get wrong) ----------
OVERRIDES = {
    "components/shared/Toast.jsx": [      # success = neutral grey so it still differs from the maroon error toast
        ("bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800 text-green-800 dark:text-green-300",
         "bg-gray-100 dark:bg-white/10 border-gray-300 dark:border-[#444] text-gray-800 dark:text-gray-200"),
    ],
    "components/shared/ScheduleReportView.jsx": [
        ("bg-amber-400/90 text-amber-950",  "bg-gray-300 text-gray-900"),
        ("bg-purple-400/90 text-purple-950", "bg-maroon-200 text-maroon-900"),
    ],
    "components/admin/AgentInsights.jsx": [      # text on the dark log panel
        ("text-cyan-400 flex",   "text-gray-300 flex"),
        ("text-yellow-400 font-bold", "text-white font-bold"),
    ],
    "pages/admin/AdminDashboard.jsx": [
        ("border border-orange-500 text-orange-600 dark:text-orange-400 hover:bg-orange-50",
         "border border-maroon-light text-maroon-light dark:border-maroon-400 dark:text-maroon-400 hover:bg-maroon-50"),
        ("bg-gradient-to-r from-orange-500 to-orange-400", "bg-gradient-to-r from-maroon-light to-maroon-500"),
    ],
    "pages/secretary/SecretaryDashboard.jsx": [
        ("bg-gradient-to-r from-orange-500 to-orange-400", "bg-gradient-to-r from-maroon-light to-maroon-500"),
    ],
}

# ---------- general rules ----------
MAROON = r"(?:green|blue|indigo|purple|cyan|emerald|teal|sky|violet)"
GREY   = r"(?:amber|yellow|orange|lime)"
P = r"(?P<pre>(?:dark:|hover:|group-hover:|focus:)*)"   # variants

def M(pre, kind, shade, alpha):
    s = int(shade); a = alpha or ""
    dark = "dark:" in pre
    hover = "hover:" in pre
    if kind == "bg":
        if hover:  return f"{pre}bg-maroon-light-hover" if s >= 600 else f"{pre}bg-maroon-50"
        if dark:   return f"{pre}bg-maroon-900/30"
        if s <= 50:  return f"{pre}bg-maroon-50"
        if s <= 200: return f"{pre}bg-maroon-100"
        return f"{pre}bg-maroon-light"
    if kind == "text":
        if dark:   return f"{pre}text-maroon-400"
        if hover:  return f"{pre}text-maroon-light"
        return f"{pre}text-maroon-{'800' if s >= 800 else '600'}"
    if kind == "border": return f"{pre}border-maroon-{'800' if dark else '200'}"
    if kind == "ring":   return f"{pre}ring-maroon-light"
    if kind == "from":   return f"{pre}from-maroon-light"
    if kind in ("to", "via"): return f"{pre}{kind}-maroon-500"
    return None

def G(pre, kind, shade, alpha):
    s = int(shade)
    dark = "dark:" in pre
    hover = "hover:" in pre
    if kind == "bg":
        if dark:   return f"{pre}bg-white/10"
        if hover:  return f"{pre}bg-gray-100"
        if s <= 200: return f"{pre}bg-gray-100"
        return f"{pre}bg-gray-400"
    if kind == "text":
        return f"{pre}text-gray-300" if dark else f"{pre}text-gray-700"
    if kind == "border": return f"{pre}border-{'[#444]' if dark else 'gray-300'}"
    if kind == "ring":   return f"{pre}ring-gray-400"
    if kind == "from":   return f"{pre}from-gray-500"
    if kind in ("to", "via"): return f"{pre}{kind}-gray-400"
    return None

KINDS = r"(?P<kind>bg|text|border|ring|from|to|via)"
RX = re.compile(rf"(?<![\w-]){P}{KINDS}-(?P<hue>{MAROON}|{GREY})-(?P<shade>\d{{2,3}})(?:/(?P<alpha>\d+))?")

def repl(m):
    pre, kind, hue, shade, alpha = m["pre"], m["kind"], m["hue"], m["shade"], m["alpha"]
    out = (M if re.fullmatch(MAROON, hue) else G)(pre, kind, shade, alpha)
    return out or m.group(0)

total = 0
for f in sorted(SRC.rglob("*.jsx")):
    rel = f.relative_to(SRC).as_posix()
    raw = f.read_bytes(); txt = raw.decode("utf-8")
    new = txt
    for old, rep in OVERRIDES.get(rel, []):
        if old in new: new = new.replace(old, rep)
        else: print(f"  ! {rel}: override not found (file differs from mine?): {old[:50]}")
    new = RX.sub(repl, new)
    if new != txt:
        n = sum(1 for _ in RX.finditer(txt)) + len(OVERRIDES.get(rel, []))
        total += n
        print(f"{rel}: {n} colour classes changed")
        if APPLY:
            shutil.copy(f, f.with_suffix(".jsx.bak"))
            f.write_bytes(new.encode("utf-8"))
print(f"\n{total} changes" + (" written (.bak copies kept)." if APPLY else " found. Re-run with --apply to write them."))