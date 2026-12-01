import { fail } from "./core.js";

export const m2Model = "simuladores/m2/index.html";
export const m2Rubric = "m2-v1";

const steps = [
  { name: "cargar_material", points: 10 },
  { name: "cerrar_puerta", points: 15 },
  { name: "energizar", points: 15 },
  { name: "ensenar_toma", points: 15 },
  { name: "ensenar_deposito", points: 15 },
  { name: "iniciar_ciclo", points: 5 },
  { name: "depositar_pieza", points: 15, minSeconds: 8 },
  { name: "aislar_celda", points: 10 },
];

export function nextM2Step(accepted) {
  return steps[accepted]?.name ?? null;
}

export function advanceM2(accepted, name, secondsSinceStep) {
  const index = steps.findIndex((step) => step.name === name);
  if (index === -1) fail(422, "El paso no existe en la rúbrica de M2.");
  if (index < accepted) return accepted;
  if (index !== accepted)
    fail(409, "El paso no corresponde a la secuencia del intento.");
  if (secondsSinceStep < (steps[index].minSeconds ?? 0))
    fail(409, "El ciclo requiere al menos ocho segundos antes del depósito.");
  return accepted + 1;
}

export function gradeM2(accepted) {
  return {
    puntaje: steps
      .slice(0, accepted)
      .reduce((total, step) => total + step.points, 0),
    completada: accepted === steps.length ? 1 : 0,
  };
}
