package app.lakritzel.kern;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import org.json.JSONArray;
import org.json.JSONException;

/** Die zugeklappten Ordner der Notizliste. Der Speicher der WebView kommt erst nach Sekunden auf die Platte, beim Wegwischen der App also oft gar nicht. */
public final class Ordnerstand {
    private final Path datei;

    public Ordnerstand(Path datei) {
        this.datei = datei;
    }

    /** Null: noch nie gemerkt oder unlesbar. */
    synchronized JSONArray lesen() throws IOException {
        if (!Files.exists(datei)) return null;
        try {
            return new JSONArray(new String(Files.readAllBytes(datei), StandardCharsets.UTF_8));
        } catch (JSONException e) {
            return null;
        }
    }

    synchronized void merken(JSONArray zu) throws IOException {
        Path neu = datei.resolveSibling(datei.getFileName() + ".neu");
        Files.write(neu, zu.toString().getBytes(StandardCharsets.UTF_8));
        Files.move(neu, datei, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
    }

    synchronized void leeren() throws IOException {
        Files.deleteIfExists(datei);
    }
}
