package app.lakritzel;

import android.content.Context;
import app.lakritzel.kern.Ablage;
import app.lakritzel.kern.Rufe;
import java.io.IOException;
import java.nio.file.Path;

/** Die eine Ablage dieser App, angelegt beim ersten Zugriff. Nie vom Hauptfaden aus rufen, sie liest Dateien. */
final class Kern {
    private static Ablage ablage;
    private static Rufe rufe;

    private Kern() {}

    static synchronized Ablage ablage(Context kontext) throws IOException {
        if (ablage == null) {
            Path heim = kontext.getApplicationContext().getFilesDir().toPath();
            ablage = new Ablage(heim.resolve("notizen"), new Geraetetresor(heim.resolve("token")), false);
            rufe = new Rufe(ablage);
        }
        return ablage;
    }

    static synchronized Rufe rufe(Context kontext) throws IOException {
        ablage(kontext);
        return rufe;
    }
}
