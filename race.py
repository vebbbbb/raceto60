#!/usr/bin/env python3
"""Race to 60: posts a daily level update for WoW Forever characters to Discord.

Env vars: BLIZZARD_CLIENT_ID, BLIZZARD_CLIENT_SECRET, DISCORD_WEBHOOK_URL
Options:  --dry-run       print the message instead of posting, don't save state
          --winner-check  only post (the victory message) if someone has hit 60
          --force-winner="First Last"  treat that character as level 60 and post the victory now
"""
import base64
import datetime
import json
import os
import sys
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

REGION = "eu"
NAMESPACE = "profile-forever-eu"
LOCALE = "en_GB"
TARGET = 60
TIMEZONE = ZoneInfo("Europe/Oslo")
DAILY_HOUR = 8  # daily update is due from 08:00 local time
CHARACTERS = [  # (first name, surname)
    ("Rune", "Røykepause"),
    ("Kjell", "Sigve"),
]
# Rough /played hours per level for an average player (~150h total to 60).
# Sources (Nov 2026): Blizzard's Forever beta average was 20.5h to level 20
# (Classic: 20.4h). Community breakdowns consistently put 20-40 at ~50h and
# 40-60 at ~80h (one split: 20-30 ~20h, 30-40 ~30h, 40-50 ~30h, 50-60 ~50h).
# Level L -> L+1 costs the bracket value for L's bracket.
HOURS_PER_LEVEL = [(10, 0.75), (20, 1.35), (30, 2.0), (40, 3.0), (50, 3.3), (60, 4.7)]


# Classic XP needed to go from level L to L+1 (index 0 = level 1).
XP_TO_NEXT = [
    400, 900, 1400, 2100, 2800, 3600, 4500, 5400, 6500, 7600,
    8800, 10100, 11400, 12900, 14400, 16000, 17700, 19400, 21300, 23200,
    25200, 27300, 29400, 31700, 34000, 36400, 38900, 41400, 44300, 47400,
    50800, 54500, 58600, 62800, 67100, 71600, 76100, 80800, 85700, 90700,
    95800, 101000, 106300, 111800, 117500, 123200, 129100, 135100, 141200, 147500,
    153900, 160400, 167100, 173900, 180800, 187900, 195000, 202300, 209800,
]
TOTAL_XP = sum(XP_TO_NEXT)  # 4,084,700


def xp_at(level):
    """Total XP earned when reaching `level` (assumes 0 XP into the level)."""
    return sum(XP_TO_NEXT[:min(level, TARGET) - 1])


def fmt_xp(xp):
    return f"{xp / 1e6:.2f}M" if xp >= 1e6 else f"{round(xp / 1000)}k"


def progress_bar(frac, width=10):
    filled = round(frac * width)
    return "▓" * filled + "░" * (width - filled)


def hours_between(low, high):
    """Approximate average /played hours to go from level `low` to `high`."""
    total = 0.0
    for lvl in range(low, high):
        total += next(h for cap, h in HOURS_PER_LEVEL if lvl < cap)
    return total


STATE_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "state.json")


def http(url, data=None, headers=None):
    req = urllib.request.Request(url, data=data, headers=headers or {})
    req.add_header("User-Agent", "raceto60-bot")
    with urllib.request.urlopen(req, timeout=30) as r:
        body = r.read()
        return json.loads(body) if body else None


def get_token():
    cid = os.environ.get("BLIZZARD_CLIENT_ID", "").strip()
    secret = os.environ.get("BLIZZARD_CLIENT_SECRET", "").strip()
    if not cid or not secret:
        sys.exit("BLIZZARD_CLIENT_ID or BLIZZARD_CLIENT_SECRET secret is empty/missing")
    print(f"Using client id {cid[:4]}...{cid[-4:]} ({len(cid)} chars), secret {len(secret)} chars")
    auth = base64.b64encode(f"{cid}:{secret}".encode()).decode()
    res = http(
        "https://oauth.battle.net/token",
        data=b"grant_type=client_credentials",
        headers={"Authorization": f"Basic {auth}",
                 "Content-Type": "application/x-www-form-urlencoded"},
    )
    return res["access_token"]


