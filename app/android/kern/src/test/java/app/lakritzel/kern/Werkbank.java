package app.lakritzel.kern;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * Die App am Rechner: liefert die gebaute Oberfläche aus und führt ihre Aufrufe mit demselben Kern aus wie das Handy.
 * Nur für Entwicklung und Tests, lauscht nur auf diesem Rechner. Das Token liegt im Klartext im Arbeitsordner.
 */
public final class Werkbank {
    private static final Map<String, String> ARTEN = Map.of("html", "text/html; charset=utf-8", "js", "text/javascript", "css", "text/css", "svg", "image/svg+xml", "png", "image/png", "jpg", "image/jpeg", "woff2", "font/woff2", "json", "application/json");

    private Werkbank() {}

    public static void main(String[] args) throws Exception {
        Path oberflaeche = Path.of(System.getenv().getOrDefault("OBERFLAECHE", "../../build")).toRealPath();
        Path daten = Files.createDirectories(Path.of(System.getenv().getOrDefault("DATEN", "build/werkbank")));
        int port = Integer.parseInt(System.getenv().getOrDefault("PORT", "4173"));
        Server server = new Server(imKlartext(daten.resolve("server")), true);
        Tresor tresor = imKlartext(daten.resolve("token"));
        Ablage ablage = new Ablage(daten.resolve("notizen"), tresor, true);
        Eingang eingang = new Eingang(daten.resolve("eingang"));
        Rufe rufe = new Rufe(ablage, eingang, server, new Ordnerstand(daten.resolve("zugeklappt.json")));
        HttpServer s = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), port), 0);
        s.setExecutor(Executors.newCachedThreadPool());
        s.createContext("/kern/", x -> {
            String methode = x.getRequestURI().getPath().substring(6);
            // Fremde Webseiten können keinen JSON-Aufruf ohne Erlaubnis schicken.
            if (!"application/json".equals(x.getRequestHeaders().getFirst("Content-Type"))) {
                sende(x, 415, "text/plain", new byte[0]);
                return;
            }
            JSONObject aus;
            int status = 200;
            try {
                aus = rufe.ausfuehren(methode, new JSONObject(new String(x.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)), t -> {});
            } catch (Exception e) {
                status = 400;
                if (!(e instanceof Fehler)) e.printStackTrace();
                aus = new JSONObject().put("art", e instanceof Fehler f ? f.art : "sonst").put("meldung", String.valueOf(e.getMessage()));
            }
            sende(x, status, "application/json", aus.toString().getBytes(StandardCharsets.UTF_8));
        });
        s.createContext("/files/", x -> {
            try {
                Path p = ablage.datei(x.getRequestURI().getPath().substring(7));
                sende(x, 200, art(p), Files.readAllBytes(p));
            } catch (Exception e) {
                sende(x, 404, "text/plain", new byte[0]);
            }
        });
        s.createContext("/alt/", x -> {
            try {
                String[] t = x.getRequestURI().getPath().split("/", 4);
                sende(x, 200, art(Path.of(t[3])), ablage.alteDatei(t[2], t[3]));
            } catch (Exception e) {
                sende(x, 404, "text/plain", new byte[0]);
            }
        });
        s.createContext("/eingang/", x -> {
            try {
                Eingang.Datei d = eingang.datei(x.getRequestURI().getPath().substring(9));
                sende(x, 200, d.typ(), Files.readAllBytes(d.ort()));
            } catch (Exception e) {
                sende(x, 404, "text/plain", new byte[0]);
            }
        });
        s.createContext("/server/", x -> {
            try {
                Server.Antwort a = server.rufen("GET", x.getRequestURI().toString().substring(7), null);
                sende(x, a.status(), a.typ(), a.daten());
            } catch (Exception e) {
                sende(x, 404, "text/plain", new byte[0]);
            }
        });
        s.createContext("/", x -> {
            Path p = oberflaeche.resolve(x.getRequestURI().getPath().substring(1)).normalize();
            if (!p.startsWith(oberflaeche) || !Files.isRegularFile(p)) p = oberflaeche.resolve("index.html");
            sende(x, 200, art(p), Files.readAllBytes(p));
        });
        s.start();
        System.out.println("Lakritzel-App am Rechner: http://localhost:" + port);
    }

    private static Tresor imKlartext(Path datei) {
        return new Tresor() {
            @Override
            public String lesen() throws IOException {
                return Files.exists(datei) ? Files.readString(datei) : null;
            }

            @Override
            public void schreiben(String geheimnis) throws IOException {
                if (geheimnis == null) Files.deleteIfExists(datei);
                else Files.writeString(datei, geheimnis);
            }
        };
    }

    private static String art(Path p) {
        String n = p.getFileName().toString();
        return ARTEN.getOrDefault(n.substring(n.lastIndexOf('.') + 1).toLowerCase(), "application/octet-stream");
    }

    private static void sende(HttpExchange x, int status, String art, byte[] daten) throws IOException {
        try (x) {
            x.getResponseHeaders().add("Content-Type", art);
            x.sendResponseHeaders(status, daten.length == 0 ? -1 : daten.length);
            if (daten.length > 0) x.getResponseBody().write(daten);
        }
    }
}
