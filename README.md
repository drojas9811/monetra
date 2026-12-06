# Monetra

App personal de gastos en Google Apps Script y Google Sheets. GitHub guarda el código. El proyecto original sigue siendo la app de uso diario hasta aprobar el cambio de producción.

## Arranque local

Usa Node **24.21.0** y **clasp 3.4.1** (instalado por npm). Desde la raíz del repo:

```sh
nvm install
nvm use
npm ci
npm test
npm run check:package
npm run dev
```

Abre http://127.0.0.1:4173. El botón de la hoja abre una vista JSON con datos de prueba. Para probar un cierre, elige el mes anterior, revisa y confirma el resumen, y usa el PIN ficticio **0000**.

Los gastos y cierres locales se guardan en `dev/data/ledger.json` y sobreviven a un reinicio. Para restaurar los datos de ejemplo, detén el servidor con Ctrl+C, ejecuta `npm run dev:reset` y vuelve a arrancar con `npm run dev`. El reset reemplaza solo el archivo local de pruebas. Para conservar pruebas distintas usa `MONETRA_DATA_FILE=/ruta/privada/ledger.json npm run dev`. Las pruebas automatizadas usan archivos temporales separados.

La interfaz local ejecuta la misma lógica de `src/code.gs` con sustitutos de Sheets, propiedades, fechas y bloqueo. La hoja tipada, los formatos, la autorización de Google, los bloqueos concurrentes y el entorno HTML de Apps Script se validan en staging.

## Cómo editar Registro

La entrada `src/index.html` es la maqueta: estructura, navegación, Resumen y
Cierre. El CSS y el JavaScript se editan en archivos propios:

| Si quieres cambiar… | Edita… |
| --- | --- |
| Un campo, etiqueta u orden del formulario | `src/registro/formulario.html` |
| La apariencia propia del formulario y sus selectores | `src/registro/estilos.css` |
| La validación en pantalla, el envío o su reintento | `src/registro/comportamiento.js` |
| Los estilos compartidos, del Resumen o del Cierre | `src/base/estilos.css` |
| La navegación, la carga de datos o el Cierre | `src/base/app.js` |
| La validación del servidor o la escritura en Sheets | `src/code.gs` |

Al enviar, Registro valida los campos y genera el identificador del intento.
La plantilla le pasa la llamada a `registrarGastoV2` mediante
`google.script.run`. En `code.gs`, `saveExpense_` escribe en
`day-to-day`. Tras guardar, la plantilla vuelve a cargar el resumen del mes.
En local, el mismo formulario usa el puente de pruebas y guarda en
`dev/data/ledger.json`.

Para agregar una sección como Presupuestos, crea su fragmento HTML y sus
archivos CSS y JS cuando los necesite. Incluye el HTML con
`<?!= include_("carpeta/archivo"); ?>` y enlaza el CSS y JS con rutas
`/assets/carpeta/archivo.css` y `/assets/carpeta/archivo.js`. Registra los
archivos en `scripts/build-apps-script.mjs` y agrega sus nombres generados a
`.claspignore`.

En local el navegador carga los archivos CSS y JS directamente.
`npm run build:apps-script` prepara `.apps-script/`: convierte esos recursos
en fragmentos HTML que Google Apps Script incluye al servir la página.
`npm run check:package` y el workflow de staging usan el mismo empaquetador
en una carpeta temporal. Edita siempre `src/`. El paquete generado se ignora
en Git.

La franja superior distingue **LOCAL · Datos de prueba** de **STAGING · Hoja
de pruebas**. El workflow de staging incluye la franja automáticamente.
Para generar ese mismo paquete a mano, usa `npm run build:apps-script -- --staging`.
La propiedad opcional `APP_ENV=staging` también activa la franja en Apps Script.

## Fuente y manifiesto

`backup/` permanece fuera de Git y conserva el formulario anterior. La app activa sirve `index.html` desde `doGet`. Se verificaron los nombres en el editor original y la lógica de los archivos locales. Queda por comparar el respaldo con la versión publicada.

