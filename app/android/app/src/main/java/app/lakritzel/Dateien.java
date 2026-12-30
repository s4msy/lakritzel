package app.lakritzel;

import android.content.Context;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import app.lakritzel.kern.Eingang;
import app.lakritzel.kern.Server;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.util.Locale;
import java.util.Map;

/** Liefert Bilder, die nicht zur Oberfläche gehören, so wie es im Browser der Server tut. */
final class Dateien extends BridgeWebViewClient {
    /** Heutige Bilder aus dem Notiz-Repo */
    private static final String REPO = "/files/";
    /** Bilder einer früheren Fassung: /alt/commit/pfad */
    private static final String ALT = "/alt/";
    /** Was andere Apps geteilt haben: /eingang/sendung/nummer */
    private static final String EINGANG = "/eingang/";
    /** Vorschaubilder der Vorlagen vom eigenen Lakritzel-Server: /server/api/… */
    private static final String SERVER = "/server/";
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
        boolean meins = pfad != null && (pfad.startsWith(REPO) || pfad.startsWith(ALT) || pfad.startsWith(EINGANG) || pfad.startsWith(SERVER));
        if (!meins || !bridge.getHost().equals(anfrage.getUrl().getHost())) return super.shouldInterceptRequest(view, anfrage);
        try {
            Context k = view.getContext();
            if (anfrage.isForMainFrame()) throw new IOException("nur als Bild");
            if (pfad.startsWith(EINGANG)) {
                Eingang.Datei d = Kern.eingang(k).datei(pfad.substring(EINGANG.length()));
                return antwort(200, "OK", ARTEN.containsValue(d.typ()) ? d.typ() : "application/octet-stream", Files.newInputStream(d.ort()));
            }
            if (pfad.startsWith(SERVER)) {
                Server.Antwort a = Kern.server(k).rufen("GET", anfrage.getUrl().getEncodedPath().substring(SERVER.length() - 1), null);
                if (a.status() != 200 || !ARTEN.containsValue(a.typ())) throw new IOException("kein Bild");
                return antwort(200, "OK", a.typ(), new ByteArrayInputStream(a.daten()));
            }
            String art = ARTEN.get(pfad.substring(pfad.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT));
            if (art == null) throw new IOException("kein Bild");
            if (pfad.startsWith(REPO)) return antwort(200, "OK", art, Files.newInputStream(Kern.ablage(k).datei(pfad.substring(REPO.length()))));
            String[] teile = pfad.substring(ALT.length()).split("/", 2);
            return antwort(200, "OK", art, new ByteArrayInputStream(Kern.ablage(k).alteDatei(teile[0], teile[1])));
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
