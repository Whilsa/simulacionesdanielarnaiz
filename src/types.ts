/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface User {
  id: string;
  name: string;
  username?: string;
  password?: string;
  role: 'student' | 'teacher';
  accountNumber: string;
  balance: number;
  initialBalance?: number;
  nifCif?: string;
  level?: 1 | 2 | 3;
  sessionToken?: string;
}

export interface Transfer {
  id: string;
  senderId: string;
  senderName: string;
  senderAccount: string;
  receiverId: string;
  receiverName: string;
  receiverAccount: string;
  amount: number;
  concept: string;
  timestamp: string;
  tipo?: string;
  type?: string;
}

export interface SystemLog {
  id: string;
  timestamp: string;
  action: string;
  details: string;
  studentId?: string;
  studentName?: string;
}

export type PropertyType = 'nave_industrial' | 'local_comercial' | 'oficina' | 'suelo_industrial' | 'almacen' | string;
export type OperationType = 'compra' | 'alquiler' | string;
export type LocationScope = string;

export interface DeferredPaymentConfig {
  downPaymentPercentage?: number;
  installmentsCount?: number;
  interestRate?: number;
  [key: string]: any;
}

export interface PropertyListing {
  id: string;
  title: string;
  type?: PropertyType;
  surfaceM2?: number;
  location?: string;
  imageUrl?: string;
  landPercentage?: number;
  buildingPercentage?: number;
  buyPrice?: number;
  rentPriceMonthly?: number;
  description?: string;
  isAvailable?: boolean;
  operation?: OperationType;
  ownerName?: string;
  ownerId?: string;
  status?: string;
  price?: number;
  pricePerM2?: number;
  community?: any;
  ivaRate?: number;
  address?: string;
  municipality?: string;
  deferredPaymentConfig?: DeferredPaymentConfig;
  [key: string]: any;
}

export interface PropertyAcquisition {
  id: string;
  propertyId: string;
  propertyTitle: string;
  type?: PropertyType;
  propertyType?: PropertyType;
  operation: OperationType;
  studentId: string;
  studentName: string;
  surfaceM2: number;
  location: string;
  imageUrl: string;
  landPercentage: number;
  basePrice: number;
  ivaAmount: number;
  totalPrice: number;
  purchaseDate: string;
  paymentMethod: 'contado' | 'aplazado_pagare' | 'aplazado_letra' | 'aplazado_cuotas' | string;
  monthlyRent?: number;
  nextRentDueDate?: string;
  depositPaid?: number;
  downPaymentPaid?: number;
  pendingBalance?: number;
  address?: string;
  municipality?: string;
  [key: string]: any;
}

export interface RentalInstallmentInvoice {
  id: string;
  invoiceNumber: string;
  obligationId: string;
  acquisitionId: string;
  propertyId?: string;
  propertyTitle: string;
  propertyLocation?: string;
  studentId: string;
  studentName: string;
  studentNifCif?: string;
  landlordId?: string;
  landlordName: string;
  landlordNifCif?: string;
  landlordAddress?: string;
  landlordIban?: string;
  installmentNumber: number;
  totalInstallments: number;
  periodMonth: number;
  periodYear: number;
  periodLabel: string;
  periodStartDate: string;
  periodEndDate: string;
  issueDate: string;
  paidDate: string;
  dueDate: string;
  baseAmount: number;
  ivaRate: number;
  ivaAmount: number;
  totalAmount: number;
  transferId?: string;
  paymentMethod: string;
  status: 'pagado' | string;
}

export interface PaymentObligation {
  id: string;
  acquisitionId: string;
  studentId: string;
  studentName: string;
  propertyTitle: string;
  type: 'pagare' | 'letra_cambio' | 'cuota_alquiler' | 'cuota_compra' | string;
  amount: number;
  dueDate: string;
  status: 'pendiente' | 'pagado' | 'vencido' | string;
  paidDate?: string;
  installmentNumber?: number;
  totalInstallments?: number;
  penaltyInterest?: number;
  totalOverdueAmount?: number;
  penaltyPaid?: boolean;
  penaltyPaidDate?: string;
  rentalInvoice?: RentalInstallmentInvoice;
}

export interface LoanCollateral {
  type: 'property' | 'private_residence' | string;
  propertyId?: string;
  propertyTitle?: string;
  surfaceM2: number;
  appraisalValue: number;
}

export interface MachineryLineOption {
  id: string;
  title?: string;
  label?: string;
  lathesCount?: number;
  capacityUnitsPerHour?: number;
  productionCapacityUnitsPerHour?: number;
  basePrice: number;
}

export type MachineryOption = MachineryLineOption;

export interface MachineryItem {
  id: string;
  title: string;
  subtitle?: string;
  category: 'metal_hierro' | 'plastico_montaje' | 'plastico_ensamblaje' | string;
  description: string;
  equipmentList?: string[];
  equipment?: string[];
  requiredSurfaceM2?: number;
  totalRequiredM2?: number;
  rawMaterialWarehouseM2?: number;
  finishedProductWarehouseM2?: number;
  productionFloorM2?: number;
  warehousesM2?: number;
  requiredStaff?: number;
  requiredPowerKW?: number;
  basePrice?: number;
  imageUrl?: string;
  options?: MachineryLineOption[];
  [key: string]: any;
}

