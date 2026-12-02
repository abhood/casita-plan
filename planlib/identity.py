"""Sticky person identity: put names on radar tracks and keep them there.

Room presence (Bermuda, ESPresense, an iBeacon or the companion app: anything whose state is the room or area a phone,
watch or tag is in) says which *room* someone is in, but not which of the people in that room they are. So a name is
bound to a track only when that is unambiguous, and then stays with the track (and through track handover) as the
person moves, even if the phone stays behind on a table:

- bind: the person's room has exactly one confirmed, unnamed person track, and no other unbound person claims it.
- keep: while the track lives. Tracks handed over after a short dropout keep their name.
- drop to "unknown":
  - two named tracks pass within `merge_ft` of each other (the radar may swap them);
  - the person's room presence moves to a room their track is not in (or next to) and stays there for `ble_grace_s`
    (the tag went somewhere without the tracked person, or the binding was wrong).
A dropped name is bound again the next time it is unambiguous.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Callable, Iterable

from .tracking import PERSON, Track


@dataclass
class IdentitySettings:
    merge_ft: float = 1.8          # named tracks closer than this lose their names (the radar may have swapped them)
    ble_grace_s: float = 20.0      # room presence may lag or lead a walking person by this long
    near_ft: float = 4.0           # a track this close to the presence room counts as "there" (doorways, wall error)


@dataclass
class PersonState:
    name: str
    track: int | None = None
    room: str | None = None
    zones: list[str] = field(default_factory=list)
    state: str = "unknown"          # tracked | unknown | away
    presence: list[str] = field(default_factory=list)   # rooms the room-presence entity points at
    since: float = 0.0              # when the current binding was made

    def as_dict(self) -> dict:
        return {"name": self.name, "state": self.state, "room": self.room, "zones": self.zones, "track": self.track,
                "presence": self.presence}


class Identities:
    def __init__(self, names: Iterable[str], settings: IdentitySettings | None = None):
        self.s = settings or IdentitySettings()
        self.people = {n: PersonState(n) for n in names}
        self._presence: dict[str, frozenset[str]] = {}
        self._mismatch: dict[str, float] = {}        # name -> since when presence disagrees with the bound track
        self.events: list[dict] = []

    def update(self, now: float, tracks: list[Track], presence: dict[str, set[str]],
               near: Callable[[Track, str, float], bool] | None = None,
               away: Iterable[str] = ()) -> dict[str, PersonState]:
        """tracks: all live tracks (every floor). presence: name -> rooms its room-presence entity points at (empty when
        unknown). near(track, room, margin) -> whether the track is in or within `margin` ft of the room.
        away: names whose presence entity says they are not home."""
        s = self.s
        self.events = []
        away = set(away)
        near = near or (lambda t, r, m: t.room == r)
        people = [t for t in tracks if t.kind == PERSON]
        for t in tracks:
            if t.kind != PERSON and t.name:
                t.name = None
        by_name: dict[str, Track] = {}
        for t in people:
            if t.name in self.people:
                if t.name in by_name:                     # cannot happen normally; keep the older binding
                    t.name = None
                else:
                    by_name[t.name] = t
            elif t.name:
                t.name = None

        # 1. named tracks that came close together: the radar may have swapped them
        named = [t for t in by_name.values() if t.confirmed]
        for i, a in enumerate(named):
            for b in named[i + 1:]:
                if a.name and b.name and math.hypot(a.x - b.x, a.y - b.y) < s.merge_ft:
                    self.events += [{"type": "unbind", "name": a.name, "track": a.id, "reason": "crossed"},
                                    {"type": "unbind", "name": b.name, "track": b.id, "reason": "crossed"}]
                    by_name.pop(a.name, None)
                    by_name.pop(b.name, None)
                    a.name = b.name = None

        # 2. presence that points elsewhere for long enough
        for name in list(by_name):
            t = by_name[name]
            rooms = presence.get(name) or set()
            if name in away or (rooms and not any(near(t, r, s.near_ft) for r in rooms)):
                since = self._mismatch.setdefault(name, now)
                if now - since >= s.ble_grace_s:
                    self.events.append({"type": "unbind", "name": name, "track": t.id,
                                        "reason": "away" if name in away else "presence_moved"})
                    t.name = None
                    by_name.pop(name)
                    self._mismatch.pop(name, None)
            else:
                self._mismatch.pop(name, None)

        # 3. bind where unambiguous
        free = [t for t in people if t.confirmed and not t.name]
        claims: dict[int, list[str]] = {}
        cands: dict[str, list[Track]] = {}
        for name in self.people:
            rooms = presence.get(name) or set()
            if name in by_name or name in away or not rooms:
                continue
            cands[name] = [t for t in free if t.room in rooms]
            for t in cands[name]:
                claims.setdefault(t.id, []).append(name)
        for name, cs in cands.items():
            if len(cs) == 1 and claims.get(cs[0].id) == [name]:
                t = cs[0]
                t.name = name
                by_name[name] = t
                self.people[name].since = now
                self.events.append({"type": "bind", "name": name, "track": t.id, "room": t.room})

        # 4. state per person
        for name, p in self.people.items():
            t = by_name.get(name)
            p.presence = sorted(presence.get(name) or [])
            p.track, p.room, p.zones = (t.id, t.room, list(t.zones)) if t else (None, None, [])
            p.state = "tracked" if t else ("away" if name in away else "unknown")
        return self.people
