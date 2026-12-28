"""Both copies of the Agent Sites skill in this repo must be identical (source: agent-sites-examples/hermes-skill/agent-sites/SKILL.md).
Optional: pass a path to the source copy to compare against it too."""
import hashlib, pathlib, sys
root = pathlib.Path(__file__).resolve().parent.parent
paths = [root / "SKILL.md", root / "skills/agent-sites/SKILL.md"] + [pathlib.Path(a) for a in sys.argv[1:]]
d = {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
print("\n".join(f"{v[:16]}  {k}" for k, v in d.items()))
sys.exit(0 if len(set(d.values())) == 1 else 1)
