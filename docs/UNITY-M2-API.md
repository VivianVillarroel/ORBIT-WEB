# Integración de Unity M2 con ORBIT

El estudiante abre M2 desde el panel y la build WebGL reutiliza su sesión de ORBIT. La build crea un intento para la clase y el laboratorio asignados, envía los pasos realizados y entrega con `{}`. ORBIT calcula el puntaje sobre 100, lo guarda en **Mis prácticas** y devuelve la confirmación a la build. Este flujo funciona con la sesión iniciada por contraseña o por Google y evita un segundo inicio de sesión dentro de Unity.

El backend de ORBIT ya implementa las rutas y la rúbrica descritas aquí. En el proyecto Unity queda conectar las acciones del simulador a esas rutas y exportar la nueva build. El panel actual abre M2 con la URL del modelo y ofrece un formulario genérico. La sección [Apertura desde el panel](#apertura-desde-el-panel) detalla la adaptación del panel y cómo puede funcionar la build mientras se completa ese cambio.

## Dominios y entornos

| Uso | Origen |
| --- | --- |
| API de producción para Unity | `https://apiorbit.hermesoft.com` |
| Web, panel y build oficial de M2 | `https://orbit.hermesoft.com` |
| API y web en desarrollo local | `http://localhost:3000` |

En producción, configura `APP_ORIGIN=https://orbit.hermesoft.com`. Los dos hosts deben dirigir a la misma aplicación Node, base MySQL y almacén de sesiones. En local, sirve el panel y la build con el mismo servidor, host y puerto. Las rutas de este documento ya incluyen `/api`.

## Autenticación web con la sesión del panel

1. Abre el HTML de la build en `https://orbit.hermesoft.com/simuladores/m2/index.html`, dentro del iframe del panel o en una pestaña del mismo dominio. El navegador envía automáticamente la cookie `orbit_sid` de ORBIT, que es `HttpOnly`.
2. Desde `WebShell.html`, consulta `GET /api/auth/me` con `credentials: "same-origin"`. Usa `user.id`, `user.rol`, `user.estudiante_id` y `csrf` de la respuesta. Solo un `user.rol === "estudiante"` con perfil de estudiante puede abrir un intento evaluado. Para el docente, habilita la vista de prueba sin llamadas a las rutas de intentos.
3. Envía los POST de intentos al mismo origen con `Content-Type: application/json` y `X-CSRF-Token: <csrf>`. Mantén el CSRF en memoria de JavaScript. La URL de la build lleva únicamente los IDs de clase y laboratorio. ORBIT vincula el intento al estudiante de la sesión.
4. Si la sesión vence, conserva el intento pendiente y pide iniciar sesión en `/login.html` desde la página principal o una pestaña. El login actual vuelve al panel. Reabre la misma práctica en la pestaña original, consulta de nuevo `/api/auth/me` y recupera el pendiente solo si coincide la cuenta. Ante `419`, primero consulta `/api/auth/me` para obtener el CSRF vigente. Si la cuenta coincide, repite una vez la operación con los mismos datos.

## Alternativa con Bearer para un cliente independiente

Usa este modo si distribuyes Unity fuera de la web de ORBIT. Sirve la build independiente por HTTP en local o HTTPS en producción. Configura el origen de la API por entorno y llama a `POST https://apiorbit.hermesoft.com/api/auth/token` con `Content-Type: application/json`.

```json
{
  "email": "estudiante@example.com",
  "password": "contraseña del estudiante"
}
```

Respuesta `200` de ejemplo. El campo `user` incluye los datos públicos de la cuenta.

```json
{
  "token": "<token-opaco>",
  "tipo": "Bearer",
  "vence_en": "2026-11-29T21:00:00.000Z",
  "user": {"id": 26, "rol": "estudiante", "estudiante_id": 19}
}
```

- Envía `Authorization: Bearer <token>` en cada llamada privada y usa `credentials: "omit"`. El preflight CORS admite `Authorization` y `Content-Type`. La cookie de la web se usa en `orbit.hermesoft.com` y los archivos protegidos de la build oficial se sirven desde ese mismo host.
- Guarda el token en memoria. Dura ocho horas y se revoca con `POST /api/auth/logout` y cuerpo `{}`. `GET /api/auth/me` devuelve `user`. Tras recargar la build independiente, vuelve a autenticar a la misma cuenta antes de recuperar un intento local. Las cuentas que usan Google pueden entrar por el flujo web del panel.

### Transporte común para WebGL

En modo web, llama a `orbitRequest("/api/auth/me")` y pasa el `csrf` que recibas al hacer un POST. En modo independiente, configura `apiOrigin` con `https://apiorbit.hermesoft.com` y pasa `mode: "bearer"` tanto para `/api/auth/token` como para las llamadas privadas. Añade `token` una vez autenticado.

```javascript
async function orbitRequest(path, {
  mode = "web",
  apiOrigin = window.location.origin,
  method = "GET",
  csrf,
  token,
  body,
} = {}) {
  const web = mode === "web";
  const headers = new Headers();
  if (web && method !== "GET" && csrf) headers.set("X-CSRF-Token", csrf);
  if (!web && token) headers.set("Authorization", `Bearer ${token}`);
  if (body !== undefined) headers.set("Content-Type", "application/json");

  const url = web ? path : new URL(path, apiOrigin);
  const response = await fetch(url, {
    method,
    headers,
    credentials: web ? "same-origin" : "omit",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.error || `Error HTTP ${response.status}`);
    error.status = response.status;
    error.fields = data?.fields;
    error.retryAfter = response.headers.get("Retry-After");
    throw error;
  }
  return data;
}
```

## Apertura desde el panel

El panel debe conservar la clase al abrir M2 desde **Mis clases** y pasar ambos IDs al `src` del iframe y al enlace de ventana completa. Con un laboratorio abierto desde el catálogo, el estudiante elige la asignación antes de iniciar la evaluación. En el iframe usa una ruta del mismo origen, como en este ejemplo.

```text
/simuladores/m2/index.html?clase_id=12&laboratorio_id=4
```

En modo evaluado, la build realiza la entrega y el panel muestra el resultado al abrir **Mis prácticas** (`/panel.html#/practicas`). En esa vista el panel ya consulta el historial al entrar. En la adaptación del panel, oculta el formulario genérico **Guardar práctica** para M2 asignado. `POST /api/practicas` rechaza el M2 asignado con `409` y un `puntaje` enviado por el cliente con `422`.

### Si la build se abre sin IDs

La build puede elegir la práctica con la sesión web actual, incluso desde el iframe del panel actual. Aplica la misma selección con Bearer en la build independiente.

1. Llama a `GET /api/clases`. Devuelve `{ "items": [...] }` con `id`, `nombre`, `estado` y `mi_nota`. Ofrece las clases activas.
2. Llama a `GET /api/clases/{clase_id}/laboratorios`. Devuelve `{ "items": [...] }` con `id`, `nombre`, `modelo_url`, `fecha_limite` y `mi_mejor_puntaje`. Ofrece las asignaciones cuyo `modelo_url` es `simuladores/m2/index.html`. Conserva el par elegido. Si hay varias opciones, muestra la clase y el laboratorio para que el estudiante seleccione la asignación correcta.
3. Si el enlace ya trae ambos IDs, léelos de `URLSearchParams` como enteros positivos y usa ese par. Si faltan o son inválidos, muestra el selector. Si el estudiante carece de una asignación válida, muestra esa situación y, si habilitas práctica libre, ejecútala sin crear un intento evaluado.

La API verifica al iniciar, registrar y entregar un intento en curso que la clase esté activa, el estudiante esté inscrito, el laboratorio esté asignado y publicado, y M2 esté habilitado. También aplica el ámbito de acceso, Premium cuando corresponda y la fecha límite. El día marcado como fecha límite está incluido según la hora de Bolivia.

## Rutas de intentos

| Operación | Método y ruta | Cuerpo JSON | Respuesta correcta |
| --- | --- | --- | --- |
| Iniciar | `POST /api/practicas/intentos` | `{"clase_id":12,"laboratorio_id":4,"solicitud_id":"b2026c2b-7705-4b9a-9a04-b140a9638d19"}` | `201` al crear, `200` al recuperar el mismo intento |
| Consultar | `GET /api/practicas/intentos/{id}` | — | `200` |
| Registrar un paso | `POST /api/practicas/intentos/{id}/pasos` | `{"paso":"cargar_material"}` | `200` |
| Entregar y obtener el puntaje | `POST /api/practicas/intentos/{id}/entrega` | `{}` | `200` |
| Consultar historial | `GET /api/practicas?clase_id=12&laboratorio_id=4` | — | `200`, con `{ "items": [...] }` |

Respuesta de inicio. Las rutas de consulta, paso y entrega devuelven la misma estructura.

```json
{
  "id": 41,
  "clase_id": 12,
  "laboratorio_id": 4,
  "rubrica": "m2-v1",
  "estado": "en_curso",
  "vence_en": "2026-11-26T15:00:00.000000-04:00",
  "pasos_aceptados": 0,
  "siguiente_paso": "cargar_material",
  "resultado": null
}
```

Tras entregar, `estado` es `entregado`, `siguiente_paso` es `null` y `resultado` contiene el puntaje y el ID de la práctica. El `id` de primer nivel identifica el intento y `resultado.practica_id` identifica la fila del historial.

```json
{
  "practica_id": 31,
  "puntaje": 100,
  "completada": true
}
```

La API suma los puntos de los pasos aceptados, registra la duración del intento y guarda una fila en **Mis prácticas**. Una entrega parcial puede tener un puntaje de 0 a 90 y se registra con `completada: false`. En el historial, `completada` es un indicador numérico `0` o `1`. En `resultado` es un booleano. La nota final del curso se registra desde el panel docente.

## Eventos de Unity y rúbrica `m2-v1`

Emite los identificadores de esta tabla cuando ocurra cada transición exitosa. El servidor aplica la secuencia y el tiempo de ciclo a los eventos que informa WebGL.

| Orden | ID que recibe la API | Punto de integración en M2 | Puntos |
| --- | --- | --- | ---: |
| 1 | `cargar_material` | La pieza se suelta dentro del destino válido y `loaded` pasa a verdadero. | 10 |
| 2 | `cerrar_puerta` | `SetDoor(true)` confirma el cierre después de cargar la pieza. | 15 |
| 3 | `energizar` | La interacción con el seccionador deja `Powered` e `IoChecked` en verdadero. | 15 |
| 4 | `ensenar_toma` | `Teach(true)` acepta el punto de toma. | 15 |
| 5 | `ensenar_deposito` | `Teach(false)` acepta el punto de depósito después de la toma. | 15 |
| 6 | `iniciar_ciclo` | `state.Start()` devuelve `true` en el arranque con una pieza cargada. | 5 |
| 7 | `depositar_pieza` | `Pieces` aumenta y la pieza queda en la bandeja. La API acepta el paso a partir de ocho segundos desde que registró `iniciar_ciclo`. | 15 |
| 8 | `aislar_celda` | El estudiante baja el seccionador a 0 después del depósito, con la celda sin movimiento y sin rearme pendiente. | 10 |

### Cambios en el proyecto Unity

Las rutas siguientes son relativas a la raíz del proyecto `OrbitM2`.

- `Assets/Scripts/CellLab.cs` y `Assets/Scripts/CellState.cs` contienen las interacciones y el estado. En modo evaluado, guía las acciones válidas en el orden de la tabla. Evita avanzar o consumir una transición de la rúbrica fuera de orden. Mantén disponibles las acciones de seguridad y recuperación durante la práctica. Emite un evento por transición exitosa. Para `aislar_celda`, comprueba que la operación del seccionador se hizo después del depósito y confirma `Pieces > 0`, `!Powered`, `!Running` y `!RecoveryRequired`.
- `Assets/Plugins/WebGL/Orbit.jslib` conecta C# con JavaScript. Amplía el `mergeInto(LibraryManager.library, { ... })` existente con esta entrada. [Documentación de Unity sobre llamadas de C# a JavaScript](https://docs.unity.com/en-us/engine/6000.0/manual/platform-specific/webgl/develop/interactingwithbrowserscripting/web-interacting-browser-js-to-unity)

  ```javascript
  OrbitM2Step: function (pointer) {
    window.dispatchEvent(new CustomEvent("orbit:m2-step", {
      detail: { paso: UTF8ToString(pointer) },
    }));
  },
  ```

- En `CellLab.cs`, declara la función importada y llama a `EmitPracticeStep("cargar_material")` en la primera transición válida. Haz lo mismo con los demás IDs en sus puntos de éxito.

  ```csharp
  #if UNITY_WEBGL && !UNITY_EDITOR
  [System.Runtime.InteropServices.DllImport("__Internal")]
  private static extern void OrbitM2Step(string paso);
  #endif

  private static void EmitPracticeStep(string paso)
  {
  #if UNITY_WEBGL && !UNITY_EDITOR
      OrbitM2Step(paso);
  #endif
  }
  ```

- `WebShell.html` gestiona `/api/auth/me`, la selección de clase, el intento, la cola y el estado de guardado. Instala el listener de `orbit:m2-step` antes de habilitar los controles evaluados. El listener añade `event.detail.paso` a la cola del intento activo. Habilita la interacción evaluada tras confirmar el inicio con la API. Conserva `orbit:guide` para las instrucciones visuales y `OrbitDownload` para la descarga del informe local.

## Guardado del intento y de la entrega

1. **Iniciar.** Cuando el estudiante seleccione **Iniciar práctica**, genera un UUID v4 en minúsculas con `crypto.randomUUID()`. Antes del primer POST, guarda en `sessionStorage` el `solicitud_id` y el contexto, con una clave por modo de autenticación, cuenta, clase y laboratorio. Añade el `id` al recibirlo. Si se pierde la respuesta de inicio, repite el POST con el mismo UUID. Genera un UUID nuevo al comenzar otra ejecución.
2. **Registrar.** Guarda cada evento pendiente en la misma entrada de `sessionStorage` y envíalos en serie. Usa `pasos_aceptados` y `siguiente_paso` para conciliar la cola. Quita los eventos confirmados. Si se pierde una respuesta, consulta el intento o reenvía el mismo paso. Un paso ya aceptado se puede repetir mientras el intento siga en curso. Envía `depositar_pieza` a partir de ocho segundos desde que recibiste la confirmación de `iniciar_ciclo`. Si la API indica que el depósito fue anticipado, conserva el evento y reinténtalo tras la espera.
3. **Entregar.** Marca la entrega como pendiente en `sessionStorage` al ocurrir `aislar_celda` o al pulsar **Finalizar con avance parcial**. Para la entrega completa, confirma todos los pasos, incluido el aislamiento, antes de hacer `POST /api/practicas/intentos/{id}/entrega` con `{}`. En la entrega parcial, sincroniza primero los pasos pendientes y deja claro qué avance se enviará. Mientras guardas, desactiva el botón de entrega y muestra **Guardando resultado…**. Si falla la llamada, muestra **Reintentar guardado** y conserva el mismo intento. Repetir `/entrega` devuelve el resultado ya guardado cuando la primera llamada sí llegó al servidor.
4. **Confirmar.** Mantén visible el estado de guardado al terminar el recorrido 3D. Muestra **Práctica guardada** y `resultado.puntaje` sobre 100 solo después de recibir `estado: "entregado"` con `resultado`. Retira el pendiente de `sessionStorage` y ofrece **Ver mis prácticas**. La práctica entregada se puede verificar con `GET /api/practicas?clase_id=12&laboratorio_id=4` buscando `resultado.practica_id` entre los `items`.
5. **Recuperar tras una recarga.** Vuelve a verificar la cuenta y el contexto. Si ya tienes el `id`, consulta el intento. Si conservas solo el UUID, repite el inicio con ese UUID. Si está `entregado`, presenta el resultado guardado. Si sigue `en_curso`, concilia la cola y termina cualquier entrega pendiente. Si la escena 3D se reinició y no hay una entrega pendiente ni un estado de escena restaurable, permite sincronizar y entregar el avance parcial o empezar otra ejecución. El intento vence dos horas después de iniciarse. Si está `vencido`, ofrece un intento nuevo.

`sessionStorage` conserva el pendiente durante recargas en la misma pestaña. Guarda únicamente IDs, eventos pendientes y la marca de entrega. El token Bearer y el CSRF permanecen en memoria de la build. Abre la ventana completa antes de iniciar o usa el botón de pantalla completa de la build durante el intento para conservar la misma ejecución. El avance que ya recibió la API queda en el servidor. El puntaje aparece en el historial después de la entrega confirmada.

| Respuesta | Qué hacer en Unity |
| --- | --- |
| `401`, `419` | Validar la sesión con `/api/auth/me` y volver a autenticar cuando corresponda. Reanudar únicamente con la misma cuenta. |
| `402`, `403`, `404` | Mostrar el mensaje de la API. Actualizar las asignaciones disponibles si cambió el acceso. |
| `409` | Si existe un intento, consultarlo y mostrar el detalle devuelto. Puede indicar secuencia, espera del ciclo, vencimiento, entrega previa o cambios de disponibilidad. |
| `415`, `422` | Verificar el tipo de contenido, los IDs, el UUID y los nombres de los eventos. Mostrar `error` y usar `fields` si viene en la respuesta. |
| `429` | Mostrar el límite temporal y respetar `Retry-After` si está disponible para el cliente. |
| Error de red o `5xx` | Mantener el contexto del intento y permitir un reintento con los mismos identificadores. |

## Preparación y publicación

1. En ORBIT, aplica `npm run db:migrate` para crear `intentos_simulador`. Concede `SELECT`, `INSERT` y `UPDATE` sobre ella al usuario de ejecución. Para la prueba integrada, prepara una clase activa, un estudiante inscrito y un laboratorio publicado con `modelo_url=simuladores/m2/index.html` asignado a esa clase.
2. El proyecto de referencia usa Unity `6000.3.3f1`. Su menú **Orbit → Exportar M2 para la web** regenera la escena y copia `WebShell.html` como `index.html`. Mantén la integración en los archivos fuente. `Assets/Editor/OrbitBuild.cs` calcula la salida para la estructura del repo ORBIT. Si trabajas con una copia independiente de Unity, ajusta la ruta de exportación antes de generar el paquete.
3. Publica el `index.html` generado, `Build/` y los recursos de la exportación en `orbit-web/simuladores/m2/` para servirlos desde `https://orbit.hermesoft.com/simuladores/m2/index.html`. ORBIT protege estos archivos con la sesión web y el acceso al laboratorio. Para probar en local, abre la misma ruta desde `http://localhost:3000` con sesión iniciada. Una distribución independiente se aloja por separado y conecta por Bearer.
4. En pruebas, habilita `UNITY_WEBGL_ENABLED=true` en la instancia que sirve M2 y la API. Completa los criterios de abajo y luego activa el mismo valor en la configuración de producción al publicar la build.

## Criterios de entrega para el Codex de Unity

- Un estudiante con sesión iniciada abre M2 en el iframe o en su pestaña sin repetir el login. Con los IDs del enlace se abre la asignación correcta. Sin IDs, puede seleccionarla en la build. Una cuenta distinta no puede acceder al intento.
- Una ejecución completa registra los ocho pasos en orden y muestra **100/100** después de la respuesta de la API. El mismo puntaje aparece en **Mis prácticas**.
- Una ejecución que solo carga el material y cierra la puerta entrega **25/100** y figura como incompleta. El depósito anticipado y los eventos fuera de orden devuelven `409`.
- Un fallo de conexión al iniciar, sincronizar o entregar se puede reintentar con el mismo intento. Si la respuesta se pierde, una recarga en la misma pestaña recupera el pendiente y el historial muestra una sola entrega.
- Una sesión web vencida permite recuperar la entrega después de autenticar a la misma cuenta. El docente puede usar la vista de prueba sin registrar un intento evaluado.
- Si se distribuye la build independiente, verifica el inicio de sesión con Bearer, la entrega por `apiorbit.hermesoft.com` y la reautenticación después de revocar o vencer el token.
