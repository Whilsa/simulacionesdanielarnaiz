import crypto from 'crypto';
import type pg from 'pg';

export const BACKUP_FORMAT_V2 = 'contalab-supabase-full' as const;
export const BACKUP_VERSION_V2 = 2 as const;

/**
 * Orden topológico (tablas padre antes que tablas hijas) de TODAS las tablas
 * de negocio persistidas en PostgreSQL / Supabase por ContaLab.
 */
export const REQUIRED_BUSINESS_TABLES = [
  'cuentas',
  'inmuebles',
  'ofertas_empleo',
  'anuncios_materia_prima',
  'profesor_anuncios_destornilladores',
  'adquisiciones',
  'obligaciones_pago',
  'facturas_alquiler',
  'prestamos',
  'maquinaria_adquisiciones',
  'empleados_contratados',
  'vehiculos_comprados',
  'materias_primas_inventario',
  'materias_primas_pedidos',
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
  'movimientos',
] as const;

export type RequiredBusinessTable = (typeof REQUIRED_BUSINESS_TABLES)[number];

/**
 * Tablas estrictamente técnicas/internas excluidas intencionadamente de los
 * datos de negocio exportados y limpiadas al restaurar.
 */
export const SYSTEM_INTERNAL_TABLES: ReadonlyArray<{ table: string; reason: string }> = [
  {
    table: 'operaciones_idempotencia',
    reason:
      'Caché técnica interna de respuestas idempotentes HTTP; no almacena datos contables ni de negocio del alumnado.'
  }
];

const REQUIRED_BUSINESS_TABLE_SET = new Set<string>(REQUIRED_BUSINESS_TABLES);
const SYSTEM_INTERNAL_TABLE_SET = new Set<string>(SYSTEM_INTERNAL_TABLES.map((t) => t.table));
const VALID_PG_IDENT_REGEX = /^[a-z_][a-z0-9_]*$/;

export interface ExportedColumnSchema {
  name: string;
  dataType: string;
  udtName: string;
  isNullable: boolean;
}

export interface TableInventoryEntry {
  exported: true;
  rowCount: number;
  columns: ExportedColumnSchema[];
  checksumSha256: string;
}

export interface FullSupabaseBackupV2 {
  format: typeof BACKUP_FORMAT_V2;
  version: typeof BACKUP_VERSION_V2;
  application: 'ContaLab';
  generatedAt: string;
  source: {
    engine: 'postgresql';
    isolationLevel: 'REPEATABLE READ READ ONLY';
    database: string;
    schema: string;
    dbUrlMasked?: string;
  };
  manifest: {
    totalTables: number;
    totalRecords: number;
    requiredBusinessTables: string[];
    extraDiscoveredTables: string[];
    exportedTableOrder: string[];
    excludedInternalTables: Array<{ table: string; presentInDatabase: boolean; reason: string }>;
    tableInventory: Record<string, TableInventoryEntry>;
    payloadChecksumSha256: string;
  };
  tables: Record<string, Record<string, any>[]>;
}

export interface BackupInspectionSummary {
  valid: boolean;
  format: 'contalab-supabase-full' | 'legacy_incomplete' | 'invalid';
  version: number | null;
  isCompleteSupabaseBackup: boolean;
  generatedAt: string | null;
  totalTables: number;
  totalRecords: number;
  tables: Array<{ table: string; rowCount: number; exported: boolean; isLegacyPartial?: boolean }>;
  excludedInternalTables: string[];
  checksumVerified: boolean | null;
  warnings: string[];
  errors: string[];
}

export interface RestoreExecutionResult {
  success: true;
  format: 'contalab-supabase-full' | 'legacy_incomplete';
  version: number;
  isCompleteSupabaseBackup: boolean;
  message: string;
  totalTablesRestored: number;
  totalRecordsRestored: number;
  restoredCounts: Record<string, number>;
  verifiedCounts: Record<string, number>;
  warnings: string[];
  hasTeacherAccountInRestoredData: boolean;
  cuentasCount: number;
}

export class BackupOperationError extends Error {
  statusCode: number;
  details?: Record<string, any>;

  constructor(message: string, statusCode = 400, details?: Record<string, any>) {
    super(message);
    this.name = 'BackupOperationError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function quoteIdent(identifier: string): string {
  if (!VALID_PG_IDENT_REGEX.test(identifier)) {
    throw new BackupOperationError(`Identificador PostgreSQL inválido o no permitido: "${identifier}".`, 400);
  }
  return `"${identifier}"`;
}

export function canonicalStringify(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (typeof value === 'boolean' || typeof value === 'number') {
    return JSON.stringify(value);
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (value instanceof Date) {
    return JSON.stringify(value.toISOString());
  }
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalStringify(item)).join(',') + ']';
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).sort();
    return (
      '{' +
      keys
        .filter((k) => obj[k] !== undefined)
        .map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`)
        .join(',') +
      '}'
    );
  }
  return JSON.stringify(String(value));
}

export function computeSha256(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

export function formatBackupTimestampFilename(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getUTCFullYear();
  const m = pad(date.getUTCMonth() + 1);
  const d = pad(date.getUTCDate());
  const hh = pad(date.getUTCHours());
  const mm = pad(date.getUTCMinutes());
  const ss = pad(date.getUTCSeconds());
  return `contalab_backup_${y}-${m}-${d}_${hh}${mm}${ss}.json`;
}

function serializePgValue(val: any, col: ExportedColumnSchema): any {
  if (val === undefined || val === null) {
    return null;
  }
  if (val instanceof Date) {
    if (col.dataType === 'date') {
      const y = val.getFullYear();
      const m = String(val.getMonth() + 1).padStart(2, '0');
      const d = String(val.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    return val.toISOString();
  }
  if (Buffer.isBuffer(val)) {
    return val.toString('base64');
  }
  if (typeof val === 'bigint') {
    return val.toString();
  }
  return val;
}

function deserializePgParam(val: any, col: ExportedColumnSchema): any {
  if (val === undefined || val === null) {
    return null;
  }
  if (col.dataType === 'jsonb' || col.dataType === 'json' || col.udtName === 'jsonb' || col.udtName === 'json') {
    return JSON.stringify(val);
  }
  return val;
}

function isPlainObject(val: unknown): val is Record<string, any> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

/**
 * Exportación completa y consistente directamente desde PostgreSQL / Supabase.
 * - Transacción única REPEATABLE READ READ ONLY.
 * - Solo lectura: nunca modifica BD, caché en memoria ni db.json.
 * - Falla explícitamente ante desconexión, falta de tablas obligatorias o error de lectura.
 */
export async function exportFullSupabaseBackup(
  pool: pg.Pool | null,
  options?: { dbUrlMasked?: string; now?: Date }
): Promise<{ backup: FullSupabaseBackupV2; filename: string }> {
  if (!pool) {
    throw new BackupOperationError(
      'No hay conexión activa a PostgreSQL / Supabase. No se puede generar la copia de seguridad sin conexión a la base de datos.',
      503
    );
  }

  const client = await pool.connect();
  let inTx = false;

  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    inTx = true;

    const dbMetaRes = await client.query('SELECT current_database() AS database_name, current_schema() AS schema_name');
    const databaseName = String(dbMetaRes?.rows?.[0]?.database_name || 'postgres');
    const schemaName = String(dbMetaRes?.rows?.[0]?.schema_name || 'public');

    const tablesRes = await client.query(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       ORDER BY table_name ASC`
    );

