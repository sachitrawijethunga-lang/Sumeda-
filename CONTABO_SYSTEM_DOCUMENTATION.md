# CONTABO_SYSTEM_DOCUMENTATION

## 1. Executive Summary
This document maps the currently running OpenMRS environment on the Contabo server, including container topology, backend and frontend architecture, live PostgreSQL schema details for migration-critical clinical tables, and OpenMRS runtime configuration.

Key findings for migration planning:
- Runtime stack is active and stable: PostgreSQL, OpenMRS Reference Application, BFF, and Nginx are all up.
- OpenMRS clinical transaction tables are nearly empty in this instance (patient, encounter, diagnosis, observation, orders), while concept metadata is populated.
- BFF has implemented patient and inventory APIs, but many FHIR/admin endpoints used by frontend hooks are currently placeholder 501 routes.
- Drug/inventory handling is split across OpenMRS concept metadata and a separate emrflex_inventory schema managed by Prisma.
- OpenMRS module set matches the bundled reference module distribution (no extra custom OMOD artifact detected).

---

## 2. Technology Stack and Infrastructure

### 2.1 Runtime Container Topology (Live)
Detected running containers:

| Container | Image | Exposed Host Ports | Internal Service Port | Status | Role |
|---|---|---|---|---|---|
| emr-production-db-1 | postgres:15 | None | 5432 | Up | Primary OpenMRS database |
| emr-production-openmrs-1 | openmrs/openmrs-reference-application:latest | None | 8080 | Up | OpenMRS core application |
| emr-production-bff-1 | emr-production-bff (built from app) | None | 3000 | Up | Node.js/Express Backend-for-Frontend |
| emr-production-nginx-1 | nginx:alpine | 80 -> 80 | 80 | Up | Public reverse proxy |

### 2.2 Compose-Defined Relationships
Service relationships from stack definition:
- db: PostgreSQL backing store for OpenMRS and BFF inventory schema.
- openmrs: depends_on db, connected to internal network only.
- bff: depends_on openmrs, connected to internal and public networks.
- nginx: depends_on bff, public entrypoint on port 80.

Network design:
- emr-production_internal_network:
  - db, openmrs, bff
- emr-production_public_network:
  - bff, nginx

Traffic path:
- Internet client -> nginx:80 -> bff:3000 ->
  - OpenMRS REST API at openmrs:8080/openmrs/ws/rest/v1
  - PostgreSQL at db:5432 (schema emrflex_inventory for local inventory)

Persistence:
- Docker volume emr-production_db_data mounted at /var/lib/postgresql/data in db container.

### 2.3 Additional Compose Context Present
A second, separate compose project context exists under app with its own network and volume (app_emrflex-net, app_postgres_data). This is distinct from the currently active emr-production stack and appears to be an alternative deployment profile.

---

## 3. Database Schema (Critical for Migration)

Data source: live PostgreSQL in container emr-production-db-1, database openmrs, schema public (plus emrflex_inventory for BFF inventory).

### 3.1 Current Row Volumes (Live)

| Table | Row Count |
|---|---:|
| concept | 100446 |
| concept_name | 2139 |
| concept_class | 18 |
| concept_datatype | 12 |
| drug | 0 |
| patient | 7 |
| encounter | 0 |
| encounter_diagnosis | 0 |
| obs | 0 |
| orders | 0 |

Interpretation:
- This environment is metadata-heavy and clinically sparse at present, making it suitable as a migration target baseline.

### 3.2 Core Table: concept

Columns:

| # | Column | Type | Nullable | Default |
|---|---|---|---|---|
| 1 | concept_id | integer | No |  |
| 2 | retired | boolean | No | false |
| 3 | short_name | varchar | Yes |  |
| 4 | description | text | Yes |  |
| 5 | form_text | text | Yes |  |
| 6 | datatype_id | integer | No | 0 |
| 7 | class_id | integer | No | 0 |
| 8 | is_set | boolean | No | false |
| 9 | creator | integer | No | 0 |
| 10 | date_created | timestamp | No |  |
| 11 | version | varchar | Yes |  |
| 12 | changed_by | integer | Yes |  |
| 13 | date_changed | timestamp | Yes |  |
| 14 | retired_by | integer | Yes |  |
| 15 | date_retired | timestamp | Yes |  |
| 16 | retire_reason | varchar | Yes |  |
| 17 | uuid | character | No |  |

Constraints and indexes:
- Primary key: concept_pkey on concept_id
- Unique index: uuid_concept on uuid
- Foreign keys:
  - class_id -> concept_class.concept_class_id
  - datatype_id -> concept_datatype.concept_datatype_id
  - creator, changed_by, retired_by -> users.user_id