export interface MachineryAcquisition {
  id: string;
  machineryId: string;
  lineTitle?: string;
  title?: string;
  optionTitle?: string;
  category: 'metal_hierro' | 'plastico_montaje' | 'plastico_ensamblaje' | string;
  studentId: string;
  studentName: string;
  basePrice: number;
  financedPrice?: number;
  deferredPrice?: number;
  ivaAmount: number;
  totalPrice: number;
  downPaymentPaid: number;
  pendingBalance: number;
  paymentMethod: 'contado' | 'aplazado_pagares' | string;
  installmentsCount?: number;
  installmentCount?: number;
  purchaseDate: string;
  assemblyDays?: number;
  assemblyEndDate?: string;
  assemblyFinishDate?: string;
  status: 'en_montaje' | 'operativa' | 'montaje' | string;
  installedAtNaveId?: string;
  installedAtNaveTitle?: string;
  installedNaveId?: string;
  installedNaveTitle?: string;
  installationNaveTitle?: string;
  requiredStaff?: number;
  requiredPowerKW?: number;
  powerKw?: number;
  lathesCount?: number;
  productionCapacityUnitsPerHour?: number;
  equipmentList?: string[];
  equipment?: string[];
  imageUrl?: string;
  relocationStatus?: 'desmontaje' | 'remontaje' | 'completed' | string;
  relocationTargetNaveId?: string;
  relocationTargetNaveTitle?: string;
  relocationStartDate?: string;
  relocationDisassemblyEndDate?: string;
  relocationReassemblyEndDate?: string;
  relocationInvoice?: RelocationInvoice;
  relocationInvoices?: RelocationInvoice[];
  [key: string]: any;
}

export interface RelocationInvoice {
  id?: string;
  invoiceNumber: string;
  issueDate: string;
  studentId: string;
  studentName?: string;
  companyName?: string;
  cifNif?: string;
  machineryId: string;
  machineryTitle: string;
  sourceNaveId?: string;
  sourceNaveTitle?: string;
  sourceLocation?: string;
  targetNaveId?: string;
  targetNaveTitle?: string;
  targetLocation?: string;
  distanceKm: number;
  disassemblyFee: number;
  reassemblyFee: number;
  transportFee: number;
  subtotal: number;
  ivaRate: number;
  ivaAmount: number;
  totalAmount: number;
  status: string;
  paymentMethod: string;
}

export interface AmortizationRow {
  period: number;
  dueDate: string;
  initialBalance?: number;
  payment: number;
  interest: number;
  principal: number;
  totalAmortized: number;
  pendingBalance: number;
  paid: boolean;
  paidDate?: string;
  isOverdue?: boolean;
  penaltyInterest?: number;
  penaltyPaid?: boolean;
  penaltyPaidDate?: string;
}

export interface UpcomingPaymentItem {
  id: string;
  sourceType: 'obligation' | 'loan' | string;
  type: 'pagare' | 'letra_cambio' | 'cuota_alquiler' | 'cuota_compra' | 'cuota_prestamo' | string;
  title: string;
  concept: string;
  dueDate: string;
  principalAmount: number;
  penaltyInterest: number;
  totalAmount: number;
  isOverdue: boolean;
  daysRemaining: number;
  installmentInfo?: string;
  loanId?: string;
}

export type DeferredPaymentCategory = 
  | 'promissory_note'
  | 'social_security'
  | 'tax_irpf'
  | 'electricity'
  | 'telecom'
  | 'machinery'
  | 'property_rent'
  | 'property_purchase'
  | 'loan'
  | 'commercial_order'
  | 'other';

export interface DeferredPaymentVerificationRecord {
  id: string;
  category: DeferredPaymentCategory;
  categoryLabel: string;
  title: string;
  concept: string;
  creditor: string;
  debtor: string;
  dueDate: string;
  principalAmount: number;
  regularInterestOrTax: number;
  penaltyInterest: number;
  totalAmount: number;
  status: 'verified_scheduled' | 'verified_paid' | 'verified_overdue' | 'in_collection' | 'discounted' | 'unpaid_returned';
  statusLabel: string;
  verificationCode: string;
  verificationStatus: 'ok' | 'warning' | 'error' | 'reconciled';
  verificationMessage: string;
  contractOrRefId?: string;
  installmentPeriod?: number;
  totalInstallments?: number;
  paymentMethod?: string;
  daysUntilDue: number;
  paidAt?: string;
  isCoveredByBalance: boolean;
  notes?: string;
}

export interface DeferredPaymentsAuditReport {
  studentId: string;
  studentName: string;
  companyName: string;
  currentBalance: number;
  verifiedAt: string;
  totalPendingAmount: number;
  totalScheduled30Days: number;
  totalOverdueAmount: number;
  totalPaidHistorical: number;
  recordsCount: number;
  systemIntegrityStatus: 'optimal' | 'attention_required' | 'critical';
  systemIntegrityMessage: string;
  categoriesSummary: {
    category: DeferredPaymentCategory;
    label: string;
    count: number;
    pendingAmount: number;
    paidAmount: number;
    overdueAmount: number;
    status: 'ok' | 'warning' | 'alert';
  }[];
  records: DeferredPaymentVerificationRecord[];
}

export type LoanStatus = 
  | 'offered'          
  | 'pending_teacher'  
  | 'teacher_offered'  
  | 'active'           
  | 'rejected'         
  | 'denied_teacher'   
  | 'paid_off'
  | string;

export interface LoanScheduleSummary {
  totalInstallments: number;
  paidInstallments: number;
  unpaidInstallments: number;
  unpaidAmountSum: number;
  unpaidPrincipalSum: number;
}