    const discoveredTableNames: string[] = (tablesRes?.rows || []).map((r: any) => String(r.table_name));
    const discoveredSet = new Set<string>(discoveredTableNames);

    const missingRequired = REQUIRED_BUSINESS_TABLES.filter((t) => !discoveredSet.has(t));
    if (missingRequired.length > 0) {
      throw new BackupOperationError(
        `No se puede generar una copia completa: faltan tablas obligatorias en PostgreSQL (${missingRequired.join(', ')}).`,
        500,
        { missingTables: missingRequired }
      );
    }

    const extraDiscoveredTables = discoveredTableNames.filter(
      (t) => !REQUIRED_BUSINESS_TABLE_SET.has(t) && !SYSTEM_INTERNAL_TABLE_SET.has(t)
    );

    const exportedTableOrder: string[] = [...REQUIRED_BUSINESS_TABLES, ...extraDiscoveredTables];

    const colsRes = await client.query(
      `SELECT table_name, column_name, data_type, udt_name, is_nullable, ordinal_position
       FROM information_schema.columns
       WHERE table_schema = 'public'
       ORDER BY table_name ASC, ordinal_position ASC`
    );

    const columnsByTable = new Map<string, ExportedColumnSchema[]>();
    for (const r of colsRes?.rows || []) {
      const tName = String(r.table_name);
      if (!columnsByTable.has(tName)) {
        columnsByTable.set(tName, []);
      }
      columnsByTable.get(tName)!.push({
        name: String(r.column_name),
        dataType: String(r.data_type || 'text').toLowerCase(),
        udtName: String(r.udt_name || 'text').toLowerCase(),
        isNullable: String(r.is_nullable || 'YES').toUpperCase() === 'YES'
      });
    }

    const tableInventory: Record<string, TableInventoryEntry> = {};
    const tables: Record<string, Record<string, any>[]> = {};
    let totalRecords = 0;

    for (const tableName of exportedTableOrder) {
      const cols = columnsByTable.get(tableName);
      if (!cols || cols.length === 0) {
        throw new BackupOperationError(
          `No se encontraron columnas en information_schema para la tabla "${tableName}".`,
          500,
          { failedTable: tableName }
        );
      }

      const quotedTable = quoteIdent(tableName);
      const hasIdCol = cols.some((c) => c.name === 'id');
      const hasAlumnoIdCol = cols.some((c) => c.name === 'alumno_id');
      const orderClause = hasIdCol ? ' ORDER BY "id" ASC' : hasAlumnoIdCol ? ' ORDER BY "alumno_id" ASC' : '';

      let rowResult: pg.QueryResult<any>;
      try {
        rowResult = await client.query(`SELECT * FROM ${quotedTable}${orderClause}`);
      } catch (readErr: any) {
        throw new BackupOperationError(
          `Error leyendo la tabla "${tableName}" desde PostgreSQL: ${readErr?.message || String(readErr)}`,
          500,
          { failedTable: tableName }
        );
      }

      if (!rowResult || !Array.isArray(rowResult.rows)) {
        throw new BackupOperationError(
          `Respuesta inesperada al leer la tabla "${tableName}" desde PostgreSQL.`,
          500,
          { failedTable: tableName }
        );
      }

      const normalizedRows = rowResult.rows.map((rawRow) => {
        const out: Record<string, any> = {};
        for (const col of cols) {
          out[col.name] = serializePgValue(rawRow[col.name], col);
        }
        // Preservar cualquier campo adicional inesperado devuelto por SELECT *
        for (const key of Object.keys(rawRow)) {
          if (!Object.prototype.hasOwnProperty.call(out, key)) {
            out[key] = rawRow[key] instanceof Date ? rawRow[key].toISOString() : rawRow[key];
          }
        }
        return out;
      });

      const tableChecksum = computeSha256(canonicalStringify(normalizedRows));
      tableInventory[tableName] = {
        exported: true,
        rowCount: normalizedRows.length,
        columns: cols,
        checksumSha256: tableChecksum
      };
      tables[tableName] = normalizedRows;
      totalRecords += normalizedRows.length;
    }

    await client.query('COMMIT');
    inTx = false;

