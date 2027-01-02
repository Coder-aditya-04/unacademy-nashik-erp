package in.kapedutech.erp;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.telephony.PhoneStateListener;
import android.telephony.TelephonyCallback;
import android.telephony.TelephonyManager;
import androidx.core.app.NotificationCompat;
import android.app.Activity;
import android.content.SharedPreferences;
import android.media.MediaMetadataRetriever;
import android.provider.DocumentsContract;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.annotation.ActivityCallback;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.CallLog;
import android.provider.MediaStore;
import android.content.ContentUris;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;
import android.provider.OpenableColumns;

/**
 * Telecalling from the ERP app on the telecaller's own SIM.
 *  dial        places the call (ACTION_CALL; falls back to the dialer)
 *  lastCall    reads the phone's call log for the real talk time
 *  findRecording looks for the file the phone's own call recorder saved
 *  readFile    returns a recording as base64 so the web layer can upload it
 * Android does not let apps record calls themselves (Android 10+), so the
 * recording is the one the phone's built-in recorder makes.
 */
@CapacitorPlugin(
    name = "KapPhone",
    permissions = {
        @Permission(alias = "call", strings = { Manifest.permission.CALL_PHONE }),
        @Permission(alias = "callLog", strings = { Manifest.permission.READ_CALL_LOG }),
        @Permission(alias = "audio", strings = { Manifest.permission.READ_MEDIA_AUDIO }),
        @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE }),
        @Permission(alias = "phoneState", strings = { Manifest.permission.READ_PHONE_STATE })
    }
)
public class KapPhonePlugin extends Plugin {

    /** A recording shared into the app, copied to the app's cache. */
    private JSObject shared = null;

