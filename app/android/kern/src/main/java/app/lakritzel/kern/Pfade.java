package app.lakritzel.kern;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.text.Normalizer;

/** Dieselben Regeln wie src/lib/pfade.ts und src/lib/server/pfade.ts. */
final class Pfade {
    private Pfade() {}

    /** Prüft einen relativen Pfad. Versteckte Dateien (auch .git) sind tabu. */
    static String pruefe(String rel) throws Fehler {
        boolean gut = rel != null && !rel.isEmpty() && rel.length() <= 400 && rel.chars().noneMatch(c -> c < 0x20 || c == 0x7f || c == '\\');
        if (gut) {
            for (String t : rel.split("/", -1)) {
                gut &= !t.isEmpty() && !t.startsWith(".") && t.equals(t.strip()) && t.getBytes(StandardCharsets.UTF_8).length <= 200;
            }
        }
        if (!gut) throw new Fehler("ungueltig", "Ungültiger Dateiname");
        return Normalizer.normalize(rel, Normalizer.Form.NFC);
    }

    static boolean istNotiz(String rel) {
        return rel.regionMatches(true, rel.length() - 3, ".md", 0, 3);
    }

    static String pruefeNotiz(String rel) throws Fehler {
        String p = pruefe(rel);
        if (!istNotiz(p)) throw new Fehler("ungueltig", "Notizen brauchen die Endung .md");
        return p;
    }

    /** Löst den Pfad auf und stellt sicher, dass kein Symlink aus der Ablage hinausführt. */
    static Path innerhalb(Path wurzel, String rel) throws IOException, Fehler {
        Path basis = wurzel.toRealPath();
        Path ziel = basis.resolve(rel);
        Path da = ziel;
        while (!Files.exists(da, LinkOption.NOFOLLOW_LINKS)) da = da.getParent();
        // Ein Link ins Leere lässt sich nicht auflösen, dann kommt hier eine IOException.
        Path echt = da.toRealPath();
        if (!echt.startsWith(basis) || echt.startsWith(basis.resolve(".git"))) {
            throw new Fehler("ungueltig", "Der Pfad führt aus der Ablage hinaus");
        }
        return ziel;
    }

    /** Teilt `ordner/name.md` in `ordner/name` und `.md`. */
    static String[] endung(String rel) {
        int punkt = rel.lastIndexOf('.');
        return punkt > rel.lastIndexOf('/') + 1 ? new String[] {rel.substring(0, punkt), rel.substring(punkt)} : new String[] {rel, ""};
    }
}
