# Medición compartida de sitios

El esquema de `supabase/migrations/20261116035541_shared_measurement.sql` agrega un registro de sitios, eventos, contactos, conexiones y métricas diarias, sin modificar las tablas de consultas y pedidos de Orkéstalo. Las tablas nuevas tienen RLS y solo `service_role` recibe permisos. La clave secreta vive en funciones del servidor.

## Puesta en marcha

1. Aplicar las migraciones al proyecto Supabase de Orkéstalo y comprobar las tablas y políticas con una consulta real. El registro inicial contiene las dos doctoras desactivadas. Verificar el dominio de Fernanda en la segunda migración antes de activarla.
2. Configurar `MEASUREMENT_OWNER_EMAIL` en Vercel con el correo autorizado para entrar al panel. El panel está en `/medicion/`: envía un código de un solo uso por Resend y exige un código TOTP en cada acceso. El primer acceso registra la aplicación autenticadora. Solo una sesión Supabase validada con `aal2` puede leer el panel; el código por correo conserva un token temporal sin acceso a datos. `measurement_claim_code_request` limita el envío a una vez por minuto mediante una operación atómica en la base de datos, compartida entre instancias de Vercel. Configurar `MEASUREMENT_REPORT_EMAIL` con el destinatario del reporte semanal automático.
3. Revisar el aviso de privacidad y el consentimiento de cada sitio. Activar `measurement_sites.active` solo cuando el sitio y el colector estén publicados y el dominio coincida exactamente con `allowed_origins`.
4. El script compartido está en `/assets/measurement.js`. Cada sitio lo carga después del consentimiento analítico, con `data-site` y `data-consent-key`. Una falla de red del colector no interrumpe la web.
5. `/api/measurement-maintenance` elimina diariamente eventos y contactos al superar `retention_days` y sincroniza las métricas. Vercel Cron lo invoca a las 15:00 UTC (9:00 de Ciudad de México) con `CRON_SECRET`; los lunes envía un reporte de la semana completa anterior (lunes a domingo). La comparación usa la semana inmediatamente anterior y una clave de envío distinta por semana.
6. Revisar en Supabase SSL Enforcement, restricciones de red, límites de Auth, protección de contraseñas filtradas y MFA de los administradores. No restringir IP de la base sin confirmar el origen de cada cliente. Comprobar respaldos disponibles y restaurar una exportación en una base aislada antes de publicar. En proyectos sin respaldos automáticos, programar una exportación cifrada fuera de Supabase y probar su recuperación periódicamente.

## Contrato

Eventos: `page_view`, `section_view`, `contact_click`, `form_start`, `form_submit`, `site_error`. Solo se aceptan campos definidos y etiquetas de una lista cerrada. Los sitios médicos solo envían categorías públicas de ruta para impedir que una URL con texto de un paciente llegue al colector. Un clic de WhatsApp es intención de contacto, no mensaje enviado ni cita confirmada. Las conversiones repiten el mismo UUID dentro de una sesión y la clave primaria `(site_id, event_id)` elimina duplicados.

### Orkesta

La migración `20261127021004_orkesta_measurement_navigation.sql` registra `orkesta` con origen `https://www.orkestalo.com`, aviso de privacidad público y conservación de 90 días. Se aplica después de que la integración Git de Vercel publique el código y el aviso. La interfaz de consentimiento carga `/assets/measurement.js` solo tras aceptar; el rechazo y la retirada están disponibles desde cualquier página. Al retirar el permiso, el colector revoca la referencia anónima de la sesión y elimina sus eventos. La señal DNT o GPC impide cargar la medición propia.

Las 14 páginas públicas de contenido se aceptan por una lista cerrada. `/pedido/`, `/medicion/`, `/consultorio/` y las rutas retiradas no se capturan. Se guardan rutas canónicas sin consultas ni fragmentos, clics de contacto, inicio del formulario y envío confirmado; no se envían campos, folios ni textos. `page_order` se incrementa por pestaña antes de enviar cada `page_view`, para ordenar las transiciones aunque la red entregue los eventos fuera de secuencia. El panel devuelve `pages` (vistas y sesiones únicas por ruta) y `transitions` (origen, destino y conteo), agregados de los últimos 30 días. No devuelve recorridos individuales.

El endpoint opcional de contactos admite nombre, correo o teléfono, canal, y versión de consentimiento. Rechaza motivos de consulta, síntomas, fotografías y texto libre. La identidad y el consentimiento corresponden a cada sitio mediante `site_id`; no se unen visitantes entre sitios.

## Integraciones

La tarea diaria `/api/measurement-maintenance` comprueba disponibilidad y consulta PageSpeed para cada sitio activo. Si se configura `GOOGLE_PERFORMANCE_API_KEY`, consulta además CrUX directamente. PageSpeed registra datos de laboratorio; CrUX registra percentiles reales de una ventana móvil de 28 días, cuando hay suficiente tráfico. Ambos se presentan por separado y conservan fecha y estado de conexión.

El esquema y panel admiten también datos diarios de Google Ads, Meta Ads y Search Console, junto con última sincronización y error. Estos tres conectores aún requieren las cuentas o credenciales autorizadas y el identificador de cuenta por sitio. No registrar cifras manuales como si fueran importaciones automáticas.

## Piloto y oferta

Validar en los dos sitios: UTM atribuido al sitio correcto, repetición de una conversión contada una vez, aislamiento de contactos, rechazo de datos clínicos y navegación usable si falla la medición. Contrastar totales diarios con las plataformas y revisar mensualmente costo y tiempo operativo.

