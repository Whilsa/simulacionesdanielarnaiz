/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Isolated test suite for ContaLab full PostgreSQL/Supabase backup & restore.
 * Runs exclusively against an ephemeral in-memory PGlite (PostgreSQL 16 WASM) instance.
 * NEVER touches production Supabase or db.json.
 */

import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import {
  CONTALAB_BUSINESS_TABLES_ORDERED,
  ORIGINAL_CONTALAB_BUSINESS_TABLES_ORDERED,
  exportFullSupabaseBackup,
  inspectBackupPayload,
  restoreFullSupabaseBackup,
  type PgPoolLike,
} from '../src/lib/supabaseBackup.js';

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

function createPglitePool(pg: PGlite, options?: {
  onQuery?: (sql: string, params?: any[]) => void;
  failOnSqlPattern?: RegExp;
}): PgPoolLike {
  return {
    connect: async () => {
      return {
        query: async (text: string, params?: any[]) => {
          options?.onQuery?.(text, params);
          if (options?.failOnSqlPattern && options.failOnSqlPattern.test(text)) {
            throw new Error(`Simulated database failure on query: ${text.slice(0, 80)}`);
          }
          // PGlite does not require multi-instance advisory locks; emulate pg_advisory_xact_lock cleanly
          if (/SELECT\s+pg_advisory_xact_lock/i.test(text)) {
            return { rows: [{ pg_advisory_xact_lock: '' }], rowCount: 1 };
          }
          const res = await pg.query(text, params);
          return {
            rows: res.rows || [],
            rowCount: res.affectedRows ?? (res.rows ? res.rows.length : 0),
          };
        },
        release: () => {},
      };
    },
  };
}

