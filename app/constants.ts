
import { Patient, RiskCategory, MentalHealthToolConfig, Medication, AdminConfig } from './types';

export const CLINIC_NAME = "PANAGODA MEDI CARE";
export const SYSTEM_VERSION = "Version 1 – UTE CAT Workplace Health Screening System";

export const ALLERGY_LIST: string[] = [];

export const FAMILY_HISTORY_LIST: string[] = [];

export const CHRONIC_CONDITIONS_CATALOG: string[] = [];

export const DIAGNOSIS_CATALOG: string[] = [];

export const DRUG_FORMULARY: Medication[] = [
    { id: 'd1', name: 'Paracetamol', brand: 'Panadol', form: 'Tablet', strength: '500mg', stockQuantity: 1200, purchasePrice: 2.5, sellingPrice: 5.0, expiryDate: '2027-12-31' },
    { id: 'd2', name: 'Amoxicillin', brand: 'Amoxil', form: 'Capsule', strength: '500mg', stockQuantity: 420, purchasePrice: 15.0, sellingPrice: 25.0, expiryDate: '2027-06-30' },
    { id: 'd3', name: 'Azithromycin', brand: 'Zithromax', form: 'Tablet', strength: '500mg', stockQuantity: 260, purchasePrice: 38.0, sellingPrice: 55.0, expiryDate: '2027-08-30' },
    { id: 'd4', name: 'Cefuroxime', brand: 'Zinnat', form: 'Tablet', strength: '500mg', stockQuantity: 180, purchasePrice: 68.0, sellingPrice: 95.0, expiryDate: '2027-09-15' },
    { id: 'd5', name: 'Metformin', brand: 'Glucophage', form: 'Tablet', strength: '500mg', stockQuantity: 700, purchasePrice: 8.0, sellingPrice: 12.0, expiryDate: '2028-01-15' },
    { id: 'd6', name: 'Gliclazide', brand: 'Diamicron', form: 'Tablet', strength: '80mg', stockQuantity: 360, purchasePrice: 12.0, sellingPrice: 20.0, expiryDate: '2028-04-10' },
    { id: 'd7', name: 'Atorvastatin', brand: 'Lipitor', form: 'Tablet', strength: '20mg', stockQuantity: 340, purchasePrice: 20.0, sellingPrice: 35.0, expiryDate: '2027-09-20' },
    { id: 'd8', name: 'Rosuvastatin', brand: 'Crestor', form: 'Tablet', strength: '10mg', stockQuantity: 300, purchasePrice: 34.0, sellingPrice: 52.0, expiryDate: '2028-06-05' },
    { id: 'd9', name: 'Losartan', brand: 'Cozaar', form: 'Tablet', strength: '50mg', stockQuantity: 500, purchasePrice: 12.0, sellingPrice: 20.0, expiryDate: '2027-11-10' },
    { id: 'd10', name: 'Amlodipine', brand: 'Norvasc', form: 'Tablet', strength: '5mg', stockQuantity: 650, purchasePrice: 5.0, sellingPrice: 9.0, expiryDate: '2028-02-20' },
    { id: 'd11', name: 'Bisoprolol', brand: 'Concor', form: 'Tablet', strength: '5mg', stockQuantity: 280, purchasePrice: 16.0, sellingPrice: 26.0, expiryDate: '2027-10-15' },
    { id: 'd12', name: 'Omeprazole', brand: 'Losec', form: 'Capsule', strength: '20mg', stockQuantity: 850, purchasePrice: 5.0, sellingPrice: 10.0, expiryDate: '2028-03-25' },
    { id: 'd13', name: 'Pantoprazole', brand: 'Somac', form: 'Tablet', strength: '40mg', stockQuantity: 320, purchasePrice: 14.0, sellingPrice: 22.0, expiryDate: '2028-07-02' },
    { id: 'd14', name: 'Domperidone', brand: 'Motilium', form: 'Tablet', strength: '10mg', stockQuantity: 260, purchasePrice: 11.0, sellingPrice: 18.0, expiryDate: '2027-12-10' },
    { id: 'd15', name: 'Cetirizine', brand: 'Zyrtec', form: 'Tablet', strength: '10mg', stockQuantity: 900, purchasePrice: 3.0, sellingPrice: 7.0, expiryDate: '2028-05-12' },
    { id: 'd16', name: 'Loratadine', brand: 'Clarityne', form: 'Tablet', strength: '10mg', stockQuantity: 440, purchasePrice: 6.0, sellingPrice: 11.0, expiryDate: '2028-04-20' },
    { id: 'd17', name: 'Diclofenac Sodium', brand: 'Voltaren', form: 'Tablet', strength: '50mg', stockQuantity: 320, purchasePrice: 10.0, sellingPrice: 18.0, expiryDate: '2027-08-18' },
    { id: 'd18', name: 'Ibuprofen', brand: 'Brufen', form: 'Tablet', strength: '400mg', stockQuantity: 520, purchasePrice: 4.0, sellingPrice: 8.0, expiryDate: '2028-01-07' },
    { id: 'd19', name: 'Mefenamic Acid', brand: 'Ponstan', form: 'Capsule', strength: '500mg', stockQuantity: 300, purchasePrice: 9.0, sellingPrice: 16.0, expiryDate: '2027-07-28' },
    { id: 'd20', name: 'Salbutamol', brand: 'Ventolin', form: 'Inhaler', strength: '100mcg', stockQuantity: 140, purchasePrice: 450.0, sellingPrice: 650.0, expiryDate: '2027-10-05' },
    { id: 'd21', name: 'Budesonide', brand: 'Pulmicort', form: 'Inhaler', strength: '200mcg', stockQuantity: 110, purchasePrice: 620.0, sellingPrice: 860.0, expiryDate: '2027-09-01' },
    { id: 'd22', name: 'Prednisolone', brand: 'Deltacortril', form: 'Tablet', strength: '5mg', stockQuantity: 280, purchasePrice: 7.0, sellingPrice: 13.0, expiryDate: '2028-02-10' },
    { id: 'd23', name: 'Folic Acid', brand: 'Fefol', form: 'Tablet', strength: '5mg', stockQuantity: 600, purchasePrice: 2.8, sellingPrice: 6.0, expiryDate: '2029-01-31' },
    { id: 'd24', name: 'Vitamin D3', brand: 'CalD3', form: 'Capsule', strength: '1000IU', stockQuantity: 480, purchasePrice: 8.0, sellingPrice: 14.0, expiryDate: '2028-11-30' },
    { id: 'd25', name: 'Multivitamin', brand: 'Centrum', form: 'Tablet', strength: '-', stockQuantity: 1500, purchasePrice: 1.5, sellingPrice: 3.0, expiryDate: '2029-12-31' },
];

