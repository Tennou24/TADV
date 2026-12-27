package com.tadv.worldsim;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "FileExport")
public class FileExportPlugin extends Plugin {

    private static String sanitizeFilename(String raw) {
        if (raw == null) return "maverick-inspector.json";
        String cleaned = raw.trim().replaceAll("[^A-Za-z0-9._-]+", "_");
        cleaned = cleaned.replaceAll("^\\.+", "");
        if (cleaned.isEmpty()) return "maverick-inspector.json";
        return cleaned;
    }

    @PluginMethod
    public void saveFile(PluginCall call) {
        String content = call.getString("content");
        if (content == null) {
            call.reject("Missing file content");
            return;
        }
        String safeName = sanitizeFilename(call.getString("filename", "maverick-inspector.json"));
        String mimeType = call.getString("mimeType", "application/json");
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
        Context context = getContext();

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = context.getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                values.put(MediaStore.Downloads.IS_PENDING, 1);

                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    call.reject("Failed to create download entry");
                    return;
                }
                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null) {
                        resolver.delete(uri, null, null);
                        call.reject("Failed to open download output stream");
                        return;
                    }
                    out.write(bytes);
                    out.flush();
                } catch (IOException e) {
                    resolver.delete(uri, null, null);
                    throw e;
                }

                ContentValues completed = new ContentValues();
                completed.put(MediaStore.Downloads.IS_PENDING, 0);
                resolver.update(uri, completed, null, null);

                JSObject ret = new JSObject();
                ret.put("uri", uri.toString());
                ret.put("filename", safeName);
                ret.put("displayPath", "Downloads/" + safeName);
                call.resolve(ret);
            } else {
                File dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (dir == null) {
                    dir = context.getFilesDir();
                }
                if (!dir.exists()) {
                    dir.mkdirs();
                }
                File outFile = new File(dir, safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                    fos.flush();
                }
                JSObject ret = new JSObject();
                ret.put("uri", Uri.fromFile(outFile).toString());
                ret.put("filename", safeName);
                ret.put("displayPath", outFile.getAbsolutePath());
                call.resolve(ret);
            }
        } catch (Exception e) {
            call.reject("Failed to save file: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        String content = call.getString("content");
        if (content == null) {
            call.reject("Missing file content");
            return;
        }
        String safeName = sanitizeFilename(call.getString("filename", "maverick-inspector.json"));
        String mimeType = call.getString("mimeType", "application/json");
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
        Context context = getContext();

        try {
            File exportDir = new File(context.getCacheDir(), "exports");
            if (!exportDir.exists()) {
                exportDir.mkdirs();
            }
            File outFile = new File(exportDir, safeName);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(bytes);
                fos.flush();
            }

            Uri contentUri = FileProvider.getUriForFile(
                context,
                context.getPackageName() + ".fileprovider",
                outFile
            );

            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType(mimeType);
            sendIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
            sendIntent.putExtra(Intent.EXTRA_SUBJECT, safeName);
            sendIntent.setClipData(ClipData.newRawUri(safeName, contentUri));
            sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(sendIntent, "Share " + safeName);
            if (getActivity() != null) {
                getActivity().startActivity(chooser);
            } else {
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(chooser);
            }

            JSObject ret = new JSObject();
            ret.put("shared", true);
            ret.put("filename", safeName);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to share file: " + e.getMessage(), e);
        }
    }
}
