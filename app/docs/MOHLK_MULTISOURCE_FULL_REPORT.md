# MOHLK vs Multi-source Full Report

## 1) Source counts (union dataset)
- Total unique drugs in combined dataset: **745**
- MOHLK only (present in MOHLK, absent in Multi-source): **597**
- Shared (present in both MOHLK and Multi-source): **118**
- Multi-source only (present in Multi-source, absent in MOHLK): **30**

## 2) Direct answers to your questions
- **How many drugs MOHLK didn’t have but Multi-source had?** **30**
- **How many drugs Multi-source didn’t have but MOHLK had?** **597**

## 3) Price-list PDF contribution check
- Records flagged as price-matched (`has_price_match = true`): **137**
- Price-matched within MOHLK-only: **90**
- Price-matched within shared set: **38**
- Price-matched within Multi-source-only: **9**
- Records whose `source` indicates they came from price-list alone: **0**

Interpretation:
- Price-list PDF was used only for **price matching/annotation**, not for creating standalone drug records in this merged dataset.
- Since you do not want prices, keep only name/dose/route(uuid presence) fields from the export CSVs listed below.

## 4) UUID status
- MOHLK CSV rows: **715**
- The CSV `uuid` column is populated for all 715 rows.
- In this merged union (745 rows), Multi-source-only rows do not come from MOHLK CSV, so `uuid_present = No` for those **30** rows.

## 5) Output files generated (name, dose, route/form, uuid presence only)
- `docs/all_drugs_name_dose_route_uuid_presence.csv`
- `docs/mohlk_only_drugs.csv`
- `docs/shared_mohlk_multisource_drugs.csv`
- `docs/multisource_only_drugs.csv`
