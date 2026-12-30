package app.lakritzel;

import android.content.Context;
import app.lakritzel.kern.Ablage;
import app.lakritzel.kern.Eingang;
import app.lakritzel.kern.Ordnerstand;
import app.lakritzel.kern.Rufe;
import app.lakritzel.kern.Server;
import java.io.IOException;
import java.nio.file.Path;

/** Die eine Ablage dieser App, angelegt beim ersten Zugriff. Nie vom Hauptfaden aus rufen, sie liest Dateien. */
final class Kern {
    private static Ablage ablage;
    private static Rufe rufe;
    private static Eingang eingang;
    private static Server server;

    private Kern() {}

    static synchronized Ablage ablage(Context kontext) throws IOException {
        if (ablage == null) {
            Path heim = kontext.getApplicationContext().getFilesDir().toPath();
            ablage = new Ablage(heim.resolve("notizen"), new Geraetetresor(heim.resolve("token")), false);
            rufe = new Rufe(ablage, eingang(kontext), server(kontext), new Ordnerstand(heim.resolve("zugeklappt.json")));
        }
        return ablage;
    }

    static synchronized Eingang eingang(Context kontext) {
        if (eingang == null) eingang = new Eingang(kontext.getApplicationContext().getFilesDir().toPath().resolve("eingang"));
        return eingang;
    }

    static synchronized Server server(Context kontext) {
        if (server == null) server = new Server(new Geraetetresor(kontext.getApplicationContext().getFilesDir().toPath().resolve("server")), false);
        return server;
    }

    static synchronized Rufe rufe(Context kontext) throws IOException {
        ablage(kontext);
        return rufe;
    }
}
