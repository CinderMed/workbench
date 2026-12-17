#!/usr/bin/env bash
# Runs every check on the examples. Usage: VALIDATOR=/path/to/validator_cli.jar bash tests/run-all.sh
set -u; cd "$(dirname "$0")/.."
J=${VALIDATOR:?set VALIDATOR to the path of validator_cli.jar}; ok=0; ko=0
# The normalizer to run: the reference prototype by default; the golden suite also runs it with the
# TypeScript normalizer (tooling/golden/normalize-ts.mjs). Same command line, output and messages.
NORMALIZE=${NORMALIZE:-node tools/normalize.mjs}
[ -f tools/java/RunMap.class ] || javac -proc:none -cp "$J" tools/java/RunMap.java 2>&1 | grep -v JAVA_TOOL
rm -f time-zone/test-data/bundle-*.json concatenation/test-data/bundle-*.json r5-visit/test-data/bundle-*.json metastra/test-data/*bundle*.json metastra-full/test-data/bundle-*.json motu/test-data/bundle-*.json boolean-value-map/test-data/bundle-*.json mimic-iv-demo/test-data/bundle-*.json element-names/test-data/bundle-*.json type-combinations/test-data/bundle-*.json quote-in-values/test-data/bundle-*.json
run(){ # folder map input output expected_entries [external-refs]
  $NORMALIZE "$1/normalization-$2.json" "$1/test-data/$3.csv" > "$1/test-data/$3.normalized.json" 2>/dev/null
  # FHIR: the example's FHIR version (default 4.0.1; 5.0.0 for r5-visit, #78).
  res=$(java -Xmx2g -cp "$J:tools/java" RunMap "$1" "http://example.org/fhir/$1/StructureMap/$2" "$1/test-data/$3.normalized.json" "$1/test-data/$4.json" "${FHIR:-4.0.1}" 2>&1 | grep -E "Bundle validation|\[error\]")
  n=$(python3 -c "import json;print(len(json.load(open('$1/test-data/$4.json')).get('entry',[])))")
  err=$(echo "$res" | sed -nE 's/.*Bundle validation: ([0-9]+) errors.*/\1/p')
  if [ "$n" = "$5" ] && { [ "$err" = "0" ] || [ "${6:-}" = "external-refs" ]; }; then ok=$((ok+1)); s=OK; else ko=$((ko+1)); s=FAILED; fi
  printf '%-8s %-12s %-22s entries=%s (expected %s) errors=%s %s\n' "$s" "$1" "$3" "$n" "$5" "$err" "${6:-}"
}
run metastra FirstOverview sample-row expected-bundle 6
run metastra FirstOverview negative-row negative-bundle 1
# The full FirstOverview (#278): the 100 variables of the dictionary, built by
# tooling/golden/first-overview/build-project.mjs. The full row creates every one of the 36 roles;
# the sparse row only the Patient and the Encounter.
run metastra-full FirstOverview full-row bundle-full-row 36
run metastra-full FirstOverview sparse-row bundle-sparse-row 2
run motu MotuPatient MotuPatient bundle-MotuPatient 1
run motu HospitalStay HospitalStay bundle-HospitalStay 1 external-refs
run motu Fall Fall bundle-Fall 1 external-refs
run motu Fall Fall-invalid bundle-Fall-invalid 0
# onInvalidValue = fail (normalization 1.1.0): the conversion stops at the first invalid value,
# reports it and writes no rows; valid rows are normalized exactly as with report-drop.
fout=$($NORMALIZE tests/fall-fail.json motu/test-data/Fall-invalid.csv 2>/dev/null); fcode=$?
ferr=$($NORMALIZE tests/fall-fail.json motu/test-data/Fall-invalid.csv 2>&1 >/dev/null)
vout=$($NORMALIZE tests/fall-fail.json motu/test-data/Fall.csv 2>/dev/null)
if [ "$fcode" -ne 0 ] && [ -z "$fout" ] && echo "$ferr" | grep -q 'AdmissionDate: invalid value "31/02/2023" for date (onInvalidValue: fail)' \
   && [ "$vout" = "$(cat motu/test-data/Fall.normalized.json)" ]; then ok=$((ok+1)); s=OK; else ko=$((ko+1)); s=FAILED; fi
