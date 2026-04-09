export interface User {
    uid: string;
    email: string;
    name: string;
    role: Role;
    active?: boolean;
    patientId?: string;
    practitionerId?: string;
    slmcNumber?: string;
    agreedToTerms?: boolean;
}

export enum Role {
    ADMIN = 'ADMIN',
    NURSE = 'NURSE',
    DOCTOR = 'DOCTOR',
    PATIENT = 'PATIENT'
}

export enum RiskCategory {
    LOW = 'Low',
    MODERATE = 'Moderate',
    HIGH = 'High',
    SEVERE = 'Severe'
}

export enum VisitStatus {
    PENDING = 'Pending',
    NURSE_COMPLETED = 'Nurse Completed',
    DOCTOR_COMPLETED = 'Doctor Completed',
    DISPENSED = 'Dispensed',
    LOCKED = 'Locked'
}

// --- CORE ---
export interface Patient {
    id: string;
    version?: number;
    active?: boolean;
    email?: string;
    nic: string;
    title: string;
    fullName: string;
    photoUrl?: string;
    dob: string;
    sex: 'Male' | 'Female';
    contactNumber: string;
    address: string;
    patientNumber: string;
    existingRegNo?: string;
    bloodGroup?: string;
    occupation?: string;
    // Persistent History (Remains across encounters)
    allergies: string[];
    familyHistory: string[];
    chronicConditions: string[];
    regularMeds: Prescription[];
}

// --- CLINICAL DATA STRUCTURES ---

export interface Vitals {
    height: number;
    weight: number;
    bmi: number;
    bodyFat?: number;
    temp?: number;
    systolicBP: number;
    diastolicBP: number;
    heartRate: number;
    pulseVolume?: string;
    pulseRhythm?: string;
    spo2: number;
    respiratoryRate?: number;
    visionLeft: string;
    visionRight: string;
}

// --- MENTAL HEALTH & SCREENING ---

export interface MentalHealthAssessment {
    toolId: string;
    toolName: string;
    date: string;
    answers: Record<string, number>;
    totalScore: number;
    riskBand: string;
    riskCategory: RiskCategory;
}

export interface MentalHealthPlan {
    assessments: MentalHealthAssessment[];
    clinicalImpression: string;
    followUpRequired: boolean;
    followUpType?: 'Counselling' | 'Repeat Screening' | 'Psychiatrist Referral';
    notes: string;
}

export interface MentalHealthToolConfig {
    id: string;
    name: string;
    questions: {
        id: string;
        text: string;
        options: { value: number; label: string }[];
    }[];
    bands: {
        min: number;
        max: number;
        label: string;
        risk: RiskCategory;
    }[];
}

// --- PRESCRIPTIONS ---

export interface Medication {
    id: string;
    name: string;
    brand?: string;
    form: string; 
    strength: string; 
    stockQuantity: number;
    purchasePrice: number;
    sellingPrice: number;
    expiryDate: string;
    active?: boolean;
    batchId?: string;
    stockActionHint?: 'RESTOCK' | 'BATCH_ADD' | 'BATCH_REMOVE' | 'EDIT';
    stockReason?: string;
}

export interface StockTransactionLog {
    id: string;
    timestamp: string;
    userId?: string;
    userName: string;
    drugId?: string;
    drugName: string;
    strength?: string;
    form?: string;
    batchId?: string | null;
    action: 'RESTOCK' | 'BATCH_ADD' | 'BATCH_REMOVE' | 'EDIT';
    quantityChange: number;
    previousQuantity: number;
    newQuantity: number;
    reason?: string | null;
}

export interface Prescription {
    id: string;
    medicationName: string;
    form: string;
    strength: string;
    dosage: string; // e.g., "1 tablet" or "5ml"
    dosageValue: number; // numeric part for calculation
    frequency: string; // e.g., "BD", "TDS"
    frequencyValue: number; // numeric multiplier (BD=2)
    duration: string; // display string
    durationValue: number;
    durationUnit: 'Days' | 'Weeks' | 'Months';
    instructions: string; 
    indication?: string;
    isExternalPrescription?: boolean;
    qtyDispensed?: number; 
    dispensedPrice?: number; // Selling price at time of dispensing
    dispensedCost?: number; // Purchase price at time of dispensing
    totalQty: number; // calculated quantity to dispense
}

