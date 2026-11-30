# Changelog

All notable changes are listed here. Versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - first public release

- Home Assistant integration: plan storage with revision-checked saves and backups, websocket API, sidebar panel and
  `custom:casita-plan-card`.
- Live floor plan: walls, rooms, doors and windows (contact, cover and lock state), parametric fixture library for
  lights, fans and cameras, device widgets (thermostat, vacuum, energy, car, appliances).
- Editor: walls, rooms, zones, ignore zones, radars, presence sensors, lights, cameras, labels and device widgets;
  entity pickers, snapping, undo/redo, live re-projection of a selected radar's targets.
- Multi-radar people tracking (HLK-LD2450): transform, coverage clipping, ignore zones, cross-radar fusion, alpha-beta
  tracks, presence-sensor hold.
- Entities: `binary_sensor.plan_*_occupied`, `sensor.plan_*_people`, `sensor.plan_house_people`.
- `planlib` Python library with an ownership-aware authoring DSL; deploy, preview and sync tools.
- ESPHome package for the Seeed XIAO ESP32-C6 + LD2450 radar node.
- 3D-printable enclosure (shelf and wall versions, snap-in base, clicking wall bracket).
- Room-lighting automation blueprint.
- Fictional demo house, tests and CI.