printf '%-8s %-12s %-22s exit=%s rows=%s\n' "$s" "motu" "Fall-invalid (fail)" "$fcode" "$([ -z "$fout" ] && echo 0 || echo some)"
# Italian yes/no column (Sì/No): categorical + value map to boolean → Observation.valueBoolean.
# The map is printed from a syntax tree (packages/fml/src/test-support/boolean-value-map.ts).
run boolean-value-map Visit visit-si bundle-visit-si 2
run boolean-value-map Visit visit-no bundle-visit-no 2
run boolean-value-map Visit visit-empty bundle-visit-empty 1
b=$(python3 -c "
import json
v=lambda f:[e['resource'].get('valueBoolean') for e in json.load(open(f))['entry'] if e['resource']['resourceType']=='Observation']
print(v('boolean-value-map/test-data/bundle-visit-si.json'), v('boolean-value-map/test-data/bundle-visit-no.json'))")
if [ "$b" = "[True] [False]" ]; then ok=$((ok+1)); s=OK; else ko=$((ko+1)); s=FAILED; fi
printf '%-8s %-12s %-22s Sì → %s, No → %s\n' "$s" "boolean" "valueBoolean" "${b%% *}" "${b##* }"
# Allowed values (normalization 1.2.0): "sì" is not one of the allowed values Sì/No (case-sensitive),
# so with onInvalidValue = fail the conversion stops instead of creating an Observation without a value.
aout=$($NORMALIZE boolean-value-map/normalization-Visit.json boolean-value-map/test-data/visit-si-lowercase.csv 2>/dev/null); acode=$?
aerr=$($NORMALIZE boolean-value-map/normalization-Visit.json boolean-value-map/test-data/visit-si-lowercase.csv 2>&1 >/dev/null)
if [ "$acode" -ne 0 ] && [ -z "$aout" ] && echo "$aerr" | grep -q 'fumatore: value "sì" is not an allowed value (onInvalidValue: fail)'; then ok=$((ok+1)); s=OK; else ko=$((ko+1)); s=FAILED; fi
printf '%-8s %-12s %-22s exit=%s rows=%s\n' "$s" "boolean" "sì not allowed (fail)" "$acode" "$([ -z "$aout" ] && echo 0 || echo some)"
# Element names (#134): a column named "a b" is used in a creation condition. Its element name must be
# accepted by the HL7 FHIRPath parser, which rejects names whose second character is "_".
run element-names Visit visit-note bundle-visit-note 2
run element-names Visit visit-empty bundle-visit-empty 1
# Type combinations (#153): every combination of the compatibility table that the other examples do
# not cover, on one synthetic row. The values are checked one by one: a value of the wrong type can
# still be valid FHIR.
run type-combinations Visit visit bundle-visit 10
tc=$(python3 tests/type-combinations.py type-combinations/test-data/bundle-visit.json)
echo "$tc" | grep -q "^OK " && ok=$((ok+1)) || ko=$((ko+1))
printf '%-8s %-12s %s\n' "$(echo "$tc" | grep -q '^OK ' && echo OK || echo FAILED)" "types" "${tc#* }"
python3 - <<'PY'
import json
b={"resourceType":"Bundle","type":"transaction","entry":[]}
for t in ['MotuPatient','HospitalStay','Fall']: b['entry']+=json.load(open(f'motu/test-data/bundle-{t}.json'))['entry']
json.dump(b,open('motu/test-data/bundle-merged.json','w'),indent=2)
PY
m=$(java -Xmx2g -jar "$J" motu/test-data/bundle-merged.json -version 4.0.1 -tx n/a 2>&1 | grep -E "^(Success|\*FAILURE\*)")
echo "MOTU merged (order MotuPatient → HospitalStay → Fall): $m"
echo "$m" | grep -q "0 errors" && ok=$((ok+1)) || ko=$((ko+1))
# Long table (#105): MIMIC-IV demo slice, one Observation per lab event row. Each file is normalized
# into an array of rows; RunMap joins the Bundles of the rows. References cross tables, so the three
# Bundles are validated together, in load order Patients → Admissions → Labevents.
run mimic-iv-demo Patients patients bundle-Patients 3
run mimic-iv-demo Admissions admissions bundle-Admissions 3 external-refs
run mimic-iv-demo Labevents labevents bundle-Labevents 60 external-refs
python3 - <<'PY'
import json
b={"resourceType":"Bundle","type":"transaction","entry":[]}
for t in ['Patients','Admissions','Labevents']: b['entry']+=json.load(open(f'mimic-iv-demo/test-data/bundle-{t}.json'))['entry']
json.dump(b,open('mimic-iv-demo/test-data/bundle-merged.json','w'),indent=2)
PY
mm=$(java -Xmx2g -jar "$J" mimic-iv-demo/test-data/bundle-merged.json -version 4.0.1 -tx n/a -ig mimic-iv-demo 2>&1 | grep -E "^(Success|\*FAILURE\*)")
echo "MIMIC-IV demo merged (order Patients → Admissions → Labevents): $mm"
echo "$mm" | grep -q "0 errors" && ok=$((ok+1)) || ko=$((ko+1))
# A value with an apostrophe (#204): compared in base64, because the engine loses the escape of a
# quote. In the creation condition (Valle d'Aosta: created; abroad: nothing) and in a value map
# (Lingua d'oc → BCP-47 oc).
run quote-in-values Patient patient-valle bundle-patient-valle 1
run quote-in-values Patient patient-piemonte bundle-patient-piemonte 1
run quote-in-values Patient patient-estero bundle-patient-estero 0
q=$(python3 -c "
import json
v=lambda f:[c['language']['coding'][0]['code'] for e in json.load(open(f))['entry'] for c in e['resource'].get('communication',[])]
print(v('quote-in-values/test-data/bundle-patient-valle.json'), v('quote-in-values/test-data/bundle-patient-piemonte.json'))")
if [ "$q" = "['fr'] ['oc']" ]; then ok=$((ok+1)); s=OK; else ko=$((ko+1)); s=FAILED; fi
printf '%-8s %-12s %-22s Francese → %s, Lingua d'"'"'oc → %s\n' "$s" "quote" "base64 value map" "${q%% *}" "${q##* }"
# Concatenation (#98): columns joined in order, empty ones skipped; an all-empty row writes nothing.
# A separator with a quote is written in base64 (the engine loses the escape of a quote).
run concatenation Visit visit-full bundle-visit-full 2
run concatenation Visit visit-partial bundle-visit-partial 2
run concatenation Visit visit-empty bundle-visit-empty 2
cc=$(python3 tests/concatenation.py concatenation/test-data)
echo "$cc" | grep -q "^OK " && ok=$((ok+1)) || ko=$((ko+1))
printf '%-8s %-12s %s\n' "$(echo "$cc" | grep -q '^OK ' && echo OK || echo FAILED)" "concat" "${cc#* }"
# Time zone (#107): local Italian times (Europe/Rome) get their offset across both daylight-saving
# changes of 2025; the skipped hour of 30 March is an invalid value, reported and dropped.
run time-zone Visit visits bundle-visits 10
tz=$(python3 tests/time-zone.py time-zone/test-data/bundle-visits.json)
echo "$tz" | grep -q "^OK " && ok=$((ok+1)) || ko=$((ko+1))
printf '%-8s %-12s %s\n' "$(echo "$tz" | grep -q '^OK ' && echo OK || echo FAILED)" "time zone" "${tz#* }"
gerr=$($NORMALIZE time-zone/normalization-Visit.json time-zone/test-data/visits.csv 2>&1 >/dev/null)
if [ "$(echo "$gerr" | grep -c .)" = "1" ] && echo "$gerr" | grep -q 'row 5, measured_at: invalid value "30/03/2025 02:30" for dateTime'; then ok=$((ok+1)); s=OK; else ko=$((ko+1)); s=FAILED; fi
printf '%-8s %-12s %s\n' "$s" "time zone" "skipped hour reported as an invalid value"
# R5 (#78): the StructureMap in its R5 form, an R5 ConceptMap, R5 elements (Encounter.class as a
# list, actualPeriod, Condition.clinicalStatus) and the #156 choice rules, run and validated in R5.
FHIR=5.0.0 run r5-visit Visit visit bundle-visit 4
r5=$(python3 tests/r5-visit.py r5-visit/test-data/bundle-visit.json)
echo "$r5" | grep -q "^OK " && ok=$((ok+1)) || ko=$((ko+1))
printf '%-8s %-12s %s\n' "$(echo "$r5" | grep -q '^OK ' && echo OK || echo FAILED)" "r5" "${r5#* }"
echo "Total: $ok passed, $ko failed"