export interface DrugGroupMedication {
    medicationName: string;
    form: string;
    strength: string;
    dosageValue: number;
    frequency: string;
    frequencyValue: number;
    durationValue: number;
    durationUnit: 'Days' | 'Weeks' | 'Months';
    instructions: string;
}

export interface DrugGroup {
    id: string;
    name: string;
    medications: DrugGroupMedication[];
}

// --- INVESTIGATIONS ---

export interface InvestigationResult {
    testName: string;
    groupName?: string; // e.g., "Full Blood Count (FBC)"
    value?: string;
    unit?: string;
    referenceRange?: string; // e.g., "13.5 - 17.5"
    isAbnormal: boolean;
    date: string;
    conductedDate?: string;
}

export interface InvestigationOrder {
    id: string;
    testName: string;
    priority: 'Routine' | 'Urgent';
    reason: string;
    status: 'Ordered' | 'Completed';
}

// --- HISTORY & EXAM ---

export interface PhysicalExam {
    generalAppearance: string;
    cvs: string;
    respiratory: string;
    abdomen: string;
    cns: string;
    musculoskeletal: string;
    focusedExam: string;
}

export interface MedicalHistory {
    allergies: string[];
    familyHistory: string[];
    chronicConditions: string[];
    regularMeds: Prescription[];
}

// --- PLAN ---

export interface Problem {
    id: string;
    diagnosis: string;
    isNew: boolean;
    notes?: string;
}

export interface Visit {
    id: string;
    patientId: string;
    version?: number;
    date: string;
    visitType: string;
    status: VisitStatus;
    assignedDoctorName?: string;
    assignedDoctorId?: string;
    queueNumber?: number;
    doctorCharge?: number;
    noteForNurse?: string;
    
    // Nurse / Triage Data
    vitals?: Vitals;
    ecgStatus?: 'Normal' | 'Abnormal';
    investigationResults?: InvestigationResult[]; 
    
    // Doctor Data - Clerking
    presentingComplaints?: string;
    socialLifestyleHistory?: string; // Replaced legacy exposure field
    
    // Physical Exam
    physicalExam?: PhysicalExam;
    medicalHistory?: MedicalHistory;
    
    // Screening Modules
    mentalHealth?: MentalHealthPlan;
    
    // Treatment Plan
    prescriptions?: Prescription[];
    investigationOrders?: InvestigationOrder[]; 
    problems?: Problem[];
    advice?: string[]; 
    doctorSummary?: string; 
    nextReviewDate?: string;
    medicalCertificate?: MedicalCertificate;
    medicalReferral?: MedicalReferral;
}

export interface AdminConfig {
    visibleVitals: {
        height: boolean;
        weight: boolean;
        bmi: boolean;
        temp: boolean;
        systolicBP: boolean;
        diastolicBP: boolean;
        heartRate: boolean;
        spo2: boolean;
        respiratoryRate: boolean;
        vision: boolean;
    };
    visibleClerkingFields: {
        presentingComplaints: boolean;
        socialLifestyleHistory: boolean;
        physicalExam: boolean;
        mentalHealth: boolean;
    };
    printSettings: {
        showVitals: boolean;
        showHistory: boolean;
        showExam: boolean;
        showMentalHealth: boolean;
        showAdvice: boolean;
        showSummary: boolean;
        showPrescription: boolean;
        showPatientInfo: boolean;
        showClinicHeader: boolean;
        showFooter: boolean;
        showDiagnosis: boolean;
        showInvestigations: boolean;
    };
    certificateSettings: {
        showDiagnosis: boolean;
        showDuration: boolean;
        showFitStatus: boolean;
        showRemarks: boolean;
    };
    referralSettings: {
        showClinicalSummary: boolean;
        showReason: boolean;
        showSpecialty: boolean;
    };
    doctors: string[];
    doctorCharges: {
        [doctorName: string]: number;
    };
    enableExistingRegNo: boolean;
    drugGroups: DrugGroup[];
    investigationCatalog: string[];
    diagnosisCatalog: string[];
    allergyCatalog: string[];
    familyHistoryCatalog: string[];
    chronicConditionsCatalog: string[];
    vitalsThresholds: {
        bpSystolicHigh: number;
        bpDiastolicHigh: number;
        bpSystolicLow: number;
        bpDiastolicLow: number;
        bmiOverweight: number;
        bmiObese: number;
        fbsHigh: number;
        fbsEmergency: number;
        spo2Low: number;
        pulseHigh: number;
        pulseLow: number;
    };
    portalSettings: {
        enabled: boolean;
        showAppointments: boolean;
        allowAppointmentRequests: boolean;
        showVitalsTrends: boolean;
        showPrescriptions: boolean;
        showDocuments: boolean;
    };
    discrepancySettings: {
        autoRestrictAccess: boolean;
        requireAdminApprovalForIdentityMismatch: boolean;
        allowApproveWithRestriction: boolean;
    };
    queueSettings: {
        consultationMinutes: number;
        lateGraceMinutes: number;
    };
    analyticsDisplaySettings: {
        showTotalRevenue: boolean;
        showTotalProfit: boolean;
        showPatientVolume: boolean;
        showClinicalImpressions: boolean;
        showVisitVolumeTrend: boolean;
        showPopulationHealthRisks: boolean;
        showLowStockItems: boolean;
        showExpiredBatches: boolean;
        showTotalInventoryValue: boolean;
    };
}

