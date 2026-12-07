"""Catalogue 05 CONTRACT-002/003/011 fixture. Usage: python3 -I tests/support/mobile-call-inventory.py ../katalist_mobile/lib > tests/support/mobile-call-inventory.json

Builds the mobile call inventory (RPC names + named params, tables + columns) from katalist_mobile/lib."""
import json, re, sys, pathlib
root = pathlib.Path(sys.argv[1])
files = sorted(root.rglob("*.dart"))
src = {f: f.read_text() for f in files}

def balanced(text, start):
    """text[start] == '(' ; returns the content up to the matching paren."""
    depth = 0; i = start; q = None
    while i < len(text):
        c = text[i]
        if q:
            if c == '\\': i += 2; continue
            if c == q: q = None
        elif c in "'\"": q = c
        elif c == '(': depth += 1
        elif c == ')':
            depth -= 1
            if depth == 0: return text[start+1:i]
        i += 1
    return text[start+1:]

# static const constants: Class.member -> string
consts = {}
for f, t in src.items():
    cls = None
    for line_m in re.finditer(r"(?:(?:final |abstract |sealed |base )*class\s+(\w+))|static const (\w+)\s*=\s*((?:\s*'[^']*'\s*)+);", t):
        if line_m.group(1): cls = line_m.group(1); continue
        if cls:
            val = "".join(re.findall(r"'([^']*)'", line_m.group(3)))
            consts[f"{cls}.{line_m.group(2)}"] = val

def resolve(val, cls):
    val = re.sub(r"\$\{(\w+\.\w+)\}", lambda m: consts.get(m.group(1), m.group(0)), val)
    return re.sub(r"\$(\w+)", lambda m: consts.get(f"{cls}.{m.group(1)}", m.group(0)), val)
for _ in range(3):
    consts = {k: resolve(v, k.split(".")[0]) for k, v in consts.items()}

def cols_of(expr):
    expr = expr.strip()
    m = re.fullmatch(r"'([^']*)'", expr) or re.fullmatch(r"((?:\s*'[^']*'\s*)+)", expr)
    if m: return resolve("".join(re.findall(r"'([^']*)'", expr)), ""), None
    m = re.fullmatch(r"(\w+\.\w+)", expr)
    if m and m.group(1) in consts: return consts[m.group(1)], None
    return None, expr

def split_cols(s):
    out, depth, cur = [], 0, ""
    for c in s:
        if c == '(': depth += 1
        if c == ')': depth -= 1
        if c == ',' and depth == 0: out.append(cur); cur = ""
        else: cur += c
    out.append(cur)
    res = []
    for c in out:
        c = c.strip()
        if not c or c == '*' or '(' in c: continue  # embedded resources are checked by PostgREST relationships, skip
        c = c.split(':')[-1].strip().split('::')[0]
        res.append(c)
    return res

rpcs, tables, unresolved = {}, {}, []
for f, t in src.items():
    rel = str(f.relative_to(root.parent))
    for m in re.finditer(r"\.rpc(?:<[^>]*>)?\(", t):
        body = balanced(t, m.end() - 1)
        nm = re.match(r"\s*'(\w+)'", body)
        line = t[:m.start()].count("\n") + 1
        if not nm: unresolved.append(f"{rel}:{line} rpc {body[:40]!r}"); continue
        params = re.findall(r"'(p_\w+)'\s*:", body)
        e = rpcs.setdefault(nm.group(1), {"params": set(), "sites": []})
        e["params"].update(params); e["sites"].append(f"{rel}:{line}")
    for m in re.finditer(r"Query\(\s*'(\w+)'", t):
        body = balanced(t, m.start() + len("Query"))
        line = t[:m.start()].count("\n") + 1
        e = tables.setdefault(m.group(1), {"columns": set(), "sites": []})
        e["sites"].append(f"{rel}:{line}")
        cm = re.search(r"columns:\s*((?:'[^']*'\s*)+|\w+\.\w+)", body)
        if cm:
            val, bad = cols_of(cm.group(1))
            if val is None: unresolved.append(f"{rel}:{line} columns {bad}")
            else: e["columns"].update(split_cols(val))
        for fm in re.finditer(r"Filter\.\w+\(\s*'(\w+)'", body): e["columns"].add(fm.group(1))
        for om in re.finditer(r"Order\w*\(\s*'(\w+)'", body): e["columns"].add(om.group(1))
    for m in re.finditer(r"\.(insert|update|upsert|delete)\(\s*'(\w+)'", t):
        body = balanced(t, t.index('(', m.start()))
        line = t[:m.start()].count("\n") + 1
        e = tables.setdefault(m.group(2), {"columns": set(), "sites": []})
        e["sites"].append(f"{rel}:{line}")
        # top-level map keys of the values argument
        mm = re.search(r"\{", body)
        if mm:
            inner = balanced(body.replace('{', '(').replace('}', ')'), mm.start())
            for km in re.finditer(r"(?:^|[,(])\s*'(\w+)'\s*:", inner): e["columns"].add(km.group(1))
        for fm in re.finditer(r"Filter\.\w+\(\s*'(\w+)'", body): e["columns"].add(fm.group(1))
        oc = re.search(r"onConflict:\s*'([^']+)'", body)
        if oc: e["columns"].update(c.strip() for c in oc.group(1).split(','))

realtime = []
for f, t in src.items():
    m = re.search(r"const watchedTables = <String>\{(.*?)\};", t, re.S)
    if m: realtime = re.findall(r"'(\w+)'", m.group(1))

out = {
  "generated_from": "katalist_mobile/lib via tests/support/mobile-call-inventory.py; regenerate when the mobile data layer changes",
  "rpcs": {k: {"params": sorted(v["params"]), "sites": v["sites"]} for k, v in sorted(rpcs.items())},
  "tables": {k: {"columns": sorted(v["columns"]), "sites": v["sites"]} for k, v in sorted(tables.items())},
  "realtime_tables": realtime,
  "unresolved": unresolved,
}
print(json.dumps(out, indent=1))
