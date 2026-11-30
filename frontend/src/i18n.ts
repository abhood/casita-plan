// Frontend translations. Strings are keyed by their English text, so anything not yet translated shows in English.
// To add a language: copy one of the tables below, translate the values, and add it to TABLES under its
// Home Assistant language code (the part before any "-").
import type { Hass } from "./types";

type Table = Record<string, string>;

const es: Table = {
  // header and toolbar
  "{n} person": "{n} persona",
  "{n} people": "{n} personas",
  "People tracked by radar": "Personas detectadas por radar",
  "Floor": "Planta",
  "+ Add floor…": "+ Añadir planta…",
  "Edit": "Editar",
  "Save": "Guardar",
  "Done": "Listo",
  "Undo (Ctrl+Z)": "Deshacer (Ctrl+Z)",
  "Redo (Ctrl+Y)": "Rehacer (Ctrl+Y)",
  "Snap": "Ajuste",
  "snap": "ajuste",
  "off": "no",
  "Layers": "Capas",
  "Fit": "Encuadrar",
  "Radar tools: find radars, coverage, heatmap, learn ignore zones": "Radares: buscar, cobertura, mapa de calor, aprender zonas ignoradas",
  "Lights not on the plan yet": "Luces que aún no están en el plano",
  "Plan settings: units, floors, background, people, tracking": "Ajustes: unidades, plantas, fondo, personas, seguimiento",
  // layers
  "Background image": "Imagen de fondo",
  "Furniture": "Muebles",
  "Occupancy": "Ocupación",
  "Walls": "Paredes",
  "Doors/windows": "Puertas/ventanas",
  "Lights": "Luces",
  "Sensors": "Sensores",
  "Radar coverage": "Cobertura del radar",
  "Cameras": "Cámaras",
  "Zones": "Zonas",
  "People": "Personas",
  "Raw radar points": "Puntos del radar sin procesar",
  "Detection heatmap": "Mapa de calor de detecciones",
  "Coverage analysis": "Análisis de cobertura",
  "Labels": "Etiquetas",
  "Devices (climate, energy, car, appliances)": "Dispositivos (clima, energía, coche, electrodomésticos)",
  // tools
  "Select / move (Shift-click to select several)": "Seleccionar / mover (Mayús+clic para varios)",
  "Draw wall (click two ends; ends snap to corners)": "Dibujar pared (clic en los dos extremos; se ajustan a las esquinas)",
  "Auto room: click inside a space closed by walls": "Habitación automática: clic dentro de un espacio cerrado por paredes",
  "Draw room by hand": "Dibujar habitación a mano",
  "Add door / window (click two ends on a wall)": "Añadir puerta / ventana (clic en dos puntos de una pared)",
  "Add LD2450 radar": "Añadir radar LD2450",
  "Add presence / PIR sensor": "Añadir sensor de presencia / PIR",
  "Draw zone (click corners, double-click to finish)": "Dibujar zona (clic en las esquinas, doble clic para terminar)",
  "Draw ignore zone (fans, curtains, vents)": "Dibujar zona ignorada (ventiladores, cortinas, rejillas)",
  "Add light": "Añadir luz",
  "Add camera": "Añadir cámara",
  "Add furniture": "Añadir mueble",
  "Add device widget (thermostat, vacuum, energy, car, appliance)": "Añadir widget (termostato, aspiradora, energía, coche, electrodoméstico)",
  "Add label": "Añadir etiqueta",
  "Measure (click two points)": "Medir (clic en dos puntos)",
  // multi-select
  "{n} selected": "{n} seleccionados",
  "Align left": "Alinear a la izquierda",
  "Align right": "Alinear a la derecha",
  "Align top": "Alinear arriba",
  "Align bottom": "Alinear abajo",
  "Align centres (horizontal)": "Centrar en horizontal",
  "Align centres (vertical)": "Centrar en vertical",
  "Duplicate (Ctrl+D)": "Duplicar (Ctrl+D)",
  "Delete": "Eliminar",
  "Clear selection": "Quitar selección",
  // welcome
  "Let's draw your home": "Dibujemos tu casa",
  "Start from a picture": "Empieza con una imagen",
  "(optional): a floor plan, sketch or listing image.": "(opcional): un plano, un boceto o la imagen de un anuncio.",
  "Upload image": "Subir imagen",
  "Then scale it from one wall whose length you know (Settings).": "Después escálala con una pared cuya longitud conozcas (Ajustes).",
  "Draw the walls": "Dibuja las paredes",
  ": click both ends. Ends snap to each other.": ": clic en los dos extremos. Los extremos se unen solos.",
  "Make rooms": "Crea las habitaciones",
  ": click inside each space the walls close.": ": clic dentro de cada espacio cerrado por las paredes.",
  "Add doors and windows": "Añade puertas y ventanas",
  ", then place your": "y coloca tus",
  "radars": "radares",
  "find radars": "buscar radares",
  "Start drawing walls": "Empezar a dibujar paredes",
};