- Key non-unique indexes: class_id, datatype_id, creator, changed_by, retired_by

### 3.3 Core Table: concept_name

Columns:

| # | Column | Type | Nullable | Default |
|---|---|---|---|---|
| 1 | concept_name_id | integer | No |  |
| 2 | concept_id | integer | Yes |  |
| 3 | name | varchar | No | '' |
| 4 | locale | varchar | No | '' |
| 5 | locale_preferred | boolean | Yes | false |
| 6 | creator | integer | No | 0 |
| 7 | date_created | timestamp | No |  |
| 8 | concept_name_type | varchar | Yes |  |
| 9 | voided | boolean | No | false |
| 10 | voided_by | integer | Yes |  |
| 11 | date_voided | timestamp | Yes |  |
| 12 | void_reason | varchar | Yes |  |
| 13 | uuid | character | No |  |
| 14 | date_changed | timestamp | Yes |  |
| 15 | changed_by | integer | Yes |  |

Constraints and indexes:
- Primary key: concept_name_pkey on concept_name_id
- Unique index: uuid_concept_name on uuid
- Foreign keys:
  - concept_id -> concept.concept_id
  - creator, changed_by, voided_by -> users.user_id
- Key non-unique indexes:
  - concept_id (name_for_concept)
  - name (name_of_concept)
  - name, locale, voided (concept_name_duplicate)

### 3.4 Core Table: concept_class

Columns:

| # | Column | Type | Nullable | Default |
|---|---|---|---|---|
| 1 | concept_class_id | integer | No |  |
| 2 | name | varchar | No | '' |
| 3 | description | varchar | Yes |  |
| 4 | creator | integer | No | 0 |
| 5 | date_created | timestamp | No |  |
| 6 | retired | boolean | No | false |
| 7 | retired_by | integer | Yes |  |
| 8 | date_retired | timestamp | Yes |  |
| 9 | retire_reason | varchar | Yes |  |
| 10 | uuid | character | No |  |
| 11 | date_changed | timestamp | Yes |  |
| 12 | changed_by | integer | Yes |  |

Constraints and indexes:
- Primary key: concept_class_pkey on concept_class_id
- Unique index: uuid_concept_class on uuid
- Foreign keys:
  - creator, changed_by, retired_by -> users.user_id
- Key non-unique indexes: name, retired

### 3.5 Core Table: concept_datatype

Columns:

| # | Column | Type | Nullable | Default |
|---|---|---|---|---|
| 1 | concept_datatype_id | integer | No |  |
| 2 | name | varchar | No | '' |
| 3 | hl7_abbreviation | varchar | Yes |  |
| 4 | description | varchar | Yes |  |
| 5 | creator | integer | No | 0 |
| 6 | date_created | timestamp | No |  |
| 7 | retired | boolean | No | false |
| 8 | retired_by | integer | Yes |  |
| 9 | date_retired | timestamp | Yes |  |
| 10 | retire_reason | varchar | Yes |  |
| 11 | uuid | character | No |  |

Constraints and indexes:
- Primary key: concept_datatype_pkey on concept_datatype_id
- Unique index: uuid_concept_datatype on uuid
- Foreign keys:
  - creator, retired_by -> users.user_id
- Key non-unique indexes: name, retired

### 3.6 Core Table: drug

Columns:

| # | Column | Type | Nullable | Default |
|---|---|---|---|---|
| 1 | drug_id | integer | No |  |
| 2 | concept_id | integer | No | 0 |
| 3 | name | varchar | Yes |  |
| 4 | combination | boolean | No | false |
| 5 | dosage_form | integer | Yes |  |
| 6 | maximum_daily_dose | double precision | Yes |  |
| 7 | minimum_daily_dose | double precision | Yes |  |
| 8 | route | integer | Yes |  |
| 9 | creator | integer | No | 0 |
| 10 | date_created | timestamp | No |  |
| 11 | retired | boolean | No | false |
| 12 | changed_by | integer | Yes |  |
| 13 | date_changed | timestamp | Yes |  |
| 14 | retired_by | integer | Yes |  |
| 15 | date_retired | timestamp | Yes |  |
| 16 | retire_reason | varchar | Yes |  |
| 17 | uuid | character | No |  |
| 18 | strength | varchar | Yes |  |
| 19 | dose_limit_units | integer | Yes |  |

