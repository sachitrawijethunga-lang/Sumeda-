-- Direct SQL injection of Sri Lankan GP concepts
-- This script injects diagnoses, drugs, and lab tests directly into the OpenMRS database

-- Get required reference IDs
DO $$
DECLARE
  v_diagnosis_class_id INT;
  v_drug_class_id INT;
  v_test_class_id INT;
  v_finding_class_id INT;
  v_na_datatype_id INT;
  v_coded_datatype_id INT;
  v_creator_user_id INT := 1;
  v_concept_id INT;
  v_concept_name_id INT;
  v_drug_id INT;
BEGIN
  -- Get IDs for concept classes
  SELECT concept_class_id INTO v_diagnosis_class_id FROM concept_class WHERE lower(name) = 'diagnosis' LIMIT 1;
  SELECT concept_class_id INTO v_drug_class_id FROM concept_class WHERE lower(name) = 'drug' LIMIT 1;
  SELECT concept_class_id INTO v_test_class_id FROM concept_class WHERE lower(name) = 'test' LIMIT 1;
  SELECT concept_class_id INTO v_finding_class_id FROM concept_class WHERE lower(name) = 'finding' LIMIT 1;
  
  -- Get datatype IDs
  SELECT concept_datatype_id INTO v_na_datatype_id FROM concept_datatype WHERE lower(name) = 'n/a' LIMIT 1;
  SELECT concept_datatype_id INTO v_coded_datatype_id FROM concept_datatype WHERE lower(name) = 'coded' LIMIT 1;
  
  -- Use N/A if available, otherwise Coded
  IF v_na_datatype_id IS NULL THEN
    v_na_datatype_id := v_coded_datatype_id;
  END IF;

  -- If test class doesn't exist, use finding
  IF v_test_class_id IS NULL THEN
    v_test_class_id := v_finding_class_id;
  END IF;

  RAISE NOTICE 'Using class IDs - Diagnosis: %, Drug: %, Test: %, Datatype: %', 
    v_diagnosis_class_id, v_drug_class_id, v_test_class_id, v_na_datatype_id;

  -- INSERT DIAGNOSES
  INSERT INTO public.concept (concept_id, retired, short_name, description, form_text, datatype_id, class_id, is_set, creator, date_created, version, uuid)
  SELECT 
    nextval('public.concept_concept_id_seq'),
    false, NULL,
    d.description, NULL,
    v_na_datatype_id,
    v_diagnosis_class_id,
    false,
    v_creator_user_id,
    NOW(),
    NULL,
    gen_random_uuid()
  FROM (
    VALUES
      ('Dengue Fever', 'Acute illness caused by dengue virus'),
      ('Viral Upper Respiratory Tract Infection (URTI)', 'Common viral infection of upper respiratory tract'),
      ('Essential Hypertension', 'High blood pressure without secondary cause'),
      ('Type 2 Diabetes Mellitus', 'Metabolic disorder characterized by high blood glucose'),
      ('Bronchial Asthma', 'Chronic inflammatory disease of airways'),
      ('Acute Gastroenteritis', 'Acute inflammation of stomach and intestines'),
      ('Urinary Tract Infection', 'Infection of urinary system'),
      ('Dyslipidemia', 'Abnormal levels of lipids in blood'),
      ('Ischemic Heart Disease', 'Heart disease due to reduced blood supply'),
      ('Tension Headache', 'Headache caused by muscle tension'),
      ('Migraine', 'Severe type of headache')
  ) AS d(name, description)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.concept_name cn
    JOIN public.concept c ON cn.concept_id = c.concept_id
    JOIN public.concept_class cc ON c.class_id = cc.concept_class_id
    WHERE lower(cc.name) = 'diagnosis'
      AND cn.voided = false
      AND lower(cn.name) = lower(d.name)
  )
  ON CONFLICT DO NOTHING;

  -- INSERT DIAGNOSIS NAMES
  INSERT INTO public.concept_name (concept_name_id, concept_id, name, locale, locale_preferred, creator, date_created, concept_name_type, voided, uuid)
  SELECT 
    nextval('public.concept_name_concept_name_id_seq'),
    c.concept_id,
    d.name,
    'en',
    true,
    v_creator_user_id,
    NOW(),
    'FULLY_SPECIFIED',
    false,
    gen_random_uuid()
  FROM (
    VALUES
      ('Dengue Fever'),
      ('Viral Upper Respiratory Tract Infection (URTI)'),
      ('Essential Hypertension'),
      ('Type 2 Diabetes Mellitus'),
      ('Bronchial Asthma'),
      ('Acute Gastroenteritis'),
      ('Urinary Tract Infection'),
      ('Dyslipidemia'),
      ('Ischemic Heart Disease'),
      ('Tension Headache'),
      ('Migraine')
  ) AS d(name)
  JOIN public.concept c ON true
  JOIN public.concept_class cc ON c.class_id = cc.concept_class_id
  WHERE lower(cc.name) = 'diagnosis'
    AND c.concept_id NOT IN (
      SELECT cn.concept_id FROM public.concept_name cn WHERE lower(cn.name) = lower(d.name)
    )
  ON CONFLICT DO NOTHING;

  -- INSERT DRUGS (Concepts)
  INSERT INTO public.concept (concept_id, retired, short_name, description, form_text, datatype_id, class_id, is_set, creator, date_created, version, uuid)
  SELECT 
    nextval('public.concept_concept_id_seq'),
    false, NULL, NULL, NULL,
    v_na_datatype_id,
    v_drug_class_id,
    false,
    v_creator_user_id,
    NOW(),
    NULL,
    gen_random_uuid()
  FROM (
    VALUES
      ('Metformin 500mg'),
      ('Metformin 850mg'),
      ('Gliclazide 80mg'),
      ('Paracetamol 500mg'),
      ('Amoxicillin 500mg'),
      ('Co-amoxiclav 625mg'),
      ('Azithromycin 500mg'),
      ('Ciprofloxacin 500mg'),
      ('Omeprazole 20mg'),
      ('Pantoprazole 40mg'),
      ('Domperidone 10mg'),
      ('Losartan 50mg'),
      ('Amlodipine 5mg'),
      ('Atorvastatin 20mg'),
      ('Rosuvastatin 10mg'),
      ('Cetirizine 10mg'),
      ('Loratadine 10mg'),
      ('Salbutamol 100mcg Inhaler')
  ) AS d(name)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.concept_name cn
    JOIN public.concept c ON cn.concept_id = c.concept_id
    JOIN public.concept_class cc ON c.class_id = cc.concept_class_id
    WHERE lower(cc.name) = 'drug'
      AND cn.voided = false
      AND lower(cn.name) = lower(d.name)
  )
  ON CONFLICT DO NOTHING;

  -- INSERT DRUG NAMES
  INSERT INTO public.concept_name (concept_name_id, concept_id, name, locale, locale_preferred, creator, date_created, concept_name_type, voided, uuid)
  SELECT 
    nextval('public.concept_name_concept_name_id_seq'),
    c.concept_id,
    d.name,
    'en',
    true,
    v_creator_user_id,
    NOW(),
    'FULLY_SPECIFIED',
    false,
    gen_random_uuid()
  FROM (
    VALUES
      ('Metformin 500mg'),
      ('Metformin 850mg'),
      ('Gliclazide 80mg'),
      ('Paracetamol 500mg'),
      ('Amoxicillin 500mg'),
      ('Co-amoxiclav 625mg'),
      ('Azithromycin 500mg'),
      ('Ciprofloxacin 500mg'),
      ('Omeprazole 20mg'),
      ('Pantoprazole 40mg'),
      ('Domperidone 10mg'),
      ('Losartan 50mg'),
      ('Amlodipine 5mg'),
      ('Atorvastatin 20mg'),
      ('Rosuvastatin 10mg'),
      ('Cetirizine 10mg'),
      ('Loratadine 10mg'),
      ('Salbutamol 100mcg Inhaler')
  ) AS d(name)
  JOIN public.concept c ON true
  JOIN public.concept_class cc ON c.class_id = cc.concept_class_id
  WHERE lower(cc.name) = 'drug'
    AND c.concept_id NOT IN (
      SELECT cn.concept_id FROM public.concept_name cn WHERE lower(cn.name) = lower(d.name)
    )
  ON CONFLICT DO NOTHING;

  -- INSERT DRUG ROWS
  INSERT INTO public.drug (drug_id, concept_id, name, combination, dosage_form, maximum_daily_dose, minimum_daily_dose, route, creator, date_created, retired, uuid)
  SELECT 
    nextval('public.drug_drug_id_seq'),
    c.concept_id,
    cn.name,
    false,
    NULL, NULL, NULL, NULL,
    v_creator_user_id,
    NOW(),
    false,
    gen_random_uuid()
  FROM public.concept c
  JOIN public.concept_class cc ON c.class_id = cc.concept_class_id
  JOIN public.concept_name cn ON c.concept_id = cn.concept_id
  WHERE lower(cc.name) = 'drug'
    AND c.retired = false
    AND cn.voided = false
    AND cn.locale_preferred = true
    AND NOT EXISTS (
      SELECT 1 FROM public.drug d WHERE d.concept_id = c.concept_id AND d.retired = false
    )
  ON CONFLICT DO NOTHING;

  -- INSERT LAB TESTS
  INSERT INTO public.concept (concept_id, retired, short_name, description, form_text, datatype_id, class_id, is_set, creator, date_created, version, uuid)
  SELECT 
    nextval('public.concept_concept_id_seq'),
    false, NULL,
    t.description, NULL,
    v_na_datatype_id,
    v_test_class_id,
    false,
    v_creator_user_id,
    NOW(),
    NULL,
    gen_random_uuid()
  FROM (
    VALUES
      ('Full Blood Count (FBC)', 'Complete blood count test'),
      ('Erythrocyte Sedimentation Rate (ESR)', 'Rate of RBC sedimentation'),
      ('Fasting Blood Sugar (FBS)', 'Blood glucose level after fasting'),
      ('Lipid Profile', 'Measurement of cholesterol and triglycerides'),
      ('Serum Creatinine', 'Kidney function test'),
      ('Urine Full Report (UFR)', 'Complete urinalysis'),
      ('Dengue NS1 Antigen', 'Dengue virus antigen detection'),
      ('Dengue Antibodies (IgG/IgM)', 'Dengue antibody detection'),
      ('Electrocardiogram (ECG)', 'Heart electrical activity recording'),
      ('Ultrasound Scan (USS) Abdomen', 'Abdominal ultrasound imaging')
  ) AS t(name, description)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.concept_name cn
    JOIN public.concept c ON cn.concept_id = c.concept_id
    JOIN public.concept_class cc ON c.class_id = cc.concept_class_id
    WHERE lower(cc.name) IN ('test', 'finding')
      AND cn.voided = false
      AND lower(cn.name) = lower(t.name)
  )
  ON CONFLICT DO NOTHING;

  -- INSERT TEST NAMES
  INSERT INTO public.concept_name (concept_name_id, concept_id, name, locale, locale_preferred, creator, date_created, concept_name_type, voided, uuid)
  SELECT 
    nextval('public.concept_name_concept_name_id_seq'),
    c.concept_id,
    t.name,
    'en',
    true,
    v_creator_user_id,
    NOW(),
    'FULLY_SPECIFIED',
    false,
    gen_random_uuid()
  FROM (
    VALUES
      ('Full Blood Count (FBC)'),
      ('Erythrocyte Sedimentation Rate (ESR)'),
      ('Fasting Blood Sugar (FBS)'),
      ('Lipid Profile'),
      ('Serum Creatinine'),
      ('Urine Full Report (UFR)'),
      ('Dengue NS1 Antigen'),
      ('Dengue Antibodies (IgG/IgM)'),
      ('Electrocardiogram (ECG)'),
      ('Ultrasound Scan (USS) Abdomen')
  ) AS t(name)
  JOIN public.concept c ON true
  JOIN public.concept_class cc ON c.class_id = cc.concept_class_id
  WHERE lower(cc.name) IN ('test', 'finding')
    AND c.concept_id NOT IN (
      SELECT cn.concept_id FROM public.concept_name cn WHERE lower(cn.name) = lower(t.name)
    )
  ON CONFLICT DO NOTHING;

  RAISE NOTICE 'GP Data Injection Complete!';
END $$;
