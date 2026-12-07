/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Comprehensive isolated integration & unit test suite for ContaLab Email Notifications (FASE E2-E4).
 * Uses ephemeral in-memory PGlite (PostgreSQL 16 WASM), temp db.json, real Express HTTP server,
 * and mock Brevo transport. NEVER touches remote Supabase, production DB, or real email APIs.
 */

import assert from 'assert';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';
import { PGlite } from '@electric-sql/pglite';
import {
  getMadridDateStr,
  notifyDirectMessageByEmail,
  sanitizeSenderDisplayName,
  buildGenericNewMessageEmailContent,
  defaultBrevoTransport,
  type BrevoSendRequest,
  type BrevoSendOutcome,
} from '../src/lib/emailNotifications.js';

const FASE_E1_MIGRATION_PATH = path.resolve(
  process.cwd(),
  'migrations/20261206_fase_e1_email_notifications.sql'
);
const FASE_E1_MIGRATION_SQL = fs.readFileSync(FASE_E1_MIGRATION_PATH, 'utf-8');

const SUPABASE_TEST_ROLES_SQL = `
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN;
  END IF;
END $$;
`;

// Minimal complete ContaLab PostgreSQL schema required for HTTP routes + reset-simulation
const FULL_TEST_SCHEMA_DDL = `
CREATE TABLE IF NOT EXISTS cuentas (
  id VARCHAR(255) PRIMARY KEY,
  alumno VARCHAR(255) NOT NULL,
  saldo NUMERIC(12, 2) NOT NULL DEFAULT 0,
  usuario TEXT,
  password TEXT,
  account_number TEXT,
  role TEXT,
  level INT DEFAULT 1
);
CREATE TABLE IF NOT EXISTS movimientos (
  id VARCHAR(255) PRIMARY KEY,
  cuenta_id VARCHAR(255) NOT NULL,
  tipo VARCHAR(50) NOT NULL,
  importe NUMERIC(12, 2) NOT NULL DEFAULT 0,
  fecha TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  concepto TEXT,
  sender_id VARCHAR(255),
  sender_name TEXT,
  sender_account TEXT,
  receiver_id VARCHAR(255),
  receiver_name TEXT,
  receiver_account TEXT
);
CREATE TABLE IF NOT EXISTS inmuebles (
  id VARCHAR(255) PRIMARY KEY,
  titulo TEXT NOT NULL,
  tipo VARCHAR(50) NOT NULL,
  operacion VARCHAR(50) NOT NULL,
  superficie_m2 NUMERIC(10, 2) NOT NULL,
  precio NUMERIC(12, 2) NOT NULL,
  precio_m2 NUMERIC(10, 2) NOT NULL,
  porcentaje_suelo NUMERIC(5, 2) NOT NULL,
  comunidad TEXT,
  municipio TEXT,
  direccion TEXT,
  imagen_url TEXT,
  estado VARCHAR(50) NOT NULL DEFAULT 'available',
  propietario_id VARCHAR(255),
  propietario_nombre TEXT,
  config_pago_aplazado JSONB,
  fecha_creacion TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS adquisiciones (
  id VARCHAR(255) PRIMARY KEY,
  inmueble_id VARCHAR(255) NOT NULL,
  inmueble_titulo TEXT NOT NULL,
  inmueble_tipo VARCHAR(50) NOT NULL,
  operacion VARCHAR(50) NOT NULL,
  alumno_id VARCHAR(255) NOT NULL,
  alumno_nombre TEXT NOT NULL,
  superficie_m2 NUMERIC(10, 2) NOT NULL,
  ubicacion TEXT,
  imagen_url TEXT,
  porcentaje_suelo NUMERIC(5, 2) NOT NULL,
  precio_base NUMERIC(12, 2) NOT NULL,
  importe_iva NUMERIC(12, 2) NOT NULL,
  precio_total NUMERIC(12, 2) NOT NULL,
  fecha_compra TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  metodo_pago VARCHAR(50) NOT NULL,
  alquiler_mensual NUMERIC(12, 2),
  proximo_pago_alquiler TIMESTAMPTZ,
  entrada_pagada NUMERIC(12, 2),
  saldo_pendiente NUMERIC(12, 2)
);
CREATE TABLE IF NOT EXISTS obligaciones_pago (
  id VARCHAR(255) PRIMARY KEY,
  adquisicion_id VARCHAR(255) NOT NULL,
  alumno_id VARCHAR(255) NOT NULL,
  alumno_nombre TEXT NOT NULL,
  inmueble_titulo TEXT NOT NULL,
  tipo VARCHAR(50) NOT NULL,
  importe NUMERIC(12, 2) NOT NULL,
  fecha_vencimiento TIMESTAMPTZ NOT NULL,
  estado VARCHAR(50) NOT NULL DEFAULT 'pendiente',
  fecha_pago TIMESTAMPTZ,
  numero_cuota INT,
  total_cuotas INT,
  intereses_demora NUMERIC(12, 2) DEFAULT 0,
  intereses_demora_pagados BOOLEAN DEFAULT FALSE
);
CREATE TABLE IF NOT EXISTS facturas_alquiler (
  id VARCHAR(255) PRIMARY KEY,
  numero_factura TEXT NOT NULL UNIQUE,
  obligacion_id VARCHAR(255) NOT NULL UNIQUE,
  adquisicion_id VARCHAR(255) NOT NULL,
  inmueble_id VARCHAR(255),
  inmueble_titulo TEXT NOT NULL,
  inmueble_direccion TEXT,
  alumno_id VARCHAR(255) NOT NULL,
  alumno_nombre TEXT NOT NULL,
  alumno_nif TEXT,
  arrendador_id VARCHAR(255),
  arrendador_nombre TEXT NOT NULL,
  arrendador_nif TEXT,
  arrendador_direccion TEXT,
  arrendador_iban TEXT,
  numero_cuota INT NOT NULL,
  total_cuotas INT NOT NULL DEFAULT 12,
  periodo_mes INT NOT NULL,
  periodo_anio INT NOT NULL,
  periodo_etiqueta TEXT NOT NULL,
  fecha_periodo_inicio TEXT,
  fecha_periodo_fin TEXT,
  fecha_emision TIMESTAMPTZ NOT NULL,
  fecha_pago TIMESTAMPTZ NOT NULL,
  fecha_vencimiento TIMESTAMPTZ NOT NULL,
  base_imponible NUMERIC(12, 2) NOT NULL,
  tipo_iva NUMERIC(5, 2) NOT NULL DEFAULT 21,
  importe_iva NUMERIC(12, 2) NOT NULL,
  importe_total NUMERIC(12, 2) NOT NULL,
  movimiento_id VARCHAR(255),
  metodo_pago TEXT NOT NULL DEFAULT 'Domiciliación bancaria automática',
  estado VARCHAR(50) NOT NULL DEFAULT 'pagado',
  creado_en TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS prestamos (
  id VARCHAR(255) PRIMARY KEY,
  alumno_id VARCHAR(255) NOT NULL,
  alumno_nombre TEXT NOT NULL,
  alumno_cuenta VARCHAR(255),
  importe_solicitado NUMERIC(12, 2) NOT NULL,
  importe_ofrecido NUMERIC(12, 2) NOT NULL,
  importe_concedido NUMERIC(12, 2),
  plazo_meses INT NOT NULL,
  tipo_interes NUMERIC(5, 2) NOT NULL,
  euribor NUMERIC(5, 2) NOT NULL,
  diferencial NUMERIC(5, 2) NOT NULL,
  comision_apertura NUMERIC(12, 2) NOT NULL,
  cuota_mensual NUMERIC(12, 2) NOT NULL,
  garantia_tipo VARCHAR(50) NOT NULL,
  garantia_inmueble_id VARCHAR(255),
  garantia_inmueble_titulo TEXT,
  garantia_superficie_m2 NUMERIC(10, 2),
  garantia_valor_tasacion NUMERIC(12, 2) NOT NULL,
  estado VARCHAR(50) NOT NULL,
  requiere_profesor BOOLEAN NOT NULL DEFAULT FALSE,
  notas_profesor TEXT,
  fecha_creacion TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  fecha_aceptacion TIMESTAMPTZ,
  tabla_amortizacion JSONB,
  modalidad VARCHAR(20) DEFAULT 'monthly',
  cuota_periodica NUMERIC(12, 2)
);
CREATE TABLE IF NOT EXISTS maquinaria_adquisiciones (
  id VARCHAR(255) PRIMARY KEY,
  maquinaria_id VARCHAR(255) NOT NULL,
  linea_titulo TEXT NOT NULL,
  categoria VARCHAR(50) NOT NULL,
  alumno_id VARCHAR(255) NOT NULL,
  alumno_nombre TEXT NOT NULL,
  precio_base NUMERIC(12, 2) NOT NULL,
  precio_financiado NUMERIC(12, 2) NOT NULL,
  importe_iva NUMERIC(12, 2) NOT NULL,
  precio_total NUMERIC(12, 2) NOT NULL,
  entrada_pagada NUMERIC(12, 2) NOT NULL,
  saldo_pendiente NUMERIC(12, 2) NOT NULL,
  metodo_pago VARCHAR(50) NOT NULL,
  numero_cuotas INT,
  fecha_compra TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  dias_montaje INT NOT NULL DEFAULT 5,
  fecha_fin_montaje TIMESTAMPTZ NOT NULL,
  estado VARCHAR(50) NOT NULL DEFAULT 'en_montaje',
  nave_instalada_id VARCHAR(255) NOT NULL,
  nave_instalada_titulo TEXT NOT NULL,
  personal_requerido INT NOT NULL,
  potencia_kw NUMERIC(10, 2) NOT NULL,
  capacidad_produccion_unidades_hora INT NOT NULL,
  equipamiento JSONB,
  relocation_status VARCHAR(50) DEFAULT 'completed',
  relocation_target_nave_id VARCHAR(100),
  relocation_target_nave_title TEXT,
  relocation_start_date TIMESTAMPTZ,
  relocation_disassembly_end_date TIMESTAMPTZ,
  relocation_reassembly_end_date TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS ofertas_empleo (
  id VARCHAR(255) PRIMARY KEY,
  titulo TEXT NOT NULL,
  puesto VARCHAR(100),
  nombre_empleado TEXT NOT NULL,
  genero VARCHAR(50) NOT NULL,
  sueldo_bruto_mensual NUMERIC(12, 2) NOT NULL,
  edad INT NOT NULL,
  estado VARCHAR(50) NOT NULL DEFAULT 'disponible',
  alumno_id VARCHAR(255),
  alumno_nombre TEXT,
  fecha_contratacion TIMESTAMPTZ,
  avatar_url TEXT,
  fecha_creacion TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS empleados_contratados (
  id VARCHAR(255) PRIMARY KEY,
  oferta_id VARCHAR(255) NOT NULL UNIQUE,
  alumno_id VARCHAR(255) NOT NULL,
  alumno_nombre TEXT NOT NULL,
  nombre_empleado TEXT NOT NULL,
  puesto VARCHAR(100),
  genero VARCHAR(50) NOT NULL,
  sueldo_bruto_mensual NUMERIC(12, 2) NOT NULL,
  edad INT NOT NULL,
  fecha_contratacion TIMESTAMPTZ,
  maquinaria_asignada_id VARCHAR(255),
  maquinaria_asignada_titulo TEXT,
  vehiculo_asignado_id VARCHAR(255),
  vehiculo_asignado_titulo TEXT,
  almacen_asignado_index INT,
  turno INT DEFAULT 1,
  avatar_url TEXT,
  estado VARCHAR(50) DEFAULT 'activo',
  fecha_despido TIMESTAMPTZ,
  finiquito_data JSONB,
  dias_vacaciones_disfrutadas INT DEFAULT 0
);
CREATE TABLE IF NOT EXISTS vehiculos_comprados (
  id VARCHAR(255) PRIMARY KEY,
  alumno_id VARCHAR(255) NOT NULL,
  alumno_nombre TEXT NOT NULL,
  vehiculo_tipo VARCHAR(50) NOT NULL,
  titulo TEXT NOT NULL,
  precio_base NUMERIC(12, 2) NOT NULL,
  importe_iva NUMERIC(12, 2) NOT NULL,
  precio_total NUMERIC(12, 2) NOT NULL,
  metodo_pago VARCHAR(50) NOT NULL,
  fecha_compra TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  conductor_asignado_id VARCHAR(255),
  conductor_asignado_nombre TEXT,
  turno_asignado INT,
  almacen_asignado_index INT,
  propiedad_asignada_id VARCHAR(255),
  propiedad_asignada_titulo TEXT,
  almacen_asignado_nombre TEXT,
  estado VARCHAR(50) NOT NULL DEFAULT 'activo',
  imagen_url TEXT
);
CREATE TABLE IF NOT EXISTS materias_primas_inventario (
  alumno_id VARCHAR(255) PRIMARY KEY,
  alumno_nombre TEXT,
  fragmentos_hierro_kg NUMERIC(12, 2) NOT NULL DEFAULT 0,
  fragmentos_metal_kg NUMERIC(12, 2) NOT NULL DEFAULT 0,
  pellets_plastico_kg NUMERIC(12, 2) NOT NULL DEFAULT 0,
  pegamento_epoxi_kg NUMERIC(12, 2) NOT NULL DEFAULT 0,
  rod_production_mode TEXT,
  varillas_punta NUMERIC(12, 2) NOT NULL DEFAULT 0,
  varillas_hierro_punta NUMERIC(12, 2) NOT NULL DEFAULT 0,
  varillas_metal_punta NUMERIC(12, 2) NOT NULL DEFAULT 0,
  varillas_punta_estrella NUMERIC(12, 2) NOT NULL DEFAULT 0,
  varillas_punta_plana NUMERIC(12, 2) NOT NULL DEFAULT 0,
  productos_ensamblados NUMERIC(12, 2) NOT NULL DEFAULT 0,
  destornilladores_hierro NUMERIC(12, 2) NOT NULL DEFAULT 0,
  destornilladores_metal NUMERIC(12, 2) NOT NULL DEFAULT 0,
  destornilladores_punta_estrella NUMERIC(12, 2) NOT NULL DEFAULT 0,
  destornilladores_punta_plana NUMERIC(12, 2) NOT NULL DEFAULT 0,
  line1_pending_hours NUMERIC(12, 6) NOT NULL DEFAULT 0,
  line2_pending_hours NUMERIC(12, 6) NOT NULL DEFAULT 0,
  desglose_almacenes JSONB,
  ultima_calculada TIMESTAMPTZ,
  fecha_actualizacion TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS materias_primas_pedidos (
  id VARCHAR(255) PRIMARY KEY,
  alumno_id VARCHAR(255) NOT NULL,
  alumno_nombre TEXT NOT NULL,
  announcement_id VARCHAR(255) NOT NULL,
  materia_tipo VARCHAR(50) NOT NULL,
  materia_titulo TEXT NOT NULL,
  cantidad NUMERIC(12, 2) NOT NULL,
  peso_unitario_kg NUMERIC(10, 2) NOT NULL,
  peso_total_kg NUMERIC(10, 2) NOT NULL,
  precio_base NUMERIC(12, 2) NOT NULL,
  importe_iva NUMERIC(12, 2) NOT NULL,
  coste_transporte NUMERIC(12, 2) NOT NULL,
  importe_total NUMERIC(12, 2) NOT NULL,
  necesita_transporte BOOLEAN NOT NULL DEFAULT TRUE,
  direccion_entrega TEXT,
  vehiculo_recogida_id VARCHAR(255),
  estado VARCHAR(50) NOT NULL DEFAULT 'pendiente',
  fecha_pedido TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  fecha_aprobado TIMESTAMPTZ,
  fecha_estimada_entrega TIMESTAMPTZ,
  fecha_entrega TIMESTAMPTZ,
  destination_nave_id VARCHAR(255),
  items JSONB,
  seller_id VARCHAR(255),
  seller_name TEXT,
  seller_level VARCHAR(50),
  buyer_level VARCHAR(50),
  discount_percentage NUMERIC(5, 2) DEFAULT 0,
  insurance_fee NUMERIC(12, 2) DEFAULT 0,
  transport_method VARCHAR(50) DEFAULT 'vendedor_envio',
  last_turn_user_id VARCHAR(255),
  negotiation_history JSONB,
  shipped_at TIMESTAMPTZ,
  invoiced_at TIMESTAMPTZ,
  invoice_number TEXT,
  inventory_credited BOOLEAN DEFAULT FALSE,
  rejection_reason TEXT
);
CREATE TABLE IF NOT EXISTS market_messages (
  id VARCHAR(255) PRIMARY KEY,
  chat_id VARCHAR(255) NOT NULL,
  sender_id VARCHAR(255) NOT NULL,
  sender_name TEXT NOT NULL,
  recipient_id VARCHAR(255) NOT NULL,
  recipient_name TEXT NOT NULL,
  content TEXT NOT NULL,
  timestamp TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  read BOOLEAN DEFAULT FALSE,
  type VARCHAR(50) DEFAULT 'text',
  invoice_data JSONB
);
CREATE TABLE IF NOT EXISTS notificaciones (
  id VARCHAR(255) PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type VARCHAR(50) NOT NULL,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  related_order_id VARCHAR(255),
  related_announcement_id VARCHAR(255)
);
CREATE TABLE IF NOT EXISTS registros_nomina (
  id VARCHAR(255) PRIMARY KEY,
  alumno_id VARCHAR(255) NOT NULL,
  alumno_nombre TEXT NOT NULL,
  fecha_nomina TIMESTAMPTZ NOT NULL,
  mes INT NOT NULL,
  anio INT NOT NULL,
  num_empleados INT NOT NULL,
  total_bruto NUMERIC(12, 2) NOT NULL,
  total_ss_empleado NUMERIC(12, 2) NOT NULL,
  total_irpf NUMERIC(12, 2) NOT NULL,
  total_liquido NUMERIC(12, 2) NOT NULL,
  total_ss_empresa NUMERIC(12, 2) NOT NULL,
  es_proporcional BOOLEAN DEFAULT FALSE,
  fecha_creacion TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  detalles_empleados JSONB,
  paid_employee_ids JSONB
);
CREATE TABLE IF NOT EXISTS obligaciones_fiscales (
  id VARCHAR(255) PRIMARY KEY,
  alumno_id VARCHAR(255) NOT NULL,
  alumno_nombre TEXT NOT NULL,
  tipo VARCHAR(50) NOT NULL,
  concepto TEXT NOT NULL,
  importe NUMERIC(12, 2) NOT NULL,
  fecha_vencimiento TIMESTAMPTZ NOT NULL,
  estado VARCHAR(50) NOT NULL DEFAULT 'pendiente',
  fecha_pago TIMESTAMPTZ,
  nomina_id VARCHAR(255)
);
CREATE TABLE IF NOT EXISTS contratos_electricos (
  id VARCHAR(255) PRIMARY KEY,
  alumno_id VARCHAR(255) NOT NULL,
  alumno_nombre TEXT NOT NULL,
  inmueble_id VARCHAR(255),
  titulo_inmueble TEXT,
  potencia_contratada_kw NUMERIC(10, 2) NOT NULL,
  nombre_tarifa TEXT NOT NULL,
  precio_kw_dia NUMERIC(10, 4) NOT NULL,
  precio_kwh NUMERIC(10, 4) NOT NULL,
  estado VARCHAR(50) NOT NULL DEFAULT 'active',
  fecha_contrato TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  cups_code TEXT
);
CREATE TABLE IF NOT EXISTS facturas_electricidad (
  id VARCHAR(255) PRIMARY KEY,
  numero_factura TEXT NOT NULL,
  alumno_id VARCHAR(255) NOT NULL,
  alumno_nombre TEXT,
  empresa_nombre TEXT,
  cif_nif TEXT,
  contrato_id VARCHAR(255) NOT NULL,
  cups_code TEXT,
  mes INT NOT NULL,
  anio INT NOT NULL,
  fecha_inicio DATE,
  fecha_fin DATE,
  dias_facturados INT NOT NULL DEFAULT 30,
  potencia_contratada_kw NUMERIC(10, 2) NOT NULL,
  precio_kw_dia NUMERIC(10, 4) NOT NULL,
  importe_potencia NUMERIC(12, 2) NOT NULL,
  total_kwh NUMERIC(12, 2) NOT NULL,
  precio_kwh NUMERIC(10, 4) NOT NULL,
  importe_energia NUMERIC(12, 2) NOT NULL,
  alquiler_equipos NUMERIC(10, 2) NOT NULL DEFAULT 0.85,
  base_imponible NUMERIC(12, 2) NOT NULL,
  impuesto_electricidad NUMERIC(12, 2) NOT NULL,
  tipo_iva NUMERIC(5, 2) NOT NULL DEFAULT 21,
  importe_iva NUMERIC(12, 2) NOT NULL,
  importe_total NUMERIC(12, 2) NOT NULL,
  fecha_vencimiento TIMESTAMPTZ NOT NULL,
  estado VARCHAR(50) NOT NULL DEFAULT 'pendiente',
  fecha_pago TIMESTAMPTZ,
  creado_en TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  desglose_inmuebles JSONB
);
CREATE TABLE IF NOT EXISTS planos_distribucion_naves (
  id VARCHAR(255) PRIMARY KEY,
  inmueble_id VARCHAR(255) NOT NULL,
  alumno_id VARCHAR(255) NOT NULL,
  zona_maquinaria_m2 NUMERIC(10, 2) NOT NULL DEFAULT 0,
  zona_almacen_m2 NUMERIC(10, 2) NOT NULL DEFAULT 0,
  almacen_materias_primas_m2 NUMERIC(10, 2) DEFAULT 30,
  almacen_semiterminados_m2 NUMERIC(10, 2) DEFAULT 5,
  almacen_terminados_m2 NUMERIC(10, 2) DEFAULT 30,
  zona_admin_m2 NUMERIC(10, 2) NOT NULL DEFAULT 0,
  zona_libre_m2 NUMERIC(10, 2) NOT NULL DEFAULT 0,
  num_almacenes INT NOT NULL DEFAULT 2,
  adquisicion_id VARCHAR(255),
  titulo_inmueble TEXT,
  fecha_actualizacion TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS contratos_telecom (
  id VARCHAR(255) PRIMARY KEY,
  alumno_id VARCHAR(255) NOT NULL,
  alumno_nombre TEXT NOT NULL,
  plan_id VARCHAR(255) NOT NULL,
  plan_nombre TEXT NOT NULL,
  proveedor TEXT NOT NULL,
  inmueble_id VARCHAR(255),
  inmueble_titulo TEXT,
  precio_mensual NUMERIC(12, 2) NOT NULL,
  fecha_contrato TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  numero_telefono TEXT,
  estado VARCHAR(50) NOT NULL DEFAULT 'active',
  velocidad_mbps INT,
  lineas_moviles INT
);
CREATE TABLE IF NOT EXISTS facturas_telecom (
  id VARCHAR(255) PRIMARY KEY,
  numero_factura TEXT NOT NULL,
  alumno_id VARCHAR(255) NOT NULL,
  alumno_nombre TEXT NOT NULL,
  empresa_nombre TEXT,
  nif_cif TEXT,
  contrato_id VARCHAR(255) NOT NULL,
  plan_nombre TEXT NOT NULL,
  proveedor TEXT NOT NULL,
  mes INT NOT NULL,
  anio INT NOT NULL,
  fecha_emision TIMESTAMPTZ NOT NULL,
  fecha_vencimiento TIMESTAMPTZ NOT NULL,
  subtotal NUMERIC(12, 2) NOT NULL,
  tipo_iva NUMERIC(5, 2) NOT NULL,
  importe_iva NUMERIC(12, 2) NOT NULL,
  importe_total NUMERIC(12, 2) NOT NULL,
  estado VARCHAR(50) NOT NULL DEFAULT 'pagado',
  fecha_pago TIMESTAMPTZ,
  conceptos JSONB,
  metodo_pago TEXT
);
CREATE TABLE IF NOT EXISTS pedidos_oficina (
  id VARCHAR(255) PRIMARY KEY,
  numero_pedido TEXT NOT NULL,
  alumno_id VARCHAR(255) NOT NULL,
  alumno_nombre TEXT NOT NULL,
  empresa_nombre TEXT,
  nif_cif TEXT,
  fecha_compra TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  items JSONB NOT NULL,
  subtotal NUMERIC(12, 2) NOT NULL,
  tipo_iva NUMERIC(5, 2) NOT NULL,
  importe_iva NUMERIC(12, 2) NOT NULL,
  importe_total NUMERIC(12, 2) NOT NULL,
  estado VARCHAR(50) NOT NULL DEFAULT 'completado_pagado',
  metodo_pago TEXT
);
CREATE TABLE IF NOT EXISTS anuncios_materia_prima (
  id VARCHAR(255) PRIMARY KEY,
  material_type VARCHAR(50) NOT NULL,
  title TEXT NOT NULL,
  presentation TEXT,
  unit_weight_kg NUMERIC(10, 2) NOT NULL DEFAULT 1000,
  is_pallet BOOLEAN NOT NULL DEFAULT TRUE,
  price_per_unit NUMERIC(12, 2) NOT NULL,
  description TEXT,
  updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  duration_days VARCHAR(50),
  expiration_date TIMESTAMPTZ,
  stock VARCHAR(50),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  seller_id VARCHAR(255),
  seller_name TEXT,
  seller_level VARCHAR(50),
  seller_location TEXT,
  seller_municipality TEXT,
  seller_province TEXT,
  is_des_tornillo BOOLEAN DEFAULT FALSE,
  price_alert JSONB
);
CREATE TABLE IF NOT EXISTS profesor_anuncios_destornilladores (
  id VARCHAR(255) PRIMARY KEY,
  titulo TEXT NOT NULL,
  descripcion TEXT,
  condiciones_comerciales TEXT,
  cantidad_inicial INT NOT NULL,
  cantidad_vendida INT NOT NULL DEFAULT 0,
  cantidad_restante INT NOT NULL,
  precio_unitario NUMERIC(12, 2) NOT NULL,
  coste_transporte_unitario NUMERIC(12, 2) NOT NULL DEFAULT 0,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  historial JSONB DEFAULT '[]'::jsonb,
  fecha_creacion TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  fecha_actualizacion TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS perfiles_empresa (
  id VARCHAR(255) PRIMARY KEY,
  student_id VARCHAR(255) UNIQUE NOT NULL,
  company_name TEXT NOT NULL,
  description TEXT,
  logo_url TEXT,
  level INT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS contactos_mercado (
  id VARCHAR(255) PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL,
  contact_id VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT unique_user_contact UNIQUE (user_id, contact_id)
);
CREATE TABLE IF NOT EXISTS demandas_judiciales (
  id VARCHAR(255) PRIMARY KEY,
  numero_autos VARCHAR(255) UNIQUE NOT NULL,
  juzgado TEXT NOT NULL,
  tipo VARCHAR(50) NOT NULL,
  subtipo VARCHAR(100),
  demandante_id VARCHAR(255) NOT NULL,
  demandante_nombre TEXT NOT NULL,
  demandante_nif TEXT,
  demandante_iban TEXT,
  demandado_id VARCHAR(255) NOT NULL,
  demandado_nombre TEXT NOT NULL,
  demandado_nif TEXT,
  demandado_iban TEXT,
  cuantia_reclamada NUMERIC(12, 2) NOT NULL,
  intereses_costas NUMERIC(12, 2) NOT NULL,
  cuantia_total NUMERIC(12, 2) NOT NULL,
  fecha_contrato TIMESTAMPTZ,
  descripcion_bienes TEXT,
  hechos TEXT,
  fundamentos_derecho TEXT,
  petitum TEXT,
  resumen_prueba TEXT,
  archivos_adjuntos JSONB,
  pedido_relacionado_id VARCHAR(255),
  pagare_numero VARCHAR(255),
  pagare_id VARCHAR(255),
  pagare_vencimiento TIMESTAMPTZ,
  pagare_datos JSONB,
  estado VARCHAR(50) NOT NULL,
  fecha_creacion TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  fecha_actualizacion TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  fecha_admision TIMESTAMPTZ,
  notas_admision TEXT,
  fecha_resolucion TIMESTAMPTZ,
  notas_resolucion TEXT,
  comentarios_juez TEXT,
  transferencia_ejecucion_id VARCHAR(255),
  minuta_abogado NUMERIC(12, 2),
  minuta_iva NUMERIC(12, 2),
  minuta_total NUMERIC(12, 2),
  minuta_factura_num VARCHAR(255),
  embargo_fecha TIMESTAMPTZ,
  embargo_importe NUMERIC(12, 2),
  embargo_transfer_id VARCHAR(255),
  embargo_notas TEXT,
  contestacion_realizada BOOLEAN,
  contestacion_fecha TIMESTAMPTZ,
  contestacion_tipo VARCHAR(50),
  contestacion_hechos TEXT,
  contestacion_adjuntos JSONB,
  plazo_limite_contestacion TIMESTAMPTZ,
  minuta_demandado_base NUMERIC(12, 2),
  minuta_demandado_iva NUMERIC(12, 2),
  minuta_demandado_total NUMERIC(12, 2),
  minuta_demandado_factura_num VARCHAR(255)
);
CREATE TABLE IF NOT EXISTS operaciones_idempotencia (
  clave VARCHAR(255) PRIMARY KEY,
  respuesta JSONB NOT NULL,
  fecha TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
`;