export const FREQUENCY_OPTIONS = [
    { label: 'Mane (Morning)', value: 'Mane', multiplier: 1 },
    { label: 'Nocte (Night)', value: 'Nocte', multiplier: 1 },
    { label: 'BD (Twice daily)', value: 'BD', multiplier: 2 },
    { label: 'TDS (Thrice daily)', value: 'TDS', multiplier: 3 },
    { label: 'QDS (Four times daily)', value: 'QDS', multiplier: 4 },
    { label: '6 Hourly', value: '6H', multiplier: 4 },
    { label: 'PRN (As needed)', value: 'PRN', multiplier: 1 },
    { label: 'Stat (Immediately)', value: 'Stat', multiplier: 1 },
];

export const INVESTIGATION_CATALOG: string[] = [
    'ECG / EKG',
    'Echocardiogram',
    'Echo cardiogram',
    'Troponin T high sensitivity rapid test',
];

export const THRESHOLDS = {
    bpSystolicHigh: 140,
    bpDiastolicHigh: 90,
    bpSystolicLow: 90,
    bpDiastolicLow: 60,
    bmiOverweight: 25,
    bmiObese: 30,
    fbsHigh: 126,
    fbsEmergency: 180,
    spo2Low: 95,
    pulseHigh: 100,
    pulseLow: 60
};

