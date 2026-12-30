package app.lakritzel.kern;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Hebt auf, was andere Apps teilen, bis es in einer Notiz steht. Jede Sendung ist ein Ordner mit `angaben.json` und den Bildern 0, 1, 2 … */
public final class Eingang {
    private static final long BILD_MAX = 64L * 1024 * 1024;
    private static final int BILDER_MAX = 50;

    public interface Quelle {
        InputStream oeffnen() throws Exception;
    }

    public record Bild(String typ, Quelle quelle) {}

    public record Datei(Path ort, String typ) {}

    private final Path ordner;

    public Eingang(Path ordner) {
        this.ordner = ordner;
    }

    public synchronized void annehmen(String titel, String text, List<Bild> bilder) throws IOException, JSONException {
        Files.createDirectories(ordner);
        Path neu = Files.createTempDirectory(ordner, ".neu-");
        try {
            JSONArray typen = new JSONArray();
            for (Bild b : bilder.subList(0, Math.min(bilder.size(), BILDER_MAX))) {
                Path ziel = neu.resolve(String.valueOf(typen.length()));
                try (InputStream von = b.quelle.oeffnen(); OutputStream nach = Files.newOutputStream(ziel)) {
                    byte[] puffer = new byte[64 * 1024];
                    long summe = 0;
                    for (int n; (n = von.read(puffer)) > 0; nach.write(puffer, 0, n)) if ((summe += n) > BILD_MAX) throw new IOException("zu groß");
                } catch (Exception e) {
                    // Eine leere Datei meldet die Seite als unlesbares Bild. Der Rest der Sendung geht nicht verloren.
                    Files.write(ziel, new byte[0]);
                }
                typen.put(b.typ);
            }
            JSONObject angaben = new JSONObject().put("titel", titel).put("text", text).put("bilder", typen);
            Files.write(neu.resolve("angaben.json"), angaben.toString().getBytes(StandardCharsets.UTF_8));
            Path ziel = ordner.resolve(String.valueOf(System.currentTimeMillis()));
            for (int n = 1; Files.exists(ziel); n++) ziel = ordner.resolve(System.currentTimeMillis() + n + "");
            Files.move(neu, ziel);
        } finally {
            Ablage.loeschen(neu);
        }
    }

    private static JSONObject angaben(Path sendung) throws IOException, JSONException {
        return new JSONObject(new String(Files.readAllBytes(sendung.resolve("angaben.json")), StandardCharsets.UTF_8));
    }

    synchronized JSONArray liste() throws IOException, JSONException {
        JSONArray alle = new JSONArray();
        if (!Files.isDirectory(ordner)) return alle;
        List<Path> da = new ArrayList<>();
        try (var s = Files.newDirectoryStream(ordner, "[0-9]*")) {
            s.forEach(da::add);
        }
        da.sort(null);
        for (Path p : da) alle.put(angaben(p).put("id", p.getFileName().toString()));
        return alle;
    }

    private Path sendung(String id) throws Fehler {
        if (id == null || !id.matches("[0-9]{1,20}")) throw new Fehler("ungueltig", "Ungültige Sendung");
        return ordner.resolve(id);
    }

    /** `weg` ist `id/nummer`. */
    public synchronized Datei datei(String weg) throws IOException, JSONException, Fehler {
        String[] teile = weg.split("/", -1);
        if (teile.length != 2 || !teile[1].matches("[0-9]{1,2}")) throw new Fehler("ungueltig", "Ungültige Sendung");
        Path p = sendung(teile[0]);
        if (!Files.isRegularFile(p.resolve(teile[1]))) throw new Fehler("fehlt", "Bild nicht gefunden");
        return new Datei(p.resolve(teile[1]), angaben(p).getJSONArray("bilder").getString(Integer.parseInt(teile[1])));
    }

    synchronized void erledigt(List<String> ids) throws IOException, Fehler {
        for (String id : ids) Ablage.loeschen(sendung(id));
    }

    synchronized void leeren() throws IOException {
        Ablage.loeschen(ordner);
    }
}