/**
 * Serializes transactions and single queries cleanly on a single PGlite WASM instance,
 * emulating pg_advisory_xact_lock / pg_advisory_xact_lock_shared.
 */
function createConcurrentSafePglitePool(pg: PGlite): any {
  let queueTail: Promise<void> = Promise.resolve();

  const acquireExclusive = async (): Promise<() => void> => {
    let releaseFn!: () => void;
    const myTurn = queueTail;
    queueTail = new Promise<void>((resolve) => {
      releaseFn = resolve;
    });
    await myTurn;
    return releaseFn;
  };

  return {
    query: async (text: string, params?: any[]) => {
      const release = await acquireExclusive();
      try {
        if (/SELECT\s+pg_advisory_xact_lock/i.test(text)) {
          return { rows: [{ pg_advisory_xact_lock: '' }], rowCount: 1 };
        }
        const res = await pg.query(text, params);
        return {
          rows: res.rows || [],
          rowCount: res.affectedRows ?? (res.rows ? res.rows.length : 0),
        };
      } finally {
        release();
      }
    },
    connect: async () => {
      let txRelease: (() => void) | null = null;

      return {
        query: async (text: string, params?: any[]) => {
          const trimmed = text.trim();
          if (/^BEGIN\b/i.test(trimmed)) {
            txRelease = await acquireExclusive();
            try {
              const res = await pg.query(text, params);
              return { rows: res.rows || [], rowCount: res.affectedRows ?? 0 };
            } catch (err) {
              if (txRelease) {
                const fn = txRelease;
                txRelease = null;
                fn();
              }
              throw err;
            }
          }

          if (/^(COMMIT|ROLLBACK)\b/i.test(trimmed)) {
            try {
              const res = await pg.query(text, params);
              return { rows: res.rows || [], rowCount: res.affectedRows ?? 0 };
            } finally {
              if (txRelease) {
                const fn = txRelease;
                txRelease = null;
                fn();
              }
            }
          }

          if (txRelease) {
            if (/SELECT\s+pg_advisory_xact_lock/i.test(trimmed)) {
              return { rows: [{ pg_advisory_xact_lock: '' }], rowCount: 1 };
            }
            const res = await pg.query(text, params);
            return {
              rows: res.rows || [],
              rowCount: res.affectedRows ?? (res.rows ? res.rows.length : 0),
            };
          }

          const singleRelease = await acquireExclusive();
          try {
            if (/SELECT\s+pg_advisory_xact_lock/i.test(trimmed)) {
              return { rows: [{ pg_advisory_xact_lock: '' }], rowCount: 1 };
            }
            const res = await pg.query(text, params);
            return {
              rows: res.rows || [],
              rowCount: res.affectedRows ?? (res.rows ? res.rows.length : 0),
            };
          } finally {
            singleRelease();
          }
        },
        release: () => {
          if (txRelease) {
            const fn = txRelease;
            txRelease = null;
            fn();
          }
        },
      };
    },
  };
}

