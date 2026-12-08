#!/usr/bin/env python3
"""Push for 60: daily raid-readiness recap for the raid roster.

Starts once the Race to 60 winner has been posted (state.json has a winner),
posts one recap per day from 08:00 Oslo time, and stops after raid day.

Options:  --auto      post if due today (used by the scheduled runs)
          --force     post now even if already posted today
          --dry-run   print the message, don't post or save
"""
import datetime
import json
import os
import sys
import urllib.error
import urllib.parse

import race

RAID_DATE = datetime.date(2026, 12, 13)  # goal: 10-man raid on Sunday 13 Dec
ROSTER = [  # (first name, surname)
    ("Ma", "Moon"), ("Bronda", "Brightshield"), ("Jopindo", "Moonblade"),
    ("Veb", "Ragnvaldjord"), ("Zizka", "Druid"), ("Lynøkså", "Stormblessed"),
    ("Rune", "Røykepause"), ("Kjell", "Sigve"), ("Arve", "Benito"), ("Cake", "Thecat"),
]
# Order people hit 60 before this bot started tracking.
KNOWN_DING_ORDER = ["Ma Moon", "Bronda Brightshield", "Jopindo Moonblade", "Veb Ragnvaldjord"]
ALMOST_THERE_HOURS = 15   # "Almost there" if fewer estimated hours left than this
SLACKER_HOURS = 12        # only call someone out if offline longer than this
STATE_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "raidpush_state.json")
MEDALS = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"]