export const DEFAULT_ADMIN_CONFIG: AdminConfig = {
    visibleVitals: {
        height: true,
        weight: true,
        bmi: true,
        temp: true,
        systolicBP: true,
        diastolicBP: true,
        heartRate: true,
        spo2: true,
        respiratoryRate: true,
        vision: true,
    },
    visibleClerkingFields: {
        presentingComplaints: true,
        socialLifestyleHistory: true,
        physicalExam: true,
        mentalHealth: true,
    },
    printSettings: {
        showVitals: true,
        showHistory: true,
        showExam: true,
        showMentalHealth: true,
        showAdvice: true,
        showSummary: true,
        showPrescription: true,
        showPatientInfo: true,
        showClinicHeader: true,
        showFooter: true,
        showDiagnosis: true,
        showInvestigations: true,
    },
    certificateSettings: {
        showDiagnosis: true,
        showDuration: true,
        showFitStatus: true,
        showRemarks: true,
    },
    referralSettings: {
        showClinicalSummary: true,
        showReason: true,
        showSpecialty: true,
    },
    doctors: [
        "Dr. Saman Perera",
        "Dr. Anjali Silva",
        "Dr. Mohamed Rizwan",
        "Dr. Priyantha Bandara",
        "Dr. Sarah George",
        "Dr. Nilanthi Jayasuriya",
        "Dr. Aruna de Silva",
    ],
    doctorCharges: {
        "Dr. Saman Perera": 1500,
        "Dr. Anjali Silva": 1800,
        "Dr. Mohamed Rizwan": 1200,
        "Dr. Priyantha Bandara": 1500,
        "Dr. Sarah George": 2000,
        "Dr. Nilanthi Jayasuriya": 1500,
        "Dr. Aruna de Silva": 1500,
    },
    enableExistingRegNo: false,
    drugGroups: [],
    investigationCatalog: INVESTIGATION_CATALOG,
    diagnosisCatalog: DIAGNOSIS_CATALOG,
    allergyCatalog: ALLERGY_LIST,
    familyHistoryCatalog: FAMILY_HISTORY_LIST,
    chronicConditionsCatalog: CHRONIC_CONDITIONS_CATALOG,
    vitalsThresholds: THRESHOLDS,
    portalSettings: {
        enabled: true,
        showAppointments: true,
        allowAppointmentRequests: true,
        showVitalsTrends: true,
        showPrescriptions: true,
        showDocuments: true,
    },
    discrepancySettings: {
        autoRestrictAccess: false,
        requireAdminApprovalForIdentityMismatch: true,
        allowApproveWithRestriction: true,
    },
    queueSettings: {
        consultationMinutes: 12,
        lateGraceMinutes: 15,
    },
    analyticsDisplaySettings: {
        showTotalRevenue: true,
        showTotalProfit: true,
        showPatientVolume: true,
        showClinicalImpressions: true,
        showVisitVolumeTrend: true,
        showPopulationHealthRisks: true,
        showLowStockItems: true,
        showExpiredBatches: true,
        showTotalInventoryValue: true,
    },
};

