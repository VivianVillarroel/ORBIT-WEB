# Publicar ORBIT en MonsterASP.NET

El paquete contiene el frontend, la API, las dependencias de producción y el
web.config de IIS. HttpPlatform arranca server/index.js y asigna un puerto de
loopback a Node. El frontend y /api quedan en el dominio del sitio.
[Guía de Node.js de MonsterASP.NET](https://help.monsterasp.net/websites/frameworks/nodejs)

## Preparar el paquete

En Windows, con Node.js 22.16 o posterior disponible en PATH, ejecuta en la raíz
del repositorio el comando que corresponda.

~~~powershell
node deploy/monsterasp/package.mjs
node deploy/monsterasp/package.mjs --include-qa-assets
~~~

El primero genera .private/monsterasp/orbit-monsterasp.zip. El segundo genera
.private/monsterasp/orbit-monsterasp-pruebas.zip con el cubo GLB y la guía PDF de
la clase ORBIT QA. Los ZIP usan el lockfile e incluyen las dependencias de
producción. Los secretos, respaldos y credenciales de cuentas quedan fuera del
paquete.

## Configurar el sitio

En el panel de MonsterASP, abre el sitio y entra en **Scripting → Environment
variables**. Crea estas variables con los datos del sitio y de la base. Pega los
valores privados directamente en el panel.
[Variables de entorno en MonsterASP.NET](https://help.monsterasp.net/websites/configuration/environment-variables)

| Variable | Valor |
| --- | --- |
| APP_ORIGIN | URL HTTPS del sitio, sin ruta, como https://tu-sitio.example |
| SESSION_SECRET | Secreto aleatorio de al menos 48 caracteres, exclusivo de este sitio |
| DB_HOST | Servidor de base de datos con su nombre DNS |
| DB_PORT | 3306 o el puerto indicado por el proveedor |
| DB_NAME | Nombre de la base |
| DB_USER | Usuario de la base |
| DB_PASSWORD | Contraseña de la base |
| DB_TLS | true para la base remota de MonsterASP |

Genera el secreto de sesión localmente con este comando.

~~~powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
~~~

En **HTTPS**, activa el certificado del dominio y la redirección a HTTPS.
El web.config arranca Node en modo producción y confía en el salto directo de
IIS. HttpPlatform asigna PORT; el sitio accede a Node por 127.0.0.1.
[HTTPS en MonsterASP.NET](https://help.monsterasp.net/domains-https/https/https-redirect)

La base MariaDB que contiene ORBIT QA ya tiene el esquema. Para una base nueva,
crea la base y ejecuta npm run db:migrate desde el repositorio local con sus
credenciales de migración antes de abrir el sitio. Para una instalación de
producción, la comprobación del proyecto exige MySQL LTS y permisos por tabla.
[Comprobación de producción](../../docs/DEPLOYMENT.md#cuenta-de-ejecución-y-preflight)

## Subir y verificar

1. Sube el ZIP en **Files** y extráelo en /wwwroot. Abre esa carpeta y comprueba
   que web.config, package.json, server, orbit-web y node_modules estén en su
   primer nivel. Usa la opción para reiniciar el pool si hay archivos de una
   versión anterior en uso. [Subir y extraer ZIP](https://help.monsterasp.net/websites/deploy/zip-file)
2. Reinicia la aplicación tras guardar sus variables de entorno. Abre el
   dominio por HTTPS y consulta /health/ready. La respuesta esperada es
   {"ok":true}. Prueba el inicio de sesión, el panel y la clase ORBIT QA si
   usaste el ZIP de pruebas.
3. En futuras actualizaciones, conserva orbit-web/uploads en el alojamiento.
   ORBIT usa esa carpeta para los modelos y PDF subidos desde el panel.

Si la aplicación no arranca, revisa **Logs → HttpPlatform debug** y confirma que
el entorno ejecuta Node.js 22.16 o posterior.
[Diagnóstico de Node.js en MonsterASP.NET](https://help.monsterasp.net/troubleshooting/logs/nodejs-logging)