export interface BankLoan {
  id: string;
  studentId: string;
  studentName: string;
  studentAccount: string;
  requestedAmount: number;
  offeredAmount: number;
  approvedAmount?: number;
  termMonths: number;
  annualInterestRate: number;
  euriborRate: number;
  spread: number;
  openingFee: number;
  monthlyPayment: number;
  amortizationFrequency?: 'monthly' | 'annual';
  installmentPayment?: number;
  collateral: LoanCollateral;
  status: LoanStatus;
  requiresTeacherApproval: boolean;
  teacherNotes?: string;
  createdAt: string;
  acceptedAt?: string;
  schedule?: AmortizationRow[];
  scheduleSummary?: LoanScheduleSummary;
}

export type RawMaterialType = 'hierro' | 'metal' | 'plastico' | 'epoxi' | 'producto_final' | 'transporte' | 'combustible';

export interface PriceAlertFeedback {
  id: string;
  message: string;
  suggestedPrice?: number;
  timestamp: string;
  active: boolean;
  authorName?: string;
}

export interface RawMaterialAnnouncement {
  id: string;
  materialType: RawMaterialType;
  title: string;
  presentation: string;
  unitWeightKg: number;
  isPallet: boolean;
  pricePerUnit: number;
  description: string;
  updatedAt: string;
  durationDays?: number | 'indefinido';
  expirationDate?: string;
  stock?: number | 'ilimitado';
  active?: boolean;
  sellerId?: string;
  sellerName?: string;
  sellerLevel?: number | 'official';
  sellerLocation?: string;
  sellerMunicipality?: string;
  sellerProvince?: string;
  sellerOwnTransportVehicleType?: 'furgoneta' | 'camion' | null;
  sellerOwnTransportVehicleLabel?: string;
  isDesTornillo?: boolean;
  priceAlert?: PriceAlertFeedback;
}

export interface RawMaterialOrderItem {
  announcementId: string;
  materialType?: RawMaterialType;
  materialTitle?: string;
  title?: string;
  quantity: number;
  unitWeightKg?: number;
  totalKg?: number;
  basePrice?: number;
  unitPrice?: number;
  subtotal?: number;
  totalCost?: number;
}

export interface NegotiationHistoryEntry {
  id: string;
  authorId: string;
  authorName: string;
  timestamp: string;
  action: 'propuesta_inicial' | 'contraoferta' | 'aceptado' | 'rechazado';
  quantity: number;
  pricePerUnit: number;
  discountPercentage: number;
  insuranceFee: number;
  transportCost: number;
  distanceKm?: number;
  chargedPallets?: number;
  transportMethod: 'vendedor_envio' | 'comprador_recogida';
  totalAmount: number;
  note?: string;
}

export interface RawMaterialOrder {
  id: string;
  studentId: string;
  studentName: string;
  buyerLevel?: number;
  sellerId?: string;
  sellerName?: string;
  sellerLevel?: number | 'official';
  announcementId: string;
  materialType: RawMaterialType;
  materialTitle: string;
  quantity: number;
  unitWeightKg: number;
  totalKg: number;
  basePrice: number;
  taxableBase?: number;
  discountPercentage?: number;
  discountAmount?: number;
  insuranceFee?: number;
  insuranceCost?: number;
  hasInsurance?: boolean;
  ivaAmount: number;
  ivaRate?: number;
  transportCost: number;
  distanceKm?: number;
  chargedPallets?: number;
  transportMethod?: 'vendedor_envio' | 'comprador_recogida';
  totalAmount: number;
  needsTransport: boolean;
  deliveryAddress: string;
  pickupVehicleId?: string;
  status: 'pendiente' | 'en_negociacion' | 'aprobado' | 'en_transito' | 'entregado' | 'rechazado' | 'finalizado' | 'facturado';
  requestedAt: string;
  approvedAt?: string;
  shippedAt?: string;
  estimatedDeliveryAt?: string;
  deliveredAt?: string;
  invoicedAt?: string;
  invoiceNumber?: string;
  rejectionReason?: string;
  estimatedDeliveryDays?: number;
  items?: RawMaterialOrderItem[];
  lastTurnUserId?: string;
  negotiationHistory?: NegotiationHistoryEntry[];
  inventoryCredited?: boolean;
  destinationNaveId?: string;
  note?: string;
  isDirectMessageInvoice?: boolean;
  isChatInvoice?: boolean;
  source?: string;
  subtotalAmount?: number;
  vatRate?: number;
  vatAmount?: number;
  unitPrice?: number;
  paymentMethod?: 'contado' | 'pagare' | 'contado_transferencia' | 'plazo_transferencia' | 'plazo_pagare' | 'fraccionado' | string;
  paymentTermDays?: number | null;
  paymentDueDate?: string | null;
  sellerIban?: string | null;
  paymentTerms?: InvoicePaymentTerms | null;
  promissoryNoteNumber?: string;
  promissoryDueDate?: string;
  promissoryDaysTerm?: number;
}

export interface PromissoryNoteData {
  id?: string;
  obligationId?: string;
  promissoryNoteNumber: string; // e.g. "PAG-2026-8492"
  concept: string; // Operación origen / Factura vinculada
  amount: number;
  amountInWords: string;
  issueDate: string; // Fecha de libramiento/emisión
  issuePlace: string; // Lugar de emisión (ej. "Madrid")
  dueDate: string; // Fecha de vencimiento
  daysTerm?: number; // Plazo en días (30, 60, 90, 120...)
  orderType: 'no_a_la_orden' | 'a_la_orden'; // Cláusula cambiaria
  
