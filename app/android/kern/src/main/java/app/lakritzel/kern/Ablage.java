package app.lakritzel.kern;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.FileVisitResult;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.BasicFileAttributes;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.Normalizer;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Consumer;
import org.eclipse.jgit.api.Git;
import org.eclipse.jgit.api.MergeCommand;
import org.eclipse.jgit.api.ResetCommand;
import org.eclipse.jgit.api.Status;
import org.eclipse.jgit.api.errors.GitAPIException;
import org.eclipse.jgit.diff.RawText;
import org.eclipse.jgit.diff.RawTextComparator;
import org.eclipse.jgit.lib.Constants;
import org.eclipse.jgit.lib.ObjectId;
import org.eclipse.jgit.lib.ObjectReader;
import org.eclipse.jgit.lib.PersonIdent;
import org.eclipse.jgit.lib.ProgressMonitor;
import org.eclipse.jgit.lib.Ref;
import org.eclipse.jgit.lib.RefUpdate;
import org.eclipse.jgit.lib.Repository;
import org.eclipse.jgit.lib.RepositoryState;
import org.eclipse.jgit.lib.StoredConfig;
import org.eclipse.jgit.merge.MergeAlgorithm;
import org.eclipse.jgit.merge.MergeFormatter;
import org.eclipse.jgit.merge.MergeResult;
import org.eclipse.jgit.merge.MergeStrategy;
import org.eclipse.jgit.merge.ResolveMerger;
import org.eclipse.jgit.revwalk.RevCommit;
import org.eclipse.jgit.revwalk.RevWalk;
import org.eclipse.jgit.transport.CredentialsProvider;
import org.eclipse.jgit.transport.RefSpec;
import org.eclipse.jgit.transport.RemoteRefUpdate;
import org.eclipse.jgit.transport.Transport;
import org.eclipse.jgit.treewalk.TreeWalk;

/**
 * Notizen als gewöhnliche Dateien mit Git dahinter, das Gegenstück zu src/lib/server/ablage.ts.
 * Der Dateistand ist immer die Wahrheit, Git folgt ihm. Was bei Widersprüchen gilt, entscheidet die Oberfläche,
 * denn die Regeln dafür teilen sich App und Server (src/lib/enthalten.ts, src/lib/haken.ts).
 */
public final class Ablage {
    /** Dieselbe Angabe wie die Vorgabe des Servers. Sonst stünde die App in dessen Fassungen als fremde Person da. */
    private static final PersonIdent ICH = new PersonIdent("Lakritzel", "lakritzel@localhost");

    private static final String FERNE = "refs/remotes/origin/";
    private static final int FRIST = 60;

    public record Fassung(String pfad, String inhalt, String hash) {}

    /** `da` steht nur dabei, wenn nicht geschrieben wurde: Dann liegt dort schon etwas anderes. */
    public record Geschrieben(String hash, Fassung da) {}

    /** Beide Seiten haben dieselbe Datei geändert. Null steht für gelöscht, bei Bildern und Ähnlichem bleiben die Texte leer. */
    public record Konflikt(String pfad, boolean text, String basis, String eigen, String fremd) {}

    /** `inhalt` geht vor. Fehlt er, gilt die eigene oder die fremde Datei. `kopie` hebt die eigene daneben auf. */
    public record Loesung(String inhalt, boolean eigen, boolean kopie) {}

    /** `kopf` und `fremd` sind die Commits hier und auf dem Server, `kopien` die Namen neu angelegter Kopien. */
    public record Zusammengefuehrt(String kopf, String fremd, List<Konflikt> konflikte, List<String> kopien) {}

    private final Path ordner;
    private final Tresor tresor;
    private final boolean auchHttp;
    /** Schützt Arbeitsverzeichnis und Index. Netzzugriffe laufen außerhalb. */
    private final ReentrantLock dateien = new ReentrantLock(true);

    private final ReentrantLock netz = new ReentrantLock(true);
    private volatile Repository repo;

    /** `auchHttp` nur für Tests am Rechner. */
    public Ablage(Path ordner, Tresor tresor, boolean auchHttp) throws IOException {
        Umgebung.einrichten();
        this.ordner = ordner;
        this.tresor = tresor;
        this.auchHttp = auchHttp;
        if (Files.isDirectory(ordner.resolve(".git"))) {
            repo = oeffnen(ordner);
            aufraeumen();
        }
    }

    private static Repository oeffnen(Path ordner) throws IOException {
        return Git.open(ordner.toFile()).getRepository();
    }

