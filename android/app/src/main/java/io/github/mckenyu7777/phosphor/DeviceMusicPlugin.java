package io.github.mckenyu7777.phosphor;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentUris;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The songs already on the phone, read from Android's own media index (what music players list), so whole folders
 * can be added at once. Nothing is copied: mobile/device-music.js keeps each song's content:// address and the page
 * plays it from there.
 */
@CapacitorPlugin(
        name = "PhosphorDevice",
        permissions = {
                @Permission(strings = { Manifest.permission.READ_MEDIA_AUDIO }, alias = "audio"), // Android 13+
                @Permission(strings = { Manifest.permission.READ_EXTERNAL_STORAGE }, alias = "storage") // before that
        })
public class DeviceMusicPlugin extends Plugin {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    private static String alias() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ? "audio" : "storage";
    }

    // ask: false looks only when the permission was given before (the quiet rescan when the app starts)
    @PluginMethod
    public void list(PluginCall call) {
        if (getPermissionState(alias()) == PermissionState.GRANTED) read(call);
        else if (Boolean.TRUE.equals(call.getBoolean("ask", false))) requestPermissionForAlias(alias(), call, "answered");
        else denied(call);
    }

    @PermissionCallback
    private void answered(PluginCall call) {
        if (getPermissionState(alias()) == PermissionState.GRANTED) read(call);
        else denied(call);
    }

    private static void denied(PluginCall call) {
        JSObject out = new JSObject();
        out.put("granted", false);
        call.resolve(out);
    }

    @SuppressWarnings("deprecation") // DATA: only the folder's name is taken from it, the file is opened by its id
    private void read(PluginCall call) {
        worker.execute(() -> {
            Uri all = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
            String[] columns = {
                    MediaStore.Audio.Media._ID, MediaStore.Audio.Media.TITLE, MediaStore.Audio.Media.ARTIST, MediaStore.Audio.Media.ALBUM,
                    MediaStore.Audio.Media.DURATION, MediaStore.Audio.Media.SIZE, MediaStore.Audio.Media.DATE_ADDED, MediaStore.Audio.Media.DATA,
            };
            String which = MediaStore.Audio.Media.IS_RINGTONE + " = 0 AND " + MediaStore.Audio.Media.IS_NOTIFICATION + " = 0 AND "
                    + MediaStore.Audio.Media.IS_ALARM + " = 0";
            JSArray songs = new JSArray();
            try (Cursor c = getContext().getContentResolver().query(all, columns, which, null, null)) {
                while (c != null && c.moveToNext()) {
                    JSObject song = new JSObject();
                    song.put("uri", ContentUris.withAppendedId(all, c.getLong(0)).toString());
                    song.put("title", text(c, 1));
                    song.put("artist", text(c, 2));
                    song.put("album", text(c, 3));
                    song.put("duration", c.isNull(4) ? 0 : c.getLong(4) / 1000);
                    song.put("size", c.isNull(5) ? 0 : c.getLong(5));
                    song.put("added", c.isNull(6) ? 0 : c.getLong(6));
                    song.put("path", text(c, 7));
                    songs.put(song);
                }
            } catch (Exception e) {
                call.reject("could not read the phone's music: " + e.getMessage());
                return;
            }
            JSObject out = new JSObject();
            out.put("granted", true);
            out.put("songs", songs);
            call.resolve(out);
        });
    }

    // The YouTube address yt-dlp, WaveGrab and Phosphor write into a song, looked for in the start of each file; an
    // address in a tag made for it comes before one a description happens to mention (file-info.js does the same)
    private static final String LINK = "https?://(?:www\\.|music\\.)?(?:youtube\\.com/watch\\?v=|youtu\\.be/)([\\w-]{11})";
    private static final Pattern TAGGED = Pattern.compile("(?:purl|WOAS|WEBSITE|YouTube|COMM|comment)[\\s\\S]{0,16}?" + LINK, Pattern.CASE_INSENSITIVE);
    private static final Pattern ANY = Pattern.compile(LINK, Pattern.CASE_INSENSITIVE);

    @PluginMethod
    public void links(PluginCall call) {
        JSArray uris = call.getArray("uris", new JSArray());
        worker.execute(() -> {
            JSObject ids = new JSObject();
            for (int i = 0; i < uris.length(); i++) {
                String uri = uris.optString(i, "");
                if (!uri.startsWith("content://media/")) continue;
                try (InputStream in = getContext().getContentResolver().openInputStream(Uri.parse(uri))) {
                    if (in == null) continue;
                    byte[] head = new byte[128 * 1024];
                    int have = 0;
                    int n;
                    while (have < head.length && (n = in.read(head, have, head.length - have)) > 0) have += n;
                    String s = new String(head, 0, have, StandardCharsets.ISO_8859_1);
                    Matcher m = TAGGED.matcher(s);
                    if (!m.find()) {
                        m = ANY.matcher(s);
                        if (!m.find()) continue;
                    }
                    ids.put(uri, m.group(1));
                } catch (Exception ignored) {} // gone or unreadable: it just has no address
            }
            JSObject out = new JSObject();
            out.put("ids", ids);
            call.resolve(out);
        });
    }

    // Small files the user picks (playlists), read here. The page's own file picker trusts the size the phone's file
    // app reports, and some report none: the file then arrives empty.
    @PluginMethod
    public void openFiles(PluginCall call) {
        Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        pick.addCategory(Intent.CATEGORY_OPENABLE);
        pick.setType("*/*");
        pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try {
            startActivityForResult(call, pick, "filesPicked");
        } catch (Exception e) {
            call.reject("no file picker on this phone");
        }
    }

    @ActivityCallback
    private void filesPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        List<Uri> uris = new ArrayList<>();
        Intent data = result.getResultCode() == Activity.RESULT_OK ? result.getData() : null;
        if (data != null) {
            ClipData many = data.getClipData();
            if (many != null) for (int i = 0; i < Math.min(many.getItemCount(), 50); i++) uris.add(many.getItemAt(i).getUri());
            else if (data.getData() != null) uris.add(data.getData());
        }
        worker.execute(() -> {
            JSArray files = new JSArray();
            for (Uri uri : uris) {
                JSObject file = new JSObject();
                file.put("name", nameOf(uri));
                try {
                    file.put("data", Base64.encodeToString(bytesOf(uri), Base64.NO_WRAP));
                } catch (Exception e) {
                    file.put("error", String.valueOf(e.getMessage()));
                }
                files.put(file);
            }
            JSObject out = new JSObject();
            out.put("files", files);
            call.resolve(out);
        });
    }

    private String nameOf(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) return c.getString(0);
        } catch (Exception ignored) {}
        String last = uri.getLastPathSegment();
        return last == null ? "file" : last.substring(last.lastIndexOf('/') + 1);
    }

    private byte[] bytesOf(Uri uri) throws java.io.IOException {
        try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
            if (in == null) throw new java.io.IOException("could not be opened");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > 20 * 1024 * 1024) throw new java.io.IOException("too big");
            }
            return out.toByteArray();
        }
    }

    private static String text(Cursor c, int column) {
        String s = c.isNull(column) ? "" : c.getString(column);
        return s == null || "<unknown>".equals(s) ? "" : s;
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdown();
    }
}