  // Tomador / Beneficiario (Vendedor)
  beneficiaryId: string;
  beneficiaryName: string;
  beneficiaryNifCif?: string;
  beneficiaryLevel?: number | string;
  
  // Firmante / Librador / Deudor (Comprador)
  issuerId: string;
  issuerName: string;
  issuerNifCif?: string;
  issuerAddress?: string;
  issuerLevel?: number | string;
  
  // Domiciliación Bancaria
  bankName: string;
  bankIban: string;
  
  // Firma electrónica
  signatureTimestamp: string;
  signatureHash: string;
  status: 'pendiente' | 'descontado' | 'gestion_cobro' | 'pagado' | 'impagado' | 'anulado';
  paidAt?: string;
  paidTransferId?: string;
  collectRequested?: boolean;
  collectRequestedAt?: string;

  // Descuento bancario de pagarés
  isDiscounted?: boolean;
  discountedAt?: string;
  discountDays?: number;
  discountRate?: number; // 6% anual nominal
  discountInterest?: number; // Intereses descontados
  discountCommissionRate?: number; // 0.5% sobre nominal
  discountCommission?: number; // Importe de la comisión de apertura/descuento
  discountNetReceived?: number; // Líquido abonado en cuenta al vendedor
  discountTransferId?: string;

  // Gestión de cobro bancario
  isCollectionManagement?: boolean;
  collectionManagementAt?: string;
  collectionCommissionRate?: number; // 0.5% sobre nominal (mínimo 20 €)
  collectionCommission?: number;
  collectionTransferId?: string;
  collectionAutoCollectedAt?: string;
  collectionUnpaidFeeAmount?: number; // 40 € en caso de impago

  // Gestión al vencimiento
  maturityProcessed?: boolean;
  unpaidReturnedAt?: string;
  unpaidFeeRate?: number; // 1%
  unpaidFeeAmount?: number;
  unpaidNominalReimbursed?: number;
  unpaidTotalDebited?: number;
  unpaidReturnTransferId?: string;
  unpaidFeeTransferId?: string;
}

export type InvoicePaymentMode = 'single' | 'installments';

export type InvoicePaymentInstrument =
  | 'transferencia_bancaria'
  | 'pagare'
  | 'efectivo'
  | 'tarjeta'
  | 'domiciliacion'
  | 'cheque'
  | 'otro';

export type InvoicePaymentTiming =
  | {
      type: 'contado';
    }
  | {
      type: 'anticipado';
    }
  | {
      type: 'fecha_concreta';
      dueDate: string;
    }
  | {
      type: 'plazo_dias';
      days: number;
      reference: 'emission_date';
      referenceDate: string;
      dueDate: string;
    };

export interface InvoicePaymentInstallment {
  index: number;
  percentage: number;
  amount: number;
  method: InvoicePaymentInstrument;
  methodDetail?: string | null;
  sellerIban?: string | null;
  timing: InvoicePaymentTiming;
  note?: string | null;
}

export interface InvoicePaymentTerms {
  version: 2;
  mode: InvoicePaymentMode;
  daysReferencePolicy: 'natural_days_from_issue_date';
  issuedAt: string;
  installments: InvoicePaymentInstallment[];
}

export interface MarketMessage {
  id: string;
  chatId: string;
  senderId: string;
  senderName: string;
  recipientId: string;
  recipientName: string;
  content: string;
  timestamp: string;
  read?: boolean;
  type?: 'text' | 'invoice' | 'promissory_note';
  invoiceData?: {
    id?: string;
    orderId?: string;
    invoiceNumber: string;
    concept: string;
    items: Array<{
      title: string;
      quantity: number;
      unitPrice: number;
      subtotal: number;
    }>;
    itemsSubtotal?: number;
    taxableBase: number;
    discountAmount?: number;
    transportCost?: number;
    insuranceFee?: number;
    vatRate: number;
    vatAmount: number;
    totalAmount: number;
    issuedAt: string;
    sellerId: string;
    sellerName: string;
    sellerLevel?: number | string;
    buyerId: string;
    buyerName: string;
    buyerLevel?: number | string;
    deliveryAddress?: string;
    paymentMethod?: 'contado_transferencia' | 'plazo_transferencia' | 'plazo_pagare' | 'fraccionado' | string;
    paymentTermDays?: number | null;
    paymentDueDate?: string | null;
    sellerIban?: string | null;
    paymentTerms?: InvoicePaymentTerms | null;
    status?: 'facturado' | 'cobrado';
  };
  promissoryNoteData?: PromissoryNoteData;
}

export interface TradingPartner {
  id: string;
  name: string;
  username: string;
  role: string;
  level: number | string;
  levelName: string;
  canBuyFromMe: boolean;
  canSellToMe: boolean;
  canTrade: boolean;
  unreadCount?: number;
  lastMessageTimestamp?: string | null;
  lastMessageContent?: string | null;
  contactTimestamp?: string | null;
}

export interface MarketInvoice {
  id: string;
  invoiceNumber: string;
  issuedAt: string;
  sellerId: string;
  sellerName: string;
  sellerAccount?: string;
  buyerId: string;
  buyerName: string;
  buyerAccount?: string;
  orderId: string;
  concept: string;
  items: Array<{
    title: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
  }>;
  taxableBase: number;
  discountAmount: number;
  transportCost: number;
  insuranceFee: number;
  vatRate: number;
  vatAmount: number;
  totalAmount: number;
  paymentMethod: string;
  status: 'facturado' | 'cobrado';
}