    /** Android beendet Apps mitten in der Arbeit. Alles Eigene ist vor jedem Zusammenführen schon im Commit. */
    private void aufraeumen() throws IOException {
        for (String sperre : List.of("index.lock", "HEAD.lock", "config.lock")) Files.deleteIfExists(ordner.resolve(".git").resolve(sperre));
        if (repo.getRepositoryState() == RepositoryState.SAFE) return;
        try (Git git = Git.wrap(repo)) {
            git.reset().setMode(ResetCommand.ResetType.HARD).call();
        } catch (GitAPIException e) {
            throw new IOException(e);
        }
    }

    public boolean eingerichtet() {
        return repo != null;
    }

    private Repository repo() throws Fehler {
        Repository r = repo;
        if (r == null) throw new Fehler("fehlt", "Es ist noch kein Repo eingerichtet.");
        return r;
    }

    public String adresse() throws Fehler {
        return repo().getConfig().getString("remote", "origin", "url");
    }

    private String zweig() throws Fehler, IOException {
        return repo().getBranch();
    }

    public String kopf() throws Fehler, IOException {
        ObjectId k = repo().resolve(Constants.HEAD);
        return k == null ? "" : k.name();
    }

    private CredentialsProvider anmeldung(String url) throws Exception {
        String token = tresor.lesen();
        if (token == null) throw new Fehler("zugang", "Das Token fehlt. Trag es bitte unter „Verbindung“ neu ein.");
        return Netz.anmeldung(url, token);
    }

    /* ---------- Einrichten und trennen ---------- */

    /** Holt das Repo aufs Gerät. Ist dasselbe schon da, wird nur das Token ersetzt. */
    public void einrichten(String eingabe, String geheim, Consumer<String> fortschritt) throws Exception {
        String url = Netz.adresse(eingabe, auchHttp);
        String token = geheim == null ? "" : geheim.strip();
        if (token.isEmpty() || token.chars().anyMatch(c -> c <= 0x20 || c > 0x7e)) throw new Fehler("ungueltig", "Das Token fehlt oder enthält ungültige Zeichen.");
        netz.lock();
        try {
            if (repo != null && !adresse().equals(url)) throw new Fehler("belegt", "Es ist schon ein anderes Repo eingerichtet. Trenne es zuerst.");
            fortschritt.accept("Verbindung wird geprüft");
            CredentialsProvider anmeldung = Netz.anmeldung(url, token);
            String zweig = hauptzweig(url, anmeldung);
            if (repo != null) {
                schreibrecht(repo, url, anmeldung);
                tresor.schreiben(token);
                return;
            }
            Path neu = ordner.resolveSibling(ordner.getFileName() + ".neu");
            loeschen(neu);
            Files.createDirectories(neu);
            try (Git git = Git.init().setDirectory(neu.toFile()).setInitialBranch(zweig).call()) {
                Repository r = git.getRepository();
                StoredConfig k = r.getConfig();
                k.setString("remote", "origin", "url", url);
                k.setString("remote", "origin", "fetch", "+refs/heads/*:" + FERNE + "*");
                k.setBoolean("core", null, "autocrlf", false);
                k.setBoolean("core", null, "filemode", false);
                k.setBoolean("commit", null, "gpgsign", false);
                k.save();
                schreibrecht(r, url, anmeldung);
                fetch(git, anmeldung, fortschritt);
                ObjectId fremd = r.resolve(FERNE + zweig);
                if (fremd != null) {
                    fortschritt.accept("Notizen werden ausgepackt");
                    git.reset().setMode(ResetCommand.ResetType.HARD).setRef(fremd.name()).call();
                }
            } catch (Exception e) {
                loeschen(neu);
                throw e;
            }
            tresor.schreiben(token);
            loeschen(ordner);
            Files.move(neu, ordner);
            repo = oeffnen(ordner);
        } catch (Exception e) {
            throw Netz.deute(e, false);
        } finally {
            netz.unlock();
        }
    }

    private static String hauptzweig(String url, CredentialsProvider anmeldung) throws GitAPIException {
        Map<String, Ref> refs = Git.lsRemoteRepository().setRemote(url).setCredentialsProvider(anmeldung).setTimeout(FRIST).callAsMap();
        Ref kopf = refs.get(Constants.HEAD);
        if (kopf != null && kopf.isSymbolic()) return Repository.shortenRefName(kopf.getTarget().getName());
        for (String z : List.of("main", "master")) if (refs.containsKey(Constants.R_HEADS + z)) return z;
        // Ein leeres Repo hat noch keinen Zweig.
        return refs.keySet().stream().filter(n -> n.startsWith(Constants.R_HEADS)).sorted().findFirst().map(Repository::shortenRefName).orElse("main");
    }