def get_profile(token, first, last):
    slug = urllib.parse.quote(f"{first}-{last}".lower())
    url = (f"https://{race.REGION}.api.blizzard.com/profile/wow/character/{slug}"
           f"?namespace={race.NAMESPACE}&locale={race.LOCALE}")
    p = race.http(url, headers={"Authorization": f"Bearer {token}"})
    return {"level": p["level"], "xp": p.get("experience") or 0,
            "last_login": (p.get("last_login_timestamp") or 0) // 1000}


def total_xp(c):
    return race.TOTAL_XP if c["level"] >= race.TARGET else race.xp_at(c["level"]) + c["xp"]


def hours_left(c):
    lvl = c["level"]
    if lvl >= race.TARGET:
        return 0.0
    into = c["xp"] / race.XP_TO_NEXT[lvl - 1]
    return race.hours_between(lvl, lvl + 1) * (1 - into) + race.hours_between(lvl + 1, race.TARGET)


def pace(h_per_day):
    return "🟢" if h_per_day <= 2 else "🟡" if h_per_day <= 7 else "🔴"


def load_state():
    try:
        with open(STATE_FILE, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return {"history": {}, "ding_order": list(KNOWN_DING_ORDER)}


LAST_AGAIN = [
    "🐢 Last place: **{loser}**. Lost the race, now losing the Push for 60. Consistency is a skill too.",
    "🐢 Last place: **{loser}**. Second place in a two-man race, last place in a ten-man push. Impressive range.",
    "🐢 Last place: **{loser}**. Will you be last here as well? The answer appears to be yes.",
    "🐢 Last place: **{loser}**. At this point it's not a position, it's a lifestyle.",
]


def race_loser():
    st = race.load_state()
    names = [f"{f} {l}" for f, l in race.CHARACTERS]
    return next((n for n in names if st.get("winner") and n != st["winner"]), None)


def last_place_line(rest, chars, today):
    """Call out whoever is furthest from 60, with extra love for the race loser."""
    if len(rest) < 2:
        return []
    order = sorted(rest, key=lambda n: total_xp(chars[n]))
    last, loser = order[0], race_loser()
    if last == loser:
        return [LAST_AGAIN[datetime.date.fromisoformat(today).toordinal() % len(LAST_AGAIN)]
                .format(loser=loser)]
    if loser in rest:
        ahead = total_xp(chars[loser]) - total_xp(chars[last])
        return [f"🐢 Last place: **{last}**. {loser} is only {race.fmt_xp(ahead)} XP ahead. "
                f"Will you be last here as well, {loser.split()[0]}? 👀"]
    return [f"🐢 Last place: **{last}**"]


def build_message(state, today, chars, now_ts):
    days_left = (RAID_DATE - datetime.date.fromisoformat(today)).days
    prev_days = sorted(d for d in state["history"] if d < today)
    prev = state["history"][prev_days[-1]] if prev_days else {}

    for name, c in chars.items():  # record ding order for new 60s
        if c["level"] >= race.TARGET and name not in state["ding_order"]:
            state["ding_order"].append(name)

    ready = [n for n in state["ding_order"] if n in chars and chars[n]["level"] >= race.TARGET]
    rest = sorted((n for n in chars if n not in ready), key=lambda n: -total_xp(chars[n]))
    guild = sum(total_xp(c) for c in chars.values()) / (race.TOTAL_XP * len(chars))

    if days_left > 0:
        title = (f"⚔️ Push for 60: {days_left} day{'s' if days_left != 1 else ''} "
                 f"until the 10-man raid on Sunday")
    else:
        title = "⚔️ RAID DAY! Final Push for 60 recap"
    lines = [f"Guild progress {race.progress_bar(guild)} **{guild:.0%}** · "
             f"Raid-ready: **{len(ready)}/{len(chars)}**", ""]

    if ready:
        lines += ["**✅ Raid-ready**",
                  " · ".join(f"{MEDALS[i] if i < len(MEDALS) else '•'} {n}" for i, n in enumerate(ready)), ""]

    def row(n):
        c = chars[n]
        frac = total_xp(c) / race.TOTAL_XP
        left = race.TOTAL_XP - total_xp(c)
        txt = (f"{n}: {c['level']} · {race.progress_bar(frac)} {frac:.1%} · "
               f"{race.fmt_xp(left)} XP left")
        if n in prev:
            gained = total_xp(c) - total_xp(prev[n])
            txt += f" ({'+' + race.fmt_xp(gained) if gained > 0 else 'no XP'} last 24h)"
        if days_left > 0:
            per_day = hours_left(c) / days_left
            txt += f" · needs **~{per_day:.1f}h/day** {pace(per_day)}"
        return txt

    almost = [n for n in rest if hours_left(chars[n]) < ALMOST_THERE_HOURS]
    grind = [n for n in rest if n not in almost]
    if almost:
        lines += ["**🔥 Almost there**", *map(row, almost), ""]
    if grind:
        lines += ["**😬 Grind time**", *map(row, grind), ""]

    gains = {n: total_xp(chars[n]) - total_xp(prev[n]) for n in chars
             if n in prev and prev[n]["level"] < race.TARGET}
    if gains and max(gains.values()) > 0:
        top = max(gains, key=gains.get)
        lines.append(f"🏃 Biggest gain last 24h: **{top}** (+{race.fmt_xp(gains[top])} XP)")
    if rest:
        slacker = min(rest, key=lambda n: chars[n]["last_login"])
        off_h = (now_ts - chars[slacker]["last_login"]) / 3600
        if off_h >= SLACKER_HOURS:
            lines.append(f"💤 Slacker of the day: **{slacker}** (last online {off_h:.0f}h ago)")
    lines.extend(last_place_line(rest, chars, today))
    if not rest:
        lines.append("🎉 **EVERYONE IS 60!** The whole roster is raid-ready. See you in the raid! ⚔️")
    elif days_left <= 0:
        lines.append(f"🪦 Didn't make it: {', '.join(rest)}. There's always next reset... 😬")
    lines.append("-# XP is exact; hours are average-player estimates.")
    return title, "\n".join(lines)


def main():
    dry, force = "--dry-run" in sys.argv, "--force" in sys.argv
    now = datetime.datetime.now(race.TIMEZONE)
    today = now.date().isoformat()
    state = load_state()

    if not force:
        if not race.load_state().get("winner"):
            print("Race to 60 not finished yet; Push for 60 not started.")
            return
        if now.date() > RAID_DATE:
            print("Raid day has passed; Push for 60 is over.")
            return
        if state.get("all_ready"):
            print("Everyone already 60; nothing to post.")
            return
        if now.hour < race.DAILY_HOUR or today in state["history"]:
            print("Push for 60 recap not due.")
            return

    token = race.get_token()
    chars = {}
    for f, l in ROSTER:
        try:
            chars[f"{f} {l}"] = get_profile(token, f, l)
        except urllib.error.HTTPError as e:
            print(f"Could not fetch {f} {l}: HTTP {e.code}")
    # The race winner was announced as 60 (possibly forced before Blizzard's API
    # caught up), so count them as 60 here too.
    winner = race.load_state().get("winner")
    if winner in chars and chars[winner]["level"] < race.TARGET:
        chars[winner].update(level=race.TARGET, xp=0)
    title, desc = build_message(state, today, chars, int(now.timestamp()))
    print(title + "\n" + desc)
    if dry:
        return
    race.post_discord(title, desc)
    state["history"][today] = chars
    state["all_ready"] = all(c["level"] >= race.TARGET for c in chars.values())
    with open(STATE_FILE, "w", encoding="utf-8") as f:
        json.dump(state, f, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()
