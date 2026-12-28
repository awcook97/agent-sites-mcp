"""The Agent Sites skill in this repo (skills/agent-sites/SKILL.md only; no root copy, so `npx skills add` copies just that folder) must match the source (source: agent-sites-examples/hermes-skill/agent-sites/SKILL.md).
Optional: pass a path to the source copy to compare against it too."""
import hashlib, pathlib, sys
root = pathlib.Path(__file__).resolve().parent.parent
assert not (root / "SKILL.md").exists(), "no root SKILL.md: it makes npx skills copy the whole repo"
paths = [root / "skills/agent-sites/SKILL.md"] + [pathlib.Path(a) for a in sys.argv[1:]]
d = {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
print("\n".join(f"{v[:16]}  {k}" for k, v in d.items()))
sys.exit(0 if len(set(d.values())) == 1 else 1)
