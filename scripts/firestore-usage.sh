#!/usr/bin/env bash
# Read-only: what the live Firestore is billed for, from Google's own
# monitoring numbers (Firebase bill, 17 Dec 2026). Changes nothing.
# Needs gcloud signed in to the live project ($LIVE_PROJECT).
set -u
P="$LIVE_PROJECT"
TOKEN=$(gcloud auth print-access-token)
echo "== Databases (edition, point-in-time recovery, location)"
gcloud firestore databases list --format="table(name.basename(),type,databaseEdition,pointInTimeRecoveryEnablement,locationId,deleteProtectionState)" 2>&1
for d in $(gcloud firestore databases list --format="value(name.basename())" 2>/dev/null); do
  echo "== Backup schedules on $d"
  gcloud firestore backups schedules list --database="$d" 2>&1 | head -20
done
echo "== Backups kept"
gcloud firestore backups list --format="table(name.basename(),database.basename(),state,snapshotTime,stats.sizeBytes)" 2>&1 | head -20
echo "== Indexes"
gcloud firestore indexes composite list --format="value(name)" 2>/dev/null | wc -l

END=$(date -u +%Y-%m-%dT%H:%M:%SZ)
START=$(date -u -d '12 days ago' +%Y-%m-%dT00:00:00Z)
ts() { # metric, group-by label(s), aligner
  curl -s -G -H "Authorization: Bearer $TOKEN" "https://monitoring.googleapis.com/v3/projects/$P/timeSeries" \
    --data-urlencode "filter=metric.type=\"$1\"" \
    --data-urlencode "interval.startTime=$START" --data-urlencode "interval.endTime=$END" \
    --data-urlencode "aggregation.alignmentPeriod=86400s" --data-urlencode "aggregation.perSeriesAligner=ALIGN_SUM" \
    --data-urlencode "aggregation.crossSeriesReducer=REDUCE_SUM" $(for g in $2; do printf -- '--data-urlencode aggregation.groupByFields=%s ' "$g"; done)
}
show() { node -e '
let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s||"{}");
if(j.error){console.log("  error:",j.error.message);return}
for(const t of j.timeSeries||[]){const lab=Object.entries({...t.metric.labels,...t.resource.labels}).filter(([k])=>!["project_id"].includes(k)).map(([k,v])=>k+"="+v).join(" ");
console.log("  "+lab);for(const p of (t.points||[]).reverse()){const v=p.value.int64Value??p.value.doubleValue;console.log("    "+p.interval.endTime.slice(0,10)+"  "+Math.round(Number(v)).toLocaleString("en-IN"))}}
if(!(j.timeSeries||[]).length)console.log("  (no data)")})'; }
for m in \
  "firestore.googleapis.com/document/read_ops_count|resource.labels.database_id metric.labels.type" \
  "firestore.googleapis.com/document/write_ops_count|resource.labels.database_id" \
  "firestore.googleapis.com/document/delete_ops_count|resource.labels.database_id" \
  "firestore.googleapis.com/api/request_count|metric.labels.api_method" \
  "firestore.googleapis.com/query_stat/per_query/result_counts|metric.labels.query_type" \
  "firestore.googleapis.com/network/snapshot_listeners|resource.labels.database_id" \
  "datastore.googleapis.com/entity/read_sizes|resource.labels.database_id" \
  ; do
  echo "== ${m%%|*} (per day, UTC)"
  ts "${m%%|*}" "${m#*|}" | show
done
