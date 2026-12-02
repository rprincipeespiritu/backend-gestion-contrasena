# Validar CifraLock en dev (PowerShell)

El frontend y el backend son repositorios separados. Ejecuta cada uno en una terminal distinta. Estos cambios necesitan ambos servicios y la actualización del esquema de PostgreSQL.

## Requisitos

- Node.js 22 y npm.
- PostgreSQL de desarrollo. Puedes usar el contenedor incluido con Docker Desktop abierto, o una instalación propia.
- Usa una base local/de pruebas: `db:push` modifica la base indicada por `DATABASE_URL`. No uses la URL de Railway/producción para esta validación.

## 1. Preparar backend y base local

```powershell
cd C:\Portafolio\No-Sap\Cifralock\backend-gestion-contrasena
git switch dev
npm ci

# Solo si aún no tienes .env: este comando conserva cualquier archivo existente.
if (!(Test-Path .env)) { Copy-Item .env.development.example .env }

# Con Docker Desktop: crea/inicia PostgreSQL local en el puerto 5433.
docker compose -f compose.dev.yml up -d --wait

# Añade parentId y su relación; las carpetas existentes quedan en el nivel principal.
npm run db:push
npm run dev
```

Si ya tienes PostgreSQL propio, omite Docker y ajusta `DATABASE_URL` en `.env` antes de ejecutar `db:push`. El ejemplo usa una base independiente llamada `cifralock_dev` y guarda sus datos en un volumen Docker. Los datos de producción no aparecen en esta base; crea una cuenta local de prueba.

En `.env`, confirma `FREE_ITEM_LIMIT=100`, `PORT=4000`, `FRONTEND_URL=http://localhost:3000` y un `JWT_SECRET` local. Si conservas una configuración antigua con `FREE_ITEM_LIMIT=50`, esa variable prevalece sobre el nuevo valor predeterminado: cámbiala a `100` y reinicia el backend. AWS, correo y Paddle no son necesarios para probar carpetas y notas locales.

API: http://localhost:4000/health

## 2. Iniciar frontend en otra terminal

```powershell
cd C:\Portafolio\No-Sap\Cifralock\frontend-gestion-contrasena
git switch dev
npm ci
$env:NEXT_PUBLIC_API_URL = "http://localhost:4000"
npm run dev -- --webpack
```

Abre http://localhost:3000. Se usa Webpack porque Turbopack presentó un fallo en este equipo. La variable anterior solo afecta a esa terminal y evita que un `.env.local` antiguo apunte al backend de producción.

En futuras sesiones, con dependencias y esquema ya preparados, basta con ejecutar `npm run dev` en el backend y los dos últimos comandos del frontend. Si usas Docker, vuelve a iniciar su contenedor cuando esté detenido. Detén cada servidor con Ctrl+C.

## 3. Comprobar subcarpetas

1. Crea `Trabajo` con el botón junto a **Carpetas**.
2. Pulsa **+** en la fila `Trabajo` y crea `SAP`. La carpeta superior debe estar preseleccionada.
3. Crea `Desarrollo` dentro de `SAP`. Expande/contrae cada nivel con la flecha.
4. En **Añadir elemento**, crea una nota y selecciona `Trabajo / SAP / Desarrollo`. También puedes editar un registro existente y cambiar su carpeta.
5. Entra en la subcarpeta y verifica el registro. Recarga la página, desbloquea de nuevo y comprueba que la estructura persista.
6. Elimina una carpeta de prueba: sus registros directos quedan sin carpeta; sus subcarpetas directas pasan al nivel principal, conservando descendientes y registros. La confirmación explica este comportamiento.

Los contadores y filtros muestran los registros directamente guardados en cada carpeta. Los selectores muestran la ruta completa para distinguir subcarpetas del mismo nombre. Las importaciones con nombres planos siguen usando carpetas principales.

## 4. Comprobar el límite gratuito

Usa una cuenta local cuyo **Plan y suscripción** diga **Plan gratuito**, no Premium ni prueba activa. Para crear una sin activar la prueba, abre http://localhost:3000/register y desmarca la prueba gratuita si aparece seleccionada.

Verifica que el plan indique **100 elementos**. Para probar el límite sin escribir notas a mano, genera este CSV de datos ficticios en la carpeta temporal:

```powershell
$csvPath = Join-Path $env:TEMP 'cifralock-prueba-101.csv'
1..101 | ForEach-Object {
    [pscustomobject]@{
        name = "Prueba local $_"
        username = "usuario$_@example.test"
        password = "Solo-datos-ficticios-$_"
        url = "https://example.test"
    }
} | Export-Csv -LiteralPath $csvPath -NoTypeInformation -Encoding utf8
$csvPath
```

Importa el CSV en una cuenta gratuita local vacía: deben guardarse como máximo 100 registros activos. Si ya tiene registros, quedan menos plazas. El registro 101 debe rechazarse; mover uno a la papelera libera una plaza. La restauración también respeta el límite. Las carpetas no consumen plazas.

## 5. Pruebas automáticas

```powershell
cd C:\Portafolio\No-Sap\Cifralock\backend-gestion-contrasena
npm test
npx tsc --noEmit
npx prisma validate

cd ..\frontend-gestion-contrasena
node ..\backend-gestion-contrasena\node_modules\tsx\dist\cli.mjs --test test/folders.test.ts
npm run build -- --webpack
```

Las pruebas HTTP usan autenticación real y dobles de base de datos en memoria; no requieren PostgreSQL ni escriben en tu bóveda. La prueba manual con PostgreSQL comprueba persistencia y las relaciones al eliminar carpetas. `prisma validate` requiere la variable `DATABASE_URL` del `.env`, pero no conecta a la base. La compilación descarga las fuentes de Google si no están en caché.

## Futuro pase a producción

Al publicar estos cambios será necesario actualizar el esquema de la base de producción antes de arrancar el backend nuevo y establecer `FREE_ITEM_LIMIT=100` si Railway conserva un valor explícito de `50`. Se debe desplegar primero el backend y luego el frontend. Esta guía corresponde únicamente a la validación local en `dev`.
