#!/bin/bash
PREV_OFFSET=0
PREV_CLASS=0
while true; do
  if [ -f scripts/progress.json ]; then
    CLASSLINE=$(grep -o '"classIndex":[^,]*' scripts/progress.json)
    OFFSETLINE=$(grep -o '"offset":[^}]*' scripts/progress.json)
    CLASS=$(echo "$CLASSLINE" | grep -o '[0-9]*')
    OFFSET=$(echo "$OFFSETLINE" | grep -o '[0-9]*')
    
    if [ ! -z "$CLASS" ]; then
      CLASSES=("Anatomy" "ConvSet" "Drug" "Finding" "Frequency" "LabSet" "MedSet" "Misc" "Misc Order" "Pharmacologic Drug Class" "Procedure" "Question" "Specimen" "Symptom" "Symptom/Finding" "Test" "Units of Measure" "Diagnosis")
      CLASSNAME="${CLASSES[$CLASS]}"
      
      if [ "$CLASS" != "$PREV_CLASS" ] || [ "$OFFSET" != "$PREV_OFFSET" ]; then
        PROGRESS=$((OFFSET / 500))
        echo "[$(date '+%H:%M:%S')] Class: ${CLASSNAME} | Page: ${PROGRESS} | Offset: ${OFFSET}"
        PREV_CLASS="$CLASS"
        PREV_OFFSET="$OFFSET"
      fi
    fi
  fi
  
  if ! pgrep -f "tsx scripts/raw-ocl-download" > /dev/null; then
    echo "[$(date '+%H:%M:%S')] === IMPORT COMPLETE ==="
    break
  fi
  
  sleep 1
done