    const payloadChecksumSha256 = computeSha256(
      canonicalStringify(exportedTableOrder.map((tableName) => [tableName, tables[tableName]]))
    );
    const now = options?.now || new Date();

    const backup: FullSupabaseBackupV2 = {
      format: BACKUP_FORMAT_V2,
      version: BACKUP_VERSION_V2,
      application: 'ContaLab',
      generatedAt: now.toISOString(),
      source: {
        engine: 'postgresql',
        isolationLevel: 'REPEATABLE READ READ ONLY',
        database: databaseName,
        schema: schemaName,
        ...(options?.dbUrlMasked ? { dbUrlMasked: options.dbUrlMasked } : {})
      },
      manifest: {
        totalTables: exportedTableOrder.length,
        totalRecords,
        requiredBusinessTables: [...REQUIRED_BUSINESS_TABLES],
        extraDiscoveredTables,
        exportedTableOrder,
        excludedInternalTables: SYSTEM_INTERNAL_TABLES.map((t) => ({
          table: t.table,
          presentInDatabase: discoveredSet.has(t.table),
          reason: t.reason
        })),
        tableInventory,
        payloadChecksumSha256
      },
      tables
    };

    return {
      backup,
      filename: formatBackupTimestampFilename(now)
    };
  } catch (err) {
    if (inTx) {
      await client.query('ROLLBACK').catch(() => {});
    }
    throw err;
  } finally {
    client.release();
  }
}

export function extractBackupPayloadFromRequestBody(rawBody: unknown): unknown {
  if (isPlainObject(rawBody) && 'backup' in rawBody && !('tables' in rawBody) && !('users' in rawBody)) {
    return rawBody.backup;
  }
  return rawBody;
}

/**
 * Inspecciona y valida un JSON de copia de seguridad (sin escribir en BD).
 * Distingue claramente copias completas v2 de copias antiguas incompletas legacy.
 */