    /** Ein Token, das nur lesen darf, fiele sonst erst auf, wenn schon etwas geschrieben ist. */
    private static void schreibrecht(Repository r, String url, CredentialsProvider anmeldung) throws Exception {
        try (Transport t = Transport.open(r, url)) {
            t.setCredentialsProvider(anmeldung);
            t.setTimeout(FRIST);
            t.openPush().close();
        } catch (Exception e) {
            throw Netz.deute(e, true);
        }
    }

    /** Entfernt Notizen und Token von diesem Gerät. */
    public void trennen() throws Exception {
        netz.lock();
        dateien.lock();
        try {
            if (repo != null) repo.close();
            repo = null;
            tresor.schreiben(null);
            loeschen(ordner);
        } finally {
            dateien.unlock();
            netz.unlock();
        }
    }

    static void loeschen(Path wurzel) throws IOException {
        if (!Files.exists(wurzel)) return;
        Files.walkFileTree(wurzel, new SimpleFileVisitor<>() {
            @Override
            public FileVisitResult visitFile(Path p, BasicFileAttributes a) throws IOException {
                Files.delete(p);
                return FileVisitResult.CONTINUE;
            }

            @Override
            public FileVisitResult postVisitDirectory(Path p, IOException e) throws IOException {
                if (e != null) throw e;
                Files.delete(p);
                return FileVisitResult.CONTINUE;
            }
        });
    }

    /* ---------- Lesen ---------- */

