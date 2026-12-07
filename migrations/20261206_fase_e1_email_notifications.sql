-- ============================================================================
-- ContaLab — FASE E1: Persistencia de notificaciones por email (Brevo)
-- Migración aditiva, idempotente y no destructiva para PostgreSQL / Supabase.
--
-- Alcance:
--   1. preferencias_notificacion_email   (tabla de negocio incluida en backups)
--   2. notificaciones_email_cuota_usuario (tabla operativa interna)
--   3. notificaciones_email_cuota_global  (tabla operativa interna)
--   4. notificaciones_email_log           (tabla operativa interna de auditoría)
--
-- Seguridad:
--   - RLS habilitado en las 4 tablas sin políticas permisivas para el navegador.
--   - Privilegios revocados para PUBLIC, anon y authenticated.
--   - Privilegios completos concedidos únicamente a service_role (y propietario).
--   - Sin claves foráneas hacia cuentas para soportar profesor-1 y alumnos.
--   - No modifica ni elimina tablas existentes (cuentas, market_messages, etc.).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- A. Preferencias personales de notificación por correo electrónico
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.preferencias_notificacion_email (
  user_id VARCHAR(255) PRIMARY KEY,
  email TEXT NULL,
  notificaciones_activas BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ----------------------------------------------------------------------------
-- B. Control de cuota y cooldown de envío por usuario destinatario
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notificaciones_email_cuota_usuario (
  user_id VARCHAR(255) PRIMARY KEY,
  ultimo_envio_at TIMESTAMPTZ NULL,
  fecha_dia_madrid DATE NULL,
  envios_hoy INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_email_cuota_usuario_envios_hoy_nonneg CHECK (envios_hoy >= 0)
);

-- ----------------------------------------------------------------------------
-- C. Control de cuota global diaria de envíos (plan gratuito Brevo)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notificaciones_email_cuota_global (
  fecha_dia_madrid DATE PRIMARY KEY,
  envios_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_email_cuota_global_count_nonneg CHECK (envios_count >= 0)
);

-- ----------------------------------------------------------------------------
-- D. Registro técnico e idempotencia por mensaje (sin PII ni contenido)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notificaciones_email_log (
  message_id VARCHAR(255) PRIMARY KEY,
  recipient_id VARCHAR(255) NOT NULL,
  estado VARCHAR(32) NOT NULL,
  provider_status INTEGER NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_email_log_estado CHECK (
    estado IN (
      'reserved',
      'sent',
      'skipped_disabled',
      'skipped_cooldown_5h',
      'skipped_daily_cap',
      'skipped_global_cap',
      'failed'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_notificaciones_email_log_recipient_created
  ON public.notificaciones_email_log (recipient_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- E. Row Level Security (RLS) y permisos explícitos en las 4 tablas
-- ----------------------------------------------------------------------------
ALTER TABLE public.preferencias_notificacion_email ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notificaciones_email_cuota_usuario ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notificaciones_email_cuota_global ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notificaciones_email_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.preferencias_notificacion_email FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.notificaciones_email_cuota_usuario FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.notificaciones_email_cuota_global FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.notificaciones_email_log FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.preferencias_notificacion_email TO service_role;
GRANT ALL ON TABLE public.notificaciones_email_cuota_usuario TO service_role;
GRANT ALL ON TABLE public.notificaciones_email_cuota_global TO service_role;
GRANT ALL ON TABLE public.notificaciones_email_log TO service_role;

COMMIT;