export function inspectAndValidateBackup(rawPayload: unknown): BackupInspectionSummary {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!isPlainObject(rawPayload)) {
    return {
      valid: false,
      format: 'invalid',
      version: null,
      isCompleteSupabaseBackup: false,
      generatedAt: null,
      totalTables: 0,
      totalRecords: 0,
      tables: [],
      excludedInternalTables: [],
      checksumVerified: null,
      warnings: [],
      errors: ['El archivo no contiene un objeto JSON válido de copia de seguridad.']
    };
  }

  const looksLikeV2 =
    rawPayload.format === BACKUP_FORMAT_V2 ||
    rawPayload.version === BACKUP_VERSION_V2 ||
    'tables' in rawPayload ||
    'manifest' in rawPayload;

  if (looksLikeV2) {
    if (rawPayload.format !== BACKUP_FORMAT_V2) {
      errors.push(`Formato de copia no compatible o desconocido: "${String(rawPayload.format || '')}".`);
    }
    if (rawPayload.version !== BACKUP_VERSION_V2) {
      errors.push(`Versión de copia no soportada: "${String(rawPayload.version ?? '')}". Se esperaba la versión ${BACKUP_VERSION_V2}.`);
    }
    if (!isPlainObject(rawPayload.tables)) {
      errors.push('La copia de seguridad v2 no incluye el diccionario obligatorio "tables".');
    }
    if (!isPlainObject(rawPayload.manifest) || !isPlainObject(rawPayload.manifest.tableInventory)) {
      errors.push('La copia de seguridad v2 no incluye el manifiesto de inventario ("manifest.tableInventory").');
    }

    if (errors.length > 0) {
      return {
        valid: false,
        format: 'invalid',
        version: typeof rawPayload.version === 'number' ? rawPayload.version : null,
        isCompleteSupabaseBackup: false,
        generatedAt: typeof rawPayload.generatedAt === 'string' ? rawPayload.generatedAt : null,
        totalTables: 0,
        totalRecords: 0,
        tables: [],
        excludedInternalTables: [],
        checksumVerified: false,
        warnings,
        errors
      };
    }

    const tablesObj = rawPayload.tables as Record<string, unknown>;
    const manifestObj = rawPayload.manifest as Record<string, any>;
    const inventoryObj = manifestObj.tableInventory as Record<string, any>;

    const tableNames = Object.keys(tablesObj);
    for (const tName of tableNames) {
      if (!VALID_PG_IDENT_REGEX.test(tName)) {
        errors.push(`Nombre de tabla inválido en la copia: "${tName}".`);
      }
      if (SYSTEM_INTERNAL_TABLE_SET.has(tName)) {
        errors.push(`La tabla técnica interna "${tName}" no debe restaurarse como datos de negocio.`);
      }
    }

    for (const reqTable of REQUIRED_BUSINESS_TABLES) {
      if (!Object.prototype.hasOwnProperty.call(tablesObj, reqTable)) {
        errors.push(`Falta la tabla obligatoria "${reqTable}" en la copia de seguridad.`);
      } else if (!Array.isArray(tablesObj[reqTable])) {
        errors.push(`La tabla "${reqTable}" no contiene un array válido de registros.`);
      }
    }

    let totalRecords = 0;
    const summaryTables: Array<{ table: string; rowCount: number; exported: boolean }> = [];
    let perTableChecksumsValid = true;

    for (const tName of tableNames) {
      const rows = tablesObj[tName];
      if (!Array.isArray(rows)) {
        errors.push(`La tabla "${tName}" no es un array de registros.`);
        continue;
      }
      for (let i = 0; i < rows.length; i++) {
        if (!isPlainObject(rows[i])) {
          errors.push(`Registro #${i + 1} de la tabla "${tName}" tiene un formato inválido (se esperaba objeto).`);
          break;
        }
      }

      const invEntry = inventoryObj[tName];
      if (!isPlainObject(invEntry) || invEntry.exported !== true) {
        errors.push(`El inventario no acredita la exportación válida de la tabla "${tName}".`);
      } else {
        if (typeof invEntry.rowCount !== 'number' || invEntry.rowCount !== rows.length) {
          errors.push(
            `Desajuste de conteo en "${tName}": el manifiesto indica ${invEntry.rowCount}, pero hay ${rows.length} registros.`
          );
        }
        if (typeof invEntry.checksumSha256 === 'string') {
          const actualTableSha = computeSha256(canonicalStringify(rows));
          if (actualTableSha !== invEntry.checksumSha256) {
            perTableChecksumsValid = false;
            errors.push(`El checksum SHA-256 de la tabla "${tName}" no coincide (datos alterados o corruptos).`);
          }
        }
      }

      totalRecords += rows.length;
      summaryTables.push({
        table: tName,
        rowCount: rows.length,
        exported: isPlainObject(invEntry) ? invEntry.exported === true : false
      });
    }

    const orderedKeys: string[] = Array.isArray(manifestObj.exportedTableOrder)
      ? manifestObj.exportedTableOrder.map(String)
      : tableNames;

    const orderedSet = new Set(orderedKeys);
    if (orderedKeys.length !== tableNames.length || tableNames.some((t) => !orderedSet.has(t))) {
      errors.push('El orden declarado de tablas en "manifest.exportedTableOrder" no coincide con "tables".');
    }

    let checksumVerified = false;
    if (typeof manifestObj.payloadChecksumSha256 !== 'string' || !manifestObj.payloadChecksumSha256) {
      errors.push('Falta la firma de integridad global SHA-256 en el manifiesto.');
    } else if (errors.length === 0) {
      const actualPayloadSha = computeSha256(
        canonicalStringify(orderedKeys.map((tName) => [tName, tablesObj[tName]]))
      );
      if (actualPayloadSha !== manifestObj.payloadChecksumSha256) {
        errors.push('La firma de integridad global SHA-256 de la copia no coincide. El archivo está corrupto o modificado.');
      } else {
        checksumVerified = perTableChecksumsValid;
      }
    }

    const excludedInternalTables = Array.isArray(manifestObj.excludedInternalTables)
      ? manifestObj.excludedInternalTables.map((e: any) => String(e?.table || e))
      : SYSTEM_INTERNAL_TABLES.map((t) => t.table);

    return {
      valid: errors.length === 0,
      format: errors.length === 0 ? 'contalab-supabase-full' : 'invalid',
      version: BACKUP_VERSION_V2,
      isCompleteSupabaseBackup: errors.length === 0,
      generatedAt: typeof rawPayload.generatedAt === 'string' ? rawPayload.generatedAt : null,
      totalTables: summaryTables.length,
      totalRecords,
      tables: summaryTables,
      excludedInternalTables,
      checksumVerified,
      warnings,
      errors
    };
  }

  // Formato antiguo (legacy db.json / egobey_backup.json)
  if (
    Array.isArray(rawPayload.users) &&
    Array.isArray(rawPayload.transfers) &&
    Array.isArray(rawPayload.systemLogs)
  ) {
    const users = rawPayload.users as any[];
    const transfers = rawPayload.transfers as any[];

    for (let i = 0; i < users.length; i++) {
      const u = users[i];
      if (!isPlainObject(u)) {
        errors.push(`Usuario #${i + 1} en copia legacy no es un objeto válido.`);
        break;
      }
      if (!u.id || typeof u.id !== 'string') {
        errors.push(`Usuario #${i + 1} en copia legacy carece de "id" válido.`);
        break;
      }
      if (!u.name || typeof u.name !== 'string') {
        errors.push(`Usuario "${u.id}" en copia legacy carece de "name" válido.`);
        break;
      }
      if (!u.username || typeof u.username !== 'string') {
        errors.push(`Usuario "${u.id}" en copia legacy carece de "username" válido.`);
        break;
      }
      if (u.password === undefined || u.password === null || typeof u.password !== 'string' || !u.password) {
        errors.push(`Usuario "${u.id}" en copia legacy no incluye contraseña original (no se inventarán credenciales).`);
        break;
      }
      if (u.balance === undefined || u.balance === null || Number.isNaN(Number(u.balance))) {
        errors.push(`Usuario "${u.id}" en copia legacy no incluye saldo numérico válido.`);
        break;
      }
      if (u.role !== 'teacher' && u.role !== 'student') {
        errors.push(`Usuario "${u.id}" en copia legacy tiene un rol desconocido: "${String(u.role)}".`);
        break;
      }
    }

    for (let i = 0; i < transfers.length; i++) {
      const tx = transfers[i];
      if (!isPlainObject(tx) || !tx.id || !tx.senderId || !tx.receiverId || Number.isNaN(Number(tx.amount))) {
        errors.push(`Transferencia #${i + 1} en copia legacy no contiene la estructura mínima válida.`);
        break;
      }
    }

    const legacyCollections: Array<{ table: string; rowCount: number; exported: boolean; isLegacyPartial: boolean }> = [
      { table: 'cuentas (users legacy)', rowCount: users.length, exported: true, isLegacyPartial: true },
      { table: 'movimientos (transfers legacy)', rowCount: transfers.length * 2, exported: true, isLegacyPartial: true }
    ];
    let totalLegacyRecords = users.length + transfers.length * 2;

    if (Array.isArray(rawPayload.properties)) {
      legacyCollections.push({
        table: 'inmuebles (properties legacy)',
        rowCount: rawPayload.properties.length,
        exported: true,
        isLegacyPartial: true
      });
      totalLegacyRecords += rawPayload.properties.length;
    }
    if (Array.isArray(rawPayload.rawMaterialAnnouncements)) {
      legacyCollections.push({
        table: 'anuncios_materia_prima (legacy)',
        rowCount: rawPayload.rawMaterialAnnouncements.length,
        exported: true,
        isLegacyPartial: true
      });
      totalLegacyRecords += rawPayload.rawMaterialAnnouncements.length;
    }
    if (Array.isArray(rawPayload.loans)) {
      legacyCollections.push({
        table: 'prestamos (loans legacy)',
        rowCount: rawPayload.loans.length,
        exported: true,
        isLegacyPartial: true
      });
      totalLegacyRecords += rawPayload.loans.length;
    }

    warnings.push(
      'ATENCIÓN: Copia en formato antiguo (legacy db.json). NO contiene una exportación completa de las 28 tablas de Supabase ni firma de integridad SHA-256.'
    );
    warnings.push(
      'Al restaurar una copia legacy se limpiarán las tablas actuales de PostgreSQL y solo se reconstruirán cuentas, movimientos e inmuebles/anuncios/préstamos incluidos en el archivo antiguo.'
    );

    const generatedAtGuess =
      typeof rawPayload.generatedAt === 'string'
        ? rawPayload.generatedAt
        : (typeof rawPayload.systemLogs?.[0]?.timestamp === 'string' ? rawPayload.systemLogs[0].timestamp : null);

    return {
      valid: errors.length === 0,
      format: errors.length === 0 ? 'legacy_incomplete' : 'invalid',
      version: 1,
      isCompleteSupabaseBackup: false,
      generatedAt: generatedAtGuess,
      totalTables: legacyCollections.length,
      totalRecords: totalLegacyRecords,
      tables: legacyCollections,
      excludedInternalTables: [],
      checksumVerified: null,
      warnings,
      errors
    };
  }

  return {
    valid: false,
    format: 'invalid',
    version: typeof rawPayload.version === 'number' ? rawPayload.version : null,
    isCompleteSupabaseBackup: false,
    generatedAt: typeof rawPayload.generatedAt === 'string' ? rawPayload.generatedAt : null,
    totalTables: 0,
    totalRecords: 0,
    tables: [],
    excludedInternalTables: [],
    checksumVerified: null,
    warnings: [],
    errors: [
      'Formato de copia de seguridad no reconocido o incompleto. Se requiere una copia completa de Supabase (v2) o una copia legacy válida.'
    ]
  };
}