`src/appsscript.json` es provisional. Usa V8, `America/Bogota` y acceso web `MYSELF` con ejecución como la cuenta que despliega. Antes de publicar, compara con el manifiesto original obtenido en lectura mediante [projects.getContent](https://developers.google.com/apps-script/api/reference/rest/v1/projects/getContent). Revisa zona horaria, dependencias, servicios y scopes antes de aprobar el nuevo manifiesto. El workflow exige la huella del manifiesto aprobado y rechaza cualquier cambio posterior hasta una nueva revisión.

Define `SPREADSHEET_ID` y `CLOSING_PIN` en **Configuración del proyecto → Propiedades del script** de cada proyecto nuevo. El primero apunta a su hoja correspondiente. Introduce los valores directamente en Google. El acceso de la web app se configura como **Solo yo** para `diegorojascifuentes@gmail.com`.

## Primera publicación en staging

1. Con la cuenta indicada, crea un proyecto de Apps Script nuevo, temporal, y una hoja privada **Monetra — Pruebas**. Reproduce la estructura con valores ficticios.
   - `day-to-day`: movimientos desde la fila 9, columnas A:G en orden fecha, concepto, monto, bolsillo, mes, medio y banco. Replica el formato de fecha y la estructura de la tabla de la hoja actual.
   - `Dashboard`: selector de mes en B1 y los ocho bolsillos con presupuestos en A3:B10. Replica las fórmulas que use la hoja para el tablero.
   - `Monthly Closing`: encabezados en fila 1, columnas A:H en orden mes, bolsillo, presupuesto, gastado, saldo, sobrante, estado y fecha de cierre.
2. Configura las propiedades con la hoja de prueba y un PIN ficticio. Valida el manifiesto y autoriza OAuth con la cuenta indicada usando un cliente propio de escritorio. Habilita la Apps Script API para la cuenta y para el proyecto de Google Cloud que corresponda. [Guía de clasp](https://github.com/google/clasp)

   ```sh
   npx --no-install clasp --auth .clasprc.staging.json login --creds /ruta/privada/cliente-oauth.json
   npx --no-install clasp --auth .clasprc.staging.json --json show-authorized-user
   npm run check:package
   ```

3. Publica la primera versión manualmente. Usa los comandos de la siguiente sección con un archivo `.clasp.staging.json` (mismo formato, ID del proyecto de pruebas) y credenciales `.clasprc.staging.json`. Guarda el ID del despliegue web de pruebas. Comprueba que puedas abrir la URL con tu cuenta y que una sesión sin tu cuenta quede fuera. Verifica el registro en la hoja, la consulta mensual y un cierre de un mes anterior.
4. Para las siguientes versiones de staging configura el entorno **staging** en GitHub. Agrega como variables `STAGING_SCRIPT_ID`, `STAGING_DEPLOYMENT_ID`, `STAGING_OWNER_EMAIL` y `STAGING_MANIFEST_SHA256` (salida de `npm run check:package` tras revisar el manifiesto). Guarda el contenido del archivo de autenticación de clasp en el secreto `STAGING_CLASP_AUTH`. Protege el entorno para publicar desde `main` y agrega aprobación si tu plan lo permite. Tras incorporar el workflow en `main`, usa **Actions → Publicar Monetra en staging → Run workflow**, desde `main`. [GitHub Actions](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)

## Producción después de la aprobación

Respalda la hoja real, concilia los totales y verifica compatibilidad con los movimientos y cierres históricos. Crea un proyecto nuevo de producción, configúralo con las propiedades de la hoja existente y publica con tu cuenta. Haz la transición a su URL cuando pase la verificación. Desde ese momento registra los gastos en la URL nueva. El proyecto original queda como respaldo y el despliegue de staging se archiva tras la transición.

### Comandos manuales de publicación y reversión

Parte de un commit o tag con CI aprobado y el árbol de trabajo limpio. Crea `.clasp.production.json` en la raíz con el siguiente contenido, cambiando el marcador por el ID **del proyecto nuevo**, y mantenlo fuera de Git:

```json
{"scriptId":"ID_DEL_PROYECTO_NUEVO","rootDir":".apps-script"}
```

En la misma sesión de terminal define esta función. Para publicar en staging, cambia ambos nombres de archivo por sus equivalentes de staging y usa `npm run build:apps-script -- --staging`.

```sh
monetra_clasp() {
  npx --no-install clasp --project .clasp.production.json --auth .clasprc.production.json "$@"
}

monetra_clasp login --creds /ruta/privada/cliente-oauth.json
monetra_clasp --json show-authorized-user
npm test
npm run check:package
npm run build:apps-script
monetra_clasp show-file-status
monetra_clasp open-script
monetra_clasp list-deployments
```

Comprueba que el usuario OAuth sea el dueño, que `open-script` abra el proyecto nuevo correcto y que los archivos elegidos coincidan con la salida de `npm run check:package`. Antes de actualizar, anota el ID del despliegue activo y su versión. `push` reemplaza el código editable en el proyecto seleccionado. Ejecuta estos comandos solo tras confirmar el destino y la autorización correspondientes.

```sh
monetra_clasp push
monetra_clasp create-version "$(git rev-parse --short HEAD)"
monetra_clasp list-versions
```

Para la primera publicación, reemplaza `NUEVA_VERSION` con el número informado y verifica que el despliegue web tenga acceso **Solo yo**. En las siguientes publicaciones, actualiza el despliegue existente para conservar su URL:

```sh
# Primera publicación
monetra_clasp create-deployment -V NUEVA_VERSION -d "Monetra"

# Actualizar el despliegue existente
monetra_clasp update-deployment ID_DESPLIEGUE -V NUEVA_VERSION -d "Monetra $(git rev-parse --short HEAD)"
monetra_clasp list-deployments
```

Para revertir código, apunta el mismo despliegue a la versión anterior y verifica la URL:

```sh
monetra_clasp update-deployment ID_DESPLIEGUE -V VERSION_ANTERIOR -d "Reversión de Monetra"
monetra_clasp list-deployments
```

Revertir una versión no cambia las filas de Sheets. Si una versión modificó datos, detén temporalmente el registro, identifica las filas afectadas, concilia con el respaldo y conserva los movimientos válidos posteriores antes de restaurar o corregir la hoja. [Versiones y despliegues de Apps Script](https://developers.google.com/apps-script/concepts/deployments)