async function initIsolatedPg(): Promise<PGlite> {
  const pg = new PGlite();
  await pg.exec(SUPABASE_TEST_ROLES_SQL);
  await pg.exec(FULL_TEST_SCHEMA_DDL);
  await pg.exec(FASE_E1_MIGRATION_SQL);
  return pg;
}

async function seedTestUsers(pg: PGlite, dbFile: string) {
  const users = [
    {
      id: 'profesor-1',
      name: 'Profesor <Contabilidad> & Co',
      username: 'pupdaniel',
      password: '1987',
      role: 'teacher',
      accountNumber: 'ES000000000000000001',
      balance: 0,
      level: 1,
    },
    {
      id: 'stu-market-1',
      name: 'Empresa Alfa <SL> & "Test"',
      username: 'alfa',
      password: '123',
      role: 'student',
      accountNumber: 'ES110000000000000001',
      balance: 50000,
      level: 1,
    },
    {
      id: 'stu-market-2',
      name: 'Empresa Beta S.A.',
      username: 'beta',
      password: '123',
      role: 'student',
      accountNumber: 'ES110000000000000002',
      balance: 50000,
      level: 1,
    },
    {
      id: 'stu-market-3',
      name: 'Empresa Gamma S.L.',
      username: 'gamma',
      password: '123',
      role: 'student',
      accountNumber: 'ES110000000000000003',
      balance: 50000,
      level: 1,
    },
    {
      id: 'stu-no-market',
      name: 'Alumno Sin Mercado Nivel 1',
      username: 'nomarket',
      password: '123',
      role: 'student',
      accountNumber: 'ES110000000000000004',
      balance: 1000,
      level: 1,
    },
  ];

  for (const u of users) {
    await pg.query(
      `INSERT INTO cuentas (id, alumno, saldo, usuario, password, account_number, role, level)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [u.id, u.name, u.balance, u.username, u.password, u.accountNumber, u.role, u.level]
    );
  }

  // Enable Level 1 market access (telecom + office device) for stu-market-1, stu-market-2, stu-market-3
  for (const id of ['stu-market-1', 'stu-market-2', 'stu-market-3']) {
    const u = users.find((x) => x.id === id)!;
    await pg.query(
      `INSERT INTO contratos_telecom (id, alumno_id, alumno_nombre, plan_id, plan_nombre, proveedor, precio_mensual, estado)
       VALUES ($1, $2, $3, 'plan-1', 'Fibra Empresa', 'TelecomLab', 49.9, 'active')`,
      [`tel_${id}`, id, u.name]
    );
    await pg.query(
      `INSERT INTO pedidos_oficina (id, numero_pedido, alumno_id, alumno_nombre, items, subtotal, tipo_iva, importe_iva, importe_total)
       VALUES ($1, $2, $3, $4, $5::jsonb, 600, 21, 126, 726)`,
      [
        `po_${id}`,
        `OF-${id}`,
        id,
        u.name,
        JSON.stringify([{ category: 'sobremesa', itemName: 'Ordenador de oficina', qty: 1 }]),
      ]
    );
  }

  const dbPayload = {
    users: users.map((u) => ({
      id: u.id,
      username: u.username,
      password: u.password,
      role: u.role,
      name: u.name,
      accountNumber: u.accountNumber,
      balance: u.balance,
      level: u.level,
    })),
    transfers: [],
    properties: [],
    acquisitions: [],
    paymentObligations: [],
    loans: [],
    machineryAcquisitions: [],
    jobListings: [],
    hiredEmployees: [],
    payrollRecords: [],
    taxObligations: [],
    electricityContracts: [],
    electricityBills: [],
    naveFloorPlans: [],
    telecomContracts: [],
    telecomInvoices: [],
    officeOrders: [],
    relocationInvoices: [],
    rentalInvoices: [],
    purchasedVehicles: [],
    unifiedMonthlyInvoices: [],
    rawMaterialAnnouncements: [],
    rawMaterialOrders: [],
    rawMaterialInventories: [],
    marketMessages: [],
    companyProfiles: [],
    marketContacts: [],
    notifications: [],
    courtLawsuits: [],
    systemLogs: [],
  };

  fs.writeFileSync(dbFile, JSON.stringify(dbPayload, null, 2), 'utf-8');
}

async function run() {
  console.log('=== ContaLab FASE E2-E4 Email Notifications Test Suite (Isolated PGlite + HTTP) ===\n');

  // Set isolated env BEFORE importing server.ts
  process.env.CONTALAB_TEST_NO_LISTEN = '1';
  process.env.DATABASE_URL = '';
  process.env.SUPABASE_DATABASE_URL = '';
  process.env.SESSION_SECRET = 'isolated-test-session-secret-e2-e4-only';
  process.env.EMAIL_NOTIFICATIONS_ENABLED = 'false';
  process.env.BREVO_API_KEY = '';
  process.env.EMAIL_SENDER_EMAIL = 'notificaciones@correo.egobey.com';
  process.env.EMAIL_SENDER_NAME = 'Notificación de ContaLab (Egobey.com)';
  process.env.EMAIL_DAILY_GLOBAL_CAP = '250';
  process.env.EMAIL_TIMEOUT_MS = '6000';

  const {
    app,
    configureTestServerState,
    generateSessionToken,
    flushPendingEmailNotifications,
    clearAllSessionCaches,
  } = await import('../server.js');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'contalab-e2-e4-'));
  const tmpDbFile = path.join(tmpDir, 'db.json');

  const pg = await initIsolatedPg();
  await seedTestUsers(pg, tmpDbFile);
  const pool = createConcurrentSafePglitePool(pg);

  const sentRequests: BrevoSendRequest[] = [];
  let nextBrevoOutcome: ((req: BrevoSendRequest) => Promise<BrevoSendOutcome> | BrevoSendOutcome) | null = null;

  const mockTransport = async (req: BrevoSendRequest): Promise<BrevoSendOutcome> => {
    sentRequests.push(req);
    if (nextBrevoOutcome) {
      return await nextBrevoOutcome(req);
    }
    return { outcome: 'sent', providerStatus: 201 };
  };

  configureTestServerState({
    ready: true,
    testPool: pool,
    testDbFile: tmpDbFile,
    brevoTransport: mockTransport,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const tokenTeacher = generateSessionToken('profesor-1', 'teacher', 'pupdaniel');
  const tokenStu1 = generateSessionToken('stu-market-1', 'student', 'alfa');
  const tokenStu2 = generateSessionToken('stu-market-2', 'student', 'beta');
  const tokenStu3 = generateSessionToken('stu-market-3', 'student', 'gamma');
  const tokenStuNoMarket = generateSessionToken('stu-no-market', 'student', 'nomarket');

  const apiCall = async (
    method: string,
    route: string,
    token: string | null,
    body?: any,
    extraHeaders?: Record<string, string>
  ) => {
    const headers: Record<string, string> = { ...(extraHeaders || {}) };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${route}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }
    return { status: res.status, json, text };
  };

  try {
    // ------------------------------------------------------------------
    // SECTION A: Preferences HTTP Endpoints, Auth, Validation & Privacy
    // ------------------------------------------------------------------
    console.log('[A] Testing preferences endpoints, validation, IDOR protection & privacy...');

    // 1. Unauthenticated blocked (401)
    assert.strictEqual((await apiCall('GET', '/api/account/email-notifications', null)).status, 401);
    assert.strictEqual(
      (await apiCall('PUT', '/api/account/email-notifications', null, { email: 'a@b.com', notificaciones_activas: true })).status,
      401
    );

    // 2. Non-market student CAN read and configure preferences independently
    const getNoMarket0 = await apiCall('GET', '/api/account/email-notifications', tokenStuNoMarket);
    assert.strictEqual(getNoMarket0.status, 200);
    assert.strictEqual(getNoMarket0.json.email, null);
    assert.strictEqual(getNoMarket0.json.notificaciones_activas, false);

    const putNoMarket1 = await apiCall('PUT', '/api/account/email-notifications', tokenStuNoMarket, {
      email: '  NoMarket.Alumno@Example.COM  ',
      notificaciones_activas: true,
    });
    assert.strictEqual(putNoMarket1.status, 200);
    assert.strictEqual(putNoMarket1.json.email, 'nomarket.alumno@example.com');
    assert.strictEqual(putNoMarket1.json.notificaciones_activas, true);

    // Modify email & disable
    const putNoMarket2 = await apiCall('PUT', '/api/account/email-notifications', tokenStuNoMarket, {
      email: 'updated.nomarket@example.com',
      notificaciones_activas: false,
    });
    assert.strictEqual(putNoMarket2.status, 200);
    assert.strictEqual(putNoMarket2.json.email, 'updated.nomarket@example.com');
    assert.strictEqual(putNoMarket2.json.notificaciones_activas, false);

    // Delete email forces notificaciones_activas=false even if true sent
    const putNoMarketDel = await apiCall('PUT', '/api/account/email-notifications', tokenStuNoMarket, {
      email: '',
      notificaciones_activas: true,
    });
    assert.strictEqual(putNoMarketDel.status, 200);
    assert.strictEqual(putNoMarketDel.json.email, null);
    assert.strictEqual(putNoMarketDel.json.notificaciones_activas, false);

    // 3. Teacher ('profesor-1') configures, modifies, deletes cleanly (no cuentas FK error)
    const putTeacher1 = await apiCall('PUT', '/api/account/email-notifications', tokenTeacher, {
      email: 'Profe.Conta@Egobey.com',
      notificaciones_activas: true,
    });
    assert.strictEqual(putTeacher1.status, 200);
    assert.strictEqual(putTeacher1.json.email, 'profe.conta@egobey.com');
    assert.strictEqual(putTeacher1.json.notificaciones_activas, true);

    // 4. Invalid formats rejected (400)
    const tooLongEmail = `${'a'.repeat(245)}@test.com`; // > 254 chars
    for (const badPayload of [
      { email: tooLongEmail, notificaciones_activas: true },
      { email: 'bad\r\n@example.com', notificaciones_activas: true },
      { email: 'bad space@example.com', notificaciones_activas: true },
      { email: 'not-an-email', notificaciones_activas: true },
      { email: 'valid@example.com', notificaciones_activas: 'yes' },
    ]) {
      const badRes = await apiCall('PUT', '/api/account/email-notifications', tokenStu1, badPayload);
      assert.strictEqual(badRes.status, 400, `Expected 400 for payload ${JSON.stringify(badPayload)}`);
    }

    // 5. Horizontal & vertical access control: Stu1 CANNOT read or modify Stu2 or Teacher (403)
    const idorGetQuery = await apiCall('GET', '/api/account/email-notifications?userId=stu-market-2', tokenStu1);
    assert.strictEqual(idorGetQuery.status, 403);
    const idorGetTeacher = await apiCall('GET', '/api/account/email-notifications?teacherId=profesor-1', tokenStu1);
    assert.strictEqual(idorGetTeacher.status, 403);
    const idorPutBody = await apiCall('PUT', '/api/account/email-notifications', tokenStu1, {
      userId: 'stu-market-2',
      email: 'attacker@evil.com',
      notificaciones_activas: true,
    });
    assert.strictEqual(idorPutBody.status, 403);
    const idorPutStudentId = await apiCall('PUT', '/api/account/email-notifications', tokenStu1, {
      studentId: 'profesor-1',
      email: 'attacker@evil.com',
      notificaciones_activas: true,
    });
    assert.strictEqual(idorPutStudentId.status, 403);
    const getTeacherAfterIdor = await apiCall('GET', '/api/account/email-notifications', tokenTeacher);
    assert.strictEqual(getTeacherAfterIdor.json.email, 'profe.conta@egobey.com');

    // Configure real preferences for stu-market-2 and stu-market-3 for messaging tests
    assert.strictEqual(
      (await apiCall('PUT', '/api/account/email-notifications', tokenStu2, {
        email: 'beta-notify@example.com',
        notificaciones_activas: true,
      })).status,
      200
    );
    assert.strictEqual(
      (await apiCall('PUT', '/api/account/email-notifications', tokenStu3, {
        email: 'gamma-notify@example.com',
        notificaciones_activas: true,
      })).status,
      200
    );

    // 6. Shared endpoints NEVER expose emails
    const secretEmails = ['profe.conta@egobey.com', 'beta-notify@example.com', 'gamma-notify@example.com'];
    const usersRes = await apiCall('GET', '/api/users', tokenTeacher);
    assert.strictEqual(usersRes.status, 200);
    const partnersRes = await apiCall('GET', '/api/market/trading-partners?userId=stu-market-1', tokenStu1);
    assert.strictEqual(partnersRes.status, 200, `partnersRes failed (${partnersRes.status}): ${partnersRes.text}`);
    const sessionInitRes = await apiCall('GET', '/api/student/session-init?studentId=stu-market-1', tokenStu1);
    assert.strictEqual(sessionInitRes.status, 200);
    const dbJsonRaw = fs.readFileSync(tmpDbFile, 'utf-8');
    for (const payloadText of [usersRes.text, partnersRes.text, sessionInitRes.text, dbJsonRaw]) {
      for (const secretEmail of secretEmails) {
        assert(!payloadText.includes(secretEmail), `Private email ${secretEmail} leaked into shared payload/db.json!`);
      }
    }
    console.log('   PASS [A]');

    // ------------------------------------------------------------------
    // SECTION B: Kill Switch, Missing API Key, Valid Sends, Content Privacy & Exclusions
    // ------------------------------------------------------------------
    console.log('[B] Testing global kill-switch, API key check, message routes & exclusions...');

    // 1. EMAIL_NOTIFICATIONS_ENABLED=false -> messaging succeeds, 0 emails sent
    const msgKillSwitchRes = await apiCall('POST', '/api/market/messages', tokenStu1, {
      senderId: 'stu-market-1',
      recipientId: 'stu-market-2',
      content: 'Mensaje con interruptor apagado',
    });
    assert.strictEqual(msgKillSwitchRes.status, 200);
    assert.strictEqual(msgKillSwitchRes.json.success, true);
    await flushPendingEmailNotifications();
    assert.strictEqual(sentRequests.length, 0);

    // 2. EMAIL_NOTIFICATIONS_ENABLED=true but BREVO_API_KEY='' -> messaging succeeds, 0 emails sent
    process.env.EMAIL_NOTIFICATIONS_ENABLED = 'true';
    process.env.BREVO_API_KEY = '';
    const msgNoKeyRes = await apiCall('POST', '/api/market/messages', tokenStu1, {
      senderId: 'stu-market-1',
      recipientId: 'stu-market-2',
      content: 'Mensaje sin BREVO_API_KEY',
    });
    assert.strictEqual(msgNoKeyRes.status, 200);
    await flushPendingEmailNotifications();
    assert.strictEqual(sentRequests.length, 0);

    // 3. Activate fake test key and send manual text message + test idempotency retry & 409 mismatch
    process.env.BREVO_API_KEY = 'xkeysib-isolated-fake-test-key-never-real';
    const idemKey1 = 'idem-msg-test-001';
    const privateBodyText = 'CONFIDENCIAL: Factura 999€ IBAN ES9912345678901234567890 https://evil.test/link';
    const msgOk1 = await apiCall(
      'POST',
      '/api/market/messages',
      tokenStu1,
      { senderId: 'stu-market-1', recipientId: 'stu-market-2', content: privateBodyText },
      { 'x-idempotency-key': idemKey1 }
    );
    assert.strictEqual(msgOk1.status, 200);
    assert.strictEqual(msgOk1.json.success, true);
    await flushPendingEmailNotifications();
    assert.strictEqual(sentRequests.length, 1, 'Expected exactly 1 email for new manual message');

    // Verify generic content + HTML escaping + ZERO private content
    const emailReq = sentRequests[0];
    assert.strictEqual(emailReq.recipientEmail, 'beta-notify@example.com');
    assert.strictEqual(emailReq.senderEmail, 'notificaciones@correo.egobey.com');
    assert.strictEqual(emailReq.senderName, 'Notificación de ContaLab (Egobey.com)');
    assert.strictEqual(emailReq.subject, 'Has recibido un nuevo mensaje en ContaLab');
    assert(emailReq.textContent.startsWith('Has recibido un nuevo mensaje de '));
    assert(emailReq.htmlContent.includes('&lt;SL&gt; &amp; &quot;Test&quot;'), 'Sender name must be HTML escaped');
    assert(!emailReq.htmlContent.includes('<SL>'), 'Unescaped HTML tag found in email body!');
    for (const forbidden of ['CONFIDENCIAL', '999', 'ES991234', 'https://evil.test', 'msg_']) {
      assert(!emailReq.textContent.includes(forbidden) && !emailReq.htmlContent.includes(forbidden));
    }

    // Retry exact same payload + same idempotency key -> SAME message ID, 0 new messages, 0 new emails
    const msgRetry1 = await apiCall(
      'POST',
      '/api/market/messages',
      tokenStu1,
      { senderId: 'stu-market-1', recipientId: 'stu-market-2', content: privateBodyText },
      { 'x-idempotency-key': idemKey1 }
    );
    assert.strictEqual(msgRetry1.status, 200);
    assert.strictEqual(msgRetry1.json.message.id, msgOk1.json.message.id);
    await flushPendingEmailNotifications();
    assert.strictEqual(sentRequests.length, 1, 'Idempotent retry must NOT duplicate email');

    // Same idempotency key with DIFFERENT content -> 409 Conflict
    const msgMismatch = await apiCall(
      'POST',
      '/api/market/messages',
      tokenStu1,
      { senderId: 'stu-market-1', recipientId: 'stu-market-2', content: 'Otro texto distinto' },
      { 'x-idempotency-key': idemKey1 }
    );
    assert.strictEqual(msgMismatch.status, 409);

    // 4. GET /api/market/messages and GET unread-count trigger ZERO emails
    assert.strictEqual((await apiCall('GET', '/api/market/messages?userId=stu-market-2&partnerId=stu-market-1', tokenStu2)).status, 200);
    assert.strictEqual((await apiCall('GET', '/api/market/messages/unread-count?userId=stu-market-2', tokenStu2)).status, 200);
    await flushPendingEmailNotifications();
    assert.strictEqual(sentRequests.length, 1);

    // 5. Manual invoice endpoint triggers 1 email (test sending to stu-market-3 who hasn't hit cooldown)
    const invRes = await apiCall('POST', '/api/market/messages/send-manual-invoice', tokenStu1, {
      senderId: 'stu-market-1',
      recipientId: 'stu-market-3',
      concept: 'Venta manual de destornilladores',
      items: [{ description: 'Destornillador Estrella', quantity: 10, unitPrice: 15 }],
      paymentMethod: 'contado_transferencia',
      sellerIban: 'ES110000000000000001',
    });
    assert.strictEqual(invRes.status, 200, `Manual invoice failed: ${invRes.text}`);
    await flushPendingEmailNotifications();
    assert.strictEqual(sentRequests.length, 2, 'Manual invoice should trigger 1 email');
    assert.strictEqual(sentRequests[1].recipientEmail, 'gamma-notify@example.com');
    assert(!sentRequests[1].textContent.includes('ES110000000000000001'));

    // 6. Promissory note endpoint triggers 1 email on creation and 0 on idempotent replay
    const promKey = 'idem-prom-test-001';
    const promRes1 = await apiCall(
      'POST',
      '/api/market/messages/sign-promissory-note',
      tokenStu1,
      {
        senderId: 'stu-market-1',
        recipientId: 'profesor-1',
        amount: 2500,
        dueDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
        issuePlace: 'Madrid',
        concept: 'Pagaré por suministro',
        bankIban: 'ES110000000000000001',
      },
      { 'x-idempotency-key': promKey }
    );
    assert.strictEqual(promRes1.status, 200, `Sign promissory note failed: ${promRes1.text}`);
    await flushPendingEmailNotifications();
    assert.strictEqual(sentRequests.length, 3, 'Sign promissory note should trigger 1 email to teacher');
    assert.strictEqual(sentRequests[2].recipientEmail, 'profe.conta@egobey.com');

    // Replay same idempotencyKey -> 0 additional emails
    const promRes2 = await apiCall(
      'POST',
      '/api/market/messages/sign-promissory-note',
      tokenStu1,
      {
        senderId: 'stu-market-1',
        recipientId: 'profesor-1',
        amount: 2500,
        dueDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
        issuePlace: 'Madrid',
        concept: 'Pagaré por suministro',
        bankIban: 'ES110000000000000001',
      },
      { 'x-idempotency-key': promKey }
    );
    assert.strictEqual(promRes2.status, 200);
    await flushPendingEmailNotifications();
    assert.strictEqual(sentRequests.length, 3, 'Idempotent replay of promissory note must NOT send another email');

    // 7. Excluded events: self-send & automatic (non-manual)
    const selfDispatch = await notifyDirectMessageByEmail({
      pool,
      messageId: 'msg_self_01',
      senderId: 'stu-market-2',
      senderName: 'Empresa Beta',
      recipientId: 'stu-market-2',
      messageType: 'text',
      isManualAction: true,
      brevoTransport: mockTransport,
    });
    assert.strictEqual(selfDispatch.status, 'skipped_self');

    const autoDispatch = await notifyDirectMessageByEmail({
      pool,
      messageId: 'msg_auto_01',
      senderId: 'stu-market-1',
      senderName: 'Empresa Alfa',
      recipientId: 'stu-market-2',
      messageType: 'text',
      isManualAction: false,
      brevoTransport: mockTransport,
    });
    assert.strictEqual(autoDispatch.status, 'skipped_ineligible');
    assert.strictEqual(sentRequests.length, 3);
    console.log('   PASS [B]');

    // ------------------------------------------------------------------
    // SECTION C: Exact Quotas, 5h Cross-Midnight Cooldown, Global 250 Cap & Concurrency
    // ------------------------------------------------------------------
    console.log('[C] Testing daily caps, 5h cooldown across midnight, global cap & concurrency...');

    // Clean quota tables for deterministic clock tests
    await pg.query('DELETE FROM public.notificaciones_email_log');
    await pg.query('DELETE FROM public.notificaciones_email_cuota_usuario');
    await pg.query('DELETE FROM public.notificaciones_email_cuota_global');
    sentRequests.length = 0;

    // Europe/Madrid in December is CET (+01:00)
    const t0900 = new Date('2026-12-10T09:00:00+01:00');
    const t1500 = new Date('2026-12-10T15:00:00+01:00'); // +6h same Madrid day
    const t2100 = new Date('2026-12-10T21:00:00+01:00'); // +6h same Madrid day -> 3rd on same day -> blocked!

    const r1 = await notifyDirectMessageByEmail({
      pool,
      messageId: 'clock_1',
      senderId: 'stu-market-1',
      senderName: 'Alfa',
      recipientId: 'stu-market-2',
      messageType: 'text',
      isManualAction: true,
      now: t0900,
      brevoTransport: mockTransport,
    });
    assert.strictEqual(r1.status, 'sent');

    const r2 = await notifyDirectMessageByEmail({
      pool,
      messageId: 'clock_2',
      senderId: 'stu-market-1',
      senderName: 'Alfa',
      recipientId: 'stu-market-2',
      messageType: 'text',
      isManualAction: true,
      now: t1500,
      brevoTransport: mockTransport,
    });
    assert.strictEqual(r2.status, 'sent');

    const r3 = await notifyDirectMessageByEmail({
      pool,
      messageId: 'clock_3',
      senderId: 'stu-market-1',
      senderName: 'Alfa',
      recipientId: 'stu-market-2',
      messageType: 'text',
      isManualAction: true,
      now: t2100,
      brevoTransport: mockTransport,
    });
    assert.strictEqual(r3.status, 'skipped_daily_cap', '3rd email on same Madrid day must be blocked');

    // Different recipient (stu-market-3) has independent quota & receives normally
    const rStu3 = await notifyDirectMessageByEmail({
      pool,
      messageId: 'clock_stu3_1',
      senderId: 'stu-market-1',
      senderName: 'Alfa',
      recipientId: 'stu-market-3',
      messageType: 'text',
      isManualAction: true,
      now: t2100,
      brevoTransport: mockTransport,
    });
    assert.strictEqual(rStu3.status, 'sent');

    // Test 5h cooldown DOES NOT reset at Madrid midnight!
    const tDec11_2200 = new Date('2026-12-11T22:00:00+01:00');
    const tDec12_0200 = new Date('2026-12-12T02:00:00+01:00'); // +4h -> new calendar day, MUST STILL BE BLOCKED
    const tDec12_0300 = new Date('2026-12-12T03:00:00+01:00'); // +5h -> ALLOWED

    assert.strictEqual(
      (await notifyDirectMessageByEmail({
        pool,
        messageId: 'mid_1',
        senderId: 'stu-market-1',
        senderName: 'Alfa',
        recipientId: 'stu-market-2',
        messageType: 'text',
        isManualAction: true,
        now: tDec11_2200,
        brevoTransport: mockTransport,
      })).status,
      'sent'
    );
    assert.strictEqual(
      (await notifyDirectMessageByEmail({
        pool,
        messageId: 'mid_2_4h',
        senderId: 'stu-market-1',
        senderName: 'Alfa',
        recipientId: 'stu-market-2',
        messageType: 'text',
        isManualAction: true,
        now: tDec12_0200,
        brevoTransport: mockTransport,
      })).status,
      'skipped_cooldown_5h'
    );
    assert.strictEqual(
      (await notifyDirectMessageByEmail({
        pool,
        messageId: 'mid_3_5h',
        senderId: 'stu-market-1',
        senderName: 'Alfa',
        recipientId: 'stu-market-2',
        messageType: 'text',
        isManualAction: true,
        now: tDec12_0300,
        brevoTransport: mockTransport,
      })).status,
      'sent'
    );

    // Concurrency test 1: 10 simultaneous dispatches for same recipient (different messageIds) -> strictly 1 sent
    await pg.query('DELETE FROM public.notificaciones_email_cuota_usuario WHERE user_id = $1', ['profesor-1']);
    const tConc = new Date('2026-12-15T12:00:00+01:00');
    const concSameUser = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        notifyDirectMessageByEmail({
          pool,
          messageId: `conc_user_${idx}`,
          senderId: 'stu-market-1',
          senderName: 'Alfa',
          recipientId: 'profesor-1',
          messageType: 'text',
          isManualAction: true,
          now: tConc,
          brevoTransport: async (req) => {
            await new Promise((r) => setTimeout(r, 15));
            return mockTransport(req);
          },
        })
      )
    );
    assert.strictEqual(concSameUser.filter((x) => x.status === 'sent').length, 1);

    // Concurrency test 2: 10 simultaneous dispatches with SAME messageId -> strictly 1 sent
    await pg.query('DELETE FROM public.notificaciones_email_cuota_usuario WHERE user_id = $1', ['stu-market-3']);
    const tConcMsg = new Date('2026-12-16T12:00:00+01:00');
    const concSameMsg = await Promise.all(
      Array.from({ length: 10 }, () =>
        notifyDirectMessageByEmail({
          pool,
          messageId: 'conc_dup_message_id',
          senderId: 'stu-market-1',
          senderName: 'Alfa',
          recipientId: 'stu-market-3',
          messageType: 'text',
          isManualAction: true,
          now: tConcMsg,
          brevoTransport: mockTransport,
        })
      )
    );
    assert.strictEqual(concSameMsg.filter((x) => x.status === 'sent').length, 1);
    assert.strictEqual(concSameMsg.filter((x) => x.status === 'skipped_duplicate').length, 9);

    // Concurrency test 3: Global 250 daily cap under race
    const madridConcDate = getMadridDateStr(new Date('2026-12-20T14:00:00+01:00'));
    await pg.query(
      `INSERT INTO public.notificaciones_email_cuota_global (fecha_dia_madrid, envios_count)
       VALUES ($1::date, 249)
       ON CONFLICT (fecha_dia_madrid) DO UPDATE SET envios_count = 249`,
      [madridConcDate]
    );
    const tGlobalRace = new Date('2026-12-20T14:00:00+01:00');
    const globalRaceResults = await Promise.all([
      notifyDirectMessageByEmail({
        pool,
        messageId: 'global_race_1',
        senderId: 'stu-market-1',
        senderName: 'Alfa',
        recipientId: 'stu-market-2',
        messageType: 'text',
        isManualAction: true,
        now: tGlobalRace,
        brevoTransport: mockTransport,
      }),
      notifyDirectMessageByEmail({
        pool,
        messageId: 'global_race_2',
        senderId: 'stu-market-1',
        senderName: 'Alfa',
        recipientId: 'stu-market-3',
        messageType: 'text',
        isManualAction: true,
        now: tGlobalRace,
        brevoTransport: mockTransport,
      }),
      notifyDirectMessageByEmail({
        pool,
        messageId: 'global_race_3',
        senderId: 'stu-market-1',
        senderName: 'Alfa',
        recipientId: 'profesor-1',
        messageType: 'text',
        isManualAction: true,
        now: tGlobalRace,
        brevoTransport: mockTransport,
      }),
    ]);
    assert.strictEqual(globalRaceResults.filter((x) => x.status === 'sent').length, 1);
    assert.strictEqual(globalRaceResults.filter((x) => x.status === 'skipped_global_cap').length, 2);

    const gRow = await pg.query(
      `SELECT envios_count FROM public.notificaciones_email_cuota_global WHERE fecha_dia_madrid = $1::date`,
      [madridConcDate]
    );
    assert.strictEqual(Number((gRow.rows[0] as any).envios_count), 250);

    // Simulated server restart: fresh pool wrapper on same persisted PostgreSQL state preserves dedup + quotas
    const restartedPool = createConcurrentSafePglitePool(pg);
    const afterRestartDup = await notifyDirectMessageByEmail({
      pool: restartedPool,
      messageId: 'conc_dup_message_id',
      senderId: 'stu-market-1',
      senderName: 'Alfa',
      recipientId: 'stu-market-3',
      messageType: 'text',
      isManualAction: true,
      now: new Date('2026-12-21T10:00:00+01:00'),
      brevoTransport: mockTransport,
    });
    assert.strictEqual(afterRestartDup.status, 'skipped_duplicate');
    console.log('   PASS [C]');

    // ------------------------------------------------------------------
    // SECTION D: Brevo Outcomes (4xx release vs 5xx/Timeout preserve) & Secret Safety
    // ------------------------------------------------------------------
    console.log('[D] Testing Brevo definitive failure vs ambiguous timeout handling & log safety...');

    const tBrevo = new Date('2026-12-22T10:00:00+01:00');
    const brevoDay = getMadridDateStr(tBrevo);
    await pg.query('DELETE FROM public.notificaciones_email_cuota_usuario WHERE user_id = $1', ['stu-market-2']);

    // 1. Definitive 401/400 failure -> state='failed', quota released, next send succeeds
    nextBrevoOutcome = async () => ({ outcome: 'definitive_failure', providerStatus: 400, errorCode: 'HTTP_400' });
    const defFailRes = await notifyDirectMessageByEmail({
      pool,
      messageId: 'brevo_def_fail_1',
      senderId: 'stu-market-1',
      senderName: 'Alfa',
      recipientId: 'stu-market-2',
      messageType: 'text',
      isManualAction: true,
      now: tBrevo,
      brevoTransport: mockTransport,
    });
    assert.strictEqual(defFailRes.status, 'failed');
    assert.strictEqual(defFailRes.quotaReleased, true);

    const logDef = await pg.query(
      `SELECT estado, provider_status FROM public.notificaciones_email_log WHERE message_id = 'brevo_def_fail_1'`
    );
    assert.strictEqual((logDef.rows[0] as any).estado, 'failed');
    assert.strictEqual(Number((logDef.rows[0] as any).provider_status), 400);

    // Quota was released so an immediate follow-up send (same timestamp!) succeeds!
    nextBrevoOutcome = async () => ({ outcome: 'sent', providerStatus: 201 });
    const afterDefRes = await notifyDirectMessageByEmail({
      pool,
      messageId: 'brevo_after_def_1',
      senderId: 'stu-market-1',
      senderName: 'Alfa',
      recipientId: 'stu-market-2',
      messageType: 'text',
      isManualAction: true,
      now: tBrevo,
      brevoTransport: mockTransport,
    });
    assert.strictEqual(afterDefRes.status, 'sent');

    // 2. Ambiguous timeout / 500 -> state='failed', quota CONSERVED, NO automatic retries, next attempt blocked by 5h cooldown
    const tTimeout = new Date('2026-12-23T10:00:00+01:00');
    const timeoutDay = getMadridDateStr(tTimeout);
    let brevoAttemptCounter = 0;
    nextBrevoOutcome = async () => {
      brevoAttemptCounter++;
      return { outcome: 'ambiguous_failure', providerStatus: null, errorCode: 'TIMEOUT_ABORT' };
    };
    const ambigRes = await notifyDirectMessageByEmail({
      pool,
      messageId: 'brevo_timeout_1',
      senderId: 'stu-market-1',
      senderName: 'Alfa',
      recipientId: 'stu-market-2',
      messageType: 'text',
      isManualAction: true,
      now: tTimeout,
      brevoTransport: mockTransport,
    });
    assert.strictEqual(ambigRes.status, 'failed');
    assert.strictEqual(ambigRes.quotaReleased, false);
    assert.strictEqual(brevoAttemptCounter, 1, 'No automatic retries allowed on ambiguous timeout!');

    const gTimeoutRow = await pg.query(
      `SELECT envios_count FROM public.notificaciones_email_cuota_global WHERE fecha_dia_madrid = $1::date`,
      [timeoutDay]
    );
    assert.strictEqual(Number((gTimeoutRow.rows[0] as any).envios_count), 1, 'Global quota must remain reserved');

    // Next attempt 1h later is blocked by 5h cooldown
    nextBrevoOutcome = null;
    const blockedAfterTimeout = await notifyDirectMessageByEmail({
      pool,
      messageId: 'brevo_after_timeout_1h',
      senderId: 'stu-market-1',
      senderName: 'Alfa',
      recipientId: 'stu-market-2',
      messageType: 'text',
      isManualAction: true,
      now: new Date('2026-12-23T11:00:00+01:00'),
      brevoTransport: mockTransport,
    });
    assert.strictEqual(blockedAfterTimeout.status, 'skipped_cooldown_5h');

    // Also verify HTTP messaging endpoint still returns 200 & saves message even if Brevo fails with 500
    nextBrevoOutcome = async () => ({ outcome: 'ambiguous_failure', providerStatus: 500, errorCode: 'HTTP_500' });
    const msgWhenBrevoDown = await apiCall('POST', '/api/market/messages', tokenStu1, {
      senderId: 'stu-market-1',
      recipientId: 'stu-market-3',
      content: 'Mensaje con fallo de Brevo 500',
    });
    assert.strictEqual(msgWhenBrevoDown.status, 200);
    assert.strictEqual(msgWhenBrevoDown.json.success, true);
    await flushPendingEmailNotifications();
    assert(!msgWhenBrevoDown.text.includes('xkeysib-'));
    nextBrevoOutcome = null;
    console.log('   PASS [D]');

    // ------------------------------------------------------------------
    // SECTION E: Simulation Resets (keepUsers=true vs keepUsers=false) & No-PostgreSQL Mode
    // ------------------------------------------------------------------
    console.log('[E] Testing reset-simulation (keepUsers true/false) & no-PostgreSQL safety...');

    // 1. keepUsers=true preserves student and teacher email preferences + quotas
    const resetKeepRes = await apiCall('POST', '/api/reset-simulation', tokenTeacher, {
      keepUsers: true,
      defaultBalance: 2500,
    });
    assert.strictEqual(resetKeepRes.status, 200, `Reset keepUsers=true failed: ${resetKeepRes.text}`);

    const prefsAfterKeep = await pg.query(`SELECT user_id, email FROM public.preferencias_notificacion_email ORDER BY user_id`);
    assert.strictEqual(prefsAfterKeep.rows.length, 4);
    assert.strictEqual(prefsAfterKeep.rows.filter((r: any) => Boolean(r.email)).length, 3);
    const quotaAfterKeep = await pg.query(`SELECT user_id FROM public.notificaciones_email_cuota_usuario`);
    assert(quotaAfterKeep.rows.length > 0);
    const globalAfterKeep = await pg.query(`SELECT * FROM public.notificaciones_email_cuota_global`);
    assert(globalAfterKeep.rows.length > 0);

    // 2. keepUsers=false deletes deleted students' preferences & user quotas while preserving teacher + global quotas
    const resetFullRes = await apiCall('POST', '/api/reset-simulation', tokenTeacher, {
      keepUsers: false,
      defaultBalance: 1000,
    });
    assert.strictEqual(resetFullRes.status, 200, `Reset keepUsers=false failed: ${resetFullRes.text}`);

    const prefsAfterFull = await pg.query(`SELECT user_id, email FROM public.preferencias_notificacion_email`);
    assert.strictEqual(prefsAfterFull.rows.length, 1);
    assert.strictEqual((prefsAfterFull.rows[0] as any).user_id, 'profesor-1');

    const userQuotaAfterFull = await pg.query(`SELECT user_id FROM public.notificaciones_email_cuota_usuario`);
    for (const r of userQuotaAfterFull.rows as any[]) {
      assert.strictEqual(r.user_id, 'profesor-1', 'Deleted student quota should have been removed');
    }
    const globalAfterFull = await pg.query(`SELECT * FROM public.notificaciones_email_cuota_global`);
    assert(globalAfterFull.rows.length > 0, 'Global quota history must be preserved on reset');

    // 3. No-PostgreSQL mode: endpoints return 503 (no db.json fallback), messaging continues safely
    configureTestServerState({ ready: true, testPool: null });
    clearAllSessionCaches();
    // Re-add stu-market-1 & stu-market-2 + market prerequisites in db.json only for non-PG test
    const localDbNoPg = JSON.parse(fs.readFileSync(tmpDbFile, 'utf-8'));
    localDbNoPg.users.push(
      {
        id: 'stu-market-1',
        username: 'alfa',
        password: '123',
        role: 'student',
        name: 'Empresa Alfa',
        accountNumber: 'ES110000000000000001',
        balance: 50000,
        level: 1,
      },
      {
        id: 'stu-market-2',
        username: 'beta',
        password: '123',
        role: 'student',
        name: 'Empresa Beta',
        accountNumber: 'ES110000000000000002',
        balance: 50000,
        level: 1,
      }
    );
    localDbNoPg.telecomContracts = [{ id: 'tel1', studentId: 'stu-market-1', status: 'active' }];
    localDbNoPg.officeOrders = [
      { id: 'po1', studentId: 'stu-market-1', items: [{ category: 'sobremesa', itemName: 'Ordenador' }] },
    ];
    fs.writeFileSync(tmpDbFile, JSON.stringify(localDbNoPg, null, 2), 'utf-8');

    const noPgGet = await apiCall('GET', '/api/account/email-notifications', tokenTeacher);
    assert.strictEqual(noPgGet.status, 503);
    const noPgPut = await apiCall('PUT', '/api/account/email-notifications', tokenTeacher, {
      email: 'test@example.com',
      notificaciones_activas: true,
    });
    assert.strictEqual(noPgPut.status, 503);

    const beforeNoPgCount = sentRequests.length;
    const noPgMsgRes = await apiCall(
      'POST',
      '/api/market/messages',
      tokenStu1,
      { senderId: 'stu-market-1', recipientId: 'stu-market-2', content: 'Sin PG sigue funcionando' },
      { 'x-idempotency-key': 'no-pg-idem-1' }
    );
    assert.strictEqual(noPgMsgRes.status, 200, `Expected 200 for messaging without PG, got: ${noPgMsgRes.text}`);
    await flushPendingEmailNotifications();
    assert.strictEqual(sentRequests.length, beforeNoPgCount, 'No emails may be sent without PostgreSQL');
    console.log('   PASS [E]');

    // Quick sanity checks on sanitizer helper & defaultBrevoTransport HTTP semantics (mocked fetch)
    assert.strictEqual(sanitizeSenderDisplayName('  Hola\r\nMundo  '), 'Hola Mundo');
    const safeSample = buildGenericNewMessageEmailContent('<b>Hacker</b> & Co');
    assert(!safeSample.htmlContent.includes('<b>Hacker</b>'));

    const origFetch = globalThis.fetch;
    try {
      let capturedUrl = '';
      let capturedHeaders: Record<string, string> = {};
      let capturedBody: any = null;
      globalThis.fetch = (async (input: any, init?: any) => {
        capturedUrl = String(input);
        capturedHeaders = (init?.headers || {}) as Record<string, string>;
        capturedBody = init?.body ? JSON.parse(String(init.body)) : null;
        return new Response('{"messageId":"<123>"}', { status: 201 });
      }) as typeof fetch;

      const tOk = await defaultBrevoTransport({
        senderEmail: 'notificaciones@correo.egobey.com',
        senderName: 'Notificación de ContaLab (Egobey.com)',
        recipientEmail: 'dest@example.com',
        subject: safeSample.subject,
        textContent: safeSample.textContent,
        htmlContent: safeSample.htmlContent,
        apiKey: 'fake-key-123',
        timeoutMs: 1000,
      });
      assert.strictEqual(tOk.outcome, 'sent');
      assert.strictEqual(tOk.providerStatus, 201);
      assert.strictEqual(capturedUrl, 'https://api.brevo.com/v3/smtp/email');
      assert.strictEqual(capturedHeaders['api-key'], 'fake-key-123');
      assert.strictEqual(capturedBody?.sender?.email, 'notificaciones@correo.egobey.com');
      assert.strictEqual(capturedBody?.to?.[0]?.email, 'dest@example.com');

      globalThis.fetch = (async () => new Response('{"message":"bad"}', { status: 400 })) as typeof fetch;
      const t400 = await defaultBrevoTransport({
        senderEmail: 'notificaciones@correo.egobey.com',
        senderName: 'Notificación de ContaLab (Egobey.com)',
        recipientEmail: 'dest@example.com',
        subject: safeSample.subject,
        textContent: safeSample.textContent,
        htmlContent: safeSample.htmlContent,
        apiKey: 'fake-key-123',
        timeoutMs: 1000,
      });
      assert.strictEqual(t400.outcome, 'definitive_failure');

      globalThis.fetch = (async () => new Response('timeout', { status: 408 })) as typeof fetch;
      const t408 = await defaultBrevoTransport({
        senderEmail: 'notificaciones@correo.egobey.com',
        senderName: 'Notificación de ContaLab (Egobey.com)',
        recipientEmail: 'dest@example.com',
        subject: safeSample.subject,
        textContent: safeSample.textContent,
        htmlContent: safeSample.htmlContent,
        apiKey: 'fake-key-123',
        timeoutMs: 1000,
      });
      assert.strictEqual(t408.outcome, 'ambiguous_failure');

      globalThis.fetch = (async (_url: any, init?: any) => {
        return await new Promise<Response>((_res, rej) => {
          init?.signal?.addEventListener('abort', () => {
            const err: any = new Error('aborted');
            err.name = 'AbortError';
            rej(err);
          });
        });
      }) as typeof fetch;
      const tTimeout = await defaultBrevoTransport({
        senderEmail: 'notificaciones@correo.egobey.com',
        senderName: 'Notificación de ContaLab (Egobey.com)',
        recipientEmail: 'dest@example.com',
        subject: safeSample.subject,
        textContent: safeSample.textContent,
        htmlContent: safeSample.htmlContent,
        apiKey: 'fake-key-123',
        timeoutMs: 25,
      });
      assert.strictEqual(tTimeout.outcome, 'ambiguous_failure');
      assert.strictEqual(tTimeout.errorCode, 'TIMEOUT_ABORT');
      console.log('   PASS [F] defaultBrevoTransport HTTP/timeout contract');
    } finally {
      globalThis.fetch = origFetch;
    }

    console.log('\nALL FASE E2-E4 EMAIL NOTIFICATION TESTS PASSED!');
  } finally {
    await flushPendingEmailNotifications();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pg.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env.EMAIL_NOTIFICATIONS_ENABLED = 'false';
    process.env.BREVO_API_KEY = '';
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