export const INVESTIGATION_TEMPLATES = [
    {
        name: "Full Blood Count (FBC)",
        fields: [
            { name: "WBC Count", unit: "10^3/µL" },
            { name: "Neutrophils", unit: "%" },
            { name: "Lymphocytes", unit: "%" },
            { name: "Hemoglobin (Hb)", unit: "g/dL" },
            { name: "Platelets", unit: "10^3/µL" },
            { name: "MCV", unit: "fL" },
            { name: "MCH", unit: "pg" }
        ]
    },
    {
        name: "Lipid Profile",
        fields: [
            { name: "Total Cholesterol", unit: "mg/dL" },
            { name: "HDL Cholesterol", unit: "mg/dL" },
            { name: "LDL Cholesterol", unit: "mg/dL" },
            { name: "Triglycerides", unit: "mg/dL" }
        ]
    },
    {
        name: "Liver Function Test (LFT)",
        fields: [
            { name: "SGOT (AST)", unit: "U/L" },
            { name: "SGPT (ALT)", unit: "U/L" },
            { name: "Alkaline Phosphatase", unit: "U/L" },
            { name: "Total Bilirubin", unit: "mg/dL" },
            { name: "Serum Albumin", unit: "g/dL" }
        ]
    },
    {
        name: "Urine Full Report (UFR)",
        fields: [
            { name: "Appearance", unit: "" },
            { name: "Sugar", unit: "" },
            { name: "Albumin", unit: "" },
            { name: "Pus Cells", unit: "/hpf" },
            { name: "Red Cells", unit: "/hpf" },
            { name: "Epithelial Cells", unit: "/hpf" }
        ]
    }
];

