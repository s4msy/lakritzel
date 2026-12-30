package app.lakritzel.kern;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class AblageTest {
    @TempDir
    Path temp;

    Gitserver server;
    /** Arbeitskopie eines anderen Geräts, bedient vom echten Git */
    Path rechner;
    Speicher tresor = new Speicher();
    Ablage a;

    static final class Speicher implements Tresor {
        String token;

        @Override
        public String lesen() {
            return token;
        }

        @Override
        public void schreiben(String t) {
            token = t;
        }
    }

    @BeforeEach
    void start() throws Exception {
        server = new Gitserver(temp.resolve("server"));
        rechner = temp.resolve("rechner");
        Gitserver.git(temp, "clone", "-q", server.wurzel.resolve("notizen.git").toString(), "rechner");
        a = neu("handy");
    }

    @AfterEach
    void ende() {
        server.close();
    }

    Ablage neu(String name) throws Exception {
        return new Ablage(temp.resolve(name), tresor, true);
    }

    void amRechner(String pfad, String text) throws Exception {
        Files.createDirectories(rechner.resolve(pfad).getParent());
        Files.writeString(rechner.resolve(pfad), text);
    }

    void hochladen() throws Exception {
        Gitserver.git(rechner, "add", "-A");
        Gitserver.git(rechner, "commit", "-q", "-m", "vom Rechner");
        Gitserver.git(rechner, "pull", "-q", "--no-rebase", "--no-edit", "origin", "main");
        Gitserver.git(rechner, "push", "-q", "origin", "HEAD:main");
    }

    String beimServer(String pfad) throws Exception {
        return Gitserver.git(server.wurzel.resolve("notizen.git"), "show", "main:" + pfad);
    }

    void einrichten() throws Exception {
        amRechner("Büro/Müller.md", "eins\nzwei\ndrei\nvier\nfünf\n");
        amRechner("Liste.md", "- [ ] a\n");
        Gitserver.git(rechner, "add", "-A");
        Gitserver.git(rechner, "commit", "-q", "-m", "Anfang");
        Gitserver.git(rechner, "push", "-q", "origin", "HEAD:main");
        a.einrichten(server.adresse(), Gitserver.TOKEN, s -> {});
    }

    void schreibe(String pfad, String text) throws Exception {
        String da = a.verzeichnis().get(pfad);
        assertNull(a.schreiben(pfad, text, da).da());
    }

    String art(org.junit.jupiter.api.function.Executable was) {
        return assertThrows(Fehler.class, was).art;
    }

    @Test
    void holtListetUndLiest() throws Exception {
        einrichten();
        assertEquals(Set.of("Büro/Müller.md", "Liste.md"), a.verzeichnis().keySet());
        assertEquals("- [ ] a\n", a.lesen("Liste.md").inhalt());
        assertEquals(Gitserver.TOKEN, tresor.token);
        assertFalse(Files.readString(temp.resolve("handy/.git/config")).contains(Gitserver.TOKEN));
        // Nach einem Neustart ist alles noch da.
        assertTrue(neu("handy").eingerichtet());
    }

    @Test
    void leeresRepo() throws Exception {
        a.einrichten(server.adresse() + "/", Gitserver.TOKEN, s -> {});
        assertEquals("", a.kopf());
        assertEquals(List.of(), a.holen().konflikte());
        assertNull(a.schreiben("Erste.md", "Hallo\n", null).da());
        a.holen();
        assertTrue(a.senden());
        assertEquals("Hallo", beimServer("Erste.md"));
    }

    @Test
    void falscheZugaenge() throws Exception {
        assertEquals("zugang", art(() -> a.einrichten(server.adresse(), "falsch", s -> {})));
        Fehler f = assertThrows(Fehler.class, () -> a.einrichten(server.adresse(), Gitserver.NUR_LESEN, s -> {}));
        assertEquals("zugang", f.art);
        assertTrue(f.getMessage().contains("schreiben"));
        assertEquals("fehlt", art(() -> a.einrichten(server.adresse().replace("notizen", "anderes"), Gitserver.TOKEN, s -> {})));
        assertEquals("ungueltig", art(() -> a.einrichten("https://anna:pw@git.test/a/b", "t", s -> {})));
        assertEquals("ungueltig", art(() -> new Ablage(temp.resolve("x"), tresor, false).einrichten("http://git.test/a/b", "t", s -> {})));
        assertEquals("ungueltig", art(() -> a.einrichten("git@git.test:a/b.git", "t", s -> {})));
        assertEquals("ungueltig", art(() -> a.einrichten("https://git.test", "t", s -> {})));
        assertEquals("ungueltig", art(() -> a.einrichten("https://git.test/a/b", " ", s -> {})));
        assertEquals("netz", art(() -> a.einrichten("http://127.0.0.1:1/a/b", "t", s -> {})));
        assertFalse(a.eingerichtet());
        assertNull(tresor.token);
        assertEquals("https://git.test/a/b", Netz.adresse(" git.test/a/b/ ", false));
    }

    @Test
    void tokenErsetzen() throws Exception {
        einrichten();
        schreibe("Liste.md", "neu\n");
        tresor.token = "abgelaufen";
        assertEquals("zugang", art(a::holen));
        a.einrichten(server.adresse(), Gitserver.TOKEN, s -> {});
        assertEquals("neu\n", a.lesen("Liste.md").inhalt());
        a.holen();
        assertTrue(a.senden());
        assertEquals("belegt", art(() -> a.einrichten(server.adresse() + "x", Gitserver.TOKEN, s -> {})));
    }

    @Test
    void beideRichtungen() throws Exception {
        einrichten();
        schreibe("Liste.md", "- [x] a\n");
        amRechner("Neu.md", "vom Rechner\n");
        amRechner("Büro/Müller.md", "eins\nzwei\ndrei\nvier\nFÜNF\n");
        hochladen();
        schreibe("Büro/Müller.md", "EINS\nzwei\ndrei\nvier\nfünf\n");
        var z = a.holen();
        assertEquals(List.of(), z.konflikte());
        assertEquals("EINS\nzwei\ndrei\nvier\nFÜNF\n", a.lesen("Büro/Müller.md").inhalt());
        assertEquals("vom Rechner\n", a.lesen("Neu.md").inhalt());
        assertTrue(a.ungesendet());
        assertTrue(a.senden());
        assertFalse(a.ungesendet());
        assertEquals("EINS\nzwei\ndrei\nvier\nFÜNF", beimServer("Büro/Müller.md"));
        assertEquals(a.kopf(), a.holen().kopf());
        // Danach kommt das echte Git mit dem Ergebnis zurecht.
        Gitserver.git(rechner, "pull", "-q", "--ff-only", "origin", "main");
        Gitserver.git(rechner, "fsck", "--strict");
    }

    @Test
    void schnelleresGeraet() throws Exception {
        einrichten();
        schreibe("Liste.md", "vom Handy\n");
        a.holen();
        server.vorEmpfang = () -> {
            try {
                Path bare = server.wurzel.resolve("notizen.git");
                amRechner("Schneller.md", "x\n");
                Gitserver.git(rechner, "add", "-A");
                Gitserver.git(rechner, "commit", "-q", "-m", "schneller");
                Gitserver.git(rechner, "push", "-q", bare.toString(), "HEAD:main");
            } catch (Exception e) {
                throw new RuntimeException(e);
            }
        };
        assertFalse(a.senden());
        a.holen();
        assertTrue(a.senden());
        assertEquals("x", beimServer("Schneller.md"));
        assertEquals("vom Handy", beimServer("Liste.md"));
    }

    @Test
    void widerspruch() throws Exception {
        einrichten();
        amRechner("Liste.md", "vom Rechner\n");
        hochladen();
        schreibe("Liste.md", "vom Handy\n");
        var z = a.holen();
        assertEquals(1, z.konflikte().size());
        var k = z.konflikte().get(0);
        assertEquals(new Ablage.Konflikt("Liste.md", true, "- [ ] a\n", "vom Handy\n", "vom Rechner\n"), k);
        // Noch ist nichts entschieden und nichts verändert.
        assertEquals("vom Handy\n", a.lesen("Liste.md").inhalt());

        // Wer unterdessen weiterschreibt, bekommt eine neue Frage statt einer alten Antwort.
        schreibe("Liste.md", "vom Handy, zweiter Satz\n");
        var loesung = Map.of("Liste.md", new Ablage.Loesung(null, false, true));
        var nochmal = a.zusammenfuehren(z.kopf(), z.fremd(), loesung);
        assertEquals("vom Handy, zweiter Satz\n", nochmal.konflikte().get(0).eigen());

        var fertig = a.zusammenfuehren(nochmal.kopf(), nochmal.fremd(), loesung);
        assertEquals(List.of(), fertig.konflikte());
        assertEquals("vom Rechner\n", a.lesen("Liste.md").inhalt());
        assertEquals("vom Handy, zweiter Satz\n", a.lesen(fertig.kopien().get(0)).inhalt());
        assertTrue(a.senden());
        assertEquals("vom Rechner", beimServer("Liste.md"));
        assertEquals(2, Gitserver.git(server.wurzel.resolve("notizen.git"), "show", "-s", "--format=%P", "main").split(" ").length);
    }

    @Test
    void loesungMitEigenemText() throws Exception {
        einrichten();
        amRechner("Liste.md", "b\n");
        hochladen();
        schreibe("Liste.md", "c\n");
        var z = a.holen();
        var fertig = a.zusammenfuehren(z.kopf(), z.fremd(), Map.of("Liste.md", new Ablage.Loesung("b c\n", false, false)));
        assertEquals(List.of(), fertig.kopien());
        assertEquals("b c\n", a.lesen("Liste.md").inhalt());
    }

    @Test
    void geloeschtGegenGeaendert() throws Exception {
        einrichten();
        Files.delete(rechner.resolve("Liste.md"));
        amRechner("Büro/Müller.md", "geändert\n");
        hochladen();
        schreibe("Liste.md", "geändert\n");
        a.loeschen("Büro/Müller.md", List.of());
        var z = a.holen();
        assertEquals(2, z.konflikte().size());
        var l = new Ablage.Loesung(null, false, true);
        var fertig = a.zusammenfuehren(z.kopf(), z.fremd(), Map.of("Liste.md", l, "Büro/Müller.md", l));
        assertEquals(List.of(), fertig.kopien());
        assertEquals("geändert\n", a.lesen("Liste.md").inhalt());
        assertEquals("geändert\n", a.lesen("Büro/Müller.md").inhalt());
        assertTrue(a.senden());
    }

    @Test
    void bilderImWiderspruch() throws Exception {
        einrichten();
        byte[] hier = {1, 0, 2};
        byte[] dort = {1, 0, 3};
        Files.createDirectories(rechner.resolve("images"));
        Files.write(rechner.resolve("images/b.png"), dort);
        hochladen();
        assertEquals("images/b.png", a.bild("images/b.png", hier));
        assertEquals("images/b.png", a.bild("images/b.png", hier));
        assertEquals("images/b-2.png", a.bild("images/b.png", dort));
        var z = a.holen();
        var k = z.konflikte().get(0);
        assertFalse(k.text());
        assertNull(k.eigen());
        var fertig = a.zusammenfuehren(z.kopf(), z.fremd(), Map.of(k.pfad(), new Ablage.Loesung(null, false, true)));
        assertArrayEquals(dort, Files.readAllBytes(a.datei("images/b.png")));
        assertArrayEquals(hier, Files.readAllBytes(a.datei(fertig.kopien().get(0))));
    }

    @Test
    void ohneGemeinsameGeschichte() throws Exception {
        a.einrichten(server.adresse(), Gitserver.TOKEN, s -> {});
        schreibe("Handy.md", "h\n");
        amRechner("Rechner.md", "r\n");
        Gitserver.git(rechner, "add", "-A");
        Gitserver.git(rechner, "commit", "-q", "-m", "Anfang");
        Gitserver.git(rechner, "push", "-q", "origin", "HEAD:main");
        assertEquals(List.of(), a.holen().konflikte());
        assertTrue(a.senden());
        assertEquals("h", beimServer("Handy.md"));
        assertEquals("r", beimServer("Rechner.md"));
    }

    @Test
    void schreibenPrueftDieBasis() throws Exception {
        einrichten();
        assertNotNull(a.schreiben("Liste.md", "x", null).da());
        assertEquals("- [ ] a\n", a.schreiben("Liste.md", "x", "falsch").da().inhalt());
        assertNull(a.schreiben("Liste.md", "- [ ] a\n", "falsch").da());
        String kopie = a.kopie("Liste.md", "meins");
        assertTrue(kopie.startsWith("Liste.konflikt-"));
        assertEquals(kopie, a.kopie("Liste.md", "meins"));
    }

    @Test
    void umbenennenUndLoeschen() throws Exception {
        einrichten();
        schreibe("Liste.md", "![](images/a.png) ![](images/b.png)");
        a.bild("images/a.png", new byte[] {1});
        a.bild("images/b.png", new byte[] {2});
        schreibe("Andere.md", "![](images/b.png)");
        a.umbenennen("Liste.md", "Neu/Liste 2.md");
        assertEquals("belegt", art(() -> a.umbenennen("Neu/Liste 2.md", "Andere.md")));
        a.loeschen("Neu/Liste 2.md", List.of("images/a.png", "images/b.png"));
        assertEquals("fehlt", art(() -> a.datei("images/a.png")));
        assertNotNull(a.datei("images/b.png"));
        a.holen();
        assertTrue(a.senden());
        String log = Gitserver.git(server.wurzel.resolve("notizen.git"), "log", "--format=%an %s", "main");
        assertTrue(log.contains("Lakritzel Umbenannt: Neu/Liste 2.md"), log);
        assertTrue(log.contains("Lakritzel Gelöscht: Neu/Liste 2.md"), log);
    }

    @Test
    void nichtsFuehrtHinaus() throws Exception {
        einrichten();
        Files.writeString(temp.resolve("geheim.md"), "geheim");
        Files.createSymbolicLink(temp.resolve("handy/Link.md"), temp.resolve("geheim.md"));
        for (String p : List.of("../geheim.md", "/etc/x.md", ".git/config.md", "a//b.md", "Link.md", "")) assertEquals("ungueltig", art(() -> a.lesen(p)), p);
        assertEquals("ungueltig", art(() -> a.datei(".git/config")));
        assertFalse(a.verzeichnis().containsKey("Link.md"));
    }

    @Test
    void abbruchMittenImZusammenfuehren() throws Exception {
        einrichten();
        schreibe("Liste.md", "vom Handy\n");
        a.festhalten(null);
        Path hier = temp.resolve("handy");
        Files.writeString(hier.resolve(".git/MERGE_HEAD"), a.kopf() + "\n");
        Files.writeString(hier.resolve(".git/MERGE_MSG"), "x");
        Files.createFile(hier.resolve(".git/index.lock"));
        Files.writeString(hier.resolve("Liste.md"), "<<<<<<<");
        a = neu("handy");
        assertEquals("vom Handy\n", a.lesen("Liste.md").inhalt());
        schreibe("Liste.md", "weiter\n");
        a.holen();
        assertTrue(a.senden());
    }

    @Test
    void trennenLoeschtAlles() throws Exception {
        einrichten();
        a.trennen();
        assertFalse(a.eingerichtet());
        assertFalse(Files.exists(temp.resolve("handy")));
        assertNull(tresor.token);
        einrichtenNochmal();
    }

    @Test
    void zugeklappteOrdnerBleiben() throws Exception {
        Path datei = temp.resolve("zugeklappt.json");
        assertNull(new Ordnerstand(datei).lesen());
        new Ordnerstand(datei).merken(new org.json.JSONArray("['Schule/Mathe', 'Übung']"));
        new Ordnerstand(datei).merken(new org.json.JSONArray("['Übung']"));
        assertEquals("[\"Übung\"]", new Ordnerstand(datei).lesen().toString());
        Files.write(datei, new byte[0]);
        assertNull(new Ordnerstand(datei).lesen());
        new Ordnerstand(datei).leeren();
        assertFalse(Files.exists(datei));
    }

    void einrichtenNochmal() throws Exception {
        a.einrichten(server.adresse(), Gitserver.TOKEN, s -> {});
        assertEquals(2, a.verzeichnis().size());
    }

    @Test
    void verschmelzen() throws Exception {
        assertEquals("A\nb\nC", Ablage.verschmelzen("A\nb\nc", "a\nb\nc", "a\nb\nC"));
        assertNull(Ablage.verschmelzen("x", "a", "y"));
    }

    String arten(List<Historie.Eintrag> log) {
        return log.stream().map(e -> e.betreff() + e.schritte().stream().map(s -> " " + s.art() + ":" + (s.vorher() == null ? "" : s.vorher() + ">") + s.pfad()).sorted().reduce("", String::concat)).reduce((x, y) -> x + "\n" + y).orElse("");
    }

    @Test
    void historieNenntTextUmzugUndLoeschen() throws Exception {
        einrichten();
        String hash = a.lesen("Liste.md").hash();
        a.schreiben("Liste.md", "- [x] a\n", hash);
        a.bild("images/x.png", new byte[] {1, 2, 3});
        // Umbenennen hält die Änderung davor fest.
        a.umbenennen("Liste.md", "tief/Lösung.md");
        a.loeschen("tief/Lösung.md", List.of("images/x.png"));
        List<Historie.Eintrag> log = a.historie(null);
        assertEquals("Gelöscht: tief/Lösung.md weg:tief/Lösung.md\nUmbenannt: tief/Lösung.md umzug:Liste.md>tief/Lösung.md\n2 Dateien geändert text:Liste.md\nAnfang text:Büro/Müller.md text:Liste.md", arten(log));
        assertNull(a.historie(a.kopf()));
        String davor = log.get(0).eltern();
        assertEquals("- [x] a\n", new String(a.alteDatei(davor, "tief/Lösung.md"), java.nio.charset.StandardCharsets.UTF_8));
        assertEquals(List.of("images/x.png"), a.alteDateien(davor, "images"));
        assertThrows(Fehler.class, () -> a.alteDatei(a.kopf(), "tief/Lösung.md"));
        assertThrows(Fehler.class, () -> a.alteDatei("0".repeat(40), "Liste.md"));
        assertThrows(Fehler.class, () -> a.alteDatei(davor, "../token"));
    }

    @Test
    void nebenbeiSendetUndLaesstWiderspruecheLiegen() throws Exception {
        einrichten();
        a.schreiben("Neu.md", "neu\n", null);
        amRechner("Liste.md", "- [ ] b\n");
        hochladen();
        assertTrue(a.nebenbei());
        assertEquals("neu\n", beimServer("Neu.md") + "\n");
        assertEquals("- [ ] b\n", a.lesen("Liste.md").inhalt());
        // Dieselbe Zeile auf beiden Seiten
        a.schreiben("Liste.md", "- [ ] handy\n", a.lesen("Liste.md").hash());
        amRechner("Liste.md", "- [ ] rechner\n");
        hochladen();
        assertFalse(a.nebenbei());
        assertEquals("- [ ] handy\n", a.lesen("Liste.md").inhalt());
        assertEquals("- [ ] rechner", beimServer("Liste.md"));
        assertEquals(1, a.holen().konflikte().size());
    }

    @Test
    void eingangHebtGeteiltesAuf() throws Exception {
        Eingang e = new Eingang(temp.resolve("eingang"));
        assertEquals(0, e.liste().length());
        e.annehmen("Titel", "https://example.org", List.of(new Eingang.Bild("image/png", () -> new java.io.ByteArrayInputStream(new byte[] {7})), new Eingang.Bild("image/jpeg", () -> {
            throw new java.io.IOException("weg");
        })));
        e.annehmen("", "zwei", List.of());
        var alle = e.liste();
        assertEquals(2, alle.length());
        assertEquals("Titel", alle.getJSONObject(0).getString("titel"));
        String id = alle.getJSONObject(0).getString("id");
        assertArrayEquals(new byte[] {7}, Files.readAllBytes(e.datei(id + "/0").ort()));
        assertEquals("image/jpeg", e.datei(id + "/1").typ());
        assertEquals(0, Files.size(e.datei(id + "/1").ort()));
        assertThrows(Fehler.class, () -> e.datei("../token"));
        assertThrows(Fehler.class, () -> e.datei(id + "/angaben.json"));
        assertThrows(Fehler.class, () -> e.erledigt(List.of("..")));
        e.erledigt(List.of(id));
        assertEquals(1, e.liste().length());
    }

    @Test
    void serverBekommtDenSchluesselUndSonstNiemand() throws Exception {
        String schluessel = "s".repeat(43);
        List<String> da = new java.util.concurrent.CopyOnWriteArrayList<>();
        var http = com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1", 0), 0);
        http.createContext("/", x -> {
            String wer = x.getRequestHeaders().getFirst("Authorization");
            da.add(x.getRequestURI() + " " + wer);
            String pfad = x.getRequestURI().getPath();
            byte[] aus = (pfad.endsWith("pdf") ? "%PDF" : "{\"meldung\":\"Nein\"}").getBytes(java.nio.charset.StandardCharsets.UTF_8);
            x.getResponseHeaders().add("Content-Type", pfad.endsWith("pdf") ? "application/pdf" : "application/json");
            if (pfad.endsWith("weg")) x.getResponseHeaders().add("Location", "/api/fremd");
            x.sendResponseHeaders(pfad.endsWith("weg") ? 302 : pfad.endsWith("nein") ? 422 : ("Bearer " + schluessel).equals(wer) ? 200 : 401, aus.length);
            x.getResponseBody().write(aus);
            x.close();
        });
        http.start();
        try {
            String ort = "http://127.0.0.1:" + http.getAddress().getPort();
            Speicher t = new Speicher();
            Server s = new Server(t, true);
            assertNull(s.adresse());
            assertEquals("ungueltig", art(() -> s.verbinden(ort)));
            assertEquals("ungueltig", art(() -> new Server(t, false).verbinden(ort + "/#" + schluessel)));
            assertEquals("zugang", art(() -> s.verbinden(ort + "/#" + "x".repeat(43))));
            assertNull(t.token);
            s.verbinden(" " + ort + "/#" + schluessel + "\n");
            assertEquals(ort, new Server(t, true).adresse());
            da.clear();
            assertEquals(302, s.rufen("GET", "/api/weg", null).status());
            assertEquals(List.of("/api/weg Bearer " + schluessel), da);
            assertEquals("ungueltig", art(() -> s.rufen("GET", "@example.org/api/", null)));
            assertEquals("%PDF", Files.readString(s.laden("/api/pdf", temp.resolve("export"), "Größe", "pdf")));
            assertEquals("Nein", assertThrows(Fehler.class, () -> s.laden("/api/nein", temp.resolve("export"), "x", "pdf")).getMessage());
            s.trennen();
            assertNull(t.token);
        } finally {
            http.stop(0);
        }
        assertEquals("fehlt", art(() -> new Server(new Speicher(), true).rufen("GET", "/api/status", null)));
    }
}
