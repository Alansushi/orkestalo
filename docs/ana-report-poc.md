# POC · Reporte privado de la Dra. Ana Mora

El reporte semanal usa la medición propia de Orkéstalo. Consulta solamente el sitio `dra-ana-mora` y sus datos agregados de la semana completa anterior, de lunes a domingo en `America/Mexico_City`. Incluye visitas, fuentes, clics de contacto, formularios, reservas, anticipos aprobados y citas confirmadas. No incluye nombres, correos, teléfonos ni datos clínicos de pacientes.

El número de anticipos procede de las conversiones `payment_approved` verificadas por el sitio de Ana con Mercado Pago. Cuenta operaciones, no montos ni ingresos netos. Este POC no sustituye la conciliación financiera en Mercado Pago.

`prepareAnaReport()` prepara HTML y texto sin enviar nada. Devuelve `ready: false` si el sitio no está activo o no tiene visitas en el periodo. `sendAnaReportPreview()` permite un único envío de prueba por periodo a `info@orkestalo.com`, marcado `[POC]`. No está conectado al cron ni a la dirección de la doctora.

Para probarlo con datos reales, ejecutarlo en un entorno autorizado que tenga acceso de solo servidor a `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `RESEND_API_KEY` y `ORKESTA_EMAIL_FROM`. Las variables de producción marcadas como Secret no se pueden extraer mediante `vercel env run`; no copiarlas al equipo ni al repositorio. Antes de cualquier envío externo, comparar las cifras de una semana con el panel de medición y Mercado Pago, confirmar el destinatario y revisar el texto con la doctora.

`Businesses in ChatGPT` admite una sección opcional con menciones, clics y temas transcritos manualmente del perfil verificado. Se muestra con su propio periodo y una nota de procedencia. No se obtiene por API ni se mezcla con las visitas o fuentes del sitio. Omitir la sección hasta contar con datos del perfil de Ana.