async function fetchLiveSchemaInTx(client: pg.PoolClient): Promise<{
  tableSet: Set<string>;
  columnsByTable: Map<string, Map<string, ExportedColumnSchema>>;
  orderedColumnsByTable: Map<string, ExportedColumnSchema[]>;
}> {
  const tablesRes = await client.query(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
     ORDER BY table_name ASC`
  );
  const tableSet = new Set<string>((tablesRes?.rows || []).map((r: any) => String(r.table_name)));

  const colsRes = await client.query(
    `SELECT table_name, column_name, data_type, udt_name, is_nullable, ordinal_position
     FROM information_schema.columns
     WHERE table_schema = 'public'
     ORDER BY table_name ASC, ordinal_position ASC`
  );

  const columnsByTable = new Map<string, Map<string, ExportedColumnSchema>>();
  const orderedColumnsByTable = new Map<string, ExportedColumnSchema[]>();

  for (const r of colsRes?.rows || []) {
    const tName = String(r.table_name);
    const col: ExportedColumnSchema = {
      name: String(r.column_name),
      dataType: String(r.data_type || 'text').toLowerCase(),
      udtName: String(r.udt_name || 'text').toLowerCase(),
      isNullable: String(r.is_nullable || 'YES').toUpperCase() === 'YES'
    };
    if (!columnsByTable.has(tName)) {
      columnsByTable.set(tName, new Map());
      orderedColumnsByTable.set(tName, []);
    }
    columnsByTable.get(tName)!.set(col.name, col);
    orderedColumnsByTable.get(tName)!.push(col);
  }

  return { tableSet, columnsByTable, orderedColumnsByTable };
}

async function batchInsertTableRows(
  client: pg.PoolClient,
  tableName: string,
  rows: Record<string, any>[],
  liveColMap: Map<string, ExportedColumnSchema>,
  orderedLiveCols: ExportedColumnSchema[]
): Promise<void> {
  if (rows.length === 0) return;

  const quotedTable = quoteIdent(tableName);

  // Agrupamos por firma exacta de columnas presentes para evitar inventar valores
  // y permitir inserciones por lotes rápidas y seguras dentro de la transacción.
  const groups: Array<{ colNames: string[]; rows: Record<string, any>[] }> = [];
  for (const row of rows) {
    const presentSet = new Set(Object.keys(row));
    const colNames = orderedLiveCols.filter((c) => presentSet.has(c.name)).map((c) => c.name);
    // Detectar columnas desconocidas (ya validadas previamente, doble salvaguarda)
    for (const key of Object.keys(row)) {
      if (!liveColMap.has(key)) {
        throw new BackupOperationError(
          `Columna desconocida o incompatible "${key}" en la tabla "${tableName}".`,
          400
        );
      }
    }
    if (colNames.length === 0) {
      throw new BackupOperationError(`Registro vacío sin columnas válidas en la tabla "${tableName}".`, 400);
    }

    const lastGroup = groups[groups.length - 1];
    if (
      lastGroup &&
      lastGroup.colNames.length === colNames.length &&
      lastGroup.colNames.every((c, idx) => c === colNames[idx])
    ) {
      lastGroup.rows.push(row);
    } else {
      groups.push({ colNames, rows: [row] });
    }
  }

  for (const group of groups) {
    const colCount = group.colNames.length;
    const chunkSize = Math.max(1, Math.min(50, Math.floor(60000 / Math.max(1, colCount))));
    const quotedCols = group.colNames.map((c) => quoteIdent(c)).join(', ');

    for (let offset = 0; offset < group.rows.length; offset += chunkSize) {
      const chunk = group.rows.slice(offset, offset + chunkSize);
      const values: any[] = [];
      const rowPlaceholders: string[] = [];

      for (const row of chunk) {
        const placeholders: string[] = [];
        for (const colName of group.colNames) {
          const colMeta = liveColMap.get(colName)!;
          values.push(deserializePgParam(row[colName], colMeta));
          placeholders.push(`$${values.length}`);
        }
        rowPlaceholders.push(`(${placeholders.join(', ')})`);
      }

      const sql = `INSERT INTO ${quotedTable} (${quotedCols}) VALUES ${rowPlaceholders.join(', ')}`;
      await client.query(sql, values);
    }
  }
}

/**
 * Restaura de forma atómica y verificada una copia de seguridad en PostgreSQL/Supabase.
 * - Transacción única + bloqueo exclusivo pg_advisory_xact_lock(987654321).
 * - Cualquier error produce ROLLBACK completo sin dejar estado parcial.
 * - Verifica los conteos insertados antes de COMMIT.
 */
export async function restoreBackupToSupabase(
  pool: pg.Pool | null,
  rawBody: unknown
): Promise<RestoreExecutionResult> {
  if (!pool) {
    throw new BackupOperationError(
      'No hay conexión activa a PostgreSQL / Supabase. No se puede restaurar la base de datos.',
      503
    );
  }

  const payload = extractBackupPayloadFromRequestBody(rawBody);
  const inspection = inspectAndValidateBackup(payload);

  if (!inspection.valid || inspection.format === 'invalid') {
    throw new BackupOperationError(
      inspection.errors[0] || 'La copia de seguridad no es válida.',
      400,
      { errors: inspection.errors, warnings: inspection.warnings }
    );
  }

  const client = await pool.connect();
  let inTx = false;

  try {
    await client.query('BEGIN');
    inTx = true;
    await client.query('SELECT pg_advisory_xact_lock(987654321)');

    const { tableSet: liveTables, columnsByTable, orderedColumnsByTable } = await fetchLiveSchemaInTx(client);

    const missingRequiredInLive = REQUIRED_BUSINESS_TABLES.filter((t) => !liveTables.has(t));
    if (missingRequiredInLive.length > 0) {
      throw new BackupOperationError(
        `Faltan tablas obligatorias en la base de datos de destino: ${missingRequiredInLive.join(', ')}.`,
        500,
        { missingTables: missingRequiredInLive }
      );
    }

    if (inspection.format === 'contalab-supabase-full') {
      const backup = payload as FullSupabaseBackupV2;
      const backupTableNames = Object.keys(backup.tables);

      // Rechazar tablas desconocidas o incompatibles respecto al esquema real
      const unknownTables = backupTableNames.filter(
        (t) => !liveTables.has(t) || SYSTEM_INTERNAL_TABLE_SET.has(t)
      );
      if (unknownTables.length > 0) {
        throw new BackupOperationError(
          `La copia contiene tablas desconocidas o incompatibles con la base de datos actual: ${unknownTables.join(', ')}.`,
          400,
          { unknownTables }
        );
      }

      // Verificar compatibilidad de columnas antes de borrar nada
      for (const tableName of backupTableNames) {
        const liveCols = columnsByTable.get(tableName);
        if (!liveCols || liveCols.size === 0) {
          throw new BackupOperationError(`La tabla "${tableName}" no tiene columnas definidas en destino.`, 500);
        }
        const rows = backup.tables[tableName];
        for (let idx = 0; idx < rows.length; idx++) {
          for (const key of Object.keys(rows[idx])) {
            if (!liveCols.has(key)) {
              throw new BackupOperationError(
                `Columna incompatible "${key}" en tabla "${tableName}" (fila ${idx + 1}).`,
                400
              );
            }
          }
        }
      }

      // Orden de borrado: extras primero, luego tablas de negocio en orden inverso de dependencias
      const extraTables = backupTableNames.filter((t) => !REQUIRED_BUSINESS_TABLE_SET.has(t));
      const deleteOrder = [...extraTables, ...[...REQUIRED_BUSINESS_TABLES].reverse()];
      for (const tableName of deleteOrder) {
        await client.query(`DELETE FROM ${quoteIdent(tableName)}`);
      }
      if (liveTables.has('operaciones_idempotencia')) {
        await client.query('DELETE FROM "operaciones_idempotencia"');
      }

      // Orden de inserción: tablas de negocio en orden topológico, luego extras
      const manifestOrder = Array.isArray(backup.manifest?.exportedTableOrder)
        ? backup.manifest.exportedTableOrder.filter((t) => Object.prototype.hasOwnProperty.call(backup.tables, t))
        : [];
      const orderedSet = new Set(manifestOrder);
      const insertOrder = [
        ...REQUIRED_BUSINESS_TABLES,
        ...manifestOrder.filter((t) => !REQUIRED_BUSINESS_TABLE_SET.has(t)),
        ...backupTableNames.filter((t) => !REQUIRED_BUSINESS_TABLE_SET.has(t) && !orderedSet.has(t))
      ];

      const restoredCounts: Record<string, number> = {};
      for (const tableName of insertOrder) {
        const rows = backup.tables[tableName] || [];
        await batchInsertTableRows(
          client,
          tableName,
          rows,
          columnsByTable.get(tableName)!,
          orderedColumnsByTable.get(tableName)!
        );
        restoredCounts[tableName] = rows.length;
      }

      // Verificación post-restauración dentro de la misma transacción antes del COMMIT
      const verifiedCounts: Record<string, number> = {};
      let totalRecordsRestored = 0;
      for (const tableName of insertOrder) {
        const countRes = await client.query(`SELECT COUNT(*)::int AS cnt FROM ${quoteIdent(tableName)}`);
        const actualCount = Number(countRes?.rows?.[0]?.cnt ?? -1);
        const expectedCount = (backup.tables[tableName] || []).length;
        if (actualCount !== expectedCount) {
          throw new BackupOperationError(
            `Error de verificación post-restauración en "${tableName}": esperados ${expectedCount} registros, encontrados ${actualCount}.`,
            500
          );
        }
        verifiedCounts[tableName] = actualCount;
        totalRecordsRestored += actualCount;
      }

      await client.query('COMMIT');
      inTx = false;

      const cuentasRows = backup.tables.cuentas || [];
      const hasTeacher = cuentasRows.some(
        (c) => String(c.role || '').toLowerCase() === 'teacher' || c.id === 'profesor-1' || c.usuario === 'pupdaniel'
      );

      return {
        success: true,
        format: 'contalab-supabase-full',
        version: BACKUP_VERSION_V2,
        isCompleteSupabaseBackup: true,
        message: `Copia de seguridad completa de Supabase restaurada y verificada (${insertOrder.length} tablas, ${totalRecordsRestored} registros).`,
        totalTablesRestored: insertOrder.length,
        totalRecordsRestored,
        restoredCounts,
        verifiedCounts,
        warnings: [],
        hasTeacherAccountInRestoredData: hasTeacher,
        cuentasCount: cuentasRows.length
      };
    }

    // Caso legacy_incomplete: mantener compatibilidad explícitamente etiquetada sin inventar datos
    const legacy = payload as Record<string, any>;

    for (const tableName of [...REQUIRED_BUSINESS_TABLES].reverse()) {
      await client.query(`DELETE FROM ${quoteIdent(tableName)}`);
    }
    if (liveTables.has('operaciones_idempotencia')) {
      await client.query('DELETE FROM "operaciones_idempotencia"');
    }

    let restoredMovements = 0;
    let restoredProperties = 0;
    let restoredAnnouncements = 0;
    let restoredLoans = 0;

    for (const u of legacy.users) {
      await client.query(
        `INSERT INTO cuentas (id, alumno, saldo, usuario, password, account_number, role, level)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          String(u.id),
          String(u.name),
          Number(u.balance),
          String(u.username),
          String(u.password),
          u.accountNumber !== undefined && u.accountNumber !== null ? String(u.accountNumber) : null,
          String(u.role),
          u.level !== undefined && u.level !== null ? Number(u.level) : null
        ]
      );
    }

    for (const tx of legacy.transfers) {
      const txTime = tx.timestamp || tx.date || tx.fecha;
      if (!txTime) {
        throw new BackupOperationError(
          `La transferencia "${String(tx.id)}" de la copia legacy no tiene fecha original.`,
          400
        );
      }
      await client.query(
        `INSERT INTO movimientos (id, cuenta_id, tipo, importe, fecha, concepto, sender_id, sender_name, sender_account, receiver_id, receiver_name, receiver_account)
         VALUES ($1, $2, 'TRANSFER_OUT', $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          `${String(tx.id)}-out`,
          String(tx.senderId),
          Number(tx.amount),
          txTime,
          tx.concept ?? null,
          String(tx.senderId),
          tx.senderName ?? null,
          tx.senderAccount ?? null,
          String(tx.receiverId),
          tx.receiverName ?? null,
          tx.receiverAccount ?? null
        ]
      );
      await client.query(
        `INSERT INTO movimientos (id, cuenta_id, tipo, importe, fecha, concepto, sender_id, sender_name, sender_account, receiver_id, receiver_name, receiver_account)
         VALUES ($1, $2, 'TRANSFER_IN', $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          `${String(tx.id)}-in`,
          String(tx.receiverId),
          Number(tx.amount),
          txTime,
          tx.concept ?? null,
          String(tx.senderId),
          tx.senderName ?? null,
          tx.senderAccount ?? null,
          String(tx.receiverId),
          tx.receiverName ?? null,
          tx.receiverAccount ?? null
        ]
      );
      restoredMovements += 2;
    }

    if (Array.isArray(legacy.properties)) {
      for (const p of legacy.properties) {
        if (
          !isPlainObject(p) ||
          !p.id ||
          !p.title ||
          !p.type ||
          !p.operation ||
          p.surfaceM2 === undefined ||
          p.price === undefined ||
          p.pricePerM2 === undefined ||
          p.landPercentage === undefined
        ) {
          throw new BackupOperationError(
            `El inmueble "${String(p?.id || '?')}" en la copia legacy no tiene los campos obligatorios de Supabase.`,
            400
          );
        }
        await client.query(
          `INSERT INTO inmuebles (id, titulo, tipo, operacion, superficie_m2, precio, precio_m2, porcentaje_suelo, comunidad, municipio, direccion, imagen_url, estado, propietario_id, propietario_nombre, config_pago_aplazado, fecha_creacion)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
          [
            String(p.id),
            String(p.title),
            String(p.type),
            String(p.operation),
            Number(p.surfaceM2),
            Number(p.price),
            Number(p.pricePerM2),
            Number(p.landPercentage),
            p.community ?? null,
            p.municipality ?? null,
            p.address ?? null,
            p.imageUrl ?? null,
            p.status ? String(p.status) : 'available',
            p.ownerId ?? null,
            p.ownerName ?? null,
            p.deferredPaymentConfig ? JSON.stringify(p.deferredPaymentConfig) : null,
            p.createdTimestamp ?? null
          ]
        );
        restoredProperties++;
      }
    }

    if (Array.isArray(legacy.rawMaterialAnnouncements)) {
      for (const ann of legacy.rawMaterialAnnouncements) {
        if (!isPlainObject(ann) || !ann.id || !ann.materialType || !ann.title || ann.pricePerUnit === undefined) {
          throw new BackupOperationError(
            `El anuncio "${String(ann?.id || '?')}" en la copia legacy carece de campos obligatorios.`,
            400
          );
        }
        await client.query(
          `INSERT INTO anuncios_materia_prima (id, material_type, title, presentation, unit_weight_kg, is_pallet, price_per_unit, description, updated_at, duration_days, expiration_date, stock, active, seller_id, seller_name, seller_level, seller_location, seller_municipality, seller_province, is_des_tornillo, price_alert)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)`,
          [
            String(ann.id),
            String(ann.materialType),
            String(ann.title),
            ann.presentation ?? null,
            ann.unitWeightKg !== undefined ? Number(ann.unitWeightKg) : 1000,
            ann.isPallet !== undefined ? Boolean(ann.isPallet) : true,
            Number(ann.pricePerUnit),
            ann.description ?? null,
            ann.updatedAt ?? null,
            ann.durationDays !== undefined ? String(ann.durationDays) : null,
            ann.expirationDate ?? null,
            ann.stock !== undefined ? String(ann.stock) : null,
            ann.active !== undefined ? Boolean(ann.active) : true,
            ann.sellerId ?? null,
            ann.sellerName ?? null,
            ann.sellerLevel !== undefined && ann.sellerLevel !== null ? String(ann.sellerLevel) : null,
            ann.sellerLocation ?? null,
            ann.sellerMunicipality ?? null,
            ann.sellerProvince ?? null,
            Boolean(ann.isDesTornillo),
            ann.priceAlert ? JSON.stringify(ann.priceAlert) : null
          ]
        );
        restoredAnnouncements++;
      }
    }

    if (Array.isArray(legacy.loans)) {
      for (const loan of legacy.loans) {
        if (
          !isPlainObject(loan) ||
          !loan.id ||
          !loan.studentId ||
          !loan.studentName ||
          loan.requestedAmount === undefined ||
          loan.offeredAmount === undefined ||
          loan.termMonths === undefined ||
          loan.annualInterestRate === undefined
        ) {
          throw new BackupOperationError(
            `El préstamo "${String(loan?.id || '?')}" en la copia legacy carece de campos obligatorios.`,
            400
          );
        }
        await client.query(
          `INSERT INTO prestamos (id, alumno_id, alumno_nombre, alumno_cuenta, importe_solicitado, importe_ofrecido, importe_concedido, plazo_meses, tipo_interes, euribor, diferencial, comision_apertura, cuota_mensual, garantia_tipo, garantia_inmueble_id, garantia_inmueble_titulo, garantia_superficie_m2, garantia_valor_tasacion, estado, requiere_profesor, notas_profesor, fecha_creacion, fecha_aceptacion, tabla_amortizacion, modalidad, cuota_periodica)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26)`,
          [
            String(loan.id),
            String(loan.studentId),
            String(loan.studentName),
            loan.studentAccount ?? null,
            Number(loan.requestedAmount),
            Number(loan.offeredAmount),
            loan.approvedAmount !== undefined && loan.approvedAmount !== null ? Number(loan.approvedAmount) : null,
            Number(loan.termMonths),
            Number(loan.annualInterestRate),
            Number(loan.euriborRate ?? 0),
            Number(loan.spread ?? 0),
            Number(loan.openingFee ?? 0),
            Number(loan.monthlyPayment ?? 0),
            String(loan.collateral?.type || 'private_residence'),
            loan.collateral?.propertyId ?? null,
            loan.collateral?.propertyTitle ?? null,
            loan.collateral?.surfaceM2 !== undefined ? Number(loan.collateral.surfaceM2) : null,
            Number(loan.collateral?.appraisalValue ?? 0),
            String(loan.status),
            Boolean(loan.requiresTeacherApproval),
            loan.teacherNotes ?? null,
            loan.createdAt ?? null,
            loan.acceptedAt ?? null,
            loan.schedule ? JSON.stringify(loan.schedule) : null,
            loan.amortizationFrequency ?? 'monthly',
            loan.installmentPayment !== undefined ? Number(loan.installmentPayment) : null
          ]
        );
        restoredLoans++;
      }
    }

    const expectedLegacyCounts: Record<string, number> = {
      cuentas: legacy.users.length,
      movimientos: restoredMovements,
      inmuebles: restoredProperties,
      anuncios_materia_prima: restoredAnnouncements,
      prestamos: restoredLoans
    };

    const verifiedCounts: Record<string, number> = {};
    for (const [tName, expectedCount] of Object.entries(expectedLegacyCounts)) {
      const countRes = await client.query(`SELECT COUNT(*)::int AS cnt FROM ${quoteIdent(tName)}`);
      const actualCount = Number(countRes?.rows?.[0]?.cnt ?? -1);
      if (actualCount !== expectedCount) {
        throw new BackupOperationError(
          `Error verificando la restauración legacy en "${tName}": esperados ${expectedCount}, encontrados ${actualCount}.`,
          500
        );
      }
      verifiedCounts[tName] = actualCount;
    }

    await client.query('COMMIT');
    inTx = false;

    const totalRecordsRestored = Object.values(expectedLegacyCounts).reduce((acc, n) => acc + n, 0);
    const hasTeacher = legacy.users.some(
      (u: any) => u.role === 'teacher' || u.id === 'profesor-1' || u.username === 'pupdaniel'
    );

    return {
      success: true,
      format: 'legacy_incomplete',
      version: 1,
      isCompleteSupabaseBackup: false,
      message: `Copia antigua (formato legacy incompleto) restaurada en ${Object.keys(expectedLegacyCounts).length} tablas compatibles (${totalRecordsRestored} registros).`,
      totalTablesRestored: Object.keys(expectedLegacyCounts).length,
      totalRecordsRestored,
      restoredCounts: expectedLegacyCounts,
      verifiedCounts,
      warnings: inspection.warnings,
      hasTeacherAccountInRestoredData: hasTeacher,
      cuentasCount: legacy.users.length
    };
  } catch (err) {
    if (inTx) {
      await client.query('ROLLBACK').catch(() => {});
    }
    throw err;
  } finally {
    client.release();
  }
}
