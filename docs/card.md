# Dashboard card

The integration registers `custom:casita-plan-card` on every dashboard. You don't need to add a resource. In the card
picker it is listed as **Casita Plan**. The card is view-only: tap a light to toggle it, long-press for more-info, tap
widgets for their detail cards. Editing happens in the sidebar panel.

```yaml
type: custom:casita-plan-card
title: Living room
region: living
height: 420px
```

## Options

| Option | Default | Meaning |
|---|---|---|
| `title` | none | Card header. |
| `region` | whole floor | What to frame: a room id (`living`), a list of room ids (`[kitchen, dining]`), or a box in plan feet (`[x0, y0, x1, y1]`). |
| `padding` | `1` | Feet added around a room region. |
| `height` | `420px` | Any CSS height. |
| `layers` | see below | Turn layers on or off, e.g. `{coverage: true, labels: true, devices: false}`. |
| `show_people_count` | `true` | The "2 people" badge in the corner, shown while anyone on this floor is tracked. |
| `floor` | first floor | Floor id to show. |
| `background` | plan colour | CSS colour behind the plan, e.g. `transparent` or `var(--card-background-color)`. |

Layer keys and their defaults: `background` ✓, `objects` ✓, `rooms` ✓, `walls` ✓, `openings` ✓, `lights` ✓,
`sensors` ✓, `coverage` ✗, `cameras` ✓, `zones` ✓, `tracks` ✓, `raw` ✗, `heatmap` ✗, `labels` ✗, `devices` ✓.

The card follows the dashboard theme for its frame; the plan itself uses `--casita-plan-bg` (set it in a theme, or use
`background`).

## Examples

A bedroom tablet showing just that room, with no sensors drawn:

```yaml
type: custom:casita-plan-card
region: master_bedroom
height: 360px
layers: {sensors: false, zones: false}
show_people_count: false
```

A wall kiosk with the whole house (use a panel view, or a section that spans the full width):

```yaml
type: custom:casita-plan-card
height: 90vh
layers: {labels: true}
```

The open-plan area, as a box in feet:

```yaml
type: custom:casita-plan-card
region: [17, 0, 44, 32]
```
