/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'crypto';
import fs from 'fs';

export interface PgQueryResultLike {
  rows: any[];
  rowCount?: number | null;
}

export interface PgClientLike {
  query: (text: string, params?: any[]) => Promise<PgQueryResultLike>;
  release?: () => void;
}

export interface PgPoolLike {
  connect: () => Promise<PgClientLike & { release: () => void }>;
}

export interface BackupColumnMetadata {
  name: string;
  dataType: string;
  udtName: string;
  nullable: boolean;
}

export interface BackupTableInventoryEntry {
  tableName: string;
  classification: 'business';
  exported: true;
  rowCount: number;
  empty: boolean;
  columns: BackupColumnMetadata[];
  sha256: string;
}

export interface ExcludedInternalTableEntry {
  tableName: string;
  classification: 'internal_system';
  reason: string;
  presentInDatabase: boolean;
  rowCount: number | null;
}

export interface AuxiliaryAppState {
  defaultInitialBalance?: number;
  systemLogs?: any[];
  relocationInvoices?: any[];
}

export interface ContaLabFullBackupV2 {
  formatVersion: '2.0';
  backupFormat: 'contalab-supabase-full-backup';
  exportedAt: string;
  filename: string;
  application: {
    name: 'ContaLab';
    component: string;
    source: 'postgresql-supabase';
    schema: 'public';
    databaseHost: string;
    serverVersion: string;
  };
  inventory: {
    totalTables: number;
    totalRows: number;
    expectedBusinessTables: string[];
    excludedInternalTables: ExcludedInternalTableEntry[];
    additionalPublicTables: Array<{ tableName: string; rowCount: number }>;
    tables: Record<string, BackupTableInventoryEntry>;
  };
  tables: Record<string, Record<string, any>[]>;
  auxiliaryAppState: AuxiliaryAppState | null;
  integrity: {
    algorithm: 'sha256';
    tableCount: number;
    totalRows: number;
    tablesSha256: string;
    manifestSha256: string;
  };
}

export interface BackupInspectionTableSummary {
  tableName: string;
  rowCount: number;
  empty: boolean;
  classification: 'business' | 'legacy_collection';
}

export interface BackupInspectionResult {
  valid: boolean;
  format: 'v2_supabase_full' | 'legacy_v1_partial' | 'invalid';
  formatLabel: string;
  exportedAt: string | null;
  applicationName: string | null;
  totalTables: number;
  totalRows: number;
  tableSummaries: BackupInspectionTableSummary[];
  excludedInternalTables: ExcludedInternalTableEntry[];
  errors: string[];
  warnings: string[];
  integrityVerified: boolean;
}

export interface RestoreBackupResult {
  success: true;
  format: 'v2_supabase_full' | 'legacy_v1_partial';
  formatLabel: string;
  restoredTables: number;
  totalRestoredRows: number;
  tableCounts: Record<string, number>;
  warnings: string[];
  auxiliaryAppState: AuxiliaryAppState | null;
}

/**
 * Original 28 pre-Fase E1 ContaLab business tables in PostgreSQL/Supabase,
 * ordered parent-first so inserts respect logical and foreign-key dependencies.
 */
export const ORIGINAL_CONTALAB_BUSINESS_TABLES_ORDERED: readonly string[] = [
  'cuentas',
  'inmuebles',
  'adquisiciones',
  'obligaciones_pago',
  'movimientos',
  'facturas_alquiler',
  'prestamos',
  'ofertas_empleo',
  'vehiculos_comprados',
  'maquinaria_adquisiciones',
  'empleados_contratados',
  'anuncios_materia_prima',
  'materias_primas_inventario',
  'materias_primas_pedidos',
  'profesor_anuncios_destornilladores',
  'perfiles_empresa',
  'contactos_mercado',
  'market_messages',
  'notificaciones',
  'registros_nomina',
  'obligaciones_fiscales',
  'contratos_electricos',
  'facturas_electricidad',
  'planos_distribucion_naves',
  'contratos_telecom',
  'facturas_telecom',
  'pedidos_oficina',
  'demandas_judiciales',
] as const;

export const EMAIL_PREFERENCES_BUSINESS_TABLE = 'preferencias_notificacion_email' as const;

/**
 * Canonical list of all 29 ContaLab business tables in PostgreSQL/Supabase,
 * ordered parent-first so inserts respect logical and foreign-key dependencies.
 */
export const CONTALAB_BUSINESS_TABLES_ORDERED: readonly string[] = [
  ...ORIGINAL_CONTALAB_BUSINESS_TABLES_ORDERED,
  EMAIL_PREFERENCES_BUSINESS_TABLE,
] as const;

export const INTERNAL_SYSTEM_TABLES: readonly string[] = [
  'operaciones_idempotencia',
  'notificaciones_email_cuota_usuario',
  'notificaciones_email_cuota_global',
  'notificaciones_email_log',
] as const;

const INTERNAL_SYSTEM_TABLE_REASONS: Record<string, string> = {
  operaciones_idempotencia:
    'Tabla interna de infraestructura para idempotencia transaccional de peticiones HTTP. No contiene datos de negocio y se excluye de la restauración para evitar colisiones de claves antiguas.',
  notificaciones_email_cuota_usuario:
    'Tabla operativa interna de control de cooldown (5 h) y límite diario por usuario para notificaciones por email. No forma parte de las copias ordinarias de datos de negocio.',
  notificaciones_email_cuota_global:
    'Tabla operativa interna de control de límite diario global para envíos de email. No forma parte de las copias ordinarias de datos de negocio.',
  notificaciones_email_log:
    'Registro técnico interno de auditoría e idempotencia por mensaje para envíos de email. No forma parte de las copias ordinarias de datos de negocio.',
};

const INTERNAL_SYSTEM_TABLES_CLEARED_ON_RESTORE = new Set<string>([
  'operaciones_idempotencia',
]);

const KNOWN_BUSINESS_TABLE_SET = new Set<string>(CONTALAB_BUSINESS_TABLES_ORDERED);
const INTERNAL_SYSTEM_TABLE_SET = new Set<string>(INTERNAL_SYSTEM_TABLES);

const IDENTIFIER_REGEX = /^[a-z_][a-z0-9_]*$/i;

