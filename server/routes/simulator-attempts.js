import {
  audit,
  classAccess,
  contentScope,
  fail,
  insert,
  int,
  one,
  positiveId,
  query,
  requireUser,
  text,
  tx,
  validate,
} from "../core.js";
import {
  advanceM2,
  gradeM2,
  m2Model,
  m2Rubric,
  nextM2Step,
} from "../simulator-m2.js";
import { scoped, sql } from "../sql.js";

const attemptSelect = `SELECT a.id,a.clase_id,a.laboratorio_id,a.pasos,a.practica_id,
       p.puntaje,p.completada,p.deleted_at AS practica_archivada,
       TIMESTAMPDIFF(SECOND,a.creado_en,NOW(3)) AS segundos,
       TIMESTAMPDIFF(SECOND,a.paso_en,NOW(3)) AS segundos_ultimo_paso,
       TIMESTAMPADD(HOUR,2,a.creado_en) > NOW(3) AS vigente,
       DATE_FORMAT(TIMESTAMPADD(HOUR,2,a.creado_en),'%Y-%m-%dT%H:%i:%s.%f-04:00') AS vence_en
  FROM intentos_simulador a LEFT JOIN practicas p ON p.id=a.practica_id
  WHERE a.estudiante_id=?`;

function getAttempt(user, id) {
  return one(attemptSelect + " AND a.id=?", [user.estudiante_id, id]);
}

function requireAttempt(attempt) {
  if (!attempt || attempt.practica_archivada)
    fail(404, "Intento no encontrado.");
  return attempt;
}

function attemptResponse(attempt) {
  return {
    id: attempt.id,
    clase_id: attempt.clase_id,
    laboratorio_id: attempt.laboratorio_id,
    rubrica: m2Rubric,
    estado: attempt.practica_id
      ? "entregado"
      : attempt.vigente
        ? "en_curso"
        : "vencido",
    vence_en: attempt.vence_en,
    pasos_aceptados: attempt.pasos,
    siguiente_paso:
      attempt.vigente && !attempt.practica_id
        ? nextM2Step(attempt.pasos)
        : null,
    resultado: attempt.practica_id
      ? {
          practica_id: attempt.practica_id,
          puntaje: attempt.puntaje,
          completada: Boolean(attempt.completada),
        }
      : null,
  };
}

function jsonBody(req, spec) {
  if (!req.is("application/json")) fail(415, "Envía los datos como JSON.");
  if (Object.keys(req.body).some((key) => !Object.hasOwn(spec, key)))
    fail(422, "El cuerpo contiene campos no admitidos.");
  return validate(spec, req.body);
}

async function lockClass(classId) {
  if (!(await one("SELECT id FROM clases WHERE id=? FOR UPDATE", [classId])))
    fail(404, "Clase no disponible.");
}

async function requireAssignment(user, classId, labId) {
  if (process.env.UNITY_WEBGL_ENABLED !== "true")
    fail(409, "Las prácticas de Unity están en preparación.");
  const course = await classAccess(classId, user);
  if (course.estado !== "activa")
    fail(409, "La clase debe estar activa para registrar prácticas.");
  if (
    !(await one(
      `SELECT e.id FROM estudiantes e JOIN usuarios u ON u.id=e.usuario_id
     WHERE e.id=? AND u.deleted_at IS NULL AND u.activo=1 AND u.auth_version=? FOR UPDATE`,
      [user.estudiante_id, user.auth_version],
    ))
  )
    fail(403, "La cuenta no está disponible.");
  const model = await one(
    "SELECT modelo_url FROM laboratorios WHERE id=? AND deleted_at IS NULL FOR UPDATE",
    [labId],
  );
  const [scope, params, locked] = await contentScope(
    user,
    "l",
    "laboratorio_carrera",
    "laboratorio_id",
  );
  const lab = await one(scoped(sql.panel.practiceLab, { scope, locked }), [
    labId,
    ...params,
  ]);
  if (!model || !lab) fail(404, "Laboratorio no disponible.");
  if (lab.bloqueado) fail(402, "Se requiere Premium.");
  if (model.modelo_url !== m2Model)
    fail(422, "Este laboratorio no tiene la rúbrica de M2.");
  const assignment = await one(
    `SELECT fecha_limite IS NOT NULL AND fecha_limite < CURRENT_DATE AS vencida
     FROM clase_laboratorio WHERE clase_id=? AND laboratorio_id=? AND deleted_at IS NULL FOR UPDATE`,
    [classId, labId],
  );
  if (!assignment) fail(403, "Laboratorio no asignado a esa clase.");
  if (assignment.vencida) fail(409, "La fecha límite de la práctica ya pasó.");
}