export interface AppNotification {
  id: string;
  userId: string;
  userName?: string;
  title: string;
  message: string;
  type: 'order_received' | 'order_negotiating' | 'order_approved' | 'order_rejected' | 'announcement_new' | 'transfer_received' | 'court_lawsuit' | string;
  read: boolean;
  createdAt: string;
  relatedOrderId?: string;
  relatedAnnouncementId?: string;
}

export interface RawMaterialNaveInventory {
  ironKg: number;
  metalKg?: number;
  plasticKg: number;
  epoxiKg: number;
  rodProductionMode?: 'estrella' | 'plana' | null;
  producedRodsUnits?: number;
  producedStarRodsUnits?: number;
  producedFlatRodsUnits?: number;
  producedIronRodsUnits?: number;
  producedMetalRodsUnits?: number;
  producedScrewdriversUnits?: number;
  starScrewdriversUnits?: number;
  flatScrewdriversUnits?: number;
  ironScrewdriversUnits?: number;
  metalScrewdriversUnits?: number;
}

export interface RawMaterialInventory {
  studentId: string;
  ironKg: number;
  metalKg?: number;
  plasticKg: number;
  epoxiKg: number;
  rodProductionMode?: 'estrella' | 'plana' | null;
  producedRodsUnits: number;
  producedStarRodsUnits?: number;
  producedFlatRodsUnits?: number;
  producedIronRodsUnits?: number;
  producedMetalRodsUnits?: number;
  producedScrewdriversUnits: number;
  starScrewdriversUnits?: number;
  flatScrewdriversUnits?: number;
  ironScrewdriversUnits?: number;
  metalScrewdriversUnits?: number;
  line1PendingHours?: number;
  line2PendingHours?: number;
  naveInventories?: { [naveId: string]: RawMaterialNaveInventory };
  lastCalculatedAt: string;
  updatedAt: string;
}

export interface CompanyProfile {
  id: string;
  studentId: string;
  companyName: string;
  description: string;
  logoUrl?: string;
  level: number;
  updatedAt: string;
}

export interface MarketContact {
  id: string;
  userId: string;
  contactId: string;
  createdAt: string;
}

export interface TeacherScrewdriverHistoryEntry {
  id: string;
  timestamp: string;
  action: 'creacion' | 'edicion' | 'activacion' | 'desactivacion' | 'retirada' | 'venta';
  description: string;
  quantity?: number;
  unitPrice?: number;
  unitTransportCost?: number;
  transportCost?: number;
  taxableBase?: number;
  ivaRate?: number;
  ivaAmount?: number;
  totalAmount?: number;
  buyerId?: string;
  buyerName?: string;
  buyerAccount?: string;
  previousStock?: number;
  newStock?: number;
}

