#!/usr/bin/env python3
"""Print a profile summary for a list of WoW Forever characters (no Discord post)."""
import json, sys, urllib.error, urllib.parse
sys.path.insert(0, ".")
import race

token = race.get_token()
for full in sys.argv[1].split(","):
    first, last = full.strip().split(" ", 1)
    slug = urllib.parse.quote(f"{first}-{last}".lower())
    url = (f"https://{race.REGION}.api.blizzard.com/profile/wow/character/{slug}"
           f"?namespace={race.NAMESPACE}&locale={race.LOCALE}")
    try:
        p = race.http(url, headers={"Authorization": f"Bearer {token}"})
        keep = {k: p.get(k) for k in ("level", "experience", "last_login_timestamp",
                "average_item_level", "equipped_item_level", "active_spec", "ruleset")}
        keep["class"] = (p.get("character_class") or {}).get("name")
        keep["race"] = (p.get("race") or {}).get("name")
        keep["guild"] = (p.get("guild") or {}).get("name")
        keep["keys"] = sorted(p.keys())
        print("CHAR", full, json.dumps(keep, ensure_ascii=False))
        if "--equipment" in sys.argv:
            eq = race.http(url.replace(f"/character/{slug}?", f"/character/{slug}/equipment?"),
                           headers={"Authorization": f"Bearer {token}"})
            items = eq.get("equipped_items", [])
            print("EQKEYS", sorted(eq.keys()), "ITEMKEYS", sorted(items[0].keys()) if items else None)
            for it in items:
                print("ITEM", (it.get("slot") or {}).get("type"), (it.get("quality") or {}).get("type"),
                      (it.get("level") or {}).get("value"), it.get("name"))
    except urllib.error.HTTPError as e:
        print("CHAR", full, "ERROR", e.code)