export interface MedicalCertificate {
    id: string;
    patientId: string;
    patientName: string;
    date: string;
    examinationDate: string;
    diagnosis: string;
    startDate: string;
    endDate: string;
    isFit: boolean;
    remarks: string;
    doctorName: string;
}

export interface MedicalReferral {
    id: string;
    patientId: string;
    patientName: string;
    date: string;
    salutation: string;
    referredTo: string;
    referredDoctorName?: string;
    specialty: string;
    facility: string;
    urgency: 'Routine' | 'Urgent';
    clinicalSummary: string;
    reasonForReferral: string;
    doctorName: string;
}

export enum AppointmentStatus {
    PENDING = 'Pending',
    CONFIRMED = 'Confirmed',
    ARRIVED = 'Arrived',
    CANCELLED = 'Cancelled',
    COMPLETED = 'Completed'
}

export interface Appointment {
    id: string;
    patientId: string;
    patientName: string;
    doctorName: string;
    practitionerRoleId?: string;
    date: string;
    time: string;
    reason: string;
    status: AppointmentStatus;
    notes?: string;
    queueNumber?: number;
    isWalkIn?: boolean;
    isUrgent?: boolean;
    isLate?: boolean;
    queueCategory?: 'URGENT' | 'BOOKED' | 'WALK_IN' | 'LATE_WALK_IN';
    queuePosition?: number;
    nowServingNumber?: number;
    peopleAhead?: number;
    estimatedWaitMinutes?: number;
    queueLifecycleStatus?: string;
    departureLog?: string;
    createdAt: string;
}

export interface DiscrepancyReviewRequest {
    id: string;
    type: 'REGISTER' | 'LINK' | 'LOGIN_VERIFY' | 'IDENTITY_LOOKUP';
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    reason: string;
    email?: string;
    providedNic?: string;
    patientId?: string;
    requestedByUserId?: string;
    requestedByEmail?: string;
    createdAt: string;
    updatedAt: string;
    reviewedAt?: string;
    reviewedByUserId?: string;
    reviewedByEmail?: string;
    reviewNote?: string;
    grantAccess?: boolean;
    warnings?: string[];
    candidateMatches?: Array<{
        patientId: string;
        fullName: string;
        patientNumber?: string;
        nic?: string;
        dob?: string;
        sex?: 'Male' | 'Female';
        score: number;
        matchReasons: string[];
    }>;
}

export interface WorkingDay {
    dayOfWeek: number; // 0-6 (Sun-Sat)
    startTime: string; // "HH:mm"
    endTime: string;   // "HH:mm"
    slotDuration: number; // minutes
}

export interface DoctorSchedule {
    doctorName: string;
    workingDays: WorkingDay[];
}

export type ViewState = 
    | 'LOGIN' 
    | 'DASHBOARD' 
    | 'PATIENT_LIST'
    | 'REGISTER_PATIENT'
    | 'EDIT_PATIENT'
    | 'NURSE_ENTRY' 
    | 'DOCTOR_CONSULT' 
    | 'ADMIN_REPORTS'
    | 'DISPENSING'
    | 'STOCK_MANAGEMENT'
    | 'ADMIN_CONFIG'
    | 'CERTIFICATES_REFERRALS'
    | 'PATIENT_PORTAL'
    | 'APPOINTMENT_MANAGER'
    | 'SCHEDULE_MANAGER'
    | 'INVESTIGATION_MODULE';