const de: Table = {
  "{n} person": "{n} Person",
  "{n} people": "{n} Personen",
  "People tracked by radar": "Vom Radar erfasste Personen",
  "Floor": "Etage",
  "+ Add floor…": "+ Etage hinzufügen…",
  "Edit": "Bearbeiten",
  "Save": "Speichern",
  "Done": "Fertig",
  "Undo (Ctrl+Z)": "Rückgängig (Strg+Z)",
  "Redo (Ctrl+Y)": "Wiederholen (Strg+Y)",
  "Snap": "Raster",
  "snap": "Raster",
  "off": "aus",
  "Layers": "Ebenen",
  "Fit": "Einpassen",
  "Radar tools: find radars, coverage, heatmap, learn ignore zones": "Radar: finden, Abdeckung, Heatmap, Ignorierzonen lernen",
  "Lights not on the plan yet": "Lampen, die noch nicht im Plan sind",
  "Plan settings: units, floors, background, people, tracking": "Einstellungen: Einheiten, Etagen, Hintergrund, Personen, Tracking",
  "Background image": "Hintergrundbild",
  "Furniture": "Möbel",
  "Occupancy": "Belegung",
  "Walls": "Wände",
  "Doors/windows": "Türen/Fenster",
  "Lights": "Lampen",
  "Sensors": "Sensoren",
  "Radar coverage": "Radar-Abdeckung",
  "Cameras": "Kameras",
  "Zones": "Zonen",
  "People": "Personen",
  "Raw radar points": "Rohe Radarpunkte",
  "Detection heatmap": "Erkennungs-Heatmap",
  "Coverage analysis": "Abdeckungsanalyse",
  "Labels": "Beschriftungen",
  "Devices (climate, energy, car, appliances)": "Geräte (Klima, Energie, Auto, Haushaltsgeräte)",
  "Select / move (Shift-click to select several)": "Auswählen / verschieben (Umschalt+Klick für mehrere)",
  "Draw wall (click two ends; ends snap to corners)": "Wand zeichnen (beide Enden klicken; Enden rasten an Ecken ein)",
  "Auto room: click inside a space closed by walls": "Automatischer Raum: in einen von Wänden umschlossenen Bereich klicken",
  "Draw room by hand": "Raum von Hand zeichnen",
  "Add door / window (click two ends on a wall)": "Tür / Fenster hinzufügen (zwei Punkte auf einer Wand klicken)",
  "Add LD2450 radar": "LD2450-Radar hinzufügen",
  "Add presence / PIR sensor": "Präsenz- / PIR-Sensor hinzufügen",
  "Draw zone (click corners, double-click to finish)": "Zone zeichnen (Ecken klicken, Doppelklick zum Beenden)",
  "Draw ignore zone (fans, curtains, vents)": "Ignorierzone zeichnen (Ventilatoren, Vorhänge, Lüftung)",
  "Add light": "Lampe hinzufügen",
  "Add camera": "Kamera hinzufügen",
  "Add furniture": "Möbel hinzufügen",
  "Add device widget (thermostat, vacuum, energy, car, appliance)": "Geräte-Widget hinzufügen (Thermostat, Saugroboter, Energie, Auto, Gerät)",
  "Add label": "Beschriftung hinzufügen",
  "Measure (click two points)": "Messen (zwei Punkte klicken)",
  "{n} selected": "{n} ausgewählt",
  "Align left": "Links ausrichten",
  "Align right": "Rechts ausrichten",
  "Align top": "Oben ausrichten",
  "Align bottom": "Unten ausrichten",
  "Align centres (horizontal)": "Horizontal zentrieren",
  "Align centres (vertical)": "Vertikal zentrieren",
  "Duplicate (Ctrl+D)": "Duplizieren (Strg+D)",
  "Delete": "Löschen",
  "Clear selection": "Auswahl aufheben",
  "Let's draw your home": "Zeichnen wir Ihr Zuhause",
  "Start from a picture": "Mit einem Bild beginnen",
  "(optional): a floor plan, sketch or listing image.": "(optional): ein Grundriss, eine Skizze oder ein Exposé-Bild.",
  "Upload image": "Bild hochladen",
  "Then scale it from one wall whose length you know (Settings).": "Dann anhand einer Wand mit bekannter Länge skalieren (Einstellungen).",
  "Draw the walls": "Wände zeichnen",
  ": click both ends. Ends snap to each other.": ": beide Enden klicken. Die Enden rasten aneinander ein.",
  "Make rooms": "Räume anlegen",
  ": click inside each space the walls close.": ": in jeden von Wänden umschlossenen Bereich klicken.",
  "Add doors and windows": "Türen und Fenster hinzufügen",
  ", then place your": ", dann die",
  "radars": "Radare platzieren",
  "find radars": "Radare finden",
  "Start drawing walls": "Wände zeichnen",
};

export const TABLES: Record<string, Table> = { es, de };

let table: Table | undefined;
let current = "en";

/** Pick the language from Home Assistant (the user's profile language). Cheap; call on every hass update. */
export function setLanguage(hass?: Hass): void {
  const code = String((hass as any)?.locale?.language ?? (hass as any)?.language ?? "en").toLowerCase();
  if (code === current) return;
  current = code;
  table = TABLES[code] ?? TABLES[code.split("-")[0]];
}

/** Translate an English UI string; `{name}` placeholders are filled from vars. */
export function t(s: string, vars?: Record<string, string | number>): string {
  let out = table?.[s] ?? s;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
  return out;
}

/** "1 person" / "3 people", translated. */
export const peopleCount = (n: number): string => t(n === 1 ? "{n} person" : "{n} people", { n });