export const MH_TOOLS: MentalHealthToolConfig[] = [
    {
        id: 'gad7',
        name: 'GAD-7 (Anxiety)',
        questions: [
            { id: 'g1', text: "Feeling nervous, anxious, or on edge", options: [{value:0, label:'Not at all'}, {value:1, label:'Several days'}, {value:2, label:'> Half days'}, {value:3, label:'Nearly every day'}] },
            { id: 'g2', text: "Not being able to stop or control worrying", options: [{value:0, label:'Not at all'}, {value:1, label:'Several days'}, {value:2, label:'> Half days'}, {value:3, label:'Nearly every day'}] },
            { id: 'g3', text: "Worrying too much about different things", options: [{value:0, label:'Not at all'}, {value:1, label:'Several days'}, {value:2, label:'> Half days'}, {value:3, label:'Nearly every day'}] },
            { id: 'g4', text: "Trouble relaxing", options: [{value:0, label:'Not at all'}, {value:1, label:'Several days'}, {value:2, label:'> Half days'}, {value:3, label:'Nearly every day'}] },
            { id: 'g5', text: "Being so restless that it is hard to sit still", options: [{value:0, label:'Not at all'}, {value:1, label:'Several days'}, {value:2, label:'> Half days'}, {value:3, label:'Nearly every day'}] },
            { id: 'g6', text: "Becoming easily annoyed or irritable", options: [{value:0, label:'Not at all'}, {value:1, label:'Several days'}, {value:2, label:'> Half days'}, {value:3, label:'Nearly every day'}] },
            { id: 'g7', text: "Feeling afraid, as if something awful might happen", options: [{value:0, label:'Not at all'}, {value:1, label:'Several days'}, {value:2, label:'> Half days'}, {value:3, label:'Nearly every day'}] },
        ],
        bands: [
            { min: 0, max: 4, label: 'Minimal', risk: RiskCategory.LOW },
            { min: 5, max: 9, label: 'Mild', risk: RiskCategory.LOW },
            { min: 10, max: 14, label: 'Moderate', risk: RiskCategory.MODERATE },
            { min: 15, max: 21, label: 'Severe', risk: RiskCategory.HIGH },
        ]
    },
    {
        id: 'phq9',
        name: 'PHQ-9 (Depression)',
        questions: [
            { id: 'p1', text: "Little interest or pleasure in doing things", options: [{value:0, label:'Not at all'}, {value:1, label:'Several days'}, {value:2, label:'> Half days'}, {value:3, label:'Nearly every day'}] },
            { id: 'p2', text: "Feeling down, depressed, or hopeless", options: [{value:0, label:'Not at all'}, {value:1, label:'Several days'}, {value:2, label:'> Half days'}, {value:3, label:'Nearly every day'}] },
            { id: 'p3', text: "Trouble falling/staying asleep, or sleeping too much", options: [{value:0, label:'Not at all'}, {value:1, label:'Several days'}, {value:2, label:'> Half days'}, {value:3, label:'Nearly every day'}] },
            { id: 'p4', text: "Feeling tired or having little energy", options: [{value:0, label:'Not at all'}, {value:1, label:'Several days'}, {value:2, label:'> Half days'}, {value:3, label:'Nearly every day'}] },
            { id: 'p5', text: "Poor appetite or overeating", options: [{value:0, label:'Not at all'}, {value:1, label:'Several days'}, {value:2, label:'> Half days'}, {value:3, label:'Nearly every day'}] },
            { id: 'p6', text: "Feeling bad about yourself or that you are a failure", options: [{value:0, label:'Not at all'}, {value:1, label:'Several days'}, {value:2, label:'> Half days'}, {value:3, label:'Nearly every day'}] },
            { id: 'p7', text: "Trouble concentrating on things", options: [{value:0, label:'Not at all'}, {value:1, label:'Several days'}, {value:2, label:'> Half days'}, {value:3, label:'Nearly every day'}] },
            { id: 'p8', text: "Moving/speaking slowly or being fidgety/restless", options: [{value:0, label:'Not at all'}, {value:1, label:'Several days'}, {value:2, label:'> Half days'}, {value:3, label:'Nearly every day'}] },
            { id: 'p9', text: "Thoughts that you would be better off dead", options: [{value:0, label:'Not at all'}, {value:1, label:'Several days'}, {value:2, label:'> Half days'}, {value:3, label:'Nearly every day'}] },
        ],
        bands: [
            { min: 0, max: 4, label: 'Minimal', risk: RiskCategory.LOW },
            { min: 5, max: 9, label: 'Mild', risk: RiskCategory.LOW },
            { min: 10, max: 14, label: 'Moderate', risk: RiskCategory.MODERATE },
            { min: 15, max: 19, label: 'Moderately Severe', risk: RiskCategory.HIGH },
            { min: 20, max: 27, label: 'Severe', risk: RiskCategory.SEVERE },
        ]
    },
    {
        id: 'audit-c',
        name: 'AUDIT-C (Alcohol)',
        questions: [
            { id: 'a1', text: "How often do you have a drink containing alcohol?", options: [{value:0, label:'Never'}, {value:1, label:'Monthly or less'}, {value:2, label:'2-4 times a month'}, {value:3, label:'2-3 times a week'}, {value:4, label:'4+ times a week'}] },
            { id: 'a2', text: "How many standard drinks do you have on a typical day when drinking?", options: [{value:0, label:'1 or 2'}, {value:1, label:'3 or 4'}, {value:2, label:'5 or 6'}, {value:3, label:'7 to 9'}, {value:4, label:'10+'}] },
            { id: 'a3', text: "How often do you have six or more drinks on one occasion?", options: [{value:0, label:'Never'}, {value:1, label:'Less than monthly'}, {value:2, label:'Monthly'}, {value:3, label:'Weekly'}, {value:4, label:'Daily'}] },
        ],
        bands: [
            { min: 0, max: 3, label: 'Low Risk', risk: RiskCategory.LOW },
            { min: 4, max: 7, label: 'Increasing Risk', risk: RiskCategory.MODERATE },
            { min: 8, max: 12, label: 'High Risk / Possible Dependence', risk: RiskCategory.HIGH },
        ]
    }
];

export const calculateAge = (dob: string): string => {
    if (!dob) return 'N/A';
    const birthDate = new Date(dob);
    const today = new Date(); // In a real app, this should be the current local time provided in metadata if strict
    
    let years = today.getFullYear() - birthDate.getFullYear();
    let months = today.getMonth() - birthDate.getMonth();
    let days = today.getDate() - birthDate.getDate();

    if (months < 0 || (months === 0 && days < 0)) {
        years--;
        months += 12;
    }

    if (days < 0) {
        const lastMonth = new Date(today.getFullYear(), today.getMonth(), 0);
        days += lastMonth.getDate();
        months--;
    }

    if (years >= 2) {
        return `${years} yrs`;
    } else if (years >= 1) {
        return `${years}y ${months}m`;
    } else if (months >= 1) {
        return `${months}m ${days}d`;
    } else {
        return `${days}d`;
    }
};
