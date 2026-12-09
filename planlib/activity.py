"""Space activity: whether anyone is in a room or zone, decided by rules the plan sets per space. Pure Python (no HA),
shared with the integration.

A radar room is simply occupied while the tracker counts someone in it. A space no radar sees (a hallway between two
radar rooms) is different: people are only seen going in and coming out at its edges. A space's `activity` block says
which of those edge events open a *visit* (someone is in there now) and which close it, so the space can be active
while nobody in it is visible:

    activity:
      max_s: 90                     # a visit nobody saw end ends after this long
      exit_to: [living, hall_bathroom]
      stay_out_s: 4                 # someone seen coming out ends a visit once they are still out this long
      rules:
        - occupied: true            # active while the tracker counts someone here (and hold_s after)
          hold_s: 0
        - enter_from: hall_bathroom # a person walks out of the hall bath into this space ...
          via: hall_bath_door       #   ... through this opening (optional)
          lost_in: [hall_bath_doorway]   # ... or the radar loses them in one of these zones of that room
          bounce_s: 1.0             #   ... and is not back in that room this soon after
        - approach: east_hall_archway    # a person heads through this opening into this space (pre-light) ...
          confirm_s: 5              #   ... and is lost from view or seen in the space within this long

Each update returns `active` / `inactive` events with the reason, and `state()` reports what holds each space.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from .geometry import segment_distance

DEFAULTS = {"max_s": 90.0, "stay_out_s": 4.0, "bounce_s": 1.0, "confirm_s": 5.0, "hold_s": 0.0}
RULE_KEYS = ("occupied", "enter_from", "approach")


@dataclass
class Visit:
    track: int                       # the walker's track id (the space keeps them while nobody sees them)
    since: float
    seen: float                      # last evidence they are in the space
    reason: str
    name: str | None = None
    confirm_by: float | None = None  # an approach visit: dropped unless the walker is lost or seen in here by then


@dataclass
class Pending:
    track: int
    at: float
    due: float
    room: str                        # enter: the room they came from; exit: the room they went to
    reason: str
    name: str | None = None


@dataclass
class Space:
    id: str
    name: str
    kind: str                        # room | zone
    max_s: float
    stay_out_s: float
    exit_to: list[str]
    rules: list[dict]
    visits: list[Visit] = field(default_factory=list)
    entering: list[Pending] = field(default_factory=list)
    leaving: list[Pending] = field(default_factory=list)
    occupied_until: float = 0.0      # `occupied` rule: still active until then (hold_s after the last person)
    active: bool = False
    since: float = 0.0
    reason: str | None = None
    released: str | None = None      # why it last went inactive
    released_at: float = 0.0
    closed: str | None = None        # why a visit ended in this update


def spaces_from_floor(floor: dict) -> list[Space]:
    """Rooms and zones with an `activity` block (not `enabled: false`)."""
    out = []
    for coll, kind in (("rooms", "room"), ("zones", "zone")):
        for it in floor.get(coll, []) or []:
            act = it.get("activity")
            if not isinstance(act, dict) or act.get("enabled") is False or it.get("kind", "zone") != "zone":
                continue
            rules = [r for r in act.get("rules") or [] if isinstance(r, dict) and r.get("enabled", True) is not False]
            exit_to = act.get("exit_to")
            if exit_to is None:              # default: wherever the rules say people come from
                exit_to = []
                for r in rules:
                    if r.get("enter_from") and r["enter_from"] not in exit_to:
                        exit_to.append(r["enter_from"])
            out.append(Space(id=it["id"], name=it.get("name") or it["id"], kind=kind,
                             max_s=float(act.get("max_s", DEFAULTS["max_s"])),
                             stay_out_s=float(act.get("stay_out_s", DEFAULTS["stay_out_s"])),
                             exit_to=list(exit_to), rules=rules))
    return out


class Activity:
    """Activity of every configured space on one floor, fed from that floor's Tracker after each update."""

    def __init__(self, floor: dict, tracker) -> None:
        self.tr = tracker
        self.spaces = {sp.id: sp for sp in spaces_from_floor(floor)}
        self.events: list[dict] = []
        # approach rules whose opening does not lead into the space never fire; exit_to rooms need an opening to it
        for sp in self.spaces.values():
            for r in sp.rules:
                if r.get("approach") and sp.kind == "room" and sp.id not in tracker.door_rooms.get(r["approach"], []):
                    r["_never"] = True

    # ------------------------------------------------------------------ helpers
    def _track(self, tid: int):
        return next((t for t in self.tr.tracks if t.id == tid), None)

    def _in_space(self, t, sp: Space) -> bool:
        return t.room == sp.id if sp.kind == "room" else sp.id in t.zones

    def _joins(self, sp: Space, room: str, x: float, y: float) -> bool:
        """Whether (x, y) is within doorway reach of an opening between the space and `room`."""
        for o in self.tr.openings:
            rooms = self.tr.door_rooms.get(o["id"], [])
            if sp.id in rooms and room in rooms and segment_distance((x, y), o["a"], o["b"]) <= self.tr.s.doorway_ft:
                return True
        return False

    def _visit(self, sp: Space, now: float, tid: int, reason: str, name: str | None, confirm_s: float | None = None) -> None:
        v = next((v for v in sp.visits if v.track == tid), None)
        if v is not None:
            v.seen = now
            if confirm_s is None:
                v.confirm_by = None
            return
        sp.visits.append(Visit(tid, now, now, reason, name, None if confirm_s is None else now + confirm_s))

    def _close(self, sp: Space, v: Visit, why: str) -> None:
        sp.visits.remove(v)
        sp.closed = why

    # ------------------------------------------------------------------ update
    def update(self, now: float, occupied: set[str] | None = None) -> list[dict]:
        """Run after Tracker.update(now, ...). occupied: rooms other sensors (PIR, presence) report occupied."""
        self.events = []
        occupied = occupied or set()
        occ = self.tr.occupancy(now)
        for sp in self.spaces.values():
            self._space(sp, now, occ, occupied)
        return self.events

    def _space(self, sp: Space, now: float, occ: dict[str, int], occupied: set[str]) -> None:
        sp.closed = None
        for e in self.tr.events:
            self._event(sp, e, now)

        # walkers coming in, once they did not bounce straight back into the room they came from
        for p in [p for p in sp.entering if now >= p.due]:
            sp.entering.remove(p)
            t = self._track(p.track)
            if t is not None and t.room == p.room and t.last_seen > p.at:
                continue                                         # back in the room: a doorway bounce
            self._visit(sp, now, p.track, p.reason, p.name)

        # people seen coming out: once they are still on the plan, outside the space, stay_out_s later
        for p in [p for p in sp.leaving if now >= p.due]:
            sp.leaving.remove(p)
            t = self._track(p.track)
            if t is None or self._in_space(t, sp):
                continue                                         # went back in, or vanished at the door
            v = next((v for v in sp.visits if v.track == p.track), None)
            if v is None:
                confirmed = [v for v in sp.visits if v.confirm_by is None]
                v = min(confirmed or sp.visits, key=lambda v: v.since, default=None)
            if v is not None:
                self._close(sp, v, f"exit to {p.room}")

        # visits: refreshed while their walker is seen in here, ended by max_s or an unconfirmed approach
        for v in list(sp.visits):
            t = self._track(v.track)
            if t is not None and t.last_seen == now and self._in_space(t, sp):
                v.seen, v.confirm_by = now, None
            if v.confirm_by is not None and now > v.confirm_by:
                self._close(sp, v, "walked past")
            elif now - v.seen > sp.max_s:
                self._close(sp, v, "timeout")

        # the `occupied` rule: anyone counted in here (or a presence sensor on in the room), plus hold_s
        reason = None
        for r in sp.rules:
            if r.get("occupied") and (occ.get(sp.id, 0) > 0 or sp.id in occupied):
                sp.occupied_until = max(sp.occupied_until, now + float(r.get("hold_s", DEFAULTS["hold_s"])))
                reason = "occupied"
        held = now <= sp.occupied_until and any(r.get("occupied") for r in sp.rules)
        if held and reason is None:
            reason = "occupied (hold)"
        if sp.visits:
            reason = reason or min(sp.visits, key=lambda v: v.since).reason
        active = held or bool(sp.visits)
        if active != sp.active:
            sp.active, sp.since = active, now
            if active:
                sp.reason = reason
                self.events.append({"type": "active", "space": sp.id, "reason": reason})
            else:
                why = sp.closed or "empty"
                sp.released, sp.released_at, sp.reason = why, now, None
                self.events.append({"type": "inactive", "space": sp.id, "reason": why})
        elif active:
            sp.reason = reason

    def _event(self, sp: Space, e: dict, now: float) -> None:
        typ, tid, name = e.get("type"), e.get("track"), e.get("name")
        if tid is None:
            return
        if typ == "room":
            if e.get("to") == sp.id:
                for r in sp.rules:
                    src = r.get("enter_from")
                    if src and src == e.get("from") and (not r.get("via") or r["via"] == e.get("via")):
                        b = float(r.get("bounce_s", DEFAULTS["bounce_s"]))
                        sp.entering.append(Pending(tid, now, now + b, src, f"from {src}", name))
                        break
                v = next((v for v in sp.visits if v.track == tid), None)
                if v is not None:
                    v.seen, v.confirm_by = now, None
            elif e.get("from") == sp.id and e.get("to") in sp.exit_to:
                sp.leaving.append(Pending(tid, now, now + sp.stay_out_s, e["to"], f"exit to {e['to']}", name))
        elif typ == "lost":
            v = next((v for v in sp.visits if v.track == tid), None)
            if v is not None and v.confirm_by is not None:
                v.confirm_by, v.seen = None, now               # went out of sight on the way in: they are in here
            if e.get("reason"):
                return                                         # an echo or someone getting up, not a walk out
            for r in sp.rules:
                src, zones = r.get("enter_from"), r.get("lost_in") or []
                if src and zones and e.get("room") == src and set(zones) & set(e.get("zones") or []):
                    b = float(r.get("bounce_s", DEFAULTS["bounce_s"]))
                    sp.entering.append(Pending(tid, now, now + b, src, f"from {src}", name))
                    break
        elif typ == "approach":
            for r in sp.rules:
                if r.get("approach") and not r.get("_never") and r["approach"] == e.get("via") \
                        and (sp.kind != "room" or e.get("to") == sp.id):
                    self._visit(sp, now, tid, f"approach via {r['approach']}", name,
                                float(r.get("confirm_s", DEFAULTS["confirm_s"])))
                    break
        elif typ == "new" and sp.kind == "room" and e.get("room") in sp.exit_to and sp.visits:
            # a resumed track counts only when it is a walker this space holds (they came straight back out)
            if e.get("resumed") and not any(v.track == tid for v in sp.visits):
                return
            t = self._track(tid)
            if t is not None and self._joins(sp, e["room"], t.x, t.y):
                # someone appeared just inside a neighbouring room, at the opening from here: they came out
                sp.leaving.append(Pending(tid, now, now + sp.stay_out_s, e["room"], f"exit to {e['room']}", name))

    # ------------------------------------------------------------------ state
    def signature(self) -> tuple:
        """Changes whenever a space's reported state does (active, reason, number of visits)."""
        return tuple((sp.id, sp.active, sp.reason, len(sp.visits)) for sp in self.spaces.values())

    def state(self, space_id: str, now: float) -> dict:
        sp = self.spaces[space_id]
        d = {"active": sp.active, "since": sp.since, "reason": sp.reason, "visits": len(sp.visits)}
        if sp.visits:
            d["release_at"] = round(max(v.seen for v in sp.visits) + sp.max_s, 1)     # at the latest (max_s)
            names = sorted({v.name for v in sp.visits if v.name})
            if names:
                d["names"] = names
        if not sp.active and sp.released:
            d["released"] = sp.released
        return d