    static String hash(byte[] daten) {
        try {
            byte[] h = MessageDigest.getInstance("SHA-256").digest(daten);
            StringBuilder s = new StringBuilder(64);
            for (byte b : h) s.append(Character.forDigit((b >> 4) & 15, 16)).append(Character.forDigit(b & 15, 16));
            return s.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String hash(String text) {
        return hash(text.getBytes(StandardCharsets.UTF_8));
    }

    private interface Besuch {
        void datei(String rel, Path p) throws IOException;
    }

    /** Alle Dateien der Ablage ohne Verstecktes. */
    private void durchgehen(Besuch besuch) throws IOException {
        Files.walkFileTree(ordner, new SimpleFileVisitor<>() {
            @Override
            public FileVisitResult preVisitDirectory(Path p, BasicFileAttributes a) {
                return !p.equals(ordner) && p.getFileName().toString().startsWith(".") ? FileVisitResult.SKIP_SUBTREE : FileVisitResult.CONTINUE;
            }

            @Override
            public FileVisitResult visitFile(Path p, BasicFileAttributes a) throws IOException {
                if (a.isRegularFile() && !p.getFileName().toString().startsWith(".")) besuch.datei(ordner.relativize(p).toString().replace('\\', '/'), p);
                return FileVisitResult.CONTINUE;
            }

            @Override
            public FileVisitResult visitFileFailed(Path p, IOException e) {
                return FileVisitResult.CONTINUE;
            }
        });
    }

    /** Alle Notizen mit ihrem Hash. */
    public Map<String, String> verzeichnis() throws Exception {
        repo();
        Map<String, String> alle = new TreeMap<>();
        List<String> namen = new ArrayList<>();
        durchgehen((rel, p) -> {
            if (Pfade.istNotiz(rel)) namen.add(rel);
        });
        for (String rel : namen) {
            Fassung f = fallsDa(rel);
            // Namen, die die Prüfung nicht überstehen, ließen sich auch nicht öffnen.
            if (f != null && f.pfad.equals(rel)) alle.put(rel, f.hash);
        }
        return alle;
    }

    private Fassung fallsDa(String rel) throws IOException {
        try {
            return lesen(rel);
        } catch (Fehler e) {
            return null;
        }
    }

    public Fassung lesen(String rel) throws IOException, Fehler {
        repo();
        String p = Pfade.pruefeNotiz(rel);
        try {
            String inhalt = new String(Files.readAllBytes(Pfade.innerhalb(ordner, p)), StandardCharsets.UTF_8);
            return new Fassung(p, inhalt, hash(inhalt));
        } catch (NoSuchFileException e) {
            throw new Fehler("fehlt", "Notiz nicht gefunden");
        }
    }

    /** Liest mehrere Notizen. Was inzwischen fehlt, fehlt auch in der Antwort. */
    public List<Fassung> mehrereLesen(Collection<String> pfade) throws IOException {
        List<Fassung> alle = new ArrayList<>();
        for (String p : pfade) {
            Fassung f = fallsDa(p);
            if (f != null) alle.add(f);
        }
        return alle;
    }

    /** Ort einer beliebigen Datei der Ablage, etwa eines Bildes. */
    public Path datei(String rel) throws IOException, Fehler {
        repo();
        Path p = Pfade.innerhalb(ordner, Pfade.pruefe(rel));
        if (!Files.isRegularFile(p, java.nio.file.LinkOption.NOFOLLOW_LINKS)) throw new Fehler("fehlt", "Datei nicht gefunden");
        return p;
    }

    /* ---------- Schreiben ---------- */

    private void ablegen(String rel, byte[] daten) throws IOException, Fehler {
        Path ziel = Pfade.innerhalb(ordner, rel);
        Files.createDirectories(ziel.getParent());
        Path temp = Files.createTempFile(ziel.getParent(), ".tmp-", "");
        try {
            try (var kanal = java.nio.channels.FileChannel.open(temp, java.nio.file.StandardOpenOption.WRITE)) {
                var puffer = java.nio.ByteBuffer.wrap(daten);
                while (puffer.hasRemaining()) kanal.write(puffer);
                // Geht dem Handy der Strom aus, soll entweder der alte oder der neue Text dastehen.
                kanal.force(true);
            }
            try {
                Files.move(temp, ziel, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(temp, ziel, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(temp);
        }
    }

    private void ablegen(String rel, String text) throws IOException, Fehler {
        ablegen(rel, text.getBytes(StandardCharsets.UTF_8));
    }

    /**
     * Schreibt nur, wenn dort noch die Fassung `erwartet` liegt. Null: Die Notiz darf es noch nicht geben.
     * Fehlt die Datei, entsteht sie in jedem Fall neu.
     */
    public Geschrieben schreiben(String rel, String inhalt, String erwartet) throws IOException, Fehler {
        String p = Pfade.pruefeNotiz(rel);
        String neu = hash(inhalt);
        dateien.lock();
        try {
            Fassung da;
            try {
                da = lesen(p);
            } catch (Fehler e) {
                if (!e.art.equals("fehlt")) throw e;
                da = null;
            }
            if (da != null && !da.hash.equals(neu) && !da.hash.equals(erwartet)) return new Geschrieben(neu, da);
            if (da == null || !da.hash.equals(neu)) ablegen(p, inhalt);
            return new Geschrieben(neu, null);
        } finally {
            dateien.unlock();
        }
    }

    /** Legt den Text als Kopie neben die Notiz und nennt deren Namen. Dieselbe Kopie gibt es nur einmal. */
    public String kopie(String rel, String inhalt) throws IOException, Fehler {
        dateien.lock();
        try {
            return kopieAblegen(Pfade.pruefeNotiz(rel), inhalt.getBytes(StandardCharsets.UTF_8));
        } finally {
            dateien.unlock();
        }
    }

    private String kopieAblegen(String rel, byte[] daten) throws IOException, Fehler {
        String[] name = Pfade.endung(rel);
        String anfang = name[0] + ".konflikt-";
        Path heim = Pfade.innerhalb(ordner, rel).getParent();
        if (Files.isDirectory(heim)) {
            String ort = rel.substring(0, rel.lastIndexOf('/') + 1);
            try (var alle = Files.newDirectoryStream(heim)) {
                for (Path p : alle) {
                    String da = ort + p.getFileName();
                    if (da.startsWith(anfang) && da.endsWith(name[1]) && Files.isRegularFile(p) && Arrays.equals(Files.readAllBytes(p), daten)) return da;
                }
            }
        }
        String zeit = LocalDateTime.now(ZoneOffset.UTC).format(DateTimeFormatter.ofPattern("yyyy-MM-dd-HHmm"));
        for (int n = 1; ; n++) {
            String p = anfang + zeit + (n > 1 ? "-" + n : "") + name[1];
            if (Files.exists(ordner.resolve(p))) continue;
            ablegen(p, daten);
            return p;
        }
    }

    /** Legt ein Bild ab und liefert seinen Pfad. Steht unter dem Namen schon ein anderes, bekommt es eine Nummer. */
    public String bild(String wunsch, byte[] daten) throws IOException, Fehler {
        String rel = Pfade.pruefe(wunsch);
        String[] name = Pfade.endung(rel);
        dateien.lock();
        try {
            for (int n = 1; ; n++) {
                String p = name[0] + (n > 1 ? "-" + n : "") + name[1];
                Path ziel = Pfade.innerhalb(ordner, p);
                if (Files.exists(ziel)) {
                    if (Files.isRegularFile(ziel) && Arrays.equals(Files.readAllBytes(ziel), daten)) return p;
                    continue;
                }
                ablegen(p, daten);
                return p;
            }
        } finally {
            dateien.unlock();
        }
    }

    /** Benennt um und hält das in einem eigenen Commit fest. Nur so erkennt Git den Umzug später sicher wieder. */
    public void umbenennen(String von, String nach) throws Exception {
        String alt = Pfade.pruefeNotiz(von);
        String neu = Pfade.pruefeNotiz(nach);
        dateien.lock();
        try {
            Path quelle = Pfade.innerhalb(ordner, alt);
            Path ziel = Pfade.innerhalb(ordner, neu);
            if (!Files.isRegularFile(quelle)) throw new Fehler("fehlt", "Notiz nicht gefunden");
            if (Files.exists(ziel)) throw new Fehler("belegt", "Unter diesem Namen gibt es schon eine Notiz");
            commit(null);
            Files.createDirectories(ziel.getParent());
            Files.move(quelle, ziel);
            commit("Umbenannt: " + neu);
        } finally {
            dateien.unlock();
        }
    }

    /** Löscht eine Notiz und von `bilder` alle, die in keiner anderen Datei der Ablage vorkommen. */
    public void loeschen(String rel, Collection<String> bilder) throws Exception {
        String p = Pfade.pruefeNotiz(rel);
        dateien.lock();
        try {
            Path ziel = Pfade.innerhalb(ordner, p);
            if (!Files.isRegularFile(ziel)) throw new Fehler("fehlt", "Notiz nicht gefunden");
            Set<String> weg = new HashSet<>();
            for (String b : bilder) weg.add(Pfade.pruefe(b));
            if (!weg.isEmpty()) {
                durchgehen((name, datei) -> {
                    if (weg.isEmpty() || name.equals(p) || !name.matches("(?i).*\\.(?:md|markdown|tex|sty|cls|html?)")) return;
                    String text = Normalizer.normalize(new String(Files.readAllBytes(datei), StandardCharsets.UTF_8), Normalizer.Form.NFC);
                    // Im Zweifel behalten: Schon der bloße Dateiname zählt als Verwendung.
                    weg.removeIf(b -> genannt(text, b.substring(b.lastIndexOf('/') + 1)));
                });
            }
            // Was gerade erst geschrieben wurde, steht sonst in keinem Commit und wäre mit dem Löschen verloren.
            commit(null);
            Files.delete(ziel);
            for (String b : weg) Files.deleteIfExists(Pfade.innerhalb(ordner, b));
            commit("Gelöscht: " + p);
        } finally {
            dateien.unlock();
        }
    }

    private static boolean genannt(String text, String name) {
        String url = java.net.URLEncoder.encode(name, StandardCharsets.UTF_8).replace("+", "%20");
        return text.contains(name) || text.contains(url) || text.contains("/" + Pfade.endung(name)[0] + "}");
    }

    /** Hält alles Geschriebene in einem Commit fest. Null: Der Betreff ergibt sich aus den Dateien. */
    public void festhalten(String betreff) throws Exception {
        dateien.lock();
        try {
            commit(betreff);
        } finally {
            dateien.unlock();
        }
    }

    private void commit(String betreff) throws Exception {
        try (Git git = Git.wrap(repo())) {
            git.add().addFilepattern(".").setAll(true).call();
            Status s = git.status().call();
            Set<String> namen = new TreeSet<>(s.getAdded());
            namen.addAll(s.getChanged());
            namen.addAll(s.getRemoved());
            if (namen.isEmpty()) return;
            String erster = namen.iterator().next();
            String text = betreff != null ? betreff : namen.size() > 1 ? namen.size() + " Dateien geändert" : (erster.startsWith("images/") ? "Bild: " : "Notiz: ") + erster;
            commit(git, text);
        }
    }

    private static void commit(Git git, String betreff) throws GitAPIException {
        PersonIdent jetzt = new PersonIdent(ICH, java.time.Instant.now());
        git.commit().setMessage(betreff).setAuthor(jetzt).setCommitter(jetzt).setSign(false).setNoVerify(true).call();
    }

    /** Führt zwei Texte zeilenweise zusammen, so wie Git es täte. Null: Sie widersprechen sich. */
    public static String verschmelzen(String da, String basis, String neu) throws IOException {
        RawText[] t = new RawText[3];
        String[] s = {basis, da, neu};
        for (int i = 0; i < 3; i++) t[i] = new RawText(s[i].getBytes(StandardCharsets.UTF_8));
        MergeResult<RawText> r = new MergeAlgorithm().merge(RawTextComparator.DEFAULT, t[0], t[1], t[2]);
        if (r.containsConflicts()) return null;
        ByteArrayOutputStream aus = new ByteArrayOutputStream();
        new MergeFormatter().formatMerge(aus, r, List.of("", "", ""), StandardCharsets.UTF_8);
        return aus.toString(StandardCharsets.UTF_8);
    }

    /* ---------- Frühere Fassungen ---------- */

    /** Die ganze Historie samt allem, was bis eben geschrieben wurde. Null, wenn sie noch der von `bekannt` gleicht. */
    List<Historie.Eintrag> historie(String bekannt) throws Exception {
        festhalten(null);
        String kopf = kopf();
        if (kopf.equals(bekannt)) return null;
        return kopf.isEmpty() ? List.of() : Historie.lesen(repo(), ObjectId.fromString(kopf));
    }

    private static ObjectId fassung(String commit) throws Fehler {
        if (commit == null || !commit.matches("[0-9a-f]{40}")) throw new Fehler("ungueltig", "Ungültige Fassung");
        return ObjectId.fromString(commit);
    }

    /** Inhalt einer Datei, wie er in einem Commit steht. */
    public byte[] alteDatei(String commit, String rel) throws IOException, Fehler {
        String p = Pfade.pruefe(rel);
        ObjectId c = fassung(commit);
        try (RevWalk w = new RevWalk(repo())) {
            byte[] daten = blob(w, c, p);
            if (daten != null) return daten;
        } catch (org.eclipse.jgit.errors.MissingObjectException | org.eclipse.jgit.errors.IncorrectObjectTypeException e) {
            // Dann gibt es sie eben nicht.
        }
        throw new Fehler("fehlt", "Diese Fassung gibt es nicht mehr");
    }

    /** Namen aller Dateien, die in einem Commit unter `ordner` lagen. */
    List<String> alteDateien(String commit, String heim) throws IOException, Fehler {
        List<String> alle = new ArrayList<>();
        try (RevWalk w = new RevWalk(repo()); TreeWalk t = new TreeWalk(repo())) {
            t.addTree(w.parseCommit(fassung(commit)).getTree());
            t.setRecursive(true);
            t.setFilter(org.eclipse.jgit.treewalk.filter.PathFilter.create(Pfade.pruefe(heim)));
            while (t.next()) alle.add(t.getPathString());
        }
        return alle;
    }

    /* ---------- Abgleich ---------- */

    private static void fetch(Git git, CredentialsProvider anmeldung, Consumer<String> fortschritt) throws GitAPIException {
        git.fetch().setRemote("origin").setRemoveDeletedRefs(true).setCredentialsProvider(anmeldung).setTimeout(FRIST).setProgressMonitor(new Anzeige(fortschritt)).call();
    }

    /** Commit, Abholen, Zusammenführen. Bei Widersprüchen bleibt alles, wie es war, und sie stehen in der Antwort. */
    public Zusammengefuehrt holen() throws Exception {
        netz.lock();
        try {
            festhalten(null);
            try (Git git = Git.wrap(repo())) {
                fetch(git, anmeldung(adresse()), s -> {});
            } catch (Exception e) {
                throw Netz.deute(e, false);
            }
            return zusammenfuehren(null, null, Map.of());
        } finally {
            netz.unlock();
        }
    }

    /**
     * Zweiter Anlauf nach `holen`, jetzt mit einer Lösung je Widerspruch. Hat sich seitdem etwas getan, gelten die
     * Lösungen nicht mehr und die Antwort nennt die neuen Widersprüche.
     */
    public Zusammengefuehrt zusammenfuehren(String kopf, String fremd, Map<String, Loesung> loesungen) throws Exception {
        dateien.lock();
        try (Git git = Git.wrap(repo())) {
            Repository r = repo();
            commit(null);
            ObjectId hier = r.resolve(Constants.HEAD);
            ObjectId dort = r.resolve(FERNE + zweig());
            if (dort == null || dort.equals(hier)) return ergebnis(hier, dort, List.of(), List.of());
            if (hier == null) {
                git.reset().setMode(ResetCommand.ResetType.HARD).setRef(dort.name()).call();
                return ergebnis(dort, dort, List.of(), List.of());
            }
            try (RevWalk w = new RevWalk(r)) {
                if (w.isMergedInto(w.parseCommit(dort), w.parseCommit(hier))) return ergebnis(hier, dort, List.of(), List.of());
            }
            List<Konflikt> konflikte = pruefen(r, hier, dort);
            boolean gilt = hier.name().equals(kopf) && dort.name().equals(fremd);
            if (!konflikte.isEmpty() && !(gilt && konflikte.stream().allMatch(k -> loesungen.containsKey(k.pfad)))) return ergebnis(hier, dort, konflikte, List.of());
            List<String> kopien = new ArrayList<>();
            try {
                git.merge()
                        .include("origin", dort)
                        .setStrategy(MergeStrategy.RECURSIVE)
                        .setFastForward(MergeCommand.FastForwardMode.FF)
                        .setCommit(false)
                        .call();
                if (r.getRepositoryState() != RepositoryState.SAFE) {
                    for (Konflikt k : konflikte) loesen(r, k, loesungen.get(k.pfad), hier, dort, kopien);
                    git.add().addFilepattern(".").setAll(true).call();
                    commit(git, konflikte.isEmpty() ? "Abgleich mit Server" : "Abgleich mit Server, Konflikte als Kopie abgelegt");
                }
            } catch (Exception e) {
                git.reset().setMode(ResetCommand.ResetType.HARD).setRef(hier.name()).call();
                throw e;
            }
            return ergebnis(r.resolve(Constants.HEAD), dort, List.of(), kopien);
        } finally {
            dateien.unlock();
        }
    }

    private static Zusammengefuehrt ergebnis(ObjectId kopf, ObjectId fremd, List<Konflikt> konflikte, List<String> kopien) {
        return new Zusammengefuehrt(kopf == null ? "" : kopf.name(), fremd == null ? "" : fremd.name(), konflikte, kopien);
    }

    /** Führt nur im Speicher zusammen und nennt, was sich widerspricht. */
    private static List<Konflikt> pruefen(Repository r, ObjectId hier, ObjectId dort) throws IOException {
        ResolveMerger m = (ResolveMerger) MergeStrategy.RECURSIVE.newMerger(r, true);
        if (m.merge(hier, dort)) return List.of();
        if (m.getUnmergedPaths().isEmpty()) throw new IOException("Zusammenführen gescheitert: " + m.getFailingPaths());
        ObjectId gemeinsam = m.getBaseCommitId();
        List<Konflikt> alle = new ArrayList<>();
        try (ObjectReader leser = r.newObjectReader(); RevWalk w = new RevWalk(leser)) {
            for (String p : new TreeSet<>(m.getUnmergedPaths())) {
                byte[] basis = gemeinsam == null ? null : blob(w, gemeinsam, p);
                byte[] eigen = blob(w, hier, p);
                byte[] fremd = blob(w, dort, p);
                boolean text = Pfade.istNotiz(p);
                alle.add(new Konflikt(p, text, text(text, basis), text(text, eigen), text(text, fremd)));
            }
        }
        return alle;
    }

    private static String text(boolean text, byte[] daten) {
        return text && daten != null ? new String(daten, StandardCharsets.UTF_8) : null;
    }

    private static byte[] blob(RevWalk w, ObjectId commit, String pfad) throws IOException {
        RevCommit c = w.parseCommit(commit);
        try (TreeWalk t = TreeWalk.forPath(w.getObjectReader(), pfad, c.getTree())) {
            if (t == null || t.getFileMode(0).getObjectType() != Constants.OBJ_BLOB) return null;
            return w.getObjectReader().open(t.getObjectId(0)).getCachedBytes(Integer.MAX_VALUE);
        }
    }

    private void loesen(Repository r, Konflikt k, Loesung l, ObjectId hier, ObjectId dort, List<String> kopien) throws Exception {
        byte[] eigen;
        byte[] fremd;
        try (RevWalk w = new RevWalk(r)) {
            eigen = blob(w, hier, k.pfad);
            fremd = blob(w, dort, k.pfad);
        }
        // Wurde die Datei auf einer Seite gelöscht und auf der anderen geändert, gewinnt die Änderung.
        byte[] haupt = l.inhalt != null ? l.inhalt.getBytes(StandardCharsets.UTF_8) : l.eigen ? (eigen != null ? eigen : fremd) : (fremd != null ? fremd : eigen);
        Path ziel = Pfade.innerhalb(ordner, k.pfad);
        if (haupt != null && !Files.isDirectory(ziel)) ablegen(k.pfad, haupt);
        if (l.kopie && eigen != null && !Arrays.equals(eigen, haupt)) kopien.add(kopieAblegen(k.pfad, eigen));
    }

    /** Schickt die Commits zum Server. Falsch: Dort gibt es Neueres, das zuerst geholt werden muss. */
    public boolean senden() throws Exception {
        netz.lock();
        try (Git git = Git.wrap(repo())) {
            String zweig = Constants.R_HEADS + zweig();
            ObjectId kopf = repo().resolve(Constants.HEAD);
            if (kopf == null || kopf.equals(repo().resolve(FERNE + zweig()))) return true;
            for (var ergebnis : git.push().setRemote("origin").setRefSpecs(new RefSpec(zweig + ":" + zweig)).setCredentialsProvider(anmeldung(adresse())).setTimeout(FRIST).call()) {
                for (RemoteRefUpdate u : ergebnis.getRemoteUpdates()) {
                    switch (u.getStatus()) {
                        case OK, UP_TO_DATE -> merken(zweig(), kopf);
                        case REJECTED_NONFASTFORWARD, REJECTED_REMOTE_CHANGED -> {
                            return false;
                        }
                        case REJECTED_OTHER_REASON -> {
                            // So klingt es, wenn ein anderes Gerät genau im selben Moment sendet. Neuere Git-Server sagen es anders als ältere.
                            if (String.valueOf(u.getMessage()).matches("(?i).*(?:failed to update ref|incorrect old value|reference already exists|lock|fetch first|stale info|non-fast-forward).*")) return false;
                            throw abgelehnt(u);
                        }
                        default -> throw abgelehnt(u);
                    }
                }
            }
            return true;
        } catch (Exception e) {
            throw Netz.deute(e, true);
        } finally {
            netz.unlock();
        }
    }

    private static Fehler abgelehnt(RemoteRefUpdate u) {
        return new Fehler("sonst", "Der Git-Server hat die Änderungen abgelehnt: " + (u.getMessage() == null ? u.getStatus() : u.getMessage()));
    }

    private void merken(String zweig, ObjectId kopf) throws Exception {
        RefUpdate u = repo().updateRef(FERNE + zweig);
        u.setNewObjectId(kopf);
        u.forceUpdate();
    }

    /**
     * Abgleich, während niemand hinsieht. Widersprüche bleiben liegen, bis die Oberfläche da ist, denn nur sie kennt die Regeln dafür.
     * Liefert, ob danach alles beim Git-Server ist.
     */
    public boolean nebenbei() throws Exception {
        for (int versuch = 0; repo != null && versuch < 3; versuch++) {
            if (!holen().konflikte().isEmpty()) return false;
            if (senden()) return true;
        }
        return false;
    }

    /** Liegt hier noch etwas, das der Git-Server nicht hat? */
    public boolean ungesendet() throws Exception {
        dateien.lock();
        try {
            commit(null);
            ObjectId kopf = repo().resolve(Constants.HEAD);
            return kopf != null && !kopf.equals(repo().resolve(FERNE + zweig()));
        } finally {
            dateien.unlock();
        }
    }

    /** Übersetzt, was JGit beim Holen meldet. */
    private static final class Anzeige implements ProgressMonitor {
        private final Consumer<String> ziel;
        private final Map<String, String> texte = new HashMap<>();
        private String titel = "";
        private int gesamt;
        private int fertig;
        private int zuletzt = -1;

        Anzeige(Consumer<String> ziel) {
            this.ziel = ziel;
            texte.put("Receiving objects", "Notizen werden geholt");
            texte.put("Resolving deltas", "Notizen werden sortiert");
        }

        @Override
        public void start(int aufgaben) {}

        @Override
        public void beginTask(String name, int umfang) {
            titel = texte.getOrDefault(name, "");
            gesamt = umfang;
            fertig = 0;
            zuletzt = -1;
        }

        @Override
        public void update(int n) {
            fertig += n;
            int prozent = gesamt > 0 ? (int) (100L * fertig / gesamt) : 0;
            if (titel.isEmpty() || prozent == zuletzt) return;
            zuletzt = prozent;
            ziel.accept(titel + ", " + prozent + " %");
        }

        @Override
        public void endTask() {}

        @Override
        public boolean isCancelled() {
            return false;
        }

        @Override
        public void showDuration(boolean an) {}
    }
}
