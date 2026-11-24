export interface ClientBackupSummary {
  valid: boolean;
  format: 'contalab-supabase-full' | 'legacy_incomplete' | 'invalid';
  version: number | null;
  isCompleteSupabaseBackup: boolean;
  generatedAt: string | null;
  totalTables: number;
  totalRecords: number;
  tables: Array<{ table: string; rowCount: number; exported: boolean; isLegacyPartial?: boolean }>;
  excludedInternalTables: string[];
  hasChecksum: boolean;
  warnings: string[];
  errors: string[];
}

const REQUIRED_TABLES = [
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
];

function isPlainObject(val: unknown): val is Record<string, any> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

export function summarizeBackupForUI(rawPayload: unknown): ClientBackupSummary {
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
      hasChecksum: false,
      warnings: [],
      errors: ['El archivo seleccionado no es un objeto JSON válido.']
    };
  }

  const looksLikeV2 =
    rawPayload.format === 'contalab-supabase-full' ||
    rawPayload.version === 2 ||
    'tables' in rawPayload ||
    'manifest' in rawPayload;

  if (looksLikeV2) {
    if (rawPayload.format !== 'contalab-supabase-full') {
      errors.push(`Formato desconocido: "${String(rawPayload.format || '')}".`);
    }
    if (rawPayload.version !== 2) {
      errors.push(`Versión no soportada: "${String(rawPayload.version ?? '')}".`);
    }
    if (!isPlainObject(rawPayload.tables)) {
      errors.push('Falta el objeto "tables" en la copia.');
    }
    if (!isPlainObject(rawPayload.manifest) || !isPlainObject(rawPayload.manifest.tableInventory)) {
      errors.push('Falta el manifiesto "manifest.tableInventory" en la copia.');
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
        hasChecksum: false,
        warnings,
        errors
      };
    }

    const tablesObj = rawPayload.tables as Record<string, unknown>;
    const manifestObj = rawPayload.manifest as Record<string, any>;
    const inventoryObj = manifestObj.tableInventory as Record<string, any>;

    for (const reqTable of REQUIRED_TABLES) {
      if (!Array.isArray(tablesObj[reqTable])) {
        errors.push(`Falta la tabla obligatoria "${reqTable}".`);
      }
    }

    let totalRecords = 0;
    const summaryTables: Array<{ table: string; rowCount: number; exported: boolean }> = [];
    for (const tName of Object.keys(tablesObj)) {
      const rows = tablesObj[tName];
      if (!Array.isArray(rows)) {
        errors.push(`La tabla "${tName}" no tiene un array de registros.`);
        continue;
      }
      const inv = inventoryObj[tName];
      if (!isPlainObject(inv) || inv.exported !== true || inv.rowCount !== rows.length) {
        errors.push(`Desajuste de inventario en la tabla "${tName}".`);
      }
      totalRecords += rows.length;
      summaryTables.push({
        table: tName,
        rowCount: rows.length,
        exported: isPlainObject(inv) && inv.exported === true
      });
    }

    const excludedInternalTables = Array.isArray(manifestObj.excludedInternalTables)
      ? manifestObj.excludedInternalTables.map((e: any) => String(e?.table || e))
      : ['operaciones_idempotencia'];

    return {
      valid: errors.length === 0,
      format: errors.length === 0 ? 'contalab-supabase-full' : 'invalid',
      version: 2,
      isCompleteSupabaseBackup: errors.length === 0,
      generatedAt: typeof rawPayload.generatedAt === 'string' ? rawPayload.generatedAt : null,
      totalTables: summaryTables.length,
      totalRecords,
      tables: summaryTables,
      excludedInternalTables,
      hasChecksum: typeof manifestObj.payloadChecksumSha256 === 'string' && manifestObj.payloadChecksumSha256.length > 0,
      warnings,
      errors
    };
  }

  if (
    Array.isArray(rawPayload.users) &&
    Array.isArray(rawPayload.transfers) &&
    Array.isArray(rawPayload.systemLogs)
  ) {
    const legacyTables: Array<{ table: string; rowCount: number; exported: boolean; isLegacyPartial: boolean }> = [
      { table: 'cuentas (users legacy)', rowCount: rawPayload.users.length, exported: true, isLegacyPartial: true },
      { table: 'movimientos (transfers legacy)', rowCount: rawPayload.transfers.length * 2, exported: true, isLegacyPartial: true }
    ];
    let total = rawPayload.users.length + rawPayload.transfers.length * 2;
    if (Array.isArray(rawPayload.properties)) {
      legacyTables.push({ table: 'inmuebles (properties legacy)', rowCount: rawPayload.properties.length, exported: true, isLegacyPartial: true });
      total += rawPayload.properties.length;
    }
    if (Array.isArray(rawPayload.rawMaterialAnnouncements)) {
      legacyTables.push({ table: 'anuncios_materia_prima (legacy)', rowCount: rawPayload.rawMaterialAnnouncements.length, exported: true, isLegacyPartial: true });
      total += rawPayload.rawMaterialAnnouncements.length;
    }
    if (Array.isArray(rawPayload.loans)) {
      legacyTables.push({ table: 'prestamos (loans legacy)', rowCount: rawPayload.loans.length, exported: true, isLegacyPartial: true });
      total += rawPayload.loans.length;
    }

    warnings.push(
      'Copia antigua en formato legacy (incompleta): no incluye las 28 tablas completas de Supabase ni verificación SHA-256.'
    );
    warnings.push(
      'Al restaurar, los datos actuales de PostgreSQL serán reemplazados y solo se cargarán las tablas compatibles del formato antiguo.'
    );

    const generatedAtGuess =
      typeof rawPayload.generatedAt === 'string'
        ? rawPayload.generatedAt
        : (typeof rawPayload.systemLogs?.[0]?.timestamp === 'string' ? rawPayload.systemLogs[0].timestamp : null);

    return {
      valid: true,
      format: 'legacy_incomplete',
      version: 1,
      isCompleteSupabaseBackup: false,
      generatedAt: generatedAtGuess,
      totalTables: legacyTables.length,
      totalRecords: total,
      tables: legacyTables,
      excludedInternalTables: [],
      hasChecksum: false,
      warnings,
      errors
    };
  }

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
    hasChecksum: false,
    warnings: [],
    errors: ['Formato no reconocido: el archivo no corresponde a una copia válida de ContaLab.']
  };
}