export function quoteIdent(ident: string): string {
  if (!IDENTIFIER_REGEX.test(ident)) {
    throw new Error(`Identificador SQL inválido o inseguro: "${ident}"`);
  }
  return `"${ident}"`;
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

function normalizeJsonValue(value: any): any {
  return JSON.parse(JSON.stringify(value));
}

export function formatBackupFilename(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const mi = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `contalab_backup_${yyyy}-${mm}-${dd}_${hh}${mi}${ss}.json`;
}

export function extractMaskedDatabaseHost(dbUrl?: string): string {
  if (!dbUrl) return 'configured-pool';
  try {
    const parsed = new URL(dbUrl);
    return parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname || 'configured-pool';
  } catch {
    return 'configured-pool';
  }
}

function readAuxiliaryAppStateReadOnly(dbFilePath?: string): AuxiliaryAppState | null {
  if (!dbFilePath) return null;
  try {
    if (!fs.existsSync(dbFilePath)) return null;
    const raw = fs.readFileSync(dbFilePath, 'utf-8');
    if (!raw || !raw.trim()) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;

    const aux: AuxiliaryAppState = {};
    if (typeof parsed.defaultInitialBalance === 'number' && Number.isFinite(parsed.defaultInitialBalance)) {
      aux.defaultInitialBalance = parsed.defaultInitialBalance;
    }
    if (Array.isArray(parsed.systemLogs)) {
      aux.systemLogs = parsed.systemLogs;
    }
    if (Array.isArray(parsed.relocationInvoices)) {
      aux.relocationInvoices = parsed.relocationInvoices;
    }
    return Object.keys(aux).length > 0 ? aux : null;
  } catch {
    return null;
  }
}

function buildManifestPayloadForHash(params: {
  formatVersion: string;
  backupFormat: string;
  exportedAt: string;
  applicationName: string;
  totalTables: number;
  totalRows: number;
  tablesSha256: string;
  tableCounts: Record<string, number>;
  expectedTableOrder?: readonly string[];
}): string {
  const orderedTableNames = params.expectedTableOrder || CONTALAB_BUSINESS_TABLES_ORDERED;
  const orderedCounts = orderedTableNames.map((t) => [t, params.tableCounts[t] ?? 0]);
  return JSON.stringify({
    formatVersion: params.formatVersion,
    backupFormat: params.backupFormat,
    exportedAt: params.exportedAt,
    applicationName: params.applicationName,
    totalTables: params.totalTables,
    totalRows: params.totalRows,
    tablesSha256: params.tablesSha256,
    tableCounts: orderedCounts,
  });
}

function topologicalSortTables(
  baseOrder: readonly string[],
  fkEdges: Array<{ child: string; parent: string }>
): string[] {
  const orderIndex = new Map<string, number>();
  baseOrder.forEach((t, idx) => orderIndex.set(t, idx));

  const childrenByParent = new Map<string, Set<string>>();
  const inDegree = new Map<string, number>();

  for (const t of baseOrder) {
    childrenByParent.set(t, new Set());
    inDegree.set(t, 0);
  }

  for (const edge of fkEdges) {
    if (
      edge.child !== edge.parent &&
      orderIndex.has(edge.child) &&
      orderIndex.has(edge.parent)
    ) {
      const children = childrenByParent.get(edge.parent)!;
      if (!children.has(edge.child)) {
        children.add(edge.child);
        inDegree.set(edge.child, (inDegree.get(edge.child) || 0) + 1);
      }
    }
  }

  const available = Array.from(baseOrder).filter((t) => (inDegree.get(t) || 0) === 0);
  available.sort((a, b) => (orderIndex.get(a) || 0) - (orderIndex.get(b) || 0));

  const result: string[] = [];
  while (available.length > 0) {
    const current = available.shift()!;
    result.push(current);
    for (const child of childrenByParent.get(current) || []) {
      const nextDeg = (inDegree.get(child) || 0) - 1;
      inDegree.set(child, nextDeg);
      if (nextDeg === 0) {
        available.push(child);
        available.sort((a, b) => (orderIndex.get(a) || 0) - (orderIndex.get(b) || 0));
      }
    }
  }

  // If a cycle existed, append any remaining tables in baseOrder
  if (result.length < baseOrder.length) {
    const seen = new Set(result);
    for (const t of baseOrder) {
      if (!seen.has(t)) result.push(t);
    }
  }

  return result;
}

export async function exportFullSupabaseBackup(
  pool: PgPoolLike | null | undefined,
  options?: {
    dbFilePath?: string;
    databaseUrl?: string;
    serverVersion?: string;
    now?: Date;
  }
): Promise<ContaLabFullBackupV2> {
  if (!pool) {
    throw new Error('No hay conexión activa con PostgreSQL/Supabase. No se puede generar una copia de seguridad completa.');
  }

  const exportDate = options?.now || new Date();
  const exportedAt = exportDate.toISOString();
  const filename = formatBackupFilename(exportDate);

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    transactionStarted = true;

    const tablesRes = await client.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name ASC
    `);
    const existingPublicTables = new Set<string>(
      (tablesRes.rows || []).map((r: any) => String(r.table_name))
    );

    const missingTables = CONTALAB_BUSINESS_TABLES_ORDERED.filter(
      (tableName) => !existingPublicTables.has(tableName)
    );
    if (missingTables.length > 0) {
      throw new Error(
        `Faltan tablas obligatorias de ContaLab en Supabase/PostgreSQL: ${missingTables.join(', ')}. Exportación abortada para evitar una copia incompleta.`
      );
    }

    const colsRes = await client.query(`
      SELECT table_name, column_name, ordinal_position, data_type, udt_name, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY table_name ASC, ordinal_position ASC
    `);

    const columnsByTable = new Map<string, BackupColumnMetadata[]>();
    for (const row of colsRes.rows || []) {
      const tName = String(row.table_name);
      if (!columnsByTable.has(tName)) {
        columnsByTable.set(tName, []);
      }
      columnsByTable.get(tName)!.push({
        name: String(row.column_name),
        dataType: String(row.data_type),
        udtName: String(row.udt_name),
        nullable: String(row.is_nullable).toUpperCase() === 'YES',
      });
    }

    const tablesData: Record<string, Record<string, any>[]> = {};
    const tablesInventory: Record<string, BackupTableInventoryEntry> = {};
    const tableCounts: Record<string, number> = {};
    const perTableSha256List: Array<[string, string]> = [];
    let totalRows = 0;

    for (const tableName of CONTALAB_BUSINESS_TABLES_ORDERED) {
      const cols = columnsByTable.get(tableName) || [];
      if (cols.length === 0) {
        throw new Error(
          `No se pudieron leer las columnas de la tabla "${tableName}" en information_schema.columns. Exportación abortada.`
        );
      }

      const selectExprs = cols.map((col) => {
        const quotedCol = quoteIdent(col.name);
        if (col.dataType.toLowerCase() === 'date') {
          return `to_char(${quotedCol}, 'YYYY-MM-DD') AS ${quotedCol}`;
        }
        return quotedCol;
      });

      const selectSql = `SELECT ${selectExprs.join(', ')} FROM ${quoteIdent(tableName)}`;
      const dataRes = await client.query(selectSql);
      if (!dataRes || !Array.isArray(dataRes.rows)) {
        throw new Error(`Error al leer los registros de la tabla "${tableName}". Exportación abortada.`);
      }

      const normalizedRows = normalizeJsonValue(dataRes.rows) as Record<string, any>[];
      const tableHash = sha256Hex(JSON.stringify(normalizedRows));

      tablesData[tableName] = normalizedRows;
      tablesInventory[tableName] = {
        tableName,
        classification: 'business',
        exported: true,
        rowCount: normalizedRows.length,
        empty: normalizedRows.length === 0,
        columns: cols,
        sha256: tableHash,
      };
      tableCounts[tableName] = normalizedRows.length;
      perTableSha256List.push([tableName, tableHash]);
      totalRows += normalizedRows.length;
    }

    const excludedInternalTables: ExcludedInternalTableEntry[] = [];
    for (const internalTable of INTERNAL_SYSTEM_TABLES) {
      const present = existingPublicTables.has(internalTable);
      let rowCount: number | null = null;
      if (present) {
        const cntRes = await client.query(
          `SELECT COUNT(*)::int AS cnt FROM ${quoteIdent(internalTable)}`
        );
        rowCount = Number(cntRes.rows?.[0]?.cnt ?? 0);
      }
      excludedInternalTables.push({
        tableName: internalTable,
        classification: 'internal_system',
        reason:
          INTERNAL_SYSTEM_TABLE_REASONS[internalTable] ||
          'Tabla interna del sistema excluida de las copias ordinarias de negocio.',
        presentInDatabase: present,
        rowCount,
      });
    }

    const additionalPublicTables: Array<{ tableName: string; rowCount: number }> = [];
    for (const pubTable of Array.from(existingPublicTables).sort()) {
      if (!KNOWN_BUSINESS_TABLE_SET.has(pubTable) && !INTERNAL_SYSTEM_TABLE_SET.has(pubTable)) {
        const cntRes = await client.query(
          `SELECT COUNT(*)::int AS cnt FROM ${quoteIdent(pubTable)}`
        );
        additionalPublicTables.push({
          tableName: pubTable,
          rowCount: Number(cntRes.rows?.[0]?.cnt ?? 0),
        });
      }
    }

    await client.query('COMMIT');
    transactionStarted = false;

    const tablesSha256 = sha256Hex(JSON.stringify(perTableSha256List));
    const manifestSha256 = sha256Hex(
      buildManifestPayloadForHash({
        formatVersion: '2.0',
        backupFormat: 'contalab-supabase-full-backup',
        exportedAt,
        applicationName: 'ContaLab',
        totalTables: CONTALAB_BUSINESS_TABLES_ORDERED.length,
        totalRows,
        tablesSha256,
        tableCounts,
      })
    );

    const auxiliaryAppState = readAuxiliaryAppStateReadOnly(options?.dbFilePath);

    return {
      formatVersion: '2.0',
      backupFormat: 'contalab-supabase-full-backup',
      exportedAt,
      filename,
      application: {
        name: 'ContaLab',
        component: 'Simulador de negocios para contabilidad',
        source: 'postgresql-supabase',
        schema: 'public',
        databaseHost: extractMaskedDatabaseHost(options?.databaseUrl),
        serverVersion: options?.serverVersion || '1.2.1',
      },
      inventory: {
        totalTables: CONTALAB_BUSINESS_TABLES_ORDERED.length,
        totalRows,
        expectedBusinessTables: [...CONTALAB_BUSINESS_TABLES_ORDERED],
        excludedInternalTables,
        additionalPublicTables,
        tables: tablesInventory,
      },
      tables: tablesData,
      auxiliaryAppState,
      integrity: {
        algorithm: 'sha256',
        tableCount: CONTALAB_BUSINESS_TABLES_ORDERED.length,
        totalRows,
        tablesSha256,
        manifestSha256,
      },
    };
  } catch (err) {
    if (transactionStarted) {
      await client.query('ROLLBACK').catch(() => {});
    }
    throw err;
  } finally {
    client.release();
  }
}

function isPlainObject(val: unknown): val is Record<string, any> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

const LEGACY_COLLECTION_LABELS: Array<{ key: string; label: string }> = [
  { key: 'users', label: 'cuentas (legacy: users)' },
  { key: 'transfers', label: 'movimientos (legacy: transfers)' },
  { key: 'systemLogs', label: 'systemLogs (solo memoria)' },
  { key: 'properties', label: 'inmuebles (legacy: properties)' },
  { key: 'acquisitions', label: 'adquisiciones (legacy: acquisitions)' },
  { key: 'paymentObligations', label: 'obligaciones_pago (legacy: paymentObligations)' },
  { key: 'loans', label: 'prestamos (legacy: loans)' },
  { key: 'machineryAcquisitions', label: 'maquinaria_adquisiciones (legacy: machineryAcquisitions)' },
  { key: 'jobListings', label: 'ofertas_empleo (legacy: jobListings)' },
  { key: 'hiredEmployees', label: 'empleados_contratados (legacy: hiredEmployees)' },
  { key: 'payrollRecords', label: 'registros_nomina (legacy: payrollRecords)' },
  { key: 'taxObligations', label: 'obligaciones_fiscales (legacy: taxObligations)' },
  { key: 'electricityContracts', label: 'contratos_electricos (legacy: electricityContracts)' },
  { key: 'electricityBills', label: 'facturas_electricidad (legacy: electricityBills)' },
  { key: 'naveFloorPlans', label: 'planos_distribucion_naves (legacy: naveFloorPlans)' },
  { key: 'telecomContracts', label: 'contratos_telecom (legacy: telecomContracts)' },
  { key: 'telecomInvoices', label: 'facturas_telecom (legacy: telecomInvoices)' },
  { key: 'officeOrders', label: 'pedidos_oficina (legacy: officeOrders)' },
  { key: 'rentalInvoices', label: 'facturas_alquiler (legacy: rentalInvoices)' },
  { key: 'purchasedVehicles', label: 'vehiculos_comprados (legacy: purchasedVehicles)' },
  { key: 'rawMaterialAnnouncements', label: 'anuncios_materia_prima (legacy: rawMaterialAnnouncements)' },
  { key: 'rawMaterialOrders', label: 'materias_primas_pedidos (legacy: rawMaterialOrders)' },
  { key: 'rawMaterialInventories', label: 'materias_primas_inventario (legacy: rawMaterialInventories)' },
  { key: 'teacherScrewdriverListings', label: 'profesor_anuncios_destornilladores (legacy: teacherScrewdriverListings)' },
  { key: 'marketMessages', label: 'market_messages (legacy: marketMessages)' },
  { key: 'companyProfiles', label: 'perfiles_empresa (legacy: companyProfiles)' },
  { key: 'marketContacts', label: 'contactos_mercado (legacy: marketContacts)' },
  { key: 'courtLawsuits', label: 'demandas_judiciales (legacy: courtLawsuits)' },
  { key: 'notifications', label: 'notificaciones (legacy: notifications)' },
];

export function inspectBackupPayload(payload: unknown): BackupInspectionResult {
  if (!isPlainObject(payload)) {
    return {
      valid: false,
      format: 'invalid',
      formatLabel: 'Archivo inválido',
      exportedAt: null,
      applicationName: null,
      totalTables: 0,
      totalRows: 0,
      tableSummaries: [],
      excludedInternalTables: [],
      errors: ['El archivo no contiene un objeto JSON válido.'],
      warnings: [],
      integrityVerified: false,
    };
  }

  // Detect v2 Supabase Full Backup format
  const looksLikeV2 =
    payload.formatVersion !== undefined ||
    payload.backupFormat !== undefined ||
    payload.tables !== undefined ||
    payload.inventory !== undefined;

  if (looksLikeV2) {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (payload.formatVersion !== '2.0') {
      errors.push(`Versión de copia incompatible o no soportada: "${String(payload.formatVersion)}". Se requiere "2.0".`);
    }
    if (payload.backupFormat !== 'contalab-supabase-full-backup') {
      errors.push(`Formato de copia no reconocido: "${String(payload.backupFormat)}".`);
    }
    if (!payload.exportedAt || isNaN(new Date(String(payload.exportedAt)).getTime())) {
      errors.push('La fecha de generación (exportedAt) falta o no es válida.');
    }
    if (!isPlainObject(payload.application) || payload.application.name !== 'ContaLab') {
      errors.push('La identificación de la aplicación (application.name = "ContaLab") es inválida o está ausente.');
    }
    if (!isPlainObject(payload.inventory) || !isPlainObject(payload.inventory.tables)) {
      errors.push('Falta el inventario de tablas (inventory.tables).');
    }
    if (!isPlainObject(payload.tables)) {
      errors.push('Falta el bloque de datos de tablas (tables).');
    }
    if (!isPlainObject(payload.integrity)) {
      errors.push('Falta el bloque de verificación de integridad (integrity).');
    }

    const tablesObj = isPlainObject(payload.tables) ? payload.tables : {};
    const invTablesObj =
      isPlainObject(payload.inventory) && isPlainObject(payload.inventory.tables)
        ? payload.inventory.tables
        : {};

    // Check for unknown tables in tables or inventory.tables
    for (const key of Object.keys(tablesObj)) {
      if (!KNOWN_BUSINESS_TABLE_SET.has(key)) {
        errors.push(`Tabla desconocida o incompatible en "tables": "${key}".`);
      }
    }
    for (const key of Object.keys(invTablesObj)) {
      if (!KNOWN_BUSINESS_TABLE_SET.has(key)) {
        errors.push(`Tabla desconocida o incompatible en "inventory.tables": "${key}".`);
      }
    }

    // Determine whether this v2.0 backup includes Fase E1 email preferences (29 tables)
    // or is a pre-E1 v2.0 backup covering the original 28 business tables.
    const hasEmailPrefsInTables = Object.prototype.hasOwnProperty.call(
      tablesObj,
      EMAIL_PREFERENCES_BUSINESS_TABLE
    );
    const hasEmailPrefsInInventory = Object.prototype.hasOwnProperty.call(
      invTablesObj,
      EMAIL_PREFERENCES_BUSINESS_TABLE
    );
    const declaresCurrentTableCount =
      (isPlainObject(payload.inventory) &&
        payload.inventory.totalTables === CONTALAB_BUSINESS_TABLES_ORDERED.length) ||
      (isPlainObject(payload.integrity) &&
        payload.integrity.tableCount === CONTALAB_BUSINESS_TABLES_ORDERED.length);
    const includesEmailPrefsTable =
      hasEmailPrefsInTables || hasEmailPrefsInInventory || declaresCurrentTableCount;
    const expectedTablesForThisBackup = includesEmailPrefsTable
      ? CONTALAB_BUSINESS_TABLES_ORDERED
      : ORIGINAL_CONTALAB_BUSINESS_TABLES_ORDERED;

    if (!includesEmailPrefsTable) {
      warnings.push(
        `Copia v2.0 anterior a la Fase E1: no incluye la tabla "${EMAIL_PREFERENCES_BUSINESS_TABLE}". Se verifican las ${ORIGINAL_CONTALAB_BUSINESS_TABLES_ORDERED.length} tablas originales y, al restaurar, se conservarán las preferencias de email existentes en PostgreSQL.`
      );
    }

    // Verify all mandatory business tables for this v2.0 schema generation
    const missingInTables: string[] = [];
    const missingInInventory: string[] = [];
    const tableSummaries: BackupInspectionTableSummary[] = [];
    const perTableSha256List: Array<[string, string]> = [];
    const tableCounts: Record<string, number> = {};
    let totalRows = 0;

    for (const tableName of expectedTablesForThisBackup) {
      const rows = tablesObj[tableName];
      const invEntry = invTablesObj[tableName];

      if (!Array.isArray(rows)) {
        missingInTables.push(tableName);
      }
      if (!isPlainObject(invEntry) || invEntry.exported !== true) {
        missingInInventory.push(tableName);
      }

      if (Array.isArray(rows)) {
        let rowShapeValid = true;
        for (let i = 0; i < rows.length; i++) {
          if (!isPlainObject(rows[i])) {
            errors.push(`Registro inválido en tabla "${tableName}" (índice ${i}): no es un objeto.`);
            rowShapeValid = false;
            break;
          }
        }

        const normalizedRows = rowShapeValid ? normalizeJsonValue(rows) : rows;
        const computedTableSha = sha256Hex(JSON.stringify(normalizedRows));
        perTableSha256List.push([tableName, computedTableSha]);
        tableCounts[tableName] = rows.length;
        totalRows += rows.length;

        tableSummaries.push({
          tableName,
          rowCount: rows.length,
          empty: rows.length === 0,
          classification: 'business',
        });

        if (isPlainObject(invEntry)) {
          if (typeof invEntry.rowCount !== 'number' || invEntry.rowCount !== rows.length) {
            errors.push(
              `Inconsistencia de recuento en tabla "${tableName}": el inventario indica ${String(invEntry.rowCount)} registros pero hay ${rows.length}.`
            );
          }
          if (typeof invEntry.empty === 'boolean' && invEntry.empty !== (rows.length === 0)) {
            errors.push(`Marca "empty" inconsistente en tabla "${tableName}".`);
          }
          if (invEntry.sha256 !== computedTableSha) {
            errors.push(`Fallo de integridad SHA-256 en tabla "${tableName}". El archivo puede estar corrupto o manipulado.`);
          }
        }
      }
    }

    if (missingInTables.length > 0) {
      errors.push(`Faltan tablas obligatorias en "tables": ${missingInTables.join(', ')}.`);
    }
    if (missingInInventory.length > 0) {
      errors.push(`Faltan tablas obligatorias o no están marcadas como exportadas en "inventory.tables": ${missingInInventory.join(', ')}.`);
    }

    let integrityVerified = false;
    if (errors.length === 0 && isPlainObject(payload.inventory) && isPlainObject(payload.integrity)) {
      if (payload.inventory.totalTables !== expectedTablesForThisBackup.length) {
        errors.push(`totalTables en inventario (${String(payload.inventory.totalTables)}) no coincide con ${expectedTablesForThisBackup.length}.`);
      }
      if (payload.inventory.totalRows !== totalRows) {
        errors.push(`totalRows en inventario (${String(payload.inventory.totalRows)}) no coincide con la suma real (${totalRows}).`);
      }
      if (payload.integrity.algorithm !== 'sha256') {
        errors.push(`Algoritmo de integridad no soportado: "${String(payload.integrity.algorithm)}".`);
      }
      if (payload.integrity.tableCount !== expectedTablesForThisBackup.length) {
        errors.push(`integrity.tableCount (${String(payload.integrity.tableCount)}) no coincide con ${expectedTablesForThisBackup.length}.`);
      }
      if (payload.integrity.totalRows !== totalRows) {
        errors.push(`integrity.totalRows (${String(payload.integrity.totalRows)}) no coincide con ${totalRows}.`);
      }

      const expectedTablesSha = sha256Hex(JSON.stringify(perTableSha256List));
      if (payload.integrity.tablesSha256 !== expectedTablesSha) {
        errors.push('La suma de verificación global de tablas (tablesSha256) no coincide.');
      }

      const expectedManifestSha = sha256Hex(
        buildManifestPayloadForHash({
          formatVersion: String(payload.formatVersion),
          backupFormat: String(payload.backupFormat),
          exportedAt: String(payload.exportedAt),
          applicationName: String(payload.application?.name || ''),
          totalTables: expectedTablesForThisBackup.length,
          totalRows,
          tablesSha256: expectedTablesSha,
          tableCounts,
          expectedTableOrder: expectedTablesForThisBackup,
        })
      );
      if (payload.integrity.manifestSha256 !== expectedManifestSha) {
        errors.push('La firma de integridad del manifiesto (manifestSha256) no coincide.');
      }

      if (errors.length === 0) {
        integrityVerified = true;
      }
    }

    const excludedInternalTables = Array.isArray(payload.inventory?.excludedInternalTables)
      ? payload.inventory.excludedInternalTables
      : [];

    if (
      Array.isArray(payload.inventory?.additionalPublicTables) &&
      payload.inventory.additionalPublicTables.length > 0
    ) {
      warnings.push(
        `Al exportarse se detectaron tablas adicionales no estándar en el esquema public: ${payload.inventory.additionalPublicTables
          .map((t: any) => t.tableName)
          .join(', ')}.`
      );
    }

    return {
      valid: errors.length === 0,
      format: errors.length === 0 ? 'v2_supabase_full' : 'invalid',
      formatLabel:
        errors.length === 0
          ? 'Copia completa de Supabase (v2.0 verificada)'
          : 'Copia v2.0 inválida o corrupta',
      exportedAt: payload.exportedAt ? String(payload.exportedAt) : null,
      applicationName: payload.application?.name ? String(payload.application.name) : null,
      totalTables: tableSummaries.length,
      totalRows,
      tableSummaries,
      excludedInternalTables,
      errors,
      warnings,
      integrityVerified,
    };
  }

  // Detect Legacy v1 memory/db.json backup format
  if (
    Array.isArray(payload.users) &&
    Array.isArray(payload.transfers) &&
    Array.isArray(payload.systemLogs)
  ) {
    const errors: string[] = [];
    for (let i = 0; i < payload.users.length; i++) {
      const u = payload.users[i];
      if (!isPlainObject(u) || !u.id || !u.name) {
        errors.push(`Usuario inválido en copia antigua (índice ${i}): falta "id" o "name".`);
        break;
      }
    }
    for (let i = 0; i < payload.transfers.length; i++) {
      const tx = payload.transfers[i];
      if (!isPlainObject(tx) || !tx.id || !tx.senderId || !tx.receiverId) {
        errors.push(`Transferencia inválida en copia antigua (índice ${i}): faltan campos obligatorios (id, senderId, receiverId).`);
        break;
      }
    }

    const summaries: BackupInspectionTableSummary[] = [];
    let totalRows = 0;
    for (const col of LEGACY_COLLECTION_LABELS) {
      const arr = payload[col.key];
      if (Array.isArray(arr)) {
        summaries.push({
          tableName: col.label,
          rowCount: arr.length,
          empty: arr.length === 0,
          classification: 'legacy_collection',
        });
        totalRows += arr.length;
      }
    }

    const warnings = [
      'FORMATO ANTIGUO PARCIAL (v1 - memoria/db.json): Este archivo fue generado con el sistema anterior de copias en memoria.',
      'NO contiene una exportación completa de todas las tablas de Supabase ni sumas de comprobación SHA-256.',
      'Solo restaurará las cuentas (users), movimientos (transfers) y el estado disponible en el archivo; las tablas no incluidas quedarán vacías tras la restauración.',
    ];

    return {
      valid: errors.length === 0,
      format: errors.length === 0 ? 'legacy_v1_partial' : 'invalid',
      formatLabel: 'Copia antigua parcial (v1 - memoria/db.json)',
      exportedAt: null,
      applicationName: 'ContaLab (legacy)',
      totalTables: summaries.length,
      totalRows,
      tableSummaries: summaries,
      excludedInternalTables: [],
      errors,
      warnings,
      integrityVerified: false,
    };
  }

  return {
    valid: false,
    format: 'invalid',
    formatLabel: 'Formato desconocido o incompatible',
    exportedAt: null,
    applicationName: null,
    totalTables: 0,
    totalRows: 0,
    tableSummaries: [],
    excludedInternalTables: [],
    errors: [
      'El archivo no corresponde ni a una copia completa de Supabase (v2.0) ni a una copia antigua reconocible de ContaLab (users, transfers, systemLogs).',
    ],
    warnings: [],
    integrityVerified: false,
  };
}

function serializeValueForColumn(value: any, colMeta: BackupColumnMetadata): any {
  if (value === undefined || value === null) return null;
  const dt = colMeta.dataType.toLowerCase();
  if (dt === 'jsonb' || dt === 'json') {
    return JSON.stringify(value);
  }
  return value;
}

function safeParseLegacyDate(val: any): Date | null {
  if (!val) return null;
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d;
}

async function insertRowsBatch(
  client: PgClientLike,
  tableName: string,
  rows: Record<string, any>[],
  colMetaMap: Map<string, BackupColumnMetadata>
) {
  if (rows.length === 0) return;

  // Group contiguous rows with identical sorted column sets for fast parameterized multi-row inserts
  let idx = 0;
  while (idx < rows.length) {
    const firstCols = Object.keys(rows[idx]);
    const signature = firstCols.join('\u0000');

    // Determine safe batch size keeping bind parameters well under PostgreSQL's 65,535 limit
    const colsCount = Math.max(1, firstCols.length);
    const maxRowsPerBatch = Math.max(1, Math.min(100, Math.floor(1500 / colsCount)));

    const batchRows: Record<string, any>[] = [rows[idx]];
    let nextIdx = idx + 1;
    while (
      nextIdx < rows.length &&
      batchRows.length < maxRowsPerBatch &&
      Object.keys(rows[nextIdx]).join('\u0000') === signature
    ) {
      batchRows.push(rows[nextIdx]);
      nextIdx++;
    }

    if (firstCols.length === 0) {
      throw new Error(`Registro vacío sin columnas encontrado en tabla "${tableName}".`);
    }

    const quotedCols = firstCols.map((c) => quoteIdent(c)).join(', ');
    const params: any[] = [];
    const valueTuples: string[] = [];

    for (const row of batchRows) {
      const placeholders: string[] = [];
      for (const colName of firstCols) {
        const meta = colMetaMap.get(colName);
        if (!meta) {
          throw new Error(`Columna desconocida o incompatible "${colName}" en la tabla "${tableName}".`);
        }
        params.push(serializeValueForColumn(row[colName], meta));
        placeholders.push(`$${params.length}`);
      }
      valueTuples.push(`(${placeholders.join(', ')})`);
    }

    const sql = `INSERT INTO ${quoteIdent(tableName)} (${quotedCols}) VALUES ${valueTuples.join(', ')}`;
    await client.query(sql, params);
    idx = nextIdx;
  }
}

export async function restoreFullSupabaseBackup(
  pool: PgPoolLike | null | undefined,
  payload: unknown,
  options?: {
    skipAdvisoryLock?: boolean;
  }
): Promise<RestoreBackupResult> {
  const inspection = inspectBackupPayload(payload);
  if (!inspection.valid || inspection.format === 'invalid') {
    const err: any = new Error(
      inspection.errors.join(' ') || 'La copia de seguridad no superó la validación previa.'
    );
    err.statusCode = 400;
    err.inspection = inspection;
    throw err;
  }

  if (!pool) {
    const err: any = new Error(
      'No hay conexión activa con PostgreSQL/Supabase. No se puede restaurar la copia de seguridad.'
    );
    err.statusCode = 503;
    throw err;
  }

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    if (!options?.skipAdvisoryLock) {
      await client.query('SELECT pg_advisory_xact_lock(987654321)');
    }

    // Discover current public tables & columns & foreign key relationships inside transaction
    const tablesRes = await client.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    `);
    const existingPublicTables = new Set<string>(
      (tablesRes.rows || []).map((r: any) => String(r.table_name))
    );

    const backupIncludesEmailPrefs =
      inspection.format === 'v2_supabase_full' &&
      inspection.tableSummaries.some((t) => t.tableName === EMAIL_PREFERENCES_BUSINESS_TABLE);

    const targetBusinessTables = backupIncludesEmailPrefs
      ? CONTALAB_BUSINESS_TABLES_ORDERED
      : ORIGINAL_CONTALAB_BUSINESS_TABLES_ORDERED;

    const missingDbTables = targetBusinessTables.filter(
      (t) => !existingPublicTables.has(t)
    );
    if (missingDbTables.length > 0) {
      throw new Error(
        `Faltan tablas obligatorias en la base de datos destino: ${missingDbTables.join(', ')}. Restauración cancelada.`
      );
    }

    const colsRes = await client.query(`
      SELECT table_name, column_name, data_type, udt_name, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public'
    `);
    const colMapsByTable = new Map<string, Map<string, BackupColumnMetadata>>();
    for (const row of colsRes.rows || []) {
      const tName = String(row.table_name);
      if (!colMapsByTable.has(tName)) {
        colMapsByTable.set(tName, new Map());
      }
      colMapsByTable.get(tName)!.set(String(row.column_name), {
        name: String(row.column_name),
        dataType: String(row.data_type),
        udtName: String(row.udt_name),
        nullable: String(row.is_nullable).toUpperCase() === 'YES',
      });
    }

    const fkRes = await client.query(`
      SELECT
        cl_child.relname AS child_table,
        cl_parent.relname AS parent_table
      FROM pg_constraint c
      JOIN pg_class cl_child ON cl_child.oid = c.conrelid
      JOIN pg_namespace ns_child ON ns_child.oid = cl_child.relnamespace
      JOIN pg_class cl_parent ON cl_parent.oid = c.confrelid
      JOIN pg_namespace ns_parent ON ns_parent.oid = cl_parent.relnamespace
      WHERE c.contype = 'f'
        AND ns_child.nspname = 'public'
        AND ns_parent.nspname = 'public'
    `);
    const fkEdges: Array<{ child: string; parent: string }> = (fkRes.rows || []).map((r: any) => ({
      child: String(r.child_table),
      parent: String(r.parent_table),
    }));

    const insertOrder = topologicalSortTables(targetBusinessTables, fkEdges);
    const deleteOrder = [...insertOrder].reverse();

    if (inspection.format === 'v2_supabase_full') {
      const backup = payload as ContaLabFullBackupV2;

      // Pre-validate EVERY row's columns against real PG schema before any DELETE
      for (const tableName of insertOrder) {
        const colMap = colMapsByTable.get(tableName);
        if (!colMap || colMap.size === 0) {
          throw new Error(`No se encontró definición de columnas para "${tableName}" en PostgreSQL.`);
        }
        const rows = backup.tables[tableName] || [];
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          const keys = Object.keys(row);
          if (keys.length === 0) {
            throw new Error(`Registro sin columnas en "${tableName}" (índice ${i}).`);
          }
          for (const colKey of keys) {
            if (!colMap.has(colKey)) {
              throw new Error(
                `Columna desconocida o incompatible "${colKey}" en la tabla "${tableName}" (registro ${i}).`
              );
            }
          }
        }
      }

      // Atomic purge in reverse dependency order (child-first).
      // When restoring a pre-E1 28-table backup, targetBusinessTables/deleteOrder omits
      // preferencias_notificacion_email so existing email preferences are preserved intact.
      for (const tableName of deleteOrder) {
        await client.query(`DELETE FROM ${quoteIdent(tableName)}`);
      }
      for (const internalTable of INTERNAL_SYSTEM_TABLES) {
        if (
          INTERNAL_SYSTEM_TABLES_CLEARED_ON_RESTORE.has(internalTable) &&
          existingPublicTables.has(internalTable)
        ) {
          await client.query(`DELETE FROM ${quoteIdent(internalTable)}`);
        }
      }

      // Atomic restore in dependency order (parent-first)
      for (const tableName of insertOrder) {
        const rows = backup.tables[tableName] || [];
        const colMap = colMapsByTable.get(tableName)!;
        await insertRowsBatch(client, tableName, rows, colMap);
      }

      // Post-restore record count verification inside the SAME transaction before COMMIT
      const verifiedCounts: Record<string, number> = {};
      let totalRestoredRows = 0;
      for (const tableName of insertOrder) {
        const expectedCount = (backup.tables[tableName] || []).length;
        const cntRes = await client.query(
          `SELECT COUNT(*)::int AS cnt FROM ${quoteIdent(tableName)}`
        );
        const actualCount = Number(cntRes.rows?.[0]?.cnt ?? -1);
        if (actualCount !== expectedCount) {
          throw new Error(
            `Error de verificación post-restauración en tabla "${tableName}": esperados ${expectedCount}, encontrados ${actualCount}.`
          );
        }
        verifiedCounts[tableName] = actualCount;
        totalRestoredRows += actualCount;
      }

      await client.query('COMMIT');
      transactionStarted = false;

      return {
        success: true,
        format: 'v2_supabase_full',
        formatLabel: inspection.formatLabel,
        restoredTables: insertOrder.length,
        totalRestoredRows,
        tableCounts: verifiedCounts,
        warnings: inspection.warnings,
        auxiliaryAppState: backup.auxiliaryAppState || null,
      };
    }

    // Legacy v1 partial backup restoration (explicitly warns about limitations, never invents records).
    // Preserves preferencias_notificacion_email as it did not exist in v1 backups.
    const legacy = payload as Record<string, any>;

    for (const tableName of deleteOrder) {
      await client.query(`DELETE FROM ${quoteIdent(tableName)}`);
    }
    for (const internalTable of INTERNAL_SYSTEM_TABLES) {
      if (
        INTERNAL_SYSTEM_TABLES_CLEARED_ON_RESTORE.has(internalTable) &&
        existingPublicTables.has(internalTable)
      ) {
        await client.query(`DELETE FROM ${quoteIdent(internalTable)}`);
      }
    }

    let restoredMovements = 0;
    const restoredUsersCount = Array.isArray(legacy.users) ? legacy.users.length : 0;

    for (const u of legacy.users || []) {
      await client.query(
        `INSERT INTO cuentas (id, alumno, saldo, usuario, password, account_number, role, level)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          String(u.id),
          String(u.name),
          Number(u.balance ?? 0),
          u.username ?? null,
          u.password ?? null,
          u.accountNumber ?? null,
          u.role ?? null,
          u.level ?? null,
        ]
      );
    }

    for (const tx of legacy.transfers || []) {
      const txTimestamp = safeParseLegacyDate(tx.timestamp) || new Date();
      await client.query(
        `INSERT INTO movimientos (id, cuenta_id, tipo, importe, fecha, concepto, sender_id, sender_name, sender_account, receiver_id, receiver_name, receiver_account)
         VALUES ($1, $2, 'TRANSFER_OUT', $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          `${tx.id}-out`,
          tx.senderId,
          Number(tx.amount ?? 0),
          txTimestamp,
          tx.concept ?? null,
          tx.senderId ?? null,
          tx.senderName ?? null,
          tx.senderAccount ?? null,
          tx.receiverId ?? null,
          tx.receiverName ?? null,
          tx.receiverAccount ?? null,
        ]
      );
      await client.query(
        `INSERT INTO movimientos (id, cuenta_id, tipo, importe, fecha, concepto, sender_id, sender_name, sender_account, receiver_id, receiver_name, receiver_account)
         VALUES ($1, $2, 'TRANSFER_IN', $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          `${tx.id}-in`,
          tx.receiverId,
          Number(tx.amount ?? 0),
          txTimestamp,
          tx.concept ?? null,
          tx.senderId ?? null,
          tx.senderName ?? null,
          tx.senderAccount ?? null,
          tx.receiverId ?? null,
          tx.receiverName ?? null,
          tx.receiverAccount ?? null,
        ]
      );
      restoredMovements += 2;
    }

    // Restore properties if present using real inmuebles columns
    let restoredProperties = 0;
    if (Array.isArray(legacy.properties)) {
      for (const p of legacy.properties) {
        await client.query(
          `INSERT INTO inmuebles (id, titulo, tipo, operacion, superficie_m2, precio, precio_m2, porcentaje_suelo, comunidad, municipio, direccion, imagen_url, estado, propietario_id, propietario_nombre, config_pago_aplazado, fecha_creacion)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
          [
            String(p.id),
            String(p.title ?? ''),
            String(p.type ?? ''),
            String(p.operation ?? ''),
            Number(p.surfaceM2 ?? 0),
            Number(p.price ?? 0),
            Number(p.pricePerM2 ?? 0),
            Number(p.landPercentage ?? 0),
            p.community ?? null,
            p.municipality ?? null,
            p.address ?? null,
            p.imageUrl ?? null,
            String(p.status ?? 'available'),
            p.ownerId ?? null,
            p.ownerName ?? null,
            p.deferredPaymentConfig ? JSON.stringify(p.deferredPaymentConfig) : null,
            safeParseLegacyDate(p.createdTimestamp) || new Date(),
          ]
        );
        restoredProperties++;
      }
    }

    // Restore loans if present using real prestamos columns
    let restoredLoans = 0;
    if (Array.isArray(legacy.loans)) {
      for (const l of legacy.loans) {
        await client.query(
          `INSERT INTO prestamos (
            id, alumno_id, alumno_nombre, alumno_cuenta, importe_solicitado, importe_ofrecido, importe_concedido,
            plazo_meses, tipo_interes, euribor, diferencial, comision_apertura, cuota_mensual,
            garantia_tipo, garantia_inmueble_id, garantia_inmueble_titulo, garantia_superficie_m2, garantia_valor_tasacion,
            estado, requiere_profesor, notas_profesor, fecha_creacion, fecha_aceptacion, tabla_amortizacion, modalidad, cuota_periodica
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26)`,
          [
            String(l.id),
            String(l.studentId),
            String(l.studentName ?? ''),
            l.studentAccount ?? null,
            Number(l.requestedAmount ?? 0),
            Number(l.offeredAmount ?? 0),
            l.approvedAmount ?? null,
            Number(l.termMonths ?? 12),
            Number(l.annualInterestRate ?? 0),
            Number(l.euriborRate ?? 0),
            Number(l.spread ?? 0),
            Number(l.openingFee ?? 0),
            Number(l.monthlyPayment ?? 0),
            String(l.collateral?.type ?? 'property'),
            l.collateral?.propertyId ?? null,
            l.collateral?.propertyTitle ?? null,
            l.collateral?.surfaceM2 ?? null,
            Number(l.collateral?.appraisalValue ?? 0),
            String(l.status ?? 'pending'),
            Boolean(l.requiresTeacherApproval),
            l.teacherNotes ?? null,
            safeParseLegacyDate(l.createdAt) || new Date(),
            safeParseLegacyDate(l.acceptedAt),
            l.schedule ? JSON.stringify(l.schedule) : null,
            l.amortizationFrequency ?? null,
            l.installmentPayment ?? null,
          ]
        );
        restoredLoans++;
      }
    }

    // Verify counts for restored legacy tables
    const cCheck = await client.query('SELECT COUNT(*)::int AS cnt FROM "cuentas"');
    const mCheck = await client.query('SELECT COUNT(*)::int AS cnt FROM "movimientos"');
    if (Number(cCheck.rows[0].cnt) !== restoredUsersCount || Number(mCheck.rows[0].cnt) !== restoredMovements) {
      throw new Error('Error de verificación post-restauración en copia antigua.');
    }

    await client.query('COMMIT');
    transactionStarted = false;

    const legacyCounts: Record<string, number> = {
      cuentas: restoredUsersCount,
      movimientos: restoredMovements,
      inmuebles: restoredProperties,
      prestamos: restoredLoans,
    };

    return {
      success: true,
      format: 'legacy_v1_partial',
      formatLabel: inspection.formatLabel,
      restoredTables: 4,
      totalRestoredRows: restoredUsersCount + restoredMovements + restoredProperties + restoredLoans,
      tableCounts: legacyCounts,
      warnings: inspection.warnings,
      auxiliaryAppState: {
        defaultInitialBalance:
          typeof legacy.defaultInitialBalance === 'number' ? legacy.defaultInitialBalance : undefined,
        systemLogs: Array.isArray(legacy.systemLogs) ? legacy.systemLogs : undefined,
      },
    };
  } catch (err) {
    if (transactionStarted) {
      await client.query('ROLLBACK').catch(() => {});
    }
    throw err;
  } finally {
    client.release();
  }
}