La oferta es una cuota base por sitio que incluya medición, panel, mantenimiento e informe con recomendaciones; un nivel adicional cubre gestión activa de campañas. La inversión publicitaria y la configuración inicial se cotizan aparte. Fijar precios después del piloto: infraestructura y conectores compartidos ÷ sitios activos + tiempo mensual por sitio + margen.

## Calidad de los datos (diciembre de 2026)

Cambios que hacen que los reportes por cliente sean confiables. La migración `20261202150000_measurement_quality.sql` es aditiva.

**Orden de despliegue:** 1) aplicar la migración al proyecto Supabase de Orkéstalo, 2) publicar el servidor (`api/` y `src/server/`) y el colector (van en el mismo despliegue), 3) publicar los avisos de privacidad de cada sitio. Si el servidor se publica antes que la migración, los inserts con `device`, `country` o `is_test` fallan y se pierden eventos.

- **Dispositivo y país, gruesos.** El colector envía `device` (`mobile` menor a 640 px, `tablet` menor a 960 px, `desktop`), con los mismos cortes que GRAFIK. El servidor guarda `country` como código de dos letras tomado de `x-vercel-ip-country`; nunca guarda IP ni user-agent.
- **Ubicación del clic sin cambiar los sitios.** Si el enlace no trae `data-measure-label` válido, el colector deduce `floating` (posición fija), `form`, `footer`, `nav`, la sección que lo contiene o `hero` (primera pantalla de la página); si no, `other`. `agenda_click` ahora guarda esa ubicación en lugar de `booking` fijo. Los clics de mapa (`channel=map`) y de `api.whatsapp.com/send` se registran en todos los sitios. Los clics de mapa cuentan dentro de `contact_clicks`, igual que en CAMI.
- **Secciones.** Una sección cuenta como vista al ver la mitad de ella o media pantalla de ella; antes las secciones de más de dos pantallas de alto (como «servicios» en móvil) nunca se registraban. Las etiquetas ahora distinguen `why`, `how`, `testimonials`, `credentials` y `products`; el histórico conserva `about`.
- **Fuentes.** Se reconocen ChatGPT, Perplexity, Gemini, Copilot, Claude, YouTube, LinkedIn, X, DuckDuckGo, Yahoo y Linktree tanto en `utm_source` (por ejemplo `chatgpt.com`) como en el referente. Un salto entre páginas del mismo sitio ya no cuenta como `other`. Gemini se distingue de Google.
- **Pruebas internas.** Un navegador automatizado, una campaña `utm_campaign=qa_*` o la marca local `?orkesta_test=1` (se quita con `?orkesta_test=0`) envían `test`, que se guarda como `is_test`. Todas las vistas `measurement_*` excluyen esas filas. Para auditorías usar siempre una campaña `qa_`.
- **Rechazos.** `measurement_rejections` cuenta, por sitio, día y motivo (`invalid_payload`, `not_authorized`), los lotes que el servidor descartó. No guarda el contenido. El reporte semanal los muestra en «Calidad de datos». Es necesario porque el plan Hobby de Vercel conserva los logs solo 1 hora.
- **Vistas nuevas** para los reportes: `measurement_device_daily`, `measurement_country_daily` y `measurement_conversion_daily` (total y atribuidas).
- **Conversiones sin atribución (desactivado por defecto).** Hoy el servidor descarta un pago o cita si la reserva no vino de una visita con analítica aceptada. Con `MEASUREMENT_COUNT_UNATTRIBUTED=1` se guarda también el total real, con la clave HMAC y la fecha, sin atribuirlo a una visita. Es una decisión de privacidad de cada cliente: activarla solo tras revisarla.

Pendiente fuera del código: configurar `GOOGLE_PERFORMANCE_API_KEY` en el proyecto `orkestalo` de Vercel. Sin ella PageSpeed responde HTTP 429 y CrUX «Sin clave API», y los reportes no tienen datos de rendimiento.

## Reporte semanal con lecturas y acciones (diciembre de 2026)

El reporte del lunes agrega, por sitio, gráficas hechas con tablas (compatibles con Gmail, Apple Mail y Outlook), un embudo de 4 semanas, fuentes, ubicación de los clics, lecturas y hasta tres acciones. Las reglas están en `src/server/measurement-insights.js`; cada una nombra el dato que la dispara. Las gráficas están en `src/server/measurement-email-charts.js`.

- **Industria por sitio.** `industryFor(slug)` asigna consultorio, industrial o estudio. Las acciones cambian por industria. Un sitio nuevo cae en `general` hasta agregarlo al mapa.
- **Historial.** Se leen 8 semanas de `measurement_event_daily`, `measurement_device_daily` (clics en Agendar) y `measurement_conversions`. Las semanas anteriores al arranque de la medición se omiten. Si una consulta de historial falla, el reporte sale con lo esencial.
- **Clics en Agendar.** Antes no aparecían en el reporte; ahora cuentan como intención junto con WhatsApp y teléfono.
- **Avisos internos.** Las lecturas y acciones con `audience: 'internal'` (por ejemplo, colector sin datos 7 días) se muestran solo en el reporte interno.
- **Reporte por dueño.** `siteReport(report, slug)` devuelve asunto, texto y HTML de un solo sitio sin avisos internos. Aún no se envía a nadie: antes de distribuirlo, validar una semana de cifras con cada dueño y confirmar destinatario.