Constraints and indexes:
- Primary key: drug_pkey on drug_id
- Unique index: uuid_drug on uuid
- Foreign keys:
  - concept_id -> concept.concept_id
  - dosage_form -> concept.concept_id
  - route -> concept.concept_id
  - dose_limit_units -> concept.concept_id
  - creator, changed_by, retired_by -> users.user_id
- Key non-unique indexes: concept_id, dosage_form, route, dose_limit_units

### 3.7 Core Table: patient

Columns:

| # | Column | Type | Nullable | Default |
|---|---|---|---|---|
| 1 | patient_id | integer | No |  |
| 2 | creator | integer | No | 0 |
| 3 | date_created | timestamp | No |  |
| 4 | changed_by | integer | Yes |  |
| 5 | date_changed | timestamp | Yes |  |
| 6 | voided | boolean | No | false |
| 7 | voided_by | integer | Yes |  |
| 8 | date_voided | timestamp | Yes |  |
| 9 | void_reason | varchar | Yes |  |
| 10 | allergy_status | varchar | No | 'Unknown' |

Constraints and indexes:
- Primary key: patient_pkey on patient_id
- Foreign keys:
  - patient_id -> person.person_id (one-to-one extension of person)
  - creator, changed_by, voided_by -> users.user_id
- Note: patient table has no uuid column in this schema; patient UUIDs are carried in person.

### 3.8 Core Table: encounter

Columns:

| # | Column | Type | Nullable | Default |
|---|---|---|---|---|
| 1 | encounter_id | integer | No |  |
| 2 | encounter_type | integer | No |  |
| 3 | patient_id | integer | No | 0 |
| 4 | location_id | integer | Yes |  |
| 5 | form_id | integer | Yes |  |
| 6 | encounter_datetime | timestamp | No |  |
| 7 | creator | integer | No | 0 |
| 8 | date_created | timestamp | No |  |
| 9 | voided | boolean | No | false |
| 10 | voided_by | integer | Yes |  |
| 11 | date_voided | timestamp | Yes |  |
| 12 | void_reason | varchar | Yes |  |
| 13 | changed_by | integer | Yes |  |
| 14 | date_changed | timestamp | Yes |  |
| 15 | visit_id | integer | Yes |  |
| 16 | uuid | character | No |  |

Constraints and indexes:
- Primary key: encounter_pkey on encounter_id
- Unique index: uuid_encounter on uuid
- Foreign keys:
  - patient_id -> patient.patient_id
  - encounter_type -> encounter_type.encounter_type_id
  - location_id -> location.location_id
  - form_id -> form.form_id
  - visit_id -> visit.visit_id
  - creator, changed_by, voided_by -> users.user_id
- Key non-unique indexes: patient_id, encounter_datetime, encounter_type, visit_id

### 3.9 Cross-Table Relationships (Within Requested Core Set)
Primary direct relationships among requested tables:
- concept.class_id -> concept_class.concept_class_id
- concept.datatype_id -> concept_datatype.concept_datatype_id
- concept_name.concept_id -> concept.concept_id
- drug.concept_id -> concept.concept_id
- encounter.patient_id -> patient.patient_id

Important adjacency for diagnosis and drug workflows:
- encounter_diagnosis.diagnosis_coded -> concept.concept_id
- encounter_diagnosis.diagnosis_coded_name -> concept_name.concept_name_id
- encounter_diagnosis.encounter_id -> encounter.encounter_id
- encounter_diagnosis.patient_id -> patient.patient_id
- obs.value_drug -> drug.drug_id
- orders.patient_id and orders.encounter_id link orders to patient/encounter

---

## 4. Backend API Routes (BFF)

BFF characteristics:
- Runtime: Node.js with Express 5 and TypeScript.
- Authentication:
  - Login endpoint issues JWT in HTTP-only cookie emr_token
  - Token TTL: 30 minutes
  - Login rate limit: 10 failed attempts per 15 minutes
- Authorization middleware:
  - authenticateToken: requires valid emr_token cookie
  - requireAdminRole: ADMIN only
  - requireStaffRole: ADMIN, DOCTOR, NURSE

### 4.1 Implemented Routes

