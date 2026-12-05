package in.kapedutech.erp;

import android.Manifest;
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
        @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE })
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
        call.resolve(r);
    }

    @PluginMethod
    public void requestAll(PluginCall call) {
        requestPermissionForAliases(new String[] { "call", "callLog", audioAlias() }, call, "afterRequestAll");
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

    /** Newest call-log entry for this number since `since` (ms). */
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
                CallLog.Calls.DATE + " >= ?", new String[] { String.valueOf(since - 60000) }, CallLog.Calls.DATE + " DESC")) {
            if (c != null) {
                while (c.moveToNext()) {
                    if (!last10(c.getString(0)).equals(want)) continue;
                    r.put("found", true);
                    r.put("talkSeconds", c.getLong(1));
                    r.put("at", c.getLong(2));
                    int type = c.getInt(3);
                    r.put("type", type == CallLog.Calls.OUTGOING_TYPE ? "OUTGOING" : type == CallLog.Calls.INCOMING_TYPE ? "INCOMING" : type == CallLog.Calls.MISSED_TYPE ? "MISSED" : "OTHER");
                    break;
                }
            }
        } catch (SecurityException e) {
            call.reject("Call log blocked: " + e.getMessage());
            return;
        }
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
        long talk = call.getLong("talkSeconds", 0L);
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
