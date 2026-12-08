# Syndeo · Intranet de facturas (Fase 1)

App web para que los clientes de una asesoría envíen sus facturas con una foto, eligiendo antes si es de **compra** o de **venta**. Incluye altas de clientes por la asesoría con código de activación.

**Stack:** Next.js (React, solo cliente) · Supabase (Auth, PostgreSQL con RLS, Storage privado, región UE) · Vercel · GitHub.

## Cómo funciona

| Quién | Qué hace |
|---|---|
| **Administrador de la asesoría** (`/admin`) | Da de alta clientes (nombre o razón social, NIF/CIF, email, teléfono) → recibe un **código de activación** de un solo uso (30 días) para enviárselo. Ve las facturas recibidas, filtra por tipo y cliente, da de baja clientes y edita los datos de contacto de la asesoría. |
| **Cliente** (`/inicio`) | Activa su cuenta con el código (`/activar`), elige **Compra** o **Venta** y se abre la cámara (en ordenador, el selector de ficheros: foto o PDF). La IA lee la factura y rellena los datos; el cliente revisa la foto y los datos, puede repetir la foto, añadir páginas o corregir cualquier campo, y confirma. Solo entonces se guarda: la factura en PDF y sus datos. |

Detalles:

- Las fotos se comprimen en el navegador (JPEG, lado máximo 2200 px) y se unen en **un PDF por factura** (una página por foto, sin librerías: `lib/pdf.ts`).
- **Lectura con IA** (`app/api/extraer`, se ejecuta en Estocolmo): solo para clientes con sesión activa; no guarda nada, devuelve los datos para que el cliente los revise. Usa el primer proveedor con clave configurada en Vercel (o el que diga `LECTURA_PROVEEDOR`): `GEMINI_API_KEY` (Google, nivel gratuito; en la UE no entrena con los datos), `MISTRAL_API_KEY` (UE), `DEEPSEEK_API_KEY` (servidores en China: revisar RGPD) o Vercel AI Gateway (necesita saldo comprado; el gratuito no incluye modelos con visión). Modelo configurable con `MODELO_LECTURA`. Sin ninguna clave, el cliente escribe los datos a mano.
- **Datos de la factura** (`datos_factura`): proveedor o cliente, NIF, número, fecha, base, IVA, retención y total, en `numeric(14,2)` (nunca coma flotante). Se guarda también lo que leyó la IA y si el cliente lo corrigió (`origen`: `ia`, `ia_corregido`, `manual`), y si los importes cuadran (`cuadra`).
- No se puede guardar dos veces la misma factura: mismo número y mismo NIF de la contraparte, o el mismo fichero.
- Cada fichero lleva su huella SHA-256: la misma factura no se puede enviar dos veces.
- Los ficheros van a un bucket **privado** (`facturas/{asesoria}/{cliente}/{documento}/{página}`) y solo se ven con URLs firmadas de 5 minutos.
- Toda la seguridad está en la base de datos (políticas RLS + funciones): cada cliente ve solo lo suyo; cada administrador, solo su asesoría.
- Sin código válido no se puede crear ninguna cuenta (un disparador en `auth.users` lo exige).

## Estructura

```
app/
  entrar/            login
  activar/           activación con código (/activar?codigo=XXXX-XXXX)
  recuperar/         pedir enlace para nueva contraseña
  nueva-contrasena/  fijar contraseña desde el enlace
  inicio/            cliente: Compra / Venta + enviadas
  admin/             administrador: facturas, clientes, asesoría
components/          sesión y piezas de interfaz
lib/                 cliente de Supabase, compresión y huella de imágenes
supabase/migrations/ esquema completo de la base de datos
```

## Modelo de datos

`asesorias` → `clientes` → `documentos` (tipo `compra`/`venta`, estado `subido`/`recogido`/`procesado`) → `archivos` (el PDF de la factura) y `datos_factura` (los datos confirmados por el cliente).
`perfiles` enlaza cada usuario de Supabase Auth con su asesoría y su rol (`cliente` / `admin`). `codigos_activacion` guarda solo el hash del código.

Funciones expuestas (RPC): `comprobar_codigo`, `crear_cliente`, `regenerar_codigo`, `dar_de_baja`, `facturas_duplicadas`, `factura_repetida`, `registrar_factura`.

### Conectar otra app

La otra aplicación (panel de la asesoría, programa contable…) puede leer de las mismas tablas:

- **Facturas pendientes:** `documentos` con `estado = 'subido'`, su PDF en `archivos.ruta` (bucket `facturas`) y sus datos en `datos_factura`.
- **Marcar como recogida:** `update documentos set estado = 'recogido', recogido_en = now()`. El cliente lo ve como «Recibida».
- Desde un servidor, con la clave `service_role` (nunca en el navegador); o con un usuario administrador, respetando RLS.

## Puesta en marcha

1. Variables de entorno (Vercel → Settings → Environment Variables, o `.env.local`): ver `.env.example`.
2. Base de datos: aplicar `supabase/migrations/*.sql` (ya aplicado en el proyecto `vioiqplaqdhlzylyvqmz`).
3. Supabase → Authentication → URL Configuration: **Site URL** = la URL de producción de Vercel, y añadirla en *Redirect URLs* (`https://TU-DOMINIO/**`).
4. Recomendado para el piloto: Authentication → Sign In / Providers → Email → desactivar **Confirm email** (el código de activación ya identifica al cliente y el correo integrado de Supabase solo permite unos pocos envíos por hora). Para producción, configurar un SMTP propio en la UE.

### Crear una asesoría y su primer administrador

En el SQL Editor de Supabase:

```sql
with a as (insert into public.asesorias (nombre) values ('Nombre de la asesoría') returning id)
select a.id, app.nuevo_codigo_admin(a.id) as codigo from a;
```

Para otro administrador en una asesoría existente: `select app.nuevo_codigo_admin('<asesoria_id>');`
El administrador entra en `/activar`, escribe el código y crea su acceso.

## Desarrollo

```bash
npm install
cp .env.example .env.local
npm run dev
```

## Pendiente (siguientes pasos de la Fase 1)

- Registro de accesos (auditoría) y verificación en dos pasos para administradores.
- Subida masiva desde ordenador (arrastrar muchos ficheros) y PDFs con varias facturas.
- Sección «Recibidos de mi asesoría».
- API de integración documentada (OpenAPI) para el programa contable.
- Textos legales: política de privacidad y contrato de encargo del tratamiento.
