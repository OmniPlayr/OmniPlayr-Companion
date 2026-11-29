package app.omniplayr.companion;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.widget.Toast;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

final class OmniPlayrDownloads {
    static final int SAVE_FILE = 4301;
    private static final int MAX_ENCODED_BYTES = 44_739_244;
    private final Activity activity;
    private FileWriter pending;

    private interface FileWriter {
        void write(OutputStream output) throws IOException;
    }

    OmniPlayrDownloads(Activity activity) {
        this.activity = activity;
    }

    void fromWeb(String address, String userAgent, String disposition, String mime) {
        if (OmniPlayrActivity.originOf(address).isEmpty()) {
            showError();
            return;
        }
        chooseDestination(URLUtil.guessFileName(address, disposition, mime), mime,
            output -> download(address, userAgent, output));
    }

    void fromPage(String message) {
        if (message == null || message.length() > MAX_ENCODED_BYTES + 4096) {
            showError();
            return;
        }
        try {
            JSONObject file = new JSONObject(message);
            String data = file.getString("data");
            if (data.length() > MAX_ENCODED_BYTES) {
                showError();
                return;
            }
            chooseDestination(file.optString("name"), file.optString("mime"),
                output -> output.write(Base64.decode(data, Base64.DEFAULT)));
        } catch (JSONException error) {
            showError();
        }
    }

    private void chooseDestination(String name, String mime, FileWriter writer) {
        if (pending != null) {
            Toast.makeText(activity, "Finish choosing where to save the current download.",
                Toast.LENGTH_SHORT).show();
            return;
        }
        String safeName = name.replaceAll("[\\x00-\\x1f/\\\\]", "_").trim();
        if (safeName.isEmpty() || safeName.equals(".") || safeName.equals("..")) safeName = "download";
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mime == null || mime.isEmpty() ? "application/octet-stream" : Intent.normalizeMimeType(mime))
            .putExtra(Intent.EXTRA_TITLE, safeName);
        pending = writer;
        try {
            activity.startActivityForResult(intent, SAVE_FILE);
        } catch (RuntimeException error) {
            pending = null;
            showError();
        }
    }

    void complete(int result, Intent data) {
        FileWriter writer = pending;
        pending = null;
        Uri destination = data == null ? null : data.getData();
        if (result != Activity.RESULT_OK || destination == null || writer == null) return;

        new Thread(() -> {
            try (OutputStream output = activity.getContentResolver().openOutputStream(destination, "w")) {
                if (output == null) throw new IOException("Unable to open the destination");
                writer.write(output);
            } catch (IOException | RuntimeException error) {
                try {
                    DocumentsContract.deleteDocument(activity.getContentResolver(), destination);
                } catch (Exception ignored) {
                    // The provider may not allow deletion.
                }
                activity.runOnUiThread(this::showError);
                return;
            }
            activity.runOnUiThread(() ->
                Toast.makeText(activity, "Download saved", Toast.LENGTH_SHORT).show());
        }, "OmniPlayr download").start();
    }

    private static void download(String address, String userAgent, OutputStream output) throws IOException {
        URL url = new URL(address);
        String originalOrigin = OmniPlayrActivity.originOf(address);
        for (int redirects = 0; redirects <= 10; redirects++) {
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            try {
                connection.setConnectTimeout(15000);
                connection.setReadTimeout(30000);
                connection.setInstanceFollowRedirects(false);
                if (userAgent != null) connection.setRequestProperty("User-Agent", userAgent);
                if (originalOrigin.equals(OmniPlayrActivity.originOf(url.toString()))) {
                    String cookie = CookieManager.getInstance().getCookie(url.toString());
                    if (cookie != null) connection.setRequestProperty("Cookie", cookie);
                }
                int status = connection.getResponseCode();
                if (status >= 300 && status < 400) {
                    String location = connection.getHeaderField("Location");
                    if (location == null) throw new IOException("Missing download redirect");
                    URL next = new URL(url, location);
                    if (OmniPlayrActivity.originOf(next.toString()).isEmpty()
                        || ("https".equals(url.getProtocol()) && !"https".equals(next.getProtocol()))) {
                        throw new IOException("Invalid download redirect");
                    }
                    url = next;
                    continue;
                }
                if (status < 200 || status >= 300) throw new IOException("Download failed: HTTP " + status);
                try (InputStream input = connection.getInputStream()) {
                    byte[] buffer = new byte[32 * 1024];
                    int count;
                    while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                }
                return;
            } finally {
                connection.disconnect();
            }
        }
        throw new IOException("Too many download redirects");
    }

    private void showError() {
        Toast.makeText(activity, "Couldn't save the download.", Toast.LENGTH_LONG).show();
    }
}