| Route | Method | Auth | Role Gate | Behavior |
|---|---|---|---|---|
| /api/health | GET | No | None | Health check |
| /api/auth/login | POST | No | None | Hybrid auth (legacy local + OpenMRS session strategy) |
| /api/auth/me | GET | Yes | None | Session identity |
| /api/auth/logout | POST | No | None | Clears auth cookie |
| /api/patients | POST | Yes | None | Create OpenMRS patient using idgen identifier |
| /api/patients | GET | Yes | None | List/search OpenMRS patients |
| /api/patients/search | GET | Yes | None | Alias for list/search |
| /api/patients/:id | GET | Yes | None | Patient detail |
| /api/patients/:id | PATCH | Yes | None | Update patient person/identifier |
| /api/patients/:id | DELETE | Yes | None | Void patient |
| /api/inventory/formulary | GET | Yes | Staff | Fetch Drug class concepts from OpenMRS and group by generic name |
| /api/inventory | GET | Yes | Staff | Local inventory snapshot from emrflex_inventory schema |
| /api/inventory/receipt | POST | Yes | Admin | Stock receipt transaction |
| /api/inventory/catalog | POST | Yes | Admin | Add/activate local catalog item linked to OpenMRS concept UUID |
| /api/inventory/:id/toggle | PATCH | Yes | Admin | Activate/deactivate local inventory item |
| /api/openmrs/concepts/drugs/search | GET | Yes | Admin | Proxy search for OpenMRS Drug concepts |
| /api/fhir/Patient | GET | Yes | None | Mapped to patient list handler |
| /api/fhir/Patient/:id | GET | Yes | None | Mapped to patient detail handler |
| /api/fhir/Patient/:id | PATCH | Yes | None | Mapped to patient update handler |
| /api/fhir/Patient/:id | DELETE | Yes | None | Mapped to patient delete handler |

### 4.2 Declared but Not Implemented (501)
Notable stubs currently returning 501:
- Auth extension routes:
  - /api/auth/register-staff
  - /api/auth/register-patient
  - /api/auth/link-patient
- Admin routes:
  - /api/admin/doctors
  - /api/admin/staff-users and access changes
  - /api/admin/discrepancy-requests
  - /api/admin/config
  - /api/admin/doctor-schedules
  - /api/admin/staff-codes
  - /api/portal/config
- FHIR routes:
  - /api/fhir/Patient/check-nic/:nic
  - /api/fhir/Patient/by-nic/:nic
  - /api/fhir/Patient/by-identity
  - /api/fhir/Patient (POST)
  - /api/fhir/Appointment (GET/POST/PATCH)
  - /api/fhir/Encounter (GET/POST/PATCH/GET by id)
  - /api/fhir/MedicationInventory and sync/activity
  - /api/fhir/MedicationDispense (POST)
- Dev routes:
  - /api/dev/seed
  - /api/dev/clear

Migration implication:
- Frontend currently invokes several of these routes; full end-to-end workflows for appointments, encounters, and medication dispense are not yet production-complete in BFF.

---

## 5. Frontend Architecture

### 5.1 Stack
- React 19 + TypeScript
- Vite 6 build/dev tooling
- Tailwind CSS 4
- Custom hook-based state management (no Redux or MobX)

### 5.2 State and Navigation Model
- Single-page application with internal view state machine, not URL-router driven.
- Top-level state orchestration in useEMRState:
  - Auth bootstrap from /api/auth/me via HTTP-only cookie
  - currentView controls screen rendering
  - role-driven UI behavior
- Main domain hooks:
  - usePatients, useVisits, useAppointments
  - useAdmin, useDoctors, useInventory

### 5.3 Main View States
Primary states rendered in switch-based view composition include:
- LOGIN
- DASHBOARD
- PATIENT_LIST
- REGISTER_PATIENT
- EDIT_PATIENT
- NURSE_ENTRY
- DOCTOR_CONSULT
- DISPENSING
- STOCK_MANAGEMENT
- ADMIN_CONFIG
- APPOINTMENT_MANAGER
- SCHEDULE_MANAGER
- INVESTIGATION_MODULE
- PATIENT_PORTAL

### 5.4 Frontend to BFF API Usage Pattern
- Implemented and active pathways:
  - Auth session management
  - Patient CRUD/list
  - Inventory/formulary/catalog operations
- Hook calls that currently target 501 stubs:
  - /api/fhir/Encounter
  - /api/fhir/Appointment
  - /api/fhir/MedicationInventory and sync
  - /api/fhir/MedicationDispense
  - /api/admin/doctors, /api/admin/config, /api/admin/doctor-schedules, /api/portal/config

---

## 6. OpenMRS Configuration

### 6.1 Runtime Properties
From openmrs-runtime.properties:
- connection.url = jdbc:postgresql://db:5432/openmrs
- connection.username = openmrs
- module.allow_web_admin = true
- auto_update_database = true

### 6.2 Installed Modules
Runtime module inventory:
- 42 OMOD packages under /openmrs/data/modules
- Module filenames match bundled reference set under /openmrs/distribution/openmrs_modules (no filename-level custom delta detected)

