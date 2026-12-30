package app.lakritzel;

import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Locale;
import java.util.Map;

/** Liefert Bilder aus dem Notiz-Repo unter /files/, so wie es im Browser der Server tut. */
final class Dateien extends BridgeWebViewClient {
    private static final String ORT = "/files/";
    /** Nur Bilder. Eine HTML-Datei aus dem Repo liefe sonst mit den Rechten der App. */
    private static final Map<String, String> ARTEN = Map.of(
            "png", "image/png", "jpg", "image/jpeg", "jpeg", "image/jpeg", "gif", "image/gif", "webp", "image/webp", "avif", "image/avif", "svg", "image/svg+xml");

    private final Bridge bridge;

    Dateien(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest anfrage) {
        String pfad = anfrage.getUrl().getPath();
        if (pfad == null || !pfad.startsWith(ORT) || !bridge.getHost().equals(anfrage.getUrl().getHost())) return super.shouldInterceptRequest(view, anfrage);
        try {
            Path datei = Kern.ablage(view.getContext()).datei(pfad.substring(ORT.length()));
            String name = datei.getFileName().toString();
            String art = ARTEN.get(name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT));
            if (art != null && !anfrage.isForMainFrame()) return antwort(200, "OK", art, Files.newInputStream(datei));
        } catch (Exception e) {
            // Dann gibt es das Bild eben nicht.
        }
        return antwort(404, "Not Found", "text/plain", new ByteArrayInputStream(new byte[0]));
    }

    private static WebResourceResponse antwort(int status, String grund, String art, InputStream daten) {
        // Unter demselben Namen kann nach einem Abgleich ein anderes Bild liegen.
        Map<String, String> kopf = Map.of("Cache-Control", "no-cache", "X-Content-Type-Options", "nosniff", "Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
        return new WebResourceResponse(art, null, status, grund, kopf, daten);
    }
}
