/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Isolated test suite for ContaLab FASE P1:
 *   Contención urgente de duplicaciones, exclusión absoluta de facturas manuales
 *   y eliminación de lecturas mutativas del inventario.
 *
 * Uses ephemeral in-memory PGlite (PostgreSQL WASM), a temporary db.json in os.tmpdir(),
 * and real Express HTTP endpoints. NEVER touches real Supabase or /db.json.
 */

import assert from 'assert';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';
import { PGlite } from '@electric-sql/pglite';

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
CREATE TABLE IF NOT EXISTS movimientos_existencias (
  id VARCHAR(255) PRIMARY KEY,
  fecha TIMESTAMPTZ NOT NULL,
  source_type VARCHAR(50) NOT NULL,
  source_id VARCHAR(255) NOT NULL,
  line_index INT NOT NULL DEFAULT 0,
  movement_phase VARCHAR(20) NOT NULL CHECK (movement_phase IN ('sent', 'received')),
  producto VARCHAR(255) NOT NULL,
  cantidad NUMERIC(14, 3) NOT NULL CHECK (cantidad > 0),
  unidad VARCHAR(16) NOT NULL CHECK (unidad IN ('kg', 'u')),
  emisor_id VARCHAR(255),
  emisor_nombre TEXT NOT NULL,
  receptor_id VARCHAR(255),
  receptor_nombre TEXT NOT NULL,
  es_historico BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_mov_existencias_source UNIQUE (source_type, source_id, line_index, movement_phase)
);
CREATE TABLE IF NOT EXISTS transferencias_existencias (
  id VARCHAR(255) PRIMARY KEY,
  transfer_id VARCHAR(255) NOT NULL UNIQUE,
  fecha TIMESTAMPTZ NOT NULL,
  emisor_id VARCHAR(255) NOT NULL,
  emisor_nombre TEXT NOT NULL,
  receptor_id VARCHAR(255) NOT NULL,
  receptor_nombre TEXT NOT NULL,
  producto VARCHAR(255) NOT NULL,
  producto_key VARCHAR(100) NOT NULL,
  cantidad NUMERIC(14, 3) NOT NULL CHECK (cantidad > 0),
  transporte VARCHAR(50) NOT NULL,
  nave_origen_id VARCHAR(255),
  nave_origen_nombre TEXT,
  nave_destino_id VARCHAR(255),
  nave_destino_nombre TEXT,
  envio_id VARCHAR(255),
  linea_num INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS avisos_profesor (
  id VARCHAR(100) PRIMARY KEY,
  titulo VARCHAR(160) NOT NULL,
  mensaje TEXT NOT NULL,
  tipo VARCHAR(20) NOT NULL,
  texto_boton VARCHAR(60) NOT NULL DEFAULT 'Entendido',
  activo BOOLEAN NOT NULL DEFAULT FALSE,
  retirado BOOLEAN NOT NULL DEFAULT FALSE,
  todos_los_niveles BOOLEAN NOT NULL DEFAULT TRUE,
  para_nivel_1 BOOLEAN NOT NULL DEFAULT TRUE,
  para_nivel_2 BOOLEAN NOT NULL DEFAULT TRUE,
  para_nivel_3 BOOLEAN NOT NULL DEFAULT TRUE,
  max_apariciones INTEGER NOT NULL DEFAULT 1,
  fecha_inicio TIMESTAMPTZ,
  fecha_fin TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  creado_por VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS avisos_profesor_vistas (
  aviso_id VARCHAR(100) NOT NULL,
  aviso_version INTEGER NOT NULL,
  alumno_id VARCHAR(255) NOT NULL,
  veces_mostrado INTEGER NOT NULL DEFAULT 0,
  confirmado BOOLEAN NOT NULL DEFAULT FALSE,
  confirmado_at TIMESTAMPTZ,
  primera_vista_at TIMESTAMPTZ,
  ultima_vista_at TIMESTAMPTZ,
  PRIMARY KEY (aviso_id, aviso_version, alumno_id)
);
CREATE TABLE IF NOT EXISTS avisos_profesor_eventos (
  aviso_id VARCHAR(100) NOT NULL,
  aviso_version INTEGER NOT NULL,
  alumno_id VARCHAR(255) NOT NULL,
  session_iat BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (aviso_id, aviso_version, alumno_id, session_iat)
);
`;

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

async function run() {
  console.log('=== ContaLab FASE P1 Inventory Containment Test Suite (Isolated PGlite + HTTP) ===\n');

  process.env.CONTALAB_TEST_NO_LISTEN = '1';
  process.env.DATABASE_URL = '';
  process.env.SUPABASE_DATABASE_URL = '';
  process.env.SESSION_SECRET = 'isolated-test-session-secret-fase-p1';
  process.env.EMAIL_NOTIFICATIONS_ENABLED = 'false';

  const {
    app,
    configureTestServerState,
    generateSessionToken,
    clearAllSessionCaches,
    isManualChatInvoiceOrder,
    isNonPhysicalServiceOrder,
    isManualOrNonPhysicalOrder,
    isOrderEligibleForInventoryCredit,
    resolveMappedOrderInventoryCredited,
    creditOrderMaterialsToInventory,
    checkAndCalculateProduction,
    calculateAndPersistStudentProductionPg,
    parseRawMaterialOrderRow,
    mapRawMaterialOrderListRowFromPg,
  } = await import('../server.js');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'contalab-fase-p1-'));
  const tmpDbFile = path.join(tmpDir, 'db.json');

  const pg = new PGlite();
  await pg.exec(SUPABASE_TEST_ROLES_SQL);
  await pg.exec(FULL_TEST_SCHEMA_DDL);

  const testPool = createConcurrentSafePglitePool(pg);

  const users = [
    { id: 'profesor-1', name: 'Profesor Principal', username: 'pupdaniel', password: '123', role: 'teacher', accountNumber: 'ES000000000000000001', balance: 0, level: 1 },
    { id: 'stu-l1-fab', name: 'Fábrica Nivel 1 S.L.', username: 'fabl1', password: '123', role: 'student', accountNumber: 'ES110000000000000001', balance: 100000, level: 1 },
    { id: 'stu-l2-com', name: 'Comercial Nivel 2 S.L.', username: 'coml2', password: '123', role: 'student', accountNumber: 'ES110000000000000002', balance: 100000, level: 2 },
    { id: 'stu-l3-com', name: 'Distribuidora Nivel 3 S.A.', username: 'coml3', password: '123', role: 'student', accountNumber: 'ES110000000000000003', balance: 100000, level: 3 },
    { id: 'stu-no-inv-row', name: 'Sin Fila Inventario S.L.', username: 'noinv', password: '123', role: 'student', accountNumber: 'ES110000000000000004', balance: 50000, level: 2 },
    // Historical simulation companies (Block G) - strictly in isolated PGlite memory!
    { id: 'user-1cjfkekns', name: 'Roscafina, S.L.', username: 'roscafina', password: '123', role: 'student', accountNumber: 'ES110000000000000010', balance: 50000, level: 2 },
    { id: 'stu-ci-asesores', name: 'C&I Asesores, S.L.', username: 'ciasesores', password: '123', role: 'student', accountNumber: 'ES110000000000000011', balance: 50000, level: 2 },
    { id: 'stu-tornova', name: 'Tornova, S.L.', username: 'tornova', password: '123', role: 'student', accountNumber: 'ES110000000000000012', balance: 50000, level: 2 },
    { id: 'stu-atornillados', name: 'Atornillados, S.L.', username: 'atornillados', password: '123', role: 'student', accountNumber: 'ES110000000000000013', balance: 50000, level: 2 },
  ];

  for (const u of users) {
    await pg.query(
      `INSERT INTO cuentas (id, alumno, saldo, usuario, password, account_number, role, level)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [u.id, u.name, u.balance, u.username, u.password, u.accountNumber, u.role, u.level]
    );
    if (u.role === 'student') {
      await pg.query(
        `INSERT INTO contratos_telecom (id, alumno_id, alumno_nombre, plan_id, plan_nombre, proveedor, precio_mensual, estado)
         VALUES ($1, $2, $3, 'plan-1', 'Fibra Empresa', 'TelecomLab', 49.9, 'active')`,
        [`tel_${u.id}`, u.id, u.name]
      );
      await pg.query(
        `INSERT INTO pedidos_oficina (id, numero_pedido, alumno_id, alumno_nombre, items, subtotal, tipo_iva, importe_iva, importe_total)
         VALUES ($1, $2, $3, $4, $5::jsonb, 600, 21, 126, 726)`,
        [`po_${u.id}`, `OF-${u.id}`, u.id, u.name, JSON.stringify([{ category: 'sobremesa', itemName: 'PC', qty: 1 }])]
      );
      if (u.level >= 2 && (u.id === 'stu-l2-com' || u.id === 'stu-l3-com')) {
        const propId = `prop_${u.id}`;
        const acqId = `acq_${u.id}_nave`;
        await pg.query(
          `INSERT INTO adquisiciones (id, inmueble_id, inmueble_titulo, inmueble_tipo, operacion, alumno_id, alumno_nombre, superficie_m2, porcentaje_suelo, precio_base, importe_iva, precio_total, metodo_pago)
           VALUES ($1, $2, $3, 'nave_industrial', 'compra', $4, $5, 200, 20, 60000, 12600, 72600, 'contado')`,
          [acqId, propId, `Nave ${u.name}`, u.id, u.name]
        );
        await pg.query(
          `INSERT INTO contratos_electricos (id, alumno_id, alumno_nombre, inmueble_id, titulo_inmueble, potencia_contratada_kw, nombre_tarifa, precio_kw_dia, precio_kwh, estado)
           VALUES ($1, $2, $3, $4, $5, 50, 'Tarifa Comercial', 0.12, 0.15, 'active')`,
          [`elec_${u.id}`, u.id, u.name, propId, `Nave ${u.name}`]
        );
        await pg.query(
          `INSERT INTO vehiculos_comprados (id, alumno_id, alumno_nombre, vehiculo_tipo, titulo, precio_base, importe_iva, precio_total, metodo_pago, propiedad_asignada_id, estado)
           VALUES ($1, $2, $3, 'carretilla_elevadora', 'Carretilla Comercial', 12000, 2520, 14520, 'contado', $4, 'activo')`,
          [`veh_${u.id}`, u.id, u.name, propId]
        );
        await pg.query(
          `INSERT INTO empleados_contratados (id, oferta_id, alumno_id, alumno_nombre, nombre_empleado, puesto, genero, sueldo_bruto_mensual, edad, estado)
           VALUES ($1, $2, $3, $4, 'Mozo Almacén', 'Mozo de almacén', 'M', 1400, 28, 'activo')`,
          [`emp_mozo_${u.id}`, `of_mozo_${u.id}`, u.id, u.name]
        );
      }
    }
  }

  const baseDbPayload = {
    users: users.map((u) => ({ ...u })),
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
  fs.writeFileSync(tmpDbFile, JSON.stringify(baseDbPayload, null, 2), 'utf-8');

  configureTestServerState({ ready: true, testPool, testDbFile: tmpDbFile });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const tokenFor = (id: string) => {
    const u = users.find((x) => x.id === id)!;
    return generateSessionToken(u.id, u.role as 'student' | 'teacher', u.username);
  };

  const apiCall = async (
    method: string,
    urlPath: string,
    token: string,
    body?: any,
    headers: Record<string, string> = {}
  ) => {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      // non-json response
    }
    return { status: res.status, text, json };
  };

  try {
    // =========================================================================
    // BLOQUE A: Exclusión absoluta de facturas manuales de chat (11 casos A1-A11)
    // =========================================================================
    console.log('1. [Bloque A] Exclusión absoluta de facturas manuales de mensajería directa...');

    // Seed initial zero inventory for stu-l2-com (warehouse already created in seed loop)
    await pg.query(
      `INSERT INTO materias_primas_inventario (alumno_id, alumno_nombre, destornilladores_hierro, destornilladores_metal, destornilladores_punta_estrella, destornilladores_punta_plana, productos_ensamblados, desglose_almacenes)
       VALUES ('stu-l2-com', 'Comercial Nivel 2 S.L.', 0, 0, 0, 0, 0, '{}'::jsonb)`
    );

    const manualCases: Array<{
      code: string;
      row: Record<string, any>;
    }> = [
      {
        code: 'A1',
        row: {
          id: 'ord_a1',
          alumno_id: 'stu-l2-com',
          alumno_nombre: 'Comercial Nivel 2 S.L.',
          announcement_id: 'manual_invoice',
          materia_tipo: 'producto_final',
          materia_titulo: 'Destornilladores punta plana',
          cantidad: 10000,
          peso_unitario_kg: 0.1,
          peso_total_kg: 1000,
          precio_base: 10000,
          importe_iva: 2100,
          coste_transporte: 0,
          importe_total: 12100,
          necesita_transporte: false,
          estado: 'facturado',
          inventory_credited: false,
          seller_id: 'stu-l1-fab',
          seller_name: 'Fábrica Nivel 1 S.L.',
          items: [{ announcementId: 'manual_item', materialType: 'producto_final', materialTitle: 'Destornilladores punta plana', quantity: 10000, unitPrice: 1, totalPrice: 10000 }],
          invoiced_at: '2026-12-01T10:00:00.000Z',
          invoice_number: 'F-A1',
        },
      },
      {
        code: 'A2',
        row: {
          id: 'ord_a2',
          alumno_id: 'stu-l2-com',
          alumno_nombre: 'Comercial Nivel 2 S.L.',
          announcement_id: 'manual_invoice',
          materia_tipo: 'producto_final',
          materia_titulo: 'Destornilladores de punta plana',
          cantidad: 5000,
          peso_unitario_kg: 0.1,
          peso_total_kg: 500,
          precio_base: 5000,
          importe_iva: 1050,
          coste_transporte: 0,
          importe_total: 6050,
          necesita_transporte: false,
          estado: 'facturado',
          inventory_credited: null,
          seller_id: 'stu-l1-fab',
          seller_name: 'Fábrica Nivel 1 S.L.',
          items: [{ announcementId: 'manual_item', materialType: 'producto_final', materialTitle: 'Destornilladores de punta plana', quantity: 5000 }],
          invoiced_at: '2026-12-01T11:00:00.000Z',
          invoice_number: 'F-A2',
        },
      },
      {
        code: 'A3',
        row: {
          id: 'ord_a3',
          alumno_id: 'stu-l2-com',
          alumno_nombre: 'Comercial Nivel 2 S.L.',
          announcement_id: 'manual_invoice',
          materia_tipo: 'producto_final',
          materia_titulo: 'Destornilladores punta estrella',
          cantidad: 2500,
          peso_unitario_kg: 0.1,
          peso_total_kg: 250,
          precio_base: 2500,
          importe_iva: 525,
          coste_transporte: 0,
          importe_total: 3025,
          necesita_transporte: false,
          estado: 'facturado',
          inventory_credited: true, // dirty historical flag on manual invoice
          seller_id: 'stu-l1-fab',
          seller_name: 'Fábrica Nivel 1 S.L.',
          items: [{ announcementId: 'manual_item', materialType: 'producto_final', materialTitle: 'Destornilladores punta estrella', quantity: 2500 }],
          invoiced_at: '2026-12-01T12:00:00.000Z',
          invoice_number: 'F-A3',
        },
      },
      {
        code: 'A4',
        row: {
          id: 'ord_a4',
          alumno_id: 'stu-l2-com',
          alumno_nombre: 'Comercial Nivel 2 S.L.',
          announcement_id: 'manual_invoice',
          materia_tipo: 'producto_final',
          materia_titulo: 'Destornilladores punta plana (pagada)',
          cantidad: 300,
          peso_unitario_kg: 0.1,
          peso_total_kg: 30,
          precio_base: 300,
          importe_iva: 63,
          coste_transporte: 0,
          importe_total: 363,
          necesita_transporte: false,
          estado: 'pagado',
          inventory_credited: false,
          seller_id: 'stu-l1-fab',
          items: [{ announcementId: 'manual_item', materialType: 'producto_final', materialTitle: 'Destornilladores punta plana', quantity: 300 }],
        },
      },
      {
        code: 'A5',
        row: {
          id: 'ord_a5',
          alumno_id: 'stu-l2-com',
          alumno_nombre: 'Comercial Nivel 2 S.L.',
          announcement_id: 'manual_invoice',
          materia_tipo: 'producto_final',
          materia_titulo: 'Destornilladores punta estrella (parcial)',
          cantidad: 400,
          peso_unitario_kg: 0.1,
          peso_total_kg: 40,
          precio_base: 400,
          importe_iva: 84,
          coste_transporte: 0,
          importe_total: 484,
          necesita_transporte: false,
          estado: 'facturado',
          inventory_credited: false,
          seller_id: 'stu-l1-fab',
          items: [{ announcementId: 'manual_item', materialType: 'producto_final', materialTitle: 'Destornilladores punta estrella', quantity: 400 }],
        },
      },
      {
        code: 'A6',
        row: {
          id: 'ord_a6',
          alumno_id: 'stu-l2-com',
          alumno_nombre: 'Comercial Nivel 2 S.L.',
          announcement_id: 'manual_chat_legacy_1',
          materia_tipo: 'producto_final',
          materia_titulo: 'Destornilladores punta plana (pendiente)',
          cantidad: 150,
          peso_unitario_kg: 0.1,
          peso_total_kg: 15,
          precio_base: 150,
          importe_iva: 31.5,
          coste_transporte: 0,
          importe_total: 181.5,
          necesita_transporte: false,
          estado: 'pendiente',
          inventory_credited: false,
          seller_id: 'stu-l1-fab',
        },
      },
      {
        code: 'A7',
        row: {
          id: 'ord_a7',
          alumno_id: 'stu-l2-com',
          alumno_nombre: 'Comercial Nivel 2 S.L.',
          announcement_id: 'manual_invoice',
          materia_tipo: 'producto_final',
          materia_titulo: 'Lote múltiple manual',
          cantidad: 1200,
          peso_unitario_kg: 0.1,
          peso_total_kg: 120,
          precio_base: 1200,
          importe_iva: 252,
          coste_transporte: 0,
          importe_total: 1452,
          necesita_transporte: false,
          estado: 'facturado',
          inventory_credited: false,
          seller_id: 'stu-l1-fab',
          items: [
            { announcementId: 'manual_item', materialType: 'producto_final', materialTitle: 'Destornilladores punta plana', quantity: 700 },
            { announcementId: 'manual_item', materialType: 'producto_final', materialTitle: 'Destornilladores punta estrella', quantity: 500 },
          ],
        },
      },
      {
        code: 'A8',
        row: {
          id: 'ord_a8',
          alumno_id: 'stu-l2-com',
          alumno_nombre: 'Comercial Nivel 2 S.L.',
          announcement_id: 'manual_invoice',
          materia_tipo: 'producto_final',
          materia_titulo: 'Destornilladores de punta plana',
          cantidad: 100,
          peso_unitario_kg: 0.1,
          peso_total_kg: 10,
          precio_base: 100,
          importe_iva: 21,
          coste_transporte: 0,
          importe_total: 121,
          necesita_transporte: false,
          estado: 'facturado',
          inventory_credited: false,
          seller_id: 'stu-l1-fab',
          items: [{ announcementId: 'manual_item', materialType: 'producto_final', materialTitle: 'Destornilladores de punta plana', quantity: 100 }],
        },
      },
      {
        code: 'A9',
        row: {
          id: 'ord_a9',
          alumno_id: 'stu-l2-com',
          alumno_nombre: 'Comercial Nivel 2 S.L.',
          announcement_id: 'manual_invoice',
          materia_tipo: 'producto_final',
          materia_titulo: 'Asesoría',
          cantidad: 500,
          peso_unitario_kg: 0,
          peso_total_kg: 0,
          precio_base: 500,
          importe_iva: 105,
          coste_transporte: 0,
          importe_total: 605,
          necesita_transporte: false,
          estado: 'facturado',
          inventory_credited: false,
          seller_id: 'stu-l1-fab',
          items: [{ announcementId: 'manual_item', materialType: 'servicio', materialTitle: 'Asesoría', quantity: 500 }],
        },
      },
      {
        code: 'A10',
        row: {
          id: 'ord_a10',
          alumno_id: 'stu-l2-com',
          alumno_nombre: 'Comercial Nivel 2 S.L.',
          announcement_id: 'manual_invoice',
          materia_tipo: 'producto_final',
          materia_titulo: 'destornillador',
          cantidad: 250,
          peso_unitario_kg: 0.1,
          peso_total_kg: 25,
          precio_base: 250,
          importe_iva: 52.5,
          coste_transporte: 0,
          importe_total: 302.5,
          necesita_transporte: false,
          estado: 'facturado',
          inventory_credited: false,
          seller_id: 'stu-l1-fab',
          items: [{ announcementId: 'manual_item', materialType: 'producto_final', materialTitle: 'destornillador', quantity: 250 }],
        },
      },
      {
        code: 'A11',
        row: {
          id: 'ord_a11',
          alumno_id: 'stu-l2-com',
          alumno_nombre: 'Comercial Nivel 2 S.L.',
          announcement_id: 'manual_invoice',
          materia_tipo: 'producto_final',
          materia_titulo: 'Servicios contables y auditoría externa',
          cantidad: 1,
          peso_unitario_kg: 0,
          peso_total_kg: 0,
          precio_base: 1500,
          importe_iva: 315,
          coste_transporte: 0,
          importe_total: 1815,
          necesita_transporte: false,
          estado: 'facturado',
          inventory_credited: false,
          seller_id: 'stu-l1-fab',
          items: [{ announcementId: 'manual_item', materialType: 'servicio', materialTitle: 'Servicios contables y auditoría externa', quantity: 1 }],
        },
      },
    ];

    for (const tc of manualCases) {
      await pg.query(
        `INSERT INTO materias_primas_pedidos (
          id, alumno_id, alumno_nombre, announcement_id, materia_tipo, materia_titulo,
          cantidad, peso_unitario_kg, peso_total_kg, precio_base, importe_iva,
          coste_transporte, importe_total, necesita_transporte, estado,
          inventory_credited, seller_id, seller_name, items, invoiced_at, invoice_number
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19::jsonb,$20,$21)`,
        [
          tc.row.id,
          tc.row.alumno_id,
          tc.row.alumno_nombre,
          tc.row.announcement_id,
          tc.row.materia_tipo,
          tc.row.materia_titulo,
          tc.row.cantidad,
          tc.row.peso_unitario_kg,
          tc.row.peso_total_kg,
          tc.row.precio_base,
          tc.row.importe_iva,
          tc.row.coste_transporte,
          tc.row.importe_total,
          tc.row.necesita_transporte,
          tc.row.estado,
          tc.row.inventory_credited,
          tc.row.seller_id || 'stu-l1-fab',
          tc.row.seller_name || 'Fábrica Nivel 1 S.L.',
          tc.row.items ? JSON.stringify(tc.row.items) : null,
          tc.row.invoiced_at || null,
          tc.row.invoice_number || null,
        ]
      );

      // Verify mappers & helper predicates
      assert.strictEqual(isManualChatInvoiceOrder(tc.row), true, `${tc.code}: isManualChatInvoiceOrder must be true`);
      assert.strictEqual(isManualOrNonPhysicalOrder(tc.row), true, `${tc.code}: isManualOrNonPhysicalOrder must be true`);
      assert.strictEqual(isOrderEligibleForInventoryCredit(tc.row), false, `${tc.code}: isOrderEligibleForInventoryCredit must be false`);
      assert.strictEqual(resolveMappedOrderInventoryCredited(tc.row), false, `${tc.code}: resolveMappedOrderInventoryCredited must be false`);

      const parsed = parseRawMaterialOrderRow(tc.row);
      assert.strictEqual(parsed.inventoryCredited, false, `${tc.code}: parseRawMaterialOrderRow.inventoryCredited must be false`);
      assert.strictEqual(parsed.isDirectMessageInvoice, true, `${tc.code}: parseRawMaterialOrderRow.isDirectMessageInvoice must be true`);

      const listMapped = mapRawMaterialOrderListRowFromPg(tc.row);
      assert.strictEqual(listMapped.inventoryCredited, false, `${tc.code}: mapRawMaterialOrderListRowFromPg.inventoryCredited must be false`);
      assert.strictEqual(listMapped.isDirectMessageInvoice, true, `${tc.code}: mapRawMaterialOrderListRowFromPg.isDirectMessageInvoice must be true`);

      // Direct creditOrderMaterialsToInventory guard test
      const dummyInv: any = {
        studentId: 'stu-l2-com',
        ironKg: 0,
        metalKg: 0,
        plasticKg: 0,
        epoxiKg: 0,
        producedRodsUnits: 0,
        producedScrewdriversUnits: 0,
        starScrewdriversUnits: 0,
        flatScrewdriversUnits: 0,
        naveInventories: {},
      };
      creditOrderMaterialsToInventory(dummyInv, parsed);
      assert.strictEqual(dummyInv.starScrewdriversUnits, 0, `${tc.code}: direct creditOrderMaterialsToInventory must not add star`);
      assert.strictEqual(dummyInv.flatScrewdriversUnits, 0, `${tc.code}: direct creditOrderMaterialsToInventory must not add flat`);
      assert.strictEqual(dummyInv.producedScrewdriversUnits, 0, `${tc.code}: direct creditOrderMaterialsToInventory must not add total`);
    }

    // Verify transport/fuel non-physical exclusion
    const transRow = {
      id: 'rmord_trans_001',
      announcement_id: 'trans-inv-123',
      seller_id: 'LOGISTICA_EXTERIOR',
      materia_tipo: 'destornilladores_hierro',
      estado: 'facturado',
      inventory_credited: true,
    };
    assert.strictEqual(isNonPhysicalServiceOrder(transRow), true);
    assert.strictEqual(resolveMappedOrderInventoryCredited(transRow), false);

    // Verify /approve, /ship, /deliver reject manual invoices with HTTP 400
    const tokenTeacher = tokenFor('profesor-1');
    const tokenL2 = tokenFor('stu-l2-com');
    const tokenL1 = tokenFor('stu-l1-fab');

    const approveManualRes = await apiCall('POST', '/api/raw-materials/orders/ord_a6/approve', tokenL1);
    assert.strictEqual(approveManualRes.status, 400, `Expected 400 on /approve manual invoice, got ${approveManualRes.status}: ${approveManualRes.text}`);

    const shipManualRes = await apiCall('POST', '/api/raw-materials/orders/ord_a6/ship', tokenL1);
    assert.strictEqual(shipManualRes.status, 400, `Expected 400 on /ship manual invoice, got ${shipManualRes.status}: ${shipManualRes.text}`);

    const deliverManualRes = await apiCall('POST', '/api/raw-materials/orders/ord_a1/deliver', tokenL2);
    assert.strictEqual(deliverManualRes.status, 400, `Expected 400 on /deliver manual invoice, got ${deliverManualRes.status}: ${deliverManualRes.text}`);

    // Verify HTTP POST /api/market/messages/send-manual-invoice works commercially and causes ZERO inventory change
    const sendChatInvRes = await apiCall(
      'POST',
      '/api/market/messages/send-manual-invoice',
      tokenL1,
      {
        senderId: 'stu-l1-fab',
        recipientId: 'stu-l2-com',
        concept: 'Destornilladores punta plana',
        items: [
          { title: 'Destornilladores punta plana', quantity: 500, unitPrice: 2.5 },
          { title: 'Asesoría logística', quantity: 100, unitPrice: 1 },
        ],
        paymentMethod: 'contado_transferencia',
        sellerIban: 'ES110000000000000001',
      },
      { 'x-idempotency-key': 'p1-chat-inv-1' }
    );
    assert.strictEqual(sendChatInvRes.status, 200, `Expected 200 for send-manual-invoice commercial flow, got ${sendChatInvRes.status}: ${sendChatInvRes.text}`);
    assert(sendChatInvRes.json?.invoiceNumber, 'Manual invoice commercial number must be issued');
    assert.strictEqual(sendChatInvRes.json?.order?.inventoryCredited, false, 'Newly issued chat manual invoice must have inventoryCredited=false');

    const l2InvCheck = await apiCall('GET', '/api/raw-materials/inventory?studentId=stu-l2-com', tokenL2);
    assert.strictEqual(l2InvCheck.status, 200);
    assert.strictEqual(l2InvCheck.json?.producedGoods?.destornilladores_punta_plana, 0, 'L2 flat screwdrivers must remain 0 after 11+1 manual invoices');
    assert.strictEqual(l2InvCheck.json?.producedGoods?.destornilladores_punta_estrella, 0, 'L2 star screwdrivers must remain 0');
    console.log('   PASS [Bloque A]');

    // =========================================================================
    // BLOQUE B: Eliminación de la autocorrección silenciosa >= 1.8x
    // =========================================================================
    console.log('2. [Bloque B] Eliminación de autocorrección silenciosa >= 1.8x...');
    await pg.query(
      `INSERT INTO adquisiciones (id, inmueble_id, inmueble_titulo, inmueble_tipo, operacion, alumno_id, alumno_nombre, superficie_m2, porcentaje_suelo, precio_base, importe_iva, precio_total, metodo_pago)
       VALUES ('acq_l1_nave', 'prop_l1_1', 'Nave Industrial L1', 'nave_industrial', 'compra', 'stu-l1-fab', 'Fábrica Nivel 1 S.L.', 500, 20, 120000, 25200, 145200, 'contado')`
    );
    // Give L1 200 star screwdrivers while having a single delivered 100u order (ratio 2.0x >= 1.8x)
    await pg.query(
      `INSERT INTO materias_primas_inventario (
        alumno_id, alumno_nombre, destornilladores_hierro, destornilladores_punta_estrella,
        productos_ensamblados, desglose_almacenes, ultima_calculada
       ) VALUES ($1,$2,200,200,200,$3::jsonb,NOW())`,
      [
        'stu-l1-fab',
        'Fábrica Nivel 1 S.L.',
        JSON.stringify({
          acq_l1_nave: {
            ironKg: 0,
            metalKg: 0,
            plasticKg: 0,
            epoxiKg: 0,
            producedRodsUnits: 0,
            producedStarRodsUnits: 0,
            producedFlatRodsUnits: 0,
            producedScrewdriversUnits: 200,
            starScrewdriversUnits: 200,
            flatScrewdriversUnits: 0,
            ironScrewdriversUnits: 200,
            metalScrewdriversUnits: 0,
          },
        }),
      ]
    );
    await pg.query(
      `INSERT INTO materias_primas_pedidos (
        id, alumno_id, alumno_nombre, announcement_id, materia_tipo, materia_titulo,
        cantidad, peso_unitario_kg, peso_total_kg, precio_base, importe_iva,
        coste_transporte, importe_total, necesita_transporte, estado, inventory_credited, seller_id
       ) VALUES ('ord_l1_legit_100', 'stu-l1-fab', 'Fábrica Nivel 1 S.L.', 'ann_legit_1', 'producto_final', 'Destornilladores punta estrella', 100, 10, 10, 100, 21, 0, 121, false, 'entregado', true, 'profesor-1')`
    );

    const bPgRes = await calculateAndPersistStudentProductionPg('stu-l1-fab');
    assert.strictEqual((bPgRes.inventory as any).starScrewdriversUnits, 200, 'PG calculateAndPersistStudentProductionPg must NOT auto-correct 200 -> 100');

    // Memory checkAndCalculateProduction must also preserve 200 without auto-correction
    const memDbForB: any = {
      users: [{ id: 'stu-l1-fab', username: 'fabl1', name: 'Fábrica Nivel 1 S.L.', level: 1, role: 'student' }],
      acquisitions: [{ id: 'acq_l1_nave', studentId: 'stu-l1-fab', propertyType: 'nave_industrial', propertyTitle: 'Nave Industrial L1' }],
      rawMaterialOrders: [{
        id: 'ord_l1_legit_100',
        studentId: 'stu-l1-fab',
        announcementId: 'ann_legit_1',
        materialType: 'producto_final',
        materialTitle: 'Destornilladores punta estrella',
        quantity: 100,
        status: 'entregado',
        inventoryCredited: true,
      }],
      rawMaterialInventories: [{
        studentId: 'stu-l1-fab',
        ironKg: 0,
        metalKg: 0,
        plasticKg: 0,
        epoxiKg: 0,
        producedRodsUnits: 0,
        producedScrewdriversUnits: 200,
        starScrewdriversUnits: 200,
        flatScrewdriversUnits: 0,
        ironScrewdriversUnits: 200,
        lastCalculatedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        naveInventories: { acq_l1_nave: { starScrewdriversUnits: 200, producedScrewdriversUnits: 200 } },
      }],
    };
    const bMemRes: any = checkAndCalculateProduction(memDbForB, 'stu-l1-fab', { skipBackgroundSync: true });
    assert.strictEqual(bMemRes.starScrewdriversUnits, 200, 'Memory checkAndCalculateProduction must NOT overwrite 200 -> 100');
    console.log('   PASS [Bloque B]');

    // =========================================================================
    // BLOQUE C: Lecturas puras (GET /api/raw-materials/inventory sin escrituras)
    // =========================================================================
    console.log('3. [Bloque C] Lecturas puras de inventario (3 llamadas seguidas, cero mutaciones)...');
    // Reset L1 ultima_calculada to a fixed past timestamp and add machinery/raw materials so if GET were mutative, DB would change
    const fixedCalcTs = '2026-12-01T08:00:00.000Z';
    await pg.query(
      `UPDATE materias_primas_inventario
       SET fragmentos_hierro_kg = 50,
           pellets_plastico_kg = 50,
           pegamento_epoxi_kg = 5,
           ultima_calculada = $1,
           fecha_actualizacion = $1
       WHERE alumno_id = 'stu-l1-fab'`,
      [fixedCalcTs]
    );

    const beforeRowC = (await pg.query(`SELECT * FROM materias_primas_inventario WHERE alumno_id = 'stu-l1-fab'`)).rows[0] as any;
    const payloadsC: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await apiCall('GET', '/api/raw-materials/inventory?studentId=stu-l1-fab', tokenL1);
      assert.strictEqual(r.status, 200);
      payloadsC.push(JSON.stringify(r.json));
    }
    assert.strictEqual(payloadsC[0], payloadsC[1], 'Call 1 and Call 2 of GET inventory must be identical');
    assert.strictEqual(payloadsC[1], payloadsC[2], 'Call 2 and Call 3 of GET inventory must be identical');
    const afterRowC = (await pg.query(`SELECT * FROM materias_primas_inventario WHERE alumno_id = 'stu-l1-fab'`)).rows[0] as any;
    assert.strictEqual(
      new Date(afterRowC.ultima_calculada).toISOString(),
      new Date(beforeRowC.ultima_calculada).toISOString(),
      'GET /inventory must not mutate ultima_calculada'
    );
    assert.strictEqual(
      new Date(afterRowC.fecha_actualizacion).toISOString(),
      new Date(beforeRowC.fecha_actualizacion).toISOString(),
      'GET /inventory must not mutate fecha_actualizacion'
    );
    assert.strictEqual(Number(afterRowC.fragmentos_hierro_kg), 50, 'GET /inventory must not consume ironKg');

    // Also verify student without inventory row gets 0 and does NOT trigger INSERT
    const tokenNoInv = tokenFor('stu-no-inv-row');
    const noInvRes = await apiCall('GET', '/api/raw-materials/inventory/stu-no-inv-row', tokenNoInv);
    assert.strictEqual(noInvRes.status, 200);
    assert.strictEqual(noInvRes.json?.producedGoods?.destornilladores_punta_estrella, 0);
    const countNoInv = await pg.query(`SELECT COUNT(*)::int AS cnt FROM materias_primas_inventario WHERE alumno_id = 'stu-no-inv-row'`);
    assert.strictEqual((countNoInv.rows[0] as any).cnt, 0, 'GET /inventory must NOT insert missing inventory rows');
    console.log('   PASS [Bloque C]');

    // =========================================================================
    // BLOQUE D: Verificación de CompanyDashboard.tsx sin botón ni reconstrucción
    // =========================================================================
    console.log('4. [Bloque D] Verificación estática de CompanyDashboard.tsx...');
    const dashboardSource = fs.readFileSync(path.resolve(process.cwd(), 'src/components/CompanyDashboard.tsx'), 'utf-8');
    assert(!dashboardSource.includes('Actualizar stock'), 'CompanyDashboard.tsx must not contain "Actualizar stock" button');
    assert(!dashboardSource.includes('Actualizando stock...'), 'CompanyDashboard.tsx must not contain "Actualizando stock..." text');
    assert(!dashboardSource.includes('deliveredBoughtOrders'), 'CompanyDashboard.tsx must not contain deliveredBoughtOrders fallback');
    assert(!dashboardSource.includes('userOrders'), 'CompanyDashboard.tsx must not maintain userOrders state for stock fallback');
    assert(!dashboardSource.includes('setUserOrders'), 'CompanyDashboard.tsx must not call setUserOrders');
    assert(dashboardSource.includes('inventoryData?.producedGoods'), 'CompanyDashboard.tsx must read finished goods from official inventoryData?.producedGoods');
    console.log('   PASS [Bloque D]');

    // =========================================================================
    // BLOQUE E & F: Fabricación legítima L1 desacoplada, L2/L3 bloqueados, concurrencia y flujo legítimo
    // =========================================================================
    console.log('5. [Bloques E & F] Producción L1 desacoplada, bloqueo L2/L3, concurrencia y flujo legítimo...');

    // E1: Setup full L1 manufacturing prerequisites (electricity, forklift, L1 & L2 machines, operators on shifts 1, 2, 3)
    await pg.query(
      `INSERT INTO contratos_electricos (id, alumno_id, alumno_nombre, inmueble_id, titulo_inmueble, potencia_contratada_kw, nombre_tarifa, precio_kw_dia, precio_kwh, estado)
       VALUES ('elec_l1', 'stu-l1-fab', 'Fábrica Nivel 1 S.L.', 'acq_l1_nave', 'Nave Industrial L1', 100, 'Industrial 3.0', 0.12, 0.15, 'active')`
    );
    await pg.query(
      `INSERT INTO vehiculos_comprados (id, alumno_id, alumno_nombre, vehiculo_tipo, titulo, precio_base, importe_iva, precio_total, metodo_pago, propiedad_asignada_id, estado)
       VALUES ('veh_l1_fork', 'stu-l1-fab', 'Fábrica Nivel 1 S.L.', 'carretilla_elevadora', 'Carretilla L1', 12000, 2520, 14520, 'contado', 'acq_l1_nave', 'activo')`
    );
    await pg.query(
      `INSERT INTO maquinaria_adquisiciones (id, maquinaria_id, linea_titulo, categoria, alumno_id, alumno_nombre, precio_base, precio_financiado, importe_iva, precio_total, entrada_pagada, saldo_pendiente, metodo_pago, dias_montaje, fecha_fin_montaje, estado, nave_instalada_id, nave_instalada_titulo, personal_requerido, potencia_kw, capacidad_produccion_unidades_hora, relocation_status)
       VALUES
       ('mac_l1_1', 'line1_std', 'Línea 1 Varillas', 'metal_hierro', 'stu-l1-fab', 'Fábrica Nivel 1 S.L.', 20000, 20000, 4200, 24200, 24200, 0, 'contado', 0, NOW() - INTERVAL '10 days', 'operativa', 'acq_l1_nave', 'Nave Industrial L1', 1, 20, 100, 'completed'),
       ('mac_l1_2', 'line2_std', 'Línea 2 Montaje', 'plastico_montaje', 'stu-l1-fab', 'Fábrica Nivel 1 S.L.', 25000, 25000, 5250, 30250, 30250, 0, 'contado', 0, NOW() - INTERVAL '10 days', 'operativa', 'acq_l1_nave', 'Nave Industrial L1', 1, 25, 120, 'completed')`
    );
    for (const shift of [1, 2, 3]) {
      await pg.query(
        `INSERT INTO empleados_contratados (id, oferta_id, alumno_id, alumno_nombre, nombre_empleado, puesto, genero, sueldo_bruto_mensual, edad, maquinaria_asignada_id, turno, estado)
         VALUES
         ($1, $2, 'stu-l1-fab', 'Fábrica Nivel 1 S.L.', 'Operario L1', 'Operario', 'M', 1500, 30, 'mac_l1_1', $3, 'activo'),
         ($4, $5, 'stu-l1-fab', 'Fábrica Nivel 1 S.L.', 'Operario L2', 'Operario', 'F', 1500, 29, 'mac_l1_2', $3, 'activo')`,
        [`emp_1_${shift}`, `of_1_${shift}`, shift, `emp_2_${shift}`, `of_2_${shift}`]
      );
    }
    // Set L1 ultima_calculada to 4 days ago (guaranteed weekday hours across 24h cap) + add manual & pending orders for L1
    const fourDaysAgoIso = new Date(Date.now() - 4 * 24 * 3600 * 1000).toISOString();
    await pg.query(
      `UPDATE materias_primas_inventario
       SET fragmentos_hierro_kg = 50,
           pellets_plastico_kg = 50,
           pegamento_epoxi_kg = 5,
           varillas_punta_estrella = 100,
           varillas_hierro_punta = 100,
           varillas_punta = 100,
           destornilladores_punta_estrella = 200,
           destornilladores_hierro = 200,
           destornilladores_punta_plana = 0,
           destornilladores_metal = 0,
           productos_ensamblados = 200,
           desglose_almacenes = $1::jsonb,
           ultima_calculada = $2
       WHERE alumno_id = 'stu-l1-fab'`,
      [
        JSON.stringify({
          acq_l1_nave: {
            ironKg: 50,
            metalKg: 0,
            plasticKg: 50,
            epoxiKg: 5,
            producedRodsUnits: 100,
            producedStarRodsUnits: 100,
            producedFlatRodsUnits: 0,
            producedIronRodsUnits: 100,
            producedMetalRodsUnits: 0,
            producedScrewdriversUnits: 200,
            starScrewdriversUnits: 200,
            flatScrewdriversUnits: 0,
            ironScrewdriversUnits: 200,
            metalScrewdriversUnits: 0,
          },
        }),
        fourDaysAgoIso,
      ]
    );
    // Insert a manual chat invoice and a pending order for L1
    await pg.query(
      `INSERT INTO materias_primas_pedidos (
        id, alumno_id, alumno_nombre, announcement_id, materia_tipo, materia_titulo,
        cantidad, peso_unitario_kg, peso_total_kg, precio_base, importe_iva,
        coste_transporte, importe_total, necesita_transporte, estado, inventory_credited, seller_id
       ) VALUES
       ('ord_l1_manual', 'stu-l1-fab', 'Fábrica Nivel 1 S.L.', 'manual_invoice', 'producto_final', 'Destornilladores punta plana', 9999, 999.9, 999.9, 9999, 2099.79, 0, 12098.79, false, 'facturado', false, 'stu-l2-com'),
       ('ord_l1_pending', 'stu-l1-fab', 'Fábrica Nivel 1 S.L.', 'ann_legit_2', 'producto_final', 'Destornilladores punta plana', 500, 50, 50, 500, 105, 0, 605, false, 'aprobado', false, 'profesor-1')`
    );

    const l1ProdResult = await calculateAndPersistStudentProductionPg('stu-l1-fab');
    assert(Number(l1ProdResult.inventory.ironKg) < 50, 'L1 Line 1 must consume ironKg legitimately');
    assert(Number(l1ProdResult.inventory.plasticKg) < 50, 'L1 Line 2 must consume plasticKg legitimately');
    assert(Number(l1ProdResult.inventory.epoxiKg) < 5, 'L1 Line 2 must consume epoxiKg legitimately');
    assert((l1ProdResult.inventory as any).starScrewdriversUnits > 200, 'L1 Line 2 must manufacture new star screwdrivers');
    assert.strictEqual((l1ProdResult.inventory as any).flatScrewdriversUnits, 0, 'L1 manufacturing must NOT credit manual or aprobado orders into flat screwdrivers');

    // E2: Concurrent session-init + GET inventory calls do not duplicate stock
    clearAllSessionCaches();
    const [concSess1, concSess2, concInv1, concInv2] = await Promise.all([
      apiCall('GET', '/api/student/session-init?studentId=stu-l1-fab', tokenL1),
      apiCall('GET', '/api/student/session-init?studentId=stu-l1-fab', tokenL1),
      apiCall('GET', '/api/raw-materials/inventory?studentId=stu-l1-fab', tokenL1),
      apiCall('GET', '/api/raw-materials/inventory?studentId=stu-l1-fab', tokenL1),
    ]);
    assert.strictEqual(concSess1.status, 200);
    assert.strictEqual(concSess2.status, 200);
    assert.strictEqual(concInv1.status, 200);
    assert.strictEqual(concInv2.status, 200);
    assert.strictEqual(
      concInv1.json?.producedGoods?.destornilladores_punta_estrella,
      concInv2.json?.producedGoods?.destornilladores_punta_estrella,
      'Concurrent GET /inventory must return identical deterministic balance'
    );
    assert.strictEqual(concInv1.json?.producedGoods?.destornilladores_punta_plana, 0, 'Concurrent reads must never credit manual/aprobado orders');

    // F1: Level 2 & Level 3 NEVER execute production manufacturing and get 403 on rod-production-mode
    await pg.query(
      `INSERT INTO materias_primas_inventario (
        alumno_id, alumno_nombre, fragmentos_hierro_kg, pellets_plastico_kg, pegamento_epoxi_kg,
        varillas_punta_estrella, destornilladores_punta_estrella, destornilladores_hierro,
        productos_ensamblados, ultima_calculada, fecha_actualizacion
       ) VALUES ('stu-l3-com', 'Distribuidora Nivel 3 S.A.', 100, 100, 10, 500, 50, 50, 50, $1, $1)`,
      [fourDaysAgoIso]
    );
    const l3Before = (await pg.query(`SELECT * FROM materias_primas_inventario WHERE alumno_id = 'stu-l3-com'`)).rows[0] as any;
    const l3ProdRes = await calculateAndPersistStudentProductionPg('stu-l3-com');
    assert.strictEqual((l3ProdRes.inventory as any).starScrewdriversUnits, 50, 'L3 production must NOT run');
    const l3After = (await pg.query(`SELECT * FROM materias_primas_inventario WHERE alumno_id = 'stu-l3-com'`)).rows[0] as any;
    assert.strictEqual(Number(l3After.fragmentos_hierro_kg), 100, 'L3 ironKg must remain untouched');
    assert.strictEqual(
      new Date(l3After.ultima_calculada).toISOString(),
      new Date(l3Before.ultima_calculada).toISOString(),
      'L3 ultima_calculada must remain untouched'
    );

    const tokenL3 = tokenFor('stu-l3-com');
    const l2ModeRes = await apiCall('POST', '/api/raw-materials/rod-production-mode', tokenL2, { studentId: 'stu-l2-com', mode: 'plana' });
    assert.strictEqual(l2ModeRes.status, 403, `Expected 403 on rod-production-mode for L2, got ${l2ModeRes.status}`);
    const l3ModeRes = await apiCall('POST', '/api/raw-materials/rod-production-mode', tokenL3, { studentId: 'stu-l3-com', mode: 'plana' });
    assert.strictEqual(l3ModeRes.status, 403, `Expected 403 on rod-production-mode for L3, got ${l3ModeRes.status}`);

    // F2: Legitimate market order flow (/orders -> /approve -> /deliver) credits ONCE and is idempotent (L3 buying from L2)
    await pg.query(
      `UPDATE materias_primas_inventario
       SET destornilladores_punta_plana = 500,
           destornilladores_metal = 500,
           productos_ensamblados = 500,
           desglose_almacenes = $1::jsonb
       WHERE alumno_id = 'stu-l2-com'`,
      [
        JSON.stringify({
          'acq_stu-l2-com_nave': {
            ironKg: 0,
            metalKg: 0,
            plasticKg: 0,
            epoxiKg: 0,
            producedRodsUnits: 0,
            producedStarRodsUnits: 0,
            producedFlatRodsUnits: 0,
            producedScrewdriversUnits: 500,
            starScrewdriversUnits: 0,
            flatScrewdriversUnits: 500,
            ironScrewdriversUnits: 0,
            metalScrewdriversUnits: 500,
          },
        }),
      ]
    );
    await pg.query(
      `INSERT INTO anuncios_materia_prima (id, material_type, title, unit_weight_kg, is_pallet, price_per_unit, stock, active, seller_id, seller_name, seller_level)
       VALUES ('ann_legit_l3', 'producto_final', 'Destornilladores con punta plana', 0.1, false, 3.00, '500', true, 'stu-l2-com', 'Comercial Nivel 2 S.L.', '2')`
    );
    const createLegitOrder = await apiCall(
      'POST',
      '/api/raw-materials/orders',
      tokenL3,
      {
        studentId: 'stu-l3-com',
        announcementId: 'ann_legit_l3',
        quantity: 250,
        needsTransport: true,
        transportMethod: 'transporte_externo',
        destinationNaveId: 'acq_stu-l3-com_nave',
      },
      { 'x-idempotency-key': 'legit-order-create-1' }
    );
    assert(createLegitOrder.status === 200 || createLegitOrder.status === 201, `Expected 200/201 creating legit order, got ${createLegitOrder.status}: ${createLegitOrder.text}`);
    const legitOrderId = createLegitOrder.json?.order?.id;
    assert(legitOrderId, 'Created order must have id');

    const approveLegit = await apiCall('POST', `/api/raw-materials/orders/${legitOrderId}/approve`, tokenL2, {});
    assert.strictEqual(approveLegit.status, 200, `Approve legit failed: ${approveLegit.text}`);

    const deliverLegit = await apiCall('POST', `/api/raw-materials/orders/${legitOrderId}/deliver`, tokenL3, {}, { 'x-idempotency-key': 'legit-deliver-1' });
    assert.strictEqual(deliverLegit.status, 200, `Deliver legit failed: ${deliverLegit.text}`);
    assert.strictEqual(deliverLegit.json?.order?.inventoryCredited, true, 'Legit delivered order must set inventoryCredited=true');

    // Second deliver attempt with NEW idempotency key must reject (already delivered) and NEVER duplicate
    const deliverLegitRetry = await apiCall('POST', `/api/raw-materials/orders/${legitOrderId}/deliver`, tokenL3, {}, { 'x-idempotency-key': 'legit-deliver-2' });
    assert.strictEqual(deliverLegitRetry.status, 400, 'Duplicate delivery attempt must be rejected with 400');

    const l3InvAfterLegit = await apiCall('GET', '/api/raw-materials/inventory?studentId=stu-l3-com', tokenL3);
    assert.strictEqual(l3InvAfterLegit.status, 200);
    assert.strictEqual(l3InvAfterLegit.json?.producedGoods?.destornilladores_punta_plana, 250, 'Legit delivered order must credit exactly +250');
    assert.strictEqual(l3InvAfterLegit.json?.producedGoods?.destornilladores_punta_estrella, 50, 'Existing L3 star stock must stay 50');

    const l2InvAfterSale = await apiCall('GET', '/api/raw-materials/inventory?studentId=stu-l2-com', tokenL2);
    assert.strictEqual(l2InvAfterSale.status, 200);
    assert.strictEqual(l2InvAfterSale.json?.producedGoods?.destornilladores_punta_plana, 250, 'L2 seller stock must deduct 500 -> 250');
    console.log('   PASS [Bloques E & F]');

    // =========================================================================
    // BLOQUE G: Preservación de saldos históricos simulados (4 empresas + 6 facturas)
    // =========================================================================
    console.log('6. [Bloque G] Preservación de saldos históricos de las 4 empresas y 6 facturas manuales...');
    const histCompanies = [
      { id: 'user-1cjfkekns', name: 'Roscafina, S.L.', star: 0, flat: 10000 },
      { id: 'stu-ci-asesores', name: 'C&I Asesores, S.L.', star: 0, flat: 10000 },
      { id: 'stu-tornova', name: 'Tornova, S.L.', star: 0, flat: 10000 },
      { id: 'stu-atornillados', name: 'Atornillados, S.L.', star: 10000, flat: 5000 },
    ];
    for (const h of histCompanies) {
      await pg.query(
        `INSERT INTO materias_primas_inventario (
          alumno_id, alumno_nombre, destornilladores_hierro, destornilladores_metal,
          destornilladores_punta_estrella, destornilladores_punta_plana, productos_ensamblados, ultima_calculada
         ) VALUES ($1,$2,$3,$4,$3,$4,$5,NOW())`,
        [h.id, h.name, h.star, h.flat, h.star + h.flat]
      );
    }
    for (let i = 1; i <= 6; i++) {
      const target = histCompanies[i % histCompanies.length];
      await pg.query(
        `INSERT INTO materias_primas_pedidos (
          id, alumno_id, alumno_nombre, announcement_id, materia_tipo, materia_titulo,
          cantidad, peso_unitario_kg, peso_total_kg, precio_base, importe_iva,
          coste_transporte, importe_total, necesita_transporte, estado, inventory_credited, seller_id
         ) VALUES ($1,$2,$3,'manual_invoice','producto_final','Destornilladores punta plana',10000,1000,1000,10000,2100,0,12100,false,'facturado',false,'profesor-1')`,
        [`ord_hist_manual_${i}`, target.id, target.name]
      );
    }

    for (const h of histCompanies) {
      const t = tokenFor(h.id);
      const sess = await apiCall('GET', `/api/student/session-init?studentId=${encodeURIComponent(h.id)}`, t);
      assert.strictEqual(sess.status, 200);
      const inv = await apiCall('GET', `/api/raw-materials/inventory?studentId=${encodeURIComponent(h.id)}`, t);
      assert.strictEqual(inv.status, 200);
      assert.strictEqual(inv.json?.producedGoods?.destornilladores_punta_estrella, h.star, `${h.name} star balance must remain untouched`);
      assert.strictEqual(inv.json?.producedGoods?.destornilladores_punta_plana, h.flat, `${h.name} flat balance must remain untouched`);
    }
    console.log('   PASS [Bloque G]');

    console.log('\nALL FASE P1 CONTAINMENT TESTS PASSED SUCCESSFULLY!');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pg.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('FASE P1 TEST FAILED:', err);
  process.exit(1);
});