    @Override
    public void load() {
        if (getActivity() != null) takeShared(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        takeShared(intent);
    }

    /** Copies a shared audio file into the cache at once (the read grant is short-lived). */
    private void takeShared(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (uri == null) return;
        String name = "recording.m4a";
        try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) name = c.getString(0);
        } catch (Exception ignored) { }
        File out = new File(getContext().getCacheDir(), "shared-" + System.currentTimeMillis() + "-" + name.replaceAll("[^A-Za-z0-9._-]", "_"));
        try (InputStream in = getContext().getContentResolver().openInputStream(uri); OutputStream os = new FileOutputStream(out)) {
            if (in == null) return;
            byte[] chunk = new byte[64 * 1024];
            int n; long total = 0;
            while ((n = in.read(chunk)) > 0) { os.write(chunk, 0, n); total += n; if (total > MAX_UPLOAD) { out.delete(); return; } }
        } catch (Exception e) { return; }
        intent.setAction(Intent.ACTION_MAIN); // handle it once
        shared = new JSObject();
        shared.put("path", out.getAbsolutePath());
        shared.put("name", name);
        shared.put("size", out.length());
        shared.put("at", System.currentTimeMillis());
        notifyListeners("sharedRecording", shared, true);
    }

    /** The recording last shared into the app, if any; clears it. */
    @PluginMethod
    public void takeSharedRecording(PluginCall call) {
        JSObject r = shared == null ? new JSObject() : shared;
        r.put("found", shared != null);
        shared = null;
        call.resolve(r);
    }

    private static final long MAX_UPLOAD = 25L * 1024 * 1024;

    /* ------------------------------------------------------------------
     * Recordings folder chosen by the user (like TeleCRM's setting): the
     * Storage Access Framework folder picker with a lasting read permission.
     * Play allows this (no All files access needed), and it reaches the
     * recorder folders that Android 11+ hides from normal file reads.
     * ------------------------------------------------------------------ */
    private static final String PREFS = "kap_phone";

    private SharedPreferences prefs() { return getContext().getSharedPreferences(PREFS, 0); }

    /** The chosen folder, if its permission still holds. */
    private Uri savedTree() {
        String s = prefs().getString("recTree", null);
        if (s == null) return null;
        Uri u = Uri.parse(s);
        for (android.content.UriPermission p : getContext().getContentResolver().getPersistedUriPermissions()) {
            if (p.getUri().equals(u) && p.isReadPermission()) return u;
        }
        return null;
    }

    /** "primary:Music/Recordings/Call Recordings" -> "Internal storage/Music/Recordings/Call Recordings". */
    private static String treeLabel(Uri tree) {
        try {
            String id = DocumentsContract.getTreeDocumentId(tree);
            return id.replaceFirst("^primary:", "Internal storage/").replaceFirst("^([0-9A-F]{4}-[0-9A-F]{4}):", "SD card/");
        } catch (Exception e) { return tree.toString(); }
    }

    /** Where the phone's own recorder usually saves, to open the picker there. */
    private static String likelyFolder() {
        String m = Build.MANUFACTURER.toLowerCase();
        if (m.contains("xiaomi") || m.contains("redmi") || m.contains("poco")) return "MIUI/sound_recorder/call_rec";
        if (m.contains("oppo") || m.contains("realme") || m.contains("oneplus")) return "Music/Recordings/Call Recordings";
        if (m.contains("vivo") || m.contains("iqoo")) return "Recordings/Record/Call";
        if (m.contains("samsung")) return "Recordings/Call";
        return "Recordings";
    }

    @PluginMethod
    public void pickRecordingsFolder(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        if (Build.VERSION.SDK_INT >= 26) {
            Uri start = savedTree();
            if (start == null) start = DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:" + likelyFolder());
            i.putExtra(DocumentsContract.EXTRA_INITIAL_URI, start);
        }
        startActivityForResult(call, i, "folderPicked");
    }

    @ActivityCallback
    private void folderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject r = new JSObject();
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            r.put("picked", false);
            call.resolve(r);
            return;
        }
        Uri tree = data.getData();
        try {
            getContext().getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Exception e) {
            r.put("picked", false);
            r.put("error", e.getMessage());
            call.resolve(r);
            return;
        }
        prefs().edit().putString("recTree", tree.toString()).apply();
        r.put("picked", true);
        r.put("path", treeLabel(tree));
        int[] count = { 0 };
        DocHit newest = walkTree(tree, DocumentsContract.getTreeDocumentId(tree), 0, 0, "", null, count);
        r.put("audioFiles", count[0]);
        if (newest != null) r.put("newest", newest.name);
        call.resolve(r);
    }

    @PluginMethod
    public void recordingsFolder(PluginCall call) {
        Uri t = savedTree();
        JSObject r = new JSObject();
        r.put("set", t != null);
        r.put("suggest", "Internal storage/" + likelyFolder());
        if (t != null) r.put("path", treeLabel(t));
        call.resolve(r);
    }

    private static class DocHit {
        Uri uri; String name; long modified; long size; int score;
    }

    /** Audio files in the chosen folder (and 3 levels below) changed since `since`; best match wins. */
    private DocHit walkTree(Uri tree, String parentId, int depth, long since, String want, DocHit best, int[] count) {
        return walkTree(tree, parentId, depth, since, want, best, count, null);
    }

    private DocHit walkTree(Uri tree, String parentId, int depth, long since, String want, DocHit best, int[] count, java.util.List<DocHit> all) {
        Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parentId);
        String[] cols = { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_LAST_MODIFIED, DocumentsContract.Document.COLUMN_SIZE };
        try (Cursor c = getContext().getContentResolver().query(kids, cols, null, null, null)) {
            while (c != null && c.moveToNext()) {
                String id = c.getString(0);
                String name = c.getString(1) == null ? "" : c.getString(1);
                String mime = c.getString(2) == null ? "" : c.getString(2);
                long mod = c.isNull(3) ? 0 : c.getLong(3);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    if (depth < 3 && !name.startsWith(".")) best = walkTree(tree, id, depth + 1, since, want, best, count, all);
                    continue;
                }
                String lower = name.toLowerCase();
                if (!(mime.startsWith("audio/") || isAudioName(lower))) continue;
                count[0]++;
                if (mod < since - 30000) continue;
                int score = 1;
                if (want.length() == 10 && lower.replaceAll("[^0-9]", "").contains(want)) score += 4;
                if (all != null) {
                    DocHit a = new DocHit();
                    a.uri = DocumentsContract.buildDocumentUriUsingTree(tree, id);
                    a.name = name; a.modified = mod; a.size = c.isNull(4) ? 0 : c.getLong(4); a.score = score;
                    all.add(a);
                }
                if (best == null || score > best.score || (score == best.score && mod > best.modified)) {
                    DocHit h = new DocHit();
                    h.uri = DocumentsContract.buildDocumentUriUsingTree(tree, id);
                    h.name = name; h.modified = mod; h.size = c.isNull(4) ? 0 : c.getLong(4); h.score = score;
                    best = h;
                }
            }
        } catch (Exception ignored) { }
        return best;
    }

    /** Length of an audio file in seconds, or -1. */
    private long durationOf(Uri uri) {
        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
        try {
            mmr.setDataSource(getContext(), uri);
            String d = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            return d == null ? -1 : Long.parseLong(d) / 1000;
        } catch (Exception e) {
            return -1;
        } finally {
            try { mmr.release(); } catch (Exception ignored) { }
        }
    }

    /**
     * The recording for this call in the chosen folder. A file whose name has
     * the number wins. Otherwise, among the files saved from the call's start
     * until 10 minutes after it ended, the one of about the right length that
     * was saved closest to the end of the call (22 Dec 2026: before, only the newest file was tried, so a
     * later call's recording hid this one when the upload ran late).
     */
    private JSObject fromChosenFolder(long since, String want, long talk) {
        Uri tree = savedTree();
        if (tree == null) return null;
        java.util.List<DocHit> all = new java.util.ArrayList<>();
        walkTree(tree, DocumentsContract.getTreeDocumentId(tree), 0, since, want, null, new int[] { 0 }, all);
        long until = since + (talk > 0 ? talk * 1000 : 3600000L) + 10 * 60000L;
        DocHit best = null;
        long bestGap = Long.MAX_VALUE;
        for (DocHit h : all) {
            if (h.modified < since - 30000 || h.modified > until) continue;
            if (h.score >= 5) {
                if (best == null || best.score < 5 || Math.abs(h.modified - since) < Math.abs(best.modified - since)) { best = h; bestGap = 0; }
                continue;
            }
            if (best != null && best.score >= 5) continue;
            long gap;
            if (talk > 0) {
                long d = durationOf(h.uri);
                // Another call's recording. Some recorders start at the dial tone, so
                // a file may be up to a minute of ringing longer than the talk.
                if (d >= 0 && (d < talk - Math.max(15, talk / 4) || d > talk + Math.max(75, talk / 4))) continue;
                gap = Math.abs(h.modified - (since + talk * 1000)); // saved when this call ended
            } else {
                gap = Math.abs(h.modified - since);
            }
            if (gap < bestGap) { bestGap = gap; best = h; }
        }
        if (best == null) return null;
        JSObject r = new JSObject();
        r.put("found", true);
        r.put("uri", best.uri.toString());
        r.put("name", best.name);
        r.put("size", best.size);
        r.put("from", "folder");
        return r;
    }

    private static final String[] RECORDER_DIRS = {
        "Recordings/Call", "Recordings/Call recordings", "Recordings", "Call", "CallRecordings",
        "MIUI/sound_recorder/call_rec", "Music/Recordings/Call Recordings", "Record/Call",
        "Sounds/CallRecord", "PhoneRecord", "Android/media/com.google.android.dialer/CallRecordings",
        "Download/Call Recordings", "Recordings/Call Recordings", "Music/Call Recordings", "Recorder/call",
        "Sounds/CallRecordings", "Call recordings", "Record/PhoneRecord", "VoiceRecorder/Call", "Recordings/Sound records",
        "Recordings/Record/Call", "Record/Call recordings", "Music/Recordings/Call", "Recordings/Voice Recorder", "Recorder",
        "Music/Recorder", "SoundRecorder", "Sounds", "Documents/Recordings", "Android/media/com.samsung.android.app.voicenote/Call"
    };

    private static boolean isAudioName(String n) {
        return n.endsWith(".m4a") || n.endsWith(".mp3") || n.endsWith(".amr") || n.endsWith(".aac") || n.endsWith(".wav")
            || n.endsWith(".ogg") || n.endsWith(".3gp") || n.endsWith(".opus") || n.endsWith(".awb");
    }

    private String audioAlias() {
        return Build.VERSION.SDK_INT >= 33 ? "audio" : "storage";
    }

    @PluginMethod
    public void permissions(PluginCall call) {
        JSObject r = new JSObject();
        r.put("call", getPermissionState("call") == PermissionState.GRANTED);
        r.put("callLog", getPermissionState("callLog") == PermissionState.GRANTED);
        r.put("audio", getPermissionState(audioAlias()) == PermissionState.GRANTED);
        r.put("phoneState", getPermissionState("phoneState") == PermissionState.GRANTED);
        r.put("overlay", Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(getContext()));
        call.resolve(r);
    }

    // ---- Back to the app when the call ends (Aditya, 7 Dec 2026) ----
    // Watches the call state after dial(); on hang-up it tells the web layer
    // ("callEnded") and brings the app to the front so the caller fills the
    // result. Android lets an app open itself from the background only with
    // "Display over other apps"; without it a notification does the job.
    private TelephonyManager tm;
    private Object watcher;
    private boolean sawOffhook = false;
    private long watchUntil = 0;

    private void stopWatch() {
        try {
            if (tm != null && watcher != null) {
                if (Build.VERSION.SDK_INT >= 31 && watcher instanceof TelephonyCallback) tm.unregisterTelephonyCallback((TelephonyCallback) watcher);
                else if (watcher instanceof PhoneStateListener) tm.listen((PhoneStateListener) watcher, PhoneStateListener.LISTEN_NONE);
            }
        } catch (Exception ignored) { }
        watcher = null;
    }

    // Our own call timer (Aditya, 2 Jan 2027): when the phone's call log cannot
    // be read (permission off, or the phone never writes the row) talk time still
    // counts, second by second. Android tells an app when the phone goes off the
    // hook, not when the other side answers, so this includes the ringing.
    private String watchNumber = "";
    private long offhookAt = 0;
    private static final int KEEP_TIMERS = 40;

    private synchronized long stopTimer() {
        if (offhookAt <= 0) return 0;
        long seconds = Math.max(0, (System.currentTimeMillis() - offhookAt) / 1000);
        try {
            org.json.JSONArray old = new org.json.JSONArray(prefs().getString("timers", "[]"));
            org.json.JSONArray keep = new org.json.JSONArray();
            for (int i = Math.max(0, old.length() - KEEP_TIMERS + 1); i < old.length(); i++) keep.put(old.get(i));
            keep.put(new org.json.JSONObject().put("n", watchNumber).put("at", offhookAt).put("s", seconds));
            prefs().edit().putString("timers", keep.toString()).apply();
        } catch (Exception ignored) { }
        offhookAt = 0;
        return seconds;
    }

    /** The timed call to this number since `since` (ms): { found, seconds, at }. */
    @PluginMethod
    public void callTimer(PluginCall call) {
        String want = last10(call.getString("number", ""));
        long since = call.getLong("since", 0L);
        JSObject r = new JSObject();
        r.put("found", false);
        try {
            org.json.JSONArray list = new org.json.JSONArray(prefs().getString("timers", "[]"));
            for (int i = list.length() - 1; i >= 0; i--) {
                org.json.JSONObject t = list.getJSONObject(i);
                // A call belongs to this tap only if it began within 2 minutes of it.
                if (!want.equals(t.optString("n")) || t.optLong("at") < since - 10000 || t.optLong("at") > since + 120000) continue;
                r.put("found", true);
                r.put("seconds", t.optLong("s"));
                r.put("at", t.optLong("at"));
                break;
            }
        } catch (Exception ignored) { }
        call.resolve(r);
    }

    private void onState(int state) {
        if (state == TelephonyManager.CALL_STATE_OFFHOOK && offhookAt <= 0) offhookAt = System.currentTimeMillis();
        if (state == TelephonyManager.CALL_STATE_OFFHOOK || state == TelephonyManager.CALL_STATE_RINGING) { sawOffhook = true; return; }
        if (state == TelephonyManager.CALL_STATE_IDLE && sawOffhook) {
            sawOffhook = false;
            stopTimer();
            stopWatch();
            new Handler(Looper.getMainLooper()).postDelayed(this::backToApp, 700);
        } else if (System.currentTimeMillis() > watchUntil) {
            stopWatch();
        }
    }

    private void watchCall() {
        if (getPermissionState("phoneState") != PermissionState.GRANTED) return;
        stopWatch();
        sawOffhook = false;
        offhookAt = 0;
        watchUntil = System.currentTimeMillis() + 3 * 60 * 60 * 1000L;
        try {
            tm = (TelephonyManager) getContext().getSystemService(Context.TELEPHONY_SERVICE);
            if (tm == null) return;
            if (Build.VERSION.SDK_INT >= 31) {
                CallWatcher w = new CallWatcher();
                tm.registerTelephonyCallback(getContext().getMainExecutor(), w);
                watcher = w;
            } else {
                PhoneStateListener l = new PhoneStateListener() {
                    @Override
                    public void onCallStateChanged(int state, String phoneNumber) { onState(state); }
                };
                tm.listen(l, PhoneStateListener.LISTEN_CALL_STATE);
                watcher = l;
            }
        } catch (Exception e) { watcher = null; }
    }

    @androidx.annotation.RequiresApi(31)
    private class CallWatcher extends TelephonyCallback implements TelephonyCallback.CallStateListener {
        @Override
        public void onCallStateChanged(int state) { onState(state); }
    }

    private void backToApp() {
        JSObject ev = new JSObject();
        ev.put("at", System.currentTimeMillis());
        notifyListeners("callEnded", ev, true);
        if (!bringBack) { bringBack = true; return; }
        Context ctx = getContext();
        Intent open = new Intent(ctx, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        boolean canOpen = Build.VERSION.SDK_INT < 29 || (Build.VERSION.SDK_INT >= 23 && Settings.canDrawOverlays(ctx));
        if (canOpen) {
            try { ctx.startActivity(open); return; } catch (Exception ignored) { }
        }
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel("kap_call_end", "After a call", NotificationManager.IMPORTANCE_HIGH);
                ch.setDescription("Brings you back to fill the call result");
                nm.createNotificationChannel(ch);
            }
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(ctx, 4711, open, flags);
            NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, "kap_call_end")
                .setSmallIcon(ctx.getApplicationInfo().icon)
                .setContentTitle("Call ended")
                .setContentText("Tap to fill how the call went")
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setAutoCancel(true)
                .setContentIntent(pi)
                .setFullScreenIntent(pi, true);
            nm.notify(4711, b.build());
        } catch (Exception ignored) { }
    }

    /** The app's page in phone Settings, where a refused permission is turned on. */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception e) {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        }
        call.resolve();
    }

    /**
     * Is a phone call going on right now? The call log only gets the call's
     * row (with its talk time) after the call ends, so the app must not read
     * it while the person is still talking (e.g. they opened the app mid-call
     * to look at the student).
     */
    @PluginMethod
    public void callState(PluginCall call) {
        JSObject r = new JSObject();
        boolean known = getPermissionState("phoneState") == PermissionState.GRANTED;
        boolean active = false;
        if (known) {
            try {
                android.telecom.TelecomManager tcm = (android.telecom.TelecomManager) getContext().getSystemService(Context.TELECOM_SERVICE);
                if (tcm != null) active = tcm.isInCall();
                else {
                    TelephonyManager t = (TelephonyManager) getContext().getSystemService(Context.TELEPHONY_SERVICE);
                    active = t != null && t.getCallState() != TelephonyManager.CALL_STATE_IDLE;
                }
            } catch (Exception e) { known = false; }
        }
        r.put("known", known);
        r.put("active", active);
        call.resolve(r);
    }

    /** Fires "callEnded" when the call started from a tel: link ends, without opening the app. */
    private boolean bringBack = true;

    @PluginMethod
    public void watch(PluginCall call) {
        bringBack = call.getBoolean("bringBack", false);
        watchNumber = last10(call.getString("number", ""));
        new Handler(Looper.getMainLooper()).post(this::watchCall);
        call.resolve();
    }

    @PluginMethod
    public void requestAll(PluginCall call) {
        requestPermissionForAliases(new String[] { "call", "callLog", audioAlias(), "phoneState" }, call, "afterRequestAll");
    }

    @PermissionCallback
    private void afterRequestAll(PluginCall call) {
        permissions(call);
    }

    @PluginMethod
    public void dial(PluginCall call) {
        String number = call.getString("number", "");
        if (number == null || number.replaceAll("[^0-9+]", "").length() < 10) {
            call.reject("Invalid number");
            return;
        }
        String clean = number.replaceAll("[^0-9+]", "");
        boolean direct = getPermissionState("call") == PermissionState.GRANTED;
        Intent i = new Intent(direct ? Intent.ACTION_CALL : Intent.ACTION_DIAL, Uri.parse("tel:" + clean));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        bringBack = true;
        watchNumber = last10(clean);
        new Handler(Looper.getMainLooper()).post(this::watchCall); // listeners need the main looper
        getContext().startActivity(i);
        JSObject r = new JSObject();
        r.put("direct", direct);
        r.put("startedAt", System.currentTimeMillis());
        call.resolve(r);
    }

    private static String last10(String n) {
        String d = n == null ? "" : n.replaceAll("[^0-9]", "");
        return d.length() > 10 ? d.substring(d.length() - 10) : d;
    }

    /**
     * Talk time of the calls made to this number since `since` (ms). A call that
     * dropped and was dialled again counts both parts (before, only the newest
     * row), and a call back from the parent in that time is not taken for it.
     */
    @PluginMethod
    public void lastCall(PluginCall call) {
        if (getPermissionState("callLog") != PermissionState.GRANTED) {
            call.reject("Call log permission not granted");
            return;
        }
        String want = last10(call.getString("number", ""));
        long since = call.getLong("since", 0L);
        String[] cols = { CallLog.Calls.NUMBER, CallLog.Calls.DURATION, CallLog.Calls.DATE, CallLog.Calls.TYPE };
        JSObject r = new JSObject();
        r.put("found", false);
        try (Cursor c = getContext().getContentResolver().query(CallLog.Calls.CONTENT_URI, cols,
                // The call-log time is when the call was placed, just after the tap.
                // A wide window picked up an earlier unanswered try to the same
                // number (0 s) while this call's row was not written yet.
                CallLog.Calls.DATE + " >= ?", new String[] { String.valueOf(since - 10000) }, CallLog.Calls.DATE + " DESC")) {
            if (c != null) {
                long total = 0, longest = 0;
                boolean made = false;
                while (c.moveToNext()) {
                    if (!last10(c.getString(0)).equals(want)) continue;
                    int type = c.getInt(3);
                    // Some phones use their own type numbers for a call made, so
                    // only the ones that are surely not a call made are left out.
                    if (type == CallLog.Calls.INCOMING_TYPE || type == CallLog.Calls.MISSED_TYPE || type == CallLog.Calls.REJECTED_TYPE
                        || type == CallLog.Calls.BLOCKED_TYPE || type == CallLog.Calls.VOICEMAIL_TYPE) continue;
                    total += c.getLong(1);
                    longest = Math.max(longest, c.getLong(1));
                    if (made) continue;
                    made = true;
                    r.put("found", true);
                    r.put("at", c.getLong(2)); // newest first
                    r.put("type", "OUTGOING");
                }
                if (made) { r.put("talkSeconds", total); r.put("longest", longest); }
            }
        } catch (SecurityException e) {
            call.reject("Call log blocked: " + e.getMessage());
            return;
        }
        call.resolve(r);
    }

    /** Incoming and missed calls since `since` (ms), newest first, at most 100: so calls parents make to the phone reach the ERP too. */
    @PluginMethod
    public void recentCalls(PluginCall call) {
        if (getPermissionState("callLog") != PermissionState.GRANTED) { call.reject("Call log permission not granted"); return; }
        long since = call.getLong("since", System.currentTimeMillis() - 86400000L);
        // With outgoing: true, calls dialled straight from the phone's own dialer too.
        boolean outgoing = Boolean.TRUE.equals(call.getBoolean("outgoing", false));
        String[] cols = { CallLog.Calls.NUMBER, CallLog.Calls.DURATION, CallLog.Calls.DATE, CallLog.Calls.TYPE };
        JSArray list = new JSArray();
        try (Cursor c = getContext().getContentResolver().query(CallLog.Calls.CONTENT_URI, cols,
                CallLog.Calls.DATE + " > ? AND " + CallLog.Calls.TYPE + " IN (?, ?, ?, ?)",
                new String[] { String.valueOf(since), String.valueOf(CallLog.Calls.INCOMING_TYPE), String.valueOf(CallLog.Calls.MISSED_TYPE), String.valueOf(CallLog.Calls.REJECTED_TYPE),
                    String.valueOf(outgoing ? CallLog.Calls.OUTGOING_TYPE : CallLog.Calls.INCOMING_TYPE) },
                CallLog.Calls.DATE + " DESC")) {
            while (c != null && c.moveToNext() && list.length() < 100) {
                String num = last10(c.getString(0));
                if (num.length() != 10) continue;
                JSObject o = new JSObject();
                o.put("number", num);
                o.put("talkSeconds", c.getLong(1));
                o.put("at", c.getLong(2));
                int t = c.getInt(3);
                o.put("type", t == CallLog.Calls.INCOMING_TYPE ? "INCOMING" : t == CallLog.Calls.OUTGOING_TYPE ? "OUTGOING" : "MISSED");
                list.put(o);
            }
        } catch (SecurityException e) { call.reject("Call log blocked: " + e.getMessage()); return; }
        JSObject r = new JSObject();
        r.put("calls", list);
        call.resolve(r);
    }

    /**
     * Recording check: what this app can see on this phone, so we can tell
     * where the phone's call recorder saves its files.
     */
    @PluginMethod
    public void scanRecordings(PluginCall call) {
        long since = call.getLong("since", System.currentTimeMillis() - 3L * 86400000L);
        JSObject r = new JSObject();
        r.put("model", Build.MANUFACTURER + " " + Build.MODEL);
        r.put("android", Build.VERSION.RELEASE + " (SDK " + Build.VERSION.SDK_INT + ")");
        r.put("callLog", getPermissionState("callLog") == PermissionState.GRANTED);
        r.put("audio", getPermissionState(audioAlias()) == PermissionState.GRANTED);
        r.put("allFiles", allFiles());
        Uri tree = savedTree();
        r.put("folder", tree == null ? "" : treeLabel(tree));
        r.put("suggest", "Internal storage/" + likelyFolder());
        if (tree != null) {
            int[] count = { 0 };
            DocHit h = walkTree(tree, DocumentsContract.getTreeDocumentId(tree), 0, since, "", null, count);
            r.put("folderAudio", count[0]);
            if (h != null) r.put("folderNewest", h.name);
        }
        if (allFiles()) {
            File newest = walkForRecording(Environment.getExternalStorageDirectory(), 0, since, "", 0, null, false);
            if (newest != null) r.put("newestRecording", newest.getAbsolutePath().replace(Environment.getExternalStorageDirectory().getAbsolutePath() + "/", ""));
        }
        String dialer = "";
        try {
            android.telecom.TelecomManager tm = (android.telecom.TelecomManager) getContext().getSystemService(android.content.Context.TELECOM_SERVICE);
            if (tm != null && tm.getDefaultDialerPackage() != null) dialer = tm.getDefaultDialerPackage();
        } catch (Exception ignored) { }
        r.put("dialer", dialer);
        File root = Environment.getExternalStorageDirectory();
        JSArray dirs = new JSArray();
        for (String rel : RECORDER_DIRS) {
            File[] files = new File(root, rel).listFiles();
            if (files == null) continue;
            int audio = 0;
            for (File f : files) if (f.isFile() && isAudioName(f.getName().toLowerCase())) audio++;
            dirs.put(rel + " (" + audio + " audio)");
        }
        r.put("folders", dirs);
        JSArray media = new JSArray();
        try {
            Uri coll = Build.VERSION.SDK_INT >= 29 ? MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL) : MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
            String pathCol = Build.VERSION.SDK_INT >= 29 ? MediaStore.MediaColumns.RELATIVE_PATH : MediaStore.MediaColumns.DATA;
            String[] cols = { MediaStore.MediaColumns.DISPLAY_NAME, pathCol, MediaStore.Audio.AudioColumns.DURATION, MediaStore.MediaColumns.DATE_ADDED };
            try (Cursor c = getContext().getContentResolver().query(coll, cols, MediaStore.MediaColumns.DATE_ADDED + " >= ?",
                    new String[] { String.valueOf(since / 1000) }, MediaStore.MediaColumns.DATE_ADDED + " DESC")) {
                while (c != null && c.moveToNext() && media.length() < 12) {
                    long dur = c.isNull(2) ? -1 : c.getLong(2) / 1000;
                    media.put((c.getString(1) == null ? "" : c.getString(1)) + (c.getString(0) == null ? "" : c.getString(0)) + " · " + dur + "s");
                }
            }
        } catch (Exception e) {
            r.put("mediaError", e.getMessage());
        }
        r.put("media", media);
        call.resolve(r);
    }

    /** True when "All files access" is on (Android 11+), or not needed (Android 10 and older). */
    private static boolean allFiles() {
        return Build.VERSION.SDK_INT < 30 || Environment.isExternalStorageManager();
    }

    @PluginMethod
    public void allFilesAccess(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", allFiles());
        r.put("needed", Build.VERSION.SDK_INT >= 30);
        call.resolve(r);
    }

    /** Opens the phone's "All files access" switch for KAP ERP. */
    @PluginMethod
    public void openAllFilesSettings(PluginCall call) {
        try {
            Intent i = new Intent(android.provider.Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception e) {
            Intent i = new Intent(android.provider.Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        }
        call.resolve();
    }

    /** Walks folders whose path mentions "record" or "call" (any brand's recorder), up to 5 levels deep. */
    private File walkForRecording(File dir, int depth, long since, String want, long talk, File best, boolean inRecDir) {
        File[] files = dir.listFiles();
        if (files == null) return best;
        for (File f : files) {
            String n = f.getName().toLowerCase();
            if (f.isDirectory()) {
                if (depth >= 5 || n.startsWith(".") || n.equals("android") && depth == 0) continue;
                boolean rec = inRecDir || n.contains("record") || n.contains("call") || n.contains("rec");
                if (rec || depth < 2) best = walkForRecording(f, depth + 1, since, want, talk, best, rec);
                continue;
            }
            if (!inRecDir || !isAudioName(n) || f.lastModified() < since - 30000) continue;
            if (want.length() == 10 && n.replaceAll("[^0-9]", "").contains(want)) return f;
            if (best == null || f.lastModified() > best.lastModified()) best = f;
        }
        return best;
    }

    /** Newest audio file in the usual recorder folders, changed since `since` (ms). */
    @PluginMethod
    public void findRecording(PluginCall call) {
        long since = call.getLong("since", 0L);
        String want = last10(call.getString("number", ""));
        // A small number from the web layer arrives as an Integer, and getLong()
        // then gives the default: the length check below never ran (2 Jan 2027).
        long talk = call.getInt("talkSeconds", 0);
        // 1. The folder the user chose in the app (most reliable on Android 11+).
        try {
            JSObject chosen = fromChosenFolder(since, want, talk);
            if (chosen != null) { call.resolve(chosen); return; }
        } catch (Exception ignored) { }
        File root = Environment.getExternalStorageDirectory();
        File best = null;
        JSArray looked = new JSArray();
        for (String rel : RECORDER_DIRS) {
            File dir = new File(root, rel);
            File[] files = dir.listFiles();
            if (files == null) continue;
            looked.put(rel);
            for (File f : files) {
                if (!f.isFile() || f.lastModified() < since - 30000) continue;
                String n = f.getName().toLowerCase();
                if (!isAudioName(n)) continue;
                boolean nameHasNumber = want.length() == 10 && n.replaceAll("[^0-9]", "").contains(want);
                if (best == null || nameHasNumber || f.lastModified() > best.lastModified()) best = f;
                if (nameHasNumber) break;
            }
        }
        // With "All files access" look through every recorder-like folder too
        // (Oppo/Realme Music/Recordings/Call Recordings, Xiaomi MIUI/sound_recorder/call_rec, …).
        if (best == null && allFiles()) {
            try { best = walkForRecording(root, 0, since, want, talk, null, false); } catch (Exception ignored) { }
        }
        JSObject r = new JSObject();
        r.put("looked", looked);
        r.put("allFiles", allFiles());
        // Android 11+ often hides recorder folders from listFiles(); ask the
        // media index instead for audio added since the call started.
        if (best == null) {
            try {
                JSObject m = fromMediaStore(since, want, talk, r);
                if (m != null) { m.put("looked", looked); call.resolve(m); return; }
            } catch (Exception e) {
                r.put("mediaError", e.getMessage());
            }
        }
        if (best == null) {
            r.put("found", false);
        } else {
            r.put("found", true);
            r.put("path", best.getAbsolutePath());
            r.put("size", best.length());
            r.put("name", best.getName());
        }
        call.resolve(r);
    }

    /** Newest audio in the media index since `since`, preferring call-recorder folders and names with the number. */
    private JSObject fromMediaStore(long since, String want, long talk, JSObject debug) {
        Uri coll = Build.VERSION.SDK_INT >= 29 ? MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL) : MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
        String pathCol = Build.VERSION.SDK_INT >= 29 ? MediaStore.MediaColumns.RELATIVE_PATH : MediaStore.MediaColumns.DATA;
        String[] cols = { MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.DATE_ADDED, pathCol, MediaStore.Audio.AudioColumns.DURATION };
        JSArray seen = new JSArray();
        long afterSec = Math.max(0, (since - 30000) / 1000);
        JSObject best = null;
        int bestScore = -1;
        try (Cursor c = getContext().getContentResolver().query(coll, cols,
                MediaStore.MediaColumns.DATE_ADDED + " >= ?", new String[] { String.valueOf(afterSec) },
                MediaStore.MediaColumns.DATE_ADDED + " DESC")) {
            if (c == null) return null;
            while (c.moveToNext()) {
                long id = c.getLong(0);
                String name = c.getString(1) == null ? "" : c.getString(1);
                String where = c.getString(4) == null ? "" : c.getString(4).toLowerCase();
                String lower = name.toLowerCase();
                long durSec = c.isNull(5) ? -1 : c.getLong(5) / 1000;
                // Saved long after this call ended: a later call's recording.
                long addedMs = c.isNull(3) ? 0 : c.getLong(3) * 1000;
                if (talk > 0 && addedMs > since + talk * 1000 + 10 * 60000L) continue;
                if (seen.length() < 8) seen.put(where + name + " (" + durSec + "s)");
                int score = 0;
                if (where.contains("call") || lower.contains("call")) score += 2;
                if (where.contains("record")) score += 1;
                if (want.length() == 10 && lower.replaceAll("[^0-9]", "").contains(want)) score += 4;
                // Same length as the call in the call log: almost surely this call,
                // whatever folder or name the phone's recorder uses.
                if (talk > 0 && durSec >= 0 && Math.abs(durSec - talk) <= Math.max(6, talk / 10)) score += 3;
                if (score == 0) continue; // not a call recording (music, voice notes)
                if (score > bestScore) {
                    bestScore = score;
                    best = new JSObject();
                    best.put("found", true);
                    best.put("uri", ContentUris.withAppendedId(coll, id).toString());
                    best.put("name", name);
                    best.put("size", c.getLong(2));
                    best.put("from", "media");
                }
            }
        }
        if (debug != null) debug.put("media", seen);
        return best;
    }

    @PluginMethod
    public void readFile(PluginCall call) {
        String uri = call.getString("uri", "");
        if (uri != null && !uri.isEmpty()) {
            try (InputStream in = getContext().getContentResolver().openInputStream(Uri.parse(uri))) {
                if (in == null) { call.reject("Could not open the recording"); return; }
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] chunk = new byte[64 * 1024];
                int n;
                while ((n = in.read(chunk)) > 0) {
                    out.write(chunk, 0, n);
                    if (out.size() > MAX_UPLOAD) { call.reject("Recording is too large"); return; }
                }
                JSObject r = new JSObject();
                r.put("base64", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
                r.put("name", call.getString("name", "recording.m4a"));
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Could not read: " + e.getMessage());
            }
            return;
        }
        String path = call.getString("path", "");
        File f = new File(path == null ? "" : path);
        if (!f.isFile()) { call.reject("File not found"); return; }
        if (f.length() > MAX_UPLOAD) { call.reject("Recording is too large"); return; }
        byte[] buf = new byte[(int) f.length()];
        try (FileInputStream in = new FileInputStream(f)) {
            int off = 0;
            while (off < buf.length) {
                int n = in.read(buf, off, buf.length - off);
                if (n < 0) break;
                off += n;
            }
        } catch (IOException e) {
            call.reject("Could not read: " + e.getMessage());
            return;
        }
        JSObject r = new JSObject();
        r.put("base64", Base64.encodeToString(buf, Base64.NO_WRAP));
        r.put("name", f.getName());
        call.resolve(r);
    }
}
