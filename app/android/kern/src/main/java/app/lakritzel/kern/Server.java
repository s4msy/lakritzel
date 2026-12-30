package app.lakritzel.kern;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

/** Der eigene Lakritzel-Server. Er ist freiwillig und kann, was dem Handy fehlt: PDF, Vorlagen und Gäste. Notizen gehen nur über Git. */
public final class Server {
    private static final Pattern CODE = Pattern.compile("(https?://[^\\s#?]+?)/*#([\\w-]{43})");
    private static final int VERBINDEN = 15_000;
    /** Das erste PDF nach einem Neustart des Servers braucht seine Zeit. */
    private static final int ANTWORTEN = 180_000;

    public record Antwort(int status, String typ, byte[] daten) {}

    /** Verwahrt den ganzen Verbindungscode, also Adresse und Schlüssel. */
    private final Tresor tresor;
    private final boolean auchHttp;
    private String code;
    private boolean gelesen;

    public Server(Tresor tresor, boolean auchHttp) {
        this.tresor = tresor;
        this.auchHttp = auchHttp;
    }

    private synchronized Matcher code() throws Exception {
        if (!gelesen) code = tresor.lesen();
        gelesen = true;
        Matcher m = CODE.matcher(code == null ? "" : code);
        return m.matches() ? m : null;
    }

    /** Null: Es ist keiner verbunden. */
    public String adresse() throws Exception {
        Matcher m = code();
        return m == null ? null : m.group(1);
    }

    public void verbinden(String eingabe) throws Exception {
        String neu = eingabe == null ? "" : eingabe.strip();
        Matcher m = CODE.matcher(neu);
        if (!m.matches()) throw new Fehler("ungueltig", "Das ist kein Verbindungscode. Er beginnt mit https:// und steht auf der Sicherheitsseite deines Lakritzel-Servers.");
        if (!auchHttp && !neu.startsWith("https://")) throw new Fehler("ungueltig", "Der Lakritzel-Server muss über https:// erreichbar sein.");
        Antwort a = rufen(m, "GET", "/api/status", null);
        if (a.status == 401) throw new Fehler("zugang", "Der Server nimmt diesen Code nicht an. Leg dort bitte einen neuen an.");
        if (a.status != 200 || !a.typ.contains("json")) throw new Fehler("fehlt", "Unter dieser Adresse antwortet kein Lakritzel ab Fassung 0.20.");
        synchronized (this) {
            tresor.schreiben(neu);
            code = neu;
            gelesen = true;
        }
    }

    public synchronized void trennen() throws Exception {
        tresor.schreiben(null);
        code = null;
        gelesen = true;
    }

    /** `daten` ist JSON oder null. */
    public Antwort rufen(String methode, String pfad, String daten) throws Exception {
        Matcher m = code();
        if (m == null) throw new Fehler("fehlt", "Es ist kein Lakritzel-Server verbunden.");
        return rufen(m, methode, pfad, daten);
    }

    private static Antwort rufen(Matcher code, String methode, String pfad, String daten) throws Fehler {
        // Der Pfad kommt aus der Oberfläche und darf nicht an einen anderen Server führen.
        if (!pfad.startsWith("/api/") || pfad.contains("..")) throw new Fehler("ungueltig", "Ungültiger Aufruf");
        try {
            HttpURLConnection c = (HttpURLConnection) new URI(code.group(1) + pfad).toURL().openConnection();
            try {
                c.setRequestMethod(methode);
                // Einer Umleitung zu folgen hieße, den Schlüssel womöglich jemand anderem zu geben.
                c.setInstanceFollowRedirects(false);
                c.setUseCaches(false);
                c.setConnectTimeout(VERBINDEN);
                c.setReadTimeout(ANTWORTEN);
                c.setRequestProperty("Authorization", "Bearer " + code.group(2));
                c.setRequestProperty("Accept", "application/json, */*");
                // Ohne diese Angabe hält SvelteKit den Aufruf für ein Formular einer fremden Webseite.
                if (!methode.equals("GET")) c.setRequestProperty("Content-Type", "application/json");
                String inhalt = daten == null && methode.equals("POST") ? "{}" : daten;
                if (inhalt != null) {
                    c.setDoOutput(true);
                    try (var aus = c.getOutputStream()) {
                        aus.write(inhalt.getBytes(StandardCharsets.UTF_8));
                    }
                }
                int status = c.getResponseCode();
                String typ = c.getContentType() == null ? "" : c.getContentType();
                try (InputStream ein = status < 400 ? c.getInputStream() : c.getErrorStream()) {
                    return new Antwort(status, typ, ein == null ? new byte[0] : alles(ein));
                }
            } finally {
                c.disconnect();
            }
        } catch (IOException | URISyntaxException e) {
            throw new Fehler("netz", "Der Lakritzel-Server ist nicht erreichbar.", e);
        }
    }

    private static byte[] alles(InputStream ein) throws IOException {
        ByteArrayOutputStream aus = new ByteArrayOutputStream();
        byte[] puffer = new byte[64 * 1024];
        for (int n; (n = ein.read(puffer)) > 0; ) aus.write(puffer, 0, n);
        return aus.toByteArray();
    }

    /** Antwort als JSON, bei Fehlern steht die Meldung des Servers darin. */
    JSONObject json(String methode, String pfad, String daten) throws Exception {
        Antwort a = rufen(methode, pfad, daten);
        Object inhalt = JSONObject.NULL;
        try {
            if (a.typ.contains("json")) inhalt = new JSONTokener(new String(a.daten, StandardCharsets.UTF_8)).nextValue();
        } catch (JSONException e) {
            // Dann antwortet ein Proxy oder eine Anmeldeseite.
        }
        return new JSONObject().put("status", a.status).put("json", a.typ.contains("json")).put("daten", inhalt);
    }

    /** Lädt ein PDF oder TeX nach `ordner`. TeX aus mehreren Dateien kommt als ZIP. */
    public Path laden(String pfad, Path ordner, String name, String format) throws Exception {
        Antwort a = rufen("GET", pfad, null);
        String endung = a.typ.contains("pdf") ? "pdf" : a.typ.contains("zip") ? "zip" : a.typ.contains("tex") ? "tex" : null;
        if (a.status != 200 || endung == null || (format.equals("pdf") && !endung.equals("pdf"))) {
            JSONObject o = a.typ.contains("json") ? new JSONObject(new String(a.daten, StandardCharsets.UTF_8)) : new JSONObject();
            throw new Fehler("sonst", o.optString("meldung", "Der Lakritzel-Server hat die Datei nicht geliefert."));
        }
        Files.createDirectories(ordner);
        return Files.write(ordner.resolve(name + "." + endung), a.daten);
    }
}