export interface TeacherScrewdriverListing {
  id: string;
  title: string;
  description: string;
  commercialConditions: string;
  initialQuantity: number;
  soldQuantity: number;
  remainingQuantity: number;
  unitPrice: number;
  unitTransportCost?: number;
  active: boolean;
  status?: 'activo' | 'pausado' | 'retirado' | 'inactivo';
  history: TeacherScrewdriverHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface DatabaseSchema {
  users: User[];
  transfers: Transfer[];
  systemLogs: SystemLog[];
  properties: PropertyListing[];
  acquisitions: PropertyAcquisition[];
  paymentObligations: PaymentObligation[];
  loans: BankLoan[];
  machineryAcquisitions?: MachineryAcquisition[];
  jobListings?: JobListing[];
  hiredEmployees?: HiredEmployee[];
  payrollRecords?: PayrollRecord[];
  taxObligations?: TaxObligation[];
  electricityContracts?: ElectricityContract[];
  electricityBills?: ElectricityBill[];
  naveFloorPlans?: NaveFloorPlan[];
  telecomContracts?: TelecomContract[];
  telecomInvoices?: TelecomInvoice[];
  officeOrders?: OfficePurchaseOrder[];
  relocationInvoices?: RelocationInvoice[];
  rentalInvoices?: RentalInstallmentInvoice[];
  purchasedVehicles?: PurchasedVehicle[];
  unifiedMonthlyInvoices?: UnifiedMonthlyInvoice[];
  rawMaterialAnnouncements?: RawMaterialAnnouncement[];
  rawMaterialOrders?: RawMaterialOrder[];
  rawMaterialInventories?: RawMaterialInventory[];
  teacherScrewdriverListings?: TeacherScrewdriverListing[];
  marketMessages?: MarketMessage[];
  companyProfiles?: CompanyProfile[];
  marketContacts?: MarketContact[];
  courtLawsuits?: CourtLawsuit[];
  notifications?: AppNotification[];
  defaultInitialBalance: number;
  isSeed?: boolean;
}

export interface ElectricityContract {
  id: string;
  studentId: string;
  studentName: string;
  propertyId?: string;
  propertyTitle?: string;
  contractedPowerKw: number;
  tariffName: string;
  pricePerKwDay: number;
  pricePerKwh: number;
  status: 'active' | 'cancelled';
  contractDate: string;
  cupsCode: string;
}

export interface ElectricityPropertyBreakdown {
  propertyId: string;
  propertyTitle: string;
  propertyType: string;
  surfaceM2: number;
  machineryCount: number;
  activeShifts: number;
  kwhMachinery: number;
  kwhLighting: number;
  kwhComputers: number;
  kwhHvac: number;
  totalKwh: number;
  kwPowerEstimate: number;
  costEstimate: number;
}

export interface ElectricityBill {
  id: string;
  studentId: string;
  studentName: string;
  contractId: string;
  billNumber: string;
  periodMonth: number;
  periodYear: number;
  startDate: string;
  endDate: string;
  daysCount: number;
  contractedPowerKw: number;
  pricePerKwDay: number;
  powerAmount: number;
  totalKwh: number;
  pricePerKwh: number;
  energyAmount: number;
  equipmentRental: number;
  taxableBase: number;
  electricityTax: number;
  subtotalWithTax: number;
  ivaRate: number;
  ivaAmount: number;
  totalAmount: number;
  dueDate: string;
  status: 'pendiente' | 'pagado';
  paidDate?: string;
  createdAt: string;
  cupsCode: string;
  companyName?: string;
  cifNif?: string;
  propertyBreakdown?: ElectricityPropertyBreakdown[];
}

export interface NaveFloorPlan {
  id: string;
  propertyId: string;
  acquisitionId?: string;
  propertyTitle?: string;
  studentId: string;
  machineryZoneM2: number;
  storageZoneM2: number;
  rawMaterialsStorageM2?: number;
  semiFinishedStorageM2?: number;
  finishedGoodsStorageM2?: number;
  adminZoneM2: number;
  freeZoneM2: number;
  warehousesCount: number;
  updatedAt: string;
}

export type JobRole = 'operario' | 'camionero' | 'carretillero' | 'mozo_almacen';

export interface JobListing {
  id: string;
  title: string;
  role?: JobRole;
  employeeName: string;
  gender: 'hombre' | 'mujer';
  grossSalaryMonthly: number;
  age: number;
  status: 'disponible' | 'contratado';
  hiredByStudentId?: string;
  hiredByStudentName?: string;
  hiredAtDate?: string;
  avatarUrl?: string;
  createdAt?: string;
}

export interface FiniquitoData {
  employeeId: string;
  employeeName: string;
  hireDate: string;
  dismissalDate: string;
  grossSalaryMonthly: number;
  salaryProportional: {
    startDate: string;
    endDate: string;
    daysWorked: number;
    daysInMonth: number;
    dailyWage: number;
    amount: number;
    alreadyPaidInPayroll: boolean;
    payrollRecordId?: string;
  };
  vacation: {
    accrualStartDate: string;
    accrualEndDate: string;
    daysWorkedInYear: number;
    daysInYear: number;
    daysAccrued: number;
    daysTaken: number;
    daysPending: number;
    dailyWage: number;
    amount: number;
  };
  otherConcepts: {
    description: string;
    amount: number;
  };
  severancePay: {
    description: string;
    amount: number;
  };
  totalFiniquito: number;
  transferId?: string;
  paidAt?: string;
  bankConcept?: string;
}

export interface HiredEmployee {
  id: string;
  jobListingId: string;
  studentId: string;
  studentName: string;
  employeeName: string;
  role?: JobRole;
  gender: 'hombre' | 'mujer';
  grossSalaryMonthly: number;
  age: number;
  hireDate: string;
  assignedMachineryId?: string;
  assignedMachineryTitle?: string;
  assignedVehicleId?: string;
  assignedVehicleTitle?: string;
  assignedWarehouseIndex?: number;
  shift?: number;
  avatarUrl?: string;
  status?: 'activo' | 'despedido';
  dismissalDate?: string;
  finiquitoData?: FiniquitoData;
  vacationDaysTaken?: number;
}

export interface PurchasedVehicle {
  id: string;
  studentId: string;
  studentName: string;
  vehicleType: 'camion_trailer' | 'carretilla_elevadora' | 'coche_empresa' | 'furgoneta_transporte' | 'furgoneta' | string;
  title: string;
  basePrice: number;
  ivaAmount: number;
  totalPrice: number;
  paymentMethod: 'contado' | 'aplazado';
  purchaseDate: string;
  assignedDriverId?: string;
  assignedDriverName?: string;
  assignedShift?: number;
  assignedWarehouseIndex?: number;
  assignedPropertyId?: string;
  assignedPropertyTitle?: string;
  assignedWarehouseName?: string;
  status: 'activo' | 'mantenimiento';
  imageUrl: string;
}

export interface UnifiedInvoiceItem {
  category: 'telecom' | 'electricity' | 'office' | 'deferred_payment' | 'other';
  title: string;
  concept: string;
  baseAmount: number;
  ivaAmount: number;
  totalAmount: number;
}

export interface UnifiedMonthlyInvoice {
  id: string;
  invoiceNumber: string;
  studentId: string;
  studentName: string;
  cifNif: string;
  periodMonth: number;
  periodYear: number;
  issueDate: string;
  dueDate: string;
  paidDate: string;
  items: UnifiedInvoiceItem[];
  subtotalBase: number;
  totalIva: number;
  grandTotal: number;
  paymentMethod: string;
  status: 'pagado';
}

export interface PayrollEmployeeSnapshot {
  employeeId: string;
  employeeName: string;
  jobOfferId?: string;
  role?: JobRole | string;
  gender?: 'hombre' | 'mujer' | string;
  shift?: number;
  hireDate?: string;
  age?: number;
  baseMonthlyGross?: number;
  statusAtIssuance?: 'activo' | 'despedido' | string;
  assignedMachineryId?: string;
  assignedMachineryTitle?: string;
  assignedVehicleId?: string;
  assignedVehicleTitle?: string;
  assignedWarehouseIndex?: number;
  vacationDaysTaken?: number;
  capturedAt?: string;
}

export interface PayrollCompanySnapshot {
  studentId: string;
  companyName: string;
  accountDisplayName?: string;
  username?: string;
  accountNumber?: string;
  level?: number;
  profileId?: string;
  nifCif?: string;
  address?: string;
  ccc?: string;
  capturedAt?: string;
}

export type PayrollDocumentCodeOrigin = 'issued' | 'retrospective_archive' | string;

export interface EmployeePayrollBreakdown {
  employeeId: string;
  employeeName: string;
  grossSalary: number;
  employeeSS: number;
  employeeIRPF: number;
  netSalary: number;
  companySS: number;
  isProportional?: boolean;
  workedDays?: number;
  totalMonthDays?: number;
  transferId?: string;
  paidAt?: string;
  // Optional documentary metadata & immutable historical snapshots (absent on legacy records)
  collectiveCode?: string;
  documentCode?: string;
  documentIssuedAt?: string;
  documentCodeVersion?: string;
  documentCodeOrigin?: PayrollDocumentCodeOrigin;
  employeeSnapshot?: PayrollEmployeeSnapshot;
  companySnapshot?: PayrollCompanySnapshot;
}

export interface PayrollRecord {
  id: string;
  studentId: string;
  studentName: string;
  payrollDate: string;
  periodMonth: number;
  periodYear: number;
  employeeCount: number;
  totalGrossSalary: number;
  totalEmployeeSS: number;
  totalEmployeeIRPF: number;
  totalNetSalaryPaid: number;
  totalCompanySS: number;
  isProportional: boolean;
  status: 'paid';
  createdAt: string;
  paidEmployeeIds?: string[];
  employeeBreakdown?: EmployeePayrollBreakdown[];
  // Optional documentary metadata & immutable company snapshot projected from JSONB (absent on legacy records)
  collectiveCode?: string;
  documentIssuedAt?: string;
  documentCodeVersion?: string;
  documentCodeOrigin?: PayrollDocumentCodeOrigin;
  companySnapshot?: PayrollCompanySnapshot;
}

export interface TaxObligation {
  id: string;
  studentId: string;
  studentName: string;
  type: 'irpf' | 'ss_employee' | 'ss_company';
  concept: string;
  amount: number;
  dueDate: string;
  status: 'pendiente' | 'pagado';
  paidDate?: string;
  payrollRecordId?: string;
}

// Telecom / Phone & Internet Types
export interface TelecomPlan {
  id: string;
  name: string;
  provider: string;
  monthlyPrice: number;
  speedMbps: number;
  mobileLinesCount: number;
  includesStaticIP: boolean;
  includesSwitchboard: boolean;
  includes5G: boolean;
  slaHours: number;
  description: string;
  features: string[];
  imageUrl?: string;
}

export interface TelecomContract {
  id: string;
  studentId: string;
  studentName: string;
  planId: string;
  planName: string;
  provider: string;
  propertyId?: string;
  propertyTitle?: string;
  monthlyPrice: number;
  contractDate: string;
  phoneNumber?: string;
  status: 'active' | 'cancelled';
  speedMbps?: number;
  mobileLinesCount?: number;
}

export interface TelecomInvoiceItem {
  concept: string;
  amount: number;
}

export interface TelecomInvoice {
  id: string;
  invoiceNumber: string;
  studentId: string;
  studentName: string;
  companyName?: string;
  nifCif?: string;
  contractId: string;
  planName: string;
  provider: string;
  periodMonth: number;
  periodYear: number;
  issueDate: string;
  dueDate: string;
  subtotal: number;
  ivaRate: number;
  ivaAmount: number;
  totalAmount: number;
  status: 'pagado' | 'pendiente';
  paidDate?: string;
  items: TelecomInvoiceItem[];
  paymentMethod?: string;
}

// Office Supplies & Equipment Store Types ("Muebles e Informática")
export type OfficeStoreCategory = 
  | 'estanterias' 
  | 'mesas' 
  | 'sillas' 
  | 'sobremesa' 
  | 'portatiles' 
  | 'perifericos' 
  | 'impresoras' 
  | 'software_texto' 
  | 'software_conta' 
  | 'telefonos_fijos' 
  | 'telefonos_moviles';

export interface OfficeStoreItem {
  id: string;
  name: string;
  category: OfficeStoreCategory;
  categoryLabel: string;
  price: number;
  description: string;
  specs: string[];
  imageUrl: string;
  stock?: number;
}

export interface OfficePurchaseOrderItem {
  itemId: string;
  itemName: string;
  category: OfficeStoreCategory;
  categoryLabel: string;
  unitPrice: number;
  quantity: number;
  totalPrice: number;
  imageUrl?: string;
}

export interface OfficePurchaseOrder {
  id: string;
  orderNumber: string;
  studentId: string;
  studentName: string;
  companyName?: string;
  nifCif?: string;
  purchaseDate: string;
  items: OfficePurchaseOrderItem[];
  subtotal: number;
  ivaRate: number;
  ivaAmount: number;
  totalAmount: number;
  status: 'completado_pagado';
  paymentMethod: 'banco' | string;
}

export type CourtLawsuitType = 'ordinaria' | 'cambiaria';

export type CourtLawsuitSubtype = 
  | 'incumplimiento_pago' 
  | 'incumplimiento_entrega' 
  | 'impago_pagare';

export type CourtLawsuitStatus = 
  | 'pendiente_admision'
  | 'admitida' 
  | 'inadmitida'
  | 'embargo_preventivo'
  | 'en_tramite' 
  | 'requerimiento_pago' 
  | 'allanada_pagada' 
  | 'estimada'
  | 'ejecutada' 
  | 'desestimada';

export interface CourtAttachment {
  id: string;
  name: string;
  size: number;
  uploadedAt: string;
  dataUrl: string;
  docType?: string;
}

export interface CourtLawsuit {
  id: string;
  caseNumber: string;
  courtName: string;
  type: CourtLawsuitType;
  subtype: CourtLawsuitSubtype;
  plaintiffId: string;
  plaintiffName: string;
  plaintiffNif?: string;
  plaintiffIban?: string;
  defendantId: string;
  defendantName: string;
  defendantNif?: string;
  defendantIban?: string;
  claimedAmount: number;
  interestAndCostsAmount: number;
  totalClaimAmount: number;
  contractDate?: string;
  goodsDescription: string;
  facts: string;
  legalBasis: string;
  petitum: string;
  evidenceSummary: string;
  attachments?: CourtAttachment[];
  relatedOrderId?: string;
  promissoryNoteNumber?: string;
  promissoryNoteId?: string;
  promissoryNoteDueDate?: string;
  promissoryNoteData?: PromissoryNoteData;
  status: CourtLawsuitStatus;
  createdAt: string;
  updatedAt: string;
  admissionDate?: string;
  admissionNotes?: string;
  resolutionDate?: string;
  resolutionNotes?: string;
  judgeComments?: string;
  executionTransferId?: string;
  lawyerFeeAmount?: number;
  lawyerFeeIva?: number;
  lawyerFeeTotal?: number;
  lawyerFeeInvoiceNumber?: string;
  embargoDate?: string;
  embargoAmount?: number;
  embargoTransferId?: string;
  embargoNotes?: string;
  defendantAnswered?: boolean;
  defendantAnswerDate?: string;
  defendantAnswerType?: 'ordinaria_contestacion' | 'cambiaria_ya_pagado' | 'cambiaria_paga_ahora';
  defendantAnswerFacts?: string;
  defendantAnswerAttachments?: CourtAttachment[];
  defendantDeadlineDate?: string;
  defendantLawyerFeeAmount?: number;
  defendantLawyerFeeIva?: number;
  defendantLawyerFeeTotal?: number;
  defendantLawyerFeeInvoiceNumber?: string;
  costsPaid?: number;
  costsTransferId?: string;
}

export interface PublicClassmate {
  id: string;
  name: string;
  username: string;
  level: 1 | 2 | 3;
}

export interface StudentPaymentStatusData {
  isBlocked: boolean;
  totalOverdueAmount: number;
  totalUpcoming30DaysAmount: number;
  upcomingCount: number;
  overdueCount: number;
  insufficientProjectedBalance: boolean;
  projected30DaysTotal: number;
}

export interface StudentCompanyData {
  acquisitions: PropertyAcquisition[];
  machinery: MachineryAcquisition[];
  employees: HiredEmployee[];
  floorPlans: NaveFloorPlan[];
  rentalInvoices?: RentalInstallmentInvoice[];
}

export interface StudentCatalogsData {
  properties: PropertyListing[];
  jobListings: JobListing[];
  rawMaterialAnnouncements: RawMaterialAnnouncement[];
  companyProfiles: CompanyProfile[];
  screwdriverListings?: TeacherScrewdriverListing[];
}

export interface StudentSessionData {
  user: User;
  transfers: Transfer[];
  company: StudentCompanyData;
  inventory: RawMaterialInventory | null;
  rawMaterialOrders: RawMaterialOrder[];
  loans: BankLoan[];
  paymentObligations: PaymentObligation[];
  paymentStatus: StudentPaymentStatusData;
  electricity: {
    contracts: ElectricityContract[];
    bills: ElectricityBill[];
  };
  telecom: {
    contracts: TelecomContract[];
    invoices: TelecomInvoice[];
  };
  officeOrders: OfficePurchaseOrder[];
  courtLawsuits: CourtLawsuit[];
  classmates: PublicClassmate[];
}

export type TeacherPopupType = 'informativo' | 'importante' | 'urgente';

export interface TeacherPopupConfig {
  id: string;
  titulo: string;
  mensaje: string;
  tipo: TeacherPopupType;
  textoBoton: string;
  activo: boolean;
  retirado: boolean;
  todosLosNiveles: boolean;
  paraNivel1: boolean;
  paraNivel2: boolean;
  paraNivel3: boolean;
  maxApariciones: number;
  fechaInicio: string | null;
  fechaFin: string | null;
  version: number;
  creadoPor: string;
  createdAt: string;
  updatedAt: string;
}

export interface TeacherPopupStudentItem {
  id: string;
  version: number;
  titulo: string;
  mensaje: string;
  tipo: TeacherPopupType;
  textoBoton: string;
  maxApariciones: number;
  vecesMostrado: number;
  confirmado: boolean;
  fechaInicio: string | null;
  fechaFin: string | null;
  createdAt: string;
}

export interface TeacherPopupViewStat {
  alumnoId: string;
  alumnoNombre: string;
  nivel: number | null;
  avisoVersion: number;
  vecesMostrado: number;
  confirmado: boolean;
  primeraVistaAt: string | null;
  ultimaVistaAt: string | null;
  confirmadoAt: string | null;
}