async function startAttempt(req, res, user) {
  const data = jsonBody(req, {
    clase_id: int(true),
    laboratorio_id: int(true),
    solicitud_id: text(36, true),
  });
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      data.solicitud_id,
    )
  )
    fail(422, "solicitud_id debe ser un UUID v4 en minúsculas.");
  const { attempt, created } = await tx(async () => {
    // All changes for the same class take this lock before reading progress.
    await lockClass(data.clase_id);
    const existing = await one(
      attemptSelect +
        " AND a.clase_id=? AND a.laboratorio_id=? AND a.solicitud_id=?",
      [
        user.estudiante_id,
        data.clase_id,
        data.laboratorio_id,
        data.solicitud_id,
      ],
    );
    if (existing) return { attempt: requireAttempt(existing), created: false };
    await requireAssignment(user, data.clase_id, data.laboratorio_id);
    const id = await insert("intentos_simulador", {
      ...data,
      estudiante_id: user.estudiante_id,
    });
    return { attempt: await getAttempt(user, id), created: true };
  });
  return res.status(created ? 201 : 200).json(attemptResponse(attempt));
}

export async function simulatorAttempts(req, res, p) {
  const user = requireUser(req, "estudiante");
  if (!user.estudiante_id) fail(403, "Se requiere un perfil de estudiante.");
  if (req.method === "POST" && p.length === 2)
    return startAttempt(req, res, user);

  const id = p[2] ? positiveId(p[2]) : null;
  const reading = req.method === "GET" && p.length === 3;
  const recording = req.method === "POST" && p.length === 4 && p[3] === "pasos";
  const submitting =
    req.method === "POST" && p.length === 4 && p[3] === "entrega";
  if (!id || (!reading && !recording && !submitting))
    fail(404, "Ruta no encontrada.");
  const current = requireAttempt(await getAttempt(user, id));
  if (reading) return res.json(attemptResponse(current));

  const { paso } = jsonBody(req, recording ? { paso: text(32, true) } : {});
  const result = await tx(async () => {
    await lockClass(current.clase_id);
    const attempt = requireAttempt(await getAttempt(user, id));
    if (attempt.practica_id) {
      if (recording) fail(409, "El intento ya fue entregado.");
      return attempt;
    }
    if (!attempt.vigente) fail(409, "El intento venció. Inicia uno nuevo.");
    await requireAssignment(user, attempt.clase_id, attempt.laboratorio_id);
    if (recording) {
      const accepted = advanceM2(
        attempt.pasos,
        paso,
        attempt.segundos_ultimo_paso,
      );
      if (accepted === attempt.pasos) return attempt;
      await query(
        "UPDATE intentos_simulador SET pasos=?,paso_en=NOW(3) WHERE id=?",
        [accepted, id],
      );
    } else {
      const practice = {
        estudiante_id: user.estudiante_id,
        clase_id: attempt.clase_id,
        laboratorio_id: attempt.laboratorio_id,
        modalidad: "3D",
        duracion_min: Math.max(1, Math.ceil(attempt.segundos / 60)),
        ...gradeM2(attempt.pasos),
      };
      const practiceId = await insert("practicas", practice);
      await query("UPDATE intentos_simulador SET practica_id=? WHERE id=?", [
        practiceId,
        id,
      ]);
      await audit(req, {
        action: "create",
        entity: "practicas",
        entityId: practiceId,
        after: practice,
        details: { intento_id: id, rubrica: m2Rubric },
      });
    }
    return getAttempt(user, id);
  });
  return res.json(attemptResponse(result));
}
