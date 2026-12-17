#!/usr/bin/env python3
"""Compare dashboard extracts offline without printing any record data.

Use a baseline and candidate built from the same source snapshot. Files
should be decrypted only inside a trusted runner and never uploaded.
"""
import argparse
import json
from pathlib import Path

if __package__:
    from .build_site import strip_money
else:
    from build_site import strip_money


def read_extract(path):
    with path.open(encoding="utf-8") as stream:
        obj = json.load(stream)
    if not isinstance(obj, dict) or not isinstance(obj.get("clients"), list):
        raise ValueError("invalid extract")
    names = set()
    for client in obj["clients"]:
        if not isinstance(client, dict):
            raise ValueError("invalid client")
        name = client.get("client")
        if not isinstance(name, str) or not name.strip() or name in names:
            raise ValueError("missing or duplicate client")
        names.add(name)
        if not isinstance(client.get("orders"), list):
            raise ValueError("invalid order list")
        for order in client["orders"]:
            if not isinstance(order, dict) or not isinstance(order.get("lines"), list):
                raise ValueError("invalid order")
    return obj


def without_run_fields(obj):
    return {key: value for key, value in obj.items()
            if key not in {"updated", "source"}}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("baseline", "candidate", "limited"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args(argv)
    try:
        baseline, candidate, limited = map(
            read_extract, (args.baseline, args.candidate, args.limited))
        if not baseline["clients"] or not candidate["clients"]:
            raise ValueError("empty full extract")
        if any(o["lines"] or "note" in o
               for c in limited["clients"] for o in c["orders"]):
            print("FAIL: limited copy contains investment lines or order notes")
            return 1
        if limited != strip_money("asana", candidate):
            print("FAIL: limited copy differs from the dashboard's expected projection")
            return 1
        if without_run_fields(candidate) != without_run_fields(baseline):
            print("FAIL: candidate differs from baseline for this source snapshot")
            return 1
    except (OSError, ValueError, TypeError):
        print("FAIL: missing, unreadable, or invalid extract")
        return 1
    print("PASS: full extract matches baseline and limited projection matches contract")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