Key modules relevant to migration and concept/drug behavior include:
- webservices.rest
- fhir2
- emrapi
- idgen
- openconceptlab
- referencemetadata
- referenceapplication

### 6.3 Global Properties Relevant to Concepts, Diagnoses, Drugs
Selected live properties:
- emrapi.conceptSourcesForDiagnosisSearch = ICD-10-WHO
- emrapi.useLegacyDiagnosisService = false
- emr.concept.diagnosisSetOfSets = 160167AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA
- concept.defaultConceptMapType = NARROWER-THAN
- conceptmanagementapps.snomedCtConceptSource = 1ADDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD
- concepts.locked = false
- drugOrder.requireDrug = false
- drugOrder.requireOutpatientQuantity = true
- idgen.started = true
- idgen.mandatory = false
- openconceptlab.started = true
- openconceptlab.mandatory = false
- module_repository_folder = modules

Notes:
- REST module introspection endpoint for modules returned 401 due missing Manage Modules privilege for the tested user, so module inventory above was validated from runtime OMOD artifacts and global properties.

---

## 7. Data Flow

### 7.1 Drug Flow (Current Implemented Path)
1. Concept source of truth:
   - OpenMRS concept and concept_name tables hold medication concepts (class Drug).
2. BFF retrieval:
   - BFF calls OpenMRS REST concept endpoint filtered by class Drug.
   - BFF resolves generic name and groups multiple concept UUIDs per generic label.
3. Local catalog/inventory persistence:
   - Admin selects concepts and writes local catalog records into emrflex_inventory.InventoryItem (openmrsConceptUuid, genericName, unitCost, isActive).
   - Stock movements are stored in emrflex_inventory.StockLedger.
4. UI consumption:
   - Frontend inventory hooks call /api/inventory/formulary, /api/inventory, /api/inventory/receipt, /api/inventory/catalog, and /api/inventory/:id/toggle.
5. Result:
   - Drug concept metadata originates in OpenMRS.
   - Operational stock accounting is maintained in separate BFF-managed schema.

### 7.2 Diagnosis Flow (Intended OpenMRS-Native Path, Not Yet Exposed by BFF)
Intended OpenMRS data model:
- Diagnoses are represented through encounter_diagnosis and concept/concept_name links.
- Encounter context links through encounter and patient.

Current runtime behavior:
- Frontend expects encounter and appointment data through /api/fhir/Encounter and /api/fhir/Appointment.
- These BFF routes are currently 501 placeholders.
- Therefore diagnosis capture/retrieval through the BFF is not currently active despite underlying OpenMRS schema support.

Migration implication:
- Bulk migration of diagnosis/encounter data can target OpenMRS tables, but application-level read/write workflows will require BFF route completion to become operational in UI.

---

## 8. Migration-Critical Observations and Risks

1. Clinical transaction layer is functionally incomplete in BFF.
- Encounter, appointment, medication-dispense, and several admin endpoints are declared but not implemented.

2. Drug/inventory dual-write architecture exists.
- OpenMRS stores conceptual drug metadata.
- BFF stores stock and catalog state in emrflex_inventory.
- Migration plan must synchronize both domains.

3. Identifier generation is idgen-dependent.
- New patient creation uses OpenMRS idgen source and selected patient identifier type/location.
- Identifier source integrity must be validated before go-live migration batches.

4. Concept dictionary appears large while concept_name cardinality is relatively low.
- Validate dictionary completeness and locale naming expectations before importing diagnosis/drug mappings.

5. Module access control constraints.
- Module REST introspection requires Manage Modules privilege; operational accounts may need explicit privilege assignment for automated environment audits.

---

## 9. Recommended Immediate Pre-Migration Actions

1. Implement and test currently stubbed BFF clinical endpoints needed by UI:
- /api/fhir/Encounter
- /api/fhir/Appointment
- /api/fhir/MedicationDispense
- /api/fhir/MedicationInventory

2. Define migration sequence with explicit domain boundaries:
- Concepts and names first
- Patient/person and identifiers second
- Encounters/diagnoses/observations/orders third
- Inventory schema backfill and reconciliation fourth

3. Run integrity checks before import:
- FK validity across concept, concept_name, drug, patient, encounter, encounter_diagnosis
- UUID uniqueness
- Required reference data existence (concept classes, datatypes, encounter types, locations, identifier sources)

4. Add privilege-ready technical account for architecture and audit APIs.

---

## 10. Evidence Basis
This document is based on:
- Live container inspection of running stack
- Live SQL metadata introspection in PostgreSQL
- OpenMRS runtime filesystem and properties inspection
- Static scan of BFF and frontend source in the emr-production workspace
