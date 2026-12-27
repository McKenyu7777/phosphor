package io.github.mckenyu7777.phosphor;

import android.Manifest;
import android.content.ContentUris;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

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

    private static String text(Cursor c, int column) {
        String s = c.isNull(column) ? "" : c.getString(column);
        return s == null || "<unknown>".equals(s) ? "" : s;
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdown();
    }
}
