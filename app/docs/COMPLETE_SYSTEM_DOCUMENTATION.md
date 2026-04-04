# EMRFlex-Firebase: Complete System Documentation

**Version:** 0.0.0 | **Generated:** March 28, 2026 | **System:** EMR Integrated Care Platform  
**Stack:** React 19 + Vite + TailwindCSS (Frontend) | Express 5 + PostgreSQL + Prisma (Backend)

---

## Table of Contents

1. [System Architecture](#system-architecture)
2. [Technology Stack](#technology-stack)
3. [Role-Based Access Model](#role-based-access-model)
4. [Application View States](#application-view-states)
5. [Backend API Routes](#backend-api-routes)
6. [Database Schema](#database-schema)
7. [Data Flow Architecture](#data-flow-architecture)
8. [Hook-to-Endpoint Mapping](#hook-to-endpoint-mapping)
9. [Component File Inventory](#component-file-inventory)
10. [Core Components Reference](#core-components-reference)
11. [UI Element Maps (Buttons, Colors, Locations)](#ui-element-maps)
12. [Behavioral Guarantees](#behavioral-guarantees)
13. [Runtime Scripts](#runtime-scripts)

---

## System Architecture

### High-Level Overview

EMRFlex operates as a modern **Progressive Web App** with clear separation of concerns:

```

                     React Frontend (Vite)                       
     
   Components (59 .tsx files) + Hooks (8 custom hooks)         
   State: useEMRState (central) + role-specific data hooks     
   Styling: TailwindCSS 4.2.1 + Lucide React Icons            
     

                        HTTP (JSON-REST)
                        Auth: JWT in HTTP-only cookies

                   Express.js Backend (Node.js)                  
     
   Port: 5173 (dev) / 3000 (production via vite preview)      
   36 Endpoints across: /api/auth, /api/admin, /api/fhir      
   Middleware: authenticateToken, role-validation, Zod        
   Database Transactions: Serializable isolation on critical   
     

                        Prisma Client

         PostgreSQL Database (Containerized via Docker)          
     
   13 Core Models + Enums (AppRole, AppVisitStatus, etc)      
   Indexes on critical paths (systemId, patientId, etc)       
   Soft-delete pattern via deletedAt column                   
   JSONB storage for FHIR resources                           
     

```

### Authentication Flow

1. **Login (POST /api/auth/login):**
   - Email + password submitted
   - Backend validates password against bcrypt hash
   - JWT token generated and set in HTTP-only cookie (secure, same-site)
   - Client receives `{ user: { uid, email, name, role, patientId, active } }`

2. **Session Persistence:**
   - `GET /api/auth/me` called on app load to restore session
   - Cookie automatically included in all subsequent requests
   - Frontend stores user role in state for conditional rendering

3. **Logout (POST /api/auth/logout):**
   - Clears HTTP-only cookie
   - Frontend navigates to LOGIN view

### Frontend State Management

**Central Store:** `useEMRState` hook manages:
- `currentUser` - Authenticated user object
- `userRole` - Role enum for access control
- `currentView` - Active view state from ViewState enum
- `selectedPatient` - Currently focused patient
- `activeVisit` - Current encounter being edited
- `drugStocks` - Medication inventory pulled from backend
- `adminConfig` - System configuration synchronized with database
- `patients`, `visits`, `appointments`, `doctors` - Synchronized data collections

**Persistence Strategy:**
- Redux-style NOT used; state lives in component hierarchy
- `localStorage` persists selected view for staff (stored view restored on login)
- Critical data (patients, visits) fetched from API on component mount
- Drug inventory loaded synchronously after auth via `/api/fhir/MedicationInventory`

---

## Technology Stack

| Layer | Technology | Version | Purpose |
|-------|-----------|---------|---------|
| **Frontend** | React | 19.2.4 | UI framework |
| | Vite | 5.x | Build tool & dev server |
| | TypeScript | 5.x | Type safety |
| | TailwindCSS | 4.2.1 | Styling (utility-first) |
| | Lucide React | 0.564.0 | SVG icon library (59 icons used) |
| | Recharts | 3.7.0 | Charts/analytics visualization |
| **Backend** | Express.js | 5.2.1 | HTTP server |
| | Node.js | 22.14.0 | Runtime |
| | TypeScript | 5.x | Backend typing |
| **Database** | PostgreSQL | 13+ | Relational DB |
| | Prisma | 7.5.0 | ORM + migration tool |
| | @prisma/adapter-pg | 7.5.0 | PostgreSQL adapter |
| **Security** | bcryptjs | 3.0.2 | Password hashing |
| | jsonwebtoken | 9.0.2 | JWT tokens |
| | express-rate-limit | 8.1.0 | Rate limiting on login |
| | helmet | 8.1.0 | HTTP header security |
| | cookie-parser | 1.4.7 | HTTP-only cookie handling |
| **Validation** | Zod | 4.3.6 | Runtime schema validation |

---

## Role-Based Access Model

### Role Definitions

```typescript
enum Role {
  ADMIN   = 'ADMIN',   // System configuration, staff management, inventory
  NURSE   = 'NURSE',   // Patient registration, triage, dispensing oversight
  DOCTOR  = 'DOCTOR',  // Clinical consultation, diagnosis, prescription
  PATIENT = 'PATIENT'  // Self-service portal, appointment requests
}
```

### Access Control Matrix

| Resource/Action | ADMIN | NURSE | DOCTOR | PATIENT |
|---|:---:|:---:|:---:|:---:|
| **Dashboard** |  (Analytics) |  (Queue) |  (Queue) |  |
| **Patient Registry** |  (All) |  (Today) |  (Assigned) |  |
| **Register Patient** |  |  |  |  (Self) |
| **Nurse Triage** |  |  |  |  |
| **Doctor Consultation** |  |  (View) |  (Edit) |  |
| **Dispensing** |  |  |  |  |
| **Stock Management** |  |  |  |  |
| **System Configuration** |  |  |  |  |
| **Staff Management** |  |  |  |  |
| **Appointments** |  |  |  |  (Own) |
| **Doctor Schedules** |  (Edit) |  (View) |  |  |
| **Patient Portal** |  |  |  |  |

### Frontend Enforcement

- Role checked in `getMenuItems()` (Layout.tsx) for navigation visibility
- Components wrapped in conditional renders: `{role === Role.DOCTOR && <DoctorUI />}`
- Read-only mode activated on components when user lacks edit permission
- Disabled buttons for unavailable actions: `disabled={role !== Role.ADMIN}`

### Backend Enforcement (Critical)

- All authenticated routes require `authenticateToken` middleware
- Resource-specific roles enforced: `requireAdminRole`, `requireDoctorRole`, `requireStaffRole`
- UUID parameter validation on all ID paths: `validateUuidParam("id")`
- Patient data filtering: Frontend receives all patients; filtering applied client-side based on role

---

## Application View States

### ViewState Type Definition

```typescript
type ViewState = 
  | 'LOGIN'                    // Authentication screen before user logged in
  | 'DASHBOARD'               // Role-specific overview (queue, analytics)
  | 'PATIENT_LIST'            // Registry with Active/Fulfilled/Total tabs
  | 'REGISTER_PATIENT'        // New patient creation form
  | 'EDIT_PATIENT'            // Modify patient demographics
  | 'NURSE_ENTRY'             // Nurse triage & vital signs entry
  | 'DOCTOR_CONSULT'          // Doctor clinical consultation (complex multi-tab)
  | 'ADMIN_REPORTS'           // Analytics & business intelligence
  | 'DISPENSING'              // Pharmacy dispensing operations
  | 'STOCK_MANAGEMENT'        // Inventory management (restock, batch tracking)
  | 'ADMIN_CONFIG'            // System settings (vitals, fields, print options)
  | 'CERTIFICATES_REFERRALS'  // Medical certificates & specialist referrals
  | 'PATIENT_PORTAL'          // Self-service patient view
  | 'APPOINTMENT_MANAGER'     // Booking & queue management
  | 'SCHEDULE_MANAGER'        // Doctor roster configuration
  | 'INVESTIGATION_MODULE'    // Lab results management
```

### View Navigation Flow

```
LOGIN
   (on successful auth)
   DASHBOARD (default landing, role-specific content)
      PATIENT_LIST (click patient card or "View Queue")
      STOCK_MANAGEMENT (low stock alert)
      DISPENSING (pending pharmacy count)
  
   PATIENT_LIST (main registry view, tabs: Active/Fulfilled/Total)
      REGISTER_PATIENT (click "Register Patient" button)
      NURSE_ENTRY (click patient in active queue  triage)
      DOCTOR_CONSULT (click patient after triage  consultation)
      INVESTIGATION_MODULE (click "View Investigations" button)
  
   DISPENSING (NURSE/ADMIN only, pending prescriptions)
      Print receipt (thermal/normal)
      Refresh inventory (auto on dispense)
  
   STOCK_MANAGEMENT (ADMIN only)
      Restock/batch adjust/toggle active status
  
   ADMIN_CONFIG (ADMIN only)
      Visible vitals toggle
      Clerking fields toggle
      Print settings toggle
      Cabinet manager (drug groups)
      Staff codes
      Staff access control
  
   APPOINTMENT_MANAGER (NURSE/ADMIN/DOCTOR)
      Confirm/decline online requests
      Add walk-in to queue
      Track waiting room queue
  
   PATIENT_PORTAL (PATIENT only, self-service)
       View upcoming appointments
       Request new appointment
       View past visit summaries
       Track vitals trends
```

### View Persistence Strategy

**Staff (NURSE/DOCTOR/ADMIN):**
- Selected view persisted to `localStorage` key `'emrflex.currentView'`
- Allowed views: Dashboard, Patient List, Register Patient, Admin Reports, Dispensing, Stock Management, Admin Config, Certificates, Appointments, Schedules
- On page reload, restored view loaded if still in allowed list; otherwise defaults to Dashboard

**Patients:**
- Always navigate to PATIENT_PORTAL after login (no persistence option)

---

## Backend API Routes

### Complete Endpoint List

Total Endpoints: **36 routes** across 4 major domains

#### 1. Authentication & Authorization Endpoints

| Method | Path | Auth | Role Required | Purpose |
|--------|------|------|---------------|---------|
| POST | `/api/auth/login` |  |  | Login with email/password, set JWT cookie |
| GET | `/api/auth/me` |  |  | Get current user from cookie session |
| POST | `/api/auth/logout` |  |  | Clear auth cookie |
| POST | `/api/auth/register-staff` |  |  | Register new staff account with staff code |
| POST | `/api/auth/register-patient` |  |  | Patient self-registration via email + NIC |
| POST | `/api/auth/link-patient` |  |  | Link logged-in patient to existing patient record |

#### 2. Admin Management Endpoints

| Method | Path | Auth | Role Required | Purpose |
|--------|------|------|---------------|---------|
| GET | `/api/admin/doctors` |  | Staff | List all active doctors (for assignments) |
| GET | `/api/admin/staff-users` |  | Admin | List all staff accounts with access levels |
| PATCH | `/api/admin/staff-users/:id/access` |  | Admin | Enable/disable staff access (soft lock) |
| GET | `/api/admin/config` |  | Staff | Retrieve system configuration (vitals, catalogs) |
| PUT | `/api/admin/config` |  | Admin | Update system configuration |
| GET | `/api/admin/doctor-schedules` |  | Staff | Fetch all doctor working schedules |
| PUT | `/api/admin/doctor-schedules` |  | Admin | Bulk update doctor schedules |
| GET | `/api/admin/staff-codes` |  | Admin | List registration codes for staff signup |
| POST | `/api/admin/staff-codes` |  | Admin | Generate new staff codes |
| DELETE | `/api/admin/staff-codes/:id` |  | Admin | Revoke staff code |

#### 3. FHIR Clinical Endpoints

| Method | Path | Auth | Role Required | Purpose |
|--------|------|------|---------------|---------|
| GET | `/api/fhir/Patient/check-nic/:nic` |  |  | Check if NIC/passport already registered (public) |
| GET | `/api/fhir/Patient/by-nic/:nic` |  |  | Fetch patient by NIC (public, auto-register) |
| GET | `/api/fhir/Patient` |  |  | List patients (patient role sees self; staff roles see registry) |
| POST | `/api/fhir/Patient` |  |  | Create new patient (via nurse/public) |
| PATCH | `/api/fhir/Patient/:id` |  |  | Update patient demographics/history |
| GET | `/api/fhir/Encounter` |  |  | List encounters for patient (filtered by appStatus) |
| GET | `/api/fhir/Encounter/:id` |  |  | Get specific encounter details |
| POST | `/api/fhir/Encounter` |  |  | Create new encounter (nurse triage) |
| PATCH | `/api/fhir/Encounter/:id` |  |  | Update encounter (nurse vitals  doctor notes  dispense) |
| GET | `/api/fhir/Appointment` |  |  | List appointments (role filtered; queue metadata included) |
| POST | `/api/fhir/Appointment` |  |  | Create appointment (online request or walk-in) |
| PATCH | `/api/fhir/Appointment/:id` |  |  | Update appointment status (pending  confirmed  arrived) |
| GET | `/api/fhir/MedicationInventory` |  |  | List all drug batches with current quantities |
| GET | `/api/fhir/MedicationInventory/activity` |  |  | Audit log of stock transactions |
| PUT | `/api/fhir/MedicationInventory/sync` |  |  | Bulk upsert medication inventory (auto-detects action) |
| POST | `/api/fhir/MedicationDispense` |  |  | Dispense medication (uses Serializable transactions) |

#### 4. Development Endpoints

| Method | Path | Auth | Role Required | Purpose |
|--------|------|------|---------------|---------|
| POST | `/api/dev/seed` |  |  | Populate test data (clinic setup) |
| POST | `/api/dev/clear` |  |  | Clear all data (reset for testing) |
| GET | `/api/health` |  |  | Health check (200 OK) |
| GET | `*` |  |  | SPA catchall (serves index.html for React routing) |

### Critical Implementation Details

**Authentication Middleware:**
```typescript
authenticateToken(req, res, next):
  - Reads JWT from cookie
  - Validates signature & expiry
  - Extracts { sub, role, email, displayName, patientId } into req.authUser
  - Passes to next handler; rejects if missing/invalid
```

**Patient Data Visibility:**
- `GET /api/fhir/Patient` is role-scoped:
   - PATIENT: own profile only
   - STAFF (ADMIN/NURSE/DOCTOR): patient registry access
- Active queue visibility is status-driven (not day-restricted for active encounters).
- Doctor matching uses canonicalized doctor-name comparison to tolerate title/casing/punctuation differences.

**Stock Transaction Semantics:**
- Frontend includes `stockActionHint` ('RESTOCK', 'BATCH_ADD', 'BATCH_REMOVE', 'EDIT')
- Backend creates `StockTransaction` record for audit trail
- Actions track: `{ userId, drugId, action, quantityChange, previousQuantity, newQuantity, reason }`

---

## Database Schema

### Prisma Data Model (13 Core Models + 4 Enums)

#### Enums

**AppRole**
```prisma
enum AppRole {
  ADMIN    // Full system access
  NURSE    // Patient registration, triage, dispensing
  DOCTOR   // Consultation, diagnosis, prescription
  PATIENT  // Self-service portal
}
```

**AppVisitStatus**
```prisma
enum AppVisitStatus {
  PENDING           // Waiting for nurse triage
  NURSE_COMPLETED   // Vitals entered, ready for doctor
  DOCTOR_COMPLETED  // Consultation done, ready to dispense
  DISPENSED         // Medications issued, visit complete
  LOCKED            // Archived (read-only)
}
```

**AppAppointmentStatus**
```prisma
enum AppAppointmentStatus {
  PENDING    // Online request submitted
  CONFIRMED  // Nurse confirmed slot
  ARRIVED    // Patient at clinic
  CANCELLED  // Appointment cancelled
  COMPLETED  // Visit finished
}
```

**StockAction**
```prisma
enum StockAction {
  RESTOCK       // New batch purchased
  BATCH_ADD     // Add to existing batch
  BATCH_REMOVE  // Remove (expired, damaged, etc)
  EDIT          // Metadata change
}
```

#### Models (13 Total)

**1. UserAccount (Authentication & Staff)**
- `id` (UUID, PK) - Primary key
- `email` (String, UNIQUE) - Login email
- `passwordHash` (String) - bcrypt hash (bcryptjs)
- `role` (AppRole) - ADMIN/NURSE/DOCTOR/PATIENT
- `displayName` (String?) - Full name
- `patientId` (UUID?, FK) - Links to Patient if staff is also patient
- `practitionerId` (UUID?, FK) - Links to Practitioner if staff is doctor
- `active` (Boolean, default true) - Admin can disable access
- `lastLoginAt` (DateTime?) - Last successful login timestamp
- `deletedAt` (DateTime?) - Soft delete marker
- `createdAt/updatedAt` (DateTime) - Audit timestamps
- **Indexes:** email, lastLoginAt, deletedAt, role, active
- **Relations:** Patient (1:?), Practitioner (1:?), StockTransaction (1:many)

**2. Patient (Core Clinical Record)**
- `id` (UUID, PK)
- `fhirId` (String, UNIQUE) - FHIR identifier
- `active` (Boolean, default true)
- `systemId` (String?, UNIQUE) - NIC / existing registration number (indexed)
- `familyName` (String?) - Surname
- `givenName` (String?) - First name
- `birthDate` (Date?) - Date of birth
- `gender` (String?) - "Male" | "Female"
- `phone` (String?)
- `deletedAt` (DateTime?) - Soft delete
- `resource` (JSON/JSONB) - Complete FHIR Patient resource + app-specific data
- **Indexes:** systemId (UNIQUE), familyName+givenName, birthDate, deletedAt
- **Relations:** Encounter (1:many), Observation (1:many), Condition (1:many), Appointment (1:many), MedicationRequest (1:many), MedicationDispense (1:many), UserAccount (1:many)

**3. Practitioner (Doctor/Staff Information)**
- `id` (UUID, PK)
- `fhirId` (String, UNIQUE)
- `active` (Boolean)
- `licenseNumber` (String?) - SLMC number for doctors
- `familyName/givenName` (String?)
- `email` (String?)
- `resource` (JSONB) - FHIR Practitioner resource
- **Indexes:** licenseNumber, familyName+givenName
- **Relations:** PractitionerRole (1:many), UserAccount (1:many)

**4. PractitionerRole (Role Assignment)**
- `id` (UUID, PK)
- `fhirId` (String, UNIQUE)
- `practitionerId` (UUID, FK) - Which practitioner
- `active` (Boolean)
- `roleCode` (String) - "doctor" | "nurse" | "admin"
- `specialtyCode` (String?) - e.g., "Cardiology"
- `telecom` (String?) - Contact info
- `resource` (JSONB) - FHIR PractitionerRole resource
- **Indexes:** practitionerId, roleCode
- **Relations:** Practitioner, Encounter (1:many), Appointment (1:many), MedicationRequest (1:many), MedicationDispense (1:many)

**5. Encounter (Clinical Visit)**
- `id` (UUID, PK)
- `fhirId` (String, UNIQUE) - FHIR identifier
- `patientId` (UUID, FK, CASCADE) - Which patient
- `attendingPractitionerRoleId` (UUID?, FK) - Assigned doctor
- `status` (String) - FHIR Encounter.status
- `classCode` (String?) - "AMB" (ambulatory), etc
- `serviceTypeCode` (String?) - "GENERAL", etc
- `appStatus` (AppVisitStatus?) - Custom app status (PENDING  NURSE_COMPLETED  DOCTOR_COMPLETED  DISPENSED  LOCKED)
- `periodStart` (DateTime, default now)
- `periodEnd` (DateTime?)
- `deletedAt` (DateTime?) - Soft delete (prevents cascade delete)
- `resource` (JSONB) - Full FHIR Encounter + app data (vitals, problems, prescriptions, etc)
- **Indexes:** patientId, status, appStatus, periodStart, deletedAt
- **Relations:** Patient (many:1, CASCADE), PractitionerRole (many:1), Observation (1:many, CASCADE), Condition (1:many, CASCADE), MedicationRequest (1:many, CASCADE), MedicationDispense (1:many, CASCADE), Appointment (1:many, CASCADE)

**6. Observation (Vitals, Lab Results, Mental Health Scores)**
- `id` (UUID, PK)
- `fhirId` (String, UNIQUE)
- `encounterId` (UUID, FK, CASCADE)
- `patientId` (UUID, FK, CASCADE)
- `categoryCode` (String?) - "vital-signs" | "laboratory" | "survey"
- `code` (String) - LOINC/SNOMED/internal code (indexed, e.g., "8480-6" for systolic BP)
- `status` (String) - FHIR Observation.status
- `effectiveDateTime` (DateTime, default now) - When measured
- `valueNumber` (Decimal?, 12,4) - Numeric value (height, weight, FBS, etc)
- `valueString` (String?) - Free text value
- `valueBoolean` (Boolean?)
- `unit` (String?) - "cm", "kg", "mmHg", "mg/dL", etc
- `interpretation` (String?) - "Normal", "High", "Low", "Critical"
- `isAbnormal` (Boolean?) - Flag for clinical alert
- `deletedAt` (DateTime?)
- `resource` (JSONB) - FHIR Observation resource
- **Indexes:** encounterId, patientId, categoryCode, code, effectiveDateTime, deletedAt
- **Relations:** Encounter (many:1, CASCADE), Patient (many:1, CASCADE)

**7. Condition (Diagnoses)**
- `id` (UUID, PK)
- `fhirId` (String, UNIQUE)
- `patientId` (UUID, FK, CASCADE)
- `encounterId` (UUID?, FK, CASCADE)
- `clinicalStatus` (String?) - "active" | "recurrence" | "remission" | "resolved"
- `verificationStatus` (String?) - "unconfirmed" | "confirmed" | "refuted"
- `code` (String) - ICD/SNOMED code (indexed, e.g., "I10" for hypertension)
- `categoryCode` (String?) - "problem-list-item" | "encounter-diagnosis"
- `onsetDateTime` (DateTime?) - When condition started
- `recordedDate` (DateTime, default now)
- `deletedAt` (DateTime?)
- `resource` (JSONB) - FHIR Condition resource
- **Indexes:** patientId, encounterId, code, clinicalStatus
- **Relations:** Patient (many:1, CASCADE), Encounter (many:1, CASCADE)

**8. MedicationRequest (Prescriptions)**
- `id` (UUID, PK)
- `fhirId` (String, UNIQUE)
- `patientId` (UUID, FK, CASCADE)
- `encounterId` (UUID, FK, CASCADE) - Which visit ordered during
- `requesterPractitionerRoleId` (UUID?, FK) - Doctor who ordered
- `status` (String) - "active", "completed", "cancelled"
- `intent` (String, default "order") - "order" | "plan" | "proposal"
- `medicationCode` (String, indexed) - Drug name/code
- `authoredOn` (DateTime, default now) - When prescribed
- `dosageText` (String?) - Human-readable dosage
- `quantityValue` (Decimal?, 12,4) - For dose
- `quantityUnit` (String?) - "tablet", "ml", etc
- `dispenseQuantityValue` (Decimal?, 12,4) - How much to dispense
- `note` (String?)
- `deletedAt` (DateTime?)
- `resource` (JSONB) - Full FHIR MedicationRequest + app data
- **Indexes:** patientId, encounterId, status, medicationCode, deletedAt
- **Relations:** Patient (many:1, CASCADE), Encounter (many:1, CASCADE), PractitionerRole (many:1), MedicationDispense (1:many)

**9. MedicationInventory (Drug Stock Batches)**
- `id` (UUID, PK) - Unique per batch
- `medicationCode` (String, indexed) - Drug name/code (same name can have multiple batches)
- `form` (String?) - "Tablet", "Capsule", "Liquid", "Inhaler", etc
- `strength` (String?) - "500mg", "10mg", etc
- `lotNumber` (String?) - Manufacturer batch/lot info
- `expiryDate` (Date?) - Expiration (indexed for checking expired stock)
- `quantityOnHand` (Decimal, 12,4) - Current stock (precision required for fractional units)
- `unit` (String?) - "tablet", "ml", "vial", etc
- `locationCode` (String?) - "Cabinet A", "Shelf 2", etc (indexed)
- `deletedAt` (DateTime?)
- `resource` (JSONB) - Metadata (purchasePrice, sellingPrice, brand, supplier info)
- **Indexes:** medicationCode, expiryDate, locationCode, deletedAt
- **Relations:** MedicationDispense (1:many), StockTransaction (1:many)

**10. StockTransaction (Audit Trail for Inventory)**
- `id` (UUID, PK)
- `timestamp` (DateTime, default now, indexed) - When action occurred
- `userId` (UUID, FK, CASCADE) - Which user performed action
- `drugId` (UUID, FK, CASCADE) - Which MedicationInventory batch
- `batchId` (String?) - Legacy batch reference
- `action` (StockAction) - RESTOCK | BATCH_ADD | BATCH_REMOVE | EDIT (indexed)
- `quantityChange` (Int) - amount
- `previousQuantity` (Int) - Stock before
- `newQuantity` (Int) - Stock after
- `reason` (String?) - Manual reason (removals require reason)
- `createdAt` (DateTime, default now)
- **Indexes:** timestamp, userId, drugId, action
- **Relations:** UserAccount (many:1, CASCADE), MedicationInventory (many:1, CASCADE)

**11. MedicationDispense (Medication Distribution)**
- `id` (UUID, PK)
- `fhirId` (String, UNIQUE)
- `status` (String) - "completed", "cancelled"
- `patientId` (UUID, FK, CASCADE)
- `encounterId` (UUID, FK, CASCADE)
- `medicationRequestId` (UUID?, FK) - Which prescription fulfilled
- `performerPractitionerRoleId` (UUID?, FK) - Who dispensed (nurse/pharmacist)
- `inventoryId` (UUID, FK) - Which batch used
- `medicationCode` (String, indexed) - Drug name
- `quantityValue` (Decimal, 12,4) - Amount dispensed
- `quantityUnit` (String)
- `whenPrepared` (DateTime?)
- `whenHandedOver` (DateTime, default now, indexed) - Transaction timestamp
- `note` (String?)
- `deletedAt` (DateTime?)
- `resource` (JSONB) - FHIR MedicationDispense resource
- **Indexes:** patientId, encounterId, medicationCode, status, whenHandedOver, deletedAt
- **Relations:** Patient (many:1, CASCADE), Encounter (many:1, CASCADE), MedicationRequest (many:1), PractitionerRole (many:1), MedicationInventory (many:1)

**12. Appointment (Scheduling)**
- `id` (UUID, PK)
- `fhirId` (String, UNIQUE)
- `patientId` (UUID, FK, CASCADE)
- `practitionerRoleId` (UUID?, FK) - Doctor assigned
- `encounterId` (UUID?, FK, CASCADE) - Linked encounter if visit completed
- `status` (String) - FHIR Appointment.status
- `appStatus` (AppAppointmentStatus?) - Custom: PENDING | CONFIRMED | ARRIVED | CANCELLED | COMPLETED
- `startAt` (DateTime, indexed) - Appointment start time
- `endAt` (DateTime?) - Appointment end time
- `reasonText` (String?) - Reason for visit
- `queueNumber` (Int?) - Position in queue
- `isWalkIn` (Boolean, default false) - Walk-in vs reserved
- `deletedAt` (DateTime?)
- `resource` (JSONB) - Full FHIR Appointment resource
- **Indexes:** patientId, practitionerRoleId, encounterId, status, appStatus, startAt, deletedAt
- **Relations:** Patient (many:1, CASCADE), PractitionerRole (many:1), Encounter (many:1, CASCADE)

**13. SystemConfig (Global Settings)**
- `id` (String, PK) - Fixed key (e.g., "clinic-main")
- `config` (JSONB) - AdminConfig object (vitals visibility, catalogs, doctor charges, print settings, etc)
- `createdAt/updatedAt` (DateTime)

**14. DoctorSchedule (Working Hours)**
- `id` (UUID, PK)
- `doctorName` (String, UNIQUE, indexed) - Doctor's name for lookup
- `workingDays` (JSONB) - Array of `{ dayOfWeek, startTime, endTime, slotDuration }`
- `createdAt/updatedAt` (DateTime)

**15. StaffCode (Registration Tokens)**
- `id` (String, PK) - Code string
- `role` (AppRole) - Which role to assign
- `createdAt/updatedAt` (DateTime)
- **Indexes:** role

### Key Data Relationships

```
UserAccount
   Patient (1 staff user  1 patient if user is also patient)
   Practitioner (1 staff user  1 practitioner if user is doctor)
   StockTransaction (1 user  many stock actions)

Patient
   Encounter (1 patient  many visits) [CASCADE delete if patient hard-deleted; soft-delete via deletedAt]
   Observation (vitals, labs linked to patient)
   Condition (diagnoses)
   Appointment (appointments requested/confirmed)
   MedicationRequest (prescriptions written)
   MedicationDispense (medications received)

Encounter (Clinical Visit)
   Observation (vitals recorded during visit)
   Condition (diagnoses made)
   MedicationRequest (prescriptions written)
   MedicationDispense (medications dispensed)

MedicationRequest
   MedicationDispense (1 prescription  many dispenses if split)

MedicationInventory
   MedicationDispense (1 batch  many dispenses until expired/depleted)
   StockTransaction (audit trail of quantity changes)
```

### Soft-Delete Pattern

All patient-related records use soft-delete via `deletedAt` column:
- Encounters with `deletedAt IS NOT NULL` are hidden from UI lists
- Backend filters: `where: { deletedAt: null }`
- Historical data preserved for compliance
- Physical deletion discouraged (uses CASCADE on foreign keys)

### JSONB Data Storage

Critical data stored as JSONB in `resource` column for extensibility:
- **Patient.resource:** Full FHIR Patient + appData (allergies, familyHistory, chronicConditions, regularMeds, bloodGroup, occupation, photoUrl)
- **Encounter.resource:** Vitals, investigations, problems, prescriptions, mentalHealth assessment, advice, doctorSummary, certificates, referrals
- **MedicationInventory.resource:** purchasePrice, sellingPrice, brand, supplier info
- **Observation.resource:** Full FHIR resource per measurement
- **Appointment.resource:** Full FHIR Appointment + custom queue data

---

## Data Flow Architecture

### Complete Patient Journey (Nurse  Doctor  Pharmacy)

```

 PATIENT REGISTRATION (Nurse or Patient Self-Service)               

                                                                     
  NURSE Flow:                    PATIENT Self-Service:              
  1. Click "Register Patient"    1. Access /patient-portal          
  2. PatientRegistration form    2. Click "Register"                
  3. POST /api/fhir/Patient      3. Email + NIC supplied            
     - Creates Patient record    4. POST /api/auth/register-patient 
     - Auto-creates password via  5. Links to existing Patient by NIC
       seed from NIC             6. Creates UserAccount (PATIENT)   
     - Auto-creates UserAccount  7. Auto-login                      
       (NURSE/ADMIN can register) END (Patient Portal access) 
     - systemId set to NIC          
  4. PatientRegistration stored   
     in Patient.appData (JSON)      
  5. Patient now in registry       
     without encounter              
   READY FOR TRIAGE       
                                   

               

 NURSE TRIAGE (Vital Signs Entry)                                   

                                                                      
  1. Nurse navigates Patient List  "Active Encounters" tab          
  2. Clicks on Patient  NurseScreening view opens                   
  3. Assigns physician (dropdown from doctors list)                  
  4. Enters biometrics:                                              
     - Height, Weight ( auto-calc BMI)                              
     - Temperature, BP (systolic/diastolic), Pulse, SpO2             
     - Respiratory Rate, Vision (L/R)                                
     - Optional: Pulse rhythm/volume (if configured)                 
  5. Optionally adds investigation orders (FBC, ECG, USS, etc)       
  6. Clicks "Save Triage"  POST /api/fhir/Encounter                
     - Creates Encounter record (status: PENDING  NURSE_COMPLETED)  
     - Stores all vitals in Observation (separate records per field) 
     - Stores in Encounter.appData.vitals (denormalized)            
     - Sets appStatus = NURSE_COMPLETED                              
  7. UI shows SUCCESS  Nurse lists refreshed                        
  8. Doctor's queue updated (patient now visible)                    
      PENDING FOR DOCTOR CONSULTATION                       
                                              

                                               

 DOCTOR CONSULTATION (Multiple Tabs/Sections)                       

                                                                      
  1. Doctor logs in  sees "Ready for Doctor" count in Dashboard     
  2. Clicks Patient List  filters to own assigned patients          
  3. Clicks patient  DoctorConsultation opens (multi-tab view)      
                                                                      
  4. OVERVIEW TAB:                                                   
     - Display nurse vitals (read-only or editable per config)       
     - ClinicalAlerts computed (BP high/low, FBS critical, etc)      
     - Past visit history shown (last 10 visits)                     
     - Medication history displayed                                  
                                                                      
  5. HISTORY TAB:                                                    
     - Persistent data from Patient record:                          
       - Allergies (multi-select from catalog, can add custom)       
       - Family History (multi-select, editable)                     
       - Chronic Conditions (multi-select, editable)                 
       - Regular Medications (list with dosage)                      
     - UPDATES TO PATIENT RECORD (persistent across visits)          
       - PATCH /api/fhir/Patient/:id                                 
                                                                      
  6. CLERKING TAB:                                                   
     - Presenting Complaints (free text)                             
     - Social/Lifestyle History (free text)                          
     - Examinations:                                                 
       - Physical Exam (6 systems: general, CVS, respiratory, abd,   
         CNS, musculoskeletal + focused exam free-text)              
       - Mental Health Screening (configurable tools with scoring)   
     - UPDATES STORED: In Encounter.appData (session-specific)       
                                                                      
  7. PLAN TAB:                                                       
     - Dashboard: Problems/diagnoses (free multi-entry form)         
     - Investigation Orders (tests ordered: FBC, ECG, etc)           
     - Digital Advice (bullet points)                                
     - Next Review Date (optional)                                   
     - Doctor Summary (free text clinical impression)                
                                                                      
  8. PRESCRIPTION TAB:                                               
     - Add Rx one at a time:                                         
       - Select medication (autocomplete from formulary)             
       - Dosage + frequency (BD/TDS/QDS/Mane/Nocte/PRN/6H, etc)      
       - Duration (days/weeks/months with number)                    
       - Special instructions (optional)                             
     - OR use "Repeat Last" to copy previous visit's Rx              
     - OR apply Drug Group template (pre-configured packages)        
     - DISPLAYS: Calculated total quantity (dosage  freq  days)    
     - Doctor Charge input (LKR, defaults to config value)           
     - Note to dispenser (optional special instructions)             
                                                                      
  9. PRINT PREVIEW:                                                  
     - Full encounter summary print (PDF or thermal)                 
     - Elements shown based on config toggles                        
                                                                      
  10. SAVE CONSULTATION:                                             
      - PATCH /api/fhir/Encounter/:id                                
        - appStatus  DOCTOR_COMPLETED                               
        - Stores all data in Encounter.appData                       
        - Creates MedicationRequest records for each Rx               
        - Creates Condition records for each diagnosis                
      - UI shows SUCCESS                                             
      - Encounter locked from nurse editing                          
       READY FOR PHARMACY DISPENSING                        
                                             

                                              

 PHARMACY DISPENSING (Medication Distribution)                      

                                                                    
  1. Nurse navigates to Dispensing view                            
  2. Displays all encounters with appStatus = DOCTOR_COMPLETED     
  3. For each patient:                                             
     - Shows patient name, ref ID, prescriptions                   
     - Lists each Rx with calculated qty needed                    
     - Qty to dispense field (pre-filled with calc qty)            
     - Doctor fee + medication total  Grand Total                 
                                                                    
  4. Nurse enters actual dispensed quantities:                     
     - May dispense less if stock insufficient                     
     - Must enter qty > 0 for all medications                      
                                                                    
  5. DISPENSE BUTTON clicked:                                      
      POST /api/fhir/MedicationDispense                           
        - For each Rx:                                             
          a) Find MedicationInventory with matching code/strength  
          b) Select batch with earliest expiry (FIFO)              
          c) Decrement quantityOnHand (transactional, Serializable) 
          d) Create StockTransaction (audit record)                
          e) Create MedicationDispense record (linking inventory)  
        - PATCH Encounter.appStatus  DISPENSED                    
        - Returns bill with itemized charges                       
                                                                    
  6. PRINT RECEIPT:                                                
     - BillPrint component shows:                                  
       - Patient info                                              
       - Each line item (drug  qty  price)                       
       - Doctor fee                                                
       - Total paid                                                
     - Modal allows thermal or normal paper print                  
     - PrintModal component handles window.print()                 
                                                                    
  7. ENCOUNTER LOCKED:                                             
     - appStatus = DISPENSED (or LOCKED after payment)             
     - No further edits allowed                                    
     - Encounter archived for historical view                      
     - Data remains queryable for reports                          
      VISIT COMPLETE                                       
                                             

```

### Stock Management Flow (Inventory Control)

```

 ADMIN STOCK MANAGEMENT                                        

                                                                
 1. INITIAL STATE:                                             
    - Drug formulary loaded from constants.ts (25 drugs)        
    - OR loaded from MedicationInventory via API on first load  
    - Grouped by medication code (name) + strength              
      (multiple batches possible per drug)                      
                                                                
 2. ADD NEW DRUG:                                              
    - Form: drug name, brand, form, strength, qty, exp date    
    - Validations:                                              
      - Name not empty, strength not empty, exp date future     
    - Action: Create new batch                                  
    - stockActionHint = BATCH_ADD                               
    - POST to PUT /api/fhir/MedicationInventory/sync            
                                                                
 3. RESTOCK EXISTING DRUG:                                     
    - Click restock button on drug group                        
    - Form: qty, brand override, strength, form, prices, exp   
    - Creates NEW BATCH (immutable batch design):               
      - New UUID for this restock batch                         
      - Becomes separate row in inventory                       
      - Sorted by expiry date (FIFO for dispensing)             
    - stockActionHint = BATCH_ADD (new batch)                   
    - Creates StockTransaction via PUT sync                     
                                                                
 4. BATCH QUANTITY ADJUST:                                     
    - Click adjust on specific batch (by expiry)                
    - Mode: ADD or REMOVE                                       
    - If REMOVE: must provide reason (damage, exp, etc)         
    - Updates quantityOnHand directly                           
    - stockActionHint = BATCH_ADD or BATCH_REMOVE               
    - Backend auto-creates StockTransaction                     
                                                                
 5. EDIT GENERIC PROPERTIES:                                   
    - Click edit icon on drug group name                        
    - Change proprietary name across all batches                
    - Updates all batches with same code                        
    - stockActionHint = EDIT                                    
                                                                
 6. TOGGLE DRUG ACTIVE/INACTIVE:                               
    - Checkbox on drug group                                    
    - Prevents selection in Rx forms when inactive              
    - stockActionHint = EDIT                                    
    - Does NOT delete inventory                                 
                                                                
 7. ACTIVITY LOG TAB:                                          
    - Loads GET /api/fhir/MedicationInventory/activity         
    - Shows all StockTransaction records:                       
      - Timestamp, user, drug, action, quantity change          
      - Reason (if BATCH_REMOVE)                                
    - CSV export available (exportToCSV utility)                
                                                                
 8. BATCHES EXPIRING SOON:                                     
    - Batches flagged if expiry within 45 days                  
    - Visual alert when restocking (will be priority batch)      
    - Encourage FIFO dispensing                                 
     INVENTORY CONTROLLED                               
                                  

```

### Admin Configuration Flow

```

 ADMIN CONFIGURATION                                           

                                                                
 1. SYSTEM CONFIG SECTIONS:                                   
    (All changes via AdminConfig.tsx  onSave  PUT /api/...)   
                                                                
    a) VISIBLE VITALS (toggles for nurse triage):              
       - Height, Weight, BMI, Temperature, BP (systolic/dias)  
       - Heart Rate, SpO2, Respiratory Rate, Vision            
       - Disabled vitals hidden from NurseScreening form        
       - Stored in adminConfig.visibleVitals                   
                                                                
    b) CLINICAL CLERKING FIELDS (toggles for doctor):         
       - Presenting Complaints, Social/Lifestyle History       
       - Physical Examination, Mental Health Modules            
       - Disabled sections hidden from DoctorConsultation       
       - Stored in adminConfig.visibleClerkingFields            
                                                                
    c) PRINTABLE REPORT ELEMENTS (toggles for print):         
       - Show clinic header/footer, patient info, vitals        
       - Show history, exam, mental health, advice, summary     
       - Show prescription, diagnosis, investigations            
       - Controls PrintableReport component rendering           
       - Stored in adminConfig.printSettings                    
                                                                
    d) MEDICAL CERTIFICATE ELEMENTS (toggles):                
       - Show diagnosis, duration, fit status, remarks          
       - Stored in adminConfig.certificateSettings              
                                                                
    e) REFERRAL ELEMENTS (toggles):                           
       - Show clinical summary, reason, specialty               
       - Stored in adminConfig.referralSettings                 
                                                                
    f) DOCTOR MANAGEMENT:                                     
       - Add/remove doctors from dropdown list                  
       - Set doctor consultation charges (LKR)                  
       - Stored in doctors array + doctorCharges map            
                                                                
    g) DRUG GROUPS (Cabinet Manager):                          
       - Create drug group (multi-drug template)                
       - Add medications with dosage/frequency                  
       - Quick-apply in Rx entry (reduces entry time)           
       - Stored in drugGroups array                             
                                                                
    h) STAFF CODES (Registration):                            
       - Generate codes for nurse/doctor/admin staff signup     
       - Assign role per code                                   
       - Revoke codes (disable future signups)                  
       - Stored in StaffCode model                              
                                                                
    i) STAFF ACCESS CONTROL:                                   
       - List all staff users with roles                        
       - Enable/disable individual staff access (soft lock)      
       - Prevented staff can't login                            
       - Updates UserAccount.active flag                        
                                                                
    j) VITAL THRESHOLDS (Clinical Alerts):                    
       - BP systolic/diastolic high/low limits                  
       - BMI overweight/obese thresholds                        
       - FBS high/emergency levels                              
       - SpO2/pulse low/high triggers                           
       - Used in ClinicalAlerts.tsx for alerts display          
       - Stored in adminConfig.vitalsThresholds                 
                                                                
    k) PATIENT PORTAL SETTINGS (if patient module enabled):   
       - Show / hide portal sections                            
       - Allow appointment requests                             
       - Show vital trends, prescriptions, documents            
       - Stored in adminConfig.portalSettings                   
                                                                
    l) ANALYTICS DISPLAY SETTINGS:                            
       - Toggle revenue, profit, patient volume displays        
       - Show low stock, expired batches, inventory value       
       - Show clinical impressions trend, population health     
       - Stored in adminConfig.analyticsDisplaySettings         
                                                                
 2. SAVE CONFIG:                                              
    - PUT /api/admin/config { config: AdminConfig }            
    - Entire config object persisted to SystemConfig table      
    - Frontend scroll position preserved during save            
    - Config re-fetched and distributed to all components      
     SYSTEM CONFIGURED                                 
                               

```

---

## Hook-to-Endpoint Mapping

### Custom Hooks Architecture

**8 Domain-Specific Hooks** coordinate data and API calls:

#### 1. `useEMRState()` (Central State Management)

**Location:** [hooks/useEMRState.ts](hooks/useEMRState.ts)

**Manages:**
- `currentUser` (AuthTokenPayload)
- `userRole` (ADMIN/NURSE/DOCTOR/PATIENT)
- `currentView` (ViewState)
- `selectedPatient`, `activeVisit`
- `patients`, `visits`, `appointments`, `doctors`, `drugStocks`
- `adminConfig`, `loggedInPatientId`

**Key Methods Exposed:**

| Method | Endpoint Called | Purpose |
|--------|-----------|---------|
| `handleLogin(email, password)` | `POST /api/auth/login` | Authenticate user |
| `handleLogout()` | `POST /api/auth/logout` | Clear session |
| `handleRegisterPatient(data)` | `POST /api/fhir/Patient` (nurse) or `/api/auth/register-patient` (self) | Create patient |
| `handleUpdatePatient(id, updates)` | `PATCH /api/fhir/Patient/:id` | Modify demographics/history |
| `handlePatientSelect(patient)` | None (state update) | Set selectedPatient + fetch activeVisit |
| `handleNurseSave(visitData)` | `POST /api/fhir/Encounter` | Create/update nurse triage |
| `handleDoctorComplete(visitUpdate)` | `PATCH /api/fhir/Encounter/:id` | Save doctor consultation |
| `handleDispense(visitId, prescriptions)` | `POST /api/fhir/MedicationDispense` (per Rx) | Dispense medications |
| `handleAddWalkIn(apt)` | `POST /api/fhir/Appointment` | Register walk-in patient |
| `handleUpdateAppointmentStatus(id, status)` | `PATCH /api/fhir/Appointment/:id` | Change appointment status |
| `setCurrentView(view)` | None | Switch view (persisted to localStorage) |
| `setAdminConfig(config)` | `PUT /api/admin/config` | Save system settings |

**Data Fetching Strategy:**
- Auth checked on mount via `GET /api/auth/me`
- Inventory loaded after auth via `GET /api/fhir/MedicationInventory`
- Patient/visit/appointment lists NOT auto-fetched; loaded on component mount
- Mutations trigger list refresh

#### 2. `usePatients()` (Patient Registry)

**Location:** [hooks/usePatients.ts](hooks/usePatients.ts)

**Purpose:** Fetch and manage patient list

**Endpoints:**
- `GET /api/fhir/Patient` - Fetch all patients
- `POST /api/fhir/Patient` - Create patient (wrapped by useEMRState)
- `PATCH /api/fhir/Patient/:id` - Update patient (wrapped)

**Provides:**
- `patients` array
- `loading` state
- `error` messages

#### 3. `useVisits()` (Encounter Management)

**Location:** [hooks/useVisits.ts](hooks/useVisits.ts)

**Purpose:** Manage encounters/visits for a patient

**Endpoints:**
- `GET /api/fhir/Encounter` - List encounters
- `GET /api/fhir/Encounter/:id` - Get single encounter
- `POST /api/fhir/Encounter` - Create new encounter
- `PATCH /api/fhir/Encounter/:id` - Update encounter

**Provides:**
- `visits` array
- `activeVisit` object
- `updateVisit(visitId, data)` function

#### 4. `useDoctors()` (Practitioner Registry)

**Location:** [hooks/useDoctors.ts](hooks/useDoctors.ts)

**Purpose:** List doctors for assignment/scheduling

**Endpoints:**
- `GET /api/admin/doctors` - List all active doctors

**Provides:**
- `doctors` array (with name, uid, active, schedule)

#### 5. `useAppointments()` (Scheduling)

**Location:** [hooks/useAppointments.ts](hooks/useAppointments.ts)

**Purpose:** Manage appointment requests and queue

**Endpoints:**
- `GET /api/fhir/Appointment` - List appointments
- `POST /api/fhir/Appointment` - Create appointment
- `PATCH /api/fhir/Appointment/:id` - Update status

**Provides:**
- `appointments` array
- `createAppointment(data)` function
- `updateAppointmentStatus(id, status)` function

#### 6. `useAdmin()` (Administration)

**Location:** [hooks/useAdmin.ts](hooks/useAdmin.ts)

**Purpose:** Fetch and manage admin settings

**Endpoints:**
- `GET /api/admin/config` - Fetch system configuration
- `PUT /api/admin/config` - Save configuration
- `GET /api/admin/staff-users` - List staff
- `PATCH /api/admin/staff-users/:id/access` - Toggle staff access
- `GET /api/admin/doctor-schedules` - Fetch schedules
- `PUT /api/admin/doctor-schedules` - Save schedules
- `GET /api/admin/staff-codes` - List registration codes
- `POST /api/admin/staff-codes` - Create code
- `DELETE /api/admin/staff-codes/:id` - Revoke code

**Provides:**
- `adminConfig` object
- `updateConfig(config)` function
- `doctorSchedules` array

#### 7. `usePrescription()` (Medication Ordering)

**Location:** [hooks/usePrescription.ts](hooks/usePrescription.ts)

**Purpose:** Manage prescription entry and drug groups

**Input:**
- `initialPrescriptions` from Visit.prescriptions
- `drugStocks` from inventory

**Provides:**
- `prescriptions` array (current Rx entries)
- `addPrescription(rx)` function
- `addDrugGroup(groupId)` function (applies template)
- `handleRepeatLastRx()` function (copy from history)
- `selectedDrugName`, `rxConfig` for UI state

**No Direct Endpoints:** Encapsulates prescription form logic; actual save via parent's `handleDoctorComplete`  `PATCH /api/fhir/Encounter/:id`

#### 8. `useMentalHealth()` (Screening)

**Location:** [hooks/useMentalHealth.ts](hooks/useMentalHealth.ts)

**Purpose:** Manage mental health assessment scoring

**Input:**
- `initialAssessments` from Visit.mentalHealth.assessments
- `initialNotes` from Visit.mentalHealth.notes

**Provides:**
- `mhAssessments` array
- `mhNotes` string
- `handleScoreMH(toolId, answers)` function (calculates score/risk)

**No Direct Endpoints:** Scoring logic only; save via parent's `handleDoctorComplete`

---

## Component File Inventory

### Total: 59 Components + 1 Error Boundary

**Directory Structure:**

```
components/
 [Core Container Components]
 [Patient Management]
 [Clinical Workflow]
 [Pharmacy Operations]
 [Administration]
 [Patient Portal]
 [Investigations & Lab]
 [Shared/Utility Components]
 [subfolders: investigations/, portal/]
```

### Complete Component List

**Type A: Page-Level Container Components (15)**

Render full-screen views, manage major data flows:

1. **Login.tsx** - Authentication form (email/password); calls `onLogin(email, password)`
2. **Dashboard.tsx** - Role-specific overview with stat cards, live feed, queue counts
3. **PatientList.tsx** - Registry with 3 tabs (Active/Fulfilled/Total); patient search & filtering
4. **PatientRegistration.tsx** - Form for new/edit patient (demographics, history, allergies)
5. **NurseScreening.tsx** - Triage interface: vitals input, investigation orders, doctor assignment
6. **DoctorConsultation.tsx** - Major multi-tab interface (overview, history, clerking, exams, plan, Rx, print)
7. **Dispensing.tsx** - Pharmacy view: pending prescriptions, qty entry, billing, receipt print
8. **StockManagement.tsx** - Inventory control: add drug, restock, batch adjust, activity log
9. **AdminConfig.tsx** - System settings: vitals toggle, fhir fieldsfields, print options, doctor charges
10. **AdminDashboard.tsx** - Analytics: revenue, profit, patient volume, trends, low stock alerts
11. **CertificatesReferrals.tsx** - Medical certificate & specialist referral generation
12. **AppointmentManager.tsx** - Online appointment requests & walk-in queue management
13. **ScheduleManager.tsx** - Doctor working hours configuration (days, times, slot duration)
14. **InvestigationModule.tsx** - Lab results ordering and review
15. **PatientPortal.tsx** - Patient self-service view (appointments, vitals trends, documents)

**Type B: Clinical Workflow Components (12)**

Support doctor consultation and patient assessment:

16. **ConsultationHeader.tsx** - Patient name, age, vital summary header
17. **VitalsGrid.tsx** - Read-only display of nurse vitals with abnormal flags
18. **ClinicalAlerts.tsx** - Red alerts for high BP, critical glucose, low O2, etc
19. **VitalsInput.tsx** - Single vital field input (number, limits, error display)
20. **MedicalHistoryReflection.tsx** - Allergies, family history, chronic conditions multi-select
21. **ClerkingSection.tsx** - Presenting complaints, social history free text
22. **SystemicExaminationSection.tsx** - Physical exam (CVS, respiratory, abdomen, CNS, etc)
23. **DiagnosticsSection.tsx** - Investigation order entry (FBC, ECG, USS, etc)
24. **DiagnosisSection.tsx** - Problem list entry (diagnosis + notes)
25. **PrescriptionSection.tsx** - Medication ordering (search, dosage, frequency, duration)
26. **AdviceSection.tsx** - Patient advice bullet points entry
27. **PastRecordsView.tsx** - Historical visit summaries (read-only)

**Type C: Pharmacy Components (4)**

28. **BillPrint.tsx** - Itemized receipt (patient, drugs, prices, total)
29. **PrintModal.tsx** - Print dialog (thermal vs normal paper, window.print)
30. **PrintableReport.tsx** - Full encounter summary for printing (configurable sections)
31. **FinancialNotes.tsx** - Doctor charge entry, payment tracking

**Type D: Configuration/Management Components (8)**

32. **AdminDashboard.tsx** - (mentioned above; also includes reports)
33. **CatalogManager.tsx** - Edit investigation/diagnosis/allergy catalogs
34. **DrugGroupsConfig.tsx** - Create/manage drug group templates (cabinet presets)
35. **StaffCodeManager.tsx** - Generate/revoke staff registration codes
36. **StaffAccessManager.tsx** - Enable/disable staff access (soft lock accounts)
37. **StaffRegistration.tsx** - New staff signup form
38. **Layout.tsx** - Main app shell: sidebar nav, user info, logout button
39. **ErrorBoundary.tsx** - Error catch component (graceful error display)

**Type E: Patient Self-Service (4)**

40. **PatientPortal.tsx** - Main patient view
41. **PatientLinkOrRegister.tsx** - Patient linking workflow (existingself register)
42. **Portal.tsx** - Portal dashboard/subview container
43. **[portal/ subfolder components]** - Portal sub-pages (appointments, trends, documents)

**Type F: Investigations & Lab (2)**

44. **InvestigationEntry.tsx** - Single test entry (name, value, reference range)
45. **LabResultsReview.tsx** - Abnormal result highlighting

**Type G: Shared/Utility Components (8)**

46. **SearchableSelect.tsx** - Dropdown with search/filter (doctors, drugs, diagnoses)
47. **FormField.tsx** - Reusable form field wrapper (label, input, error)
48. **PatientSummaryCard.tsx** - Mini patient card (name, ID, last visit)
49. **TrendAnalysis.tsx** - Chart component for vital trends over time
50. **AlertCircle.tsx** - Clinical alert badge
51. **MentalHealthAssessmentModule.tsx** - Mental health tool scoring UI
52. **(Other minor utility components)** - Date pickers, small UI widgets

**Type H: Portal Subfolder (59 = multiple portal pages)**

```
components/portal/
 PortalAppointments.tsx - View/request appointments
 PortalVitalsTrends.tsx - Graphical vital trends
 PortalDocuments.tsx - Downloadable visit summaries
 PortalPrescriptions.tsx - Current/past prescriptions
 [other portal pages]
```

**Type I: Investigations Subfolder**

```
components/investigations/
 InvestigationRequestForm.tsx - Order tests
 InvestigationResultsTable.tsx - Display results
 InvestigationTrendChart.tsx - Results over time
```

### Component Dependencies

```
App.tsx (root router)
   Layout.tsx (shell)
       Dashboard.tsx
       PatientList.tsx  PatientSummaryCard.tsx
                           SearchableSelect.tsx
       PatientRegistration.tsx  FormField.tsx
                                    MedicalHistoryReflection.tsx
       NurseScreening.tsx  VitalsInput.tsx ( 10)
                               PatientSummaryCard.tsx
                               InvestigationEntry.tsx
                               SearchableSelect.tsx
       DoctorConsultation.tsx  ConsultationHeader.tsx
                                 VitalsGrid.tsx
                                 ClinicalAlerts.tsx
                                 PastRecordsView.tsx
                                 MedicalHistoryReflection.tsx
                                 ClerkingSection.tsx
                                 SystemicExaminationSection.tsx
                                 DiagnosticsSection.tsx
                                 DiagnosisSection.tsx
                                 PrescriptionSection.tsx  SearchableSelect.tsx
                                                            (usePrescription hook)
                                 AdviceSection.tsx
                                 FinancialNotes.tsx
                                 PrintableReport.tsx
                                 PrintModal.tsx  BillPrint.tsx
       Dispensing.tsx  BillPrint.tsx
                                PrintModal.tsx
       StockManagement.tsx
       AdminConfig.tsx  CatalogManager.tsx
                           DrugGroupsConfig.tsx
                           StaffCodeManager.tsx
                           StaffAccessManager.tsx
       AdminDashboard.tsx
       CertificatesReferrals.tsx
       AppointmentManager.tsx  SearchableSelect.tsx
       ScheduleManager.tsx
       InvestigationModule.tsx  InvestigationEntry.tsx
                                   LabResultsReview.tsx
       PatientPortal.tsx  Portal.tsx
                                   [portal/ subcomponents]
       ErrorBoundary.tsx (wraps all)
```

---

## UI Element Maps

### Core Screen Button & Color Specifications

**Color Palette Used Across App:**
- **Primary Teal:** `#0f766e` / `bg-teal-600` / `text-teal-600` / `border-teal-600`
- **Primary Dark:** `#102a3a` / `bg-slate-900` (sidebar)
- **Secondary Teal:** `#3b8b88` / `bg-teal-500` (hover states, selected items)
- **Light Teal:** `bg-teal-50` / `text-teal-700` (backgrounds, accents)
- **Slate Shades:** `bg-slate-50`, `bg-white`, `bg-slate-100`, `text-slate-700`, `text-slate-500`, `border-slate-200`
- **Status Colors:**
  - Success: `#10b981` / `bg-emerald-500` / `text-emerald-600`
  - Warning: `#f59e0b` / `bg-amber-50` / `border-amber-100`
  - Danger: `#ef4444` / `bg-rose-50` / `text-rose-600`
  - Info: `#3b82f6` / `bg-blue-50`
- **Icon Colors:** Lucide icons inherit text color; specific colors for context icons

---

### 1. Layout.tsx (Sidebar + Header Navigation)

**Location: Fixed left sidebar (md:flex, hidden mobile)**

**Sidebar Elements:**

| Element | Type | Color | Location | Action |
|---------|------|-------|----------|--------|
| Logo (EMRFlex) | Text + Icon | Text: white, Icon: `#102a3a` border-white/20 | Top-left | None (branding) |
| Menu Items | Button (list) | Active: `bg-[#3b8b88] text-white font-semibold` | Left sidebar nav | `onClick={() => onChangeView(item.id)}` |
| | | Inactive: `text-slate-400 hover:bg-white/5` | | |
| Logout Button | Button | Border-white/20, hover:bg-white/10, text-slate-400 | Bottom sidebar | `onClick={onLogout}` |
| User Profile Card | Card | bg-white/5, border-white/10 | Bottom sidebar | Avatar (user initial) |
| Time Display | Text | Text-white (date), text-teal-300 (time) | Bottom sidebar | Real-time update (1s interval) |

**Mobile Fallback (md:hidden):**
- Horizontal tab bar at top
- Selected: `border-teal-600 bg-teal-50 text-teal-700`
- Unselected: `border-slate-200 bg-white text-slate-600`

---

### 2. Dashboard.tsx (Overview & Stat Cards)

**Top Header:**

| Element | Type | Color | Location | Content |
|---------|------|-------|----------|---------|
| Heading | H2 | `text-2xl font-bold text-slate-900` | Top-left | "Practice Overview" |
| Subheading | P | `text-slate-500 font-medium text-sm` | Below heading | "Current date (weekday, month, day)" |

**Stat Cards Grid (4-6 cards, responsive layout):**

| Card | Title | Value | Icon Color | Clickable | Action |
|------|-------|-------|------------|-----------|--------|
| Triage Queue | "Pending Triage" | Number | `bg-amber-100` (icon box) | Yes | `onAction('PATIENT_LIST', {...})` |
| Doctor Queue | "Ready for Doctor" | Number | `bg-blue-100` | Yes | Filter to doctor queue |
| Pending Pharmacy | "Awaiting Dispensing" | Number | `bg-purple-100` | Yes | Navigate to Dispensing |
| Active Encounters | "Live Encounters" | Number | `bg-emerald-100` | No |  |
| Fulfilled Today | "Closed Today" | Number | `bg-slate-100` | No |  |
| Low Stock Alerts | "Low Stock" | Count | `bg-red-100` | Yes | Navigate to StockManagement |

**Each Card Structure:**
- Card: `bg-white p-6 rounded-2xl border border-slate-200 shadow-sm`
- Clickable: `cursor-pointer hover:shadow-md hover:-translate-y-1 transition-all`
- Icon Box: `w-12 h-12 rounded-xl {color} text-white`
- Title: `text-xs font-semibold text-slate-500 mb-1`
- Value: `text-3xl font-bold text-slate-900`
- Subtext: `text-xs text-slate-500 font-medium` (optional trend)

**Live Feed Section (Below Cards):**

| Element | Type | Color | Purpose |
|---------|------|-------|---------|
| Feed Title | H3 | `text-xs font-black text-slate-400 uppercase` | "Live Activity Feed" |
| Feed Item | Card | Status-dependent | Shows patient, action, status |
| | | PENDING: `text-amber-600` | Patient waiting triage |
| | | NURSE_COMPLETED: `text-blue-600` | Ready for doctor |
| | | DOCTOR_COMPLETED: `text-purple-600` | Awaiting pharmacy |
| | | DISPENSED: `text-emerald-600` | Visit closed |
| Clickable Row | Click handler | Lighter bg on hover | Routes to Patient List with filter |

---

### 3. PatientList.tsx (Registry with Tabs)

**Tab Bar (top border):**

| Tab | Active State | Inactive State | Filter |
|-----|--------------|----------------|--------|
| Active Encounters | `border-b-2 border-[#0f766e] bg-white text-[#0f766e]` | `text-slate-500 hover:text-slate-700` | Today's PENDING/NURSE_COMPLETED/DOCTOR_COMPLETED |
| Fulfilled Today | `border-b-2 border-[#0f766e] bg-white text-[#0f766e]` | `text-slate-500 hover:text-slate-700` | Today's DISPENSED/LOCKED |
| Total Registry | `border-b-2 border-[#0f766e] bg-white text-[#0f766e]` | `text-slate-500 hover:text-slate-700` | All patients, no date filter |

**Toolbar (below tabs):**

| Element | Type | Color | Purpose |
|---------|------|-------|---------|
| Search input | Input | Border-slate-200, focus:border-[#3b8b88] focus:ring-4 ring-teal-50 | Search by name, ID, NIC |
| Doctor filter (Nurse view) | Select | Same focus colors | Filter encounters by assigned doctor |
| Register Button (Nurse) | Button | `bg-white border border-slate-200 text-slate-400 hover:bg-teal-50 hover:text-teal-600` | `onClick={onNewPatient}`  REGISTER_PATIENT view |

**Patient List Rows:**

| Column | Type | Color/Style | On Click |
|--------|------|-----------|----------|
| Patient Name | Link | `text-slate-800 hover:text-teal-600` | `onSelect(patient)`  NURSE_ENTRY or DOCTOR_CONSULT |
| Patient ID | Small text | `text-xs font-bold text-slate-400` |  |
| Visit Status | Badge | PENDING: `bg-amber-50 text-amber-700` |  |
| | | NURSE_COMPLETED: `bg-blue-50 text-blue-700` |  |
| | | DOCTOR_COMPLETED: `bg-purple-50 text-purple-700` |  |
| | | DISPENSED: `bg-emerald-50 text-emerald-700` |  |
| Actions | Buttons | `Edit`: teal, `Investigations`: blue, `Delete`: red | `onEdit()`, `onViewInvestigations()` |

---

### 4. NurseScreening.tsx (Triage Form)

**Header Section:**

| Element | Type | Color | Content |
|---------|------|-------|---------|
| Title | H2 | `text-3xl font-bold text-slate-900 flex items-center gap-3` | Icon: `Activity` (indigo), "Clinical Triage" |
| Patient Name | Subtext | `font-bold text-indigo-700 text-lg` | "Patient Name" |
| Patient Ref | Small text | `text-xs font-bold text-slate-400 uppercase` | "Ref: PATIENT_NUMBER" |
| Doctor Assign | Card | `bg-white p-4 rounded-2xl border border-slate-200` | Dropdown with doctor list |

**Biometrics Card:**

| Input Field | Type | Limit | Unit |
|------------|------|-------|------|
| Height | Number | 50250 | cm |
| Weight | Number | 1500 | kg |
| BMI | Number (disabled) |  | kg/m (auto-calc from HW) |
| Temperature | Number | 3542 | C |
| Systolic BP | Number | 50250 | mmHg |
| Diastolic BP | Number | 30150 | mmHg |
| Heart Rate | Number | 30200 | bpm |
| SpO2 | Number | 0100 | % |
| Respiratory Rate | Number | 560 | /min |
| Vision (L/R) | Select |  | 6/6, 6/9, 6/12, etc |
| Pulse Volume | Select |  | Normal, Weak, Bounding |
| Pulse Rhythm | Select |  | Regular, Irregular |

**Each input:**
- Label: `text-[10px] font-bold text-slate-400 uppercase`
- Input: `bg-white border border-slate-200 rounded-xl focus:border-indigo-600 focus:ring-4 ring-indigo-50`
- Error: `text-xs text-red-600 font-semibold` (displayed below field if validation fails)

**Investigation Orders Section:**

| Element | Type | Purpose |
|---------|------|---------|
| Add Button | Button | `bg-indigo-600 text-white` |  Add FBC, ECG, USS, etc |
| Order List | List items | Small `bg-slate-50` boxes | Shows selected tests |
| Remove () | Icon button | Small red/gray | Delete order |

**Save/Cancel Buttons:**

| Button | Color | Action |
|--------|-------|--------|
| Save Triage | `bg-indigo-600 text-white font-black` | Validate + POST /api/fhir/Encounter |
| Cancel | `bg-white border border-slate-200 text-slate-600` | setCurrentView('PATIENT_LIST') |

---

### 5. DoctorConsultation.tsx (Multi-Tab Interface)

**Tab Navigation (horizontal tabs, underline style):**

Currently visible tabs based on activeTab state:

| Tab | Icon | Color (active) | Content |
|-----|------|----------------|---------|
| Overview | Eye | `text-teal-600` | Vitals, alerts, past history |
| History | History | `text-teal-600` | Allergies, family history, chronic conditions |
| Clerking | Stethoscope | `text-teal-600` | Complaints, social history |
| Exam | Activity | `text-teal-600` | Physical examination |
| Investigations | FlaskConical | `text-teal-600` | Lab orders |
| Diagnosis | AlertCircle | `text-teal-600` | Problems list |
| Prescription | Pill | `text-teal-600` | Medication orders |
| Print | Printer | `text-teal-600` | Preview & print options |

**Overview Tab - Vitals Display:**

| Element | Type | Color | Style |
|---------|------|-------|-------|
| Vitals Grid | Grid (2+ cols) | Responsive | Displays nurse vitals read-only OR edit mode |
| Abnormal Flag | Badge | `bg-red-50 text-red-600` | Shows if value outside threshold |
| ClinicalAlerts | Alert box | `border-red-200 bg-red-50 text-red-700` | Red alerts for BP high, FBS critical, SpO2 low |

**History Tab - Persistent Data Edit:**

| Section | Type | Color | Default |
|---------|------|-------|---------|
| Allergies | Multi-select | `border-teal-600 bg-teal-50` (selected) | `patient.allergies` |
| Family History | Multi-select | Same | `patient.familyHistory` |
| Chronic Conditions | Multi-select | Same | `patient.chronicConditions` |
| Regular Meds | Multi-select Rx | Same | `patient.regularMeds` |
| Add Custom | Input + Add button | `bg-white border border-slate-200` | Free-text add |

**Clerking Tab:**

| Section | Type | UI | Purpose |
|---------|------|----|----|
| Presenting Complaints | TextArea | `bg-white p-4 rounded-2xl border border-slate-200` | Doctor describes patient's reasons for visit |
| Social/Lifestyle History | TextArea | Same | Occupational exposure, habits, environment |

**Exam Tab:**

| Section | Label | Input Type |
|---------|-------|-----------|
| General Appearance | "Satisfactory" | Select dropdown |
| CVS | "Normal" | Select |
| Respiratory | "Normal" | Select |
| Abdomen | "Normal" | Select |
| CNS | "Normal" | Select |
| Musculoskeletal | "Normal" | Select |
| Focused Exam | Free text | TextArea |

**Investigations Tab:**

| Element | Type | Color |
|---------|------|-------|
| Test dropdown | Select (searchable) | `border-slate-200 focus:border-teal-600` |
| Priority | Radio (Routine/Urgent) | `text-slate-600` |
| Reason | TextArea | `bg-white border border-slate-200` |
| Add Button | Button | `bg-teal-600 text-white` |
| Order List | List items | `bg-slate-50 p-3 rounded-lg` |

**Diagnosis Tab:**

| Element | Type | Purpose |
|---------|------|---------|
| Problem dropdown | Select | Choose from catalog |
| Is New? | Checkbox | Mark problem as new vs known |
| Notes | TextArea | Clinical notes on problem |
| Add Button | Button | `bg-teal-600 text-white` |
| Problem List | List items | `bg-slate-50` boxes, remove button () |

**Prescription Tab:**

| Element | Type | Color/Style |
|---------|------|------------|
| Medication select | Searchable dropdown | `border-slate-200 focus:border-teal-600` |
| Dosage input | Number | `bg-white border` |
| Frequency select | Dropdown (BD/TDS/QDS/PRN/etc) | Same |
| Duration (value + unit) | Number + Dropdown | Same |
| Instructions | TextArea | Optional |
| Add Rx Button | Button | `bg-teal-600 text-white` |
| **Repeat Last** | Button (if history exists) | `bg-slate-500 text-white` |
| **Apply Drug Group** | Button | `bg-slate-500 text-white` |
| Rx List | List items | `bg-slate-50 p-4 rounded-2xl` |
| | | Each: drug name, dosage, freq, duration |
| | Remove () | Red/gray icon | Delete from list |
| Calc Qty Display | Small text | `text-teal-600 font-bold` | Shows calculated qty to dispense |
| Doctor Charge | Number input | `bg-white border` | LKR amount |
| Note to Dispenser | TextArea | `bg-slate-50` | Special instructions for pharmacy |

**Print Tab:**

| Element | Type | Action |
|---------|------|--------|
| Preview Button | Button | `onClick={() => { setShowPreview(true); setPreviewType('encounter'); }}` |
| Print Button | Button | Opens print modal |
| Paper Type (normal/thermal) | Radio | Selects paper size |

**Save Buttons (bottom):**

| Button | Color | Action |
|--------|-------|--------|
| Save Consultation | `bg-teal-600 text-white font-black uppercase` | Validate all fields + PATCH /api/fhir/Encounter/:id |
| Cancel | `bg-white border border-slate-200 text-slate-600` | setCurrentView('PATIENT_LIST') |

---

### 6. Dispensing.tsx (Pharmacy Operations)

**Header:**

| Element | Type | Color | Content |
|---------|------|-------|---------|
| Title | H2 | `text-2xl font-black text-slate-800 flex items-center gap-3` | Icon: `Pill` (teal), "Clinical Pharmacy Unit" |
| Subtitle | P | `text-slate-500 font-medium mt-1` | "Dispense ordered treatment courses and collect payments." |

**Prescription Card (per pending encounter):**

Card Structure: `bg-white border border-slate-200 rounded-[40px] p-8 shadow-xl hover:shadow-2xl border-l-8 border-l-teal-600`

| Section | Type | Color | Content |
|---------|------|-------|---------|
| Patient Name | H3 | `font-black text-slate-800 uppercase` | Patient full name |
| Patient Ref | Small | `text-[10px] text-slate-400 font-black uppercase` | "PATIENT REF: PATIENT_NUMBER" |
| Total to Collect | Bold number | `text-2xl font-black text-teal-600` | Grand total (LKR) |
| Doctor's Note (if present) | Alert box | `bg-amber-50 border border-amber-100 p-4 rounded-2xl` | Special instructions |

**Medication List (within card):**

Per prescription row:

| Column | Type | Color/Style | Content |
|--------|------|------------|---------|
| Drug Icon | Icon | `text-teal-600` | Tablet/Pill icon |
| Drug Name + Strength | Bold text | `font-black text-slate-800` | "Paracetamol 500mg" |
| Brand (if exists) | Badge | `text-[9px] bg-white border border-slate-200 text-slate-400 px-2 py-0.5 rounded-full` | "Brand: Panadol" |
| Dosage + Frequency | Small text | `text-[11px] text-slate-500 font-bold uppercase` | "1 tablet  BD for 5 days" |
| Calculated Qty | Small text | `text-[10px] text-teal-600 font-black uppercase` | " Calculated Required: 10 Units" |
| **Qty to Issue** Input | Number input | `bg-white border border-slate-200 rounded-xl w-32` | Editable; can dispense less |

**Billing Section (within card):**

| Line | Type | Color | Value |
|------|------|-------|-------|
| Doctor's Consultation | Text | `text-xs font-bold text-slate-500 uppercase` | LKR amount (from visit.doctorCharge) |
| Medication Total | Text | Same | LKR sum of (qty  sellingPrice) |
| *Separator* | Rule | `bg-slate-200` | Visual divider |
| **Grand Total** | Bold number | `text-sm font-black text-slate-800` | **LKR (total)** in `text-teal-600` |

**Dispense Button:**

| Property | Value |
|----------|-------|
| Text | "DISPENSE & COLLECT" |
| Color | `bg-teal-600 text-white` |
| Width | Full width of card |
| Font | `font-black uppercase text-[11px] tracking-widest` |
| Disabled state | `disabled={isDispensingByVisit[v.id]}` (loading) |
| Action | `onClick={() => onDispense(visitId, prescriptions)}`  POST /api/fhir/MedicationDispense (per Rx) |

**Empty State:**

If no pending prescriptions:

```
<div className="col-span-full py-20 bg-white border-2 border-dashed rounded-3xl text-slate-300 italic">
  <Pill size={48} className="opacity-20" />
  No pending prescriptions.
</div>
```

**Print Modal (after successful dispense):**

| Element | Type | Purpose |
|---------|------|---------|
| Modal backdrop | Div | Semi-transparent overlay |
| Paper type | Radio (Normal / Thermal) | Select print format |
| Print Button | Button | `bg-teal-600` | window.print() |
| Close Button | Button | `bg-slate-200` | Close modal |

---

### 7. StockManagement.tsx (Inventory Control)

**Tab Bar (top):**

| Tab | Active State | Purpose |
|-----|--------------|---------|
| Inventory | `bg-teal-50 text-teal-700 border-b-2 border-teal-600` | View/manage drug stock |
| Activity | `bg-slate-50 text-slate-600` | Audit log of stock changes |

**Inventory Tab - Toolbar:**

| Element | Type | Color | Purpose |
|---------|------|-------|---------|
| Search input | Input | `border-slate-200 focus:border-slate-300` | Filter by drug name/brand |
| Add Drug Button | Button | `bg-teal-600 text-white font-black flex items-center gap-2` | `onClick={() => setShowAddForm(true)}` |

**Drug Group Card (collapsed):**

Structure: `bg-white p-6 rounded-2xl border border-slate-200 shadow-sm`

| Element | Type | Color | Purpose |
|---------|------|-------|---------|
| Drug Name | Heading | `text-slate-800 font-black` | Editable (click) |
| Active Toggle | Checkbox | `border-2 transition-all ${active ? 'border-teal-500 bg-teal-50/30' : 'border-slate-100'}` | Enable/disable drug |
| Batches Count | Small text | `text-slate-500 font-semibold` | "3 batches" |
| Total Stock | Number | `text-teal-600 font-black` | Sum of all batches |
| Expand Button | Icon | `text-slate-400` | Click to show batches |

**Batch Details (when expanded):**

Per batch row in table:

| Column | Type | Color/Style | Content |
|--------|------|------------|---------|
| Batch ID | Text | `text-[10px] text-slate-400 font-mono` | UUID (truncated) |
| Expiry Date | Date | Conditional | "DD MMM YY"; RED if <45d |
| Qty On Hand | Number | `text-slate-800 font-bold` | Stock quantity |
| Brand | Text | `text-slate-600 text-sm` | (if set) |
| Strength | Text | `text-slate-600` | e.g., "500mg" |
| Form | Text | `text-slate-600` | Tablet, Capsule, etc |
| Actions | Buttons |  | Restock (green), Adjust (blue), Delete (red) |

**Restock Modal:**

| Field | Type | Validation |
|-------|------|-----------|
| Quantity | Number | > 0 |
| Brand | Text |  |
| Strength | Text | Not empty |
| Form | Select | Not empty |
| Purchase Price | Number |  0 |
| Selling Price | Number |  0 |
| Expiry Date | Date | Future date |
| Priority Warning | Badge | Orange if expiry < oldest existing batch |

**Adjust Batch Modal:**

| Field | Type | Validation |
|-------|------|-----------|
| Mode | Radio (Add/Remove) | Required |
| Quantity | Number | > 0 |
| Reason (if Remove) | TextArea | Required if Remove |

**Activity Tab - Table:**

| Column | Type | Width | Content |
|--------|------|-------|---------|
| Timestamp | DateTime | 20% | "DD MMM YY, HH:mm" |
| User | Text | 15% | Staff name |
| Drug | Text | 25% | "ParacetamolLarge 500mg" |
| Action | Badge | 10% | RESTOCK: green, BATCH_ADD: blue, BATCH_REMOVE: red, EDIT: gray |
| Qty Change | Number | 10% | +100, -50, etc |
| Previous  New | Numbers | 15% | "500  600" |
| Reason | Text | 5% | (if BATCH_REMOVE) |

**Export Button:**

| Property | Value |
|----------|-------|
| Label | "EXPORT CSV" |
| Icon | Download icon |
| Color | `bg-slate-600 text-white` |
| Action | `exportToCSV(activityLogs, filename)` |

---

### 8. AdminConfig.tsx (System Configuration)

**Header:**

| Element | Type | Color | Content |
|---------|------|-------|---------|
| Icon | Div | `bg-slate-900 text-white p-3 rounded-2xl` | Settings icon |
| Title | H2 | `text-3xl font-black text-slate-800 tracking-tight uppercase` | "System Configuration" |
| Subtitle | P | `text-slate-500 font-medium` | "Customize clinical workflows and documentation standards." |

**Config Sections (stacked cards):**

Each ConfigSection:
- Card: `bg-white p-8 rounded-[40px] shadow-sm border border-slate-100`
- Title: `text-xs font-black text-slate-400 uppercase tracking-widest mb-8 flex items-center gap-2 border-b border-slate-50 pb-4`
- Icon: `text-teal-600`
- Content: Grid of ToggleItems (13 columns)

**ToggleItem Component:**

| State | Border | Background | Text Color |
|-------|--------|-----------|-----------|
| Active | `border-teal-500 border-2` | `bg-teal-50/30` | `text-teal-900` |
| Inactive | `border-slate-100 border-2` | `bg-white` | `text-slate-400 hover:border-slate-200` |

Content:
- Label: `text-xs font-black uppercase tracking-widest`
- Toggle switch: Circle `bg-white` on/off background

**Sections (in order):**

1. **Visible Vital Signs (Nurse Triage)**  10 toggles
   - Height, Weight, BMI, Temp, Systolic BP, Diastolic BP, Heart Rate, SpO2, Resp Rate, Vision

2. **Clinical Clerking Fields (Doctor)**  4 toggles
   - Presenting Complaints, Social/Lifestyle History, Physical Exam, Mental Health Modules

3. **Printable Report Elements**  12 toggles
   - Show clinic header/footer/patient info/vitals/history/exam/mental health/advice/summary/prescription/diagnosis/investigations

4. **Medical Certificate Elements**  4 toggles
   - Show diagnosis/duration/fit status/remarks

5. **Referral Elements**  3 toggles
   - Show clinical summary/reason/specialty

6. **Portal Settings**  5 toggles (if patient portal enabled)
   - Enabled, show appointments, allow requests, show vitals trends, show prescriptions

7. **Analytics Display**  9 toggles
   - Total revenue, profit, patient volume, clinical impressions, visit trend, population health, low stock, expired batches, inventory value

8. **Drug Groups (Cabinet Manager)**  Separate component
   - Add new group (name + medications)
   - Edit/delete groups
   - Each group shows medications in list

9. **Staff Codes (Registration)**  Separate component
   - Generate code (role selector)
   - List codes with revoke button
   - Code string displayed for communication

10. **Staff Access Control**  Table
    - Staff username, role, active status
    - Toggle active (soft lock)
    - Cannot delete; only disable

---

### 9. AppointmentManager.tsx (Scheduling & Queue)

**Header + Stats:**

| Element | Type | Color | Content |
|---------|------|-------|---------|
| Title | H2 | `text-3xl font-black text-slate-800 tracking-tight uppercase` | Icon: `Calendar` (rose), "Appointment Manager" |
| Subtitle | P | `text-slate-500 font-medium text-sm` | "Review online requests and manage walk-in patient queue." |
| Pending Badge | Banner | `bg-amber-50 border border-amber-100 text-amber-700` | "{count} Pending Requests" + animated pulse dot |
| Add to Queue Button | Button | `bg-slate-900 text-white font-black uppercase flex items-center gap-2` | Icon: Plus, "Add to Queue" |

**Three-Column Layout:**

**Column 1: New Online Requests (left, 2/3 width)**

Each request card:
- Card: `bg-white p-6 rounded-[32px] border border-slate-100 shadow-sm hover:shadow-xl group`
- Avatar: `w-16 h-16 bg-slate-100 rounded-2xl flex items-center justify-center text-slate-400 group-hover:bg-rose-50 group-hover:text-rose-600 transition-colors`
- Patient Name | H4 | `text-lg font-black text-slate-800` | Full name |
| Patient ID | Badge | `text-[10px] font-black text-slate-400 bg-slate-50` | UUID (short) |
| Requested Date/Time | Small text | `text-xs font-bold text-slate-500 flex items-center gap-1.5` | Icon: Calendar (rose), date & time |
| Submitted Date | Small text | `text-xs font-bold text-slate-500 flex items-center gap-1.5` | Icon: Clock (gray), date submitted |
| Reason Text | Blockquote | `bg-slate-50 rounded-2xl border border-slate-100 p-4 text-sm text-slate-600 italic` | Quoted reason |
| **Confirm Button** | Button | `bg-emerald-500 text-white font-black uppercase text-[10px] flex items-center gap-2` | Icon: Check, "Confirm" |
| **Decline Button** | Button | `bg-white border border-slate-200 text-slate-400 font-black uppercase text-[10px] hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200` | Icon: X, "Decline" |

**Column 2: Confirmed Appointments (middle, 1/3 width)**

| Element | Type | Display |
|---------|------|---------|
| Section H3 | Text | `text-xs font-black text-slate-400 uppercase tracking-[0.2em]` |
| Appointment cards | Card | `bg-white p-4 rounded-2xl border border-slate-200 shadow-sm` |
| Date/Time | Small text | "DD MMM, HH:mm" |
| Patient | Text | Name + queue number |
| Doctor | Text | Assigned doctor |
| Status badge | Badge | `bg-teal-50 text-teal-700 px-2 py-1 rounded-md text-[10px] font-bold` |

**Column 3: Waiting Room Queue (right, 1/3 width)**

Similar to Confirmed, but:
- Status badge: `bg-blue-50 text-blue-700` (ARRIVED)
- Queue position emphasized: "Queue #N"
- May show wait time if available

**Walk-In Modal (overlay):**

When `showWalkInModal = true`:

| Element | Type | Purpose |
|---------|------|---------|
| Patient Search | Input + suggestions | Searchable dropdown of patients |
| Doctor Select | Dropdown | Choose doctor (default first in list) |
| Appointment Date | Date input | Default today |
| Appointment Time | Time input | Default current time |
| Reason | TextArea | "Walk-in Consultation" (default) |
| **Add Button** | Button | `bg-teal-600 text-white font-black` | Added to queue |
| **Cancel Button** | Button | `bg-white border` | Close modal |

---

### 10. PatientPortal.tsx (Patient Self-Service)

**Header:**

| Element | Type | Content |
|---------|------|---------|
| Welcome | H2 | "Welcome, {patientName}!" |
| Subtitle | P | Status of upcoming appointments or recent visits |

**Navigation Tabs:**

| Tab | Content |
|-----|---------|
| Upcoming Appointments | Scheduled appointments with doctor, date, time, actions (cancel) |
| Request Appointment | Form to request new appointment (date, doctor, reason) |
| Visit History | Past visit summaries with "View Details" links |
| Prescriptions | Current prescriptions (active) + past prescriptions (history) |
| Vital Trends | Charts showing BP, weight, temperature over time |
| My Documents | Downloadable medical certificates, referrals |

**Each section uses consistent card styling:**
- `bg-white p-6 rounded-2xl border border-slate-200 shadow-sm`
- Teal accent elements for actions/highlights

---

## Behavioral Guarantees

### Patient Scoping & Data Visibility

**Nurse Role:**
- Can work active encounters independent of appointment clock time once patient is in queue.
- Can assign to any doctor rostered for that day (day-level availability, no current-time slot gate).
- Can register patients.
- Assigned doctor is **per-encounter**, not per-patient.

**Doctor Role:**
- Can see active patients assigned to self, plus pending triage queue entries.
- Unassigned `NURSE_COMPLETED` encounters are visible to avoid handoff dead-ends.
- Comparison uses canonical doctor-name matching (titles/casing/punctuation normalized).
- Cannot edit system config or inventory
- Cannot dispense medications (read-only Dispensing view)

**Queue/Timeslot Semantics:**
- Appointment time slots are used for booking and queue numbering.
- Once arrived, consultation order can proceed in clinic-defined order at any time during that day.
- Slot-overlap conflict enforcement is applied to booking requests (`PENDING`) and not used to block live arrived queue flow.

**Admin Role:**
- Unrestricted access to all patients, all views, all edits
- Can modify system configuration
- Can manage staff codes and access levels
- Can view analytics and low-stock alerts

**Patient Role:**
- Access restricted to self data only (via `patientId` in JWT)
- Cannot see other patients' records
- Portal shows only own appointments, prescriptions, vitals

### Refresh Persistence Behavior

**View State Persistence:**
- Staff view persisted to `localStorage['emrflex.currentView']`
- On page reload, restored view loaded if valid
- Patient portal does NOT persist; always loads PATIENT_PORTAL

**Drug Inventory Persistence:**
- On `StockManagement` mount, inventory fetched from API
- Local state changes NOT persisted until `PUT /api/fhir/MedicationInventory/sync`
- Each batch change includes `stockActionHint` to auto-detect action type
- Unsaved changes lost on navigation away (no draft saving)

**Encounter Data Persistence:**
- Core encounter data stored in backend on each `PATCH /api/fhir/Encounter/:id`
- No risk of unsaved data loss unless browser crash
- Doctor consultation multi-tab does NOT auto-save between tabs
- "Save Consultation" button at bottom triggers full save

### Stock Log & Audit Trail Semantics

**Stock Transaction Lifecycle:**

1. **Initialization:** Drug added to inventory with `stockActionHint = 'BATCH_ADD'`
2. **Restock:** New batch created, `stockActionHint = 'BATCH_ADD'`
3. **Batch Adjust:**
   - ADD mode: `stockActionHint = 'BATCH_ADD'`
   - REMOVE mode: `stockActionHint = 'BATCH_REMOVE'` + `stockReason` required
4. **Dispensing:** Inventory decremented, `StockTransaction` created with:
   - `action = 'BATCH_REMOVE'` (implicit from decrement)
   - `quantityChange = -qty_dispensed`
   - `reason = null` (no user-provided reason; system-generated)
5. **Edit (generic/brand change):** `stockActionHint = 'EDIT'`

**Data Consistency:**
- MedicationInventory.quantityOnHand always matches sum of StockTransaction changes
- No race condition risk: Serializable isolation level on dispensing transaction
- Stock cannot go negative (validation in form + backend constraint)

**FIFO Batch Selection:**
- Dispensing automatically selects batch with **earliest expiryDate**
- Multiple batches same drug  sorted by expiry
- Expired batches not selectable (filtered via `expiryDate > now`)

### Encounter Status Progression Guarantees

**Strict State Machine:**

```
VisitStatus Flow (immutable once progressed):

1. PENDING
    (Nurse completes triage)
   
2. NURSE_COMPLETED
    (Doctor completes consultation)
   
3. DOCTOR_COMPLETED
    (Pharmacy dispenses)
   
4. DISPENSED
    (Admin locks, or automatic after time)
   
5. LOCKED (read-only, archived)
```

**Edit Rules:**
- PENDING: Nurse can edit vitals
- NURSE_COMPLETED: Doctor can edit; nurse cannot
- DOCTOR_COMPLETED: Pharmacy can read; doctor can edit (for corrections)
- DISPENSED/LOCKED: No edits allowed (read-only)

**Frontend Enforcement:**
- `readOnly` prop passed to components based on status
- Disabled inputs/buttons for locked states
- Cannot navigate to edit screen if already past that stage

### Medication Dosage Calculation

**Automatic Quantity Calculation:**

```
totalQty = dosageValue  frequencyValue  durationValue

Examples:
- "1 tablet, BD, 5 days" = 1  2  5 = 10 tablets
- "5ml, TDS, 7 days" = 5ml  3  7 = 105ml
- "1 tablet, Nocte, 1 month (30d)" = 1  1  30 = 30 tablets
```

**Quantity Dispensing:**
- Calculated qty pre-filled in Dispensing form
- Nurse can override (e.g., dispense 8 if only 8 in stock)
- At least 1 unit must be dispensed for each Rx
- Backend validates vs available inventory per batch

### Soft-Delete Semantics

**Soft Deletes Apply To:**
- Patient records (deletedAt column)
- Encounters (deletedAt column)  CAN be hard-deleted if cascade enabled
- Observations, Conditions, MedicationRequest, MedicationDispense, Appointments (deletedAt)

**Behavior:**
- `GET /api/fhir/Patient` returns all patients (filtering app-side)
- `GET /api/fhir/Encounter` filters by `deletedAt IS NULL` on backend
- Soft-deleted records hidden from UI lists
- Hard-deletion avoided to preserve audit trail

**No Cascading Delete:**
- Patient deletion does NOT auto-delete encounters (Encounter.deletedAt set independently)
- Manually delete encounters before patient if hard-delete needed
- Recommended: Soft-delete indefinitely, maintain compliance trail

### Vital Thresholds & Alerts

**Clinical Alert Triggers (computed in DoctorConsultation):**

| Vital | High Alert | Low Alert | Critical |
|-------|-----------|-----------|----------|
| Systolic BP |  140 mmHg |  90 mmHg |  60 mmHg (critical low) |
| Diastolic BP |  90 mmHg |  60 mmHg |  30 mmHg (critical low) |
| SpO2 |  | < 95% | < 90% |
| FBS (if available) | > 126 mg/dL |  | > 180 mg/dL (emergency) |
| Temperature | > 38C | < 36C | > 40C |
| Heart Rate | > 100 bpm | < 60 bpm |  |

**Alert Display:**
- ClinicalAlerts component shows triggered alerts in red
- Icon + message + value displayed
- Non-dismissible; persists until vital re-measured

**Configurable Thresholds:**
- Admin can adjust all thresholds in AdminConfig
- Configuration stored in SystemConfig.config.vitalsThresholds
- Changes apply immediately to next consultation

---

## Runtime Scripts

**Package.json Scripts:**

```bash
# Development
npm run dev
  # Runs: tsx server.ts
  # Launches Express backend + Vite frontend dev server
  # Hot reload enabled on both
  # Listens: http://localhost:5173

# Production Build
npm run build
  # Runs: vite build
  # Outputs: dist/ folder with minified React/CSS
  # Run: npm run preview to test build locally

# Testing & QA
npm run smoke
  # Runs: node scripts/smoke-test.mjs
  # Automated API health checks
  # Validates critical endpoints respond

npm run ui:smoke
  # Runs: node scripts/ui-click-smoke.mjs
  # Automated UI click testing (Puppeteer/similar)
  # Verifies critical user flows

npm run lint
  # Runs: tsc --noEmit
  # TypeScript type check (no emit)
  # Catches type errors without building

# Database
npm run db:reset-clean
  # Runs: tsx scripts/reset-clean-slate.ts
  # DESTRUCTIVE: Clears all data
  # Re-seeds test clinic setup
  # Use only in dev/demo environments

npm run auth:reset-users
  # Runs: tsx scripts/reset-auth-users.ts
  # Resets UserAccount table
  # Re-hashes default staff passwords

npm run patients:purge
  # Runs: tsx scripts/purge-patients.ts
  # Soft-deletes all patient records
  # Preserves historical data for audit

# Documentation
npm run docs:generate
  # Runs: node scripts/generate-workspace-docs.mjs
  # Auto-generates workspace documentation
  # Output: docs/WORKSPACE.md or similar
```

**Key Scripts in /scripts:**

| Script | Purpose | Safety |
|--------|---------|--------|
| smoke-test.mjs | API endpoint healthcheck | Safe; read-only |
| ui-click-smoke.mjs | UI flow automation | Safe; dev environment only |
| reset-clean-slate.ts | Wipe all data + reseed | DESTRUCTIVE: dev/demo only |
| reset-auth-users.ts | Reset passwords | Semi-safe; confirm first |
| purge-patients.ts | Soft-delete patients | Safe; data not purged |
| generate-workspace-docs.mjs | Auto-doc generation | Safe; read-only |
| check-patient-purge.ts | Verify purge results | Safe; read-only |
| clear_stock_log.sql | Raw SQL stock cleanup | DESTRUCTIVE; manual only |

**Docker Deployment:**

```bash
docker-compose up
  # Builds & runs EMRFlex + PostgreSQL
  # Dockerfile uses: node --import tsx server.ts
  # Volumes: ./prisma mounted for migrations
  # Ports: 3000 (Express), 5173 (Vite) exposed
```

---

## Known Issues & Limitations

1. **Staff Registry Scope:** Staff roles currently receive the full registry from `/api/fhir/Patient`; additional server-side segmentation (for very large organizations or strict least-privilege policies) is a future enhancement.

2. **Name-Based Doctor Assignment:** Assignment and queue logic currently relies on canonicalized display-name matching when practitioner role IDs are unavailable. Stable practitioner role linkage remains a recommended enhancement.

3. **Soft-Delete Inconsistency:** Not all models use soft-delete; consider standardizing.

4. **No Pagination:** Patient list not paginated; can be slow with 10k+ records.

5. **Browser Print:** Uses window.print(); not suitable for high-volume batch printing.

6. **No Draft Saving:** Multi-tab doctor consultation has no auto-save; unsaved changes lost on navigation.

---

## File Structure Summary

Key directories:

```
/root/projects/emrFLEX-Firebase/
 components/ (59 .tsx files)
    [page containers & workflow components]
    investigations/ (subdivision for lab module)
    portal/ (subdivision for patient portal)
 hooks/ (8 custom hooks)
    useEMRState.ts (central state management)
    usePatients.ts
    useVisits.ts
    useAppointments.ts
    useDoctors.ts
    useAdmin.ts
    usePrescription.ts
    useMentalHealth.ts
 lib/
    auth.ts (JWT utility functions)
 utils/ (helper functions)
    exportToCSV.ts (data export)
    [other utilities]
 shared/
    validation.ts (Zod schemas)
    patientIdentity.ts (NIC/passport validation)
 prisma/
    schema.prisma (ORM definitions)
    seed.ts (test data initialization)
 scripts/
    smoke-test.mjs
    reset-clean-slate.ts
    [other utilities]
 nginx/ (production reverse proxy)
    nginx.conf
 docs/ (documentation)
    [markdown docs]
 server.ts (Express backend, 3000+ lines)
 App.tsx (React root router)
 index.tsx (React entry point)
 index.html (HTML shell)
 types.ts (TypeScript type definitions)
 constants.ts (app-wide constants & catalogs)
 vite.config.ts (Vite build configuration)
 tsconfig.json (TypeScript configuration)
 package.json (dependencies & scripts)
 Dockerfile (containerization)
 docker-compose.yml (full-stack orchestration)
 README.md (basic project info)
```

---

## Appendix: Color Palette Reference

**Semantic Colors:**

```
Primary Teal:     #0f766e, bg-teal-600, text-teal-600
Dark Navy:        #102a3a, bg-slate-900
Accent Teal:      #3b8b88, bg-teal-500
Light Teal:       #d1f4f0, bg-teal-50
Success Green:    #10b981, bg-emerald-500
Warning Amber:    #f59e0b, bg-amber-50
Danger Red:       #ef4444, bg-rose-50
Info Blue:        #3b82f6, bg-blue-50
Neutral Gray:     #64748b, text-slate-400/600/700/800
```

**Component Color Usage:**

- Buttons (primary): bg-teal-600
- Buttons (secondary): bg-slate-900
- Buttons (destructive): bg-rose-600 or border-rose-200
- Cards: bg-white border-slate-200
- Alerts: bg-amber-50 (warning), bg-rose-50 (error)
- Selected states: bg-teal-50 text-teal-700 border-teal-600
- Icons: Inherit text color or manual assignment (e.g., text-teal-600)

---

**Document End**  
*Complete EMRFlex-Firebase Documentation*  
*Version 1.0 | March 28, 2026*