def get_level(token, first, last):
    slug = urllib.parse.quote(f"{first}-{last}".lower())
    url = (f"https://{REGION}.api.blizzard.com/profile/wow/character/{slug}"
           f"?namespace={NAMESPACE}&locale={LOCALE}")
    return http(url, headers={"Authorization": f"Bearer {token}"})["level"]


def load_state():
    try:
        with open(STATE_FILE, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return {"start_date": None, "history": {}, "winner": None}


def gap_trend(prev, levels):
    """Describe how the playtime gap changed since the previous snapshot."""
    if len(prev) < 2 or any(n not in prev for n in levels):
        return []
    (a, a_now), (b, b_now) = levels.items()
    def signed_gap(la, lb):  # positive = a ahead
        return hours_between(lb, la) if la >= lb else -hours_between(la, lb)
    old, new = signed_gap(prev[a], prev[b]), signed_gap(a_now, b_now)
    if old * new < 0 or (old == 0) != (new == 0):
        if new == 0:
            return ["🤝 The gap is closed. Dead even!"]
        leader = a if new > 0 else b
        return [f"🔄 **{leader} took the lead** since yesterday!"]
    change = abs(new) - abs(old)
    trailer = b if new > 0 else a
    if abs(change) < 0.5:
        return ["➖ The gap is unchanged since yesterday."]
    h = max(1, int(abs(change) + 0.5))
    hours = f"{h} hour{'s' if h != 1 else ''}"
    if change > 0:
        return [f"📈 The gap **grew** by ~{hours} since yesterday."]
    return [f"📉 {trailer} **closed the gap** by ~{hours} since yesterday!"]


def build_message(state, today, levels):
    prev_days = sorted(d for d in state["history"] if d < today)
    prev = state["history"][prev_days[-1]] if prev_days else {}
    day_no = (datetime.date.fromisoformat(today)
              - datetime.date.fromisoformat(state["start_date"])).days + 1

    ranked = sorted(levels.items(), key=lambda kv: -kv[1])
    medals = ["🥇", "🥈", "🥉"]
    lines = []
    for i, (name, lvl) in enumerate(ranked):
        gained = lvl - prev.get(name, lvl)
        gain_txt = f"+{gained} last 24h" if gained else "no change last 24h"
        to_go = f"{TARGET - lvl} levels to go" if lvl < TARGET else "**DONE!**"
        frac = xp_at(lvl) / TOTAL_XP
        lines.append(f"{medals[i] if i < 3 else '•'} **{name}**: level {lvl} ({gain_txt})\n"
                     f"{progress_bar(frac)} {frac:.0%} of the way to {TARGET} · {to_go}")

    lead = ranked[0][1] - ranked[1][1]
    if lead == 0:
        lines.append("\nNeck and neck! 👀")
    else:
        gap = hours_between(ranked[1][1], ranked[0][1])
        lines.append(f"\n{ranked[0][0]} leads by {lead} level{'s' if lead != 1 else ''}. "
                     f"{ranked[1][0]} is roughly **{round(gap)} hours** of average playtime "
                     f"and **~{fmt_xp(xp_at(ranked[0][1]) - xp_at(ranked[1][1]))} XP** behind ⏱️")
    lines.extend(gap_trend(prev, levels))
    lines.append("-# XP and hours are estimates based on level only.")

    title = f"🏁 Race to {TARGET}: Day {day_no}"
    finishers = [n for n, l in ranked if l >= TARGET]
    if finishers and not state["winner"]:
        state["winner"] = finishers[0] if len(finishers) == 1 else " & ".join(finishers)
        if len(finishers) == 1:
            return victory_message(ranked, day_no)
        title = f"🏆 DOUBLE DING! {state['winner']} both hit {TARGET} on Day {day_no}!"
        lines.insert(0, "Both of you, on the same day?! Nobody wins, nobody loses, "
                        "and everybody in the guild is disappointed. Rematch on an alt. 🤝\n")
    return title, "\n".join(lines)


ROASTS = [
    "While {winner} was killing things, {loser} was sewing Linen Bags. Tailoring gave you a bag, {loser}. It did not give you levels.",
    "Somewhere in Stranglethorn, Hemet Nesingwary is still waiting for {loser}'s panther pelts.",
    "{loser} needed {hrs} more hours. That's not a gap, that's a raid lockout.",
    "The guild has voted. Your new title is **{loser}, Second Place Forever**.",
]

EPIC_LINES = [
    "⚔️ The prophecy is fulfilled. The race is OVER. ⚔️",
    "🔥 Let it be written in the annals of Azeroth: the race is OVER. 🔥",
    "👑 Bow before your new overlord. The race is OVER. 👑",
]


def victory_message(ranked, day_no):
    import random
    (winner, _), (loser, loser_lvl) = ranked[0], ranked[1]
    to_go = TARGET - loser_lvl
    fmt = dict(winner=winner, loser=loser, loser_lvl=loser_lvl, to_go=to_go,
               hrs=round(hours_between(loser_lvl, TARGET)),
               xp=fmt_xp(xp_at(TARGET) - xp_at(loser_lvl)))
    title = f"🏆 DING! {winner.upper()} HAS REACHED LEVEL {TARGET}! 🏆"
    desc = "\n".join([
        random.choice(EPIC_LINES),
        "",
        f"After **{day_no} days** of grinding, questing and corpse-running, "
        f"**{winner}** stands victorious at level {TARGET}. Legends will be told. "
        f"Ballads will be sung in the Goldshire inn.",
        "",
        f"🥇 **{winner}**: level {TARGET} · 100% · CHAMPION 👑",
        f"🪦 **{loser}**: level {loser_lvl} · {xp_at(loser_lvl) / TOTAL_XP:.0%} · "
        f"{to_go} levels, ~{fmt['hrs']} hours and ~{fmt['xp']} XP from relevance",
        "",
        "**A few words for the loser:**",
        *[f"> {r.format(**fmt)}" for r in ROASTS],
        "",
        f"GG {winner}. And {loser}... /hug. Actually no. /laugh. /point. 😂",
    ])
    return title, desc


def post_discord(title, description):
    color = 0xFFD700 if title.startswith("🏆") else 0xF2A900
    payload = {"embeds": [{"title": title, "description": description, "color": color}]}
    http(os.environ["DISCORD_WEBHOOK_URL"].strip(), data=json.dumps(payload).encode(),
         headers={"Content-Type": "application/json"})


def main():
    dry = "--dry-run" in sys.argv
    state = load_state()
    if state.get("winner") and not dry:
        print(f"Race already won by {state['winner']}; nothing to post.")
        return

    token = get_token()
    levels = {f"{f} {l}": get_level(token, f, l) for f, l in CHARACTERS}
    forced = next((a.split("=", 1)[1] for a in sys.argv if a.startswith("--force-winner=")), "")
    if forced:
        if forced not in levels:
            sys.exit(f"Unknown character {forced!r}; expected one of {list(levels)}")
        print(f"Forcing {forced} to level {TARGET} (API says {levels[forced]})")
        levels[forced] = max(levels[forced], TARGET)
    now = datetime.datetime.now(TIMEZONE)
    today = now.date().isoformat()
    if "--auto" in sys.argv:
        # Any run (GitHub drops many scheduled runs) posts the daily update if it's
        # due and not yet posted today; otherwise it only checks for a winner.
        if now.hour >= DAILY_HOUR and today not in state["history"]:
            print("Daily update is due; posting it.")
        else:
            sys.argv.append("--winner-check")
    state["start_date"] = state["start_date"] or today

    if "--winner-check" in sys.argv and not any(l >= TARGET for l in levels.values()):
        print(f"No one at {TARGET} yet: {levels}")
        return

    title, desc = build_message(state, today, levels)
    print(title + "\n" + desc)
    if dry:
        return
    post_discord(title, desc)
    state["history"][today] = levels
    with open(STATE_FILE, "w", encoding="utf-8") as f:
        json.dump(state, f, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()