const SCHEMA_DDL = `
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

async function seedIsolatedDatabase(pg: PGlite) {
  await pg.query(
    `INSERT INTO cuentas (id, alumno, saldo, usuario, password, account_number, role, level)
     VALUES
       ('profesor-1', 'Profesor de Contabilidad', 0.00, 'pupdaniel', '1987', 'ES000000000000000000', 'teacher', 1),
       ('stu-1', 'Empresa Alfa S.L.', 25430.75, 'alfa', 'pass-alfa', 'ES12000100020000000001', 'student', 2),
       ('stu-2', 'Tornillería Beta S.A.', 18900.00, 'beta', 'pass-beta', 'ES12000100020000000002', 'student', 1)`
  );

  await pg.query(
    `INSERT INTO movimientos (id, cuenta_id, tipo, importe, fecha, concepto, sender_id, sender_name, sender_account, receiver_id, receiver_name, receiver_account)
     VALUES
       ('tx-1-out', 'stu-1', 'TRANSFER_OUT', 1500.50, '2026-10-15T10:30:00.000Z', 'Compra materia prima', 'stu-1', 'Empresa Alfa S.L.', 'ES12000100020000000001', 'stu-2', 'Tornillería Beta S.A.', 'ES12000100020000000002'),
       ('tx-1-in', 'stu-2', 'TRANSFER_IN', 1500.50, '2026-10-15T10:30:00.000Z', 'Compra materia prima', 'stu-1', 'Empresa Alfa S.L.', 'ES12000100020000000001', 'stu-2', 'Tornillería Beta S.A.', 'ES12000100020000000002')`
  );

  await pg.query(
    `INSERT INTO inmuebles (id, titulo, tipo, operacion, superficie_m2, precio, precio_m2, porcentaje_suelo, comunidad, municipio, direccion, estado, propietario_id, propietario_nombre, config_pago_aplazado)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
    [
      'inm-1', 'Nave Industrial Norte', 'nave_industrial', 'alquiler', 800, 2400, 3, 25,
      'Comunidad de Madrid', 'Alcobendas', 'Polígono Industrial 4', 'rented',
      'corp-1', 'Inmobiliaria Polígonos S.A.', JSON.stringify({ allowDeferred: true, downPaymentPct: 20 })
    ]
  );

  await pg.query(
    `INSERT INTO adquisiciones (id, inmueble_id, inmueble_titulo, inmueble_tipo, operacion, alumno_id, alumno_nombre, superficie_m2, ubicacion, porcentaje_suelo, precio_base, importe_iva, precio_total, metodo_pago, alquiler_mensual)
     VALUES ('acq-1', 'inm-1', 'Nave Industrial Norte', 'nave_industrial', 'alquiler', 'stu-1', 'Empresa Alfa S.L.', 800, 'Alcobendas', 25, 2400, 504, 2904, 'domiciliacion', 2400)`
  );

  await pg.query(
    `INSERT INTO obligaciones_pago (id, adquisicion_id, alumno_id, alumno_nombre, inmueble_titulo, tipo, importe, fecha_vencimiento, estado, fecha_pago, numero_cuota, total_cuotas, intereses_demora, intereses_demora_pagados)
     VALUES ('obl-1', 'acq-1', 'stu-1', 'Empresa Alfa S.L.', 'Nave Industrial Norte', 'alquiler_mensual', 2904.00, '2026-10-01T00:00:00.000Z', 'pagado', '2026-10-01T08:00:00.000Z', 1, 12, 0, FALSE)`
  );

  await pg.query(
    `INSERT INTO facturas_alquiler (id, numero_factura, obligacion_id, adquisicion_id, inmueble_id, inmueble_titulo, alumno_id, alumno_nombre, arrendador_nombre, numero_cuota, total_cuotas, periodo_mes, periodo_anio, periodo_etiqueta, fecha_emision, fecha_pago, fecha_vencimiento, base_imponible, tipo_iva, importe_iva, importe_total)
     VALUES ('falq-1', 'FAC-ALQ-2026-0001', 'obl-1', 'acq-1', 'inm-1', 'Nave Industrial Norte', 'stu-1', 'Empresa Alfa S.L.', 'Inmobiliaria Polígonos S.A.', 1, 12, 10, 2026, 'Octubre 2026', '2026-10-01T08:00:00.000Z', '2026-10-01T08:00:00.000Z', '2026-10-01T00:00:00.000Z', 2400.00, 21.00, 504.00, 2904.00)`
  );

  await pg.query(
    `INSERT INTO prestamos (id, alumno_id, alumno_nombre, alumno_cuenta, importe_solicitado, importe_ofrecido, importe_concedido, plazo_meses, tipo_interes, euribor, diferencial, comision_apertura, cuota_mensual, garantia_tipo, garantia_valor_tasacion, estado, requiere_profesor, tabla_amortizacion)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
    [
      'loan-1', 'stu-1', 'Empresa Alfa S.L.', 'ES12000100020000000001', 10000, 10000, 10000, 12,
      4.5, 3.5, 1.0, 100, 853.79, 'property', 50000, 'active', false,
      JSON.stringify([{ cuota: 1, capital: 816.29, interes: 37.5 }])
    ]
  );

  await pg.query(
    `INSERT INTO ofertas_empleo (id, titulo, puesto, nombre_empleado, genero, sueldo_bruto_mensual, edad, estado)
     VALUES ('job-1', 'Operario de CNC', 'operario', 'Carlos Gómez', 'hombre', 1800, 31, 'disponible')`
  );

  await pg.query(
    `INSERT INTO empleados_contratados (id, oferta_id, alumno_id, alumno_nombre, nombre_empleado, puesto, genero, sueldo_bruto_mensual, edad, fecha_contratacion, finiquito_data)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      'emp-1', 'job-hired-99', 'stu-1', 'Empresa Alfa S.L.', 'Lucía Fernández', 'operario',
      'mujer', 1950, 28, '2026-09-15T09:00:00.000Z', JSON.stringify({ pendiente: false })
    ]
  );

  await pg.query(
    `INSERT INTO maquinaria_adquisiciones (id, maquinaria_id, linea_titulo, categoria, alumno_id, alumno_nombre, precio_base, precio_financiado, importe_iva, precio_total, entrada_pagada, saldo_pendiente, metodo_pago, fecha_fin_montaje, estado, nave_instalada_id, nave_instalada_titulo, personal_requerido, potencia_kw, capacidad_produccion_unidades_hora, equipamiento)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)`,
    [
      'mac-1', 'line-a', 'Línea CNC Estrella', 'metal_hierro', 'stu-1', 'Empresa Alfa S.L.',
      12000, 12000, 2520, 14520, 14520, 0, 'contado', '2026-09-20T00:00:00.000Z', 'operativa',
      'acq-1', 'Nave Industrial Norte', 2, 35.5, 120, JSON.stringify(['Torno CNC', 'Prensa'])
    ]
  );

  await pg.query(
    `INSERT INTO vehiculos_comprados (id, alumno_id, alumno_nombre, vehiculo_tipo, titulo, precio_base, importe_iva, precio_total, metodo_pago)
     VALUES ('veh-1', 'stu-1', 'Empresa Alfa S.L.', 'furgoneta_transporte', 'Furgoneta Reparto', 20000, 4200, 24200, 'contado')`
  );

  await pg.query(
    `INSERT INTO materias_primas_inventario (alumno_id, alumno_nombre, fragmentos_hierro_kg, line1_pending_hours, desglose_almacenes)
     VALUES ('stu-1', 'Empresa Alfa S.L.', 500.25, 1.125000, $1)`,
    [JSON.stringify({ 'acq-1': { ironKg: 500.25, starScrewdriversUnits: 42 } })]
  );

  await pg.query(
    `INSERT INTO materias_primas_pedidos (id, alumno_id, alumno_nombre, announcement_id, materia_tipo, materia_titulo, cantidad, peso_unitario_kg, peso_total_kg, precio_base, importe_iva, coste_transporte, importe_total, items, negotiation_history)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
    [
      'rmo-1', 'stu-1', 'Empresa Alfa S.L.', 'ann-1', 'hierro', 'Fragmentos de hierro',
      2, 1000, 2000, 900, 189, 120, 1209,
      JSON.stringify([{ title: 'Pallet hierro', qty: 2 }]),
      JSON.stringify([{ by: 'stu-1', discount: 0 }])
    ]
  );

  await pg.query(
    `INSERT INTO anuncios_materia_prima (id, material_type, title, price_per_unit, seller_id, seller_name, price_alert)
     VALUES ('ann-1', 'hierro', 'Hierro Industrial', 450, 'profesor-1', 'Proveedor Oficial', $1)`,
    [JSON.stringify({ min: 400, max: 500 })]
  );

  await pg.query(
    `INSERT INTO profesor_anuncios_destornilladores (id, titulo, cantidad_inicial, cantidad_vendida, cantidad_restante, precio_unitario, coste_transporte_unitario, historial)
     VALUES ('pad-1', 'Compra pública de destornilladores', 1000, 100, 900, 8.50, 0.45, $1)`,
    [JSON.stringify([{ alumnoId: 'stu-1', cantidad: 100 }])]
  );

  await pg.query(
    `INSERT INTO perfiles_empresa (id, student_id, company_name, description, level)
     VALUES ('prof-stu-1', 'stu-1', 'Empresa Alfa S.L.', 'Fabricante líder', 2)`
  );

  await pg.query(
    `INSERT INTO contactos_mercado (id, user_id, contact_id)
     VALUES ('mc-1', 'stu-1', 'stu-2')`
  );

  await pg.query(
    `INSERT INTO market_messages (id, chat_id, sender_id, sender_name, recipient_id, recipient_name, content, type, invoice_data)
     VALUES ('msg-1', 'stu-1_stu-2', 'stu-1', 'Empresa Alfa S.L.', 'stu-2', 'Tornillería Beta S.A.', 'Factura adjunta', 'invoice', $1)`,
    [JSON.stringify({ invoiceNumber: 'F-100', total: 1209 })]
  );

  await pg.query(
    `INSERT INTO notificaciones (id, user_id, title, message, type)
     VALUES ('not-1', 'stu-1', 'Bienvenida', 'Cuenta activada', 'info')`
  );

  await pg.query(
    `INSERT INTO registros_nomina (id, alumno_id, alumno_nombre, fecha_nomina, mes, anio, num_empleados, total_bruto, total_ss_empleado, total_irpf, total_liquido, total_ss_empresa, detalles_empleados, paid_employee_ids)
     VALUES ('nom-1', 'stu-1', 'Empresa Alfa S.L.', '2026-10-31T12:00:00.000Z', 10, 2026, 1, 1950, 123.83, 234, 1592.17, 583.05, $1, $2)`,
    [JSON.stringify([{ id: 'emp-1', neto: 1592.17 }]), JSON.stringify(['emp-1'])]
  );

  await pg.query(
    `INSERT INTO obligaciones_fiscales (id, alumno_id, alumno_nombre, tipo, concepto, importe, fecha_vencimiento, nomina_id)
     VALUES ('tax-1', 'stu-1', 'Empresa Alfa S.L.', 'irpf', 'Mod. 111 Octubre', 234.00, '2026-11-20T00:00:00.000Z', 'nom-1')`
  );

  await pg.query(
    `INSERT INTO contratos_electricos (id, alumno_id, alumno_nombre, inmueble_id, titulo_inmueble, potencia_contratada_kw, nombre_tarifa, precio_kw_dia, precio_kwh, cups_code)
     VALUES ('elec-c1', 'stu-1', 'Empresa Alfa S.L.', 'acq-1', 'Nave Industrial Norte', 45.00, 'IberLuz 3.0TD', 0.1100, 0.1400, 'ES0021000012345678AB')`
  );

  await pg.query(
    `INSERT INTO facturas_electricidad (id, numero_factura, alumno_id, alumno_nombre, contrato_id, mes, anio, fecha_inicio, fecha_fin, potencia_contratada_kw, precio_kw_dia, importe_potencia, total_kwh, precio_kwh, importe_energia, base_imponible, impuesto_electricidad, importe_iva, importe_total, fecha_vencimiento, desglose_inmuebles)
     VALUES ('elec-b1', 'FE-2026-001', 'stu-1', 'Empresa Alfa S.L.', 'elec-c1', 10, 2026, '2026-10-01', '2026-10-31', 45.00, 0.1100, 153.45, 1200, 0.1400, 168.00, 322.30, 16.48, 71.14, 409.92, '2026-11-10T00:00:00.000Z', $1)`,
    [JSON.stringify([{ propertyId: 'acq-1', totalKwh: 1200 }])]
  );

  // Leave planos_distribucion_naves, contratos_telecom, facturas_telecom, pedidos_oficina, demandas_judiciales EMPTY (0 rows)

  await pg.query(
    `INSERT INTO operaciones_idempotencia (clave, respuesta)
     VALUES ('idem-transfer-999', $1)`,
    [JSON.stringify({ success: true, txId: 'tx-1' })]
  );

  await pg.query(
    `INSERT INTO preferencias_notificacion_email (user_id, email, notificaciones_activas)
     VALUES
       ('profesor-1', 'profesor@correo.egobey.com', TRUE),
       ('stu-1', 'alfa@correo.egobey.com', TRUE)`
  );

  await pg.query(
    `INSERT INTO notificaciones_email_cuota_usuario (user_id, ultimo_envio_at, fecha_dia_madrid, envios_hoy)
     VALUES ('stu-1', '2026-10-15T09:00:00.000Z', '2026-10-15', 1)`
  );

  await pg.query(
    `INSERT INTO notificaciones_email_cuota_global (fecha_dia_madrid, envios_count)
     VALUES ('2026-10-15', 12)`
  );

  await pg.query(
    `INSERT INTO notificaciones_email_log (message_id, recipient_id, estado, provider_status)
     VALUES ('msg-1', 'stu-2', 'sent', 201)`
  );
}

async function initIsolatedSchemaWithE1(pg: PGlite) {
  await pg.exec(SUPABASE_TEST_ROLES_SQL);
  await pg.exec(SCHEMA_DDL);
  await pg.exec(FASE_E1_MIGRATION_SQL);
}

async function runTests() {
  console.log('=== ContaLab Isolated Backup & Restore Test Suite (PGlite PostgreSQL 16) ===\n');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'contalab-backup-test-'));
  const tmpDbJson = path.join(tmpDir, 'db.json');
  const initialDbJsonContent = JSON.stringify({
    defaultInitialBalance: 2500,
    systemLogs: [{ id: 'log-1', timestamp: '2026-10-01T00:00:00.000Z', action: 'INIT', details: 'Test log' }],
    relocationInvoices: [{ id: 'rel-1', amount: 300 }],
  });
  fs.writeFileSync(tmpDbJson, initialDbJsonContent, 'utf-8');

  const sourcePg = new PGlite();
  await initIsolatedSchemaWithE1(sourcePg);
  await seedIsolatedDatabase(sourcePg);

  const executedExportSqls: string[] = [];
  const sourcePool = createPglitePool(sourcePg, {
    onQuery: (sql) => executedExportSqls.push(sql),
  });

  // TEST 1, 2, 3 & 5
  const backup = await exportFullSupabaseBackup(sourcePool, {
    dbFilePath: tmpDbJson,
    databaseUrl: 'postgresql://postgres:secret-password@localhost:5432/testdb',
    serverVersion: '1.2.1',
    now: new Date(2026, 10, 23, 12, 0, 0),
  });

  assert.strictEqual(backup.formatVersion, '2.0');
  assert.strictEqual(backup.backupFormat, 'contalab-supabase-full-backup');
  assert.strictEqual(backup.filename, 'contalab_backup_2026-11-23_120000.json');
  assert.strictEqual(backup.application.name, 'ContaLab');
  assert.ok(!JSON.stringify(backup).includes('secret-password'));

  assert.ok(
    executedExportSqls.some((s) => /BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY/i.test(s)),
    'La exportación debe usar BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY'
  );
  for (const sql of executedExportSqls) {
    assert.ok(
      !/^\s*(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP|CREATE)\b/i.test(sql),
      `La exportación ejecutó una operación de escritura prohibida: ${sql}`
    );
  }
  assert.strictEqual(fs.readFileSync(tmpDbJson, 'utf-8'), initialDbJsonContent);

  assert.strictEqual(backup.inventory.totalTables, 29);
  assert.strictEqual(Object.keys(backup.tables).length, 29);
  const exportedCountsSummary: Record<string, number> = {};
  for (const tableName of CONTALAB_BUSINESS_TABLES_ORDERED) {
    assert.ok(Array.isArray(backup.tables[tableName]), `Falta tabla ${tableName}`);
    assert.strictEqual(backup.inventory.tables[tableName].exported, true);
    const dbCountRes = await sourcePg.query(`SELECT COUNT(*)::int AS cnt FROM "${tableName}"`);
    const dbCount = Number((dbCountRes.rows[0] as any).cnt);
    assert.strictEqual(backup.inventory.tables[tableName].rowCount, dbCount);
    assert.strictEqual(backup.tables[tableName].length, dbCount);
    exportedCountsSummary[tableName] = dbCount;
  }

  const emptyTableNames = [
    'planos_distribucion_naves',
    'contratos_telecom',
    'facturas_telecom',
    'pedidos_oficina',
    'demandas_judiciales',
  ];
  for (const et of emptyTableNames) {
    assert.strictEqual(backup.inventory.tables[et].exported, true);
    assert.strictEqual(backup.inventory.tables[et].empty, true);
    assert.strictEqual(backup.inventory.tables[et].rowCount, 0);
    assert.deepStrictEqual(backup.tables[et], []);
  }

  const expectedInternalNames = [
    'operaciones_idempotencia',
    'notificaciones_email_cuota_usuario',
    'notificaciones_email_cuota_global',
    'notificaciones_email_log',
  ];
  for (const intName of expectedInternalNames) {
    assert.ok(!Object.prototype.hasOwnProperty.call(backup.tables, intName), `${intName} no debe estar en backup.tables`);
    assert.ok(!Object.prototype.hasOwnProperty.call(backup.inventory.tables, intName), `${intName} no debe estar en backup.inventory.tables`);
  }
  assert.strictEqual(backup.inventory.excludedInternalTables.length, 4);
  for (const intName of expectedInternalNames) {
    const entry = backup.inventory.excludedInternalTables.find((e) => e.tableName === intName);
    assert.ok(entry, `Falta ${intName} en excludedInternalTables`);
    assert.strictEqual(entry!.classification, 'internal_system');
    assert.strictEqual(entry!.presentInDatabase, true);
    assert.strictEqual(entry!.rowCount, 1);
  }

  assert.strictEqual(backup.tables.facturas_electricidad[0].fecha_inicio, '2026-10-01');
  assert.strictEqual(backup.tables.facturas_electricidad[0].fecha_fin, '2026-10-31');
  assert.strictEqual(backup.tables.materias_primas_inventario[0].line1_pending_hours, '1.125000');

  console.log(`[PASS] Tests 1, 2, 3 & 5: Exportación completa (${backup.inventory.totalTables} tablas, ${backup.inventory.totalRows} registros, 5 tablas vacías verificadas, 4 tablas internas excluidas, DATE/NUMERIC/JSONB intactos, transacción REPEATABLE READ READ ONLY).`);

  // TEST 4: Read errors prevent generating a backup
  await assert.rejects(async () => exportFullSupabaseBackup(null), /No hay conexión activa/);

  const incompletePg = new PGlite();
  await initIsolatedSchemaWithE1(incompletePg);
  await incompletePg.exec('DROP TABLE demandas_judiciales');
  await assert.rejects(
    async () => exportFullSupabaseBackup(createPglitePool(incompletePg)),
    /Faltan tablas obligatorias.*demandas_judiciales/
  );

  let rolledBackOnError = false;
  const failingReadPool = createPglitePool(sourcePg, {
    failOnSqlPattern: /FROM\s+"demandas_judiciales"/i,
    onQuery: (sql) => {
      if (/ROLLBACK/i.test(sql)) rolledBackOnError = true;
    },
  });
  await assert.rejects(
    async () => exportFullSupabaseBackup(failingReadPool),
    /Simulated database failure/
  );
  assert.ok(rolledBackOnError);
  console.log('[PASS] Test 4: Errores de lectura, tablas ausentes y falta de conexión abortan la exportación sin generar copia parcial.');

  // TEST 6: Round-trip JSON + inspection + import into fresh test DB
  const serializedBackupJson = JSON.stringify(backup, null, 2);
  const parsedBackup = JSON.parse(serializedBackupJson);

  const inspection = inspectBackupPayload(parsedBackup);
  assert.strictEqual(inspection.valid, true);
  assert.strictEqual(inspection.format, 'v2_supabase_full');
  assert.strictEqual(inspection.integrityVerified, true);
  assert.strictEqual(inspection.totalTables, 29);
  assert.strictEqual(inspection.totalRows, backup.inventory.totalRows);

  const targetPg = new PGlite();
  await initIsolatedSchemaWithE1(targetPg);
  await targetPg.query(
    `INSERT INTO cuentas (id, alumno, saldo, usuario, password, role) VALUES ('old-stu', 'Alumno Viejo', 99999, 'old', 'oldpass', 'student')`
  );
  await targetPg.query(
    `INSERT INTO demandas_judiciales (id, numero_autos, juzgado, tipo, demandante_id, demandante_nombre, demandado_id, demandado_nombre, cuantia_reclamada, intereses_costas, cuantia_total, estado)
     VALUES ('old-lawsuit', 'AUTOS-999', 'Juzgado 1', 'juicio_cambiario', 'old-stu', 'Old', 'old-stu', 'Old', 100, 0, 100, 'pendiente')`
  );
  await targetPg.query(
    `INSERT INTO operaciones_idempotencia (clave, respuesta) VALUES ('stale-key', '{"old":true}')`
  );

  const targetPool = createPglitePool(targetPg);
  const restoreRes = await restoreFullSupabaseBackup(targetPool, parsedBackup);

  assert.strictEqual(restoreRes.success, true);
  assert.strictEqual(restoreRes.format, 'v2_supabase_full');
  assert.strictEqual(restoreRes.restoredTables, 29);
  assert.strictEqual(restoreRes.totalRestoredRows, backup.inventory.totalRows);

  assert.strictEqual((await targetPg.query(`SELECT * FROM cuentas WHERE id = 'old-stu'`)).rows.length, 0);
  assert.strictEqual((await targetPg.query(`SELECT * FROM demandas_judiciales`)).rows.length, 0);
  assert.strictEqual((await targetPg.query(`SELECT * FROM operaciones_idempotencia`)).rows.length, 0);
  assert.strictEqual((await targetPg.query(`SELECT * FROM preferencias_notificacion_email`)).rows.length, 2);

  const reExported = await exportFullSupabaseBackup(targetPool, {
    now: new Date(2026, 10, 23, 12, 0, 0),
  });
  for (const tableName of CONTALAB_BUSINESS_TABLES_ORDERED) {
    assert.strictEqual(reExported.inventory.tables[tableName].rowCount, backup.inventory.tables[tableName].rowCount);
    assert.strictEqual(reExported.inventory.tables[tableName].sha256, backup.inventory.tables[tableName].sha256);
  }
  console.log('[PASS] Test 6: Restauración completa en base de datos limpia verificada; re-exportación coincide 100% en recuentos, campos y hashes SHA-256.');

  // TEST 7: Rollback & validation
  const tamperedBackup = JSON.parse(serializedBackupJson);
  tamperedBackup.tables.cuentas[0].saldo = '999999.00';
  assert.strictEqual(inspectBackupPayload(tamperedBackup).valid, false);
  await assert.rejects(async () => restoreFullSupabaseBackup(targetPool, tamperedBackup), /Fallo de integridad SHA-256/);

  const unknownTableBackup = JSON.parse(serializedBackupJson);
  unknownTableBackup.tables.tabla_inventada = [{ id: '1' }];
  const unknownInspect = inspectBackupPayload(unknownTableBackup);
  assert.strictEqual(unknownInspect.valid, false);
  assert.ok(unknownInspect.errors.some((e) => e.includes('tabla_inventada')));

  const beforeCuentasCnt = Number(((await targetPg.query('SELECT COUNT(*)::int AS cnt FROM cuentas')).rows[0] as any).cnt);
  const beforeMovCnt = Number(((await targetPg.query('SELECT COUNT(*)::int AS cnt FROM movimientos')).rows[0] as any).cnt);
  const failingRestorePool = createPglitePool(targetPg, {
    failOnSqlPattern: /INSERT INTO "prestamos"/i,
  });
  await assert.rejects(async () => restoreFullSupabaseBackup(failingRestorePool, parsedBackup), /Simulated database failure/);
  assert.strictEqual(Number(((await targetPg.query('SELECT COUNT(*)::int AS cnt FROM cuentas')).rows[0] as any).cnt), beforeCuentasCnt);
  assert.strictEqual(Number(((await targetPg.query('SELECT COUNT(*)::int AS cnt FROM movimientos')).rows[0] as any).cnt), beforeMovCnt);

  const fkPg = new PGlite();
  await initIsolatedSchemaWithE1(fkPg);
  await fkPg.exec(`
    ALTER TABLE movimientos ADD CONSTRAINT fk_mov_cuenta FOREIGN KEY (cuenta_id) REFERENCES cuentas(id);
    ALTER TABLE facturas_alquiler ADD CONSTRAINT fk_falq_obl FOREIGN KEY (obligacion_id) REFERENCES obligaciones_pago(id);
    ALTER TABLE obligaciones_fiscales ADD CONSTRAINT fk_tax_nomina FOREIGN KEY (nomina_id) REFERENCES registros_nomina(id);
  `);
  const fkPool = createPglitePool(fkPg);
  await restoreFullSupabaseBackup(fkPool, parsedBackup);
  const fkSecondRestore = await restoreFullSupabaseBackup(fkPool, parsedBackup);
  assert.strictEqual(fkSecondRestore.totalRestoredRows, backup.inventory.totalRows);
  console.log('[PASS] Test 7: Fallo intermedio ejecuta ROLLBACK completo; manipulaciones/tablas desconocidas rechazadas; claves foráneas respetadas en borrado e inserción.');

  // TEST 8: Legacy v1 backup identification & non-inventing partial restore
  const legacyV1Backup = {
    users: [
      {
        id: 'stu-legacy-1',
        name: 'Alumno Legacy',
        username: 'alumnolegacy',
        password: 'mi-password-real',
        role: 'student',
        accountNumber: 'ES99000100020000000099',
        balance: 5000,
        level: 1,
      },
    ],
    transfers: [
      {
        id: 'tx-leg-1',
        senderId: 'stu-legacy-1',
        senderName: 'Alumno Legacy',
        senderAccount: 'ES99000100020000000099',
        receiverId: 'corp-1',
        receiverName: 'Proveedor',
        receiverAccount: 'ES210001000299887711',
        amount: 250,
        concept: 'Pago legacy',
        timestamp: '2026-09-10T10:00:00.000Z',
      },
    ],
    systemLogs: [],
    defaultInitialBalance: 1500,
  };

  const legacyInspection = inspectBackupPayload(legacyV1Backup);
  assert.strictEqual(legacyInspection.valid, true);
  assert.strictEqual(legacyInspection.format, 'legacy_v1_partial');
  assert.strictEqual(legacyInspection.integrityVerified, false);
  assert.ok(legacyInspection.warnings.some((w) => w.includes('FORMATO ANTIGUO PARCIAL')));

  const legacyTargetPg = new PGlite();
  await initIsolatedSchemaWithE1(legacyTargetPg);
  const legacyRes = await restoreFullSupabaseBackup(createPglitePool(legacyTargetPg), legacyV1Backup);
  assert.strictEqual(legacyRes.format, 'legacy_v1_partial');
  const legacyAccounts = await legacyTargetPg.query('SELECT * FROM cuentas');
  assert.strictEqual(legacyAccounts.rows.length, 1);
  assert.strictEqual((legacyAccounts.rows[0] as any).id, 'stu-legacy-1');
  assert.strictEqual((legacyAccounts.rows[0] as any).password, 'mi-password-real');
  console.log('[PASS] Test 8: Copia antigua v1 identificada claramente como parcial sin verificación SHA-256 y restaurada sin inventar registros.');

  // TEST 9: Fase E1 — Idempotency, RLS, Role Permissions, profesor-1 without FK, & Pre-E1 28-table v2.0 backup compatibility
  // 9.1 Re-run Fase E1 migration SQL a second time (idempotency)
  await sourcePg.exec(FASE_E1_MIGRATION_SQL);

  const e1Tables = [
    'preferencias_notificacion_email',
    'notificaciones_email_cuota_usuario',
    'notificaciones_email_cuota_global',
    'notificaciones_email_log',
  ];

  // 9.2 Verify RLS enabled + zero privileges for anon/authenticated + full privileges for service_role
  for (const tbl of e1Tables) {
    const rlsRes = await sourcePg.query(
      `SELECT relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = $1`,
      [tbl]
    );
    assert.strictEqual((rlsRes.rows[0] as any)?.relrowsecurity, true, `RLS debe estar activo en ${tbl}`);

    for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) {
      const anonPriv = await sourcePg.query(`SELECT has_table_privilege('anon', $1, $2) AS allowed`, [`public.${tbl}`, priv]);
      assert.strictEqual((anonPriv.rows[0] as any).allowed, false, `anon no debe tener ${priv} en ${tbl}`);

      const authPriv = await sourcePg.query(`SELECT has_table_privilege('authenticated', $1, $2) AS allowed`, [`public.${tbl}`, priv]);
      assert.strictEqual((authPriv.rows[0] as any).allowed, false, `authenticated no debe tener ${priv} en ${tbl}`);

      const srPriv = await sourcePg.query(`SELECT has_table_privilege('service_role', $1, $2) AS allowed`, [`public.${tbl}`, priv]);
      assert.strictEqual((srPriv.rows[0] as any).allowed, true, `service_role debe tener ${priv} en ${tbl}`);
    }
  }

  // 9.3 Verify profesor-1 can be inserted into preferencias_notificacion_email WITHOUT any row in cuentas
  const standaloneE1Pg = new PGlite();
  await initIsolatedSchemaWithE1(standaloneE1Pg);
  await standaloneE1Pg.query(
    `INSERT INTO preferencias_notificacion_email (user_id, email, notificaciones_activas)
     VALUES ('profesor-1', 'docente@correo.egobey.com', TRUE)`
  );
  await standaloneE1Pg.query(
    `INSERT INTO notificaciones_email_cuota_usuario (user_id, ultimo_envio_at, fecha_dia_madrid, envios_hoy)
     VALUES ('profesor-1', '2026-10-15T10:00:00.000Z', '2026-10-15', 1)`
  );
  await standaloneE1Pg.query(
    `INSERT INTO notificaciones_email_cuota_global (fecha_dia_madrid, envios_count)
     VALUES ('2026-10-15', 1)`
  );
  await standaloneE1Pg.query(
    `INSERT INTO notificaciones_email_log (message_id, recipient_id, estado, provider_status)
     VALUES ('msg-prof-1', 'profesor-1', 'sent', 201)`
  );
  assert.strictEqual((await standaloneE1Pg.query(`SELECT * FROM cuentas`)).rows.length, 0);
  assert.strictEqual((await standaloneE1Pg.query(`SELECT * FROM preferencias_notificacion_email WHERE user_id = 'profesor-1'`)).rows.length, 1);

  // 9.4 Synthesize a pre-E1 28-table v2.0 backup from the exact original 28 tables and verify inspection + restore preserves existing email preferences & quotas
  const cryptoMod = await import('crypto');
  const sha = (s: string) => cryptoMod.createHash('sha256').update(s, 'utf8').digest('hex');
  const preE1Backup = JSON.parse(serializedBackupJson);
  delete preE1Backup.tables.preferencias_notificacion_email;
  delete preE1Backup.inventory.tables.preferencias_notificacion_email;
  preE1Backup.inventory.expectedBusinessTables = [...ORIGINAL_CONTALAB_BUSINESS_TABLES_ORDERED];
  preE1Backup.inventory.excludedInternalTables = preE1Backup.inventory.excludedInternalTables.filter(
    (e: any) => e.tableName === 'operaciones_idempotencia'
  );
  const preE1PerTableSha: Array<[string, string]> = [];
  const preE1Counts: Record<string, number> = {};
  let preE1TotalRows = 0;
  for (const t of ORIGINAL_CONTALAB_BUSINESS_TABLES_ORDERED) {
    preE1PerTableSha.push([t, preE1Backup.inventory.tables[t].sha256]);
    preE1Counts[t] = preE1Backup.tables[t].length;
    preE1TotalRows += preE1Backup.tables[t].length;
  }
  const preE1TablesSha = sha(JSON.stringify(preE1PerTableSha));
  const preE1ManifestSha = sha(
    JSON.stringify({
      formatVersion: preE1Backup.formatVersion,
      backupFormat: preE1Backup.backupFormat,
      exportedAt: preE1Backup.exportedAt,
      applicationName: preE1Backup.application.name,
      totalTables: ORIGINAL_CONTALAB_BUSINESS_TABLES_ORDERED.length,
      totalRows: preE1TotalRows,
      tablesSha256: preE1TablesSha,
      tableCounts: ORIGINAL_CONTALAB_BUSINESS_TABLES_ORDERED.map((t) => [t, preE1Counts[t] ?? 0]),
    })
  );
  preE1Backup.inventory.totalTables = ORIGINAL_CONTALAB_BUSINESS_TABLES_ORDERED.length;
  preE1Backup.inventory.totalRows = preE1TotalRows;
  preE1Backup.integrity.tableCount = ORIGINAL_CONTALAB_BUSINESS_TABLES_ORDERED.length;
  preE1Backup.integrity.totalRows = preE1TotalRows;
  preE1Backup.integrity.tablesSha256 = preE1TablesSha;
  preE1Backup.integrity.manifestSha256 = preE1ManifestSha;

  const preE1Inspection = inspectBackupPayload(preE1Backup);
  assert.strictEqual(preE1Inspection.valid, true);
  assert.strictEqual(preE1Inspection.format, 'v2_supabase_full');
  assert.strictEqual(preE1Inspection.integrityVerified, true);
  assert.strictEqual(preE1Inspection.totalTables, 28);
  assert.ok(preE1Inspection.warnings.some((w) => w.includes('preferencias_notificacion_email')));

  // Strict validation of the 28 original tables MUST still fail if tampered or one is missing
  const preE1MissingOriginal = JSON.parse(JSON.stringify(preE1Backup));
  delete preE1MissingOriginal.tables.demandas_judiciales;
  assert.strictEqual(inspectBackupPayload(preE1MissingOriginal).valid, false);

  const preE1TamperedCount = JSON.parse(JSON.stringify(preE1Backup));
  preE1TamperedCount.inventory.tables.cuentas.rowCount = 999;
  assert.strictEqual(inspectBackupPayload(preE1TamperedCount).valid, false);

  const preE1WithOperationalTable = JSON.parse(JSON.stringify(preE1Backup));
  preE1WithOperationalTable.tables.notificaciones_email_log = [{ message_id: 'x', recipient_id: 'y', estado: 'sent' }];
  assert.strictEqual(inspectBackupPayload(preE1WithOperationalTable).valid, false);

  // Restore pre-E1 28-table backup onto standaloneE1Pg which already has profesor-1 & student email preferences + quotas
  await standaloneE1Pg.query(
    `INSERT INTO preferencias_notificacion_email (user_id, email, notificaciones_activas)
     VALUES ('stu-custom', 'custom@correo.egobey.com', TRUE)`
  );
  const preE1RestoreRes = await restoreFullSupabaseBackup(createPglitePool(standaloneE1Pg), preE1Backup);
  assert.strictEqual(preE1RestoreRes.success, true);
  assert.strictEqual(preE1RestoreRes.restoredTables, 28);
  assert.strictEqual((await standaloneE1Pg.query(`SELECT * FROM cuentas`)).rows.length, 3);
  assert.strictEqual(
    (await standaloneE1Pg.query(`SELECT * FROM preferencias_notificacion_email ORDER BY user_id`)).rows.length,
    2,
    'Restaurar copia pre-E1 de 28 tablas no debe borrar preferencias_notificacion_email'
  );
  assert.strictEqual((await standaloneE1Pg.query(`SELECT * FROM notificaciones_email_cuota_usuario`)).rows.length, 1);
  assert.strictEqual((await standaloneE1Pg.query(`SELECT * FROM notificaciones_email_cuota_global`)).rows.length, 1);
  assert.strictEqual((await standaloneE1Pg.query(`SELECT * FROM notificaciones_email_log`)).rows.length, 1);
  console.log('[PASS] Test 9: Migración E1 idempotente, RLS y permisos estrictos, profesor-1 sin cuentas, y compatibilidad total de copias pre-E1 (28 tablas) conservando preferencias y cuotas.');

  console.log('\nRecuento por tabla en la prueba aislada:');
  for (const t of CONTALAB_BUSINESS_TABLES_ORDERED) {
    console.log(`  - ${t}: ${exportedCountsSummary[t]}`);
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
  await sourcePg.close();
  await incompletePg.close();
  await targetPg.close();
  await fkPg.close();
  await legacyTargetPg.close();
  await standaloneE1Pg.close();

  console.log('\n=== TODAS LAS PRUEBAS AISLADAS COMPLETADAS CON ÉXITO ===');
}

runTests().catch((err) => {
  console.error('\n[TEST FAILURE]:', err);
  process.exit(1);
});
